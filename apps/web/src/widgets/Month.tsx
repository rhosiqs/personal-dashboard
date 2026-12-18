import { useState, type KeyboardEvent } from "react";
import type { CalendarEvent } from "@pd/shared";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { useDoc } from "../lib/store";
import { useNow } from "../lib/useNow";
import { eventDayKeys, sortEvents, sourceColorVar, sourceOf, useEventsFor } from "../lib/calendar";
import { addDaysToKey, dateKeyInZone, fmtDayHeader, weekdayIndex } from "../lib/time";
import { Popover } from "../ui/ui";
import { cx } from "../lib/util";
import { EventDetail, eventTimeText } from "./EventDetail";

const WEEKDAYS_MON = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function Month() {
  const { widget, width, height, fullscreen } = useWidget();
  const settings = useDoc("settings");
  const tz = settings.timezone;
  const sundayFirst = cfg<string>(widget, "weekStart", "mon") === "sun";
  const now = useNow(60_000);
  const today = dateKeyInZone(new Date(now), tz);
  const [month, setMonth] = useState(today.slice(0, 7)); // YYYY-MM, view state only
  const [selected, setSelected] = useState(today);
  const [popDay, setPopDay] = useState<string | null>(null);
  const [detail, setDetail] = useState<CalendarEvent | null>(null);
  /** The clicked day cell: its popups float next to it, outside the widget. */
  const [anchor, setAnchor] = useState<Element | null>(null);

  const first = `${month}-01`;
  const lead = sundayFirst ? weekdayIndex(first) : (weekdayIndex(first) + 6) % 7;
  const gridStart = addDaysToKey(first, -lead);
  const nextMonth = shiftMonth(month, 1);
  const daysInGrid = (() => { let n = 35; if (addDaysToKey(gridStart, 35) < `${nextMonth}-01`) n = 42; return n; })();
  const gridEnd = addDaysToKey(gridStart, daysInGrid);
  const { events, hasSources } = useEventsFor(gridStart, gridEnd);
  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of events) for (const k of eventDayKeys(e, tz)) { if (!byDay.has(k)) byDay.set(k, []); byDay.get(k)!.push(e); }
  for (const [k, v] of byDay) byDay.set(k, sortEvents(v, tz));

  const weekdays = sundayFirst ? ["Sun", ...WEEKDAYS_MON.slice(0, 6)] : WEEKDAYS_MON;
  const narrow = width < 300 && !fullscreen;
  const rows = daysInGrid / 7;
  const monthLabel = new Intl.DateTimeFormat("en-GB", { month: width < 340 && !fullscreen ? "short" : "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${first}T12:00:00Z`));

  const go = (m: string, sel?: string) => { setMonth(m); setSelected(sel ?? `${m}-01`); setPopDay(null); };
  const select = (k: string) => { setSelected(k); if (k.slice(0, 7) !== month) setMonth(k.slice(0, 7)); };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (moves[e.key] !== undefined) { e.preventDefault(); select(addDaysToKey(selected, moves[e.key])); }
    else if (e.key === "Enter") { e.preventDefault(); setPopDay(selected); }
    else if (e.key === "PageUp") { e.preventDefault(); go(shiftMonth(month, -1)); }
    else if (e.key === "PageDown") { e.preventDefault(); go(shiftMonth(month, 1)); }
    else if (e.key === "Home") { e.preventDefault(); go(today.slice(0, 7), today); }
  };

  const selEvents = byDay.get(selected) ?? [];
  const cellH = Math.max(28, Math.floor((height - 44 - 36 - 18 - 28 - 12) / rows));
  // Short widget (or large text): drop the summary line under the grid first, so the dates keep room.
  const showSummary = fullscreen || (height - 46 - 36 - 18 - 10) / rows >= 30;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "0 12px 10px", position: "relative" }}>
      <div className="row" style={{ marginBottom: 6 }}>
        <span className="mono grow ellipsis" style={{ fontSize: 13, fontWeight: 600 }}>{monthLabel}</span>
        <button className="btn small" onClick={() => go(today.slice(0, 7), today)}>Today</button>
        <button className="icon-btn sm" aria-label="Previous month" onClick={() => go(shiftMonth(month, -1))}><ChevronLeft size={16} /></button>
        <button className="icon-btn sm" aria-label="Next month" onClick={() => go(shiftMonth(month, 1))}><ChevronRight size={16} /></button>
      </div>
      <div role="grid" aria-label={monthLabel} tabIndex={0} onKeyDown={onKey} className="month-grid grow" style={{ gridTemplateRows: `18px repeat(${rows}, minmax(0, 1fr))` }}>
        {weekdays.map((d) => <div key={d} role="columnheader" className="label" style={{ textAlign: "center" }}>{narrow ? d[0] : d}</div>)}
        {Array.from({ length: daysInGrid }, (_, i) => {
          const k = addDaysToKey(gridStart, i);
          const list = byDay.get(k) ?? [];
          const outside = k.slice(0, 7) !== month;
          return (
            <button key={k} role="gridcell" tabIndex={-1} aria-selected={k === selected}
              aria-label={`${k}${k === today ? ", today" : ""}, ${list.length} event${list.length === 1 ? "" : "s"}`}
              className={cx("m-cell", outside && "out", k === today && "today", k === selected && "sel")}
              onClick={(ev) => { select(k); setAnchor(ev.currentTarget); setPopDay(k); }}>
              <span className="mono" style={{ fontSize: 12 }}>{Number(k.slice(8))}</span>
              {fullscreen ? (
                <span className="m-titles">
                  {list.slice(0, 3).map((e) => <span key={e.uid + e.start} className="ellipsis row" style={{ gap: 4 }}><span className="dot" style={{ background: sourceColorVar(e.sourceId), width: 6, height: 6 }} />{e.title}</span>)}
                  {list.length > 3 && <span className="caption">+{list.length - 3} more</span>}
                </span>
              ) : list.length > 0 && cellH >= 28 && (
                <span className="row" style={{ gap: 2, justifyContent: "center" }} aria-hidden>
                  {list.slice(0, 3).map((e) => <span key={e.uid + e.start} className="dot" style={{ width: 4, height: 4, background: sourceColorVar(e.sourceId) }} />)}
                  {list.length > 3 && <span style={{ fontSize: 8, lineHeight: "8px", color: "var(--text-muted)" }}>+{list.length - 3}</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {showSummary && <div className="caption ellipsis" style={{ marginTop: 6, fontSize: 12 }}>
        <span className="secondary">{selected === today ? "Today" : fmtDayHeader(selected)}</span>{"  "}
        {!hasSources ? "No calendars set up" : selEvents.length === 0 ? "No events" : `${selEvents.length} event${selEvents.length === 1 ? "" : "s"} · ${selEvents.map((e) => e.title).join(", ")}`}
      </div>}
      {popDay && (
        <Popover float anchor={anchor} onClose={() => setPopDay(null)} label={`Events on ${fmtDayHeader(popDay)}`} style={{ width: Math.min(360, document.documentElement.clientWidth - 16) }}>
          <div className="row" style={{ marginBottom: 4 }}>
            <span className="label date grow">{fmtDayHeader(popDay)}</span>
            <button className="icon-btn sm" aria-label="Close" onClick={() => setPopDay(null)}><X size={16} /></button>
          </div>
          {(byDay.get(popDay) ?? []).length === 0 ? <div className="caption" style={{ padding: 6 }}>No events.</div> : (
            <div className="menu">
              {(byDay.get(popDay) ?? []).map((e) => (
                <button key={e.uid + e.start} onClick={() => { setDetail(e); setPopDay(null); }} style={{ height: "auto", padding: "6px 8px", minWidth: 0, maxWidth: "100%", alignItems: "flex-start" }}>
                  <span className="mono caption" style={{ width: 84, flex: "none" }}>{eventTimeText(e, tz, settings.clock.hour12)}</span>
                  <span className="grow" style={{ minWidth: 0, whiteSpace: "normal", overflowWrap: "anywhere", textAlign: "left" }}>{e.title || "(No title)"}</span>
                  <span className="row caption" style={{ gap: 4, flex: "none" }}><span className="dot" style={{ background: sourceColorVar(e.sourceId) }} />{sourceOf(e.sourceId)?.label}</span>
                </button>
              ))}
            </div>
          )}
        </Popover>
      )}
      {detail && <EventDetail event={detail} anchor={anchor} onClose={() => setDetail(null)} />}
    </div>
  );
}

function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
