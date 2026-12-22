import ICAL from "ical.js";
import { addDaysToKey, dateKeyInZone, isoInZone, wallTimeToDate, type CalendarEvent } from "@pd/shared";

type ICALTime = InstanceType<typeof ICAL.Time>;

export type ParsedFeed = { masters: InstanceType<typeof ICAL.Event>[]; singles: InstanceType<typeof ICAL.Event>[]; color?: string };

/**
 * A feed's own calendar colour, made safe for CSS: RFC 7986 COLOR (a CSS colour name) or
 * X-APPLE-CALENDAR-COLOR / X-OUTLOOK-COLOR / X-FUNAMBOL-COLOR (#RGB, #RRGGBB or #RRGGBBAA).
 * Google's secret iCal address declares none, so this is undefined for it.
 */
export function feedColor(text: string): string | undefined {
  const head = text.slice(0, Math.max(0, text.indexOf("BEGIN:VEVENT")) || text.length);
  for (const prop of ["COLOR", "X-APPLE-CALENDAR-COLOR", "X-OUTLOOK-COLOR", "X-FUNAMBOL-COLOR"]) {
    const m = head.match(new RegExp(`^${prop}(?:;[^:\\r\\n]*)?:([^\\r\\n]+)`, "mi"));
    const v = m?.[1].trim();
    if (!v) continue;
    const hex = v.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i) ?? v.match(/^#([0-9a-f]{3})$/i);
    if (hex) {
      const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
      return `#${h.toLowerCase()}`;
    }
    if (/^[a-z]{3,24}$/i.test(v)) return v.toLowerCase();
  }
  return undefined;
}

const zoneOk = new Map<string, boolean>();

/** Whether the runtime knows this zone name; remembered, as it is asked for every event. */
function isValidZone(tz: string) {
  let ok = zoneOk.get(tz);
  if (ok === undefined) {
    try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); ok = true; } catch { ok = false; }
    zoneOk.set(tz, ok);
  }
  return ok;
}

/** Parse an iCalendar text; registers its VTIMEZONEs and links RECURRENCE-ID overrides to their series. */
export function parseFeed(text: string): ParsedFeed {
  const comp = new ICAL.Component(ICAL.parse(text));
  for (const tz of comp.getAllSubcomponents("vtimezone")) {
    const id = String(tz.getFirstPropertyValue("tzid") ?? "");
    if (id && !ICAL.TimezoneService.has(id)) ICAL.TimezoneService.register(tz);
  }
  const byUid = new Map<string, { master?: InstanceType<typeof ICAL.Event>; exceptions: InstanceType<typeof ICAL.Event>[] }>();
  const singles: InstanceType<typeof ICAL.Event>[] = [];
  for (const ve of comp.getAllSubcomponents("vevent")) {
    const ev = new ICAL.Event(ve);
    if (String(ve.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED" && !ev.isRecurrenceException()) continue;
    const uid = ev.uid || Math.random().toString(36);
    const slot = byUid.get(uid) ?? { exceptions: [] };
    if (ev.isRecurrenceException()) slot.exceptions.push(ev);
    else slot.master = ev;
    byUid.set(uid, slot);
  }
  const masters: InstanceType<typeof ICAL.Event>[] = [];
  for (const { master, exceptions } of byUid.values()) {
    if (master) {
      for (const ex of exceptions) master.relateException(ex);
      if (master.isRecurring()) masters.push(master);
      else singles.push(master);
    } else {
      singles.push(...exceptions); // overrides without a series: show as plain events
    }
  }
  return { masters, singles, color: feedColor(text) };
}

/** Convert an ICAL.Time to a JS Date, handling UTC, registered zones, unknown IANA TZIDs and floating times. */
export function toDate(t: ICALTime, fallbackZone: string, hintZone?: string): Date {
  const zone = t.zone as { tzid?: string } | undefined;
  const tzid = zone?.tzid;
  if (tzid === "UTC" || tzid === "Z") return t.toJSDate();
  if (tzid && tzid !== "floating" && ICAL.TimezoneService.has(tzid)) {
    return new Date(t.toUnixTime() * 1000);
  }
  const named = (t as unknown as { timezone?: string }).timezone ?? (tzid && tzid !== "floating" ? tzid : undefined) ?? hintZone;
  const tz = named && isValidZone(named) ? named : fallbackZone;
  return wallTimeToDate(t.year, t.month, t.day, t.hour, t.minute, t.second, tz);
}

function dateKey(t: ICALTime) {
  return `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
}

function makeEvent(
  sourceId: string, item: InstanceType<typeof ICAL.Event>, start: ICALTime, end: ICALTime | null, tz: string, uidSuffix: string,
): CalendarEvent | null {
  const allDay = start.isDate;
  let s: string, e: string, startMs: number, endMs: number;
  if (allDay) {
    s = dateKey(start);
    e = end ? dateKey(end) : addDaysToKey(s, 1);
    if (e <= s) e = addDaysToKey(s, 1);
    startMs = wallTimeToDate(start.year, start.month, start.day, 0, 0, 0, tz).getTime();
    const [ey, em, ed] = e.split("-").map(Number);
    endMs = wallTimeToDate(ey, em, ed, 0, 0, 0, tz).getTime();
  } else {
    // Occurrence times from the iterator lose an unknown TZID; take it from the item's own DTSTART/DTEND.
    const zoneOf = (x?: ICALTime | null) => (x as unknown as { timezone?: string } | undefined)?.timezone;
    const sd = toDate(start, tz, zoneOf(item.startDate));
    const ed = end ? toDate(end, tz, zoneOf(item.endDate) ?? zoneOf(item.startDate)) : sd;
    startMs = sd.getTime();
    endMs = Math.max(ed.getTime(), startMs);
    s = isoInZone(sd, tz);
    e = isoInZone(new Date(endMs), tz);
  }
  if (!Number.isFinite(startMs)) return null;
  return {
    sourceId,
    uid: `${item.uid}${uidSuffix}`,
    title: item.summary || "(No title)",
    start: s,
    end: e,
    allDay,
    location: item.location || undefined,
    description: item.description || undefined,
    // internal sort keys are stripped by the caller
    ...({ _s: startMs, _e: endMs } as object),
  } as CalendarEvent;
}

const MAX_ITER = 100_000;

/** Expand events overlapping [from, to). */
export function expand(feed: ParsedFeed, sourceId: string, from: Date, to: Date, tz: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const overlaps = (ev: CalendarEvent | null): ev is CalendarEvent => {
    if (!ev) return false;
    const x = ev as unknown as { _s: number; _e: number };
    const end = x._e === x._s ? x._s + 1 : x._e;
    return x._s < to.getTime() && end > from.getTime();
  };
  for (const ev of feed.singles) {
    const made = makeEvent(sourceId, ev, ev.startDate, ev.endDate, tz, "");
    if (overlaps(made)) out.push(made);
  }
  for (const master of feed.masters) {
    const it = master.iterator();
    let n = 0;
    for (let next = it.next(); next; next = it.next()) {
      if (++n > MAX_ITER) break;
      const det = master.getOccurrenceDetails(next);
      const status = String(det.item.component.getFirstPropertyValue("status") ?? "").toUpperCase();
      const made = status === "CANCELLED" ? null : makeEvent(sourceId, det.item, det.startDate, det.endDate, tz, `@${det.recurrenceId.toString()}`);
      const startMs = toDate(next, tz, (master.startDate as unknown as { timezone?: string }).timezone).getTime();
      if (startMs >= to.getTime() + 2 * 86_400_000 && (!made || (made as unknown as { _s: number })._s >= to.getTime())) break;
      if (overlaps(made)) out.push(made);
    }
  }
  return out;
}

export function sortAndStrip(events: CalendarEvent[]): CalendarEvent[] {
  return events
    .sort((a, b) => ((a as unknown as { _s: number })._s - (b as unknown as { _s: number })._s) || a.title.localeCompare(b.title))
    .map((e) => {
      const { _s, _e, ...rest } = e as CalendarEvent & { _s?: number; _e?: number };
      void _s; void _e;
      return rest;
    });
}

export { dateKeyInZone };
