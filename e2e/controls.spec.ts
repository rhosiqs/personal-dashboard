import { expect, test, type Page } from "@playwright/test";
import { defaultLayout } from "../packages/shared/src/defaults";

// v1.12.0: every form control is drawn by the dashboard, none by the browser.
async function putDoc(page: Page, name: string, fn: (d: Record<string, unknown>) => void) {
  const cur = await (await page.request.get(`/api/${name}`)).json();
  const d = name === "layout" ? defaultLayout() : structuredClone(cur);
  fn(d as Record<string, unknown>);
  expect((await page.request.put(`/api/${name}`, { data: d, headers: { "if-match": String(cur.rev) } })).ok()).toBe(true);
}
const getDoc = async (page: Page, name: string) => (await page.request.get(`/api/${name}`)).json();
const shot = async (page: Page, name: string) => { if (process.env.CONTROL_SHOTS) await page.screenshot({ path: `${process.env.CONTROL_SHOTS}/${name}.png` }); };

const project = (id: string, name: string, isInbox = false) => ({ id, name, isInbox });
/** TickTick is not reached in tests: two made-up tasks, and what the form sends is kept. */
async function fakeTickTick(page: Page) {
  const sent: Record<string, unknown>[] = [];
  const task = (id: string, title: string, priority: number) => ({ id, projectId: "p1", title, content: "", priority, status: "open", isAllDay: true, dueDate: "2027-01-07T16:00:00.000Z", tags: [], items: [] });
  await page.route("**/api/ticktick/status", (r) => r.fulfill({ json: { connected: true, configured: true } }));
  await page.route("**/api/ticktick/tasks**", async (r) => {
    if (r.request().method() === "POST") { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ...task("new", "New", 0), ...r.request().postDataJSON() } }); }
    return r.fulfill({ json: { tasks: [task("t1", "Order pipette tips", 5), task("t2", "Read two papers", 3)], inboxId: "in", syncedAt: new Date().toISOString(),
      projects: [project("in", "Inbox", true), project("p1", "Lab"), project("p2", "Personal"), project("p3", "Writing")] } });
  });
  return sent;
}

test.setTimeout(20_000);
test.beforeEach(async ({ page }) => {
  await putDoc(page, "layout", () => undefined);
  // 110 % text: popups must still line up with their fields.
  await putDoc(page, "settings", (s) => { s.display = { fontScale: 1.1 }; s.timezone = "Asia/Taipei"; s.theme = process.env.CONTROL_THEME ?? "dark"; (s.clock as { hour12: boolean }).hour12 = false; });
  await page.setViewportSize({ width: 1920, height: 1080 });
});

test("task form: date from the calendar, typed time and list; Esc closes only the picker", async ({ page }) => {
  const sent = await fakeTickTick(page);
  await page.goto("/");
  await page.locator('[data-wid="tasks"]').getByRole("button", { name: "New task", exact: true }).click();
  const form = page.getByRole("dialog", { name: "New task" });
  await form.getByLabel("Title").fill("Book the microscope");
  const date = form.getByLabel("Due date");
  await date.click();
  const cal = page.getByRole("dialog", { name: "Choose a date" });
  await expect(cal).toBeVisible();
  // Right under its field, and inside the window.
  const f = (await date.boundingBox())!, c = (await cal.boundingBox())!;
  expect(Math.abs(c.x - f.x)).toBeLessThan(2);
  expect(Math.min(Math.abs(c.y - (f.y + f.height)), Math.abs(f.y - (c.y + c.height)))).toBeLessThan(6);
  await shot(page, "date");

  await page.keyboard.press("Escape");
  await expect(cal).toHaveCount(0);
  await expect(form).toBeVisible();
  // A press on the dimmed page closes the picker, not the form.
  await date.click();
  await page.mouse.click(20, 500);
  await expect(cal).toHaveCount(0);
  await expect(form).toBeVisible();

  await date.fill("Jan 8, 2027");
  await date.press("Enter");
  await expect(date).toHaveValue("Fri, Jan 8, 2027");
  await expect(form).toBeVisible();
  await date.press("ArrowDown");
  await expect(cal.getByRole("gridcell", { name: "Fri, Jan 8, 2027" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("PageDown");
  await expect(cal.getByRole("gridcell", { name: "Mon, Feb 15, 2027" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(date).toHaveValue("Mon, Feb 15, 2027");
  await date.fill("nonsense");
  await date.blur();
  await expect(date).toHaveValue("Mon, Feb 15, 2027");

  await form.getByRole("switch", { name: "All day" }).click();
  const time = form.getByLabel("Time");
  await time.click();
  await page.getByRole("option", { name: "14:30" }).scrollIntoViewIfNeeded();
  await shot(page, "time");
  await page.getByRole("option", { name: "14:30" }).click();
  await expect(time).toHaveValue("14:30");
  await time.fill("945");
  await form.getByRole("combobox", { name: "List" }).click(); // leaving the field takes the typed time
  await expect(time).toHaveValue("09:45");
  await shot(page, "select");
  await page.keyboard.type("wr");
  await page.keyboard.press("Enter");
  await expect(form.getByRole("combobox", { name: "List" })).toHaveText("Writing");
  await form.getByRole("button", { name: "Create task" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ title: "Book the microscope", projectId: "p3", isAllDay: false, dueDate: "2027-02-15T01:45:00.000Z" });
});

test("settings: searchable timezone, text size list, colour picker", async ({ page }) => {
  await page.goto("/settings");
  const zone = page.getByRole("combobox", { name: "Timezone" });
  await zone.click();
  await page.keyboard.type("new york");
  await expect(page.getByRole("option")).toHaveCount(1);
  await shot(page, "timezone");
  await page.keyboard.press("Enter");
  await expect(zone).toHaveText("America/New_York");
  await expect(zone).toBeFocused();
  await expect.poll(async () => (await getDoc(page, "settings")).timezone).toBe("America/New_York");

  await page.getByLabel("Text size").click();
  await page.getByRole("option", { name: "125%" }).click();
  await expect.poll(async () => (await getDoc(page, "settings")).display.fontScale).toBe(1.25);
  await shot(page, "settings");

  await page.goto("/settings?section=calendar");
  await page.getByRole("button", { name: "Add source" }).click();
  await page.getByRole("button", { name: "Pick a colour" }).click();
  const area = page.getByRole("slider", { name: "Saturation and brightness" });
  await area.click({ position: { x: 150, y: 30 } });
  await page.getByRole("slider", { name: "Hue" }).fill("200");
  const hex = page.getByLabel("HEX colour");
  await expect(hex).toHaveValue(/^#[0-9a-f]{6}$/);
  await shot(page, "colour");
  await page.getByLabel("HEX", { exact: true }).fill("#336699");
  await expect(hex).toHaveValue("#336699");
});

test("tooltips come from the dashboard and sit next to their button; no title attributes are left", async ({ page }) => {
  await fakeTickTick(page);
  await page.goto("/");
  const btn = page.locator('[data-wid="tasks"]').getByRole("button", { name: "Refresh tasks" });
  await btn.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toHaveText("Refresh");
  const b = (await btn.boundingBox())!, t = (await tip.boundingBox())!;
  expect(Math.abs(t.x + t.width / 2 - (b.x + b.width / 2))).toBeLessThan(2);
  expect(Math.abs(t.y - (b.y + b.height))).toBeLessThan(8);
  await shot(page, "tooltip");
  await page.mouse.move(5, 700);
  await expect(tip).toHaveCount(0);
  expect(await page.locator("[title]").count()).toBe(0);
});

test("number buttons, slider and city search in widget settings", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-wid="timer"] [data-digits]').click();
  const pop = page.getByRole("dialog", { name: "Custom time" });
  const min = pop.getByLabel("m", { exact: true });
  await min.fill("59");
  await pop.locator(".num").nth(1).locator("button").last().click();
  await expect(min).toHaveValue("58");
  await shot(page, "number");
  await page.keyboard.press("Escape");
  await expect(pop).toHaveCount(0);

  await page.locator('[data-wid="calendar"] button[data-tip="Settings"]').click();
  await page.getByLabel("Hour height").fill("88");
  await shot(page, "slider");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Add widget" }).click();
  await page.getByRole("dialog", { name: "Add widget" }).getByRole("button", { name: "World clock" }).click();
  await page.getByRole("button", { name: /Edit layout/ }).click();
  const wc = page.locator('[data-wid^="worldclock-"]');
  await wc.locator('button[data-tip="Settings"]').click();
  const city = page.getByLabel("Add a city or time zone");
  await city.fill("par");
  await shot(page, "city");
  await page.getByRole("option", { name: "Europe/Paris" }).click();
  await expect(city).toHaveValue("Europe/Paris");
  await expect(page.locator(".popover.floating")).toBeVisible();
  await page.getByRole("button", { name: "Add city" }).click();
  await expect(wc.locator('[data-zone="Europe/Paris"]')).toBeVisible();
});

test("Notebook: find and replace bar", async ({ page }) => {
  await page.goto("/");
  const nb = page.locator('[data-wid="notebook"]');
  await nb.getByRole("button", { name: /New note/ }).first().click();
  await nb.locator(".cm-content").click();
  await page.keyboard.type("apple pear apple Apple");
  await page.keyboard.press("Control+f");
  const bar = nb.getByRole("search");
  await bar.getByLabel("Find").fill("apple");
  await expect(bar.getByRole("status")).toHaveText("3 found");
  await page.keyboard.press("Enter");
  await expect(bar.getByRole("status")).toHaveText(/^\d of 3$/);
  await shot(page, "find");
  await bar.getByRole("button", { name: "Match case" }).click();
  await expect(bar.getByRole("status")).toHaveText(/2/);
  await bar.getByLabel("Replace").first().fill("plum");
  await bar.getByRole("button", { name: "Replace all" }).click();
  await expect(nb.locator(".cm-content")).toHaveText("plum pear plum Apple");
  await bar.getByLabel("Find").press("Escape");
  await expect(bar).toHaveCount(0);
  await nb.getByRole("button", { name: /Close Untitled/ }).click();
  await page.getByRole("dialog", { name: /before closing/ }).getByRole("button", { name: "Discard" }).click();
});
