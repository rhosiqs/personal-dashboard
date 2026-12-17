import { expect, test, type Page } from "@playwright/test";
import { defaultLayout } from "../packages/shared/src/defaults";

async function putLayout(page: Page, fn: (l: ReturnType<typeof defaultLayout>) => void) {
  const cur = await (await page.request.get("/api/layout")).json();
  const l = defaultLayout();
  fn(l);
  const r = await page.request.put("/api/layout", { data: l, headers: { "if-match": String(cur.rev) } });
  expect(r.ok()).toBe(true);
}
const fontPx = (page: Page, sel: string) => page.locator(sel).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

test.beforeEach(async ({ page }) => { await putLayout(page, () => undefined); });

test("Clock, Timer and Stopwatch digits grow with the widget; seconds use the accent colour", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const clockDigits = '[data-wid="clock"] [data-digits]';
  await expect(page.locator(clockDigits).first()).toBeVisible();
  const small = await fontPx(page, clockDigits);
  const timerSmall = await fontPx(page, '[data-wid="timer"] [data-digits]');
  const swSmall = await fontPx(page, '[data-wid="stopwatch"] [data-digits]');
  await putLayout(page, (l) => {
    const d = l.layouts.desktop;
    Object.assign(d.find((i) => i.i === "clock")!, { w: 560, h: 340 });
    Object.assign(d.find((i) => i.i === "timer")!, { y: 380, w: 360, h: 300 });
    Object.assign(d.find((i) => i.i === "stopwatch")!, { x: 24, y: 696, w: 360, h: 300 });
    Object.assign(d.find((i) => i.i === "calendar")!, { y: 1012 });
    Object.assign(d.find((i) => i.i === "month")!, { y: 1328 });
  });
  await page.reload();
  await expect(page.locator(clockDigits).first()).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await fontPx(page, clockDigits)).toBeGreaterThan(small * 1.5);
  expect(await fontPx(page, '[data-wid="timer"] [data-digits]')).toBeGreaterThan(timerSmall * 1.5);
  expect(await fontPx(page, '[data-wid="stopwatch"] [data-digits]')).toBeGreaterThan(swSmall * 1.5);
  // Digits stay inside their widget.
  for (const id of ["clock", "timer", "stopwatch"]) {
    const over = await page.locator(`[data-wid="${id}"]`).evaluate((w) => {
      const r = w.getBoundingClientRect();
      const d = (w.querySelector("[data-digits]")!.parentElement as HTMLElement).getBoundingClientRect();
      return d.right > r.right + 0.5 || d.bottom > r.bottom + 0.5;
    });
    expect(over, `${id} digits overflow`).toBe(false);
  }
  await expect(page.locator('[data-wid="clock"]')).toContainText(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\. (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}\b/);
  const colours = await page.$$eval(".secs", (els) => [...new Set(els.map((e) => getComputedStyle(e).color))]);
  expect(colours.length).toBe(1);
  const digitColour = await page.locator('[data-wid="timer"] .digits').evaluate((e) => getComputedStyle(e).color);
  expect(colours[0]).not.toBe(digitColour);
});

test("a small widget's settings open outside it, fully visible", async ({ page }) => {
  await putLayout(page, (l) => { Object.assign(l.layouts.desktop.find((i) => i.i === "clock")!, { w: 300, h: 168 }); });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.getByRole("button", { name: "Clock settings" }).click();
  const pop = page.getByRole("dialog", { name: "Clock settings" });
  await expect(pop).toBeVisible();
  const b = (await pop.boundingBox())!;
  const vw = 1920, vh = 1080;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(vw);
  expect(b.y + Math.min(b.height, vh)).toBeLessThanOrEqual(vh);
  // Its own size, not clipped to the 168 px widget.
  expect(b.height).toBeGreaterThan(200);
  await expect(pop.getByRole("button", { name: "Hide widget" })).toBeInViewport();
});

test("a widget dropped next to a slightly wider neighbour lands there and pushes what it hits", async ({ page }) => {
  await putLayout(page, (l) => {
    const d = l.layouts.desktop;
    Object.assign(d.find((i) => i.i === "clock")!, { w: 420 });             // a little wider than its column
    Object.assign(d.find((i) => i.i === "tasks")!, { x: 460, y: 1016 });   // parked below
  });
  await page.setViewportSize({ width: 1920, height: 1200 });
  await page.goto("/");
  await page.getByRole("button", { name: /Edit layout/ }).click();
  const head = page.locator('[data-wid="tasks"] .w-head');
  await head.scrollIntoViewIfNeeded();
  const hb = (await head.boundingBox())!;
  const clock = (await page.locator('[data-wid="clock"]').boundingBox())!;
  await page.mouse.move(hb.x + 80, hb.y + 20);
  await page.mouse.down();
  await page.mouse.move(clock.x + clock.width + 40 + 80, clock.y + 20, { steps: 20 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  const saved = await (await page.request.get("/api/layout")).json();
  const t = saved.layouts.desktop.find((i: { i: string }) => i.i === "tasks");
  // Push first: Tasks lands where it was dropped, at full size; what it landed on moved out of the way.
  expect(t.y).toBeLessThan(100);
  expect(t.w).toBe(520);
  const all = saved.layouts.desktop.filter((x: { i: string }) => saved.widgets.find((w: { id: string; visible: boolean }) => w.id === x.i)?.visible);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], c = all[j];
    expect(a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h, `${a.i}/${c.i}`).toBe(false);
  }
});

test("Notebook: a new note needs no name, survives a reload, and asks on close", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const nb = page.getByRole("region", { name: "Notebook" });
  await nb.getByRole("button", { name: "New note" }).first().click();
  await expect(nb.getByRole("tab", { name: /Untitled 1/ })).toBeVisible();
  await page.keyboard.type("# Shopping list\nmilk");
  await expect(nb.getByText("Draft saved")).toBeVisible({ timeout: 5000 });
  await page.reload();
  await expect(nb.getByRole("tab", { name: /Untitled 1/ })).toBeVisible();
  await expect(nb.locator(".cm-content")).toContainText("milk");
  await nb.getByRole("button", { name: "Close Untitled 1" }).click();
  const dlg = page.getByRole("dialog", { name: /before closing/ });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByLabel(/File name/)).toHaveValue("shopping-list.md");
  await dlg.getByRole("button", { name: "Save" }).click();
  await expect(nb.locator(".nb-file", { hasText: "shopping-list.md" })).toBeVisible();
  await expect(nb.getByRole("tab", { name: /Untitled 1/ })).toHaveCount(0); // saved and closed
  const idx = await (await page.request.get("/api/notebook")).json();
  const f = idx.files.find((x: { name: string }) => x.name === "shopping-list.md");
  expect(f.draft).toBeUndefined();
  // Discard deletes a draft.
  await nb.getByRole("button", { name: "New note" }).first().click();
  await expect(nb.getByRole("tab", { name: /Untitled/ })).toBeVisible();
  await page.keyboard.type("throwaway");
  await expect(nb.locator(".cm-content")).toContainText("throwaway");
  await expect(nb.getByText("Draft saved")).toBeVisible({ timeout: 5000 });
  await nb.getByRole("button", { name: /Close Untitled/ }).click();
  await page.getByRole("dialog", { name: /before closing/ }).getByRole("button", { name: "Discard" }).click();
  await expect(nb.getByRole("tab", { name: /Untitled/ })).toHaveCount(0);
  const idx2 = await (await page.request.get("/api/notebook")).json();
  expect(idx2.files.some((x: { draft?: boolean }) => x.draft)).toBe(false);
});

test("Journal: type right away, the draft survives a reload, closing asks", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const j = page.getByRole("region", { name: "Journal" });
  await j.getByLabel("New entry (Markdown)").fill("Half a thought");
  await page.waitForTimeout(1600);
  await page.reload();
  await expect(j.getByLabel("New entry (Markdown)")).toHaveValue("Half a thought");
  await expect(j.locator(".j-entry")).toHaveCount(0); // a draft is not an entry yet
  await j.getByRole("button", { name: "Close draft" }).click();
  const dlg = page.getByRole("dialog", { name: /Save this draft/ });
  await dlg.getByLabel("Title (optional)").fill("Idea");
  await dlg.getByRole("button", { name: "Save entry" }).click();
  await expect(j.locator(".j-entry")).toHaveCount(1);
  await expect(j.getByLabel("New entry (Markdown)")).toHaveValue("");
});

test("a large widget dropped into a free area that is too small even at its minimum lands there and pushes the widgets below down", async ({ page }) => {
  await putLayout(page, (l) => {
    const d = l.layouts.desktop;
    const set = (i: string, v: object) => Object.assign(d.find((x) => x.i === i)!, v);
    set("timer", { x: 24, y: 1100 }); set("stopwatch", { x: 212, y: 1100 }); set("calendar", { x: 24, y: 1300 }); set("month", { x: 400, y: 1300 });
    set("tasks", { x: 400, y: 1700 }); set("journal", { x: 24, y: 1700, w: 360 });
    set("projects", { x: 24, y: 440, w: 520 });          // leaves only 232 px above it: less than Notebook's 300 px minimum
    set("notebook", { x: 936, y: 24, w: 960, h: 700 }); set("notes", { x: 600, y: 740, w: 1296, h: 400 });
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.getByRole("button", { name: /Edit layout/ }).click();
  const head = page.locator('[data-wid="notebook"] .w-head');
  const hb = (await head.boundingBox())!;
  await page.mouse.move(hb.x + 100, hb.y + 20);
  await page.mouse.down();
  await page.mouse.move(150, 300, { steps: 25 });
  await expect(page.locator(".drop-ghost")).toBeVisible();
  // Above the sticky top bar while dragging.
  const z = await page.locator('[data-wid="notebook"]').evaluate((e) => Number(getComputedStyle(e).zIndex));
  expect(z).toBeGreaterThan(50);
  await page.mouse.up();
  await page.waitForTimeout(900);
  const saved = await (await page.request.get("/api/layout")).json();
  const it = (i: string) => saved.layouts.desktop.find((x: { i: string }) => x.i === i);
  expect(it("notebook").x).toBeLessThan(200);
  expect(it("notebook").y).toBeLessThan(260);
  expect(it("projects").y).toBeGreaterThanOrEqual(it("notebook").y + it("notebook").h + 16);
  const b = await page.$$eval(".board .widget", (els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }));
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
    const [ax, ay, aw, ah] = b[i], [cx, cy, cw, ch] = b[j];
    expect(ax < cx + cw - 0.5 && cx < ax + aw - 0.5 && ay < cy + ch - 0.5 && cy < ay + ah - 0.5).toBe(false);
  }
});

test("the top bar is small (about 21 px) and its buttons still work", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const h = (await page.locator(".app-header").boundingBox())!.height;
  expect(h).toBeLessThanOrEqual(22);
  for (const name of ["Edit layout", "Full screen (F11)", "Settings"]) {
    const b = (await page.getByRole(name === "Settings" ? "link" : "button", { name, exact: true }).boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(20);
    expect(b.width).toBeGreaterThanOrEqual(24);
  }
  await page.getByRole("button", { name: "Edit layout" }).click();
  await expect(page.getByRole("button", { name: "Add widget" })).toBeVisible();
});
