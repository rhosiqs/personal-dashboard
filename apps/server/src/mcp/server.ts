import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Store } from "../store/store.js";
import type { TickTickClient } from "../ticktick/client.js";
import type { Config } from "../config.js";
import { bearer, isTailnetRequest, newToken, tokenMatches } from "./access.js";
import { isValidationError, ToolError, tools, toolsByName, type Ctx } from "./tools.js";

/**
 * MCP endpoint (Streamable HTTP, stateless, JSON responses only) at POST /mcp.
 *
 * Dual-era: modern clients (2026-07-28: no handshake, protocol version in every request's _meta and in headers) and
 * legacy clients (2025-03-26 .. 2025-11-25: initialize handshake) are both served. No sessions are kept: the server
 * mints no Mcp-Session-Id, and there is no GET stream.
 *
 * Access: tailnet or loopback only (see access.ts), and a bearer token made in Settings > MCP.
 */
export const MODERN_VERSIONS = ["2026-07-28"] as const;
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
export const SUPPORTED_VERSIONS: string[] = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];
const META = {
  version: "io.modelcontextprotocol/protocolVersion",
  serverInfo: "io.modelcontextprotocol/serverInfo",
};

const ERR = {
  parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603,
  headerMismatch: -32020, unsupportedVersion: -32022,
};

const INSTRUCTIONS = [
  "Personal Dashboard: read and change the owner's sticky notes, notebook files, journal, TickTick tasks, quick links and project status board.",
  "Changes show on the dashboard right away. Text fields given to update tools replace the whole old text, so read first when appending.",
  "Times are ISO 8601; the dashboard's time zone applies to all-day task dates.",
].join(" ");

type Rpc = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
type Answer = { status: number; body?: unknown };

const rpcError = (id: unknown, code: number, message: string, data?: unknown) =>
  ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data !== undefined ? { data } : {}) } });

function inputSchema(schema: z.ZodObject) {
  const js = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}
let toolList: unknown[] | null = null;
function listTools() {
  toolList ??= tools.map((t) => ({
    name: t.name, title: t.title, description: t.description, inputSchema: inputSchema(t.input),
    annotations: { title: t.title, ...t.annotations },
  }));
  return toolList;
}

/** Decode the "=?base64?...?=" sentinel form of Mcp-Name / Mcp-Param-* values. */
export function decodeHeaderValue(v: string): string {
  const m = v.match(/^=\?base64\?(.*)\?=$/);
  return m ? Buffer.from(m[1], "base64").toString("utf8") : v;
}
const header = (req: FastifyRequest, name: string) => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

async function callTool(ctx: Ctx, params: Record<string, unknown>) {
  const name = params.name;
  const t = typeof name === "string" ? toolsByName.get(name) : undefined;
  if (!t) return { error: { code: ERR.invalidParams, message: `Unknown tool: ${String(name)}` } };
  const parsed = t.input.safeParse(params.arguments ?? {});
  const fail = (text: string) => ({ result: { content: [{ type: "text", text }], isError: true } });
  if (!parsed.success) {
    return fail(`Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`);
  }
  try {
    const out = await t.run(parsed.data as never, ctx);
    const structured = out && typeof out === "object" && !Array.isArray(out) ? out as Record<string, unknown> : { result: out };
    return { result: { content: [{ type: "text", text: JSON.stringify(structured, null, 2) }], structuredContent: structured, isError: false } };
  } catch (e) {
    if (e instanceof ToolError) return fail(e.message);
    if (isValidationError(e)) return fail(`Rejected by the dashboard: ${e.issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`);
    throw e;
  }
}

export async function handleMcp(req: FastifyRequest, ctx: Ctx, cfg: Config): Promise<Answer> {
  const msg = req.body as Rpc | Rpc[] | undefined;
  if (Array.isArray(msg)) return { status: 400, body: rpcError(null, ERR.invalidRequest, "Batches are not supported; send one message per request") };
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    // A JSON-RPC response from the client (legacy) needs no answer; anything else is malformed.
    if (msg && typeof msg === "object" && msg.jsonrpc === "2.0" && msg.method === undefined && ("result" in msg || "error" in msg)) return { status: 202 };
    return { status: 400, body: rpcError(null, ERR.invalidRequest, "Invalid JSON-RPC message") };
  }
  const { id, method } = msg;
  const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Record<string, unknown>;
  const isNotification = id === undefined;
  const meta = (params._meta && typeof params._meta === "object" ? params._meta : {}) as Record<string, unknown>;
  const bodyVersion = typeof meta[META.version] === "string" ? meta[META.version] as string : undefined;
  const headerVersion = header(req, "mcp-protocol-version");
  const modern = bodyVersion !== undefined || (headerVersion !== undefined && (MODERN_VERSIONS as readonly string[]).includes(headerVersion));
  const serverInfo = { name: "personal-dashboard", title: "Personal Dashboard", version: cfg.version };

  if (modern) {
    // ---- 2026-07-28 and later: stateless, headers mirror the body ----------------------
    if (!headerVersion) return { status: 400, body: rpcError(id, ERR.headerMismatch, "Header mismatch: MCP-Protocol-Version header is missing") };
    if (bodyVersion === undefined) return { status: 400, body: rpcError(id, ERR.headerMismatch, `Header mismatch: _meta.${META.version} is missing`) };
    if (headerVersion !== bodyVersion) {
      return { status: 400, body: rpcError(id, ERR.headerMismatch, `Header mismatch: MCP-Protocol-Version '${headerVersion}' does not match body '${bodyVersion}'`) };
    }
    if (!(MODERN_VERSIONS as readonly string[]).includes(bodyVersion)) {
      return { status: 400, body: rpcError(id, ERR.unsupportedVersion, "Unsupported protocol version", { supported: SUPPORTED_VERSIONS, requested: bodyVersion }) };
    }
    const hMethod = header(req, "mcp-method");
    if (hMethod === undefined) return { status: 400, body: rpcError(id, ERR.headerMismatch, "Header mismatch: Mcp-Method header is missing") };
    if (hMethod !== method) return { status: 400, body: rpcError(id, ERR.headerMismatch, `Header mismatch: Mcp-Method '${hMethod}' does not match body '${method}'`) };
    if (method === "tools/call") {
      const hName = header(req, "mcp-name");
      if (hName === undefined) return { status: 400, body: rpcError(id, ERR.headerMismatch, "Header mismatch: Mcp-Name header is missing") };
      if (decodeHeaderValue(hName) !== params.name) {
        return { status: 400, body: rpcError(id, ERR.headerMismatch, "Header mismatch: Mcp-Name does not match params.name") };
      }
    }
    if (isNotification) return { status: 202 };
    const done = (result: Record<string, unknown>) => ({
      status: 200,
      body: { jsonrpc: "2.0", id, result: { resultType: "complete", ...result, _meta: { [META.serverInfo]: serverInfo } } },
    });
    switch (method) {
      case "server/discover":
        return done({
          supportedVersions: SUPPORTED_VERSIONS, capabilities: { tools: {} }, instructions: INSTRUCTIONS,
          ttlMs: 3_600_000, cacheScope: "private",
        });
      case "tools/list":
        return done({ tools: listTools(), ttlMs: 3_600_000, cacheScope: "private" });
      case "tools/call": {
        const r = await callTool(ctx, params);
        if ("error" in r) return { status: 200, body: rpcError(id, r.error!.code, r.error!.message) };
        return done(r.result);
      }
      default:
        return { status: 404, body: rpcError(id, ERR.methodNotFound, `Method not found: ${method}`) };
    }
  }

  // ---- legacy (initialize handshake), served without sessions ------------------------------
  if (headerVersion !== undefined && !(LEGACY_VERSIONS as readonly string[]).includes(headerVersion) && method !== "initialize") {
    return { status: 400, body: rpcError(id, ERR.invalidRequest, `Unsupported MCP-Protocol-Version: ${headerVersion}. Supported: ${SUPPORTED_VERSIONS.join(", ")}`) };
  }
  if (isNotification) return { status: 202 };
  const ok = (result: unknown) => ({ status: 200, body: { jsonrpc: "2.0", id, result } });
  switch (method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const version = (LEGACY_VERSIONS as readonly string[]).includes(asked) ? asked : LEGACY_VERSIONS[0];
      return ok({ protocolVersion: version, capabilities: { tools: { listChanged: false } }, serverInfo, instructions: INSTRUCTIONS });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: listTools() });
    case "tools/call": {
      const r = await callTool(ctx, params);
      return "error" in r ? { status: 200, body: rpcError(id, r.error!.code, r.error!.message) } : ok(r.result);
    }
    case "resources/list": return ok({ resources: [] });
    case "resources/templates/list": return ok({ resourceTemplates: [] });
    case "prompts/list": return ok({ prompts: [] });
    default:
      return { status: 200, body: rpcError(id, ERR.methodNotFound, `Method not found: ${method}`) };
  }
}

/** Refuse anything that is not from the tailnet, or lacks the token. Returns true when the request was answered. */
function gate(req: FastifyRequest, reply: FastifyReply, store: Store, failures: { n: number; until: number }): boolean {
  if (!isTailnetRequest(req)) { void reply.code(403).send(rpcError(null, ERR.invalidRequest, "MCP is only available on the tailnet")); return true; }
  if (!store.getSecrets().mcp) { void reply.code(403).send(rpcError(null, ERR.invalidRequest, "MCP access is off. Create a token in Settings > MCP.")); return true; }
  if (Date.now() < failures.until) { void reply.code(429).send(rpcError(null, ERR.invalidRequest, "Too many wrong tokens. Wait a minute.")); return true; }
  if (!tokenMatches(store, bearer(req))) {
    failures.n += 1;
    if (failures.n >= 10) { failures.until = Date.now() + 60_000; failures.n = 0; }
    void reply.code(401).header("www-authenticate", 'Bearer realm="personal-dashboard-mcp"').send(rpcError(null, ERR.invalidRequest, "Bearer token required"));
    return true;
  }
  failures.n = 0;
  return false;
}

export function registerMcp(app: FastifyInstance, store: Store, ticktick: TickTickClient, cfg: Config) {
  const failures = { n: 0, until: 0 };
  const ctx: Ctx = { store, ticktick };

  // Checked before the body is read, so nobody off the tailnet or without the token gets anything parsed.
  app.addHook("onRequest", async (req, reply) => {
    if (req.url.split("?")[0] !== "/mcp") return;
    if (gate(req, reply, store, failures)) return reply;
  });

  app.post("/mcp", { bodyLimit: 3 * 1024 * 1024 }, async (req, reply) => {
    reply.header("cache-control", "no-store");
    let ans: Answer;
    try { ans = await handleMcp(req, ctx, cfg); } catch (e) {
      const id = (req.body as Rpc | undefined)?.id;
      return reply.code(500).send(rpcError(id, ERR.internal, `Server error: ${(e as Error).message.slice(0, 200)}`));
    }
    if (ans.body === undefined) return reply.code(ans.status).send();
    return reply.code(ans.status).type("application/json").send(ans.body);
  });
  for (const method of ["GET", "DELETE", "PUT", "PATCH"] as const) {
    app.route({
      method, url: "/mcp",
      handler: async (_req, reply) => reply.code(405).header("allow", "POST").send(rpcError(null, ERR.invalidRequest, "Use POST")),
    });
  }

  // ---- token management, behind the dashboard's own login (all /api/ routes) ---------------------
  app.get("/api/mcp/status", async (req) => {
    const m = store.getSecrets().mcp;
    return { enabled: !!m, hint: m?.hint, createdAt: m?.createdAt, path: "/mcp", tailnetRequest: isTailnetRequest(req) };
  });
  app.post("/api/mcp/token", async () => {
    const t = newToken();
    const createdAt = new Date().toISOString();
    await store.updateSecrets((s) => { s.mcp = { tokenHash: t.hash, hint: t.hint, createdAt }; });
    return { token: t.token, hint: t.hint, createdAt };
  });
  app.delete("/api/mcp/token", async () => {
    await store.updateSecrets((s) => { delete s.mcp; });
    return { ok: true };
  });
}
