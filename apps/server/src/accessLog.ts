import fs from "node:fs";
import path from "node:path";

/**
 * Request log lines (method, path, status, time only) to stdout and to data/logs/access-YYYY-MM-DD.log,
 * so the log survives a container rebuild. Files older than 14 days are removed.
 */
export function makeAccessLog(dataDir: string) {
  const dir = path.join(dataDir, "logs");
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* stdout only */ }
  let day = "";
  let stream: fs.WriteStream | null = null;
  const prune = () => {
    try {
      const cutoff = Date.now() - 14 * 86400_000;
      for (const f of fs.readdirSync(dir)) {
        if (/^access-\d{4}-\d{2}-\d{2}\.log$/.test(f) && fs.statSync(path.join(dir, f)).mtimeMs < cutoff) fs.rmSync(path.join(dir, f), { force: true });
      }
    } catch { /* ignore */ }
  };
  return (line: string) => {
    process.stdout.write(`${line}\n`);
    const d = new Date().toISOString().slice(0, 10);
    if (d !== day) {
      day = d;
      stream?.end();
      try { stream = fs.createWriteStream(path.join(dir, `access-${d}.log`), { flags: "a" }); stream.on("error", () => { stream = null; }); } catch { stream = null; }
      prune();
    }
    stream?.write(`${line}\n`);
  };
}
