import { useEffect, useSyncExternalStore } from "react";
import type { CalendarEvent, CalendarEventsResponse, SourceColor } from "@pd/shared";
import { api } from "./api";
import { store, useDoc } from "./store";
import { addDaysToKey, dateKeyInZone, keyToDate, weekdayIndex } from "./time";

type Entry = { data?: CalendarEventsResponse; loading: boolean; error?: string; at: number; promise?: Promise<void> };
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
let ver = 0;
const emit = () => { ver++; listeners.forEach((l) => l()); };
const TTL = 10 * 60_000;
/** Colours the feeds declare for themselves, by source id (filled from event and source-status responses). */
const feedColors = new Map<string, string>();
export function noteFeedColors(map: Record<string, string | undefined> | undefined) {
  for (const [id, c] of Object.entries(map ?? {})) if (c) feedColors.set(id, c);
}

function load(from: string, to: string, force = false) {
  const key = `${from}|${to}`;
  const e = cache.get(key);
  if (e?.promise) return e.promise;
  if (!force && e && Date.now() - e.at < TTL) return Promise.resolve();
  const entry: Entry = { ...(e ?? { at: 0 }), loading: true };
  entry.promise = api<CalendarEventsResponse>("GET", `/api/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
    .then((data) => { noteFeedColors(data.feedColors); cache.set(key, { data, loading: false, at: Date.now() }); })
    .catch((err: Error) => { cache.set(key, { ...entry, loading: false, error: err.message, at: Date.now(), promise: undefined }); })
    .finally(() => emit());
  cache.set(key, entry);
  emit();
  return entry.promise;
}

export async function refreshCalendar() {
  await api("POST", "/api/calendar/refresh");
  const keys = [...cache.keys()];
  cache.clear();
  await Promise.all(keys.map((k) => { const [f, t] = k.split("|"); return load(f, t, true); }));
}

/** Events in [fromKey, toKey) (date keys in the configured zone). */
export function useEvents(fromKey: string, toKey: string, enabled = true) {
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => ver);
  const settings = useDoc("settings");
  const tz = settings.timezone;
  const from = keyToDate(fromKey, tz).toISOString();
  const to = keyToDate(toKey, tz).toISOString();
  const hasSources = settings.calendarSources.some((s) => s.enabled);
  useEffect(() => {
    if (!enabled || !hasSources) return;
    void load(from, to);
    const t = setInterval(() => { if (!document.hidden) void load(from, to); }, TTL);
    return () => clearInterval(t);
  }, [from, to, enabled, hasSources]);
  const e = cache.get(`${from}|${to}`);
  return { events: e?.data?.events ?? [], errors: e?.data?.errors ?? [], loading: !!e?.loading && !e.data, error: e?.error, hasSources };
}

/** The shared range used by Calendar and Clock: start of this week to 15 days ahead. */
export function sharedRange(tz: string, now = new Date(store.now())) {
  const today = dateKeyInZone(now, tz);
  const back = (weekdayIndex(today) + 6) % 7; // to Monday
  return { from: addDaysToKey(today, -back), to: addDaysToKey(today, 15), today };
}

export function useSharedEvents() {
  const tz = store.get("settings").timezone;
  const { from, to } = sharedRange(tz);
  return useEvents(from, to);
}

export function eventStartMs(e: CalendarEvent, tz: string) {
  return e.allDay ? keyToDate(e.start, tz).getTime() : new Date(e.start).getTime();
}
export function eventEndMs(e: CalendarEvent, tz: string) {
  return e.allDay ? keyToDate(e.end, tz).getTime() : new Date(e.end).getTime();
}
/** Date keys an event covers (all-day end is exclusive). */
export function eventDayKeys(e: CalendarEvent, tz: string): string[] {
  const s = e.allDay ? e.start : dateKeyInZone(new Date(e.start), tz);
  let end = e.allDay ? addDaysToKey(e.end, -1) : dateKeyInZone(new Date(Math.max(new Date(e.end).getTime() - 1, new Date(e.start).getTime())), tz);
  if (end < s) end = s;
  const out: string[] = [];
  for (let k = s; k <= end && out.length < 62; k = addDaysToKey(k, 1)) out.push(k);
  return out;
}

/** Events for [fromKey, toKey): served from the shared range when it covers them, so no extra request is made. */
export function useEventsFor(fromKey: string, toKey: string, enabled = true) {
  const tz = store.get("settings").timezone;
  const shared = sharedRange(tz);
  const inside = fromKey >= shared.from && toKey <= shared.to;
  const r = useEvents(inside ? shared.from : fromKey, inside ? shared.to : toKey, enabled);
  const events = r.events.filter((e) => eventDayKeys(e, tz).some((k) => k >= fromKey && k < toKey));
  return { ...r, events };
}

export function sourceOf(id: string) {
  return store.get("settings").calendarSources.find((s) => s.id === id);
}
/** Fallback when a feed declares no colour: a palette colour by the source's position, so sources still differ. */
const autoPalette: SourceColor[] = ["blue", "purple", "teal", "orange", "pink", "green", "yellow"];
export function sourceColorVar(id: string) {
  const list = store.get("settings").calendarSources;
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return "var(--role-grey)";
  const c = list[i].color;
  if (c.startsWith("#")) return c;
  if (c !== "feed") return `var(--source-${c})`;
  // No colour in the feed: a palette colour picked from the source's id, so reordering keeps it.
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return feedColors.get(id) ?? `var(--source-${autoPalette[h % autoPalette.length]})`;
}
/** True when the source follows its feed but the feed declared no colour (or has not been fetched yet). */
export function feedColorMissing(id: string) {
  return !feedColors.has(id);
}
export function sortEvents(list: CalendarEvent[], tz: string) {
  return [...list].sort((a, b) => (a.allDay === b.allDay ? eventStartMs(a, tz) - eventStartMs(b, tz) : a.allDay ? -1 : 1));
}
