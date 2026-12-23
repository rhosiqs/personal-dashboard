import { lazy, Suspense } from "react";
import type { WidgetType } from "@pd/shared";
import {
  CalendarDays, CalendarRange, Clock as ClockIcon, FileCode2, FolderKanban, Globe, Hourglass, Link2, ListChecks, NotebookPen, Server, StickyNote, Target, Timer as TimerIcon,
  type LucideIcon,
} from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { Segmented, Switch } from "../ui/ui";
import { Slider } from "../ui/NumberField";
import { store, useDoc } from "../lib/store";
import { Clock } from "./Clock";
import { WorldClock, WorldClockSettings } from "./WorldClock";
import { Calendar, clampHourPx, HOUR_PX_MAX, HOUR_PX_MIN } from "./Calendar";
import { Month } from "./Month";
import { Tasks } from "./Tasks";
import { QuickLinks } from "./QuickLinks";
import { Notes } from "./Notes";
import { Projects, ProjectsSettings } from "./Projects";
import { Journal } from "./Journal";
import { Stopwatch, Timer, TimerSettings } from "./Timer";
import { ServerStatus } from "./ServerStatus";
import { Focus } from "./Focus";
// The Notebook (CodeMirror) is the heaviest module: load it only when a Notebook widget is on the page.
const Notebook = lazy(() => import("./Notebook").then((m) => ({ default: m.Notebook })));
const NotebookSettings = lazy(() => import("./Notebook").then((m) => ({ default: m.NotebookSettings })));

export const widgetIcon: Record<WidgetType, LucideIcon> = {
  clock: ClockIcon, calendar: CalendarDays, month: CalendarRange, tasks: ListChecks, quicklinks: Link2, notes: StickyNote,
  projects: FolderKanban, journal: NotebookPen, timer: Hourglass, stopwatch: TimerIcon, notebook: FileCode2, worldclock: Globe, server: Server, focus: Target,
};

export function WidgetBody({ type }: { type: WidgetType }) {
  switch (type) {
    case "clock": return <Clock />;
    case "worldclock": return <WorldClock />;
    case "server": return <ServerStatus />;
    case "focus": return <Focus />;
    case "calendar": return <Calendar />;
    case "month": return <Month />;
    case "tasks": return <Tasks />;
    case "quicklinks": return <QuickLinks />;
    case "notes": return <Notes />;
    case "projects": return <Projects />;
    case "journal": return <Journal />;
    case "timer": return <Timer />;
    case "stopwatch": return <Stopwatch />;
    case "notebook": return <Suspense fallback={<div className="w-empty caption">Loading…</div>}><Notebook /></Suspense>;
  }
}

/** Extra rows in a widget's settings popover. */
export function WidgetSettingsExtra({ type }: { type: WidgetType }) {
  const { widget, setConfig } = useWidget();
  const settings = useDoc("settings");
  switch (type) {
    case "clock":
      return (
        <>
          <div className="field"><span>Clock format</span>
            <Segmented label="Clock format" value={settings.clock.hour12 ? "12" : "24"} onChange={(v) => store.update("settings", (s) => { s.clock.hour12 = v === "12"; })}
              options={[{ value: "24", label: "24-hour" }, { value: "12", label: "12-hour" }]} />
          </div>
          <label className="row" style={{ fontSize: 13 }}><Switch checked={settings.clock.showSeconds} label="Show seconds" onChange={(v) => store.update("settings", (s) => { s.clock.showSeconds = v; })} />Show seconds</label>
        </>
      );
    case "calendar": {
      const v = cfg<number | null>(widget, "hourPx", null);
      const cur = typeof v === "number" ? clampHourPx(v) : null;
      return (
        <div className="field"><span>Hour height in Day and Week <span className="caption">({cur === null ? "default: 44 px Day, 36 px Week" : `${cur} px`})</span></span>
          <div className="row" style={{ gap: 6 }}>
            <Slider min={HOUR_PX_MIN} max={HOUR_PX_MAX} step={2} value={cur ?? 40} aria-label="Hour height" className="grow"
              onChange={(e) => setConfig({ hourPx: clampHourPx(Number(e.target.value)) })} />
            {cur !== null && <button type="button" className="btn small" onClick={() => setConfig({ hourPx: null })}>Default</button>}
          </div>
        </div>
      );
    }
    case "month":
    case "focus":
      return (
        <div className="field"><span>Week starts on</span>
          <Segmented label="Week starts on" value={cfg<string>(widget, "weekStart", "mon")} onChange={(v) => setConfig({ weekStart: v })}
            options={[{ value: "mon", label: "Monday" }, { value: "sun", label: "Sunday" }]} />
        </div>
      );
    case "projects": return <ProjectsSettings />;
    case "timer": return <TimerSettings />;
    case "worldclock": return <WorldClockSettings />;
    case "notebook": return <Suspense fallback={null}><NotebookSettings /></Suspense>;
    default: return null;
  }
}
