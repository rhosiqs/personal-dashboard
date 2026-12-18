/**
 * While the mouse wheel scrolls the page, widgets slide under a still pointer and each one's :hover styles
 * (scrollbars, buttons) would be recalculated and repainted frame after frame. Dragging the scrollbar does not
 * do that, which is why only wheel scrolling lagged. During a wheel scroll the board ignores the pointer;
 * 150 ms after the last wheel event it reacts again.
 */
export function installWheelScrollGuard() {
  const root = document.documentElement;
  let t: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("wheel", (e) => {
    // Wheel over a widget's own scroll area, an open popover or dialog: that area scrolls, leave it alone.
    if ((e.target as Element | null)?.closest?.(".scroll, .cm-scroller, .popover, .dialog")) return;
    if (!t) root.classList.add("wheeling");
    clearTimeout(t);
    t = setTimeout(() => { root.classList.remove("wheeling"); t = undefined; }, 150);
  }, { passive: true });
}
