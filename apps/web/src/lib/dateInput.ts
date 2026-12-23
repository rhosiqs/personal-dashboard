import { addDaysToKey } from "@pd/shared";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const p2 = (n: number) => String(n).padStart(2, "0");

function key(y: number, m: number, d: number): string | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= 2999 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${p2(m)}-${p2(d)}` : null;
}
/** Without a year: the next time that day comes round. */
function upcoming(m: number, d: number, today: string): string | null {
  const y = Number(today.slice(0, 4));
  const k = key(y, m, d);
  return k && k >= today ? k : key(y + 1, m, d) ?? k;
}

/**
 * A typed date as YYYY-MM-DD: 2026-12-23, 2026/12/23, 12/23, 12/23/2026, Dec 23, 23 Dec 2026, today, tomorrow.
 * "" for an empty field, null when it is not a date.
 */
export function parseDateText(text: string, today: string): string | null {
  const s = text.trim().toLowerCase().replace(/^(sun|mon|tue|wed|thu|fri|sat)[a-z]*[.,]?\s+/, "").replace(/[.,]/g, (c) => (c === "." ? "-" : " ")).replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (s === "today") return today;
  if (s === "tomorrow") return addDaysToKey(today, 1);
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m) return key(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{4}))?$/.exec(s);
  if (m) return m[3] ? key(+m[3], +m[1], +m[2]) : upcoming(+m[1], +m[2], today);
  m = /^(?<name>[a-z]{3,9})-? (?<day>\d{1,2})(?: (?<year>\d{4}))?$/.exec(s) ?? /^(?<day>\d{1,2}) (?<name>[a-z]{3,9})-?(?: (?<year>\d{4}))?$/.exec(s);
  const { name = "", day = "", year } = m?.groups ?? {};
  const mo = MONTHS.indexOf(name.slice(0, 3)) + 1;
  if (!mo) return null;
  return year ? key(+year, mo, +day) : upcoming(mo, +day, today);
}

/** A typed time as HH:MM (24-hour): 9, 930, 9:30, 21:30, 9:30 pm, 9p. "" for an empty field, null when it is not a time. */
export function parseTimeText(text: string): string | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return "";
  const m = /^(\d{1,2})(?:[:.h]?(\d{2}))?(?:([ap])\.?(?:m\.?)?)?$/.exec(s);
  if (!m) return null;
  let h = +m[1];
  const min = m[2] ? +m[2] : 0;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === "p" ? 12 : 0);
  }
  return h < 24 && min < 60 ? `${p2(h)}:${p2(min)}` : null;
}

/** "HH:MM" for people: 14:05 or 2:05 pm. */
export function showTime(hhmm: string, hour12: boolean): string {
  if (!hhmm || !hour12) return hhmm;
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${p2(m)} ${h < 12 ? "am" : "pm"}`;
}

/** "Wed, Dec 23, 2026" for a YYYY-MM-DD key. */
export function showDate(k: string): string {
  if (!k) return "";
  const [y, m, d] = k.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

/** Same day n months away, or that month's last day (Jan 31 + 1 month = Feb 28). */
export function shiftMonths(k: string, n: number): string {
  const [y, m, d] = k.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0));
  return `${last.getUTCFullYear()}-${p2(last.getUTCMonth() + 1)}-${p2(Math.min(d, last.getUTCDate()))}`;
}
