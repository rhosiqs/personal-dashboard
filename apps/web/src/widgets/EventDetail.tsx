import type { CalendarEvent } from "@pd/shared";
import { X } from "lucide-react";
import { Popover } from "../ui/ui";
import { Markdown } from "../lib/markdown";
import { eventEndMs, eventStartMs, sourceColorVar, sourceOf } from "../lib/calendar";
import { fmtLongDate, fmtTime, keyToDate } from "../lib/time";
import { useDoc } from "../lib/store";

export function eventTimeText(e: CalendarEvent, tz: string, hour12: boolean) {
  if (e.allDay) return "All day";
  return `${fmtTime(new Date(eventStartMs(e, tz)), tz, hour12)}–${fmtTime(new Date(eventEndMs(e, tz)), tz, hour12)}`;
}

function fullWhen(e: CalendarEvent, tz: string, hour12: boolean) {
  const day = (ms: number) => fmtLongDate(new Date(ms), tz);
  if (e.allDay) {
    const s = keyToDate(e.start, tz).getTime();
    const last = keyToDate(e.end, tz).getTime() - 1;
    return day(s) === day(last) ? `${day(s)} · All day` : `${day(s)} – ${day(last)} · All day`;
  }
  return `${day(eventStartMs(e, tz))} · ${eventTimeText(e, tz, hour12)}`;
}

/** Read-only event detail. Floats above the page next to the clicked event, not clipped by the widget. */
export function EventDetail({ event, onClose, anchor }: { event: CalendarEvent; onClose: () => void; anchor?: Element | null }) {
  const settings = useDoc("settings");
  const tz = settings.timezone;
  const src = sourceOf(event.sourceId);
  const w = Math.min(340, document.documentElement.clientWidth - 16);
  return (
    <Popover float anchor={anchor} onClose={onClose} label={event.title} className="event-pop" style={{ width: w }}>
      <div style={{ display: "grid", gap: 8, padding: 4 }}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="grow" style={{ font: "600 15px/20px var(--font-sans)", overflowWrap: "anywhere" }}>{event.title || "(No title)"}</div>
          <button className="icon-btn sm" aria-label="Close event details" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="mono" style={{ fontSize: 12 }}>{fullWhen(event, tz, settings.clock.hour12)}</div>
        {event.location && <div className="secondary" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{event.location}</div>}
        <div className="row" style={{ fontSize: 12 }}>
          <span className="dot" style={{ background: sourceColorVar(event.sourceId) }} aria-hidden />
          <span className="secondary">{src?.label ?? "Calendar"}</span>
        </div>
        {event.description && <div className="scroll" style={{ maxHeight: 240, overflowX: "hidden", overflowWrap: "anywhere" }}><Markdown text={event.description} /></div>}
        <div className="caption">Read-only. Edit this event in Google Calendar.</div>
      </div>
    </Popover>
  );
}
