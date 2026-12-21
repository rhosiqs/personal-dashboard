import { nanoid } from "nanoid";
import type { NotebookFileMeta, NotebookIndex } from "@pd/shared";
import type { Store } from "./store.js";

const LANG_BY_EXT: Record<string, string> = {
  md: "markdown", markdown: "markdown", txt: "text", js: "javascript", mjs: "javascript", cjs: "javascript",
  jsx: "javascript", ts: "typescript", tsx: "typescript", json: "json", py: "python", r: "r", sh: "shell",
  bash: "shell", yaml: "yaml", yml: "yaml", html: "html", htm: "html", css: "css", sql: "sql",
};
export function languageFor(name: string) {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return LANG_BY_EXT[ext] ?? "text";
}

export const NOTEBOOK_MAX_FILE = 2 * 1024 * 1024;

/** A notebook operation the caller asked for wrongly: status is the HTTP status to answer with. */
export class NotebookError extends Error {
  constructor(public status: number, message: string, public current?: { file: NotebookFileMeta; content: string }) { super(message); }
}

export function checkName(name: string | undefined): string {
  const n = (name ?? "").trim();
  if (!n || n.length > 200 || /[/\\]/.test(n)) throw new NotebookError(400, "Invalid file name");
  return n;
}
function checkSize(content: string) {
  if (Buffer.byteLength(content) > NOTEBOOK_MAX_FILE) throw new NotebookError(413, "File is larger than 2 MB");
}

export async function createNotebookFile(
  store: Store,
  input: { name?: string; content?: string; draft?: boolean },
  opts: { openTab?: boolean } = {},
): Promise<{ index: NotebookIndex; file: NotebookFileMeta; content: string }> {
  const name = checkName(input.name);
  const content = input.content ?? "";
  checkSize(content);
  const id = nanoid(12);
  const now = new Date().toISOString();
  await store.writeNotebookFile(id, content);
  const index = await store.update("notebook", (d) => {
    d.files.push({ id, name, language: languageFor(name), size: Buffer.byteLength(content), rev: 1, createdAt: now, updatedAt: now, ...(input.draft ? { draft: true } : {}) });
    if (opts.openTab !== false) {
      d.openTabs = [...d.openTabs.filter((t) => t !== id), id];
      d.activeTab = id;
    }
  });
  return { index, file: index.files.find((f) => f.id === id)!, content };
}

export async function readNotebookFile(store: Store, id: string): Promise<{ file: NotebookFileMeta; content: string }> {
  const meta = store.get("notebook").files.find((f) => f.id === id);
  if (!meta) throw new NotebookError(404, "Not found");
  let content = "";
  try { content = await store.readNotebookFile(meta.id); } catch { /* missing file = empty */ }
  return { file: meta, content };
}

/** Change a file's name, content or draft flag. baseRev null = no rev check (last writer wins). */
export function updateNotebookFile(
  store: Store, id: string, input: { name?: string; content?: string; draft?: boolean }, baseRev: number | null,
): Promise<{ index: NotebookIndex; file: NotebookFileMeta }> {
  if (!store.get("notebook").files.some((f) => f.id === id)) return Promise.reject(new NotebookError(404, "Not found"));
  const name = input.name !== undefined ? checkName(input.name) : undefined;
  if (input.content !== undefined) checkSize(input.content);
  // Serialise per file so the rev check and the write are one step.
  return store.queue.run(`nbfile:${id}`, async () => {
    const cur = store.get("notebook").files.find((f) => f.id === id);
    if (!cur) throw new NotebookError(404, "Not found");
    if (baseRev !== null && (cur.rev ?? 0) !== baseRev) {
      let current = "";
      try { current = await store.readNotebookFile(id); } catch { /* empty */ }
      throw new NotebookError(409, "Updated on another device", { file: cur, content: current });
    }
    if (input.content !== undefined) await store.writeNotebookFile(id, input.content);
    const index = await store.update("notebook", (d) => {
      const f = d.files.find((x) => x.id === id)!;
      if (name !== undefined) { f.name = name; f.language = languageFor(name); }
      if (input.content !== undefined) f.size = Buffer.byteLength(input.content);
      if (input.draft === false) delete f.draft;
      f.rev = (f.rev ?? 0) + 1;
      f.updatedAt = new Date().toISOString();
    });
    return { index, file: index.files.find((f) => f.id === id)! };
  });
}

export async function deleteNotebookFile(store: Store, id: string): Promise<{ index: NotebookIndex }> {
  if (!store.get("notebook").files.some((f) => f.id === id)) throw new NotebookError(404, "Not found");
  await store.deleteNotebookFile(id);
  const index = await store.update("notebook", (d) => {
    d.files = d.files.filter((f) => f.id !== id);
    const i = d.openTabs.indexOf(id);
    d.openTabs = d.openTabs.filter((t) => t !== id);
    if (d.activeTab === id) d.activeTab = d.openTabs[Math.max(0, i - 1)];
  });
  return { index };
}
