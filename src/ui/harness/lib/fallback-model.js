// @ts-check
// What a row of the Fallback order runs on: the chip that says it, and its menu with the connection's models and, for
// the one chosen, its effort and context window. What the row leaves unsaid is the chat's own. DOM parts as the caller's.
import { h } from "../../lib/dom.js";
import { LISTED, offersOf, tuningChoices } from "./fallback-edit.js";
import { rowNames, sameRow } from "./fallback-words.js";
import { ICONS } from "./icons.js";
import { segments } from "./parts.js";
import { popover } from "./ui.js";

/** @typedef {import("./fallback-chat.js").Row} Row */

/**
 * The chip and its menu. What is chosen there is handed to `onPick` whole, as the menu closes.
 * @param {{ row: Row, name: string, models: any[], families: any[], keeps?: boolean, taken: (row: Row) => boolean,
 *   onPick: (row: Row) => void, h?: typeof h, popover?: typeof popover, class?: string, align?: "start" | "end" }} o  `keeps`: the row may keep
 *   the chat's model; `taken`: another row has it
 */
export function modelChip(o) {
  const m = o.h || h;
  const { row, families } = o;
  const list = offersOf(row.upstream, o);
  const label = rowNames({ accounts: [], models: o.models, families }).runs(row) || "The chat's own model";
  const chip = m("button", { type: "button", class: ["pt-chip fb-model", o.class].filter(Boolean).join(" "), "aria-haspopup": "dialog", "aria-label": `Model for ${o.name}: ${label}`, title: "Model, effort and context window", onclick: () => open() },
    m("span", {}, label), m("span", { class: "fb-caret", "aria-hidden": "true", html: ICONS.chevronDown }));
  function open() {
    let at = row;
    const rows = m("div", { class: "fb-models", role: "listbox", "aria-label": "Models" });
    const tune = m("div", { class: "fb-tune" });
    const search = m("input", { class: "fb-search", type: "search", placeholder: "Search models", "aria-label": "Search models" });
    const choose = (/** @type {Row} */ next) => { at = next; draw(); };
    /** @param {string} name @param {Row} next @param {readonly (string | null)[]} ids */
    const option = (name, next, ids) => {
      const on = ids.includes(at.model || null);
      return m("button", { type: "button", role: "option", class: "fb-option", "aria-selected": String(on), ...(!on && o.taken(next) && { disabled: "", title: "In the order" }), onclick: () => { if (!on) choose(next); } },
        m("span", { class: "pt-grow" }, name), on ? m("span", { html: ICONS.check, "aria-hidden": "true" }) : null);
    };
    const draw = () => {
      const q = String(/** @type {any} */ (search).value || "").trim().toLowerCase();
      const hits = list.filter((x) => `${x.name} ${x.model}`.toLowerCase().includes(q));
      rows.replaceChildren(...[
        o.keeps && !q ? option("The chat's own model", { upstream: row.upstream, model: null }, [null]) : null,
        ...hits.slice(0, LISTED).map((x) => option(x.name, { upstream: row.upstream, model: x.model }, x.ids)),
        hits.length > LISTED ? m("div", { class: "pt-d fb-rest" }, `${hits.length - LISTED} more. Type to find one.`) : null,
        !hits.length ? m("div", { class: "pt-d fb-rest" }, "No model matches.") : null,
      ].filter(Boolean));
      tune.replaceChildren(...tuningChoices(at, families).map((c) => m("div", { class: "fb-effort" }, m("div", { class: "pt-d" }, c.label),
        segments(m, { label: c.label, value: c.value, options: c.options, onChange: (id) => choose(c.as(id)) }))));
    };
    search.addEventListener("input", draw);
    draw();
    (o.popover || popover)(chip, m("div", { class: "fb-menu" }, list.length > 8 ? search : null, rows, tune), { width: 380, align: o.align || "end", label: "Model, effort and context window",
      onClose: () => { if (JSON.stringify(at) !== JSON.stringify(row) && !(!sameRow(at, row) && o.taken(at))) o.onPick(at); } });
    if (list.length > 8) /** @type {any} */ (search).focus?.();
  }
  return chip;
}
