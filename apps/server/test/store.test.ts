import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Store, ConflictError, ValidationError } from "../src/store/store.js";
import { tmpDir } from "./helpers.js";

describe("Store", () => {
  it("creates every file from defaults, secrets with mode 600", async () => {
    const dir = await tmpDir();
    const s = new Store(dir, "Asia/Taipei");
    await s.init();
    for (const f of ["settings.json", "layout.json", "quicklinks.json", "notes.json", "projects.json", "journal.json", "timers.json", "notebook/index.json", "secrets.json"]) {
      await expect(fs.stat(path.join(dir, f))).resolves.toBeTruthy();
    }
    const st = await fs.stat(path.join(dir, "secrets.json"));
    expect(st.mode & 0o777).toBe(0o600);
    expect(s.get("settings").timezone).toBe("Asia/Taipei");
    expect(s.get("layout").widgets.find((w) => w.id === "quicklinks")?.visible).toBe(false);
  });

  it("bumps rev, rejects a stale rev with 409 data, validates", async () => {
    const s = new Store(await tmpDir(), "UTC");
    await s.init();
    const doc = s.get("notes");
    const saved = await s.put("notes", { ...doc, notes: [] }, 0);
    expect(saved.rev).toBe(1);
    await expect(s.put("notes", doc, 0)).rejects.toBeInstanceOf(ConflictError);
    await expect(s.put("notes", { notes: "nope" }, 1)).rejects.toBeInstanceOf(ValidationError);
  });

  it("serialises concurrent writes to one file", async () => {
    const s = new Store(await tmpDir(), "UTC");
    await s.init();
    await Promise.all(Array.from({ length: 20 }, () => s.update("journal", (d) => { d.entries.push({ id: Math.random().toString(36).slice(2), createdAt: "x", updatedAt: "x", body: "b", filed: false }); })));
    expect(s.get("journal").entries).toHaveLength(20);
    expect(s.get("journal").rev).toBe(20);
    const disk = JSON.parse(await fs.readFile(s.file("journal"), "utf8"));
    expect(disk.entries).toHaveLength(20);
  });

  it("keeps a corrupt file aside, starts from defaults and shows a banner", async () => {
    const dir = await tmpDir();
    await fs.writeFile(path.join(dir, "projects.json"), "{ not json");
    await fs.writeFile(path.join(dir, "notes.json.tmp"), "stray");
    const s = new Store(dir, "UTC");
    await s.init();
    const files = await fs.readdir(dir);
    expect(files.some((f) => f.startsWith("projects.json.corrupt-"))).toBe(true);
    expect(files).not.toContain("notes.json.tmp");
    expect(s.get("projects").projects).toEqual([]);
    expect(s.banners[0]).toMatch(/projects.json/);
  });
});
