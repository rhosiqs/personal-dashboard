import crypto from "node:crypto";
import { dateKeyInZone, wallTimeToDate, type Priority, type TTProject, type TTTask, type TTTaskInput } from "@pd/shared";
import type { Store } from "../store/store.js";
import type { Config } from "../config.js";

/**
 * TickTick Open API client (official API only).
 * Docs: https://developer.ticktick.com/docs#/openapi
 */
export const TT_DEFAULT = { auth: "https://ticktick.com", api: "https://api.ticktick.com/open/v1" };

type TaskResult = { at: number; tasks: TTTask[]; projects: TTProject[]; inboxId: string | null };

export class TickTickError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

type RawTask = {
  id: string; projectId: string; title?: string; content?: string; desc?: string; priority?: number; status?: number;
  dueDate?: string; startDate?: string; isAllDay?: boolean; timeZone?: string; tags?: string[]; completedTime?: string;
  sortOrder?: number; items?: { id: string; title?: string; status?: number }[];
};
type RawProject = { id: string; name: string; color?: string; closed?: boolean; kind?: string };

/** TickTick returns "2019-11-13T03:00:00+0000"; make it ISO 8601 that Date parses everywhere. */
export function ttDateToIso(s?: string): string | undefined {
  if (!s) return undefined;
  const m = s.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?([+-]\d{2})(\d{2})$/);
  const d = new Date(m ? `${m[1]}${m[2]}:${m[3]}` : s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** ISO -> "yyyy-MM-dd'T'HH:mm:ssZ" in UTC (+0000). */
export function isoToTtDate(iso: string): string {
  const d = new Date(iso);
  return d.toISOString().replace(/\.\d{3}Z$/, "+0000");
}

const PRIORITIES = new Set([0, 1, 3, 5]);

export function normaliseTask(t: RawTask): TTTask {
  return {
    id: t.id,
    projectId: t.projectId,
    title: t.title ?? "",
    content: t.content ?? t.desc ?? "",
    priority: (PRIORITIES.has(t.priority ?? 0) ? t.priority ?? 0 : 0) as Priority,
    status: t.status === 2 ? "completed" : "open",
    dueDate: ttDateToIso(t.dueDate),
    startDate: ttDateToIso(t.startDate),
    isAllDay: !!t.isAllDay,
    timeZone: t.timeZone,
    tags: t.tags ?? [],
    completedTime: ttDateToIso(t.completedTime),
    items: (t.items ?? []).map((i) => ({ id: i.id, title: i.title ?? "", done: i.status === 1 || i.status === 2 })),
    sortOrder: t.sortOrder,
  };
}

export class TickTickClient {
  private chain: Promise<unknown> = Promise.resolve();
  /** Results per kind ("open", or "done:<tz>" with today's completed tasks), kept 30 s. */
  private taskCache = new Map<string, TaskResult>();
  /** A fetch already running: every caller shares it instead of queueing another full fetch. */
  private taskInflight = new Map<string, Promise<TaskResult>>();
  private backoffUntil = 0;
  private pendingStates = new Map<string, number>();
  needsReconnect = false;
  lastSync: string | null = null;

  constructor(private store: Store, private cfg: Config, private fetchImpl: typeof fetch = fetch) {}

  get base() { return this.cfg.ticktickBase ?? TT_DEFAULT; }

  credentials() {
    const s = this.store.getSecrets().ticktickApp;
    if (s?.clientId && s.clientSecret) return { ...s, source: "secrets" as const };
    if (this.cfg.ticktickEnv) return { ...this.cfg.ticktickEnv, source: "env" as const };
    return null;
  }

  invalidate() { this.taskCache.clear(); }

  // ---- OAuth ---------------------------------------------------------------
  authorizeUrl(): string {
    const c = this.credentials();
    if (!c) throw new TickTickError(400, "TickTick app credentials are not set");
    const state = crypto.randomBytes(16).toString("hex");
    this.pendingStates.set(state, Date.now() + 10 * 60_000);
    const u = new URL("/oauth/authorize", this.base.auth);
    u.searchParams.set("client_id", c.clientId);
    u.searchParams.set("scope", "tasks:read tasks:write");
    u.searchParams.set("state", state);
    u.searchParams.set("redirect_uri", c.redirectUri);
    u.searchParams.set("response_type", "code");
    return u.toString();
  }

  checkState(state: string | undefined) {
    if (!state) return false;
    const exp = this.pendingStates.get(state);
    this.pendingStates.delete(state);
    for (const [k, v] of this.pendingStates) if (v < Date.now()) this.pendingStates.delete(k);
    return !!exp && exp > Date.now();
  }

  async exchangeCode(code: string) {
    const c = this.credentials();
    if (!c) throw new TickTickError(400, "TickTick app credentials are not set");
    const body = new URLSearchParams({
      code, grant_type: "authorization_code", scope: "tasks:read tasks:write", redirect_uri: c.redirectUri,
    });
    const res = await this.fetchImpl(new URL("/oauth/token", this.base.auth), {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`,
      },
      body,
    });
    if (!res.ok) throw new TickTickError(res.status, `Token exchange failed (${res.status})`);
    const j = (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
    if (!j.access_token) throw new TickTickError(502, "Token exchange returned no access token");
    await this.store.updateSecrets((s) => {
      s.ticktick = {
        accessToken: j.access_token,
        refreshToken: j.refresh_token,
        expiresAt: j.expires_in ? new Date(Date.now() + j.expires_in * 1000).toISOString() : undefined,
        scope: j.scope ?? "tasks:read tasks:write",
      };
    });
    this.needsReconnect = false;
    this.invalidate();
  }

  private async refresh(): Promise<boolean> {
    const tok = this.store.getSecrets().ticktick;
    const c = this.credentials();
    if (!tok?.refreshToken || !c) return false;
    const res = await this.fetchImpl(new URL("/oauth/token", this.base.auth), {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tok.refreshToken }),
    });
    if (!res.ok) return false;
    const j = (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
    if (!j.access_token) return false;
    await this.store.updateSecrets((s) => {
      s.ticktick = {
        accessToken: j.access_token,
        refreshToken: j.refresh_token ?? tok.refreshToken,
        expiresAt: j.expires_in ? new Date(Date.now() + j.expires_in * 1000).toISOString() : undefined,
        scope: j.scope ?? tok.scope,
      };
    });
    return true;
  }

  async disconnect() {
    await this.store.updateSecrets((s) => { delete s.ticktick; });
    this.invalidate();
    this.needsReconnect = false;
  }

  // ---- API calls (serialised) ----------------------------------------------
  private call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const run = async (): Promise<T> => {
      for (let attempt = 0; attempt < 4; attempt++) {
        const wait = this.backoffUntil - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait, 30_000)));
        const tok = this.store.getSecrets().ticktick;
        if (!tok) throw new TickTickError(401, "TickTick is not connected");
        const res = await this.fetchImpl(`${this.base.api}${path}`, {
          method,
          headers: { authorization: `Bearer ${tok.accessToken}`, ...(body ? { "content-type": "application/json" } : {}) },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(20_000),
        });
        if (res.status === 429) {
          const ra = Number(res.headers.get("retry-after")) || 2 ** (attempt + 1);
          this.backoffUntil = Date.now() + ra * 1000;
          continue;
        }
        if (res.status === 401) {
          if (attempt === 0 && (await this.refresh())) continue;
          this.needsReconnect = true;
          throw new TickTickError(401, "Reconnect TickTick");
        }
        if (!res.ok) throw new TickTickError(res.status, `TickTick answered ${res.status}`);
        this.needsReconnect = false;
        const text = await res.text();
        return (text ? JSON.parse(text) : undefined) as T;
      }
      throw new TickTickError(429, "TickTick is rate limiting; try again shortly");
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  async projects(): Promise<{ projects: TTProject[]; inboxId: string | null; inboxTasks?: RawTask[] }> {
    const raw = await this.call<RawProject[]>("GET", "/project");
    const inbox = await this.call<{ project?: RawProject; tasks?: RawTask[] }>("GET", "/project/inbox/data").catch(() => null);
    const inboxId = inbox?.project?.id ?? inbox?.tasks?.[0]?.projectId ?? "inbox";
    const projects: TTProject[] = [
      { id: inboxId, name: "Inbox", isInbox: true },
      ...raw.filter((p) => p.kind !== "NOTE").map((p) => ({ id: p.id, name: p.name, color: p.color, isInbox: false, closed: p.closed })),
    ];
    return { projects, inboxId, inboxTasks: inbox ? inbox.tasks ?? [] : undefined };
  }

  /** Open tasks from all lists and Inbox; cached 30 s. */
  async tasks(force = false, includeCompletedToday = false, timezone = "UTC"): Promise<TaskResult> {
    const key = includeCompletedToday ? `done:${timezone}` : "open";
    const cached = this.taskCache.get(key);
    if (!force && cached && Date.now() - cached.at < 30_000) return cached;
    // Many browser tabs (or one tab refocused many times) asking at once get the same single fetch.
    const running = this.taskInflight.get(key);
    if (running) return running;
    const p = this.fetchTasks(includeCompletedToday, timezone).then((r) => { this.taskCache.set(key, r); return r; });
    this.taskInflight.set(key, p);
    try { return await p; } finally { this.taskInflight.delete(key); }
  }

  private async fetchTasks(includeCompletedToday: boolean, timezone: string): Promise<TaskResult> {
    const { projects, inboxId, inboxTasks } = await this.projects();
    const tasks: TTTask[] = [];
    for (const p of projects.filter((x) => !x.closed)) {
      // Inbox was already fetched with the list of projects.
      if (p.isInbox && inboxTasks) { for (const t of inboxTasks) tasks.push(normaliseTask(t)); continue; }
      const path = p.isInbox ? "/project/inbox/data" : `/project/${encodeURIComponent(p.id)}/data`;
      const data = await this.call<{ tasks?: RawTask[] }>("GET", path).catch((e) => {
        if (e instanceof TickTickError && e.status === 401) throw e;
        return { tasks: [] };
      });
      for (const t of data.tasks ?? []) tasks.push(normaliseTask(t));
    }
    if (includeCompletedToday) {
      const { start, end } = todayRange(timezone);
      const done = await this.call<RawTask[]>("POST", "/task/completed", {
        projectIds: projects.map((p) => p.id), startDate: isoToTtDate(start), endDate: isoToTtDate(end),
      }).catch(() => [] as RawTask[]);
      for (const t of done ?? []) tasks.push(normaliseTask({ ...t, status: 2 }));
    }
    const result = { at: Date.now(), tasks, projects, inboxId };
    this.lastSync = new Date().toISOString();
    return result;
  }

  private toRaw(input: TTTaskInput, timezone: string) {
    const out: Record<string, unknown> = {};
    if (input.title !== undefined) out.title = input.title;
    if (input.content !== undefined) out.content = input.content;
    if (input.priority !== undefined) out.priority = input.priority;
    if (input.projectId !== undefined) out.projectId = input.projectId;
    if (input.dueDate !== undefined) {
      if (input.dueDate === null) { out.dueDate = null; out.startDate = null; }
      else {
        out.dueDate = isoToTtDate(input.dueDate);
        out.startDate = out.dueDate;
        out.isAllDay = !!input.isAllDay;
        out.timeZone = timezone;
      }
    } else if (input.isAllDay !== undefined) out.isAllDay = input.isAllDay;
    return out;
  }

  async createTask(input: TTTaskInput, timezone: string): Promise<TTTask> {
    if (!input.title?.trim()) throw new TickTickError(400, "Title is required");
    const body = this.toRaw(input, timezone);
    if (!input.projectId || input.projectId === "inbox") delete body.projectId;
    const t = await this.call<RawTask>("POST", "/task", body);
    this.invalidate();
    return normaliseTask(t);
  }

  async updateTask(projectId: string, taskId: string, input: TTTaskInput, timezone: string): Promise<TTTask> {
    const moving = input.projectId !== undefined && input.projectId !== projectId;
    const body = { ...this.toRaw({ ...input, projectId: undefined }, timezone), id: taskId, projectId };
    let t = normaliseTask(await this.call<RawTask>("POST", `/task/${encodeURIComponent(taskId)}`, body));
    if (moving) {
      // The Open API documents no move endpoint; try projectId on update, else re-create in the target list.
      const moved = await this.call<RawTask>("POST", `/task/${encodeURIComponent(taskId)}`, { id: taskId, projectId: input.projectId })
        .catch(() => null);
      if (moved && moved.projectId === input.projectId) t = normaliseTask(moved);
      else {
        const full = await this.call<RawTask>("GET", `/project/${encodeURIComponent(projectId)}/task/${encodeURIComponent(taskId)}`);
        const copy: Record<string, unknown> = { ...full, projectId: input.projectId };
        delete copy.id;
        const created = await this.call<RawTask>("POST", "/task", copy);
        await this.call("DELETE", `/project/${encodeURIComponent(projectId)}/task/${encodeURIComponent(taskId)}`);
        t = normaliseTask(created);
      }
    }
    this.invalidate();
    return t;
  }

  async complete(projectId: string, taskId: string) {
    await this.call("POST", `/project/${encodeURIComponent(projectId)}/task/${encodeURIComponent(taskId)}/complete`);
    this.invalidate();
  }

  async uncomplete(projectId: string, taskId: string) {
    await this.call("POST", `/task/${encodeURIComponent(taskId)}`, { id: taskId, projectId, status: 0 });
    this.invalidate();
  }

  async remove(projectId: string, taskId: string) {
    await this.call("DELETE", `/project/${encodeURIComponent(projectId)}/task/${encodeURIComponent(taskId)}`);
    this.invalidate();
  }
}

function todayRange(timezone: string) {
  const [y, m, d] = dateKeyInZone(new Date(), timezone).split("-").map(Number);
  const start = wallTimeToDate(y, m, d, 0, 0, 0, timezone);
  return { start: start.toISOString(), end: new Date(start.getTime() + 86_400_000).toISOString() };
}
