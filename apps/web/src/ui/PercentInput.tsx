import { useEffect, useState, type KeyboardEvent } from "react";
import { Combo } from "./Select";

/** A percentage typed in directly (e.g. 125), applied on Enter or blur; out-of-range values are clamped. */
export function PercentInput({ value, min, max, onChange, label, presets }: {
  value: number; min: number; max: number; onChange: (v: number) => void; label: string; presets?: number[];
}) {
  const pct = Math.round(value * 100);
  const [text, setText] = useState(String(pct));
  useEffect(() => { setText(String(pct)); }, [pct]);
  const commit = (raw = text) => {
    const n = Number(String(raw).replace("%", "").trim());
    if (!Number.isFinite(n) || n <= 0) { setText(String(pct)); return; }
    const c = Math.min(max * 100, Math.max(min * 100, Math.round(n)));
    setText(String(c));
    if (c !== pct) onChange(c / 100);
  };
  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => { e.preventDefault(); commit(); };
  return (
    <span className="row" style={{ gap: 4 }}>
      {presets
        ? <Combo text={text} onText={setText} value={String(pct)} options={presets.map((p) => ({ value: String(p), label: `${p}%` }))} onPick={commit}
            onEnter={onEnter} onBlur={() => commit()} inputMode="numeric" aria-label={label} wrapStyle={{ width: 84 }} />
        : <input className="input mono" inputMode="numeric" aria-label={label} style={{ width: 64 }} value={text} onChange={(e) => setText(e.target.value)}
            onBlur={() => commit()} onKeyDown={(e) => { if (e.key === "Enter") onEnter(e); }} />}
      <span className="caption">%</span>
    </span>
  );
}
