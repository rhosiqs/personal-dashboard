import { useEffect, type RefObject } from "react";

/** True for the pointers that pan: middle button, or right button with Shift held. */
export const isPanPointer = (e: { button: number; shiftKey: boolean }) => e.button === 1 || (e.button === 2 && e.shiftKey);

/**
 * Pan a scroll container by dragging with the middle button or Shift + right button, like a whiteboard.
 * It moves the element's own scroll position (or the window's, with `target: "window"`), so the wheel and
 * scrollbars keep working as before. The context menu after a Shift + right drag is suppressed.
 */
export function usePan(ref: RefObject<HTMLElement | null>, opts: { target?: "element" | "window"; enabled?: boolean } = {}) {
  const { target = "element", enabled = true } = opts;
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let g: { id: number; x: number; y: number; sl: number; st: number } | null = null;
    let suppressMenuUntil = 0;
    const scroller = () => (target === "window" ? document.scrollingElement ?? document.documentElement : el);
    const down = (e: PointerEvent) => {
      if (!isPanPointer(e) || e.pointerType === "touch") return;
      e.preventDefault(); e.stopPropagation();
      const s = scroller();
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, sl: s.scrollLeft, st: s.scrollTop };
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      el.classList.add("panning");
    };
    const move = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      e.preventDefault();
      const s = scroller();
      s.scrollLeft = g.sl - (e.clientX - g.x);
      s.scrollTop = g.st - (e.clientY - g.y);
    };
    const up = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      g = null;
      el.classList.remove("panning");
      suppressMenuUntil = Date.now() + 600;
    };
    // Middle click would start the browser's autoscroll (or paste on Linux).
    const mdown = (e: MouseEvent) => { if (e.button === 1) e.preventDefault(); };
    const aux = (e: MouseEvent) => { if (e.button === 1) e.preventDefault(); };
    const menu = (e: MouseEvent) => { if (e.shiftKey || g || Date.now() < suppressMenuUntil) e.preventDefault(); };
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("mousedown", mdown, true);
    el.addEventListener("auxclick", aux, true);
    el.addEventListener("contextmenu", menu, true);
    return () => {
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("mousedown", mdown, true);
      el.removeEventListener("auxclick", aux, true);
      el.removeEventListener("contextmenu", menu, true);
      el.classList.remove("panning");
    };
  }, [ref, target, enabled]);
}
