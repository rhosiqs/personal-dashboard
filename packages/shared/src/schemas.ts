import { z } from "zod";

export const SCHEMA_VERSION = 1 as const;

const revFields = {
  schemaVersion: z.literal(1),
  rev: z.number().int().nonnegative(),
};

export const quadrantIds = [
  "urgent_important",
  "not_urgent_important",
  "urgent_not_important",
  "not_urgent_not_important",
] as const;
export const QuadrantId = z.enum(quadrantIds);
export type QuadrantId = z.infer<typeof QuadrantId>;

export const Priority = z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(5)]);
export type Priority = z.infer<typeof Priority>;

export const DueFilter = z.enum(["any", "overdue", "today", "within_days", "no_date"]);

export const MatrixRule = z.object({
  quadrant: QuadrantId,
  priorities: z.array(Priority),
  lists: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  due: DueFilter.optional(),
  withinDays: z.number().int().min(0).max(365).optional(),
});
export type MatrixRule = z.infer<typeof MatrixRule>;

export const FONT_SCALE_MIN = 0.75;
export const FONT_SCALE_MAX = 2;
/** Clamp a text-size multiplier to the allowed range, in 1 % steps. */
export function clampFontScale(n: unknown, fallback = 1): number {
  const v = typeof n === "number" && Number.isFinite(n) ? n : fallback;
  return Math.round(Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, v)) * 100) / 100;
}

export const sourceColors = ["yellow", "orange", "pink", "purple", "blue", "teal", "green", "grey"] as const;
export const SourceColor = z.enum(sourceColors);
export type SourceColor = z.infer<typeof SourceColor>;
/** A calendar source's colour: a palette colour, a HEX code (#rrggbb), or "feed" = the colour the iCal feed itself declares. */
export const HexColor = z.string().regex(/^#[0-9a-f]{6}$/i, "Use a HEX colour like #1A73E8").transform((v) => v.toLowerCase());
export const CalendarColor = z.union([SourceColor, z.literal("feed"), HexColor]);
export type CalendarColor = z.infer<typeof CalendarColor>;

export const CalendarSource = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(80),
  color: CalendarColor,
  enabled: z.boolean(),
});
export type CalendarSource = z.infer<typeof CalendarSource>;

export const Settings = z.object({
  ...revFields,
  timezone: z.string().min(1),
  theme: z.enum(["system", "light", "dark"]),
  /** Text size of every widget's content, as a multiplier (1 = 100%). Older files without it get 1. */
  display: z.object({
    fontScale: z.number().min(FONT_SCALE_MIN).max(FONT_SCALE_MAX),
    /** Show the board tab strip while the page is in full screen. Missing = hidden. */
    tabsInFullscreen: z.boolean().optional(),
    /** Hide the title (and its icon) in every widget's header; the buttons stay. Missing = shown. */
    hideTitles: z.boolean().optional(),
  }).default({ fontScale: 1 }),
  clock: z.object({ hour12: z.boolean(), showSeconds: z.boolean() }),
  calendarSources: z.array(CalendarSource),
  tasks: z.object({
    matrix: z.array(MatrixRule).length(4),
    inboxWithPriorityJoinsMatrix: z.boolean(),
    defaultView: z.enum(["matrix", "due", "priority"]),
    /** Inbox tasks dragged into Unsorted (round 10): shown there with their priority kept. */
    unsortedIds: z.array(z.string().max(64)).max(500).optional(),
  }),
  notebook: z.object({ wrap: z.boolean(), tabSize: z.number().int().min(1).max(8) }),
  backup: z.object({ snapshots: z.boolean() }),
  login: z.object({ enabled: z.boolean() }),
});
export type Settings = z.infer<typeof Settings>;

export const widgetTypes = [
  "clock", "calendar", "month", "tasks", "quicklinks", "notes",
  "projects", "journal", "timer", "stopwatch", "notebook", "worldclock", "server", "focus",
] as const;
export const WidgetType = z.enum(widgetTypes);
export type WidgetType = z.infer<typeof WidgetType>;

export const LayoutItem = z.object({
  i: z.string().min(1),
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  z: z.number().int(),
});
export type LayoutItem = z.infer<typeof LayoutItem>;

export const Widget = z.object({
  id: z.string().min(1),
  type: WidgetType,
  title: z.string().max(80),
  visible: z.boolean(),
  collapsed: z.boolean(),
  config: z.record(z.string(), z.unknown()),
  /** Board tab the widget sits on. Missing or unknown = the first tab. */
  tab: z.string().max(64).optional(),
});
export type Widget = z.infer<typeof Widget>;

/** A board tab: the dashboard has one or more boards, switched in the top bar. */
// kind "whiteboard": dot grid, edge to edge, larger than the window and panned (middle or Shift + right drag).
export const BoardTab = z.object({ id: z.string().min(1).max(64), name: z.string().max(40), kind: z.enum(["board", "whiteboard"]).optional() });
export type BoardTab = z.infer<typeof BoardTab>;
export const DEFAULT_TABS: BoardTab[] = [{ id: "main", name: "Board" }];

export const elementKinds = ["text", "note", "rect", "ellipse", "triangle", "diamond", "star", "line", "arrow", "double-arrow", "symbol", "image"] as const;
/** Uploaded image file name on the server: id plus extension. */
export const IMAGE_NAME_RE = /^[A-Za-z0-9_-]{8,64}\.(png|jpg|gif|webp|ico)$/;
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const ElementKind = z.enum(elementKinds);
export type ElementKind = z.infer<typeof ElementKind>;
/**
 * A free element on a board tab (text box, sticky note, shape, line, arrow, symbol), in desktop reference
 * coordinates (1920 wide). Lines and arrows run from (x, y) to (x + w, y + h), so their w and h may be negative.
 */
export const BoardElement = z.object({
  id: z.string().min(1).max(64),
  tab: z.string().min(1).max(64),
  kind: ElementKind,
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  text: z.string().max(20000).optional(),
  /** Palette colour name or HEX (#rrggbb). */
  color: z.string().max(20).optional(),
  glyph: z.string().max(8).optional(),
  fontSize: z.number().min(8).max(160).optional(),
  /** Image elements: the uploaded file's name (served at /api/images/<name>). */
  image: z.string().regex(IMAGE_NAME_RE).optional(),
  z: z.number().int(),
});
export type BoardElement = z.infer<typeof BoardElement>;

export const Layout = z.object({
  ...revFields,
  widgets: z.array(Widget),
  layouts: z.object({
    desktop: z.array(LayoutItem),
    tablet: z.array(LayoutItem),
    phoneOrder: z.array(z.string()),
  }),
  /** Board tabs. Missing = one tab, "Board". */
  tabs: z.array(BoardTab).min(1).max(50).optional(),
  elements: z.array(BoardElement).max(1000).optional(),
});
export type Layout = z.infer<typeof Layout>;

export function tabsOf(l: Pick<Layout, "tabs">): BoardTab[] {
  return l.tabs && l.tabs.length ? l.tabs : DEFAULT_TABS;
}
/** The tab a widget is on (its own if that tab still exists, otherwise the first). */
export function tabOf(w: Pick<Widget, "tab">, tabs: BoardTab[]): string {
  return w.tab && tabs.some((t) => t.id === w.tab) ? w.tab : tabs[0].id;
}

export const QuickLink = z.object({
  id: z.string().min(1),
  title: z.string().max(200),
  url: z.string().max(2048),
  badge: z.string().max(4).optional(),
  /** Site icon fetched from the URL, stored with the board images (served at /api/images/<name>). */
  icon: z.string().regex(IMAGE_NAME_RE).optional(),
  color: SourceColor.optional(),
  order: z.number(),
});
export const QuickLinks = z.object({
  ...revFields,
  groups: z.array(
    // widgetId: which Quick links widget owns the group (missing = the original "quicklinks" widget).
    // loose: the widget's links without a group, shown first with no group heading.
    z.object({ id: z.string().min(1), widgetId: z.string().min(1).optional(), name: z.string().max(80), order: z.number(), links: z.array(QuickLink), loose: z.boolean().optional() }),
  ),
});
export type QuickLinks = z.infer<typeof QuickLinks>;
export type QuickLink = z.infer<typeof QuickLink>;

export const NoteColor = SourceColor;
export type NoteColor = SourceColor;
export const Note = z.object({
  id: z.string().min(1),
  widgetId: z.string().min(1),
  body: z.string().max(200_000),
  color: NoteColor,
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  z: z.number().int(),
  pinned: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Note = z.infer<typeof Note>;
export const Notes = z.object({ ...revFields, notes: z.array(Note) });
export type Notes = z.infer<typeof Notes>;

/** Ids of the built-in statuses (the defaults when a Projects doc has no `statuses` list). */
export const projectStatuses = ["in_progress", "queued", "done", "archived"] as const;
/** A palette name (red, amber, blue, green, grey, purple, teal, pink) or a #rrggbb HEX colour. */
export const ProjectColor = z.string().max(16);
export const ProjectStatusDef = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(60),
  color: ProjectColor,
});
export type ProjectStatusDef = z.infer<typeof ProjectStatusDef>;
export const defaultProjectStatuses: ProjectStatusDef[] = [
  { id: "in_progress", name: "In progress", color: "blue" },
  { id: "queued", name: "Queued", color: "amber" },
  { id: "done", name: "Done", color: "green" },
  { id: "archived", name: "Archived", color: "grey" },
];
/** A status id: a built-in one or the id of a custom status in Projects.statuses. */
export const ProjectStatus = z.string().min(1).max(64);
export type ProjectStatus = z.infer<typeof ProjectStatus>;
export const ProjectLink = z.object({ label: z.string().max(200).optional(), url: z.string().max(2048) });
export type ProjectLink = z.infer<typeof ProjectLink>;
export const Project = z.object({
  id: z.string().min(1),
  /** Owning Project status widget (missing = the original "projects" widget). */
  widgetId: z.string().min(1).optional(),
  name: z.string().max(200),
  description: z.string().max(20_000),
  status: ProjectStatus,
  repoUrl: z.string().max(2048).optional(),
  /** Other links, kept apart from the repository link. */
  links: z.array(ProjectLink).max(50).optional(),
  tags: z.array(z.string().max(40)),
  order: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof Project>;
export const Projects = z.object({
  ...revFields,
  projects: z.array(Project),
  /** Custom statuses in display order (missing = the four built-in ones). */
  statuses: z.array(ProjectStatusDef).min(1).max(30).optional(),
  /** Tag name -> colour. Tags without an entry are shown uncoloured. */
  tagColors: z.record(z.string().max(40), ProjectColor).optional(),
});
export type Projects = z.infer<typeof Projects>;

export const NotebookFileMeta = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  language: z.string().optional(),
  size: z.number().int().nonnegative(),
  rev: z.number().int().nonnegative().optional(),
  /** Scratch note (Notepad-style): no chosen name yet; on close the user names it or discards it. */
  draft: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type NotebookFileMeta = z.infer<typeof NotebookFileMeta>;
export const NotebookIndex = z.object({
  ...revFields,
  files: z.array(NotebookFileMeta),
  openTabs: z.array(z.string()),
  activeTab: z.string().optional(),
});
export type NotebookIndex = z.infer<typeof NotebookIndex>;

export const JournalEntry = z.object({
  id: z.string().min(1),
  /** Owning Journal widget (missing = the original "journal" widget). */
  widgetId: z.string().min(1).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  title: z.string().max(300).optional(),
  body: z.string().max(500_000),
  filed: z.boolean(),
  /** Scratch entry being written; not listed or exported until the user saves it. */
  draft: z.boolean().optional(),
});
export type JournalEntry = z.infer<typeof JournalEntry>;
export const Journal = z.object({ ...revFields, entries: z.array(JournalEntry) });
export type Journal = z.infer<typeof Journal>;

export const TimerState = z.object({
  label: z.string().max(80),
  status: z.enum(["idle", "running", "paused", "finished"]),
  durationMs: z.number().nonnegative(),
  endsAt: z.string().optional(),
  remainingMs: z.number().optional(),
  finishedAt: z.string().optional(),
  dismissed: z.boolean(),
});
export type TimerState = z.infer<typeof TimerState>;
export const StopwatchState = z.object({
  status: z.enum(["idle", "running", "paused"]),
  startedAt: z.string().optional(),
  accumulatedMs: z.number().nonnegative(),
  laps: z.array(z.object({ totalMs: z.number().nonnegative() })),
});
export type StopwatchState = z.infer<typeof StopwatchState>;
export const Timers = z.object({
  ...revFields,
  timers: z.record(z.string(), TimerState),
  stopwatches: z.record(z.string(), StopwatchState),
});
export type Timers = z.infer<typeof Timers>;

export const Secrets = z.object({
  icalUrls: z.record(z.string(), z.string()),
  ticktickApp: z.object({ clientId: z.string(), clientSecret: z.string(), redirectUri: z.string() }).optional(),
  ticktick: z
    .object({
      accessToken: z.string(),
      refreshToken: z.string().optional(),
      expiresAt: z.string().optional(),
      scope: z.string(),
    })
    .optional(),
  loginPasswordHash: z.string().optional(),
  /** MCP endpoint access: SHA-256 of the bearer token (the token itself is shown once and never stored). */
  mcp: z.object({ tokenHash: z.string().regex(/^[0-9a-f]{64}$/), hint: z.string().max(8), createdAt: z.string() }).optional(),
  sessionSecret: z.string().min(16),
});
export type Secrets = z.infer<typeof Secrets>;

/** Documents stored as one JSON file each and edited by whole-document PUT. */
export const docSchemas = {
  settings: Settings,
  layout: Layout,
  quicklinks: QuickLinks,
  notes: Notes,
  projects: Projects,
  journal: Journal,
  timers: Timers,
  notebook: NotebookIndex,
} as const;
export type DocName = keyof typeof docSchemas;
export type DocMap = { [K in DocName]: z.infer<(typeof docSchemas)[K]> };
export const docNames = Object.keys(docSchemas) as DocName[];

/** Body of PUT /api/timers/:widgetId */
export const TimerPut = z.union([
  z.object({ kind: z.literal("timer"), state: TimerState }),
  z.object({ kind: z.literal("stopwatch"), state: StopwatchState }),
  z.object({ kind: z.literal("delete") }),
]);
export type TimerPut = z.infer<typeof TimerPut>;

export const Backup = z.object({
  format: z.literal("personal-dashboard-backup"),
  formatVersion: z.number().int(),
  appVersion: z.string(),
  exportedAt: z.string(),
  warning: z.string(),
  data: z.object({
    settings: Settings,
    layout: Layout,
    quicklinks: QuickLinks,
    notes: Notes,
    projects: Projects,
    journal: Journal,
    timers: Timers,
    notebook: z.object({ index: NotebookIndex, files: z.record(z.string(), z.string()) }),
    /** Uploaded board images, file name -> base64. Missing in older backups. */
    images: z.record(z.string().regex(IMAGE_NAME_RE), z.string()).optional(),
  }),
  /** Missing when the file was exported without secrets; importing it keeps this server's secrets. */
  secrets: Secrets.optional(),
  checksum: z.string(),
});
export type Backup = z.infer<typeof Backup>;
