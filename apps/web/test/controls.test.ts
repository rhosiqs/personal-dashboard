import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDateText, parseTimeText, shiftMonths, showDate, showTime } from "../src/lib/dateInput";
import { hexToHsv, hsvToHex, normHex } from "../src/lib/color";

const today = "2026-12-23";

describe("typed dates", () => {
  it.each([
    ["2027-02-03", "2027-02-03"], ["2027/2/3", "2027-02-03"], ["12/24", "2026-12-24"], ["1/5", "2027-01-05"], ["1/5/2026", "2026-01-05"],
    ["Dec 25", "2026-12-25"], ["dec. 25", "2026-12-25"], ["25 December 2028", "2028-12-25"], ["Mar 1", "2027-03-01"], ["today", today], ["Tomorrow", "2026-12-24"], ["  ", ""],
  ])("%s", (text, key) => expect(parseDateText(text, today)).toBe(key));
  it.each(["2026-02-30", "13/1", "soon", "Foo 3", "31"])("%s is refused", (t) => expect(parseDateText(t, today)).toBeNull());
  it("reads back what the field shows", () => {
    for (const k of ["2026-12-23", "2028-02-29", "2027-05-01"]) expect(parseDateText(showDate(k), today)).toBe(k);
    expect(showDate("2026-12-23")).toBe("Wed, Dec 23, 2026");
  });
  it("moves by months without skipping short ones", () => {
    expect(shiftMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(shiftMonths("2027-01-15", -1)).toBe("2026-12-15");
    expect(shiftMonths("2028-02-29", 12)).toBe("2029-02-28");
  });
});

describe("typed times", () => {
  it.each([["9", "09:00"], ["930", "09:30"], ["0930", "09:30"], ["21:05", "21:05"], ["9:30 pm", "21:30"], ["12am", "00:00"], ["12 PM", "12:00"], ["9p", "21:00"], ["", ""]])(
    "%s", (text, time) => expect(parseTimeText(text)).toBe(time));
  it.each(["24:00", "9:60", "13pm", "0am", "noon"])("%s is refused", (t) => expect(parseTimeText(t)).toBeNull());
  it("reads back both clock formats", () => {
    for (const t of ["00:00", "00:30", "12:00", "14:05"]) { expect(parseTimeText(showTime(t, true))).toBe(t); expect(parseTimeText(showTime(t, false))).toBe(t); }
  });
});

describe("no browser-drawn controls", () => {
  // Every one of these has a themed replacement in src/ui; data-tip takes the place of title.
  const files = readdirSync(new URL("../src", import.meta.url), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
  it.each(files)("%s", (f) => {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    expect(src).not.toMatch(/<(select|datalist|progress|meter)\b|type="(date|time|datetime-local|month|week|color)"/);
    expect(src).not.toMatch(/<[a-z]+( [\w-]+=("[^"]*"|\{[^{}<>]*\}))* title=/);
    if (!f.endsWith("NumberField.tsx")) expect(src).not.toMatch(/type="number"/);
    expect(src).not.toMatch(/(^|[^.\w])(alert|confirm|prompt)\(/);
  });
});

describe("colours", () => {
  it("survives hex to HSV and back", () => {
    for (const h of ["#000000", "#ffffff", "#7aa2ea", "#1a73e8", "#e5706a", "#00ff80", "#808080"]) expect(hsvToHex(hexToHsv(h))).toBe(h);
  });
  it("normalises typed HEX", () => {
    expect(normHex("1A73E8")).toBe("#1a73e8"); expect(normHex("#abc")).toBe("#aabbcc"); expect(normHex("#12")).toBeNull();
  });
});
