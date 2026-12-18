import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import { createPortal } from "react-dom";

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" className="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} />;
}

/**
 * Closes on outside pointerdown and Esc. Positioned by the caller via style, or with `float`: drawn on top of the
 * page (outside the widget, so a small widget never clips it) next to the element it was opened from, at its own
 * size, kept inside the window.
 */
export function Popover({ onClose, children, style, className, label, float, anchor }: {
  onClose: () => void; children: ReactNode; style?: CSSProperties; className?: string; label?: string; float?: boolean;
  /** Float next to this element (e.g. the clicked day or event) instead of the popover's parent. */
  anchor?: Element | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    const t = setTimeout(() => document.addEventListener("pointerdown", down), 0);
    document.addEventListener("keydown", key, true);
    return () => { clearTimeout(t); document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key, true); };
  }, [onClose]);
  useLayoutEffect(() => {
    if (!float) return;
    const place = () => {
      const at = anchor && anchor.isConnected ? anchor : marker.current?.parentElement;
      const el = ref.current;
      if (!at || !el) return;
      const a = at.getBoundingClientRect();
      const vw = document.documentElement.clientWidth, vh = window.innerHeight;
      const w = el.offsetWidth, h = el.scrollHeight;
      const preferRight = style?.right !== undefined;
      let left = preferRight ? a.right - w : a.left;
      left = Math.max(8, Math.min(left, vw - w - 8));
      const below = vh - a.bottom - 12, above = a.top - 12;
      const goUp = h > below && above > below;
      const maxHeight = Math.max(120, goUp ? above : below);
      const top = goUp ? Math.max(8, a.top - 4 - Math.min(h, maxHeight)) : a.bottom + 4;
      setPos({ left, top, maxHeight });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [float, style?.right, anchor]);
  if (float) {
    const { width, minWidth } = style ?? {};
    return (
      <>
        <span ref={marker} hidden />
        {createPortal(
          <div ref={ref} className={`popover floating ${className ?? ""}`} role="dialog" aria-label={label} onPointerDown={(e) => e.stopPropagation()}
            style={{ position: "fixed", width, minWidth, left: pos?.left ?? -9999, top: pos?.top ?? 0, maxHeight: pos?.maxHeight, overflowX: "hidden", overflowY: "auto", visibility: pos ? "visible" : "hidden" }}>
            {children}
          </div>,
          document.body,
        )}
      </>
    );
  }
  return <div ref={ref} className={`popover ${className ?? ""}`} style={style} role="dialog" aria-label={label} onPointerDown={(e) => e.stopPropagation()}>{children}</div>;
}

export function Dialog({ title, children, footer, onClose, role = "dialog", width }: {
  title: string; children: ReactNode; footer?: ReactNode; onClose: () => void; role?: "dialog" | "alertdialog"; width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the focus effect on every render (that re-focused the
  // first field and re-selected its text on each keystroke).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const focusables = () => Array.from(el.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")).filter((x) => !x.hasAttribute("disabled"));
    (el.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0])?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); }
      if (e.key === "Tab") {
        const f = focusables(); if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); prev?.focus?.(); };
  }, []);
  return createPortal(
    <div className="scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="dialog" role={role} aria-modal="true" aria-label={title} style={width ? { width: `min(${width}px, 100%)` } : undefined}
        onKeyDown={(e) => {
          // Enter in a one-line field confirms the dialog (its primary button), unless the field handled it.
          const t = e.target as HTMLElement;
          if (e.key !== "Enter" || e.defaultPrevented || e.nativeEvent.isComposing || e.shiftKey || t.tagName !== "INPUT") return;
          const type = (t as HTMLInputElement).type;
          if (["checkbox", "radio", "button", "submit", "file", "color", "range"].includes(type)) return;
          const btn = ref.current?.querySelector<HTMLButtonElement>(".d-foot .btn.primary:not([disabled])");
          if (btn) { e.preventDefault(); btn.click(); }
        }}>
        <div className="d-body scroll">
          <h2>{title}</h2>
          {children}
        </div>
        {footer && <div className="d-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({ title, text, confirmLabel, onConfirm, onCancel, extra }: {
  title: string; text: ReactNode; confirmLabel: string; onConfirm: () => void; onCancel: () => void; extra?: ReactNode;
}) {
  return (
    <Dialog title={title} onClose={onCancel} role="alertdialog" footer={<>
      <button className="btn" onClick={onCancel} data-autofocus>Cancel</button>
      <button className="btn danger" onClick={onConfirm}>{confirmLabel}</button>
    </>}>
      <div className="secondary">{text}</div>
      {extra}
    </Dialog>
  );
}

export function EmptyState({ icon, title, help, action }: { icon?: ReactNode; title: string; help?: string; action?: ReactNode }) {
  return (
    <div className="w-empty">
      <div>
        {icon && <div className="we-icon" style={{ color: "var(--text-muted)", marginBottom: 6 }}>{icon}</div>}
        <strong>{title}</strong>
        {help && <div className="caption we-help" style={{ marginTop: 2 }}>{help}</div>}
        {action && <div className="we-action" style={{ marginTop: 10 }}>{action}</div>}
      </div>
    </div>
  );
}

export const roleClass = { red: "red", amber: "amber", blue: "blue", green: "green", grey: "grey" } as const;
