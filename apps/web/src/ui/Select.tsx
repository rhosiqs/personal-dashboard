import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type InputHTMLAttributes, type KeyboardEvent, type RefObject } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cx } from "../lib/util";
import { Popup } from "./popup";

export type Option<T> = { value: T; label: string };

const matching = <T,>(options: Option<T>[], q: string) => {
  const words = q.trim().toLowerCase().replace(/_/g, " ").split(/\s+/).filter(Boolean);
  return words.length ? options.filter((o) => { const l = o.label.toLowerCase().replace(/_/g, " "); return words.every((w) => l.includes(w)); }) : options;
};

/** The options of an open Select or Combo. The active row is where the pointer or the arrow keys are. */
function OptionList<T>({ id, options, value, active, setActive, onPick, empty }: {
  id: string; options: Option<T>[]; value?: T; active: number; setActive: (i: number) => void; onPick: (v: T) => void; empty?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  useLayoutEffect(() => {
    const list = ref.current, el = list?.children[active] as HTMLElement | undefined;
    if (!list || !el?.offsetHeight) return;
    if (!opened.current) list.scrollTop = el.offsetTop - (list.clientHeight - el.offsetHeight) / 2;
    else if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight;
    opened.current = true;
  }, [active, options]);
  return (
    <div ref={ref} id={id} role="listbox" className="opt-list" onPointerDown={(e) => { if (e.pointerType === "mouse") e.preventDefault(); }}>
      {options.map((o, i) => (
        <div key={String(o.value)} id={`${id}-${i}`} role="option" aria-selected={o.value === value} className={cx("opt", i === active && "active")}
          onPointerMove={() => { if (i !== active) setActive(i); }} onClick={() => onPick(o.value)}>
          <span className="grow ellipsis">{o.label}</span>
          {o.value === value && <Check size={14} aria-hidden />}
        </div>
      ))}
      {!options.length && <div className="caption" style={{ padding: "6px 10px" }}>{empty ?? "No matches."}</div>}
    </div>
  );
}

const step = (key: string, i: number, n: number) => {
  switch (key) {
    case "ArrowDown": return Math.min(n - 1, i + 1);
    case "ArrowUp": return Math.max(0, i - 1);
    case "PageDown": return Math.min(n - 1, i + 8);
    case "PageUp": return Math.max(0, i - 8);
    default: return null;
  }
};

/** Dropdown in the dashboard's own style. Keys as in a native one: arrows, Home/End, Enter, Esc, type to jump. */
export function Select<T extends string | number>({ value, options, onChange, label, placeholder, searchable, className, style, disabled }: {
  value: T; options: Option<T>[]; onChange: (v: T) => void; label?: string; placeholder?: string; searchable?: boolean;
  className?: string; style?: CSSProperties; disabled?: boolean;
}) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState("");
  const typed = useRef({ text: "", at: 0 });
  const shown = useMemo(() => (searchable ? matching(options, query) : options), [options, query, searchable]);
  const current = options.find((o) => o.value === value);

  const show = () => { setQuery(""); setActive(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
  const close = () => { setOpen(false); if (searchable) btn.current?.focus(); };
  const pick = (v: T) => { close(); btn.current?.focus(); if (v !== value) onChange(v); };

  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const inSearch = (e.target as HTMLElement).tagName === "INPUT";
    if (!open) {
      if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); show(); return; }
    } else {
      const to = step(e.key, active, shown.length) ?? (inSearch ? null : e.key === "Home" ? 0 : e.key === "End" ? shown.length - 1 : null);
      if (to !== null) { e.preventDefault(); e.stopPropagation(); setActive(to); return; }
      if (e.key === "Enter" || (e.key === " " && !inSearch && !typed.current.text)) {
        e.preventDefault(); e.stopPropagation();
        if (shown[active]) pick(shown[active].value);
        return;
      }
      if (e.key === "Tab" && !inSearch) { setOpen(false); return; }
    }
    if (!inSearch && e.key.length === 1 && (e.key !== " " || typed.current.text)) {
      e.preventDefault(); e.stopPropagation();
      if (searchable) { if (!open) show(); setQuery(e.key); setActive(0); return; }
      const t = typed.current;
      t.text = Date.now() - t.at < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase();
      t.at = Date.now();
      setTimeout(() => { if (Date.now() - t.at >= 700) t.text = ""; }, 720);
      const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(t.text));
      if (!open) show();
      if (hit >= 0) setActive(hit);
    }
  };

  return (
    <>
      <button ref={btn} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined} aria-label={label} disabled={disabled}
        className={cx("select", className)} style={style} onClick={() => (open ? close() : show())} onKeyDown={onKey}>
        <span className={cx("grow ellipsis", !current && "muted")}>{current?.label ?? placeholder ?? ""}</span>
        <ChevronDown size={14} className="chev" aria-hidden />
      </button>
      {open && (
        <Popup anchor={btn} onClose={close} matchWidth className="opts">
          {searchable && (
            <div className="search opt-search"><Search size={14} aria-hidden />
              <input className="input" autoFocus placeholder="Search" aria-label={`Search ${label ?? "options"}`} role="combobox" aria-expanded aria-controls={id}
                aria-activedescendant={shown[active] ? `${id}-${active}` : undefined} autoComplete="off" spellCheck={false}
                value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} />
            </div>
          )}
          <OptionList id={id} options={shown} value={value} active={active} setActive={setActive} onPick={pick} />
        </Popup>
      )}
    </>
  );
}

/**
 * Text field with a list of suggestions; any text may be typed. `filter` narrows the list to what is typed.
 * onEnter gets Enter presses that did not pick a row.
 */
export function Combo({ text, onText, options, onPick, value, filter, startAt = -1, onEnter, className, wrapStyle, inputRef, ...input }: {
  text: string; onText: (t: string) => void; options: Option<string>[]; onPick: (v: string) => void; value?: string; filter?: boolean;
  /** Row to scroll to when the value itself is not in the list. */
  startAt?: number;
  onEnter?: (e: KeyboardEvent<HTMLInputElement>) => void; wrapStyle?: CSSProperties; inputRef?: RefObject<HTMLInputElement | null>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onKeyDown" | "onClick">) {
  const id = useId();
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const shown = useMemo(() => (filter ? matching(options, text) : options), [filter, options, text]);
  useEffect(() => { if (input.disabled) setOpen(false); }, [input.disabled]);
  const show = () => { const at = options.findIndex((o) => o.value === value); setActive(at >= 0 ? at : filter ? -1 : startAt); setOpen(true); };
  const pick = (v: string) => { setOpen(false); ref.current?.focus(); onPick(v); };
  return (
    <span className={cx("combo", className)} style={wrapStyle}>
      <input {...input} ref={ref} className="input mono" value={text} role="combobox" aria-autocomplete={filter ? "list" : "none"} aria-expanded={open}
        aria-controls={open ? id : undefined} aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined} autoComplete="off" spellCheck={false}
        onClick={() => { if (!open) show(); }}
        onChange={(e) => { onText(e.target.value); if (filter) { setActive(-1); setOpen(true); } else setOpen(false); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          const to = step(e.key, active, shown.length);
          if (to !== null && e.key.startsWith("Arrow")) { e.preventDefault(); e.stopPropagation(); if (open) setActive(to); else show(); return; }
          if (e.key === "Tab") setOpen(false);
          if (e.key !== "Enter") return;
          if (open && shown[active]) { e.preventDefault(); e.stopPropagation(); pick(shown[active].value); return; }
          setOpen(false); onEnter?.(e);
        }} />
      <ChevronDown size={14} className="chev" aria-hidden />
      {open && (!filter || text.trim() !== "" || shown.length > 0) && (
        <Popup anchor={ref} onClose={() => setOpen(false)} matchWidth className="opts">
          <OptionList id={id} options={shown} value={value} active={active} setActive={setActive} onPick={pick} />
        </Popup>
      )}
    </span>
  );
}
