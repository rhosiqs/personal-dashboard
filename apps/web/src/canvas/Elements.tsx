import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent } from "react";
import { ArrowDownToLine, ArrowUpToLine, Copy, Trash2 } from "lucide-react";
import { IMAGE_MAX_BYTES, sourceColors, type BoardElement, type ElementKind } from "@pd/shared";
import { store } from "../lib/store";
import { cx, uid } from "../lib/util";
import { Select } from "../ui/Select";

/* Free elements on a board tab: text boxes, sticky notes, shapes, lines, arrows and symbols.
 * Stored in desktop reference coordinates (1920 wide); x and widths scale with the board like widgets do,
 * y and heights stay as they are. Normal mode: text boxes and notes can be typed in, shapes ignore the mouse.
 * Edit layout: everything can be selected, moved, resized, recoloured and deleted. Not shown on phones. */

const REF_W = 1920;
const GRID = 4;
const isLine = (k: ElementKind) => k === "line" || k === "arrow" || k === "double-arrow";
const isTextual = (k: ElementKind) => k === "text" || k === "note";

/* Which element is selected (Edit layout only). Module-level so the Insert menu can select what it adds. */
let selected: string | null = null;
const subs = new Set<() => void>();
export function selectElement(id: string | null) { selected = id; subs.forEach((f) => f()); }
function useSelected() {
  return useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, () => selected);
}

export const elementLabels: Record<ElementKind, string> = {
  text: "Text box", note: "Sticky note", rect: "Rectangle", ellipse: "Ellipse", triangle: "Triangle", diamond: "Diamond",
  star: "Star", line: "Line", arrow: "Arrow", "double-arrow": "Double arrow", symbol: "Symbol", image: "Image",
};
export const symbolGlyphs = ["✓", "✗", "★", "♥", "!", "?", "➜", "●", "■", "▲", "☐", "☑", "⚠", "⏰", "📌", "💡"];

const defaults: Record<ElementKind, Partial<BoardElement> & { w: number; h: number }> = {
  text: { w: 240, h: 48, text: "" },
  note: { w: 200, h: 160, text: "", color: "yellow" },
  rect: { w: 200, h: 120, color: "blue" },
  ellipse: { w: 160, h: 120, color: "blue" },
  triangle: { w: 160, h: 140, color: "blue" },
  diamond: { w: 160, h: 140, color: "blue" },
  star: { w: 140, h: 140, color: "yellow" },
  line: { w: 200, h: 0 },
  arrow: { w: 200, h: 0 },
  "double-arrow": { w: 200, h: 0 },
  symbol: { w: 64, h: 64, glyph: "✓", color: "green" },
  image: { w: 320, h: 240 },
};
/** Symbols and images keep their proportions on corner drags (Shift: free); other boxes the other way round. */
const keepsRatio = (k: ElementKind) => k === "symbol" || k === "image";

/** Add an element to a tab, near the top of what is on screen, and select it. */
export function insertElement(kind: ElementKind, tab: string, glyph?: string) {
  const d = defaults[kind];
  const id = `el-${uid(8)}`;
  const { top: boardTop, centerX } = visibleSpot();
  const y = Math.max(24, Math.round((Math.max(0, -boardTop) + 80) / GRID) * GRID);
  store.update("layout", (l) => {
    const list = l.elements ?? [];
    const z = list.reduce((m, e) => Math.max(m, e.z), 0) + 1;
    // Do not land exactly on another new element: step down-right until the spot is free.
    let x = Math.round((centerX ?? REF_W / 2) - d.w / 2), yy = y;
    while (list.some((e) => e.tab === tab && Math.abs(e.x - x) < 8 && Math.abs(e.y - yy) < 8)) { x += 32; yy += 32; }
    l.elements = [...list, { ...d, id, tab, kind, x, y: yy, ...(glyph ? { glyph } : {}), z } as BoardElement];
  });
  selectElement(id);
}

/** The board's top on screen, and (on a panned whiteboard) the centre of what is shown, in reference px. */
function visibleSpot(kx?: number): { top: number; centerX?: number } {
  const el = document.querySelector<HTMLElement>(".board");
  if (!el) return { top: 0 };
  const b = el.getBoundingClientRect();
  const k = kx ?? (Number(el.dataset.kx) || 1);
  return { top: b.top, centerX: el.dataset.whiteboard ? (-b.left + window.innerWidth / 2) / k : undefined };
}

function naturalSize(f: File): Promise<{ w: number; h: number }> {
  return new Promise((ok, fail) => {
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); if (img.naturalWidth) ok({ w: img.naturalWidth, h: img.naturalHeight }); else fail(new Error("empty")); };
    img.onerror = () => { URL.revokeObjectURL(url); fail(new Error("decode")); };
    img.src = url;
  });
}

/** Upload image files (drop, paste or file picker) and place them on a tab; `at` is the drop point in reference px. */
export async function addImageFiles(files: File[], tab: string, kx: number, at?: { x: number; y: number }) {
  let off = 0;
  for (const f of files) {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) { store.showToast({ text: `${f.name || "File"}: only PNG, JPEG, GIF and WebP images can be added`, kind: "error" }); continue; }
    if (f.size > IMAGE_MAX_BYTES) { store.showToast({ text: `${f.name || "Image"} is larger than 10 MB`, kind: "error" }); continue; }
    let nat = { w: 320, h: 240 };
    nat = await naturalSize(f).catch(() => nat);
    const res = await fetch("/api/images", { method: "POST", headers: { "content-type": f.type }, body: f });
    if (!res.ok) { const j = await res.json().catch(() => ({})); store.showToast({ text: `Could not upload ${f.name || "image"}: ${(j as { error?: string }).error ?? res.status}`, kind: "error" }); continue; }
    const { name } = (await res.json()) as { name: string };
    // At most 480 px on screen either way, proportions kept.
    // Tiny pictures grow until their short side is 24 px; proportions are always kept.
    const sc = Math.min(Math.max(Math.min(1, 480 / nat.w, 480 / nat.h), 24 / Math.min(nat.w, nat.h)), 480 / Math.max(nat.w, nat.h));
    const wPx = Math.round(nat.w * sc), h = Math.round(nat.h * sc);
    const w = Math.round(wPx / kx);
    const id = `el-${uid(8)}`;
    const { top: boardTop, centerX } = visibleSpot(kx);
    const x = Math.round((at ? at.x - w / 2 : (centerX ?? REF_W / 2) - w / 2) + off);
    const y = Math.max(0, Math.round((at ? at.y - h / 2 : Math.max(0, -boardTop) + 80) + off));
    off += 24;
    store.update("layout", (l) => {
      const list = l.elements ?? [];
      l.elements = [...list, { id, tab, kind: "image", x, y, w, h, image: name, z: list.reduce((m, e) => Math.max(m, e.z), 0) + 1 }];
    });
    selectElement(id);
  }
}

function updateEl(id: string, fn: (e: BoardElement, all: BoardElement[]) => void) {
  store.update("layout", (l) => {
    const all = l.elements ?? [];
    const e = all.find((x) => x.id === id);
    if (e) fn(e, all);
  });
}
function removeEl(id: string) {
  store.update("layout", (l) => { l.elements = (l.elements ?? []).filter((x) => x.id !== id); });
  if (selected === id) selectElement(null);
}

/** Stroke / text colour for a palette name or HEX; none = the text colour. */
export function elColor(c?: string) {
  if (!c) return "var(--text)";
  if (c.startsWith("#")) return c;
  return `var(--source-${c})`;
}
function noteBg(c?: string) {
  if (c && c.startsWith("#")) return `color-mix(in srgb, ${c} 35%, var(--surface))`;
  return `var(--note-${c && (sourceColors as readonly string[]).includes(c) ? c : "yellow"})`;
}

type Geo = { x: number; y: number; w: number; h: number };
type Gesture = { id: string; kind: "move" | "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w" | "start" | "end"; elKind: ElementKind; px: number; py: number; st: Geo; pointerId: number };

export function ElementsLayer({ elements, kx, editing }: { elements: BoardElement[]; kx: number; editing: boolean }) {
  const sel = useSelected();
  const [draft, setDraft] = useState<(Geo & { id: string }) | null>(null);
  const g = useRef<Gesture | null>(null);
  const draftRef = useRef<(Geo & { id: string }) | null>(null);

  // Leaving Edit layout clears the selection.
  useEffect(() => { if (!editing) selectElement(null); }, [editing]);

  // Delete / arrow keys act on the selected element; a click elsewhere deselects it.
  useEffect(() => {
    if (!editing) return;
    const key = (e: KeyboardEvent) => {
      if (!selected || !elements.some((x) => x.id === selected)) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, select, [contenteditable=true]"))) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeEl(selected); return; }
      if (e.key === "Escape") { selectElement(null); return; }
      const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const m = d[e.key];
      if (!m) return;
      e.preventDefault();
      const step = e.shiftKey ? 20 : GRID;
      updateEl(selected, (el) => { el.x += m[0] * step; el.y = Math.max(0, el.y + m[1] * step); });
    };
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest(".el-item, .el-toolbar, .el-handle, .popover, .dialog, .app-header")) return;
      if (selected) selectElement(null);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", down, true);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("pointerdown", down, true); };
  }, [editing, elements]);

  const zRank = useMemo(() => {
    const zs = [...new Set(elements.map((e) => e.z))].sort((a, b) => a - b);
    return new Map(zs.map((z, i) => [z, 41 + Math.min(7, i)]));
  }, [elements]);

  const start = (el: BoardElement, kind: Gesture["kind"]) => (e: RPointerEvent<Element>) => {
    if (!editing || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    selectElement(el.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    g.current = { id: el.id, kind, elKind: el.kind, px: e.clientX, py: e.clientY, st: { x: el.x, y: el.y, w: el.w, h: el.h }, pointerId: e.pointerId };
  };
  const move = (e: RPointerEvent<Element>) => {
    const G = g.current;
    if (!G || e.pointerId !== G.pointerId) return;
    const dx = (e.clientX - G.px) / kx, dy = e.clientY - G.py;
    if (!draftRef.current && Math.hypot(e.clientX - G.px, e.clientY - G.py) < 3) return;
    const s = G.st, snap = (v: number) => (e.altKey ? Math.round(v) : Math.round(v / GRID) * GRID);
    const MIN = 24;
    let n: Geo = { ...s };
    switch (G.kind) {
      case "move": n = { ...s, x: snap(s.x + dx), y: Math.max(0, snap(s.y + dy)) }; break;
      case "start": n = { x: snap(s.x + dx), y: Math.max(0, snap(s.y + dy)), w: 0, h: 0 }; n.w = s.x + s.w - n.x; n.h = s.y + s.h - n.y; break;
      case "end": n = { ...s, w: snap(s.w + dx), h: Math.max(-s.y, snap(s.h + dy)) }; break;
      default: {
        // Edges stretch one way (like Canva); corners both ways.
        const k = G.kind;
        const hx = k.includes("e") ? 1 : k.includes("w") ? -1 : 0;
        const hy = k.includes("s") ? 1 : k.includes("n") ? -1 : 0;
        let w = hx ? Math.max(MIN, s.w + hx * dx) : s.w;
        let h = hy ? Math.max(MIN, s.h + hy * dy) : s.h;
        const corner = hx !== 0 && hy !== 0;
        if (corner && keepsRatio(G.elKind) !== e.shiftKey) {
          // Same proportions on screen: grow by the larger of the two pulls.
          const f = Math.max((w * kx) / Math.max(1, s.w * kx), h / Math.max(1, s.h));
          w = Math.max(MIN, s.w * f); h = Math.max(MIN, s.h * f);
        } else { w = snap(w); h = snap(h); }
        w = Math.round(w); h = Math.round(h);
        n = { w, h, x: hx === -1 ? s.x + s.w - w : s.x, y: hy === -1 ? Math.max(0, s.y + s.h - h) : s.y };
      }
    }
    // Shift keeps lines horizontal, vertical or at 45°.
    if (e.shiftKey && (G.kind === "start" || G.kind === "end")) {
      const ang = Math.round(Math.atan2(n.h, n.w * kx) / (Math.PI / 4)) * (Math.PI / 4);
      const len = Math.hypot(n.w * kx, n.h);
      const w = Math.round((Math.cos(ang) * len) / kx), h = Math.round(Math.sin(ang) * len);
      if (G.kind === "end") n = { ...n, w, h }; else n = { x: s.x + s.w - w, y: s.y + s.h - h, w, h };
    }
    draftRef.current = { id: G.id, ...n };
    setDraft(draftRef.current);
  };
  const end = (e: RPointerEvent<Element>) => {
    const G = g.current;
    if (!G || e.pointerId !== G.pointerId) return;
    g.current = null;
    const d = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (d) updateEl(d.id, (el) => { el.x = d.x; el.y = d.y; el.w = d.w; el.h = d.h; });
  };
  const gestureProps = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };

  return (
    <div className={cx("el-layer", editing && "editing")} aria-label="Board elements">
      {elements.map((el) => {
        const geo = draft?.id === el.id ? { ...el, ...draft } : el;
        const isSel = editing && sel === el.id;
        return (
          <ElementView key={el.id} el={el} geo={geo} kx={kx} editing={editing} selected={isSel}
            z={isSel ? 49 : zRank.get(el.z) ?? 41} onDown={start} gesture={gestureProps} />
        );
      })}
      {editing && sel && (() => {
        const el = elements.find((x) => x.id === sel);
        if (!el) return null;
        const geo = draft?.id === el.id ? { ...el, ...draft } : el;
        return <Toolbar el={el} geo={geo} kx={kx} all={elements} />;
      })()}
    </div>
  );
}

type GestureProps = { onPointerMove: (e: RPointerEvent<Element>) => void; onPointerUp: (e: RPointerEvent<Element>) => void; onPointerCancel: (e: RPointerEvent<Element>) => void };

function ElementView({ el, geo, kx, editing, selected, z, onDown, gesture }: {
  el: BoardElement; geo: Geo; kx: number; editing: boolean; selected: boolean; z: number;
  onDown: (el: BoardElement, kind: Gesture["kind"]) => (e: RPointerEvent<Element>) => void; gesture: GestureProps;
}) {
  const color = elColor(el.color);
  if (isLine(el.kind)) {
    const sx = geo.x * kx, sy = geo.y, ex = (geo.x + geo.w) * kx, ey = geo.y + geo.h;
    const pad = 16;
    const left = Math.min(sx, ex) - pad, top = Math.min(sy, ey) - pad;
    const W = Math.abs(ex - sx) + 2 * pad, H = Math.abs(ey - sy) + 2 * pad;
    const a = { x: sx - left, y: sy - top }, b = { x: ex - left, y: ey - top };
    const head = (p: { x: number; y: number }, q: { x: number; y: number }) => {
      const ang = Math.atan2(p.y - q.y, p.x - q.x), L = 14, s = 0.45;
      return `${p.x},${p.y} ${p.x - L * Math.cos(ang - s)},${p.y - L * Math.sin(ang - s)} ${p.x - L * Math.cos(ang + s)},${p.y - L * Math.sin(ang + s)}`;
    };
    return (
      <>
        <svg className={cx("el-item el-line", selected && "selected")} data-el={el.id} data-kind={el.kind} width={W} height={H}
          style={{ left, top, zIndex: z, color }} aria-label={elementLabels[el.kind]} role="img">
          {editing && <line className="el-hit" x1={a.x} y1={a.y} x2={b.x} y2={b.y} onPointerDown={onDown(el, "move")} {...gesture} />}
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
          {(el.kind === "arrow" || el.kind === "double-arrow") && <polygon points={head(b, a)} fill="currentColor" />}
          {el.kind === "double-arrow" && <polygon points={head(a, b)} fill="currentColor" />}
        </svg>
        {selected && (["start", "end"] as const).map((k) => (
          <div key={k} className="el-handle round" data-handle={k} style={{ left: (k === "start" ? sx : ex) - 6, top: (k === "start" ? sy : ey) - 6, zIndex: 49 }}
            onPointerDown={onDown(el, k)} {...gesture} />
        ))}
      </>
    );
  }
  const left = geo.x * kx, top = geo.y, width = geo.w * kx, height = geo.h;
  return (
    <div className={cx("el-item", `el-${el.kind}`, selected && "selected")} data-el={el.id} data-kind={el.kind}
      style={{ left, top, width, [isTextual(el.kind) ? "minHeight" : "height"]: height, zIndex: z, color, background: el.kind === "note" ? noteBg(el.color) : undefined }}
      onPointerDown={editing ? onDown(el, "move") : undefined} {...(editing ? gesture : {})}>
      {isTextual(el.kind) ? <ElementText el={el} editing={editing} />
        : el.kind === "symbol" ? <Glyph glyph={el.glyph ?? "✓"} />
          : el.kind === "image" ? (el.image ? <img className="el-img" src={`/api/images/${el.image}`} alt="" draggable={false} /> : null)
          : <Shape kind={el.kind} />}
      {selected && (["nw", "ne", "sw", "se", "n", "s", "e", "w"] as const).map((k) => (
        <div key={k} className={`el-handle el-h-${k}`} data-handle={k} onPointerDown={onDown(el, k)} {...gesture} />
      ))}
    </div>
  );
}

/** A symbol drawn to fill its box: stretching the box stretches the symbol (like Canva). */
function Glyph({ glyph }: { glyph: string }) {
  return (
    <svg className="el-shape" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <text x="50" y="54" textAnchor="middle" dominantBaseline="central" fontSize="96" fill="currentColor">{glyph}</text>
    </svg>
  );
}

function Shape({ kind }: { kind: ElementKind }) {
  const p = { fill: "color-mix(in srgb, currentColor 18%, transparent)", stroke: "currentColor", strokeWidth: 2, vectorEffect: "non-scaling-stroke" as const };
  let shape;
  switch (kind) {
    case "ellipse": shape = <ellipse cx={50} cy={50} rx={49} ry={49} {...p} />; break;
    case "triangle": shape = <polygon points="50,1 99,99 1,99" {...p} />; break;
    case "diamond": shape = <polygon points="50,1 99,50 50,99 1,50" {...p} />; break;
    case "star": {
      const pts = Array.from({ length: 10 }, (_, i) => {
        const r = i % 2 ? 20 : 49, a = -Math.PI / 2 + (i * Math.PI) / 5;
        return `${50 + r * Math.cos(a)},${52 + r * Math.sin(a)}`;
      }).join(" ");
      shape = <polygon points={pts} {...p} />; break;
    }
    default: shape = <rect x={1} y={1} width={98} height={98} rx={4} {...p} />;
  }
  return <svg className="el-shape" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{shape}</svg>;
}

/** Text box / sticky note text: typed in normal mode (saved after a short pause and on blur), fixed in Edit layout. */
function ElementText({ el, editing }: { el: BoardElement; editing: boolean }) {
  const [v, setV] = useState(el.text ?? "");
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { if (!focused.current) setV(el.text ?? ""); }, [el.text]);
  const save = (text: string) => { clearTimeout(timer.current); if (text !== (el.text ?? "")) updateEl(el.id, (x) => { x.text = text; }); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <textarea
      className="el-input"
      aria-label={elementLabels[el.kind]}
      placeholder={editing ? elementLabels[el.kind] : "Type here"}
      value={v}
      readOnly={editing}
      tabIndex={editing ? -1 : 0}
      maxLength={20000}
      style={{ fontSize: el.fontSize ?? (el.kind === "note" ? 15 : 18), pointerEvents: editing ? "none" : undefined }}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; save(v); }}
      onChange={(e) => { const t = e.target.value; setV(t); clearTimeout(timer.current); timer.current = setTimeout(() => save(t), 600); }}
    />
  );
}

function Toolbar({ el, geo, kx, all }: { el: BoardElement; geo: Geo; kx: number; all: BoardElement[] }) {
  const x = Math.min(geo.x, geo.x + (isLine(el.kind) ? geo.w : 0)) * kx;
  const yTop = Math.min(geo.y, geo.y + (isLine(el.kind) ? geo.h : 0));
  const top = yTop > 44 ? yTop - 40 : Math.max(geo.y, geo.y + geo.h) + 12;
  const hasSize = isTextual(el.kind);
  const hasColour = el.kind !== "image";
  const size = el.fontSize ?? (el.kind === "note" ? 15 : 18);
  const [hex, setHex] = useState(el.color?.startsWith("#") ? el.color : "");
  return (
    <div className="el-toolbar" role="toolbar" aria-label={`${elementLabels[el.kind]} tools`} style={{ left: Math.max(0, x), top, zIndex: 49 }}
      onPointerDown={(e) => e.stopPropagation()}>
      {hasColour && <>
      <button className={cx("el-swatch", !el.color && "on")} data-tip="Text colour" aria-label="Colour: text colour" style={{ background: "var(--text)" }}
        onClick={() => updateEl(el.id, (e) => { delete e.color; })} />
      {sourceColors.map((c) => (
        <button key={c} className={cx("el-swatch", el.color === c && "on")} data-tip={c} aria-label={`Colour: ${c}`} style={{ background: `var(--source-${c})` }}
          onClick={() => updateEl(el.id, (e) => { e.color = c; })} />
      ))}
      <input className="input el-hex" aria-label="HEX colour" placeholder="#hex" value={hex} maxLength={7}
        onChange={(e) => { const v = e.target.value; setHex(v); if (/^#[0-9a-f]{6}$/i.test(v)) updateEl(el.id, (x) => { x.color = v.toLowerCase(); }); }} />
      </>}
      {el.kind === "symbol" && (
        <Select label="Symbol" className="el-glyph-pick" value={el.glyph ?? "✓"} onChange={(g) => updateEl(el.id, (x) => { x.glyph = g; })} options={symbolGlyphs.map((s) => ({ value: s, label: s }))} />
      )}
      {hasSize && <>
        <button className="icon-btn sm" aria-label="Smaller text" data-tip="Smaller text" onClick={() => updateEl(el.id, (x) => { x.fontSize = Math.max(8, size - 2); })}>A−</button>
        <span className="caption mono" data-testid="el-size">{size}</span>
        <button className="icon-btn sm" aria-label="Larger text" data-tip="Larger text" onClick={() => updateEl(el.id, (x) => { x.fontSize = Math.min(160, size + 2); })}>A+</button>
      </>}
      <button className="icon-btn sm" aria-label="Bring to front" data-tip="Bring to front" onClick={() => updateEl(el.id, (x, list) => { x.z = list.reduce((m, o) => Math.max(m, o.z), 0) + 1; })}><ArrowUpToLine size={14} /></button>
      <button className="icon-btn sm" aria-label="Send to back" data-tip="Send to back" onClick={() => updateEl(el.id, (x, list) => { x.z = list.reduce((m, o) => Math.min(m, o.z), 0) - 1; })}><ArrowDownToLine size={14} /></button>
      <button className="icon-btn sm" aria-label="Duplicate" data-tip="Duplicate" onClick={() => {
        const id = `el-${uid(8)}`;
        store.update("layout", (l) => { l.elements = [...(l.elements ?? []), { ...el, id, x: el.x + 24, y: el.y + 24, z: all.reduce((m, o) => Math.max(m, o.z), 0) + 1 }]; });
        selectElement(id);
      }}><Copy size={14} /></button>
      <button className="icon-btn sm c-red" aria-label="Delete element" data-tip="Delete (Del)" onClick={() => removeEl(el.id)}><Trash2 size={14} /></button>
    </div>
  );
}
