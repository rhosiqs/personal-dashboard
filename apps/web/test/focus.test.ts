import { describe, expect, it } from "vitest";
import type { FocusRecord } from "@pd/shared";
import { fmtFocus, focusStats, periodOf, trendPoints } from "../src/lib/focus";

const rec = (id: string, start: string, end: string, seconds: number, tasks: FocusRecord["tasks"] = []): FocusRecord =>
  ({ id, kind: "pomodoro", start, end, seconds, note: "", tasks });

describe("focus periods and stats", () => {
  it("periods: Monday weeks, months, years, moved by offset", () => {
    expect(periodOf("week", "2026-12-21", 0)).toMatchObject({ start: "2026-12-21", end: "2026-12-28" });
    expect(periodOf("week", "2026-12-23", -1).start).toBe("2026-12-14");
    expect(periodOf("week", "2026-12-23", 0, true).start).toBe("2026-12-20");
    expect(periodOf("month", "2026-12-21", 1)).toMatchObject({ start: "2027-01-01", end: "2027-02-01", label: "January 2027" });
    expect(periodOf("year", "2026-12-21", -1)).toMatchObject({ start: "2025-01-01", end: "2026-01-01" });
  });

  it("sums by local day, hour and task", () => {
    const s = focusStats([
      // 23:30-00:30 Taipei: counted on the start day, half in hour 23 and half in hour 0.
      rec("a", "2026-12-20T15:30:00Z", "2026-12-20T16:30:00Z", 3600, [{ id: "t", title: "Paper", seconds: 3600 }]),
      rec("b", "2026-12-21T01:00:00Z", "2026-12-21T01:25:00Z", 1500),
    ], "Asia/Taipei");
    expect(s.total).toBe(5100);
    expect(s.byDay.get("2026-12-20")).toBe(3600);
    expect(s.byDay.get("2026-12-21")).toBe(1500);
    expect(Math.round(s.byHour[23])).toBe(1800);
    expect(Math.round(s.byHour[0])).toBe(1800);
    expect(s.byTask.map((t) => [t.title, t.seconds])).toEqual([["Paper", 3600], ["No task", 1500]]);
    expect(trendPoints("week", "2026-12-14", "2026-12-21", s.byDay)).toHaveLength(7);
    expect(trendPoints("year", "2026-01-01", "2027-01-01", s.byDay).reduce((a, p) => a + p.seconds, 0)).toBe(5100);
    expect(fmtFocus(3900, true)).toBe("1h 05m");
    expect(fmtFocus(5)).toBe("<1m");
    expect(fmtFocus(0)).toBe("0m");
  });
});
