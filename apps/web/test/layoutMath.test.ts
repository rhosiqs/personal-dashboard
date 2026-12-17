import { describe, expect, it } from "vitest";
import { defaultLayout, minSizes, type LayoutItem, type WidgetType } from "@pd/shared";
import { fitResize, nearestFreeSpot, normalizeItems, overlaps, renderRects, scaleFor } from "../src/canvas/layoutMath";

const typeOf = (id: string) => id as WidgetType;
const visible = () => {
  const l = defaultLayout();
  const vis = new Set(l.widgets.filter((w) => w.visible).map((w) => w.id));
  return { desktop: l.layouts.desktop.filter((i) => vis.has(i.i)), tablet: l.layouts.tablet.filter((i) => vis.has(i.i)) };
};
const noOverlap = (r: { x: number; y: number; w: number; h: number }[]) => {
  for (let a = 0; a < r.length; a++) for (let b = a + 1; b < r.length; b++) if (overlaps(r[a], r[b])) return false;
  return true;
};

describe("layout math", () => {
  it("default layouts have no overlaps and are already normal", () => {
    const { desktop, tablet } = visible();
    expect(noOverlap(desktop)).toBe(true);
    expect(noOverlap(tablet)).toBe(true);
    expect(normalizeItems(desktop, 1920, typeOf)).toBe(desktop);
    expect(normalizeItems(tablet, 1024, typeOf)).toBe(tablet);
  });

  it("at full width renders the stored layout unchanged", () => {
    const { desktop } = visible();
    const r = renderRects(desktop, 1, typeOf, 1920, 1920)!;
    for (const it of desktop) expect(r.find((x) => x.i === it.i)).toMatchObject({ x: it.x, y: it.y, w: it.w, h: it.h });
  });

  it.each([1200, 1280, 1366, 1440, 1600])("at %i px: nothing overlaps, nothing passes the right edge, nothing below min width", (vw) => {
    const { desktop } = visible();
    const s = scaleFor("desktop", vw);
    const r = renderRects(desktop, s, typeOf, Math.round(1920 * s), 1920)!;
    expect(noOverlap(r)).toBe(true);
    // Rows stay lined up: the widgets of each default column keep a common left edge.
    const at = (id: string) => r.find((x) => x.i === id)!;
    expect(new Set(["clock", "timer", "calendar", "month"].map((i) => at(i).x)).size).toBe(1);
    expect(new Set(["tasks", "projects", "journal"].map((i) => at(i).x)).size).toBe(1);
    expect(at("notebook").x).toBe(at("notes").x);
    expect(at("notebook").x + at("notebook").w).toBe(at("notes").x + at("notes").w);
    expect(at("notebook").y).toBe(24); // nothing was pushed down
    expect(at("journal").y).toBe(696);
    for (const x of r) {
      expect(x.x + x.w).toBeLessThanOrEqual(vw);
      expect(x.x).toBeGreaterThanOrEqual(0);
      expect(x.w).toBeGreaterThanOrEqual(minSizes[x.i as WidgetType].w);
    }
  });

  it.each([640, 768])("tablet at %i px is too narrow for the free layout (Notebook needs 400 px beside a 336 px column): the caller stacks it", (vw) => {
    const { tablet } = visible();
    expect(renderRects(tablet, scaleFor("tablet", vw), typeOf, vw, 1024)).toBeNull();
  });

  it.each([820, 900, 1023])("tablet at %i px fits the window without overlaps", (vw) => {
    const { tablet } = visible();
    const s = scaleFor("tablet", vw);
    const r = renderRects(tablet, s, typeOf, Math.round(1024 * s), 1024)!;
    expect(r).not.toBeNull();
    expect(noOverlap(r)).toBe(true);
    for (const x of r) expect(x.x + x.w).toBeLessThanOrEqual(vw);
  });

  it("repairs a saved layout with an overlap and a widget past the right edge", () => {
    const { desktop } = visible();
    const broken: LayoutItem[] = desktop.map((i) => (i.i === "notes" ? { ...i, x: 400, y: 500 } : i.i === "notebook" ? { ...i, x: 1700 } : i));
    const fixed = normalizeItems(broken, 1920, typeOf);
    expect(fixed).not.toBe(broken);
    expect(noOverlap(fixed)).toBe(true);
    for (const x of fixed) expect(x.x + x.w).toBeLessThanOrEqual(1920 - 24);
  });

  it("a drop on another widget moves to the nearest free spot", () => {
    const { desktop } = visible();
    const others = desktop.filter((i) => i.i !== "timer");
    const spot = nearestFreeSpot({ x: 420, y: 40, w: 172, h: 156 }, others, 1920, 160);
    expect(others.some((o) => overlaps(spot, o))).toBe(false);
    expect(spot.x + spot.w).toBeLessThanOrEqual(1896);
  });

  it("a resize into a neighbour stops before it", () => {
    const prev = { x: 24, y: 24, w: 360, h: 168 };
    const others = [{ x: 400, y: 24, w: 520, h: 440 }];
    const r = fitResize(prev, { ...prev, w: 600 }, others, 1920, { w: 240, h: 140 });
    expect(r.w).toBe(360);
    expect(overlaps(r, others[0])).toBe(false);
    const down = fitResize(prev, { ...prev, h: 400 }, [{ x: 24, y: 208, w: 172, h: 156 }], 1920, { w: 240, h: 140 });
    expect(down.h).toBe(168);
  });
});
