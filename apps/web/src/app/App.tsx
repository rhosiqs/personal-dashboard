import { useEffect, useState } from "react";
import { AlertCircle, Info, X } from "lucide-react";
import { api, ApiError, setUnauthorizedHandler } from "../lib/api";
import { store, useStore } from "../lib/store";
import { Board, useViewport } from "../canvas/Board";
import { modeFor } from "../canvas/layoutMath";
import { Header } from "./Header";
import { Login } from "./Login";
import { SettingsPage } from "./Settings";
import { useLocation } from "./router";
import { Tooltips } from "../ui/Tooltip";

type Phase = "checking" | "login" | "ready" | "error";

/** Theme from settings; "system" follows prefers-color-scheme. Nothing is stored in the browser. */
function useTheme(pref: "system" | "light" | "dark" | undefined) {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => { document.documentElement.dataset.theme = !pref || pref === "system" ? (mq.matches ? "dark" : "light") : pref; };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [pref]);
}

export function App() {
  return <><Page /><Tooltips /></>;
}

function Page() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [err, setErr] = useState<string | null>(null);
  const loaded = useStore((s) => s.loaded);
  const theme = useStore((s) => (s.loaded ? s.docs.settings.theme : undefined));
  useTheme(theme);

  const start = async () => {
    setErr(null);
    try {
      const a = await api<{ loginEnabled: boolean; authed: boolean }>("GET", "/api/auth/status");
      if (a.loginEnabled && !a.authed) { setPhase("login"); return; }
      await store.load();
      setPhase("ready");
    } catch (e) {
      if ((e as ApiError).status === 401) { setPhase("login"); return; }
      setErr((e as Error).message); setPhase("error");
    }
  };
  useEffect(() => {
    setUnauthorizedHandler(() => setPhase("login"));
    void start();
  }, []);  

  if (phase === "login") return <Login onDone={() => { setPhase("checking"); void start(); }} />;
  if (phase === "error") {
    return (
      <main className="login">
        <div style={{ display: "grid", gap: 12, justifyItems: "start", maxWidth: 360 }}>
          <div className="row c-red"><AlertCircle size={18} /><strong>Cannot reach the dashboard server</strong></div>
          <div className="secondary">{err}</div>
          <button className="btn" onClick={() => void start()}>Try again</button>
        </div>
      </main>
    );
  }
  if (!loaded) return <main className="login" aria-busy="true"><span className="caption">Loading…</span></main>;
  return <Routes />;
}

function Routes() {
  const { path } = useLocation();
  if (path.startsWith("/settings")) return <><SettingsPage /><Toast /></>;
  return <Dashboard />;
}

function Dashboard() {
  const viewport = useViewport();
  const mode = modeFor(viewport);
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Header editing={editing} setEditing={setEditing} mode={mode} />
      <Banners />
      <Board mode={mode} editing={editing} viewport={viewport} />
      <Toast />
    </>
  );
}

function Banners() {
  const banners = useStore((s) => s.banners);
  const info = useStore((s) => s.infoBanner);
  if (!banners.length && !info) return null;
  return (
    <div className="banners">
      {banners.map((b, i) => (
        <div key={i} className="banner warn" role="alert">
          <AlertCircle size={16} /><span className="grow">{b}</span>
          <button className="icon-btn sm" aria-label="Dismiss" onClick={() => { store.banners = store.banners.filter((x) => x !== b); store.emit(); void api("POST", "/api/banners/dismiss").catch(() => undefined); }}><X size={14} /></button>
        </div>
      ))}
      {info && (
        <div className="banner info" role="status">
          <Info size={16} /><span className="grow">{info}</span>
          <button className="icon-btn sm" aria-label="Dismiss" onClick={() => { store.infoBanner = null; store.emit(); }}><X size={14} /></button>
        </div>
      )}
    </div>
  );
}

function Toast() {
  const t = useStore((s) => s.toast);
  if (!t) return null;
  return (
    <div className="toast-wrap">
      <div className={t.kind === "error" ? "toast err" : "toast"} role="status">
        {t.kind === "error" && <AlertCircle size={16} />}
        <span>{t.text}</span>
        {t.action && (t.kind === "error"
          ? <button className="btn small" onClick={() => { store.dismissToast(); t.action!.run(); }}>{t.action.label}</button>
          : <button className="linkish" onClick={() => t.action!.run()}>{t.action.label}</button>)}
        <button className="icon-btn sm" aria-label="Close message" onClick={() => store.dismissToast()} style={{ color: "inherit" }}><X size={14} /></button>
      </div>
    </div>
  );
}
