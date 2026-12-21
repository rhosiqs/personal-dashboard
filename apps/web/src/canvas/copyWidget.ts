import { ownedBy, type Layout, type Widget } from "@pd/shared";
import { store } from "../lib/store";
import { uid } from "../lib/util";
import { ensureItems, placeOnTab } from "./layoutMath";

/**
 * Copy a widget to a board tab together with its own data (2026-12-21): sticky notes, quick links,
 * project cards and journal entries are duplicated with new ids for the copy. Settings and size come along.
 * A Notebook copy shares the notebook files (as every Notebook does); Calendar, Month and Tasks copies show
 * the same feeds and tasks; a Timer or Stopwatch copy starts stopped.
 */
export function copyWidgetTo(w: Widget, tab: string): string {
  const id = `${w.type}-${uid(8)}`;
  const now = new Date().toISOString();
  store.update("layout", (l: Layout) => {
    l.widgets.push({ ...structuredClone(w), id, tab, visible: true });
    // Same size as the original on both free layouts; placeOnTab then finds it a free spot on the tab.
    for (const key of ["desktop", "tablet"] as const) {
      const it = l.layouts[key].find((x) => x.i === w.id);
      if (it) l.layouts[key].push({ ...it, i: id });
    }
    const out = ensureItems(l);
    placeOnTab(out, id, tab);
    return out;
  });
  if (w.type === "notes") store.update("notes", (d) => {
    for (const n of d.notes.filter((x) => x.widgetId === w.id)) d.notes.push({ ...structuredClone(n), id: uid(), widgetId: id, updatedAt: now });
  });
  if (w.type === "quicklinks") store.update("quicklinks", (d) => {
    for (const g of d.groups.filter((x) => ownedBy(x, w))) {
      d.groups.push({ ...structuredClone(g), id: uid(), widgetId: id, links: g.links.map((k) => ({ ...structuredClone(k), id: uid() })) });
    }
  });
  if (w.type === "projects") store.update("projects", (d) => {
    for (const p of d.projects.filter((x) => ownedBy(x, w))) d.projects.push({ ...structuredClone(p), id: uid(), widgetId: id });
  });
  if (w.type === "journal") store.update("journal", (d) => {
    for (const e of d.entries.filter((x) => ownedBy(x, w) && !x.draft)) d.entries.push({ ...structuredClone(e), id: uid(), widgetId: id });
  });
  return id;
}
