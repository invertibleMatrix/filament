// @ts-check
// Which of its agent's models a coding agent's account shows in the picker, on its row in Settings › Coding agents (the
// owner's of 12-25: each account a list of its own, never a column each). The row's button counts them — "3 of 15
// models" — and opens its list under the row, one account's at a time: a line per model as the picker names it, with a
// tick, the agent's words for it, its window and 30 days' use, and behind its arrow its id, how many agents run on it at
// once, a test and its Tune sheet. The models a newer one replaced fold away, counted. Over the lines: Copy from another
// account of the agent — its ticks taken over once, never followed —, All and None; under them, a model added by name.
// A model that came since the person last changed the list is unticked and says New (core/shown-models.js). Each change
// is kept at once through the providers' state (lib/providers-state.js), one after another, computed from the account as
// it stands by then; what a line does is lib/model-acts.js's, shared with a provider's rows (lib/model-rows.js). Built
// with an injected `h`, `api` and dialogs, so it runs on the fake DOM; `modelLines` is what the tests read the list from.
import { h } from "../../lib/dom.js";
import { familyWindowWords, spelledWords, tokens, typedOff, winWords } from "../../lib/model-caps.js";
import { ownModelOf, partsOf } from "../../lib/own-model.js";
import { api } from "./api.js";
import { familyName, noteWords } from "./families.js";
import { ICONS } from "./icons.js";
import { keepingFocus } from "./keep-focus.js";
import { agentWindowWords } from "./labels.js";
import { PING_SAYS, btn, familyUse, heldWords, modelActs, pingWords, tokWords, useWords } from "./model-acts.js";
import { providersState } from "./providers-state.js";
import { pageViewOnly } from "./ui.js";

/** @param {unknown} s */
const low = (s) => String(s ?? "").toLowerCase();
/** A list of more models than this has a field to filter it by. */
export const FILTER_OVER = 20;

/**
 * @typedef {{ id: string, name: string, note: string, f: any, own: string[], names: string[], on: boolean, partly: boolean, fresh: boolean,
 *   older: boolean, typed: { name: string, own: boolean }[], keyed: boolean }} ModelLine
 *   One model: `f`, its family with the ids it is; `names`, every name the account has it under, which a tick puts in the
 *   picker or takes out together — none where only a route names it, and it is always offered; `own`, those
 *   of its own ids; `partly`, some of these are out; `fresh`, it came since the list was last changed; `older`, a newer version of it is in the list; `typed`, those of
 *   its names the person typed, `own` where the agent lists the model itself under another name; `keyed`, the account's API
 *   key offers it beyond the agent's own list
 */

/**
 * What a model is and at which version, read off its name, its id, or its agent's words that start with its name
 * ("Sonnet", "Sonnet 5.6 · Best for everyday tasks"). @param {any} f
 */
const versioned = (f) => {
  const name = partsOf(familyName(f));
  if (name.version) return name;
  const said = partsOf(String(f.note || "").split(" · ")[0]);
  return said.version && said.words.join(" ") === name.words.join(" ") ? said : partsOf(f.members[0]?.name);
};
/** Whether version `a` is past version `b`. @param {string} a @param {string} b */
const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return x[0] !== y[0] ? x[0] > y[0] : (x[1] || 0) > (y[1] || 0);
};

/** Whether one of the ids a model has is out. @param {string[]} own @param {(n: string) => boolean} isOut */
const partlyOut = (own, isOut) => own.length > 1 && own.some(isOut);
/**
 * The names an account keeps out of the picker: none (`[]`) where no model of its list is left out by them, whole or in
 * part, so it follows its agent again, the models to come with it. Another name of a model leaves nothing out alone.
 * @param {Pick<ModelLine, "own" | "names">[]} lines @param {Map<string, string>} out  each by its name in lower case
 * @returns {string[]}
 */
const keptOut = (lines, out) => {
  const isOut = (/** @type {string} */ n) => out.has(low(n));
  return lines.some((l) => l.names.length && (l.names.every(isOut) || partlyOut(l.own, isOut))) ? [...out.values()] : [];
};

/**
 * An account's models, each once, in its agent's order: another name of one (`info.sameAs`) goes on that model's line.
 * @param {any[]} families  as POST /api/models/caps lists them, the ones out of the picker too
 * @param {{ u: any, info: any, fresh?: Set<string> }} o  `u`: the account, its `hiddenModels` every name out of the picker;
 *   `info`: what GET /api/models says of its list; `fresh`: the names, in lower case, that came since it was last changed
 * @returns {ModelLine[]}
 */
export function modelLines(families, { u, info, fresh = new Set() }) {
  const out = new Set((u.hiddenModels || []).map(low));
  const typed = new Set((u.models || []).map(low));
  const listed = Array.isArray(info.listed) ? new Set(info.listed.map(low)) : null;
  const keyed = new Set((info.keyed || []).map(low));
  const same = Object.entries(info.sameAs || {});
  const alias = new Set(same.map(([name]) => low(name)));
  const chat = families.filter((f) => f.kind !== "other");
  const isAlias = (/** @type {any} */ f) => f.members.every((/** @type {any} */ x) => alias.has(low(x.name)));
  /** @type {Map<string, any>} */
  const byName = new Map(chat.filter((f) => !isAlias(f)).flatMap((f) => f.members.map((/** @type {any} */ x) => [low(x.name), f])));
  /** @type {Map<any, string[]>} */
  const others = new Map();
  for (const [name, row] of same) {
    const f = byName.get(low(row));
    if (f) others.set(f, [...(others.get(f) || []), name]);
  }
  const taken = new Set([...others.values()].flat().map(low));
  const isOut = (/** @type {string} */ n) => out.has(low(n));
  const lines = chat.filter((f) => !f.members.every((/** @type {any} */ x) => taken.has(low(x.name)))).map((f) => {
    // The picker's list speaks for the names the agent lists and the ones typed: a name a route spells is always offered.
    const own = f.members.filter((/** @type {any} */ x) => x.source !== "route").map((/** @type {any} */ x) => String(x.name));
    const more = others.get(f) || [];
    const names = [...own, ...more];
    const on = !names.length || !names.every(isOut);
    return {
      id: f.id,
      name: familyName(f),
      note: noteWords(f),
      f,
      own,
      names,
      on,
      partly: on && partlyOut(own, isOut),
      fresh: !on && names.every((n) => fresh.has(low(n))),
      older: false,
      typed: names.filter((n) => typed.has(low(n))).map((n) => ({ name: n, own: more.includes(n) || !!listed?.has(low(n)) })),
      keyed: own.some((/** @type {string} */ n) => keyed.has(low(n))),
      parts: versioned(f),
    };
  });
  return lines.map(({ parts, ...line }) => {
    const older = !!parts.version && lines.some((x) => x.parts.version && x.parts.words.join(" ") === parts.words.join(" ") && newer(x.parts.version, String(parts.version)));
    return { ...line, older, fresh: line.fresh && !older };
  });
}

/**
 * What an account leaves out of the picker once it shows what another of its agent's shows: each of its names as the
 * other has it, a name the other does not have as its model stands there, or as it was; and the names typed on the
 * other, typed here too. With none of its own left out it follows its agent again (`[]`).
 * @param {ModelLine[]} lines  the account's own list @param {any} u  the account
 * @param {any} from  the account copied @param {any} info  what GET /api/models says of its list
 * @returns {{ hiddenModels: string[], models: string[] }}
 */
export function copiedList(lines, u, from, info) {
  const there = new Set([...(info.listed || []), ...(info.keyed || []), ...(from.models || [])].map(low));
  const outThere = new Set((from.hiddenModels || []).map(low));
  /** @type {Map<string, string>} */
  const out = new Map((u.hiddenModels || []).map((/** @type {string} */ n) => [low(n), n]));
  for (const line of lines) {
    const known = line.names.filter((n) => there.has(low(n)));
    if (!known.length) continue;
    const on = known.some((n) => !outThere.has(low(n)));
    for (const n of line.names) {
      if (there.has(low(n)) ? outThere.has(low(n)) : !on) out.set(low(n), n);
      else out.delete(low(n));
    }
  }
  const here = new Set([...lines.flatMap((l) => l.names), ...(u.models || [])].map(low));
  /** @type {string[]} */
  const typed = (from.models || []).filter((/** @type {string} */ n) => !here.has(low(n)));
  for (const n of typed) if (outThere.has(low(n))) out.set(low(n), n);
  return { hiddenModels: keptOut([...lines, ...typed.map((/** @type {string} */ n) => ({ own: [n], names: [n] }))], out), models: [...(u.models || []), ...typed] };
}

/**
 * The models of every account on the page.
 * @param {{ accounts: () => import("../../lib/accounts.js").AgentRow[], paint: () => void, now?: () => number,
 *   openMenu: (items: any[], at: { anchor: HTMLElement, align?: "start" | "end", width?: number }) => void,
 *   onToast?: (msg: string, kind?: string) => void, subscribe?: (fn: (msg: any) => void) => () => void }} o
 *   `accounts`: the page's accounts; `paint`: the page drawn again, as a count or the open list changed; `openMenu`: the
 *   page's, which holds the page while its menu is open
 * @param {import("./model-acts.js").ModelIO} [io]
 */
export function accountModels(o, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const toast = o.onToast || (() => {});
  const now = o.now || Date.now;
  const state = providersState(call, o.subscribe);
  /** @type {ReturnType<typeof listOf> | null} */
  let open = null;

  /** @param {string} upstream */
  const accountOf = (upstream) => o.accounts().find((r) => r.upstream === upstream) || null;
  /** An account's count in words; "Models" while its agent was never asked. @param {string} upstream */
  const countWords = (upstream) => {
    const c = state.get(upstream)?.modelCounts;
    return c ? `${c.shown} of ${c.total} model${c.total === 1 ? "" : "s"}` : "Models";
  };

  /** One account's open list. @param {string} id  its upstream @param {boolean} [whole]  its older models unfolded */
  function listOf(id, whole = false) {
    /** Each change of the account's waits for the ones before it, and is worked out from what they left. @type {Promise<unknown>} */
    let last = Promise.resolve();
    /** @template T @param {() => Promise<T>} work @returns {Promise<T>} */
    const inTurn = (work) => {
      const mine = last.then(work);
      last = mine.catch(() => {});
      return mine;
    };
    const acts = modelActs({ state, id, paint: () => draw(), toast, now, inTurn }, io);
    /** The names that came since the list was last changed, as it opened and since: new until ticked, or closed. @type {Set<string>} */
    const fresh = new Set();
    /** What the person set that the server has yet to take, by name in lower case: the list shows it meanwhile. @type {Map<string, { name: string, out: boolean, turn: number }>} */
    const asked = new Map();
    /** The number fields of agents at once: one being typed in stands across draws. @type {Map<string, any>} */
    const fields = new Map();
    let turn = 0;
    /** The model whose id, limit, test and Tune are open. @type {string | null} */
    let at = null;
    let showOlder = whole;
    let adding = false;
    let filter = "";
    let seq = 0;
    /** What was drawn last, for what a press computes. @type {ModelLine[]} */
    let lines = [];
    /** @type {any} */
    let catalogue = null;
    let saw = { listedLow: /** @type {Set<string> | null} */ (null), notListed: "", ownRow: (/** @type {string} */ _n) => /** @type {string | null} */ (null) };

    const title = m("span", { class: "cam-title" });
    /** @param {string} words @param {string} said @param {() => void} press @param {any} [glyph] */
    const act = (words, said, press, glyph = null) => m("button", { class: "cam-act", type: "button", title: said, onclick: press }, words, glyph);
    const copy = act("Copy from", "Take over which models another account of this agent shows. Each account keeps a list of its own after that.", () => copyMenu(), m("span", { class: "cam-chev", "aria-hidden": "true", html: ICONS.chevronDown }));
    const search = /** @type {any} */ (m("input", { class: "zc-input cam-filter", type: "search", placeholder: "Filter", "aria-label": "Filter these models", spellcheck: "false", autocomplete: "off" }));
    search.oninput = () => {
      filter = low(search.value.trim());
      draw();
    };
    const all = (/** @type {boolean} */ out) => set(lines.flatMap((l) => l.names).map((n) => [n, out]));
    // What each does is worked out from the lines that stand: before there are any, there is nothing to press.
    const acting = [copy, act("All", "Show every model in the picker, and the ones to come", () => all(false)), act("None", "Take every model out of the picker, then tick the few you want", () => all(true))];
    const pressable = () => acting.forEach((b) => (b.disabled = !lines.length));
    pressable();
    const head = m("div", { class: "cam-head" }, title, ...acting);
    const found = m("div", { class: "cam-find hidden" }, search);
    const body = m("div", { class: "cam-list" });
    const foot = m("div", { class: "cam-foot" });
    const el = /** @type {HTMLElement} */ (m("div", { class: "cam", "data-models": id, "data-writes": "" }, m("div", { class: "cam-box" }, head, found, body, foot)));

    /** A change of the account's, computed from it as it stands once the ones before it are kept. @param {(u: any) => Record<string, any>} patch @param {string | null} [words] */
    const write = (patch, words = null) => inTurn(async () => {
      const u = state.get(id);
      return !!u && acts.keep(patch(u), words);
    });
    /**
     * Names put in the picker or taken out. With none of the list's left out it follows the agent again, the models to
     * come with it (`[]`).
     * @param {[string, boolean][]} names  each with whether it is out
     */
    const set = (names) => {
      if (!names.length) return;
      const mine = ++turn;
      for (const [name, out] of names) asked.set(low(name), { name, out, turn: mine });
      const here = lines;
      draw();
      void write((u) => ({ hiddenModels: keptOut(here, withAsked(u.hiddenModels, names.map(([name, out]) => ({ name, out })))) })).then(() => {
        for (const [k, v] of asked) if (v.turn === mine) asked.delete(k);
        draw();
      });
    };
    /** @param {string[] | undefined} hidden @param {Iterable<{ name: string, out: boolean }>} changes @returns {Map<string, string>} */
    const withAsked = (hidden, changes) => {
      const out = new Map((hidden || []).map((n) => [low(n), n]));
      for (const c of changes) {
        if (!c.out) out.delete(low(c.name));
        else if (!out.has(low(c.name))) out.set(low(c.name), c.name);
      }
      return out;
    };

    /** The other accounts of its agent, each with what it shows. */
    const siblings = () => {
      const agent = accountOf(id)?.agent;
      return o.accounts().filter((r) => r.agent === agent && r.upstream !== id && !r.off);
    };
    const copyMenu = () =>
      o.openMenu(siblings().map((r) => {
        const from = state.get(r.upstream);
        const c = from?.modelCounts;
        return { label: r.label, note: c ? `${c.shown} of ${c.total}` : "not asked yet", disabled: !c, writes: true, onClick: () => {
          const info = catalogue?.upstreams?.[r.upstream];
          if (!info?.listed) return toast(`The models of ${r.label} could not be read: nothing was changed`, "err");
          void write((u) => copiedList(lines, u, state.get(r.upstream) || from, info), `${accountOf(id)?.label || acts.name()} shows what ${r.label} shows now; each keeps a list of its own`).then(() => draw());
        } };
      }), { anchor: copy, align: "end", width: 220 });

    function draw() {
      const u = state.get(id);
      const mine = ++seq;
      if (!u) return void body.replaceChildren(m("p", { class: "cam-why" }, state.failed() || "Reading its models…"));
      void acts.read(u).then(([mm, use, cr, held]) => {
        if (mine === seq) keepingFocus(el, () => show(u, mm, use, cr, held));
      });
    }

    /** @param {any} u @param {any} mm @param {Map<string, any>} use @param {any} cr @param {Map<string, any>} held */
    function show(u, mm, use, cr, held) {
      const who = u.name || u.id;
      const info = mm.upstreams?.[id] || {};
      catalogue = mm;
      for (const n of u.newModels || []) fresh.add(low(n));
      const out = withAsked(u.hiddenModels, asked.values());
      lines = modelLines(cr.families || [], { u: { ...u, hiddenModels: [...out.values()] }, info, fresh });
      pressable();
      const listedLow = Array.isArray(info.listed) ? new Set(info.listed.map(low)) : null;
      const notListed = `${who} does not list it: a turn on it says what the agent did with it.`;
      saw = { listedLow, notListed, ownRow: (n) => {
        const words = Object.fromEntries(lines.flatMap((l) => l.f.members.map((/** @type {any} */ x) => [x.name, { label: l.f.label, note: l.f.note }])));
        const row = ownModelOf(n, info.listed, words);
        const line = row && low(row) !== low(n) ? lines.find((l) => l.names.includes(row)) : null;
        return line?.on ? line.name : null;
      } };
      /** @type {Map<string, any>} */
      const rows = new Map((mm.models || []).filter((/** @type {any} */ r) => r.upstream === id).map((/** @type {any} */ r) => [low(r.upstreamModel), r]));

      /** @param {string} words */
      const said = (words, bad = false) => m("div", { class: `cam-said${bad ? " is-bad" : " is-warn"}` }, words);
      /** The answer of a test, as its line says it. @param {string} full */
      const tested = (full) => {
        const r = acts.pings[full];
        return r ? m("div", { class: `cam-said${!r.ok ? " is-bad" : r.otherModel ? " is-warn" : " is-ok"}` }, pingWords(r)) : null;
      };
      /** Where fewer agents run on a model than its limit now, and where its agent runs it in another window than the one said for it here. @param {any} x */
      const warnings = (x) => {
        const row = rows.get(low(x.name));
        const w = row && agentWindowWords({ who, model: x.name, runs: row.agent_window, set: row.context_window, add: row.agent_window_add });
        const h = heldWords(acts.slotOf(held, x), now());
        return [w ? said(w) : null, h ? said(h) : null];
      };
      /** @param {any} x */
      const limit = (x) => {
        const had = fields.get(x.name);
        const field = had && typeof document !== "undefined" && document.activeElement === had ? had : acts.limitField(held, x, { stands: true });
        fields.set(x.name, field);
        return m("label", { class: "cam-limit" }, "Agents at once", field);
      };
      /** @param {any} x */
      const test = (x) => btn(m, acts.pings[x.id] === null ? "Testing…" : "Test", "secondary", () => void acts.ping(x.id), { title: PING_SAYS.replace("Ping", "Test"), label: `Test ${x.name}`, disabled: acts.pings[x.id] === null });
      /** @param {ModelLine} l @param {string[]} names @param {boolean} on @param {string} label */
      const tick = (l, names, on, label) => {
        const t = /** @type {any} */ (m("input", { type: "checkbox", class: "cam-tick", "aria-label": label, ...(names.length ? {} : { disabled: "" }),
          title: !names.length ? "A route names it, so the picker always offers it" : on ? "In the picker" : "Out of the picker; its name still answers when asked for" }));
        t.checked = on;
        t.onchange = () => set(names.map((n) => [n, !t.checked]));
        return t;
      };

      /** What is behind a line's arrow. @param {ModelLine} l */
      const details = (l) => {
        const many = l.f.members.length > 1;
        const x = l.f.members[0];
        const tune = btn(m, "Tune…", "secondary", () => acts.tune(u, l.f, cr), { title: `What ${l.name} can do here, and its list price`, label: `Tune ${l.name}` });
        return m("div", { class: "cam-more" },
          ...(many
            ? l.f.members.map((/** @type {any} */ id) => m("div", { class: "cam-id" },
                m("label", { class: "cam-one" }, tick(l, id.source === "route" ? [] : [id.name], !out.has(low(id.name)), `In the picker: ${id.name}`), m("code", { title: id.id }, id.name), m("span", {}, spelledWords(id))),
                limit(id), m("span", { class: "cam-end" }, test(id)), tested(id.id), ...warnings(id)))
            : []),
          m("div", { class: "cam-id" }, many ? null : m("code", { title: x.id }, x.name), many ? null : limit(x), m("span", { class: "cam-end" }, many ? null : test(x), tune)),
          many ? null : tested(x.id),
          ...l.typed.map((t) => m("div", { class: "cam-typed" },
            m("span", {}, !t.own ? `You typed this name. ${notListed}` : l.names.length > 1 ? `You typed ${t.name} too: ${who} lists that model itself, as this one. A chat on the name goes on here.` : `You typed this name; ${who} lists it too, so it stays when you take yours off.`),
            m("button", { class: "cam-act", type: "button", "aria-label": `Take ${t.name} off the names you typed`, onclick: () => void write((now) => {
              const { pricingKey, ...off } = typedOff(now, t.name, listedLow);
              return { ...off, ...(pricingKey ? { pricingRow: { key: pricingKey, row: null } } : {}) };
            }) }, "Take it off"))));
      };

      /** @param {ModelLine} l */
      const row = (l) => {
        const card = cr.byId.get(l.f.lead);
        const windows = l.f.members.map((/** @type {any} */ x) => Number(rows.get(low(x.name))?.agent_window) || 0);
        const widest = Math.max(0, ...windows) || Math.max(0, Number(card?.caps?.window?.standard) || 0, ...(card?.offer?.window?.options || []).map(Number)) || Math.max(0, ...l.f.members.map((/** @type {any} */ x) => Number(x.context_window) || 0));
        const spent = familyUse(use, id, l.names.map((name) => ({ name })));
        const words = [l.note, l.keyed ? "from your API key" : "", l.typed.some((t) => !t.own) ? "typed, not in its list" : ""].filter(Boolean).join(" · ");
        const t = tick(l, l.names, l.on, `In the picker: ${l.name}`);
        t.indeterminate = l.partly;
        const isOpen = at === l.id;
        return [
          m("div", { class: `cam-m${l.on ? "" : " is-off"}`, "data-model": l.id },
            m("label", { class: "cam-pick" }, t,
              m("span", { class: "cam-name" }, m("b", { title: l.f.members.map((/** @type {any} */ x) => x.name).join("\n") }, l.name), l.fresh ? m("span", { class: "cam-new", title: "It came since you last changed this list: tick it to show it" }, "New") : null, words ? m("span", { title: l.f.note || words }, words) : null),
              m("span", { class: "cam-window", title: widest ? [`A ${tokens(widest)} window`, card ? familyWindowWords(card.offer?.window, card.caps?.window) : ""].filter(Boolean).join(" · ") : "Its window isn't known" }, widest ? winWords(widest) : "–"),
              m("span", { class: "cam-use", title: spent ? `${useWords(spent)}, in the last 30 days` : "No turn ran on it in the last 30 days" }, spent ? `${tokWords(spent.tokens)} in 30 days` : "not used")),
            m("button", { class: "cag-icon cam-arrow", type: "button", "aria-expanded": isOpen ? "true" : "false", "aria-label": `More on ${l.name}`, title: "Its id, how many agents at once, Test and Tune", onclick: () => { at = isOpen ? null : l.id; draw(); } },
              m("span", { class: "cag-glyph", "aria-hidden": "true", html: ICONS.chevronRight }))),
          ...(l.f.members.length > 1 ? [] : warnings(l.f.members[0])),
          isOpen ? details(l) : null,
        ];
      };

      title.replaceChildren(`Shown in the picker for ${accountOf(id)?.label || who}`);
      copy.classList.toggle("hidden", !siblings().length);
      found.classList.toggle("hidden", lines.length <= FILTER_OVER && !filter);
      const why = info.discovering
        ? `Asking ${who} for its models…`
        : info.error
          ? `${who} did not list its models: ${String(info.error).replace(/\.\s*$/, "")}. Once that is fixed, press ↻ on its row.`
          : cr.error
            ? `Its models could not be read: ${cr.error}`
            : lines.length
              ? null
              : info.unasked
                ? `Not asked yet: press ↻ on its row, and ${who} is asked for its models.`
                : "No model names came back. Add one by name, or press ↻ on its row to ask again.";
      const match = (/** @type {ModelLine} */ l) => [l.name, l.f.note, ...l.names].some((s) => low(s).includes(filter));
      const older = filter ? [] : lines.filter((l) => l.older);
      const shown = filter ? lines.filter(match) : lines.filter((l) => !l.older);
      const olderOn = older.filter((l) => l.on).length;
      body.replaceChildren(...[
        why ? m("p", { class: `cam-why${info.error || cr.error ? " is-bad" : ""}` }, why) : null,
        info.keyNote ? m("p", { class: "cam-why" }, String(info.keyNote)) : null,
        cr.errors?.length ? m("p", { class: "cam-why is-bad" }, `Its model rows have problems a save would refuse: ${cr.errors.join("; ")}`) : null,
        ...shown.flatMap(row),
        filter && !shown.length ? m("p", { class: "cam-why" }, `No model matches “${filter}”.`) : null,
        older.length
          ? m("button", { class: `cam-fold${showOlder ? " is-open" : ""}`, type: "button", "aria-expanded": showOlder ? "true" : "false", onclick: () => { showOlder = !showOlder; draw(); } },
              m("span", { class: "cam-chev", "aria-hidden": "true", html: ICONS.chevronRight }), `${older.length} older model${older.length === 1 ? "" : "s"}`, m("i", {}, olderOn ? `${olderOn} shown` : "none shown"))
          : null,
        ...(showOlder ? older.flatMap(row) : []),
      ].filter(Boolean));
      if (!adding) foot.replaceChildren(m("button", { class: "cam-fold cam-add", type: "button", onclick: add }, m("span", { class: "cam-chev", "aria-hidden": "true", html: ICONS.plus }), "Add a model by name"));
    }
    const add = () => {
      adding = true;
      foot.replaceChildren(acts.addRow({ close: () => { adding = false; }, test: "Test", saw: () => saw }));
    };

    acts.stale(true);
    draw();
    return { id, el, draw, stale: acts.stale };
  }

  /** @param {string} id */
  const toggle = (id) => {
    open = open?.id === id ? null : listOf(id);
    o.paint();
  };

  /** @type {(() => void)[]} */
  const offs = [];
  offs.push(state.listen(() => {
    open?.stale();
    open?.draw();
    o.paint();
  }));
  if (o.subscribe)
    offs.push(o.subscribe((msg) => {
      if (msg?.type !== "models-discovered") return;
      open?.stale(true);
      void state.read();
    }));
  if (!pageViewOnly()) void state.read();

  return {
    /** An account's list open as the page is drawn, for a model found by search: whole, as it may be an older one. @param {string} upstream */
    open: (upstream) => void (open = pageViewOnly() ? null : listOf(upstream, true)),
    /** An account's button: how many of its models the picker shows, which opens its list. @param {import("../../lib/accounts.js").AgentRow} r */
    button(r) {
      const isOpen = open?.id === r.upstream;
      return m("button", { class: "zc-btn zc-btn-v-secondary zc-btn-s-sm cam-btn", type: "button", "data-writes": "", "aria-expanded": isOpen ? "true" : "false", title: "Which of its models the picker shows", onclick: () => toggle(r.upstream) },
        countWords(r.upstream), m("span", { class: "cam-chev", "aria-hidden": "true", html: ICONS.chevronDown }));
    },
    /** Its list where it is the open one: the same element at every draw of the page. @param {import("../../lib/accounts.js").AgentRow} r */
    list: (r) => (open?.id === r.upstream ? open.el : null),
    /** What the page draws of the lists, as its paint key reads it. */
    sign: () => [open?.id || null, o.accounts().map((r) => countWords(r.upstream))],
    /** The page was left: the lists let go of its events. */
    stop: () => offs.splice(0).forEach((off) => off()),
  };
}
