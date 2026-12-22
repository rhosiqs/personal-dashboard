import { expect, test, type Page } from "@playwright/test";

async function addWidget(page: Page, name: string) {
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Add widget" }).click();
  await page.getByRole("dialog", { name: "Add widget" }).or(page.locator(".popover")).getByRole("button", { name, exact: true }).last().click();
  await page.getByRole("button", { name: /Edit layout/ }).click();
}

/** A year of made-up sessions (TickTick itself is not reached in tests). */
function fakeRecords(from: Date, to: Date) {
  const tasks = [{ id: "a", title: "Write paper" }, { id: "b", title: "Read papers" }, { id: "c", title: "Lab report" }, { id: "d", title: "Email" }];
  const out = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let t = Date.UTC(2025, 11, 1); t < Date.UTC(2027, 0, 1); t += 86_400_000) {
    const n = Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
      const start = t + (1 + Math.floor(rnd() * 12)) * 3_600_000;
      const pomo = rnd() < 0.7;
      const len = pomo ? 1500 : 1200 + Math.floor(rnd() * 4000);
      if (start < from.getTime() || start >= to.getTime() || start + len * 1000 > Date.now()) continue;
      const task = rnd() < 0.15 ? [] : [{ ...tasks[Math.floor(rnd() * tasks.length)], seconds: len }];
      out.push({ id: `r${start}`, kind: pomo ? "pomodoro" : "timing", start: new Date(start).toISOString(), end: new Date(start + len * 1000).toISOString(), seconds: len, note: i === 0 ? "Deep work" : "", tasks: task });
    }
  }
  return out;
}

test("Focus: week, month and year curves, distribution, heatmap and sessions from TickTick focus records", async ({ page }) => {
  await page.route("**/api/ticktick/focus?*", async (route) => {
    const u = new URL(route.request().url());
    const from = new Date(u.searchParams.get("from")!), to = new Date(u.searchParams.get("to")!);
    // One day: fixed sessions at 09:00-09:25 and 14:10-15:00 local, so the Day views always have data.
    const day = to.getTime() - from.getTime() <= 26 * 3_600_000;
    const at = (h: number, m: number) => new Date(from.getTime() + (h * 60 + m) * 60_000).toISOString();
    const records = day ? [
      { id: "d1", kind: "pomodoro", start: at(9, 0), end: at(9, 25), seconds: 1500, note: "", tasks: [{ id: "a", title: "Write paper", seconds: 1500 }] },
      { id: "d2", kind: "timing", start: at(14, 10), end: at(15, 0), seconds: 3000, note: "Deep work", tasks: [{ id: "b", title: "Read papers", seconds: 3000 }] },
    ] : fakeRecords(from, to);
    await route.fulfill({ json: { from: from.toISOString(), to: to.toISOString(), records, syncedAt: new Date().toISOString() } });
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await addWidget(page, "Focus");
  const w = page.locator('[data-wid^="focus-"]');
  await w.scrollIntoViewIfNeeded();
  await expect(w.getByRole("img", { name: "Focus time per day" })).toBeVisible();
  await expect(w.locator(".focus-stat .mono").first()).toHaveText(/^\d+h \d\dm$|^\d+m$/);
  const shot = async (name: string) => { if (process.env.FOCUS_SHOTS) await w.screenshot({ path: `${process.env.FOCUS_SHOTS}/${name}.png` }); };
  await shot("week-trend");
  for (const range of ["Month", "Year"]) {
    await w.getByRole("group", { name: "Period" }).getByRole("button", { name: range }).click();
    await expect(w.locator("polyline")).toHaveCount(1);
    await shot(`${range.toLowerCase()}-trend`);
  }
  await w.getByRole("group", { name: "View" }).getByRole("button", { name: "Heatmap" }).click();
  await expect(w.getByRole("img", { name: "Focus time per day of the year" })).toBeVisible();
  await shot("year-heatmap");
  await w.getByRole("group", { name: "View" }).getByRole("button", { name: "Distribution" }).click();
  await expect(w.getByRole("list", { name: "Focus time by task" }).getByRole("listitem").first()).toContainText(/Write paper|Read papers|Lab report|Email/);
  await shot("year-distribution");
  await w.getByRole("group", { name: "Period" }).getByRole("button", { name: "Week" }).click();
  await w.getByRole("group", { name: "View" }).getByRole("button", { name: "Heatmap" }).click();
  await expect(w.getByRole("img", { name: "Focus time by weekday and hour" })).toBeVisible();
  await shot("week-heatmap");
  await w.getByRole("group", { name: "View" }).getByRole("button", { name: "Sessions" }).click();
  await expect(w.getByRole("list", { name: "Focus sessions" }).getByRole("listitem").first()).toBeVisible();
  await shot("week-sessions");
  // Day view (round 10): the day's sessions on a 24-hour line.
  await w.getByRole("group", { name: "Period" }).getByRole("button", { name: "Day" }).click();
  await w.getByRole("group", { name: "View" }).getByRole("button", { name: "Trend" }).click();
  await w.getByRole("button", { name: "Previous day" }).click();
  await expect(w.getByRole("button", { name: "Today" })).toBeVisible();
  const lane = w.getByRole("img", { name: "Focus sessions on this day" });
  await expect(lane).toBeVisible();
  // Hovering a session shows its time, length and task at once.
  const lb = (await lane.boundingBox())!;
  await page.mouse.move(lb.x + 4 + ((14.5 / 24) * (lb.width - 8)), lb.y + 10);
  await expect(w.locator(".focus-hover")).toContainText("Read papers");
  await expect(w.locator(".focus-hover")).toContainText("50m");
  await shot("day-timeline");
  // Day heatmap: its own chart (24 hours x 10-minute rows), with the same hover readout.
  await w.getByRole("group", { name: "View" }).getByRole("button", { name: "Heatmap" }).click();
  const heat = w.getByRole("img", { name: "Focus time per 10 minutes of this day" });
  await expect(heat).toBeVisible();
  expect(await heat.locator("rect").count()).toBeGreaterThanOrEqual(144);
  const hb = (await heat.boundingBox())!;
  const cw = (hb.width - 30) / 24;
  await page.mouse.move(hb.x + 30 + 9 * cw + cw / 2, hb.y + 4 + 3);
  await expect(w.locator(".focus-hover")).toContainText("09:00–09:10");
  await expect(w.locator(".focus-hover")).toContainText("09:00 hour: 25m");
  await shot("day-heatmap");
  // With a text size other than 100 % (CSS zoom on the widget body) the readout still names the hour under the pointer.
  for (const zoom of ["1.5", "0.8"]) {
    await w.locator(".w-body").evaluate((el, z) => { (el as HTMLElement).style.zoom = z; }, zoom);
    // The chart is drawn again to fit the zoomed body a moment later: measure it after that, not before.
    await expect.poll(async () => Math.abs((await heat.boundingBox())!.width - hb.width)).toBeLessThan(40);
    const zb = (await heat.boundingBox())!;
    const zcw = (zb.width - 30 * Number(zoom)) / 24;
    await page.mouse.move(zb.x + 30 * Number(zoom) + 14 * zcw + zcw / 2, zb.y + 4 * Number(zoom) + 2);
    await expect(w.locator(".focus-hover")).toContainText("14:00 hour: 50m");
    await page.mouse.move(zb.x + 30 * Number(zoom) + 9 * zcw + zcw / 2, zb.y + 4 * Number(zoom) + 2);
    await expect(w.locator(".focus-hover")).toContainText("09:00 hour: 25m");
  }
  await w.locator(".w-body").evaluate((el) => { (el as HTMLElement).style.zoom = ""; });
  await page.mouse.move(0, 0);
  await w.getByRole("group", { name: "Period" }).getByRole("button", { name: "Week" }).click();
  await w.getByRole("button", { name: "Previous week" }).click();
  await expect(w.getByRole("button", { name: "This week" })).toBeVisible();
  // Choices are saved on the widget; nothing sticks out sideways.
  const out = await w.evaluate((el) => { const b = el.getBoundingClientRect(); return [...el.querySelectorAll(".focus-w *")].filter((t) => t.getBoundingClientRect().right > b.right + 1).length; });
  expect(out).toBe(0);
});

test("Focus: not connected shows the Settings link", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await addWidget(page, "Focus");
  const w = page.locator('[data-wid^="focus-"]').last();
  await expect(w.getByText("TickTick is not connected")).toBeVisible();
});
