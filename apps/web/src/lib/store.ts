import { useSyncExternalStore } from "react";
import type { DocMap, StateResponse } from "@pd/shared";
import { api, ApiError } from "./api";

export type SimpleDoc = "settings" | "layout" | "quicklinks" | "notes" | "projects" | "journal";
export type SaveStatus = { kind: "saved" | "saving" | "offline"; retryIn?: number; error?: string };
export type Toast = { id: number; text: string; kind?: "info" | "error"; action?: { label: string; run: () => void }; ttl?: number };

const DELAY: Record<SimpleDoc, number> = { settings: 300, layout: 500, quicklinks: 500, notes: 800, projects: 500, journal: 1000 };

type Listener = () => void;

class AppStore {
  docs = {} as DocMap;
  loaded = false;
  banners: string[] = [];
  infoBanner: string | null = null;
  status: SaveStatus = { kind: "saved" };
  toast: Toast | null = null;
  /** serverNow - clientNow, in ms */
  serverOffset = 0;
  version = "";

  private listeners = new Set<Listener>();
  private version_ = 0;
  private localVer: Partial<Record<SimpleDoc, number>> = {};
  private timers: Partial<Record<SimpleDoc, ReturnType<typeof setTimeout>>> = {};
  private inflight = new Set<SimpleDoc>();
  private pendingAfter = new Set<SimpleDoc>();
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private countdown: ReturnType<typeof setInterval> | null = null;
  private extraBusy = 0;

  subscribe = (l: Listener) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  snapshot = () => this.version_;
  emit() { this.version_++; for (const l of this.listeners) l(); }

  async load() {
    const t0 = Date.now();
    const s = await api<StateResponse>("GET", "/api/state");
    const t1 = Date.now();
    this.serverOffset = new Date(s.serverNow).getTime() - (t0 + t1) / 2;
    const { serverNow: _n, banners, version, ...docs } = s;
    void _n;
    this.docs = docs as DocMap;
    this.banners = banners;
    this.version = version;
    this.loaded = true;
    this.emit();
  }

  /** Pull fresh documents from the server for every doc with no unsaved local edits. */
  async refreshFromServer() {
    if (!this.loaded) return;
    try {
      const s = await api<StateResponse>("GET", "/api/state");
      for (const name of ["settings", "layout", "quicklinks", "notes", "projects", "journal"] as SimpleDoc[]) {
        if (this.timers[name] || this.inflight.has(name)) continue;
        if ((s[name] as { rev: number }).rev !== (this.docs[name] as { rev: number }).rev) {
          (this.docs as Record<string, unknown>)[name] = s[name];
        }
      }
      if (s.notebook.rev !== this.docs.notebook.rev) this.docs.notebook = { ...s.notebook };
      this.emit();
    } catch { /* offline: ignore */ }
  }

  now() { return Date.now() + this.serverOffset; }

  get<K extends keyof DocMap>(name: K): DocMap[K] { return this.docs[name]; }

  set<K extends keyof DocMap>(name: K, doc: DocMap[K]) {
    (this.docs as Record<string, unknown>)[name] = doc;
    this.emit();
  }

  /** Change a document locally and save it after the debounce delay. */
  update<K extends SimpleDoc>(name: K, fn: (d: DocMap[K]) => DocMap[K] | void, delay = DELAY[name]) {
    const cur = structuredClone(this.docs[name]);
    const next = (fn(cur) ?? cur) as DocMap[K];
    (this.docs as Record<string, unknown>)[name] = next;
    this.localVer[name] = (this.localVer[name] ?? 0) + 1;
    this.schedule(name, delay);
    this.emit();
  }

  private schedule(name: SimpleDoc, delay: number) {
    if (this.timers[name]) clearTimeout(this.timers[name]);
    this.timers[name] = setTimeout(() => { delete this.timers[name]; void this.flush(name); }, delay);
    this.setStatus({ kind: this.status.kind === "offline" ? "offline" : "saving", retryIn: this.status.retryIn });
  }

  flushAll() {
    for (const n of Object.keys(this.timers) as SimpleDoc[]) {
      clearTimeout(this.timers[n]); delete this.timers[n]; void this.flush(n);
    }
  }

  /** Documents whose last save failed and wait for a retry: still unsaved. */
  private retrying = new Set<SimpleDoc>();
  /** Unsaved work kept outside the documents (Notebook files, drafts), by a key the owner picks. */
  private dirtyKeys = new Set<string>();
  markDirty(key: string, dirty: boolean) {
    if (dirty === this.dirtyKeys.has(key)) return;
    if (dirty) this.dirtyKeys.add(key); else this.dirtyKeys.delete(key);
    // The last unsaved piece just saved: the indicator must leave "Saving…" (it stayed there for ever
    // after a Notebook save, because the save finished before the file was marked clean).
    if (!dirty && !this.hasPending && this.status.kind === "saving") this.setStatus({ kind: "saved" });
  }
  get hasPending() {
    return Object.keys(this.timers).length > 0 || this.inflight.size > 0 || this.extraBusy > 0 || this.retrying.size > 0 || this.dirtyKeys.size > 0;
  }

  private async flush(name: SimpleDoc) {
    if (this.inflight.has(name)) { this.pendingAfter.add(name); return; }
    this.inflight.add(name);
    const sentVer = this.localVer[name] ?? 0;
    const body = this.docs[name];
    try {
      const saved = await api<DocMap[SimpleDoc]>("PUT", `/api/${name}`, body, { ifMatch: body.rev });
      if ((this.localVer[name] ?? 0) === sentVer) (this.docs as Record<string, unknown>)[name] = saved;
      else {
        (this.docs as Record<string, unknown>)[name] = { ...this.docs[name], rev: saved.rev };
        this.pendingAfter.add(name);
      }
      this.failures = 0;
      this.retrying.delete(name);
    } catch (e) {
      const err = e as ApiError;
      this.retrying.delete(name);
      if (err.status === 409) {
        const cur = (err.body as { current?: unknown })?.current;
        if (cur) (this.docs as Record<string, unknown>)[name] = cur;
        this.infoBanner = "Updated on another device. The latest version was loaded.";
        this.showToast({ text: "Updated on another device", kind: "info" });
      } else if (err.status === 400) {
        this.showToast({ text: `Could not save ${name}: the data was rejected`, kind: "error" });
        try { (this.docs as Record<string, unknown>)[name] = await api("GET", `/api/${name}`); } catch { /* ignore */ }
      } else if (err.status !== 401) {
        this.inflight.delete(name);
        this.retrying.add(name);
        this.retryLater(name);
        this.emit();
        return;
      }
    }
    this.inflight.delete(name);
    if (this.pendingAfter.delete(name)) { void this.flush(name); return; }
    if (!this.hasPending) this.setStatus({ kind: "saved" });
    this.emit();
  }

  private retryLater(name: SimpleDoc) {
    this.failures += 1;
    const wait = Math.min(30, 2 ** Math.min(this.failures, 5));
    let left = wait;
    this.setStatus({ kind: "offline", retryIn: left });
    if (this.countdown) clearInterval(this.countdown);
    this.countdown = setInterval(() => {
      left -= 1;
      if (left <= 0 && this.countdown) { clearInterval(this.countdown); this.countdown = null; }
      this.setStatus({ kind: "offline", retryIn: Math.max(0, left) });
    }, 1000);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { this.retryTimer = null; void this.flush(name); }, wait * 1000);
  }

  /** Track a save that does not go through update() (notebook, timers) for the indicator. */
  async track<T>(p: Promise<T>): Promise<T> {
    this.extraBusy++;
    this.setStatus({ kind: "saving" });
    try {
      const r = await p;
      this.extraBusy--;
      if (!this.hasPending) this.setStatus({ kind: "saved" });
      return r;
    } catch (e) {
      this.extraBusy--;
      if ((e as ApiError).status === 0) this.setStatus({ kind: "offline", retryIn: undefined });
      else if (!this.hasPending) this.setStatus({ kind: "saved" });
      throw e;
    }
  }

  setStatus(s: SaveStatus) { this.status = s; this.emit(); }

  private toastSeq = 0;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  showToast(t: Omit<Toast, "id">) {
    this.toast = { ...t, id: ++this.toastSeq };
    if (this.toastTimer) clearTimeout(this.toastTimer);
    const id = this.toast.id;
    this.toastTimer = setTimeout(() => { if (this.toast?.id === id) { this.toast = null; this.emit(); } }, t.ttl ?? (t.action ? 5000 : 3500));
    this.emit();
  }
  dismissToast() { this.toast = null; this.emit(); }
}

export const store = new AppStore();

/**
 * Subscribe to one value of the store. A component re-renders only when that value changes (by identity),
 * not on every change anywhere in the store: a timer poll no longer re-renders the Notebook or the Notes.
 * The selector must return a stored value or a primitive, never a new object.
 */
export function useStore<T>(sel: (s: AppStore) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(store));
}
export function useDoc<K extends keyof DocMap>(name: K): DocMap[K] {
  return useSyncExternalStore(store.subscribe, () => store.docs[name]);
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    if (store.hasPending) { store.flushAll(); e.preventDefault(); e.returnValue = ""; }
  });
  window.addEventListener("focus", () => { void store.refreshFromServer(); });
}
