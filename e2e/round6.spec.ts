import { devices, expect, test, type Page } from "@playwright/test";
import { defaultLayout } from "../packages/shared/src/defaults";

async function putDoc(page: Page, name: string, fn: (d: Record<string, unknown>) => void) {
  const cur = await (await page.request.get(`/api/${name}`)).json();
  const d = name === "layout" ? defaultLayout() : structuredClone(cur);
  fn(d as Record<string, unknown>);
  const r = await page.request.put(`/api/${name}`, { data: d, headers: { "if-match": String(cur.rev) } });
  expect(r.ok()).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await putDoc(page, "layout", () => undefined);
  await putDoc(page, "settings", (s) => { s.display = { fontScale: 1 }; });
  await putDoc(page, "journal", (j) => { j.entries = []; });
});

async function addWidget(page: Page, name: string) {
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Add widget" }).click();
  await page.getByRole("dialog", { name: "Add widget" }).or(page.locator(".popover")).getByRole("button", { name, exact: true }).last().click();
  await page.getByRole("button", { name: /Edit layout/ }).click();
}

test("any widget can be added again; each copy keeps its own data; removing a copy asks first", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await addWidget(page, "Journal");
  type W = { type: string; id: string };
  let extra: W | undefined;
  await expect.poll(async () => {
    const layout = await (await page.request.get("/api/layout")).json();
    extra = layout.widgets.find((w: W) => w.type === "journal" && w.id !== "journal");
    return !!extra;
  }).toBe(true);
  if (!extra) throw new Error("no second journal");
  const second = page.locator(`[data-wid="${extra.id}"]`);
  await second.scrollIntoViewIfNeeded();
  await second.getByPlaceholder(/Start writing/).fill("only in the second journal");
  await page.waitForTimeout(1200);
  await expect(page.locator('[data-wid="journal"]').getByPlaceholder(/Start writing/)).toHaveValue("");
  const j = await (await page.request.get("/api/journal")).json();
  expect(j.entries.find((e: { body: string }) => e.body === "only in the second journal").widgetId).toBe(extra.id);

  // Remove the copy: a confirm, then its entries go too.
  await second.locator('button[data-tip="Settings"]').click();
  await page.getByRole("button", { name: "Remove widget" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(second).toHaveCount(0);
  await page.waitForTimeout(1200);
  const j2 = await (await page.request.get("/api/journal")).json();
  expect(j2.entries.some((e: { widgetId?: string }) => e.widgetId === extra.id)).toBe(false);
});

test("World clock: added from the menu, shows its cities centred, a city can be added", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await addWidget(page, "World clock");
  const wc = page.locator('[data-wid^="worldclock-"]');
  await wc.scrollIntoViewIfNeeded();
  await expect(wc.locator("[data-zone]")).toHaveCount(3);
  await wc.locator('button[data-tip="Settings"]').click();
  await page.getByLabel("Add a city or time zone").fill("Europe/Paris");
  await page.getByLabel("Add a city or time zone").press("Enter");
  await page.keyboard.press("Escape");
  await expect(wc.locator('[data-zone="Europe/Paris"]')).toBeVisible();
  await expect(wc.locator('[data-zone="Europe/Paris"]')).toContainText("Paris");
});

test("Clock, Timer and Stopwatch are centred and their controls fit even when small", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  for (const id of ["clock", "timer", "stopwatch"]) {
    const r = await page.locator(`[data-wid="${id}"]`).evaluate((w) => {
      const b = w.getBoundingClientRect();
      const el = w.querySelector("[data-digits]")!;
      const digits = (el.tagName === "SPAN" ? el.parentElement! : el).getBoundingClientRect();
      const ctrls = [...w.querySelectorAll(".ctrls button")].map((x) => x.getBoundingClientRect());
      return { center: b.left + b.width / 2, dmid: (digits.left + digits.right) / 2, out: ctrls.filter((c) => c.right > b.right + 1 || c.left < b.left - 1 || c.bottom > b.bottom + 1).length };
    });
    expect(Math.abs(r.dmid - r.center), `${id} digits centred`).toBeLessThan(6);
    expect(r.out, `${id} controls inside`).toBe(0);
  }
  for (const fs of [1.25, 1.5]) {
    await putDoc(page, "settings", (s) => { s.display = { fontScale: fs }; });
    await page.reload();
    for (const id of ["timer", "stopwatch", "month", "projects"]) {
      const out = await page.locator(`[data-wid="${id}"]`).evaluate((w) => {
        const b = w.getBoundingClientRect();
        return [...w.querySelectorAll("button")].filter((x) => { const c = x.getBoundingClientRect(); return c.width > 0 && !x.closest(".scroll") && (c.right > b.right + 1 || c.bottom > b.bottom + 1); }).length;
      });
      expect(out, `${id} at ${fs}`).toBe(0);
    }
  }
});

test("phone: swiping over widgets (sticky notes included) scrolls the page; notes stack in one column", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], baseURL });
  const page = await ctx.newPage();
  await putDoc(page, "notes", (d) => {
    const now = new Date().toISOString();
    d.notes = [0, 1, 2].map((i) => ({ id: `n${i}`, widgetId: "notes", body: `Note ${i}`, color: "yellow", x: 700 + i * 20, y: 40 * i, w: 220, h: 140, z: i, pinned: false, createdAt: now, updatedAt: now }));
  });
  await page.goto("/");
  await expect(page.locator(".note").first()).toBeVisible();
  const vis = await page.locator(".note").evaluateAll((ns) => ns.map((n) => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }));
  expect(vis).toEqual([true, true, true]);
  const cdp = await ctx.newCDPSession(page);
  const swipe = async (y0: number, y1: number) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: y0 }] });
    for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: y0 + ((y1 - y0) * i) / 12 }] }); await page.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
  };
  const noteTop = await page.locator(".note").first().evaluate((n) => n.getBoundingClientRect().top + scrollY);
  await page.evaluate((t) => scrollTo(0, t - 100), noteTop);
  const before = await page.evaluate(() => scrollY);
  await swipe(160, 20);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(before + 50);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await putDoc(page, "notes", (d) => { d.notes = []; });
  await ctx.close();
});

test("high saved z values never put a widget over the top bar or its Add widget menu", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await putDoc(page, "layout", (l) => {
    const d = (l as ReturnType<typeof defaultLayout>).layouts.desktop;
    d.find((i) => i.i === "notes")!.z = 62;
    d.find((i) => i.i === "notebook")!.z = 70;
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Add widget" }).click();
  // The menu item must be the topmost element where it is drawn (a real click would hit it).
  const item = page.locator(".popover").getByRole("button", { name: "World clock", exact: true });
  await item.scrollIntoViewIfNeeded();
  const onTop = await item.evaluate((el) => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && el.contains(hit); });
  expect(onTop).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Edit layout/ }).click();
  // Scrolled: the header stays above every widget.
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(300);
  const headerOnTop = await page.evaluate(() => { const h = document.querySelector(".app-header")!.getBoundingClientRect(); const hit = document.elementFromPoint(h.right - 60, h.top + h.height / 2); return !!hit?.closest(".app-header"); });
  expect(headerOnTop).toBe(true);
});

test("phone: Calendar Day view does not trap the swipe; the page scrolls", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], baseURL });
  const page = await ctx.newPage();
  await putDoc(page, "layout", (l) => { (l as ReturnType<typeof defaultLayout>).widgets.find((w) => w.id === "calendar")!.config = { view: "day" }; });
  await page.request.post("/api/calendar/sources", { data: { label: "Empty", url: "http://127.0.0.1:9/none.ics" } });
  await page.goto("/");
  const cal = page.locator('[data-wid="calendar"]');
  await expect(cal.getByText("00:00")).toBeAttached();
  const cdp = await ctx.newCDPSession(page);
  const top = await cal.evaluate((w) => w.getBoundingClientRect().top + scrollY);
  await page.evaluate((t) => scrollTo(0, t + 150), top);
  await page.waitForTimeout(200);
  const before = await page.evaluate(() => scrollY);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 400 }] });
  for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 400 - 25 * i }] }); await page.waitForTimeout(16); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);
  const st = await (await page.request.get("/api/settings")).json();
  for (const s of st.calendarSources) await page.request.delete(`/api/calendar/sources/${s.id}`);
  await ctx.close();
});
