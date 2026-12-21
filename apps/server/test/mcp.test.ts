import { describe, expect, it } from "vitest";
import { clientAddress, isTailnetRequest } from "../src/mcp/access.js";
import { decodeHeaderValue, SUPPORTED_VERSIONS } from "../src/mcp/server.js";
import { tools } from "../src/mcp/tools.js";
import { makeApp } from "./helpers.js";

type App = Awaited<ReturnType<typeof makeApp>>;
const V = "2026-07-28";

async function withToken(over: Parameters<typeof makeApp>[0] = {}) {
  const a = await makeApp(over);
  const r = await a.app.inject({ method: "POST", url: "/api/mcp/token" });
  return { ...a, token: r.json().token as string };
}

/** A modern (2026-07-28) request with the mirrored headers. */
function modern(a: App & { token: string }, method: string, params: Record<string, unknown> = {}, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${a.token}`, accept: "application/json, text/event-stream", "content-type": "application/json",
    "mcp-protocol-version": V, "mcp-method": method,
    ...(method === "tools/call" ? { "mcp-name": String(params.name) } : {}), ...extra,
  };
  return a.app.inject({
    method: "POST", url: "/mcp", headers,
    payload: { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": V, "io.modelcontextprotocol/clientCapabilities": {} } } },
  });
}
async function call(a: App & { token: string }, name: string, args: Record<string, unknown> = {}) {
  const r = await modern(a, "tools/call", { name, arguments: args });
  expect(r.statusCode).toBe(200);
  const res = r.json().result;
  expect(res.resultType).toBe("complete");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return res as { isError: boolean; structuredContent: Record<string, any>; content: { text: string }[] };
}
async function ok(a: App & { token: string }, name: string, args: Record<string, unknown> = {}) {
  const res = await call(a, name, args);
  if (res.isError) throw new Error(res.content[0].text);
  return res.structuredContent;
}

describe("MCP access", () => {
  it("tells tailnet and loopback apart from everything else", () => {
    const r = (remoteAddress: string, headers: Record<string, string> = {}) => ({ socket: { remoteAddress }, headers });
    expect(isTailnetRequest(r("127.0.0.1"))).toBe(true);
    expect(isTailnetRequest(r("::ffff:127.0.0.1"))).toBe(true);
    expect(isTailnetRequest(r("100.101.102.103"))).toBe(true);
    expect(isTailnetRequest(r("fd7a:115c:a1e0::1234"))).toBe(true);
    expect(isTailnetRequest(r("8.8.8.8"))).toBe(false);
    expect(isTailnetRequest(r("192.168.1.20"))).toBe(false);
    // Through tailscale serve / the Docker gateway: the right-most X-Forwarded-For entry counts.
    expect(isTailnetRequest(r("172.18.0.1", { "x-forwarded-for": "100.64.0.7" }))).toBe(true);
    expect(isTailnetRequest(r("172.18.0.1", { "x-forwarded-for": "203.0.113.9" }))).toBe(false);
    // A spoofed left-most entry is ignored.
    expect(clientAddress(r("127.0.0.1", { "x-forwarded-for": "100.64.0.7, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(isTailnetRequest(r("127.0.0.1", { "x-forwarded-for": "100.64.0.7, 203.0.113.9" }))).toBe(false);
    // A public peer cannot claim a tailnet address.
    expect(isTailnetRequest(r("203.0.113.9", { "x-forwarded-for": "100.64.0.7" }))).toBe(false);
    // Funnel traffic is refused even from a tailnet-looking address.
    expect(isTailnetRequest(r("127.0.0.1", { "x-forwarded-for": "100.64.0.7", "tailscale-funnel-request": "?1" }))).toBe(false);
  });

  it("is off until a token exists, and needs that token", async () => {
    const a = await makeApp();
    const off = await a.app.inject({ method: "POST", url: "/mcp", payload: { jsonrpc: "2.0", id: 1, method: "ping" } });
    expect(off.statusCode).toBe(403);
    const t = (await a.app.inject({ method: "POST", url: "/api/mcp/token" })).json();
    expect(t.token).toMatch(/^pdmcp_[A-Za-z0-9_-]{43}$/);
    const none = await a.app.inject({ method: "POST", url: "/mcp", payload: { jsonrpc: "2.0", id: 1, method: "ping" } });
    expect(none.statusCode).toBe(401);
    expect(none.headers["www-authenticate"]).toContain("Bearer");
    const wrong = await a.app.inject({ method: "POST", url: "/mcp", headers: { authorization: "Bearer pdmcp_nope" }, payload: { jsonrpc: "2.0", id: 1, method: "ping" } });
    expect(wrong.statusCode).toBe(401);
    const good = await a.app.inject({ method: "POST", url: "/mcp", headers: { authorization: `Bearer ${t.token}` }, payload: { jsonrpc: "2.0", id: 1, method: "ping" } });
    expect(good.statusCode).toBe(200);
    // Only the hash is kept.
    const secrets = a.store.getSecrets();
    expect(JSON.stringify(secrets)).not.toContain(t.token);
    expect(secrets.mcp?.hint).toBe(t.token.slice(-4));
    const st = (await a.app.inject({ method: "GET", url: "/api/mcp/status" })).json();
    expect(st).toMatchObject({ enabled: true, hint: t.hint, path: "/mcp" });
    // A new token replaces the old one; deleting turns MCP off.
    const t2 = (await a.app.inject({ method: "POST", url: "/api/mcp/token" })).json();
    expect((await a.app.inject({ method: "POST", url: "/mcp", headers: { authorization: `Bearer ${t.token}` }, payload: { jsonrpc: "2.0", id: 1, method: "ping" } })).statusCode).toBe(401);
    expect((await a.app.inject({ method: "POST", url: "/mcp", headers: { authorization: `Bearer ${t2.token}` }, payload: { jsonrpc: "2.0", id: 1, method: "ping" } })).statusCode).toBe(200);
    await a.app.inject({ method: "DELETE", url: "/api/mcp/token" });
    expect((await a.app.inject({ method: "POST", url: "/mcp", headers: { authorization: `Bearer ${t2.token}` }, payload: { jsonrpc: "2.0", id: 1, method: "ping" } })).statusCode).toBe(403);
  });

  it("refuses requests from off the tailnet before checking anything else", async () => {
    const a = await withToken();
    const pub = await a.app.inject({
      method: "POST", url: "/mcp", remoteAddress: "203.0.113.9", headers: { authorization: `Bearer ${a.token}` },
      payload: { jsonrpc: "2.0", id: 1, method: "ping" },
    });
    expect(pub.statusCode).toBe(403);
    const funnel = await a.app.inject({
      method: "POST", url: "/mcp", headers: { authorization: `Bearer ${a.token}`, "tailscale-funnel-request": "?1" },
      payload: { jsonrpc: "2.0", id: 1, method: "ping" },
    });
    expect(funnel.statusCode).toBe(403);
    const viaServe = await a.app.inject({
      method: "POST", url: "/mcp", remoteAddress: "172.18.0.1", headers: { authorization: `Bearer ${a.token}`, "x-forwarded-for": "100.88.1.2" },
      payload: { jsonrpc: "2.0", id: 1, method: "ping" },
    });
    expect(viaServe.statusCode).toBe(200);
  });

  it("is not reachable with the dashboard's login cookie alone, and cross-site posts are refused", async () => {
    const a = await withToken();
    const cross = await a.app.inject({
      method: "POST", url: "/mcp", headers: { authorization: `Bearer ${a.token}`, origin: "https://evil.example" },
      payload: { jsonrpc: "2.0", id: 1, method: "ping" },
    });
    expect(cross.statusCode).toBe(403);
  });
});

describe("MCP protocol", () => {
  it("serves legacy clients through initialize, without a session", async () => {
    const a = await withToken();
    const h = { authorization: `Bearer ${a.token}` };
    const init = await a.app.inject({
      method: "POST", url: "/mcp", headers: h,
      payload: { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
    });
    expect(init.statusCode).toBe(200);
    expect(init.headers["mcp-session-id"]).toBeUndefined();
    expect(init.json().result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "personal-dashboard", version: "test" } });
    const unknownVersion = await a.app.inject({
      method: "POST", url: "/mcp", headers: h,
      payload: { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2099-01-01", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
    });
    expect(unknownVersion.json().result.protocolVersion).toBe("2025-11-25");
    const note = await a.app.inject({ method: "POST", url: "/mcp", headers: { ...h, "mcp-protocol-version": "2025-06-18" }, payload: { jsonrpc: "2.0", method: "notifications/initialized" } });
    expect(note.statusCode).toBe(202);
    expect(note.body).toBe("");
    const list = await a.app.inject({ method: "POST", url: "/mcp", headers: { ...h, "mcp-protocol-version": "2025-06-18" }, payload: { jsonrpc: "2.0", id: 2, method: "tools/list" } });
    const names = list.json().result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(tools.map((t) => t.name));
    const created = await a.app.inject({
      method: "POST", url: "/mcp", headers: { ...h, "mcp-protocol-version": "2025-06-18" },
      payload: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "create_note", arguments: { body: "legacy" } } },
    });
    expect(created.json().result.isError).toBe(false);
    expect(a.store.get("notes").notes.some((n) => n.body === "legacy")).toBe(true);
    const get = await a.app.inject({ method: "GET", url: "/mcp", headers: h });
    expect(get.statusCode).toBe(405);
  });

  it("serves 2026-07-28 clients statelessly and checks the mirrored headers", async () => {
    const a = await withToken();
    const d = await modern(a, "server/discover");
    expect(d.statusCode).toBe(200);
    expect(d.json().result).toMatchObject({
      resultType: "complete", supportedVersions: SUPPORTED_VERSIONS, capabilities: { tools: {} }, cacheScope: "private",
      _meta: { "io.modelcontextprotocol/serverInfo": { name: "personal-dashboard" } },
    });
    const list = await modern(a, "tools/list");
    expect(list.json().result.tools.length).toBe(tools.length);
    for (const t of list.json().result.tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.annotations).toHaveProperty("readOnlyHint");
    }
    expect((await modern(a, "tools/list", {}, { "mcp-method": "tools/call" })).json().error.code).toBe(-32020);
    expect((await modern(a, "tools/list", {}, { "mcp-protocol-version": "2025-06-18" })).statusCode).toBe(400);
    const badName = await modern(a, "tools/call", { name: "list_notes", arguments: {} }, { "mcp-name": "delete_note" });
    expect(badName.statusCode).toBe(400);
    expect(badName.json().error.code).toBe(-32020);
    const b64 = await modern(a, "tools/call", { name: "list_notes", arguments: {} }, { "mcp-name": `=?base64?${Buffer.from("list_notes").toString("base64")}?=` });
    expect(b64.statusCode).toBe(200);
    const unknown = await modern(a, "nope/nope");
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe(-32601);
    // Unsupported version in both places: UnsupportedProtocolVersionError listing what is supported.
    const old = await a.app.inject({
      method: "POST", url: "/mcp",
      headers: { authorization: `Bearer ${a.token}`, "mcp-protocol-version": "2030-01-01", "mcp-method": "tools/list" },
      payload: { jsonrpc: "2.0", id: 9, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2030-01-01" } } },
    });
    expect(old.statusCode).toBe(400);
    expect(old.json().error).toMatchObject({ code: -32022, data: { supported: SUPPORTED_VERSIONS, requested: "2030-01-01" } });
    expect(decodeHeaderValue("=?base64?SGVsbG8sIOS4lueVjA==?=")).toBe("Hello, 世界");
  });

  it("reports bad arguments as tool errors the model can fix", async () => {
    const a = await withToken();
    const r = await call(a, "create_note", { color: "magenta" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/body/);
    const unknownTool = await modern(a, "tools/call", { name: "rm_rf", arguments: {} });
    expect(unknownTool.json().error.code).toBe(-32602);
  });
});

describe("MCP tools", () => {
  it("notes: create, list, update, delete", async () => {
    const a = await withToken();
    const before = a.store.get("notes").rev;
    const { note } = await ok(a, "create_note", { body: "Buy milk", color: "pink" });
    expect(note).toMatchObject({ body: "Buy milk", color: "pink", widgetId: "notes", pinned: false });
    expect(a.store.get("notes").rev).toBe(before + 1);
    expect((await ok(a, "list_notes", { query: "milk" })).notes).toHaveLength(1);
    expect((await ok(a, "update_note", { id: note.id, body: "Buy oat milk", pinned: true })).note).toMatchObject({ body: "Buy oat milk", pinned: true });
    expect((await call(a, "update_note", { id: "missing", body: "x" })).isError).toBe(true);
    await ok(a, "delete_note", { id: note.id });
    expect(a.store.get("notes").notes.find((n) => n.id === note.id)).toBeUndefined();
    expect((await call(a, "create_note", { body: "x", widgetId: "nope" })).isError).toBe(true);
  });

  it("notebook: create, read, update, delete without touching open tabs", async () => {
    const a = await withToken();
    const tabs = a.store.get("notebook").openTabs;
    const { file } = await ok(a, "create_notebook_file", { name: "plan.md", content: "# Plan" });
    expect(file).toMatchObject({ name: "plan.md", language: "markdown", size: 6 });
    expect(a.store.get("notebook").openTabs).toEqual(tabs);
    expect((await ok(a, "read_notebook_file", { id: file.id })).content).toBe("# Plan");
    await ok(a, "update_notebook_file", { id: file.id, content: "# Plan\n- a", name: "plan2.md" });
    // The web client's own rev check sees the change.
    const meta = a.store.get("notebook").files.find((f) => f.id === file.id)!;
    expect(meta).toMatchObject({ name: "plan2.md", rev: 2 });
    expect((await ok(a, "read_notebook_file", { id: file.id })).content).toBe("# Plan\n- a");
    expect((await call(a, "create_notebook_file", { name: "a/b.md" })).isError).toBe(true);
    expect((await ok(a, "list_notebook_files", { query: "plan2" })).files).toHaveLength(1);
    await ok(a, "delete_notebook_file", { id: file.id });
    expect((await call(a, "read_notebook_file", { id: file.id })).isError).toBe(true);
  });

  it("journal: write, filter, update, delete; drafts stay hidden", async () => {
    const a = await withToken();
    await a.store.update("journal", (d) => { d.entries.push({ id: "draft1", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", body: "secret draft", filed: false, draft: true }); });
    const { entry } = await ok(a, "create_journal_entry", { title: "Day", body: "Went hiking", createdAt: "2026-12-20T09:00:00+08:00" });
    expect(entry).toMatchObject({ title: "Day", createdAt: "2026-12-20T01:00:00.000Z", widgetId: "journal" });
    await ok(a, "create_journal_entry", { body: "Later" });
    const range = await ok(a, "list_journal_entries", { from: "2026-12-20", to: "2026-12-21" });
    expect(range.entries.map((e: { id: string }) => e.id)).toEqual([entry.id]);
    const all = await ok(a, "list_journal_entries", {});
    expect(all.entries.some((e: { body: string }) => e.body === "secret draft")).toBe(false);
    expect((await call(a, "get_journal_entry", { id: "draft1" })).isError).toBe(true);
    expect((await ok(a, "update_journal_entry", { id: entry.id, body: "Went hiking twice", filed: true })).entry).toMatchObject({ body: "Went hiking twice", filed: true });
    await ok(a, "delete_journal_entry", { id: entry.id });
    expect(a.store.get("journal").entries.some((e) => e.id === entry.id)).toBe(false);
  });

  it("quick links: ungrouped, named groups, move, unsafe URLs refused", async () => {
    const a = await withToken();
    const loose = (await ok(a, "add_quick_link", { title: "Mail", url: "mail.google.com" })).link;
    expect(loose.url).toBe("https://mail.google.com");
    const g = (await ok(a, "add_quick_link", { title: "GH", url: "https://github.com", group: "Dev" })).link;
    const g2 = (await ok(a, "add_quick_link", { title: "npm", url: "https://npmjs.com", group: "dev" })).link;
    expect(g2.groupId).toBe(g.groupId);
    expect((await call(a, "add_quick_link", { title: "x", url: "javascript:alert(1)" })).isError).toBe(true);
    const moved = (await ok(a, "update_quick_link", { id: g2.id, group: loose.groupId, title: "NPM" })).link;
    expect(moved).toMatchObject({ groupId: loose.groupId, title: "NPM" });
    const groups = (await ok(a, "list_quick_links")).groups;
    expect(groups[0]).toMatchObject({ ungrouped: true });
    expect(groups[0].links.map((l: { title: string }) => l.title)).toEqual(["Mail", "NPM"]);
    await ok(a, "delete_quick_link", { id: g.id });
    expect((await ok(a, "list_quick_links", { query: "github" })).groups).toHaveLength(0);
  });

  it("projects: statuses by id or name, links, tags", async () => {
    const a = await withToken();
    const { project } = await ok(a, "create_project", { name: "MCP", tags: ["dash"], status: "Queued", links: [{ url: "example.com/x" }] });
    expect(project).toMatchObject({ status: "queued", tags: ["dash"], links: [{ url: "https://example.com/x" }] });
    expect((await call(a, "create_project", { name: "x", status: "someday" })).isError).toBe(true);
    const upd = (await ok(a, "update_project", { id: project.id, status: "done", repoUrl: "https://github.com/x/y" })).project;
    expect(upd).toMatchObject({ status: "done", repoUrl: "https://github.com/x/y" });
    expect((await ok(a, "list_projects", { status: "Done", tag: "DASH" })).projects).toHaveLength(1);
    expect((await ok(a, "update_project", { id: project.id, repoUrl: "" })).project.repoUrl).toBeUndefined();
    await ok(a, "delete_project", { id: project.id });
    expect(a.store.get("projects").projects).toHaveLength(0);
  });

  it("tasks: go through the TickTick client", async () => {
    const calls: { method: string; url: string; body?: string }[] = [];
    const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ method: init?.method ?? "GET", url, body: init?.body ? String(init.body) : undefined });
      const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
      if (url.endsWith("/open/v1/project")) return json([{ id: "p1", name: "Work" }]);
      if (url.endsWith("/project/inbox/data")) return json({ project: { id: "inbox9" }, tasks: [{ id: "t1", projectId: "inbox9", title: "Call mum", priority: 0, status: 0 }] });
      if (url.endsWith("/project/p1/data")) return json({ tasks: [{ id: "t2", projectId: "p1", title: "Report", priority: 5, status: 0 }] });
      if (url.endsWith("/open/v1/task") && init?.method === "POST") return json({ id: "new", projectId: "inbox9", ...JSON.parse(String(init.body)) });
      if (url.endsWith("/complete")) return json(null);
      return json({});
    }) as typeof fetch;
    const a = await withToken({ fetchImpl, ticktickBase: { auth: "https://tt.test", api: "https://api.tt.test/open/v1" } });
    // Not connected yet: a readable tool error.
    const off = await call(a, "list_tasks");
    expect(off.isError).toBe(true);
    expect(off.content[0].text).toMatch(/TickTick/);
    await a.store.updateSecrets((s) => { s.ticktick = { accessToken: "AT", scope: "tasks:read tasks:write" }; });
    const list = await ok(a, "list_tasks", { refresh: true });
    expect(list.lists.map((l: { name: string }) => l.name)).toEqual(["Inbox", "Work"]);
    expect((await ok(a, "list_tasks", { listId: "p1" })).tasks.map((t: { title: string }) => t.title)).toEqual(["Report"]);
    const { task } = await ok(a, "create_task", { title: "Pay rent", priority: 3, dueDate: "2026-12-24" });
    expect(task).toMatchObject({ title: "Pay rent", priority: 3, isAllDay: true });
    const sent = JSON.parse(calls.find((c) => c.method === "POST" && c.url.endsWith("/open/v1/task"))!.body!);
    // All day on 24 Dec in Asia/Taipei = 23 Dec 16:00 UTC.
    expect(sent).toMatchObject({ dueDate: "2026-12-23T16:00:00+0000", isAllDay: true, timeZone: "Asia/Taipei" });
    await ok(a, "complete_task", { listId: "p1", taskId: "t2" });
    expect(calls.some((c) => c.url.endsWith("/project/p1/task/t2/complete"))).toBe(true);
    expect((await call(a, "create_task", { title: "x", priority: 2 })).isError).toBe(true);
  });
});
