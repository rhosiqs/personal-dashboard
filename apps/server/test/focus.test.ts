import { describe, expect, it } from "vitest";
import { monthChunks, normaliseFocus } from "../src/ticktick/client.js";
import { makeApp } from "./helpers.js";

describe("focus records", () => {
  it("normalises a pomodoro with pauses and task segments", () => {
    const r = normaliseFocus({
      id: "f1", type: 0, note: "n", startTime: "2026-12-20T01:00:00+0000", endTime: "2026-12-20T01:30:00+0000", pauseDuration: 300,
      tasks: [
        { taskId: "a", title: "Paper", startTime: "2026-12-20T01:00:00+0000", endTime: "2026-12-20T01:10:00+0000" },
        { taskId: "b", title: "Mail", startTime: "2026-12-20T01:15:00+0000", endTime: "2026-12-20T01:30:00+0000" },
        { taskId: "a", title: "Paper", startTime: "2026-12-20T01:10:00+0000", endTime: "2026-12-20T01:10:00+0000" },
      ],
    })!;
    expect(r.kind).toBe("pomodoro");
    expect(r.seconds).toBe(25 * 60);
    expect(r.tasks.map((t) => [t.title, t.seconds])).toEqual([["Paper", 600], ["Mail", 900]]);
  });

  it("uses taskId with a known title, a JSON string of tasks, and drops broken records", () => {
    const titles = new Map([["t9", "Known"]]);
    const a = normaliseFocus({ id: "x", type: 1, startTime: "2026-12-20T01:00:00+0000", endTime: "2026-12-20T02:00:00+0000", taskId: "t9" }, titles)!;
    expect(a.kind).toBe("timing");
    expect(a.tasks).toEqual([{ id: "t9", title: "Known", projectName: undefined, seconds: 3600 }]);
    const b = normaliseFocus({ id: "y", startTime: "2026-12-20T01:00:00+0000", endTime: "2026-12-20T01:20:00+0000", tasks: JSON.stringify([{ taskId: "q" }, { taskId: "r" }]) })!;
    expect(b.tasks.map((t) => t.seconds)).toEqual([600, 600]);
    expect(normaliseFocus({ id: "z", startTime: "2026-12-20T02:00:00+0000", endTime: "2026-12-20T01:00:00+0000" })).toBeNull();
  });

  it("splits a range into calendar months", () => {
    const c = monthChunks(new Date("2025-12-29T16:00:00Z"), new Date("2026-02-01T00:00:00Z"));
    expect(c.map((x) => x.key)).toEqual(["2025-12", "2026-01"]);
  });

  it("GET /api/ticktick/focus fetches each month for both types once and caches", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL) => {
      const url = new URL(String(input));
      calls.push(url.pathname + url.search);
      const type = url.searchParams.get("type");
      const from = url.searchParams.get("from")!;
      const body = from.startsWith("2026-12") && type === "0"
        ? [{ id: "p1", startTime: "2026-12-20T01:00:00.000+0000", endTime: "2026-12-20T01:25:00.000+0000", tasks: [{ taskId: "a", title: "Paper" }] }]
        : from.startsWith("2026-11") && type === "1" ? [{ id: "s1", startTime: "2026-11-30T23:00:00+0000", endTime: "2026-12-01T00:30:00+0000" }] : [];
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const { app, store } = await makeApp({ fetchImpl, ticktickBase: { auth: "https://tt.test", api: "https://api.tt.test/open/v1" } });
    await store.updateSecrets((s) => { s.ticktick = { accessToken: "AT", scope: "tasks:read tasks:write" }; });
    const q = "/api/ticktick/focus?from=2026-11-15T00:00:00Z&to=2026-12-31T00:00:00Z";
    const res = await app.inject({ url: q });
    expect(res.statusCode).toBe(200);
    const j = res.json();
    expect(j.records.map((r: { id: string }) => r.id)).toEqual(["s1", "p1"]);
    expect(j.records[0].kind).toBe("timing");
    expect(calls.length).toBe(4);
    expect(calls[0]).toContain("/open/v1/focus?from=2026-11-01T00%3A00%3A00%2B0000&to=2026-11-30T23%3A59%3A59%2B0000&type=0");
    await app.inject({ url: q });
    expect(calls.length).toBe(4);
    expect((await app.inject({ url: "/api/ticktick/focus?from=x&to=y" })).statusCode).toBe(400);
    expect((await app.inject({ url: "/api/ticktick/focus?from=2024-01-01T00:00:00Z&to=2026-01-01T00:00:00Z" })).statusCode).toBe(400);
  });
});
