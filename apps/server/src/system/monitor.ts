import fs from "node:fs/promises";
import path from "node:path";
import type { SystemSample, SystemStats, SystemVolume } from "@pd/shared";

/**
 * Host statistics for the Server status widget, read from procfs and sysfs.
 *
 * In Docker the host's /proc, /sys and / are bind-mounted read-only (docker-compose.yml) and
 * HOST_PROC, HOST_SYS and HOST_ROOT point at them. Without them the container's own view is used,
 * which still shows host CPU, memory and disk I/O, but not the host's network interfaces or volumes.
 */
export type HostPaths = { proc: string; sys: string; root: string };

export function hostPathsFromEnv(env = process.env): HostPaths {
  return { proc: env.HOST_PROC || "/proc", sys: env.HOST_SYS || "/sys", root: env.HOST_ROOT || "/" };
}

const read = (p: string) => fs.readFile(p, "utf8").catch(() => "");
const ls = (p: string) => fs.readdir(p).catch(() => [] as string[]);
const num = (s: string) => { const t = s.trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : null; };

type Counters = {
  t: number;
  /** GPU busy % per readable card (amdgpu's gpu_busy_percent). */
  gpu: { name: string; busyPct: number }[];
  cpu: number[][]; // [total, idle] per line; index 0 = all CPUs
  disk: Map<string, { r: number; w: number; busy: number }>;
  net: Map<string, { rx: number; tx: number }>;
};

/** File systems that are real storage; everything else (proc, tmpfs, overlay, squashfs…) is skipped. */
const REAL_FS = new Set(["ext2", "ext3", "ext4", "xfs", "btrfs", "zfs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk", "f2fs", "jfs", "reiserfs", "bcachefs"]);
const SKIP_MOUNT = /^\/(snap|var\/lib\/docker|var\/lib\/containers|run|proc|sys|dev)(\/|$)/;
const SKIP_DISK = /^(loop|ram|zram|sr|fd)\d*/;
const SKIP_NET = /^(lo|docker\d*|veth|br-|virbr|vnet|cni|flannel|kube)/;

/** Parts of a sample that change slowly or cost more to read; refreshed every SLOW_MS, reused in between. */
type Slow = Pick<SystemSample, "host" | "fans" | "temps" | "volumes"> & {
  mhz: number | null; tempC: number | null;
  volumesByDisk: Map<string, SystemVolume[]>;
  diskInfo: Map<string, { model: string; size: number }>;
  diskNames: string[];
  netInfo: Map<string, { up: boolean; speedMbps: number | null }>;
};
const SLOW_MS = 5000;

export class SystemMonitor {
  private prev: Counters | null = null;
  private slow: { t: number; v: Slow } | null = null;
  private gpuCards: string[] | null = null;
  private samples: SystemSample[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastAsked = 0;
  private busy = false;
  private staticInfo: { model: string; cores: number; threads: number; kernel: string; hostname: string } | null = null;

  constructor(
    private paths: HostPaths,
    readonly intervalMs = 1000,
    /** Samples kept: a little over the one-minute window the widget draws. */
    private keep = 65,
    /** Stop sampling (and drop the history) this long after the last request; the next request restarts it. */
    private idleMs = 60_000,
  ) {}

  /** Samples newer than `since` (ms). Starts sampling on first use. */
  async get(since = 0): Promise<SystemStats> {
    this.lastAsked = Date.now();
    if (!this.timer) {
      this.timer = setInterval(() => { void this.tick(); }, this.intervalMs);
      this.timer.unref?.();
      await this.tick(); // baseline counters; rates follow from the next tick
    }
    return { intervalMs: this.intervalMs, samples: this.samples.filter((s) => s.t > since) };
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Read once and append a sample (when a previous reading exists). Exposed for tests. */
  async tick(now = Date.now()) {
    if (this.busy) return;
    if (now - this.lastAsked > this.idleMs) { this.stop(); this.prev = null; this.samples = []; this.slow = null; return; }
    this.busy = true;
    try {
      const cur = await this.counters(now);
      if (this.prev && cur.t > this.prev.t) {
        const s = await this.sample(this.prev, cur);
        this.samples.push(s);
        if (this.samples.length > this.keep) this.samples.splice(0, this.samples.length - this.keep);
      }
      this.prev = cur;
    } finally {
      this.busy = false;
    }
  }

  private async counters(t: number): Promise<Counters> {
    const { proc } = this.paths;
    const cpu = (await read(`${proc}/stat`)).split("\n").filter((l) => /^cpu\d*\s/.test(l)).map((l) => {
      const v = l.trim().split(/\s+/).slice(1, 9).map(Number); // user nice system idle iowait irq softirq steal
      const idle = v[3] + (v[4] || 0);
      return [v.reduce((a, b) => a + (b || 0), 0), idle];
    });
    const disk = new Map<string, { r: number; w: number; busy: number }>();
    for (const l of (await read(`${proc}/diskstats`)).split("\n")) {
      const f = l.trim().split(/\s+/);
      if (f.length < 14) continue;
      disk.set(f[2], { r: Number(f[5]) * 512, w: Number(f[9]) * 512, busy: Number(f[12]) });
    }
    const net = new Map<string, { rx: number; tx: number }>();
    for (const l of (await this.netDev()).split("\n")) {
      const m = /^\s*([^:\s]+):\s*(.*)$/.exec(l);
      if (!m) continue;
      const f = m[2].trim().split(/\s+/).map(Number);
      net.set(m[1], { rx: f[0], tx: f[8] });
    }
    return { t, cpu, disk, net, gpu: await this.gpu() };
  }

  /**
   * GPU load, only where the kernel exposes it as a plain sysfs file (amdgpu's gpu_busy_percent).
   * Intel i915/xe and NVIDIA publish no utilisation file without extra privileges, so they are left out.
   */
  private async gpu() {
    const drm = `${this.paths.sys}/class/drm`;
    if (!this.gpuCards) {
      const cards = (await ls(drm)).filter((c) => /^card\d+$/.test(c)).sort(natural);
      this.gpuCards = [];
      for (const c of cards) if (num(await read(`${drm}/${c}/device/gpu_busy_percent`)) !== null) this.gpuCards.push(c);
    }
    const out: Counters["gpu"] = [];
    for (const c of this.gpuCards) {
      const v = num(await read(`${drm}/${c}/device/gpu_busy_percent`));
      if (v !== null) out.push({ name: this.gpuCards.length > 1 ? `GPU ${c.slice(4)}` : "GPU", busyPct: round1(clamp(v, 0, 100)) });
    }
    return out;
  }

  /** The host's network namespace is PID 1's; fall back to our own. */
  private async netDev() {
    return (await read(`${this.paths.proc}/1/net/dev`)) || read(`${this.paths.proc}/net/dev`);
  }

  private async info() {
    if (this.staticInfo) return this.staticInfo;
    const { proc, root } = this.paths;
    const cpuinfo = await read(`${proc}/cpuinfo`);
    const model = /^(?:model name|Model|Hardware)\s*:\s*(.+)$/m.exec(cpuinfo)?.[1].trim() ?? "";
    const blocks = cpuinfo.split(/\n\s*\n/).filter((b) => /^processor\s*:/m.test(b));
    const coreIds = new Set(blocks.map((b, i) => `${/^physical id\s*:\s*(\d+)/m.exec(b)?.[1] ?? 0}:${/^core id\s*:\s*(\d+)/m.exec(b)?.[1] ?? `t${i}`}`));
    const threads = blocks.length;
    const hostname = (await read(path.join(root, "etc/hostname"))).trim() || (await read(`${proc}/sys/kernel/hostname`)).trim();
    const kernel = (await read(`${proc}/sys/kernel/osrelease`)).trim();
    this.staticInfo = { model, cores: Math.min(coreIds.size || threads, threads) || threads, threads, kernel, hostname };
    return this.staticInfo;
  }

  private async sample(a: Counters, b: Counters): Promise<SystemSample> {
    const { proc } = this.paths;
    const dt = (b.t - a.t) / 1000;
    const pct = (i: number) => {
      const x = a.cpu[i], y = b.cpu[i];
      if (!x || !y) return 0;
      const tot = y[0] - x[0], idle = y[1] - x[1];
      return tot > 0 ? round1(clamp(100 * (1 - idle / tot), 0, 100)) : 0;
    };
    const info = await this.info();
    const slow = await this.slowParts(b);

    const mi = Object.fromEntries((await read(`${proc}/meminfo`)).split("\n").map((l) => {
      const m = /^(\w+(?:\(\w+\))?):\s+(\d+)/.exec(l);
      return m ? [m[1], Number(m[2]) * 1024] : ["", 0];
    })) as Record<string, number>;
    const total = mi.MemTotal ?? 0;
    const available = mi.MemAvailable ?? (mi.MemFree ?? 0) + (mi.Cached ?? 0) + (mi.Buffers ?? 0);

    const disks: SystemSample["disks"] = slow.diskNames.filter((n) => b.disk.has(n)).map((name) => {
      const y = b.disk.get(name)!, x = a.disk.get(name);
      return {
        name, ...(slow.diskInfo.get(name) ?? { model: "", size: 0 }),
        readBps: x ? Math.max(0, Math.round((y.r - x.r) / dt)) : 0,
        writeBps: x ? Math.max(0, Math.round((y.w - x.w) / dt)) : 0,
        busyPct: x ? round1(clamp((y.busy - x.busy) / (dt * 10), 0, 100)) : 0,
        volumes: slow.volumesByDisk.get(name) ?? [],
      };
    });

    const net: SystemSample["net"] = [];
    for (const [name, y] of b.net) {
      const ni = slow.netInfo.get(name);
      if (!ni?.up) continue;
      const x = a.net.get(name);
      net.push({
        name,
        rxBps: x ? Math.max(0, Math.round((y.rx - x.rx) / dt)) : 0,
        txBps: x ? Math.max(0, Math.round((y.tx - x.tx) / dt)) : 0,
        rxTotal: y.rx, txTotal: y.tx, speedMbps: ni.speedMbps,
      });
    }
    // Busiest-by-total first so the main link leads.
    net.sort((p, q) => q.rxTotal + q.txTotal - (p.rxTotal + p.txTotal));

    return {
      t: b.t,
      host: slow.host,
      cpu: {
        model: info.model, cores: info.cores, threads: info.threads || Math.max(0, b.cpu.length - 1),
        pct: pct(0), perCore: b.cpu.slice(1).map((_, i) => pct(i + 1)),
        mhz: slow.mhz, tempC: slow.tempC,
      },
      mem: {
        total, available, used: Math.max(0, total - available), cached: (mi.Cached ?? 0) + (mi.SReclaimable ?? 0) + (mi.Buffers ?? 0),
        swapTotal: mi.SwapTotal ?? 0, swapUsed: Math.max(0, (mi.SwapTotal ?? 0) - (mi.SwapFree ?? 0)),
      },
      disks, volumes: slow.volumes, net,
      ...(b.gpu.length ? { gpu: b.gpu } : {}),
      fans: slow.fans,
      temps: slow.temps,
    };
  }

  /** Clock speed, sensors, uptime, volumes, disk models and link states: read at most every SLOW_MS. */
  private async slowParts(b: Counters): Promise<Slow> {
    if (this.slow && b.t - this.slow.t < SLOW_MS && b.t >= this.slow.t) return this.slow.v;
    const { proc, sys } = this.paths;
    const cpuinfo = await read(`${proc}/cpuinfo`);
    const mhzs = [...cpuinfo.matchAll(/^cpu MHz\s*:\s*([\d.]+)/gm)].map((m) => Number(m[1]));
    const sensors = await this.sensors();
    const load = (await read(`${proc}/loadavg`)).trim().split(/\s+/);
    const [running, threadsTotal] = (load[3] ?? "0/0").split("/").map(Number);
    const uptimeS = Math.round(num((await read(`${proc}/uptime`)).split(/\s+/)[0] ?? "") ?? 0);
    const procs = (await ls(proc)).filter((d) => /^\d+$/.test(d)).length;
    const info = await this.info();

    const netInfo = new Map<string, { up: boolean; speedMbps: number | null }>();
    for (const name of b.net.keys()) {
      if (SKIP_NET.test(name)) { netInfo.set(name, { up: false, speedMbps: null }); continue; }
      const base = `${sys}/class/net/${name}`;
      const speed = num(await read(`${base}/speed`));
      netInfo.set(name, { up: (await read(`${base}/operstate`)).trim() !== "down", speedMbps: speed && speed > 0 ? speed : null });
    }

    const v: Slow = {
      host: {
        hostname: info.hostname, kernel: info.kernel, uptimeS,
        load: [Number(load[0]) || 0, Number(load[1]) || 0, Number(load[2]) || 0],
        procs, threads: Number.isFinite(threadsTotal) ? threadsTotal : running || 0,
      },
      mhz: mhzs.length ? Math.round(mhzs.reduce((x, y) => x + y, 0) / mhzs.length) : await this.cpufreq(),
      tempC: sensors.cpuTemp, fans: sensors.fans, temps: sensors.temps,
      netInfo,
      ...(await this.volumes(b)),
    };
    this.slow = { t: b.t, v };
    return v;
  }

  private async cpufreq() {
    const v = await read(`${this.paths.sys}/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq`);
    const n = num(v);
    return n ? Math.round(n / 1000) : null;
  }

  /** The whole disk a block device (partition, LVM/RAID volume) lives on, via sysfs. */
  private async diskOf(dev: string, depth = 0): Promise<string | null> {
    if (depth > 4) return null;
    const sys = this.paths.sys;
    let link = "";
    try { link = await fs.readlink(`${sys}/class/block/${dev}`); } catch { return null; }
    // A partition's sysfs folder sits inside its disk's: …/nvme0n1/nvme0n1p2, …/block/sda/sda1.
    const parts = link.split("/").filter(Boolean);
    const isPart = (await read(`${sys}/class/block/${dev}/partition`)).trim() !== "";
    const disk = isPart ? parts[parts.length - 2] : parts[parts.length - 1];
    if (!disk) return null;
    if (/^(dm-|md)/.test(disk)) {
      const slaves = await ls(`${sys}/block/${disk}/slaves`);
      if (slaves.length) return this.diskOf(slaves[0], depth + 1);
    }
    return disk;
  }

  /** Mounted volumes grouped by whole disk, and which whole disks to show with their model and size. */
  private async volumes(b: Counters) {
    const { proc, sys, root } = this.paths;
    // Mounts of the host (PID 1) when we can see them, else our own.
    const mountinfo = (await read(`${proc}/1/mountinfo`)) || (await read(`${proc}/self/mountinfo`));
    const seen = new Map<string, { mount: string; fs: string; dev: string }>();
    for (const l of mountinfo.split("\n")) {
      // id parent maj:min root mountpoint opts [optional...] - fstype source superopts
      const [left, right] = l.split(" - ");
      if (!right) continue;
      const lf = left.split(" "), rf = right.split(" ");
      const mount = unescapeMount(lf[4] ?? ""), fstype = rf[0], source = rf[1] ?? "";
      // Bind mounts of a sub-folder (root other than "/") repeat a volume; btrfs subvolumes are the exception.
      if (!REAL_FS.has(fstype) || SKIP_MOUNT.test(mount) || (lf[3] !== "/" && fstype !== "btrfs")) continue;
      const key = fstype === "zfs" ? source : lf[2] === "0:0" || lf[2].startsWith("0:") ? source : lf[2];
      const have = seen.get(key);
      if (!have || mount.length < have.mount.length) seen.set(key, { mount, fs: fstype, dev: source.replace(/^\/dev\//, "") });
    }

    const volumesByDisk = new Map<string, SystemVolume[]>();
    const loose: SystemVolume[] = [];
    for (const v of [...seen.values()].sort((p, q) => p.mount.localeCompare(q.mount))) {
      let st;
      try { st = await fs.statfs(path.join(root, v.mount)); } catch { continue; }
      const totalB = st.blocks * st.bsize;
      if (!totalB) continue;
      const vol: SystemVolume = { mount: v.mount, fs: v.fs, total: totalB, avail: st.bavail * st.bsize, used: (st.blocks - st.bfree) * st.bsize };
      const devName = v.dev.startsWith("mapper/") ? await this.dmName(v.dev.slice(7)) : v.dev;
      const disk = devName ? await this.diskOf(devName) : null;
      if (disk) volumesByDisk.set(disk, [...(volumesByDisk.get(disk) ?? []), vol]); else loose.push(vol);
    }

    // Whole disks: listed in /sys/block (diskstats also lists partitions).
    const sysBlock = await ls(`${sys}/block`);
    const names = (sysBlock.length ? sysBlock : [...b.disk.keys()].filter((n) => /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+|md\d+)$/.test(n)))
      .filter((n) => !SKIP_DISK.test(n) && !/^dm-/.test(n) && b.disk.has(n));
    const diskNames: string[] = [];
    const diskInfo = new Map<string, { model: string; size: number }>();
    for (const name of names.sort()) {
      const model = (await read(`${sys}/block/${name}/device/model`)).trim();
      const size = (num(await read(`${sys}/block/${name}/size`)) ?? 0) * 512;
      if (sysBlock.length && !size) continue; // empty card reader and the like
      if (!volumesByDisk.has(name) && size > 0 && size < 2 ** 30) continue; // small unmounted helper disks (VM config drives, firmware)
      diskNames.push(name);
      diskInfo.set(name, { model, size });
    }
    for (const [d, v] of volumesByDisk) if (!diskNames.includes(d)) loose.push(...v);
    return { volumesByDisk, diskInfo, diskNames, volumes: loose };
  }

  /** /dev/mapper/<name> → dm-N. */
  private async dmName(mapper: string) {
    for (const d of await ls(`${this.paths.sys}/block`)) {
      if (!d.startsWith("dm-")) continue;
      if ((await read(`${this.paths.sys}/block/${d}/dm/name`)).trim() === mapper) return d;
    }
    return null;
  }

  private async sensors() {
    const base = `${this.paths.sys}/class/hwmon`;
    const fans: SystemSample["fans"] = [];
    const temps: SystemSample["temps"] = [];
    let cpuTemp: number | null = null;
    let cpuPkg = false;
    for (const h of (await ls(base)).sort(natural)) {
      const dir = `${base}/${h}`;
      const chip = (await read(`${dir}/name`)).trim() || h;
      const files = await ls(dir);
      for (const f of files.filter((x) => /^fan\d+_input$/.test(x)).sort(natural)) {
        const rpm = num(await read(`${dir}/${f}`));
        if (rpm === null) continue;
        const n = f.slice(0, -6);
        fans.push({ chip, label: (await read(`${dir}/${n}_label`)).trim() || `Fan ${n.slice(3)}`, rpm: Math.round(rpm) });
      }
      for (const f of files.filter((x) => /^temp\d+_input$/.test(x)).sort(natural)) {
        const v = num(await read(`${dir}/${f}`));
        if (v === null || v <= -40000 || v >= 150000) continue;
        const n = f.slice(0, -6);
        const label = (await read(`${dir}/${n}_label`)).trim() || chip;
        const c = round1(v / 1000);
        temps.push({ chip, label, c });
        const isCpu = /^(coretemp|k10temp|zenpower|cpu_thermal|cpu-thermal)$/.test(chip);
        // The package/Tctl reading wins; otherwise the first CPU sensor.
        if (isCpu && (cpuTemp === null || /package|tctl|tdie/i.test(label)) && !cpuPkg) { cpuTemp = c; cpuPkg = /package|tctl|tdie/i.test(label); }
      }
    }
    return { fans, temps: temps.slice(0, 24), cpuTemp };
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
const natural = (p: string, q: string) => p.localeCompare(q, "en", { numeric: true });
/** mountinfo escapes space, tab, newline and backslash as octal. */
const unescapeMount = (s: string) => s.replace(/\\([0-7]{3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8)));
