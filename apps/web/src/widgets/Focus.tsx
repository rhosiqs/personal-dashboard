import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { FocusRecord, FocusResponse } from "@pd/shared";
import { ChevronLeft, ChevronRight, RefreshCw, Target } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { ApiError, get } from "../lib/api";
import { useDoc } from "../lib/store";
import { useNow } from "../lib/useNow";
import { addDaysToKey, dateKeyInZone, fmtTime } from "../lib/time";
import { daySlots, daysBetween, fmtFocus, focusStats, keyToInstant, periodOf, trendPoints, type FocusRange } from "../lib/focus";
import { EmptyState, Segmented } from "../ui/ui";
import { clampN, cx } from "../lib/util";

type View = "trend" | "distribution" | "heatmap" | "sessions";
const ACCENT = "var(--role-teal)";
/** Colours for the task bars, in order; the rest share grey. */
const TASK_COLORS = ["var(--role-teal)", "var(--role-blue)", "var(--role-purple)", "var(--role-amber)", "var(--role-pink)", "var(--role-green)", "var(--source-yellow)", "var(--role-red)"];
const POLL_MS = 5 * 60_000;

type State = { data: FocusResponse | null; error: string | null; status: number | null; loading: boolean };

/** Focus records of [from, to); refreshed every 5 minutes while the period includes now and the tab is visible. */
function useFocus(from: string, to: string, live: boolean) {
  const [st, setSt] = useState<State>({ data: null, error: null, status: null, loading: true });
  const seq = useRef(0);
  const load = useCallback(async (refresh = false) => {
    const n = ++seq.current;
    setSt((s) => ({ ...s, loading: true }));
    try {
      const r = await get<FocusResponse>(`/api/ticktick/focus?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${refresh ? "&refresh=1" : ""}`);
      if (n === seq.current) setSt({ data: r, error: null, status: 200, loading: false });
    } catch (e) {
      if (n === seq.current) setSt((s) => ({ data: s.data?.from === from ? s.data : null, error: (e as Error).message, status: e instanceof ApiError ? e.status : null, loading: false }));
    }
  }, [from, to]);
  useEffect(() => {
    setSt({ data: null, error: null, status: null, loading: true });
    void load();
    if (!live) return;
    const t = setInterval(() => { if (!document.hidden) void load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load, live]);
  return { ...st, reload: load };
}

const fmtDay = (k: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) =>
  new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" }).format(new Date(`${k}T12:00:00Z`));

/** Focus: TickTick focus time (Pomo and stopwatch) with the tasks it went to, as a curve, distribution, heatmap or list. */
export function Focus() {
  const { widget, width, height, fullscreen, setConfig } = useWidget();
  const settings = useDoc("settings");
  const tz = settings.timezone;
  const range = cfg<FocusRange>(widget, "range", "week");
  const view = cfg<View>(widget, "view", "trend");
  const sundayFirst = cfg<string>(widget, "weekStart", "mon") === "sun";
  const now = useNow(60_000);
  const today = dateKeyInZone(new Date(now), tz);
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [range]);
  const period = periodOf(range, today, offset, sundayFirst);
  const fromIso = keyToInstant(period.start, tz).toISOString(), toIso = keyToInstant(period.end, tz).toISOString();
  const live = today >= period.start && today < period.end;
  const st = useFocus(fromIso, toIso, live);
  const records = useMemo(() => st.data?.records ?? [], [st.data]);
  const stats = useMemo(() => focusStats(records, tz, sundayFirst), [records, tz, sundayFirst]);

  const narrow = width < 440 && !fullscreen;
  // Charts are drawn in real pixels: measure the space left under the controls.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [st.status]);
  const daysSoFar = live ? daysBetween(period.start, today) + 1 : daysBetween(period.start, period.end);

  if (st.status === 401) {
    const reconnect = st.error === "Reconnect TickTick";
    return <EmptyState icon={<Target size={24} />} title={reconnect ? "Reconnect TickTick" : "TickTick is not connected"}
      help={reconnect ? "The TickTick token expired or was revoked." : "Connect your TickTick account in Settings to see focus time."}
      action={<a className="btn" href="/settings?section=ticktick">Open Settings</a>} />;
  }
  if (st.status === 403) {
    return <EmptyState icon={<Target size={24} />} title="TickTick does not allow reading focus records"
      help="Disconnect and connect TickTick again in Settings so it asks for access again."
      action={<a className="btn" href="/settings?section=ticktick">Open Settings</a>} />;
  }

  const bodyW = Math.max(120, Math.floor(box.w || width - 24));
  const bodyH = Math.max(80, Math.floor(box.h || height - 120));
  const views: { value: View; label: string }[] = [
    { value: "trend", label: "Trend" },
    { value: "distribution", label: narrow ? "Split" : "Distribution" },
    { value: "heatmap", label: narrow ? "Heat" : "Heatmap" },
    { value: "sessions", label: narrow ? "List" : "Sessions" },
  ];

  return (
    <div className="focus-w" aria-busy={st.loading}>
      <div className="row focus-bar">
        <Segmented label="Period" value={range} onChange={(v) => setConfig({ range: v })}
          options={[{ value: "day", label: narrow ? "D" : "Day" }, { value: "week", label: narrow ? "W" : "Week" }, { value: "month", label: narrow ? "M" : "Month" }, { value: "year", label: narrow ? "Y" : "Year" }]} />
        <span className="mono grow ellipsis focus-period" data-tip={period.label}>{period.label}</span>
        {offset !== 0 && <button className="btn small" onClick={() => setOffset(0)}>{range === "day" ? "Today" : range === "week" ? "This week" : range === "month" ? "This month" : "This year"}</button>}
        <button className="icon-btn sm" aria-label={`Previous ${range}`} onClick={() => setOffset((o) => o - 1)}><ChevronLeft size={16} /></button>
        <button className="icon-btn sm" aria-label={`Next ${range}`} disabled={live} onClick={() => setOffset((o) => o + 1)}><ChevronRight size={16} /></button>
        <button className="icon-btn sm" aria-label="Refresh from TickTick" data-tip={st.data?.syncedAt ? `Synced ${fmtTime(new Date(st.data.syncedAt), tz, settings.clock.hour12)}` : "Refresh"}
          onClick={() => void st.reload(true)}><RefreshCw size={14} className={cx(st.loading && "spin")} /></button>
      </div>
      <div className="row focus-stats" aria-label="Totals">
        <Stat label="Total" value={fmtFocus(stats.total, true)} accent />
        {range !== "day" && <Stat label="Daily avg" value={fmtFocus(daysSoFar ? stats.total / daysSoFar : 0)} />}
        <Stat label="Sessions" value={String(stats.sessions)} />
        {!narrow && <Stat label="Pomos" value={String(stats.pomos)} />}
      </div>
      <div className="row" style={{ marginBottom: 6 }}>
        <Segmented label="View" value={view} onChange={(v) => setConfig({ view: v })} options={views} />
      </div>
      <div className="focus-body grow" ref={bodyRef}>
        {st.error && !st.data ? (
          <EmptyState title="Cannot load focus records" help={st.error} action={<button className="btn" onClick={() => void st.reload(true)}>Try again</button>} />
        ) : !st.data ? (
          <div aria-busy="true" style={{ display: "grid", gap: 8 }}>{[80, 60, 70].map((w, i) => <div key={i} className="skel" style={{ width: `${w}%` }} />)}</div>
        ) : range === "day" && view === "trend" ? (
          <DayTimeline records={records} tz={tz} hour12={settings.clock.hour12} byHour={stats.byHour} dayStart={keyToInstant(period.start, tz).getTime()} now={live ? now : null} w={bodyW} h={bodyH} />
        ) : range === "day" && view === "heatmap" ? (
          <DayHeatmap records={records} dayStart={keyToInstant(period.start, tz).getTime()} hour12={settings.clock.hour12} w={bodyW} h={bodyH} />
        ) : view === "trend" ? (
          <Trend range={range} start={period.start} end={period.end} today={today} byDay={stats.byDay} sundayFirst={sundayFirst} w={bodyW} h={bodyH} />
        ) : view === "distribution" ? (
          <Distribution stats={stats} w={bodyW} h={bodyH} />
        ) : view === "heatmap" ? (
          range === "year"
            ? <YearHeatmap start={period.start} end={period.end} byDay={stats.byDay} sundayFirst={sundayFirst} w={bodyW} h={bodyH} />
            : <HourHeatmap grid={stats.byWeekdayHour} sundayFirst={sundayFirst} w={bodyW} h={bodyH} />
        ) : (
          <Sessions records={records} tz={tz} hour12={settings.clock.hour12} />
        )}
        {st.error && st.data && <div className="caption c-red" role="status">Could not refresh: {st.error}</div>}
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="focus-stat">
      <span className="label">{label}</span>
      <span className="mono" style={accent ? { color: ACCENT } : undefined}>{value}</span>
    </div>
  );
}

/** Rounded top of the y axis, in hours, so the grid lines land on whole numbers. */
function niceMaxH(maxS: number) {
  const h = maxS / 3600;
  if (h <= 0) return 1;
  // Quarters of these land on whole minutes and read well: 15m, 30m, 1h30, 2h...
  for (const s of [1, 2, 4, 6, 8, 12, 16, 20, 24, 40, 60, 80, 100, 120]) if (h <= s) return s;
  return Math.ceil(h / 40) * 40;
}

function Trend({ range, start, end, today, byDay, sundayFirst, w, h }: {
  range: FocusRange; start: string; end: string; today: string; byDay: Map<string, number>; sundayFirst: boolean; w: number; h: number;
}) {
  const pts = trendPoints(range, start, end, byDay, sundayFirst);
  const [hover, setHover] = useState<number | null>(null);
  const padL = 34, padR = 8, padT = 10, padB = 20;
  const cw = w - padL - padR, ch = Math.max(40, h - padT - padB);
  const top = niceMaxH(Math.max(0, ...pts.map((p) => p.seconds)));
  const x = (i: number) => padL + (pts.length <= 1 ? cw / 2 : (i / (pts.length - 1)) * cw);
  const y = (s: number) => padT + ch - clampN(s / 3600 / top, 0, 1) * ch;
  // Future days of the current period are not drawn.
  const upto = pts.findIndex((p) => p.key > today);
  const shown = upto < 0 ? pts : pts.slice(0, Math.max(1, range === "year" ? upto : upto));
  const line = shown.map((p, i) => `${x(i).toFixed(1)},${y(p.seconds).toFixed(1)}`).join(" ");
  const area = shown.length > 1 ? `${x(0).toFixed(1)},${padT + ch} ${line} ${x(shown.length - 1).toFixed(1)},${padT + ch}` : "";
  const avg = shown.length ? shown.reduce((a, p) => a + p.seconds, 0) / shown.length : 0;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => top * f);
  const label = (k: string) => range === "week" ? fmtDay(k, { weekday: "short" }) : range === "month" ? String(Number(k.slice(8))) : fmtDay(k, { month: "short" });
  const labelEvery = range === "week" ? 1 : range === "month" ? (cw / pts.length < 16 ? 5 : 2) : 1;
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * w;
    const i = Math.round(((fx - padL) / cw) * (pts.length - 1));
    setHover(i >= 0 && i < shown.length ? i : null);
  };
  const hp = hover !== null ? shown[hover] : null;
  const unit = range === "year" ? "per week" : "per day";
  return (
    <svg className="focus-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Focus time ${unit}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={padL} x2={w - padR} y1={y(t * 3600)} y2={y(t * 3600)} className="focus-grid" />
          <text x={padL - 6} y={y(t * 3600) + 3} textAnchor="end" className="focus-axis">{fmtTick(t)}</text>
        </g>
      ))}
      {pts.map((p, i) => {
        if (range === "year") {
          const prev = pts[i - 1];
          if (prev && prev.key.slice(5, 7) === p.key.slice(5, 7)) return null;
          if (cw < 360 && Number(p.key.slice(5, 7)) % 3 !== 1) return null;
        } else if (i % labelEvery !== 0 && !(range === "month" && i === pts.length - 1)) return null;
        return <text key={p.key} x={x(i)} y={h - 5} textAnchor="middle" className={cx("focus-axis", p.key === today && "now")}>{label(p.key)}</text>;
      })}
      {avg > 0 && <line x1={padL} x2={w - padR} y1={y(avg)} y2={y(avg)} className="focus-avg"><title>Average {fmtFocus(avg)} {unit}</title></line>}
      {area && <polygon points={area} style={{ fill: `color-mix(in srgb, ${ACCENT} 16%, transparent)` }} />}
      {shown.length > 1 && <polyline points={line} fill="none" style={{ stroke: ACCENT }} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
      {(range !== "year" || shown.length === 1) && shown.map((p, i) => <circle key={p.key} cx={x(i)} cy={y(p.seconds)} r={range === "week" ? 3 : 2} style={{ fill: ACCENT }} />)}
      {hp && hover !== null && (
        <g pointerEvents="none">
          <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ch} className="focus-cursor" />
          <circle cx={x(hover)} cy={y(hp.seconds)} r={4} style={{ fill: ACCENT, stroke: "var(--surface)", strokeWidth: 2 }} />
          <TipBox x={x(hover)} y={padT} w={w} text={`${range === "year" ? `Week of ${fmtDay(hp.key, { month: "short", day: "numeric" })}` : fmtDay(hp.key)}: ${fmtFocus(hp.seconds, true)}`} />
        </g>
      )}
    </svg>
  );
}

/** Readout that follows the pointer over a chart, shown at once (a native title shows late and small). */
function HoverTip({ x, y, w, lines }: { x: number; y: number; w: number; lines: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tw, setTw] = useState(160);
  const text = lines.join("\n");
  useLayoutEffect(() => { if (ref.current) setTw(ref.current.offsetWidth); }, [text]);
  const left = clampN(x - tw / 2, 0, Math.max(0, w - tw));
  return (
    <div ref={ref} className="focus-hover" role="status" style={{ left, top: y }}>
      {lines.map((l, i) => <div key={i} className={i === 0 ? "mono" : "ellipsis"}>{l}</div>)}
    </div>
  );
}

/** Pointer position inside an element, in its own (unzoomed) pixels; null when outside. */
function usePointer() {
  const [p, setP] = useState<{ x: number; y: number } | null>(null);
  const onMouseMove = (e: MouseEvent<HTMLElement>) => {
    // The widget body may be zoomed (text size): the pointer and the bounding box are in screen pixels,
    // the chart in the element's own pixels. Scale by their ratio.
    const el = e.currentTarget, r = el.getBoundingClientRect();
    const sx = r.width ? el.clientWidth / r.width : 1, sy = r.height ? el.clientHeight / r.height : 1;
    setP({ x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy });
  };
  return { p, handlers: { onMouseMove, onMouseLeave: () => setP(null) } };
}

const hhmm = (ms: number, dayStart: number) => {
  const m = Math.round((ms - dayStart) / 60_000);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
const hourLabel = (h: number, hour12: boolean) => hour12 ? `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}` : `${String(h).padStart(2, "0")}:00`;

/** Day view: the day's sessions on a 24-hour line (coloured by task), with focus time per hour below. */
function DayTimeline({ records, tz, hour12, byHour, dayStart, now, w, h }: {
  records: FocusRecord[]; tz: string; hour12: boolean; byHour: number[]; dayStart: number; now: number | null; w: number; h: number;
}) {
  const { p, handlers } = usePointer();
  if (!records.length) return <EmptyState title="No focus time on this day" help="Focus sessions from TickTick (Pomo or stopwatch) appear here." />;
  const padL = 4, padR = 4, laneH = 28, axisH = 14;
  const cw = w - padL - padR;
  const x = (ms: number) => padL + clampN((ms - dayStart) / 86_400_000, 0, 1) * cw;
  // Colour by task, in the order the tasks first appear.
  const order = new Map<string, number>();
  for (const r of records) { const k = r.tasks[0]?.id ?? r.tasks[0]?.title ?? ""; if (k && !order.has(k)) order.set(k, order.size); }
  const color = (r: FocusRecord) => { const k = r.tasks[0]?.id ?? r.tasks[0]?.title ?? ""; return k ? TASK_COLORS[order.get(k)! % TASK_COLORS.length] : "var(--role-grey)"; };
  const barsH = Math.max(0, Math.min(140, h - laneH - axisH - 30));
  const every = cw < 360 ? 6 : 3;
  // Session under the pointer, or the nearest one within 6 px (short sessions are thin).
  const t = p ? dayStart + ((p.x - padL) / cw) * 86_400_000 : null;
  const hit = t === null ? null : records.find((r) => Date.parse(r.start) <= t && t < Date.parse(r.end))
    ?? records.find((r) => Math.min(Math.abs(x(Date.parse(r.start)) - p!.x), Math.abs(x(Date.parse(r.end)) - p!.x)) <= 6) ?? null;
  const tip = p && t !== null ? (hit
    ? [`${fmtTime(new Date(hit.start), tz, hour12)}–${fmtTime(new Date(hit.end), tz, hour12)} · ${fmtFocus(hit.seconds, true)}`, hit.tasks.map((k) => k.title).join(", ") || "No task", ...(hit.note ? [hit.note] : [])]
    : [`${hhmm(clampN(t, dayStart, dayStart + 86_399_000), dayStart)}`, "No focus"]) : null;
  return (
    <div className="focus-day">
      <div style={{ position: "relative" }} {...handlers}>
        <svg className="focus-svg" width={w} height={laneH + axisH} viewBox={`0 0 ${w} ${laneH + axisH}`} role="img" aria-label="Focus sessions on this day">
          <rect x={padL} y={0} width={cw} height={laneH} rx={4} style={{ fill: "var(--raised)" }} />
          {Array.from({ length: 25 }, (_, i) => i % every === 0 && (
            <g key={i}>
              <line x1={padL + (i / 24) * cw} x2={padL + (i / 24) * cw} y1={0} y2={laneH} className="focus-grid" />
              {i < 24 && <text x={padL + (i / 24) * cw} y={laneH + axisH - 2} textAnchor={i === 0 ? "start" : "middle"} className="focus-axis">{String(i).padStart(2, "0")}</text>}
            </g>
          ))}
          {records.map((r) => {
            const a = x(Date.parse(r.start)), b = x(Date.parse(r.end));
            return <rect key={r.id} x={a} y={2} width={Math.max(2, b - a)} height={laneH - 4} rx={3} style={{ fill: color(r), opacity: hit && hit.id !== r.id ? 0.45 : 1 }} />;
          })}
          {now !== null && <line x1={x(now)} x2={x(now)} y1={0} y2={laneH} style={{ stroke: "var(--role-red)", strokeWidth: 2 }} />}
          {p && <line x1={p.x} x2={p.x} y1={0} y2={laneH} className="focus-cursor" pointerEvents="none" />}
        </svg>
        {tip && p && <HoverTip x={p.x} y={laneH + axisH + 4} w={w} lines={tip} />}
      </div>
      {barsH >= 40 && (
        <div>
          <div className="label" style={{ margin: "8px 0 4px" }}>Time per hour</div>
          <HourBars hours={byHour} w={w} h={barsH} hour12={hour12} />
        </div>
      )}
    </div>
  );
}

/** Day heatmap: 24 hours across, six 10-minute rows down; a full cell = 10 focused minutes. */
function DayHeatmap({ records, dayStart, hour12, w, h }: { records: FocusRecord[]; dayStart: number; hour12: boolean; w: number; h: number }) {
  const { p, handlers } = usePointer();
  if (!records.length) return <EmptyState title="No focus time on this day" help="Focus sessions from TickTick (Pomo or stopwatch) appear here." />;
  const slots = daySlots(records, dayStart, 10);
  const padL = 30, padT = 4, padB = 34;
  const cw = (w - padL) / 24, ch = clampN((h - padT - padB) / 6, 10, 44);
  const gh = padT + 6 * ch;
  const lv = (s: number) => (s <= 0 ? 0 : clampN(Math.ceil((s / 600) * 4), 1, 4));
  const hr = p ? Math.floor((p.x - padL) / cw) : -1, row = p ? Math.floor((p.y - padT) / ch) : -1;
  const inGrid = hr >= 0 && hr < 24 && row >= 0 && row < 6;
  const hourTotal = inGrid ? slots.slice(hr * 6, hr * 6 + 6).reduce((a, b) => a + b, 0) : 0;
  const tip = inGrid ? [
    `${String(hr).padStart(2, "0")}:${row}0–${row === 5 ? String((hr + 1) % 24).padStart(2, "0") + ":00" : `${String(hr).padStart(2, "0")}:${row + 1}0`} · ${fmtFocus(slots[hr * 6 + row], true)}`,
    `${hourLabel(hr, hour12)} hour: ${fmtFocus(hourTotal, true)}`,
  ] : null;
  return (
    <div style={{ position: "relative" }} {...handlers}>
      <svg className="focus-svg" width={w} height={gh + padB} viewBox={`0 0 ${w} ${gh + padB}`} role="img" aria-label="Focus time per 10 minutes of this day">
        {[0, 3].map((r) => <text key={r} x={padL - 4} y={padT + r * ch + ch / 2 + 3} textAnchor="end" className="focus-axis">{`:${r}0`}</text>)}
        {slots.map((s, i) => {
          const h0 = Math.floor(i / 6), r = i % 6;
          return <rect key={i} x={padL + h0 * cw} y={padT + r * ch} width={Math.max(1, cw - 2)} height={Math.max(1, ch - 2)} rx={Math.min(3, cw / 4)}
            style={{ fill: cellFill(lv(s)), stroke: inGrid && h0 === hr && r === row ? "var(--text)" : "none" }} />;
        })}
        {Array.from({ length: 24 }, (_, i) => i % (w < 400 ? 6 : 3) === 0 && <text key={i} x={padL + i * cw} y={gh + 11} className="focus-axis">{String(i).padStart(2, "0")}</text>)}
        <Legend x={w - 150} y={gh + 18} less="0" more="10 min" />
      </svg>
      {tip && p && <HoverTip x={p.x} y={Math.min(p.y + 14, gh)} w={w} lines={tip} />}
    </div>
  );
}

function fmtTick(h: number) {
  if (Number.isInteger(h)) return `${h}h`;
  if (h < 1) return `${Math.round(h * 60)}m`;
  return `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
}

function TipBox({ x, y, w, text }: { x: number; y: number; w: number; text: string }) {
  const tw = text.length * 6.4 + 14;
  const left = clampN(x - tw / 2, 0, w - tw);
  return (
    <g>
      <rect x={left} y={y} width={tw} height={20} rx={5} className="focus-tip" />
      <text x={left + tw / 2} y={y + 14} textAnchor="middle" className="focus-tip-text">{text}</text>
    </g>
  );
}

function Distribution({ stats, w, h }: { stats: ReturnType<typeof focusStats>; w: number; h: number }) {
  if (!stats.total) return <EmptyState title="No focus time in this period" help="Focus sessions from TickTick (Pomo or stopwatch) appear here." />;
  const showHours = h >= 200;
  const hoursH = showHours ? Math.min(110, Math.round(h * 0.38)) : 0;
  const rowH = 24;
  const maxRows = Math.max(1, Math.floor((h - hoursH - (showHours ? 18 : 0)) / rowH));
  const tasks = stats.byTask;
  const rows = tasks.length > maxRows ? [...tasks.slice(0, maxRows - 1), { key: "__other", title: `Other (${tasks.length - maxRows + 1})`, seconds: tasks.slice(maxRows - 1).reduce((a, t) => a + t.seconds, 0), projectName: undefined }] : tasks;
  const top = Math.max(...rows.map((r) => r.seconds));
  return (
    <div className="focus-dist">
      <div role="list" aria-label="Focus time by task">
        {rows.map((t, i) => {
          const color = t.key === "" || t.key === "__other" ? "var(--role-grey)" : TASK_COLORS[i % TASK_COLORS.length];
          const pct = Math.round((100 * t.seconds) / stats.total);
          return (
            <div role="listitem" key={t.key} className="focus-task" data-tip={`${t.title}${t.projectName ? ` (${t.projectName})` : ""}: ${fmtFocus(t.seconds, true)}, ${pct}%`}>
              <span className={cx("ellipsis", t.key === "" && "c-grey")}>{t.title}</span>
              <span className="focus-track"><span style={{ width: `${(100 * t.seconds) / top}%`, background: color }} /></span>
              <span className="mono focus-num">{fmtFocus(t.seconds)}</span>
              <span className="mono focus-num caption">{pct}%</span>
            </div>
          );
        })}
      </div>
      {showHours && (
        <div>
          <div className="label" style={{ margin: "8px 0 4px" }}>Time of day</div>
          <HourBars hours={stats.byHour} w={w} h={hoursH} />
        </div>
      )}
    </div>
  );
}

function HourBars({ hours, w, h, hour12 = false }: { hours: number[]; w: number; h: number; hour12?: boolean }) {
  const { p, handlers } = usePointer();
  const top = Math.max(1, ...hours);
  const padB = 14, bw = w / 24;
  const hi = p ? Math.floor(p.x / bw) : -1;
  const ok = hi >= 0 && hi < 24;
  return (
    <div style={{ position: "relative" }} {...handlers}>
      <svg className="focus-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Focus time by hour of day">
        {ok && <rect x={hi * bw} y={0} width={bw} height={h - padB} rx={3} style={{ fill: "var(--raised)" }} />}
        {hours.map((s, i) => {
          const bh = ((h - padB - 2) * s) / top;
          return (
            <g key={i}>
              <rect x={i * bw + 1} y={h - padB - bh} width={Math.max(1, bw - 2)} height={Math.max(s ? 1 : 0, bh)} rx={2} style={{ fill: ACCENT, opacity: ok && i !== hi ? 0.55 : 0.9 }} />
              {i % (w < 360 ? 6 : 3) === 0 && <text x={i * bw + bw / 2} y={h - 2} textAnchor="middle" className="focus-axis">{String(i).padStart(2, "0")}</text>}
            </g>
          );
        })}
      </svg>
      {ok && p && <HoverTip x={hi * bw + bw / 2} y={0} w={w} lines={[`${hourLabel(hi, hour12)} · ${fmtFocus(hours[hi], true)}`]} />}
    </div>
  );
}

function level(s: number, max: number) {
  if (s <= 0 || max <= 0) return 0;
  return clampN(Math.ceil((s / max) * 4), 1, 4);
}
const LEVEL_MIX = [0, 28, 50, 74, 100];
const cellFill = (lv: number) => (lv ? `color-mix(in srgb, ${ACCENT} ${LEVEL_MIX[lv]}%, var(--raised))` : "var(--raised)");

function YearHeatmap({ start, end, byDay, sundayFirst, w, h }: { start: string; end: string; byDay: Map<string, number>; sundayFirst: boolean; w: number; h: number }) {
  const { p, handlers } = usePointer();
  const wd = new Date(`${start}T12:00:00Z`).getUTCDay();
  const lead = sundayFirst ? wd : (wd + 6) % 7;
  const first = addDaysToKey(start, -lead);
  const weeks = Math.ceil((daysBetween(first, end)) / 7);
  const padL = 26, padT = 14;
  const cell = clampN(Math.floor(Math.min((w - padL) / weeks, (h - padT - 18) / 7)), 4, 18);
  const gap = cell >= 8 ? 2 : 1;
  const max = Math.max(0, ...byDay.values());
  const names = sundayFirst ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const cells = [];
  const months: { x: number; label: string }[] = [];
  const hw = p ? Math.floor((p.x - padL) / cell) : -1, hd = p ? Math.floor((p.y - padT) / cell) : -1;
  const hkRaw = hw >= 0 && hw < weeks && hd >= 0 && hd < 7 ? addDaysToKey(first, hw * 7 + hd) : null;
  const hk = hkRaw && hkRaw >= start && hkRaw < end ? hkRaw : null;
  for (let wk = 0; wk < weeks; wk++) {
    for (let d = 0; d < 7; d++) {
      const k = addDaysToKey(first, wk * 7 + d);
      if (k < start || k >= end) continue;
      if (k.slice(8) === "01") months.push({ x: padL + wk * cell, label: fmtDay(k, { month: "short" }) });
      const s = byDay.get(k) ?? 0;
      cells.push(<rect key={k} x={padL + wk * cell} y={padT + d * cell} width={cell - gap} height={cell - gap} rx={Math.min(3, cell / 4)}
        style={{ fill: cellFill(level(s, max)), stroke: hk === k ? "var(--text)" : "none" }} />);
    }
  }
  const gh = padT + 7 * cell;
  return (
    <div style={{ position: "relative" }} {...handlers}>
    <svg className="focus-svg" width={w} height={Math.min(h, gh + 18)} viewBox={`0 0 ${w} ${Math.min(h, gh + 18)}`} role="img" aria-label="Focus time per day of the year">
      {months.map((m, i) => (cell * 4 >= 24 || i % 2 === 0) && <text key={m.label} x={m.x} y={10} className="focus-axis">{m.label}</text>)}
      {[0, 2, 4].map((d) => <text key={d} x={padL - 4} y={padT + d * cell + cell * 0.75} textAnchor="end" className="focus-axis">{names[d]}</text>)}
      {cells}
      <Legend x={w - 120} y={gh + 4} />
    </svg>
    {hk && p && <HoverTip x={padL + hw * cell + cell / 2} y={padT + (hd + 1) * cell + 2} w={w} lines={[`${fmtDay(hk, { weekday: "short", month: "short", day: "numeric" })} · ${fmtFocus(byDay.get(hk) ?? 0, true)}`]} />}
    </div>
  );
}

function HourHeatmap({ grid, sundayFirst, w, h }: { grid: number[][]; sundayFirst: boolean; w: number; h: number }) {
  const { p, handlers } = usePointer();
  const padL = 30, padT = 4, padB = 32;
  const cw = (w - padL) / 24, chh = clampN((h - padT - padB) / 7, 8, 40);
  const max = Math.max(0, ...grid.flat());
  const names = sundayFirst ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const gh = padT + 7 * chh;
  const hh = p ? Math.floor((p.x - padL) / cw) : -1, hd = p ? Math.floor((p.y - padT) / chh) : -1;
  const ok = hh >= 0 && hh < 24 && hd >= 0 && hd < 7;
  return (
    <div style={{ position: "relative" }} {...handlers}>
    <svg className="focus-svg" width={w} height={gh + padB} viewBox={`0 0 ${w} ${gh + padB}`} role="img" aria-label="Focus time by weekday and hour">
      {grid.map((row, d) => (
        <g key={d}>
          <text x={padL - 4} y={padT + d * chh + chh / 2 + 3} textAnchor="end" className="focus-axis">{names[d]}</text>
          {row.map((s, hr) => (
            <rect key={hr} x={padL + hr * cw} y={padT + d * chh} width={Math.max(1, cw - 2)} height={Math.max(1, chh - 2)} rx={Math.min(3, cw / 4)}
              style={{ fill: cellFill(level(s, max)), stroke: ok && hd === d && hh === hr ? "var(--text)" : "none" }} />
          ))}
        </g>
      ))}
      {Array.from({ length: 24 }, (_, hr) => hr % (w < 400 ? 6 : 3) === 0 && <text key={hr} x={padL + hr * cw} y={gh + 11} className="focus-axis">{String(hr).padStart(2, "0")}</text>)}
      <Legend x={w - 120} y={gh + 18} />
    </svg>
    {ok && p && <HoverTip x={padL + hh * cw + cw / 2} y={padT + (hd + 1) * chh + 2} w={w} lines={[`${names[hd]} ${String(hh).padStart(2, "0")}:00–${String((hh + 1) % 24).padStart(2, "0")}:00 · ${fmtFocus(grid[hd][hh], true)}`]} />}
    </div>
  );
}

function Legend({ x, y, less = "Less", more = "More" }: { x: number; y: number; less?: string; more?: string }) {
  const lw = less.length * 6 + 6;
  return (
    <g>
      <text x={x + 28 - lw} y={y + 9} className="focus-axis">{less}</text>
      {[0, 1, 2, 3, 4].map((lv) => <rect key={lv} x={x + 28 + lv * 13} y={y} width={10} height={10} rx={2} style={{ fill: cellFill(lv) }} />)}
      <text x={x + 28 + 5 * 13 + 2} y={y + 9} className="focus-axis">{more}</text>
    </g>
  );
}

function Sessions({ records, tz, hour12 }: { records: FocusRecord[]; tz: string; hour12: boolean }) {
  if (!records.length) return <EmptyState title="No focus sessions in this period" />;
  const list = [...records].reverse();
  return (
    <div className="scroll focus-sessions" role="list" aria-label="Focus sessions">
      {list.map((r) => {
        const s = new Date(r.start), e = new Date(r.end);
        return (
          <div role="listitem" key={r.id} className="focus-session">
            <div className="row" style={{ gap: 6 }}>
              <span className="caption mono">{fmtDay(dateKeyInZone(s, tz))} · {fmtTime(s, tz, hour12)}–{fmtTime(e, tz, hour12)}</span>
              <span className="grow" />
              <span className={cx("focus-kind", r.kind)}>{r.kind === "pomodoro" ? "Pomo" : "Stopwatch"}</span>
              <span className="mono focus-num">{fmtFocus(r.seconds, true)}</span>
            </div>
            <div className="ellipsis" style={{ fontSize: 13 }} data-tip={r.tasks.map((t) => t.title).join(", ")}>
              {r.tasks.length ? r.tasks.map((t) => t.title).join(", ") : <span className="c-grey">No task</span>}
            </div>
            {r.note && <div className="caption ellipsis" data-tip={r.note}>{r.note}</div>}
          </div>
        );
      })}
    </div>
  );
}
