// @ts-check
// The picker of an agent's card for a list of any length (Library › Agents, library/agents.js): its skills, the agents
// an orchestrator may launch, its MCP servers, in a popover over the editor, searched by name and by what each is for, a
// row each with its tick. It stays open, so several go on in one visit; a second press takes one off. Yours first, then
// those that come with Filament. Built with an injected `h` and popover, so it runs on the fake DOM; `found` is pure.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { popover } from "../lib/ui.js";

/** One to pick: `name`, what `toggle` is handed; `label`, how it reads where that is another. @typedef {{ name: string, label?: string, description: string, shipped?: boolean }} Pick */

/** @param {unknown} s */
const low = (s) => String(s ?? "").toLowerCase();

/**
 * Those that hold every word of a search, in their name or in what they are for: those named so first (the whole name,
 * then a name that starts with it, then one that holds it), each lot in the order it came.
 * @template {Pick} T
 * @param {readonly T[]} items @param {string} query @returns {T[]}
 */
export function found(items, query) {
  const q = low(query).trim();
  if (!q) return [...items];
  const words = q.split(/\s+/);
  const dashed = words.join("-");
  /** @param {T} s */
  const rank = (s) => {
    const name = low(s.name);
    if (name === dashed) return 0;
    if (name.startsWith(dashed)) return 1;
    if (words.every((w) => name.includes(w)) || (s.label && low(s.label).startsWith(q))) return 2;
    const all = `${name} ${low(s.label)} ${low(s.description)}`;
    return words.every((w) => all.includes(w)) ? 3 : 4;
  };
  return items.map((s) => ({ s, at: rank(s) })).filter((x) => x.at < 4).sort((a, b) => a.at - b.at).map((x) => x.s);
}

/**
 * Open it under its button. `what`: one of them, in a word ("skill"); `on`: those the card holds now, by name, lower
 * case; `toggle`: put one on the card or take it off.
 * @param {HTMLElement} anchor
 * @param {{ what: string, items: readonly Pick[], on: () => ReadonlySet<string>, toggle: (name: string) => void, onClose?: () => void,
 *   h?: typeof h, popover?: typeof popover }} o
 */
export function openTickPick(anchor, o) {
  const m = o.h || h;
  const search = /** @type {HTMLInputElement} */ (m("input", { class: "mp-search-input", type: "text", placeholder: `Search ${o.what}s`, "aria-label": `Search ${o.what}s`, spellcheck: "false", role: "combobox", "aria-expanded": "true", "aria-controls": "skp-list" }));
  const list = m("div", { class: "skp-list", id: "skp-list", role: "listbox", "aria-label": `${o.what[0].toUpperCase()}${o.what.slice(1)}s`, "aria-multiselectable": "true" });
  const count = m("span", { class: "skp-count", role: "status" });
  /** The rows on show, in order. @type {{ s: Pick, id: string, el: HTMLElement }[]} */
  let shown = [];
  let hi = 0;

  const paintHi = (scroll = false) => {
    shown.forEach((r, i) => r.el.classList.toggle("is-hi", i === hi));
    const at = shown[hi];
    if (at) search.setAttribute("aria-activedescendant", at.id);
    else search.removeAttribute("aria-activedescendant");
    if (scroll) at?.el.scrollIntoView({ block: "nearest" });
  };
  /** @param {Pick} s */
  const press = (s) => {
    o.toggle(s.name);
    paintOn();
    search.focus({ preventScroll: true });
  };
  const rows = o.items.map((s, i) => {
    const id = `skp-row-${i}`;
    const el = m("button", {
      class: "skp-row", type: "button", role: "option", tabindex: "-1", id, "data-pick": s.name,
      onclick: () => press(s),
      onpointermove: () => { const at = shown.findIndex((r) => r.s === s); if (at >= 0 && at !== hi) { hi = at; paintHi(); } },
    },
      m("span", { class: "skp-tick", "aria-hidden": "true", html: ICONS.check }),
      m("span", { class: "skp-text" },
        m("span", { class: "skp-name" }, s.label || s.name),
        s.description ? m("span", { class: "skp-desc", title: s.description }, s.description) : null));
    return { s, id, el };
  });
  const rowOf = new Map(rows.map((r) => [r.s, r]));

  /** Which are on the card, and how many. */
  function paintOn() {
    const carried = o.on();
    let on = 0;
    for (const { s, el } of rows) {
      const has = carried.has(low(s.name));
      if (has) on += 1;
      el.classList.toggle("is-on", has);
      el.setAttribute("aria-selected", has ? "true" : "false");
    }
    count.replaceChildren(on ? `${on} of ${rows.length} added` : `${rows.length} ${o.what}${rows.length === 1 ? "" : "s"}`);
  }
  const draw = () => {
    const query = String(search.value || "").trim();
    const hits = found(o.items, query);
    const groups = [
      { label: "Yours", hits: hits.filter((s) => !s.shipped) },
      { label: "Come with Filament", hits: hits.filter((s) => s.shipped) },
    ].filter((g) => g.hits.length);
    // Searched, the best match leads whichever lot it is of.
    const lots = query ? [{ label: "", hits }] : groups;
    shown = lots.flatMap((g) => g.hits.map((s) => /** @type {(typeof rows)[number]} */ (rowOf.get(s))));
    list.replaceChildren(...(shown.length
      ? lots.flatMap((g) => [...(g.label && groups.length > 1 ? [m("div", { class: "mp-group" }, g.label)] : []), ...g.hits.map((s) => /** @type {(typeof rows)[number]} */ (rowOf.get(s)).el)])
      : [m("p", { class: "skp-none" }, `No ${o.what} matches “${query}”.`)]));
    hi = 0;
    list.scrollTop = 0;
    paintHi();
  };
  search.addEventListener("input", draw);
  search.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step && shown.length) {
      e.preventDefault();
      hi = (hi + step + shown.length) % shown.length;
      paintHi(true);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[hi]) press(shown[hi].s);
    }
  });
  paintOn();
  draw();
  const box = m("div", { class: "mp skp" },
    m("div", { class: "mp-search" }, m("span", { class: "mp-search-ic", "aria-hidden": "true", html: ICONS.search }), search),
    list,
    m("div", { class: "mp-foot" }, count, m("button", { class: "mp-edit-order", type: "button", onclick: () => pop.close() }, "Done")));
  const pop = (o.popover || popover)(anchor, box, { width: 480, label: `Add ${o.what}s`, onClose: o.onClose });
  if (pop.el?.isConnected === false) return pop;
  pop.el?.classList?.add("aq-pop", "is-raised");
  // The list keeps the height it opened with: a search never moves it from under the pointer.
  if (list.offsetHeight) list.style.minHeight = `${list.offsetHeight}px`;
  pop.place?.();
  search.focus({ preventScroll: true });
  return pop;
}
