// @ts-check
// Adding a row to the Fallback order (the design's board 1D): any login of a coding agent, or a provider's key, with
// the model it goes on with (fallback-model.js).
import { h } from "../../lib/dom.js";
import { PROVIDERS, fallbacksIn } from "./fallback-edit.js";
import { rowNames } from "./fallback-words.js";
import { modelChip } from "./fallback-model.js";
import { makerGlyph } from "./makers.js";
import { pill, segments, tile, words } from "./parts.js";
import { routeFor } from "./router.js";
import { dialog, popover } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("./fallback-chat.js").Row} Row */
/** @typedef {import("./account-order.js").Order} Order */

/**
 * @param {{ group: AgentRow[], models: any[], families: any[], order: Order, clock: () => number, onAdd: (row: Row) => void,
 *   onLeave: () => void, h?: typeof h, dialog?: typeof dialog, popover?: typeof popover }} o
 */
export function addFallback(o) {
  const m = o.h || h;
  const { group, models, families, order } = o;
  const n = rowNames({ accounts: group, models, families, rows: order.rows });
  const { tabs, rows: rowsIn, present } = fallbacksIn({ group, models, families, order, names: n, now: o.clock() });

  /** @param {Row} row @param {string} sub */
  const held = (row, sub) => m("div", { class: "pt-r" }, tile(m, n.maker(row), makerGlyph, true), words(m, n.full(row), sub), m("span", { class: "pt-faint fb-in" }, "✓ In the order"));

  /** @param {Row} start @param {string} sub @param {boolean} keeps */
  function offer(start, sub, keeps) {
    let at = start;
    const box = m("div", { class: "pt-r" });
    const draw = () => box.replaceChildren(tile(m, n.maker(at), makerGlyph, true), words(m, n.full(at), sub),
      modelChip({ h: m, popover: o.popover, row: at, name: n.full(at), models, families, keeps, taken: present, onPick: (row) => { at = row; draw(); } }),
      pill(m, "Add", () => { d.close(); o.onAdd(at); }, { label: `Add ${[n.full(at), n.runs(at)].filter(Boolean).join(" · ")}` }));
    draw();
    return box;
  }

  let tab = tabs[0]?.id ?? PROVIDERS;
  const area = m("div", { class: "fb-choices" });
  const go = (/** @type {string} */ section, /** @type {string} */ text) => m("a", { href: routeFor("settings", { section }), onclick: () => { d.close(); o.onLeave(); } }, text);
  const draw = () => {
    const rows = rowsIn(tab).map((x) => (x.held ? held(x.row, x.sub) : offer(x.row, x.sub, x.keeps)));
    const agent = tabs.find((t) => t.id === tab)?.label || "";
    area.replaceChildren(
      ...(tabs.length > 1 ? [segments(m, { label: "Where from", value: tab, options: tabs, onChange: (id) => { tab = id; draw(); } })] : []),
      rows.length ? m("div", { class: "pt-grp" }, ...rows) : m("p", { class: "pt-d" }, "Nothing here to add."),
      m("div", { class: "fb-links pt-d" }, ...(tab === PROVIDERS ? [] : [`Not signed in to another ${agent} account? `, go("agents", "Sign in…"), " · "]), "A provider's key: ", go("providers", "Providers › Add a provider")));
  };
  const d = (o.dialog || dialog)({ title: "Add a fallback", cls: "fb-addsheet", description: "Pick an account and its model. Adding a key is in Providers.", body: area });
  draw();
  /** @type {any} */ (area.querySelector?.('[aria-checked="true"]'))?.focus?.();
  return d;
}
