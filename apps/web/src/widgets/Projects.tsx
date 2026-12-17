import { useState, type DragEvent } from "react";
import { ownedBy, ownerId, projectStatuses, type Project, type ProjectStatus } from "@pd/shared";
import { ExternalLink, FolderKanban, Plus, Trash2 } from "lucide-react";
import { cfg, useWidget } from "../canvas/context";
import { HeaderActions } from "../canvas/WidgetFrame";
import { store, useDoc } from "../lib/store";
import { Markdown } from "../lib/markdown";
import { Confirm, Dialog, EmptyState, Segmented } from "../ui/ui";
import { cx, uid } from "../lib/util";

export const statusName: Record<ProjectStatus, string> = { in_progress: "In progress", queued: "Queued", done: "Done", archived: "Archived" };
export const statusRole: Record<ProjectStatus, "blue" | "amber" | "green" | "grey"> = { in_progress: "blue", queued: "amber", done: "green", archived: "grey" };

function safeUrl(u?: string) { return u && /^https?:\/\//i.test(u) ? u : undefined; }
function updatedText(iso: string) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "Updated today";
  if (days === 1) return "Updated yesterday";
  if (days < 30) return `Updated ${days} d ago`;
  return `Updated ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(d)}`;
}

export function Projects() {
  const { widget, setConfig, width, fullscreen, mode } = useWidget();
  const projects = useDoc("projects").projects.filter((p) => ownedBy(p, widget));
  const chosen = cfg<"board" | "list">(widget, "view", "board");
  const archivedOpen = cfg<boolean>(widget, "archivedOpen", false);
  const view = width < 400 && !fullscreen ? "list" : chosen;
  const [edit, setEdit] = useState<Project | "new" | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<ProjectStatus | null>(null);

  const byStatus = (s: ProjectStatus) => projects.filter((p) => p.status === s).sort((a, b) => a.order - b.order);
  const move = (id: string, status: ProjectStatus) => store.update("projects", (d) => {
    const p = d.projects.find((x) => x.id === id);
    if (!p || p.status === status) return;
    p.status = status;
    p.order = d.projects.filter((x) => x.status === status).length;
    p.updatedAt = new Date().toISOString();
  });

  const drop = (s: ProjectStatus) => (e: DragEvent) => { e.preventDefault(); setOver(null); if (drag) move(drag, s); setDrag(null); };

  const card = (p: Project) => (
    <div key={p.id} className={cx("proj-card", drag === p.id && "dragging")} draggable
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", p.id); e.dataTransfer.effectAllowed = "move"; setDrag(p.id); }}
      onDragEnd={() => { setDrag(null); setOver(null); }}>
      <button className="proj-open" onClick={() => setEdit(p)} aria-label={`Edit ${p.name}`}>
        <span style={{ font: "600 13px/18px var(--font-sans)" }}>{p.name || "(Untitled)"}</span>
      </button>
      {p.description && <div className="secondary proj-desc"><Markdown text={p.description} /></div>}
      {p.tags.length > 0 && <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>{p.tags.map((t) => <span key={t} className="pill">{t}</span>)}</div>}
      <div className="row" style={{ fontSize: 11 }}>
        {safeUrl(p.repoUrl) && <a href={safeUrl(p.repoUrl)} target="_blank" rel="noopener noreferrer" className="secondary row ellipsis" style={{ gap: 3 }}><ExternalLink size={11} />Repository</a>}
        <span className="grow" />
        <span className="muted">{updatedText(p.updatedAt)}</span>
      </div>
    </div>
  );

  return (
    <>
      <HeaderActions>
        {width >= 400 && !fullscreen && mode !== "phone" && (
          <Segmented label="Project view" value={chosen} onChange={(v) => setConfig({ view: v })} options={[{ value: "board", label: "Board" }, { value: "list", label: "List" }]} />
        )}
        <button className="icon-btn sm" aria-label="New project" title="New project" onClick={() => setEdit("new")}><Plus size={16} /></button>
      </HeaderActions>
      {projects.length === 0 ? (
        <EmptyState icon={<FolderKanban size={24} />} title="No projects" help="Track what is in progress, queued, done or archived." action={<button className="btn" onClick={() => setEdit("new")}><Plus size={14} />New project</button>} />
      ) : view === "board" ? (
        <div className="scroll grow w-pad">
          <div className="proj-board" style={{ gridTemplateColumns: `repeat(3, minmax(0, 1fr)) ${archivedOpen || fullscreen ? "minmax(0, 1fr)" : width >= 900 ? "120px" : "180px"}` }}>
            {projectStatuses.map((s) => {
              const list = byStatus(s);
              const collapsed = s === "archived" && !archivedOpen && !fullscreen;
              return (
                <section key={s} className={cx("proj-col", over === s && `drop-${statusRole[s]}`)} aria-label={statusName[s]}
                  onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(s); } }} onDragLeave={() => setOver((o) => (o === s ? null : o))} onDrop={drop(s)}>
                  <div className={`quad-head fill-${statusRole[s]}`}>
                    <span className={`dot bg-${statusRole[s]}`} aria-hidden /><span className="grow ellipsis">{statusName[s]}</span>
                    <span className="mono caption">{list.length}</span>
                    {s === "archived" && !fullscreen && (
                      <button className="icon-btn sm" aria-expanded={archivedOpen} aria-label={archivedOpen ? "Collapse Archived" : "Open Archived"} onClick={() => setConfig({ archivedOpen: !archivedOpen })}>{archivedOpen ? "−" : "+"}</button>
                    )}
                  </div>
                  <div className="quad-body">
                    {collapsed ? <div className="caption">Collapsed. Open to see stopped projects.</div> : list.map(card)}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="scroll grow w-pad" style={{ display: "grid", gap: 8, alignContent: "start" }}>
          {projectStatuses.map((s) => {
            const list = byStatus(s);
            if (!list.length) return null;
            return (
              <section key={s}>
                <div className="row" style={{ marginBottom: 2 }}><span className={`dot bg-${statusRole[s]}`} aria-hidden /><span className="label">{statusName[s]}</span><span className="mono caption">{list.length}</span></div>
                {list.map((p) => (
                  <button key={p.id} className="agenda-row" onClick={() => setEdit(p)}>
                    <span className="ellipsis" style={{ fontWeight: 600, fontSize: 13, flex: "0 1 auto" }}>{p.name}</span>
                    <span className="ellipsis secondary grow" style={{ fontSize: 12 }}>{p.description.split("\n")[0]}</span>
                    {p.tags[0] && <span className="pill">{p.tags[0]}</span>}
                  </button>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {edit && <ProjectDialog project={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function ProjectDialog({ project, onClose }: { project?: Project; onClose: () => void }) {
  const owner = ownerId(useWidget().widget);
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? "in_progress");
  const [repoUrl, setRepoUrl] = useState(project?.repoUrl ?? "");
  const [tags, setTags] = useState(project?.tags.join(", ") ?? "");
  const [confirm, setConfirm] = useState(false);
  const save = () => {
    if (!name.trim()) return;
    const now = new Date().toISOString();
    store.update("projects", (d) => {
      const tagList = tags.split(",").map((t) => t.trim().slice(0, 40)).filter(Boolean);
      const url = repoUrl.trim();
      const base = { name: name.trim(), description, status, tags: tagList, updatedAt: now, ...(url ? { repoUrl: /^https?:\/\//i.test(url) ? url : `https://${url}` } : {}) };
      if (project) {
        const i = d.projects.findIndex((p) => p.id === project.id);
        if (i >= 0) {
          const { repoUrl: _old, ...rest } = d.projects[i];
          void _old;
          d.projects[i] = { ...rest, ...base, order: status === project.status ? rest.order : d.projects.filter((x) => x.status === status).length };
        }
      } else d.projects.push({ id: uid(), ...(owner ? { widgetId: owner } : {}), ...base, order: d.projects.filter((x) => x.status === status).length, createdAt: now });
    });
    onClose();
  };
  if (confirm && project) {
    return <Confirm title="Delete this project?" text={`“${project.name}” is removed from the board.`} confirmLabel="Delete" onCancel={() => setConfirm(false)}
      onConfirm={() => { store.update("projects", (d) => { d.projects = d.projects.filter((p) => p.id !== project.id); }); onClose(); }} />;
  }
  return (
    <Dialog title={project ? "Edit project" : "New project"} onClose={onClose} footer={<>
      {project && <button className="btn" style={{ marginRight: "auto" }} onClick={() => setConfirm(true)}><Trash2 size={14} />Delete</button>}
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!name.trim()} onClick={save}>Save</button>
    </>}>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} data-autofocus maxLength={200} /></label>
      <label className="field"><span>Description (Markdown)</span><textarea className="textarea" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <div className="field"><span>Status</span>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {projectStatuses.map((s) => (
            <button key={s} type="button" className="chip" aria-pressed={status === s} onClick={() => setStatus(s)}>
              <span className={`dot bg-${statusRole[s]}`} aria-hidden />{statusName[s]}
            </button>
          ))}
        </div>
      </div>
      <label className="field"><span>Repository URL (optional)</span><input className="input mono" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/…" /></label>
      <label className="field"><span>Tags (comma separated)</span><input className="input" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
    </Dialog>
  );
}
