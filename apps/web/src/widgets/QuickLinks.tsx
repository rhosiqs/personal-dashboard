import { useState, type DragEvent } from "react";
import { ownedBy, ownerId, sourceColors, type QuickLink, type QuickLinks as QL, type SourceColor } from "@pd/shared";
import { Check, GripVertical, Link2, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useWidget } from "../canvas/context";
import { HeaderActions } from "../canvas/WidgetFrame";
import { store, useDoc } from "../lib/store";
import { Confirm, Dialog, EmptyState } from "../ui/ui";
import { cx, uid } from "../lib/util";

type DragRef = { group: string; link: string } | null;

function safeUrl(u: string) {
  const t = u.trim();
  if (!t) return "";
  if (/^(https?:|mailto:)/i.test(t)) return t;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return ""; // javascript: and friends are refused
  return `https://${t}`;
}

export function QuickLinks() {
  const { width, widget } = useWidget();
  const doc = useDoc("quicklinks");
  const owner = ownerId(widget);
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState<{ group: string; link?: QuickLink } | null>(null);
  const [drag, setDrag] = useState<DragRef>(null);
  const [delGroup, setDelGroup] = useState<string | null>(null);
  // Links without a group live in one "loose" group per widget, shown first with no heading.
  const groups = doc.groups.filter((g) => ownedBy(g, widget)).sort((a, b) => Number(!!b.loose) - Number(!!a.loose) || a.order - b.order);
  const loose = groups.find((g) => g.loose);
  const badgeOnly = width < 240;

  const upd = (fn: (d: QL) => void) => store.update("quicklinks", fn);
  const addGroup = () => upd((d) => { d.groups.push({ id: uid(), ...(owner ? { widgetId: owner } : {}), name: "New group", order: d.groups.length, links: [] }); });
  /** The id of this widget's loose group, made on first use. */
  const looseId = () => {
    if (loose) return loose.id;
    const id = uid();
    upd((d) => { d.groups.push({ id, ...(owner ? { widgetId: owner } : {}), name: "", order: -1, links: [], loose: true }); });
    return id;
  };
  const addLooseLink = () => setEdit({ group: looseId() });

  const dropOn = (groupId: string, beforeLink?: string) => (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (!drag) return;
    upd((d) => {
      const from = d.groups.find((g) => g.id === drag.group)!;
      const link = from.links.find((l) => l.id === drag.link);
      if (!link) return;
      from.links = from.links.filter((l) => l.id !== drag.link);
      const to = d.groups.find((g) => g.id === groupId)!;
      const sorted = [...to.links].sort((a, b) => a.order - b.order);
      const idx = beforeLink ? sorted.findIndex((l) => l.id === beforeLink) : -1;
      sorted.splice(idx < 0 ? sorted.length : idx, 0, link);
      sorted.forEach((l, i) => { l.order = i; });
      to.links = sorted;
      from.links.sort((a, b) => a.order - b.order).forEach((l, i) => { l.order = i; });
    });
    setDrag(null);
  };

  return (
    <>
      <HeaderActions>
        <button className="icon-btn sm" aria-pressed={editing} aria-label={editing ? "Done editing links" : "Edit links"} data-tip={editing ? "Done" : "Edit links"} onClick={() => setEditing((e) => !e)}>
          {editing ? <Check size={16} /> : <Pencil size={16} />}
        </button>
      </HeaderActions>
      {groups.length === 0 || (groups.length === 1 && loose && loose.links.length === 0 && !editing) ? (
        <EmptyState icon={<Link2 size={24} />} title="No links yet" help="Add the sites you open every day, in groups or on their own."
          action={<span className="row" style={{ justifyContent: "center" }}><button className="btn" onClick={() => { addLooseLink(); setEditing(true); }}><Plus size={14} />Add link</button><button className="btn" onClick={() => { addGroup(); setEditing(true); }}><Plus size={14} />Add group</button></span>} />
      ) : (
        <div className="scroll grow w-pad" style={{ display: "grid", gap: 10, alignContent: "start" }}>
          {groups.map((g) => g.loose && !editing && g.links.length === 0 ? null : (
            <section key={g.id} onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={dropOn(g.id)}>
              {g.loose ? (editing && <div className="row" style={{ marginBottom: 6, minHeight: 20 }}><span className="label grow muted">No group</span>
                <button className="icon-btn sm" aria-label="Add link without a group" onClick={() => setEdit({ group: g.id })}><Plus size={14} /></button></div>) : (
              <div className="row" style={{ marginBottom: 6, minHeight: 20 }}>
                {editing ? (
                  <input className="input" style={{ height: 26, fontSize: 12 }} aria-label="Group name" value={g.name} maxLength={80}
                    onChange={(e) => upd((d) => { d.groups.find((x) => x.id === g.id)!.name = e.target.value; })} />
                ) : <span className="label grow">{g.name}</span>}
                {editing && <>
                  <button className="icon-btn sm" aria-label={`Add link to ${g.name}`} onClick={() => setEdit({ group: g.id })}><Plus size={14} /></button>
                  <button className="icon-btn sm" aria-label={`Delete group ${g.name}`} onClick={() => setDelGroup(g.id)}><Trash2 size={14} /></button>
                </>}
              </div>)}
              <div className={cx("links", badgeOnly && "badge-only")}>
                {[...g.links].sort((a, b) => a.order - b.order).map((l) => (
                  <div key={l.id} className={cx("qlink", drag?.link === l.id && "dragging")} draggable={editing}
                    onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", l.id); setDrag({ group: g.id, link: l.id }); }}
                    onDragEnd={() => setDrag(null)} onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={dropOn(g.id, l.id)}>
                    {editing && <GripVertical size={12} className="muted" aria-hidden />}
                    {/* A click always opens the site (2026-12-21); in edit mode the pencil edits. */}
                    <a className="qlink-a" href={safeUrl(l.url) || undefined} target="_blank" rel="noopener noreferrer" data-tip={l.title} aria-label={l.title} draggable={false}>
                      <Badge link={l} />{(!badgeOnly || editing) && <span className="ellipsis">{l.title}</span>}
                    </a>
                    {editing && <button className="icon-btn sm" aria-label={`Edit ${l.title}`} data-tip="Edit link" onClick={() => setEdit({ group: g.id, link: l })}><Pencil size={12} /></button>}
                  </div>
                ))}
                {g.links.length === 0 && <span className="caption">{editing ? (g.loose ? "Drop links here to take them out of their group." : "Drop links here or add one.") : "Empty group"}</span>}
              </div>
            </section>
          ))}
          {editing && <span className="row" style={{ justifySelf: "stretch" }}>
            <button className="btn small" onClick={addLooseLink}><Plus size={14} />Add link</button>
            <button className="btn small" onClick={addGroup}><Plus size={14} />Add group</button>
            <span className="grow" />
            <button className="btn small primary" onClick={() => setEditing(false)}><Check size={14} />Done</button>
          </span>}
        </div>
      )}
      {edit && <LinkDialog groupId={edit.group} link={edit.link} onClose={() => setEdit(null)} />}
      {delGroup && <Confirm title="Delete this group?" text="The group and all its links are removed." confirmLabel="Delete"
        onCancel={() => setDelGroup(null)} onConfirm={() => { upd((d) => { d.groups = d.groups.filter((g) => g.id !== delGroup); }); setDelGroup(null); }} />}
    </>
  );
}

function Badge({ link }: { link: QuickLink }) {
  if (link.icon && !link.badge) return <img className="qbadge qicon" src={`/api/images/${link.icon}`} alt="" aria-hidden draggable={false} />;
  const text = link.badge || (link.title.trim()[0] ?? "?").toUpperCase();
  return <span className="qbadge" aria-hidden style={{ background: link.color ? `var(--note-${link.color})` : "var(--line)" }}>{text}</span>;
}

function LinkDialog({ groupId, link, onClose }: { groupId: string; link?: QuickLink; onClose: () => void }) {
  const [title, setTitle] = useState(link?.title ?? "");
  const [url, setUrl] = useState(link?.url ?? "");
  const [badge, setBadge] = useState(link?.badge ?? "");
  const [color, setColor] = useState<SourceColor | undefined>(link?.color);
  const [icon, setIcon] = useState<string | undefined>(link?.icon);
  const [fetching, setFetching] = useState(false);
  const [fetchedFor, setFetchedFor] = useState(link?.url ?? "");
  // Name and icon come from the site itself (2026-12-21): fetched by the server when the address is entered.
  const fetchInfo = async (force = false) => {
    const u = safeUrl(url);
    if (!u || (!force && u === fetchedFor)) return;
    setFetching(true); setFetchedFor(u);
    try {
      const r = await api<{ name: string; icon?: string }>("GET", `/api/linkinfo?url=${encodeURIComponent(u)}`, undefined, { timeoutMs: 30_000 });
      setTitle((t) => (t.trim() && !force ? t : r.name));
      if (r.icon) setIcon(r.icon);
    } catch { /* keep what was typed */ } finally { setFetching(false); }
  };
  const valid = !!safeUrl(url);
  const save = () => {
    if (!valid) return;
    const u = safeUrl(url);
    const linkId = link?.id ?? uid();
    const name = title.trim() || (() => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } })();
    store.update("quicklinks", (d) => {
      const g = d.groups.find((x) => x.id === groupId)!;
      const next: QuickLink = { id: linkId, title: name.slice(0, 200), url: u, order: link?.order ?? g.links.length };
      if (icon) next.icon = icon;
      if (badge.trim()) next.badge = badge.trim().slice(0, 4);
      if (color) next.color = color;
      g.links = link ? g.links.map((l) => (l.id === link.id ? next : l)) : [...g.links, next];
    });
    // Pressed Save before the fetch ran (Enter in the address): fetch the name and icon afterwards.
    if (!icon && (u !== fetchedFor || fetching)) {
      void api<{ name: string; icon?: string }>("GET", `/api/linkinfo?url=${encodeURIComponent(u)}`, undefined, { timeoutMs: 30_000 }).then((r) => {
        store.update("quicklinks", (d) => {
          const l = d.groups.flatMap((g) => g.links).find((x) => x.id === linkId);
          if (!l) return;
          if (r.icon) l.icon = r.icon;
          if (!title.trim()) l.title = r.name.slice(0, 200);
        });
      }).catch(() => undefined);
    }
    onClose();
  };
  const remove = () => { store.update("quicklinks", (d) => { const g = d.groups.find((x) => x.id === groupId)!; g.links = g.links.filter((l) => l.id !== link!.id); }); onClose(); };
  return (
    <Dialog title={link ? "Edit link" : "Add link"} onClose={onClose} footer={<>
      {link && <button className="btn" style={{ marginRight: "auto" }} onClick={remove}><Trash2 size={14} />Delete</button>}
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!valid} onClick={save}>Save</button>
    </>}>
      <label className="field"><span>URL</span><input className="input mono" value={url} onChange={(e) => setUrl(e.target.value)} onBlur={() => void fetchInfo()} placeholder="https://" maxLength={2048} data-autofocus /></label>
      <label className="field"><span>Name (filled in from the site)</span>
        <span className="row" style={{ gap: 6 }}>
          {icon ? <img src={`/api/images/${icon}`} alt="" width={20} height={20} style={{ borderRadius: 4, flex: "none" }} /> : null}
          <input className="input grow" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={fetching ? "Fetching…" : ""} />
          <button type="button" className="btn small" disabled={!safeUrl(url) || fetching} onClick={() => void fetchInfo(true)}>{fetching ? "Fetching…" : "Fetch"}</button>
        </span>
      </label>
      <label className="field"><span>Badge (emoji or up to 4 characters, optional)</span><input className="input" value={badge} onChange={(e) => setBadge(e.target.value)} maxLength={4} /></label>
      <div className="field"><span>Colour (optional)</span>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button type="button" className={cx("swatch-btn", !color && "sel")} aria-pressed={!color} aria-label="No colour" style={{ background: "var(--line)" }} onClick={() => setColor(undefined)} />
          {sourceColors.map((c) => <button key={c} type="button" className={cx("swatch-btn", color === c && "sel")} aria-pressed={color === c} aria-label={c} data-tip={c} style={{ background: `var(--note-${c})` }} onClick={() => setColor(c)} />)}
        </div>
      </div>
    </Dialog>
  );
}
