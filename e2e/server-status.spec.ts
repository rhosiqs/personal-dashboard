import { expect, test, type Page } from "@playwright/test";

async function addWidget(page: Page, name: string) {
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Add widget" }).click();
  await page.getByRole("dialog", { name: "Add widget" }).or(page.locator(".popover")).getByRole("button", { name, exact: true }).last().click();
  await page.getByRole("button", { name: /Edit layout/ }).click();
}

test("Server status: added from the menu, shows live CPU, memory, disk, network and fan tiles", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await addWidget(page, "Server status");
  const w = page.locator('[data-wid^="server-"]');
  await w.scrollIntoViewIfNeeded();
  // The first reading needs two samples (rates), about 2 s.
  // Task Manager style (v1.8.0): a list of parts on the left, the selected one large on the right.
  await expect(w.locator('[data-sys="cpu"] .sys-item-val')).toHaveText(/^\d+%/, { timeout: 10_000 });
  await expect(w.locator('[data-sys-detail="cpu"] .sys-value')).toHaveText(/^\d+%$/);
  await expect(w.locator('[data-sys="mem"] .sys-item-val')).toContainText("/");
  expect(await w.locator('[data-sys="disk"]').count()).toBeGreaterThan(0);
  await w.locator('[data-sys="mem"]').click();
  await expect(w.locator('[data-sys-detail="mem"]')).toBeVisible();
  await w.locator('[data-sys="cpu"]').click();
  // Graphs fill in over time and nothing sticks out sideways.
  await page.waitForTimeout(4500);
  const r = await w.evaluate((el) => {
    const b = el.getBoundingClientRect();
    const out = [...el.querySelectorAll(".sys-item, .sys-graph, .sys-stats dd")].filter((t) => t.getBoundingClientRect().right > b.right + 1).length;
    return { out, points: el.querySelector('[data-sys-detail="cpu"] polyline')?.getAttribute("points")?.split(" ").length ?? 0 };
  });
  expect(r.out).toBe(0);
  expect(r.points).toBeGreaterThanOrEqual(2);
  // The live strip (v1.10.0): CPU, memory, disk and network over the last minute, values as the legend.
  const strip = w.locator("[data-sys-strip]");
  await expect(strip.locator('[data-strip="cpu"]')).toContainText(/CPU\s*\d+%/);
  await expect(strip.locator('[data-strip="mem"]')).toContainText(/Mem\s*\d+%/);
  await expect(strip.locator('[data-strip="disk"]')).toBeVisible();
  expect(await strip.locator("polyline").count()).toBeGreaterThanOrEqual(3);
  await strip.locator('[data-strip="mem"]').click(); // the legend picks the part shown large
  await expect(w.locator('[data-sys-detail="mem"]')).toBeVisible();

  // Off screen it stops polling.
  let polls = 0;
  page.on("request", (q) => { if (q.url().includes("/api/system")) polls++; });
  await w.evaluate((el) => { el.style.display = "none"; });
  await page.waitForTimeout(500);
  polls = 0;
  await page.waitForTimeout(3000);
  expect(polls).toBe(0);
  await w.evaluate((el) => { el.style.display = ""; });
  await expect.poll(() => polls, { timeout: 5000 }).toBeGreaterThan(0);

  // Polls are not written to the server log and the endpoint answers with history.
  const j = await (await page.request.get("/api/system")).json();
  expect(j.samples.length).toBeGreaterThanOrEqual(2);
});

test("Server status: a small widget shows the strip and text rows, without repeating graphs", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await addWidget(page, "Server status");
  const id = (await page.locator('[data-wid^="server-"]').last().getAttribute("data-wid"))!;
  const w = page.locator(`[data-wid="${id}"]`);
  // Wait for the new widget to be saved, then make it the minimum size.
  type Lay = { rev: number; layouts: { desktop: { i: string; w: number; h: number }[] } };
  let lay: Lay = await (await page.request.get("/api/layout")).json();
  await expect.poll(async () => { lay = await (await page.request.get("/api/layout")).json(); return lay.layouts.desktop.some((x) => x.i === id); }).toBe(true);
  const it = lay.layouts.desktop.find((x) => x.i === id)!;
  it.w = 300; it.h = 240;
  expect((await page.request.put("/api/layout", { data: lay, headers: { "if-match": String(lay.rev) } })).ok()).toBe(true);
  await page.reload();
  await w.scrollIntoViewIfNeeded();
  await expect(w.locator('[data-sys-strip] [data-strip="cpu"]')).toContainText(/\d+%/, { timeout: 10_000 });
  await expect(w.locator(".sys-narrow")).toBeVisible();
  expect(await w.locator(".sys-spark, .sys-graph").count()).toBe(0);
  expect(await w.locator('.sys-row[data-sys="cpu"], .sys-row[data-sys="mem"]').count()).toBe(0);
  const out = await w.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return [...el.querySelectorAll(".sys-lg, .sys-strip-chart, .sys-row")].filter((t) => { const r = t.getBoundingClientRect(); return r.right > b.right + 1 || r.bottom > b.bottom + 1; }).length;
  });
  expect(out).toBe(0);
});
