// @ts-check
// What a row of the Fallback order runs on: the chip that says it, and its menu with the connection's models and, for
// the one chosen, its effort and context window. What the row leaves unsaid is the chat's own. DOM parts as the caller's.
import { h } from "../../lib/dom.js";
import { AGENT_LEVELS, familyName, levelWords, locate, memberFor, tuningOf, windowWords } from "./families.js";
import { rowNames, sameRow } from "./fallback-words.js";
import { ICONS } from "./icons.js";
import { segments } from "./parts.js";
import { popover } from "./ui.js";

/** @typedef {import("./fallback-chat.js").Row} Row */
/** @typedef {{ name: string, model: string, ids: string[] }} Offer */

/** The most models the menu lists at once; past it, the search finds the rest. */
const LISTED = 60;
const OWN = "The chat's own";

/** What a connection can run. @param {string} upstream @param {{ models: any[], families: any[] }} o @returns {Offer[]} */
export function offersOf(upstream, { models, families }) {
  const own = families.filter((f) => f.upstream === upstream && f.kind !== "other" && f.members?.length)
    .map((f) => ({ name: familyName(f), model: String(f.members[0].id), ids: f.members.map((/** @type {any} */ x) => String(x.id)) }));
  if (own.length) return own;
  const n = rowNames({ accounts: [], models, families });
  return models.filter((x) => x.upstream === upstream).map((x) => ({ name: n.model({ upstream, model: x.id }), model: String(x.id), ids: [String(x.id)] }));
}

/**
 * The effort and the context window a row can name for its model, each with what it names now. A model whose ids spell
 * one of them has the row name another of its ids; for the rest the row says it, or leaves it to the chat.
 * @param {Row} row @param {any[]} families
 * @returns {{ label: string, value: string, options: { id: string, label: string }[], as: (id: string) => Row }[]}
 */
export function tuningChoices(row, families) {
  const at = row.model ? locate(families, row.model) : null;
  if (!at) return [];
  const { family: f } = at;
  const named = tuningOf(at);
  /** @param {"effort" | "window"} axis @param {any} value @returns {Row} */
  const member = (axis, value) => ({ ...row, model: memberFor(f, { ...named, [axis]: value }, axis).id });
  /** @param {"effort" | "window"} axis @param {any} value @returns {Row} */
  const said = (axis, value) => { const { [axis]: _, ...rest } = row; return value ? { ...rest, [axis]: value } : rest; };
  const choices = [];
  const levels = (f.effort?.levels || []).filter((l) => AGENT_LEVELS.includes(l));
  if (levels.length && f.effort?.via === "name")
    choices.push({ label: "Effort", value: named.effort || "", options: [...(f.members.some((x) => !x.effort) ? [""] : []), ...levels].map((id) => ({ id, label: levelWords(id) })), as: (/** @type {string} */ id) => member("effort", id || null) });
  else if (levels.length)
    choices.push({ label: "Effort", value: row.effort || "", options: [{ id: "", label: OWN }, { id: "model", label: levelWords(null) }, ...levels.map((id) => ({ id, label: levelWords(id) }))], as: (/** @type {string} */ id) => said("effort", id) });
  const windows = f.window?.options || [];
  if (windows.length > 1 && f.window?.via === "name")
    choices.push({ label: "Context window", value: String(named.window || 0), options: windows.map((n) => ({ id: String(n), label: windowWords(n || f.window?.standard) || "Standard" })), as: (/** @type {string} */ id) => member("window", Number(id)) });
  else if (windows.length > 1)
    choices.push({ label: "Context window", value: String(row.window || ""), options: [{ id: "", label: OWN }, ...windows.map((n) => ({ id: String(n), label: windowWords(n) }))], as: (/** @type {string} */ id) => said("window", Number(id)) });
  return choices;
}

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
