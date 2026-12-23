import { expect, test, type Page } from "@playwright/test";
import { defaultLayout } from "../packages/shared/src/defaults";

// v1.8.0 (round 9 list).
async function putDoc(page: Page, name: string, fn: (d: Record<string, unknown>) => void) {
  const cur = await (await page.request.get(`/api/${name}`)).json();
  const d = name === "layout" ? defaultLayout() : structuredClone(cur);
  fn(d as Record<string, unknown>);
  const r = await page.request.put(`/api/${name}`, { data: d, headers: { "if-match": String(cur.rev) } });
  expect(r.ok()).toBe(true);
}
const getDoc = async (page: Page, name: string) => (await page.request.get(`/api/${name}`)).json();
const now = new Date().toISOString();

test.beforeEach(async ({ page }) => {
  await putDoc(page, "layout", () => undefined);
  await putDoc(page, "settings", (s) => { s.display = { fontScale: 1 }; s.theme = "system"; });
  await putDoc(page, "notes", (n) => { n.notes = []; });
  await putDoc(page, "projects", (p) => { p.projects = []; delete p.tagColors; });
});

test("appearance toggle in the top bar cycles System, Light, Dark", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: /^Appearance: System/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: /^Appearance: Light/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect.poll(async () => (await getDoc(page, "settings")).theme).toBe("dark");
});

test("the save indicator returns to Saved after a Notebook save", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const nb = page.getByRole("region", { name: "Notebook" });
  await nb.getByRole("button", { name: "New note" }).first().click();
  await nb.locator(".cm-content").click();
  await page.keyboard.type("hello");
  await expect(nb.locator(".cm-content")).toContainText("hello");
  await expect(nb.getByText("Draft saved")).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".app-header .save-ind")).toHaveText(/Saved/, { timeout: 5000 });
  // Leave no draft behind for later tests.
  await nb.getByRole("button", { name: /Close Untitled/ }).click();
  await page.getByRole("dialog", { name: /before closing/ }).getByRole("button", { name: "Discard" }).click();
  await expect(nb.getByRole("tab", { name: /Untitled/ })).toHaveCount(0);
});

test("a widget copied to another tab brings its sticky notes along", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await putDoc(page, "layout", (l) => { l.tabs = [{ id: "main", name: "Board" }, { id: "t2", name: "Other" }]; });
  await putDoc(page, "notes", (n) => { n.notes = [{ id: "a1", widgetId: "notes", body: "carry me", color: "yellow", x: 16, y: 16, w: 200, h: 80, z: 1, pinned: false, createdAt: now, updatedAt: now }]; });
  await page.goto("/");
  await page.getByRole("region", { name: "Sticky notes" }).getByRole("button", { name: "Sticky notes settings" }).click();
  await page.getByRole("combobox", { name: "Copy to tab" }).click();
  await page.getByRole("option", { name: "Other" }).click();
  await expect.poll(async () => (await getDoc(page, "notes")).notes.length).toBe(2);
  const layout = await getDoc(page, "layout");
  const copy = layout.widgets.find((w: { type: string; id: string }) => w.type === "notes" && w.id !== "notes");
  expect(copy.tab).toBe("t2");
  const notes = (await getDoc(page, "notes")).notes;
  expect(notes.find((n: { widgetId: string }) => n.widgetId === copy.id).body).toBe("carry me");
  await page.getByRole("tab", { name: "Other" }).click();
  await expect(page.getByText("carry me")).toBeVisible();
});

test("Project status: each tag its own colour, click opens details, group and filter by tag", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await putDoc(page, "projects", (p) => {
    p.projects = [
      { id: "p1", name: "Alpha", description: "First one", status: "in_progress", tags: ["work", "rust"], order: 0, createdAt: now, updatedAt: now },
      { id: "p2", name: "Beta", description: "", status: "queued", tags: ["home"], order: 0, createdAt: now, updatedAt: now },
    ];
  });
  await page.goto("/");
  const w = page.getByRole("region", { name: "Project status" });
  const bg = (t: string) => w.locator(".proj-card .pill", { hasText: t }).first().evaluate((e) => getComputedStyle(e).backgroundColor);
  const [a, b, c] = [await bg("work"), await bg("rust"), await bg("home")];
  expect(new Set([a, b, c]).size).toBeGreaterThan(1);
  await w.getByRole("button", { name: "Alpha", exact: true }).click();
  await expect(w.getByText("First one")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await w.getByRole("button", { name: "By tag" }).click();
  await expect(w.locator('[data-status="tag:home"]')).toBeVisible();
  await w.getByRole("group", { name: "Filter by tag" }).getByRole("button", { name: "home" }).click();
  await expect(w.locator(".proj-card")).toHaveCount(1);
  // One Edit button for the widget (round 10): no pencil per project until edit mode is on.
  await expect(w.locator(".proj-edit")).toHaveCount(0);
  await w.getByRole("button", { name: "Edit projects" }).click();
  await w.getByRole("button", { name: "Beta", exact: true }).click();
  await expect(page.getByRole("dialog", { name: /Edit project|Beta/ })).toBeVisible();
});

test("Notebook: drag the split; hide and show the file list", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const nb = page.getByRole("region", { name: "Notebook" });
  const files = nb.locator(".nb-files");
  const w0 = (await files.boundingBox())!.width;
  const split = (await nb.locator(".nb-split").boundingBox())!;
  await page.mouse.move(split.x + 3, split.y + 40);
  await page.mouse.down();
  await page.mouse.move(split.x + 103, split.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await files.boundingBox())!.width)).toBe(Math.round(w0 + 100));
  await nb.getByRole("button", { name: "Hide file list" }).click();
  await expect(files).toHaveCount(0);
  await nb.getByRole("button", { name: "Show file list" }).click();
  await expect(files).toBeVisible();
});

test("World clock in a wide, short widget puts the cities side by side", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await putDoc(page, "layout", (l) => {
    (l.widgets as unknown[]).push({ id: "worldclock-t", type: "worldclock", title: "World clock", visible: true, collapsed: false, config: { zones: [{ tz: "America/New_York", label: "New York" }, { tz: "Europe/London", label: "London" }, { tz: "Asia/Tokyo", label: "Tokyo" }] } });
    (l.layouts as { desktop: unknown[] }).desktop.push({ i: "worldclock-t", x: 24, y: 1400, w: 900, h: 200, z: 1 });
  });
  await page.goto("/");
  const zones = page.locator('[data-wid="worldclock-t"] [data-zone]');
  await expect(zones).toHaveCount(3);
  const ys = await zones.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(ys).size).toBe(1);
});
