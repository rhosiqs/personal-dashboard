import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { nanoid } from "nanoid";
import {
  Backup, docNames, isoInZone, type DocMap, type DocName, type ImportPreview, type Secrets,
} from "@pd/shared";
import { docFiles, zodIssues, type Store } from "../store/store.js";
import { fsyncDir, writeTmp } from "../store/atomic.js";
import { APP_VERSION } from "../config.js";
import { imagesDir } from "../routes/images.js";

export const FORMAT = "personal-dashboard-backup";
export const FORMAT_VERSION = 1;
export const WARNING = "This file contains secrets. Anyone who has it can read your calendars and change your TickTick tasks. Keep it private.";
const KEEP_SNAPSHOTS = 3;

export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const keys = Object.keys(v as object).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

export function checksum(data: unknown, secrets: unknown) {
  return crypto.createHash("sha256").update(canonical({ data, secrets })).digest("hex");
}

export const WARNING_NO_SECRETS = "Exported without secrets: no tokens, TickTick app ID or secret, calendar addresses or login hash. Importing it keeps the importing server's own secrets.";

export async function buildBackup(store: Store, opts: { secrets?: boolean } = {}) {
  const withSecrets = opts.secrets !== false;
  const index = store.get("notebook");
  const files: Record<string, string> = {};
  for (const f of index.files) {
    try { files[f.id] = await store.readNotebookFile(f.id); } catch { files[f.id] = ""; }
  }
  // Board images used by the layout, as base64.
  const images: Record<string, string> = {};
  const usedImages = [...(store.get("layout").elements ?? []).map((e) => e.image), ...store.get("quicklinks").groups.flatMap((g) => g.links.map((l) => l.icon))];
  for (const name of new Set(usedImages.filter((x): x is string => !!x))) {
    try { images[name] = (await fs.readFile(path.join(imagesDir(store), name))).toString("base64"); } catch { /* missing file: skip */ }
  }
  const data = {
    settings: store.get("settings"),
    layout: store.get("layout"),
    quicklinks: store.get("quicklinks"),
    notes: store.get("notes"),
    projects: store.get("projects"),
    journal: store.get("journal"),
    timers: store.get("timers"),
    notebook: { index, files },
    ...(Object.keys(images).length ? { images } : {}),
  };
  const secrets = withSecrets ? store.getSecrets() : undefined;
  const tz = data.settings.timezone;
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    appVersion: APP_VERSION,
    exportedAt: isoInZone(new Date(), tz),
    warning: withSecrets ? WARNING : WARNING_NO_SECRETS,
    data,
    ...(secrets ? { secrets } : {}),
    checksum: checksum(data, secrets),
  };
}

export function backupFileName(tz: string, d = new Date()) {
  const iso = isoInZone(d, tz);
  return `dashboard-backup-${iso.slice(0, 10).replace(/-/g, "")}-${iso.slice(11, 16).replace(":", "")}.json`;
}

type Validated = { ok: true; backup: Backup } | { ok: false; errors: { path: string; message: string }[] };

export function validateBackup(raw: unknown): Validated {
  const errors: { path: string; message: string }[] = [];
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== "object") return { ok: false, errors: [{ path: "", message: "Not a JSON object" }] };
  if (r.format !== FORMAT) return { ok: false, errors: [{ path: "format", message: `Expected "${FORMAT}"` }] };
  if (typeof r.formatVersion !== "number") return { ok: false, errors: [{ path: "formatVersion", message: "Missing" }] };
  if (r.formatVersion > FORMAT_VERSION) {
    return { ok: false, errors: [{ path: "formatVersion", message: `This file was made by a newer version (format ${r.formatVersion}); this server reads format ${FORMAT_VERSION}. Update the dashboard first.` }] };
  }
  if (r.formatVersion < 1) return { ok: false, errors: [{ path: "formatVersion", message: "Unsupported format version" }] };
  if (typeof r.checksum !== "string" || checksum(r.data, r.secrets) !== r.checksum) {
    errors.push({ path: "checksum", message: "Checksum does not match: the file was edited or is damaged" });
  }
  const parsed = Backup.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: [...errors, ...zodIssues(parsed.error)] };
  if (errors.length) return { ok: false, errors };
  const b = parsed.data;
  // Cross-document checks.
  const ids = new Set<string>();
  b.data.layout.widgets.forEach((w, i) => {
    if (ids.has(w.id)) errors.push({ path: `data.layout.widgets.${i}.id`, message: `Duplicate widget id "${w.id}"` });
    ids.add(w.id);
  });
  for (const key of ["desktop", "tablet"] as const) {
    b.data.layout.layouts[key].forEach((it, i) => {
      if (!ids.has(it.i)) errors.push({ path: `data.layout.layouts.${key}.${i}.i`, message: `Layout item points to missing widget "${it.i}"` });
    });
  }
  b.data.layout.layouts.phoneOrder.forEach((id, i) => {
    if (!ids.has(id)) errors.push({ path: `data.layout.layouts.phoneOrder.${i}`, message: `Unknown widget "${id}"` });
  });
  const uniq = (arr: { id: string }[], p: string) => {
    const seen = new Set<string>();
    arr.forEach((x, i) => {
      if (seen.has(x.id)) errors.push({ path: `${p}.${i}.id`, message: `Duplicate id "${x.id}"` });
      seen.add(x.id);
    });
  };
  uniq(b.data.notes.notes, "data.notes.notes");
  uniq(b.data.projects.projects, "data.projects.projects");
  uniq(b.data.journal.entries, "data.journal.entries");
  uniq(b.data.quicklinks.groups, "data.quicklinks.groups");
  uniq(b.data.quicklinks.groups.flatMap((g) => g.links), "data.quicklinks.links");
  uniq(b.data.notebook.index.files, "data.notebook.index.files");
  b.data.notebook.index.files.forEach((f, i) => {
    if (!/^[A-Za-z0-9_-]+$/.test(f.id)) errors.push({ path: `data.notebook.index.files.${i}.id`, message: "Invalid file id" });
    if (!(f.id in b.data.notebook.files)) errors.push({ path: `data.notebook.files.${f.id}`, message: `Text for "${f.name}" is missing` });
  });
  for (const id of Object.keys(b.data.notebook.files)) {
    if (!b.data.notebook.index.files.some((f) => f.id === id)) errors.push({ path: `data.notebook.files.${id}`, message: "File is not listed in the index" });
  }
  return errors.length ? { ok: false, errors } : { ok: true, backup: b };
}

export class BackupService {
  private previews = new Map<string, { backup: Backup; at: number }>();
  constructor(private store: Store, private onApplied: () => void) {}

  preview(raw: unknown): ImportPreview {
    const v = validateBackup(raw);
    if (!v.ok) return { ok: false, errors: v.errors };
    const b = v.backup;
    for (const [k, p] of this.previews) if (Date.now() - p.at > 15 * 60_000) this.previews.delete(k);
    const token = nanoid(24);
    this.previews.set(token, { backup: b, at: Date.now() });
    return {
      ok: true,
      errors: [],
      token,
      summary: {
        widgets: b.data.layout.widgets.length,
        links: b.data.quicklinks.groups.reduce((n, g) => n + g.links.length, 0),
        groups: b.data.quicklinks.groups.length,
        notes: b.data.notes.notes.length,
        projects: b.data.projects.projects.length,
        journal: b.data.journal.entries.length,
        notebookFiles: b.data.notebook.index.files.length,
        calendarUrls: Object.keys(b.secrets?.icalUrls ?? {}).length,
        ticktickApp: !!b.secrets?.ticktickApp,
        ticktickToken: !!b.secrets?.ticktick,
        secretsOmitted: !b.secrets,
        exportedAt: b.exportedAt,
      },
    };
  }

  async snapshot(): Promise<string> {
    const b = await buildBackup(this.store);
    await fs.mkdir(this.store.backupsDir, { recursive: true });
    const name = `pre-import-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    const file = path.join(this.store.backupsDir, name);
    const tmp = await writeTmp(file, JSON.stringify(b, null, 2), 0o600);
    await fs.rename(tmp, file);
    const all = (await fs.readdir(this.store.backupsDir)).filter((f) => f.startsWith("pre-import-") && f.endsWith(".json")).sort();
    for (const old of all.slice(0, Math.max(0, all.length - KEEP_SNAPSHOTS))) await fs.rm(path.join(this.store.backupsDir, old), { force: true });
    return name;
  }

  async lastSnapshot(): Promise<{ name: string; at: string } | null> {
    try {
      const all = (await fs.readdir(this.store.backupsDir)).filter((f) => f.startsWith("pre-import-") && f.endsWith(".json")).sort();
      const name = all.at(-1);
      if (!name) return null;
      const st = await fs.stat(path.join(this.store.backupsDir, name));
      return { name, at: st.mtime.toISOString() };
    } catch { return null; }
  }

  async apply(token: string): Promise<{ snapshot: string | null }> {
    const p = this.previews.get(token);
    if (!p) throw Object.assign(new Error("Preview expired. Choose the file again."), { status: 410 });
    this.previews.delete(token);
    const snapshot = this.store.get("settings").backup.snapshots ? await this.snapshot() : null;
    try {
      await this.writeAll(p.backup);
    } catch (e) {
      if (snapshot) {
        const raw = JSON.parse(await fs.readFile(path.join(this.store.backupsDir, snapshot), "utf8"));
        const v = validateBackup(raw);
        if (v.ok) await this.writeAll(v.backup, true);
      }
      throw e;
    }
    return { snapshot };
  }

  async restoreLast(): Promise<void> {
    const last = await this.lastSnapshot();
    if (!last) throw Object.assign(new Error("No snapshot on the server"), { status: 404 });
    const raw = JSON.parse(await fs.readFile(path.join(this.store.backupsDir, last.name), "utf8"));
    const v = validateBackup(raw);
    if (!v.ok) throw Object.assign(new Error("The snapshot is damaged"), { status: 422 });
    await this.writeAll(v.backup);
  }

  /** Write every file to .tmp first, then rename all; bump every rev past both old and new. */
  private async writeAll(b: Backup, keepRevs = false) {
    const s = this.store;
    const run = async () => {
      const { images: _images, ...rest } = b.data;
      const docs = { ...rest, notebook: b.data.notebook.index } as unknown as DocMap;
      const tmps: [string, string][] = [];
      const next = {} as DocMap;
      for (const name of docNames) {
        const cur = s.get(name);
        const doc = { ...(docs[name] as object), schemaVersion: 1, rev: keepRevs ? cur.rev + 1 : Math.max(cur.rev, (docs[name] as { rev: number }).rev) + 1 } as DocMap[DocName];
        (next as Record<string, unknown>)[name] = doc;
        const file = s.file(name);
        tmps.push([await writeTmp(file, JSON.stringify(doc, null, 2)), file]);
      }
      const nbFiles: [string, string][] = [];
      for (const [id, text] of Object.entries(b.data.notebook.files)) {
        const file = s.notebookFilePath(id);
        nbFiles.push([await writeTmp(file, text), file]);
      }
      const imgFiles: [string, string][] = [];
      const imgDir = imagesDir(s);
      await fs.mkdir(imgDir, { recursive: true });
      for (const [name, b64] of Object.entries(b.data.images ?? {})) {
        const file = path.join(imgDir, name);
        imgFiles.push([await writeTmp(file, Buffer.from(b64, "base64")), file]);
      }
      const secrets: Secrets = b.secrets ?? s.getSecrets();
      const secTmp = await writeTmp(s.secretsPath, JSON.stringify(secrets, null, 2), 0o600);

      for (const [tmp, file] of [...imgFiles, ...nbFiles, ...tmps]) await fs.rename(tmp, file);
      await fs.rename(secTmp, s.secretsPath);
      // Remove notebook files that are not part of the import.
      const keep = new Set(Object.keys(b.data.notebook.files).map((id) => `${id}.txt`));
      for (const f of await fs.readdir(s.notebookFilesDir)) if (!keep.has(f)) await fs.rm(path.join(s.notebookFilesDir, f), { force: true });
      await fsyncDir(path.dirname(s.file("settings")));
      await fsyncDir(s.notebookFilesDir);

      for (const name of docNames) s.setCached(name, (next as Record<string, unknown>)[name] as DocMap[DocName]);
      s.setCachedSecrets(secrets);
    };
    // Hold every document queue so no write interleaves with the import.
    const names = [...docNames, "secrets.json"];
    const hold = (i: number): Promise<void> => (i === names.length ? run() : s.queue.run(names[i], () => hold(i + 1)));
    await hold(0);
    this.onApplied();
  }
}

export { docFiles };
