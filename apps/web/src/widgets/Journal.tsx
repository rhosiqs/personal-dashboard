import { useEffect, useRef, useState } from "react";
import type { JournalEntry } from "@pd/shared";
import { Copy, Download, NotebookPen, Plus, Search, Trash2, X } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { store, useDoc } from "../lib/store";
import { Markdown } from "../lib/markdown";
import { Dialog, EmptyState, Segmented } from "../ui/ui";
import { copyText, cx, downloadText, slug, uid } from "../lib/util";
import { isoInZone, ownedBy, ownerId } from "@pd/shared";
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
  const all = useDoc("journal").entries.filter((e) => ownedBy(e, widget));
  const entries = all.filter((e) => !e.draft);
  const draft = all.filter((e) => e.draft).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const scratchRef = useRef<HTMLTextAreaElement>(null);
  const [asking, setAsking] = useState(false);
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
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !editor && e.target !== scratchRef.current) { e.preventDefault(); scratchRef.current?.focus(); } }}>
      <div className="row w-pad" style={{ paddingBottom: 8 }}>
        <label className="search grow">
          <Search size={14} aria-hidden />
          <input className="input" placeholder="Search" aria-label="Search journal" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Segmented label="Filter entries" value={filter} onChange={(v) => setConfig({ filter: v })}
          options={[{ value: "all", label: "All" }, { value: "not_filed", label: width < 380 ? "Open" : "Not filed" }]} />
        <button className="btn small primary" onClick={() => scratchRef.current?.focus()} data-tip="New entry (Ctrl/Cmd+Enter)"><Plus size={14} />New</button>
      </div>
      <div className="scroll grow" style={{ padding: "0 12px 4px" }}>
        <Scratch draft={draft} inputRef={scratchRef} onSaved={() => flash("Entry saved")} onAskClose={() => setAsking(true)} />
        {entries.length === 0 && !draft && <EmptyState icon={<NotebookPen size={24} />} title="No entries yet" help="Just start typing above: it is kept as a draft on the server until you save it." />}
        {entries.length > 0 && shown.length === 0 && <div className="caption" style={{ padding: 8 }}>No entries match.</div>}
        {days.map((d) => (
          <section key={d.key} style={{ marginBottom: 8 }}>
            <div className="row" style={{ margin: "6px 0 4px" }}>
              <span className="label date">{fmtDayHeader(d.key)}</span>
              <span className="grow" style={{ borderTop: "1px solid var(--line)" }} />
              <button className="icon-btn sm" aria-label={`Download day ${d.key}`} data-tip="Download day" onClick={() => downloadDay(d.key)}><Download size={14} /></button>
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
                  <label className="row caption" style={{ gap: 4, marginRight: 4 }} data-tip="Filed in Obsidian">
                    <input type="checkbox" checked={e.filed} onChange={(ev) => setFiled(e.id, ev.target.checked)} aria-label={`Filed: ${e.title || "entry"}`} />{width >= 420 && "Filed"}
                  </label>
                  <button className="icon-btn sm" aria-label="Copy as Markdown" data-tip="Copy as Markdown" onClick={() => void copy(e)}><Copy size={14} /></button>
                  <button className="icon-btn sm" aria-label="Download .md" data-tip="Download .md" onClick={() => download(e)}><Download size={14} /></button>
                  <button className="icon-btn sm" aria-label={`Delete entry ${e.title ?? ""}`.trim()} data-tip="Delete entry" onClick={() => deleteEntry(e)}><Trash2 size={14} /></button>
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>
      {asking && draft && <CloseDraftDialog draft={draft} onCancel={() => setAsking(false)}
        onDiscard={() => { store.update("journal", (d) => { d.entries = d.entries.filter((x) => x.id !== draft.id); }); setAsking(false); flash("Draft discarded"); }}
        onSave={(title) => { saveDraft(draft.id, title); setAsking(false); flash("Entry saved"); }} />}
      <div className="mono caption" style={{ height: 22, padding: "0 12px", display: "flex", alignItems: "center", color: status ? "var(--amber)" : undefined }} role="status">
        {status ?? `${entries.length} entr${entries.length === 1 ? "y" : "ies"} · ${notFiled} not filed`}
      </div>
    </div>
  );
}

function saveDraft(id: string, title?: string) {
  store.update("journal", (d) => {
    const e = d.entries.find((x) => x.id === id);
    if (!e) return;
    delete e.draft;
    if (title?.trim()) e.title = title.trim();
    e.updatedAt = new Date().toISOString();
  });
  store.flushAll();
}

/**
 * Notepad-style scratch box at the top: type right away, no title or file name needed. The text is kept on the
 * server as a draft entry as you type; Save (or Ctrl/Cmd+Enter) turns it into an entry; the close button asks.
 */
function Scratch({ draft, inputRef, onSaved, onAskClose }: { draft?: JournalEntry; inputRef: React.RefObject<HTMLTextAreaElement | null>; onSaved: () => void; onAskClose: () => void }) {
  const owner = ownerId(useWidget().widget);
  const change = (body: string) => {
    const now = new Date().toISOString();
    if (!draft) {
      if (!body) return;
      store.update("journal", (d) => { d.entries.push({ id: uid(), ...(owner ? { widgetId: owner } : {}), createdAt: now, updatedAt: now, body, filed: false, draft: true }); });
      return;
    }
    store.update("journal", (d) => { const e = d.entries.find((x) => x.id === draft.id); if (e) { e.body = body; e.updatedAt = now; } });
  };
  const has = !!draft?.body.trim();
  return (
    <div className="j-scratch">
      <textarea ref={inputRef} className="textarea" rows={3} placeholder="Start writing… (kept as a draft until you save it)" aria-label="New entry (Markdown)"
        value={draft?.body ?? ""} onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && draft && has) { e.preventDefault(); e.stopPropagation(); saveDraft(draft.id); onSaved(); } }} />
      {draft && (
        <div className="row">
          <span className="caption grow">Draft · saved on the server · Ctrl/Cmd+Enter saves as an entry</span>
          <button className="icon-btn sm" aria-label="Close draft" data-tip="Close draft" onClick={() => (has ? onAskClose() : store.update("journal", (d) => { d.entries = d.entries.filter((x) => x.id !== draft.id); }))}><X size={14} /></button>
          <button className="btn small primary" disabled={!has} onClick={() => { saveDraft(draft.id); onSaved(); }}>Save entry</button>
        </div>
      )}
    </div>
  );
}

function CloseDraftDialog({ draft, onSave, onDiscard, onCancel }: { draft: JournalEntry; onSave: (title: string) => void; onDiscard: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState(draft.title ?? "");
  return (
    <Dialog title="Save this draft as an entry?" onClose={onCancel}
      footer={<><button className="btn" onClick={onCancel}>Cancel</button><button className="btn c-red" onClick={onDiscard}>Discard</button><button className="btn primary" onClick={() => onSave(title)}>Save entry</button></>}>
      <label className="field"><span>Title (optional)</span>
        <input className="input" value={title} data-autofocus maxLength={300} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); onSave(title); } }} />
      </label>
      <div className="caption">Discard deletes the draft from the server.</div>
    </Dialog>
  );
}

/** Inline editor. A new entry is created on the first keystroke and autosaved about 1 s after typing stops. */
function EntryEditor({ id, onClose, onCreated, isNew }: { id: string | null; onClose: () => void; onCreated?: (id: string) => void; isNew?: boolean }) {
  const entry = useDoc("journal").entries.find((e) => e.id === id);
  const owner = ownerId(useWidget().widget);
  const [preview, setPreview] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { bodyRef.current?.focus(); }, []);

  const change = (p: { title?: string; body?: string }) => {
    const now = new Date().toISOString();
    if (!entry) {
      const nid = uid();
      store.update("journal", (d) => { d.entries.push({ id: nid, ...(owner ? { widgetId: owner } : {}), createdAt: now, updatedAt: now, title: p.title, body: p.body ?? "", filed: false }); });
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

/** Delete a saved entry from the server, with Undo in the toast for a few seconds. */
function deleteEntry(e: JournalEntry) {
  const copy = structuredClone(e);
  store.update("journal", (d) => { d.entries = d.entries.filter((x) => x.id !== e.id); });
  store.showToast({ text: "Entry deleted", ttl: 8000, action: { label: "Undo", run: () => { store.update("journal", (d) => { if (!d.entries.some((x) => x.id === copy.id)) d.entries.push(copy); }); store.dismissToast(); } } });
}
