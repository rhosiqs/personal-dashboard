import { useWidget } from "../canvas/context";
import { useDoc } from "../lib/store";
import { useNow } from "../lib/useNow";
import { eventEndMs, eventStartMs, sourceColorVar, useSharedEvents } from "../lib/calendar";
import { clampN, fitDigits } from "../lib/util";
import { fmtLongDate, fmtTime, partsInZone, relMinutes } from "../lib/time";

export function Clock() {
  const { width, height, fullscreen, fontScale = 1 } = useWidget();
  const settings = useDoc("settings");
  const tz = settings.timezone;
  const now = useNow(1000);
  const p = partsInZone(new Date(now), tz);
  const { events, hasSources } = useSharedEvents();
  const compact = height < 200 && !fullscreen;
  let h = p.hour;
  let suffix = "";
  if (settings.clock.hour12) { suffix = h < 12 ? " AM" : " PM"; h = h % 12 || 12; }
  // Everything scales with the widget: the digits fill the width or the height left after the date and event lines.
  const padX = compact ? 28 : 32;
  const chars = 5 + (settings.clock.showSeconds ? 1.5 : 0) + (suffix ? 1 : 0);
  const eventH = hasSources ? (compact ? 42 : 66) : 0; // event block with its padding and the gap above it
  // The digits always fill the box; a larger text size makes the date and event lines larger and the digits give way.
  const grow = (n: number) => n * fontScale;
  const bodyH = (fullscreen ? height * 0.7 : height - 46 - (compact ? 10 : 14)) - 12 - eventH * fontScale;
  const big0 = fitDigits(width - padX, bodyH / 1.39 * 1.1, chars, { min: 28, max: 420 });
  const big = fontScale === 1 ? big0 : fitDigits(width - padX, (bodyH - big0 * 0.22 * 1.4 * (fontScale - 1)) / 1.39 * 1.1, chars, { min: 20, max: 420 });
  const dateSize = clampN(Math.round(grow(big0 * 0.22)), 13, 40 * fontScale);
  const eventSize = clampN(Math.round(grow(big0 * 0.2)), 13, 28 * fontScale);
  const pad = (n: number) => String(n).padStart(2, "0");

  const timed = events.filter((e) => !e.allDay);
  const current = timed.find((e) => eventStartMs(e, tz) <= now && eventEndMs(e, tz) > now);
  const endOfDay = (() => { const d = new Date(now); return now + (24 - partsInZone(d, tz).hour) * 3_600_000 - partsInZone(d, tz).minute * 60000; })();
  const next = timed.find((e) => eventStartMs(e, tz) > now && eventStartMs(e, tz) < endOfDay && e !== current);

  return (
    <div style={{ padding: compact ? "0 14px 10px" : "0 16px 14px", display: "grid", gap: 6, alignContent: "center", justifyItems: "center", textAlign: "center", height: "100%" }}>
      <div className="mono" data-digits style={{ fontWeight: 500, fontSize: big, lineHeight: 1.07, letterSpacing: "-0.02em", whiteSpace: "nowrap" }} aria-label={`Time ${pad(h)}:${pad(p.minute)}`}>
        {pad(h)}:{pad(p.minute)}
        {settings.clock.showSeconds && (
          <span className="secs" style={{ fontSize: big / 2, marginLeft: 2 }} aria-hidden>:{pad(p.second)}</span>
        )}
        {suffix && <span style={{ fontSize: big / 3, color: "var(--text-secondary)" }}>{suffix}</span>}
      </div>
      <div className="secondary" style={{ fontSize: dateSize, lineHeight: 1.4, marginBottom: hasSources ? Math.round(eventSize * 0.6) : 0 }}>{fmtLongDate(new Date(now), tz)}</div>
      {hasSources && (
        current ? (
          <div className="clock-event" data-testid="clock-event" style={{ "--ev": sourceColorVar(current.sourceId), maxWidth: fullscreen ? 900 : undefined, fontSize: eventSize } as React.CSSProperties}>
            <div className="row" style={{ gap: 6, justifyContent: "center" }}>
              <span className="label" style={{ color: "var(--text)" }}>Now</span>
              <span className="ellipsis" style={{ fontWeight: 600, minWidth: 0 }}>{current.title}</span>
              <span className="mono caption" style={{ fontSize: "inherit", whiteSpace: "nowrap", flex: "none" }}>until {fmtTime(new Date(eventEndMs(current, tz)), tz, settings.clock.hour12)}</span>
            </div>
            <div role="progressbar" aria-label="Event progress" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={Math.round(((now - eventStartMs(current, tz)) / Math.max(1, eventEndMs(current, tz) - eventStartMs(current, tz))) * 100)}
              style={{ height: 4, borderRadius: 2, background: "color-mix(in srgb, var(--ev) 25%, transparent)", overflow: "hidden" }}>
              <div style={{ height: "100%", background: "var(--ev)", width: `${Math.min(100, ((now - eventStartMs(current, tz)) / Math.max(1, eventEndMs(current, tz) - eventStartMs(current, tz))) * 100)}%` }} />
            </div>
            {!compact && next && <div className="caption ellipsis" style={{ fontSize: "inherit" }}>Next: {next.title} in {relMinutes(eventStartMs(next, tz) - now)}</div>}
          </div>
        ) : next ? (
          <div className="caption ellipsis" style={{ fontSize: eventSize }}>Next: <span style={{ color: "var(--text)" }}>{next.title}</span> in {relMinutes(eventStartMs(next, tz) - now)}</div>
        ) : (
          <div className="caption" style={{ fontSize: eventSize }}>No more events today</div>
        )
      )}
    </div>
  );
}
