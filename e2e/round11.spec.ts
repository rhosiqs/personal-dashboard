import { expect, test, type Page } from "@playwright/test";

// v1.9.0 (round 10 list).
async function putDoc(page: Page, name: string, fn: (d: Record<string, unknown>) => void) {
  const cur = await (await page.request.get(`/api/${name}`)).json();
  const d = structuredClone(cur);
  fn(d as Record<string, unknown>);
  const r = await page.request.put(`/api/${name}`, { data: d, headers: { "if-match": String(cur.rev) } });
  expect(r.ok()).toBe(true);
}
const now = new Date().toISOString();

test("Project status: tags have no outline and long names do not spill; tags share the Group by row", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const long = "a-really-long-tag-name-that-cannot-fit-1";
  await putDoc(page, "projects", (p) => {
    p.projects = [
      { id: "p1", name: "Alpha", description: "", status: "in_progress", tags: ["work", long], order: 0, createdAt: now, updatedAt: now },
      { id: "p2", name: "Beta", description: "", status: "queued", tags: ["home"], order: 0, createdAt: now, updatedAt: now },
    ];
  });
  await page.goto("/");
  const w = page.getByRole("region", { name: "Project status" });
  const pill = w.locator(".proj-card .proj-tag", { hasText: "work" }).first();
  expect(await pill.evaluate((e) => getComputedStyle(e).boxShadow)).toBe("none");
  // Every tag stays inside its card.
  const spill = await w.locator(".proj-card").evaluateAll((cards) => cards.filter((c) => {
    const b = c.getBoundingClientRect();
    return [...c.querySelectorAll(".proj-tag")].some((t) => t.getBoundingClientRect().right > b.right + 1);
  }).length);
  expect(spill).toBe(0);
  // Group by and the first tag on one line.
  const seg = await w.locator(".proj-filter .seg").boundingBox();
  const all = await w.getByRole("group", { name: "Filter by tag" }).getByRole("button", { name: "All", exact: true }).boundingBox();
  expect(Math.abs(seg!.y + seg!.height / 2 - (all!.y + all!.height / 2))).toBeLessThan(6);
});

test("numbers use the same rounded face as the text (Inter), with bold loaded", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const fam = await page.locator('[data-type="month"] .m-cell .mono').first().evaluate((e) => getComputedStyle(e).fontFamily);
  expect(fam).toMatch(/^"?Inter"?/);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('700 13px "Inter"', "16"))).toBe(true);
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/"/g, "") === "Inter" && f.weight === "700" && f.status === "loaded").length);
  expect(loaded).toBeGreaterThan(0);
});
