import { useEffect, useRef, useState } from "react";
import type { SystemSample, SystemStats } from "@pd/shared";
import { useWidget } from "../canvas/context";
import { get } from "../lib/api";
import { clampN } from "../lib/util";
import { C, fmtBits, fmtBytes, fmtRate, fmtUptime, Graph, linePaths, pct, WINDOW_MS, type Item } from "./serverParts";
import { ServerDetail } from "./ServerDetail";

/**
 * Polls /api/system only while the widget is on screen and the tab is visible; scrolled away, on another
 * board tab or in a background tab, it stops (and so, a minute later, does the server's sampling).
 * With details open it goes on even if the page behind them is scrolled.
 */
function useSystemStats(el: HTMLElement | null, details: boolean) {
  const [samples, setSamples] = useState<SystemSample[]>([]);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);
  const pinned = useRef(details);
  useEffect(() => { pinned.current = details; }, [details]);
  useEffect(() => {
    if (!el) return;
    let alive = true;
    let onScreen = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let interval = 1000;
    const wanted = () => onScreen || pinned.current;
    const poll = async () => {
      timer = undefined;
      if (!alive || document.hidden || !wanted()) return; // resumed by the observers below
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
    const resume = () => { if (timer === undefined && !document.hidden && wanted()) void poll(); };
    const pause = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
    const io = new IntersectionObserver((es) => {
      onScreen = es.some((e) => e.isIntersecting);
      if (wanted()) resume(); else pause();
    });
    io.observe(el);
    const onVis = () => { if (document.hidden) pause(); else resume(); };
    document.addEventListener("visibilitychange", onVis);
    void poll();
    return () => { alive = false; pause(); io.disconnect(); document.removeEventListener("visibilitychange", onVis); };
  }, [el]);
  return { samples, error };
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
            ? <button key={l.key} type="button" className="sys-lg" data-strip={l.key} aria-haspopup="dialog" onClick={() => onPick(l.target!)}>{body}</button>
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

/** Network floor for the strip's scale, so an idle link stays a flat line instead of noise. 1 Mbps in bytes/s. */
const NET_FLOOR = 125_000;

/**
 * Server status. Wide widgets (v1.11.0) show every part at once like Windows Resource Monitor: one
 * cell per part with its own one-minute graph, current value and key numbers. Narrow widgets show the
 * live strip (v1.10.0), all parts in one small chart, plus plain text rows for what it leaves out.
 * A click on any part opens its details (v1.13.0), with an htop-like process list for CPU and memory.
 */
export function ServerStatus() {
  const { width, height, fullscreen } = useWidget();
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const { samples, error } = useSystemStats(el, open !== null);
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

  const shown = items.find((i) => i.key === open);
  if (open && !shown) setOpen(null); // the disk or link went away
  const detail = shown && <ServerDetail item={shown} samples={samples} error={error} onClose={() => setOpen(null)} />;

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

  if (!wide) {
    // Rows only for what the strip leaves out: other disks and links, and fans. CPU and memory are in the legend.
    const covered = new Set(["cpu", "mem", ...(s.disks.length === 1 ? [`disk:${s.disks[0].name}`] : []), ...(s.gpu ?? []).map((g) => `gpu:${g.name}`)]);
    const rows = items.filter((i) => !covered.has(i.key));
    const legendRows = Math.ceil(lines.length / 3);
    // Phone cards without a set height (0) grow with their content: a fixed strip and every row.
    const auto = height <= 46;
    const stripH = auto ? 72 : clampN(Math.round(bodyH * 0.4), 36, 120);
    const rowH = auto ? 36 : 24; // on a phone the rows are finger-sized
    const room = auto ? rows.length * rowH : bodyH - stripH - legendRows * 18 - 8;
    const showRows = rows.length > 0 && room >= rowH;
    return (
      <div ref={setEl} className="sys sys-narrow">
        <LiveStrip times={times} lines={lines} height={showRows ? stripH : clampN(bodyH - legendRows * 18 - 6, 36, 400)} onPick={setOpen} />
        {showRows && (
          <div className="sys-rows" aria-label="Server parts">
            {rows.slice(0, Math.max(1, Math.floor(room / rowH))).map((it) => (
              <button key={it.key} type="button" className="sys-row" data-sys={it.key.split(":")[0]} style={{ height: rowH }} aria-haspopup="dialog" onClick={() => setOpen(it.key)}>
                <span className="ellipsis">{it.title}</span>
                <span className="mono ellipsis sys-row-v">{it.value}{it.sub ? ` ${it.sub}` : ""}</span>
              </button>
            ))}
          </div>
        )}
        {detail}
      </div>
    );
  }

  // Resource Monitor style (v1.11.0): every part at once, each with its own graph and key numbers.
  // The column count gives the cells the widest graphs that still fit the widget's height.
  const GAP = 10, W = width - 24, H = bodyH;
  let cols = 1, best = -1;
  for (let c = 1; c <= items.length; c++) {
    const rows = Math.ceil(items.length / c);
    const cw = (W - (c - 1) * GAP) / c, ch = (H - (rows - 1) * GAP) / rows;
    if (c > 1 && cw < 220) break;
    const score = Math.min(cw, ch * 2.6);
    if (score > best) { best = score; cols = c; }
  }
  const rows = Math.ceil(items.length / cols);
  const cellH = Math.max(96, Math.floor((H - (rows - 1) * GAP) / rows));
  const statLines = cellH >= 170 ? 2 : cellH >= 120 ? 1 : 0;
  const graphH = cellH - 24 - 4 - statLines * 16 - (statLines ? 4 : 0);
  return (
    <div ref={setEl} className="sys sys-all scroll" data-cols={cols}>
      <div className="sys-cells" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: GAP }}>
        {items.map((it) => (
          <section key={it.key} className="sys-cell" data-sys={it.key.split(":")[0]} data-sys-cell={it.key} aria-label={it.title} style={{ height: cellH }}
            onClick={() => setOpen(it.key)}>
            <div className="sys-head">
              <i className="sys-swatch" style={{ background: it.color }} />
              {/* The whole cell takes the click; this is the same for the keyboard and screen readers. */}
              <button type="button" className="sys-title ellipsis" aria-haspopup="dialog">{it.title}</button>
              <span className="sys-cell-val mono ellipsis">{it.value}{it.sub ? <span className="caption"> {it.sub}</span> : null}</span>
            </div>
            <Graph times={times} series={it.series} max={it.max} height={graphH} label={`${it.title}, last minute`} />
            {statLines > 0 && (
              <dl className="sys-cell-stats" style={{ maxHeight: statLines * 16 }}>
                {it.stats.filter(([, v]) => v !== it.value).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="mono" data-tip={v}>{v}</dd></div>)}
              </dl>
            )}
          </section>
        ))}
      </div>
      {error && <div className="caption" style={{ color: "var(--role-red)" }}>Updates paused: {error}</div>}
      {detail}
    </div>
  );
}
