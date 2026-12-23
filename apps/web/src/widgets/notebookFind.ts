import type { EditorState } from "@codemirror/state";
import { runScopeHandlers, type EditorView, type Panel, type ViewUpdate } from "@codemirror/view";
import {
  SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, replaceAll, replaceNext, selectMatches, setSearchQuery,
} from "@codemirror/search";

// The Notebook's find and replace bar (DESIGN.md, Notebook), in place of CodeMirror's own panel.

const MAX_COUNT = 999;
const paths = { up: "m18 15-6-6-6 6", down: "m6 9 6 6 6-6", close: "M18 6 6 18M6 6l12 12" };
const icon = (d: string) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string>, children: (Node | string)[] = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

export function findPanel(view: EditorView): Panel {
  let query = getSearchQuery(view.state);
  const field = (label: string, main: boolean) => el("input", { class: "input", placeholder: label, "aria-label": label, spellcheck: "false", autocomplete: "off", ...(main && { "main-field": "true" }) });
  const find = field("Find", true), swap = field("Replace", false);
  const count = el("span", { class: "caption mono nb-find-count", role: "status" });
  const button = (label: string, run: () => void, text = label, cls = "btn small") => {
    const b = el("button", { type: "button", class: cls, ...(text !== label && { "aria-label": label, "data-tip": label }) });
    if (text.startsWith("<svg")) b.innerHTML = text; else b.textContent = text;
    b.addEventListener("click", run);
    return b;
  };
  const toggle = (label: string, text: string) => {
    const b = button(label, () => { b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); commit(); }, text, "icon-btn sm nb-find-opt");
    return b;
  };
  const caseOpt = toggle("Match case", "Aa"), wordOpt = toggle("Whole word", "ab"), regexOpt = toggle("Regular expression", ".*");
  const on = (b: HTMLElement) => b.getAttribute("aria-pressed") === "true";

  const show = () => {
    if (find.value !== query.search) find.value = query.search;
    if (swap.value !== query.replace) swap.value = query.replace;
    caseOpt.setAttribute("aria-pressed", String(query.caseSensitive));
    wordOpt.setAttribute("aria-pressed", String(query.wholeWord));
    regexOpt.setAttribute("aria-pressed", String(query.regexp));
  };
  const commit = () => {
    const q = new SearchQuery({ search: find.value, replace: swap.value, caseSensitive: on(caseOpt), wholeWord: on(wordOpt), regexp: on(regexOpt) });
    if (!q.eq(query)) view.dispatch({ effects: setSearchQuery.of(q) });
  };

  let hits: { from: number; to: number }[] = [];
  const collect = (state: EditorState) => {
    hits = [];
    if (!query.valid) return;
    const cursor = query.getCursor(state);
    for (let r = cursor.next(); !r.done && hits.length <= MAX_COUNT; r = cursor.next()) hits.push(r.value);
  };
  const label = (state: EditorState) => {
    const { from, to } = state.selection.main;
    const at = hits.findIndex((h) => h.from === from && h.to === to) + 1;
    const total = hits.length > MAX_COUNT ? `${MAX_COUNT}+` : String(hits.length);
    count.textContent = !query.search ? "" : !query.valid ? "Not a valid pattern" : !hits.length ? "No matches" : at ? `${at} of ${total}` : `${total} found`;
    find.setAttribute("aria-invalid", String(!!query.search && !hits.length));
  };

  const dom = el("div", { class: "nb-find", role: "search" }, [
    el("div", { class: "row" }, [
      find, count, button("Previous match (Shift+Enter)", () => findPrevious(view), icon(paths.up), "icon-btn sm"), button("Next match (Enter)", () => findNext(view), icon(paths.down), "icon-btn sm"),
      caseOpt, wordOpt, regexOpt,
    ]),
    el("div", { class: "row" }, [swap, button("Replace", () => replaceNext(view)), button("Replace all", () => replaceAll(view)), button("Select all", () => { selectMatches(view); view.focus(); })]),
    button("Close (Esc)", () => { closeSearchPanel(view); view.focus(); }, icon(paths.close), "icon-btn sm nb-find-close"),
  ]);
  find.addEventListener("input", commit);
  swap.addEventListener("input", commit);
  dom.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (runScopeHandlers(view, e, "search-panel")) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    commit();
    if (e.target === swap) replaceNext(view); else (e.shiftKey ? findPrevious : findNext)(view);
  });
  show(); collect(view.state); label(view.state);

  return {
    dom, top: true,
    mount: () => find.select(),
    update(u: ViewUpdate) {
      const next = getSearchQuery(u.state);
      const changed = !next.eq(query);
      if (changed) { query = next; show(); }
      if (changed || u.docChanged) collect(u.state);
      if (changed || u.docChanged || u.selectionSet) label(u.state);
    },
  };
}
