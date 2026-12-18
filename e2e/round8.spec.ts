import { expect, test, type Page } from "@playwright/test";
import { defaultLayout } from "../packages/shared/src/defaults";

async function resetLayout(page: Page) {
  const cur = await (await page.request.get("/api/layout")).json();
  const r = await page.request.put("/api/layout", { data: defaultLayout(), headers: { "if-match": String(cur.rev) } });
  expect(r.ok()).toBe(true);
}
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR42mP8z8DwnwEIGAEAGgQC/ndvTiAAAAAASUVORK5CYII=";

test.beforeEach(async ({ page }) => { await resetLayout(page); });

test("symbol stretches with its box from an edge; corners keep its proportions", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.getByRole("button", { name: /Edit layout/ }).click();
  await page.getByRole("button", { name: "Insert" }).click();
  await page.locator(".popover").getByRole("button", { name: "Symbol ➜" }).click();
  const sym = page.locator('.el-item[data-kind="symbol"]');
  const b0 = (await sym.boundingBox())!;
  // Toolbar swatches stay round (not squashed).
  const sw = (await page.getByRole("button", { name: "Colour: green" }).boundingBox())!;
  expect(Math.abs(sw.width - sw.height)).toBeLessThan(1);
  // Drag the right edge 200 px: wider, same height, and the drawn arrow fills the new width.
  const e = (await sym.locator(".el-h-e").boundingBox())!;
  await page.mouse.move(e.x + 6, e.y + 6);
  await page.mouse.down();
  await page.mouse.move(e.x + 206, e.y + 6, { steps: 5 });
  await page.mouse.up();
  const b1 = (await sym.boundingBox())!;
  expect(b1.width).toBeGreaterThan(b0.width + 180);
  expect(Math.abs(b1.height - b0.height)).toBeLessThan(2);
  const svg = (await sym.locator("svg").boundingBox())!;
  expect(Math.abs(svg.width - b1.width)).toBeLessThan(2);
  const glyph = (await sym.locator("svg text").boundingBox())!;
  expect(glyph.width).toBeGreaterThan(b1.width * 0.6); // stretched with the box, not a small centred glyph
  // Corner: proportional.
  const ratio = b1.width / b1.height;
  const c = (await sym.locator(".el-h-se").boundingBox())!;
  await page.mouse.move(c.x + 6, c.y + 6);
  await page.mouse.down();
  await page.mouse.move(c.x + 106, c.y + 6, { steps: 5 });
  await page.mouse.up();
  const b2 = (await sym.boundingBox())!;
  expect(b2.width).toBeGreaterThan(b1.width + 60);
  expect(Math.abs(b2.width / b2.height - ratio)).toBeLessThan(0.1);
});

test("dropping an image file on the board adds it to the shown tab, stored on the server", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await expect(page.locator(".board .widget").first()).toBeVisible();
  await page.evaluate(async (b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bin], "dot.png", { type: "image/png" });
    const dt = new DataTransfer();
    dt.items.add(file);
    const board = document.querySelector(".board")!;
    const r = board.getBoundingClientRect();
    for (const type of ["dragenter", "dragover", "drop"]) {
      board.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 600, clientY: r.top + 300 }));
    }
  }, PNG_B64);
  const img = page.locator('.el-item[data-kind="image"] img');
  await expect(img).toBeVisible();
  expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(2);
  await expect.poll(async () => (await (await page.request.get("/api/layout")).json()).elements?.[0]?.image ?? "").toMatch(/\.png$/);
  const el = (await (await page.request.get("/api/layout")).json()).elements[0];
  expect(el.tab).toBe("main");
  expect(el.w / el.h).toBeCloseTo(2, 1);
  // In normal mode the picture lets clicks through to the widgets below.
  expect(await page.locator('.el-item[data-kind="image"]').evaluate((e) => getComputedStyle(e).pointerEvents)).toBe("none");
});
