import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Store } from "./store/store.js";
import type { Config } from "./config.js";

const COOKIE = "pd_session";
const MAX_AGE_S = 60 * 60 * 24 * 30;

function sign(secret: string, payload: string) {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

export function makeSessionValue(secret: string, now = Date.now()) {
  const exp = String(Math.floor(now / 1000) + MAX_AGE_S);
  return `${exp}.${sign(secret, exp)}`;
}

export function verifySessionValue(secret: string, value: string | undefined, now = Date.now()) {
  if (!value) return false;
  const [exp, mac] = value.split(".");
  if (!exp || !mac) return false;
  const expected = sign(secret, exp);
  if (expected.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return false;
  return Number(exp) * 1000 > now;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function loginRequired(store: Store) {
  return store.get("settings").login.enabled && !!store.getSecrets().loginPasswordHash;
}

export function isAuthed(store: Store, req: FastifyRequest) {
  if (!loginRequired(store)) return true;
  return verifySessionValue(store.getSecrets().sessionSecret, parseCookies(req.headers.cookie)[COOKIE]);
}

function setCookie(reply: FastifyReply, cfg: Config, value: string, maxAge: number) {
  const secure = cfg.publicUrl.startsWith("https://") ? "; Secure" : "";
  reply.header("set-cookie", `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`);
}

const OPEN_PATHS = new Set(["/api/health", "/api/login", "/api/auth/status"]);

export function registerAuth(app: FastifyInstance, store: Store, cfg: Config) {
  app.addHook("onRequest", async (req, reply) => {
    const p = req.url.split("?")[0];
    if (!p.startsWith("/api/")) return;
    if (OPEN_PATHS.has(p)) return;
    if (!isAuthed(store, req)) return reply.code(401).send({ error: "login required" });
  });

  app.get("/api/auth/status", async (req) => ({ loginEnabled: loginRequired(store), authed: isAuthed(store, req) }));

  // Simple in-memory throttle for password attempts.
  let failures = 0;
  let lockedUntil = 0;
  app.post<{ Body: { password?: string } }>("/api/login", async (req, reply) => {
    if (!loginRequired(store)) return { ok: true };
    if (Date.now() < lockedUntil) return reply.code(429).send({ error: "Too many attempts. Wait a minute." });
    const hash = store.getSecrets().loginPasswordHash!;
    const ok = typeof req.body?.password === "string" && (await bcrypt.compare(req.body.password, hash));
    if (!ok) {
      failures += 1;
      if (failures >= 5) { lockedUntil = Date.now() + 60_000; failures = 0; }
      return reply.code(401).send({ error: "Wrong password. Try again." });
    }
    failures = 0;
    setCookie(reply, cfg, makeSessionValue(store.getSecrets().sessionSecret), MAX_AGE_S);
    return { ok: true };
  });

  app.post("/api/logout", async (_req, reply) => {
    setCookie(reply, cfg, "", 0);
    return { ok: true };
  });

  /** Turn login on (with a new password) or off. */
  app.put<{ Body: { enabled: boolean; password?: string } }>("/api/auth/password", async (req, reply) => {
    const { enabled, password } = req.body ?? ({} as { enabled: boolean });
    if (enabled) {
      if (typeof password !== "string" || password.length < 8) {
        return reply.code(400).send({ error: "Use at least 8 characters." });
      }
      const hash = await bcrypt.hash(password, 12);
      await store.updateSecrets((s) => { s.loginPasswordHash = hash; });
      const settings = await store.update("settings", (d) => { d.login.enabled = true; });
      setCookie(reply, cfg, makeSessionValue(store.getSecrets().sessionSecret), MAX_AGE_S);
      return { settings };
    }
    await store.updateSecrets((s) => { delete s.loginPasswordHash; });
    const settings = await store.update("settings", (d) => { d.login.enabled = false; });
    return { settings };
  });
}

export async function seedLogin(store: Store, cfg: Config) {
  if (!cfg.loginPassword) return;
  if (store.getSecrets().loginPasswordHash) return;
  const hash = await bcrypt.hash(cfg.loginPassword, 12);
  await store.updateSecrets((s) => { s.loginPasswordHash = hash; });
  await store.update("settings", (d) => { d.login.enabled = true; });
}
