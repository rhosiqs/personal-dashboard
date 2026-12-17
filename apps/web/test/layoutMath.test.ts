import { describe, expect, it } from "vitest";
import { defaultLayout, minSizes, type LayoutItem, type WidgetType } from "@pd/shared";
import { fitResize, nearestFreeSpot, normalizeItems, overlaps, renderRects, scaleFor, pushResize, fitInPlace, pushDrop } from "../src/canvas/layoutMath";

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

describe("pushResize", () => {
  const it3 = () => [
    { i: "a", x: 24, y: 24, w: 400, h: 200, z: 1 },
    { i: "b", x: 440, y: 24, w: 400, h: 200, z: 1 },   // right of a, 16 px gap
    { i: "c", x: 856, y: 24, w: 400, h: 200, z: 1 },   // right of b
    { i: "d", x: 24, y: 240, w: 400, h: 200, z: 1 },   // below a
  ];
  it("pushes right, cascading, keeping the 16 px gaps", () => {
    const items = it3();
    const out = pushResize(items, "a", items[0], { ...items[0], w: 500 }, [1, 0], 1920);
    expect(out.find((x) => x.i === "a")!.w).toBe(500);
    expect(out.find((x) => x.i === "b")!.x).toBe(540);
    expect(out.find((x) => x.i === "c")!.x).toBe(956);
    expect(out.find((x) => x.i === "d")).toEqual(items[3]); // not in the way: stays
  });
  it("pushes down when growing down", () => {
    const items = it3();
    const out = pushResize(items, "a", items[0], { ...items[0], h: 300 }, [0, 1], 1920);
    expect(out.find((x) => x.i === "d")!.y).toBe(340);
    expect(out.find((x) => x.i === "b")).toEqual(items[1]);
  });
  it("stops at the right edge instead of pushing past it", () => {
    const items = it3();
    const out = pushResize(items, "a", items[0], { ...items[0], w: 2000 }, [1, 0], 1920);
    const c = out.find((x) => x.i === "c")!;
    expect(c.x + c.w).toBeLessThanOrEqual(1896);
    expect(c.x + c.w).toBeGreaterThan(1880);
    expect(out.find((x) => x.i === "a")!.w).toBeGreaterThan(400);
  });
  it("pushes up and left too, but not past the top or left margin", () => {
    const items = it3();
    const up = pushResize(items, "d", items[3], { ...items[3], y: 140, h: 300 }, [0, -1], 1920);
    expect(up.find((x) => x.i === "d")!.y).toBe(240); // a cannot move above y 24
    const left = pushResize(items, "b", items[1], { ...items[1], x: 340, w: 500 }, [-1, 0], 1920);
    expect(left.find((x) => x.i === "b")!.x).toBe(440);
  });
});

describe("fitInPlace", () => {
  it("fits a dropped widget into the free space next to a slightly wider neighbour", () => {
    const others = [
      { x: 24, y: 24, w: 420, h: 168 },   // Clock, a little wider than the column
      { x: 936, y: 24, w: 960, h: 576 },  // Notebook
      { x: 400, y: 704, w: 520, h: 200 }, // below
    ];
    const r = fitInPlace({ x: 440, y: 24, w: 520, h: 440 }, others, 1920, { w: 280, h: 200 })!;
    expect(r).toEqual({ x: 460, y: 24, w: 460, h: 440 });
  });
  it("gives up when the space is smaller than the minimum", () => {
    const others = [{ x: 24, y: 24, w: 700, h: 300 }, { x: 900, y: 24, w: 900, h: 300 }];
    expect(fitInPlace({ x: 700, y: 24, w: 400, h: 200 }, others, 1920, { w: 280, h: 100 })).toBeNull();
  });
});

describe("pushDrop", () => {
  it("pushes the widgets a drop lands on out of the way, the shortest way, cascading", () => {
    const items = [
      { i: "a", x: 24, y: 24, w: 400, h: 200, z: 1 },
      { i: "b", x: 24, y: 240, w: 400, h: 200, z: 1 },   // below a
      { i: "m", x: 1000, y: 24, w: 400, h: 300, z: 1 },  // the one being dropped
    ];
    const out = pushDrop(items, "m", { x: 24, y: 180, w: 400, h: 100 }, 1920)!;
    const g = (i: string) => out.find((x) => x.i === i)!;
    expect(g("m")).toMatchObject({ x: 24, y: 180, w: 400, h: 100 });
    // a cannot go up (top margin) or left (left margin); down (272 px) is shorter than right (416 px).
    expect(g("a")).toMatchObject({ x: 24, y: 296 });
    expect(g("b").y).toBe(512); // pushed on down by a, 16 px below it
  });
  it("never pushes past the left, right or top edge", () => {
    const items = [
      { i: "a", x: 24, y: 24, w: 600, h: 300, z: 1 },
      { i: "c", x: 1296, y: 24, w: 600, h: 300, z: 1 },
      { i: "m", x: 24, y: 900, w: 700, h: 200, z: 1 },
    ];
    const out = pushDrop(items, "m", { x: 600, y: 100, w: 700, h: 200 }, 1920)!;
    for (const b of out) { expect(b.x).toBeGreaterThanOrEqual(24); expect(b.x + b.w).toBeLessThanOrEqual(1896); expect(b.y).toBeGreaterThanOrEqual(24); }
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) expect(overlaps(out[i], out[j])).toBe(false);
  });
});
