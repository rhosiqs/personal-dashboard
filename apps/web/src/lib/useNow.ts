import { useEffect, useState } from "react";
import { store } from "./store";

/** Server-corrected now, re-rendering every `ms`; no re-renders while the tab is hidden. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => store.now());
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const tick = () => { if (!document.hidden) setNow(store.now()); t = setTimeout(tick, ms - (Date.now() % ms) + 5); };
    t = setTimeout(tick, ms - (Date.now() % ms) + 5);
    return () => clearTimeout(t);
  }, [ms]);
  return now;
}

/** Today's date key in `tz`; re-renders only when the day changes (checked once a minute). */
export function useToday(tz: string, toKey: (d: Date, tz: string) => string) {
  const [key, setKey] = useState(() => toKey(new Date(store.now()), tz));
  useEffect(() => {
    const check = () => setKey(toKey(new Date(store.now()), tz));
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [tz, toKey]);
  return key;
}
