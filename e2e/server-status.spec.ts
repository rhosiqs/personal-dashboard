import { expect, test, type Page } from "@playwright/test";

async function addWidget(page: Page, name: string) {
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Add widget" }).click();
  await page.getByRole("dialog", { name: "Add widget" }).or(page.locator(".popover")).getByRole("button", { name, exact: true }).last().click();
  await page.getByRole("button", { name: /Edit layout/ }).click();
}

test("Server status: added from the menu, shows every part at once with its own live graph", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await addWidget(page, "Server status");
  const w = page.locator('[data-wid^="server-"]');
  await w.scrollIntoViewIfNeeded();
  // The first reading needs two samples (rates), about 2 s.
  // Resource Monitor style (v1.11.0): every part at once, each with its own graph; nothing to click through.
  await expect(w.locator('[data-sys-cell="cpu"] .sys-cell-val')).toHaveText(/^\d+%/, { timeout: 10_000 });
  await expect(w.locator('[data-sys-cell="mem"] .sys-cell-val')).toContainText("/");
  const cells = w.locator("[data-sys-cell]");
  const n = await cells.count();
  expect(n).toBeGreaterThanOrEqual(3); // CPU, memory and at least one disk
  expect(await w.locator('[data-sys="disk"]').count()).toBeGreaterThan(0);
  expect(await w.locator("[data-sys-strip]").count()).toBe(0); // no strip repeating the cells
  // Graphs fill in over time; every cell is fully inside the widget, with no scrolling needed.
  await page.waitForTimeout(3000);
  const r = await w.evaluate((el) => {
    const b = el.querySelector(".w-body")!.getBoundingClientRect();
    const cs = [...el.querySelectorAll("[data-sys-cell]")];
    return {
      outside: cs.filter((c) => { const r = c.getBoundingClientRect(); return r.right > b.right + 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1; }).length,
      graphs: cs.filter((c) => (c.querySelector("polyline")?.getAttribute("points")?.split(" ").length ?? 0) >= 2).length,
    };
  });
  expect(r.outside).toBe(0);
  expect(r.graphs).toBe(n);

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
