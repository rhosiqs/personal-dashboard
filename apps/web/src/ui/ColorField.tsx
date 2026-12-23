import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Palette, Pipette } from "lucide-react";
import { hexToHsv, hsvToHex, isLight, normHex, type Hsv } from "../lib/color";
import { clampN } from "../lib/util";
import { Popup } from "./popup";

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

/** Button in the chosen colour that opens the colour picker. onChange runs while dragging, with #rrggbb. */
export function ColorField({ value, onChange, label, size = 28 }: { value?: string; onChange: (hex: string) => void; label: string; size?: number }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={btn} type="button" className="color-btn" aria-label={label} aria-haspopup="dialog" aria-expanded={open} data-tip="Pick any colour"
        style={{ width: size, height: size, ...(value && { background: value, borderStyle: "solid", color: isLight(value) ? "#0B0B0C" : "#FFFFFF" }) }} onClick={() => setOpen((o) => !o)}>
        <Palette size={14} aria-hidden />
      </button>
      {open && (
        <Popup anchor={btn} onClose={() => setOpen(false)} className="color-pop" role="dialog" aria-label="Colour picker">
          <ColorArea initial={value ?? "#7aa2ea"} onChange={onChange} onDone={() => { setOpen(false); btn.current?.focus(); }} />
        </Popup>
      )}
    </>
  );
}

function ColorArea({ initial, onChange, onDone }: { initial: string; onChange: (hex: string) => void; onDone: () => void }) {
  // Kept as hue, saturation and value: grey and black have no hue of their own, so hex alone would lose it.
  const [c, setC] = useState<Hsv>(() => hexToHsv(initial));
  const [text, setText] = useState(initial);
  const set = (p: Partial<Hsv>) => { const n = { ...c, ...p }; setC(n); const hex = hsvToHex(n); setText(hex); onChange(hex); };
  const setHex = (hex: string) => { setC(hexToHsv(hex)); setText(hex); onChange(hex); };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    set({ s: clampN((e.clientX - r.left) / r.width, 0, 1), v: 1 - clampN((e.clientY - r.top) / r.height, 0, 1) });
  };
  const onKey = (e: KeyboardEvent) => {
    const by = e.shiftKey ? 0.1 : 0.01;
    const m = { ArrowLeft: { s: c.s - by }, ArrowRight: { s: c.s + by }, ArrowUp: { v: c.v + by }, ArrowDown: { v: c.v - by } }[e.key] as Partial<Hsv> | undefined;
    if (!m) return;
    e.preventDefault();
    set({ s: clampN(m.s ?? c.s, 0, 1), v: clampN(m.v ?? c.v, 0, 1) });
  };
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => { area.current?.focus(); }, []);
  const Dropper = (window as { EyeDropper?: EyeDropperCtor }).EyeDropper;
  return (
    <>
      <div ref={area} className="color-area" role="slider" tabIndex={0} aria-label="Saturation and brightness" aria-valuenow={Math.round(c.s * 100)}
        aria-valuetext={`Saturation ${Math.round(c.s * 100)}%, brightness ${Math.round(c.v * 100)}%`} style={{ backgroundColor: `hsl(${c.h} 100% 50%)` }} onKeyDown={onKey}
        onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag(e); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e); }}>
        <span className="color-dot" style={{ left: `${c.s * 100}%`, top: `${(1 - c.v) * 100}%`, background: hsvToHex(c) }} />
      </div>
      <input type="range" className="hue" min={0} max={359} value={Math.round(c.h) % 360} aria-label="Hue" onChange={(e) => set({ h: Number(e.target.value) })} />
      <div className="row" style={{ gap: 6 }}>
        <span className="swatch20" style={{ background: hsvToHex(c), margin: 0 }} aria-hidden />
        <input className="input mono" aria-label="HEX" value={text} maxLength={7} spellCheck={false} aria-invalid={!normHex(text)}
          onChange={(e) => { setText(e.target.value); const h = normHex(e.target.value); if (h && e.target.value.replace("#", "").length === 6) { setC(hexToHsv(h)); onChange(h); } }}
          onBlur={() => { const h = normHex(text); if (h && h !== hsvToHex(c)) setHex(h); else setText(hsvToHex(c)); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const h = normHex(text); if (h) setHex(h); onDone(); } }} />
        {Dropper && <button type="button" className="icon-btn sm" aria-label="Pick a colour from the screen" data-tip="Pick from the screen"
          onClick={() => void new Dropper().open().then((r) => { const h = normHex(r.sRGBHex); if (h) setHex(h); }).catch(() => undefined)}><Pipette size={14} /></button>}
      </div>
    </>
  );
}
