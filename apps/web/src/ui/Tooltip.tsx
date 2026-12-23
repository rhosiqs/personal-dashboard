import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Tip = { el: HTMLElement; text: string; x: number };

/**
 * One tooltip for the whole page, in place of the browser's: any element with data-tip shows it after a short rest
 * of the mouse, or at once on keyboard focus. A title attribute (from Markdown, say) is taken over the same way.
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over: HTMLElement | null = null;
    let last = 0; // when a tip was last on screen: moving on to the next button shows its tip at once
    let shown = false;
    const hide = () => { clearTimeout(timer); if (shown) last = Date.now(); shown = false; over = null; setTip(null); };
    const find = (t: EventTarget | null) => {
      const el = t instanceof Element ? t.closest<HTMLElement>("[data-tip], [title]") : null;
      if (el?.title) { el.dataset.tip = el.title; el.removeAttribute("title"); }
      return el?.dataset.tip ? el : null;
    };
    const show = (el: HTMLElement, x: number) => { if (el.isConnected && el.dataset.tip) { shown = true; setTip({ el, text: el.dataset.tip, x }); } };
    let x = 0;
    const move = (e: PointerEvent) => { x = e.clientX; };
    const enter = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons) return;
      const el = find(e.target);
      if (el === over) return;
      hide();
      over = el; x = e.clientX;
      if (el) timer = setTimeout(() => show(el, x), Date.now() - last < 300 ? 0 : 500);
    };
    const leave = (e: PointerEvent) => { if (!e.relatedTarget) hide(); };
    const focus = (e: FocusEvent) => {
      const el = e.target instanceof Element && e.target.matches(":focus-visible") ? find(e.target) : null;
      hide();
      if (el && el === e.target) { const r = el.getBoundingClientRect(); over = el; show(el, r.left + r.width / 2); }
    };
    const on = [["pointerover", enter], ["pointermove", move], ["pointerout", leave], ["pointerdown", hide], ["focusin", focus], ["focusout", hide], ["keydown", hide], ["scroll", hide], ["dragstart", hide]] as const;
    for (const [name, fn] of on) document.addEventListener(name, fn as EventListener, { capture: true, passive: true });
    window.addEventListener("blur", hide);
    return () => { hide(); for (const [name, fn] of on) document.removeEventListener(name, fn as EventListener, true); window.removeEventListener("blur", hide); };
  }, []);

  useLayoutEffect(() => {
    const b = box.current;
    if (!tip || !b) return;
    // A tip that says more than the element's own name is also read out.
    const extra = tip.text !== tip.el.getAttribute("aria-label") && !tip.el.hasAttribute("aria-describedby");
    if (extra) tip.el.setAttribute("aria-describedby", "tooltip");
    const r = tip.el.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight;
    // Next to small elements the tip is centred on them; on wide ones it is at the pointer.
    const cx = r.width <= 80 ? r.left + r.width / 2 : Math.max(r.left, Math.min(r.right, tip.x));
    const below = Math.min(r.bottom, window.innerHeight) + 6;
    b.style.left = `${Math.max(6, Math.min(cx - w / 2, document.documentElement.clientWidth - w - 6))}px`;
    b.style.top = `${below + h + 6 <= window.innerHeight ? below : Math.max(6, r.top - h - 6)}px`;
    return () => { if (extra) tip.el.removeAttribute("aria-describedby"); };
  }, [tip]);

  // The element can go away or change its text while its tip is open (a toggle button, a closed menu).
  useEffect(() => {
    if (!tip) return;
    const t = setInterval(() => {
      if (!tip.el.isConnected) setTip(null);
      else if (tip.el.dataset.tip !== tip.text) setTip(tip.el.dataset.tip ? { ...tip, text: tip.el.dataset.tip } : null);
    }, 250);
    return () => clearInterval(t);
  }, [tip]);

  return tip ? createPortal(<div ref={box} id="tooltip" role="tooltip" className="tooltip">{tip.text}</div>, document.body) : null;
}
