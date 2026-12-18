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
