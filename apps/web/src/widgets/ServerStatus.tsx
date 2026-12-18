import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SystemSample, SystemStats, SystemVolume } from "@pd/shared";
import { useWidget } from "../canvas/context";
import { get } from "../lib/api";
import { clampN } from "../lib/util";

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

function Bar({ value, color, label }: { value: number; color: string; label: string }) {
  return (
    <div className="sys-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
      <div style={{ width: `${clampN(value, 0, 100)}%`, background: value >= 90 ? "var(--role-red)" : color }} />
    </div>
  );
}

function Tile({ title, sub, value, color, children, kind }: { title: string; sub?: string; value: ReactNode; color: string; children: ReactNode; kind: string }) {
  return (
    <section className="sys-tile" data-sys={kind} aria-label={title}>
      <div className="sys-head">
        <span className="sys-swatch" style={{ background: color }} aria-hidden />
        <span className="sys-title ellipsis">{title}</span>
        <span className="sys-value mono">{value}</span>
      </div>
      {sub && <div className="caption ellipsis sys-sub" title={sub}>{sub}</div>}
      {children}
    </section>
  );
}

function Volume({ v, color }: { v: SystemVolume; color: string }) {
  const used = v.total ? (100 * v.used) / (v.used + v.avail || v.total) : 0;
  return (
    <div className="sys-vol" data-mount={v.mount}>
      <div className="row" style={{ gap: 6 }}>
        <span className="mono ellipsis grow" title={`${v.mount} (${v.fs})`}>{v.mount}</span>
        <span className="caption mono">{fmtBytes(v.avail)} free of {fmtBytes(v.total)}</span>
      </div>
      <Bar value={used} color={color} label={`${v.mount} used`} />
    </div>
  );
}

const C = { cpu: "var(--source-blue)", mem: "var(--source-purple)", disk: "var(--source-green)", net: "var(--source-orange)", sens: "var(--source-teal)", tx: "var(--source-pink)" };

/** Server status: CPU, memory, disks, network and fans of the server the dashboard runs on. */
export function ServerStatus() {
  const { width, height, fullscreen } = useWidget();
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
  const tiles: { kind: string; extra: number; node: (gh: number) => ReactNode }[] = [];

  tiles.push({
    kind: "cpu", extra: s.cpu.perCore.length > 1 ? 1 : 0,
    node: (gh: number) => (
      <Tile kind="cpu" title="CPU" sub={s.cpu.model || undefined} value={pct(s.cpu.pct)} color={C.cpu}>
        <Graph times={times} series={[{ values: samples.map((x) => x.cpu.pct), color: C.cpu }]} max={100} height={gh} label="CPU usage, last 3 minutes" />
        {s.cpu.perCore.length > 1 && (
          <div className="sys-cores" title="Usage per logical processor">
            {s.cpu.perCore.map((v, i) => <div key={i} className="sys-core" style={{ background: `color-mix(in srgb, ${C.cpu} ${Math.round(12 + v * 0.88)}%, transparent)` }} title={`CPU ${i}: ${pct(v)}`} />)}
          </div>
        )}
        <div className="sys-facts caption">
          {s.cpu.mhz !== null && <span>{(s.cpu.mhz / 1000).toFixed(2)} GHz</span>}
          {s.cpu.tempC !== null && <span>{Math.round(s.cpu.tempC)} °C</span>}
          <span>{s.cpu.cores} cores, {s.cpu.threads} threads</span>
          <span>Load {s.host.load.map((l) => l.toFixed(2)).join(" ")}</span>
        </div>
      </Tile>
    ),
  });

  const memPct = s.mem.total ? (100 * s.mem.used) / s.mem.total : 0;
  tiles.push({
    kind: "mem", extra: 0,
    node: (gh: number) => (
      <Tile kind="mem" title="Memory" sub={`${fmtBytes(s.mem.used)} of ${fmtBytes(s.mem.total)} in use`} value={pct(memPct)} color={C.mem}>
        <Graph times={times} series={[{ values: samples.map((x) => (x.mem.total ? (100 * x.mem.used) / x.mem.total : 0)), color: C.mem }]} max={100} height={gh} label="Memory in use, last 3 minutes" />
        <div className="sys-facts caption">
          <span>Available {fmtBytes(s.mem.available)}</span>
          <span>Cached {fmtBytes(s.mem.cached)}</span>
          {s.mem.swapTotal > 0 && <span>Swap {fmtBytes(s.mem.swapUsed)} of {fmtBytes(s.mem.swapTotal)}</span>}
        </div>
      </Tile>
    ),
  });

  for (const d of s.disks) {
    const hist = samples.map((x) => x.disks.find((y) => y.name === d.name));
    tiles.push({
      kind: "disk", extra: d.volumes.length,
      node: (gh: number) => (
        <Tile kind="disk" title={`Disk ${d.name}`} sub={[d.model, d.size ? fmtBytes(d.size, 0) : ""].filter(Boolean).join(" · ") || undefined} value={pct(d.busyPct)} color={C.disk}>
          <Graph times={times} series={[{ values: hist.map((x) => x?.busyPct ?? 0), color: C.disk }]} max={100} height={gh} label={`Disk ${d.name} active time, last 3 minutes`} />
          <div className="sys-facts caption">
            <span>Active time {pct(d.busyPct)}</span>
            <span>Read {fmtRate(d.readBps)}</span>
            <span>Write {fmtRate(d.writeBps)}</span>
          </div>
          {d.volumes.map((v) => <Volume key={v.mount} v={v} color={C.disk} />)}
        </Tile>
      ),
    });
  }
  if (s.volumes.length) {
    tiles.push({
      kind: "volumes", extra: s.volumes.length,
      node: () => (
        <Tile kind="volumes" title="Volumes" value="" color={C.disk}>
          {s.volumes.map((v) => <Volume key={v.mount} v={v} color={C.disk} />)}
        </Tile>
      ),
    });
  }

  for (const n of s.net) {
    const hist = samples.map((x) => x.net.find((y) => y.name === n.name));
    tiles.push({
      kind: "net", extra: 0,
      node: (gh: number) => (
        <Tile kind="net" title={`Network ${n.name}`} sub={n.speedMbps ? `Link ${n.speedMbps >= 1000 ? `${n.speedMbps / 1000} Gbps` : `${n.speedMbps} Mbps`}` : undefined}
          value={<span className="sys-netval"><span style={{ color: C.net }}>↓</span>{fmtBits(n.rxBps)} <span style={{ color: C.tx }}>↑</span>{fmtBits(n.txBps)}</span>} color={C.net}>
          <Graph times={times} height={gh} max={null} label={`Network ${n.name} receive and send, last 3 minutes`}
            series={[{ values: hist.map((x) => x?.rxBps ?? 0), color: C.net }, { values: hist.map((x) => x?.txBps ?? 0), color: C.tx, fill: false }]} />
          <div className="sys-facts caption">
            <span><span style={{ color: C.net }}>Receive</span> {fmtBits(n.rxBps)}</span>
            <span><span style={{ color: C.tx }}>Send</span> {fmtBits(n.txBps)}</span>
            <span>Total ↓{fmtBytes(n.rxTotal)} ↑{fmtBytes(n.txTotal)}</span>
          </div>
        </Tile>
      ),
    });
  }

  const fanHist = (i: number) => samples.map((x) => x.fans[i]?.rpm ?? 0);
  const maxRpm = Math.max(0, ...s.fans.map((f) => f.rpm));
  tiles.push({
    kind: "fans", extra: Math.max(1, s.fans.length) + Math.min(s.temps.length, 8) / 2,
    node: (gh: number) => (
      <Tile kind="fans" title="Fans" sub={s.fans.length ? undefined : "No fan sensors found"} value={s.fans.length ? `${maxRpm} RPM` : "—"} color={C.sens}>
        {s.fans.length > 0 && (
          <Graph times={times} height={gh} max={null} label="Fan speeds, last 3 minutes"
            series={s.fans.map((_, i) => ({ values: fanHist(i), color: i === 0 ? C.sens : `color-mix(in srgb, ${C.sens} ${Math.max(35, 100 - i * 20)}%, var(--text-muted))`, fill: i === 0 }))} />
        )}
        {s.fans.length > 0 ? (
          <div className="sys-list">
            {s.fans.map((f, i) => (
              <div key={`${f.chip}-${f.label}-${i}`} className="row" data-fan={f.label}>
                <span className="ellipsis grow" title={f.chip}>{f.label}</span>
                <span className="mono">{f.rpm === 0 ? "Stopped" : `${f.rpm} RPM`}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="caption">The motherboard does not report fan speeds to Linux. Loading its sensor driver (for example with sensors-detect from lm-sensors) usually adds them.</div>
        )}
        {s.temps.length > 0 && (
          <div className="sys-list sys-temps">
            {s.temps.slice(0, 8).map((t, i) => (
              <div key={`${t.chip}-${t.label}-${i}`} className="row">
                <span className="ellipsis grow" title={t.chip}>{t.label}</span>
                <span className="mono" style={t.c >= 85 ? { color: "var(--role-red)" } : undefined}>{Math.round(t.c)} °C</span>
              </div>
            ))}
          </div>
        )}
      </Tile>
    ),
  });

  // Fit the tiles: as many columns as fit at about 280 px each, graphs share what height is left.
  const cols = clampN(Math.floor((width - 16) / 280), 1, Math.min(4, tiles.length));
  const rows = Math.ceil(tiles.length / cols);
  const headH = 22;
  const textPerTile = 74; // title, subtitle, one line of facts, gaps
  const extraMax = Math.max(...Array.from({ length: rows }, (_, r) => Math.max(...tiles.slice(r * cols, r * cols + cols).map((t) => t.extra)))) * 24;
  const avail = (fullscreen ? height * 0.92 : height - 46) - headH;
  const gh = clampN(Math.floor(avail / rows - textPerTile - extraMax), 36, 320);

  return (
    <div className="sys scroll" data-sys-cols={cols}>
      <div className="sys-host caption">
        <strong className="secondary">{s.host.hostname || "Server"}</strong>
        <span>Up {fmtUptime(s.host.uptimeS)}</span>
        <span>{s.host.procs} processes, {s.host.threads} threads</span>
        {s.host.kernel && <span className="ellipsis">Linux {s.host.kernel}</span>}
        {error && <span style={{ color: "var(--role-red)" }}>Updates paused: {error}</span>}
      </div>
      <div className="sys-grid-tiles" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {tiles.map((t, i) => <Render key={`${t.kind}-${i}`} f={t.node} gh={gh} />)}
      </div>
    </div>
  );
}

function Render({ f, gh }: { f: (gh: number) => ReactNode; gh: number }) {
  return <>{f(gh)}</>;
}
