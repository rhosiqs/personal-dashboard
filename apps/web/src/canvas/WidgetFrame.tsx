import { useState, type ReactNode, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, EyeOff, GripVertical, Maximize2, Minimize2, SlidersHorizontal } from "lucide-react";
import type { Widget } from "@pd/shared";
import { WidgetContext, useWidget, type WidgetCtx } from "./context";
const useWidgetActionsEl = () => useWidget().actionsEl;
import { Popover } from "../ui/ui";
import { widgetIcon, WidgetSettingsExtra } from "../widgets/registry";
import { cx } from "../lib/util";
import { useDoc } from "../lib/store";
import { effectiveFontScale, pct, widgetFontScale } from "../lib/fontScale";
import { clampFontScale } from "@pd/shared";

export type FrameActions = {
  hide: () => void;
  toggleCollapse: () => void;
  toggleFullscreen: () => void;
  fitHeight: (contentHeight: number) => void;
  bringToFront: () => void;
  sendToBack: () => void;
  rename: (title: string) => void;
  remove?: () => void;
};

type Props = {
  widget: Widget;
  style: React.CSSProperties;
  ctx: Omit<WidgetCtx, "actionsEl">;
  actions: FrameActions;
  className?: string;
  children: ReactNode;
  onHeadPointerDown?: (e: PointerEvent<HTMLDivElement>) => void;
  onHeadKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  onPointerDownCapture?: () => void;
  headRef?: (el: HTMLDivElement | null) => void;
  frameRef?: (el: HTMLDivElement | null) => void;
};

export function WidgetFrame({ widget, style, ctx, actions, className, children, onHeadPointerDown, onHeadKeyDown, onPointerDownCapture, headRef, frameRef }: Props) {
  const [actionsEl, setActionsEl] = useState<HTMLElement | null>(null);
  const [menu, setMenu] = useState(false);
  const [bodyEl, setBodyEl] = useState<HTMLDivElement | null>(null);
  const Icon = widgetIcon[widget.type];
  const compact = ctx.width < 240 && !ctx.fullscreen;
  const editing = ctx.editing && !ctx.fullscreen;
  const title = widget.title;
  const settings = useDoc("settings");
  // Text size: the body is zoomed by f; widgets see a box 1/f the size so size-fitted content (digits) still fits.
  const f = effectiveFontScale(widget, settings);
  const innerCtx = f === 1 ? ctx : { ...ctx, fontScale: f, width: ctx.width / f, height: 46 + (ctx.height - 46) / f };

  const fit = () => {
    if (!bodyEl) return;
    const scrollers = Array.from(bodyEl.querySelectorAll<HTMLElement>(".scroll"));
    const extra = scrollers.reduce((n, el) => n + Math.max(0, el.scrollHeight - el.clientHeight), 0) * f;
    actions.fitHeight(bodyEl.getBoundingClientRect().height + extra + 46);
    setMenu(false);
  };

  return (
    <div
      ref={frameRef}
      data-wid={widget.id}
      className={cx("widget", widget.collapsed && !ctx.fullscreen && "collapsed", ctx.fullscreen && "fullscreen", className)}
      style={style}
      onPointerDownCapture={onPointerDownCapture}
      role="region"
      aria-label={title}
    >
      <div
        className="w-head"
        ref={headRef}
        onPointerDown={editing ? onHeadPointerDown : undefined}
        onKeyDown={editing ? onHeadKeyDown : undefined}
        tabIndex={editing ? 0 : undefined}
        aria-label={editing ? `${title}: drag to move, arrow keys nudge, Alt+arrows resize` : undefined}
      >
        {editing && <GripVertical size={16} className="w-icon" aria-hidden />}
        <Icon size={16} strokeWidth={1.75} className="w-icon" aria-hidden />
        <span className="w-title ellipsis grow">{title}</span>
        <span ref={setActionsEl} className="row" style={{ gap: 2 }} onPointerDown={(e) => e.stopPropagation()} />
        {editing ? (
          <button className="icon-btn sm" aria-label={`Hide ${title}`} title={`Hide ${title}`} onPointerDown={(e) => e.stopPropagation()} onClick={actions.hide}><EyeOff size={16} /></button>
        ) : (
          <>
            <span style={{ position: "relative" }}>
              <button className="icon-btn sm" aria-label={`${title} settings`} title="Settings" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><SlidersHorizontal size={16} /></button>
              {menu && (
                <Popover float onClose={() => setMenu(false)} style={{ right: 0, top: 30, width: 260 }} label={`${title} settings`}>
                  <WidgetMenu widget={widget} actions={actions} fit={fit} close={() => setMenu(false)} ctx={{ ...ctx, actionsEl }} />
                </Popover>
              )}
            </span>
            <button className="icon-btn sm" aria-label={ctx.fullscreen ? `Exit full screen` : `Full screen ${title}`} title={ctx.fullscreen ? "Exit full screen (Esc)" : "Full screen"} onClick={actions.toggleFullscreen}>
              {ctx.fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            {!compact && !ctx.fullscreen && (
              <button className="icon-btn sm" aria-label={widget.collapsed ? `Expand ${title}` : `Collapse ${title}`} aria-expanded={!widget.collapsed} onClick={actions.toggleCollapse}>
                {widget.collapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
              </button>
            )}
          </>
        )}
      </div>
      {(!widget.collapsed || ctx.fullscreen) && (
        <div className="w-body" ref={setBodyEl} style={f === 1 ? undefined : { zoom: f }} data-font-scale={f}>
          <WidgetContext.Provider value={{ ...innerCtx, actionsEl }}>{children}</WidgetContext.Provider>
        </div>
      )}
    </div>
  );
}

function WidgetMenu({ widget, actions, fit, close, ctx }: { widget: Widget; actions: FrameActions; fit: () => void; close: () => void; ctx: WidgetCtx }) {
  const [title, setTitle] = useState(widget.title);
  const free = ctx.mode !== "phone";
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <label className="field">
        <span>Title</span>
        <input className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() && actions.rename(title.trim())}
          onKeyDown={(e) => { if (e.key === "Enter") { actions.rename(title.trim() || widget.title); close(); } }} />
      </label>
      <TextSize widget={widget} setConfig={ctx.setConfig} />
      <WidgetContext.Provider value={ctx}><WidgetSettingsExtra type={widget.type} /></WidgetContext.Provider>
      <div className="menu">
        <hr />
        {free && <button onClick={fit}>Fit height to content</button>}
        {free && <button onClick={() => { actions.bringToFront(); close(); }}>Bring to front</button>}
        {free && <button onClick={() => { actions.sendToBack(); close(); }}>Send to back</button>}
        <button onClick={() => { actions.hide(); close(); }}>Hide widget</button>
        {actions.remove && <button className="c-red" onClick={() => { actions.remove!(); close(); }}>Remove widget</button>}
      </div>
    </div>
  );
}

/** Per-widget text size, relative to the global size in Settings. */
function TextSize({ widget, setConfig }: { widget: Widget; setConfig: (p: Record<string, unknown>) => void }) {
  const v = widgetFontScale(widget);
  const set = (n: number) => setConfig({ fontScale: clampFontScale(n) });
  return (
    <div className="field"><span>Text size <span className="caption">(on top of the global size)</span></span>
      <div className="row" style={{ gap: 6 }}>
        <button type="button" className="btn small" aria-label="Smaller text" disabled={v <= 0.75} onClick={() => set(v - 0.1)}>A−</button>
        <span className="mono" style={{ minWidth: 44, textAlign: "center" }} aria-live="polite" data-testid="widget-font-scale">{pct(v)}</span>
        <button type="button" className="btn small" aria-label="Larger text" disabled={v >= 2} onClick={() => set(v + 0.1)}>A+</button>
        {v !== 1 && <button type="button" className="btn small" onClick={() => set(1)}>Reset</button>}
      </div>
    </div>
  );
}

/** Renders children into the widget header's action slot. */
export function HeaderActions({ children }: { children: ReactNode }) {
  const el = useWidgetActionsEl();
  return el ? createPortal(children, el) : null;
}
