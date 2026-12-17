import { DESKTOP_REF, TABLET_REF, minSizes, type Layout, type LayoutItem, type WidgetType } from "@pd/shared";

export type Mode = "desktop" | "tablet" | "phone";
export const GAP = 16;
export const MARGIN = 24;

export function modeFor(width: number): Mode {
  if (width >= 1200) return "desktop";
  if (width >= 640) return "tablet";
  return "phone";
}
export const refWidth = (m: Mode) => (m === "desktop" ? DESKTOP_REF : TABLET_REF);

/** Scale factor: positions and widths only; never above 1, never below 0.6 (SPEC 2.1). */
export function scaleFor(mode: Mode, viewport: number) {
  return Math.max(0.6, Math.min(1, viewport / refWidth(mode)));
}

export type Rect = { i: string; x: number; y: number; w: number; h: number; z: number };

/**
 * Rendered rects: x·s and max(w·s, min width); y and h unchanged.
 * A widget clamped to its minimum pushes the widgets on its right (overlapping rows) along.
 */
export function renderRects(items: LayoutItem[], s: number, typeOf: (id: string) => WidgetType | undefined): Rect[] {
  const out = items.map((it) => {
    const t = typeOf(it.i);
    const minW = t ? minSizes[t].w : 40;
    return { i: it.i, x: it.x * s, y: it.y, w: Math.max(it.w * s, minW), h: it.h, z: it.z, ox: it.x, ow: it.w };
  });
  if (s < 1) {
    const sorted = [...out].sort((a, b) => a.ox - b.ox);
    for (const a of sorted) {
      for (const b of sorted) {
        if (b === a || b.ox < a.ox + a.ow - 0.5) continue; // b must start right of a's original right edge
        const rowOverlap = b.y < a.y + a.h && a.y < b.y + b.h;
        if (!rowOverlap) continue;
        const gap = (b.ox - (a.ox + a.ow)) * s;
        b.x = Math.max(b.x, a.x + a.w + gap);
      }
    }
  }
  return out.map(({ i, x, y, w, h, z }) => ({ i, x: Math.round(x), y, w: Math.round(w), h, z }));
}

export function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** First free spot (scan top-left to bottom-right on a 16 px step) for a w×h box on the reference canvas. */
export function firstFreeSpot(items: LayoutItem[], w: number, h: number, ref: number): { x: number; y: number } {
  const maxY = items.reduce((m, it) => Math.max(m, it.y + it.h), 0);
  for (let y = MARGIN; y <= maxY + GAP; y += GAP) {
    for (let x = MARGIN; x + w <= ref - MARGIN; x += GAP) {
      const box = { x: x - GAP / 2, y: y - GAP / 2, w: w + GAP, h: h + GAP };
      if (!items.some((it) => overlaps(box, it))) return { x, y };
    }
  }
  return { x: MARGIN, y: maxY + GAP };
}

export function layoutKey(mode: Mode): "desktop" | "tablet" { return mode === "tablet" ? "tablet" : "desktop"; }

/** Make sure every visible widget has an item in both free layouts and a phone slot. */
export function ensureItems(layout: Layout): Layout {
  const l = structuredClone(layout);
  for (const key of ["desktop", "tablet"] as const) {
    const ref = key === "desktop" ? 1920 : 1024;
    for (const w of l.widgets) {
      if (!l.layouts[key].some((it) => it.i === w.id)) {
        const m = minSizes[w.type];
        const size = { w: Math.max(m.w, 360), h: Math.max(m.h, 240) };
        const spot = firstFreeSpot(l.layouts[key].filter((it) => l.widgets.find((x) => x.id === it.i)?.visible), size.w, size.h, ref);
        const z = l.layouts[key].reduce((mx, it) => Math.max(mx, it.z), 0) + 1;
        l.layouts[key].push({ i: w.id, ...spot, ...size, z });
      }
    }
    l.layouts[key] = l.layouts[key].filter((it) => l.widgets.some((w) => w.id === it.i));
  }
  for (const w of l.widgets) if (!l.layouts.phoneOrder.includes(w.id)) l.layouts.phoneOrder.push(w.id);
  l.layouts.phoneOrder = l.layouts.phoneOrder.filter((id) => l.widgets.some((w) => w.id === id));
  return l;
}
