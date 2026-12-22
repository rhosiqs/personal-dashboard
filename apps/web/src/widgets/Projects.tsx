import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { defaultProjectStatuses, ownedBy, ownerId, type Project, type ProjectLink, type ProjectStatusDef, type Projects as ProjectsDoc } from "@pd/shared";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, ExternalLink, FolderKanban, Link2, Pencil, Plus, Trash2, X } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { HeaderActions } from "../canvas/WidgetFrame";
import { store, useDoc } from "../lib/store";
import { Markdown } from "../lib/markdown";
import { Confirm, Dialog, EmptyState, Segmented } from "../ui/ui";
import { cx, uid } from "../lib/util";

// ---- Colours --------------------------------------------------------------------

export const projectPalette = ["blue", "amber", "green", "red", "purple", "teal", "pink", "grey"] as const;
const isHex = (c: string) => /^#[0-9a-f]{6}$/i.test(c);
/** CSS colour for a palette name or HEX. */
export function colorCss(c: string | undefined) {
  if (!c) return undefined;
  return isHex(c) ? c : (projectPalette as readonly string[]).includes(c) ? `var(--role-${c})` : "var(--role-grey)";
}
/** A soft background in the same colour. */
export function fillCss(c: string | undefined) {
  const v = colorCss(c);
  return v ? `color-mix(in srgb, ${v} 22%, var(--surface))` : undefined;
}

export function statusesOf(doc: Pick<ProjectsDoc, "statuses">): ProjectStatusDef[] {
  return doc.statuses?.length ? doc.statuses : defaultProjectStatuses;
}

function safeUrl(u?: string) { return u && /^https?:\/\//i.test(u) ? u : undefined; }
function normUrl(u: string) { const t = u.trim(); return /^https?:\/\//i.test(t) ? t : `https://${t}`; }
function linkText(l: ProjectLink) {
  if (l.label) return l.label;
  try { const u = new URL(l.url); return (u.hostname.replace(/^www\./, "") + u.pathname).replace(/\/$/, ""); } catch { return l.url; }
}
/** "Label https://…" or a bare URL, one per line. */
export function parseLinks(text: string): ProjectLink[] {
  return text.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 50).map((line) => {
    const m = /^(.*?)\s*(\S+)$/.exec(line)!;
    const label = m[1].replace(/[\s|:–-]+$/, "").trim();
    return { ...(label ? { label: label.slice(0, 200) } : {}), url: normUrl(m[2]).slice(0, 2048) };
  });
}
const linksToText = (links?: ProjectLink[]) => (links ?? []).map((l) => (l.label ? `${l.label} ${l.url}` : l.url)).join("\n");

function updatedText(iso: string) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "Updated today";
  if (days === 1) return "Updated yesterday";
  if (days < 30) return `Updated ${days} d ago`;
  return `Updated ${new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric" }).format(d)}`;
}

/** A tag's colour: the one set in "Statuses and tag colours", else a fixed automatic one from its name, so
 *  every tag has its own colour without setting anything (2026-12-21). */
export function tagColor(name: string, set: Record<string, string>) {
  if (set[name]) return set[name];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  const auto = projectPalette.filter((c) => c !== "grey");
  return auto[h % auto.length];
}

/** A tag: colour only, no outline (round 10); long names end in an ellipsis instead of spilling out. */
function Tag({ name, color, onClick, pressed }: { name: string; color?: string; onClick?: () => void; pressed?: boolean }) {
  const v = colorCss(color);
  const style = v ? { background: pressed ? `color-mix(in srgb, ${v} 55%, var(--surface))` : fillCss(color), color: "var(--text)" } : undefined;
  if (onClick) {
    return <button type="button" className={cx("pill proj-tag tag-btn", pressed && "on")} style={style} aria-pressed={pressed} title={name} onClick={onClick}>{name}</button>;
  }
  return <span className="pill proj-tag" style={style} title={name}>{name}</span>;
}

function Links({ p }: { p: Project }) {
  const repo = safeUrl(p.repoUrl);
  const links = (p.links ?? []).filter((l) => safeUrl(l.url));
  if (!repo && !links.length) return null;
  return (
    <div className="proj-links">
      {repo && <a href={repo} target="_blank" rel="noopener noreferrer" className="secondary row ellipsis" style={{ gap: 3 }}><ExternalLink size={11} />Repository</a>}
      {links.map((l, i) => (
        <a key={i} href={l.url} target="_blank" rel="noopener noreferrer" className="secondary row ellipsis" style={{ gap: 3 }} title={l.url}><Link2 size={11} />{linkText(l)}</a>
      ))}
    </div>
  );
}

// ---- Widget ---------------------------------------------------------------------

export function Projects() {
  const { widget, setConfig, width, fullscreen, mode } = useWidget();
  const doc = useDoc("projects");
  const statuses = statusesOf(doc);
  const tagColors = doc.tagColors ?? {};
  const tc = (t: string) => tagColor(t, tagColors);
  const projects = doc.projects.filter((p) => ownedBy(p, widget));
  const chosen = cfg<"board" | "list">(widget, "view", "board");
  // Older widgets only stored archivedOpen.
  const collapsed = cfg<string[] | null>(widget, "collapsed", null) ?? (cfg<boolean>(widget, "archivedOpen", false) ? [] : ["archived"]);
  const expanded = cfg<string[]>(widget, "expanded", []);
  const tagFilter = cfg<string | null>(widget, "tagFilter", null);
  const groupBy = cfg<"status" | "tag">(widget, "groupBy", "status");
  const view = width < 400 && !fullscreen ? "list" : chosen;
  const [edit, setEdit] = useState<Project | "new" | null>(null);
  // One Edit button for the widget, like Quick links (round 10): in edit mode a click on a project edits it.
  const [editing, setEditing] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const known = new Set(statuses.map((s) => s.id));
  /** A project whose status was deleted shows under the first status. */
  const statusOf = (p: Project) => (known.has(p.status) ? p.status : statuses[0].id);
  const byStatus = (s: string, list = projects) => list.filter((p) => statusOf(p) === s).sort((a, b) => a.order - b.order);
  const move = (id: string, status: string) => store.update("projects", (d) => {
    const p = d.projects.find((x) => x.id === id);
    if (!p || p.status === status) return;
    p.status = status;
    p.order = d.projects.filter((x) => x.status === status).length;
    p.updatedAt = new Date().toISOString();
  });
  const drop = (s: string) => (e: DragEvent) => { e.preventDefault(); setOver(null); if (drag) move(drag, s); setDrag(null); };
  const toggleSection = (s: string) => setConfig({ collapsed: collapsed.includes(s) ? collapsed.filter((x) => x !== s) : [...collapsed, s] });
  const toggleProject = (id: string) => {
    const live = new Set(projects.map((p) => p.id));
    const next = expanded.filter((x) => live.has(x));
    setConfig({ expanded: next.includes(id) ? next.filter((x) => x !== id) : [...next, id] });
  };

  const allTags = [...new Set(projects.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b));
  const filter = tagFilter && allTags.includes(tagFilter) ? tagFilter : null;

  const twisty = (open: boolean, label: string, onClick: () => void) => (
    <button type="button" className="twisty" aria-expanded={open} aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
    </button>
  );

  const details = (p: Project, showTags: boolean) => (
    <div className="proj-details">
      {p.description && <div className="secondary proj-desc"><Markdown text={p.description} /></div>}
      {showTags && p.tags.length > 0 && <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>{p.tags.map((t) => <Tag key={t} name={t} color={tc(t)} />)}</div>}
      <Links p={p} />
      <div className="muted" style={{ fontSize: 11 }}>{updatedText(p.updatedAt)}</div>
    </div>
  );

  // Clicking a project opens its details; in edit mode it opens the editor instead.
  const editBtn = (p: Project) => editing && (
    <button type="button" className="icon-btn sm proj-edit" aria-label={`Edit ${p.name}`} title="Edit" onClick={(e) => { e.stopPropagation(); setEdit(p); }}><Pencil size={12} /></button>
  );
  const openProject = (p: Project) => (editing ? setEdit(p) : toggleProject(p.id));

  const card = (p: Project) => {
    const open = expanded.includes(p.id);
    return (
      <div key={p.id} className={cx("proj-card", drag === p.id && "dragging")} draggable data-project={p.id}
        onDragStart={(e) => { e.dataTransfer.setData("text/plain", p.id); e.dataTransfer.effectAllowed = "move"; setDrag(p.id); }}
        onDragEnd={() => { setDrag(null); setOver(null); }}>
        <div className="proj-title">
          {twisty(open, open ? `Hide details of ${p.name}` : `Show details of ${p.name}`, () => toggleProject(p.id))}
          <button className="proj-open grow" onClick={() => openProject(p)} aria-expanded={open}>{p.name || "(Untitled)"}</button>
          {!open && p.tags.length > 0 && <span className="proj-tags">{p.tags.map((t) => <Tag key={t} name={t} color={tc(t)} />)}</span>}
          {editBtn(p)}
        </div>
        {open && details(p, true)}
      </div>
    );
  };

  const sectionHead = (s: ProjectStatusDef, count: number, extra?: ReactNode) => {
    const open = !collapsed.includes(s.id);
    return (
      <div className="quad-head proj-head" style={{ background: fillCss(s.color) }}>
        {twisty(open, open ? `Collapse ${s.name}` : `Expand ${s.name}`, () => toggleSection(s.id))}
        <span className="dot" style={{ background: colorCss(s.color) }} aria-hidden /><span className="grow ellipsis">{s.name}</span>
        {extra}
        <span className="mono caption">{count}</span>
      </div>
    );
  };

  // Filter by tag and group by status or by tag, in both views (2026-12-21).
  const shown = filter ? projects.filter((p) => p.tags.includes(filter)) : projects;
  type Group = { def: ProjectStatusDef; list: Project[]; byTag: boolean };
  const groups: Group[] = groupBy === "tag"
    ? [
        ...allTags.map((t) => ({ def: { id: `tag:${t}`, name: t, color: tc(t) } as ProjectStatusDef, list: shown.filter((p) => p.tags.includes(t)).sort((x, y) => x.name.localeCompare(y.name)), byTag: true })),
        { def: { id: "tag:", name: "No tag", color: "grey" } as ProjectStatusDef, list: shown.filter((p) => p.tags.length === 0).sort((x, y) => x.name.localeCompare(y.name)), byTag: true },
      ].filter((g) => !filter || g.def.id === `tag:${filter}`)
    : statuses.map((st) => ({ def: st, list: byStatus(st.id, shown), byTag: false }));

  const toolbar = projects.length > 0 && (
    // Group by and the tags share one row; they wrap only when they do not fit (round 10).
    <div className="proj-filter">
      <Segmented label="Group by" value={groupBy} onChange={(v) => setConfig({ groupBy: v })} options={[{ value: "status", label: "By status" }, { value: "tag", label: "By tag" }]} />
      {allTags.length > 0 && (
        <span role="group" aria-label="Filter by tag" style={{ display: "contents" }}>
          <button type="button" className={cx("pill tag-btn", !filter && "on")} aria-pressed={!filter} onClick={() => setConfig({ tagFilter: null })}>All</button>
          {allTags.map((t) => <Tag key={t} name={t} color={tc(t)} pressed={filter === t} onClick={() => setConfig({ tagFilter: filter === t ? null : t })} />)}
        </span>
      )}
    </div>
  );

  let body: ReactNode;
  if (projects.length === 0) {
    body = <EmptyState icon={<FolderKanban size={24} />} title="No projects" help="Track your projects by status." action={<button className="btn" onClick={() => setEdit("new")}><Plus size={14} />New project</button>} />;
  } else if (view === "board") {
    body = (
      <div className="scroll grow w-pad" style={{ display: "grid", gap: 8, alignContent: "start" }}>
        {toolbar}
        <div className="proj-board">
          {groups.map(({ def: s, list, byTag }) => {
            const isCollapsed = collapsed.includes(s.id);
            if (byTag && list.length === 0) return null;
            return (
              <section key={s.id} className={cx("proj-col", isCollapsed && "collapsed")} aria-label={s.name} data-status={s.id}
                style={over === s.id ? { borderColor: colorCss(s.color), background: fillCss(s.color) } : undefined}
                onDragOver={(e) => { if (drag && !byTag) { e.preventDefault(); setOver(s.id); } }} onDragLeave={() => setOver((o) => (o === s.id ? null : o))} onDrop={byTag ? undefined : drop(s.id)}>
                {sectionHead(s, list.length)}
                {!isCollapsed && <div className="quad-body">{list.map(card)}</div>}
              </section>
            );
          })}
        </div>
        {shown.length === 0 && <div className="caption">No projects with this tag.</div>}
      </div>
    );
  } else {
    body = (
      <div className="scroll grow w-pad" style={{ display: "grid", gap: 8, alignContent: "start" }}>
        {toolbar}
        {groups.map(({ def: s, list }) => {
          if (!list.length) return null;
          const open = !collapsed.includes(s.id);
          return (
            <section key={s.id} aria-label={s.name} data-status={s.id} className="proj-sec">
              {sectionHead(s, list.length)}
              {open && list.map((p) => {
                const pOpen = expanded.includes(p.id);
                return (
                  <div key={p.id} className="proj-row" data-project={p.id}>
                    <div className="row" style={{ gap: 4, alignItems: "flex-start" }}>
                      {twisty(pOpen, pOpen ? `Hide details of ${p.name}` : `Show details of ${p.name}`, () => toggleProject(p.id))}
                      <button className="proj-open grow" onClick={() => openProject(p)} aria-expanded={pOpen}>{p.name || "(Untitled)"}</button>
                      {p.tags.length > 0 && <span className="proj-tags">{p.tags.map((t) => <Tag key={t} name={t} color={tc(t)} />)}</span>}
                      {editBtn(p)}
                    </div>
                    {pOpen && details(p, false)}
                  </div>
                );
              })}
            </section>
          );
        })}
        {shown.length === 0 && <div className="caption">No projects with this tag.</div>}
      </div>
    );
  }

  return (
    <>
      <HeaderActions>
        {width >= 400 && !fullscreen && mode !== "phone" && (
          <Segmented label="Project view" value={chosen} onChange={(v) => setConfig({ view: v })} options={[{ value: "board", label: "Board" }, { value: "list", label: "List" }]} />
        )}
        <button className="icon-btn sm" aria-label="New project" title="New project" onClick={() => setEdit("new")}><Plus size={16} /></button>
        {projects.length > 0 && (
          <button className="icon-btn sm" aria-pressed={editing} aria-label={editing ? "Done editing projects" : "Edit projects"} title={editing ? "Done" : "Edit projects"} onClick={() => setEditing((e) => !e)}>
            {editing ? <Check size={16} /> : <Pencil size={16} />}
          </button>
        )}
      </HeaderActions>
      {body}
      {edit && <ProjectDialog project={edit === "new" ? undefined : edit} statuses={statuses} tags={allTags} onClose={() => setEdit(null)} />}
    </>
  );
}

/** Settings popover row: opens the status and tag colour editor. */
export function ProjectsSettings() {
  const { widget } = useWidget();
  const doc = useDoc("projects");
  const [open, setOpen] = useState(false);
  const tags = [...new Set(doc.projects.filter((p) => ownedBy(p, widget)).flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b));
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)}>Statuses and tag colours…</button>
      {open && <ManageDialog onClose={() => setOpen(false)} tags={tags} />}
    </>
  );
}

// ---- Project dialog ---------------------------------------------------------------

function ProjectDialog({ project, statuses, tags: allTags, onClose }: { project?: Project; statuses: ProjectStatusDef[]; tags: string[]; onClose: () => void }) {
  const owner = ownerId(useWidget().widget);
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [status, setStatus] = useState<string>(project && statuses.some((s) => s.id === project.status) ? project.status : statuses[0].id);
  const [repoUrl, setRepoUrl] = useState(project?.repoUrl ?? "");
  const [links, setLinks] = useState(linksToText(project?.links));
  const [tags, setTags] = useState(project?.tags.join(", ") ?? "");
  const [confirm, setConfirm] = useState(false);
  const [manage, setManage] = useState(false);
  const save = () => {
    if (!name.trim()) return;
    const now = new Date().toISOString();
    store.update("projects", (d) => {
      const tagList = [...new Set(tags.split(",").map((t) => t.trim().slice(0, 40)).filter(Boolean))];
      const url = repoUrl.trim();
      const linkList = parseLinks(links);
      const base = { name: name.trim(), description, status, tags: tagList, updatedAt: now, ...(url ? { repoUrl: normUrl(url) } : {}), ...(linkList.length ? { links: linkList } : {}) };
      if (project) {
        const i = d.projects.findIndex((p) => p.id === project.id);
        if (i >= 0) {
          const { repoUrl: _old, links: _oldLinks, ...rest } = d.projects[i];
          void _old; void _oldLinks;
          d.projects[i] = { ...rest, ...base, order: status === project.status ? rest.order : d.projects.filter((x) => x.status === status).length };
        }
      } else d.projects.push({ id: uid(), ...(owner ? { widgetId: owner } : {}), ...base, order: d.projects.filter((x) => x.status === status).length, createdAt: now });
    });
    onClose();
  };
  /** Enter in a one-line field saves (Shift+Enter or IME composition does not). */
  const enter = (e: KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); save(); } };
  // The status editor replaces this dialog while open; what was typed here is kept.
  if (manage) return <ManageDialog onClose={() => setManage(false)} tags={allTags} />;
  if (confirm && project) {
    return <Confirm title="Delete this project?" text={`“${project.name}” is removed from the board.`} confirmLabel="Delete" onCancel={() => setConfirm(false)}
      onConfirm={() => { store.update("projects", (d) => { d.projects = d.projects.filter((p) => p.id !== project.id); }); onClose(); }} />;
  }
  return (
    <Dialog title={project ? "Edit project" : "New project"} onClose={onClose} footer={<>
      {project && <button className="btn" style={{ marginRight: "auto" }} onClick={() => setConfirm(true)}><Trash2 size={14} />Delete</button>}
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!name.trim()} onClick={save}>{project ? "Save" : "Create"}</button>
    </>}>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={enter} data-autofocus maxLength={200} /></label>
      <label className="field"><span>Description (Markdown)</span><textarea className="textarea" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <div className="field"><span>Status</span>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {statuses.map((s) => (
            <button key={s.id} type="button" className="chip" aria-pressed={status === s.id} onClick={() => setStatus(s.id)}>
              <span className="dot" style={{ background: colorCss(s.color) }} aria-hidden />{s.name}
            </button>
          ))}
          <button type="button" className="btn small" onClick={() => setManage(true)}>Edit statuses…</button>
        </div>
      </div>
      <label className="field"><span>Repository URL (optional)</span><input className="input mono" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} onKeyDown={enter} placeholder="https://github.com/…" /></label>
      <label className="field"><span>Links (one per line, optional label before the URL)</span>
        <textarea className="textarea mono" rows={3} value={links} onChange={(e) => setLinks(e.target.value)} placeholder={"Docs https://example.com/docs\nhttps://example.com"} />
      </label>
      <label className="field"><span>Tags (comma separated)</span><input className="input" value={tags} onChange={(e) => setTags(e.target.value)} onKeyDown={enter} /></label>
    </Dialog>
  );
}

// ---- Statuses and tag colours ---------------------------------------------------------

function ColorPicker({ value, onChange, allowNone, label }: { value?: string; onChange: (c: string | undefined) => void; allowNone?: boolean; label: string }) {
  const [hex, setHex] = useState(value && isHex(value) ? value : "");
  return (
    <div className="row" style={{ flexWrap: "wrap", gap: 4 }} role="group" aria-label={label}>
      {allowNone && <button type="button" className={cx("swatch-btn none", !value && "sel")} aria-pressed={!value} aria-label="No colour" title="No colour" onClick={() => onChange(undefined)}><X size={10} /></button>}
      {projectPalette.map((c) => (
        <button key={c} type="button" className={cx("swatch-btn", value === c && "sel")} aria-pressed={value === c} aria-label={c} title={c} style={{ background: `var(--role-${c})` }} onClick={() => onChange(c)} />
      ))}
      <input className="input mono" style={{ width: 84, height: 24, fontSize: 11 }} placeholder="#hex" aria-label={`${label} HEX`} value={hex} maxLength={7}
        onChange={(e) => { const v = e.target.value; setHex(v); if (isHex(v)) onChange(v.toLowerCase()); }} />
      <input type="color" aria-label={`${label} picker`} value={value && isHex(value) ? value : "#7aa2ea"} style={{ width: 24, height: 24, padding: 0, border: 0, background: "transparent" }}
        onChange={(e) => { setHex(e.target.value); onChange(e.target.value.toLowerCase()); }} />
    </div>
  );
}

function ManageDialog({ onClose, tags }: { onClose: () => void; tags: string[] }) {
  const doc = useDoc("projects");
  const [list, setList] = useState<ProjectStatusDef[]>(() => statusesOf(doc).map((s) => ({ ...s })));
  const [colors, setColors] = useState<Record<string, string>>(() => ({ ...(doc.tagColors ?? {}) }));
  const [newName, setNewName] = useState("");
  const counts = (id: string) => doc.projects.filter((p) => p.status === id).length;
  const set = (i: number, patch: Partial<ProjectStatusDef>) => setList((l) => l.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const swap = (i: number, j: number) => setList((l) => { const n = [...l]; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const add = () => {
    const n = newName.trim().slice(0, 60);
    if (!n || list.length >= 30) return;
    setList((l) => [...l, { id: uid(), name: n, color: projectPalette[l.length % projectPalette.length] }]);
    setNewName("");
  };
  const valid = list.length > 0 && list.every((s) => s.name.trim());
  const save = () => {
    if (!valid) return;
    const clean = list.map((s) => ({ ...s, name: s.name.trim().slice(0, 60) }));
    const ids = new Set(clean.map((s) => s.id));
    store.update("projects", (d) => {
      // Projects in a removed status move to the first status.
      const now = new Date().toISOString();
      for (const p of d.projects) if (!ids.has(p.status)) { p.status = clean[0].id; p.order = 1e6 + p.order; p.updatedAt = now; }
      d.statuses = clean;
      const tc: Record<string, string> = {};
      for (const [k, v] of Object.entries(colors)) if (v) tc[k] = v;
      d.tagColors = tc;
    });
    onClose();
  };
  const removed = statusesOf(doc).filter((s) => !list.some((x) => x.id === s.id) && counts(s.id) > 0);
  return (
    <Dialog title="Statuses and tag colours" width={560} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!valid} onClick={save}>Save</button>
    </>}>
      <div className="field"><span>Statuses (shared by every Project status widget)</span>
        <div style={{ display: "grid", gap: 8 }}>
          {list.map((s, i) => (
            <div key={s.id} className="proj-status-edit">
              <div className="row" style={{ gap: 4 }}>
                <span className="dot" style={{ background: colorCss(s.color) }} aria-hidden />
                <input className="input grow" value={s.name} aria-label="Status name" maxLength={60} onChange={(e) => set(i, { name: e.target.value })} />
                <button type="button" className="icon-btn sm" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUp size={14} /></button>
                <button type="button" className="icon-btn sm" aria-label={`Move ${s.name} down`} disabled={i === list.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown size={14} /></button>
                <button type="button" className="icon-btn sm" aria-label={`Delete ${s.name}`} disabled={list.length <= 1} onClick={() => setList((l) => l.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
              </div>
              <ColorPicker value={s.color} label={`${s.name} colour`} onChange={(c) => set(i, { color: c ?? "grey" })} />
            </div>
          ))}
          <div className="row" style={{ gap: 4 }}>
            <input className="input grow" value={newName} placeholder="New status" aria-label="New status name" maxLength={60} onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }} />
            <button type="button" className="btn small" disabled={!newName.trim() || list.length >= 30} onClick={add}><Plus size={14} />Add status</button>
          </div>
          {removed.length > 0 && <div className="caption">Projects in {removed.map((s) => `“${s.name}”`).join(", ")} move to “{list[0]?.name}” on save.</div>}
        </div>
      </div>
      <div className="field"><span>Tag colours</span>
        {tags.length === 0 ? <div className="caption">No tags yet. Add tags to a project first.</div> : (
          <div style={{ display: "grid", gap: 6 }}>
            {tags.map((t) => (
              <div key={t} className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <span style={{ minWidth: 96 }}><Tag name={t} color={colors[t]} /></span>
                <ColorPicker value={colors[t]} allowNone label={`Tag ${t} colour`} onChange={(c) => setColors((m) => { const n = { ...m }; if (c) n[t] = c; else delete n[t]; return n; })} />
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
