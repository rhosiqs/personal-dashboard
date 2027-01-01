import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SystemProcesses } from "@pd/shared";
import { SystemMonitor } from "../src/system/monitor.js";
import { ProcessReader } from "../src/system/processes.js";
import { makeApp, tmpDir } from "./helpers.js";

/** A fake host: /proc, /sys and / laid out like Ubuntu with one NVMe disk, LVM, a SATA data disk and a fan. */
async function fakeHost() {
  const base = await tmpDir();
  const proc = path.join(base, "proc"), sys = path.join(base, "sys"), root = path.join(base, "root");
  const w = async (p: string, s: string) => { await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, s); };
  const link = async (target: string, p: string) => { await fs.mkdir(path.dirname(p), { recursive: true }); await fs.symlink(target, p); };

  await w(`${proc}/cpuinfo`, [0, 1, 2, 3].map((i) => `processor\t: ${i}\nmodel name\t: Test CPU 9000\nphysical id\t: 0\ncore id\t\t: ${i >> 1}\ncpu MHz\t\t: ${i % 2 ? 3000 : 1000}.000\n`).join("\n"));
  await w(`${proc}/meminfo`, "MemTotal:       16000000 kB\nMemFree:         2000000 kB\nMemAvailable:    6000000 kB\nBuffers:          100000 kB\nCached:          3000000 kB\nSReclaimable:     200000 kB\nSwapTotal:       2000000 kB\nSwapFree:        1500000 kB\n");
  await w(`${proc}/loadavg`, "0.50 0.40 0.30 2/345 9999\n");
  await w(`${proc}/uptime`, "93784.12 300000.00\n");
  await w(`${proc}/sys/kernel/osrelease`, "6.8.0-test\n");
  await fs.mkdir(`${proc}/1`, { recursive: true });
  await fs.mkdir(`${proc}/42`, { recursive: true });
  await w(`${proc}/1/mountinfo`, [
    "26 1 259:2 / / rw,relatime shared:1 - ext4 /dev/nvme0n1p2 rw",
    "27 26 253:0 / /mnt/data rw,relatime shared:2 - ext4 /dev/mapper/vg-data rw",
    "28 26 8:1 / /mnt/backup\\040disk rw - xfs /dev/sda1 rw",
    "29 26 0:25 / /run rw - tmpfs tmpfs rw",
    "30 26 259:2 /home/x /srv/bind rw - ext4 /dev/nvme0n1p2 rw",
    "31 26 7:0 / /snap/core/1 ro - squashfs /dev/loop0 ro",
  ].join("\n"));
  await w(`${root}/etc/hostname`, "rhosiqs-test\n");
  await fs.mkdir(`${root}/mnt/data`, { recursive: true });
  await fs.mkdir(`${root}/mnt/backup disk`, { recursive: true });

  // sysfs block devices: nvme0n1 (p2 root, p3 under LVM dm-0), sda (sda1), loop0 (skipped).
  for (const [dev, target, part] of [
    ["nvme0n1", "../../devices/pci0000:00/0000:00:1d.0/nvme/nvme0/nvme0n1", false],
    ["nvme0n1p2", "../../devices/pci0000:00/0000:00:1d.0/nvme/nvme0/nvme0n1/nvme0n1p2", true],
    ["nvme0n1p3", "../../devices/pci0000:00/0000:00:1d.0/nvme/nvme0/nvme0n1/nvme0n1p3", true],
    ["dm-0", "../../devices/virtual/block/dm-0", false],
    ["sda", "../../devices/pci0000:00/ata1/host0/target0:0:0/0:0:0:0/block/sda", false],
    ["sda1", "../../devices/pci0000:00/ata1/host0/target0:0:0/0:0:0:0/block/sda/sda1", true],
  ] as const) {
    await link(target, `${sys}/class/block/${dev}`);
    await fs.mkdir(path.join(sys, "class/block", target), { recursive: true });
    if (part) await w(path.join(sys, "class/block", target, "partition"), "2\n");
  }
  for (const d of ["nvme0n1", "sda", "dm-0", "loop0"]) await fs.mkdir(`${sys}/block/${d}`, { recursive: true });
  await w(`${sys}/block/nvme0n1/size`, "1953525168\n");
  await w(`${sys}/block/nvme0n1/device/model`, "Fast NVMe 1TB  \n");
  await w(`${sys}/block/sda/size`, "3907029168\n");
  await w(`${sys}/block/dm-0/size`, "100\n");
  await w(`${sys}/block/dm-0/dm/name`, "vg-data\n");
  await link("../../nvme0n1/nvme0n1p3", `${sys}/block/dm-0/slaves/nvme0n1p3`);
  await w(`${sys}/block/loop0/size`, "100\n");

  await w(`${sys}/class/net/enp3s0/operstate`, "up\n");
  await w(`${sys}/class/net/enp3s0/speed`, "1000\n");
  await w(`${sys}/class/net/wlp4s0/operstate`, "down\n");
  await w(`${sys}/class/net/tailscale0/operstate`, "unknown\n");
  await w(`${sys}/class/net/tailscale0/speed`, "-1\n");

  await w(`${sys}/class/hwmon/hwmon0/name`, "coretemp\n");
  await w(`${sys}/class/hwmon/hwmon0/temp1_input`, "52000\n");
  await w(`${sys}/class/hwmon/hwmon0/temp1_label`, "Package id 0\n");
  await w(`${sys}/class/hwmon/hwmon0/temp2_input`, "49000\n");
  await w(`${sys}/class/hwmon/hwmon0/temp2_label`, "Core 0\n");
  // A powered-down GPU: its sensor file exists but cannot be read (EINVAL); it must be left out, not shown as 0 °C.
  await w(`${sys}/class/hwmon/hwmon1/name`, "nouveau\n");
  await fs.mkdir(`${sys}/class/hwmon/hwmon1/temp1_input`, { recursive: true });
  await w(`${sys}/class/hwmon/hwmon2/name`, "nct6798\n");
  await w(`${sys}/class/hwmon/hwmon2/fan1_input`, "1234\n");
  await w(`${sys}/class/hwmon/hwmon2/fan2_input`, "0\n");
  await w(`${sys}/class/hwmon/hwmon2/fan2_label`, "Pump\n");

  const counters = async (k: number) => {
    // cpu: user nice system idle iowait irq softirq steal; per tick each CPU spends 100 jiffies, 25 busy.
    const line = (name: string, n: number) => `${name} ${25 * k * n} 0 0 ${75 * k * n} 0 0 0 0 0 0`;
    await w(`${proc}/stat`, [line("cpu", 4), line("cpu0", 1), line("cpu1", 1), line("cpu2", 1), line("cpu3", 1), "intr 1"].join("\n"));
    // 2 s ticks: read 4 MB, write 1 MB, busy 1000 ms per tick on nvme0n1.
    const ds = (name: string, rs: number, ws: number, busy: number) => `   259 0 ${name} 10 0 ${rs} 0 10 0 ${ws} 0 0 ${busy} 0 0 0 0 0 0 0`;
    await w(`${proc}/diskstats`, [ds("nvme0n1", 8192 * k, 2048 * k, 1000 * k), ds("nvme0n1p2", 1, 1, 1), ds("sda", 0, 0, 0), ds("loop0", 5, 5, 5)].join("\n"));
    const nd = (name: string, rx: number, tx: number) => `${name}: ${rx} 1 0 0 0 0 0 0 ${tx} 1 0 0 0 0 0 0`;
    await w(`${proc}/1/net/dev`, ["Inter-|   Receive", " face |bytes", nd("lo", 999 * k, 999 * k), nd("enp3s0", 2_000_000 * k, 500_000 * k), nd("tailscale0", 1000 * k, 1000 * k), nd("wlp4s0", 0, 0), nd("docker0", 5, 5), nd("veth12ab", 5, 5)].join("\n"));
  };
  return { proc, sys, root, counters };
}

describe("Server status: host statistics", () => {
  it("reads CPU, memory, disks with their volumes, network and sensors from /proc and /sys", async () => {
    const h = await fakeHost();
    const m = new SystemMonitor({ proc: h.proc, sys: h.sys, root: h.root }, 2000, 3);
    const t0 = Date.now();
    await h.counters(1);
    (m as unknown as { lastAsked: number }).lastAsked = t0;
    await m.tick(t0);
    await h.counters(2);
    await m.tick(t0 + 2000);
    const s = (m as unknown as { samples: import("@pd/shared").SystemSample[] }).samples;
    expect(s).toHaveLength(1);
    const x = s[0];

    expect(x.host).toMatchObject({ hostname: "rhosiqs-test", kernel: "6.8.0-test", uptimeS: 93784, load: [0.5, 0.4, 0.3], threads: 345, procs: 2 });
    expect(x.cpu).toMatchObject({ model: "Test CPU 9000", cores: 2, threads: 4, pct: 25, perCore: [25, 25, 25, 25], mhz: 2000, tempC: 52 });
    const GiB = 1024;
    expect(x.mem.total).toBe(16000000 * GiB);
    expect(x.mem.used).toBe(10000000 * GiB);
    expect(x.mem.swapUsed).toBe(500000 * GiB);

    expect(x.disks.map((d) => d.name)).toEqual(["nvme0n1", "sda"]); // dm-0 and loop0 are not physical disks
    const nvme = x.disks[0];
    expect(nvme).toMatchObject({ model: "Fast NVMe 1TB", size: 1953525168 * 512, readBps: 2 * 1024 * 1024, writeBps: 512 * 1024, busyPct: 50 });
    // Root (p2) and the LVM volume on p3 both belong to the NVMe disk; the sub-folder bind mount is not repeated.
    expect(nvme.volumes.map((v) => v.mount)).toEqual(["/", "/mnt/data"]);
    expect(x.disks[1].volumes.map((v) => v.mount)).toEqual(["/mnt/backup disk"]);
    expect(nvme.volumes[0].total).toBeGreaterThan(0);
    expect(x.volumes).toEqual([]);

    // Loopback, Docker bridges, veths and interfaces that are down are left out.
    expect(x.net.map((n) => n.name)).toEqual(["enp3s0", "tailscale0"]);
    expect(x.net[0]).toMatchObject({ rxBps: 1_000_000, txBps: 250_000, speedMbps: 1000 });
    expect(x.net[1].speedMbps).toBeNull();

    expect(x.fans).toEqual([{ chip: "nct6798", label: "Fan 1", rpm: 1234 }, { chip: "nct6798", label: "Pump", rpm: 0 }]);
    expect(x.temps.map((t) => t.label)).toEqual(["Package id 0", "Core 0"]);
    m.stop();
  });

  it("keeps a bounded history and stops sampling when nobody asks", async () => {
    const h = await fakeHost();
    const m = new SystemMonitor({ proc: h.proc, sys: h.sys, root: h.root }, 2000, 3, 60_000);
    const t0 = Date.now();
    (m as unknown as { lastAsked: number }).lastAsked = t0;
    for (let k = 1; k <= 6; k++) { await h.counters(k); await m.tick(t0 + k * 2000); }
    const samples = () => (m as unknown as { samples: unknown[] }).samples;
    expect(samples()).toHaveLength(3);
    await m.tick(t0 + 120_000); // idle for 2 minutes > 60 s
    expect(samples()).toHaveLength(0);
  });

  it("reads GPU load where sysfs has it, and re-reads slow parts (sensors, volumes) only every few seconds", async () => {
    const h = await fakeHost();
    const w = async (p: string, v: string) => { await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, v); };
    await w(`${h.sys}/class/drm/card0/device/gpu_busy_percent`, "37\n");
    await fs.mkdir(`${h.sys}/class/drm/card1/device`, { recursive: true }); // an Intel card: no busy file, left out
    const m = new SystemMonitor({ proc: h.proc, sys: h.sys, root: h.root }, 1000, 10);
    const t0 = Date.now();
    (m as unknown as { lastAsked: number }).lastAsked = t0;
    await h.counters(1); await m.tick(t0);
    await h.counters(2); await m.tick(t0 + 1000);
    await w(`${h.sys}/class/drm/card0/device/gpu_busy_percent`, "80\n");
    await w(`${h.sys}/class/hwmon/hwmon2/fan1_input`, "2000\n");
    await h.counters(3); await m.tick(t0 + 2000);
    const s = (m as unknown as { samples: import("@pd/shared").SystemSample[] }).samples;
    expect(s.map((x) => x.gpu)).toEqual([[{ name: "GPU", busyPct: 37 }], [{ name: "GPU", busyPct: 80 }]]);
    expect(s[1].fans[0].rpm).toBe(1234); // cached: under 5 s since the last slow read
    expect(s[1].cpu.pct).toBe(25);
    await h.counters(4); await m.tick(t0 + 7000);
    expect(s[2].fans[0].rpm).toBe(2000);
    m.stop();
  });

  it("leaves gpu out when no GPU publishes its load", async () => {
    const h = await fakeHost();
    const m = new SystemMonitor({ proc: h.proc, sys: h.sys, root: h.root }, 1000, 10);
    const t0 = Date.now();
    (m as unknown as { lastAsked: number }).lastAsked = t0;
    await h.counters(1); await m.tick(t0);
    await h.counters(2); await m.tick(t0 + 1000);
    expect((m as unknown as { samples: import("@pd/shared").SystemSample[] }).samples[0].gpu).toBeUndefined();
    m.stop();
  });

  it("GET /api/system answers with samples newer than ?since and does not log each poll", async () => {
    const h = await fakeHost();
    await h.counters(1);
    const { app, system, logs } = await makeApp({ hostPaths: { proc: h.proc, sys: h.sys, root: h.root } });
    const first = await app.inject({ url: "/api/system" });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ intervalMs: 1000, samples: [] }); // baseline only
    await h.counters(2);
    await system.tick(Date.now() + 2000);
    const j = (await app.inject({ url: "/api/system?since=0" })).json();
    expect(j.samples).toHaveLength(1);
    expect(j.samples[0].cpu.pct).toBe(25);
    const later = (await app.inject({ url: `/api/system?since=${j.samples[0].t}` })).json();
    expect(later.samples).toHaveLength(0);
    expect(logs.some((l) => l.includes("/api/system"))).toBe(false);
    await app.close();
  });
});

describe("Server status: process list", () => {
  /** /proc/<pid>/stat with the fields the reader uses; the folder belongs to whoever runs the test. */
  async function proc(h: { proc: string }, pid: number, name: string, o: { ticks: number; pages?: number; start?: number; flags?: number }) {
    await fs.mkdir(`${h.proc}/${pid}`, { recursive: true });
    const f = ["S", 1, pid, pid, 0, -1, o.flags ?? 0x400000, 0, 0, 0, 0, o.ticks - 1, 1, 0, 0, 20, 0, 3, 0, o.start ?? 100, 99999999, o.pages ?? 0, 0];
    await fs.writeFile(`${h.proc}/${pid}/stat`, `${pid} (${name}) ${f.join(" ")}\n`);
  }
  async function host() {
    const h = await fakeHost();
    const uid = (await fs.stat(h.proc)).uid;
    await fs.writeFile(`${h.root}/etc/passwd`, `daemon:x:60001:1::/:/bin/sh\nsomeone:x:${uid}:${uid}::/home/someone:/bin/bash\n`);
    await proc(h, 2, "kthreadd", { ticks: 5, flags: 0x208040 });
    await proc(h, 3, "kswapd0", { ticks: 100, flags: 0x20a840 });
    await proc(h, 500, "node", { ticks: 1000, pages: 2560 });
    await proc(h, 501, "tmux: server (1)", { ticks: 50, pages: 10 });
    // What must never leave the server.
    await fs.writeFile(`${h.proc}/500/cmdline`, "node\0--token=SECRET\0");
    return h;
  }
  const byPid = (l: SystemProcesses, pid: number) => l.rows.find((r) => r.pid === pid);

  it("gives CPU % of one core between two readings, memory, CPU time, user and short name", async () => {
    const h = await host();
    const r = new ProcessReader(h, 2000);
    const a = r.get(0);
    // Folders without a stat file (1 and 42 in the fake host) count as just ended. Kernel threads at rest are only counted.
    expect(a).toMatchObject({ ready: false, total: 4, kernelIdle: 2 });
    expect(a.rows.map((x) => [x.pid, x.cpu])).toEqual([[500, null], [501, null]]);

    await proc(h, 500, "node", { ticks: 1300, pages: 2560 }); // 300 ticks = 3 s of CPU in 2 s
    await proc(h, 3, "kswapd0", { ticks: 120, flags: 0x20a840 });
    await proc(h, 501, "reused", { ticks: 10, start: 9000 }); // the pid now belongs to another process
    await proc(h, 777, "fresh", { ticks: 40, start: 9001 });
    const b = r.get(2000);
    expect(b).toMatchObject({ ready: true, total: 5, kernelIdle: 1 });
    const page = byPid(b, 500)!.mem / 2560;
    expect([4096, 16384, 65536]).toContain(page);
    expect(byPid(b, 500)).toEqual({ pid: 500, user: "someone", name: "node", cpu: 150, mem: 2560 * page, time: 13 });
    expect(byPid(b, 3)).toMatchObject({ name: "kswapd0", cpu: 10, mem: 0, kernel: true });
    expect(byPid(b, 501)).toMatchObject({ name: "reused", cpu: 5 });
    expect(byPid(b, 777)).toMatchObject({ cpu: 20 });
    expect(a.rows.find((x) => x.pid === 501)?.name).toBe("tmux: server (1)");
    r.stop();
  });

  it("shares a reading between requests close together and forgets it when nobody asks", async () => {
    const h = await host();
    const r = new ProcessReader(h, 2000, 30);
    const a = r.get(0);
    expect(r.get(400)).toBe(a);
    const b = r.get(1000); // the first reading has no CPU figures, so the second may follow early
    expect(b.ready).toBe(true);
    expect(r.get(2000)).toBe(b);
    expect(r.get(2600)).not.toBe(b);
    await new Promise((done) => setTimeout(done, 80));
    expect(r.get(5000).ready).toBe(false);
    r.stop();
  });

  it("GET /api/system/processes: needs the login, stays out of the log and never sends command lines", async () => {
    const h = await host();
    const { app, logs } = await makeApp({ hostPaths: h, loginPassword: "correct horse" });
    expect((await app.inject({ url: "/api/system/processes" })).statusCode).toBe(401);
    const login = await app.inject({ method: "POST", url: "/api/login", payload: { password: "correct horse" } });
    const cookie = String(login.headers["set-cookie"]).split(";")[0];
    logs.length = 0;
    const res = await app.inject({ url: "/api/system/processes", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json().rows.map((x: { name: string }) => x.name)).toContain("node");
    expect(res.body).not.toContain("SECRET");
    expect(logs).toEqual([]);
    await app.close();
  });
});
