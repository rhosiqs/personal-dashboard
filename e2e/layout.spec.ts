import { expect, test, type Page } from "@playwright/test";
import { defaultLayout } from "../packages/shared/src/defaults";

type Box = { id: string; x: number; y: number; w: number; h: number };

async function boxes(page: Page): Promise<Box[]> {
  return page.$$eval(".board .widget", (els) => els.map((el) => {
    const r = el.getBoundingClientRect();
    return { id: el.getAttribute("data-wid")!, x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height };
  }));
}
const overlapping = (b: Box[]) => {
  const out: string[] = [];
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
    const a = b[i], c = b[j];
    if (a.x < c.x + c.w - 0.5 && c.x < a.x + a.w - 0.5 && a.y < c.y + c.h - 0.5 && c.y < a.y + a.h - 0.5) out.push(`${a.id}/${c.id}`);
  }
  return out;
};
async function expectTidy(page: Page) {
  const b = await boxes(page);
  expect(b.length).toBeGreaterThan(5);
  expect(overlapping(b)).toEqual([]);
  const vw = await page.evaluate(() => document.documentElement.clientWidth);
  for (const x of b) expect(x.x + x.w, `${x.id} past the right edge`).toBeLessThanOrEqual(vw + 0.5);
  const sw = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(sw.s, "horizontal scroll").toBeLessThanOrEqual(sw.c);
}
async function putLayout(page: Page, fn: (l: ReturnType<typeof defaultLayout>) => void) {
  const cur = await (await page.request.get("/api/layout")).json();
  const l = defaultLayout();
  fn(l);
  const r = await page.request.put("/api/layout", { data: l, headers: { "if-match": String(cur.rev) } });
  expect(r.ok()).toBe(true);
}
async function serverLayout(page: Page) { return (await page.request.get("/api/layout")).json(); }

test.beforeEach(async ({ page }) => { await putLayout(page, () => undefined); });

for (const [w, h] of [[1920, 1080], [1600, 900], [1440, 900], [1366, 768], [1280, 800], [1200, 800], [1024, 768], [900, 1000], [800, 1000], [700, 1000], [390, 844]]) {
  test(`no overlap, nothing past the right edge, no sideways scroll at ${w}×${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/");
    await expect(page.locator(".board .widget").first()).toBeVisible();
    await page.waitForTimeout(300);
    await expectTidy(page);
  });
}

test("a saved layout with an overlap and a widget past the edge is repaired on load", async ({ page }) => {
  await putLayout(page, (l) => {
    const d = l.layouts.desktop;
    Object.assign(d.find((i) => i.i === "notes")!, { x: 400, y: 600 });      // over Project status / Journal
    Object.assign(d.find((i) => i.i === "notebook")!, { x: 1500 });          // past the right edge
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await expect(page.locator(".board .widget").first()).toBeVisible();
  await page.waitForTimeout(1200); // repair is saved after the layout debounce
  await expectTidy(page);
  const saved = await serverLayout(page);
  const notebook = saved.layouts.desktop.find((i: Box & { i: string }) => i.i === "notebook");
  expect(notebook.x + notebook.w).toBeLessThanOrEqual(1896);
});

async function editMode(page: Page) {
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await expect(page.locator(".board.editing")).toBeVisible();
}

test("dropping a widget onto another moves it to the nearest free spot", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await editMode(page);
  const head = page.locator('[data-wid="timer"] .w-head');
  const target = page.locator('[data-wid="tasks"]');
  const hb = (await head.boundingBox())!, tb = (await target.boundingBox())!;
  await page.mouse.move(hb.x + 60, hb.y + 20);
  await page.mouse.down();
  await page.mouse.move(tb.x + 100, tb.y + 100, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expectTidy(page);
});

test("resize works from any edge, with the matching cursor", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await editMode(page);
  const el = page.locator('[data-wid="journal"]');
  const before = (await el.boundingBox())!;
  // Left edge: grab the border itself, drag left into free space? Journal's left neighbour is Month, so drag right (shrink).
  await page.mouse.move(before.x + 1, before.y + before.height / 2);
  const cursor = await page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, [before.x + 1, before.y + before.height / 2]);
  expect(cursor).toMatch(/resize/);
  await page.mouse.down();
  await page.mouse.move(before.x + 41, before.y + before.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const afterLeft = (await el.boundingBox())!;
  expect(Math.round(afterLeft.x - before.x)).toBeGreaterThanOrEqual(36);
  expect(Math.round(before.width - afterLeft.width)).toBeGreaterThanOrEqual(36);
  // Top edge: shrink from the top.
  await page.mouse.move(afterLeft.x + afterLeft.width / 2, afterLeft.y + 1);
  await page.mouse.down();
  await page.mouse.move(afterLeft.x + afterLeft.width / 2, afterLeft.y + 41, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const afterTop = (await el.boundingBox())!;
  expect(Math.round(afterTop.y - afterLeft.y)).toBeGreaterThanOrEqual(36);
  // Right edge: Notebook / Sticky notes already reach the right margin, so they cannot be pushed; the resize stops.
  await page.mouse.move(afterTop.x + afterTop.width - 1, afterTop.y + afterTop.height / 2);
  await page.mouse.down();
  await page.mouse.move(afterTop.x + afterTop.width + 300, afterTop.y + afterTop.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expectTidy(page);
  const saved = await serverLayout(page);
  const j = saved.layouts.desktop.find((i: { i: string }) => i.i === "journal");
  expect(j.x).toBeGreaterThan(400);
  expect(j.x + j.w).toBe(920);
});

const item = (l: { layouts: { desktop: (Box & { i: string })[] } }, id: string) => l.layouts.desktop.find((i) => i.i === id)!;

test("resizing into a widget pushes it (right and down), and the pushed positions are saved", async ({ page }) => {
  await putLayout(page, (l) => {
    // Make room on the right so a push to the right is possible.
    Object.assign(l.layouts.desktop.find((i) => i.i === "notebook")!, { w: 760 });
    Object.assign(l.layouts.desktop.find((i) => i.i === "notes")!, { w: 760 });
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await editMode(page);
  const journal = page.locator('[data-wid="journal"]');
  let b = (await journal.boundingBox())!;
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width + 120, b.y + b.height / 2, { steps: 10 });
  // Live: Sticky notes already moves while the pointer is down.
  const notesLive = (await page.locator('[data-wid="notes"]').boundingBox())!;
  expect(notesLive.x).toBeGreaterThan(936 + 100);
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expectTidy(page);
  let saved = await serverLayout(page);
  expect(item(saved, "journal").x + item(saved, "journal").w).toBe(1040);
  expect(item(saved, "notes").x).toBe(1056);
  expect(item(saved, "notebook").x).toBe(936); // not in Journal's way: stays
  // Down: Tasks grows 100 px and pushes Project status and Journal down.
  const tasks = page.locator('[data-wid="tasks"]');
  b = (await tasks.boundingBox())!;
  const projBefore = item(saved, "projects").y, journalBefore = item(saved, "journal").y;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 1);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height + 100, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expectTidy(page);
  saved = await serverLayout(page);
  expect(item(saved, "projects").y).toBe(projBefore + 100);
  expect(item(saved, "journal").y).toBe(journalBefore + 100);
});

test("resize handles stay on the widget after a drag and keep working", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await editMode(page);
  const head = page.locator('[data-wid="timer"] .w-head');
  const target = page.locator('[data-wid="tasks"]');
  const hb = (await head.boundingBox())!, tb = (await target.boundingBox())!;
  await page.mouse.move(hb.x + 60, hb.y + 20);
  await page.mouse.down();
  await page.mouse.move(tb.x + 100, tb.y + 100, { steps: 12 });
  await page.mouse.move(tb.x + 140, tb.y + 300, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  // Every widget's handle box matches the widget exactly.
  const pairs = await page.$$eval(".board .widget", (els) => els.map((el) => {
    const id = el.getAttribute("data-wid")!;
    const w = el.getBoundingClientRect();
    return { id, w: [w.left, w.top, w.width, w.height] };
  }));
  const boxesH = await page.$$eval(".rh-box", (els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }));
  for (const p of pairs) expect(boxesH.some((h) => h.every((v, k) => Math.abs(v - p.w[k]) < 1)), `${p.id} handles`).toBe(true);
  // And the moved widget can still be resized from its bottom-right grip.
  const timer = page.locator('[data-wid="timer"]');
  const t0 = (await timer.boundingBox())!;
  await page.mouse.move(t0.x + t0.width - 2, t0.y + t0.height - 2);
  await page.mouse.down();
  await page.mouse.move(t0.x + t0.width + 38, t0.y + t0.height + 38, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const t1 = (await timer.boundingBox())!;
  // Height grows (Calendar and Month are pushed down). Width cannot: the row to the right already reaches the right margin.
  expect(t1.height).toBeGreaterThan(t0.height + 20);
  expect(Math.abs(t1.width - t0.width)).toBeLessThan(1);
  await expectTidy(page);
});

test("dashboard full screen: top-bar button and F11 toggle it, no page scrollbars, wheel still scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("/");
  await expect(page.locator(".board .widget").first()).toBeVisible();
  await page.getByRole("button", { name: "Full screen (F11)" }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(page.locator("html.page-fs")).toHaveCount(1);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarWidth)).toBe("none");
  const vw = await page.evaluate(() => ({ c: document.documentElement.clientWidth, i: window.innerWidth }));
  expect(vw.c).toBe(vw.i); // no vertical scrollbar takes width
  await expectTidy(page);
  await page.mouse.move(640, 300);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.keyboard.press("F11");
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(page.locator("html.page-fs")).toHaveCount(0);
  await page.keyboard.press("F11");
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
});
