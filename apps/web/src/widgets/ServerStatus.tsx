import { useEffect, useRef, useState } from "react";
import type { SystemSample, SystemStats } from "@pd/shared";
import { useWidget } from "../canvas/context";
import { get } from "../lib/api";
import { clampN, cx } from "../lib/util";

/** History window drawn in every graph: the last minute, sampled about once a second. */
const WINDOW_MS = 60_000;

/**
 * Polls /api/system only while the widget is on screen and the tab is visible; scrolled away, on another
 * board tab or in a background tab, it stops (and so, a minute later, does the server's sampling).
 */
function useSystemStats(el: HTMLElement | null) {
  const [samples, setSamples] = useState<SystemSample[]>([]);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);
  useEffect(() => {
    if (!el) return;
    let alive = true;
    let onScreen = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let interval = 1000;
    const poll = async () => {
      timer = undefined;
      if (!alive || document.hidden || !onScreen) return; // resumed by the observers below
      try {
        const r = await get<SystemStats>(`/api/system?since=${last.current}`);
        if (!alive) return;
        interval = clampN(r.intervalMs || 1000, 1000, 10_000);
        if (r.samples.length) {
          last.current = r.samples[r.samples.length - 1].t;
          setSamples((prev) => {
            const from = last.current - WINDOW_MS - interval;
            return [...prev, ...r.samples].filter((s) => s.t >= from);
          });
        }
        setError(null);
      } catch (e) {
        if (alive) setError((e as Error).message || "Cannot reach the server");
      }
      if (alive && timer === undefined) timer = setTimeout(poll, interval);
    };
    const resume = () => { if (timer === undefined && !document.hidden && onScreen) void poll(); };
    const pause = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
    const io = new IntersectionObserver((es) => {
      onScreen = es.some((e) => e.isIntersecting);
      if (onScreen) resume(); else pause();
    });
    io.observe(el);
    const onVis = () => { if (document.hidden) pause(); else resume(); };
    document.addEventListener("visibilitychange", onVis);
    void poll();
    return () => { alive = false; pause(); io.disconnect(); document.removeEventListener("visibilitychange", onVis); };
  }, [el]);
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
/** A gap longer than this between two samples (the widget was off screen) breaks the line. */
const GAP_MS = 3500;

/** SVG path data for one series in a 100 x 100 box, split into runs where samples are missing. */
function linePaths(times: number[], values: number[], x: (t: number) => number, y: (v: number) => number) {
  const runs: string[][] = [];
  for (let i = 0; i < times.length; i++) {
    if (i === 0 || times[i] - times[i - 1] > GAP_MS) runs.push([]);
    runs[runs.length - 1].push(`${x(times[i]).toFixed(2)},${y(values[i]).toFixed(2)}`);
  }
  return runs.filter((r) => r.length > 1);
}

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
      {series.map((s, k) => linePaths(times, s.values, x, y).map((run, j) => (
        <g key={`${k}-${j}`}>
          {s.fill !== false && <polygon points={`${run[0].split(",")[0]},100 ${run.join(" ")} ${run[run.length - 1].split(",")[0]},100`} style={{ fill: `color-mix(in srgb, ${s.color} 18%, transparent)` }} />}
          <polyline points={run.join(" ")} fill="none" style={{ stroke: s.color }} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </g>
      )))}
    </svg>
  );
}

/** One line of the live strip: values already scaled to 0–100. */
type StripLine = { key: string; label: string; value: string; color: string; values: number[]; target?: string };

/**
 * The live strip: the last minute of CPU, memory, disk, network (and GPU where the host publishes it)
 * as thin lines in one small chart, with the current values as its legend. Percent lines share a
 * 0–100 scale; the network line is scaled to its own peak in the window (at least 1 Mbps).
 */
function LiveStrip({ times, lines, height, onPick }: { times: number[]; lines: StripLine[]; height: number; onPick?: (target: string) => void }) {
  const end = times[times.length - 1] ?? 0, start = end - WINDOW_MS;
  const x = (t: number) => ((t - start) / WINDOW_MS) * 100;
  const y = (v: number) => 100 - clampN(v, 0, 100) * 0.96; // keep a 100% line inside the stroke
  return (
    <div className="sys-strip" data-sys-strip="">
      <div className="sys-legend">
        {lines.map((l) => {
          const body = <><i style={{ background: l.color }} /><span className="sys-lg-k">{l.label}</span><span className="mono sys-lg-v">{l.value}</span></>;
          return onPick && l.target
            ? <button key={l.key} type="button" className="sys-lg" data-strip={l.key} onClick={() => onPick(l.target!)}>{body}</button>
            : <span key={l.key} className="sys-lg" data-strip={l.key}>{body}</span>;
        })}
      </div>
      <svg className="sys-strip-chart" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ height }} role="img"
        aria-label={`Last minute: ${lines.map((l) => `${l.label} ${l.value}`).join(", ")}`}>
        <line x1="0" x2="100" y1="100" y2="100" className="sys-grid" vectorEffect="non-scaling-stroke" />
        {lines.map((l) => linePaths(times, l.values, x, y).map((run, j) => (
          <polyline key={`${l.key}-${j}`} points={run.join(" ")} fill="none" style={{ stroke: l.color }} strokeWidth={1.5}
            vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        )))}
      </svg>
    </div>
  );
}

const C = { cpu: "var(--source-blue)", mem: "var(--source-purple)", disk: "var(--source-green)", net: "var(--source-orange)", sens: "var(--source-teal)", tx: "var(--source-pink)", gpu: "var(--source-yellow)" };

type Item = {
  key: string; title: string; value: string; sub?: string; color: string;
  series: Series[]; max: number | null; stats: [string, string][];
};

/** Network floor for the strip's scale, so an idle link stays a flat line instead of noise. 1 Mbps in bytes/s. */
const NET_FLOOR = 125_000;

/**
 * Server status in the style of Windows 11 Task Manager's Performance page (2026-12-21) under a live
 * strip (v1.10.0): the strip shows the last minute of every part in one small chart; wide widgets keep
 * the list of parts with the selected one large on the right. Narrow widgets show the strip and the
 * parts the strip does not already cover as plain text rows, without their own graphs.
 */
export function ServerStatus() {
  const { widget, width, height, fullscreen, setConfig } = useWidget();
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const { samples, error } = useSystemStats(el);
  const s = samples[samples.length - 1];
  if (!s) {
    return (
      <div ref={setEl} className="w-empty" data-sys-state={error ? "error" : "loading"}>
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
  const memPctOf = (x: SystemSample) => (x.mem.total ? (100 * x.mem.used) / x.mem.total : 0);
  const memPct = memPctOf(s);
  items.push({
    key: "mem", title: "Memory", value: `${fmtBytes(s.mem.used)} / ${fmtBytes(s.mem.total, 0)}`, sub: pct(memPct), color: C.mem, max: 100,
    series: [{ values: samples.map(memPctOf), color: C.mem }],
    stats: [["In use", fmtBytes(s.mem.used)], ["Available", fmtBytes(s.mem.available)], ["Cached", fmtBytes(s.mem.cached)],
      ...(s.mem.swapTotal > 0 ? [["Swap", `${fmtBytes(s.mem.swapUsed)} / ${fmtBytes(s.mem.swapTotal)}`] as [string, string]] : [])],
  });
  for (const g of s.gpu ?? []) {
    items.push({
      key: `gpu:${g.name}`, title: g.name, value: pct(g.busyPct), color: C.gpu, max: 100,
      series: [{ values: samples.map((x) => x.gpu?.find((y) => y.name === g.name)?.busyPct ?? 0), color: C.gpu }],
      stats: [["Utilization", pct(g.busyPct)]],
    });
  }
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

  // ---- the live strip ----
  const lines: StripLine[] = [
    { key: "cpu", label: "CPU", value: pct(s.cpu.pct), color: C.cpu, values: samples.map((x) => x.cpu.pct), target: "cpu" },
    { key: "mem", label: "Mem", value: pct(memPct), color: C.mem, values: samples.map(memPctOf), target: "mem" },
  ];
  if (s.disks.length) {
    // The busiest disk at each moment; the legend names the busiest one now when there are several.
    const now = s.disks.reduce((p, q) => (q.busyPct > p.busyPct ? q : p));
    lines.push({ key: "disk", label: "Disk", value: pct(now.busyPct), color: C.disk, target: `disk:${now.name}`,
      values: samples.map((x) => Math.max(0, ...x.disks.map((d) => d.busyPct))) });
  }
  const link = s.net[0];
  if (link) {
    const total = (x: SystemSample) => { const n = x.net.find((y) => y.name === link.name); return n ? n.rxBps + n.txBps : 0; };
    const raw = samples.map(total);
    const top = Math.max(NET_FLOOR, ...raw) * 1.1;
    lines.push({ key: "net", label: "Net", value: fmtBits(link.rxBps + link.txBps), color: C.net, target: `net:${link.name}`, values: raw.map((v) => (100 * v) / top) });
  }
  for (const g of s.gpu ?? []) {
    lines.push({ key: `gpu:${g.name}`, label: g.name, value: pct(g.busyPct), color: C.gpu, target: `gpu:${g.name}`,
      values: samples.map((x) => x.gpu?.find((y) => y.name === g.name)?.busyPct ?? 0) });
  }

  const wide = width >= 480 || fullscreen;
  const bodyH = (fullscreen ? height * 0.92 : height - 46) - 16;
  const pick = (key: string) => setConfig({ sel: key });

  if (!wide) {
    // Rows only for what the strip leaves out: other disks and links, and fans. CPU and memory are in the legend.
    const covered = new Set(["cpu", "mem", ...(s.disks.length === 1 ? [`disk:${s.disks[0].name}`] : []), ...(s.gpu ?? []).map((g) => `gpu:${g.name}`)]);
    const rows = items.filter((i) => !covered.has(i.key));
    const legendRows = Math.ceil(lines.length / 3);
    // Phone cards without a set height (0) grow with their content: a fixed strip and every row.
    const auto = height <= 46;
    const stripH = auto ? 72 : clampN(Math.round(bodyH * 0.4), 36, 120);
    const room = auto ? rows.length * 24 : bodyH - stripH - legendRows * 18 - 8;
    const showRows = rows.length > 0 && room >= 24;
    return (
      <div ref={setEl} className="sys sys-narrow">
        <LiveStrip times={times} lines={lines} height={showRows ? stripH : clampN(bodyH - legendRows * 18 - 6, 36, 400)} />
        {showRows && (
          <div className="sys-rows" aria-label="Server parts">
            {rows.slice(0, Math.max(1, Math.floor(room / 24))).map((it) => (
              <div key={it.key} className="sys-row" data-sys={it.key.split(":")[0]}>
                <span className="ellipsis">{it.title}</span>
                <span className="mono ellipsis sys-row-v">{it.value}{it.sub ? ` ${it.sub}` : ""}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  const selKey = (widget.config as { sel?: string }).sel;
  const sel = items.find((i) => i.key === selKey) ?? items[0];
  const stripH = clampN(Math.round(bodyH * 0.12), 32, 72);
  const legendH = 18;
  const restH = bodyH - stripH - legendH - 8;
  const rowH = clampN(Math.floor(restH / items.length), 44, 64);
  const statsH = Math.ceil(sel.stats.length / 2) * 34 + 8;
  return (
    <div ref={setEl} className="sys sys-wide">
      <LiveStrip times={times} lines={lines} height={stripH} onPick={pick} />
      <div className="sys-tm">
        <div className="sys-left scroll">
          <div className="sys-list2" role="listbox" aria-label="Server parts">
            {items.map((it) => (
              <button key={it.key} type="button" role="option" aria-selected={it.key === sel.key} className={cx("sys-item", it.key === sel.key && "on")}
                data-sys={it.key.split(":")[0]} style={{ height: rowH }} onClick={() => pick(it.key)}>
                <span className="sys-spark"><Graph times={times} series={it.series} max={it.max} height={rowH - 16} label={`${it.title}, last minute`} /></span>
                <span className="sys-item-text">
                  <span className="sys-title ellipsis">{it.title}</span>
                  <span className="sys-item-val mono ellipsis">{it.value}{it.sub ? <span className="caption"> {it.sub}</span> : null}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
        <section className="sys-detail" aria-label={sel.title} data-sys-detail={sel.key}>
          <div className="sys-head">
            <span className="sys-title2 ellipsis">{sel.title}</span>
            <span className="sys-value mono ellipsis">{sel.value}</span>
          </div>
          <Graph times={times} series={sel.series} max={sel.max} height={clampN(restH - statsH - 30, 60, 600)} label={`${sel.title}, last minute`} />
          <dl className="sys-stats">
            {sel.stats.map(([k, v]) => <div key={k}><dt className="caption ellipsis">{k}</dt><dd className="mono ellipsis" title={v}>{v}</dd></div>)}
          </dl>
          {error && <div className="caption" style={{ color: "var(--role-red)" }}>Updates paused: {error}</div>}
        </section>
      </div>
    </div>
  );
}
