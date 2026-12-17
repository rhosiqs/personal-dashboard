import { useEffect, useState } from "react";

/** Whole-dashboard full screen (Fullscreen API on the page). F11 toggles it; Esc exits natively. */
export function togglePageFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => undefined);
}

export function usePageFullscreen() {
  const [on, setOn] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const sync = () => {
      const fs = !!document.fullscreenElement;
      setOn(fs);
      // No page scrollbars in full screen; wheel and touch scrolling still work (CSS: html.page-fs).
      document.documentElement.classList.toggle("page-fs", fs);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "F11" && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        togglePageFullscreen();
      }
    };
    document.addEventListener("fullscreenchange", sync);
    window.addEventListener("keydown", key, true);
    sync();
    return () => { document.removeEventListener("fullscreenchange", sync); window.removeEventListener("keydown", key, true); };
  }, []);
  return on;
}
