import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { checksum } from "../src/backup/backup.js";
import { makeApp } from "./helpers.js";

async function seeded() {
  const made = await makeApp({ ticktickEnv: { clientId: "ENVID", clientSecret: "ENVSECRET", redirectUri: "http://dash.test/cb" } });
  const { app, store } = made;
  await app.inject({ method: "POST", url: "/api/calendar/sources", payload: { label: "Personal", color: "blue", url: "https://cal.example/private-1/basic.ics" } });
  await store.updateSecrets((s) => {
    s.ticktickApp = { clientId: "APPID", clientSecret: "APPSECRET", redirectUri: "http://dash.test/api/ticktick/auth/callback" };
    s.ticktick = { accessToken: "TOKEN", scope: "tasks:read tasks:write" };
  });
  await app.inject({ method: "POST", url: "/api/notebook/files", payload: { name: "ideas.md", content: "# Ideas" } });
  const j = store.get("journal");
  await app.inject({ method: "PUT", url: "/api/journal", headers: { "if-match": String(j.rev) }, payload: { ...j, entries: [{ id: "e1", createdAt: "2026-12-17T11:15:00+08:00", updatedAt: "x", body: "RIN idea", filed: false }] } });
  return made;
}

describe("export and import", () => {
  it("export contains every document, notebook text and all secrets with a valid checksum", async () => {
    const { app } = await seeded();
    const r = await app.inject({ url: "/api/export" });
    expect(r.headers["content-disposition"]).toMatch(/dashboard-backup-\d{8}-\d{4}\.json/);
    const b = r.json();
    expect(b.format).toBe("personal-dashboard-backup");
    expect(b.warning).toMatch(/contains secrets/);
    expect(Object.values(b.secrets.icalUrls)).toEqual(["https://cal.example/private-1/basic.ics"]);
    expect(b.secrets.ticktickApp.clientSecret).toBe("APPSECRET");
    expect(b.secrets.ticktick.accessToken).toBe("TOKEN");
    expect(Object.values(b.data.notebook.files)).toEqual(["# Ideas"]);
    expect(b.checksum).toBe(checksum(b.data, b.secrets));
  });

  it("export without secrets leaves out tokens, TickTick app credentials and iCal addresses, and imports keeping the target's secrets", async () => {
    const { app } = await seeded();
    const r = await app.inject({ url: "/api/export?secrets=0" });
    const text = r.body;
    for (const s of ["APPSECRET", "APPID", "TOKEN", "private-1"]) expect(text).not.toContain(s);
    const b = r.json();
    expect(b.secrets).toBeUndefined();
    expect(b.warning).not.toMatch(/contains secrets/);
    expect(b.checksum).toBe(checksum(b.data, b.secrets));
    expect(Object.values(b.data.notebook.files)).toEqual(["# Ideas"]);
    const dst = await makeApp();
    await dst.store.updateSecrets((s) => { s.ticktick = { accessToken: "KEEPME", scope: "x" }; });
    const p = (await dst.app.inject({ method: "POST", url: "/api/import/preview", payload: b })).json();
    expect(p.ok).toBe(true);
    expect(p.summary.secretsOmitted).toBe(true);
    expect((await dst.app.inject({ method: "POST", url: "/api/import/apply", payload: { token: p.token } })).statusCode).toBe(200);
    expect(dst.store.getSecrets().ticktick?.accessToken).toBe("KEEPME");
    expect(dst.store.get("journal").entries[0].body).toBe("RIN idea");
  });

  it("restores everything on a fresh install whose .env has only PUBLIC_URL; app credentials win over .env", async () => {
    const src = await seeded();
    const file = (await src.app.inject({ url: "/api/export" })).json();
    const dst = await makeApp({ ticktickEnv: { clientId: "OTHER", clientSecret: "OTHER", redirectUri: "x" } });
    const prev = await dst.app.inject({ method: "POST", url: "/api/import/preview", payload: file });
    const p = prev.json();
    expect(p.ok).toBe(true);
    expect(p.summary).toMatchObject({ widgets: 11, notebookFiles: 1, calendarUrls: 1, journal: 1, ticktickApp: true, ticktickToken: true });
    const apply = await dst.app.inject({ method: "POST", url: "/api/import/apply", payload: { token: p.token } });
    expect(apply.statusCode).toBe(200);
    expect(apply.json().snapshot).toMatch(/^pre-import-/);
    expect(dst.store.get("journal").entries[0].body).toBe("RIN idea");
    expect(dst.store.get("settings").calendarSources[0].label).toBe("Personal");
    expect(dst.store.getSecrets().ticktick?.accessToken).toBe("TOKEN");
    expect(dst.ticktick.credentials()).toMatchObject({ clientId: "APPID", source: "secrets" });
    const fid = dst.store.get("notebook").files[0].id;
    expect(await dst.store.readNotebookFile(fid)).toBe("# Ideas");
    // revs bumped past what other devices hold
    expect(dst.store.get("journal").rev).toBeGreaterThan(file.data.journal.rev);
    // files on disk match
    const disk = JSON.parse(await fs.readFile(path.join(dst.dataDir, "secrets.json"), "utf8"));
    expect(disk.icalUrls).toEqual(file.secrets.icalUrls);
    // preview token is single use
    expect((await dst.app.inject({ method: "POST", url: "/api/import/apply", payload: { token: p.token } })).statusCode).toBe(410);
  });

  it("refuses an edited file (checksum), a schema error and a newer formatVersion; nothing changes", async () => {
    const { app, store } = await seeded();
    const file = (await app.inject({ url: "/api/export" })).json();
    const before = JSON.stringify(store.get("journal"));
    const edited = structuredClone(file); edited.data.journal.entries[0].body = "tampered";
    const r1 = (await app.inject({ method: "POST", url: "/api/import/preview", payload: edited })).json();
    expect(r1.ok).toBe(false);
    expect(r1.errors[0].path).toBe("checksum");
    const broken = structuredClone(file); broken.data.projects.projects = "x"; broken.checksum = checksum(broken.data, broken.secrets);
    const r2 = (await app.inject({ method: "POST", url: "/api/import/preview", payload: broken })).json();
    expect(r2.ok).toBe(false);
    expect(r2.errors.some((e: { path: string }) => e.path.startsWith("data.projects"))).toBe(true);
    const newer = { ...file, formatVersion: 2 };
    const r3 = (await app.inject({ method: "POST", url: "/api/import/preview", payload: newer })).json();
    expect(r3.errors[0].message).toMatch(/newer version/);
    const dangling = structuredClone(file); dangling.data.layout.layouts.desktop.push({ i: "ghost", x: 0, y: 0, w: 10, h: 10, z: 1 }); dangling.checksum = checksum(dangling.data, dangling.secrets);
    const r4 = (await app.inject({ method: "POST", url: "/api/import/preview", payload: dangling })).json();
    expect(r4.errors[0].message).toMatch(/missing widget "ghost"/);
    expect(JSON.stringify(store.get("journal"))).toBe(before);
  });

  it("writes a safety snapshot, keeps the last 3, restore-last brings back the pre-import state", async () => {
    const { app, store, dataDir } = await seeded();
    const file = (await app.inject({ url: "/api/export" })).json();
    const other = structuredClone(file);
    other.data.journal.entries = [];
    other.checksum = checksum(other.data, other.secrets);
    for (let i = 0; i < 4; i++) {
      const p = (await app.inject({ method: "POST", url: "/api/import/preview", payload: i === 3 ? other : file })).json();
      await app.inject({ method: "POST", url: "/api/import/apply", payload: { token: p.token } });
    }
    const snaps = (await fs.readdir(path.join(dataDir, "backups"))).filter((f) => f.startsWith("pre-import-"));
    expect(snaps).toHaveLength(3);
    expect(store.get("journal").entries).toHaveLength(0);
    expect((await app.inject({ method: "POST", url: "/api/backup/restore-last" })).statusCode).toBe(200);
    expect(store.get("journal").entries).toHaveLength(1);
  });

  it("rolls back from the snapshot when writing fails", async () => {
    const { app, store } = await seeded();
    const file = (await app.inject({ url: "/api/export" })).json();
    const other = structuredClone(file);
    other.data.journal.entries = [];
    other.checksum = checksum(other.data, other.secrets);
    const p = (await app.inject({ method: "POST", url: "/api/import/preview", payload: other })).json();
    const realRename = fs.rename;
    let n = 0;
    const spy = vi.spyOn(fs, "rename").mockImplementation(async (a, b) => {
      if (String(b).endsWith("timers.json") && n++ === 0) throw new Error("disk full");
      return realRename(a, b);
    });
    const r = await app.inject({ method: "POST", url: "/api/import/apply", payload: { token: p.token } });
    spy.mockRestore();
    expect(r.statusCode).toBe(500);
    expect(store.get("journal").entries).toHaveLength(1);
    const disk = JSON.parse(await fs.readFile(store.file("journal"), "utf8"));
    expect(disk.entries).toHaveLength(1);
  });
});
