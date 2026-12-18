import http from "node:http";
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
  await putDoc(page, "journal", (j) => { j.entries = []; });
  await putDoc(page, "notes", (n) => { n.notes = []; });
});

test("board tabs: add, rename, widgets per tab, move a widget, delete a tab", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const strip = page.getByRole("tablist", { name: "Boards" });
  await expect(strip.getByRole("tab", { name: "Board" })).toHaveAttribute("aria-selected", "true");
  await strip.getByRole("button", { name: "Add board tab" }).click();
  await page.getByLabel("Tab name").fill("Work");
  await page.keyboard.press("Enter");
  await expect(strip.getByRole("tab", { name: "Work" })).toHaveAttribute("aria-selected", "true");
  expect(page.url()).toContain("?tab=");
  // A new tab is empty; widgets added here belong to it.
  await expect(page.locator(".board .widget")).toHaveCount(0);
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Add widget" }).click();
  await page.locator(".popover").getByRole("button", { name: "Clock", exact: true }).last().click();
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await expect(page.locator(".board .widget")).toHaveCount(1);
  await expect.poll(async () => (await getDoc(page, "layout")).tabs?.length).toBe(2);
  const layout = await getDoc(page, "layout");
  const work = layout.tabs.find((t: { name: string }) => t.name === "Work");
  const clock2 = layout.widgets.find((w: { id: string; type: string }) => w.type === "clock" && w.id !== "clock");
  expect(clock2.tab).toBe(work.id);

  // Survives a reload (the tab is in the URL).
  await page.reload();
  await expect(strip.getByRole("tab", { name: "Work" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(`[data-wid="${clock2.id}"]`)).toBeVisible();

  // Back to the first board: the original widgets, not the new clock.
  await strip.getByRole("tab", { name: "Board" }).click();
  await expect(page.locator('[data-wid="clock"]')).toBeVisible();
  await expect(page.locator(`[data-wid="${clock2.id}"]`)).toHaveCount(0);

  // Move Timer to Work from its settings menu.
  await page.locator('[data-wid="timer"] button[title="Settings"]').click();
  await page.getByLabel("Move to tab").selectOption(work.id);
  await expect(page.locator('[data-wid="timer"]')).toHaveCount(0);
  await strip.getByRole("tab", { name: "Work" }).click();
  await expect(page.locator('[data-wid="timer"]')).toBeVisible();
  // Moved widget does not overlap the clock already on Work.
  const a = (await page.locator('[data-wid="timer"]').boundingBox())!, b = (await page.locator(`[data-wid="${clock2.id}"]`).boundingBox())!;
  const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect(overlap).toBe(false);

  // Rename by double-click.
  await strip.getByRole("tab", { name: "Work" }).dblclick();
  await page.getByLabel("Tab name").fill("Projects");
  await page.keyboard.press("Enter");
  await expect(strip.getByRole("tab", { name: "Projects" })).toBeVisible();

  // Delete the tab (Edit layout): asks, then its widgets are hidden, not deleted.
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await strip.getByRole("button", { name: "Delete tab Projects" }).click();
  await page.getByRole("button", { name: "Delete tab", exact: true }).click();
  await expect(strip.getByRole("tab")).toHaveCount(1);
  await expect.poll(async () => (await getDoc(page, "layout")).tabs?.length).toBe(1);
  const after = await getDoc(page, "layout");
  expect(after.widgets.find((w: { id: string }) => w.id === "timer").visible).toBe(false);
  expect(after.widgets.find((w: { id: string }) => w.id === clock2.id).visible).toBe(false);
});

test("free elements: insert text box, arrow and shape, move, type, delete", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.getByRole("button", { name: /Edit layout/ }).click();
  const insert = async (name: string) => {
    await page.getByRole("button", { name: "Insert" }).click();
    await page.locator(".popover").getByRole("button", { name, exact: true }).click();
  };
  await insert("Text box");
  await insert("Sticky note");
  await page.getByRole("button", { name: "Insert" }).click();
  await page.locator(".popover").getByRole("button", { name: "Symbol ★" }).click();
  await insert("Arrow");
  await insert("Rectangle");
  await expect(page.locator(".el-item")).toHaveCount(5);
  await expect.poll(async () => (await getDoc(page, "layout")).elements?.length).toBe(5);
  // Elements sit above widgets but below the top bar.
  const z = await page.locator('.el-item[data-kind="rect"]').evaluate((el) => Number(getComputedStyle(el).zIndex));
  expect(z).toBeGreaterThan(40);
  expect(z).toBeLessThan(50);

  // Drag the rectangle 200 px right and 100 px down.
  const rect = page.locator('.el-item[data-kind="rect"]');
  const r0 = (await rect.boundingBox())!;
  await page.mouse.move(r0.x + r0.width / 2, r0.y + r0.height / 2);
  await page.mouse.down();
  await page.mouse.move(r0.x + r0.width / 2 + 100, r0.y + r0.height / 2 + 50, { steps: 4 });
  await page.mouse.move(r0.x + r0.width / 2 + 200, r0.y + r0.height / 2 + 100, { steps: 4 });
  await page.mouse.up();
  const r1 = (await rect.boundingBox())!;
  expect(Math.round(r1.x - r0.x)).toBeGreaterThanOrEqual(196);
  expect(Math.round(r1.y - r0.y)).toBeGreaterThanOrEqual(96);
  // Resize from the bottom-right corner.
  await rect.locator(".el-h-se").hover();
  await page.mouse.down();
  await page.mouse.move(r1.x + r1.width + 80, r1.y + r1.height + 40, { steps: 4 });
  await page.mouse.up();
  const r2 = (await rect.boundingBox())!;
  expect(r2.width).toBeGreaterThan(r1.width + 60);
  // Colour from the toolbar, then Delete removes it.
  await page.getByRole("button", { name: "Colour: green" }).click();
  await expect.poll(async () => (await getDoc(page, "layout")).elements.find((e: { kind: string }) => e.kind === "rect").color).toBe("green");
  await rect.click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".el-item")).toHaveCount(4);

  // Arrow: drag its end point.
  const arrow = page.locator('.el-item[data-kind="arrow"]');
  const ab = (await arrow.boundingBox())!;
  await page.mouse.click(ab.x + ab.width / 2, ab.y + ab.height / 2);
  const endH = page.locator('.el-handle[data-handle="end"]');
  const eb = (await endH.boundingBox())!;
  await page.mouse.move(eb.x + 6, eb.y + 6);
  await page.mouse.down();
  await page.mouse.move(eb.x + 6, eb.y + 150, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await getDoc(page, "layout")).elements.find((e: { kind: string }) => e.kind === "arrow").h).toBeGreaterThan(100);
  await expect(arrow.locator("polygon")).toHaveCount(1);

  // Leave Edit layout: the text box can be typed in and is saved.
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.locator('.el-item[data-kind="text"] textarea').fill("Hello board");
  await page.locator('.el-item[data-kind="note"] textarea').fill("Free note");
  await page.mouse.click(5, 600);
  await expect.poll(async () => (await getDoc(page, "layout")).elements.find((e: { kind: string }) => e.kind === "text").text).toBe("Hello board");
  // Shapes let clicks through to the widgets below in normal mode.
  expect(await arrow.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
  await page.reload();
  await expect(page.locator('.el-item[data-kind="note"] textarea')).toHaveValue("Free note");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/elements.png` });
});

test("tab strip in full screen follows the setting", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const strip = page.getByRole("tablist", { name: "Boards" });
  await page.getByRole("button", { name: "Full screen (F11)" }).click();
  const fs = await page.evaluate(() => !!document.fullscreenElement);
  test.skip(!fs, "This browser did not enter full screen");
  await expect(strip).toHaveCount(0);
  await putDoc(page, "settings", (s) => { (s.display as Record<string, unknown>).tabsInFullscreen = true; });
  await page.evaluate(() => document.exitFullscreen());
  await page.reload();
  await page.getByRole("button", { name: "Full screen (F11)" }).click();
  await expect(strip).toBeVisible();
});

test("sticky note grows with its text; dragging its edge changes the width only", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const notes = page.locator('[data-wid="notes"]');
  await notes.scrollIntoViewIfNeeded();
  await notes.getByRole("button", { name: "New note" }).first().click();
  const ta = notes.getByLabel("Note text (Markdown)");
  await ta.fill("one");
  const note = notes.locator(".note").first();
  const h0 = (await note.boundingBox())!.height;
  await ta.fill(Array.from({ length: 14 }, (_, i) => `line ${i + 1}`).join("\n"));
  await expect.poll(async () => (await note.boundingBox())!.height).toBeGreaterThan(h0 + 100);
  await page.mouse.click(5, 5);
  const box = (await note.boundingBox())!;
  const grip = note.locator(".note-grip");
  const gb = (await grip.boundingBox())!;
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
  await page.mouse.down();
  await page.mouse.move(gb.x + 80, gb.y + gb.height / 2 + 60, { steps: 5 });
  await page.mouse.up();
  const after = (await note.boundingBox())!;
  expect(after.width).toBeGreaterThan(box.width + 40);
  expect(Math.abs(after.height - box.height)).toBeLessThan(30);
});

test("journal: a saved entry can be deleted, with undo", async ({ page }) => {
  await putDoc(page, "journal", (j) => {
    const t = new Date().toISOString();
    j.entries = [{ id: "e1", createdAt: t, updatedAt: t, title: "Old", body: "to delete", filed: false }];
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const j = page.locator('[data-wid="journal"]');
  await j.scrollIntoViewIfNeeded();
  await j.getByRole("button", { name: "Delete entry Old" }).click();
  await expect(j.getByText("to delete")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(j.getByText("to delete")).toBeVisible();
  await j.getByRole("button", { name: "Delete entry Old" }).click();
  await expect.poll(async () => (await getDoc(page, "journal")).entries.length).toBe(0);
});

test("journal editor's amber focus frame is not clipped", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const j = page.locator('[data-wid="journal"]');
  await j.scrollIntoViewIfNeeded();
  const ed = j.getByPlaceholder(/Start writing/);
  await ed.focus();
  const ok = await ed.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const off = parseFloat(getComputedStyle(el).outlineOffset) || 0;
    // The outline is drawn inside (negative offset) or the nearest clipping box leaves room for it.
    let p = el.parentElement;
    while (p && getComputedStyle(p).overflow === "visible") p = p.parentElement;
    if (!p) return true;
    const c = p.getBoundingClientRect();
    const pad = Math.max(0, 2 + off);
    return r.left - pad >= c.left - 0.5 && r.right + pad <= c.right + 0.5 && r.top - pad >= c.top - 0.5;
  });
  expect(ok).toBe(true);
});

test("calendar and tasks text is bold; Month and event popups float outside the widget; clock event block", async ({ page }) => {
  const now = Date.now();
  let off = 12 - new Date(now).getUTCHours();
  if (off < -12) off += 24;
  const origTz = (await getDoc(page, "settings")).timezone;
  await putDoc(page, "settings", (s) => { s.timezone = off === 0 ? "UTC" : `Etc/GMT${off > 0 ? "-" : "+"}${Math.abs(off)}`; });
  const z = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const long = "A very long event title that would normally need sideways scrolling inside a small panel";
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//e2e//EN", "X-WR-CALNAME:Home", "X-APPLE-CALENDAR-COLOR:#34AADCFF",
    "BEGIN:VEVENT", "UID:now@e2e", `DTSTAMP:${z(now)}`, `DTSTART:${z(now - 20 * 60_000)}`, `DTEND:${z(now + 40 * 60_000)}`, `SUMMARY:${long}`, "END:VEVENT",
    "END:VCALENDAR", "",
  ].join("\r\n");
  const srv = http.createServer((_, res) => { res.writeHead(200, { "content-type": "text/calendar" }); res.end(ics); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as { port: number }).port;
  try {
    const add = await page.request.post("/api/calendar/sources", { data: { label: "Home", url: `http://127.0.0.1:${port}/home.ics` } });
    const id = (await add.json()).settings.calendarSources.at(-1).id;
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/");
    const cal = page.locator('[data-wid="calendar"]');
    await expect(cal.getByText(long).first()).toBeVisible();

    // Readability: bold, full-contrast text.
    const w = await cal.locator(".agenda-row").first().evaluate((el) => Math.max(...Array.from(el.querySelectorAll("*")).map((c) => Number(getComputedStyle(c).fontWeight))));
    expect(w).toBeGreaterThanOrEqual(600);

    // Clock: the current event in its own block, tinted with the calendar's colour, centred.
    const ev = page.locator('[data-wid="clock"]').getByTestId("clock-event");
    await expect(ev).toBeVisible();
    const evStyle = await ev.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, ta: getComputedStyle(el).textAlign }));
    expect(evStyle.bg).not.toBe("rgba(0, 0, 0, 0)");
    expect(evStyle.ta).toBe("center");
    const clockBox = (await page.locator('[data-wid="clock"]').boundingBox())!, evBox = (await ev.boundingBox())!;
    expect(Math.abs((evBox.x + evBox.width / 2) - (clockBox.x + clockBox.width / 2))).toBeLessThan(4);

    // Event detail floats on the page (not inside the widget) and never scrolls sideways.
    await cal.locator(".agenda-row").filter({ hasText: long }).first().click();
    const pop = page.locator(".popover.floating.event-pop");
    await expect(pop).toBeVisible();
    expect(await pop.evaluate((el) => !el.closest(".widget") && el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");

    // Month: the day popup floats too, fully on screen.
    const month = page.locator('[data-wid="month"]');
    await month.locator(".m-cell.today").click();
    const dayPop = page.locator(".popover.floating").filter({ hasText: long });
    await expect(dayPop).toBeVisible();
    const fits = await dayPop.evaluate((el) => {
      const r = el.getBoundingClientRect();
      // Nothing inside is wider than the popup either (no hidden sideways overflow).
      const wide = Array.from(el.querySelectorAll<HTMLElement>(".menu, .menu > button")).some((c) => c.scrollWidth > c.clientWidth + 1);
      return !el.closest(".widget") && r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth && !wide;
    });
    expect(fits).toBe(true);
    await dayPop.getByRole("button").filter({ hasText: long }).click();
    await expect(page.locator(".popover.floating.event-pop")).toBeVisible();
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/popups.png` });
    await page.request.delete(`/api/calendar/sources/${id}`);
    await putDoc(page, "settings", (s) => { s.timezone = origTz; });
  } finally {
    srv.close();
  }
});

test("wheel scrolling over the board pauses widget hover work, then restores it", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto("/");
  await expect(page.locator(".board .widget").first()).toBeVisible();
  await page.mouse.move(960, 500);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("wheeling"))).toBe(true);
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("wheeling"))).toBe(false);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
});
