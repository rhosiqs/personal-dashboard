import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { nanoid } from "nanoid";
import { TimerPut, type DocName } from "@pd/shared";
import { ConflictError, ValidationError, type Store } from "../store/store.js";
import type { Config } from "../config.js";

export function parseIfMatch(req: FastifyRequest): number | null {
  const h = req.headers["if-match"];
  if (typeof h !== "string") return null;
  const n = Number(h.replace(/^W\//, "").replace(/"/g, ""));
  return Number.isInteger(n) ? n : null;
}

export function sendStoreError(err: unknown, reply: FastifyReply) {
  if (err instanceof ConflictError) return reply.code(409).send({ error: "Updated on another device", current: err.current });
  if (err instanceof ValidationError) return reply.code(400).send({ error: "Invalid document", issues: err.issues });
  throw err;
}

const SIMPLE_DOCS: DocName[] = ["layout", "quicklinks", "notes", "projects", "journal"];

const LANG_BY_EXT: Record<string, string> = {
  md: "markdown", markdown: "markdown", txt: "text", js: "javascript", mjs: "javascript", cjs: "javascript",
  jsx: "javascript", ts: "typescript", tsx: "typescript", json: "json", py: "python", r: "r", sh: "shell",
  bash: "shell", yaml: "yaml", yml: "yaml", html: "html", htm: "html", css: "css", sql: "sql",
};
export function languageFor(name: string) {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return LANG_BY_EXT[ext] ?? "text";
}

const MAX_FILE = 2 * 1024 * 1024;

export function registerDocRoutes(app: FastifyInstance, store: Store, cfg: Config) {
  app.get("/api/health", async () => ({ ok: true, version: cfg.version }));

  app.get("/api/state", async () => ({
    settings: store.get("settings"),
    layout: store.get("layout"),
    quicklinks: store.get("quicklinks"),
    notes: store.get("notes"),
    projects: store.get("projects"),
    journal: store.get("journal"),
    timers: store.get("timers"),
    notebook: store.get("notebook"),
    serverNow: new Date().toISOString(),
    banners: store.banners,
    version: cfg.version,
  }));

  app.post("/api/banners/dismiss", async () => { store.banners = []; return { ok: true }; });

  for (const name of SIMPLE_DOCS) {
    app.get(`/api/${name}`, async () => store.get(name));
    app.put(`/api/${name}`, async (req, reply) => {
      const rev = parseIfMatch(req);
      if (rev === null) return reply.code(428).send({ error: "If-Match required" });
      try { return await store.put(name, req.body, rev); } catch (e) { return sendStoreError(e, reply); }
    });
  }

  // Settings: calendar sources and login are managed by their own endpoints; keep the server's copy.
  app.get("/api/settings", async () => store.get("settings"));
  app.put("/api/settings", async (req, reply) => {
    const rev = parseIfMatch(req);
    if (rev === null) return reply.code(428).send({ error: "If-Match required" });
    const current = store.get("settings");
    const body = { ...(req.body as object), calendarSources: current.calendarSources, login: current.login };
    try { return await store.put("settings", body, rev); } catch (e) { return sendStoreError(e, reply); }
  });

  // ---- timers: per-widget writes so two timers never conflict ------------------
  app.get("/api/timers", async () => ({ ...store.get("timers"), serverNow: new Date().toISOString() }));
  app.put<{ Params: { widgetId: string } }>("/api/timers/:widgetId", async (req, reply) => {
    const parsed = TimerPut.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid timer state" });
    const id = req.params.widgetId;
    const doc = await store.update("timers", (d) => {
      if (parsed.data.kind === "timer") d.timers[id] = parsed.data.state;
      else if (parsed.data.kind === "stopwatch") d.stopwatches[id] = parsed.data.state;
      else { delete d.timers[id]; delete d.stopwatches[id]; }
    });
    return { ...doc, serverNow: new Date().toISOString() };
  });

  // ---- notebook -------------------------------------------------------------
  app.get("/api/notebook", async () => store.get("notebook"));

  app.post<{ Body: { name?: string; content?: string; draft?: boolean } }>("/api/notebook/files", async (req, reply) => {
    const name = (req.body?.name ?? "").trim();
    const draft = req.body?.draft === true;
    const content = req.body?.content ?? "";
    if (!name || name.length > 200 || /[/\\]/.test(name)) return reply.code(400).send({ error: "Invalid file name" });
    if (Buffer.byteLength(content) > MAX_FILE) return reply.code(413).send({ error: "File is larger than 2 MB" });
    const id = nanoid(12);
    const now = new Date().toISOString();
    await store.writeNotebookFile(id, content);
    const index = await store.update("notebook", (d) => {
      d.files.push({ id, name, language: languageFor(name), size: Buffer.byteLength(content), rev: 1, createdAt: now, updatedAt: now, ...(draft ? { draft: true } : {}) });
      d.openTabs = [...d.openTabs.filter((t) => t !== id), id];
      d.activeTab = id;
    });
    return { index, file: index.files.find((f) => f.id === id), content };
  });

  app.get<{ Params: { id: string } }>("/api/notebook/files/:id", async (req, reply) => {
    const meta = store.get("notebook").files.find((f) => f.id === req.params.id);
    if (!meta) return reply.code(404).send({ error: "Not found" });
    let content = "";
    try { content = await store.readNotebookFile(meta.id); } catch { /* missing file = empty */ }
    return { file: meta, content };
  });

  app.put<{ Params: { id: string }; Body: { name?: string; content?: string; draft?: boolean } }>(
    "/api/notebook/files/:id",
    async (req, reply) => {
      const id = req.params.id;
      const meta = store.get("notebook").files.find((f) => f.id === id);
      if (!meta) return reply.code(404).send({ error: "Not found" });
      const base = parseIfMatch(req);
      if (base === null) return reply.code(428).send({ error: "If-Match required" });
      const { name, content, draft } = req.body ?? {};
      if (name !== undefined && (!name.trim() || name.length > 200 || /[/\\]/.test(name))) {
        return reply.code(400).send({ error: "Invalid file name" });
      }
      if (content !== undefined && Buffer.byteLength(content) > MAX_FILE) {
        return reply.code(413).send({ error: "File is larger than 2 MB" });
      }
      // Serialise per file so the rev check and the write are one step.
      return store.queue.run(`nbfile:${id}`, async () => {
        const cur = store.get("notebook").files.find((f) => f.id === id);
        if (!cur) return reply.code(404).send({ error: "Not found" });
        if ((cur.rev ?? 0) !== base) {
          let current = "";
          try { current = await store.readNotebookFile(id); } catch { /* empty */ }
          return reply.code(409).send({ error: "Updated on another device", current: { file: cur, content: current } });
        }
        if (content !== undefined) await store.writeNotebookFile(id, content);
        const index = await store.update("notebook", (d) => {
          const f = d.files.find((x) => x.id === id)!;
          if (name !== undefined) { f.name = name.trim(); f.language = languageFor(f.name); }
          if (content !== undefined) f.size = Buffer.byteLength(content);
          if (draft === false) delete f.draft;
          f.rev = (f.rev ?? 0) + 1;
          f.updatedAt = new Date().toISOString();
        });
        return { index, file: index.files.find((f) => f.id === id) };
      });
    },
  );

  app.delete<{ Params: { id: string } }>("/api/notebook/files/:id", async (req, reply) => {
    const id = req.params.id;
    if (!store.get("notebook").files.some((f) => f.id === id)) return reply.code(404).send({ error: "Not found" });
    await store.deleteNotebookFile(id);
    const index = await store.update("notebook", (d) => {
      d.files = d.files.filter((f) => f.id !== id);
      const i = d.openTabs.indexOf(id);
      d.openTabs = d.openTabs.filter((t) => t !== id);
      if (d.activeTab === id) d.activeTab = d.openTabs[Math.max(0, i - 1)];
    });
    return { index };
  });

  /** Open tabs are view state per user, last writer wins (see README). */
  app.put<{ Body: { openTabs: string[]; activeTab?: string } }>("/api/notebook/tabs", async (req, reply) => {
    const { openTabs, activeTab } = req.body ?? ({} as { openTabs: string[] });
    if (!Array.isArray(openTabs)) return reply.code(400).send({ error: "openTabs required" });
    const index = await store.update("notebook", (d) => {
      const ids = new Set(d.files.map((f) => f.id));
      d.openTabs = openTabs.filter((t) => typeof t === "string" && ids.has(t));
      d.activeTab = activeTab && ids.has(activeTab) ? activeTab : d.openTabs[0];
    });
    return { index };
  });
}
