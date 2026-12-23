import { useEffect, useRef, type CSSProperties, type InputHTMLAttributes } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

/** Number input with its own up and down buttons (press and hold to keep counting). */
export function NumberField({ value, onChange, min, max, style, ...input }: {
  value: number; onChange: (v: number) => void; min: number; max: number; style?: CSSProperties;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "min" | "max" | "type" | "style">) {
  const live = useRef({ value, onChange });
  useEffect(() => { live.current = { value, onChange }; });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  const count = (by: number, wait = 400) => {
    const next = clamp(live.current.value + by);
    if (next !== live.current.value) live.current.onChange(next);
    timer.current = setTimeout(() => count(by, 60), wait);
  };
  const button = (by: number) => (
    <button type="button" tabIndex={-1} aria-hidden disabled={by > 0 ? value >= max : value <= min}
      onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); stop(); count(by); } }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
      {by > 0 ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
    </button>
  );
  return (
    <span className="num" style={style}>
      <input {...input} className="input mono" type="number" inputMode="numeric" min={min} max={max} value={value}
        onChange={(e) => onChange(clamp(Number(e.target.value) || 0))} />
      <span className="num-steps">{button(1)}{button(-1)}</span>
    </span>
  );
}

/** Slider with the filled part in amber. */
export function Slider({ value, min, max, ...input }: { value: number; min: number; max: number } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "min" | "max" | "type">) {
  return <input {...input} type="range" min={min} max={max} value={value} style={{ ...input.style, "--fill": `${((value - min) / (max - min)) * 100}%` } as CSSProperties} />;
}
