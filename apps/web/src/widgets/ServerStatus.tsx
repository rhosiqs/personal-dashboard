import { useEffect, useRef, useState } from "react";
import type { SystemSample, SystemStats } from "@pd/shared";
import { useWidget } from "../canvas/context";
import { get } from "../lib/api";
import { clampN, cx } from "../lib/util";

/** History window drawn in every graph, like Task Manager's 60-second graphs (ours: 3 minutes). */
const WINDOW_MS = 180_000;

/** Polls /api/system while the widget is on screen and the tab is visible. */
function useSystemStats() {
  const [samples, setSamples] = useState<SystemSample[]>([]);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let interval = 2000;
    const poll = async () => {
      if (!alive) return;
      if (!document.hidden) {
        try {
          const r = await get<SystemStats>(`/api/system?since=${last.current}`);
          if (!alive) return;
          interval = clampN(r.intervalMs || 2000, 1000, 10_000);
          if (r.samples.length) {
            last.current = r.samples[r.samples.length - 1].t;
            setSamples((prev) => {
              const all = [...prev, ...r.samples];
              const from = last.current - WINDOW_MS - interval;
              return all.filter((s) => s.t >= from);
            });
          }
          setError(null);
        } catch (e) {
          if (alive) setError((e as Error).message || "Cannot reach the server");
        }
      }
      timer = setTimeout(poll, interval);
    };
    void poll();
    const onVis = () => { if (!document.hidden) { clearTimeout(timer); void poll(); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  return { samples, error };
}

// ---- formatting ----
const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];
export function fmtBytes(n: number, digits = 1) {
  let i = 0, v = n;
  while (v >= 1024 && i < UNITS.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(digits)} ${UNITS[i]}`;
}
export const fmtRate = (bps: number) => `${fmtBytes(bps)}/s`;
/** Network speed in bits, as Task Manager shows it. */
export function fmtBits(bytesPerS: number) {
  const b = bytesPerS * 8;
  if (b < 1000) return `${Math.round(b)} bps`;
  const u = ["Kbps", "Mbps", "Gbps"];
  let v = b / 1000, i = 0;
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}
export function fmtUptime(s: number) {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m`;
}
const pct = (v: number) => `${Math.round(v)}%`;

// ---- graph ----
type Series = { values: number[]; color: string; fill?: boolean };
/** A Task Manager-style area graph over the last WINDOW_MS. `max` null = scale to the data. */
function Graph({ times, series, max, height, label }: { times: number[]; series: Series[]; max: number | null; height: number; label: string }) {
  const end = times[times.length - 1] ?? 0, start = end - WINDOW_MS;
  const top = max ?? Math.max(1, ...series.flatMap((s) => s.values)) * 1.15;
  const x = (t: number) => ((t - start) / WINDOW_MS) * 100;
  const y = (v: number) => 100 - clampN(v / top, 0, 1) * 100;
  const color = series[0]?.color ?? "var(--text-muted)";
  return (
    <svg className="sys-graph" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={label}
      style={{ height, borderColor: `color-mix(in srgb, ${color} 45%, transparent)` }}>
      {[25, 50, 75].map((g) => <line key={g} x1="0" x2="100" y1={g} y2={g} className="sys-grid" vectorEffect="non-scaling-stroke" />)}
      {series.map((s, k) => {
        if (times.length < 2) return null;
        const pts = s.values.map((v, i) => `${x(times[i]).toFixed(2)},${y(v).toFixed(2)}`);
        return (
          <g key={k}>
            {s.fill !== false && <polygon points={`${x(times[0]).toFixed(2)},100 ${pts.join(" ")} ${x(end).toFixed(2)},100`} style={{ fill: `color-mix(in srgb, ${s.color} 18%, transparent)` }} />}
            <polyline points={pts.join(" ")} fill="none" style={{ stroke: s.color }} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </g>
        );
      })}
    </svg>
  );
}

const C = { cpu: "var(--source-blue)", mem: "var(--source-purple)", disk: "var(--source-green)", net: "var(--source-orange)", sens: "var(--source-teal)", tx: "var(--source-pink)" };

type Item = {
  key: string; title: string; value: string; sub?: string; color: string;
  series: Series[]; max: number | null; stats: [string, string][];
};

/**
 * Server status in the style of Windows 11 Task Manager's Performance page (2026-12-21): a list of
 * CPU, Memory, Disks, Network and Fans on the left, each with a small live graph and one value; the
 * selected one is shown large on the right with a few key numbers. Narrow widgets show only the list.
 */
export function ServerStatus() {
  const { widget, width, height, fullscreen, setConfig } = useWidget();
  const { samples, error } = useSystemStats();
  const s = samples[samples.length - 1];
  if (!s) {
    return (
      <div className="w-empty" data-sys-state={error ? "error" : "loading"}>
        <div>{error ? <><strong>Server status unavailable</strong><div className="caption we-help">{error}</div></> : "Collecting the first reading…"}</div>
      </div>
    );
  }
  const times = samples.map((x) => x.t);
  const items: Item[] = [];
  items.push({
    key: "cpu", title: "CPU", value: pct(s.cpu.pct), color: C.cpu, max: 100,
    sub: s.cpu.mhz !== null ? `${(s.cpu.mhz / 1000).toFixed(2)} GHz` : undefined,
    series: [{ values: samples.map((x) => x.cpu.pct), color: C.cpu }],
    stats: [
      ["Utilization", pct(s.cpu.pct)],
      ...(s.cpu.mhz !== null ? [["Speed", `${(s.cpu.mhz / 1000).toFixed(2)} GHz`] as [string, string]] : []),
      ...(s.cpu.tempC !== null ? [["Temperature", `${Math.round(s.cpu.tempC)} °C`] as [string, string]] : []),
      ["Cores", `${s.cpu.cores} (${s.cpu.threads} threads)`],
      ["Up time", fmtUptime(s.host.uptimeS)],
    ],
  });
  const memPct = s.mem.total ? (100 * s.mem.used) / s.mem.total : 0;
  items.push({
    key: "mem", title: "Memory", value: `${fmtBytes(s.mem.used)} / ${fmtBytes(s.mem.total, 0)}`, sub: pct(memPct), color: C.mem, max: 100,
    series: [{ values: samples.map((x) => (x.mem.total ? (100 * x.mem.used) / x.mem.total : 0)), color: C.mem }],
    stats: [["In use", fmtBytes(s.mem.used)], ["Available", fmtBytes(s.mem.available)], ["Cached", fmtBytes(s.mem.cached)],
      ...(s.mem.swapTotal > 0 ? [["Swap", `${fmtBytes(s.mem.swapUsed)} / ${fmtBytes(s.mem.swapTotal)}`] as [string, string]] : [])],
  });
  for (const d of s.disks) {
    const hist = samples.map((x) => x.disks.find((y) => y.name === d.name));
    items.push({
      key: `disk:${d.name}`, title: `Disk ${d.name}`, value: pct(d.busyPct), sub: d.model || (d.size ? fmtBytes(d.size, 0) : undefined), color: C.disk, max: 100,
      series: [{ values: hist.map((x) => x?.busyPct ?? 0), color: C.disk }],
      stats: [["Active time", pct(d.busyPct)], ["Read", fmtRate(d.readBps)], ["Write", fmtRate(d.writeBps)],
        ...d.volumes.slice(0, 3).map((v) => [v.mount, `${fmtBytes(v.avail)} free of ${fmtBytes(v.total)}`] as [string, string])],
    });
  }
  for (const n of s.net) {
    const hist = samples.map((x) => x.net.find((y) => y.name === n.name));
    items.push({
      key: `net:${n.name}`, title: n.name, value: `↓ ${fmtBits(n.rxBps)}`, sub: `↑ ${fmtBits(n.txBps)}`, color: C.net, max: null,
      series: [{ values: hist.map((x) => x?.rxBps ?? 0), color: C.net }, { values: hist.map((x) => x?.txBps ?? 0), color: C.tx, fill: false }],
      stats: [["Receive", fmtBits(n.rxBps)], ["Send", fmtBits(n.txBps)],
        ...(n.speedMbps ? [["Link speed", n.speedMbps >= 1000 ? `${n.speedMbps / 1000} Gbps` : `${n.speedMbps} Mbps`] as [string, string]] : [])],
    });
  }
  if (s.fans.length) {
    const maxRpm = Math.max(0, ...s.fans.map((f) => f.rpm));
    items.push({
      key: "fans", title: "Fans", value: `${maxRpm} RPM`, color: C.sens, max: null,
      series: s.fans.map((_, i) => ({ values: samples.map((x) => x.fans[i]?.rpm ?? 0), color: i === 0 ? C.sens : `color-mix(in srgb, ${C.sens} ${Math.max(35, 100 - i * 25)}%, var(--text-muted))`, fill: i === 0 })),
      stats: [...s.fans.slice(0, 4).map((f) => [f.label, f.rpm === 0 ? "Stopped" : `${f.rpm} RPM`] as [string, string]),
        ...s.temps.slice(0, 2).map((t) => [t.label, `${Math.round(t.c)} °C`] as [string, string])],
    });
  }

  const wide = width >= 480 || fullscreen;
  const selKey = (widget.config as { sel?: string }).sel;
  const sel = items.find((i) => i.key === selKey) ?? items[0];
  const bodyH = (fullscreen ? height * 0.92 : height - 46) - 16;
  const rowH = clampN(Math.floor(bodyH / items.length), 44, 64);

  const list = (
    <div className="sys-list2" role="listbox" aria-label="Server parts">
      {items.map((it) => (
        <button key={it.key} type="button" role="option" aria-selected={wide && it.key === sel.key} className={cx("sys-item", wide && it.key === sel.key && "on")}
          data-sys={it.key.split(":")[0]} style={{ height: rowH }} onClick={() => setConfig({ sel: it.key })}>
          <span className="sys-spark"><Graph times={times} series={it.series} max={it.max} height={rowH - 16} label={`${it.title}, last 3 minutes`} /></span>
          <span className="sys-item-text">
            <span className="sys-title ellipsis">{it.title}</span>
            <span className="sys-item-val mono ellipsis">{it.value}{it.sub ? <span className="caption"> {it.sub}</span> : null}</span>
          </span>
        </button>
      ))}
    </div>
  );
  if (!wide) return <div className="sys sys-narrow">{list}</div>;
  const statsH = Math.ceil(sel.stats.length / 2) * 34 + 8;
  return (
    <div className="sys sys-tm">
      <div className="sys-left scroll">{list}</div>
      <section className="sys-detail" aria-label={sel.title} data-sys-detail={sel.key}>
        <div className="sys-head">
          <span className="sys-title2 ellipsis">{sel.title}</span>
          <span className="sys-value mono ellipsis">{sel.value}</span>
        </div>
        <Graph times={times} series={sel.series} max={sel.max} height={clampN(bodyH - statsH - 30, 60, 600)} label={`${sel.title}, last 3 minutes`} />
        <dl className="sys-stats">
          {sel.stats.map(([k, v]) => <div key={k}><dt className="caption ellipsis">{k}</dt><dd className="mono ellipsis" title={v}>{v}</dd></div>)}
        </dl>
        {error && <div className="caption" style={{ color: "var(--role-red)" }}>Updates paused: {error}</div>}
      </section>
    </div>
  );
}
