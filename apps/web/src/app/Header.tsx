import { useState } from "react";
import { AlertCircle, Check, Expand, Loader2, Plus, Settings as SettingsIcon, Shrink } from "lucide-react";
import { togglePageFullscreen, usePageFullscreen } from "./pageFullscreen";
import { defaultWidgetConfig, minSizes, widgetTitles, widgetTypes, type Layout, type WidgetType } from "@pd/shared";
import { store, useDoc, useStore } from "../lib/store";
import { ensureItems, nearestFreeSpot, type Mode } from "../canvas/layoutMath";
import { Popover } from "../ui/ui";
import { uid } from "../lib/util";
import { linkProps } from "./router";
import { widgetIcon } from "../widgets/registry";

export function SaveIndicator() {
  const s = useStore((x) => x.status);
  if (s.kind === "saving") return <span className="save-ind saving" role="status"><Loader2 size={14} className="spin" aria-hidden />Saving…</span>;
  if (s.kind === "offline") return <span className="save-ind error" role="status"><AlertCircle size={14} aria-hidden />Offline{s.retryIn !== undefined ? ` · retrying in ${s.retryIn} s` : ""}</span>;
  return <span className="save-ind" role="status"><Check size={14} aria-hidden />Saved</span>;
}

export function Header({ editing, setEditing, mode }: { editing: boolean; setEditing: (v: boolean) => void; mode: Mode }) {
  const [menu, setMenu] = useState(false);
  const fs = usePageFullscreen();
  return (
    <header className="app-header">
      <h1>Dashboard</h1>
      <SaveIndicator />
      <span className="grow" />
      {editing && (
        <span style={{ position: "relative" }}>
          <button className="btn small" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><Plus size={14} />Add widget</button>
          {menu && <AddWidgetMenu onClose={() => setMenu(false)} />}
        </span>
      )}
      <button className="btn small ghost edit-toggle" aria-pressed={editing} onClick={() => setEditing(!editing)}>
        <span className="mini-switch" aria-hidden />{mode === "phone" ? "Edit" : "Edit layout"}
      </button>
      <button className="icon-btn" aria-pressed={fs} aria-label={fs ? "Exit full screen (F11 or Esc)" : "Full screen (F11)"} title={fs ? "Exit full screen (F11 or Esc)" : "Full screen (F11)"} onClick={togglePageFullscreen}>
        {fs ? <Shrink size={16} /> : <Expand size={16} />}
      </button>
      <a className="icon-btn" aria-label="Settings" title="Settings" {...linkProps("/settings")}><SettingsIcon size={16} /></a>
    </header>
  );
}

function AddWidgetMenu({ onClose }: { onClose: () => void }) {
  const layout = useDoc("layout");
  const hidden = layout.widgets.filter((w) => !w.visible);
  const show = (id: string) => store.update("layout", (l) => {
    l.widgets.find((w) => w.id === id)!.visible = true;
    const out = ensureItems(l);
    // The restored position may be taken by now: move it to the nearest free spot.
    for (const key of ["desktop", "tablet"] as const) {
      const ref = key === "desktop" ? 1920 : 1024;
      const it = out.layouts[key].find((x) => x.i === id);
      const type = out.widgets.find((w) => w.id === id)!.type;
      if (!it) continue;
      const others = out.layouts[key].filter((x) => x.i !== id && out.widgets.find((w) => w.id === x.i)?.visible);
      Object.assign(it, nearestFreeSpot(it, others, ref, minSizes[type].w));
    }
    return out;
  });
  const addNew = (type: WidgetType) => store.update("layout", (l: Layout) => {
    const n = l.widgets.filter((w) => w.type === type).length + 1;
    l.widgets.push({ id: `${type}-${uid(8)}`, type, title: n > 1 ? `${widgetTitles[type]} ${n}` : widgetTitles[type], visible: true, collapsed: false, config: defaultWidgetConfig(type) });
    return ensureItems(l);
  });
  return (
    <Popover float onClose={onClose} style={{ right: 0, top: 24, width: 260, maxHeight: "calc(100vh - 40px)", overflowY: "auto" }} label="Add widget">
      <div className="label" style={{ padding: "4px 10px" }}>Hidden widgets</div>
      {hidden.length === 0 ? (
        <div className="caption" style={{ padding: "4px 10px 8px" }}>All widgets are on the board. Hide one with its eye button to see it here.</div>
      ) : (
        <div className="menu">
          {hidden.map((w) => {
            const Icon = widgetIcon[w.type];
            return (
              <button key={w.id} onClick={() => { show(w.id); onClose(); }}>
                <Icon size={16} className="muted" aria-hidden /><span className="grow ellipsis">{w.title}</span><span style={{ color: "var(--amber)", fontSize: 12 }}>Show</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="menu">
        <hr />
        <div className="label" style={{ padding: "4px 10px" }}>Add a widget (any kind, as many as you like)</div>
        {widgetTypes.map((t) => {
          const Icon = widgetIcon[t];
          return <button key={t} onClick={() => { addNew(t); onClose(); }}><Icon size={16} className="muted" aria-hidden />{widgetTitles[t]}</button>;
        })}
      </div>
    </Popover>
  );
}
