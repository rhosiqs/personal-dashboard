import fs from "node:fs";
import type { SystemProcess, SystemProcesses } from "@pd/shared";
import type { HostPaths } from "./monitor.js";

/** Jiffies per second in /proc/<pid>/stat: USER_HZ, 100 on every Linux architecture Node runs on. */
const HZ = 100;
/** The kernel's own threads (kworker, kswapd…): PF_KTHREAD in the flags field. */
const PF_KTHREAD = 0x0020_0000;

type Reading = { t: number; ticks: Map<number, { start: number; ticks: number }>; list: SystemProcesses };

/**
 * The process list behind the CPU and Memory details of Server status, like htop's but read-only.
 *
 * Nothing runs in the background: each request reads /proc/<pid>/stat once (requests close together share a
 * reading) and CPU % is the difference to the reading before. Without requests the last reading is dropped.
 * Only the short process name leaves this file; command lines are never read, they can hold passwords.
 */
export class ProcessReader {
  private last: Reading | null = null;
  private users: Map<number, string> | null = null;
  private pageSize = 0;
  private drop: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private paths: HostPaths,
    readonly intervalMs = 2000,
    /** Forget the last reading this long after the last request. */
    private idleMs = 10_000,
  ) {}

  /** `now` is a monotonic clock in ms. */
  get(now = performance.now()): SystemProcesses {
    clearTimeout(this.drop);
    this.drop = setTimeout(() => this.stop(), this.idleMs);
    this.drop.unref?.();
    // Two open dashboards share a reading. The first one has no CPU figures yet, so it is replaced sooner.
    if (!this.last || now - this.last.t >= (this.last.list.ready ? this.intervalMs * 0.75 : 500)) this.last = this.read(now, this.last);
    return this.last.list;
  }

  stop() {
    clearTimeout(this.drop);
    this.last = null;
    this.users = null;
  }

  private read(t: number, prev: Reading | null): Reading {
    const { proc } = this.paths;
    this.users ??= readUsers(this.paths.root);
    this.pageSize ||= readPageSize();
    const ticks: Reading["ticks"] = new Map();
    const rows: SystemProcess[] = [];
    let total = 0, kernelIdle = 0;
    // Synchronous on purpose: procfs answers from memory, and about 500 processes take 5 ms this way
    // against 75 ms of CPU time through the thread pool.
    for (const d of readdir(proc)) {
      const pid = Number(d);
      if (!Number.isInteger(pid)) continue;
      let stat: string, uid: number;
      // The folder's owner is the process's effective user (its files turn root's for some processes).
      try { stat = fs.readFileSync(`${proc}/${d}/stat`, "utf8"); uid = fs.statSync(`${proc}/${d}`).uid; } catch { continue; } // it just ended
      // pid (name) state ppid …: the name may itself hold spaces and brackets.
      const open = stat.indexOf("("), close = stat.lastIndexOf(")");
      if (open < 0 || close < open) continue;
      const f = stat.slice(close + 2).split(" ");
      const used = Number(f[11]) + Number(f[12]), start = Number(f[19]);
      ticks.set(pid, { start, ticks: used });
      total++;
      const before = prev?.ticks.get(pid);
      // A process that was not there before (or a reused pid) spent all its time since the last reading.
      const spent = used - (before?.start === start ? before.ticks : 0);
      const cpu = prev ? Math.max(0, Math.round((10 * 100 * spent) / HZ / ((t - prev.t) / 1000)) / 10) : null;
      const kernel = (Number(f[6]) & PF_KTHREAD) !== 0;
      if (kernel && !cpu) { kernelIdle++; continue; }
      rows.push({
        pid, user: this.users.get(uid) ?? String(uid), name: stat.slice(open + 1, close),
        cpu, mem: Math.max(0, Number(f[21])) * this.pageSize, time: Math.round(used / HZ), ...(kernel ? { kernel } : {}),
      });
    }
    return { t, ticks, list: { intervalMs: this.intervalMs, ready: !!prev, total, kernelIdle, rows } };
  }
}

const readdir = (p: string) => { try { return fs.readdirSync(p); } catch { return []; } };

/** uid → name from the host's /etc/passwd. */
function readUsers(root: string) {
  const users = new Map<number, string>();
  let text = "";
  try { text = fs.readFileSync(`${root.replace(/\/$/, "")}/etc/passwd`, "utf8"); } catch { /* numbers are shown instead */ }
  for (const l of text.split("\n")) {
    const [name, , uid] = l.split(":");
    if (name && uid && !users.has(Number(uid))) users.set(Number(uid), name);
  }
  return users;
}

/** The kernel's page size (16 KB on some ARM boards), from our own process's start-up vector (AT_PAGESZ). */
function readPageSize() {
  try {
    const v = fs.readFileSync("/proc/self/auxv");
    for (let i = 0; i + 16 <= v.length; i += 16) if (v.readBigUInt64LE(i) === 6n) return Number(v.readBigUInt64LE(i + 8)) || 4096;
  } catch { /* not Linux */ }
  return 4096;
}
