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
    await route.fulfill({ json: { from: from.toISOString(), to: to.toISOString(), records: fakeRecords(from, to), syncedAt: new Date().toISOString() } });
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
  await expect(w.getByRole("img", { name: "Focus sessions on this day" }).or(w.getByText("No focus time on this day"))).toBeVisible();
  await shot("day-timeline");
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
