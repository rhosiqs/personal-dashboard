import { useWidget } from "../canvas/context";
import { useDoc } from "../lib/store";
import { useNow } from "../lib/useNow";
import { eventEndMs, eventStartMs, useSharedEvents } from "../lib/calendar";
import { fmtLongDate, fmtTime, partsInZone, relMinutes } from "../lib/time";

export function Clock() {
  const { height, fullscreen } = useWidget();
  const settings = useDoc("settings");
  const tz = settings.timezone;
  const now = useNow(1000);
  const p = partsInZone(new Date(now), tz);
  const { events, hasSources } = useSharedEvents();
  const compact = height < 200 && !fullscreen;
  const big = fullscreen ? 200 : compact ? 44 : 56;
  let h = p.hour;
  let suffix = "";
  if (settings.clock.hour12) { suffix = h < 12 ? " AM" : " PM"; h = h % 12 || 12; }
  const pad = (n: number) => String(n).padStart(2, "0");

  const timed = events.filter((e) => !e.allDay);
  const current = timed.find((e) => eventStartMs(e, tz) <= now && eventEndMs(e, tz) > now);
  const endOfDay = (() => { const d = new Date(now); return now + (24 - partsInZone(d, tz).hour) * 3_600_000 - partsInZone(d, tz).minute * 60000; })();
  const next = timed.find((e) => eventStartMs(e, tz) > now && eventStartMs(e, tz) < endOfDay && e !== current);

  return (
    <div style={{ padding: compact ? "0 14px 10px" : "0 16px 14px", display: "grid", gap: 6, alignContent: fullscreen ? "center" : "start", justifyItems: fullscreen ? "center" : "start", height: "100%" }}>
      <div className="mono" style={{ fontWeight: 500, fontSize: big, lineHeight: 1.07, letterSpacing: "-0.02em", whiteSpace: "nowrap" }} aria-label={`Time ${pad(h)}:${pad(p.minute)}`}>
        {pad(h)}:{pad(p.minute)}
        {settings.clock.showSeconds && (
          <span style={{ fontSize: big / 2, color: "var(--text-secondary)", marginLeft: 2 }} aria-hidden>:{pad(p.second)}</span>
        )}
        {suffix && <span style={{ fontSize: big / 3, color: "var(--text-secondary)" }}>{suffix}</span>}
      </div>
      <div className="secondary" style={{ fontSize: fullscreen ? 22 : 13 }}>{fmtLongDate(new Date(now), tz)}</div>
      {hasSources && (
        current ? (
          <div style={{ display: "grid", gap: 4, width: "100%", maxWidth: fullscreen ? 640 : undefined }}>
            <div className="row" style={{ gap: 6, fontSize: 13 }}>
              <span className="label" style={{ color: "var(--amber)" }}>Now</span>
              <span className="ellipsis grow" style={{ fontWeight: 500 }}>{current.title}</span>
              <span className="mono caption">until {fmtTime(new Date(eventEndMs(current, tz)), tz, settings.clock.hour12)}</span>
            </div>
            <div role="progressbar" aria-label="Event progress" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={Math.round(((now - eventStartMs(current, tz)) / Math.max(1, eventEndMs(current, tz) - eventStartMs(current, tz))) * 100)}
              style={{ height: 4, borderRadius: 2, background: "var(--raised)", overflow: "hidden" }}>
              <div style={{ height: "100%", background: "var(--amber)", width: `${Math.min(100, ((now - eventStartMs(current, tz)) / Math.max(1, eventEndMs(current, tz) - eventStartMs(current, tz))) * 100)}%` }} />
            </div>
            {!compact && next && <div className="caption ellipsis">Next: {next.title} in {relMinutes(eventStartMs(next, tz) - now)}</div>}
          </div>
        ) : next ? (
          <div className="caption ellipsis" style={{ fontSize: 12 }}>Next: <span style={{ color: "var(--text)" }}>{next.title}</span> in {relMinutes(eventStartMs(next, tz) - now)}</div>
        ) : (
          <div className="caption">No more events today</div>
        )
      )}
    </div>
  );
}
