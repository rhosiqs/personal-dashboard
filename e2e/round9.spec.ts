import { expect, test, type Page } from "@playwright/test";
import { defaultLayout } from "../packages/shared/src/defaults";

// v1.5.0 (round 8 list).
async function putDoc(page: Page, name: string, fn: (d: Record<string, unknown>) => void) {
  const cur = await (await page.request.get(`/api/${name}`)).json();
  const d = name === "layout" ? defaultLayout() : structuredClone(cur);
  fn(d as Record<string, unknown>);
  const r = await page.request.put(`/api/${name}`, { data: d, headers: { "if-match": String(cur.rev) } });
  expect(r.ok()).toBe(true);
}
const getDoc = async (page: Page, name: string) => (await page.request.get(`/api/${name}`)).json();
type W = { id: string; type: string; visible: boolean };

test.beforeEach(async ({ page }) => {
  await putDoc(page, "layout", () => undefined);
  await putDoc(page, "settings", (s) => { s.display = { fontScale: 1 }; });
  await putDoc(page, "notes", (n) => { n.notes = []; });
  await putDoc(page, "quicklinks", (q) => { q.groups = []; });
});

test("panel titles can be hidden; dates read 'Dec 18', never '18 DEC'", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await expect(page.locator('[data-wid="clock"] .w-title')).toHaveText("Clock");
  const body = await page.locator(".board").innerText();
  expect(body).not.toMatch(/\b\d{1,2} (JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/);
  await putDoc(page, "settings", (s) => { s.display = { fontScale: 1, hideTitles: true }; });
  await page.reload();
  await expect(page.locator('[data-wid="clock"] .w-title')).toHaveText("");
});

test("export without secrets is offered next to the full export", async ({ page }) => {
  await page.goto("/settings?section=backup");
  const link = page.getByRole("link", { name: "Export without secrets" });
  await expect(link).toHaveAttribute("href", "/api/export?secrets=0");
  const r = await page.request.get("/api/export?secrets=0");
  expect((await r.json()).secrets).toBeUndefined();
});

test("Notebook: Enter in the name dialog creates the file; HTML like <mark> renders; word count", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const nb = page.getByRole("region", { name: "Notebook" });
  await nb.getByRole("button", { name: "New file" }).first().click();
  const dlg = page.getByRole("dialog", { name: "New file" });
  const name = dlg.getByLabel(/File name/);
  await name.fill("");
  await name.pressSequentially("round9-notes.md");
  await expect(name).toHaveValue("round9-notes.md"); // typing is not eaten by re-selection
  await name.press("Enter");
  await expect(dlg).toHaveCount(0);
  await expect(nb.locator(".nb-file", { hasText: "round9-notes.md" })).toBeVisible();
  await nb.locator(".nb-file", { hasText: "round9-notes.md" }).click();
  await nb.locator(".cm-content").click();
  await page.keyboard.type("Hello <mark>bright</mark> world 你好");
  await expect(nb.locator(".nb-status")).toContainText("5 words");
  await nb.getByRole("group", { name: "Markdown view" }).getByRole("button", { name: "Split" }).click();
  await expect(nb.locator(".nb-preview mark")).toHaveText("bright");
  await expect(nb.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5000 });
});

test("unsaved content: closing the page asks while a save is pending", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.route("**/api/notes", (route) => (route.request().method() === "PUT" ? route.abort("connectionrefused") : route.continue()));
  await page.getByRole("region", { name: "Sticky notes" }).getByRole("button", { name: "New note" }).first().click();
  await page.keyboard.type("unsaved text");
  await page.mouse.click(5, 600);
  await page.waitForTimeout(1800); // past the save delay: the save fails and waits for a retry
  let asked = false;
  page.on("dialog", async (d) => { asked = d.type() === "beforeunload"; await d.dismiss(); });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toBe(true);
});

test("Sticky notes: same line height in edit and preview; middle drag pans the board to far notes", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await putDoc(page, "notes", (n) => {
    const now = new Date().toISOString();
    n.notes = [
      { id: "n1", widgetId: "notes", body: "one\ntwo", color: "yellow", x: 16, y: 16, w: 200, h: 120, z: 1, pinned: false, createdAt: now, updatedAt: now },
      { id: "far", widgetId: "notes", body: "far away", color: "blue", x: 2400, y: 900, w: 200, h: 120, z: 2, pinned: false, createdAt: now, updatedAt: now },
    ];
  });
  await page.goto("/");
  const board = page.locator('[data-wid="notes"] .notes-board');
  const lh = async (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).lineHeight);
  const preview = await lh('[data-wid="notes"] .note-body .md p');
  await page.locator('[data-wid="notes"] .note').first().click();
  const edit = await lh('[data-wid="notes"] .note-src');
  expect(preview).toBe(edit);
  await page.mouse.click(5, 600);
  // The far note keeps its place (not squeezed onto the right edge) and is reached by panning.
  expect(await board.evaluate((e) => e.scrollWidth)).toBeGreaterThan(2400);
  const box = (await board.boundingBox())!;
  const far = page.locator('[data-wid="notes"] .note', { hasText: "far away" });
  // The far note keeps its own place on the board (not squeezed onto the right edge).
  expect(await far.evaluate((e) => (e as HTMLElement).offsetLeft)).toBe(2400);
  // Pan straight to it: drag from where it is towards the board's top left.
  const pan = async (dx: number, dy: number) => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(box.x + box.width / 2 - dx, box.y + box.height / 2 - dy, { steps: 6 });
    await page.mouse.up({ button: "middle" });
  };
  for (let i = 0; i < 6; i++) await pan(400, 160);
  const s = await board.evaluate((e) => ({ l: e.scrollLeft, t: e.scrollTop }));
  expect(s.l).toBeGreaterThan(2000);
  expect(s.t).toBeGreaterThan(800);
  const fb = (await far.boundingBox())!;
  expect(fb.x).toBeGreaterThan(box.x - 200);
  // Unlimited: the board keeps going past the furthest note.
  await pan(800, 0);
  expect(await board.evaluate((e) => e.scrollLeft)).toBeGreaterThan(s.l + 700);
});

test("Quick links: a link without a group", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await putDoc(page, "layout", (l) => { (l.widgets as W[]).find((w) => w.id === "quicklinks")!.visible = true; });
  await page.goto("/");
  const ql = page.getByRole("region", { name: "Quick links" });
  await ql.getByRole("button", { name: "Add link" }).click();
  const dlg = page.getByRole("dialog", { name: "Add link" });
  await dlg.getByLabel("URL").fill("example.com");
  await dlg.getByLabel(/^Name/).fill("Loose");
  await dlg.getByLabel(/^Name/).press("Enter");
  await ql.getByRole("button", { name: "Done editing links" }).click();
  await expect(ql.getByRole("link", { name: "Loose" })).toHaveAttribute("href", "https://example.com");
  await expect(ql.locator(".label")).toHaveCount(0); // no group heading
  await expect.poll(async () => (await getDoc(page, "quicklinks")).groups[0]?.loose).toBe(true);
});

test("Whiteboard tab: dot grid, edge to edge, pans with Shift + right drag", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await page.getByRole("tablist", { name: "Boards" }).getByRole("button", { name: "Add tab" }).click();
  await page.locator(".popover").getByRole("button", { name: /^Whiteboard/ }).click();
  await page.keyboard.press("Enter");
  const wrap = page.locator(".board-wrap.whiteboard");
  await expect(wrap).toBeVisible();
  const bg = await page.locator(".board-wrap.whiteboard .board").evaluate((e) => getComputedStyle(e).backgroundImage);
  expect(bg).toContain("radial-gradient");
  const b = (await page.locator(".board").boundingBox())!;
  expect(b.x).toBe(0);
  expect(b.width).toBeGreaterThan(1600);
  await page.keyboard.down("Shift");
  await page.mouse.move(800, 500);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(400, 300, { steps: 6 });
  await page.mouse.up({ button: "right" });
  await page.keyboard.up("Shift");
  const s = await wrap.evaluate((e) => ({ l: e.scrollLeft, t: e.scrollTop }));
  expect(s.l).toBeGreaterThan(300);
  expect(s.t).toBeGreaterThan(150);
  await expect.poll(async () => (await getDoc(page, "layout")).tabs?.some((t: { kind?: string }) => t.kind === "whiteboard")).toBe(true);
});

test("scrolling the page with the wheel over a panel keeps working", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 300 });
  // A panel that scrolls by itself (a note far down the Sticky notes board): once it reaches its end the
  // page must take over. With overscroll-behavior "contain" the wheel was swallowed there.
  await putDoc(page, "notes", (n) => {
    const now = new Date().toISOString();
    n.notes = [{ id: "low", widgetId: "notes", body: "low", color: "yellow", x: 16, y: 500, w: 200, h: 120, z: 1, pinned: false, createdAt: now, updatedAt: now }];
  });
  await page.goto("/");
  await page.locator('[data-wid="notes"] .note').waitFor();
  const y0 = await page.evaluate(() => {
    const r = document.querySelector('[data-wid="notes"]')!.getBoundingClientRect();
    window.scrollTo(0, r.top + window.scrollY - 60);
    return window.scrollY;
  });
  const room = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight - window.scrollY);
  expect(room).toBeGreaterThan(120);
  const over = page.locator('[data-wid="notes"] .notes-board');
  const b = (await over.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(200, b.height / 2));
  for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(60); }
  // With a mouse the notes board moves only by panning, so the wheel scrolls the page.
  expect(await over.evaluate((e) => e.scrollTop)).toBe(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y0 + 60);
});
