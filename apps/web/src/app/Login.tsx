import { useState } from "react";
import { Lock } from "lucide-react";
import { api, ApiError } from "../lib/api";

export function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await api("POST", "/api/login", { password: pw }); onDone(); } catch (x) {
      setErr((x as ApiError).status === 401 ? "Wrong password. Try again." : (x as Error).message);
    } finally { setBusy(false); }
  };
  return (
    <main className="login">
      <form onSubmit={submit} style={{ width: "min(340px, 100%)", display: "grid", gap: 14 }}>
        <div className="row" style={{ gap: 10 }}>
          <span className="lock-tile" aria-hidden><Lock size={18} /></span>
          <h1 style={{ font: "600 17px/22px var(--font-sans)", margin: 0 }}>Dashboard</h1>
        </div>
        <label className="field"><span>Password</span>
          <input className="input" type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)}
            style={{ height: 44, fontSize: 16, borderColor: err ? "var(--role-red)" : undefined }} aria-invalid={!!err} aria-describedby={err ? "login-err" : undefined} />
        </label>
        {err && <div id="login-err" role="alert" className="c-red" style={{ fontSize: 13 }}>{err}</div>}
        <button className="btn primary" style={{ height: 40, justifyContent: "center" }} disabled={busy || !pw}>Sign in</button>
      </form>
    </main>
  );
}
