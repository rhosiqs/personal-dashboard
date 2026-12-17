import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import Moveable from "react-moveable";
import { minSizes, type Layout, type LayoutItem, type Widget } from "@pd/shared";
import { store, useDoc } from "../lib/store";
import { WidgetFrame, type FrameActions } from "./WidgetFrame";
import { clampBox, fitResize, GRID, layoutKey, nearestFreeSpot, normalizeItems, overlaps, refWidth, renderRects, scaleFor, GAP, type Box, type Mode, type Rect } from "./layoutMath";
import { WidgetBody } from "../widgets/registry";
import { cx } from "../lib/util";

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

  const visible = layout.widgets.filter((w) => w.visible);
  const actionsFor = (w: Widget): FrameActions => makeActions(w, mode, () => toggleFullscreen(w.id));

  if (mode === "phone") return <PhoneStack widgets={visible} layout={layout} editing={editing} fullscreenId={fullscreenId} actionsFor={actionsFor} viewport={viewport} />;
  return <FreeBoard mode={mode} layout={layout} widgets={visible} editing={editing} viewport={viewport} fullscreenId={fullscreenId} actionsFor={actionsFor} />;
}

function pointerXY(ev: unknown): { x: number; y: number } | null {
  const e = ev as { clientX?: number; clientY?: number; touches?: { clientX: number; clientY: number }[] } | null;
  if (!e) return null;
  if (typeof e.clientX === "number") return { x: e.clientX, y: e.clientY! };
  const t = e.touches?.[0];
  return t ? { x: t.clientX, y: t.clientY } : null;
}

export function makeActions(w: Widget, mode: Mode, toggleFullscreen: () => void): FrameActions {
  const key = layoutKey(mode);
  const upd = (fn: (l: Layout) => void) => store.update("layout", (l) => { fn(l); });
  const isExtra = !["clock", "calendar", "month", "tasks", "quicklinks", "notes", "projects", "journal", "timer", "stopwatch", "notebook"].includes(w.id);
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
    } : undefined,
  };
}

function setConfigFor(id: string) {
  return (patch: Record<string, unknown>) => store.update("layout", (l) => {
    const w = l.widgets.find((x) => x.id === id);
    if (w) w.config = { ...w.config, ...patch };
  });
}

function FreeBoard({ mode, layout, widgets, editing, viewport, fullscreenId, actionsFor }: {
  mode: Mode; layout: Layout; widgets: Widget[]; editing: boolean; viewport: number; fullscreenId: string | null;
  actionsFor: (w: Widget) => FrameActions;
}) {
  const key = layoutKey(mode);
  const ref = refWidth(mode);
  const s = scaleFor(mode, viewport);
  const typeOf = useCallback((id: string) => layout.widgets.find((w) => w.id === id)?.type, [layout.widgets]);
  const visibleIds = new Set(widgets.map((w) => w.id));
  const items = layout.layouts[key].filter((it) => visibleIds.has(it.i));
  const boardW = Math.round(ref * s);
  const computed = useMemo(() => renderRects(items, s, typeOf, boardW, ref), [items, s, typeOf, boardW, ref]);
  const rects = computed ?? [];
  /** Effective horizontal scale (lower than s when minimum widths had to be made room for). */
  const sx = computed?.scale ?? s;

  // Repair the stored layout once: inside the canvas, on the grid, no overlaps.
  useEffect(() => {
    const fixed = normalizeItems(items, ref, typeOf);
    if (fixed === items) return;
    store.update("layout", (l) => {
      l.layouts[key] = l.layouts[key].map((it) => fixed.find((f) => f.i === it.i) ?? it);
    });
  }, [items, ref, typeOf, key]);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const resizeStart = useRef<Box | null>(null);
  const resizePointer = useRef<{ x: number; y: number } | null>(null);
  const setDraft = (u: Draft | null | ((d: Draft | null) => Draft | null)) => {
    const next = typeof u === "function" ? u(draftRef.current) : u;
    draftRef.current = next;
    setDraftState(next);
  };
  const [alt, setAlt] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLDivElement>());
  const heads = useRef(new Map<string, HTMLDivElement>());
  const [, force] = useState(0);
  useLayoutEffect(() => { force((n) => n + 1); }, [editing, widgets.length]);

  useEffect(() => {
    const d = (e: globalThis.KeyboardEvent) => setAlt(e.altKey);
    window.addEventListener("keydown", d); window.addEventListener("keyup", d);
    return () => { window.removeEventListener("keydown", d); window.removeEventListener("keyup", d); };
  }, []);

  const boardH = rects.reduce((m, r) => Math.max(m, r.y + (layout.widgets.find((w) => w.id === r.i)?.collapsed ? 46 : r.h)), 0) + 24 + (editing ? 240 : 0);

  const snapGrid = (v: number) => Math.round(v / GRID) * GRID;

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
    if (kind === "resize") cand = fitResize(stored, cand, others, ref, m);
    else if (kind === "nudge") {
      cand = clampBox(cand, ref, m.w);
      if (others.some((o) => overlaps(cand, o))) return false;
    } else cand = nearestFreeSpot(cand, others, ref, m.w);
    store.update("layout", (l) => {
      const it = l.layouts[key].find((x) => x.i === id)!;
      Object.assign(it, cand);
      const top = l.layouts[key].reduce((mx, x) => (x === it ? mx : Math.max(mx, x.z)), 0);
      if (it.z <= top) it.z = top + 1;
    });
    return true;
  };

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

  const overlapNow = draft ? rects.some((r) => r.i !== draft.id && overlaps(r, draft)) : false;

  // Too narrow for this free layout even at its smallest scale: one column, like a phone.
  if (!computed) return <PhoneStack widgets={widgets} layout={layout} editing={editing} fullscreenId={fullscreenId} actionsFor={actionsFor} viewport={viewport} />;

  return (
    <div className="board-wrap">
      <div ref={boardRef} className={cx("board", editing && "editing")} style={{ width: boardW, height: boardH }}>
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
                left: r.x, top: r.y, width: r.w, height: w.collapsed ? 46 : r.h, zIndex: draft?.id === w.id ? 900 : r.z,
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
              target={target}
              dragTarget={handle}
              container={boardRef.current}
              draggable
              resizable={!w.collapsed}
              renderDirections={w.collapsed ? [] : ["n", "s", "e", "w", "nw", "ne", "sw", "se"]}
              edge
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
              onResizeStart={(e) => { const r = rects.find((x) => x.i === w.id)!; resizeStart.current = r; resizePointer.current = pointerXY(e.inputEvent); setDraft({ id: w.id, x: r.x, y: r.y, w: r.w, h: r.h }); }}
              onResize={(e) => {
                const m = minSizes[w.type];
                // Size from the pointer: Moveable's own width/height are unreliable for absolutely positioned targets.
                const p0 = resizePointer.current, p1 = pointerXY(e.inputEvent);
                const st0 = resizeStart.current;
                if (!p0 || !p1 || !st0) return;
                const dx = p1.x - p0.x, dy = p1.y - p0.y;
                const [dX, dY] = e.direction;
                let rawW = dX === 1 ? st0.w + dx : dX === -1 ? st0.w - dx : st0.w;
                let rawH = dY === 1 ? st0.h + dy : dY === -1 ? st0.h - dy : st0.h;
                if (!alt) {
                  // Snap the moving edge to other widgets' edges (6 px), like the drag guides.
                  const xs = rects.filter((r) => r.i !== w.id).flatMap((r) => [r.x, r.x + r.w, r.x - GAP, r.x + r.w + GAP]).concat([0, boardW]);
                  const ys = rects.filter((r) => r.i !== w.id).flatMap((r) => [r.y, r.y + r.h, r.y - GAP, r.y + r.h + GAP]);
                  const near = (v: number, list: number[]) => list.reduce((b, c) => (Math.abs(c - v) < Math.abs(b - v) ? c : b), Infinity);
                  if (dX === 1) { const t = near(st0.x + rawW, xs); if (Math.abs(t - (st0.x + rawW)) <= 6) rawW = t - st0.x; }
                  if (dX === -1) { const t = near(st0.x + st0.w - rawW, xs); if (Math.abs(t - (st0.x + st0.w - rawW)) <= 6) rawW = st0.x + st0.w - t; }
                  if (dY === 1) { const t = near(st0.y + rawH, ys); if (Math.abs(t - (st0.y + rawH)) <= 6) rawH = t - st0.y; }
                  if (dY === -1) { const t = near(st0.y + st0.h - rawH, ys); if (Math.abs(t - (st0.y + st0.h - rawH)) <= 6) rawH = st0.y + st0.h - t; }
                }
                const width = Math.max(m.w, rawW), height = Math.max(m.h, rawH);
                // Left and top handles keep the opposite edge where it was.
                const st = st0;
                const x = e.direction[0] === -1 ? Math.max(0, st.x + st.w - width) : st.x;
                const y = e.direction[1] === -1 ? Math.max(0, st.y + st.h - height) : st.y;
                e.target.style.width = `${width}px`; e.target.style.height = `${height}px`;
                e.target.style.left = `${x}px`; e.target.style.top = `${y}px`; e.target.style.transform = "";
                setDraft((d) => (d ? { ...d, x, y, w: width, h: height } : d));
              }}
              onResizeEnd={(e) => { const d = draftRef.current; resetStyle(e.target as HTMLElement, w.id); if (d) commit(w.id, d, "resize"); setDraft(null); }}
            />
          );
        })}
        {draft && (
          <div className={cx("readout", overlapNow && "overlap")} style={{ left: draft.x, top: draft.y + draft.h + 6 }}>
            x {Math.round(draft.x / sx)}  y {Math.round(draft.y)} · {Math.round(draft.w)} × {Math.round(draft.h)}
          </div>
        )}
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
  const phoneHeights: Record<string, number> = { notes: 492, notebook: 576, calendar: 408, journal: 460 };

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
        const h = phoneHeights[w.type];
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
