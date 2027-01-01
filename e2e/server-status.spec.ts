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
  // Resource Monitor style (v1.11.0): every part at once, each with its own graph.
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

test("Server status: a click opens details; CPU and memory list the processes only while open", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await addWidget(page, "Server status");
  const w = page.locator('[data-wid^="server-"]').last();
  await w.scrollIntoViewIfNeeded();
  await expect(w.locator('[data-sys-cell="cpu"]')).toBeVisible({ timeout: 10_000 });
  let polls = 0;
  page.on("request", (q) => { if (q.url().endsWith("/api/system/processes")) polls++; });

  // Anywhere on the cell, not only its title.
  await w.locator('[data-sys-cell="cpu"] .sys-graph').click();
  const d = page.getByRole("dialog", { name: "CPU" });
  await expect(d.getByRole("group", { name: "Load per thread" }).locator(".sys-meter").first()).toBeVisible();
  const cell = (row: number, col: string) => d.locator("tbody tr").nth(row).locator(`[data-col="${col}"]`);
  await expect(cell(0, "cpu")).toHaveText(/^\d+\.\d$/, { timeout: 5000 }); // "…" until the second reading
  const column = (col: string) => d.locator(`tbody [data-col="${col}"]`).allTextContents();
  const cpu = (await column("cpu")).map(Number);
  expect(cpu).toEqual([...cpu].sort((a, b) => b - a));

  // Sort by another column and back the other way, filter, and find the server itself.
  await d.getByRole("button", { name: "PID" }).click();
  await expect(d.locator('th[data-col="pid"]')).toHaveAttribute("aria-sort", "ascending");
  const pids = (await column("pid")).map(Number);
  expect(pids).toEqual([...pids].sort((a, b) => a - b));
  await d.getByRole("button", { name: "PID" }).click();
  await expect(d.locator('th[data-col="pid"]')).toHaveAttribute("aria-sort", "descending");
  await d.getByLabel("Filter processes").fill("node");
  for (const n of await column("name")) expect(n).toContain("node");
  await d.getByLabel("Filter processes").fill("no such process");
  await expect(d.getByText("No process matches.")).toBeVisible();

  // Nothing spills sideways, and closing it (Esc) stops the reading.
  expect(await d.evaluate((e) => { const b = e.querySelector(".d-body")!; return b.scrollWidth - b.clientWidth; })).toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  polls = 0;
  await page.waitForTimeout(2600);
  expect(polls).toBe(0);

  // Keyboard: the title is a button. Memory starts sorted by memory.
  await w.locator('[data-sys-cell="mem"] button').focus();
  await page.keyboard.press("Enter");
  const m = page.getByRole("dialog", { name: "Memory" });
  await expect(m.locator('th[data-col="mem"]')).toHaveAttribute("aria-sort", "descending", { timeout: 5000 });
  await page.keyboard.press("Escape");

  // Disks have no process list.
  polls = 0;
  await w.locator('[data-sys="disk"]').first().click();
  await expect(page.getByRole("dialog").getByText("Read and write, last minute")).toBeVisible();
  expect(polls).toBe(0);
  await page.keyboard.press("Escape");
});

test("Server status: on a phone the legend opens details that fit the screen", async ({ page }) => {
  // A busy server's list, whatever runs on this machine.
  const rows = Array.from({ length: 150 }, (_, i) => ({ pid: 1000 + i, user: "demo", name: `process-${i}`, cpu: i % 7, mem: i * 1e6, time: i * 100 }));
  await page.route("**/api/system/processes", (r) => r.fulfill({ json: { intervalMs: 2000, ready: true, total: 320, kernelIdle: 170, rows } }));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await addWidget(page, "Server status");
  await expect(page.locator('[data-wid^="server-"]').last()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const w = page.locator('[data-wid^="server-"]').last();
  await expect(page.locator(".board.phone")).toBeVisible();
  await w.scrollIntoViewIfNeeded(); // off screen it reads nothing
  await w.locator('[data-strip="cpu"]').click({ timeout: 10_000 });
  const d = page.getByRole("dialog", { name: "CPU" });
  await expect(d.locator("tbody tr").first()).toBeVisible({ timeout: 5000 });
  const r = await d.evaluate((e) => {
    const b = e.querySelector(".d-body")!, box = e.querySelector(".sys-procs")!.getBoundingClientRect(), t = e.querySelector("table")!.getBoundingClientRect();
    return { spill: b.scrollWidth - b.clientWidth, cut: t.bottom - box.bottom, scrolls: b.scrollHeight > b.clientHeight };
  });
  expect(r.spill).toBeLessThanOrEqual(0);
  expect(r.cut).toBeLessThanOrEqual(1); // the list is laid out in full; the dialog scrolls as one
  await expect(d.locator('th[data-col="user"]')).toBeHidden();
  await expect(d.getByText("320 processes, 170 idle kernel threads not listed")).toBeVisible();
  await expect(d.locator("tbody tr")).toHaveCount(100);
  await d.getByRole("button", { name: "Show all 150" }).click();
  await expect(d.locator("tbody tr")).toHaveCount(150);
  // Scrolled down, the column names stay at the very top, with no row showing above them.
  const gap = await d.evaluate((e) => {
    const b = e.querySelector(".d-body")!;
    b.scrollTop = b.scrollHeight;
    return e.querySelector("th")!.getBoundingClientRect().top - b.getBoundingClientRect().top;
  });
  expect(Math.abs(gap)).toBeLessThanOrEqual(1);
  await d.getByRole("button", { name: "Close CPU details" }).click();
  await expect(d).toHaveCount(0);
});
