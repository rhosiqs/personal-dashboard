const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per locale and zone, kept: building one costs far more than using it, and calendars need thousands of dates. */
function formatter(locale: "en-CA" | "en-US", options: Intl.DateTimeFormatOptions & { timeZone: string }) {
  const key = `${locale} ${options.timeZone}`;
  let f = formatters.get(key);
  if (!f) { f = new Intl.DateTimeFormat(locale, options); formatters.set(key, f); }
  return f;
}

/** YYYY-MM-DD of an instant in an IANA zone. */
export function dateKeyInZone(d: Date, timeZone: string): string {
  const p = formatter("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Wall-clock parts of an instant in an IANA zone. */
export function partsInZone(d: Date, timeZone: string) {
  const p = formatter("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short",
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return {
    year: +g("year"), month: +g("month"), day: +g("day"),
    hour: +g("hour") % 24, minute: +g("minute"), second: +g("second"), weekday: g("weekday"),
  };
}

/** Offset of zone from UTC in minutes at instant d (e.g. +480 for Asia/Taipei). */
export function zoneOffsetMinutes(d: Date, timeZone: string): number {
  const p = partsInZone(d, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}

/** Instant of a wall-clock time in an IANA zone. */
export function wallTimeToDate(y: number, mo: number, d: number, h: number, mi: number, s: number, timeZone: string): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let off = zoneOffsetMinutes(new Date(guess), timeZone);
  let t = guess - off * 60000;
  const off2 = zoneOffsetMinutes(new Date(t), timeZone);
  if (off2 !== off) { off = off2; t = guess - off * 60000; }
  return new Date(t);
}

/** ISO 8601 string with the zone's offset, e.g. 2026-12-17T16:41:00+08:00 */
export function isoInZone(d: Date, timeZone: string): string {
  const p = partsInZone(d, timeZone);
  const off = zoneOffsetMinutes(d, timeZone);
  const sign = off >= 0 ? "+" : "-";
  const a = Math.abs(off);
  const pad = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

export function addDaysToKey(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
