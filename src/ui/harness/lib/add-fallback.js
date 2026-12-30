// @ts-check
// Adding a row to the Fallback order (the design's board 1D): any login of a coding agent, or a provider's key, with
// the model it goes on with (fallback-model.js).
import { h } from "../../lib/dom.js";
import { planTag, whoOf } from "../../lib/accounts.js";
import { identityWords, rowNames, sameRow, usageOf } from "./fallback-words.js";
import { modelChip, offersOf } from "./fallback-model.js";
import { makerGlyph } from "./makers.js";
import { pill, segments, tile, words } from "./parts.js";
import { routeFor } from "./router.js";
import { dialog, popover } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("./account-order.js").Row} Row */
/** @typedef {import("./account-order.js").Order} Order */

/** The tab of the providers' keys, beside the coding agents' by their key. */
const PROVIDERS = "";

/**
 * @param {{ group: AgentRow[], models: any[], families: any[], order: Order, clock: () => number, onAdd: (row: Row) => void,
 *   onLeave: () => void, h?: typeof h, dialog?: typeof dialog, popover?: typeof popover }} o
 */
export function addFallback(o) {
  const m = o.h || h;
  const { group, models, families, order } = o;
  const n = rowNames({ accounts: group, models, families, rows: order.rows });
  const agents = [...new Set(group.filter((a) => a.priority).map((a) => a.agent))];
  const providers = [...new Set(models.map((x) => x.upstream).filter((id) => id && !n.login(id)))];
  const tabs = [...agents.map((id) => ({ id, label: group.find((a) => a.agent === id)?.agentName || id })), ...(providers.length ? [{ id: PROVIDERS, label: "Providers" }] : [])];
  const chats = n.login(order.rows[0]?.upstream)?.agent || agents[0];
  const present = (/** @type {Row} */ row) => order.rows.some((r) => sameRow(r, row));

  /** @param {Row} row */
  const held = (row) => m("div", { class: "pt-r" }, tile(m, n.maker(row), makerGlyph, true), words(m, n.full(row), n.runs(row) || "The chat's own model"), m("span", { class: "pt-faint fb-in" }, "✓ In the order"));

  /** @param {string} upstream @param {string} sub @param {Row} start */
  function offer(upstream, sub, start) {
    let at = start;
    const box = m("div", { class: "pt-r" });
    const draw = () => box.replaceChildren(tile(m, n.maker(at), makerGlyph, true), words(m, n.full(at), sub),
      modelChip({ h: m, popover: o.popover, row: at, name: n.full(at), models, families, keeps: !!n.login(upstream), taken: present, onPick: (row) => { at = row; draw(); } }),
      pill(m, "Add", () => { d.close(); o.onAdd(at); }, { label: `Add ${[n.full(at), n.runs(at)].filter(Boolean).join(" · ")}` }));
    draw();
    return box;
  }

  /** @param {string} upstream @param {string} sub @param {boolean} keeps */
  function rowsOf(upstream, sub, keeps) {
    const mine = order.rows.filter((r) => r.upstream === upstream);
    const own = { upstream, model: null };
    const first = offersOf(upstream, o).map((x) => ({ upstream, model: x.model })).find((row) => !present(row));
    const start = keeps && !present(own) && !mine.length ? own : first || (keeps && !present(own) ? own : null);
    return { held: mine.map(held), offer: start ? [offer(upstream, mine.length ? (n.login(upstream) ? "same login, another model" : "same key, another model") : sub, start)] : [] };
  }

  /** @param {string} tab */
  function rowsIn(tab) {
    const sources = tab === PROVIDERS ? providers.map((id) => rowsOf(id, "API key · billed per call", false)) : group.filter((a) => a.agent === tab && a.priority && !a.off).map((a) => {
      const used = usageOf(a, o.clock());
      return rowsOf(a.upstream, [planTag(whoOf(a)) || identityWords(a), used && (used.share == null ? used.words : `${used.words} used`)].filter(Boolean).join(" · "), a.agent === chats);
    });
    // What is in the order first, then the connections it lacks, then another model on one it has.
    return [...sources.flatMap((s) => s.held), ...sources.flatMap((s) => (s.held.length ? [] : s.offer)), ...sources.flatMap((s) => (s.held.length ? s.offer : []))];
  }

  let tab = tabs[0]?.id ?? PROVIDERS;
  const area = m("div", { class: "fb-choices" });
  const go = (/** @type {string} */ section, /** @type {string} */ text) => m("a", { href: routeFor("settings", { section }), onclick: () => { d.close(); o.onLeave(); } }, text);
  const draw = () => {
    const rows = rowsIn(tab);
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
