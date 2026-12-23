import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cx } from "../lib/util";

// Open dialogs, popovers and pickers, oldest first. Esc and the focus trap belong to the newest one only,
// so closing a date picker never closes the task form under it.
const layers: object[] = [];

/** Registers an open layer; returns a check for "am I the one on top?". Esc calls onEscape on the top layer only. */
export function useLayer(onEscape: () => void) {
  const id = useRef({});
  const fn = useRef(onEscape);
  useEffect(() => { fn.current = onEscape; });
  useEffect(() => {
    const me = id.current;
    layers.push(me);
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || layers[layers.length - 1] !== me) return;
      e.stopImmediatePropagation();
      fn.current();
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); layers.splice(layers.indexOf(me), 1); };
  }, []);
  return useRef(() => layers[layers.length - 1] === id.current).current;
}

/** Where a floating box of w × h goes next to a: below it, or above when there is more room, always inside the window. */
export function placeNear(a: DOMRect, w: number, h: number, alignRight = false) {
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const left = Math.max(8, Math.min(alignRight ? a.right - w : a.left, vw - w - 8));
  const below = vh - a.bottom - 12, above = a.top - 12;
  const goUp = h > below && above > below;
  const maxHeight = Math.max(120, goUp ? above : below);
  const top = goUp ? Math.max(8, a.top - 4 - Math.min(h, maxHeight)) : a.bottom + 4;
  return { left, top, maxHeight };
}

export const FOCUSABLE = "button, [href], input, select, textarea, [tabindex]";
export const focusables = (el: HTMLElement) =>
  Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => !x.hasAttribute("disabled") && x.tabIndex >= 0);

/**
 * The floating part of a form control (list, calendar, colour area). Drawn on top of everything, dialogs included,
 * next to its control and at least as wide with `matchWidth`. A press outside, Esc, or Tab past its end closes it.
 */
export function Popup({ anchor, onClose, children, className, matchWidth, style, boxRef, ...aria }: {
  anchor: RefObject<HTMLElement | null>; onClose: () => void; children: ReactNode; className?: string; matchWidth?: boolean;
  style?: CSSProperties; boxRef?: RefObject<HTMLDivElement | null>; id?: string; role?: string; "aria-label"?: string;
}) {
  const own = useRef<HTMLDivElement>(null);
  const ref = boxRef ?? own;
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useLayer(onClose);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      const at = anchor.current;
      // A press on the control or its label is the control's own click, which closes the popup itself.
      if (ref.current?.contains(t) || (at && (at.closest("label") ?? at).contains(t))) return;
      if (t.classList?.contains("scrim")) e.stopPropagation(); // only the picker closes, not the form behind it
      close.current();
    };
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, [anchor, ref]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const at = anchor.current;
      if (!at?.isConnected) return;
      const a = at.getBoundingClientRect();
      if (matchWidth) el.style.minWidth = `${a.width}px`;
      el.style.maxHeight = "none";
      const p = placeNear(a, el.offsetWidth, el.offsetHeight);
      el.style.left = `${p.left}px`; el.style.top = `${p.top}px`; el.style.maxHeight = `${p.maxHeight}px`;
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    const scroll = (e: Event) => { if (!el.contains(e.target as Node)) place(); };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", scroll, true);
    return () => { ro.disconnect(); window.removeEventListener("resize", place); window.removeEventListener("scroll", scroll, true); };
  }, [anchor, matchWidth, ref]);

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key !== "Tab") return;
    const f = focusables(ref.current!);
    const edge = e.shiftKey ? f[0] : f[f.length - 1];
    if (f.length && document.activeElement !== edge) return;
    e.preventDefault();
    anchor.current?.focus();
    close.current();
  };
  // Off screen (controls.css) until placed, not hidden: a hidden search field could not take the focus.
  return createPortal(
    <div ref={ref} {...aria} className={cx("popover pick", className)} style={style}
      onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
      {children}
    </div>,
    document.body,
  );
}
