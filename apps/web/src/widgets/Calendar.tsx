import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CalendarEvent } from "@pd/shared";
import { AlertCircle, CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { HeaderActions } from "../canvas/WidgetFrame";
import { useDoc } from "../lib/store";
import { useNow, useToday } from "../lib/useNow";
import {
  eventDayKeys, eventEndMs, eventStartMs, refreshCalendar, sortEvents, sourceColorVar, sourceOf, useEventsFor,
} from "../lib/calendar";
import { addDaysToKey, dateKeyInZone, fmtDayHeader, fmtMonthDay, keyToDate, partsInZone, weekdayIndex } from "../lib/time";
import { EmptyState, Segmented } from "../ui/ui";
import { cx } from "../lib/util";
import { EventDetail, eventTimeText } from "./EventDetail";

type View = "agenda" | "day" | "week";
export const HOUR_PX_MIN = 16;
export const HOUR_PX_MAX = 160;
export const clampHourPx = (n: number) => Math.round(Math.min(HOUR_PX_MAX, Math.max(HOUR_PX_MIN, Number.isFinite(n) ? n : 40)));

export function Calendar() {
  const { widget, setConfig, width, fullscreen } = useWidget();
  const settings = useDoc("settings");
  const tz = settings.timezone;
  const view = cfg<View>(widget, "view", "agenda");
  const hourCfg = cfg<number | null>(widget, "hourPx", null);
  const hourPx = (fallback: number) => (typeof hourCfg === "number" ? clampHourPx(hourCfg) : fallback);
  // The widget re-renders only when the day changes; the now line / marker tick on their own once a minute.
  const today = useToday(tz, dateKeyInZone);
  const [day, setDay] = useState(today);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  /** The event the pointer went down on, so its detail floats next to it. */
  const anchorRef = useRef<Element | null>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => { const t = (e.target as Element | null)?.closest?.("button, [role=button]"); if (t && !t.closest(".popover")) anchorRef.current = t; };
    const key = (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") anchorRef.current = document.activeElement; };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("keydown", key, true); };
  }, []);
  const [busy, setBusy] = useState(false);

  const range = view === "agenda"
    ? { from: today, to: addDaysToKey(today, 14) }
    : view === "day"
      ? { from: day, to: addDaysToKey(day, 1) }
      : (() => { const mon = addDaysToKey(day, -((weekdayIndex(day) + 6) % 7)); return { from: mon, to: addDaysToKey(mon, 7) }; })();
  const { events, errors, loading, error, hasSources } = useEventsFor(range.from, range.to);

  const refresh = async () => {
    setBusy(true);
    try { await refreshCalendar(); } finally { setBusy(false); }
  };

  if (!hasSources) {
    return <EmptyState icon={<CalendarDays size={24} />} title="No calendars yet" help="Add a secret iCal address in Settings." action={<a className="btn" href="/settings?section=calendar">Open Settings</a>} />;
  }

  return (
    <>
      <HeaderActions>
        <button className="icon-btn sm" aria-label="Refresh calendars" data-tip="Refresh" onClick={refresh} disabled={busy}>
          <RefreshCw size={16} className={busy ? "spin" : undefined} />
        </button>
      </HeaderActions>
      <div className="row w-pad" style={{ paddingBottom: 8, flexWrap: "wrap" }}>
        <Segmented label="Calendar view" value={view} onChange={(v) => setConfig({ view: v })}
          options={[{ value: "agenda", label: "Agenda" }, { value: "day", label: "Day" }, { value: "week", label: "Week" }]} />
        {view !== "agenda" && (
          <span className="row" style={{ gap: 2 }}>
            <button className="icon-btn sm" aria-label={view === "day" ? "Previous day" : "Previous week"} onClick={() => setDay(addDaysToKey(day, view === "day" ? -1 : -7))}><ChevronLeft size={16} /></button>
            <button className="btn small" onClick={() => setDay(today)}>Today</button>
            <button className="icon-btn sm" aria-label={view === "day" ? "Next day" : "Next week"} onClick={() => setDay(addDaysToKey(day, view === "day" ? 1 : 7))}><ChevronRight size={16} /></button>
          </span>
        )}
        <span className="grow" />
        {width >= 360 && <span className="caption mono">{tz}</span>}
      </div>
      {errors.map((e) => (
        <div key={e.sourceId} className="banner error" role="alert" style={{ margin: "0 12px 8px" }}>
          <AlertCircle size={16} />
          <span className="grow"><strong>{e.label} feed failed: {e.message}.</strong> Other calendars are up to date.</span>
          <button className="linkish" onClick={refresh}>Retry</button>
        </div>
      ))}
      {error && <div className="banner error" role="alert" style={{ margin: "0 12px 8px" }}><AlertCircle size={16} /><span className="grow">Could not load events: {error}</span><button className="linkish" onClick={refresh}>Try again</button></div>}
      {loading ? <Skeleton /> : view === "agenda" ? (
        <Agenda events={events} from={range.from} days={14} today={today} onPick={setSelected} hour12={settings.clock.hour12} />
      ) : view === "day" ? (
        <TimeGrid days={[day]} events={events} today={today} hourPx={hourPx(44)} onPick={setSelected} selected={selected} />
      ) : width >= 640 || fullscreen ? (
        <TimeGrid days={Array.from({ length: 7 }, (_, i) => addDaysToKey(range.from, i))} events={events} today={today} hourPx={hourPx(36)} onPick={setSelected} selected={selected} />
      ) : (
        <Agenda events={events} from={range.from} days={7} today={today} onPick={setSelected} hour12={settings.clock.hour12} showEmpty />
      )}
      {selected && <EventDetail event={selected} anchor={anchorRef.current} onClose={() => setSelected(null)} />}
    </>
  );
}

function Skeleton() {
  return (
    <div className="w-pad" aria-busy="true" style={{ display: "grid", gap: 8 }}>
      {[70, 90, 60].map((w, i) => <div key={i} className="skel" style={{ width: `${w}%` }} />)}
    </div>
  );
}

function Agenda({ events, from, days, today, onPick, hour12, showEmpty }: {
  events: CalendarEvent[]; from: string; days: number; today: string; onPick: (e: CalendarEvent) => void; hour12: boolean; showEmpty?: boolean;
}) {
  const tz = useDoc("settings").timezone;
  const groups: { key: string; list: CalendarEvent[] }[] = [];
  for (let i = 0; i < days; i++) {
    const key = addDaysToKey(from, i);
    const list = sortEvents(events.filter((e) => eventDayKeys(e, tz).includes(key)), tz);
    if (list.length || showEmpty) groups.push({ key, list });
  }
  if (!groups.length) return <EmptyState title="Nothing scheduled" help={`No events in the next ${days} days.`} />;
  return (
    <div className="scroll grow" style={{ padding: "0 12px 12px" }}>
      {groups.map((g) => (
        <section key={g.key} style={{ marginBottom: 10 }}>
          <div className="row" style={{ gap: 6, margin: "4px 0" }}>
            <span className="label date">{fmtDayHeader(g.key)}</span>
            {g.key === today && <span className="pill" style={{ background: "var(--navy)", color: "var(--text)", height: 16, fontSize: 10 }}>TODAY</span>}
          </div>
          {g.list.length === 0 && <div className="caption" style={{ padding: "2px 0 4px" }}>No events</div>}
          {g.key === today ? <TodayRows list={g.list} tz={tz} render={(e) => (
            <AgendaRow key={`${e.uid}-${e.start}`} e={e} tz={tz} hour12={hour12} onPick={onPick} />
          )} /> : g.list.map((e) => <AgendaRow key={`${e.uid}-${e.start}`} e={e} tz={tz} hour12={hour12} onPick={onPick} />)}
        </section>
      ))}
    </div>
  );
}

/** Google-Calendar-style current time: a line with a dot, across today's column. Ticks once a minute by itself. */
function NowLine({ dayStart, hourPx }: { dayStart: number; hourPx: number }) {
  const now = useNow(60_000);
  const top = ((now - dayStart) / 3_600_000) * hourPx;
  if (top < 0 || top > hourPx * 24) return null;
  return <div className="now-line" data-testid="now-line" style={{ top }} aria-hidden />;
}

/** Today's agenda rows with a "now" marker between past and upcoming events (all-day events stay on top). */
function TodayRows({ list, tz, render }: { list: CalendarEvent[]; tz: string; render: (e: CalendarEvent) => ReactNode }) {
  const now = useNow(60_000);
  let at = list.findIndex((e) => !e.allDay && eventStartMs(e, tz) > now);
  if (at < 0) at = list.length;
  const marker = <div key="now" className="now-marker" data-testid="now-marker" aria-label="Now" role="separator" />;
  return <>{list.slice(0, at).map(render)}{marker}{list.slice(at).map(render)}</>;
}

function AgendaRow({ e, tz, hour12, onPick }: { e: CalendarEvent; tz: string; hour12: boolean; onPick: (e: CalendarEvent) => void }) {
  return (
            <button className="agenda-row" onClick={() => onPick(e)}>
              <span className="mono t">{eventTimeText(e, tz, hour12)}</span>
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="ellipsis" style={{ display: "block", font: "500 13px/18px var(--font-sans)" }}>{e.title || "(No title)"}</span>
                <span className="row caption" style={{ gap: 6 }}>
                  <span className="dot" style={{ background: sourceColorVar(e.sourceId) }} aria-hidden />
                  <span className="ellipsis">{sourceOf(e.sourceId)?.label ?? "Calendar"}{e.location ? ` · ${e.location}` : ""}</span>
                </span>
              </span>
            </button>
  );
}

function TimeGrid({ days, events, today, hourPx, onPick, selected }: {
  days: string[]; events: CalendarEvent[]; today: string; hourPx: number; onPick: (e: CalendarEvent) => void; selected: CalendarEvent | null;
}) {
  const settings = useDoc("settings");
  const tz = settings.timezone;
  const hour12 = settings.clock.hour12;
  const { mode, fullscreen } = useWidget();
  // Phone: no inner scrolling in Day/Week; the whole day is laid out and the page scrolls.
  const flat = mode === "phone" && !fullscreen;
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (flat) return;
    const p = partsInZone(new Date(), tz);
    if (scroller.current) scroller.current.scrollTop = Math.max(0, (p.hour - 1) * hourPx);
  }, [hourPx, tz, days.length, flat]);
  const allDay = (k: string) => events.filter((e) => e.allDay && eventDayKeys(e, tz).includes(k));
  const anyAllDay = days.some((k) => allDay(k).length > 0);
  const multi = days.length > 1;
  return (
    <div className="grow" style={{ display: "flex", flexDirection: "column", minHeight: 0, padding: "0 12px 12px" }}>
      {multi && (
        <div className="tg-row" style={{ paddingLeft: 40 }}>
          {days.map((k) => <div key={k} className={cx("label date tg-dayhead", k === today && "today")}>{days.length > 1 ? `${fmtDayHeader(k).split(",")[0]} ${fmtMonthDay(k)}` : fmtDayHeader(k)}</div>)}
        </div>
      )}
      {anyAllDay && (
        <div className="tg-row" style={{ paddingLeft: 40, marginBottom: 4 }}>
          {days.map((k) => (
            <div key={k} style={{ display: "grid", gap: 2, alignContent: "start" }}>
              {allDay(k).map((e) => (
                <button key={e.uid + e.start} className={cx("tg-ev", selected?.uid === e.uid && "sel")} style={{ position: "relative", borderLeftColor: sourceColorVar(e.sourceId) }} onClick={() => onPick(e)}>
                  <span className="ellipsis">{e.title}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div ref={scroller} className={flat ? undefined : "scroll grow"} style={{ position: "relative" }}>
        <div style={{ position: "relative", height: hourPx * 24, display: "flex" }}>
          <div style={{ width: 40, flex: "none" }}>
            {Array.from({ length: 24 }, (_, h) => <div key={h} className="mono caption tg-hour" style={{ height: hourPx, fontSize: 10 }}>{String(h).padStart(2, "0")}:00</div>)}
          </div>
          {days.map((k) => {
            const dayStart = keyToDate(k, tz).getTime();
            const dayEnd = keyToDate(addDaysToKey(k, 1), tz).getTime();
            const timed = sortEvents(events.filter((e) => !e.allDay && eventStartMs(e, tz) < dayEnd && eventEndMs(e, tz) > dayStart), tz);
            const lanes: number[] = [];
            const placed = timed.map((e) => {
              const s = Math.max(eventStartMs(e, tz), dayStart), en = Math.min(eventEndMs(e, tz), dayEnd);
              let lane = lanes.findIndex((end) => end <= s);
              if (lane < 0) { lane = lanes.length; lanes.push(en); } else lanes[lane] = en;
              return { e, s, en, lane };
            });
            const n = Math.max(1, lanes.length);
            return (
              <div key={k} className="tg-col">
                {Array.from({ length: 24 }, (_, h) => <div key={h} style={{ height: hourPx, borderTop: "1px solid var(--line)" }} />)}
                {placed.map(({ e, s, en, lane }) => {
                  // Like Google Calendar: the time shows with the title (below it when the block has room, else after it).
                  const h = Math.max(16, ((en - s) / 3_600_000) * hourPx - 2);
                  const time = eventTimeText(e, tz, hour12);
                  const tall = h >= 30;
                  return (
                    <button key={e.uid + e.start} className={cx("tg-ev", tall && "tall", selected?.uid === e.uid && selected.start === e.start && "sel")}
                      data-tip={`${e.title || "(No title)"} · ${time}`}
                      style={{
                        top: ((s - dayStart) / 3_600_000) * hourPx, height: h,
                        left: `calc(${(lane / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)`, borderLeftColor: sourceColorVar(e.sourceId),
                      }}
                      onClick={() => onPick(e)}>
                      {tall ? (
                        <>
                          <span className="tg-ev-title" style={{ WebkitLineClamp: Math.max(1, Math.floor((h - 18) / 14)) }}>{e.title || "(No title)"}</span>
                          <span className="tg-ev-time mono">{time}</span>
                        </>
                      ) : (
                        <span className="ellipsis"><span style={{ fontWeight: 500 }}>{e.title || "(No title)"}</span><span className="tg-ev-time mono">, {time.split("–")[0]}</span></span>
                      )}
                    </button>
                  );
                })}
                {k === today && <NowLine dayStart={dayStart} hourPx={hourPx} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
