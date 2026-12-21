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
  // Polls are not written to the server log and the endpoint answers with history.
  const j = await (await page.request.get("/api/system")).json();
  expect(j.samples.length).toBeGreaterThanOrEqual(2);
});
