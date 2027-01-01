import { clampN } from "../lib/util";

/** What the Server status widget and its details share: formats, colours and the graph. */

/** History window drawn in every graph: the last minute, sampled about once a second. */
export const WINDOW_MS = 60_000;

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
export const pct = (v: number) => `${Math.round(v)}%`;

// ---- graph ----
export type Series = { values: number[]; color: string; fill?: boolean };
/** A gap longer than this between two samples (the widget was off screen) breaks the line. */
const GAP_MS = 3500;

/** SVG path data for one series in a 100 x 100 box, split into runs where samples are missing. */
export function linePaths(times: number[], values: number[], x: (t: number) => number, y: (v: number) => number) {
  const runs: string[][] = [];
  for (let i = 0; i < times.length; i++) {
    if (i === 0 || times[i] - times[i - 1] > GAP_MS) runs.push([]);
    runs[runs.length - 1].push(`${x(times[i]).toFixed(2)},${y(values[i]).toFixed(2)}`);
  }
  return runs.filter((r) => r.length > 1);
}

/** A Task Manager-style area graph over the last WINDOW_MS. `max` null = scale to the data. */
export function Graph({ times, series, max, height, label }: { times: number[]; series: Series[]; max: number | null; height: number; label: string }) {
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

export const C = { cpu: "var(--source-blue)", mem: "var(--source-purple)", disk: "var(--source-green)", net: "var(--source-orange)", sens: "var(--source-teal)", tx: "var(--source-pink)", gpu: "var(--source-yellow)" };

/** One part of the server: a cell of the widget, and what its details start from. */
export type Item = {
  key: string; title: string; value: string; sub?: string; color: string;
  series: Series[]; max: number | null; stats: [string, string][];
};
