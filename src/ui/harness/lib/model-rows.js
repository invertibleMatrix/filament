// @ts-check
// A provider's models, as its page in Settings › Providers shows them (HarnessV4_Settings_Plan HS-2, HS-D13): one row
// per model as the picker shows it — its variants folded in, ▸ for its ids — with a tick for "in the picker", what it
// can do (a chip per part, styled by who said it), its window, its list price, 30 days' use, how many agents run on it at
// once across your chats — empty, no limit; a provider's lower hold said under it — Tune ›, its backups under its name
// and Backups › (lib/model-backups.js, the owner's settings cleanup of 11-09). Under the rows: add a model by name,
// Refresh list, and the models that are not for chat. Each change is kept at once (HS-D4) through the providers' state
// (lib/providers-state.js), which names the version the page read; what a model's row does is lib/model-acts.js's, shared
// with a coding agent account's list (lib/account-models.js). Built with an injected `h`, `api` and dialogs, so it runs
// on the fake DOM; the pure helpers under it are what the tests read the words from.
import { h } from "../../lib/dom.js";
import { capsLoader, capChips, familyWindowWords, spelledWords, fmtPrice, typedOff } from "../../lib/model-caps.js";
import { openTune } from "../../lib/model-tune.js";
import { api } from "./api.js";
import { ICONS } from "./icons.js";
import { providersState, refusedWords } from "./providers-state.js";
import { chainWords } from "./model-backups.js";
import { PING_SAYS, btn, familyUse, heldWords, modelActs, pingWords, tuneKit, useWords } from "./model-acts.js";

/** @param {unknown} s */
const low = (s) => String(s ?? "").toLowerCase();
/** How many families the list shows before "Show all". */
export const LIMIT = 40;
/** A model's list price in the row's words, in / out, or null when it has none. @param {any} entry  its card from POST /api/models/caps */
export function priceWords(entry) {
  const p = entry?.price;
  return p && (Number(p.input) > 0 || Number(p.output) > 0) ? `${fmtPrice(p.input)} / ${fmtPrice(p.output)}` : null;
}

/**
 * The names a Refresh took away: in the list before it, not after it, and not typed (a typed name stays, marked).
 * @param {Set<string>} before @param {any[]} families @param {string[]} typed
 */
export function goneNames(before, families, typed) {
  const now = new Set(families.flatMap((f) => f.members.map((/** @type {any} */ x) => low(x.name))));
  const kept = new Set(typed.map(low));
  return [...before].filter((n) => !now.has(low(n)) && !kept.has(low(n)));
}

/** What Prices says over a chat with no model chosen. */
export const NO_MODEL_PRICES = "Pick a model first: Prices shows the chat's model's prices.";

/**
 * Open the selected model's Pricing section over the chat; with no model chosen, say so.
 * @param {{ model: string, upstream?: string, models: any[], current: () => boolean, toast: (msg: string, kind?: string) => void, onSaved: () => void }} o
 */
export async function openModelPricing(o) {
  if (!o.model) return o.toast(NO_MODEL_PRICES);
  const state = providersState(api);
  const load = capsLoader(api, { model: o.model, pricingAt: o.upstream });
  const [resolved] = await Promise.all([load(null), state.read()]);
  if (!o.current()) return;
  const u = resolved.upstream ? state.get(resolved.upstream) : null;
  if (!u) return o.toast(resolved.error || state.failed() || `Could not find the provider for ${o.model}`, "err");
  const { agent, byId, error } = await load(u);
  if (!o.current()) return;
  const entry = byId.get(o.model);
  if (!entry?.caps) return o.toast(error || `Could not read prices for ${o.model}`, "err");
  openTune({
    u, x: entry, entry, load, agent, pricingOnly: true,
    models: o.models.filter((m) => m.upstream === u.id && m.upstreamModel !== entry.upstreamModel),
    onApply: async ({ key, row }) => {
      try {
        await state.patch(u.id, { pricingRow: { key, row } });
      } catch (e) {
        throw new Error(refusedWords(e, u.name || u.id));
      }
      o.toast(`${key} saved`);
      o.onSaved();
    },
  }, tuneKit());
}

/**
 * One provider's models.
 * @param {{ state: ReturnType<typeof import("./providers-state.js").providersState>, id: string,
 *   onToast?: (msg: string, kind?: string) => void, subscribe?: (fn: (msg: any) => void) => () => void, now?: () => number,
 *   backups?: ReturnType<typeof import("./model-backups.js").modelBackups> }} o
 *   `subscribe`: the events stream, for a provider's list found by a save's discovery (`models-discovered`); `backups`:
 *   every model's backups
 * @param {import("./model-acts.js").ModelIO} [io]
 * @returns {{ el: HTMLElement, paint: () => void, reopen: () => void }}
 */
export function createModelRows(o, io = {}) {
  const m = io.h || h;
  const toast = o.onToast || (() => {});
  const now = o.now || Date.now;
  const acts = modelActs({ state: o.state, id: o.id, paint: () => paint(), toast, now }, io);
  const { keep, name, pings } = acts;
  const el = m("div", { class: "mrows", "data-upstream": o.id });
  let filter = "";
  // A tick changes its mark in place. Re-rank on open, filter or discovery, before limiting the list.
  const ranks = new Map();
  let showAll = false;
  let adding = false;
  let refreshing = false;
  /** The families opened to their ids. @type {Set<string>} */
  const opened = new Set();
  /** The names the last Refresh took away from the provider's list. @type {string[] | null} */
  let gone = null;
  let seq = 0;
  /** What the last draw read of the provider's own list, for Add by name: its listed names, and what a turn on another says. */
  let lastSaw = { listedLow: /** @type {Set<string> | null} */ (null), notListed: "" };
  // The filter and the add-by-name row stay put across draws, so what is typed in them keeps its place and its focus.
  const search = /** @type {any} */ (m("input", { class: "zc-input mrows-filter", type: "search", placeholder: "Filter", spellcheck: "false" }));
  search.oninput = () => {
    filter = low(search.value.trim());
    ranks.clear();
    paint();
  };
  const count = m("span", { class: "mrows-count" });
  const controls = m("div", { class: "mrows-parts" });
  const head = m("div", { class: "mrows-head" }, count, m("span", { class: "grow" }), search, controls);
  const results = m("div", { class: "mrows-parts" });
  const entry = m("div", { class: "mrows-parts" });
  const actions = m("div", { class: "mrows-acts" });
  let mounted = false;

  function paint() {
    const u = o.state.get(o.id);
    const my = ++seq;
    if (!u) {
      mounted = false;
      el.replaceChildren(m("p", { class: "mrows-quiet" }, o.state.failed() || "Reading its models…"));
      return;
    }
    void Promise.all([acts.read(u), o.backups?.ready]).then(([[mm, use, cr, held]]) => {
      if (my === seq) draw(u, mm, use, cr, held);
    });
  }

  /** @param {any} u @param {any} mm @param {Map<string, any>} use @param {any} cr @param {Map<string, any>} held */
  function draw(u, mm, use, cr, held) {
    const who = u.name || u.id;
    const info = mm.upstreams?.[u.id] || {};
    const hidden = new Set((u.hiddenModels || []).map(low));
    // hiddenModels speaks for the names a provider lists: a name a route spells exactly is always offered
    const hidable = (/** @type {any} */ x) => x.source !== "route";
    const isHidden = (/** @type {any} */ x) => hidable(x) && hidden.has(low(x.name));
    /** @type {any[]} */
    const fams = [...(cr.families || [])];
    for (const f of fams) if (!ranks.has(f.id)) {
      const can = f.members.filter(hidable);
      const off = can.filter(isHidden).length;
      ranks.set(f.id, !off ? 0 : off === can.length ? 2 : 1);
    }
    fams.sort((a, b) => ranks.get(a.id) - ranks.get(b.id));
    const chat = fams.filter((f) => f.kind !== "other");
    const other = fams.filter((f) => f.kind === "other");
    const allIds = fams.flatMap((f) => f.members);
    const hiddenCount = allIds.filter(isHidden).length;
    const shownCount = chat.filter((f) => f.members.some((/** @type {any} */ x) => !isHidden(x))).length;
    const typedLow = new Set((u.models || []).map(low));
    const listedLow = Array.isArray(info.listed) ? new Set(info.listed.map(low)) : null;
    const notListed = `It is not in ${who}'s own list: Ping tells whether it answers.`;
    const match = (/** @type {any} */ f) => !filter || [f.id, f.name, ...f.members.map((/** @type {any} */ x) => x.id)].some((s) => low(s).includes(filter));
    const shown = chat.filter(match);
    const list = showAll || filter ? shown : shown.slice(0, LIMIT);
    const anyUse = fams.some((f) => familyUse(use, u.id, f.members));

    /** @param {string[]} names @param {boolean} hide @param {string} label */
    const setHidden = (names, hide, label) => {
      const lows = new Set(names.map(low));
      const next = (u.hiddenModels || []).filter((/** @type {string} */ x) => !lows.has(low(x)));
      if (hide) next.push(...names);
      void keep({ hiddenModels: next }, hide ? `${label} is out of every picker; its name still answers when asked for` : `${label} is in every picker again`);
    };
    /**
     * @param {string} label  what a screen reader says @param {string} said  the model, as the toast names it
     * @param {boolean} on @param {boolean} disabled @param {string[]} names @param {string} title
     */
    const tick = (label, said, on, disabled, names, title) => {
      const t = /** @type {any} */ (m("input", { type: "checkbox", class: "mrow-tick", "aria-label": label, title, ...(disabled ? { disabled: "" } : {}) }));
      t.checked = on;
      t.onchange = () => setHidden(names, !t.checked, said);
      return t;
    };
    /** @param {string} n */
    const takeOffBtn = (n) =>
      m("button", { type: "button", class: "mrow-x", "aria-label": `Take ${n} off the names you typed`, title: `Take ${n} off the names you typed`, html: ICONS.x,
        onclick: () => {
          const { pricingKey, ...off } = typedOff(u, n, listedLow);
          void keep({ ...off, ...(pricingKey ? { pricingRow: { key: pricingKey, row: null } } : {}) }, `${n} is no longer one of your typed names`);
        } });
    /** A name you typed: said, with a × that takes it off your typed names. @param {string} n */
    const typedMark = (n) => {
      if (!typedLow.has(low(n))) return null;
      const out = !!listedLow && !listedLow.has(low(n));
      return m("span", { class: "mrow-typed", title: out ? `You typed this name. ${notListed}` : `You typed this name; ${who} lists it too, so it stays when you take it off here` },
        out ? "typed, not in its list" : "typed", takeOffBtn(n));
    };
    /** @param {string} id */
    const pingBtn = (id) => btn(m, pings[id] === null ? "Pinging…" : "Ping", "ghost", () => void acts.ping(id), { title: `${PING_SAYS} (${id})`, label: `Ping ${id}`, disabled: pings[id] === null, class: "mrow-ping" });
    /** @param {string} id */
    const pingLine = (id) => (pings[id] ? m("div", { class: `mrow-said${!pings[id].ok ? " is-bad" : pings[id].otherModel ? " is-warn" : " is-ok"}` }, pingWords(pings[id])) : null);
    /** How many agents run on a model at once across your chats: its field. @param {any} x */
    const limitFig = (x) => m("span", { class: "mrow-fig mrow-limit", "data-k": "At once" }, acts.limitField(held, x));
    /** A provider's lower hold on a model's agents now, under the model; none, nothing. @param {any} x */
    const heldLine = (x) => {
      const w = heldWords(acts.slotOf(held, x), now());
      return w ? m("div", { class: "mrow-said is-warn" }, w) : null;
    };
    /** A family of several ids says its limits on its ids: how many are set. @param {any[]} members */
    const famLimit = (members) => {
      const set = members.filter((x) => acts.slotOf(held, x)?.set != null).length;
      return m("span", { class: `mrow-fig${set ? "" : " is-none"}`, "data-k": "At once", title: "Each id has its own limit: ▸ shows them" }, set ? `${set} of ${members.length} set` : "no limit");
    };

    /** A model's backups as the view has them, where a route takes it. @param {any} f */
    const routeOf = (f) => (o.backups ? o.backups.rowOf(u.id, f) : null);
    /** Its backups under its name, where it has some. @param {any} r */
    const chainLine = (r) => (r?.backups.length ? m("div", { class: "mdl-chain has" }, chainWords(r)) : null);
    /** Backups ›, where its backups are set here. @param {any} r @param {string} label */
    const backupsBtn = (r, label) => (r?.can && o.backups ? btn(m, "Backups ›", "ghost", () => o.backups?.open(r), { label: `Backups for ${label}`, title: `Where ${label} goes when ${who} fails`, class: "mrow-backups" }) : null);

    /** @param {any} f */
    const famRows = (f) => {
      const entry = cr.byId.get(f.lead);
      const route = routeOf(f);
      const lead = f.members.find((/** @type {any} */ x) => x.id === f.lead) || f.members[0];
      const many = f.members.length > 1;
      const open = opened.has(f.id);
      const can = f.members.filter(hidable);
      const off = can.filter(isHidden);
      const allOff = !!can.length && off.length === can.length;
      const t = tick(`In the picker: ${f.name}`, f.name, !allOff, !can.length, can.map((/** @type {any} */ x) => x.name),
        can.length ? (allOff ? "Out of the picker: tick to offer it (its names still answer when asked for)" : off.length ? `${off.length} of its ${can.length} ids are out: untick to take them all out, tick to offer them all` : "In the picker: untick to take it out (its names still answer when asked for)") : "A route names it, so it is always offered");
      if (off.length && !allOff) t.indeterminate = true;
      const chips = entry ? capChips(m, entry, { window: false }) : [];
      if (!chips.length) chips.push(m("span", { class: "mrow-quiet", title: cr.error ? `could not be read: ${cr.error}` : "nothing known beyond plain requests: tune it to say what it can do" }, cr.error ? "can do: not read" : "plain requests"));
      const price = priceWords(entry);
      const toggle = many
        ? m("button", { type: "button", class: "mrow-fold", "aria-expanded": open ? "true" : "false", title: open ? "Fold its ids" : `Show its ${f.members.length} ids`,
            onclick: () => { if (open) opened.delete(f.id); else opened.add(f.id); paint(); } }, `${open ? "▾" : "▸"} ${f.members.length} ids`)
        : null;
      const sub = allOff ? "out of the picker" : off.length ? `${off.length} of its ids out of the picker` : null;
      return [
        m("div", { class: `mrow${allOff ? " is-off" : ""}`, "data-family": f.id },
          t,
          m("div", { class: "mrow-model" },
            m("div", { class: "mrow-name" }, m("span", { class: "mrow-nm", title: f.id }, f.name), toggle, many ? null : typedMark(lead.name), sub ? m("span", { class: "mrow-quiet" }, sub) : null),
            m("div", { class: "mrow-caps" }, ...chips),
            // HC-46: a model in the picker with no list price says what that means, and offers to set one
            price == null && !allOff ? m("div", { class: "mrow-noprice" }, "No price: spend shows tokens only · ", m("button", { type: "button", class: "mrow-link", onclick: () => acts.tune(u, f, cr) }, "Set price")) : null,
            chainLine(route),
            many ? null : pingLine(lead.id),
            many ? null : heldLine(lead)),
          m("div", { class: "mrow-figs" },
            m("span", { class: "mrow-fig", "data-k": "Window", title: "The standard context window, then the others a chat may choose" }, familyWindowWords(entry?.offer?.window, entry?.caps?.window)),
            m("span", { class: `mrow-fig${price == null ? " is-none" : ""}`, "data-k": "Price", title: price == null ? "No list price known: Tune › gives it one; only the cost figures read it" : "List price per million tokens, in / out: Tune › changes it" }, price ?? "–"),
            anyUse ? m("span", { class: "mrow-fig", "data-k": "30 days", title: "Its tokens and spend through this provider in the last 30 days, its ids added up" }, useWords(familyUse(use, u.id, f.members))) : null,
            many ? famLimit(f.members) : limitFig(lead)),
          m("span", { class: "mrow-acts" }, many ? null : pingBtn(lead.id), btn(m, "Tune ›", "ghost", () => acts.tune(u, f, cr), { title: `What ${f.name} can do here, and its list price`, label: `Tune ${f.name}`, class: "mrow-tune" }), backupsBtn(route, f.name))),
        ...(many && open ? f.members.map((/** @type {any} */ x) =>
          m("div", { class: `mrow is-member${isHidden(x) ? " is-off" : ""}`, "data-member": x.id },
            tick(`In the picker: ${x.id}`, x.name, !isHidden(x), !hidable(x), [x.name], hidable(x) ? (isHidden(x) ? "Out of the picker: tick to offer it" : "In the picker: untick to take just this id out") : "A route names it, so it is always offered"),
            m("div", { class: "mrow-model" },
              m("div", { class: "mrow-name" }, m("code", { class: "mrow-id" }, x.name), m("span", { class: "mrow-quiet" }, spelledWords(x)), typedMark(x.name)),
              pingLine(x.id),
              heldLine(x)),
            m("div", { class: "mrow-figs" },
              m("span", { class: "mrow-fig" }),
              m("span", { class: "mrow-fig" }),
              anyUse ? m("span", { class: "mrow-fig", "data-k": "30 days" }, useWords(familyUse(use, u.id, [x]))) : null,
              limitFig(x)),
            m("span", { class: "mrow-acts" }, pingBtn(x.id)))) : []),
      ];
    };

    // Why nothing, or not everything, shows.
    const why = u.enabled === false
      ? `Switched off: none of ${who}'s models is offered.`
      : info.discovering
        ? `Asking ${who} for its models…`
        : info.error
          ? `${who} did not list its models: ${String(info.error).replace(/\.\s*$/, "")}. Check its key above, then Refresh list.`
          : u.prefix == null && !u.routes?.some((/** @type {any} */ r) => r.as === "first" && r.enabled)
            ? "Nothing reaches it yet: give it a prefix under Advanced below, and your chats ask for its models as prefix/model."
            : fams.length
              ? null
              : cr.error
                ? `Its models could not be read: ${cr.error}`
                : info.unasked
                  ? `Not asked yet: Filament asks ${who} for its models when you press Refresh list.`
                  : `No model names came back. Add one by name, or check the connection.`;

    search.setAttribute("aria-label", `Filter ${who}'s models`);
    lastSaw = { listedLow, notListed };
    count.replaceChildren(chat.length ? `${shownCount} of ${chat.length} in the picker` : "");
    search.classList.toggle("hidden", chat.length <= 8 && !filter);
    controls.replaceChildren(...[
      allIds.length > 1 ? btn(m, "Hide all", "ghost", () => void keep({ hiddenModels: [...new Set([...(info.all || []), ...allIds.filter(hidable).map((/** @type {any} */ x) => x.name)].filter(Boolean))] }, `Every model of ${who} is out of the picker: tick the few you want`), { title: "Take every model out of the picker, then tick the few you want" }) : null,
      hiddenCount ? btn(m, `Show all (${hiddenCount} out)`, "ghost", () => void keep({ hiddenModels: [] }, `Every model of ${who} is in the picker`)) : null,
    ].filter(Boolean));
    const cols = m("div", { class: "mrow is-head", "aria-hidden": "true" },
      m("span", {}), m("span", {}, "Model · what it can do"),
      m("div", { class: "mrow-figs" }, m("span", { class: "mrow-fig" }, "Window"), m("span", { class: "mrow-fig" }, "List price, in / out"), anyUse ? m("span", { class: "mrow-fig" }, "30 days") : null,
        m("span", { class: "mrow-fig", title: "How many of Filament's agents run on the model at once, across your chats: empty, no limit" }, "Agents at once")),
      m("span", {}));
    const otherBox = other.length
      ? m("details", { class: "mrows-other" },
          m("summary", {}, `Other models, not for chat · ${other.length}`, m("span", { class: "mrows-hint" }, " — embedding, rerank, speech and image models: never in a chat's picker; the ticked ones are listed for your tools")),
          m("div", { class: "mrows-list" }, ...other.filter(match).map((f) => {
            const x = f.members[0];
            return m("div", { class: `mrow is-other${isHidden(x) ? " is-off" : ""}`, "data-other": x.id },
              tick(`Listed for your tools: ${x.id}`, x.name, !isHidden(x), !hidable(x), [x.name], hidable(x) ? "Ticked: listed for your tools (never in a chat's picker)" : "A route names it, so it is always listed"),
              m("div", { class: "mrow-model" }, m("div", { class: "mrow-name" }, m("code", { class: "mrow-id" }, x.name)), pingLine(x.id)),
              m("span", { class: "mrow-acts" }, pingBtn(x.id)));
          })))
      : null;

    if (!mounted) {
      el.replaceChildren(head, results, entry, actions);
      mounted = true;
    }
    results.replaceChildren(...[
      why ? m("p", { class: `mrows-why${info.error || cr.error ? " is-bad" : ""}` }, why) : null,
      cr.errors?.length ? m("p", { class: "mrows-why is-bad" }, `Its model rows have problems a save would refuse: ${cr.errors.join("; ")}`) : null,
      list.length ? m("div", { class: `mrows-list${anyUse ? " has-use" : ""}` }, cols, ...list.flatMap(famRows)) : null,
      shown.length > LIMIT && !filter ? btn(m, showAll ? "Show fewer" : `Show all ${shown.length}`, "ghost", () => { showAll = !showAll; paint(); }) : null,
      filter && !shown.length ? m("p", { class: "mrows-hint" }, `No model of ${who} matches “${filter}”.`) : null,
      otherBox,
      gone?.length ? m("p", { class: "mrows-why" }, `Gone from ${who}'s list at the last Refresh: ${gone.slice(0, 8).join(", ")}${gone.length > 8 ? ` and ${gone.length - 8} more` : ""}.`) : null,
    ].filter(Boolean));
    actions.replaceChildren(...[
      adding ? null : btn(m, "Add a model by name", "outline", () => { adding = true; entry.replaceChildren(acts.addRow({ close: () => { adding = false; entry.replaceChildren(); }, test: "Ping", saw: () => lastSaw })); paint(); }, { html: ICONS.plus }),
      btn(m, refreshing ? "Asking…" : "Refresh list", "outline", () => void refresh(fams, u), { disabled: refreshing, title: `Ask ${who} for its model list again` }),
      m("span", { class: "mrows-hint" }, `${PING_SAYS}${hiddenCount ? ` ${hiddenCount} id${hiddenCount === 1 ? " is" : "s are"} out of the picker.` : ""}`),
    ].filter(Boolean));
  }

  /** Ask the provider again (HC-40): new names come in; the ones it no longer lists are said. @param {any[]} fams @param {any} u */
  async function refresh(fams, u) {
    const before = new Set(fams.flatMap((f) => f.members.map((/** @type {any} */ x) => String(x.name))));
    refreshing = true;
    paint();
    try {
      await acts.models(true);
      acts.loadCaps.clear();
      const cr = await acts.loadCaps(u);
      ranks.clear();
      gone = goneNames(before, cr.families || [], u.models || []);
      const after = new Set((cr.families || []).flatMap((/** @type {any} */ f) => f.members.map((/** @type {any} */ x) => low(x.name))));
      const fresh = [...after].filter((n) => ![...before].some((b) => low(b) === n)).length;
      toast(`Asked ${u.name || u.id} again: ${fresh ? `${fresh} new` : "nothing new"}${gone.length ? `, ${gone.length} gone from its list` : ""}`);
    } finally {
      refreshing = false;
      paint();
    }
  }

  /** @type {Array<() => void>} */
  const offs = [];
  function listen() {
    if (offs.length) return;
    offs.push(o.state.listen(() => {
      if (el.isConnected === false) return stop();
      acts.stale();
      paint();
    }));
    if (o.backups)
      offs.push(o.backups.listen(() => {
        if (el.isConnected === false) return stop();
        paint();
      }));
    if (o.subscribe)
      offs.push(o.subscribe((msg) => {
        if (msg?.type !== "models-discovered") return;
        ranks.clear();
        if (el.isConnected === false) return stop();
        acts.stale(true);
        paint();
      }));
  }
  function stop() {
    while (offs.length) offs.pop()?.();
  }
  function reopen() {
    listen();
    ranks.clear();
    acts.stale(true);
    paint();
  }
  listen();
  paint();
  return { el, paint, reopen };
}
