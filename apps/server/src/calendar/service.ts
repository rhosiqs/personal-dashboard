import { nanoid } from "nanoid";
import type { CalendarEventsResponse, SourceColor } from "@pd/shared";
import type { Store } from "../store/store.js";
import { expand, parseFeed, sortAndStrip, type ParsedFeed } from "./ical.js";

const TTL_MS = 10 * 60_000;
const TIMEOUT_MS = 15_000;
const MAX_FEED_BYTES = 20 * 1024 * 1024;

export function maskUrl(url: string): string {
  try {
    const u = new URL(url.replace(/^webcal:/i, "https:"));
    const parts = u.pathname.split("/").filter(Boolean);
    const last = parts.pop() ?? "";
    return `${u.host}/…/${"•".repeat(8)}/${last.length > 24 ? "…" : last}`;
  } catch {
    return "••••••••";
  }
}

export function normaliseUrl(url: string) {
  const u = url.trim().replace(/^webcal:/i, "https:");
  const parsed = new URL(u);
  if (!/^https?:$/.test(parsed.protocol)) throw new Error("Use an https:// address");
  return parsed.toString();
}

export class CalendarService {
  private cache = new Map<string, { at: number; feed?: ParsedFeed; error?: string; url: string }>();
  private inflight = new Map<string, Promise<ParsedFeed>>();

  constructor(private store: Store, private fetchImpl: typeof fetch = fetch) {}

  clear() { this.cache.clear(); }

  private async fetchFeed(url: string): Promise<ParsedFeed> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await this.fetchImpl(url, { signal: ctrl.signal, headers: { accept: "text/calendar, */*" }, redirect: "follow" });
      if (!res.ok) throw new Error(`${res.status}`);
      const text = await res.text();
      if (text.length > MAX_FEED_BYTES) throw new Error("feed too large");
      if (!text.includes("BEGIN:VCALENDAR")) throw new Error("not an iCal feed");
      return parseFeed(text);
    } catch (e) {
      if ((e as Error).name === "AbortError") throw new Error("timed out after 15 s");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  private async getFeed(sourceId: string, url: string, force = false): Promise<ParsedFeed> {
    const hit = this.cache.get(sourceId);
    if (!force && hit && hit.url === url && Date.now() - hit.at < TTL_MS) {
      if (hit.feed) return hit.feed;
      throw new Error(hit.error);
    }
    const running = this.inflight.get(sourceId);
    if (running) return running;
    const p = this.fetchFeed(url)
      .then((feed) => { this.cache.set(sourceId, { at: Date.now(), feed, url }); return feed; })
      .catch((e: Error) => { this.cache.set(sourceId, { at: Date.now(), error: e.message, url }); throw e; })
      .finally(() => this.inflight.delete(sourceId));
    this.inflight.set(sourceId, p);
    return p;
  }

  async events(from: Date, to: Date): Promise<CalendarEventsResponse> {
    const settings = this.store.get("settings");
    const urls = this.store.getSecrets().icalUrls;
    const out: CalendarEventsResponse = { events: [], errors: [] };
    await Promise.all(
      settings.calendarSources.filter((s) => s.enabled).map(async (src) => {
        const url = urls[src.id];
        if (!url) { out.errors.push({ sourceId: src.id, label: src.label, message: "no address saved" }); return; }
        try {
          const feed = await this.getFeed(src.id, url);
          out.events.push(...expand(feed, src.id, from, to, settings.timezone));
        } catch (e) {
          out.errors.push({ sourceId: src.id, label: src.label, message: (e as Error).message });
        }
      }),
    );
    out.events = sortAndStrip(out.events);
    return out;
  }

  async test(url: string): Promise<{ ok: boolean; count?: number; error?: string }> {
    try {
      const feed = await this.fetchFeed(url);
      const now = new Date();
      const tz = this.store.get("settings").timezone;
      const n = expand(feed, "test", now, new Date(now.getTime() + 30 * 86_400_000), tz).length;
      return { ok: true, count: n };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async addSource(label: string, color: SourceColor, url: string) {
    const id = nanoid(10);
    await this.store.updateSecrets((s) => { s.icalUrls[id] = url; });
    return this.store.update("settings", (d) => { d.calendarSources.push({ id, label, color, enabled: true }); });
  }

  async seed(seed: { label: string; url: string }[]) {
    if (!seed.length || this.store.get("settings").calendarSources.length) return;
    const colors: SourceColor[] = ["blue", "purple", "teal", "orange", "pink", "green", "yellow", "grey"];
    let i = 0;
    for (const s of seed) {
      try { await this.addSource(s.label, colors[i++ % colors.length], normaliseUrl(s.url)); } catch { /* skip bad seed */ }
    }
  }
}
