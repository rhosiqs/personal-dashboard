import { useEffect, useState } from "react";
import type { StopwatchState, TimerState } from "@pd/shared";
import { Copy, Ellipsis, Flag, Pause, Play, RotateCcw } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { useDoc } from "../lib/store";
import { useNow } from "../lib/useNow";
import { alerted, askNotificationPermission, chime, notify, primeAudio, putStopwatch, putTimer, useTimerSync } from "../lib/timers";
import { fmtDuration, fmtTime } from "../lib/time";
import { Popover } from "../ui/ui";
import { clampN, copyText, cx, fitDigits } from "../lib/util";
import { store } from "../lib/store";

const idleTimer = (ms: number): TimerState => ({ label: "", status: "idle", durationMs: ms, dismissed: false });
/** endsAt values this page saw while the timer was running: only those ring here. */
const seenRunning = new Map<string, string>();

export function Timer() {
  useTimerSync();
  const { widget, width, height, fullscreen } = useWidget();
  const presets = cfg<number[]>(widget, "presets", [5, 15, 25, 50]);
  const settings = useDoc("settings");
  const state = useDoc("timers").timers[widget.id] ?? idleTimer(presets[0] * 60_000);
  const now = useNow(state.status === "running" ? 250 : 1000);
  const [menu, setMenu] = useState(false);
  const [custom, setCustom] = useState(false);
  const compact = width < 240 && !fullscreen;
  // Narrow: Start/Pause/Resume become icon buttons so every control always fits.
  const iconOnly = width < 280 && !fullscreen;
  const tiny = width < 150 && !fullscreen;

  const endsAt = state.endsAt ? new Date(state.endsAt).getTime() : 0;
  const remaining = state.status === "running" ? endsAt - now : state.status === "paused" ? state.remainingMs ?? 0 : state.status === "finished" ? 0 : state.durationMs;
  const finished = state.status === "finished" || (state.status === "running" && remaining <= 0);
  const finishedAt = state.finishedAt ?? state.endsAt ?? "";
  const key = `${widget.id}:${finishedAt}`;

  if (state.status === "running" && remaining > 0 && state.endsAt) seenRunning.set(widget.id, state.endsAt);

  // At zero: write "finished" once (idempotent across devices), chime, notify and flash on clients that saw it run.
  useEffect(() => {
    if (!finished || state.dismissed) return;
    if (state.status === "running") void putTimer(widget.id, { ...state, status: "finished", finishedAt: state.endsAt, remainingMs: 0 });
    const saw = seenRunning.get(widget.id) === (state.endsAt ?? finishedAt);
    const recent = finishedAt && Date.now() + store.serverOffset - new Date(finishedAt).getTime() < 15_000;
    if (!alerted.has(key) && (saw || recent)) {
      alerted.add(key);
      chime();
      notify(widget.title || "Timer", state.label ? `${state.label}: time's up` : "Time's up");
    }
  }, [finished, state, widget.id, widget.title, key, finishedAt]);

  const ringing = finished && !state.dismissed && alerted.has(key);
  const set = (s: Partial<TimerState>) => void putTimer(widget.id, { ...state, ...s });
  const start = (ms = state.durationMs) => {
    primeAudio(); askNotificationPermission();
    set({ status: "running", durationMs: ms, endsAt: new Date(store.now() + ms).toISOString(), remainingMs: undefined, finishedAt: undefined, dismissed: false });
  };
  const pause = () => set({ status: "paused", remainingMs: Math.max(0, remaining), endsAt: undefined });
  const resume = () => { primeAudio(); set({ status: "running", endsAt: new Date(store.now() + (state.remainingMs ?? 0)).toISOString(), remainingMs: undefined }); };
  const reset = () => set({ status: "idle", endsAt: undefined, remainingMs: undefined, finishedAt: undefined, dismissed: false });
  const dismiss = () => set({ status: "idle", endsAt: undefined, remainingMs: undefined, finishedAt: undefined, dismissed: true });
  const plus1 = () => {
    if (state.status === "running" && !finished) set({ endsAt: new Date(endsAt + 60_000).toISOString(), durationMs: state.durationMs + 60_000 });
    else if (state.status === "paused") set({ remainingMs: (state.remainingMs ?? 0) + 60_000, durationMs: state.durationMs + 60_000 });
    else if (finished) start(60_000);
    else set({ durationMs: state.durationMs + 60_000 });
  };
  const preset = (m: number) => set({ status: "idle", durationMs: m * 60_000, endsAt: undefined, remainingMs: undefined, finishedAt: undefined, dismissed: false });

  const shown = fmtDuration(Math.max(0, Math.ceil(remaining / 1000) * 1000));
  const showChips = !compact && height >= 150;
  // Digits fill the room the widget has; controls, bar and label keep their own space.
  const ctrlH = showChips && width < 420 ? 64 : 32;
  const size = fullscreen
    ? fitDigits(width * 0.8, height * 0.45, shown.length, { max: 420 })
    : fitDigits(width - (compact ? 20 : 24), height - 46 - (compact ? 8 : 10) - ctrlH - 10 - 18 - (state.label && !compact ? 18 : 0), shown.length, { min: 24, max: 300 });
  const captionSize = clampN(Math.round(size * 0.3), 12, 28);
  const progress = state.durationMs > 0 ? Math.min(1, Math.max(0, 1 - Math.max(0, remaining) / state.durationMs)) : 0;
  const running = state.status === "running" && !finished;
  const statusWord = ringing ? "TIME'S UP" : finished ? "FINISHED" : running ? "RUNNING" : state.status === "paused" ? "PAUSED" : "";

  const presetChips = presets.map((m) => (
    <button key={m} className="chip" disabled={running} aria-pressed={state.status === "idle" && state.durationMs === m * 60_000} onClick={() => preset(m)}>{m} m</button>
  ));

  return (
    <div className={cx("timer-body", ringing && "ringing")} style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: fullscreen ? "center" : "flex-start", alignItems: "center", textAlign: "center", padding: compact ? "0 10px 8px" : "0 12px 10px", gap: 6, minWidth: 0, position: "relative" }}>
      {!compact && statusWord && <span className="label" style={{ position: "absolute", top: 2, right: 12, color: running || ringing ? (ringing ? "var(--ink)" : "var(--amber)") : undefined }}>{statusWord}</span>}
      <div className="row" style={{ alignItems: "baseline", justifyContent: "center", width: "100%" }}>
        <button className="digits mono" data-digits style={{ fontSize: size, lineHeight: 1.1 }} onClick={() => !running && setCustom(true)} aria-label={`Remaining ${fmtDuration(Math.max(0, remaining))}. ${running ? "" : "Click to set a custom time."}`} title={running ? undefined : "Set a custom time"}>
          {shown.slice(0, -3)}<span className="secs">{shown.slice(-3)}</span>
        </button>
      </div>
      {!ringing && <div role="progressbar" aria-label="Elapsed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="bar" style={{ width: fullscreen ? "60vw" : "100%" }}><div style={{ width: `${progress * 100}%` }} /></div>}
      {state.label && !compact && <div className="caption ellipsis" style={{ fontSize: captionSize, color: ringing ? "var(--ink)" : undefined }}>{state.label}</div>}
      {finished && !state.dismissed && !ringing && <div className="caption">Finished at {fmtTime(new Date(finishedAt), settings.timezone, settings.clock.hour12)}</div>}
      <div className={cx("row ctrls", compact && "compact-ctrls")} style={{ marginTop: "auto", gap: 4, flexWrap: "wrap", justifyContent: "center", width: "100%" }}>
        {finished && !state.dismissed ? (
          <button className="btn primary grow" onClick={dismiss} style={{ justifyContent: "center" }}>Dismiss</button>
        ) : (
          <>
            {showChips && presetChips}
            {!showChips && (
              <span style={{ position: "relative" }}>
                <button className="icon-btn sm" aria-label="More timer options" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><Ellipsis size={16} /></button>
                {menu && (
                  <Popover float onClose={() => setMenu(false)} style={{ bottom: 30, left: 0, width: 200 }} label="Timer options">
                    <div className="row" style={{ flexWrap: "wrap", gap: 4, marginBottom: 6 }}>{presetChips}</div>
                    <div className="menu">
                      {tiny && <button onClick={() => { reset(); setMenu(false); }}>Reset</button>}
                      <button onClick={() => { plus1(); setMenu(false); }}>+1 min</button>
                      <button onClick={() => { setCustom(true); setMenu(false); }} disabled={running}>Custom time…</button>
                    </div>
                    <LabelField state={state} onChange={(label) => set({ label })} />
                  </Popover>
                )}
              </span>
            )}
            {!tiny && <button className="icon-btn sm" aria-label="Reset timer" title="Reset" onClick={reset}><RotateCcw size={16} /></button>}
            {showChips && <button className="btn small" onClick={plus1} aria-label="Add one minute">+1</button>}
            {running ? <PrimaryBtn icon={iconOnly} label="Pause" onClick={pause}><Pause size={16} /></PrimaryBtn>
              : state.status === "paused" ? <PrimaryBtn icon={iconOnly} label="Resume" onClick={resume}><Play size={16} /></PrimaryBtn>
                : <PrimaryBtn icon={iconOnly} label="Start" onClick={() => start()} disabled={state.durationMs <= 0}><Play size={16} /></PrimaryBtn>}
          </>
        )}
      </div>
      {custom && <CustomTime initial={state.durationMs} onClose={() => setCustom(false)} onSet={(ms) => { preset(ms / 60_000); setCustom(false); }} />}
    </div>
  );
}

/** Main action: a text button, or an icon button with the same accessible name when the widget is narrow. */
function PrimaryBtn({ icon, label, onClick, disabled, children, plain }: { icon: boolean; label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; plain?: boolean }) {
  return icon
    ? <button className={cx("icon-btn sm", !plain && "primary-icon")} aria-label={label} title={label} onClick={onClick} disabled={disabled}>{children}</button>
    : <button className={cx("btn small", !plain && "primary")} onClick={onClick} disabled={disabled}>{label}</button>;
}

function LabelField({ state, onChange }: { state: TimerState; onChange: (v: string) => void }) {
  const [v, setV] = useState(state.label);
  return (
    <label className="field" style={{ marginTop: 6 }}><span>Label</span>
      <input className="input" value={v} maxLength={80} onChange={(e) => setV(e.target.value)} onBlur={() => v !== state.label && onChange(v)} onKeyDown={(e) => { if (e.key === "Enter") onChange(v); }} />
    </label>
  );
}

function CustomTime({ initial, onSet, onClose }: { initial: number; onSet: (ms: number) => void; onClose: () => void }) {
  const [h, setH] = useState(Math.floor(initial / 3_600_000));
  const [m, setM] = useState(Math.floor((initial % 3_600_000) / 60_000));
  const [s, setS] = useState(Math.floor((initial % 60_000) / 1000));
  const ms = ((h * 60 + m) * 60 + s) * 1000;
  const num = (v: number, set: (n: number) => void, label: string, max: number) => (
    <label className="field" style={{ width: 56 }}><span>{label}</span>
      <input className="input mono" type="number" min={0} max={max} value={v} onChange={(e) => set(Math.max(0, Math.min(max, Number(e.target.value) || 0)))} onKeyDown={(e) => { if (e.key === "Enter" && ms > 0) onSet(ms); }} />
    </label>
  );
  return (
    <Popover onClose={onClose} style={{ left: 8, top: 4, width: 220 }} label="Custom time">
      <div className="row" style={{ alignItems: "flex-end" }}>{num(h, setH, "h", 99)}{num(m, setM, "m", 59)}{num(s, setS, "s", 59)}</div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
        <button className="btn small" onClick={onClose}>Cancel</button>
        <button className="btn small primary" disabled={ms <= 0} onClick={() => onSet(ms)}>Set</button>
      </div>
    </Popover>
  );
}

export function TimerSettings() {
  const { widget, setConfig } = useWidget();
  const presets = cfg<number[]>(widget, "presets", [5, 15, 25, 50]);
  const [text, setText] = useState(presets.join(", "));
  const state = useDoc("timers").timers[widget.id] ?? idleTimer(presets[0] * 60_000);
  const savePresets = () => {
    const list = text.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0 && n <= 24 * 60).slice(0, 6);
    if (list.length) setConfig({ presets: list });
  };
  return (
    <>
      <label className="field"><span>Presets (minutes, comma separated)</span>
        <input className="input mono" value={text} onChange={(e) => setText(e.target.value)} onBlur={savePresets} onKeyDown={(e) => { if (e.key === "Enter") savePresets(); }} />
      </label>
      <LabelField state={state} onChange={(label) => void putTimer(widget.id, { ...state, label })} />
    </>
  );
}

// ---- Stopwatch -------------------------------------------------------------

const idleSw = (): StopwatchState => ({ status: "idle", accumulatedMs: 0, laps: [] });

export function Stopwatch() {
  useTimerSync();
  const { widget, width, height, fullscreen } = useWidget();
  const state = useDoc("timers").stopwatches[widget.id] ?? idleSw();
  const running = state.status === "running";
  const now = useNow(running ? 50 : 1000);
  const [menu, setMenu] = useState(false);
  const compact = width < 240 && !fullscreen;
  const iconOnly = width < 280 && !fullscreen;
  // Very narrow: Reset moves into the ⋯ menu so Lap and Start/Pause always fit on one line.
  const tiny = width < 150 && !fullscreen;
  const elapsed = state.accumulatedMs + (running && state.startedAt ? Math.max(0, now - new Date(state.startedAt).getTime()) : 0);

  const set = (s: Partial<StopwatchState>) => void putStopwatch(widget.id, { ...state, ...s });
  const start = () => set({ status: "running", startedAt: new Date(store.now()).toISOString(), accumulatedMs: 0, laps: [] });
  const pause = () => set({ status: "paused", accumulatedMs: elapsed, startedAt: undefined });
  const resume = () => set({ status: "running", startedAt: new Date(store.now()).toISOString() });
  const reset = () => set(idleSw());
  const lap = () => set({ laps: [...state.laps, { totalMs: elapsed }] });

  const laps = state.laps.map((l, i) => ({ n: i + 1, split: l.totalMs - (i ? state.laps[i - 1].totalMs : 0), total: l.totalMs })).reverse();
  const copyLaps = async () => {
    const md = ["| Lap | Lap time | Total |", "| ---: | ---: | ---: |", ...[...laps].reverse().map((l) => `| ${l.n} | ${fmtDuration(l.split, { hundredths: true })} | ${fmtDuration(l.total, { hundredths: true })} |`)].join("\n");
    const ok = await copyText(md);
    store.showToast({ text: ok ? "Laps copied as a Markdown table" : "Copy failed" });
    setMenu(false);
  };

  const h = Math.floor(elapsed / 3_600_000), m = Math.floor((elapsed % 3_600_000) / 60_000), s = Math.floor((elapsed % 60_000) / 1000), cs = Math.floor((elapsed % 1000) / 10);
  const p = (n: number) => String(n).padStart(2, "0");
  // Big part plus seconds and hundredths at half size: about 2 + 3 (or 4 + 3 with hours) characters wide.
  const chars = (h > 0 ? 4 : 2) + 3;
  const lapRows = laps.length ? Math.min(laps.length, compact ? 1 : 3) : 0;
  const big = fullscreen
    ? fitDigits(width * 0.8, height * 0.4, chars, { max: 380 })
    : fitDigits(width - (compact ? 20 : 24), height - 46 - (compact ? 8 : 10) - 32 - 12 - lapRows * 18, chars, { min: 24, max: 300 });
  const small = Math.round(big / 2);
  const lapSize = clampN(Math.round(big * 0.28), 11, 22);
  const lapLine = Math.round(lapSize * 1.6);
  const bigH = big * 1.1;
  const showLaps = compact ? laps.slice(0, 1) : fullscreen ? laps : laps.slice(0, Math.max(1, Math.floor((height - 46 - 10 - 32 - 12 - bigH) / lapLine)));

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", justifyContent: fullscreen ? "center" : "flex-start", padding: compact ? "0 10px 8px" : "0 12px 10px", gap: 4, minHeight: 0, minWidth: 0 }}>
      <div className="mono" style={{ whiteSpace: "nowrap", lineHeight: 1.1 }} aria-label={`Elapsed ${fmtDuration(elapsed, { hundredths: true })}`}>
        <span data-digits style={{ fontSize: big, fontWeight: 500 }}>{h > 0 ? `${h}:${p(m)}` : `${p(m)}`}</span>
        <span className="secs" style={{ fontSize: small }}>:{p(s)}.{p(cs)}</span>
      </div>
      <div className={cx(fullscreen ? "scroll" : undefined)} style={{ display: "grid", gap: 0, minHeight: 0, overflow: fullscreen ? undefined : "hidden", maxHeight: fullscreen ? "40vh" : undefined }}>
        {showLaps.map((l) => (
          <div key={l.n} className="mono caption ellipsis" style={{ fontSize: lapSize, lineHeight: `${lapLine}px` }}>
            Lap {l.n} · {fmtDuration(l.split, { hundredths: true })}{!compact && <> · {fmtDuration(l.total, { hundredths: true })}</>}
          </div>
        ))}
      </div>
      <div className={cx("row ctrls", compact && "compact-ctrls")} style={{ marginTop: "auto", gap: 4, justifyContent: "center", flexWrap: "wrap", width: "100%" }}>
        <span style={{ position: "relative" }}>
          <button className="icon-btn sm" aria-label="More stopwatch options" aria-expanded={menu} onClick={() => setMenu((x) => !x)}><Ellipsis size={16} /></button>
          {menu && (
            <Popover float onClose={() => setMenu(false)} style={{ bottom: 30, left: 0, width: 180 }} label="Stopwatch options">
              <div className="menu">
                {tiny && <button onClick={() => { reset(); setMenu(false); }}><RotateCcw size={14} />Reset</button>}
                <button onClick={() => void copyLaps()} disabled={!laps.length}><Copy size={14} />Copy laps</button>
              </div>
            </Popover>
          )}
        </span>
        {!tiny && <button className="icon-btn sm" aria-label="Reset stopwatch" title="Reset" onClick={reset}><RotateCcw size={16} /></button>}
        <PrimaryBtn icon={iconOnly} plain label="Lap" onClick={lap} disabled={!running}><Flag size={16} /></PrimaryBtn>
        {running ? <PrimaryBtn icon={iconOnly} label="Pause" onClick={pause}><Pause size={16} /></PrimaryBtn>
          : state.status === "paused" ? <PrimaryBtn icon={iconOnly} label="Resume" onClick={resume}><Play size={16} /></PrimaryBtn>
            : <PrimaryBtn icon={iconOnly} label="Start" onClick={start}><Play size={16} /></PrimaryBtn>}
      </div>
    </div>
  );
}
