import { describe, expect, it } from "vitest";
import { isoToTtDate, normaliseTask, ttDateToIso } from "../src/ticktick/client.js";
import { makeApp } from "./helpers.js";

type Call = { method: string; url: string; headers: Record<string, string>; body?: string };

function fakeTickTick(opts: { rateLimitOnce?: boolean; tokenStatus?: number } = {}) {
  const calls: Call[] = [];
  let limited = !opts.rateLimitOnce;
  const tasks: Record<string, unknown>[] = [
    { id: "t1", projectId: "inbox99", title: "Inbox thing", priority: 0, status: 0 },
    { id: "t2", projectId: "p1", title: "Paper", priority: 5, status: 0, dueDate: "2026-12-17T03:00:00+0000", tags: ["work"], items: [{ id: "i", title: "sub", status: 1 }] },
  ];
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ method: init?.method ?? "GET", url, headers, body: init?.body ? String(init.body) : undefined });
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
    if (url.endsWith("/oauth/token")) return opts.tokenStatus ? json({}, opts.tokenStatus) : json({ access_token: "AT", scope: "tasks:read tasks:write" });
    if (!limited) { limited = true; return new Response("", { status: 429, headers: { "retry-after": "0" } }); }
    if (url.endsWith("/open/v1/project")) return json([{ id: "p1", name: "Work" }, { id: "n1", name: "Notes", kind: "NOTE" }]);
    if (url.endsWith("/project/inbox/data")) return json({ project: { id: "inbox99", name: "Inbox" }, tasks: tasks.filter((t) => t.projectId === "inbox99") });
    if (url.endsWith("/project/p1/data")) return json({ project: { id: "p1" }, tasks: tasks.filter((t) => t.projectId === "p1") });
    if (url.endsWith("/open/v1/task") && init?.method === "POST") return json({ id: "new", projectId: "inbox99", ...JSON.parse(String(init.body)) });
    if (/\/open\/v1\/task\/t2$/.test(url)) return json({ ...tasks[1], ...JSON.parse(String(init!.body)) });
    if (url.endsWith("/open/v1/task/move")) return json([{ id: "t2", etag: "e" }]);
    if (url.endsWith("/project/p1/task/t2")) return json(tasks[1]);
    if (url.endsWith("/complete")) return json(null);
    if (init?.method === "DELETE") return new Response("", { status: 200 });
    return json({}, 404);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const ttCfg = (fetchImpl: typeof fetch) => ({
  fetchImpl,
  ticktickEnv: { clientId: "CID", clientSecret: "SECRET", redirectUri: "http://dash.test/api/ticktick/auth/callback" },
  ticktickBase: { auth: "https://tt.test", api: "https://api.tt.test/open/v1" },
});

describe("TickTick dates and normaliser", () => {
  it("converts both ways", () => {
    expect(ttDateToIso("2019-11-13T03:00:00+0000")).toBe("2019-11-13T03:00:00.000Z");
    expect(isoToTtDate("2026-12-17T10:00:00+08:00")).toBe("2026-12-17T02:00:00+0000");
    const t = normaliseTask({ id: "a", projectId: "p", priority: 7, status: 2, items: [{ id: "i", status: 1 }] });
    expect(t.priority).toBe(0);
    expect(t.status).toBe("completed");
    expect(t.items[0].done).toBe(true);
  });
});

describe("TickTick OAuth and API", () => {
  it("authorize URL has state; callback checks state, exchanges code with Basic auth, stores token server-side only", async () => {
    const { calls, fetchImpl } = fakeTickTick();
    const { app, store } = await makeApp(ttCfg(fetchImpl));
    const start = await app.inject({ url: "/api/ticktick/auth/start" });
    expect(start.statusCode).toBe(302);
    const loc = new URL(String(start.headers.location));
    expect(loc.origin + loc.pathname).toBe("https://tt.test/oauth/authorize");
    expect(loc.searchParams.get("scope")).toBe("tasks:read tasks:write");
    expect(loc.searchParams.get("response_type")).toBe("code");
    const bad = await app.inject({ url: "/api/ticktick/auth/callback?code=x&state=wrong" });
    expect(String(bad.headers.location)).toMatch(/badstate/);
    const ok = await app.inject({ url: `/api/ticktick/auth/callback?code=CODE&state=${loc.searchParams.get("state")}` });
    expect(String(ok.headers.location)).toBe("/settings?section=ticktick&ticktick=connected");
    const tokenCall = calls.find((c) => c.url.endsWith("/oauth/token"))!;
    expect(tokenCall.headers.authorization).toBe(`Basic ${Buffer.from("CID:SECRET").toString("base64")}`);
    expect(tokenCall.body).toMatch(/grant_type=authorization_code/);
    expect(store.getSecrets().ticktick?.accessToken).toBe("AT");
    const status = await app.inject({ url: "/api/ticktick/status" });
    expect(status.json().connected).toBe(true);
    expect(status.body).not.toMatch(/AT"|SECRET/);
  });

  it("lists tasks from Inbox and lists, skips note lists, retries after 429, sends Bearer token", async () => {
    const { calls, fetchImpl } = fakeTickTick({ rateLimitOnce: true });
    const { app, store } = await makeApp(ttCfg(fetchImpl));
    await store.updateSecrets((s) => { s.ticktick = { accessToken: "AT", scope: "tasks:read tasks:write" }; });
    const r = await app.inject({ url: "/api/ticktick/tasks" });
    expect(r.statusCode).toBe(200);
    const j = r.json();
    expect(j.inboxId).toBe("inbox99");
    expect(j.tasks.map((t: { id: string }) => t.id).sort()).toEqual(["t1", "t2"]);
    expect(j.projects.map((p: { name: string }) => p.name)).toEqual(["Inbox", "Work"]);
    expect(calls.some((c) => c.url.includes("/project/n1/"))).toBe(false);
    expect(calls.filter((c) => c.url.includes("api.tt.test")).every((c) => c.headers.authorization === "Bearer AT")).toBe(true);
    // cached for 30 s
    const n = calls.length;
    await app.inject({ url: "/api/ticktick/tasks" });
    expect(calls.length).toBe(n);
  });

  it("create, update priority, complete, uncomplete, delete map to the Open API", async () => {
    const { calls, fetchImpl } = fakeTickTick();
    const { app, store } = await makeApp(ttCfg(fetchImpl));
    await store.updateSecrets((s) => { s.ticktick = { accessToken: "AT", scope: "x" }; });
    const c = await app.inject({ method: "POST", url: "/api/ticktick/tasks", payload: { title: "New", priority: 3, dueDate: "2026-12-18T00:00:00+08:00", isAllDay: true } });
    expect(c.statusCode).toBe(200);
    const created = JSON.parse(calls.at(-1)!.body!);
    expect(created).toMatchObject({ title: "New", priority: 3, dueDate: "2026-12-17T16:00:00+0000", isAllDay: true, timeZone: "Asia/Taipei" });
    await app.inject({ method: "PATCH", url: "/api/ticktick/tasks/p1/t2", payload: { priority: 1 } });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ priority: 1, id: "t2", projectId: "p1" });
    await app.inject({ method: "POST", url: "/api/ticktick/tasks/p1/t2/complete" });
    expect(calls.at(-1)!.url).toBe("https://api.tt.test/open/v1/project/p1/task/t2/complete");
    await app.inject({ method: "POST", url: "/api/ticktick/tasks/p1/t2/uncomplete" });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ id: "t2", projectId: "p1", status: 0 });
    await app.inject({ method: "DELETE", url: "/api/ticktick/tasks/p1/t2" });
    expect(calls.at(-1)!.method).toBe("DELETE");
  });

  it("moving a task to the Inbox uses the move endpoint and keeps its id and priority", async () => {
    const { calls, fetchImpl } = fakeTickTick();
    const { app, store } = await makeApp(ttCfg(fetchImpl));
    await store.updateSecrets((s) => { s.ticktick = { accessToken: "AT", scope: "x" }; });
    const r = await app.inject({ method: "PATCH", url: "/api/ticktick/tasks/p1/t2", payload: { projectId: "inbox99" } });
    expect(r.statusCode).toBe(200);
    const move = calls.find((c) => c.url.endsWith("/task/move"))!;
    expect(JSON.parse(move.body!)).toEqual([{ fromProjectId: "p1", toProjectId: "inbox99", taskId: "t2" }]);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(calls.some((c) => c.method === "POST" && /\/task\/t2$/.test(c.url))).toBe(false);
    const t = r.json().task ?? r.json();
    expect(t).toMatchObject({ id: "t2", projectId: "inbox99", priority: 5 });
  });

  it("not connected gives 401", async () => {
    const { fetchImpl } = fakeTickTick();
    const { app } = await makeApp(ttCfg(fetchImpl));
    expect((await app.inject({ url: "/api/ticktick/tasks" })).statusCode).toBe(401);
  });
});

describe("TickTick task loading under load", () => {
  it("many requests at once share one fetch, and Inbox is fetched once per fetch", async () => {
    const { calls, fetchImpl } = fakeTickTick();
    const { app, store } = await makeApp(ttCfg(fetchImpl));
    await store.updateSecrets((s) => { s.ticktick = { accessToken: "AT", scope: "tasks:read tasks:write" }; });
    const before = calls.length;
    const rs = await Promise.all(Array.from({ length: 20 }, () => app.inject({ url: "/api/ticktick/tasks?refresh=1" })));
    expect(rs.every((r) => r.statusCode === 200)).toBe(true);
    const made = calls.slice(before).map((c) => new URL(c.url).pathname);
    // One fetch: project list, Inbox, Work list.
    expect(made).toEqual(["/open/v1/project", "/open/v1/project/inbox/data", "/open/v1/project/p1/data"]);
    expect(rs[19].json().tasks.map((t: { id: string }) => t.id).sort()).toEqual(["t1", "t2"]);
  });
});
