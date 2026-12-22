// @ts-check
// Adding a row to the Fallback order (the design's board 1D): any login of a coding agent, or a provider's key, with
// the model it goes on with.
import { h } from "../../lib/dom.js";
import { planTag, whoOf } from "../../lib/accounts.js";
import { identityWords, rowNames, sameRow, usageOf } from "./fallback-words.js";
import { familyName, levelWords } from "./families.js";
import { ICONS } from "./icons.js";
import { makerGlyph } from "./makers.js";
import { pill, segments, tile, words } from "./parts.js";
import { routeFor } from "./router.js";
import { dialog, popover } from "./ui.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("./account-order.js").Row} Row */
/** @typedef {import("./account-order.js").Order} Order */

/** The most models the menu lists at once; past it, the search finds the rest. */
const LISTED = 60;
/** The tab of the providers' keys, beside the coding agents' by their key. */
const PROVIDERS = "";

/** What the chip starts on: the effort a fallback runs at where its model has it. */
const START_EFFORT = "high";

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

  /** What a connection can run, each as a row of the order. @param {string} upstream */
  const offers = (upstream) => {
    const own = families.filter((f) => f.upstream === upstream && f.kind !== "other" && f.members?.length)
      .map((f) => ({ name: familyName(f), model: String(f.members[0].id), levels: f.effort?.via === "setting" ? f.effort.levels : [] }));
    if (own.length) return own;
    return models.filter((x) => x.upstream === upstream).map((x) => ({ name: n.model({ upstream, model: x.id }), model: String(x.id), levels: [] }));
  };

  /** The chip that says what a row would run, and its menu. @param {string} upstream @param {Row} at @param {(row: Row) => void} pick */
  function modelChip(upstream, at, pick) {
    const keeps = !!n.login(upstream);
    const list = offers(upstream);
    const label = () => (at.model ? n.model(at) : "The chat's own model");
    const chip = m("button", { type: "button", class: "pt-chip fb-model", "aria-haspopup": "dialog", "aria-label": `Model for ${n.full(at)}: ${label()}`, onclick: () => open() },
      m("span", {}, label()), m("span", { class: "fb-caret", "aria-hidden": "true", html: ICONS.chevronDown }));
    function open() {
      const rows = m("div", { class: "fb-models", role: "listbox", "aria-label": "Models" });
      const search = m("input", { class: "fb-search", type: "search", placeholder: "Search models", "aria-label": "Search models" });
      const choose = (/** @type {Row} */ row) => { card.close(); pick(row); };
      const option = (/** @type {string} */ name, /** @type {Row} */ row) => m("button", { type: "button", role: "option", class: "fb-option", "aria-selected": String(sameRow(row, at)), ...(present(row) && { disabled: "", title: "In the order" }), onclick: () => choose(row) },
        m("span", { class: "pt-grow" }, name), sameRow(row, at) ? m("span", { html: ICONS.check, "aria-hidden": "true" }) : null);
      const draw = () => {
        const q = String(/** @type {any} */ (search).value || "").trim().toLowerCase();
        const hits = list.filter((x) => `${x.name} ${x.model}`.toLowerCase().includes(q));
        rows.replaceChildren(...[
          keeps && !q ? option("The chat's own model", { upstream, model: null }) : null,
          ...hits.slice(0, LISTED).map((x) => option(x.name, { upstream, model: x.model, ...(x.levels.includes(START_EFFORT) && { effort: START_EFFORT }) })),
          hits.length > LISTED ? m("div", { class: "pt-d fb-rest" }, `${hits.length - LISTED} more. Type to find one.`) : null,
          !hits.length ? m("div", { class: "pt-d fb-rest" }, "No model matches.") : null,
        ].filter(Boolean));
      };
      search.addEventListener("input", draw);
      draw();
      const levels = list.find((x) => x.model === at.model)?.levels || [];
      const card = (o.popover || popover)(chip, m("div", { class: "fb-menu" }, list.length > 8 ? search : null, rows,
        levels.length ? m("div", { class: "fb-effort" }, m("div", { class: "pt-d" }, "Effort"), segments(m, { label: "Effort", value: at.effort || "", onChange: (effort) => choose({ ...at, effort }), options: levels.map((/** @type {string} */ id) => ({ id, label: levelWords(id) })) })) : null), { width: 320, align: "end", label: "Choose a model" });
      if (list.length > 8) /** @type {any} */ (search).focus?.();
    }
    return chip;
  }

  /** @param {Row} row */
  const held = (row) => m("div", { class: "pt-r" }, tile(m, n.maker(row), makerGlyph, true), words(m, n.full(row), n.model(row) || "The chat's own model"), m("span", { class: "pt-faint fb-in" }, "✓ In the order"));

  /** @param {string} upstream @param {string} sub @param {Row} start */
  function offer(upstream, sub, start) {
    let at = start;
    const box = m("div", { class: "pt-r" });
    const draw = () => box.replaceChildren(tile(m, n.maker(at), makerGlyph, true), words(m, n.full(at), sub),
      modelChip(upstream, at, (row) => { at = row; draw(); }),
      pill(m, "Add", () => { d.close(); o.onAdd(at); }, { label: `Add ${[n.full(at), n.model(at)].filter(Boolean).join(" · ")}` }));
    draw();
    return box;
  }

  /** @param {string} upstream @param {string} sub @param {boolean} keeps */
  function rowsOf(upstream, sub, keeps) {
    const mine = order.rows.filter((r) => r.upstream === upstream);
    const own = { upstream, model: null };
    const first = offers(upstream).map((x) => ({ upstream, model: x.model, ...(x.levels.includes(START_EFFORT) && { effort: START_EFFORT }) })).find((row) => !present(row));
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
