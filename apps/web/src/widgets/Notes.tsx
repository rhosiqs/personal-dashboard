import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { sourceColors, type Note, type NoteColor } from "@pd/shared";
import { Check, Palette, Pin, PinOff, Plus, StickyNote, Trash2 } from "lucide-react";
import { useWidget } from "../canvas/context";
import { HeaderActions } from "../canvas/WidgetFrame";
import { store, useDoc } from "../lib/store";
import { Markdown, toggleTaskInSource } from "../lib/markdown";
import { EmptyState, Popover } from "../ui/ui";
import { cx, uid } from "../lib/util";
import { usePan } from "../lib/pan";

const MIN_W = 120, MIN_H = 80;

export function Notes() {
  const { widget, width, height, fullscreen, mode } = useWidget();
  // Phone: notes stack in one column (no free positions), so a swipe scrolls the page.
  const stacked = mode === "phone" && !fullscreen;
  const all = useDoc("notes").notes;
  const notes = all.filter((n) => n.widgetId === widget.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  // Pan the board (middle drag or Shift + right drag); notes past the edge are reached by panning or scrolling.
  usePan(boardRef, { enabled: !stacked });
  // Unlimited panning (2026-12-21): the board always reaches one more screen past what is shown and
  // past the furthest note, so it keeps growing to the right and down as you pan.
  const [view, setView] = useState({ x: 0, y: 0 });
  useEffect(() => {
    const el = boardRef.current;
    if (!el || stacked) return;
    let raf = 0;
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setView({ x: el.scrollLeft, y: el.scrollTop })); };
    el.addEventListener("scroll", on, { passive: true });
    return () => { el.removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, [stacked]);
  const boardW = fullscreen ? window.innerWidth : width - 2;
  const boardH = fullscreen ? window.innerHeight - 44 : height - 46;

  const patch = (id: string, p: Partial<Note>, touch = true) => store.update("notes", (d) => {
    const n = d.notes.find((x) => x.id === id);
    if (n) Object.assign(n, p, touch ? { updatedAt: new Date().toISOString() } : {});
  });
  const topZ = () => all.reduce((m, n) => Math.max(m, n.z), 0);
  const front = (id: string) => { const n = all.find((x) => x.id === id); if (n && n.z < topZ()) patch(id, { z: topZ() + 1 }, false); };

  const add = () => {
    const now = new Date().toISOString();
    const k = notes.length % 8;
    // New notes start in the part of the board that is shown now.
    const ox = boardRef.current?.scrollLeft ?? 0, oy = boardRef.current?.scrollTop ?? 0;
    const n: Note = {
      id: uid(), widgetId: widget.id, body: "", color: "yellow", x: Math.round(ox) + 16 + k * 24, y: Math.round(oy) + 16 + k * 24, w: 200, h: 160,
      z: topZ() + 1, pinned: false, createdAt: now, updatedAt: now,
    };
    store.update("notes", (d) => { d.notes.push(n); });
    setEditingId(n.id);
  };

  const remove = (n: Note) => {
    store.update("notes", (d) => { d.notes = d.notes.filter((x) => x.id !== n.id); });
    setEditingId(null);
    store.showToast({ text: "Note deleted", action: { label: "Undo", run: () => { store.update("notes", (d) => { d.notes.push(n); }); store.dismissToast(); } }, ttl: 5000 });
  };

  return (
    <>
      <HeaderActions>
        <button className="icon-btn sm" aria-label="New note" data-tip="New note" onClick={add}><Plus size={16} /></button>
      </HeaderActions>
      <div ref={boardRef} className={cx("notes-board scroll", stacked && "stacked")}>
        {!stacked && (
          <div className="notes-spacer" aria-hidden style={{
            width: Math.max(view.x + boardW, ...notes.map((n) => n.x + n.w)) + boardW,
            height: Math.max(view.y + boardH, ...notes.map((n) => n.y + n.h)) + boardH,
          }} />
        )}
        {notes.length === 0 && <EmptyState icon={<StickyNote size={24} />} title="No notes" help="Notes are Markdown. Drag them anywhere on this board." action={<button className="btn" onClick={add}><Plus size={14} />New note</button>} />}
        {(stacked ? [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.y - b.y || a.x - b.x) : notes).map((n) => (
          <NoteView key={n.id} note={n} stacked={stacked} editing={editingId === n.id} boardW={boardW} boardH={boardH}
            onEdit={() => { front(n.id); setEditingId(n.id); }} onDone={() => setEditingId((e) => (e === n.id ? null : e))}
            onFront={() => front(n.id)} patch={(p, touch) => patch(n.id, p, touch)} onDelete={() => remove(n)} />
        ))}
      </div>
    </>
  );
}

function NoteView({ note, stacked, editing, boardW, boardH, onEdit, onDone, onFront, patch, onDelete }: {
  note: Note; stacked?: boolean; editing: boolean; boardW: number; boardH: number; onEdit: () => void; onDone: () => void; onFront: () => void;
  patch: (p: Partial<Note>, touch?: boolean) => void; onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [palette, setPalette] = useState(false);
  const gesture = useRef<{ kind: "move" | "resize"; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number; moved: boolean } | null>(null);

  // Click outside renders the note again.
  useEffect(() => {
    if (!editing) return;
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(t) && !t.closest(".popover")) onDone();
    };
    const t = setTimeout(() => document.addEventListener("pointerdown", down), 0);
    return () => { clearTimeout(t); document.removeEventListener("pointerdown", down); };
  }, [editing, onDone]);

  // Positions past the edge are clamped into view on render, not changed in data.
  // Height follows the text (grows and shrinks); only the width is set by hand (2026-12-18).
  void boardH;
  const base = live ?? { x: note.x, y: note.y, w: note.w, h: note.h };
  // Notes keep their place; a note past the right edge is reached by panning, not squeezed onto the edge
  // (squeezing stacked several notes on top of each other, out of reach).
  void boardW;
  const w = Math.max(MIN_W, base.w);
  const x = Math.max(0, base.x);
  const y = Math.max(0, base.y);

  const start = (kind: "move" | "resize") => (e: RPointerEvent) => {
    if (e.button !== 0 || stacked) return;
    const t = e.target as HTMLElement;
    if (kind === "move" && (editing || t.closest("a, input, button, textarea"))) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    gesture.current = { kind, sx: e.clientX, sy: e.clientY, ox: x, oy: y, ow: w, oh: base.h, moved: false };
    onFront();
  };
  const move = (e: RPointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    g.moved = true;
    if (g.kind === "move") setLive({ x: Math.max(0, g.ox + dx), y: Math.max(0, g.oy + dy), w: g.ow, h: g.oh });
    else setLive({ x: g.ox, y: g.oy, w: Math.max(MIN_W, g.ow + dx), h: g.oh });
  };
  const end = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.moved && live) {
      patch(g.kind === "move" ? { x: Math.round(live.x), y: Math.round(live.y) } : { w: Math.round(live.w) }, false);
      setLive(null);
    } else if (g.kind === "move" && !editing) onEdit();
  };

  return (
    <div ref={ref} className={cx("note", editing && "editing", note.pinned && "pinned", stacked && "stacked")}
      style={stacked ? { background: `var(--note-${note.color})`, minHeight: editing ? 200 : 80 }
        : { left: x, top: y, width: w, minHeight: MIN_H, zIndex: note.z + (note.pinned ? 100000 : 0) + (editing ? 200000 : 0), background: `var(--note-${note.color})` }}
      onClick={stacked && !editing ? (e) => { if (!(e.target as HTMLElement).closest("a, input, button")) onEdit(); } : undefined}
      onPointerDown={start("move")} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      {note.pinned && !editing && <Pin size={12} className="note-pin" aria-label="Pinned" />}
      {editing ? (
        <>
          <textarea className="note-src" autoFocus value={note.body} aria-label="Note text (Markdown)" placeholder="Write in Markdown…"
            onChange={(e) => patch({ body: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) { e.preventDefault(); onDone(); } }} />
          <div className="note-foot">
            <span className="caption grow">Markdown</span>
            <span style={{ position: "relative" }}>
              <button className="icon-btn sm" aria-label="Colour" aria-expanded={palette} onClick={() => setPalette((p) => !p)}><Palette size={14} /></button>
              {palette && (
                <Popover float onClose={() => setPalette(false)} style={{ bottom: 30, right: -60, width: 176 }} label="Note colour">
                  <div className="note-palette">
                    {sourceColors.map((c: NoteColor) => (
                      <button key={c} className={cx("swatch-btn big", note.color === c && "sel")} aria-pressed={note.color === c} aria-label={c} data-tip={c}
                        style={{ background: `var(--note-${c})` }} onClick={() => { patch({ color: c }); setPalette(false); }}>
                        {note.color === c && <Check size={14} />}
                      </button>
                    ))}
                  </div>
                  <div className="caption" style={{ textAlign: "center", marginTop: 4 }}>{note.color}</div>
                </Popover>
              )}
            </span>
            <button className="icon-btn sm" aria-pressed={note.pinned} aria-label={note.pinned ? "Unpin note" : "Pin note on top"} onClick={() => patch({ pinned: !note.pinned })}>{note.pinned ? <PinOff size={14} /> : <Pin size={14} />}</button>
            <button className="icon-btn sm" aria-label="Delete note" onClick={onDelete}><Trash2 size={14} /></button>
            <button className="btn small" onClick={onDone}>Done</button>
          </div>
        </>
      ) : (
        <div className="note-body">
          {note.body.trim() ? <Markdown breaks text={note.body} onToggleTask={(i) => patch({ body: toggleTaskInSource(note.body, i) })} /> : <span className="muted">Empty note</span>}
        </div>
      )}
      {!editing && !stacked && <div className="note-grip" aria-hidden onPointerDown={start("resize")} />}
    </div>
  );
}
