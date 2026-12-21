import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  AlertCircle, ArrowLeft, Check, Download, GripVertical, Lock, Plus, Upload,
} from "lucide-react";
import {
  clampFontScale, defaultMatrix, quadrantNames, priorityNames, sourceColors, type CalendarSourceStatus, type ImportPreview, type MatrixRule,
  type CalendarColor, type Priority, type Settings as SettingsDoc, type TickTickStatus, type TTProject,
} from "@pd/shared";
import { api, ApiError } from "../lib/api";
import { feedColorMissing, noteFeedColors, sourceColorVar } from "../lib/calendar";
import { store, useDoc } from "../lib/store";
import { Confirm, Popover, Segmented, Switch } from "../ui/ui";
import { copyText, cx } from "../lib/util";
import { linkProps, navigate, useLocation } from "./router";
import { PercentInput } from "../ui/PercentInput";
import { quadrantRole } from "../widgets/Tasks";
import { SaveIndicator } from "./Header";

type Section = "general" | "calendar" | "ticktick" | "security" | "mcp" | "backup";
const SECTIONS: { id: Section; label: string }[] = [
  { id: "general", label: "General" }, { id: "calendar", label: "Calendar sources" }, { id: "ticktick", label: "TickTick" },
  { id: "security", label: "Security" }, { id: "mcp", label: "MCP" }, { id: "backup", label: "Backup" },
];

export function SettingsPage() {
  const { query } = useLocation();
  const section = (SECTIONS.some((s) => s.id === query.get("section")) ? query.get("section") : "general") as Section;
  return (
    <div className="settings">
      <header className="app-header">
        <a className="btn small ghost" {...linkProps("/")}><ArrowLeft size={14} />Dashboard</a>
        <h1>Settings</h1>
        <span className="grow" />
        <SaveIndicator />
      </header>
      <div className="settings-grid">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <a key={s.id} aria-current={section === s.id ? "page" : undefined} className={cx(section === s.id && "sel")} {...linkProps(`/settings?section=${s.id}`)}>{s.label}</a>
          ))}
        </nav>
        <main className="settings-main">
          {section === "general" && <General />}
          {section === "calendar" && <CalendarSources />}
          {section === "ticktick" && <TickTick />}
          {section === "security" && <Security />}
          {section === "mcp" && <Mcp />}
          {section === "backup" && <Backup />}
        </main>
      </div>
    </div>
  );
}

function Card({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="s-card">
      <h2>{title}</h2>
      {note && <div className="caption" style={{ marginTop: -6, marginBottom: 6 }}>{note}</div>}
      {children}
    </section>
  );
}
function Row({ label, children, help }: { label: string; children: ReactNode; help?: ReactNode }) {
  return (
    <div className="s-row">
      <div><div>{label}</div>{help && <div className="caption">{help}</div>}</div>
      <div className="s-ctl">{children}</div>
    </div>
  );
}
const setS = (fn: (s: SettingsDoc) => void) => store.update("settings", fn);

// ---- General ------------------------------------------------------------------

function General() {
  const s = useDoc("settings");
  const zones = (() => { try { return Intl.supportedValuesOf("timeZone"); } catch { return [s.timezone]; } })();
  if (!zones.includes(s.timezone)) zones.unshift(s.timezone);
  return (
    <Card title="General">
      <Row label="Timezone" help="Used by Clock, Calendar and Tasks.">
        <select className="select" style={{ width: 260 }} value={s.timezone} onChange={(e) => setS((d) => { d.timezone = e.target.value; })}>
          {zones.map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
      </Row>
      <Row label="Theme">
        <Segmented label="Theme" value={s.theme} onChange={(v) => setS((d) => { d.theme = v; })}
          options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
      </Row>
      <Row label="Text size" help="Size of the text inside every widget, 75 to 200 %. Type a value or pick one. Each widget can adjust further in its own settings.">
        <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <PercentInput label="Text size" value={s.display?.fontScale ?? 1} min={0.75} max={2} presets={[90, 100, 110, 125, 150, 175, 200]}
            onChange={(v) => setS((d) => { d.display = { ...d.display, fontScale: clampFontScale(v) }; })} />
          {[100, 110, 125, 150].map((p) => <button key={p} type="button" className="chip" aria-pressed={Math.round((s.display?.fontScale ?? 1) * 100) === p} onClick={() => setS((d) => { d.display = { ...d.display, fontScale: p / 100 }; })}>{p}%</button>)}
        </span>
      </Row>
      <Row label="Board tabs in full screen" help="Show the tab strip in the top bar while the page is in full screen (F11).">
        <Switch checked={s.display?.tabsInFullscreen ?? false} label="Board tabs in full screen" onChange={(v) => setS((d) => { d.display = { ...d.display, tabsInFullscreen: v }; })} />
      </Row>
      <Row label="Panel titles" help="Hide the title in every panel's header. The panel buttons stay.">
        <Switch checked={!(s.display?.hideTitles ?? false)} label="Show panel titles" onChange={(v) => setS((d) => { d.display = { ...d.display, hideTitles: !v }; })} />
      </Row>
      <Row label="Clock format">
        <Segmented label="Clock format" value={s.clock.hour12 ? "12" : "24"} onChange={(v) => setS((d) => { d.clock.hour12 = v === "12"; })}
          options={[{ value: "24", label: "24-hour" }, { value: "12", label: "12-hour" }]} />
      </Row>
      <Row label="Show seconds"><Switch checked={s.clock.showSeconds} label="Show seconds" onChange={(v) => setS((d) => { d.clock.showSeconds = v; })} /></Row>
      <Row label="Default task view">
        <Segmented label="Default task view" value={s.tasks.defaultView} onChange={(v) => setS((d) => { d.tasks.defaultView = v; })}
          options={[{ value: "matrix", label: "Matrix" }, { value: "due", label: "By due date" }, { value: "priority", label: "By priority" }]} />
      </Row>
      <Row label="Notebook word wrap" help="Long lines wrap; no sideways scrolling."><Switch checked={s.notebook.wrap} label="Notebook word wrap" onChange={(v) => setS((d) => { d.notebook.wrap = v; })} /></Row>
    </Card>
  );
}

// ---- Calendar sources ---------------------------------------------------------

function HexInput({ value, onChange }: { value: string; onChange: (c: CalendarColor) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  const norm = (t: string) => { const v = t.trim().replace(/^#?/, "#"); return /^#[0-9a-f]{3}$/i.test(v) ? "#" + v.slice(1).replace(/./g, (c) => c + c) : v; };
  const ok = /^#[0-9a-f]{6}$/i.test(norm(text));
  const commit = () => { if (text.trim() && ok) onChange(norm(text).toLowerCase() as CalendarColor); };
  return (
    <span className="row" style={{ gap: 4 }}>
      <span className="swatch20" style={{ background: ok ? norm(text) : "transparent", border: "1px solid var(--line)" }} aria-hidden />
      <input className="input mono" style={{ width: 96 }} placeholder="#1A73E8" aria-label="HEX colour" aria-invalid={!!text.trim() && !ok} value={text} maxLength={7}
        onChange={(e) => { setText(e.target.value); const n = norm(e.target.value); if (/^#[0-9a-f]{6}$/i.test(n)) onChange(n.toLowerCase() as CalendarColor); }}
        onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
      <input type="color" aria-label="Pick a colour" value={ok ? norm(text) : "#1a73e8"} style={{ width: 28, height: 28, padding: 0, border: 0, background: "transparent" }}
        onChange={(e) => { setText(e.target.value); onChange(e.target.value.toLowerCase() as CalendarColor); }} />
    </span>
  );
}

function Swatches({ value, onChange, feed }: { value: CalendarColor; onChange: (c: CalendarColor) => void; feed?: string }) {
  return (
    <div className="row" style={{ flexWrap: "wrap", gap: 6 }} role="group" aria-label="Colour">
      <button type="button" className={cx("btn small", value === "feed" && "primary")} aria-pressed={value === "feed"} title="Use the colour the calendar itself declares" onClick={() => onChange("feed")}>
        {feed && <span className="dot" style={{ background: feed, width: 8, height: 8 }} aria-hidden />}From calendar
      </button>
      {sourceColors.map((c) => (
        <button key={c} type="button" className={cx("swatch-btn", value === c && "sel")} aria-pressed={value === c} aria-label={c} title={c} style={{ background: `var(--source-${c})` }} onClick={() => onChange(c)}>
          {value === c && <Check size={12} color="var(--ink)" />}
        </button>
      ))}
      <HexInput value={value.startsWith("#") ? value : ""} onChange={onChange} />
    </div>
  );
}

type TestResult = { ok: boolean; count?: number; error?: string };
function testText(r?: TestResult | null) {
  if (!r) return null;
  return r.ok ? <span className="c-green">Test passed · {r.count} events</span> : <span className="c-red">Last fetch failed: {r.error}</span>;
}

function CalendarSources() {
  const settings = useDoc("settings");
  const [status, setStatus] = useState<CalendarSourceStatus[]>([]);
  const [tests, setTests] = useState<Record<string, TestResult>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const reload = () => api<CalendarSourceStatus[]>("GET", "/api/calendar/sources")
    .then((r) => { noteFeedColors(Object.fromEntries(r.map((x) => [x.id, x.feedColor]))); setStatus(r); }).catch(() => undefined);
  useEffect(() => { void reload(); }, [settings.calendarSources.length]);

  const test = async (id: string, url?: string) => {
    try {
      const r = await api<{ ok: boolean; count?: number; error?: string }>("POST", `/api/calendar/sources/${encodeURIComponent(id)}/test`, url ? { url } : {});
      setTests((t) => ({ ...t, [id]: r })); return r;
    } catch (e) { const r = { ok: false, error: (e as Error).message }; setTests((t) => ({ ...t, [id]: r })); return r; }
  };
  const apply = (r: { settings: SettingsDoc }) => { store.set("settings", r.settings); void reload(); };
  const dropOn = async (target: string) => {
    const from = dragId; setDragId(null); setOverId(null);
    if (!from || from === target) return;
    const ids = settings.calendarSources.map((x) => x.id).filter((x) => x !== from);
    ids.splice(ids.indexOf(target), 0, from);
    store.set("settings", { ...settings, calendarSources: ids.map((id) => settings.calendarSources.find((x) => x.id === id)!) });
    try { apply(await api("PUT", "/api/calendar/sources-order", { ids })); } catch { void store.refreshFromServer(); }
  };

  return (
    <Card title="Calendar sources" note="Secret iCal addresses (read-only). Addresses are stored on the server and shown masked.">
      {settings.calendarSources.length === 0 && !adding && <div className="caption" style={{ padding: "8px 0" }}>No sources yet.</div>}
      {settings.calendarSources.map((s) => {
        const st = status.find((x) => x.id === s.id);
        const followsFeed = s.color === "feed";
        return editing === s.id ? (
          <SourceForm key={s.id} initial={{ label: s.label, color: s.color }} masked={st?.urlMasked} feed={st?.feedColor} onCancel={() => setEditing(null)}
            onTest={(url) => test(s.id, url)}
            onSave={async (v) => { apply(await api("PUT", `/api/calendar/sources/${encodeURIComponent(s.id)}`, { label: v.label, color: v.color, ...(v.url ? { url: v.url } : {}) })); setEditing(null); }} />
        ) : (
          <div key={s.id} className={`s-row src-row${dragId === s.id ? " dragging" : ""}${overId === s.id && dragId !== s.id ? " drop-over" : ""}`}
            draggable={settings.calendarSources.length > 1}
            onDragStart={(e) => { setDragId(s.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id); }}
            onDragEnd={() => { setDragId(null); setOverId(null); }}
            onDragOver={(e) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overId !== s.id) setOverId(s.id); }}
            onDrop={(e) => { e.preventDefault(); void dropOn(s.id); }}>
            <div className="row" style={{ alignItems: "flex-start", minWidth: 0 }}>
              {settings.calendarSources.length > 1 && <span className="src-grip" title="Drag to reorder" aria-hidden><GripVertical size={14} /></span>}
              <span className="swatch20" style={{ background: sourceColorVar(s.id) }} aria-hidden />
              <div style={{ minWidth: 0 }}>
                <div>{s.label}</div>
                <div className="mono caption ellipsis">{st?.urlMasked || "No address saved"}</div>
                {followsFeed && <div className="caption">{feedColorMissing(s.id) ? "Colour: from calendar (none declared, automatic colour used)" : "Colour: from calendar"}</div>}
                <div className="caption">{testText(tests[s.id])}</div>
              </div>
            </div>
            <div className="s-ctl" style={{ flexWrap: "wrap" }}>
              <label className="row caption" style={{ gap: 6 }}><Switch checked={s.enabled} label={`Show ${s.label}`} onChange={async (v) => apply(await api("PUT", `/api/calendar/sources/${encodeURIComponent(s.id)}`, { enabled: v }))} />Shown</label>
              <button className="btn small" onClick={() => void test(s.id)}>Test</button>
              <button className="btn small" onClick={() => setEditing(s.id)}>Edit</button>
              <button className="btn small" onClick={() => setRemoveId(s.id)}>Remove</button>
            </div>
          </div>
        );
      })}
      {adding ? (
        <SourceForm initial={{ label: "", color: "feed" }} isNew onCancel={() => setAdding(false)} onTest={(url) => test("new", url)}
          onSave={async (v) => { apply(await api("POST", "/api/calendar/sources", v)); setAdding(false); }} />
      ) : (
        <div style={{ paddingTop: 10 }}><button className="btn small" onClick={() => setAdding(true)}><Plus size={14} />Add source</button></div>
      )}
      {removeId && <Confirm title="Remove this source?" text="The source and its saved address are removed from the server." confirmLabel="Remove" onCancel={() => setRemoveId(null)}
        onConfirm={async () => { const id = removeId; setRemoveId(null); apply(await api("DELETE", `/api/calendar/sources/${encodeURIComponent(id)}`)); }} />}
    </Card>
  );
}

function SourceForm({ initial, masked, feed, isNew, onSave, onCancel, onTest }: {
  initial: { label: string; color: CalendarColor }; masked?: string; feed?: string; isNew?: boolean;
  onSave: (v: { label: string; color: CalendarColor; url?: string }) => Promise<void>; onCancel: () => void; onTest: (url?: string) => Promise<TestResult>;
}) {
  const [label, setLabel] = useState(initial.label);
  const [color, setColor] = useState(initial.color);
  const [url, setUrl] = useState("");
  const [res, setRes] = useState<TestResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const can = label.trim() && (!isNew || url.trim());
  return (
    <div className="s-form">
      <label className="field"><span>Label</span><input className="input" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} /></label>
      <label className="field"><span>Secret address in iCal format{masked ? " (leave empty to keep the saved one)" : ""}</span>
        <input className="input mono" value={url} placeholder={masked || "https://calendar.google.com/calendar/ical/…/basic.ics"} onChange={(e) => setUrl(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <div className="field"><span>Colour</span><Swatches value={color} onChange={setColor} feed={feed} /></div>
      <div className="banner warn"><AlertCircle size={16} /><span>Anyone with this address can read the calendar. Treat it like a password. If it leaks, reset it in Google Calendar and paste the new one.</span></div>
      <div className="row">
        <span className="caption grow">{testText(res)}{err && <span className="c-red">{err}</span>}</span>
        <button className="btn small" onClick={onCancel}>Cancel</button>
        <button className="btn small" disabled={busy || (isNew && !url.trim())} onClick={async () => { setBusy(true); setRes(await onTest(url.trim() || undefined)); setBusy(false); }}>Test</button>
        <button className="btn small primary" disabled={!can || busy} onClick={async () => {
          setBusy(true); setErr(null);
          try { await onSave({ label: label.trim(), color, ...(url.trim() ? { url: url.trim() } : {}) }); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
        }}>Save source</button>
      </div>
    </div>
  );
}

// ---- TickTick -----------------------------------------------------------------

function TickTick() {
  const { query } = useLocation();
  const settings = useDoc("settings");
  const [st, setSt] = useState<(TickTickStatus & { lastSync?: string | null }) | null>(null);
  const [projects, setProjects] = useState<TTProject[]>([]);
  const [app, setApp] = useState({ clientId: "", clientSecret: "", redirectUri: "" });
  const [appMsg, setAppMsg] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const flag = query.get("ticktick");

  const load = async () => {
    const s = await api<TickTickStatus>("GET", "/api/ticktick/status");
    setSt(s);
    setApp((a) => ({ ...a, clientId: s.clientId ?? "", redirectUri: s.redirectUri ?? `${location.origin}/api/ticktick/auth/callback` }));
    if (s.connected) api<TTProject[]>("GET", "/api/ticktick/projects").then(setProjects).catch(() => undefined);
  };
  useEffect(() => { void load(); }, []);

  const saveApp = async () => {
    setAppMsg(null);
    try { await api("PUT", "/api/ticktick/app", app); setAppMsg("Saved."); setApp((a) => ({ ...a, clientSecret: "" })); void load(); } catch (e) { setAppMsg((e as Error).message); }
  };

  return (
    <>
      {flag && (
        <div className={cx("banner", flag === "connected" ? "ok" : "error")} role="status" style={{ marginBottom: 12 }}>
          {flag === "connected" ? <Check size={16} /> : <AlertCircle size={16} />}
          <span className="grow">{flag === "connected" ? "TickTick connected." : flag === "denied" ? "TickTick access was not granted." : "Connecting TickTick failed. Check the app credentials and the redirect URL, then try again."}</span>
          <button className="linkish" onClick={() => navigate("/settings?section=ticktick", true)}>Dismiss</button>
        </div>
      )}
      <Card title="TickTick">
        <Row label="Connection" help={st?.connected ? `Scope: ${st.scope ?? "?"}${st.expiresAt ? ` · token expires ${new Date(st.expiresAt).toLocaleDateString("en-GB")}` : ""}` : st?.configured ? "Sign in to TickTick and approve access." : "Add the app credentials below first."}>
          {st?.connected ? (
            <>
              {st.needsReconnect ? <span className="pill fill-red c-red">Reconnect needed</span> : <span className="pill" style={{ background: "var(--army-green)", color: "var(--text)" }}><Check size={12} style={{ marginRight: 4 }} />Connected</span>}
              {st.needsReconnect && <a className="btn small primary" href="/api/ticktick/auth/start">Reconnect TickTick</a>}
              <button className="btn small" onClick={() => setConfirmOff(true)}>Disconnect</button>
            </>
          ) : (
            <>
              <span className="pill">Not connected</span>
              {st?.configured ? <a className="btn small primary" href="/api/ticktick/auth/start">Connect TickTick</a> : <button className="btn small primary" disabled>Connect TickTick</button>}
            </>
          )}
        </Row>
        <div className="s-row" style={{ display: "block" }}>
          <div style={{ marginBottom: 8 }}>App credentials <span className="caption">({st?.credentialsSource === "secrets" ? "stored on the server" : st?.credentialsSource === "env" ? "from .env" : "not set"})</span></div>
          <div className="s-form" style={{ padding: 0, border: 0 }}>
            <label className="field"><span>Client ID</span><input className="input mono" value={app.clientId} onChange={(e) => setApp({ ...app, clientId: e.target.value })} autoComplete="off" /></label>
            <label className="field"><span>Client secret {st?.configured ? "(leave empty to keep the saved one)" : ""}</span><input className="input mono" type="password" value={app.clientSecret} onChange={(e) => setApp({ ...app, clientSecret: e.target.value })} autoComplete="new-password" /></label>
            <label className="field"><span>Redirect URL (must match the TickTick app exactly)</span><input className="input mono" value={app.redirectUri} onChange={(e) => setApp({ ...app, redirectUri: e.target.value })} /></label>
            <div className="row"><span className="caption grow">{appMsg}</span><button className="btn small" onClick={saveApp}>Save credentials</button></div>
          </div>
        </div>
      </Card>
      <Card title="Matrix rules" note="Checked in this order; the first match wins. Set them to match the Matrix in the TickTick app. Tasks no rule matches show under Unsorted.">
        {settings.tasks.matrix.map((rule, i) => <RuleRow key={rule.quadrant} index={i} rule={rule} projects={projects} />)}
        <Row label="Inbox tasks with a priority join the matrix" help="Inbox tasks without a priority always show under Unsorted.">
          <Switch checked={settings.tasks.inboxWithPriorityJoinsMatrix} label="Inbox tasks with a priority join the matrix" onChange={(v) => setS((d) => { d.tasks.inboxWithPriorityJoinsMatrix = v; })} />
        </Row>
        <div style={{ paddingTop: 8 }}><button className="btn small" onClick={() => setS((d) => { d.tasks.matrix = defaultRules(); })}>Reset to default rules</button></div>
      </Card>
      {confirmOff && <Confirm title="Disconnect TickTick?" text="The stored token is deleted from the server. Tasks stay in TickTick." confirmLabel="Disconnect" onCancel={() => setConfirmOff(false)}
        onConfirm={async () => { setConfirmOff(false); await api("POST", "/api/ticktick/disconnect"); void load(); }} />}
    </>
  );
}

const defaultRules = () => structuredClone(defaultMatrix);

const dueNames: Record<NonNullable<MatrixRule["due"]>, string> = { any: "Any", overdue: "Overdue", today: "Today", within_days: "Within N days", no_date: "No date" };

function RuleRow({ index, rule, projects }: { index: number; rule: MatrixRule; projects: TTProject[] }) {
  const [menu, setMenu] = useState<null | "root" | "lists" | "tags" | "due">(null);
  const [tagText, setTagText] = useState((rule.tags ?? []).join(", "));
  const upd = (fn: (r: MatrixRule) => void) => setS((d) => { fn(d.tasks.matrix[index]); });
  const role = quadrantRole[rule.quadrant];
  const togglePriority = (p: Priority) => upd((r) => { r.priorities = r.priorities.includes(p) ? r.priorities.filter((x) => x !== p) : [...r.priorities, p].sort((a, b) => b - a) as Priority[]; });
  return (
    <div className="s-row" style={{ alignItems: "flex-start" }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <span className="mono caption" style={{ width: 14 }}>{index + 1}</span>
        <span className={`swatch bg-${role}`} style={{ marginTop: 4 }} aria-hidden />
        <span>{quadrantNames[rule.quadrant]}</span>
      </div>
      <div className="s-ctl" style={{ flexWrap: "wrap", justifyContent: "flex-end", maxWidth: 520 }}>
        {([5, 3, 1, 0] as Priority[]).map((p) => (
          <button key={p} className="chip" aria-pressed={rule.priorities.includes(p)} onClick={() => togglePriority(p)}>{rule.priorities.includes(p) && <Check size={12} />}{priorityNames[p]}</button>
        ))}
        {rule.lists?.length ? <span className="chip" aria-pressed="true">Lists: {rule.lists.map((id) => projects.find((p) => p.id === id)?.name ?? id).join(", ")}<button className="linkish" aria-label="Remove list filter" onClick={() => upd((r) => { delete r.lists; })}>×</button></span> : null}
        {rule.tags?.length ? <span className="chip" aria-pressed="true">Tags: {rule.tags.join(", ")}<button className="linkish" aria-label="Remove tag filter" onClick={() => upd((r) => { delete r.tags; })}>×</button></span> : null}
        {rule.due && rule.due !== "any" ? <span className="chip" aria-pressed="true">Due: {rule.due === "within_days" ? `within ${rule.withinDays ?? 0} days` : dueNames[rule.due]}<button className="linkish" aria-label="Remove due filter" onClick={() => upd((r) => { delete r.due; delete r.withinDays; })}>×</button></span> : null}
        <span style={{ position: "relative" }}>
          <button className="chip" aria-expanded={!!menu} onClick={() => setMenu(menu ? null : "root")}><Plus size={12} />Filter</button>
          {menu && (
            <Popover onClose={() => setMenu(null)} style={{ right: 0, top: 32, width: 240 }} label="Add filter">
              {menu === "root" && <div className="menu">
                <button onClick={() => setMenu("lists")}>Lists any of…</button>
                <button onClick={() => setMenu("tags")}>Tags any of…</button>
                <button onClick={() => setMenu("due")}>Due date…</button>
              </div>}
              {menu === "lists" && <div className="menu">
                {projects.length === 0 && <div className="caption" style={{ padding: 6 }}>Connect TickTick to pick lists.</div>}
                {projects.map((p) => (
                  <button key={p.id} onClick={() => upd((r) => { const l = new Set(r.lists ?? []); if (l.has(p.id)) l.delete(p.id); else l.add(p.id); r.lists = [...l]; if (!r.lists.length) delete r.lists; })}>
                    <input type="checkbox" readOnly tabIndex={-1} checked={!!rule.lists?.includes(p.id)} />{p.name}
                  </button>
                ))}
              </div>}
              {menu === "tags" && <div style={{ display: "grid", gap: 8 }}>
                <label className="field"><span>Tags (comma separated)</span><input className="input" value={tagText} onChange={(e) => setTagText(e.target.value)} /></label>
                <button className="btn small primary" onClick={() => { const tags = tagText.split(",").map((x) => x.trim().replace(/^#/, "")).filter(Boolean); upd((r) => { if (tags.length) r.tags = tags; else delete r.tags; }); setMenu(null); }}>Apply</button>
              </div>}
              {menu === "due" && <div className="menu">
                {(Object.keys(dueNames) as NonNullable<MatrixRule["due"]>[]).map((k) => (
                  <button key={k} onClick={() => { upd((r) => { if (k === "any") { delete r.due; delete r.withinDays; } else { r.due = k; if (k === "within_days") r.withinDays = r.withinDays ?? 7; else delete r.withinDays; } }); if (k !== "within_days") setMenu(null); }}>
                    <input type="radio" readOnly tabIndex={-1} checked={(rule.due ?? "any") === k} />{dueNames[k]}
                  </button>
                ))}
                {rule.due === "within_days" && <label className="row" style={{ padding: "4px 10px", fontSize: 13 }}>N =
                  <input className="input mono" type="number" min={0} max={365} style={{ width: 80 }} value={rule.withinDays ?? 7} onChange={(e) => upd((r) => { r.withinDays = Math.max(0, Math.min(365, Number(e.target.value) || 0)); })} />days</label>}
              </div>}
            </Popover>
          )}
        </span>
      </div>
    </div>
  );
}

// ---- Security -----------------------------------------------------------------

function Security() {
  const settings = useDoc("settings");
  const [on, setOn] = useState(settings.login.enabled);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (enabled: boolean) => {
    setMsg(null);
    try {
      const r = await api<{ settings: SettingsDoc }>("PUT", "/api/auth/password", { enabled, password: enabled ? pw : undefined });
      store.set("settings", r.settings); setPw(""); setMsg(enabled ? "Password saved. Login is on." : "Login is off.");
    } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <Card title="Security" note="An optional second gate on top of Tailscale. The session cookie is HttpOnly and holds no data.">
      <Row label="Require a password">
        <Switch checked={on} label="Require a password" onChange={(v) => { setOn(v); if (!v && settings.login.enabled) void save(false); }} />
      </Row>
      <Row label={settings.login.enabled ? "New password" : "Password"} help="At least 8 characters.">
        <input className="input" type="password" style={{ width: 240 }} disabled={!on} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        <button className="btn small primary" disabled={!on || pw.length < 8} onClick={() => void save(true)}>Save</button>
      </Row>
      {msg && <div className="caption" role="status" style={{ paddingTop: 8 }}>{msg}</div>}
      {settings.login.enabled && <div style={{ paddingTop: 8 }}><button className="btn small" onClick={async () => { await api("POST", "/api/logout"); location.reload(); }}>Sign out</button></div>}
    </Card>
  );
}

// ---- MCP ----------------------------------------------------------------------

type McpStatus = { enabled: boolean; hint?: string; createdAt?: string; path: string; tailnetRequest: boolean };

function Mcp() {
  const [st, setSt] = useState<McpStatus | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | "replace" | "off">(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => api<McpStatus>("GET", "/api/mcp/status").then(setSt).catch((e) => setMsg((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);
  const url = `${location.origin}${st?.path ?? "/mcp"}`;

  const create = async () => {
    setConfirm(null); setMsg(null);
    try { const r = await api<{ token: string }>("POST", "/api/mcp/token"); setToken(r.token); await load(); } catch (e) { setMsg((e as Error).message); }
  };
  const off = async () => {
    setConfirm(null); setMsg(null); setToken(null);
    try { await api("DELETE", "/api/mcp/token"); await load(); setMsg("MCP access is off. Agents using the old token are refused."); } catch (e) { setMsg((e as Error).message); }
  };
  const copy = async (text: string, what: string) => setMsg((await copyText(text)) ? `${what} copied.` : "Could not copy. Select the text and copy it.");
  const cli = `claude mcp add --transport http dashboard ${url} --header "Authorization: Bearer ${token ?? "<token>"}"`;

  return (
    <Card title="MCP" note="Lets AI agents on your tailnet read and change notes, notebook, journal, tasks, quick links and projects. Requests from outside the tailnet (including Tailscale Funnel) are refused.">
      <Row label="Status">
        <span>{!st ? "…" : st.enabled ? <>On, token ending <span className="mono">…{st.hint}</span>{st.createdAt ? `, made ${new Date(st.createdAt).toLocaleDateString()}` : ""}</> : "Off"}</span>
      </Row>
      <Row label="Endpoint" help="Streamable HTTP. Send the token as a Bearer header.">
        <span className="mono" style={{ fontSize: 12, wordBreak: "break-all" }}>{url}</span>
        <button className="btn small" onClick={() => void copy(url, "Endpoint")}>Copy</button>
      </Row>
      <Row label="Token" help={st?.enabled ? "A new token replaces the old one at once." : "Create a token to turn MCP on."}>
        {st?.enabled
          ? <><button className="btn small" onClick={() => setConfirm("replace")}>New token</button><button className="btn small danger" onClick={() => setConfirm("off")}>Turn off</button></>
          : <button className="btn small primary" onClick={() => void create()}>Create token</button>}
      </Row>
      {token && (
        <div className="s-row" style={{ display: "block" }}>
          <div className="caption" style={{ marginBottom: 6 }}><Lock size={12} /> Shown only once. Store it in your agent's settings now.</div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input className="input mono" readOnly value={token} style={{ flex: 1, minWidth: 0 }} onFocus={(e) => e.currentTarget.select()} aria-label="MCP token" />
            <button className="btn small primary" onClick={() => void copy(token, "Token")}>Copy</button>
          </div>
          <div className="caption" style={{ margin: "10px 0 4px" }}>Claude Code:</div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input className="input mono" readOnly value={cli} style={{ flex: 1, minWidth: 0, fontSize: 12 }} onFocus={(e) => e.currentTarget.select()} aria-label="Claude Code command" />
            <button className="btn small" onClick={() => void copy(cli, "Command")}>Copy</button>
          </div>
        </div>
      )}
      {st && !st.tailnetRequest && <div className="caption" role="status" style={{ paddingTop: 8 }}><AlertCircle size={12} /> This page was not opened over the tailnet, so the endpoint will refuse requests from here.</div>}
      {msg && <div className="caption" role="status" style={{ paddingTop: 8 }}>{msg}</div>}
      {confirm === "replace" && <Confirm title="Make a new token?" text="The current token stops working at once. Agents using it must get the new one." confirmLabel="New token" onConfirm={() => void create()} onCancel={() => setConfirm(null)} />}
      {confirm === "off" && <Confirm title="Turn MCP off?" text="The token is deleted and every agent is refused until you create a new one." confirmLabel="Turn off" onConfirm={() => void off()} onCancel={() => setConfirm(null)} />}
    </Card>
  );
}

// ---- Backup -------------------------------------------------------------------

function Backup() {
  const settings = useDoc("settings");
  const [info, setInfo] = useState<{ warning: string; lastSnapshot: { name: string; at: string } | null } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | "import" | "restore">(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loadInfo = useCallback(() => api<typeof info>("GET", "/api/backup/info").then(setInfo).catch(() => undefined), []);
  useEffect(() => { void loadInfo(); }, [loadInfo]);

  const pick = async (f: File | undefined) => {
    setPreview(null); setFileErr(null); setDone(null);
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) { setFileErr("The file is larger than 50 MB."); return; }
    let json: unknown;
    try { json = JSON.parse(await f.text()); } catch { setFileErr("This is not a JSON file. Nothing was changed."); return; }
    setBusy(true);
    try { setPreview(await api<ImportPreview>("POST", "/api/import/preview", json)); } catch (e) {
      const body = (e as ApiError).body as ImportPreview | undefined;
      if (body?.errors) setPreview(body); else setFileErr((e as Error).message);
    } finally { setBusy(false); }
  };

  const after = async (text: string) => {
    setConfirm(null); setPreview(null); setDone(text);
    await store.load();
    void loadInfo();
  };
  const apply = async () => {
    setBusy(true);
    try { const r = await api<{ snapshot: string | null }>("POST", "/api/import/apply", { token: preview?.token }); await after(`Import complete.${r.snapshot ? ` Safety snapshot: ${r.snapshot}` : ""}`); } catch (e) {
      setConfirm(null); setFileErr(`Import failed: ${(e as Error).message}. The previous data was kept.`);
    } finally { setBusy(false); }
  };
  const restore = async () => {
    setBusy(true);
    try { await api("POST", "/api/backup/restore-last"); await after("The last snapshot was restored."); } catch (e) { setConfirm(null); setFileErr((e as Error).message); } finally { setBusy(false); }
  };

  const sm = preview?.summary;
  return (
    <>
      <Card title="Export">
        <div className="row" style={{ flexWrap: "wrap", alignItems: "stretch" }}>
          <a className="btn primary" href="/api/export" download><Download size={14} />Export backup</a>
          <a className="btn" href="/api/export?secrets=0" download title="No tokens, TickTick ID/secret, calendar URLs or login hash"><Download size={14} />Export without secrets</a>
          <div className="banner warn grow" style={{ minWidth: 260 }}><Lock size={16} /><span>{info?.warning ?? "This file contains secrets. Anyone who has it can read your calendars and change your TickTick tasks. Keep it private."}</span></div>
        </div>
        <div className="caption" style={{ marginTop: 8 }}>Every setting, all data and all secrets (calendar addresses, TickTick credentials and token, login hash). Live tasks and events stay in TickTick and Google.</div>
      </Card>
      <Card title="Import" note="Validates the file first. Nothing changes until you confirm.">
        <label className="btn" style={{ width: "fit-content" }}>
          <Upload size={14} />Choose file
          <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {busy && <div className="caption" style={{ marginTop: 8 }}>Checking…</div>}
        {fileErr && <div className="banner error" role="alert" style={{ marginTop: 10 }}><AlertCircle size={16} /><span>{fileErr}</span></div>}
        {preview && !preview.ok && (
          <div className="import-errors" role="alert">
            <strong>This file cannot be imported.</strong>
            <ul>{preview.errors.slice(0, 30).map((e, i) => <li key={i}><span className="mono">{e.path || "(file)"}</span>: {e.message}</li>)}</ul>
            {preview.errors.length > 30 && <div className="caption">…and {preview.errors.length - 30} more.</div>}
            <div>Nothing was changed.</div>
          </div>
        )}
        {preview?.ok && sm && (
          <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
            <div className="caption">Exported {sm.exportedAt}</div>
            <div className="tiles">
              {[["Widgets", sm.widgets], ["Links", `${sm.links} in ${sm.groups} groups`], ["Notes", sm.notes], ["Projects", sm.projects], ["Journal", sm.journal], ["Notebook files", sm.notebookFiles]].map(([k, v]) => (
                <div key={k as string} className="tile"><div className="mono" style={{ fontSize: 17 }}>{v}</div><div className="caption">{k}</div></div>
              ))}
            </div>
            <div style={{ fontSize: 13 }}>{sm.secretsOmitted ? "No secrets in this file: this server keeps its own calendar addresses, TickTick connection and login." : <>{sm.calendarUrls} calendar URL{sm.calendarUrls === 1 ? "" : "s"}{sm.ticktickApp ? ", TickTick app credentials" : ""}{sm.ticktickToken ? " and token" : ""} included.</>}</div>
            <div className="row"><button className="btn" onClick={() => setPreview(null)}>Cancel</button><button className="btn danger" onClick={() => setConfirm("import")}>Replace current data…</button></div>
          </div>
        )}
        {done && <div className="banner ok" role="status" style={{ marginTop: 10 }}><Check size={16} /><span>{done}</span></div>}
      </Card>
      <Card title="Safety snapshots">
        <Row label="Take a snapshot before import" help="Kept on the server in /data/backups; the last 3 are kept.">
          <Switch checked={settings.backup.snapshots} label="Take a snapshot before import" onChange={(v) => setS((d) => { d.backup.snapshots = v; })} />
        </Row>
        <Row label="Restore last snapshot" help={info?.lastSnapshot ? <span className="mono">{info.lastSnapshot.name} · {new Date(info.lastSnapshot.at).toLocaleString("en-GB")}</span> : "No snapshot yet."}>
          <button className="btn small" disabled={!info?.lastSnapshot} onClick={() => setConfirm("restore")}>Restore…</button>
        </Row>
      </Card>
      {confirm && (
        <Confirm title="Replace current data?" text="This replaces all current dashboard data and secrets on the server." confirmLabel="Replace current data"
          extra={<div className="caption">{settings.backup.snapshots ? "A safety snapshot is saved first. " : ""}Other open devices will reload.</div>}
          onCancel={() => setConfirm(null)} onConfirm={() => void (confirm === "import" ? apply() : restore())} />
      )}
    </>
  );
}
