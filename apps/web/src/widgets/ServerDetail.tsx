import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { SystemProcess, SystemProcesses, SystemSample, SystemVolume } from "@pd/shared";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { get } from "../lib/api";
import { clampN, cx, pad } from "../lib/util";
import { Dialog } from "../ui/ui";
import { C, fmtBits, fmtBytes, fmtRate, fmtUptime, Graph, pct, type Item } from "./serverParts";

/**
 * The details of one part of the server, opened by a click on it in the widget. CPU and memory come with the
 * process list; disks, links, GPUs and fans with larger graphs and every reading. Read-only throughout.
 */
export function ServerDetail({ item, samples, error, onClose }: { item: Item; samples: SystemSample[]; error: string | null; onClose: () => void }) {
  const kind = item.key.split(":")[0], name = item.key.slice(kind.length + 1);
  const procs = kind === "cpu" || kind === "mem";
  const s = samples[samples.length - 1];
  const times = samples.map((x) => x.t);
  const graph = (height: number) => <Graph times={times} series={item.series} max={item.max} height={height} label={`${item.title}, last minute`} />;
  return (
    <Dialog title={item.title} width={procs ? 880 : 640} className={cx("sys-dlg", procs && "sys-dlg-procs")} onClose={onClose} head={
      <div className="row">
        <i className="sys-swatch" style={{ background: item.color }} />
        <h2 className="ellipsis">{item.title}</h2>
        <span className="mono ellipsis grow sys-dlg-val">{item.value}{item.sub ? <span className="secondary"> {item.sub}</span> : null}</span>
        <button type="button" className="icon-btn sm" aria-label={`Close ${item.title} details`} onClick={onClose} data-autofocus><X size={16} /></button>
      </div>
    }>
      {error && <div className="caption" style={{ color: "var(--role-red)" }}>Updates paused: {error}</div>}
      {kind === "cpu" && <CpuDetail s={s} graph={graph(132)} />}
      {kind === "mem" && <MemDetail s={s} graph={graph(132)} />}
      {kind === "disk" && <DiskDetail name={name} samples={samples} times={times} graph={graph(140)} />}
      {kind === "net" && <NetDetail name={name} samples={samples} graph={graph(200)} />}
      {kind === "fans" && <FanDetail s={s} graph={graph(160)} />}
      {kind === "gpu" && graph(200)}
      {procs && <ProcessTable by={kind === "mem" ? "mem" : "cpu"} threads={s.cpu.threads} />}
    </Dialog>
  );
}

type Fact = [string, string] | null;
const Facts = ({ of }: { of: Fact[] }) => (
  <dl className="sys-dlg-facts">
    {of.filter((f) => f !== null).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="mono">{v}</dd></div>)}
  </dl>
);

function Meter({ label, value, share, color }: { label: ReactNode; value: string; share: number; color: string }) {
  return (
    <div className="sys-meter">
      <span className="ellipsis">{label}</span>
      <div className="sys-bar"><div style={{ width: `${clampN(share, 0, 100)}%`, background: color }} /></div>
      <span className="mono">{value}</span>
    </div>
  );
}

const Legend = ({ of }: { of: { label: string; value: string; color: string }[] }) => (
  <div className="sys-legend">
    {of.map((l) => <span key={l.label} className="sys-lg"><i style={{ background: l.color }} />{l.label}<span className="mono sys-lg-v">{l.value}</span></span>)}
  </div>
);

function CpuDetail({ s, graph }: { s: SystemSample; graph: ReactNode }) {
  return (
    <>
      <div className="sys-dlg-top">
        {graph}
        <div className="sys-dlg-cores" role="group" aria-label="Load per thread">
          {s.cpu.perCore.map((v, i) => <Meter key={i} label={<span className="mono">{i}</span>} value={pct(v)} share={v} color={C.cpu} />)}
        </div>
      </div>
      <Facts of={[
        ["Load average", s.host.load.map((v) => v.toFixed(2)).join("  ")],
        ["Cores", `${s.cpu.cores} (${s.cpu.threads} threads)`],
        s.cpu.tempC !== null ? ["Temperature", `${Math.round(s.cpu.tempC)} °C`] : null,
        ["Up time", fmtUptime(s.host.uptimeS)],
        s.cpu.model ? ["Model", s.cpu.model] : null,
      ]} />
    </>
  );
}

function MemDetail({ s, graph }: { s: SystemSample; graph: ReactNode }) {
  const m = s.mem;
  const of = (v: number, total = m.total) => (total ? (100 * v) / total : 0);
  return (
    <div className="sys-dlg-top">
      {graph}
      <div className="sys-dlg-mem">
        <Meter label="In use" value={`${fmtBytes(m.used)} (${pct(of(m.used))})`} share={of(m.used)} color={C.mem} />
        <Meter label="Cached" value={fmtBytes(m.cached)} share={of(m.cached)} color={C.disk} />
        <Meter label="Available" value={fmtBytes(m.available)} share={of(m.available)} color="var(--text-muted)" />
        {m.swapTotal > 0 && <Meter label="Swap" value={`${fmtBytes(m.swapUsed)} of ${fmtBytes(m.swapTotal)}`} share={of(m.swapUsed, m.swapTotal)} color={C.net} />}
        <div className="caption">Available counts the cache the kernel can give back.</div>
      </div>
    </div>
  );
}

function DiskDetail({ name, samples, times, graph }: { name: string; samples: SystemSample[]; times: number[]; graph: ReactNode }) {
  const hist = samples.map((x) => x.disks.find((d) => d.name === name));
  const d = hist[hist.length - 1];
  if (!d) return null;
  const read = hist.map((x) => x?.readBps ?? 0), write = hist.map((x) => x?.writeBps ?? 0);
  return (
    <>
      <div className="sys-dlg-graph"><span className="caption">Active time, last minute</span>{graph}</div>
      <div className="sys-dlg-graph">
        <span className="caption">Read and write, last minute</span>
        <Graph times={times} max={null} height={110} label="Read and write, last minute"
          series={[{ values: read, color: C.cpu }, { values: write, color: C.tx, fill: false }]} />
        <Legend of={[
          { label: "Read", value: `${fmtRate(d.readBps)}, peak ${fmtRate(Math.max(...read))}`, color: C.cpu },
          { label: "Write", value: `${fmtRate(d.writeBps)}, peak ${fmtRate(Math.max(...write))}`, color: C.tx },
        ]} />
      </div>
      {d.size > 0 && <Facts of={[["Size", fmtBytes(d.size)]]} />}
      {d.volumes.length > 0 && <Volumes of={d.volumes} />}
    </>
  );
}

const Volumes = ({ of }: { of: SystemVolume[] }) => (
  <div className="sys-dlg-list" role="group" aria-label="Volumes">
    {of.map((v) => (
      <Meter key={v.mount} label={<>{v.mount} <span className="caption">{v.fs}</span></>} share={v.total ? (100 * v.used) / v.total : 0}
        value={`${fmtBytes(v.avail)} free of ${fmtBytes(v.total)}`} color={C.disk} />
    ))}
  </div>
);

function NetDetail({ name, samples, graph }: { name: string; samples: SystemSample[]; graph: ReactNode }) {
  const hist = samples.map((x) => x.net.find((n) => n.name === name));
  const n = hist[hist.length - 1];
  if (!n) return null;
  const peak = (k: "rxBps" | "txBps") => fmtBits(Math.max(...hist.map((x) => x?.[k] ?? 0)));
  return (
    <>
      <div className="sys-dlg-graph">
        {graph}
        <Legend of={[
          { label: "Receive", value: `${fmtBits(n.rxBps)}, peak ${peak("rxBps")}`, color: C.net },
          { label: "Send", value: `${fmtBits(n.txBps)}, peak ${peak("txBps")}`, color: C.tx },
        ]} />
      </div>
      <Facts of={[
        ["Received in total", fmtBytes(n.rxTotal)], ["Sent in total", fmtBytes(n.txTotal)],
        n.speedMbps ? ["Link speed", n.speedMbps >= 1000 ? `${n.speedMbps / 1000} Gbps` : `${n.speedMbps} Mbps`] : null,
      ]} />
    </>
  );
}

const FanDetail = ({ s, graph }: { s: SystemSample; graph: ReactNode }) => (
  <>
    {graph}
    <Facts of={s.fans.map((f) => [f.label, f.rpm === 0 ? "Stopped" : `${f.rpm} RPM`])} />
    {s.temps.length > 0 && (
      <div className="sys-dlg-list" role="group" aria-label="Temperatures">
        {s.temps.map((t, i) => (
          <Meter key={i} label={<>{t.label}{t.label === t.chip ? null : <span className="caption"> {t.chip}</span>}</>} value={`${Math.round(t.c)} °C`} share={t.c} color={C.sens} />
        ))}
      </div>
    )}
  </>
);

// ---- processes ----

/** Reads the process list about every 2 s while mounted and the browser tab is visible. */
function useProcesses() {
  const [data, setData] = useState<SystemProcesses | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      timer = undefined;
      if (!alive || document.hidden) return;
      let wait = 2000;
      try {
        const r = await get<SystemProcesses>("/api/system/processes");
        if (!alive) return;
        setData(r);
        setError(null);
        // The first reading has no CPU figures; the second follows sooner.
        wait = r.ready ? clampN(r.intervalMs, 1000, 10_000) : 1000;
      } catch (e) {
        if (alive) setError((e as Error).message || "Cannot reach the server");
      }
      if (alive && timer === undefined) timer = setTimeout(poll, wait);
    };
    const onVis = () => {
      clearTimeout(timer);
      timer = undefined;
      if (!document.hidden) void poll();
    };
    document.addEventListener("visibilitychange", onVis);
    void poll();
    return () => { alive = false; clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  return { data, error };
}

type Col = "pid" | "user" | "cpu" | "mem" | "time" | "name";
const COLS: { key: Col; label: string; text?: boolean; tip?: (threads: number) => string }[] = [
  { key: "pid", label: "PID" },
  { key: "user", label: "User", text: true },
  { key: "cpu", label: "CPU %", tip: (n) => `100 % is one thread fully busy; all ${n} together are ${n * 100} %.` },
  { key: "mem", label: "Memory", tip: () => "Resident memory. Shared pages count in every process, so the rows add up to more than the memory in use." },
  { key: "time", label: "CPU time", tip: () => "CPU time used since the process started." },
  { key: "name", label: "Name", text: true },
];
/** Rows drawn before "Show all": plenty to read, and cheap to redraw every 2 s. */
const ROWS = 100;

/** CPU time as 0:07, 12:34, 3h 05m or 2d 3h. */
function fmtCpuTime(s: number) {
  if (s < 3600) return `${Math.floor(s / 60)}:${pad(s % 60)}`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${pad((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

function compare(a: SystemProcess, b: SystemProcess, by: Col) {
  const x = a[by] ?? 0, y = b[by] ?? 0;
  return typeof x === "string" ? x.localeCompare(String(y), "en", { sensitivity: "base" }) : x - Number(y);
}

function ProcessTable({ by, threads }: { by: Col; threads: number }) {
  const { data, error } = useProcesses();
  const [sort, setSort] = useState<{ by: Col; desc: boolean }>({ by, desc: true });
  const [filter, setFilter] = useState("");
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const dir = sort.desc ? -1 : 1;
    return (data?.rows ?? [])
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.user.toLowerCase().includes(q) || String(p.pid) === q)
      // Equal values (most are at 0 % CPU) go by memory, then by PID, so idle rows keep their order.
      .sort((a, b) => dir * compare(a, b, sort.by) || b.mem - a.mem || a.pid - b.pid);
  }, [data, sort, filter]);

  if (!data) return <div className="caption" data-sys-procs={error ? "error" : "loading"}>{error ? `Process list unavailable: ${error}` : "Reading processes…"}</div>;
  const drawn = all ? rows : rows.slice(0, ROWS);
  return (
    <>
      <div className="row sys-procs-bar">
        <input className="input" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter processes" aria-label="Filter processes" data-tip="By name, user or PID" maxLength={60} />
        <span className="caption grow">
          {error ? <span style={{ color: "var(--role-red)" }}>Updates paused: {error}</span>
            : <>{filter.trim() ? `${rows.length} of ` : ""}{data.total} processes{data.kernelIdle > 0 ? `, ${data.kernelIdle} idle kernel threads not listed` : ""}</>}
        </span>
      </div>
      <div className="sys-procs">
        <table data-sys-procs="ready">
          <thead>
            <tr>
              {COLS.map((c) => {
                const on = sort.by === c.key;
                return (
                  <th key={c.key} data-col={c.key} className={c.text ? undefined : "num-col"} aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}>
                    <button type="button" data-tip={c.tip?.(threads)} onClick={() => setSort({ by: c.key, desc: on ? !sort.desc : !c.text && c.key !== "pid" })}>
                      {c.label}{on && (sort.desc ? <ArrowDown size={12} aria-hidden /> : <ArrowUp size={12} aria-hidden />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {drawn.map((p) => (
              <tr key={p.pid} className={p.kernel ? "kernel" : undefined}>
                <td data-col="pid" className="num-col mono">{p.pid}</td>
                <td data-col="user">{p.user}</td>
                <td data-col="cpu" className={cx("num-col mono", !p.cpu && "zero")}>{p.cpu === null ? "…" : p.cpu.toFixed(1)}</td>
                <td data-col="mem" className={cx("num-col mono", !p.mem && "zero")}>{fmtBytes(p.mem)}</td>
                <td data-col="time" className="num-col mono">{fmtCpuTime(p.time)}</td>
                <td data-col="name">{p.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <div className="caption sys-procs-more">No process matches.</div>}
        {rows.length > drawn.length && <div className="sys-procs-more"><button type="button" className="btn small" onClick={() => setAll(true)}>Show all {rows.length}</button></div>}
      </div>
    </>
  );
}
