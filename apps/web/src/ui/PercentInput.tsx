import { useEffect, useState } from "react";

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
  const listId = `pct-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <span className="row" style={{ gap: 4 }}>
      <input className="input mono" type="number" inputMode="numeric" min={min * 100} max={max * 100} step={1} aria-label={label} list={presets ? listId : undefined}
        style={{ width: 84 }} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => commit()}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
      <span className="caption">%</span>
      {presets && <datalist id={listId}>{presets.map((p) => <option key={p} value={p} />)}</datalist>}
    </span>
  );
}
