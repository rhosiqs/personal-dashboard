import { tabsOf, type Layout } from "@pd/shared";
import { useDoc } from "../lib/store";
import { navigate, useLocation } from "./router";

/** The board tab shown now: ?tab= in the URL (nothing is stored in the browser), else the first tab. */
export function useActiveTab(): string {
  const layout = useDoc("layout");
  const { query } = useLocation();
  return activeTabFor(layout, query.get("tab"));
}

export function activeTabFor(layout: Pick<Layout, "tabs">, q: string | null): string {
  const tabs = tabsOf(layout);
  return q && tabs.some((t) => t.id === q) ? q : tabs[0].id;
}

export function setActiveTab(id: string, first: string) {
  const u = new URL(location.href);
  if (id === first) u.searchParams.delete("tab"); else u.searchParams.set("tab", id);
  navigate(u.pathname + u.search, true); // also scrolls to the top
}
