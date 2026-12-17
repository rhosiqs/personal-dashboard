import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { expand, parseFeed, sortAndStrip } from "../src/calendar/ical.js";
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
