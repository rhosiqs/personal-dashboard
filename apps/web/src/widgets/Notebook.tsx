import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { EditorState, Compartment, type Extension } from "@codemirror/state";
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, highlightSpecialChars,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { search, searchKeymap, openSearchPanel, highlightSelectionMatches } from "@codemirror/search";
import { HighlightStyle, StreamLanguage, syntaxHighlighting, indentUnit, bracketMatching } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { markdown } from "@codemirror/lang-markdown";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { python } from "@codemirror/lang-python";
import { yaml } from "@codemirror/lang-yaml";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { sql } from "@codemirror/lang-sql";
import { r } from "@codemirror/legacy-modes/mode/r";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import type { NotebookFileMeta, NotebookIndex } from "@pd/shared";
import { FilePlus, FileCode2, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Search, Trash2, WrapText, X } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { HeaderActions } from "../canvas/WidgetFrame";
import { api, ApiError } from "../lib/api";
import { store, useDoc } from "../lib/store";
import { Markdown } from "../lib/markdown";
import { Confirm, Dialog, EmptyState, Popover, Segmented } from "../ui/ui";
import { Select } from "../ui/Select";
import { clampN, cx } from "../lib/util";
import { findPanel } from "./notebookFind";

// ---- buffers (memory only; the server holds the files) ----------------------

type Buf = { content: string; saved: string; rev: number; loaded: boolean; saving: boolean; state?: EditorState; error?: string; reload?: boolean };
const bufs = new Map<string, Buf>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const subs = new Set<() => void>();
let bver = 0;
const bump = () => { bver++; subs.forEach((f) => f()); };
const useBufs = () => useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, () => bver);
const MAX = 2 * 1024 * 1024;

async function loadFile(id: string) {
  if (bufs.get(id)?.loaded) return;
  bufs.set(id, { content: "", saved: "", rev: 0, loaded: false, saving: false });
  try {
    const r = await api<{ file: NotebookFileMeta; content: string }>("GET", `/api/notebook/files/${encodeURIComponent(id)}`);
    bufs.set(id, { content: r.content, saved: r.content, rev: r.file.rev ?? 0, loaded: true, saving: false });
  } catch (e) {
    bufs.set(id, { content: "", saved: "", rev: 0, loaded: true, saving: false, error: (e as Error).message });
  }
  bump();
}

const saving = new Map<string, Promise<void>>();
/** Save a file. A call made while a save is running waits for it and then saves what is left, so the
 *  next request (a rename too) always carries the current revision. */
async function saveFile(id: string): Promise<void> {
  const t = timers.get(id);
  if (t) { clearTimeout(t); timers.delete(id); }
  const running = saving.get(id);
  if (running) { await running; return saveFile(id); }
  const p = saveNow(id);
  saving.set(id, p);
  try { await p; } finally { if (saving.get(id) === p) saving.delete(id); }
}
async function saveNow(id: string) {
  const b = bufs.get(id);
  if (!b || !b.loaded || b.content === b.saved) { store.markDirty(`nb:${id}`, false); return; }
  if (new Blob([b.content]).size > MAX) { store.showToast({ kind: "error", text: "File is larger than 2 MB; not saved" }); return; }
  b.saving = true; bump();
  const sent = b.content;
  try {
    const r = await store.track(api<{ index: NotebookIndex; file: NotebookFileMeta }>("PUT", `/api/notebook/files/${encodeURIComponent(id)}`, { content: sent }, { ifMatch: b.rev }));
    b.saved = sent; b.rev = r.file.rev ?? b.rev + 1;
    b.error = undefined;
    store.set("notebook", r.index);
  } catch (e) {
    const err = e as ApiError;
    if (err.status === 409) {
      const cur = (err.body as { current?: { file: NotebookFileMeta; content: string } })?.current;
      if (cur) { b.content = cur.content; b.saved = cur.content; b.rev = cur.file.rev ?? 0; b.state = undefined; b.reload = true; }
      store.showToast({ text: "Updated on another device. The latest version was loaded.", kind: "info" });
    } else {
      // One toast per failure streak, then keep retrying with a growing delay.
      fails.set(id, (fails.get(id) ?? 0) + 1);
      if (fails.get(id) === 1) store.showToast({ kind: "error", text: `Could not save, retrying: ${err.message}`, action: { label: "Retry now", run: () => void saveFile(id) } });
    }
  } finally {
    b.saving = false; bump();
    if (b.content === b.saved) fails.delete(id);
    store.markDirty(`nb:${id}`, b.content !== b.saved);
    if (b.content !== b.saved && !timers.has(id)) schedule(id, Math.min(30_000, 1000 * 2 ** Math.min(fails.get(id) ?? 0, 5)));
  }
}
const fails = new Map<string, number>();
function schedule(id: string, delay = 1000) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  store.markDirty(`nb:${id}`, true);
  timers.set(id, setTimeout(() => { timers.delete(id); void saveFile(id); }, delay));
}
if (typeof window !== "undefined") window.addEventListener("beforeunload", () => { for (const id of timers.keys()) void saveFile(id); });

/** Word count: runs of letters or digits count as one word each; every Chinese, Japanese or Korean
 *  character counts as one word, as word processors count them. */
function countWords(raw: string) {
  const text = raw.replace(/<\/?[a-z][^>]*>/gi, " "); // HTML tags are markup, not words
  const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0;
  const other = text.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)?.length ?? 0;
  return { words: cjk + other, chars: [...text.replace(/\s/g, "")].length };
}

/** Name shown for a file: a draft has no chosen name yet ("Untitled 2"). */
export const shownName = (f: NotebookFileMeta) => (f.draft ? f.name.replace(/\.md$/, "") : f.name);
/** A suggested file name for a draft, from its first line. */
function suggestName(content: string) {
  const first = content.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
  const s = first.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${s || "untitled"}.md`;
}

// ---- languages and theme ----------------------------------------------------

export function langFor(name: string): { label: string; ext: () => Extension } {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  switch (ext) {
    case "md": case "markdown": return { label: "Markdown", ext: () => markdown() };
    case "js": case "mjs": case "cjs": return { label: "JavaScript", ext: () => javascript() };
    case "jsx": return { label: "JavaScript", ext: () => javascript({ jsx: true }) };
    case "ts": return { label: "TypeScript", ext: () => javascript({ typescript: true }) };
    case "tsx": return { label: "TypeScript", ext: () => javascript({ typescript: true, jsx: true }) };
    case "json": return { label: "JSON", ext: () => json() };
    case "py": return { label: "Python", ext: () => python() };
    case "r": return { label: "R", ext: () => StreamLanguage.define(r) };
    case "sh": case "bash": case "zsh": return { label: "Shell", ext: () => StreamLanguage.define(shell) };
    case "yaml": case "yml": return { label: "YAML", ext: () => yaml() };
    case "html": case "htm": return { label: "HTML", ext: () => html() };
    case "css": return { label: "CSS", ext: () => css() };
    case "sql": return { label: "SQL", ext: () => sql() };
    default: return { label: "Plain text", ext: () => [] };
  }
}

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword], color: "var(--syntax-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp, t.attributeValue], color: "var(--syntax-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--syntax-number)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.className, t.typeName, t.tagName], color: "var(--syntax-function)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: t.heading, fontWeight: "600", color: "var(--text)" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.link, textDecoration: "underline" },
  { tag: [t.propertyName, t.attributeName], color: "var(--syntax-function)" },
  { tag: t.meta, color: "var(--text-muted)" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--ink)", color: "var(--text)", fontSize: "12px" },
  ".cm-content": { fontFamily: "var(--font-mono)", lineHeight: "20px", caretColor: "var(--amber)" },
  ".cm-scroller": { fontFamily: "var(--font-mono)" },
  ".cm-gutters": { backgroundColor: "var(--ink)", color: "var(--text-muted)", border: "none", minWidth: "40px" },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--navy) 45%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text-secondary)" },
  ".cm-cursor": { borderLeftColor: "var(--amber)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "var(--navy) !important" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--amber) 45%, transparent)" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "var(--amber)", color: "var(--ink)" },
  ".cm-panels": { backgroundColor: "var(--surface)", color: "var(--text)", borderBottom: "1px solid var(--line)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--line)" },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--amber) 20%, transparent)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "transparent", outline: "1px solid var(--text-muted)" },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "var(--role-red-fill)", color: "var(--role-red)" },
  ".cm-specialChar": { color: "var(--role-red)" },
  // The "go to line" box (Ctrl/Cmd+Alt+G) keeps CodeMirror's markup.
  ".cm-dialog": { padding: "6px 34px 6px 8px", fontFamily: "var(--font-sans)", fontSize: "12px" },
  ".cm-dialog label": { color: "var(--text-secondary)", fontSize: "12px" },
  ".cm-dialog-close": { color: "var(--text-secondary)", fontSize: "16px", top: "6px", right: "10px" },
  ".cm-textfield": { backgroundColor: "var(--ink)", border: "1px solid var(--line)", borderRadius: "6px", color: "var(--text)", padding: "3px 6px" },
  ".cm-textfield:focus": { outline: "none", borderColor: "var(--amber)", borderWidth: "2px" },
  ".cm-button": { backgroundImage: "none", backgroundColor: "var(--raised)", border: "1px solid var(--line)", borderRadius: "6px", color: "var(--text)", padding: "2px 8px" },
});

// ---- widget -----------------------------------------------------------------

export function Notebook() {
  const { widget, setConfig, width, fullscreen } = useWidget();
  const index = useDoc("notebook");
  const settings = useDoc("settings");
  useBufs();
  const preview = cfg<"source" | "split" | "preview">(widget, "preview", "source");
  const filesOn = cfg<boolean>(widget, "showFiles", true);
  const showFiles = (width >= 560 || fullscreen) && filesOn;
  // Draggable split between the file list and the editor (2026-12-21); stored per widget.
  const fullW = fullscreen ? window.innerWidth : width;
  const savedW = cfg<number>(widget, "filesWidth", 176);
  const [liveW, setLiveW] = useState<number | null>(null);
  const filesW = Math.round(clampN(liveW ?? savedW, 120, Math.max(140, fullW * 0.6)));
  const startSplit = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    const sx = e.clientX, w0 = filesW;
    let last = w0;
    const move = (ev: PointerEvent) => { last = w0 + ev.clientX - sx; setLiveW(last); };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      setLiveW(null);
      setConfig({ filesWidth: Math.round(clampN(last, 120, Math.max(140, fullW * 0.6))) });
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "rename" | "delete"; file: NotebookFileMeta } | { kind: "saveDraft"; file: NotebookFileMeta; closing: boolean } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [filesMenu, setFilesMenu] = useState(false);
  const viewRef = useRef<EditorView | null>(null);
  const [pos, setPos] = useState({ line: 1, col: 1 });

  const files = index.files;
  // Files are shared by every Notebook widget; each extra Notebook keeps its own open tabs in its config.
  const primary = widget.id === widget.type;
  const tabs = primary ? { openTabs: index.openTabs, activeTab: index.activeTab } : { openTabs: cfg<string[]>(widget, "openTabs", []), activeTab: cfg<string | undefined>(widget, "activeTab", undefined) };
  const open = tabs.openTabs.filter((id) => files.some((f) => f.id === id));
  const active = tabs.activeTab && open.includes(tabs.activeTab) ? tabs.activeTab : open[0];
  const meta = files.find((f) => f.id === active);
  const buf = active ? bufs.get(active) : undefined;

  useEffect(() => { if (active) void loadFile(active); }, [active]);

  const saveTabs = (openTabs: string[], activeTab?: string) => {
    if (!primary) { setConfig({ openTabs, activeTab: activeTab ?? null }); return; }
    store.set("notebook", { ...store.get("notebook"), openTabs, activeTab });
    void store.track(api<{ index: NotebookIndex }>("PUT", "/api/notebook/tabs", { openTabs, activeTab })).then((r) => store.set("notebook", r.index)).catch(() => undefined);
  };
  const openFile = (id: string) => { saveTabs(open.includes(id) ? open : [...open, id], id); setFilesMenu(false); };
  const closeTab = (id: string, force = false) => {
    const f = files.find((x) => x.id === id);
    // A draft asks on close: name it and keep it, or discard it. An empty draft just goes.
    if (f?.draft && !force) {
      const b = bufs.get(id);
      if (!b?.loaded || b.content.trim()) { setDialog({ kind: "saveDraft", file: f, closing: true }); return; }
      void remove(f);
      return;
    }
    void saveFile(id);
    const i = open.indexOf(id);
    const next = open.filter((x) => x !== id);
    saveTabs(next, active === id ? next[Math.max(0, i - 1)] : active);
  };

  const create = async (name: string) => {
    try {
      const r = await store.track(api<{ index: NotebookIndex; file: NotebookFileMeta; content: string }>("POST", "/api/notebook/files", { name, content: "" }));
      bufs.set(r.file.id, { content: "", saved: "", rev: r.file.rev ?? 1, loaded: true, saving: false });
      store.set("notebook", r.index);
    } catch (e) { store.showToast({ kind: "error", text: `Could not create the file: ${(e as Error).message}` }); }
  };
  const rename = async (f: NotebookFileMeta, name: string, keep = false) => {
    await saveFile(f.id);
    const b = bufs.get(f.id);
    try {
      const body = keep ? { name, draft: false } : { name };
      const r = await store.track(api<{ index: NotebookIndex; file: NotebookFileMeta }>("PUT", `/api/notebook/files/${encodeURIComponent(f.id)}`, body, { ifMatch: b?.rev ?? f.rev ?? 0 }));
      if (b) { b.rev = r.file.rev ?? b.rev; b.state = undefined; }
      store.set("notebook", r.index); bump();
      return true;
    } catch (e) { store.showToast({ kind: "error", text: `Could not ${keep ? "save" : "rename"}: ${(e as Error).message}` }); return false; }
  };
  /** Notepad-style: a new untitled note opens at once; it is saved on the server as you type. */
  const newDraft = async () => {
    const names = new Set(files.map((f) => f.name));
    let n = 1;
    while (names.has(`Untitled ${n}.md`)) n++;
    try {
      const r = await store.track(api<{ index: NotebookIndex; file: NotebookFileMeta }>("POST", "/api/notebook/files", { name: `Untitled ${n}.md`, content: "", draft: true }));
      bufs.set(r.file.id, { content: "", saved: "", rev: r.file.rev ?? 1, loaded: true, saving: false });
      setFocusId(r.file.id);
      store.set("notebook", r.index);
    } catch (e) { store.showToast({ kind: "error", text: `Could not start a note: ${(e as Error).message}` }); }
  };
  const remove = async (f: NotebookFileMeta) => {
    const t = timers.get(f.id); if (t) { clearTimeout(t); timers.delete(f.id); }
    try {
      const r = await store.track(api<{ index: NotebookIndex }>("DELETE", `/api/notebook/files/${encodeURIComponent(f.id)}`));
      bufs.delete(f.id); store.markDirty(`nb:${f.id}`, false);
      store.set("notebook", r.index);
    } catch (e) { store.showToast({ kind: "error", text: `Could not delete: ${(e as Error).message}` }); }
  };

  const isMd = !!meta && /\.(md|markdown)$/i.test(meta.name);
  const mode = isMd ? preview : "source";
  const lang = meta ? langFor(meta.name) : null;
  const dirty = !!buf && buf.loaded && buf.content !== buf.saved;
  const counts = useMemo(() => (buf?.loaded ? countWords(buf.content) : null), [buf?.loaded, buf?.content]);

  const toggleWrap = () => store.update("settings", (s) => { s.notebook.wrap = !s.notebook.wrap; });

  return (
    <>
      <HeaderActions>
        <button className="icon-btn sm" aria-label="Find and replace" data-tip="Find and replace (Ctrl/Cmd+F)" disabled={!meta} onClick={() => { const v = viewRef.current; if (v) { openSearchPanel(v); } }}><Search size={16} /></button>
        <button className="icon-btn sm" aria-pressed={settings.notebook.wrap} aria-label="Word wrap" data-tip={`Word wrap: ${settings.notebook.wrap ? "on" : "off"}`} onClick={toggleWrap}><WrapText size={16} /></button>
      </HeaderActions>
      <div className="nb">
        {showFiles && (
          <aside className="nb-files" style={{ width: filesW }}>
            <div className="row" style={{ padding: "6px 8px 4px 10px" }}>
              <span className="label grow">Files</span>
              <button className="icon-btn sm" aria-label="New file" data-tip="New file" onClick={() => setDialog({ kind: "new" })}><FilePlus size={14} /></button>
              <button className="icon-btn sm" aria-label="Hide file list" data-tip="Hide file list" onClick={() => setConfig({ showFiles: false })}><PanelLeftClose size={14} /></button>
            </div>
            <div className="scroll grow">
              {files.length === 0 && <div className="caption" style={{ padding: "4px 10px" }}>No files yet.</div>}
              {[...files].sort((a, b) => a.name.localeCompare(b.name)).map((f) => (
                <div key={f.id} className={cx("nb-file", f.id === active && "sel", f.draft && "draft")}>
                  <button className="mono ellipsis grow" onClick={() => openFile(f.id)} data-tip={f.draft ? `${shownName(f)} (not saved under a name yet)` : f.name}>{shownName(f)}</button>
                  <button className="icon-btn sm" aria-label={`Rename ${f.name}`} onClick={() => setDialog({ kind: "rename", file: f })}><Pencil size={12} /></button>
                  <button className="icon-btn sm" aria-label={`Delete ${f.name}`} onClick={() => setDialog({ kind: "delete", file: f })}><Trash2 size={12} /></button>
                </div>
              ))}
            </div>
          </aside>
        )}
        {showFiles && (
          <div className="nb-split" role="separator" aria-orientation="vertical" aria-label="Resize file list" aria-valuenow={filesW}
            tabIndex={0} onPointerDown={startSplit} onDoubleClick={() => setConfig({ filesWidth: 176 })}
            onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); setConfig({ filesWidth: Math.round(clampN(filesW + (e.key === "ArrowLeft" ? -16 : 16), 120, Math.max(140, fullW * 0.6))) }); } }} />
        )}
        <div className="nb-main">
          <div className="nb-tabs" role="tablist" aria-label="Open files">
            {!showFiles && (width >= 560 || fullscreen) && (
              <button className="icon-btn sm" style={{ flex: "none" }} aria-label="Show file list" data-tip="Show file list" onClick={() => setConfig({ showFiles: true })}><PanelLeftOpen size={14} /></button>
            )}
            {!showFiles && (
              <span style={{ position: "relative", flex: "none" }}>
                <button className="icon-btn sm" aria-label="Files" aria-expanded={filesMenu} onClick={() => setFilesMenu((m) => !m)}><FileCode2 size={14} /></button>
                {filesMenu && (
                  <Popover float onClose={() => setFilesMenu(false)} style={{ top: 30, left: 0, width: 220, maxHeight: 280, overflow: "auto" }} label="Files">
                    <div className="menu">
                      <button onClick={() => { setFilesMenu(false); void newDraft(); }}><Plus size={14} />New note</button>
                      <button onClick={() => { setFilesMenu(false); setDialog({ kind: "new" }); }}><FilePlus size={14} />New file…</button>
                      <hr />
                      {files.map((f) => <button key={f.id} className="mono" onClick={() => openFile(f.id)}>{shownName(f)}</button>)}
                    </div>
                  </Popover>
                )}
              </span>
            )}
            <div className="nb-tabstrip">
              {open.map((id) => {
                const f = files.find((x) => x.id === id)!;
                const b = bufs.get(id);
                const d = !!b && b.loaded && b.content !== b.saved;
                return (
                  <div key={id} className={cx("nb-tab", id === active && "active", f.draft && "draft")} role="tab" aria-selected={id === active}>
                    <button className="mono ellipsis" onClick={() => saveTabs(open, id)} onDoubleClick={() => setDialog(f.draft ? { kind: "saveDraft", file: f, closing: false } : { kind: "rename", file: f })}>{shownName(f)}</button>
                    {d && <span className="unsaved" aria-label="Unsaved changes" />}
                    <button className="icon-btn sm" aria-label={`Close ${shownName(f)}`} onClick={() => closeTab(id)}><X size={12} /></button>
                  </div>
                );
              })}
              <button className="icon-btn sm nb-new" aria-label="New note" data-tip="New note (no file name needed)" onClick={() => void newDraft()}><Plus size={14} /></button>
            </div>
            {isMd && (
              <span style={{ flex: "none", paddingRight: 6 }}>
                <Segmented label="Markdown view" value={preview} onChange={(v) => setConfig({ preview: v })}
                  options={width >= 620 || fullscreen ? [{ value: "source", label: "Source" }, { value: "split", label: "Split" }, { value: "preview", label: "Preview" }] : [{ value: "source", label: "Source" }, { value: "preview", label: "Preview" }]} />
              </span>
            )}
          </div>
          {!meta ? (
            <EmptyState icon={<FileCode2 size={24} />} title={files.length ? "No file open" : "No files yet"} help="Start a note and type right away; it is saved on the server as you go. You name it when you close it."
              action={<span className="row" style={{ justifyContent: "center" }}><button className="btn primary" onClick={() => void newDraft()}><Plus size={14} />New note</button><button className="btn" onClick={() => setDialog({ kind: "new" })}><FilePlus size={14} />New file…</button></span>} />
          ) : !buf?.loaded ? (
            <div className="w-pad" aria-busy="true" style={{ paddingTop: 12 }}><div className="skel" style={{ width: "60%" }} /></div>
          ) : buf.error ? (
            <div className="banner error" role="alert" style={{ margin: 12 }}>Could not open {meta.name}: {buf.error}</div>
          ) : (
            <div className="nb-editor-wrap" style={{ gridTemplateColumns: mode === "split" ? "1fr 1fr" : "1fr" }}>
              {mode !== "preview" && (
                <Editor key={active} id={active!} name={meta.name} wrap={settings.notebook.wrap} tabSize={settings.notebook.tabSize}
                  viewRef={viewRef} onPos={setPos} autoFocus={focusId === active}
                  onSave={meta.draft ? () => setDialog({ kind: "saveDraft", file: meta, closing: false }) : undefined} />
              )}
              {mode !== "source" && <div className="scroll nb-preview"><Markdown text={buf.content} /></div>}
            </div>
          )}
          <div className="nb-status mono">
            <span>{lang?.label ?? "—"}</span>·<span>Spaces: {settings.notebook.tabSize}</span>·<span>Wrap: {settings.notebook.wrap ? "on" : "off"}</span>
            {meta && <>·<span>Ln {pos.line}, Col {pos.col}</span></>}
            {meta && counts && <>·<span data-tip={`${counts.chars.toLocaleString("en-US")} characters`}>{counts.words.toLocaleString("en-US")} {counts.words === 1 ? "word" : "words"}</span></>}
            <span className="grow" />
            {meta && <span>{buf?.saving ? "Saving…" : dirty ? "Unsaved" : meta.draft ? "Draft saved" : "Saved"}</span>}
          </div>
        </div>
      </div>
      {dialog?.kind === "new" && <NameDialog title="New file" initial="untitled.md" onClose={() => setDialog(null)} onSave={(n) => { void create(n); setDialog(null); }} existing={files.map((f) => f.name)} />}
      {dialog?.kind === "rename" && <NameDialog title="Rename file" initial={dialog.file.name} onClose={() => setDialog(null)} onSave={(n) => { void rename(dialog.file, n); setDialog(null); }} existing={files.filter((f) => f.id !== dialog.file.id).map((f) => f.name)} />}
      {dialog?.kind === "saveDraft" && (
        <SaveDraftDialog file={dialog.file} closing={dialog.closing} suggested={suggestName(bufs.get(dialog.file.id)?.content ?? "")}
          existing={files.filter((f) => f.id !== dialog.file.id).map((f) => f.name)}
          onCancel={() => setDialog(null)}
          onDiscard={() => { const f = dialog.file; setDialog(null); void remove(f); }}
          onSave={(n) => { const { file, closing } = dialog; setDialog(null); void rename(file, n, true).then((ok) => { if (ok && closing) closeTab(file.id, true); }); }} />
      )}
      {dialog?.kind === "delete" && <Confirm title="Delete this file?" text={`“${dialog.file.name}” is deleted from the server. This cannot be undone.`} confirmLabel="Delete"
        onCancel={() => setDialog(null)} onConfirm={() => { void remove(dialog.file); setDialog(null); }} />}
    </>
  );
}

function SaveDraftDialog({ file, closing, suggested, existing, onSave, onDiscard, onCancel }: {
  file: NotebookFileMeta; closing: boolean; suggested: string; existing: string[]; onSave: (n: string) => void; onDiscard: () => void; onCancel: () => void;
}) {
  const [name, setName] = useState(suggested);
  const n = name.trim();
  const err = !n ? "Enter a name" : /[/\\]/.test(n) ? "No slashes in file names" : existing.includes(n) ? "A file with this name exists" : null;
  return (
    <Dialog title={closing ? `Save “${shownName(file)}” before closing?` : `Save “${shownName(file)}” as a file`} onClose={onCancel}
      footer={<>
        <button className="btn" onClick={onCancel}>Cancel</button>
        {closing && <button className="btn c-red" onClick={onDiscard}>Discard</button>}
        <button className="btn primary" disabled={!!err} onClick={() => onSave(n)}>Save</button>
      </>}>
      <label className="field"><span>File name (the extension sets the highlighting)</span>
        <input className="input mono" value={name} data-autofocus maxLength={200} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); if (!err) onSave(n); } }}
          onFocus={(e) => { const dot = e.target.value.lastIndexOf("."); e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length); }} />
      </label>
      {err && n && <div className="caption c-red">{err}</div>}
      {closing && <div className="caption">Discard deletes this note from the server.</div>}
    </Dialog>
  );
}

function NameDialog({ title, initial, onSave, onClose, existing }: { title: string; initial: string; onSave: (n: string) => void; onClose: () => void; existing: string[] }) {
  const [name, setName] = useState(initial);
  const n = name.trim();
  const err = !n ? "Enter a name" : /[/\\]/.test(n) ? "No slashes in file names" : existing.includes(n) ? "A file with this name exists" : null;
  return (
    <Dialog title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!!err} onClick={() => onSave(n)}>Save</button></>}>
      <label className="field"><span>File name (the extension sets the highlighting)</span>
        <input className="input mono" value={name} data-autofocus maxLength={200} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); if (!err) onSave(n); } }}
          onFocus={(e) => { const dot = e.target.value.lastIndexOf("."); e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length); }} />
      </label>
      {err && n && <div className="caption c-red">{err}</div>}
    </Dialog>
  );
}

function Editor({ id, name, wrap, tabSize, viewRef, onPos, onSave, autoFocus }: {
  id: string; name: string; wrap: boolean; tabSize: number; viewRef: React.MutableRefObject<EditorView | null>; onPos: (p: { line: number; col: number }) => void;
  onSave?: () => void; autoFocus?: boolean;
}) {
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const host = useRef<HTMLDivElement>(null);
  const comps = useRef({ lang: new Compartment(), wrap: new Compartment(), tab: new Compartment() });
  const onPosRef = useRef(onPos);
  onPosRef.current = onPos;

  const makeState = useCallback((doc: string) => EditorState.create({
    doc,
    extensions: [
      lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), drawSelection(), highlightActiveLine(),
      bracketMatching(), highlightSelectionMatches(), search({ top: true, createPanel: findPanel }),
      keymap.of([
        { key: "Mod-s", preventDefault: true, run: () => { void saveFile(id); onSaveRef.current?.(); return true; } },
        ...searchKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab,
      ]),
      syntaxHighlighting(highlight), theme,
      comps.current.lang.of(langFor(name).ext()),
      comps.current.wrap.of(wrap ? EditorView.lineWrapping : []),
      comps.current.tab.of([EditorState.tabSize.of(tabSize), indentUnit.of(" ".repeat(tabSize))]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) {
          const b = bufs.get(id);
          if (b) { b.content = u.state.doc.toString(); bump(); schedule(id); }
        }
        if (u.selectionSet || u.docChanged) {
          const head = u.state.selection.main.head;
          const line = u.state.doc.lineAt(head);
          onPosRef.current({ line: line.number, col: head - line.from + 1 });
        }
      }),
      EditorView.contentAttributes.of({ "aria-label": `Editor: ${name}` }),
    ],
  }), [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const b = bufs.get(id)!;
    const state = b.state && b.state.doc.toString() === b.content ? b.state : makeState(b.content);
    const view = new EditorView({ state, parent: host.current! });
    viewRef.current = view;
    if (autoFocus) view.focus();
    return () => {
      const bb = bufs.get(id);
      if (bb) bb.state = view.state;
      view.destroy();
      if (viewRef.current === view) viewRef.current = null;
    };
  }, [id, makeState, viewRef]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (autoFocus) viewRef.current?.focus(); }, [autoFocus, viewRef]);

  // Content replaced from outside (409 reload).
  const b = bufs.get(id);
  useEffect(() => {
    const v = viewRef.current;
    if (v && b?.reload) { b.reload = false; v.setState(makeState(b.content)); }
  });

  useEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    v.dispatch({ effects: [
      comps.current.lang.reconfigure(langFor(name).ext()),
      comps.current.wrap.reconfigure(wrap ? EditorView.lineWrapping : []),
      comps.current.tab.reconfigure([EditorState.tabSize.of(tabSize), indentUnit.of(" ".repeat(tabSize))]),
    ] });
  }, [name, wrap, tabSize, viewRef]);

  return <div ref={host} className="nb-editor" />;
}

export function NotebookSettings() {
  const settings = useDoc("settings");
  return (
    <label className="field"><span>Tab size</span>
      <Select value={settings.notebook.tabSize} onChange={(n) => store.update("settings", (s) => { s.notebook.tabSize = n; })} options={[2, 4, 8].map((n) => ({ value: n, label: `${n} spaces` }))} />
    </label>
  );
}
