import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Expand, Monitor, Moon, Sun, Grid3x3, LayoutGrid, Loader2, Plus, Settings as SettingsIcon, Shapes, Shrink, X } from "lucide-react";
import { togglePageFullscreen, usePageFullscreen } from "./pageFullscreen";
import { defaultWidgetConfig, elementKinds, tabOf, tabsOf, widgetTitles, widgetTypes, type Layout, type WidgetType } from "@pd/shared";
import { store, useDoc, useStore } from "../lib/store";
import { ensureItems, placeOnTab, type Mode } from "../canvas/layoutMath";
import { Confirm, Popover } from "../ui/ui";
import { useActiveTab, setActiveTab } from "./tabs";
import { addImageFiles, elementLabels, insertElement, symbolGlyphs } from "../canvas/Elements";
import { uid } from "../lib/util";
import { linkProps } from "./router";
import { widgetIcon } from "../widgets/registry";

export function SaveIndicator() {
  const s = useStore((x) => x.status);
  if (s.kind === "saving") return <span className="save-ind saving" role="status"><Loader2 size={14} className="spin" aria-hidden /><span className="save-txt">Saving…</span></span>;
  if (s.kind === "offline") return <span className="save-ind error" role="status"><AlertCircle size={14} aria-hidden />Offline{s.retryIn !== undefined ? ` · retrying in ${s.retryIn} s` : ""}</span>;
  return <span className="save-ind" role="status"><Check size={14} aria-hidden /><span className="save-txt">Saved</span></span>;
}

/** Appearance in the top bar: one click cycles System → Light → Dark (also in Settings > General). */
function ThemeToggle() {
  const theme = useDoc("settings").theme;
  const next = theme === "system" ? "light" : theme === "light" ? "dark" : "system";
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const label = `Appearance: ${theme === "system" ? "System" : theme === "light" ? "Light" : "Dark"} (click for ${next === "system" ? "System" : next === "light" ? "Light" : "Dark"})`;
  return (
    <button className="icon-btn" aria-label={label} data-tip={label} onClick={() => store.update("settings", (s) => { s.theme = next; })}>
      <Icon size={16} />
    </button>
  );
}

export function Header({ editing, setEditing, mode }: { editing: boolean; setEditing: (v: boolean) => void; mode: Mode }) {
  const [menu, setMenu] = useState(false);
  const [insert, setInsert] = useState(false);
  const fs = usePageFullscreen();
  const showTabsInFs = useDoc("settings").display.tabsInFullscreen ?? false;
  return (
    <header className="app-header">
      <h1>Dashboard</h1>
      {(!fs || showTabsInFs) && <TabStrip editing={editing} />}
      <SaveIndicator />
      <span className="grow" />
      <ThemeToggle />
      {editing && mode !== "phone" && (
        <span style={{ position: "relative" }}>
          <button className="btn small" aria-expanded={insert} onClick={() => setInsert((m) => !m)}><Shapes size={14} />Insert</button>
          {insert && <InsertMenu onClose={() => setInsert(false)} />}
        </span>
      )}
      {editing && (
        <span style={{ position: "relative" }}>
          <button className="btn small" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><Plus size={14} />Add widget</button>
          {menu && <AddWidgetMenu onClose={() => setMenu(false)} />}
        </span>
      )}
      <button className="btn small ghost edit-toggle" aria-pressed={editing} onClick={() => setEditing(!editing)}>
        <span className="mini-switch" aria-hidden />{mode === "phone" ? "Edit" : "Edit layout"}
      </button>
      {mode !== "phone" && <button className="icon-btn" aria-pressed={fs} aria-label={fs ? "Exit full screen (F11 or Esc)" : "Full screen (F11)"} data-tip={fs ? "Exit full screen (F11 or Esc)" : "Full screen (F11)"} onClick={togglePageFullscreen}>
        {fs ? <Shrink size={16} /> : <Expand size={16} />}
      </button>}
      <a className="icon-btn" aria-label="Settings" data-tip="Settings" {...linkProps("/settings")}><SettingsIcon size={16} /></a>
    </header>
  );
}

function AddWidgetMenu({ onClose }: { onClose: () => void }) {
  const layout = useDoc("layout");
  const tab = useActiveTab();
  // Only this tab's hidden widgets, folded away under the add list (2026-12-21: listing every hidden
  // widget of every tab first was noise).
  const tabs = tabsOf(layout);
  const hidden = layout.widgets.filter((w) => !w.visible && tabOf(w, tabs) === tab);
  // A shown widget comes onto the tab shown now, at its old spot if free, else the nearest free spot.
  const show = (id: string) => store.update("layout", (l) => {
    l.widgets.find((w) => w.id === id)!.visible = true;
    const out = ensureItems(l);
    placeOnTab(out, id, tab);
    return out;
  });
  const addNew = (type: WidgetType) => store.update("layout", (l: Layout) => {
    const n = l.widgets.filter((w) => w.type === type).length + 1;
    l.widgets.push({ id: `${type}-${uid(8)}`, type, title: n > 1 ? `${widgetTitles[type]} ${n}` : widgetTitles[type], visible: true, collapsed: false, config: defaultWidgetConfig(type), tab });
    return ensureItems(l);
  });
  return (
    <Popover float onClose={onClose} style={{ right: 0, top: 24, width: 260, maxHeight: "calc(100vh - 40px)", overflowY: "auto" }} label="Add widget">
      <div className="menu">
        <div className="label" style={{ padding: "4px 10px" }}>Add a widget (any kind, as many as you like)</div>
        {widgetTypes.map((t) => {
          const Icon = widgetIcon[t];
          return <button key={t} onClick={() => { addNew(t); onClose(); }}><Icon size={16} className="muted" aria-hidden />{widgetTitles[t]}</button>;
        })}
      </div>
      {hidden.length > 0 && (
        <details className="hidden-list" style={{ borderTop: "1px solid var(--line)", marginTop: 4 }}>
          <summary className="label" style={{ padding: "6px 10px", cursor: "pointer" }}>Hidden on this tab ({hidden.length})</summary>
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
        </details>
      )}
    </Popover>
  );
}

/** Board tabs in the top bar. Click switches, double-click renames, + adds; in Edit layout the shown tab has × to delete it. */
function TabStrip({ editing }: { editing: boolean }) {
  const layout = useDoc("layout");
  const tabs = tabsOf(layout);
  const active = useActiveTab();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const [addMenu, setAddMenu] = useState(false);
  const add = (kind: "board" | "whiteboard") => {
    const id = `tab-${uid(6)}`;
    setAddMenu(false);
    store.update("layout", (l) => {
      const n = tabsOf(l).length + 1;
      l.tabs = [...tabsOf(l), kind === "whiteboard" ? { id, name: `Whiteboard ${n}`, kind } : { id, name: `Board ${n}` }];
    });
    setActiveTab(id, tabs[0].id);
    setRenaming(id);
  };
  const rename = (id: string, name: string) => store.update("layout", (l) => {
    l.tabs = tabsOf(l).map((t) => (t.id === id ? { ...t, name: name.trim().slice(0, 40) || t.name } : t));
  });
  const remove = (id: string) => {
    const rest = tabs.filter((t) => t.id !== id);
    store.update("layout", (l) => {
      const all = tabsOf(l);
      // Widgets on the deleted tab are hidden (not deleted): Add widget lists them to bring back.
      for (const w of l.widgets) if (tabOf(w, all) === id) { w.visible = false; w.tab = rest[0].id; }
      l.elements = (l.elements ?? []).filter((e) => e.tab !== id);
      l.tabs = all.filter((t) => t.id !== id);
    });
    setActiveTab(rest[0].id, rest[0].id);
  };
  const delTab = tabs.find((t) => t.id === del);
  return (
    <nav className="tab-strip" role="tablist" aria-label="Boards">
      {tabs.map((t) => renaming === t.id ? (
        <TabNameInput key={t.id} value={t.name} onDone={(v) => { if (v !== null) rename(t.id, v); setRenaming(null); }} />
      ) : (
        <span key={t.id} className={t.id === active ? "board-tab on" : "board-tab"}>
          <button role="tab" aria-selected={t.id === active} data-tip="Double-click to rename"
            onClick={() => setActiveTab(t.id, tabs[0].id)} onDoubleClick={() => setRenaming(t.id)}>{t.name || "Untitled"}</button>
          {editing && t.id === active && tabs.length > 1 && (
            <button className="tab-x" aria-label={`Delete tab ${t.name}`} data-tip="Delete tab" onClick={() => setDel(t.id)}><X size={10} /></button>
          )}
        </span>
      ))}
      <span style={{ position: "relative", display: "inline-flex" }}>
        <button className="tab-add" aria-label="Add tab" data-tip="Add tab" aria-expanded={addMenu} onClick={() => setAddMenu((o) => !o)}><Plus size={12} /></button>
        {addMenu && (
          <Popover float onClose={() => setAddMenu(false)} style={{ top: 20, left: 0, width: 240 }} label="Add tab">
            <div className="menu">
              <button className="rich" onClick={() => add("board")}><LayoutGrid size={14} /><span>Board<span className="caption">Widgets lined up, no overlap</span></span></button>
              <button className="rich" onClick={() => add("whiteboard")}><Grid3x3 size={14} /><span>Whiteboard<span className="caption">Dot grid, pan with middle or Shift + right drag</span></span></button>
            </div>
          </Popover>
        )}
      </span>
      {delTab && <Confirm title={`Delete tab "${delTab.name}"?`} confirmLabel="Delete tab"
        text="Its widgets are hidden, not deleted (bring them back with Add widget). Its text boxes, notes and shapes are deleted."
        onCancel={() => setDel(null)} onConfirm={() => { remove(delTab.id); setDel(null); }} />}
    </nav>
  );
}

function TabNameInput({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <input ref={ref} className="tab-input" aria-label="Tab name" value={v} maxLength={40} onChange={(e) => setV(e.target.value)}
      onBlur={() => onDone(v)} onKeyDown={(e) => { if (e.key === "Enter") onDone(v); if (e.key === "Escape") onDone(null); }} />
  );
}

/** Edit layout: add a free element (text box, sticky note, shape, line, arrow, symbol) to the tab shown now. */
function InsertMenu({ onClose }: { onClose: () => void }) {
  const tab = useActiveTab();
  return (
    <Popover float onClose={onClose} style={{ right: 0, top: 24, width: 240 }} label="Insert">
      <div className="menu">
        <div className="label" style={{ padding: "4px 10px" }}>Insert on this tab</div>
        {elementKinds.filter((k) => k !== "symbol" && k !== "image").map((k) => (
          <button key={k} onClick={() => { insertElement(k, tab); onClose(); }}>{elementLabels[k]}</button>
        ))}
        <label className="menu-file">
          Image… <span className="caption">(or drop / paste on the board)</span>
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden aria-label="Add image"
            onChange={(e) => { const files = Array.from(e.target.files ?? []); onClose(); const bw = document.querySelector(".board")?.clientWidth ?? 1920; void addImageFiles(files, tab, bw / 1920); }} />
        </label>
        <hr />
        <div className="label" style={{ padding: "4px 10px" }}>Symbols</div>
        <div className="sym-grid">
          {symbolGlyphs.map((g) => <button key={g} aria-label={`Symbol ${g}`} onClick={() => { insertElement("symbol", tab, g); onClose(); }}>{g}</button>)}
        </div>
      </div>
    </Popover>
  );
}
