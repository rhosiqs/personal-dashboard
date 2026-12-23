import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useDoc } from "../lib/store";
import { addDaysToKey, dateKeyInZone, partsInZone, weekdayIndex } from "../lib/time";
import { parseDateText, parseTimeText, shiftMonths, showDate, showTime } from "../lib/dateInput";
import { cx } from "../lib/util";
import { Popup } from "./popup";
import { Combo } from "./Select";

/** On a touch screen the calendar is enough: the on-screen keyboard would cover it. */
const touch = () => window.matchMedia("(pointer: coarse)").matches;
const WEEK = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const monthName = (k: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${k.slice(0, 7)}-01T12:00:00Z`));

/** The month grid of a date field: today on navy and the chosen day ringed in amber, as in the Month widget. */
function MonthPicker({ value, view, today, sundayFirst, onView, onPick, focusGrid }: {
  value: string; view: string; today: string; sundayFirst: boolean; onView: (k: string) => void; onPick: (k: string) => void; focusGrid: boolean;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false); // the arrow keys take the focus along; the month buttons keep it
  const focusDay = () => grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  useEffect(() => { if (moved.current) focusDay(); }, [view]);
  useEffect(() => { if (focusGrid) focusDay(); }, [focusGrid]);
  const first = `${view.slice(0, 7)}-01`;
  const start = addDaysToKey(first, -(sundayFirst ? weekdayIndex(first) : (weekdayIndex(first) + 6) % 7));
  const go = (k: string) => { moved.current = false; onView(k); };
  const onKey = (e: KeyboardEvent) => {
    const col = (weekdayIndex(view) + (sundayFirst ? 0 : 6)) % 7;
    const to = {
      ArrowLeft: () => addDaysToKey(view, -1), ArrowRight: () => addDaysToKey(view, 1), ArrowUp: () => addDaysToKey(view, -7), ArrowDown: () => addDaysToKey(view, 7),
      Home: () => addDaysToKey(view, -col), End: () => addDaysToKey(view, 6 - col),
      PageUp: () => shiftMonths(view, e.shiftKey ? -12 : -1), PageDown: () => shiftMonths(view, e.shiftKey ? 12 : 1),
    }[e.key];
    if (!to) return;
    e.preventDefault(); moved.current = true; onView(to());
  };
  return (
    <>
      <div className="row cal-head">
        <span className="grow mono" aria-live="polite">{monthName(view)}</span>
        <button type="button" className="icon-btn sm" aria-label="Previous month" onClick={() => go(shiftMonths(view, -1))}><ChevronLeft size={16} /></button>
        <button type="button" className="icon-btn sm" aria-label="Next month" onClick={() => go(shiftMonths(view, 1))}><ChevronRight size={16} /></button>
      </div>
      <div ref={grid} role="grid" aria-label={monthName(view)} className="cal-grid" onKeyDown={onKey}>
        {WEEK.map((_, i) => WEEK[(i + (sundayFirst ? 0 : 1)) % 7]).map((d) => <span key={d} role="columnheader" className="label">{d}</span>)}
        {Array.from({ length: 42 }, (_, i) => addDaysToKey(start, i)).map((k) => (
          <button key={k} type="button" role="gridcell" tabIndex={k === view ? 0 : -1} aria-selected={k === value} aria-current={k === today ? "date" : undefined}
            aria-label={showDate(k)} className={cx("cal-day mono", k.slice(0, 7) !== view.slice(0, 7) && "out", k === today && "today", k === value && "sel")}
            onClick={() => onPick(k)}>{Number(k.slice(8))}</button>
        ))}
      </div>
    </>
  );
}

/** Date field: type a date or pick it from the calendar. Value is YYYY-MM-DD, "" for none. */
export function DateField({ value, onChange, label, placeholder = "No date" }: { value: string; onChange: (v: string) => void; label?: string; placeholder?: string }) {
  const tz = useDoc("settings").timezone;
  // Weeks start on the day chosen for the Month widget.
  const sundayFirst = useDoc("layout").widgets.find((w) => w.type === "month")?.config.weekStart === "sun";
  const today = dateKeyInZone(new Date(), tz);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const [text, setText] = useState<string | null>(null); // null = not being typed in
  const [open, setOpen] = useState<null | "input" | "grid">(null);
  const [view, setView] = useState(value || today);
  const show = (focus: "input" | "grid") => { setView(parseDateText(text ?? "", today) || value || today); setOpen(focus); };
  const commit = () => {
    const k = text === null ? null : parseDateText(text, today);
    setText(null); // something that is not a date goes back to the last value
    if (k !== null && k !== value) onChange(k);
    return k;
  };
  const pick = (k: string) => { setText(null); setOpen(null); input.current?.focus(); if (k !== value) onChange(k); };
  return (
    <span ref={box} className="combo">
      <input ref={input} className="input mono" role="combobox" aria-haspopup="dialog" aria-expanded={!!open} aria-label={label} placeholder={placeholder}
        inputMode={touch() ? "none" : undefined} autoComplete="off" spellCheck={false} value={text ?? showDate(value)}
        onFocus={(e) => e.target.select()} onClick={() => { if (!open) show("input"); }} onBlur={commit}
        onChange={(e) => { setText(e.target.value); const k = parseDateText(e.target.value, today); if (k) setView(k); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); show("grid"); }
          else if (e.key === "Tab") setOpen(null);
          // The first Enter takes the typed date; the next one submits the form.
          else if (e.key === "Enter" && !e.nativeEvent.isComposing && (text !== null || open)) { e.preventDefault(); commit(); setOpen(null); }
        }} />
      <CalendarDays size={14} className="chev" aria-hidden />
      {open && (
        <Popup anchor={input} onClose={() => setOpen(null)} className="cal" role="dialog" aria-label="Choose a date">
          <MonthPicker value={value} view={view} today={today} sundayFirst={sundayFirst} onView={setView} onPick={pick} focusGrid={open === "grid"} />
          <div className="row cal-foot">
            <button type="button" className="btn small" onClick={() => pick(today)}>Today</button>
            <button type="button" className="btn small" onClick={() => pick(addDaysToKey(today, 1))}>Tomorrow</button>
            <span className="grow" />
            <button type="button" className="btn small ghost" disabled={!value} onClick={() => pick("")}>Clear</button>
          </div>
        </Popup>
      )}
    </span>
  );
}

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

/** Time field: type any time, or pick a half hour from the list. Value is HH:MM (24-hour), "" for none. */
export function TimeField({ value, onChange, label, disabled, style }: { value: string; onChange: (v: string) => void; label?: string; disabled?: boolean; style?: CSSProperties }) {
  const { timezone, clock } = useDoc("settings");
  const [text, setText] = useState<string | null>(null);
  const now = partsInZone(new Date(), timezone);
  const from = value || `${String(now.hour).padStart(2, "0")}:${String(now.minute).padStart(2, "0")}`;
  const commit = () => {
    const t = text === null ? null : parseTimeText(text);
    setText(null);
    if (t !== null && t !== value) onChange(t);
  };
  return (
    <Combo text={text ?? showTime(value, clock.hour12)} onText={setText} value={value} startAt={Math.max(0, HALF_HOURS.findIndex((t) => t >= from))}
      options={HALF_HOURS.map((t) => ({ value: t, label: showTime(t, clock.hour12) }))} onPick={(t) => { setText(null); if (t !== value) onChange(t); }}
      onBlur={commit} onFocus={(e) => e.target.select()} onEnter={(e) => { if (text !== null) { e.preventDefault(); commit(); } }}
      inputMode={clock.hour12 ? undefined : "numeric"} aria-label={label} disabled={disabled} placeholder={clock.hour12 ? "h:mm am" : "hh:mm"} wrapStyle={style} />
  );
}
