import { describe, expect, it } from "vitest";
import { makeApp } from "./helpers.js";

describe("stored-data API", () => {
  it("GET /api/state returns all docs without secrets", async () => {
    const { app } = await makeApp();
    const r = await app.inject({ method: "GET", url: "/api/state" });
    expect(r.statusCode).toBe(200);
    const j = r.json();
    for (const k of ["settings", "layout", "quicklinks", "notes", "projects", "journal", "timers", "notebook", "serverNow"]) expect(j).toHaveProperty(k);
    expect(r.body).not.toMatch(/sessionSecret|icalUrls|accessToken/);
  });

  it("PUT needs If-Match, answers 409 with the current document on a stale rev", async () => {
    const { app } = await makeApp();
    const doc = (await app.inject({ url: "/api/projects" })).json();
    const body = { ...doc, projects: [{ id: "p1", name: "A", description: "", status: "queued", tags: [], order: 0, createdAt: "t", updatedAt: "t" }] };
    expect((await app.inject({ method: "PUT", url: "/api/projects", payload: body })).statusCode).toBe(428);
    const ok = await app.inject({ method: "PUT", url: "/api/projects", payload: body, headers: { "if-match": "0" } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().rev).toBe(1);
    const stale = await app.inject({ method: "PUT", url: "/api/projects", payload: body, headers: { "if-match": "0" } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().current.rev).toBe(1);
  });

  it("settings PUT cannot change calendar sources or login", async () => {
    const { app } = await makeApp();
    const s = (await app.inject({ url: "/api/settings" })).json();
    const r = await app.inject({ method: "PUT", url: "/api/settings", headers: { "if-match": "0" }, payload: { ...s, theme: "dark", login: { enabled: true }, calendarSources: [{ id: "x", label: "x", color: "blue", enabled: true }] } });
    expect(r.statusCode).toBe(200);
    expect(r.json().theme).toBe("dark");
    expect(r.json().login.enabled).toBe(false);
    expect(r.json().calendarSources).toEqual([]);
  });

  it("refuses cross-site writes", async () => {
    const { app } = await makeApp();
    const r = await app.inject({ method: "POST", url: "/api/calendar/refresh", headers: { origin: "https://evil.example", host: "dash.test" } });
    expect(r.statusCode).toBe(403);
    const ok = await app.inject({ method: "POST", url: "/api/calendar/refresh", headers: { origin: "http://dash.test", host: "dash.test" } });
    expect(ok.statusCode).toBe(200);
  });

  it("timers: per-widget PUT with serverNow", async () => {
    const { app } = await makeApp();
    const r = await app.inject({ method: "PUT", url: "/api/timers/timer", payload: { kind: "timer", state: { label: "", status: "running", durationMs: 60000, endsAt: new Date(Date.now() + 60000).toISOString(), dismissed: false } } });
    expect(r.statusCode).toBe(200);
    expect(r.json().serverNow).toBeTruthy();
    const r2 = await app.inject({ method: "PUT", url: "/api/timers/stopwatch", payload: { kind: "stopwatch", state: { status: "paused", accumulatedMs: 1200, laps: [{ totalMs: 600 }] } } });
    expect(r2.json().timers.timer.status).toBe("running");
    expect(r2.json().stopwatches.stopwatch.accumulatedMs).toBe(1200);
  });

  it("notebook: create, save with per-file rev, conflict, tabs, delete, 2 MB limit", async () => {
    const { app } = await makeApp();
    const c = await app.inject({ method: "POST", url: "/api/notebook/files", payload: { name: "a.py", content: "print(1)" } });
    const id = c.json().file.id;
    expect(c.json().file.language).toBe("python");
    const save = await app.inject({ method: "PUT", url: `/api/notebook/files/${id}`, headers: { "if-match": "1" }, payload: { content: "print(2)" } });
    expect(save.json().file.rev).toBe(2);
    const stale = await app.inject({ method: "PUT", url: `/api/notebook/files/${id}`, headers: { "if-match": "1" }, payload: { content: "x" } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().current.content).toBe("print(2)");
    expect((await app.inject({ url: `/api/notebook/files/${id}` })).json().content).toBe("print(2)");
    const big = await app.inject({ method: "POST", url: "/api/notebook/files", payload: { name: "big.txt", content: "x".repeat(2 * 1024 * 1024 + 1) } });
    expect(big.statusCode).toBe(413);
    const tabs = await app.inject({ method: "PUT", url: "/api/notebook/tabs", payload: { openTabs: [id, "ghost"], activeTab: id } });
    expect(tabs.json().index.openTabs).toEqual([id]);
    const del = await app.inject({ method: "DELETE", url: `/api/notebook/files/${id}` });
    expect(del.json().index.files).toHaveLength(0);
  });

  it("notebook drafts: created without a chosen name, saved by naming them", async () => {
    const { app } = await makeApp();
    const c = await app.inject({ method: "POST", url: "/api/notebook/files", payload: { name: "Untitled 1.md", content: "", draft: true } });
    const id = c.json().file.id;
    expect(c.json().file.draft).toBe(true);
    const typed = await app.inject({ method: "PUT", url: `/api/notebook/files/${id}`, headers: { "if-match": "1" }, payload: { content: "hello" } });
    expect(typed.json().file.draft).toBe(true);
    const named = await app.inject({ method: "PUT", url: `/api/notebook/files/${id}`, headers: { "if-match": "2" }, payload: { name: "hello.md", draft: false } });
    expect(named.json().file.draft).toBeUndefined();
    expect(named.json().file.name).toBe("hello.md");
  });

  it("logs only method, path, status and timing", async () => {
    const { app, logs } = await makeApp();
    const s = (await app.inject({ url: "/api/journal" })).json();
    await app.inject({ method: "PUT", url: "/api/journal?secret=abc", headers: { "if-match": String(s.rev) }, payload: { ...s, entries: [{ id: "e", createdAt: "t", updatedAt: "t", body: "very private text", filed: false }] } });
    const all = logs.join("\n");
    expect(all).not.toMatch(/very private|secret=abc/);
    expect(all).toMatch(/PUT \/api\/journal 200/);
  });
});

describe("login", () => {
  it("is off by default; when on, every route but health and login needs a session", async () => {
    const { app } = await makeApp();
    expect((await app.inject({ url: "/api/state" })).statusCode).toBe(200);
    const on = await app.inject({ method: "PUT", url: "/api/auth/password", payload: { enabled: true, password: "correct horse" } });
    expect(on.statusCode).toBe(200);
    expect((await app.inject({ url: "/api/state" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/export" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/health" })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/api/login", payload: { password: "nope" } })).statusCode).toBe(401);
    const login = await app.inject({ method: "POST", url: "/api/login", payload: { password: "correct horse" } });
    const cookie = String(login.headers["set-cookie"]);
    expect(cookie).toMatch(/HttpOnly; SameSite=Strict/);
    const r = await app.inject({ url: "/api/state", headers: { cookie: cookie.split(";")[0] } });
    expect(r.statusCode).toBe(200);
  });

  it("LOGIN_PASSWORD seeds login on first boot", async () => {
    const { app, store } = await makeApp({ loginPassword: "seeded-pass" });
    expect(store.get("settings").login.enabled).toBe(true);
    expect((await app.inject({ url: "/api/state" })).statusCode).toBe(401);
  });
});

describe("config", () => {
  it("ignores placeholder TickTick values from .env.example", async () => {
    const { loadConfig } = await import("../src/config.js");
    expect(loadConfig({ TICKTICK_CLIENT_ID: "your-client-id", TICKTICK_CLIENT_SECRET: "your-client-secret" }).ticktickEnv).toBeUndefined();
    expect(loadConfig({ TICKTICK_CLIENT_ID: "abc", TICKTICK_CLIENT_SECRET: "def" }).ticktickEnv?.clientId).toBe("abc");
  });
});
