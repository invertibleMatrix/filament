// @ts-check
// Where one chat runs (the design's board 1B): the menu the picker's Fallback chip opens. The default order, one of the
// person's presets, or a row alone. One press sets it.
import { h } from "../../lib/dom.js";
import { api } from "./api.js";
import { pinMenu, pinTo, whereNext } from "./fallback-chat.js";
import { makerGlyph } from "./makers.js";
import { tile, words } from "./parts.js";
import { popover, toast as pageToast } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("./fallback-chat.js").AccountChoice} AccountChoice */
/** @typedef {import("./fallback-chat.js").Row} Row */
/** @typedef {ReturnType<typeof import("./fallback-words.js").ordersOf>[number]} OneOrder */

/**
 * @param {HTMLElement} anchor
 * @param {{ choice: AccountChoice, accounts: AgentRow[], models: any[], families: any[], preview?: Promise<any> | null, onEdit: () => void,
 *   onClose?: () => void, h?: typeof h, api?: typeof api, popover?: typeof popover, toast?: typeof pageToast, clock?: () => number }} o
 */
export function openFallbackPin(anchor, o) {
  const m = o.h || h;
  const call = o.api || api;
  const say = o.toast || pageToast;
  const now = (o.clock || Date.now)();
  const { choice, accounts } = o;
  const book = { accounts, models: o.models, families: o.families };
  const error = m("div", { class: "fb-error", role: "alert" });
  const list = m("div", { class: "fb-pins", role: "radiogroup", "aria-label": "This chat runs on" }, m("p", { class: "pt-d fb-rest" }, "Reading the order…"));
  const box = m("div", { class: "fb-pinmenu" }, m("div", { class: "pt-h", "aria-hidden": "true" }, "This chat runs on"), list, error,
    m("div", { class: "fb-sep" }), m("button", { type: "button", class: "fb-pin", onclick: () => { card.close(); o.onEdit(); } }, m("span", { class: "pt-grow" }, "Edit orders and presets…"), m("span", { class: "pt-faint" }, "also in Library › Accounts")));
  const card = (o.popover || popover)(anchor, box, { side: "top", align: "end", width: 552, label: "This chat runs on", onClose: o.onClose });
  card.el?.classList?.add("aq-pop", "is-raised");
  let busy = false;

  /** @param {OneOrder} of @param {Row | null} row  null: the order itself */
  async function choose(of, row) {
    if (busy) return;
    busy = true;
    error.replaceChildren();
    try {
      const said = await pinTo(of, row, choice, book, call);
      card.close();
      say(said);
    } catch (e) {
      error.replaceChildren(e instanceof Error ? e.message : String(e));
      card.place?.();
    } finally { busy = false; }
  }

  /** @param {any} view @param {Awaited<ReturnType<typeof whereNext>>} where */
  function draw(view, where) {
    const menu = pinMenu(view, where, choice, book, now);
    /** @param {boolean} checked @param {OneOrder} of @param {Row | null} row @param {any} label @param {any} sub @param {boolean} off @param {any} mark */
    const option = (checked, of, row, label, sub, off, mark) => m("button", { type: "button", role: "radio", class: "fb-pin", "aria-checked": String(checked), tabindex: checked ? "0" : "-1", ...(off && { disabled: "" }), onclick: () => void choose(of, row) },
      m("span", { class: "pt-radio", "aria-hidden": "true" }), row ? mark : null, words(m, label, sub), row ? null : mark);
    list.replaceChildren(
      ...menu.orders.map((x) => option(x.on, x.of, null, m("b", {}, x.name),
        [m("div", {}, x.chain), x.waits ? m("div", { class: `fb-waits${x.waits.length ? " is-amber" : ""}` }, x.waits.length ? `Could stop: ${x.waits.join(" · ")}` : "Goes on by itself while you are away") : null],
        x.off, x.here ? m("span", { class: "pt-chip is-green" }, x.here) : null)),
      m("div", { class: "fb-sep" }),
      ...menu.alone.map((x) => option(x.on, x.of, x.row, x.name, x.sub, !!x.off, tile(m, x.maker, makerGlyph, true))));
    const radios = /** @type {any[]} */ (Array.from(list.querySelectorAll?.(".fb-pin") || [])).filter((b) => !b.hasAttribute("disabled"));
    radios.forEach((b, i) => b.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!by) return;
      e.preventDefault();
      radios[(i + by + radios.length) % radios.length].focus();
    }));
    card.place?.();
    (radios.find((b) => b.getAttribute("aria-checked") === "true") || radios[0])?.focus?.();
  }

  void Promise.all([call("/fallback-order"), Promise.resolve(choice.onOrder ? o.preview || whereNext(accounts, choice, call) : null).catch(() => null)])
    .then(([view, where]) => draw(view, where))
    .catch((e) => list.replaceChildren(m("p", { class: "pt-d fb-rest" }, e instanceof Error ? e.message : String(e))));
  return card;
}
