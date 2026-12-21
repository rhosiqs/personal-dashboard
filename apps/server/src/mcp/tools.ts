import { nanoid } from "nanoid";
import { z } from "zod";
import {
  defaultProjectStatuses, NoteColor, Priority, wallTimeToDate,
  type JournalEntry, type Note, type Project, type ProjectStatusDef, type QuickLinks, type TTTaskInput,
} from "@pd/shared";
import type { Store } from "../store/store.js";
import { ValidationError } from "../store/store.js";
import type { TickTickClient } from "../ticktick/client.js";
import { TickTickError } from "../ticktick/client.js";
import {
  createNotebookFile, deleteNotebookFile, NotebookError, readNotebookFile, updateNotebookFile,
} from "../store/notebook.js";

/** A failure the MCP client should see as a tool error (isError), with a short message. */
export class ToolError extends Error {}

export type Ctx = { store: Store; ticktick: TickTickClient };
export type Annotations = { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
export type Tool = {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  annotations: Annotations;
  run: (args: never, ctx: Ctx) => Promise<unknown>;
};

function tool<S extends z.ZodObject>(
  name: string, title: string, description: string, input: S, annotations: Annotations,
  run: (args: z.infer<S>, ctx: Ctx) => Promise<unknown>,
): Tool {
  return { name, title, description, input, annotations, run: run as Tool["run"] };
}

const READ: Annotations = { readOnlyHint: true, openWorldHint: false };
const WRITE: Annotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const EDIT: Annotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const DELETE: Annotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const TT_READ: Annotations = { ...READ, openWorldHint: true };
const TT_WRITE: Annotations = { ...WRITE, openWorldHint: true };
const TT_EDIT: Annotations = { ...EDIT, openWorldHint: true };

const id = z.string().min(1).max(64);
const now = () => new Date().toISOString();
const includes = (hay: string | undefined, q: string | undefined) => !q || (hay ?? "").toLowerCase().includes(q.toLowerCase());

function notFound(what: string, theId: string): never { throw new ToolError(`No ${what} with id "${theId}"`); }

/** Widgets of a type on the board, so a tool can say which widget an item belongs to. */
function widgetsOf(store: Store, type: string) {
  return store.get("layout").widgets.filter((w) => w.type === type).map((w) => ({ id: w.id, title: w.title, visible: w.visible }));
}
function checkWidget(store: Store, type: string, widgetId: string | undefined) {
  if (widgetId === undefined) return;
  if (!store.get("layout").widgets.some((w) => w.type === type && w.id === widgetId)) {
    throw new ToolError(`No ${type} widget with id "${widgetId}". Known: ${widgetsOf(store, type).map((w) => w.id).join(", ") || "none"}`);
  }
}
/** Missing widgetId on Journal/Projects/Quick links items means the original widget, whose id equals its type. */
const owner = (type: string, widgetId: string | undefined) => (widgetId && widgetId !== type ? { widgetId } : {});
const ownedBy = (type: string, item: { widgetId?: string }, widgetId: string | undefined) => !widgetId || (item.widgetId ?? type) === widgetId;

function httpUrl(u: string, field: string) {
  const t = u.trim();
  if (/^(https?:|mailto:)/i.test(t)) return t;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) throw new ToolError(`${field}: only http, https and mailto links are allowed`);
  return `https://${t}`;
}

// ---- Sticky notes ------------------------------------------------------------------

const noteOut = (n: Note) => ({ id: n.id, widgetId: n.widgetId, body: n.body, color: n.color, pinned: n.pinned, createdAt: n.createdAt, updatedAt: n.updatedAt });

const noteTools: Tool[] = [
  tool("list_notes", "List sticky notes",
    "List the sticky notes on the dashboard, optionally only those of one Sticky notes widget or containing some text.",
    z.object({
      widgetId: z.string().optional().describe("Only notes of this Sticky notes widget"),
      query: z.string().optional().describe("Case-insensitive text the note must contain"),
    }), READ,
    async ({ widgetId, query }, { store }) => ({
      widgets: widgetsOf(store, "notes"),
      notes: store.get("notes").notes.filter((n) => (!widgetId || n.widgetId === widgetId) && includes(n.body, query)).map(noteOut),
    })),
  tool("create_note", "Create a sticky note",
    "Add a sticky note. It goes into the given Sticky notes widget, or the first one on the dashboard.",
    z.object({
      body: z.string().max(200_000).describe("Note text (Markdown)"),
      color: NoteColor.optional().describe("Default yellow"),
      pinned: z.boolean().optional(),
      widgetId: z.string().optional().describe("Sticky notes widget to put it in; see list_notes"),
    }), WRITE,
    async ({ body, color, pinned, widgetId }, { store }) => {
      checkWidget(store, "notes", widgetId);
      const target = widgetId ?? widgetsOf(store, "notes")[0]?.id ?? "notes";
      const t = now();
      let created: Note | undefined;
      await store.update("notes", (d) => {
        const k = d.notes.filter((n) => n.widgetId === target).length % 8;
        const z = d.notes.reduce((m, n) => Math.max(m, n.z), 0) + 1;
        created = {
          id: nanoid(12), widgetId: target, body, color: color ?? "yellow", x: 16 + k * 24, y: 16 + k * 24, w: 200, h: 160,
          z, pinned: pinned ?? false, createdAt: t, updatedAt: t,
        };
        d.notes.push(created);
      });
      return { note: noteOut(created!) };
    }),
  tool("update_note", "Update a sticky note",
    "Change a sticky note's text, colour or pinned state. Text given replaces the whole body.",
    z.object({ id, body: z.string().max(200_000).optional(), color: NoteColor.optional(), pinned: z.boolean().optional() }), EDIT,
    async ({ id: nid, ...p }, { store }) => {
      if (!store.get("notes").notes.some((n) => n.id === nid)) notFound("note", nid);
      const doc = await store.update("notes", (d) => {
        const n = d.notes.find((x) => x.id === nid)!;
        if (p.body !== undefined) n.body = p.body;
        if (p.color !== undefined) n.color = p.color;
        if (p.pinned !== undefined) n.pinned = p.pinned;
        n.updatedAt = now();
      });
      return { note: noteOut(doc.notes.find((n) => n.id === nid)!) };
    }),
  tool("delete_note", "Delete a sticky note", "Delete a sticky note for good.", z.object({ id }), DELETE,
    async ({ id: nid }, { store }) => {
      if (!store.get("notes").notes.some((n) => n.id === nid)) notFound("note", nid);
      await store.update("notes", (d) => { d.notes = d.notes.filter((n) => n.id !== nid); });
      return { deleted: nid };
    }),
];

// ---- Notebook ----------------------------------------------------------------------

const nbError = (e: unknown): never => {
  if (e instanceof NotebookError) throw new ToolError(e.status === 404 ? "No notebook file with that id" : e.message);
  throw e;
};

const notebookTools: Tool[] = [
  tool("list_notebook_files", "List notebook files",
    "List the Notebook's text files (name, size, dates). Drafts are unsaved scratch files.",
    z.object({ query: z.string().optional().describe("Case-insensitive text the file name must contain") }), READ,
    async ({ query }, { store }) => ({
      files: store.get("notebook").files.filter((f) => includes(f.name, query))
        .map((f) => ({ id: f.id, name: f.name, language: f.language, size: f.size, draft: !!f.draft, createdAt: f.createdAt, updatedAt: f.updatedAt })),
    })),
  tool("read_notebook_file", "Read a notebook file", "Read the full text of a Notebook file.", z.object({ id }), READ,
    async ({ id: fid }, { store }) => {
      const r = await readNotebookFile(store, fid).catch(nbError);
      return { id: r.file.id, name: r.file.name, language: r.file.language, updatedAt: r.file.updatedAt, content: r.content };
    }),
  tool("create_notebook_file", "Create a notebook file",
    "Create a Notebook text file (up to 2 MB). The extension sets the language, e.g. notes.md, script.py.",
    z.object({ name: z.string().min(1).max(200).describe("File name, no slashes"), content: z.string().default("") }), WRITE,
    async ({ name, content }, { store }) => {
      const r = await createNotebookFile(store, { name, content }, { openTab: false }).catch(nbError);
      return { file: { id: r.file.id, name: r.file.name, language: r.file.language, size: r.file.size } };
    }),
  tool("update_notebook_file", "Update a notebook file",
    "Rename a Notebook file and/or replace its whole content.",
    z.object({ id, name: z.string().min(1).max(200).optional(), content: z.string().optional().describe("New full content") }), EDIT,
    async ({ id: fid, name, content }, { store }) => {
      if (name === undefined && content === undefined) throw new ToolError("Give a name or content to change");
      const r = await updateNotebookFile(store, fid, { name, content }, null).catch(nbError);
      return { file: { id: r.file.id, name: r.file.name, language: r.file.language, size: r.file.size, updatedAt: r.file.updatedAt } };
    }),
  tool("delete_notebook_file", "Delete a notebook file", "Delete a Notebook file for good.", z.object({ id }), DELETE,
    async ({ id: fid }, { store }) => { await deleteNotebookFile(store, fid).catch(nbError); return { deleted: fid }; }),
];

// ---- Journal -----------------------------------------------------------------------

const entryOut = (e: JournalEntry) => ({
  id: e.id, widgetId: e.widgetId ?? "journal", title: e.title ?? "", body: e.body, filed: e.filed, createdAt: e.createdAt, updatedAt: e.updatedAt,
});
const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Use an ISO 8601 date or date-time");

const journalTools: Tool[] = [
  tool("list_journal_entries", "List journal entries",
    "List saved Journal entries, newest first. Filter by time range (ISO dates, compared with createdAt), text or widget.",
    z.object({
      from: isoDate.optional().describe("Created at or after (ISO 8601)"),
      to: isoDate.optional().describe("Created before (ISO 8601)"),
      query: z.string().optional().describe("Case-insensitive text in title or body"),
      widgetId: z.string().optional(),
      limit: z.number().int().min(1).max(500).default(50),
    }), READ,
    async ({ from, to, query, widgetId, limit }, { store }) => {
      const f = from ? Date.parse(from) : -Infinity;
      const t = to ? Date.parse(to) : Infinity;
      const all = store.get("journal").entries
        .filter((e) => !e.draft && ownedBy("journal", e, widgetId))
        .filter((e) => { const c = Date.parse(e.createdAt); return c >= f && c < t; })
        .filter((e) => includes(`${e.title ?? ""}\n${e.body}`, query))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { total: all.length, entries: all.slice(0, limit).map(entryOut), widgets: widgetsOf(store, "journal") };
    }),
  tool("get_journal_entry", "Read a journal entry", "Read one Journal entry.", z.object({ id }), READ,
    async ({ id: eid }, { store }) => {
      const e = store.get("journal").entries.find((x) => x.id === eid && !x.draft);
      if (!e) notFound("journal entry", eid);
      return { entry: entryOut(e) };
    }),
  tool("create_journal_entry", "Write a journal entry",
    "Add a Journal entry. createdAt defaults to now.",
    z.object({
      body: z.string().max(500_000).describe("Entry text (Markdown)"),
      title: z.string().max(300).optional(),
      createdAt: isoDate.optional().describe("When it happened (ISO 8601); default now"),
      widgetId: z.string().optional().describe("Journal widget; default the original one"),
    }), WRITE,
    async ({ body, title, createdAt, widgetId }, { store }) => {
      checkWidget(store, "journal", widgetId);
      const t = now();
      const e: JournalEntry = {
        id: nanoid(12), ...owner("journal", widgetId), createdAt: createdAt ? new Date(createdAt).toISOString() : t, updatedAt: t,
        ...(title ? { title } : {}), body, filed: false,
      };
      await store.update("journal", (d) => { d.entries.push(e); });
      return { entry: entryOut(e) };
    }),
  tool("update_journal_entry", "Update a journal entry",
    "Change a Journal entry's title, body or filed state. Text given replaces the old text.",
    z.object({ id, title: z.string().max(300).optional(), body: z.string().max(500_000).optional(), filed: z.boolean().optional() }), EDIT,
    async ({ id: eid, ...p }, { store }) => {
      if (!store.get("journal").entries.some((e) => e.id === eid && !e.draft)) notFound("journal entry", eid);
      const doc = await store.update("journal", (d) => {
        const e = d.entries.find((x) => x.id === eid)!;
        if (p.title !== undefined) { if (p.title) e.title = p.title; else delete e.title; }
        if (p.body !== undefined) e.body = p.body;
        if (p.filed !== undefined) e.filed = p.filed;
        e.updatedAt = now();
      });
      return { entry: entryOut(doc.entries.find((e) => e.id === eid)!) };
    }),
  tool("delete_journal_entry", "Delete a journal entry", "Delete a Journal entry for good.", z.object({ id }), DELETE,
    async ({ id: eid }, { store }) => {
      if (!store.get("journal").entries.some((e) => e.id === eid)) notFound("journal entry", eid);
      await store.update("journal", (d) => { d.entries = d.entries.filter((e) => e.id !== eid); });
      return { deleted: eid };
    }),
];

// ---- Tasks (TickTick) ----------------------------------------------------------------

const ttError = (e: unknown): never => {
  if (e instanceof TickTickError) throw new ToolError(`TickTick: ${e.message}`);
  throw e;
};
const priorityDoc = "0 none, 1 low, 3 medium, 5 high";
/** "2026-12-24" = all-day on that date in the dashboard's time zone; a date-time is used as given. */
function dueInput(due: string | null | undefined, isAllDay: boolean | undefined, tz: string): Pick<TTTaskInput, "dueDate" | "isAllDay"> {
  if (due === undefined) return isAllDay === undefined ? {} : { isAllDay };
  if (due === null) return { dueDate: null };
  const m = due.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return { dueDate: wallTimeToDate(+m[1], +m[2], +m[3], 0, 0, 0, tz).toISOString(), isAllDay: true };
  const d = new Date(due);
  if (Number.isNaN(d.getTime())) throw new ToolError("dueDate: use YYYY-MM-DD or an ISO 8601 date-time with offset");
  return { dueDate: d.toISOString(), isAllDay: isAllDay ?? false };
}
const dueField = z.string().nullable().optional().describe("YYYY-MM-DD (all day) or ISO 8601 date-time; null clears it");
const listRef = z.string().min(1).describe("Task list (project) id from list_tasks; the Inbox id works too");

const taskTools: Tool[] = [
  tool("list_tasks", "List tasks",
    "List open TickTick tasks from every list (and optionally those completed today), with the task lists.",
    z.object({
      listId: z.string().optional().describe("Only this list"),
      query: z.string().optional().describe("Case-insensitive text in title or content"),
      includeCompletedToday: z.boolean().default(false),
      refresh: z.boolean().default(false).describe("Skip the 30 s cache"),
    }), TT_READ,
    async ({ listId, query, includeCompletedToday, refresh }, { store, ticktick }) => {
      const r = await ticktick.tasks(refresh, includeCompletedToday, store.get("settings").timezone).catch(ttError);
      return {
        lists: r.projects.filter((p) => !p.closed).map((p) => ({ id: p.id, name: p.name, isInbox: p.isInbox })),
        tasks: r.tasks.filter((t) => (!listId || t.projectId === listId) && includes(`${t.title}\n${t.content}`, query))
          .map((t) => ({ ...t, listId: t.projectId })),
      };
    }),
  tool("create_task", "Create a task",
    `Create a TickTick task. Priority: ${priorityDoc}. Without listId it goes to the Inbox.`,
    z.object({
      title: z.string().min(1).max(500),
      content: z.string().max(20_000).optional(),
      priority: Priority.optional().describe(priorityDoc),
      dueDate: dueField,
      isAllDay: z.boolean().optional(),
      listId: z.string().optional(),
    }), TT_WRITE,
    async ({ title, content, priority, dueDate, isAllDay, listId }, { store, ticktick }) => {
      const tz = store.get("settings").timezone;
      const task = await ticktick.createTask({ title, content, priority, projectId: listId, ...dueInput(dueDate, isAllDay, tz) }, tz).catch(ttError);
      return { task: { ...task, listId: task.projectId } };
    }),
  tool("update_task", "Update a task",
    `Change a TickTick task: title, content, priority (${priorityDoc}), due date, or move it to another list (moveToListId).`,
    z.object({
      listId: listRef, taskId: id,
      title: z.string().min(1).max(500).optional(), content: z.string().max(20_000).optional(),
      priority: Priority.optional(), dueDate: dueField, isAllDay: z.boolean().optional(),
      moveToListId: z.string().optional(),
    }), TT_EDIT,
    async ({ listId, taskId, title, content, priority, dueDate, isAllDay, moveToListId }, { store, ticktick }) => {
      const tz = store.get("settings").timezone;
      const task = await ticktick.updateTask(listId, taskId, { title, content, priority, projectId: moveToListId, ...dueInput(dueDate, isAllDay, tz) }, tz).catch(ttError);
      return { task: { ...task, listId: task.projectId } };
    }),
  tool("complete_task", "Complete a task", "Mark a TickTick task done.", z.object({ listId: listRef, taskId: id }), TT_EDIT,
    async ({ listId, taskId }, { ticktick }) => { await ticktick.complete(listId, taskId).catch(ttError); return { completed: taskId }; }),
  tool("reopen_task", "Reopen a task", "Mark a completed TickTick task as not done.", z.object({ listId: listRef, taskId: id }), TT_EDIT,
    async ({ listId, taskId }, { ticktick }) => { await ticktick.uncomplete(listId, taskId).catch(ttError); return { reopened: taskId }; }),
  tool("delete_task", "Delete a task", "Delete a TickTick task.", z.object({ listId: listRef, taskId: id }), { ...DELETE, openWorldHint: true },
    async ({ listId, taskId }, { ticktick }) => { await ticktick.remove(listId, taskId).catch(ttError); return { deleted: taskId }; }),
];

// ---- Quick links ---------------------------------------------------------------------

type QLGroup = QuickLinks["groups"][number];
const groupOut = (g: QLGroup) => ({
  id: g.id, widgetId: g.widgetId ?? "quicklinks", name: g.loose ? "" : g.name, ungrouped: !!g.loose,
  links: [...g.links].sort((a, b) => a.order - b.order).map((l) => ({ id: l.id, title: l.title, url: l.url, ...(l.color ? { color: l.color } : {}) })),
});
function findLink(doc: QuickLinks, linkId: string) {
  for (const g of doc.groups) { const l = g.links.find((x) => x.id === linkId); if (l) return { g, l }; }
  return null;
}
/** The group a link goes into: by id or name within the widget; a new name makes a group; none = ungrouped links. */
function resolveGroup(d: QuickLinks, widgetId: string | undefined, group: string | undefined): QLGroup {
  const w = widgetId ?? "quicklinks";
  const mine = d.groups.filter((g) => (g.widgetId ?? "quicklinks") === w);
  if (group?.trim()) {
    const q = group.trim();
    const found = mine.find((g) => g.id === q) ?? mine.find((g) => !g.loose && g.name.toLowerCase() === q.toLowerCase());
    if (found) return found;
    const g: QLGroup = { id: nanoid(12), ...owner("quicklinks", widgetId), name: q.slice(0, 80), order: mine.length, links: [] };
    d.groups.push(g);
    return g;
  }
  const loose = mine.find((g) => g.loose);
  if (loose) return loose;
  const g: QLGroup = { id: nanoid(12), ...owner("quicklinks", widgetId), name: "", order: -1, links: [], loose: true };
  d.groups.push(g);
  return g;
}

const quickLinkTools: Tool[] = [
  tool("list_quick_links", "List quick links", "List the Quick links, by group.",
    z.object({ widgetId: z.string().optional(), query: z.string().optional().describe("Case-insensitive text in title or URL") }), READ,
    async ({ widgetId, query }, { store }) => ({
      widgets: widgetsOf(store, "quicklinks"),
      groups: store.get("quicklinks").groups.filter((g) => ownedBy("quicklinks", g, widgetId))
        .sort((a, b) => Number(!!b.loose) - Number(!!a.loose) || a.order - b.order)
        .map(groupOut)
        .map((g) => ({ ...g, links: g.links.filter((l) => includes(`${l.title}\n${l.url}`, query)) }))
        .filter((g) => !query || g.links.length),
    })),
  tool("add_quick_link", "Add a quick link",
    "Add a link to Quick links. group = an existing group's id or name, or a new name to make a group; leave it out for an ungrouped link.",
    z.object({
      title: z.string().max(200), url: z.string().min(1).max(2048),
      group: z.string().max(80).optional(), widgetId: z.string().optional(),
    }), WRITE,
    async ({ title, url, group, widgetId }, { store }) => {
      checkWidget(store, "quicklinks", widgetId);
      const u = httpUrl(url, "url");
      const lid = nanoid(12);
      let gid = "";
      await store.update("quicklinks", (d) => {
        const g = resolveGroup(d, widgetId, group);
        gid = g.id;
        g.links.push({ id: lid, title: title.trim(), url: u, order: g.links.length });
      });
      return { link: { id: lid, title: title.trim(), url: u, groupId: gid } };
    }),
  tool("update_quick_link", "Update a quick link", "Change a quick link's title or URL, or move it to another group (by id or name; a new name makes a group).",
    z.object({ id, title: z.string().max(200).optional(), url: z.string().min(1).max(2048).optional(), group: z.string().max(80).optional() }), EDIT,
    async ({ id: lid, title, url, group }, { store }) => {
      const hit = findLink(store.get("quicklinks"), lid);
      if (!hit) notFound("quick link", lid);
      const u = url !== undefined ? httpUrl(url, "url") : undefined;
      let gid = hit.g.id;
      await store.update("quicklinks", (d) => {
        const { g, l } = findLink(d, lid)!;
        if (title !== undefined) l.title = title.trim();
        if (u !== undefined) l.url = u;
        if (group !== undefined) {
          const to = resolveGroup(d, g.widgetId, group);
          if (to.id !== g.id) {
            g.links = g.links.filter((x) => x.id !== lid);
            l.order = to.links.length;
            to.links.push(l);
          }
          gid = to.id;
        }
      });
      const after = findLink(store.get("quicklinks"), lid)!;
      return { link: { id: lid, title: after.l.title, url: after.l.url, groupId: gid } };
    }),
  tool("delete_quick_link", "Delete a quick link", "Remove a quick link.", z.object({ id }), DELETE,
    async ({ id: lid }, { store }) => {
      if (!findLink(store.get("quicklinks"), lid)) notFound("quick link", lid);
      await store.update("quicklinks", (d) => { for (const g of d.groups) g.links = g.links.filter((l) => l.id !== lid); });
      return { deleted: lid };
    }),
];

// ---- Projects -------------------------------------------------------------------------

const statusesOf = (store: Store): ProjectStatusDef[] => store.get("projects").statuses ?? defaultProjectStatuses;
function resolveStatus(store: Store, s: string | undefined): string | undefined {
  if (s === undefined) return undefined;
  const all = statusesOf(store);
  const hit = all.find((x) => x.id === s) ?? all.find((x) => x.name.toLowerCase() === s.trim().toLowerCase());
  if (!hit) throw new ToolError(`Unknown status "${s}". Use one of: ${all.map((x) => `${x.id} (${x.name})`).join(", ")}`);
  return hit.id;
}
const projectOut = (p: Project) => ({
  id: p.id, widgetId: p.widgetId ?? "projects", name: p.name, description: p.description, status: p.status,
  tags: p.tags, ...(p.repoUrl ? { repoUrl: p.repoUrl } : {}), links: p.links ?? [], createdAt: p.createdAt, updatedAt: p.updatedAt,
});
const linksField = z.array(z.object({ label: z.string().max(200).optional(), url: z.string().min(1).max(2048) })).max(50);
const cleanLinks = (ls: z.infer<typeof linksField>) => ls.map((l) => ({ ...(l.label ? { label: l.label } : {}), url: httpUrl(l.url, "links.url") }));

const projectTools: Tool[] = [
  tool("list_projects", "List projects", "List the projects in Project status, with the statuses they can have.",
    z.object({
      status: z.string().optional().describe("Status id or name"), tag: z.string().optional(),
      query: z.string().optional().describe("Case-insensitive text in name or description"), widgetId: z.string().optional(),
    }), READ,
    async ({ status, tag, query, widgetId }, { store }) => {
      const st = resolveStatus(store, status);
      return {
        statuses: statusesOf(store).map((s) => ({ id: s.id, name: s.name })),
        widgets: widgetsOf(store, "projects"),
        projects: store.get("projects").projects
          .filter((p) => ownedBy("projects", p, widgetId) && (!st || p.status === st) && (!tag || p.tags.some((t) => t.toLowerCase() === tag.toLowerCase())))
          .filter((p) => includes(`${p.name}\n${p.description}`, query))
          .sort((a, b) => a.order - b.order)
          .map(projectOut),
      };
    }),
  tool("create_project", "Create a project", "Add a project to Project status. status defaults to the first status (In progress).",
    z.object({
      name: z.string().min(1).max(200), description: z.string().max(20_000).default(""),
      status: z.string().optional().describe("Status id or name"), tags: z.array(z.string().min(1).max(40)).default([]),
      repoUrl: z.string().max(2048).optional(), links: linksField.optional(), widgetId: z.string().optional(),
    }), WRITE,
    async (a, { store }) => {
      checkWidget(store, "projects", a.widgetId);
      const status = resolveStatus(store, a.status) ?? statusesOf(store)[0].id;
      const t = now();
      const p: Project = {
        id: nanoid(12), ...owner("projects", a.widgetId), name: a.name, description: a.description, status, tags: a.tags,
        ...(a.repoUrl ? { repoUrl: httpUrl(a.repoUrl, "repoUrl") } : {}), ...(a.links ? { links: cleanLinks(a.links) } : {}),
        order: store.get("projects").projects.filter((x) => x.status === status).length, createdAt: t, updatedAt: t,
      };
      await store.update("projects", (d) => { d.projects.push(p); });
      return { project: projectOut(p) };
    }),
  tool("update_project", "Update a project", "Change a project's fields. tags and links given replace the old lists; repoUrl \"\" removes it.",
    z.object({
      id, name: z.string().min(1).max(200).optional(), description: z.string().max(20_000).optional(),
      status: z.string().optional().describe("Status id or name"), tags: z.array(z.string().min(1).max(40)).optional(),
      repoUrl: z.string().max(2048).optional(), links: linksField.optional(),
    }), EDIT,
    async ({ id: pid, ...a }, { store }) => {
      if (!store.get("projects").projects.some((p) => p.id === pid)) notFound("project", pid);
      const status = resolveStatus(store, a.status);
      const repo = a.repoUrl === undefined ? undefined : a.repoUrl.trim() ? httpUrl(a.repoUrl, "repoUrl") : "";
      const links = a.links ? cleanLinks(a.links) : undefined;
      const doc = await store.update("projects", (d) => {
        const p = d.projects.find((x) => x.id === pid)!;
        if (a.name !== undefined) p.name = a.name;
        if (a.description !== undefined) p.description = a.description;
        if (status !== undefined && status !== p.status) { p.order = d.projects.filter((x) => x.status === status).length; p.status = status; }
        if (a.tags !== undefined) p.tags = a.tags;
        if (repo !== undefined) { if (repo) p.repoUrl = repo; else delete p.repoUrl; }
        if (links !== undefined) p.links = links;
        p.updatedAt = now();
      });
      return { project: projectOut(doc.projects.find((p) => p.id === pid)!) };
    }),
  tool("delete_project", "Delete a project", "Delete a project for good.", z.object({ id }), DELETE,
    async ({ id: pid }, { store }) => {
      if (!store.get("projects").projects.some((p) => p.id === pid)) notFound("project", pid);
      await store.update("projects", (d) => { d.projects = d.projects.filter((p) => p.id !== pid); });
      return { deleted: pid };
    }),
];

export const tools: Tool[] = [...noteTools, ...notebookTools, ...journalTools, ...taskTools, ...quickLinkTools, ...projectTools];
export const toolsByName = new Map(tools.map((t) => [t.name, t]));

export function isValidationError(e: unknown): e is ValidationError { return e instanceof ValidationError; }
