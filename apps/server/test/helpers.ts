import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildApp } from "../src/app.js";
import type { Config } from "../src/config.js";

export async function tmpDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), "pd-test-"));
}

export async function makeApp(over: Partial<Config> = {}) {
  const dataDir = over.dataDir ?? (await tmpDir());
  const logs: string[] = [];
  const cfg: Config = {
    port: 0, bind: "127.0.0.1", dataDir, timezone: "Asia/Taipei", publicUrl: "http://dash.test",
    icalSeed: [], version: "test", webDir: "/nonexistent", ...over,
  };
  const built = await buildApp(cfg, { log: (l) => logs.push(l) });
  return { ...built, dataDir, logs, cfg };
}
