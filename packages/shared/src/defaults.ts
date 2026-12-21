import type {
  DocMap, Layout, LayoutItem, MatrixRule, Settings, Widget, WidgetType,
} from "./schemas.js";

export const DESKTOP_REF = 1920;
export const TABLET_REF = 1024;

export const minSizes: Record<WidgetType, { w: number; h: number }> = {
  clock: { w: 240, h: 140 },
  calendar: { w: 280, h: 240 },
  month: { w: 280, h: 260 },
  tasks: { w: 360, h: 280 },
  quicklinks: { w: 240, h: 176 },
  notes: { w: 320, h: 240 },
  projects: { w: 320, h: 160 },
  journal: { w: 320, h: 240 },
  timer: { w: 160, h: 140 },
  stopwatch: { w: 160, h: 140 },
  notebook: { w: 400, h: 300 },
  worldclock: { w: 200, h: 140 },
  server: { w: 300, h: 240 },
  focus: { w: 320, h: 260 },
};

/** Size a newly added widget starts at, where the general 360 x 240 is too small. */
export const newWidgetSizes: Partial<Record<WidgetType, { w: number; h: number }>> = {
  server: { w: 760, h: 560 },
  focus: { w: 560, h: 400 },
};

export const widgetTitles: Record<WidgetType, string> = {
  clock: "Clock",
  calendar: "Calendar",
  month: "Month",
  tasks: "Tasks",
  quicklinks: "Quick links",
  notes: "Sticky notes",
  projects: "Project status",
  journal: "Journal",
  timer: "Timer",
  stopwatch: "Stopwatch",
  notebook: "Notebook",
  worldclock: "World clock",
  server: "Server status",
  focus: "Focus",
};

export function defaultWidgetConfig(type: WidgetType): Record<string, unknown> {
  switch (type) {
    case "calendar": return { view: "agenda" };
    case "month": return { weekStart: "mon" };
    case "tasks": return { view: null, listFilter: [], showCompletedToday: false };
    case "projects": return { view: "board", collapsed: ["archived"], expanded: [], tagFilter: null };
    case "journal": return { filter: "all" };
    case "timer": return { presets: [5, 15, 25, 50] };
    case "notebook": return { preview: "source", showFiles: true };
    case "focus": return { range: "week", view: "trend", weekStart: "mon" };
    case "worldclock": return { zones: [{ tz: "America/New_York", label: "New York" }, { tz: "Europe/London", label: "London" }, { tz: "Asia/Tokyo", label: "Tokyo" }] };
    default: return {};
  }
}

/** Desktop default, 1920 reference (SPEC 2.1). */
const desktop: [string, number, number, number, number][] = [
  ["clock", 24, 24, 360, 168],
  ["timer", 24, 208, 172, 156],
  ["stopwatch", 212, 208, 172, 156],
  ["calendar", 24, 380, 360, 300],
  ["month", 24, 696, 360, 304],
  ["tasks", 400, 24, 520, 440],
  ["projects", 400, 480, 520, 200],
  ["journal", 400, 696, 520, 304],
  ["notebook", 936, 24, 960, 576],
  ["notes", 936, 616, 960, 384],
  ["quicklinks", 24, 1016, 360, 304],
];

/** Tablet default, 1024 reference (DESIGN.md 4). */
const tablet: [string, number, number, number, number][] = [
  ["clock", 24, 24, 336, 168],
  ["timer", 24, 208, 160, 156],
  ["stopwatch", 200, 208, 160, 156],
  ["notes", 376, 24, 624, 340],
  ["calendar", 24, 380, 336, 300],
  ["month", 24, 696, 336, 304],
  ["notebook", 376, 380, 624, 620],
  ["tasks", 24, 1016, 488, 440],
  ["projects", 528, 1016, 472, 200],
  ["journal", 528, 1232, 472, 240],
  ["quicklinks", 24, 1488, 336, 304],
];

const phoneOrder = [
  "clock", "notes", "notebook", "timer", "stopwatch", "calendar", "month",
  "tasks", "projects", "journal", "quicklinks",
];

const toItems = (rows: typeof desktop): LayoutItem[] =>
  rows.map(([i, x, y, w, h], idx) => ({ i, x, y, w, h, z: idx + 1 }));

export const defaultMatrix: MatrixRule[] = [
  { quadrant: "urgent_important", priorities: [5] },
  { quadrant: "not_urgent_important", priorities: [3] },
  { quadrant: "urgent_not_important", priorities: [1] },
  { quadrant: "not_urgent_not_important", priorities: [0] },
];

export function defaultSettings(timezone = "Asia/Taipei"): Settings {
  return {
    schemaVersion: 1,
    rev: 0,
    timezone,
    theme: "system",
    display: { fontScale: 1 },
    clock: { hour12: false, showSeconds: true },
    calendarSources: [],
    tasks: { matrix: structuredClone(defaultMatrix), inboxWithPriorityJoinsMatrix: true, defaultView: "matrix" },
    notebook: { wrap: true, tabSize: 4 },
    backup: { snapshots: true },
    login: { enabled: false },
  };
}

export function defaultLayout(): Layout {
  const widgets: Widget[] = desktop.map(([id]) => ({
    id,
    type: id as WidgetType,
    title: widgetTitles[id as WidgetType],
    visible: id !== "quicklinks",
    collapsed: false,
    config: defaultWidgetConfig(id as WidgetType),
  }));
  return {
    schemaVersion: 1,
    rev: 0,
    widgets,
    layouts: { desktop: toItems(desktop), tablet: toItems(tablet), phoneOrder: [...phoneOrder] },
  };
}

export function defaultDocs(timezone?: string): DocMap {
  return {
    settings: defaultSettings(timezone),
    layout: defaultLayout(),
    quicklinks: { schemaVersion: 1, rev: 0, groups: [] },
    notes: { schemaVersion: 1, rev: 0, notes: [] },
    projects: { schemaVersion: 1, rev: 0, projects: [] },
    journal: { schemaVersion: 1, rev: 0, entries: [] },
    timers: { schemaVersion: 1, rev: 0, timers: {}, stopwatches: {} },
    notebook: { schemaVersion: 1, rev: 0, files: [], openTabs: [] },
  };
}

/** Does an item with an optional widgetId belong to this widget? Items without one belong to the original instance (id === type). */
export function ownedBy(item: { widgetId?: string }, widget: { id: string; type: string }) {
  return (item.widgetId ?? widget.type) === widget.id;
}
/** The widgetId to store on a new item: none for the original instance, so older files and exports stay unchanged. */
export function ownerId(widget: { id: string; type: string }) {
  return widget.id === widget.type ? undefined : widget.id;
}
