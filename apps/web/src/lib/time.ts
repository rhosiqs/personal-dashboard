import { partsInZone, dateKeyInZone, wallTimeToDate, addDaysToKey } from "@pd/shared";
export { partsInZone, dateKeyInZone, wallTimeToDate, addDaysToKey };

export function fmtTime(d: Date, tz: string, hour12 = false) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12 }).format(d);
}
export function fmtDayHeader(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).formatToParts(dt);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${get("weekday")}, ${get("month")} ${get("day")}`; // "Fri, Dec 18" (month first, never "18 DEC")
}
/** "Dec 18" for a date key. */
export function fmtMonthDay(key: string) {
  const [, m, d] = key.split("-").map(Number);
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${d}`;
}
/** "Thu. Dec 17, 2026". */
export function fmtLongDate(d: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: "numeric" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")}. ${get("month")} ${get("day")}, ${get("year")}`;
}
export function keyToDate(key: string, tz: string) {
  const [y, m, d] = key.split("-").map(Number);
  return wallTimeToDate(y, m, d, 0, 0, 0, tz);
}
export function weekdayIndex(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
}
export function relMinutes(ms: number) {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
export function fmtDuration(ms: number, opts: { hundredths?: boolean } = {}) {
  const neg = ms < 0; ms = Math.abs(ms);
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60000), s = Math.floor((ms % 60000) / 1000);
  const cs = Math.floor((ms % 1000) / 10);
  const p = (n: number) => String(n).padStart(2, "0");
  const base = h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  return `${neg ? "-" : ""}${base}${opts.hundredths ? `.${p(cs)}` : ""}`;
}
