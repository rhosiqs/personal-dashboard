import { useState } from "react";
import { Plus, X } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { useDoc } from "../lib/store";
import { useNow } from "../lib/useNow";
import { dateKeyInZone } from "../lib/time";
import { clampN, fitDigits } from "../lib/util";

export type Zone = { tz: string; label: string };
const fallbackZones: Zone[] = [{ tz: "America/New_York", label: "New York" }, { tz: "Europe/London", label: "London" }, { tz: "Asia/Tokyo", label: "Tokyo" }];
export const zonesOf = (v: unknown): Zone[] =>
  Array.isArray(v) ? v.filter((z): z is Zone => !!z && typeof (z as Zone).tz === "string" && isZone((z as Zone).tz)).slice(0, 12) : fallbackZones;
function isZone(tz: string) { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } }
export const cityOf = (tz: string) => tz.split("/").pop()!.replace(/_/g, " ");

function hm(now: number, tz: string, hour12: boolean) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12 }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { text: `${get("hour")}:${get("minute")}`, suffix: hour12 ? get("dayPeriod").toUpperCase() : "" };
}
/** Offset of `tz` from the home zone in minutes at `now`. */
function offsetMin(now: number, tz: string, home: string) {
  const at = (z: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  };
  return Math.round((at(tz) - at(home)) / 60_000);
}
function relText(now: number, tz: string, home: string) {
  const off = offsetMin(now, tz, home);
  const dk = dateKeyInZone(new Date(now), tz), hk = dateKeyInZone(new Date(now), home);
  const day = dk === hk ? "Today" : dk > hk ? "Tomorrow" : "Yesterday";
  if (off === 0) return day;
  const h = Math.trunc(Math.abs(off) / 60), m = Math.abs(off) % 60;
  return `${day}, ${off > 0 ? "+" : "−"}${h}${m ? `:${String(m).padStart(2, "0")}` : ""} h`;
}

/** Several time zones side by side or stacked, centred like Clock; the times fill each cell. */
export function WorldClock() {
  const { widget, width, height, fullscreen } = useWidget();
  const settings = useDoc("settings");
  const zones = zonesOf(cfg<unknown>(widget, "zones", fallbackZones));
  const now = useNow(1000);
  if (!zones.length) return <div className="caption" style={{ padding: 16, textAlign: "center" }}>No cities yet. Add some in this widget's settings.</div>;
  const n = zones.length;
  const availH = (fullscreen ? height * 0.8 : height - 46) - 12;
  // Use the space (2026-12-21): try every column count and keep the one with the biggest digits,
  // so a wide, short widget puts the cities side by side instead of stacking them.
  const chars = 5 + (settings.clock.hour12 ? 1.5 : 0);
  const sizeFor = (c: number) => {
    const r = Math.ceil(n / c);
    const cw = (width - 24) / c, ch = availH / r;
    const lb = clampN(Math.round(ch * 0.16), 11, 28), sb = clampN(Math.round(ch * 0.13), 10, 22);
    return { c, lb, sb, big: fitDigits(cw - 12, ch - lb * 1.4 - sb * 1.4 - 8, chars, { min: 14, max: 220 }) };
  };
  let best = sizeFor(1);
  for (let c = 2; c <= n; c++) { const s = sizeFor(c); if (s.big > best.big + 0.5) best = s; }
  const { c: cols, lb: label, sb: sub, big } = best;
  return (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, alignContent: "center", alignItems: "center", padding: "0 12px 12px", gap: 0 }}>
      {zones.map((z, i) => {
        const t = hm(now, z.tz, settings.clock.hour12);
        return (
          <div key={`${z.tz}-${i}`} data-zone={z.tz} style={{ display: "grid", justifyItems: "center", textAlign: "center", minWidth: 0, padding: "2px 4px" }}>
            <div className="ellipsis secondary" style={{ fontSize: label, lineHeight: 1.4, maxWidth: "100%" }}>{z.label || cityOf(z.tz)}</div>
            <div className="mono" data-digits style={{ fontSize: big, lineHeight: 1.1, fontWeight: 500, whiteSpace: "nowrap" }}>
              {t.text}{t.suffix && <span style={{ fontSize: big / 3, color: "var(--text-secondary)", marginLeft: 4 }}>{t.suffix}</span>}
            </div>
            <div className="caption ellipsis" style={{ fontSize: sub, lineHeight: 1.4, maxWidth: "100%" }}>{relText(now, z.tz, settings.timezone)}</div>
          </div>
        );
      })}
    </div>
  );
}

export function WorldClockSettings() {
  const { widget, setConfig } = useWidget();
  const zones = zonesOf(cfg<unknown>(widget, "zones", fallbackZones));
  const all = (() => { try { return Intl.supportedValuesOf("timeZone"); } catch { return zones.map((z) => z.tz); } })();
  const [pick, setPick] = useState("");
  const save = (list: Zone[]) => setConfig({ zones: list });
  const add = () => {
    const tz = all.find((z) => z.toLowerCase() === pick.trim().toLowerCase()) ?? all.find((z) => cityOf(z).toLowerCase() === pick.trim().toLowerCase());
    if (!tz) return;
    save([...zones, { tz, label: cityOf(tz) }].slice(0, 12)); setPick("");
  };
  return (
    <div className="field"><span>Cities and time zones</span>
      <div style={{ display: "grid", gap: 4 }}>
        {zones.map((z, i) => (
          <div key={`${z.tz}-${i}`} className="row" style={{ gap: 4 }}>
            <input className="input" style={{ width: 96 }} aria-label={`Label for ${z.tz}`} defaultValue={z.label} maxLength={40}
              onBlur={(e) => { const v = e.target.value.trim(); if (v !== z.label) save(zones.map((x, j) => (j === i ? { ...x, label: v || cityOf(x.tz) } : x))); }} />
            <span className="caption mono ellipsis grow" title={z.tz}>{z.tz}</span>
            <button type="button" className="icon-btn sm" aria-label={`Remove ${z.label || z.tz}`} onClick={() => save(zones.filter((_, j) => j !== i))}><X size={14} /></button>
          </div>
        ))}
        <div className="row" style={{ gap: 4 }}>
          <input className="input grow" list={`zones-${widget.id}`} placeholder="City or zone, e.g. Paris" aria-label="Add a city or time zone" value={pick}
            onChange={(e) => setPick(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
          <button type="button" className="icon-btn sm" aria-label="Add city" onClick={add} disabled={zones.length >= 12}><Plus size={14} /></button>
          <datalist id={`zones-${widget.id}`}>{all.map((z) => <option key={z} value={z} />)}</datalist>
        </div>
      </div>
    </div>
  );
}
