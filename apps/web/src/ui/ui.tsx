import { useEffect, useRef, type ReactNode, type CSSProperties } from "react";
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

/** Closes on outside pointerdown and Esc. Positioned by the caller via style. */
export function Popover({ onClose, children, style, className, label }: {
  onClose: () => void; children: ReactNode; style?: CSSProperties; className?: string; label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    const t = setTimeout(() => document.addEventListener("pointerdown", down), 0);
    document.addEventListener("keydown", key, true);
    return () => { clearTimeout(t); document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key, true); };
  }, [onClose]);
  return <div ref={ref} className={`popover ${className ?? ""}`} style={style} role="dialog" aria-label={label} onPointerDown={(e) => e.stopPropagation()}>{children}</div>;
}

export function Dialog({ title, children, footer, onClose, role = "dialog", width }: {
  title: string; children: ReactNode; footer?: ReactNode; onClose: () => void; role?: "dialog" | "alertdialog"; width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const focusables = () => Array.from(el.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")).filter((x) => !x.hasAttribute("disabled"));
    (el.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0])?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key === "Tab") {
        const f = focusables(); if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); prev?.focus?.(); };
  }, [onClose]);
  return createPortal(
    <div className="scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="dialog" role={role} aria-modal="true" aria-label={title} style={width ? { width: `min(${width}px, 100%)` } : undefined}>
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
        {icon && <div style={{ color: "var(--text-muted)", marginBottom: 6 }}>{icon}</div>}
        <strong>{title}</strong>
        {help && <div className="caption" style={{ marginTop: 2 }}>{help}</div>}
        {action && <div style={{ marginTop: 10 }}>{action}</div>}
      </div>
    </div>
  );
}

export const roleClass = { red: "red", amber: "amber", blue: "blue", green: "green", grey: "grey" } as const;
