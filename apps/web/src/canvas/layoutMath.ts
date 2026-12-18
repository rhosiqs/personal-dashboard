import { DESKTOP_REF, TABLET_REF, minSizes, newWidgetSizes, tabOf, tabsOf, type Layout, type LayoutItem, type WidgetType } from "@pd/shared";

export type Mode = "desktop" | "tablet" | "phone";
export const GAP = 16;
export const MARGIN = 24;
/** Positions and sizes are rounded to this grid on drop and resize. */
export const GRID = 4;

export function modeFor(width: number): Mode {
  if (width >= 1200) return "desktop";
  if (width >= 640) return "tablet";
  return "phone";
}
export const refWidth = (m: Mode) => (m === "desktop" ? DESKTOP_REF : TABLET_REF);

/** Scale factor for positions and widths; never above 1. There is no lower floor: the board always fits the window. */
export function scaleFor(mode: Mode, viewport: number) {
  return Math.min(1, viewport / refWidth(mode));
}

export type Box = { x: number; y: number; w: number; h: number };
export type Rect = Box & { i: string; z: number };

export function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const snap = (v: number) => Math.round(v / GRID) * GRID;

/**
 * Push boxes down until none overlaps an earlier one. Boxes are taken top to bottom, then left to right;
 * a box only ever moves down, so the vertical order is kept.
 */
export function resolveOverlapsDown<T extends Box & { i: string }>(boxes: T[], fixedId?: string): T[] {
  const order = [...boxes].sort((a, b) => (a.i === fixedId ? -1 : b.i === fixedId ? 1 : a.y - b.y || a.x - b.x));
  const placed: T[] = [];
  for (const b of order) {
    const box = { ...b };
    for (let guard = 0; guard < 500; guard++) {
      const hit = placed.filter((p) => overlaps(box, p));
      if (!hit.length) break;
      box.y = Math.max(...hit.map((p) => p.y + p.h)) + GAP;
    }
    placed.push(box);
  }
  return boxes.map((b) => placed.find((p) => p.i === b.i)!);
}

/** Keep a box inside [MARGIN, width - MARGIN] horizontally and y >= MARGIN; width shrinks to fit, never below min. */
export function clampBox(b: Box, width: number, minW: number, margin = MARGIN): Box {
  const maxW = Math.max(minW, width - 2 * margin);
  const w = Math.min(Math.max(b.w, minW), maxW);
  const x = Math.min(Math.max(b.x, margin), Math.max(margin, width - margin - w));
  return { x, y: Math.max(margin, b.y), w, h: b.h };
}

type Work = Rect & { ox: number; ow: number; minW: number };

/** Layout gaps (16 px or less) stay as they are; larger empty space scales with the layout. */
const gapAt = (g: number, sp: number) => (g <= GAP + 0.5 ? g : g * sp);

function rowsOverlap(a: Box, b: Box) { return a.y < b.y + b.h && b.y < a.y + a.h; }

/** One horizontal pass at scale sp: scale x and w, keep minimum widths, keep the stored gaps, keep right edges lined up. */
function layoutAt(items: LayoutItem[], sp: number, typeOf: (id: string) => WidgetType | undefined, canvasW: number, ref: number) {
  const ws: Work[] = items.map((it) => {
    const t = typeOf(it.i);
    const minW = t ? minSizes[t].w : 40;
    return { i: it.i, z: it.z, y: it.y, h: it.h, ox: it.x, ow: it.w, minW, x: MARGIN + (it.x - MARGIN) * sp, w: Math.max(it.w * sp, minW) };
  });
  const sorted = [...ws].sort((a, b) => a.ox - b.ox);
  const byKey = (f: (w: Work) => number) => {
    const m = new Map<number, Work[]>();
    for (const w of ws) { const k = Math.round(f(w)); m.set(k, [...(m.get(k) ?? []), w]); }
    return [...m.values()].filter((g) => g.length > 1);
  };
  const sameLeft = byKey((w) => w.ox);
  const sameRight = byKey((w) => w.ox + w.ow);
  for (let pass = 0; pass < 12; pass++) {
    let changed = false;
    // Push right: a widget never comes closer to its left neighbour than the stored gap (16 px stays 16 px).
    for (const a of sorted) {
      for (const b of sorted) {
        if (b === a || b.ox < a.ox + a.ow - 0.5 || !rowsOverlap(a, b)) continue;
        const nx = a.x + a.w + gapAt(b.ox - (a.ox + a.ow), sp);
        if (nx > b.x + 0.01) { b.x = nx; changed = true; }
      }
    }
    // Columns stay columns: widgets that shared a left edge, or a right edge, still do.
    for (const g of sameLeft) {
      const x = Math.max(...g.map((w) => w.x));
      for (const w of g) if (w.x < x - 0.01) { w.x = x; changed = true; }
    }
    for (const g of sameRight) {
      const r = Math.max(...g.map((w) => w.x + w.w));
      for (const w of g) if (w.x + w.w < r - 0.01) { w.w = r - w.x; changed = true; }
    }
    if (!changed) break;
  }
  const maxRight = ws.reduce((m, r) => Math.max(m, r.x + r.w), 0);
  // Stretch: a widget that sat flush against a right neighbour (or the right margin) still does.
  for (const a of sorted) {
    const right = sorted.filter((b) => b !== a && b.ox >= a.ox + a.ow - 0.5 && rowsOverlap(a, b) && b.ox - (a.ox + a.ow) <= GAP + 0.5);
    if (right.length) {
      const edge = Math.min(...right.map((b) => b.x - (b.ox - (a.ox + a.ow))));
      a.w = Math.max(a.w, edge - a.x);
    } else if (a.ox + a.ow >= ref - MARGIN - 0.5) {
      a.w = Math.max(a.w, canvasW - MARGIN - a.x);
    }
  }
  return { ws, maxRight };
}

/**
 * Rendered rects on a canvas `canvasW` wide (reference width `ref`). x and w scale (heights and text stay 100 %),
 * widths never go below the widget minimum, gaps and alignment are kept, and nothing passes the right edge:
 * the scale is lowered until the widest row fits. Returns null when even that cannot fit (the caller then stacks
 * the widgets in one column).
 */
export function renderRects(items: LayoutItem[], s: number, typeOf: (id: string) => WidgetType | undefined, canvasW: number, ref = canvasW / Math.max(s, 1e-6)): (Rect[] & { scale: number }) | null {
  const limit = canvasW - MARGIN + 0.5;
  let best = layoutAt(items, s, typeOf, canvasW, ref);
  let used = s;
  if (best.maxRight > limit) {
    let lo = 0.02, hi = s;
    if (layoutAt(items, lo, typeOf, canvasW, ref).maxRight > limit) return null;
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2;
      if (layoutAt(items, mid, typeOf, canvasW, ref).maxRight <= limit) lo = mid; else hi = mid;
    }
    best = layoutAt(items, lo, typeOf, canvasW, ref);
    used = lo;
  }
  const out = best.ws.map(({ i, z, x, y, w, h }) => ({ i, z, x: Math.round(x), y, w: Math.round(Math.min(w, canvasW - MARGIN - x)), h }));
  return Object.assign(resolveOverlapsDown(out), { scale: used });
}

/**
 * Stored layout repair: every item inside the reference canvas, on the grid, at least its minimum size,
 * and no two items overlapping. Returns the same array when nothing changed.
 */
export function normalizeItems(items: LayoutItem[], ref: number, typeOf: (id: string) => WidgetType | undefined, fixedId?: string): LayoutItem[] {
  const fixed = items.map((it) => {
    const t = typeOf(it.i);
    const m = t ? minSizes[t] : { w: 40, h: 40 };
    const c = clampBox({ x: snap(it.x), y: snap(it.y), w: snap(it.w), h: Math.max(m.h, snap(it.h)) }, ref, m.w);
    return { ...it, ...c };
  });
  const out = resolveOverlapsDown(fixed, fixedId);
  const same = out.every((o, k) => ["x", "y", "w", "h"].every((p) => o[p as keyof Box] === items[k][p as keyof Box]));
  return same ? items : out;
}

/**
 * Place `moving` at the free spot nearest to where it was dropped (no overlap with `others`),
 * searching outward on the grid. Falls back to below everything.
 */
export function nearestFreeSpot(moving: Box, others: Box[], ref: number, minW: number): Box {
  const b = clampBox(moving, ref, minW);
  const fits = (x: number, y: number) => {
    // Keep the 16 px gap to every other widget, so a drop lines up instead of touching.
    const c = { x: x - GAP + 0.5, y: y - GAP + 0.5, w: b.w + 2 * GAP - 1, h: b.h + 2 * GAP - 1 };
    return x >= MARGIN && x + b.w <= ref - MARGIN && y >= MARGIN && !others.some((o) => overlaps(c, o));
  };
  if (fits(b.x, b.y)) return b;
  let best: { x: number; y: number; d: number } | null = null;
  const step = GRID * 2;
  const R = 1200;
  // Candidate x/y: the current spot, plus positions flush against other boxes (with the 16 px gap).
  const xs = new Set<number>([b.x]);
  const ys = new Set<number>([b.y]);
  for (const o of others) { xs.add(o.x + o.w + GAP); xs.add(o.x - GAP - b.w); xs.add(o.x); ys.add(o.y + o.h + GAP); ys.add(o.y - GAP - b.h); ys.add(o.y); }
  for (let dx = -R; dx <= R; dx += step) xs.add(b.x + dx);
  for (let dy = -R; dy <= R; dy += step) ys.add(b.y + dy);
  for (const x of xs) for (const y of ys) {
    if (!fits(x, y)) continue;
    const d = Math.hypot(x - b.x, y - b.y);
    if (!best || d < best.d) best = { x, y, d };
  }
  if (best) return { ...b, x: best.x, y: best.y };
  const bottom = others.reduce((m, o) => Math.max(m, o.y + o.h), 0);
  return { ...b, x: MARGIN, y: bottom + GAP };
}

/**
 * Fit a dropped widget into the free space where it was dropped: it keeps its spot and gives up width or height
 * (never below its minimum) so it no longer touches its neighbours (16 px gap). Null when the space is too small.
 */
export function fitInPlace(drop: Box, others: Box[], ref: number, min: { w: number; h: number }): Box | null {
  const b = clampBox(drop, ref, min.w);
  let L = MARGIN, R = ref - MARGIN, T = MARGIN, B = Infinity;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const near = (o: Box, c: Box) => o.x < c.x + c.w + GAP && c.x < o.x + o.w + GAP && o.y < c.y + c.h + GAP && c.y < o.y + o.h + GAP;
  let cur: Box = { ...b };
  for (let pass = 0; pass < 8; pass++) {
    const hits = others.filter((o) => near(o, cur));
    if (!hits.length) break;
    for (const o of hits) {
      const ox = Math.min(cur.x + cur.w, o.x + o.w) - Math.max(cur.x, o.x);
      const oy = Math.min(cur.y + cur.h, o.y + o.h) - Math.max(cur.y, o.y);
      const beside = ox < oy;
      if (beside) { if (o.x + o.w / 2 < cx) L = Math.max(L, o.x + o.w + GAP); else R = Math.min(R, o.x - GAP); }
      else { if (o.y + o.h / 2 < cy) T = Math.max(T, o.y + o.h + GAP); else B = Math.min(B, o.y - GAP); }
    }
    const w = Math.min(b.w, R - L), h = Math.min(b.h, B - T);
    if (w < min.w || h < min.h) return null;
    const x = Math.max(L, Math.min(b.x, R - w)), y = Math.max(T, Math.min(b.y, B - h));
    cur = { x: snap(x), y: snap(y), w: Math.floor(w / GRID) * GRID, h: Math.floor(h / GRID) * GRID };
    if (cur.x < L) cur.x += GRID;
    if (cur.y < T) cur.y += GRID;
  }
  if (cur.w < min.w || cur.h < min.h) return null;
  if (cur.x < MARGIN || cur.x + cur.w > ref - MARGIN) return null;
  return others.some((o) => near(o, { x: cur.x + 0.5, y: cur.y + 0.5, w: cur.w - 1, h: cur.h - 1 })) ? null : cur;
}

/**
 * Drop with pushing (push first, shrink only if pushing cannot make room). The dropped widget stays where
 * it was dropped at its full size; every widget it lands on moves out of the way along the shortest way out
 * (right, left, down or up), and pushes what it then hits the same way, keeping 16 px gaps. Null when a push
 * would cross the left, right or top edge.
 */
export function pushDrop<T extends Box & { i: string }>(items: T[], id: string, drop: Box, ref: number): T[] | null {
  const pos = new Map(items.map((it) => [it.i, { ...it }]));
  const me = pos.get(id);
  if (!me) return null;
  Object.assign(me, drop);
  if (me.x < MARGIN - 0.5 || me.x + me.w > ref - MARGIN + 0.5 || me.y < MARGIN - 0.5) return null;
  const sideOf = new Map<string, Side>();
  const queue = [id];
  for (let guard = 0; queue.length && guard < 5000; guard++) {
    const aid = queue.shift()!;
    const a = pos.get(aid)!;
    for (const o of pos.values()) {
      if (o.i === aid || o.i === id || !overlaps(a, o)) continue;
      let opts: { side: Side; to: number; shift: number }[] = [
        { side: "down", to: a.y + a.h + GAP, shift: a.y + a.h + GAP - o.y },
        { side: "right", to: a.x + a.w + GAP, shift: a.x + a.w + GAP - o.x },
        { side: "left", to: a.x - GAP - o.w, shift: o.x + o.w + GAP - a.x },
        { side: "up", to: a.y - GAP - o.h, shift: o.y + o.h + GAP - a.y },
      ];
      if (aid !== id) opts = opts.filter((p) => p.side === sideOf.get(aid));
      opts = opts.filter((p) => (p.side === "right" ? p.to + o.w <= ref - MARGIN + 0.5 : p.side === "left" || p.side === "up" ? p.to >= MARGIN - 0.5 : true));
      if (!opts.length) return null;
      const pick = opts.reduce((b, c) => (c.shift < b.shift - 0.5 ? c : b));
      if (pick.side === "right" || pick.side === "left") o.x = pick.to; else o.y = pick.to;
      sideOf.set(o.i, pick.side);
      queue.push(o.i);
    }
  }
  const out = items.map((it) => pos.get(it.i)!);
  for (const b of out) if (b.x < MARGIN - 0.5 || b.x + b.w > ref - MARGIN + 0.5 || b.y < MARGIN - 0.5) return null;
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) if (overlaps(out[i], out[j])) return null;
  return out;
}

/**
 * Last resort for a drop: the widget lands where it was dropped (below anything that starts above it there),
 * and the widgets it lands on move down, with the ones under them.
 */
export function dropPush<T extends Box & { i: string }>(items: T[], id: string, drop: Box, ref: number, minW: number): T[] {
  const others = items.filter((o) => o.i !== id);
  const b = clampBox({ ...drop, x: snap(drop.x), y: snap(drop.y) }, ref, minW);
  for (let guard = 0; guard < 50; guard++) {
    const above = others.filter((o) => o.x < b.x + b.w && b.x < o.x + o.w && o.y < b.y && o.y + o.h + GAP > b.y);
    if (!above.length) break;
    b.y = Math.max(...above.map((o) => o.y + o.h + GAP));
  }
  const placed = items.map((it) => (it.i === id ? { ...it, ...b } : it));
  return resolveOverlapsDown(placed, id);
}

/** After a resize: shrink the new box back until it no longer overlaps; keeps the anchored side fixed. */
export function fitResize(prev: Box, next: Box, others: Box[], ref: number, min: { w: number; h: number }): Box {
  let b = clampBox(next, ref, min.w);
  b = { ...b, h: Math.max(min.h, b.h) };
  if (!others.some((o) => overlaps(b, o))) return b;
  const leftFixed = b.x === prev.x;
  const topFixed = b.y === prev.y;
  for (const o of others) {
    if (!overlaps(b, o)) continue;
    // Trim along the axis that was being changed.
    const growW = b.w > prev.w, growH = b.h > prev.h;
    if (growW && leftFixed && o.x >= prev.x + prev.w - 1) b.w = Math.max(min.w, o.x - GAP - b.x);
    else if (growW && !leftFixed && o.x + o.w <= prev.x + 1) { const r = b.x + b.w; b.x = o.x + o.w + GAP; b.w = Math.max(min.w, r - b.x); }
    if (overlaps(b, o) && growH && topFixed && o.y >= prev.y + prev.h - 1) b.h = Math.max(min.h, o.y - GAP - b.y);
    else if (overlaps(b, o) && growH && !topFixed && o.y + o.h <= prev.y + 1) { const bt = b.y + b.h; b.y = o.y + o.h + GAP; b.h = Math.max(min.h, bt - b.y); }
  }
  return others.some((o) => overlaps(b, o)) ? prev : b;
}

export type Side = "right" | "left" | "down" | "up";

/**
 * Resize `id` to `cand` and push whatever it runs into out of the way, in the resize direction
 * (dir = [dX, dY], as -1/0/1 per axis). Pushed widgets push the next ones the same way. Returns null when
 * that would put anything past the canvas margins (left, right or top) or leave an overlap.
 */
export function pushLayout<T extends Box & { i: string }>(items: T[], id: string, cand: Box, dir: [number, number], ref: number): T[] | null {
  const orig = new Map(items.map((it) => [it.i, it]));
  const pos = new Map(items.map((it) => [it.i, { ...it }]));
  const me = pos.get(id);
  if (!me) return null;
  Object.assign(me, cand);
  const first: Side[] = [];
  if (dir[0] === 1) first.push("right");
  if (dir[0] === -1) first.push("left");
  if (dir[1] === 1) first.push("down");
  if (dir[1] === -1) first.push("up");
  const sideOf = new Map<string, Side>();
  const queue = [id];
  for (let guard = 0; queue.length && guard < 5000; guard++) {
    const aid = queue.shift()!;
    const a = pos.get(aid)!, oa = orig.get(aid)!;
    const allowed = aid === id ? first : [sideOf.get(aid)!];
    for (const o of pos.values()) {
      if (o.i === aid || o.i === id) continue;
      const oo = orig.get(o.i)!;
      const rows = a.y < o.y + o.h && o.y < a.y + a.h;
      const cols = a.x < o.x + o.w && o.x < a.x + a.w;
      const opts: { side: Side; to: number; shift: number }[] = [];
      if (oo.x >= oa.x + oa.w - 0.5 && rows) { const g = Math.min(GAP, oo.x - (oa.x + oa.w)); const to = a.x + a.w + g; if (o.x < to) opts.push({ side: "right", to, shift: to - o.x }); }
      if (oo.x + oo.w <= oa.x + 0.5 && rows) { const g = Math.min(GAP, oa.x - (oo.x + oo.w)); const to = a.x - g - o.w; if (o.x > to) opts.push({ side: "left", to, shift: o.x - to }); }
      if (oo.y >= oa.y + oa.h - 0.5 && cols) { const g = Math.min(GAP, oo.y - (oa.y + oa.h)); const to = a.y + a.h + g; if (o.y < to) opts.push({ side: "down", to, shift: to - o.y }); }
      if (oo.y + oo.h <= oa.y + 0.5 && cols) { const g = Math.min(GAP, oa.y - (oo.y + oo.h)); const to = a.y - g - o.h; if (o.y > to) opts.push({ side: "up", to, shift: o.y - to }); }
      if (!opts.length) continue;
      // Only push along the direction of the resize; a widget that is only close (not hit) diagonally stays.
      let use = opts.filter((p) => allowed.includes(p.side));
      if (!use.length) {
        if (!overlaps(a, o)) continue;
        use = opts;
      }
      // Diagonal hits: only push if both projections overlap, then along the shorter way.
      const pick = use.reduce((b, c) => (c.shift < b.shift ? c : b));
      if (pick.side === "right" || pick.side === "left") o.x = pick.to; else o.y = pick.to;
      sideOf.set(o.i, pick.side);
      queue.push(o.i);
    }
  }
  const out = items.map((it) => pos.get(it.i)!);
  for (const b of out) {
    if (b.x < MARGIN - 0.5 || b.x + b.w > ref - MARGIN + 0.5 || b.y < MARGIN - 0.5) return null;
  }
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) if (overlaps(out[i], out[j])) return null;
  return out;
}

/**
 * Resize with pushing. If the full resize cannot be done (a pushed widget would pass the right edge, the
 * left margin or the top), the resize stops at the largest size that still fits.
 */
export function pushResize<T extends Box & { i: string }>(items: T[], id: string, prev: Box, cand: Box, dir: [number, number], ref: number): T[] {
  const full = pushLayout(items, id, cand, dir, ref);
  if (full) return full;
  const box = (w: number, h: number): Box => ({ w, h, x: dir[0] === -1 ? prev.x + prev.w - w : prev.x, y: dir[1] === -1 ? prev.y + prev.h - h : prev.y });
  /** Largest value between `from` and `to` (on the grid) for which `make(v)` still fits. */
  const search = (from: number, to: number, make: (v: number) => Box): { v: number; out: T[] | null } => {
    let lo = 0, hi = 1, v = from, out: T[] | null = null;
    for (let k = 0; k < 16; k++) {
      const mid = (lo + hi) / 2;
      const val = snap(from + (to - from) * mid);
      const r = pushLayout(items, id, make(val), dir, ref);
      if (r) { lo = mid; v = val; out = r; } else hi = mid;
    }
    return { v, out };
  };
  // Each axis on its own, so a blocked width does not also stop the height (and the other way round); keep the bigger result.
  const tries: { area: number; out: T[] }[] = [];
  for (const order of ["wh", "hw"] as const) {
    let w = prev.w, h = prev.h, out: T[] | null = null;
    for (const axis of order) {
      if (axis === "w" && cand.w !== prev.w) { const r = search(prev.w, cand.w, (v) => box(v, h)); if (r.out) { w = r.v; out = r.out; } }
      if (axis === "h" && cand.h !== prev.h) { const r = search(prev.h, cand.h, (v) => box(w, v)); if (r.out) { h = r.v; out = r.out; } }
    }
    if (out) tries.push({ area: w * h, out });
  }
  if (!tries.length) return items;
  return tries.reduce((b2, c) => (c.area > b2.area ? c : b2)).out;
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
  const tabs = tabsOf(l);
  for (const key of ["desktop", "tablet"] as const) {
    const ref = key === "desktop" ? 1920 : 1024;
    for (const w of l.widgets) {
      if (!l.layouts[key].some((it) => it.i === w.id)) {
        const m = minSizes[w.type];
        const size = newWidgetSizes[w.type] ?? { w: Math.max(m.w, 360), h: Math.max(m.h, 240) };
        // Only widgets on the same board tab take up room.
        const tab = tabOf(w, tabs);
        const spot = firstFreeSpot(l.layouts[key].filter((it) => { const o = l.widgets.find((x) => x.id === it.i); return o?.visible && tabOf(o, tabs) === tab; }), size.w, size.h, ref);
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

/** Put a widget on a tab: at its old spot if that is free there, else the nearest free spot among that tab's widgets. */
export function placeOnTab(l: Layout, id: string, tab: string): void {
  const tabs = tabsOf(l);
  const w = l.widgets.find((x) => x.id === id);
  if (!w) return;
  w.tab = tab;
  for (const key of ["desktop", "tablet"] as const) {
    const ref = key === "desktop" ? DESKTOP_REF : TABLET_REF;
    const it = l.layouts[key].find((x) => x.i === id);
    if (!it) continue;
    const others = l.layouts[key].filter((x) => {
      if (x.i === id) return false;
      const o = l.widgets.find((y) => y.id === x.i);
      return o?.visible && tabOf(o, tabs) === tab;
    });
    Object.assign(it, nearestFreeSpot(it, others, ref, minSizes[w.type].w));
  }
}
