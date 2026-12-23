import http from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { defaultLayout } from "../packages/shared/src/defaults";

async function putDoc(page: Page, name: string, fn: (d: Record<string, unknown>) => void) {
  const cur = await (await page.request.get(`/api/${name}`)).json();
  const d = name === "layout" ? defaultLayout() : structuredClone(cur);
  fn(d);
  const r = await page.request.put(`/api/${name}`, { data: d, headers: { "if-match": String(cur.rev) } });
  expect(r.ok()).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await putDoc(page, "layout", () => undefined);
  await putDoc(page, "settings", (s) => { s.display = { fontScale: 1 }; });
});

test("text size: global setting and per-widget setting multiply, stay inside the widget and persist", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  const body = (id: string) => page.locator(`[data-wid="${id}"] .w-body`);
  await expect(body("notes")).toBeVisible();
  const clockFont = () => page.locator('[data-wid="clock"] .secondary').first().evaluate((el) => el.getBoundingClientRect().height);
  const before = await clockFont();

  await page.goto("/settings");
  await page.getByLabel("Text size").fill("150"); await page.getByLabel("Text size").press("Enter");
  await page.waitForTimeout(800);
  await page.goto("/");
  await expect(body("notes")).toHaveAttribute("data-font-scale", "1.5");
  expect(await clockFont()).toBeGreaterThan(before * 1.3);

  await page.getByRole("button", { name: "Notes settings" }).click().catch(async () => {
    await page.locator('[data-wid="notes"] button[data-tip="Settings"]').click();
  });
  await page.getByRole("button", { name: "Larger text" }).click();
  await expect(page.getByTestId("widget-font-scale")).toHaveAttribute("data-value", "110%");
  await page.keyboard.press("Escape");
  await expect(body("notes")).toHaveAttribute("data-font-scale", "1.65");
  await page.waitForTimeout(800);
  await page.reload();
  await expect(body("notes")).toHaveAttribute("data-font-scale", "1.65");
  await expect(body("clock")).toHaveAttribute("data-font-scale", "1.5");

  // Clock digits still fit inside the widget at 150 %.
  const over = await page.locator('[data-wid="clock"]').evaluate((w) => {
    const r = w.getBoundingClientRect();
    const d = w.querySelector("[data-digits]")!.getBoundingClientRect();
    return d.right > r.right + 1 || d.bottom > r.bottom + 1;
  });
  expect(over).toBe(false);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/font-150.png` });
  const exp = await (await page.request.get("/api/settings")).json();
  expect(exp.display.fontScale).toBe(1.5);
});

test("calendar: feed colour by default, now line in day view and now marker in the agenda", async ({ page }) => {
  const now = Date.now();
  // A zone where it is about noon now, so "40 minutes ago" and "in 30 minutes" are both today.
  let off = 12 - new Date(now).getUTCHours();
  if (off < -12) off += 24;
  const origTz = (await (await page.request.get("/api/settings")).json()).timezone;
  await putDoc(page, "settings", (s) => { s.timezone = off === 0 ? "UTC" : `Etc/GMT${off > 0 ? "-" : "+"}${Math.abs(off)}`; });
  const z = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//e2e//EN", "X-WR-CALNAME:Home", "X-APPLE-CALENDAR-COLOR:#34AADCFF",
    "BEGIN:VEVENT", "UID:past@e2e", `DTSTAMP:${z(now)}`, `DTSTART:${z(now - 40 * 60_000)}`, `DTEND:${z(now - 30 * 60_000)}`, "SUMMARY:Past thing", "END:VEVENT",
    "BEGIN:VEVENT", "UID:next@e2e", `DTSTAMP:${z(now)}`, `DTSTART:${z(now + 30 * 60_000)}`, `DTEND:${z(now + 40 * 60_000)}`, "SUMMARY:Next thing", "END:VEVENT",
    "END:VCALENDAR", "",
  ].join("\r\n");
  const srv = http.createServer((_, res) => { res.writeHead(200, { "content-type": "text/calendar" }); res.end(ics); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as { port: number }).port;
  try {
    const add = await page.request.post("/api/calendar/sources", { data: { label: "Home", url: `http://127.0.0.1:${port}/home.ics` } });
    expect(add.ok()).toBe(true);
    const id = (await add.json()).settings.calendarSources.at(-1).id;
    expect((await add.json()).settings.calendarSources.at(-1).color).toBe("feed");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/");
    const cal = page.locator('[data-wid="calendar"]');
    await expect(cal.getByText("Next thing")).toBeVisible();
    // Event dot uses the feed's own colour.
    const dot = await cal.locator(".agenda-row .dot").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(dot).toBe("rgb(52, 170, 220)");
    // Agenda: marker sits between the past and the upcoming event.
    const order = await cal.evaluate((w) => Array.from(w.querySelectorAll(".agenda-row, .now-marker")).map((el) => el.classList.contains("now-marker") ? "NOW" : el.textContent?.includes("Past") ? "past" : "next"));
    expect(order.join(",")).toContain("past,NOW,next");
    // Day view: red line with a dot in today's column.
    await cal.getByRole("radio", { name: "Day" }).or(cal.getByRole("button", { name: "Day" })).first().click();
    const line = cal.getByTestId("now-line");
    await expect(line).toHaveCount(1);
    const color = await line.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(color).not.toBe("rgba(0, 0, 0, 0)");
    // Hour height is adjustable in the widget settings and saved with the layout.
    const lineTop = () => line.evaluate((el) => parseFloat((el as HTMLElement).style.top));
    const t44 = await lineTop();
    await cal.locator('button[data-tip="Settings"]').click();
    await page.getByLabel("Hour height").fill("88");
    await page.keyboard.press("Escape");
    await expect.poll(lineTop).toBeCloseTo(t44 * 2, 0);
    await page.waitForTimeout(800);
    const layout = await (await page.request.get("/api/layout")).json();
    expect(layout.widgets.find((w: { id: string }) => w.id === "calendar").config.hourPx).toBe(88);
    if (process.env.SHOT) await cal.screenshot({ path: `${process.env.SHOT}/cal-day.png` });
    await page.request.delete(`/api/calendar/sources/${id}`);
    await putDoc(page, "settings", (s) => { s.timezone = origTz; });
  } finally {
    srv.close();
  }
});
