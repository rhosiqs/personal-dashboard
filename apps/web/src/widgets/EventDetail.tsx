import type { CalendarEvent } from "@pd/shared";
import { X } from "lucide-react";
import { Popover } from "../ui/ui";
import { Markdown } from "../lib/markdown";
import { eventEndMs, eventStartMs, sourceColorVar, sourceOf } from "../lib/calendar";
import { fmtTime, keyToDate } from "../lib/time";
import { useDoc } from "../lib/store";

export function eventTimeText(e: CalendarEvent, tz: string, hour12: boolean) {
  if (e.allDay) return "All day";
  return `${fmtTime(new Date(eventStartMs(e, tz)), tz, hour12)}–${fmtTime(new Date(eventEndMs(e, tz)), tz, hour12)}`;
}

function fullWhen(e: CalendarEvent, tz: string, hour12: boolean) {
  const day = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(ms));
  if (e.allDay) {
    const s = keyToDate(e.start, tz).getTime();
    const last = keyToDate(e.end, tz).getTime() - 1;
    return day(s) === day(last) ? `${day(s)} · All day` : `${day(s)} – ${day(last)} · All day`;
  }
  return `${day(eventStartMs(e, tz))} · ${eventTimeText(e, tz, hour12)}`;
}

/** Read-only event detail, shown as a popover inside the widget. */
export function EventDetail({ event, onClose, width }: { event: CalendarEvent; onClose: () => void; width: number }) {
  const settings = useDoc("settings");
  const tz = settings.timezone;
  const src = sourceOf(event.sourceId);
  const w = Math.min(280, width - 24);
  return (
    <Popover onClose={onClose} label={event.title} className="event-pop" style={{ width: w, left: Math.max(12, (width - w) / 2), top: 52 }}>
      <div style={{ display: "grid", gap: 8, padding: 4 }}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="grow" style={{ font: "600 15px/20px var(--font-sans)" }}>{event.title || "(No title)"}</div>
          <button className="icon-btn sm" aria-label="Close event details" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="mono" style={{ fontSize: 12 }}>{fullWhen(event, tz, settings.clock.hour12)}</div>
        {event.location && <div className="secondary" style={{ fontSize: 13 }}>{event.location}</div>}
        <div className="row" style={{ fontSize: 12 }}>
          <span className="dot" style={{ background: sourceColorVar(event.sourceId) }} aria-hidden />
          <span className="secondary">{src?.label ?? "Calendar"}</span>
        </div>
        {event.description && <div className="scroll" style={{ maxHeight: 180 }}><Markdown text={event.description} /></div>}
        <div className="caption">Read-only. Edit this event in Google Calendar.</div>
      </div>
    </Popover>
  );
}
