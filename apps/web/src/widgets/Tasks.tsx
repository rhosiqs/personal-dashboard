import { useEffect, useMemo, useState, type DragEvent } from "react";
import {
  defaultMatrix, placeTask, priorityForQuadrant, priorityNames, quadrantIds, quadrantNames, unmetRequirements,
  type Placement, type Priority, type QuadrantId, type TTProject, type TTTask,
  isInboxId,
} from "@pd/shared";
import { AlertCircle, Flag, ListChecks, ListFilter, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { HeaderActions } from "../canvas/WidgetFrame";
import { store, useDoc } from "../lib/store";
import { useNow } from "../lib/useNow";
import { createTask, deleteTask, loadTasks, setCompleted, setIncludeCompleted, updateTask, useTasks } from "../lib/tasks";
import { addDaysToKey, dateKeyInZone, fmtTime, partsInZone, wallTimeToDate } from "../lib/time";
import { Confirm, Dialog, EmptyState, Popover, Segmented, Switch } from "../ui/ui";
import { Markdown } from "../lib/markdown";
import { cx } from "../lib/util";

type View = "matrix" | "due" | "priority";
export const quadrantRole: Record<QuadrantId, "red" | "blue" | "amber" | "grey"> = {
  urgent_important: "red", not_urgent_important: "blue", urgent_not_important: "amber", not_urgent_not_important: "grey",
};
export const priorityRole: Record<Priority, "red" | "amber" | "blue" | "grey"> = { 5: "red", 3: "amber", 1: "blue", 0: "grey" };

/** Remembers (on the server, in settings) which Inbox tasks were dragged into Unsorted; ids of tasks gone are dropped. */
function setUnsortedPin(id: string, pinned: boolean, tasks: TTTask[]) {
  const cur = store.get("settings").tasks.unsortedIds ?? [];
  if (cur.includes(id) === pinned) return;
  const live = new Set(tasks.map((t) => t.id));
  store.update("settings", (s) => {
    const next = (s.tasks.unsortedIds ?? []).filter((x) => x !== id && live.has(x));
    if (pinned) next.push(id);
    s.tasks.unsortedIds = next;
  });
}

function useMatrixCtx() {
  const settings = useDoc("settings");
  const now = useNow(60_000);
  const { inboxId } = useTasks();
  const ids = settings.tasks.unsortedIds;
  const unsortedIds = useMemo(() => new Set(ids ?? []), [ids]);
  return {
    rules: settings.tasks.matrix,
    ctx: { now: new Date(now), timezone: settings.timezone, inboxId, inboxWithPriorityJoinsMatrix: settings.tasks.inboxWithPriorityJoinsMatrix, unsortedIds },
    tz: settings.timezone, hour12: settings.clock.hour12, now,
  };
}

export function Tasks() {
  const { widget, setConfig, width, fullscreen } = useWidget();
  const settings = useDoc("settings");
  const st = useTasks();
  const view = cfg<View | null>(widget, "view", null) ?? settings.tasks.defaultView;
  const listFilter = cfg<string[]>(widget, "listFilter", []);
  const showCompleted = cfg<boolean>(widget, "showCompletedToday", false);
  useEffect(() => { setIncludeCompleted(showCompleted); }, [showCompleted]);
  const [form, setForm] = useState<{ task?: TTTask; priority?: Priority } | null>(null);
  const [detail, setDetail] = useState<TTTask | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const now = useNow(60_000);

  const tasks = st.tasks.filter((t) => (listFilter.length === 0 || listFilter.includes(t.projectId)) && (showCompleted || t.status === "open"));

  const notConnected = st.loaded && st.tasks.length === 0 && st.status !== null && st.status >= 400 && st.status < 500;
  if (notConnected || (st.loaded && st.status === 401)) {
    const reconnect = st.error === "Reconnect TickTick";
    return <EmptyState icon={<ListChecks size={24} />} title={reconnect ? "Reconnect TickTick" : "TickTick is not connected"}
      help={reconnect ? "The TickTick token expired or was revoked." : "Connect your TickTick account in Settings."}
      action={<a className="btn" href="/settings?section=ticktick">Open Settings</a>} />;
  }
  if (!st.loaded) {
    return <div className="w-pad" aria-busy="true" style={{ display: "grid", gap: 8 }}>{[80, 60, 70].map((w, i) => <div key={i} className="skel" style={{ width: `${w}%` }} />)}</div>;
  }

  const refresh = async () => { setBusy(true); try { await loadTasks(true); } finally { setBusy(false); } };
  const synced = st.syncedAt ? Math.max(0, Math.round((now - new Date(st.syncedAt).getTime()) / 60000)) : null;
  const wide = width >= 480 || fullscreen;

  return (
    <>
      <HeaderActions>
        {wide && synced !== null && <span className="caption mono" style={{ marginRight: 4 }}>TickTick · synced {synced === 0 ? "just now" : `${synced} min ago`}</span>}
        <button className="icon-btn sm" aria-label="Refresh tasks" title="Refresh" onClick={refresh} disabled={busy}><RefreshCw size={16} className={busy ? "spin" : undefined} /></button>
      </HeaderActions>
      {/* One row: view, list filter (with "Show completed today" inside) and New task, which never wraps below. */}
      <div className="row w-pad" style={{ paddingBottom: 8, flexWrap: "nowrap", minWidth: 0 }}>
        <Segmented label="Task view" value={view} onChange={(v) => setConfig({ view: v })}
          options={[{ value: "matrix", label: "Matrix" }, { value: "due", label: width < 420 ? "Due" : "By due date" }, { value: "priority", label: width < 420 ? "Priority" : "By priority" }]} />
        <span style={{ position: "relative" }}>
          <button className="btn small" aria-expanded={filterOpen} onClick={() => setFilterOpen((o) => !o)}>
            <ListFilter size={14} />{width < 360 ? null : listFilter.length === 0 ? (showCompleted ? "All lists +done" : "All lists") : `${listFilter.length} list${listFilter.length > 1 ? "s" : ""}${showCompleted ? " +done" : ""}`}
          </button>
          {filterOpen && (
            <Popover float onClose={() => setFilterOpen(false)} style={{ top: 32, left: 0, width: 220 }} label="Filter lists">
              <div className="menu">
                <button onClick={() => setConfig({ listFilter: [] })}><input type="checkbox" readOnly checked={listFilter.length === 0} tabIndex={-1} />All lists</button>
                {st.projects.map((p) => (
                  <button key={p.id} onClick={() => setConfig({ listFilter: listFilter.includes(p.id) ? listFilter.filter((x) => x !== p.id) : [...listFilter, p.id] })}>
                    <input type="checkbox" readOnly checked={listFilter.includes(p.id)} tabIndex={-1} /><span className="ellipsis">{p.name}</span>
                  </button>
                ))}
                <div className="menu-sep" role="separator" />
                <button onClick={() => setConfig({ showCompletedToday: !showCompleted })}><input type="checkbox" readOnly checked={showCompleted} tabIndex={-1} />Show completed today</button>
              </div>
            </Popover>
          )}
        </span>
        <span className="grow" />
        <button className="btn small primary" style={{ flex: "none" }} onClick={() => setForm({})} aria-label="New task" title="New task"><Plus size={14} />{width >= 300 && "New task"}</button>
      </div>
      {st.error && (
        <div className="banner error" role="alert" style={{ margin: "0 12px 8px" }}><AlertCircle size={16} /><span className="grow">Sync failed: {st.error}</span><button className="linkish" onClick={refresh}>Retry</button></div>
      )}
      {view === "matrix" ? <Matrix tasks={tasks} onOpen={setDetail} onNew={(priority) => setForm({ priority })} inboxId={st.inboxId} /> : <GroupedList tasks={tasks} by={view} onOpen={setDetail} />}
      {form && <TaskForm task={form.task} priority={form.priority} projects={st.projects} inboxId={st.inboxId} onClose={() => setForm(null)} />}
      {detail && <TaskDetail task={st.tasks.find((t) => t.id === detail.id) ?? detail} projects={st.projects} onClose={() => setDetail(null)} onEdit={(t) => { setDetail(null); setForm({ task: t }); }} />}
    </>
  );
}

function Matrix({ tasks, onOpen, onNew, inboxId }: { tasks: TTTask[]; onOpen: (t: TTTask) => void; onNew: (priority: Priority) => void; inboxId: string | null }) {
  const { width, fullscreen } = useWidget();
  const { rules, ctx } = useMatrixCtx();
  const [over, setOver] = useState<Placement | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [tab, setTab] = useState<Placement>("urgent_important");
  const placed = useMemo(() => {
    const m: Record<Placement, TTTask[]> = { urgent_important: [], not_urgent_important: [], urgent_not_important: [], not_urgent_not_important: [], unsorted: [] };
    for (const t of tasks) m[placeTask(t, rules, ctx)].push(t);
    return m;
  }, [tasks, rules, ctx]);
  const dragTask = tasks.find((t) => t.id === dragId);

  const drop = (q: QuadrantId) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const t = tasks.find((x) => x.id === e.dataTransfer.getData("text/task-id"));
    const p = priorityForQuadrant(q, rules);
    if (!t || p === null) return;
    const missing = unmetRequirements(q, t, rules, ctx);
    if (t.priority !== p) void updateTask(t, { priority: p });
    setUnsortedPin(t.id, false, tasks);
    if (missing.length) store_hint(q, missing);
  };

  const panel = (q: QuadrantId) => {
    const role = quadrantRole[q];
    const p = priorityForQuadrant(q, rules);
    const missing = dragTask ? unmetRequirements(q, dragTask, rules, ctx) : [];
    return (
      <section key={q} className={cx("quad", over === q && `drop-${role}`)} aria-label={quadrantNames[q]}
        onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver(q); } }} onDragLeave={() => setOver((o) => (o === q ? null : o))} onDrop={drop(q)}>
        <div className={`quad-head fill-${role}`}>
          <span className={`swatch bg-${role}`} aria-hidden /><span className="ellipsis grow">{quadrantNames[q]}</span>
          <span className="mono caption">{placed[q].length}</span>
          {p !== null && <button className="icon-btn sm" aria-label={`New task in ${quadrantNames[q]}`} title="New task here" onClick={() => onNew(p)}><Plus size={14} /></button>}
        </div>
        <div className="quad-body">
          {placed[q].map((t) => <TaskCard key={t.id} task={t} onOpen={onOpen} onDragStart={setDragId} onDragEnd={() => { setDragId(null); setOver(null); }} />)}
          {over === q && dragTask && p !== null && (
            <div className="drop-slot">
              Drop to set priority to {priorityNames[p]}
              {missing.length > 0 && <div className="row" style={{ gap: 4, marginTop: 4 }}><AlertCircle size={12} className="c-amber" />This quadrant's rule also needs {missing.join(" and ")}. TickTick may place it elsewhere.</div>}
            </div>
          )}
          {placed[q].length === 0 && over !== q && <div className="caption" style={{ padding: "4px 2px" }}>No tasks</div>}
        </div>
      </section>
    );
  };

  // Unsorted (round 10): a task dropped here moves to the TickTick Inbox and keeps its priority
  // (flag); it is remembered on the server so it stays under Unsorted until dragged into a quadrant.
  const dropUnsorted = (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const t = tasks.find((x) => x.id === e.dataTransfer.getData("text/task-id"));
    if (!t) return;
    if (!isInboxId(t.projectId, inboxId)) void updateTask(t, { projectId: inboxId ?? "inbox" });
    setUnsortedPin(t.id, true, tasks);
  };
  const unsorted = (
    <section className={cx("quad unsorted", over === "unsorted" && "drop-grey")} aria-label="Unsorted"
      onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver("unsorted"); } }} onDragLeave={() => setOver((o) => (o === "unsorted" ? null : o))} onDrop={dropUnsorted}>
      <div className="quad-head"><span className="swatch dashed" aria-hidden /><span className="grow">Unsorted</span><span className="mono caption">{placed.unsorted.length}</span>
        <button className="icon-btn sm" aria-label="New task in Unsorted" title="New task here" onClick={() => onNew(0)}><Plus size={14} /></button></div>
      <div className="quad-body">
        {placed.unsorted.map((t) => <TaskCard key={t.id} task={t} onOpen={onOpen} onDragStart={setDragId} onDragEnd={() => { setDragId(null); setOver(null); }} />)}
        {over === "unsorted" && dragTask && <div className="drop-slot">Drop to move it to the Inbox (its priority stays)</div>}
        {placed.unsorted.length === 0 && over !== "unsorted" && <div className="caption" style={{ padding: "4px 2px" }}>Inbox is sorted</div>}
      </div>
    </section>
  );

  if (width < 420 && !fullscreen) {
    const all: Placement[] = [...quadrantIds, "unsorted"];
    // P1 to P4 in each quadrant's own colour (2026-12-17); Inbox stays neutral.
    const short: Record<Placement, string> = { urgent_important: "P1", not_urgent_important: "P2", urgent_not_important: "P3", not_urgent_not_important: "P4", unsorted: "Inbox" };
    return (
      <div className="scroll grow w-pad">
        <div className="seg" role="tablist" aria-label="Quadrant" style={{ marginBottom: 8, display: "flex" }}>
          {all.map((q) => (
            <button key={q} role="tab" aria-selected={tab === q} aria-pressed={tab === q} title={q === "unsorted" ? "Unsorted" : quadrantNames[q]} onClick={() => setTab(q)}
              className={q === "unsorted" ? undefined : `qtab qtab-${quadrantRole[q]}`} style={{ flex: 1 }}>{short[q]} {placed[q].length}</button>
          ))}
        </div>
        {tab === "unsorted" ? unsorted : panel(tab)}
      </div>
    );
  }
  return (
    <div className="scroll grow w-pad">
      {/* Unsorted sits above the four quadrants (not beside them), full width. */}
      <div className="matrix">
        {unsorted}
        <div className="matrix-2x2">{quadrantIds.map(panel)}</div>
      </div>
    </div>
  );
}

function store_hint(q: QuadrantId, missing: string[]) {
  store.showToast({ text: `${quadrantNames[q]} also needs ${missing.join(" and ")}. TickTick may place the task elsewhere.`, ttl: 6000 });
}

function dueInfo(t: TTTask, tz: string, hour12: boolean, now: number) {
  if (!t.dueDate) return null;
  const d = new Date(t.dueDate);
  const today = dateKeyInZone(new Date(now), tz);
  const key = dateKeyInZone(d, tz);
  const overdue = t.status === "open" && (key < today || (!t.isAllDay && d.getTime() < now));
  const dayText = key === today ? "Today" : key === addDaysToKey(today, 1) ? "Tomorrow" : key === addDaysToKey(today, -1) ? "Yesterday"
    : new Intl.DateTimeFormat("en-US", { timeZone: tz, day: "numeric", month: "short" }).format(d);
  const text = t.isAllDay ? dayText : `${dayText} ${fmtTime(d, tz, hour12)}`;
  return { key, overdue, text };
}

function TaskCard({ task, onOpen, onDragStart, onDragEnd }: { task: TTTask; onOpen: (t: TTTask) => void; onDragStart?: (id: string) => void; onDragEnd?: () => void }) {
  const { tz, hour12, now } = useMatrixCtx();
  const { projects } = useTasks();
  const due = dueInfo(task, tz, hour12, now);
  const list = projects.find((p) => p.id === task.projectId)?.name;
  const role = priorityRole[task.priority];
  const done = task.status === "completed";
  return (
    <div className={cx("task-card", done && "done")} draggable={!done && !task.id.startsWith("tmp-")}
      onDragStart={(e) => { e.dataTransfer.setData("text/task-id", task.id); e.dataTransfer.effectAllowed = "move"; onDragStart?.(task.id); }}
      onDragEnd={onDragEnd}>
      <input type="checkbox" checked={done} aria-label={`${done ? "Reopen" : "Complete"} ${task.title}`} onChange={(e) => void setCompleted(task, e.target.checked)} />
      <button className="task-main" onClick={() => onOpen(task)}>
        <span className="task-title">{task.title || "(No title)"}</span>
        <span className="task-meta">
          <span className={`row c-${role}`} style={{ gap: 3 }}><Flag size={11} aria-hidden />{priorityNames[task.priority]}</span>
          {due && <span className={due.overdue ? "c-red" : undefined} style={due.overdue ? { fontWeight: 600 } : undefined}>{due.overdue ? "Overdue · " : ""}{due.text}</span>}
          {list && <span className="ellipsis">{list}</span>}
        </span>
      </button>
    </div>
  );
}

function GroupedList({ tasks, by, onOpen }: { tasks: TTTask[]; by: "due" | "priority"; onOpen: (t: TTTask) => void }) {
  const { tz, hour12, now } = useMatrixCtx();
  const today = dateKeyInZone(new Date(now), tz);
  type G = { name: string; role?: string; list: TTTask[] };
  let groups: G[];
  if (by === "priority") {
    groups = ([5, 3, 1, 0] as Priority[]).map((p) => ({ name: priorityNames[p], role: priorityRole[p], list: tasks.filter((t) => t.priority === p) }));
  } else {
    const g: Record<string, G> = {
      overdue: { name: "Overdue", role: "red", list: [] }, today: { name: "Today", list: [] }, tomorrow: { name: "Tomorrow", list: [] },
      week: { name: "Next 7 days", list: [] }, later: { name: "Later", list: [] }, none: { name: "No date", list: [] },
    };
    for (const t of tasks) {
      const d = dueInfo(t, tz, hour12, now);
      if (!d) g.none.list.push(t);
      else if (d.overdue) g.overdue.list.push(t);
      else if (d.key === today) g.today.list.push(t);
      else if (d.key === addDaysToKey(today, 1)) g.tomorrow.list.push(t);
      else if (d.key <= addDaysToKey(today, 7)) g.week.list.push(t);
      else g.later.list.push(t);
    }
    for (const x of Object.values(g)) x.list.sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
    groups = Object.values(g);
  }
  groups = groups.filter((g) => g.list.length);
  if (!groups.length) return <EmptyState title="No open tasks" help="Everything is done, or the list filter hides it." />;
  return (
    <div className="scroll grow w-pad" style={{ display: "grid", gap: 10, alignContent: "start" }}>
      {groups.map((g) => (
        <section key={g.name}>
          <div className="row" style={{ marginBottom: 4 }}><span className={cx("label", g.role && `c-${g.role}`)}>{g.name}</span><span className="mono caption">{g.list.length}</span></div>
          <div style={{ display: "grid", gap: 6 }}>{g.list.map((t) => <TaskCard key={t.id} task={t} onOpen={onOpen} />)}</div>
        </section>
      ))}
    </div>
  );
}

function TaskDetail({ task, projects, onClose, onEdit }: { task: TTTask; projects: TTProject[]; onClose: () => void; onEdit: (t: TTTask) => void }) {
  const { tz, hour12, now } = useMatrixCtx();
  const [confirm, setConfirm] = useState(false);
  const due = dueInfo(task, tz, hour12, now);
  const done = task.status === "completed";
  if (confirm) {
    return <Confirm title="Delete this task?" text={<>“{task.title}” will be deleted in TickTick too. This cannot be undone from the dashboard.</>}
      confirmLabel="Delete" onCancel={() => setConfirm(false)} onConfirm={() => { void deleteTask(task); onClose(); }} />;
  }
  return (
    <Dialog title="Task" onClose={onClose} footer={<button className="btn" onClick={onClose} data-autofocus>Close</button>}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <input type="checkbox" style={{ marginTop: 3 }} checked={done} aria-label={`${done ? "Reopen" : "Complete"} ${task.title}`} onChange={(e) => void setCompleted(task, e.target.checked)} />
        <div className="grow" style={{ font: "600 15px/20px var(--font-sans)", textDecoration: done ? "line-through" : undefined }}>{task.title}</div>
        <button className="icon-btn sm" aria-label="Edit task" onClick={() => onEdit(task)}><Pencil size={16} /></button>
        <button className="icon-btn sm" aria-label="Delete task" onClick={() => setConfirm(true)}><Trash2 size={16} /></button>
      </div>
      <div className="row caption" style={{ fontSize: 12, flexWrap: "wrap" }}>
        <span className={`row c-${priorityRole[task.priority]}`} style={{ gap: 3 }}><Flag size={12} />{priorityNames[task.priority]}</span>·
        <span className={due?.overdue ? "c-red" : undefined}>{due ? `${due.overdue ? "Overdue · " : ""}${due.text}` : "No due date"}</span>·
        <span>{projects.find((p) => p.id === task.projectId)?.name ?? "List"}</span>
        {task.tags.length > 0 && <>·<span>{task.tags.map((t) => `#${t}`).join(" ")}</span></>}
      </div>
      {task.content ? <Markdown text={task.content} /> : <div className="caption">No notes.</div>}
      {task.items.length > 0 && (
        <div>
          <div className="label" style={{ marginBottom: 4 }}>Checklist · read-only in v1</div>
          {task.items.map((i) => <label key={i.id} className="row" style={{ fontSize: 13 }}><input type="checkbox" checked={i.done} disabled readOnly />{i.title}</label>)}
        </div>
      )}
    </Dialog>
  );
}

function TaskForm({ task, priority: presetPriority, projects, inboxId, onClose }: { task?: TTTask; priority?: Priority; projects: TTProject[]; inboxId: string | null; onClose: () => void }) {
  const { rules, ctx, tz } = useMatrixCtx();
  const init = (() => {
    if (!task?.dueDate) return { date: "", time: "" };
    const p = partsInZone(new Date(task.dueDate), tz);
    const pd = (n: number) => String(n).padStart(2, "0");
    return { date: `${p.year}-${pd(p.month)}-${pd(p.day)}`, time: task.isAllDay ? "" : `${pd(p.hour)}:${pd(p.minute)}` };
  })();
  const [title, setTitle] = useState(task?.title ?? "");
  const [content, setContent] = useState(task?.content ?? "");
  const [date, setDate] = useState(init.date);
  const [time, setTime] = useState(init.time);
  const [allDay, setAllDay] = useState(task ? task.isAllDay || !init.time : true);
  const [priority, setPriority] = useState<Priority>(task?.priority ?? presetPriority ?? 0);
  const [projectId, setProjectId] = useState(task?.projectId ?? inboxId ?? projects[0]?.id ?? "inbox");

  const dueIso = (() => {
    if (!date) return null;
    const [y, m, d] = date.split("-").map(Number);
    const [hh, mm] = !allDay && time ? time.split(":").map(Number) : [0, 0];
    return wallTimeToDate(y, m, d, hh, mm, 0, tz).toISOString();
  })();
  const preview: TTTask = { id: "preview", projectId, title, content, priority, status: "open", dueDate: dueIso ?? undefined, isAllDay: allDay, tags: task?.tags ?? [], items: [] };
  const where = placeTask(preview, rules, ctx);
  const changed = (rules.some((r, i) => JSON.stringify(r) !== JSON.stringify(defaultRuleAt(i)))) ? "with your Matrix rules" : "with the default Matrix rules";

  const save = () => {
    if (!title.trim()) return;
    const input = { title: title.trim(), content, priority, dueDate: dueIso, isAllDay: allDay, projectId };
    if (task) {
      const patch: typeof input | Record<string, unknown> = {};
      if (input.title !== task.title) patch.title = input.title;
      if (input.content !== task.content) patch.content = input.content;
      if (input.priority !== task.priority) patch.priority = input.priority;
      if ((task.dueDate ?? null) !== dueIso || task.isAllDay !== allDay) { patch.dueDate = dueIso; patch.isAllDay = allDay; }
      if (projectId !== task.projectId) patch.projectId = projectId;
      if (Object.keys(patch).length) void updateTask(task, patch);
    } else void createTask(input);
    onClose();
  };

  return (
    <Dialog title={task ? "Edit task" : "New task"} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" onClick={save} disabled={!title.trim()}>{task ? "Save" : "Create task"}</button>
    </>}>
      <label className="field"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} data-autofocus maxLength={500}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); if (title.trim()) save(); } }} /></label>
      <label className="field"><span>Notes (Markdown)</span><textarea className="textarea" rows={4} value={content} onChange={(e) => setContent(e.target.value)} /></label>
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <label className="field" style={{ flex: "1 1 140px" }}><span>Due date</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field" style={{ flex: "1 1 100px" }}><span>Time</span><input className="input" type="time" value={time} disabled={allDay || !date} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="row" style={{ height: 36, fontSize: 13 }}><Switch checked={allDay} onChange={setAllDay} label="All day" />All day</label>
      </div>
      <div className="field">
        <span>Priority</span>
        <div className="seg" role="group" aria-label="Priority">
          {([0, 1, 3, 5] as Priority[]).map((p) => (
            <button key={p} type="button" aria-pressed={priority === p} onClick={() => setPriority(p)}>
              <Flag size={12} className={priority === p ? undefined : `c-${priorityRole[p]}`} style={{ verticalAlign: -1, marginRight: 4 }} />{priorityNames[p]}
            </button>
          ))}
        </div>
        <span className="caption">{where === "unsorted" ? `Goes to Unsorted ${changed}.` : `Goes to ${quadrantNames[where]} ${changed}.`}</span>
      </div>
      <label className="field"><span>List</span>
        <select className="select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
    </Dialog>
  );
}

function defaultRuleAt(i: number) { return defaultMatrix[i]; }
