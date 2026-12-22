import { addDaysToKey, dateKeyInZone, partsInZone, wallTimeToDate, type FocusRecord } from "@pd/shared";

export type FocusRange = "day" | "week" | "month" | "year";

/** Day keys [start, end) of the day, week, month or year containing `today`, moved `offset` periods. */
export function periodOf(range: FocusRange, today: string, offset: number, sundayFirst = false): { start: string; end: string; label: string } {
  const [y, m] = today.split("-").map(Number);
  if (range === "day") {
    const start = addDaysToKey(today, offset);
    const label = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${start}T12:00:00Z`));
    return { start, end: addDaysToKey(start, 1), label };
  }
  if (range === "week") {
    const wd = new Date(`${today}T12:00:00Z`).getUTCDay();
    const lead = sundayFirst ? wd : (wd + 6) % 7;
    const start = addDaysToKey(today, -lead + offset * 7);
    const end = addDaysToKey(start, 7);
    const last = addDaysToKey(start, 6);
    const f = (k: string, year: boolean) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${k}T12:00:00Z`));
    return { start, end, label: `${f(start, start.slice(0, 4) !== last.slice(0, 4))} – ${f(last, true)}` };
  }
  if (range === "month") {
    const d = new Date(Date.UTC(y, m - 1 + offset, 1));
    const n = new Date(Date.UTC(y, m + offset, 1));
    const start = d.toISOString().slice(0, 10), end = n.toISOString().slice(0, 10);
    return { start, end, label: new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(d) };
  }
  const yy = y + offset;
  return { start: `${yy}-01-01`, end: `${yy + 1}-01-01`, label: String(yy) };
}

export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function keyToInstant(key: string, tz: string) {
  const [y, m, d] = key.split("-").map(Number);
  return wallTimeToDate(y, m, d, 0, 0, 0, tz);
}

export type TaskShare = { key: string; title: string; projectName?: string; seconds: number };

export type FocusStats = {
  total: number;
  sessions: number;
  pomos: number;
  /** Seconds per day key in the period. */
  byDay: Map<string, number>;
  /** Seconds per hour of day (0-23), spread over each session's span. */
  byHour: number[];
  /** Seconds per weekday (0 = first day of the week) x hour. */
  byWeekdayHour: number[][];
  /** Tasks, most focused first; "" key = sessions with no task. */
  byTask: TaskShare[];
};

/** Sums records (already limited to the period) in the dashboard's time zone. */
export function focusStats(records: FocusRecord[], tz: string, sundayFirst = false): FocusStats {
  const byDay = new Map<string, number>();
  const byHour = Array<number>(24).fill(0);
  const byWeekdayHour = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const tasks = new Map<string, TaskShare>();
  let total = 0, pomos = 0;
  for (const r of records) {
    total += r.seconds;
    if (r.kind === "pomodoro") pomos++;
    const startMs = Date.parse(r.start), endMs = Date.parse(r.end);
    const day = dateKeyInZone(new Date(startMs), tz);
    byDay.set(day, (byDay.get(day) ?? 0) + r.seconds);
    // Spread focused seconds over the hours the session covers, in proportion to wall time.
    const span = Math.max(1, endMs - startMs), k = r.seconds / (span / 1000);
    let t = startMs;
    while (t < endMs) {
      const p = partsInZone(new Date(t), tz);
      const next = Math.min(endMs, t + (60 - p.minute) * 60_000 - p.second * 1000);
      const sec = ((next - t) / 1000) * k;
      byHour[p.hour] += sec;
      const wd = new Date(`${dateKeyInZone(new Date(t), tz)}T12:00:00Z`).getUTCDay();
      byWeekdayHour[sundayFirst ? wd : (wd + 6) % 7][p.hour] += sec;
      if (next <= t) break;
      t = next;
    }
    const list = r.tasks.length ? r.tasks : [{ id: undefined, title: "No task", seconds: r.seconds, projectName: undefined }];
    for (const x of list) {
      const key = r.tasks.length ? x.id ?? `title:${x.title}` : "";
      const cur = tasks.get(key) ?? { key, title: x.title, projectName: x.projectName, seconds: 0 };
      cur.seconds += x.seconds;
      tasks.set(key, cur);
    }
  }
  return { total, sessions: records.length, pomos, byDay, byHour, byWeekdayHour, byTask: [...tasks.values()].sort((a, b) => b.seconds - a.seconds) };
}

/** Points of the trend curve: days for week and month, weeks (by their first day) for year. */
export function trendPoints(range: FocusRange, start: string, end: string, byDay: Map<string, number>, sundayFirst = false): { key: string; seconds: number }[] {
  const n = daysBetween(start, end);
  if (range !== "year") return Array.from({ length: n }, (_, i) => { const k = addDaysToKey(start, i); return { key: k, seconds: byDay.get(k) ?? 0 }; });
  const wd = new Date(`${start}T12:00:00Z`).getUTCDay();
  let wk = addDaysToKey(start, -(sundayFirst ? wd : (wd + 6) % 7));
  const out: { key: string; seconds: number }[] = [];
  while (wk < end) {
    let s = 0;
    for (let i = 0; i < 7; i++) { const k = addDaysToKey(wk, i); if (k >= start && k < end) s += byDay.get(k) ?? 0; }
    out.push({ key: wk < start ? start : wk, seconds: s });
    wk = addDaysToKey(wk, 7);
  }
  return out;
}

/** "3h 05m", "42m", "0m". */
export function fmtFocus(seconds: number, long = false) {
  // Some focus that rounds to 0 minutes must not read "0m" next to a shaded cell.
  if (seconds > 0 && seconds < 30) return "<1m";
  const m = Math.round(seconds / 60);
  const h = Math.floor(m / 60), mm = m % 60;
  if (!h) return `${mm}m`;
  return long ? `${h}h ${String(mm).padStart(2, "0")}m` : mm ? `${h}h ${mm}m` : `${h}h`;
}

/**
 * Focused seconds in each `slotMin`-minute slot of one day starting at `dayStartMs` (24 h; a DST day is cut or
 * padded at the end). Each session's focused time is spread over the wall time it covers.
 */
export function daySlots(records: FocusRecord[], dayStartMs: number, slotMin = 10): number[] {
  const slotMs = slotMin * 60_000, n = Math.round(1440 / slotMin);
  const out = Array<number>(n).fill(0);
  for (const r of records) {
    const a = Date.parse(r.start), b = Date.parse(r.end);
    if (!(b > a)) continue;
    const k = r.seconds / ((b - a) / 1000);
    for (let i = Math.max(0, Math.floor((a - dayStartMs) / slotMs)); i < n; i++) {
      const s0 = dayStartMs + i * slotMs, s1 = s0 + slotMs;
      if (s0 >= b) break;
      const overlap = Math.min(b, s1) - Math.max(a, s0);
      if (overlap > 0) out[i] += (overlap / 1000) * k;
    }
  }
  return out;
}
