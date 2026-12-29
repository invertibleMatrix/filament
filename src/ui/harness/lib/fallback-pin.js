// @ts-check
// Where one chat runs (the design's board 1B): the menu the picker's Fallback chip opens. The default order, one of the
// person's presets, or a row alone. One press sets it.
import { h } from "../../lib/dom.js";
import { api } from "./api.js";
import { previewAccounts, whereNext } from "./account-order.js";
import { ordersOf, rowNames, sameRow, usageOf, waitsFor } from "./fallback-words.js";
import { makerGlyph } from "./makers.js";
import { tile, words } from "./parts.js";
import { popover, toast as pageToast } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("../composer/model.js").AccountChoice} AccountChoice */
/** @typedef {import("./account-order.js").Row} Row */

/**
 * The row as a chat set to it alone runs it: its own model, else the chat's as that login names it. Null where the
 * login does not offer it.
 * @param {Row} row @param {AccountChoice} choice @param {readonly any[]} models @param {ReturnType<typeof rowNames>} names
 * @returns {(Row & { model: string }) | null}
 */
export function pinned(row, choice, models, names) {
  if (row.model) return { ...row, model: row.model };
  const here = models.find((x) => x.id === choice.model?.replace(/^agent\//, ""));
  if (row.upstream === here?.upstream || row.upstream === choice.upstream) return { ...row, model: choice.model };
  if (!here || !names.login(here.upstream)?.agent || names.login(here.upstream)?.agent !== names.login(row.upstream)?.agent) return null;
  const sent = (/** @type {any} */ x) => x.upstreamModel || x.id.slice(x.id.indexOf("/") + 1);
  const same = models.find((x) => x.upstream === row.upstream && sent(x) === sent(here));
  return same ? { ...row, model: same.id } : null;
}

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
  const { choice, accounts, models, families } = o;
  const error = m("div", { class: "fb-error", role: "alert" });
  const list = m("div", { class: "fb-pins", role: "radiogroup", "aria-label": "This chat runs on" }, m("p", { class: "pt-d fb-rest" }, "Reading the order…"));
  const box = m("div", { class: "fb-pinmenu" }, m("div", { class: "pt-h", "aria-hidden": "true" }, "This chat runs on"), list, error,
    m("div", { class: "fb-sep" }), m("button", { type: "button", class: "fb-pin", onclick: () => { card.close(); o.onEdit(); } }, m("span", { class: "pt-grow" }, "Edit orders and presets…"), m("span", { class: "pt-faint" }, "also in Library › Accounts")));
  const card = (o.popover || popover)(anchor, box, { side: "top", align: "end", width: 552, label: "This chat runs on", onClose: o.onClose });
  card.el?.classList?.add("aq-pop", "is-raised");
  let busy = false;

  /** @param {ReturnType<typeof ordersOf>[number]} of @param {Row | null} row  null: the order itself */
  async function choose(of, row) {
    const { order } = of;
    if (busy) return;
    busy = true;
    error.replaceChildren();
    const names = rowNames({ accounts, models, families, rows: order.rows });
    try {
      const latest = ordersOf(await call("/fallback-order")).find((x) => x.id === of.id)?.order;
      if (JSON.stringify(latest) !== JSON.stringify(order)) throw new Error("The order changed. Open this menu again.");
      const agent = accounts.find((a) => a.agent === choice.automatic && (of.id || a.priority?.policy));
      const policy = agent?.priority?.policy || null;
      if (!row && agent && !order.rows.some((/** @type {Row} */ r) => r.model)) {
        const checked = await previewAccounts(agent, { ...choice, preset: of.id }, policy, call);
        if (checked.error) throw new Error(checked.error);
      }
      const target = row && pinned(row, choice, models, names);
      if (row && !target) throw new Error("This login does not offer the chat's model.");
      if (!await choice.save(row ? null : choice.automatic || "order", !row && !!choice.recovery, policy, target || undefined, of.id))
        throw new Error("The chat or its model changed. Open this menu again.");
      card.close();
      say(row ? `This chat runs on ${names.full(row)} alone` : of.id ? `This chat falls back by ${of.name}` : `This chat uses the ${of.name}`);
    } catch (e) {
      error.replaceChildren(e instanceof Error ? e.message : String(e));
      card.place?.();
    } finally { busy = false; }
  }

  /** @param {any} view @param {Awaited<ReturnType<typeof whereNext>>} where */
  function draw(view, where) {
    const orders = ordersOf(view);
    const on1 = orders.find((x) => x.id === (choice.preset || null)) || orders[0];
    const { order, rows: info } = on1;
    const names = rowNames({ accounts, models, families, rows: order.rows });
    const rows = order.rows.slice();
    const own = { upstream: choice.upstream || "", model: choice.model };
    if (choice.upstream && !rows.some((/** @type {Row} */ r) => r.upstream === own.upstream && (!r.model || r.model === own.model)))
      rows.unshift({ upstream: own.upstream, model: names.login(own.upstream) ? null : own.model });
    const on = (/** @type {Row} */ r) => !choice.onOrder && r.upstream === own.upstream && (!r.model || r.model === own.model);
    const now1 = choice.onOrder && where?.now;
    /** @param {boolean} checked @param {ReturnType<typeof ordersOf>[number]} of @param {Row | null} row @param {any} label @param {any} sub @param {boolean} off @param {any} [mark] */
    const option = (checked, of, row, label, sub, off, mark) => m("button", { type: "button", role: "radio", class: "fb-pin", "aria-checked": String(checked), tabindex: checked ? "0" : "-1", ...(off && { disabled: "" }), onclick: () => void choose(of, row) },
      m("span", { class: "pt-radio", "aria-hidden": "true" }), row ? tile(m, names.maker(row), makerGlyph, true) : null, words(m, label, sub), mark);
    list.replaceChildren(
      ...orders.map((of) => {
        const its = rowNames({ accounts, models, families, rows: of.order.rows });
        const waits = of.order.rows.length ? waitsFor(of, its, now) : [];
        return option(!!choice.onOrder && of === on1, of, null, m("b", {}, of.name),
          [m("div", {}, its.chain() || "Empty: add a fallback first."), of.order.rows.length ? m("div", { class: `fb-waits${waits.length ? " is-amber" : ""}` }, waits.length ? `Could stop: ${waits.join(" · ")}` : "Goes on by itself while you are away") : null],
          !!of.id && !of.order.rows.length, now1 && of === on1 ? m("span", { class: "pt-chip is-green" }, `On ${names.short(now1)}`) : null);
      }),
      m("div", { class: "fb-sep" }),
      ...rows.map((/** @type {Row} */ row) => {
        const login = names.login(row.upstream);
        const used = usageOf(login, now);
        const reason = info.find((/** @type {any} */ x) => sameRow(x, row))?.reason || (!pinned(row, choice, models, names) ? "This login does not offer the chat's model." : login?.off ? "Turned off" : "");
        const plan = used && [used.share == null ? used.words : `${used.words} used`, used.resets].filter(Boolean).join(" · ");
        const sub = reason || (login ? [names.runs(row), plan].filter(Boolean).join(" · ") : ["API key", names.runs(row), "billed per call"].filter(Boolean).join(" · "));
        return option(on(row), on1, row, `Only ${names.full(row)}`, sub, !!reason);
      }));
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
