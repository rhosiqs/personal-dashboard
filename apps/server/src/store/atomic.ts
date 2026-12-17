import fs from "node:fs/promises";
import path from "node:path";

/** Write file.tmp, fsync, rename over the original, fsync the directory. */
export async function atomicWrite(file: string, data: string | Buffer, mode?: number): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const fh = await fs.open(tmp, "w", mode);
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally {
    await fh.close();
  }
  if (mode !== undefined) await fs.chmod(tmp, mode);
  await fs.rename(tmp, file);
  await fsyncDir(path.dirname(file));
}

export async function writeTmp(file: string, data: string | Buffer, mode?: number): Promise<string> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const fh = await fs.open(tmp, "w", mode);
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally {
    await fh.close();
  }
  if (mode !== undefined) await fs.chmod(tmp, mode);
  return tmp;
}

export async function fsyncDir(dir: string) {
  try {
    const dh = await fs.open(dir, "r");
    try { await dh.sync(); } finally { await dh.close(); }
  } catch {
    /* not supported on every platform */
  }
}

/** Delete stray *.tmp files left by a crash. */
export async function removeStrayTmp(dir: string): Promise<void> {
  let entries: import("node:fs").Dirent[];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await removeStrayTmp(p);
    else if (e.name.endsWith(".tmp")) await fs.rm(p, { force: true });
  }
}

/** Serialises async work per key. */
export class KeyedQueue {
  private tails = new Map<string, Promise<unknown>>();
  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.catch(() => undefined);
    this.tails.set(key, tail);
    void tail.then(() => { if (this.tails.get(key) === tail) this.tails.delete(key); });
    return next;
  }
}
