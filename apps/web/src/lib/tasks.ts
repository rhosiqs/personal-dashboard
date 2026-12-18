import { useEffect, useSyncExternalStore } from "react";
import type { TTProject, TTTask, TTTaskInput } from "@pd/shared";
import { api, ApiError } from "./api";
import { store } from "./store";

type State = {
  tasks: TTTask[];
  projects: TTProject[];
  inboxId: string | null;
  syncedAt: string | null;
  loading: boolean;
  loaded: boolean;
  error: string | null;
  status: number | null;
};

let state: State = { tasks: [], projects: [], inboxId: null, syncedAt: null, loading: false, loaded: false, error: null, status: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
let includeCompleted = false;
let users = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let seq = 0;
/** Number of local changes in flight; a poll result that started before one finished is ignored. */
let mutating = 0;

let inflight: Promise<void> | null = null;
/** One request at a time: a load asked for while one is running shares it (never piles up requests). */
export function loadTasks(force = false, quiet = false): Promise<void> {
  if (inflight) return inflight;
  inflight = loadOnce(force, quiet).finally(() => { inflight = null; });
  return inflight;
}

async function loadOnce(force: boolean, quiet: boolean) {
  const my = ++seq;
  // A background poll shows no spinner, so it re-renders nothing until something changed.
  if (!quiet) set({ loading: true });
  try {
    if (!state.loaded || state.status === 401) {
      // Ask first, so a dashboard without TickTick makes no failing request.
      const st = await api<{ connected: boolean; needsReconnect?: boolean }>("GET", "/api/ticktick/status");
      if (!st.connected) { if (my === seq) set({ loading: false, loaded: true, error: "TickTick is not connected", status: 401, tasks: [] }); return; }
    }
    const q = new URLSearchParams();
    if (includeCompleted) q.set("includeCompletedToday", "1");
    if (force) q.set("refresh", "1");
    const r = await api<{ tasks: TTTask[]; projects: TTProject[]; inboxId: string | null; syncedAt: string | null }>("GET", `/api/ticktick/tasks?${q}`);
    if (my !== seq || mutating > 0) { if (!quiet) set({ loading: false }); return; }
    const same = state.loaded && !state.error && state.inboxId === r.inboxId
      && JSON.stringify(state.tasks) === JSON.stringify(r.tasks) && JSON.stringify(state.projects) === JSON.stringify(r.projects);
    if (same) {
      // Nothing changed: keep the same objects, so the Tasks widget does not re-render.
      state = { ...state, syncedAt: r.syncedAt };
      if (state.loading) set({ loading: false });
      return;
    }
    set({ ...r, loading: false, loaded: true, error: null, status: null });
  } catch (e) {
    if (my !== seq) return;
    const err = e as ApiError;
    set({ loading: false, loaded: true, error: err.message, status: err.status });
  }
}

export function setIncludeCompleted(v: boolean) {
  if (includeCompleted === v) return;
  includeCompleted = v;
  void loadTasks();
}

// One focus listener for all Tasks widgets; it waits 60 s since the last successful sync (or start of the last try).
let lastTry = 0;
const onFocus = () => {
  const last = Math.max(lastTry, state.syncedAt ? new Date(state.syncedAt).getTime() : 0);
  if (Date.now() - last > 60_000) { lastTry = Date.now(); void loadTasks(); }
};

/** Subscribe; polls TickTick (through the server) every 2 minutes while any Tasks widget is mounted. */
export function useTasks() {
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
  useEffect(() => {
    users++;
    if (users === 1) {
      // Switching board tabs remounts the widget: reuse a result younger than 30 s.
      const age = Date.now() - (state.syncedAt ? new Date(state.syncedAt).getTime() : 0);
      if (!state.loaded || state.error || age > 30_000) void loadTasks();
      pollTimer = setInterval(() => { if (!document.hidden) void loadTasks(false, true); }, 120_000);
    }
    if (users === 1) window.addEventListener("focus", onFocus);
    return () => {
      users--;
      if (users === 0) window.removeEventListener("focus", onFocus);
      if (users === 0 && pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    };
  }, []);
  return state;
}

const path = (t: TTTask) => `/api/ticktick/tasks/${encodeURIComponent(t.projectId)}/${encodeURIComponent(t.id)}`;

/** Apply a change at once, call TickTick, roll back with an error toast (and Retry) if it fails. */
async function optimistic(apply: (tasks: TTTask[]) => TTTask[], call: () => Promise<TTTask | void>, failText: string, onOk?: (r: TTTask | void) => void) {
  const before = state.tasks;
  set({ tasks: apply(before) });
  mutating++;
  seq++; // drop any poll in flight
  try {
    const r = await store.track(call());
    onOk?.(r);
  } catch (e) {
    set({ tasks: before });
    store.showToast({
      kind: "error",
      text: `${failText}: ${(e as Error).message}`,
      action: { label: "Retry", run: () => void optimistic(apply, call, failText, onOk) },
      ttl: 8000,
    });
  } finally {
    mutating--;
  }
}

export function createTask(input: TTTaskInput) {
  const tmp: TTTask = {
    id: `tmp-${Date.now()}`, projectId: input.projectId ?? state.inboxId ?? "inbox", title: input.title ?? "", content: input.content ?? "",
    priority: input.priority ?? 0, status: "open", dueDate: input.dueDate ?? undefined, isAllDay: !!input.isAllDay, tags: [], items: [],
  };
  return optimistic(
    (ts) => [...ts, tmp],
    () => api<TTTask>("POST", "/api/ticktick/tasks", input),
    "Could not create the task",
    (r) => { if (r) set({ tasks: state.tasks.map((t) => (t.id === tmp.id ? r : t)) }); },
  );
}

export function updateTask(t: TTTask, input: TTTaskInput) {
  return optimistic(
    (ts) => ts.map((x) => (x.id === t.id ? {
      ...x, ...input, dueDate: input.dueDate === null ? undefined : input.dueDate ?? x.dueDate,
      isAllDay: input.isAllDay ?? x.isAllDay, projectId: input.projectId ?? x.projectId,
    } as TTTask : x)),
    () => api<TTTask>("PATCH", path(t), input),
    "TickTick rejected the change",
    (r) => { if (r) set({ tasks: state.tasks.map((x) => (x.id === t.id ? { ...r, items: r.items?.length ? r.items : x.items } : x)) }); },
  );
}

export function setCompleted(t: TTTask, done: boolean) {
  return optimistic(
    (ts) => ts.map((x) => (x.id === t.id ? { ...x, status: done ? "completed" : "open", completedTime: done ? new Date().toISOString() : undefined } : x)),
    () => api<void>("POST", `${path(t)}/${done ? "complete" : "uncomplete"}`),
    done ? "Could not complete the task" : "Could not reopen the task",
  );
}

export function deleteTask(t: TTTask) {
  return optimistic((ts) => ts.filter((x) => x.id !== t.id), () => api<void>("DELETE", path(t)), "Could not delete the task");
}
