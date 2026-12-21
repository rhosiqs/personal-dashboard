import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { MoveableManagerInterface } from "react-moveable";
import Moveable from "react-moveable";
import { minSizes, tabOf, tabsOf, type Layout, type LayoutItem, type Widget } from "@pd/shared";
import { store, useDoc } from "../lib/store";
import { WidgetFrame, type FrameActions } from "./WidgetFrame";
import { placeOnTab, clampBox, dropPush, fitInPlace, pushDrop, GRID, pushResize, layoutKey, MARGIN, normalizeItems, overlaps, refWidth, renderRects, scaleFor, GAP, type Box, type Mode, type Rect } from "./layoutMath";
import { WidgetBody } from "../widgets/registry";
import { clampN, cx } from "../lib/util";
import { useActiveTab } from "../app/tabs";
import { addImageFiles, ElementsLayer } from "./Elements";
import { usePan } from "../lib/pan";
import { copyWidgetTo } from "./copyWidget";

type Draft = { id: string; x: number; y: number; w: number; h: number };

export function useViewport() {
  const [w, setW] = useState(() => document.documentElement.clientWidth);
  useEffect(() => {
    const on = () => setW(document.documentElement.clientWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return w;
}

export function Board({ mode, editing, viewport }: { mode: Mode; editing: boolean; viewport: number }) {
  const layout = useDoc("layout");
  const [fullscreenId, setFullscreenId] = useState<string | null>(null);

  // Full screen: Esc exits; leaving browser fullscreen exits too.
  useEffect(() => {
    if (!fullscreenId) return;
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setFullscreenId(null); };
    const fs = () => { if (!document.fullscreenElement) { widgetOwnsFs.current = false; setFullscreenId(null); } };
    document.addEventListener("keydown", key);
    document.addEventListener("fullscreenchange", fs);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("fullscreenchange", fs); document.body.style.overflow = ""; };
  }, [fullscreenId]);
  // Only leave browser full screen if a widget entered it; the whole-page full screen stays on.
  const widgetOwnsFs = useRef(false);
  useEffect(() => {
    if (!fullscreenId && widgetOwnsFs.current && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    if (!fullscreenId) widgetOwnsFs.current = false;
  }, [fullscreenId]);

  const toggleFullscreen = useCallback((id: string) => {
    setFullscreenId((cur) => {
      if (cur === id) return null;
      if (!document.fullscreenElement) {
        widgetOwnsFs.current = true;
        document.documentElement.requestFullscreen?.().catch(() => undefined);
      }
      return id;
    });
  }, []);

  const active = useActiveTab();
  const tabs = tabsOf(layout);
  // Only the widgets on the board tab shown now.
  const visible = layout.widgets.filter((w) => w.visible && tabOf(w, tabs) === active);
  const actionsFor = (w: Widget): FrameActions => ({
    ...makeActions(w, mode, () => toggleFullscreen(w.id)),
    moveTo: tabs.length > 1 ? { tabs: tabs.filter((t) => t.id !== active), move: (tab) => store.update("layout", (l) => { placeOnTab(l, w.id, tab); }) } : undefined,
    copyTo: { tabs: tabs.map((t) => (t.id === active ? { ...t, name: `${t.name || "Untitled"} (this tab)` } : t)), copy: (tab) => { copyWidgetTo(w, tab); store.showToast({ text: `Copied ${w.title}` }); } },
  });

  if (mode === "phone") return <PhoneStack widgets={visible} layout={layout} editing={editing} fullscreenId={fullscreenId} actionsFor={actionsFor} viewport={viewport} />;
  return <FreeBoard mode={mode} layout={layout} widgets={visible} editing={editing} viewport={viewport} fullscreenId={fullscreenId} actionsFor={actionsFor} tab={active} />;
}

export function makeActions(w: Widget, mode: Mode, toggleFullscreen: () => void): FrameActions {
  const key = layoutKey(mode);
  const upd = (fn: (l: Layout) => void) => store.update("layout", (l) => { fn(l); });
  // Any widget type can be added any number of times; the originals (id === type) can only be hidden.
  const isExtra = w.id !== w.type;
  return {
    hide: () => upd((l) => { l.widgets.find((x) => x.id === w.id)!.visible = false; }),
    toggleCollapse: () => upd((l) => { const x = l.widgets.find((y) => y.id === w.id)!; x.collapsed = !x.collapsed; }),
    toggleFullscreen,
    rename: (title) => upd((l) => { l.widgets.find((x) => x.id === w.id)!.title = title.slice(0, 80); }),
    fitHeight: (h) => upd((l) => {
      const it = l.layouts[key].find((x) => x.i === w.id);
      if (it) it.h = Math.max(minSizes[w.type].h, Math.ceil(h));
    }),
    bringToFront: () => upd((l) => {
      const items = l.layouts[key]; const it = items.find((x) => x.i === w.id);
      if (it) it.z = items.reduce((m, x) => Math.max(m, x.z), 0) + 1;
    }),
    sendToBack: () => upd((l) => {
      const items = l.layouts[key]; const it = items.find((x) => x.i === w.id);
      if (it) { items.forEach((x) => { x.z += 1; }); it.z = 0; }
    }),
    remove: isExtra ? () => {
      upd((l) => {
        l.widgets = l.widgets.filter((x) => x.id !== w.id);
        l.layouts.desktop = l.layouts.desktop.filter((x) => x.i !== w.id);
        l.layouts.tablet = l.layouts.tablet.filter((x) => x.i !== w.id);
        l.layouts.phoneOrder = l.layouts.phoneOrder.filter((x) => x !== w.id);
      });
      if (w.type === "timer" || w.type === "stopwatch") void store.track(fetch(`/api/timers/${encodeURIComponent(w.id)}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "delete" }) }));
      if (w.type === "notes") store.update("notes", (d) => { d.notes = d.notes.filter((n) => n.widgetId !== w.id); });
      if (w.type === "quicklinks") store.update("quicklinks", (d) => { d.groups = d.groups.filter((g) => g.widgetId !== w.id); });
      if (w.type === "projects") store.update("projects", (d) => { d.projects = d.projects.filter((p) => p.widgetId !== w.id); });
      if (w.type === "journal") store.update("journal", (d) => { d.entries = d.entries.filter((e) => e.widgetId !== w.id); });
    } : undefined,
  };
}

function setConfigFor(id: string) {
  return (patch: Record<string, unknown>) => store.update("layout", (l) => {
    const w = l.widgets.find((x) => x.id === id);
    if (w) w.config = { ...w.config, ...patch };
  });
}

function FreeBoard({ mode, layout, widgets, editing, viewport, fullscreenId, actionsFor, tab }: {
  mode: Mode; layout: Layout; widgets: Widget[]; editing: boolean; viewport: number; fullscreenId: string | null;
  actionsFor: (w: Widget) => FrameActions; tab: string;
}) {
  const key = layoutKey(mode);
  const ref = refWidth(mode);
  const s = scaleFor(mode, viewport);
  const typeOf = useCallback((id: string) => layout.widgets.find((w) => w.id === id)?.type, [layout.widgets]);
  const visibleIds = new Set(widgets.map((w) => w.id));
  const items = layout.layouts[key].filter((it) => visibleIds.has(it.i));
  const boardW = Math.round(ref * s);
  /** While resizing: the whole layout as it would be saved (the resized widget plus everything it pushed). */
  const [pushed, setPushed] = useState<LayoutItem[] | null>(null);
  const shown = pushed ?? items;
  const computed = useMemo(() => renderRects(shown, s, typeOf, boardW, ref), [shown, s, typeOf, boardW, ref]);
  const rects = computed ?? [];
  // Stacking order by rank (1, 2, 3 …), never the raw saved z: repeated "Bring to front" can push z past the
  // top bar (z-index 50) and widgets would then cover it and its menus.
  const zRank = useMemo(() => {
    const zs = [...new Set(items.map((it) => it.z))].sort((a, b) => a - b);
    return new Map(zs.map((z, i) => [z, Math.min(40, i + 1)]));
  }, [items]);
  const zOf = (z: number) => zRank.get(z) ?? 1;
  /** Effective horizontal scale (lower than s when minimum widths had to be made room for). */
  const sx = computed?.scale ?? s;

  // Repair the stored layout once: inside the canvas, on the grid, no overlaps.
  useEffect(() => {
    if (pushed) return;
    const fixed = normalizeItems(items, ref, typeOf);
    if (fixed === items) return;
    store.update("layout", (l) => {
      l.layouts[key] = l.layouts[key].map((it) => fixed.find((f) => f.i === it.i) ?? it);
    });
  }, [items, ref, typeOf, key, pushed]);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const resizing = useRef<{ id: string; dir: [number, number]; px: number; py: number; st: LayoutItem; sx: number; pointerId: number } | null>(null);
  const pushedRef = useRef<LayoutItem[] | null>(null);
  const moveables = useRef(new Map<string, MoveableManagerInterface>());
  const setDraft = (u: Draft | null | ((d: Draft | null) => Draft | null)) => {
    const next = typeof u === "function" ? u(draftRef.current) : u;
    draftRef.current = next;
    setDraftState(next);
  };
  const [alt, setAlt] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const whiteboard = tabsOf(layout).find((t) => t.id === tab)?.kind === "whiteboard" && mode === "desktop";
  usePan(wrapRef, { enabled: whiteboard });
  const els = useRef(new Map<string, HTMLDivElement>());
  const heads = useRef(new Map<string, HTMLDivElement>());
  const [, force] = useState(0);
  useLayoutEffect(() => { force((n) => n + 1); }, [editing, widgets.length]);

  useEffect(() => {
    const d = (e: globalThis.KeyboardEvent) => setAlt(e.altKey);
    window.addEventListener("keydown", d); window.addEventListener("keyup", d);
    return () => { window.removeEventListener("keydown", d); window.removeEventListener("keyup", d); };
  }, []);

  const tabElements = useMemo(() => (layout.elements ?? []).filter((e) => e.tab === tab), [layout.elements, tab]);
  const elementsBottom = tabElements.reduce((m, e) => Math.max(m, e.y, e.y + e.h), 0);
  const elementsRight = tabElements.reduce((m, e) => Math.max(m, e.x, e.x + e.w), 0);
  const boardH = Math.max(elementsBottom, rects.reduce((m, r) => Math.max(m, r.y + (layout.widgets.find((w) => w.id === r.i)?.collapsed ? 46 : r.h)), 0)) + 24 + (editing ? 240 : 0);

  const snapGrid = (v: number) => Math.round(v / GRID) * GRID;
  const MARGIN_REF = MARGIN;

  /** Where a dragged widget lands, as the whole layout to save (see the steps below). */
  const planMove = (id: string, next: Box): LayoutItem[] | null => {
    const cur = rects.find((r) => r.i === id);
    const t = typeOf(id);
    const stored = items.find((x) => x.i === id);
    if (!cur || !t || !stored) return null;
    const m = minSizes[t];
    const others: Box[] = items.filter((x) => x.i !== id);
    const cand: Box = { x: snapGrid(stored.x + (next.x - cur.x) / sx), y: snapGrid(Math.max(0, stored.y + (next.y - cur.y))), w: stored.w, h: stored.h };
    const put = (b: Box) => items.map((it) => (it.i === id ? { ...it, ...b } : it));
    const at = clampBox(cand, ref, m.w);
    // 1. Free where it was dropped: done. 2. Push the widgets it lands on out of the way.
    // 3. Only if pushing cannot make room: shrink into the free space (not below the minimum). 4. Push down.
    if (!others.some((o) => overlaps(at, o))) return put(at);
    const pushed = pushDrop(items, id, at, ref);
    if (pushed) return pushed;
    const fit = fitInPlace(cand, others, ref, m);
    if (fit) return put(fit);
    return dropPush(items, id, cand, ref, m.w);
  };

  /** Rendered box -> stored box on the reference canvas, never overlapping another widget. */
  const commit = (id: string, next: Box, kind: "move" | "resize" | "nudge") => {
    const cur = rects.find((r) => r.i === id)!;
    const t = typeOf(id)!;
    const m = minSizes[t];
    const stored = items.find((x) => x.i === id)!;
    const others: Box[] = items.filter((x) => x.i !== id);
    const toRef = (v: number) => v / sx;
    let cand: Box = {
      x: snapGrid(stored.x + toRef(next.x - cur.x)),
      y: snapGrid(Math.max(0, stored.y + (next.y - cur.y))),
      w: next.w !== cur.w ? snapGrid(Math.max(m.w, stored.w + toRef(next.w - cur.w))) : stored.w,
      h: next.h !== cur.h ? snapGrid(Math.max(m.h, next.h)) : stored.h,
    };
    if (kind === "resize") {
      const dir: [number, number] = [next.w !== cur.w ? 1 : 0, next.h !== cur.h ? 1 : 0];
      savePushed(pushResize(items, id, stored, clampBox(cand, ref, m.w), dir, ref));
      return true;
    }
    if (kind === "nudge") {
      cand = clampBox(cand, ref, m.w);
      if (others.some((o) => overlaps(cand, o))) return false;
    } else {
      const plan = planMove(id, next);
      if (plan) savePushed(plan);
      return true;
    }
    store.update("layout", (l) => {
      const it = l.layouts[key].find((x) => x.i === id)!;
      Object.assign(it, cand);
      const top = l.layouts[key].reduce((mx, x) => (x === it ? mx : Math.max(mx, x.z)), 0);
      if (it.z <= top) it.z = top + 1;
    });
    return true;
  };

  const savePushed = (next: LayoutItem[]) => {
    store.update("layout", (l) => {
      l.layouts[key] = l.layouts[key].map((it) => {
        const n = next.find((x) => x.i === it.i);
        return n ? { ...it, x: n.x, y: n.y, w: n.w, h: n.h } : it;
      });
    });
  };

  // Resize from any edge or corner. The handles belong to the widget's own box, so they cannot drift.
  const onResizeDown = (id: string, dir: [number, number]) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const st = items.find((x) => x.i === id);
    if (!st) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    bringToFront(id);
    resizing.current = { id, dir, px: e.clientX, py: e.clientY, st: { ...st }, sx, pointerId: e.pointerId };
    pushedRef.current = items;
    setPushed(items);
  };
  const onResizeMove = (e: PointerEvent<HTMLDivElement>) => {
    const R = resizing.current;
    if (!R || e.pointerId !== R.pointerId) return;
    const t = typeOf(R.id);
    if (!t) return;
    const m = minSizes[t];
    const { st, dir } = R;
    const dx = (e.clientX - R.px) / R.sx, dy = e.clientY - R.py;
    let rawW = dir[0] === 1 ? st.w + dx : dir[0] === -1 ? st.w - dx : st.w;
    let rawH = dir[1] === 1 ? st.h + dy : dir[1] === -1 ? st.h - dy : st.h;
    if (!e.altKey) {
      // Snap the moving edge to other widgets' edges and to the 16 px gap next to them (6 screen px).
      const others = items.filter((x) => x.i !== R.id);
      const xs = others.flatMap((o) => [o.x, o.x + o.w, o.x - GAP, o.x + o.w + GAP]).concat([MARGIN_REF, ref - MARGIN_REF]);
      const ys = others.flatMap((o) => [o.y, o.y + o.h, o.y - GAP, o.y + o.h + GAP]);
      const near = (v: number, list: number[], tol: number) => { const c = list.reduce((b, c2) => (Math.abs(c2 - v) < Math.abs(b - v) ? c2 : b), Infinity); return Math.abs(c - v) <= tol ? c : null; };
      const tx = 6 / R.sx;
      if (dir[0] === 1) { const c = near(st.x + rawW, xs, tx); if (c !== null) rawW = c - st.x; }
      if (dir[0] === -1) { const c = near(st.x + st.w - rawW, xs, tx); if (c !== null) rawW = st.x + st.w - c; }
      if (dir[1] === 1) { const c = near(st.y + rawH, ys, 6); if (c !== null) rawH = c - st.y; }
      if (dir[1] === -1) { const c = near(st.y + st.h - rawH, ys, 6); if (c !== null) rawH = st.y + st.h - c; }
    }
    const w = snapGrid(Math.min(ref - 2 * MARGIN_REF, Math.max(m.w, rawW)));
    const h = snapGrid(Math.max(m.h, rawH));
    const cand: Box = { w, h, x: dir[0] === -1 ? st.x + st.w - w : st.x, y: dir[1] === -1 ? st.y + st.h - h : st.y };
    const next = pushResize(items, R.id, st, cand, dir, ref);
    pushedRef.current = next;
    setPushed(next);
  };
  const onResizeUp = (e: PointerEvent<HTMLDivElement>) => {
    const R = resizing.current;
    if (!R || e.pointerId !== R.pointerId) return;
    resizing.current = null;
    const next = pushedRef.current;
    pushedRef.current = null;
    if (next && next !== items) savePushed(next);
    setPushed(null);
  };

  // Moveable keeps its own copy of the box; tell it whenever the layout moved anything.
  useLayoutEffect(() => { moveables.current.forEach((m) => m.updateRect()); });

  /** Moveable writes inline styles directly; put the rendered values back so React stays in charge. */
  const resetStyle = (el: HTMLElement, id: string) => {
    const r = rects.find((x) => x.i === id);
    if (!r) return;
    el.style.left = `${r.x}px`; el.style.top = `${r.y}px`; el.style.width = `${r.w}px`; el.style.height = `${r.h}px`; el.style.transform = "";
  };

  const bringToFront = (id: string) => {
    const it = items.find((x) => x.i === id);
    const top = items.reduce((m, x) => Math.max(m, x.z), 0);
    if (it && it.z < top) store.update("layout", (l) => { l.layouts[key].find((x) => x.i === id)!.z = top + 1; });
  };

  const onKey = (id: string) => (e: KeyboardEvent<HTMLDivElement>) => {
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = dirs[e.key];
    if (!d || e.target !== e.currentTarget) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const r = rects.find((x) => x.i === id)!;
    const t = typeOf(id)!;
    if (e.altKey) commit(id, { x: r.x, y: r.y, w: Math.max(minSizes[t].w, r.w + d[0] * step), h: Math.max(minSizes[t].h, r.h + d[1] * step) }, "resize");
    else commit(id, { x: Math.max(0, r.x + d[0] * step), y: Math.max(0, r.y + d[1] * step), w: r.w, h: r.h }, "nudge");
    const live = document.getElementById("layout-live");
    if (live) live.textContent = `${typeOf(id)} at x ${Math.round(r.x + d[0] * step)}, y ${Math.round(r.y + d[1] * step)}`;
  };

  const gapGuides = (id: string) => {
    const v: number[] = [0, Math.round(boardW / 2), boardW];
    const h: number[] = [0];
    for (const r of rects) {
      if (r.i === id) continue;
      v.push(r.x - GAP, r.x + r.w + GAP);
      h.push(r.y - GAP, r.y + r.h + GAP);
    }
    return { v, h };
  };

  const overlapNow = false;
  // While dragging: where the widget will land (and what it will push), shown as a dashed outline.
  const ghost = useMemo(() => {
    if (!draft || resizing.current) return null;
    const plan = planMove(draft.id, draft);
    if (!plan) return null;
    const rr = renderRects(plan, s, typeOf, boardW, ref);
    return rr?.find((r) => r.i === draft.id) ?? null;
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  // Whiteboard-style images: drop image files on the board, or paste one (not while typing in a field).
  const [dropping, setDropping] = useState(false);
  const kxEl = boardW / 1920;
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=true], .cm-editor")) return;
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (!files.length) return;
      e.preventDefault();
      void addImageFiles(files, tab, kxEl);
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [tab, kxEl]);
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  const dropProps = {
    onDragOver: (e: React.DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; if (!dropping) setDropping(true); },
    onDragLeave: (e: React.DragEvent) => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDropping(false);
      const r = boardRef.current!.getBoundingClientRect();
      void addImageFiles(Array.from(e.dataTransfer.files), tab, kxEl, { x: (e.clientX - r.left) / kxEl, y: e.clientY - r.top });
    },
  };

  // Too narrow for this free layout even at its smallest scale: one column, like a phone.
  if (!computed) return <PhoneStack widgets={widgets} layout={layout} editing={editing} fullscreenId={fullscreenId} actionsFor={actionsFor} viewport={viewport} />;

  return (
    <div ref={wrapRef} className={cx("board-wrap", whiteboard && "whiteboard")}>
      <div ref={boardRef} className={cx("board", editing && "editing", dropping && "dropping")} data-kx={kxEl} data-whiteboard={whiteboard ? "1" : undefined}
        style={whiteboard
          // A whiteboard reaches two windows past its furthest content in both directions, so there is room to pan into.
          ? { width: Math.max(boardW, elementsRight * kxEl) + 2 * window.innerWidth, height: boardH + 2 * window.innerHeight }
          : { width: boardW, height: boardH }} {...dropProps}>
        {dropping && <div className="drop-hint" aria-hidden>Drop images to add them to this board</div>}
        {widgets.map((w) => {
          const r = rects.find((x) => x.i === w.id);
          if (!r) return null;
          const fs = fullscreenId === w.id;
          const live = draft?.id === w.id ? draft : r;
          return (
            <WidgetFrame
              key={w.id}
              widget={w}
              frameRef={(el) => { if (el) els.current.set(w.id, el); else els.current.delete(w.id); }}
              headRef={(el) => { if (el) heads.current.set(w.id, el); else heads.current.delete(w.id); }}
              className={cx(draft?.id === w.id && "dragging", draft?.id === w.id && overlapNow && "overlap")}
              style={{
                left: r.x, top: r.y, width: r.w, height: w.collapsed ? 46 : r.h, zIndex: draft?.id === w.id ? 900 : zOf(r.z),
                minWidth: minSizes[w.type].w, minHeight: w.collapsed ? 0 : minSizes[w.type].h,
              }}
              ctx={{ widget: w, width: fs ? window.innerWidth : live.w, height: fs ? window.innerHeight : live.h, fullscreen: fs, mode, editing, setConfig: setConfigFor(w.id) }}
              actions={actionsFor(w)}
              onPointerDownCapture={editing ? () => bringToFront(w.id) : undefined}
              onHeadKeyDown={onKey(w.id)}
            >
              <WidgetBody type={w.type} />
            </WidgetFrame>
          );
        })}
        {editing && !fullscreenId && widgets.map((w) => {
          const target = els.current.get(w.id);
          const handle = heads.current.get(w.id);
          if (!target || !handle) return null;
          const g = gapGuides(w.id);
          const others = widgets.filter((x) => x.id !== w.id).map((x) => els.current.get(x.id)).filter(Boolean) as HTMLElement[];
          return (
            <Moveable
              key={`mv-${w.id}`}
              ref={(m) => { if (m) moveables.current.set(w.id, m as unknown as MoveableManagerInterface); else moveables.current.delete(w.id); }}
              target={target}
              dragTarget={handle}
              container={boardRef.current}
              draggable
              origin={false}
              snappable={!alt}
              snapThreshold={6}
              snapGap
              isDisplaySnapDigit
              isDisplayInnerSnapDigit={false}
              snapDirections={{ left: true, right: true, top: true, bottom: true, center: true, middle: true }}
              elementSnapDirections={{ left: true, right: true, top: true, bottom: true, center: true, middle: true }}
              elementGuidelines={others}
              verticalGuidelines={g.v}
              horizontalGuidelines={g.h}
              maxSnapElementGuidelineDistance={2000}
              maxSnapElementGapDistance={120}
              snapDigit={0}
              hideDefaultLines
              onDragStart={() => { const r = rects.find((x) => x.i === w.id)!; setDraft({ id: w.id, x: r.x, y: r.y, w: r.w, h: r.h }); }}
              onDrag={(e) => {
                const x = Math.max(0, e.left), y = Math.max(0, e.top);
                e.target.style.left = `${x}px`; e.target.style.top = `${y}px`;
                setDraft((d) => (d ? { ...d, x, y } : d));
              }}
              onDragEnd={(e) => { const d = draftRef.current; resetStyle(e.target as HTMLElement, w.id); if (d) commit(w.id, d, "move"); setDraft(null); }}
            />
          );
        })}
        {editing && !fullscreenId && widgets.map((w) => {
          if (w.collapsed) return null;
          const r = rects.find((x) => x.i === w.id);
          if (!r) return null;
          const live = draft?.id === w.id ? draft : r;
          const dirs: [string, [number, number]][] = [["n", [0, -1]], ["s", [0, 1]], ["e", [1, 0]], ["w", [-1, 0]], ["nw", [-1, -1]], ["ne", [1, -1]], ["sw", [-1, 1]], ["se", [1, 1]]];
          return (
            <div key={`rh-${w.id}`} className={cx("rh-box", resizing.current?.id === w.id && "active")} style={{ left: live.x, top: live.y, width: live.w, height: live.h, zIndex: (resizing.current?.id === w.id || draft?.id === w.id ? 900 : zOf(r.z)) + 1 }}>
              {dirs.map(([n, d]) => (
                <div key={n} className={`rh rh-${n}`} data-dir={n} onPointerDown={onResizeDown(w.id, d)} onPointerMove={onResizeMove} onPointerUp={onResizeUp} onPointerCancel={onResizeUp} />
              ))}
            </div>
          );
        })}
        {resizing.current && (() => { const r = rects.find((x) => x.i === resizing.current!.id); return r ? <div className="readout" style={{ left: r.x, top: r.y + r.h + 6 }}>{Math.round(r.w / sx)} × {Math.round(r.h)}</div> : null; })()}
        {ghost && <div className="drop-ghost" style={{ left: ghost.x, top: ghost.y, width: ghost.w, height: ghost.h }} aria-hidden />}
        {draft && (
          <div className={cx("readout", overlapNow && "overlap")} style={{ left: draft.x, top: draft.y + draft.h + 6 }}>
            x {Math.round(draft.x / sx)}  y {Math.round(draft.y)} · {Math.round(draft.w)} × {Math.round(draft.h)}
          </div>
        )}
        {!fullscreenId && <ElementsLayer elements={tabElements} kx={kxEl} editing={editing} />}
        <div id="layout-live" className="sr-only" aria-live="polite" />
      </div>
    </div>
  );
}

function PhoneStack({ widgets, layout, editing, fullscreenId, actionsFor, viewport }: {
  widgets: Widget[]; layout: Layout; editing: boolean; fullscreenId: string | null; actionsFor: (w: Widget) => FrameActions; viewport: number;
}) {
  const order = layout.layouts.phoneOrder;
  const sorted = [...widgets].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const [drag, setDrag] = useState<{ id: string; startY: number; dy: number } | null>(null);
  const els = useRef(new Map<string, HTMLDivElement>());
  // Clock, Timer and Stopwatch get a height from the phone's width, so their digits are sized for the
  // screen (they had no height, and the digits came out tiny next to the date and buttons; 2026-12-21).
  const pw = viewport - 24;
  const phoneHeights: Record<string, number> = {
    notes: 492, notebook: 576, calendar: 408, journal: 460,
    clock: Math.round(clampN(pw * 0.5, 170, 260)), timer: Math.round(clampN(pw * 0.6, 200, 300)), stopwatch: Math.round(clampN(pw * 0.62, 210, 310)),
  };

  const onDown = (id: string) => (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ id, startY: e.clientY, dy: 0 });
  };
  const onMove = (e: PointerEvent) => { if (drag) setDrag({ ...drag, dy: e.clientY - drag.startY }); };
  const onUp = () => {
    if (!drag) return;
    const el = els.current.get(drag.id);
    if (el) {
      const mid = el.getBoundingClientRect().top + el.offsetHeight / 2 + drag.dy;
      const ids = sorted.map((w) => w.id).filter((id) => id !== drag.id);
      let idx = ids.length;
      for (let i = 0; i < ids.length; i++) {
        const r = els.current.get(ids[i])!.getBoundingClientRect();
        if (mid < r.top + r.height / 2) { idx = i; break; }
      }
      ids.splice(idx, 0, drag.id);
      const hidden = order.filter((id) => !ids.includes(id));
      store.update("layout", (l) => { l.layouts.phoneOrder = [...ids, ...hidden]; });
    }
    setDrag(null);
  };

  return (
    <div className={cx("board phone", editing && "editing")} onPointerMove={onMove} onPointerUp={onUp}>
      {sorted.map((w) => {
        const fs = fullscreenId === w.id;
        // Calendar in Day or Week grows to the full day on a phone, so the page (not the grid) scrolls.
        const h = w.type === "calendar" && w.config.view && w.config.view !== "agenda" ? undefined : phoneHeights[w.type];
        return (
          <WidgetFrame
            key={w.id}
            widget={w}
            frameRef={(el) => { if (el) els.current.set(w.id, el); }}
            className={cx(drag?.id === w.id && "dragging")}
            style={{ height: w.collapsed ? 46 : h, minHeight: w.collapsed ? 0 : h ? undefined : minSizes[w.type].h, transform: drag?.id === w.id ? `translateY(${drag.dy}px)` : undefined, zIndex: drag?.id === w.id ? 10 : undefined }}
            ctx={{ widget: w, width: fs ? window.innerWidth : viewport - 24, height: fs ? window.innerHeight : h ?? 0, fullscreen: fs, mode: "phone", editing, setConfig: setConfigFor(w.id) }}
            actions={actionsFor(w)}
            onHeadPointerDown={onDown(w.id)}
          >
            <WidgetBody type={w.type} />
          </WidgetFrame>
        );
      })}
    </div>
  );
}

export type { Rect, LayoutItem };
