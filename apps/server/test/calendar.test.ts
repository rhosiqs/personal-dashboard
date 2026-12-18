import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { expand, feedColor, parseFeed, sortAndStrip } from "../src/calendar/ical.js";
import { maskUrl } from "../src/calendar/service.js";
import { makeApp } from "./helpers.js";

const fx = (n: string) => fs.readFileSync(path.join(__dirname, "fixtures", n), "utf8");
const TZ = "Asia/Taipei";

describe("iCal expansion", () => {
  const feed = parseFeed(fx("personal.ics"));
  const ev = sortAndStrip(expand(feed, "s1", new Date("2026-12-01T00:00:00+08:00"), new Date("2027-01-01T00:00:00+08:00"), TZ));

  it("expands weekly RRULE, drops EXDATE, applies RECURRENCE-ID override", () => {
    const lab = ev.filter((e) => e.title.startsWith("Lab meeting"));
    expect(lab.map((e) => e.start)).toEqual([
      "2026-12-07T10:00:00+08:00",
      "2026-12-14T14:00:00+08:00", // moved
      "2026-12-28T10:00:00+08:00", // 21st excluded
    ]);
    expect(lab[1].title).toBe("Lab meeting (moved)");
    expect(lab[0].location).toBe("Room 301");
    expect(new Set(lab.map((e) => e.uid)).size).toBe(3);
  });

  it("keeps all-day events as dates", () => {
    const a = ev.find((e) => e.title === "Final exam week")!;
    expect(a.allDay).toBe(true);
    expect(a.start).toBe("2026-12-18");
    expect(a.end).toBe("2026-12-19");
  });

  it("converts UTC times to the configured zone", () => {
    const u = ev.find((e) => e.title === "UTC call")!;
    expect(u.start).toBe("2026-12-17T09:00:00+08:00");
    expect(u.description).toBe("Bring **notes**");
  });

  it("handles a TZID without VTIMEZONE (America/New_York) and COUNT", () => {
    const ny = sortAndStrip(expand(parseFeed(fx("nyc.ics")), "s2", new Date("2026-12-01T00:00:00Z"), new Date("2026-12-31T00:00:00Z"), TZ));
    expect(ny.map((e) => e.start)).toEqual([
      "2026-12-16T22:00:00+08:00",
      "2026-12-17T22:00:00+08:00",
      "2026-12-18T22:00:00+08:00",
    ]);
  });

  it("only returns events overlapping the range", () => {
    const one = expand(feed, "s1", new Date("2026-12-18T00:00:00+08:00"), new Date("2026-12-19T00:00:00+08:00"), TZ);
    expect(one.map((e) => e.title)).toEqual(["Final exam week"]);
  });

  it("masks addresses", () => {
    const m = maskUrl("https://calendar.google.com/calendar/ical/abc%40gmail.com/private-123456/basic.ics");
    expect(m).toBe("calendar.google.com/…/••••••••/basic.ics");
    expect(m).not.toMatch(/123456|abc/);
  });
});

describe("calendar API", () => {
  it("adds sources with secret URLs, reports one broken source without hiding the other", async () => {
    const fetchImpl = (async (url: string | URL) => {
      const u = String(url);
      if (u.includes("good")) return new Response(fx("personal.ics"), { status: 200 });
      return new Response("nope", { status: 404 });
    }) as typeof fetch;
    const { app } = await makeApp({ fetchImpl });
    const add = (label: string, url: string) => app.inject({ method: "POST", url: "/api/calendar/sources", payload: { label, color: "blue", url } });
    expect((await add("Personal", "webcal://example.com/good/basic.ics")).statusCode).toBe(200);
    expect((await add("Club", "https://example.com/bad/basic.ics")).statusCode).toBe(200);
    const state = await app.inject({ url: "/api/state" });
    expect(state.body).not.toMatch(/example\.com/);
    const masked = (await app.inject({ url: "/api/calendar/sources" })).json();
    expect(masked[0].urlMasked).toMatch(/example.com\/…\//);
    const r = (await app.inject({ url: "/api/calendar/events?from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z" })).json();
    expect(r.events.length).toBeGreaterThan(3);
    expect(r.errors).toEqual([{ sourceId: expect.any(String), label: "Club", message: "404" }]);
    const big = await app.inject({ url: "/api/calendar/events?from=2026-01-01T00:00:00Z&to=2026-06-01T00:00:00Z" });
    expect(big.statusCode).toBe(400);
  });
});

describe("feed colour", () => {
  const cal = (line: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${line}\r\nBEGIN:VEVENT\r\nUID:a\r\nCOLOR:red\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  it("reads the calendar-level colour only, made safe for CSS", () => {
    expect(feedColor(cal("X-APPLE-CALENDAR-COLOR:#1BADF8FF"))).toBe("#1badf8");
    expect(feedColor(cal("X-APPLE-CALENDAR-COLOR:#F64"))).toBe("#ff6644");
    expect(feedColor(cal("COLOR:turquoise"))).toBe("turquoise");
    expect(feedColor(cal("X-WR-CALNAME:Work"))).toBeUndefined(); // event-level COLOR is ignored
    expect(feedColor(cal("COLOR:red;}body{x"))).toBeUndefined();
    expect(feedColor(cal("X-APPLE-CALENDAR-COLOR:url(x)"))).toBeUndefined();
    expect(parseFeed(fx("personal.ics")).color).toBeUndefined();
  });

  it("new sources follow the feed colour by default and the events response carries it", async () => {
    const text = fx("personal.ics").replace("BEGIN:VEVENT", "X-APPLE-CALENDAR-COLOR:#34AADC\r\nBEGIN:VEVENT");
    const fetchImpl = (async () => new Response(text, { status: 200 })) as unknown as typeof fetch;
    const { app } = await makeApp({ fetchImpl });
    const add = await app.inject({ method: "POST", url: "/api/calendar/sources", payload: { label: "Home", url: "https://example.com/a.ics" } });
    expect(add.statusCode).toBe(200);
    const src = add.json().settings.calendarSources[0];
    expect(src.color).toBe("feed");
    const r = (await app.inject({ url: "/api/calendar/events?from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z" })).json();
    expect(r.feedColors).toEqual({ [src.id]: "#34aadc" });
    const st = (await app.inject({ url: "/api/calendar/sources" })).json();
    expect(st[0].feedColor).toBe("#34aadc");
    const put = await app.inject({ method: "PUT", url: `/api/calendar/sources/${src.id}`, payload: { color: "green" } });
    expect(put.json().settings.calendarSources[0].color).toBe("green");
    expect((await app.inject({ method: "PUT", url: `/api/calendar/sources/${src.id}`, payload: { color: "#fff" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: `/api/calendar/sources/${src.id}`, payload: { color: "red;x" } })).statusCode).toBe(400);
    const hex = await app.inject({ method: "PUT", url: `/api/calendar/sources/${src.id}`, payload: { color: "#1A73E8" } });
    expect(hex.json().settings.calendarSources[0].color).toBe("#1a73e8");
  });
});

describe("calendar source order", () => {
  it("PUT /api/calendar/sources-order reorders the sources and keeps unknown ids last", async () => {
    const { app, store } = await makeApp();
    for (const label of ["A", "B", "C"]) await app.inject({ method: "POST", url: "/api/calendar/sources", payload: { label, color: "blue", url: `https://cal.example/${label}.ics` } });
    const ids = store.get("settings").calendarSources.map((s) => s.id);
    const r = await app.inject({ method: "PUT", url: "/api/calendar/sources-order", payload: { ids: [ids[2], ids[0]] } });
    expect(r.statusCode).toBe(200);
    expect(store.get("settings").calendarSources.map((s) => s.label)).toEqual(["C", "A", "B"]);
    expect((await app.inject({ method: "PUT", url: "/api/calendar/sources-order", payload: { ids: "x" } })).statusCode).toBe(400);
  });
});
