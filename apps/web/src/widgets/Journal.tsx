import { useEffect, useRef, useState } from "react";
import type { JournalEntry } from "@pd/shared";
import { Copy, Download, NotebookPen, Plus, Search } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { store, useDoc } from "../lib/store";
import { Markdown } from "../lib/markdown";
import { EmptyState, Segmented } from "../ui/ui";
import { copyText, cx, downloadText, slug, uid } from "../lib/util";
import { isoInZone } from "@pd/shared";
import { dateKeyInZone, fmtDayHeader, partsInZone } from "../lib/time";

const pad = (n: number) => String(n).padStart(2, "0");

export function entryMarkdown(e: JournalEntry, tz: string) {
  const title = e.title?.trim() ?? "";
  return `---\ndate: ${isoInZone(new Date(e.createdAt), tz)}\ntitle: ${JSON.stringify(title)}\n---\n\n${e.body.trim()}\n`;
}
export function entryFileName(e: JournalEntry, tz: string) {
  const p = partsInZone(new Date(e.createdAt), tz);
  const s = slug(e.title ?? "") || slug(e.body.split("\n")[0] ?? "") || "entry";
  return `${p.year}-${pad(p.month)}-${pad(p.day)}-${pad(p.hour)}${pad(p.minute)}-${s.slice(0, 40)}.md`;
}

export function Journal() {
  const { widget, setConfig, width } = useWidget();
  const entries = useDoc("journal").entries;
  const tz = useDoc("settings").timezone;
  const filter = cfg<"all" | "not_filed">(widget, "filter", "all");
  const [q, setQ] = useState("");
  const [editor, setEditor] = useState<{ id: string | null; isNew: boolean } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = (t: string) => { setStatus(t); if (statusTimer.current) clearTimeout(statusTimer.current); statusTimer.current = setTimeout(() => setStatus(null), 3000); };

  const needle = q.trim().toLowerCase();
  const shown = entries
    .filter((e) => filter === "all" || !e.filed)
    .filter((e) => !needle || (e.title ?? "").toLowerCase().includes(needle) || e.body.toLowerCase().includes(needle))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const days: { key: string; list: JournalEntry[] }[] = [];
  for (const e of shown) {
    const k = dateKeyInZone(new Date(e.createdAt), tz);
    if (days.at(-1)?.key !== k) days.push({ key: k, list: [] });
    days.at(-1)!.list.push(e);
  }

  const setFiled = (id: string, filed: boolean) => store.update("journal", (d) => { const e = d.entries.find((x) => x.id === id); if (e) e.filed = filed; });
  const copy = async (e: JournalEntry) => {
    const ok = await copyText(entryMarkdown(e, tz));
    const p = partsInZone(new Date(e.createdAt), tz);
    flash(ok ? `Copied entry ${pad(p.hour)}:${pad(p.minute)} as Markdown` : "Copy failed");
  };
  const download = (e: JournalEntry) => { const n = entryFileName(e, tz); downloadText(n, entryMarkdown(e, tz)); flash(`Downloaded ${n}`); };
  const downloadDay = (key: string) => {
    const list = entries.filter((e) => dateKeyInZone(new Date(e.createdAt), tz) === key).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    downloadText(`${key}.md`, list.map((e) => entryMarkdown(e, tz)).join("\n"));
    flash(`Downloaded ${key}.md`);
  };

  const notFiled = entries.filter((e) => !e.filed).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !editor) { e.preventDefault(); setEditor({ id: null, isNew: true }); } }}>
      <div className="row w-pad" style={{ paddingBottom: 8 }}>
        <label className="search grow">
          <Search size={14} aria-hidden />
          <input className="input" placeholder="Search" aria-label="Search journal" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Segmented label="Filter entries" value={filter} onChange={(v) => setConfig({ filter: v })}
          options={[{ value: "all", label: "All" }, { value: "not_filed", label: width < 380 ? "Open" : "Not filed" }]} />
        <button className="btn small primary" onClick={() => setEditor({ id: null, isNew: true })} title="New entry (Ctrl/Cmd+Enter)"><Plus size={14} />New</button>
      </div>
      <div className="scroll grow" style={{ padding: "0 12px 4px" }}>
        {editor?.isNew && <EntryEditor id={editor.id} onCreated={(id) => setEditor({ id, isNew: true })} onClose={() => setEditor(null)} isNew />}
        {entries.length === 0 && !editor && <EmptyState icon={<NotebookPen size={24} />} title="No entries yet" help="Write down whatever comes to mind. Ctrl/Cmd+Enter saves." />}
        {entries.length > 0 && shown.length === 0 && <div className="caption" style={{ padding: 8 }}>No entries match.</div>}
        {days.map((d) => (
          <section key={d.key} style={{ marginBottom: 8 }}>
            <div className="row" style={{ margin: "6px 0 4px" }}>
              <span className="label">{fmtDayHeader(d.key)}</span>
              <span className="grow" style={{ borderTop: "1px solid var(--line)" }} />
              <button className="icon-btn sm" aria-label={`Download day ${d.key}`} title="Download day" onClick={() => downloadDay(d.key)}><Download size={14} /></button>
            </div>
            {d.list.map((e) => editor && !editor.isNew && editor.id === e.id ? (
              <EntryEditor key={e.id} id={e.id} onClose={() => setEditor(null)} />
            ) : (
              <div key={e.id} className={cx("j-entry", e.filed && "filed")}>
                <span className="mono caption" style={{ width: 38, flex: "none", paddingTop: 2 }}>{(() => { const p = partsInZone(new Date(e.createdAt), tz); return `${pad(p.hour)}:${pad(p.minute)}`; })()}</span>
                <button className="j-body" onClick={() => setEditor({ id: e.id, isNew: false })} aria-label={`Edit entry ${e.title ?? ""}`}>
                  {e.title && <span style={{ display: "block", font: "600 13px/18px var(--font-sans)" }}>{e.title}</span>}
                  <Markdown text={e.body} />
                </button>
                <span className="row" style={{ gap: 0, alignSelf: "flex-start" }}>
                  <label className="row caption" style={{ gap: 4, marginRight: 4 }} title="Filed in Obsidian">
                    <input type="checkbox" checked={e.filed} onChange={(ev) => setFiled(e.id, ev.target.checked)} aria-label={`Filed: ${e.title || "entry"}`} />{width >= 420 && "Filed"}
                  </label>
                  <button className="icon-btn sm" aria-label="Copy as Markdown" title="Copy as Markdown" onClick={() => void copy(e)}><Copy size={14} /></button>
                  <button className="icon-btn sm" aria-label="Download .md" title="Download .md" onClick={() => download(e)}><Download size={14} /></button>
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>
      <div className="mono caption" style={{ height: 22, padding: "0 12px", display: "flex", alignItems: "center", color: status ? "var(--amber)" : undefined }} role="status">
        {status ?? `${entries.length} entr${entries.length === 1 ? "y" : "ies"} · ${notFiled} not filed`}
      </div>
    </div>
  );
}

/** Inline editor. A new entry is created on the first keystroke and autosaved about 1 s after typing stops. */
function EntryEditor({ id, onClose, onCreated, isNew }: { id: string | null; onClose: () => void; onCreated?: (id: string) => void; isNew?: boolean }) {
  const entry = useDoc("journal").entries.find((e) => e.id === id);
  const [preview, setPreview] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { bodyRef.current?.focus(); }, []);

  const change = (p: { title?: string; body?: string }) => {
    const now = new Date().toISOString();
    if (!entry) {
      const nid = uid();
      store.update("journal", (d) => { d.entries.push({ id: nid, createdAt: now, updatedAt: now, title: p.title, body: p.body ?? "", filed: false }); });
      onCreated?.(nid);
      return;
    }
    store.update("journal", (d) => {
      const e = d.entries.find((x) => x.id === entry.id);
      if (!e) return;
      if (p.title !== undefined) { if (p.title) e.title = p.title; else delete e.title; }
      if (p.body !== undefined) e.body = p.body;
      e.updatedAt = now;
    });
  };
  const finish = () => {
    if (entry && !entry.body.trim() && !entry.title?.trim()) store.update("journal", (d) => { d.entries = d.entries.filter((e) => e.id !== entry.id); });
    else store.flushAll();
    onClose();
  };
  const cancel = () => {
    if (isNew && entry) store.update("journal", (d) => { d.entries = d.entries.filter((e) => e.id !== entry.id); });
    onClose();
  };

  return (
    <div className="j-editor" onKeyDown={(e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); e.stopPropagation(); finish(); }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(); }
    }}>
      <input className="input" placeholder="Title (optional)" aria-label="Entry title" value={entry?.title ?? ""} maxLength={300}
        style={{ fontWeight: 600, fontSize: 13, height: 32 }} onChange={(e) => change({ title: e.target.value })} />
      {preview ? <div className="md-preview"><Markdown text={entry?.body ?? ""} /></div> : (
        <textarea ref={bodyRef} className="textarea" rows={5} placeholder="Write in Markdown…" aria-label="Entry text (Markdown)" value={entry?.body ?? ""}
          onChange={(e) => change({ body: e.target.value })} />
      )}
      <div className="row">
        <span className="caption grow">Markdown · Ctrl/Cmd+Enter saves</span>
        <button className="btn small ghost" aria-pressed={preview} onClick={() => setPreview((p) => !p)} style={preview ? { color: "var(--amber)" } : undefined}>Preview</button>
        <button className="btn small" onClick={cancel}>{isNew ? "Cancel" : "Close"}</button>
        <button className="btn small primary" onClick={finish}>Save</button>
      </div>
    </div>
  );
}
