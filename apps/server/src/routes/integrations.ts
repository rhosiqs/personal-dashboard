import type { FastifyInstance } from "fastify";
import { CalendarColor, type TTTaskInput } from "@pd/shared";
import type { Store } from "../store/store.js";
import { CalendarService, maskUrl, normaliseUrl } from "../calendar/service.js";
import { TickTickClient, TickTickError } from "../ticktick/client.js";

const MAX_RANGE_MS = 62 * 86_400_000;

export function registerCalendarRoutes(app: FastifyInstance, store: Store, cal: CalendarService) {
  app.get<{ Querystring: { from?: string; to?: string } }>("/api/calendar/events", async (req, reply) => {
    const from = new Date(req.query.from ?? "");
    const to = new Date(req.query.to ?? "");
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
      return reply.code(400).send({ error: "from and to must be ISO dates, from < to" });
    }
    if (to.getTime() - from.getTime() > MAX_RANGE_MS) return reply.code(400).send({ error: "Range is limited to 62 days" });
    return cal.events(from, to);
  });

  app.post("/api/calendar/refresh", async () => { cal.clear(); return { ok: true }; });

  /** Masked view of saved addresses (the URLs themselves never leave the server). */
  app.get("/api/calendar/sources", async () => {
    const urls = store.getSecrets().icalUrls;
    return store.get("settings").calendarSources.map((s) => ({ id: s.id, hasUrl: !!urls[s.id], urlMasked: urls[s.id] ? maskUrl(urls[s.id]) : "", feedColor: cal.cachedFeedColor(s.id) }));
  });

  app.post<{ Body: { label?: string; color?: string; url?: string } }>("/api/calendar/sources", async (req, reply) => {
    const { label, color, url } = req.body ?? {};
    const c = CalendarColor.safeParse(color ?? "feed");
    if (!label?.trim() || !c.success || !url) return reply.code(400).send({ error: "Label, colour and address are required" });
    let u: string;
    try { u = normaliseUrl(url); } catch { return reply.code(400).send({ error: "That is not a valid https address" }); }
    const settings = await cal.addSource(label.trim().slice(0, 80), c.data, u);
    return { settings };
  });

  app.put<{ Params: { id: string }; Body: { label?: string; color?: string; enabled?: boolean; url?: string } }>(
    "/api/calendar/sources/:id",
    async (req, reply) => {
      const id = req.params.id;
      if (!store.get("settings").calendarSources.some((s) => s.id === id)) return reply.code(404).send({ error: "Not found" });
      const { label, color, enabled, url } = req.body ?? {};
      if (color !== undefined && !CalendarColor.safeParse(color).success) return reply.code(400).send({ error: "Bad colour" });
      if (url) {
        let u: string;
        try { u = normaliseUrl(url); } catch { return reply.code(400).send({ error: "That is not a valid https address" }); }
        await store.updateSecrets((s) => { s.icalUrls[id] = u; });
      }
      const settings = await store.update("settings", (d) => {
        const s = d.calendarSources.find((x) => x.id === id)!;
        if (label?.trim()) s.label = label.trim().slice(0, 80);
        if (color) s.color = CalendarColor.parse(color);
        if (typeof enabled === "boolean") s.enabled = enabled;
      });
      cal.clear();
      return { settings };
    },
  );

  /** New order of the sources (Settings list, drag to reorder). Unknown ids are ignored; missing ones keep their place at the end. */
  app.put<{ Body: { ids?: unknown } }>("/api/calendar/sources-order", async (req, reply) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string")) return reply.code(400).send({ error: "ids must be a list of source ids" });
    const settings = await store.update("settings", (d) => {
      const pos = (id: string) => { const i = (ids as string[]).indexOf(id); return i < 0 ? Infinity : i; };
      d.calendarSources = [...d.calendarSources].sort((a, b) => { const x = pos(a.id), y = pos(b.id); return x === y ? 0 : x < y ? -1 : 1; });
    });
    return { settings };
  });

  app.delete<{ Params: { id: string } }>("/api/calendar/sources/:id", async (req) => {
    const id = req.params.id;
    await store.updateSecrets((s) => { delete s.icalUrls[id]; });
    const settings = await store.update("settings", (d) => { d.calendarSources = d.calendarSources.filter((s) => s.id !== id); });
    cal.clear();
    return { settings };
  });

  /** Test a saved source, or an address typed into the Add form (body.url). */
  app.post<{ Params: { id: string }; Body: { url?: string } }>("/api/calendar/sources/:id/test", async (req, reply) => {
    let url = store.getSecrets().icalUrls[req.params.id];
    if (req.body?.url) {
      try { url = normaliseUrl(req.body.url); } catch { return reply.code(400).send({ error: "That is not a valid https address" }); }
    }
    if (!url) return reply.code(404).send({ error: "No address saved" });
    return cal.test(url);
  });
}

function ttError(e: unknown, reply: import("fastify").FastifyReply) {
  if (e instanceof TickTickError) return reply.code(e.status >= 400 && e.status < 600 ? e.status : 502).send({ error: e.message });
  throw e;
}

export function registerTickTickRoutes(app: FastifyInstance, store: Store, tt: TickTickClient) {
  const tz = () => store.get("settings").timezone;

  app.get("/api/ticktick/status", async () => {
    const tok = store.getSecrets().ticktick;
    const c = tt.credentials();
    return {
      connected: !!tok,
      configured: !!c,
      scope: tok?.scope,
      expiresAt: tok?.expiresAt,
      needsReconnect: tt.needsReconnect || (!!tok?.expiresAt && new Date(tok.expiresAt) < new Date()),
      clientId: c?.clientId,
      redirectUri: c?.redirectUri,
      credentialsSource: c?.source ?? "none",
      lastSync: tt.lastSync,
    };
  });

  /** Save app credentials into secrets (used ahead of .env). The secret is write-only. */
  app.put<{ Body: { clientId?: string; clientSecret?: string; redirectUri?: string } }>("/api/ticktick/app", async (req, reply) => {
    const { clientId, clientSecret, redirectUri } = req.body ?? {};
    const cur = tt.credentials();
    const next = {
      clientId: clientId?.trim() || cur?.clientId || "",
      clientSecret: clientSecret?.trim() || cur?.clientSecret || "",
      redirectUri: redirectUri?.trim() || cur?.redirectUri || "",
    };
    if (!next.clientId || !next.clientSecret || !next.redirectUri) return reply.code(400).send({ error: "Client ID, client secret and redirect URL are required" });
    await store.updateSecrets((s) => { s.ticktickApp = next; });
    return { ok: true };
  });

  app.get("/api/ticktick/auth/start", async (_req, reply) => {
    try { return reply.redirect(tt.authorizeUrl()); } catch (e) { return ttError(e, reply); }
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>("/api/ticktick/auth/callback", async (req, reply) => {
    if (req.query.error) return reply.redirect("/settings?section=ticktick&ticktick=denied");
    if (!tt.checkState(req.query.state) || !req.query.code) return reply.redirect("/settings?section=ticktick&ticktick=badstate");
    try {
      await tt.exchangeCode(req.query.code);
      return reply.redirect("/settings?section=ticktick&ticktick=connected");
    } catch {
      return reply.redirect("/settings?section=ticktick&ticktick=failed");
    }
  });

  app.post("/api/ticktick/disconnect", async () => { await tt.disconnect(); return { ok: true }; });

  app.get("/api/ticktick/projects", async (_req, reply) => {
    try { return (await tt.projects()).projects; } catch (e) { return ttError(e, reply); }
  });

  app.get<{ Querystring: { includeCompletedToday?: string; refresh?: string } }>("/api/ticktick/tasks", async (req, reply) => {
    try {
      const r = await tt.tasks(req.query.refresh === "1", req.query.includeCompletedToday === "1", tz());
      return { tasks: r.tasks, projects: r.projects, inboxId: r.inboxId, syncedAt: tt.lastSync };
    } catch (e) { return ttError(e, reply); }
  });

  /** Focus sessions (TickTick Pomo and stopwatch) starting in [from, to); at most 400 days. */
  app.get<{ Querystring: { from?: string; to?: string; refresh?: string } }>("/api/ticktick/focus", async (req, reply) => {
    const from = new Date(req.query.from ?? ""), to = new Date(req.query.to ?? "");
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return reply.code(400).send({ error: "from and to must be ISO dates, from < to" });
    if (to.getTime() - from.getTime() > 400 * 86_400_000) return reply.code(400).send({ error: "Range is limited to 400 days" });
    try {
      const records = await tt.focus(from, to, req.query.refresh === "1");
      return { from: from.toISOString(), to: to.toISOString(), records, syncedAt: tt.focusSync };
    } catch (e) { return ttError(e, reply); }
  });

  app.post<{ Body: TTTaskInput }>("/api/ticktick/tasks", async (req, reply) => {
    try { return await tt.createTask(req.body ?? {}, tz()); } catch (e) { return ttError(e, reply); }
  });

  app.patch<{ Params: { projectId: string; taskId: string }; Body: TTTaskInput }>(
    "/api/ticktick/tasks/:projectId/:taskId",
    async (req, reply) => {
      try { return await tt.updateTask(req.params.projectId, req.params.taskId, req.body ?? {}, tz()); } catch (e) { return ttError(e, reply); }
    },
  );

  for (const action of ["complete", "uncomplete"] as const) {
    app.post<{ Params: { projectId: string; taskId: string } }>(`/api/ticktick/tasks/:projectId/:taskId/${action}`, async (req, reply) => {
      try {
        await tt[action](req.params.projectId, req.params.taskId);
        return { ok: true };
      } catch (e) { return ttError(e, reply); }
    });
  }

  app.delete<{ Params: { projectId: string; taskId: string } }>("/api/ticktick/tasks/:projectId/:taskId", async (req, reply) => {
    try { await tt.remove(req.params.projectId, req.params.taskId); return { ok: true }; } catch (e) { return ttError(e, reply); }
  });
}
