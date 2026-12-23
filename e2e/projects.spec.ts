import { expect, test, type Page } from "@playwright/test";
import { defaultLayout } from "../packages/shared/src/defaults";

async function putDoc(page: Page, name: string, fn: (d: Record<string, unknown>) => void) {
  const cur = await (await page.request.get(`/api/${name}`)).json();
  const d = name === "layout" ? defaultLayout() : structuredClone(cur);
  fn(d as Record<string, unknown>);
  const r = await page.request.put(`/api/${name}`, { data: d, headers: { "if-match": String(cur.rev) } });
  expect(r.ok()).toBe(true);
}
const getDoc = async (page: Page, name: string) => (await page.request.get(`/api/${name}`)).json();

test.beforeEach(async ({ page }) => {
  await putDoc(page, "layout", () => undefined);
  await putDoc(page, "settings", (s) => { s.display = { fontScale: 1 }; });
  await putDoc(page, "projects", (d) => {
    const now = new Date().toISOString();
    delete d.statuses; delete d.tagColors;
    d.projects = [
      // An old-format project (status from the original enum, no links).
      { id: "p1", name: "Alpha", description: "Alpha **details**", status: "in_progress", repoUrl: "https://github.com/a/alpha", tags: ["work", "web"], order: 0, createdAt: now, updatedAt: now },
      { id: "p2", name: "Beta", description: "", status: "queued", tags: ["home"], order: 0, createdAt: now, updatedAt: now },
      { id: "p3", name: "Gamma", description: "", status: "archived", tags: ["work"], order: 0, createdAt: now, updatedAt: now },
    ];
  });
});

test("project status: title only, triangles, collapsible sections, links, Enter creates", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const w = page.locator('[data-wid="projects"]');
  // Title only by default.
  await expect(w.getByRole("button", { name: "Alpha", exact: true })).toBeVisible();
  await expect(w.getByText("details")).toHaveCount(0);
  await expect(w.getByRole("link", { name: "Repository" })).toHaveCount(0);
  // Archived is collapsed by default, other sections open.
  await expect(w.getByRole("button", { name: "Expand Archived" })).toBeVisible();
  await expect(w.getByRole("button", { name: "Gamma", exact: true })).toHaveCount(0);
  await w.getByRole("button", { name: "Expand Archived" }).click();
  await expect(w.getByRole("button", { name: "Gamma", exact: true })).toBeVisible();
  await w.getByRole("button", { name: "Collapse Queued" }).click();
  await expect(w.getByRole("button", { name: "Beta", exact: true })).toHaveCount(0);
  await expect.poll(async () => (await getDoc(page, "layout")).widgets.find((x: { id: string }) => x.id === "projects").config.collapsed).toEqual(["queued"]);

  // Triangle opens details.
  await w.getByRole("button", { name: "Show details of Alpha" }).click();
  await expect(w.getByText("details")).toBeVisible();
  await expect(w.getByRole("link", { name: "Repository" })).toBeVisible();

  // New project with a separate Links field; Enter in the name field creates it.
  await w.getByRole("button", { name: "New project" }).first().click();
  const dlg = page.getByRole("dialog", { name: "New project" });
  await dlg.getByLabel(/^Links/).fill("Docs https://example.com/docs\nexample.org/x");
  await dlg.getByLabel("Name").fill("Delta");
  await dlg.getByLabel("Name").press("Enter");
  await expect(dlg).toHaveCount(0);
  await expect.poll(async () => (await getDoc(page, "projects")).projects.find((p: { name: string }) => p.name === "Delta")?.links).toEqual([
    { label: "Docs", url: "https://example.com/docs" }, { url: "https://example.org/x" },
  ]);
  await w.getByRole("button", { name: "Show details of Delta" }).click();
  await expect(w.getByRole("link", { name: "Docs" })).toBeVisible();
  await expect(w.getByRole("link", { name: "example.org/x" })).toBeVisible();
});

test("project status: custom statuses, tag colours, list view tags and filter", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const w = page.locator('[data-wid="projects"]');
  await w.locator('button[data-tip="Settings"]').click();
  await page.getByRole("button", { name: "Statuses and tag colours…" }).click();
  const dlg = page.getByRole("dialog", { name: "Statuses and tag colours" });
  await dlg.getByLabel("New status name").fill("Waiting");
  await dlg.getByLabel("New status name").press("Enter");
  await dlg.getByRole("button", { name: "Delete Queued" }).click();
  await dlg.getByLabel("Status name").first().fill("Doing");
  await dlg.getByRole("group", { name: "Tag work colour" }).getByRole("button", { name: "red" }).click();
  await dlg.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await getDoc(page, "projects")).statuses?.map((s: { name: string }) => s.name)).toEqual(["Doing", "Done", "Archived", "Waiting"]);
  const doc = await getDoc(page, "projects");
  expect(doc.tagColors).toEqual({ work: "red" });
  // Beta was in the removed Queued status: now in the first status.
  expect(doc.projects.find((p: { id: string }) => p.id === "p2").status).toBe("in_progress");
  await expect(w.locator("section[aria-label='Waiting']")).toBeVisible();
  await expect(w.locator("section[aria-label='Doing']").getByRole("button", { name: "Beta", exact: true })).toBeVisible();

  // List view: every tag shown, filter by tag.
  await w.getByRole("button", { name: "List" }).click();
  const alpha = w.locator('[data-project="p1"]');
  await expect(alpha.getByText("work", { exact: true })).toBeVisible();
  await expect(alpha.getByText("web", { exact: true })).toBeVisible();
  const filter = w.getByRole("group", { name: "Filter by tag" });
  await filter.getByRole("button", { name: "home" }).click();
  await expect(w.getByRole("button", { name: "Beta", exact: true })).toBeVisible();
  await expect(w.getByRole("button", { name: "Alpha", exact: true })).toHaveCount(0);
  await filter.getByRole("button", { name: "All" }).click();
  await expect(w.getByRole("button", { name: "Alpha", exact: true })).toBeVisible();
});
