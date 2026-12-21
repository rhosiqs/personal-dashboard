import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { TimerPut, type DocName } from "@pd/shared";
import { ConflictError, ValidationError, type Store } from "../store/store.js";
import type { Config } from "../config.js";
import {
  createNotebookFile, deleteNotebookFile, NotebookError, readNotebookFile, updateNotebookFile,
} from "../store/notebook.js";

export { languageFor } from "../store/notebook.js";

function sendNotebookError(err: unknown, reply: FastifyReply) {
  if (err instanceof NotebookError) {
    return reply.code(err.status).send(err.current ? { error: err.message, current: err.current } : { error: err.message });
  }
  throw err;
}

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
    try {
      return await createNotebookFile(store, { name: req.body?.name, content: req.body?.content, draft: req.body?.draft === true });
    } catch (e) { return sendNotebookError(e, reply); }
  });

  app.get<{ Params: { id: string } }>("/api/notebook/files/:id", async (req, reply) => {
    try { return await readNotebookFile(store, req.params.id); } catch (e) { return sendNotebookError(e, reply); }
  });

  app.put<{ Params: { id: string }; Body: { name?: string; content?: string; draft?: boolean } }>(
    "/api/notebook/files/:id",
    async (req, reply) => {
      const id = req.params.id;
      if (!store.get("notebook").files.some((f) => f.id === id)) return reply.code(404).send({ error: "Not found" });
      const base = parseIfMatch(req);
      if (base === null) return reply.code(428).send({ error: "If-Match required" });
      try { return await updateNotebookFile(store, id, req.body ?? {}, base); } catch (e) { return sendNotebookError(e, reply); }
    },
  );

  app.delete<{ Params: { id: string } }>("/api/notebook/files/:id", async (req, reply) => {
    try { return await deleteNotebookFile(store, req.params.id); } catch (e) { return sendNotebookError(e, reply); }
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
