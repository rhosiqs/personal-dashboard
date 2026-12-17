import { useEffect } from "react";
import type { StopwatchState, TimerState, Timers } from "@pd/shared";
import { api } from "./api";
import { store } from "./store";

type TimersResponse = Timers & { serverNow: string };

const pending = new Map<string, number>(); // widget id -> writes in flight
let users = 0;
let poll: ReturnType<typeof setInterval> | null = null;

function merge(r: TimersResponse, t0: number, t1: number) {
  store.serverOffset = new Date(r.serverNow).getTime() - (t0 + t1) / 2;
  const cur = store.get("timers");
  const next: Timers = { schemaVersion: 1, rev: r.rev, timers: { ...r.timers }, stopwatches: { ...r.stopwatches } };
  // Keep the local copy of any widget with a write still in flight.
  for (const id of pending.keys()) {
    if (cur.timers[id]) next.timers[id] = cur.timers[id]; else delete next.timers[id];
    if (cur.stopwatches[id]) next.stopwatches[id] = cur.stopwatches[id]; else delete next.stopwatches[id];
  }
  // Nothing changed: no new object, so nothing re-renders.
  if (JSON.stringify(next) === JSON.stringify(cur)) return;
  store.set("timers", next);
}

export async function pollTimers() {
  if (typeof document !== "undefined" && document.hidden) return;
  const t0 = Date.now();
  try {
    const r = await api<TimersResponse>("GET", "/api/timers");
    merge(r, t0, Date.now());
  } catch { /* offline: keep showing local state */ }
}

/** Every 5 s and on window focus while a Timer or Stopwatch widget is mounted. */
export function useTimerSync() {
  useEffect(() => {
    users++;
    if (users === 1) {
      void pollTimers();
      poll = setInterval(() => void pollTimers(), 5000);
    }
    const onFocus = () => void pollTimers();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      users--;
      if (users === 0 && poll) { clearInterval(poll); poll = null; }
    };
  }, []);
}

async function put(id: string, body: { kind: "timer"; state: TimerState } | { kind: "stopwatch"; state: StopwatchState }) {
  const cur = store.get("timers");
  const local = structuredClone(cur);
  if (body.kind === "timer") local.timers[id] = body.state; else local.stopwatches[id] = body.state;
  store.set("timers", local);
  pending.set(id, (pending.get(id) ?? 0) + 1);
  const t0 = Date.now();
  try {
    const r = await store.track(api<TimersResponse>("PUT", `/api/timers/${encodeURIComponent(id)}`, body));
    const n = (pending.get(id) ?? 1) - 1;
    if (n <= 0) pending.delete(id); else pending.set(id, n);
    merge(r, t0, Date.now());
  } catch (e) {
    const n = (pending.get(id) ?? 1) - 1;
    if (n <= 0) pending.delete(id); else pending.set(id, n);
    store.showToast({ kind: "error", text: `Could not save the timer: ${(e as Error).message}`, action: { label: "Retry", run: () => void put(id, body) } });
  }
}

export const putTimer = (id: string, state: TimerState) => put(id, { kind: "timer", state });
export const putStopwatch = (id: string, state: StopwatchState) => put(id, { kind: "stopwatch", state });

// ---- alarm ------------------------------------------------------------------

let audio: AudioContext | null = null;
/** Create the audio context inside a user gesture (Start), so the chime may play later. */
export function primeAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch { /* no audio */ }
}

export function chime() {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    const t = ctx.currentTime;
    [880, 1175, 1568].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(t + i * 0.18);
      o.stop(t + i * 0.18 + 0.55);
    });
  } catch { /* no audio */ }
}

export function askNotificationPermission() {
  if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission().catch(() => undefined);
}

export function notify(title: string, body: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try { new Notification(title, { body, tag: `pd-${title}` }); } catch { /* some mobile browsers only allow this from a service worker */ }
}

/** Finished timers this page has already chimed for (memory only). */
export const alerted = new Set<string>();
