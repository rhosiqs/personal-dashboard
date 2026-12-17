import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import {
  defaultDocs, docSchemas, Secrets, type DocMap, type DocName, type Secrets as SecretsT,
} from "@pd/shared";
import { atomicWrite, KeyedQueue, removeStrayTmp } from "./atomic.js";

export const docFiles: Record<DocName, string> = {
  settings: "settings.json",
  layout: "layout.json",
  quicklinks: "quicklinks.json",
  notes: "notes.json",
  projects: "projects.json",
  journal: "journal.json",
  timers: "timers.json",
  notebook: path.join("notebook", "index.json"),
};
export const SECRETS_FILE = "secrets.json";

export class ConflictError extends Error {
  constructor(public current: unknown) { super("rev mismatch"); }
}
export class ValidationError extends Error {
  constructor(public issues: { path: string; message: string }[]) { super("invalid document"); }
}

export function zodIssues(err: { issues: { path: PropertyKey[]; message: string }[] }, prefix = "") {
  return err.issues.map((i) => ({
    path: [prefix, ...i.path.map(String)].filter(Boolean).join("."),
    message: i.message,
  }));
}

/** JSON-file store: one file per document, atomic writes, per-file queue, rev checks. */
export class Store {
  readonly queue = new KeyedQueue();
  private cache = new Map<string, unknown>();
  banners: string[] = [];

  constructor(readonly dataDir: string, private timezone: string) {}

  file(name: DocName) { return path.join(this.dataDir, docFiles[name]); }
  get secretsPath() { return path.join(this.dataDir, SECRETS_FILE); }
  get notebookFilesDir() { return path.join(this.dataDir, "notebook", "files"); }
  get backupsDir() { return path.join(this.dataDir, "backups"); }

  async init() {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.mkdir(this.notebookFilesDir, { recursive: true });
    await removeStrayTmp(this.dataDir);
    const defaults = defaultDocs(this.timezone);
    for (const name of Object.keys(docFiles) as DocName[]) {
      await this.load(name, defaults[name]);
    }
    await this.loadSecrets();
  }

  private async load<K extends DocName>(name: K, fallback: DocMap[K]) {
    const file = this.file(name);
    let raw: string | null = null;
    try { raw = await fs.readFile(file, "utf8"); } catch { /* missing */ }
    if (raw === null) {
      await atomicWrite(file, JSON.stringify(fallback, null, 2));
      this.cache.set(name, fallback);
      return;
    }
    try {
      const parsed = docSchemas[name].parse(JSON.parse(raw));
      this.cache.set(name, parsed);
    } catch {
      const keep = `${file}.corrupt-${Date.now()}`;
      await fs.rename(file, keep);
      await atomicWrite(file, JSON.stringify(fallback, null, 2));
      this.cache.set(name, fallback);
      this.banners.push(`${path.basename(file)} could not be read and was reset to defaults. The old file was kept as ${path.basename(keep)}.`);
    }
  }

  get<K extends DocName>(name: K): DocMap[K] {
    return structuredClone(this.cache.get(name)) as DocMap[K];
  }

  /** Replace a document if `baseRev` matches; returns the saved document with rev + 1. */
  put<K extends DocName>(name: K, body: unknown, baseRev: number | null): Promise<DocMap[K]> {
    return this.queue.run(name, async () => {
      const current = this.cache.get(name) as DocMap[K];
      if (baseRev !== null && baseRev !== current.rev) throw new ConflictError(current);
      const candidate = { ...(body as object), schemaVersion: 1, rev: current.rev + 1 };
      const res = docSchemas[name].safeParse(candidate);
      if (!res.success) throw new ValidationError(zodIssues(res.error));
      await atomicWrite(this.file(name), JSON.stringify(res.data, null, 2));
      this.cache.set(name, res.data);
      return structuredClone(res.data) as DocMap[K];
    });
  }

  /** Read-modify-write under the document's queue. */
  update<K extends DocName>(name: K, fn: (doc: DocMap[K]) => DocMap[K] | void): Promise<DocMap[K]> {
    return this.queue.run(name, async () => {
      const doc = structuredClone(this.cache.get(name)) as DocMap[K];
      const out = (fn(doc) ?? doc) as DocMap[K];
      out.rev = (this.cache.get(name) as DocMap[K]).rev + 1;
      const res = docSchemas[name].safeParse(out);
      if (!res.success) throw new ValidationError(zodIssues(res.error));
      await atomicWrite(this.file(name), JSON.stringify(res.data, null, 2));
      this.cache.set(name, res.data);
      return structuredClone(res.data) as DocMap[K];
    });
  }

  /** Replace cached docs after an import wrote the files. */
  setCached<K extends DocName>(name: K, doc: DocMap[K]) { this.cache.set(name, doc); }

  // ---- secrets -------------------------------------------------------------
  private secrets!: SecretsT;

  private async loadSecrets() {
    let raw: string | null = null;
    try { raw = await fs.readFile(this.secretsPath, "utf8"); } catch { /* missing */ }
    const fresh: SecretsT = { icalUrls: {}, sessionSecret: crypto.randomBytes(32).toString("hex") };
    if (raw === null) {
      this.secrets = fresh;
      await atomicWrite(this.secretsPath, JSON.stringify(fresh, null, 2), 0o600);
      return;
    }
    try {
      this.secrets = Secrets.parse(JSON.parse(raw));
      await fs.chmod(this.secretsPath, 0o600).catch(() => undefined);
    } catch {
      const keep = `${this.secretsPath}.corrupt-${Date.now()}`;
      await fs.rename(this.secretsPath, keep);
      this.secrets = fresh;
      await atomicWrite(this.secretsPath, JSON.stringify(fresh, null, 2), 0o600);
      this.banners.push(`secrets.json could not be read and was reset. Calendar URLs and the TickTick connection must be set again. The old file was kept as ${path.basename(keep)}.`);
    }
  }

  getSecrets(): SecretsT { return structuredClone(this.secrets); }

  updateSecrets(fn: (s: SecretsT) => SecretsT | void): Promise<SecretsT> {
    return this.queue.run(SECRETS_FILE, async () => {
      const s = structuredClone(this.secrets);
      const out = Secrets.parse(fn(s) ?? s);
      await atomicWrite(this.secretsPath, JSON.stringify(out, null, 2), 0o600);
      this.secrets = out;
      return structuredClone(out);
    });
  }

  setCachedSecrets(s: SecretsT) { this.secrets = s; }

  // ---- notebook files ------------------------------------------------------
  notebookFilePath(id: string) {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("bad id");
    return path.join(this.notebookFilesDir, `${id}.txt`);
  }
  async readNotebookFile(id: string): Promise<string> {
    return fs.readFile(this.notebookFilePath(id), "utf8");
  }
  writeNotebookFile(id: string, content: string) {
    return this.queue.run(`nb:${id}`, () => atomicWrite(this.notebookFilePath(id), content));
  }
  deleteNotebookFile(id: string) {
    return this.queue.run(`nb:${id}`, () => fs.rm(this.notebookFilePath(id), { force: true }));
  }
}
