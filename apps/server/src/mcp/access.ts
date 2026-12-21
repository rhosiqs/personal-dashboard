import crypto from "node:crypto";
import net from "node:net";
import type { FastifyRequest } from "fastify";
import type { Store } from "../store/store.js";

/**
 * The MCP endpoint answers only tailnet clients (and loopback, i.e. the server itself when not in Docker), never the public internet.
 * In Docker a direct call from the host comes from the gateway with no X-Forwarded-For and is refused on purpose: were
 * the port ever published beyond 127.0.0.1, LAN clients would look the same.
 *
 * The container publishes 127.0.0.1:8787 only, and `tailscale serve` proxies the tailnet port to it, so a request
 * reaches this process either from loopback or from a local proxy (the Docker gateway). For a request through a
 * local proxy the client is the right-most X-Forwarded-For entry: the one the proxy itself added (entries further
 * left are whatever the client sent and are ignored). Tailscale Funnel traffic carries Tailscale-Funnel-Request and
 * comes from public addresses; both are refused.
 */
const TAILNET_V4 = ["100.64.0.0", 10] as const; // Tailscale CGNAT range 100.64.0.0/10
const TAILNET_V6 = ["fd7a:115c:a1e0::", 48] as const; // Tailscale ULA range
const LOCAL_PROXY_V4: [string, number][] = [["127.0.0.0", 8], ["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16]];

const allowed = new net.BlockList();
allowed.addSubnet(TAILNET_V4[0], TAILNET_V4[1], "ipv4");
allowed.addSubnet(TAILNET_V6[0], TAILNET_V6[1], "ipv6");
allowed.addSubnet("127.0.0.0", 8, "ipv4");
allowed.addAddress("::1", "ipv6");

const localProxy = new net.BlockList();
for (const [a, p] of LOCAL_PROXY_V4) localProxy.addSubnet(a, p, "ipv4");
localProxy.addAddress("::1", "ipv6");

function norm(ip: string | undefined): { ip: string; family: "ipv4" | "ipv6" } | null {
  if (!ip) return null;
  let a = ip.trim().replace(/^\[|\]$/g, "");
  const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) a = mapped[1];
  // "1.2.3.4:5678" from some proxies
  const withPort = a.match(/^(\d+\.\d+\.\d+\.\d+):\d+$/);
  if (withPort) a = withPort[1];
  const v = net.isIP(a);
  return v === 4 ? { ip: a, family: "ipv4" } : v === 6 ? { ip: a, family: "ipv6" } : null;
}

/** The address the request really came from, as described above; null if it cannot be told. */
export function clientAddress(req: Pick<FastifyRequest, "headers"> & { socket: { remoteAddress?: string } }): string | null {
  const peer = norm(req.socket.remoteAddress);
  if (!peer) return null;
  if (!localProxy.check(peer.ip, peer.family)) return peer.ip;
  const xff = req.headers["x-forwarded-for"];
  const list = (Array.isArray(xff) ? xff.join(",") : xff ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!list.length) return peer.ip;
  const last = norm(list[list.length - 1]);
  return last ? last.ip : null;
}

export function isTailnetRequest(req: Pick<FastifyRequest, "headers"> & { socket: { remoteAddress?: string } }): boolean {
  if (req.headers["tailscale-funnel-request"] !== undefined) return false;
  const ip = norm(clientAddress(req) ?? undefined);
  return !!ip && allowed.check(ip.ip, ip.family);
}

// ---- token ---------------------------------------------------------------------

export const TOKEN_PREFIX = "pdmcp_";
export function hashToken(token: string) { return crypto.createHash("sha256").update(token, "utf8").digest("hex"); }

export function newToken() {
  const token = TOKEN_PREFIX + crypto.randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), hint: token.slice(-4) };
}

export function bearer(req: Pick<FastifyRequest, "headers">): string | undefined {
  const h = req.headers.authorization;
  const m = typeof h === "string" ? h.match(/^Bearer\s+(\S+)\s*$/i) : null;
  return m?.[1];
}

export function tokenMatches(store: Store, token: string | undefined): boolean {
  const want = store.getSecrets().mcp?.tokenHash;
  if (!want || !token) return false;
  const a = Buffer.from(hashToken(token), "hex");
  const b = Buffer.from(want, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
