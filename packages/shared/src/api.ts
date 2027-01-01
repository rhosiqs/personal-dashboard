import type { DocMap, Priority, QuadrantId } from "./schemas.js";

export type StateResponse = DocMap & { serverNow: string; banners: string[]; version: string };

export type CalendarEvent = {
  sourceId: string;
  uid: string;
  title: string;
  start: string; // ISO with offset; for all-day: YYYY-MM-DD
  end: string;
  allDay: boolean;
  location?: string;
  description?: string;
};
export type CalendarEventsResponse = {
  events: CalendarEvent[];
  errors: { sourceId: string; label: string; message: string }[];
  /** Colour each feed declares for itself (COLOR / X-APPLE-CALENDAR-COLOR), when it declares one. */
  feedColors?: Record<string, string>;
};
export type CalendarSourceStatus = { id: string; urlMasked: string; hasUrl: boolean; feedColor?: string };

export type TTProject = { id: string; name: string; color?: string; isInbox: boolean; closed?: boolean };
export type TTTask = {
  id: string;
  projectId: string;
  title: string;
  content: string;
  priority: Priority;
  status: "open" | "completed";
  dueDate?: string; // ISO
  startDate?: string;
  isAllDay: boolean;
  timeZone?: string;
  tags: string[];
  completedTime?: string;
  items: { id: string; title: string; done: boolean }[];
  sortOrder?: number;
};
export type TTTaskInput = {
  title?: string;
  content?: string;
  priority?: Priority;
  dueDate?: string | null;
  isAllDay?: boolean;
  projectId?: string;
};
export type TickTickStatus = {
  connected: boolean;
  configured: boolean;
  scope?: string;
  expiresAt?: string;
  needsReconnect?: boolean;
  clientId?: string;
  redirectUri?: string;
  credentialsSource?: "secrets" | "env" | "none";
};
export type QuadrantName = Record<QuadrantId, string>;
export const quadrantNames: QuadrantName = {
  urgent_important: "Urgent & Important",
  not_urgent_important: "Not Urgent & Important",
  urgent_not_important: "Urgent & Not Important",
  not_urgent_not_important: "Not Urgent & Not Important",
};
export const priorityNames: Record<Priority, string> = { 5: "High", 3: "Medium", 1: "Low", 0: "None" };

export type ImportPreview = {
  ok: boolean;
  errors: { path: string; message: string }[];
  token?: string;
  summary?: {
    widgets: number; links: number; groups: number; notes: number; projects: number;
    journal: number; notebookFiles: number; calendarUrls: number;
    ticktickApp: boolean; ticktickToken: boolean; exportedAt: string; secretsOmitted?: boolean;
  };
};

/** One reading of the host server (Server status widget). Bytes, bytes per second, percent 0-100. */
export type SystemSample = {
  t: number;
  host: { hostname: string; kernel: string; uptimeS: number; load: [number, number, number]; procs: number; threads: number };
  cpu: { model: string; cores: number; threads: number; pct: number; perCore: number[]; mhz: number | null; tempC: number | null };
  mem: { total: number; used: number; available: number; cached: number; swapTotal: number; swapUsed: number };
  /** Physical disks with their mounted volumes. */
  disks: { name: string; model: string; size: number; readBps: number; writeBps: number; busyPct: number; volumes: SystemVolume[] }[];
  /** Mounted volumes whose disk could not be found. */
  volumes: SystemVolume[];
  net: { name: string; rxBps: number; txBps: number; rxTotal: number; txTotal: number; speedMbps: number | null }[];
  /** GPU load, only on hosts whose GPU driver publishes it in sysfs (amdgpu); absent otherwise. */
  gpu?: { name: string; busyPct: number }[];
  fans: { chip: string; label: string; rpm: number }[];
  temps: { chip: string; label: string; c: number }[];
};
export type SystemVolume = { mount: string; fs: string; total: number; used: number; avail: number };
export type SystemStats = { intervalMs: number; samples: SystemSample[]; error?: string };

/** One process of the host. `cpu` is % of one core (4 busy cores = 400), null until there are two readings. */
export type SystemProcess = {
  pid: number; user: string; name: string; cpu: number | null;
  /** Resident memory in bytes, shared pages included, so the rows add up to more than the memory in use. */
  mem: number;
  /** CPU time used since the process started, in seconds. */
  time: number;
  /** One of the kernel's own threads. */
  kernel?: boolean;
};
export type SystemProcesses = {
  intervalMs: number;
  /** False for the first reading, which has no CPU figures yet. */
  ready: boolean;
  total: number;
  /** Kernel threads that used no CPU: counted in `total`, not listed. */
  kernelIdle: number;
  rows: SystemProcess[];
};

/** One TickTick focus session (pomodoro or stopwatch "timing"), normalised by the server. Seconds. */
export type FocusRecord = {
  id: string;
  kind: "pomodoro" | "timing";
  start: string;
  end: string;
  /** Focused time: end - start minus pauses. */
  seconds: number;
  note: string;
  /** Tasks the session was linked to, with the seconds spent on each. Empty = no task. */
  tasks: { id?: string; title: string; projectName?: string; seconds: number }[];
};
export type FocusResponse = { from: string; to: string; records: FocusRecord[]; syncedAt: string | null };
