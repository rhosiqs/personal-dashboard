import fs from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import type { Config } from "./config.js";
import { Store } from "./store/store.js";
import { registerAuth, seedLogin } from "./auth.js";
import { registerDocRoutes } from "./routes/docs.js";
import { registerImageRoutes, removeUnusedImages } from "./routes/images.js";
import { registerLinkInfoRoutes } from "./routes/linkinfo.js";
import { registerCalendarRoutes, registerTickTickRoutes } from "./routes/integrations.js";
import { CalendarService } from "./calendar/service.js";
import { TickTickClient } from "./ticktick/client.js";
import { hostPathsFromEnv, SystemMonitor } from "./system/monitor.js";
import { ProcessReader } from "./system/processes.js";
import { registerMcp } from "./mcp/server.js";
import { BackupService, backupFileName, buildBackup, WARNING } from "./backup/backup.js";

export type App = { app: FastifyInstance; store: Store; calendar: CalendarService; ticktick: TickTickClient; system: SystemMonitor };

export async function buildApp(cfg: Config, opts: { log?: (line: string) => void } = {}): Promise<App> {
  const store = new Store(cfg.dataDir, cfg.timezone);
  await store.init();

  // Seed from .env on first boot.
  const env = cfg.ticktickEnv;
  if (env && !store.getSecrets().ticktickApp) await store.updateSecrets((s) => { s.ticktickApp = env; });
  await seedLogin(store, cfg);

  const app = Fastify({
    logger: false, // we log method, path, status and timing only (no bodies, queries or headers)
    bodyLimit: 5 * 1024 * 1024,
    trustProxy: true,
  });

  const log = opts.log ?? ((l: string) => process.stdout.write(`${l}\n`));
  app.addHook("onResponse", async (req, reply) => {
    const p = req.url.split("?")[0];
    // The Server status widget polls every 1 to 2 s: log only its failures.
    if ((p === "/api/system" || p === "/api/system/processes") && reply.statusCode < 400) return;
    log(`${new Date().toISOString()} ${req.method} ${p} ${reply.statusCode} ${reply.elapsedTime.toFixed(0)}ms`);
  });

  // Block cross-site writes: Origin, when sent, must be this host or PUBLIC_URL.
  const publicHost = (() => { try { return new URL(cfg.publicUrl).host; } catch { return ""; } })();
  app.addHook("onRequest", async (req, reply) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
    const origin = req.headers.origin;
    const site = req.headers["sec-fetch-site"];
    if (site === "cross-site") return reply.code(403).send({ error: "Cross-site request refused" });
    if (!origin) return;
    let host = "";
    try { host = new URL(origin).host; } catch { /* invalid */ }
    const allowed = [req.headers.host, req.headers["x-forwarded-host"], publicHost].filter(Boolean);
    if (!allowed.includes(host)) return reply.code(403).send({ error: "Cross-site request refused" });
  });

  // Security headers for the app itself.
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-frame-options", "DENY");
    reply.header(
      "content-security-policy",
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    return payload;
  });

  registerAuth(app, store, cfg);
  registerDocRoutes(app, store, cfg);
  await registerImageRoutes(app, store);
  await registerLinkInfoRoutes(app, store);
  // Board images no element uses any more are removed a day later (at start-up and daily).
  void removeUnusedImages(store).catch(() => undefined);
  setInterval(() => { void removeUnusedImages(store).catch(() => undefined); }, 24 * 3600_000).unref();

  const calendar = new CalendarService(store, cfg.fetchImpl);
  await calendar.seed(cfg.icalSeed);
  registerCalendarRoutes(app, store, calendar);

  const ticktick = new TickTickClient(store, cfg, cfg.fetchImpl);
  registerTickTickRoutes(app, store, ticktick);

  // MCP endpoint for AI agents on the tailnet (token in Settings > MCP).
  registerMcp(app, store, ticktick, cfg);

  // Host statistics (Server status widget). Sampling runs only while someone is looking.
  const hostPaths = cfg.hostPaths ?? hostPathsFromEnv();
  const system = new SystemMonitor(hostPaths);
  app.get<{ Querystring: { since?: string } }>("/api/system", async (req, reply) => {
    reply.header("cache-control", "no-store");
    return system.get(Number(req.query.since) || 0);
  });
  // Read only on request, so only while a CPU or Memory detail is open.
  const processes = new ProcessReader(hostPaths);
  app.get("/api/system/processes", async (_req, reply) => {
    reply.header("cache-control", "no-store");
    return processes.get();
  });
  app.addHook("onClose", async () => { system.stop(); processes.stop(); });

  const backup = new BackupService(store, () => { calendar.clear(); ticktick.invalidate(); });
  app.get<{ Querystring: { secrets?: string } }>("/api/export", async (req, reply) => {
    const b = await buildBackup(store, { secrets: req.query.secrets !== "0" });
    reply.header("content-type", "application/json; charset=utf-8");
    reply.header("content-disposition", `attachment; filename="${backupFileName(store.get("settings").timezone)}"`);
    reply.header("cache-control", "no-store");
    return JSON.stringify(b, null, 2);
  });
  app.get("/api/backup/info", async () => ({ warning: WARNING, lastSnapshot: await backup.lastSnapshot() }));
  app.post("/api/import/preview", { bodyLimit: 300 * 1024 * 1024 }, async (req) => backup.preview(req.body));
  app.post<{ Body: { token?: string } }>("/api/import/apply", async (req, reply) => {
    try {
      return { ok: true, ...(await backup.apply(req.body?.token ?? "")) };
    } catch (e) {
      const st = (e as { status?: number }).status ?? 500;
      return reply.code(st).send({ error: (e as Error).message });
    }
  });
  app.post("/api/backup/restore-last", async (_req, reply) => {
    try { await backup.restoreLast(); return { ok: true }; } catch (e) {
      return reply.code((e as { status?: number }).status ?? 500).send({ error: (e as Error).message });
    }
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const code = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    // Never echo bodies; short messages only.
    reply.code(code).send({ error: code === 500 ? "Server error" : err.message });
    if (code === 500) log(`error: ${err.name}: ${err.message.slice(0, 200)}`);
  });

  // Built frontend.
  const webDir = cfg.webDir ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../web/dist");
  if (fs.existsSync(path.join(webDir, "index.html"))) {
    await app.register(fastifyStatic, {
      root: webDir, wildcard: false, index: ["index.html"],
      // The build writes .br and .gz copies; browsers that accept them get those.
      preCompressed: true, globIgnore: ["**/*.br", "**/*.gz"],
      // Files under assets/ have a content hash in their name, so they never change; the rest is checked on every load.
      cacheControl: false,
      setHeaders: (res, file) => {
        res.setHeader("cache-control", path.relative(webDir, file).startsWith(`assets${path.sep}`) ? "public, max-age=31536000, immutable" : "public, max-age=0");
        res.setHeader("vary", "accept-encoding");
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/") || req.method !== "GET") return reply.code(404).send({ error: "Not found" });
      return reply.type("text/html").sendFile("index.html");
    });
  }

  return { app, store, calendar, ticktick, system };
}
