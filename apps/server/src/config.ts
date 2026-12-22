import path from "node:path";

export type Config = {
  port: number;
  bind: string;
  dataDir: string;
  timezone: string;
  publicUrl: string;
  ticktickEnv?: { clientId: string; clientSecret: string; redirectUri: string };
  icalSeed: { label: string; url: string }[];
  loginPassword?: string;
  webDir?: string;
  version: string;
  /** Where the host's /proc, /sys and / are visible (Server status widget); default from HOST_PROC/HOST_SYS/HOST_ROOT. */
  hostPaths?: { proc: string; sys: string; root: string };
  /** Upstream overrides for tests. */
  ticktickBase?: { auth: string; api: string };
  fetchImpl?: typeof fetch;
};

export const APP_VERSION = "1.10.0";

export function loadConfig(env = process.env): Config {
  const publicUrl = (env.PUBLIC_URL ?? "http://127.0.0.1:8787").replace(/\/$/, "");
  // Placeholders copied from .env.example ("your-client-id") must not be seeded as real credentials.
  const real = (v?: string) => { const t = v?.trim(); return t && !/^your-|^changeme$|^<.*>$/i.test(t) ? t : undefined; };
  const cid = real(env.TICKTICK_CLIENT_ID);
  const secret = real(env.TICKTICK_CLIENT_SECRET);
  const icalSeed = (env.ICAL_URLS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((pair) => {
      const i = pair.indexOf("|");
      return i > 0 ? { label: pair.slice(0, i).trim(), url: pair.slice(i + 1).trim() } : { label: "Calendar", url: pair };
    });
  return {
    port: Number(env.PORT ?? 8787),
    bind: env.BIND ?? "127.0.0.1",
    dataDir: path.resolve(env.DATA_DIR ?? "/data"),
    timezone: env.TZ && env.TZ.includes("/") ? env.TZ : "Asia/Taipei",
    publicUrl,
    ticktickEnv: cid && secret
      ? { clientId: cid, clientSecret: secret, redirectUri: env.TICKTICK_REDIRECT_URI?.trim() || `${publicUrl}/api/ticktick/auth/callback` }
      : undefined,
    icalSeed,
    loginPassword: env.LOGIN_PASSWORD || undefined,
    webDir: env.WEB_DIR,
    version: APP_VERSION,
  };
}
