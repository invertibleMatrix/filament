// @ts-check
// What can be done with a model wherever Settings lists some — a provider's (lib/model-rows.js) or a coding agent
// account's (lib/account-models.js): what the list is read from (the catalogue, 30 days' use, each model's card, how many
// agents run on it at once), a change of its provider's kept at once, a test, its limit's field, the Tune sheet (the
// console's own, ui/lib/model-tune.js, in a dialog, kept on Save) and a model added by name. Built with an injected `h`,
// `api` and dialogs, so it runs on the fake DOM; the pure helpers are what the tests read the words from.
import { h } from "../../lib/dom.js";
import { capsLoader } from "../../lib/model-caps.js";
import { openTune } from "../../lib/model-tune.js";
import { api } from "./api.js";
import { redrawing } from "./keep-focus.js";
import { confirmDialog, dialog } from "./ui.js";
import { refusedWords } from "./providers-state.js";

/** @param {unknown} e */
const errText = (e) => String(/** @type {any} */ (e)?.message || e);
/** @param {unknown} s */
const low = (s) => String(s ?? "").toLowerCase();
/** The words beside a Ping (HC-41). */
export const PING_SAYS = "Ping sends a tiny real request through your routes and rules; its answer shows on the row.";

/** The most agents at once a model's limit goes to (core/slots.js SLOTS_MOST). */
export const LIMIT_MOST = 64;

/**
 * A model's limit as its field holds it: null for none (empty), NaN for what a write would refuse.
 * @param {string} text
 */
export function limitOf(text) {
  const t = String(text ?? "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= LIMIT_MOST ? n : NaN;
}

/** A count's place in words: 1st, 2nd, 3rd, 4th … 11th, 12th, 13th. @param {number} n */
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
/** A moment as this page's clock says it: "12:48", with its day where it was not today ("Oct 22, 21:39"). @param {number} at @param {number} now */
const clockOf = (at, now) => {
  const d = new Date(at);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date(now).toDateString() ? hm : `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${hm}`;
};

/**
 * Why a model runs fewer agents than its limit now, as its row says it under the model, or "" (`GET
 * /api/subagents/slots`): its provider said too many requests, for so long; refused at the same number again, how many
 * it takes on your account, since when, and when one more is tried — or that one more is being tried now (the owner's
 * word of 10-23). With no limit set, only what the provider holds it to. Its rate-limit headers hold none: they count
 * a minute's requests (the review of 11-05).
 * @param {{ cap: number | null, set: number | null, lowered: { cap?: number, from?: string, liftsAt?: number, takes?: number, times?: number, since?: number, probing?: boolean } | null } | null | undefined} row
 * @param {number} now
 */
export function heldWords(row, now) {
  const low = row?.lowered;
  if (!row || !low || row.cap == null) return "";
  const n = row.set != null ? `${row.cap} of ${row.set}` : String(row.cap);
  const left = low.liftsAt ? low.liftsAt - now : 0;
  const mins = left > 0 ? Math.ceil(left / 60_000) : 0;
  if (low.from === "429" && Number(low.times) >= 2 && Number(low.takes) > 0) {
    const refused = `refused the ${ordinal(Number(low.takes) + 1)} ${low.times} times${low.since ? ` since ${clockOf(low.since, now)}` : ""}`;
    if (low.probing) return `Agents at once: ${n} for now, trying one more at a time — its provider ${refused}`;
    return `Agents at once: ${n} — its provider takes about ${low.takes} on your account: it ${refused}${mins ? `. One more is tried in ${mins} minute${mins === 1 ? "" : "s"}` : ""}`;
  }
  // Past its hold, no minutes: the next read says the row again.
  if (low.from === "429") return `Agents at once: ${n} for now — its provider said too many requests${mins ? `, for ${mins} more minute${mins === 1 ? "" : "s"}` : ""}`;
  return "";
}

/**
 * What runs on a model now, in its limit field's tooltip: "2 at work · 1 waits"; "" while nothing does.
 * @param {{ running?: number, waiting?: number } | null | undefined} row
 */
export function atWorkWords(row) {
  const run = Number(row?.running) || 0;
  const wait = Number(row?.waiting) || 0;
  return [run ? `${run} at work` : "", wait ? `${wait} wait${wait === 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
}

/** A day `days` before `now`, as the day store names it. @param {number} now @param {number} days */
export function dayBefore(now, days) {
  const d = new Date(now - days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Tokens in short: 18.4M, 2.1K. @param {number} n */
export function tokWords(n) {
  if (n >= 1e9) return `${+(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

/** Dollars in short: $41.20, $0.03. @param {number} v */
export const usdWords = (v) => `$${v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(2)}`;

/**
 * 30 days' use of a model in words: its tokens, what it was paid, and on a plan what the same tokens cost at list.
 * @param {{ requests: number, tokens: number, cost: number, costN: number, listCost: number, listCostN: number } | null} r
 */
export function useWords(r) {
  if (!r?.requests) return "—";
  const tok = `${tokWords(r.tokens)} tok`;
  if (r.costN && r.cost > 0) return `${tok} · ${usdWords(r.cost)}`;
  if (r.listCostN && r.listCost > 0) return `${tok} · plan, ${usdWords(r.listCost)} at list`;
  return tok;
}

/**
 * A family's 30 days, its ids added up, from the day store's rows keyed `upstream|model`.
 * @param {Map<string, any>} use @param {string} upstream @param {{ name: string }[]} members
 */
export function familyUse(use, upstream, members) {
  const out = { requests: 0, tokens: 0, cost: 0, costN: 0, listCost: 0, listCostN: 0 };
  for (const x of members) {
    const r = use.get(`${upstream}|${x.name}`);
    if (!r) continue;
    out.requests += r.requests || 0;
    out.tokens += (r.input || 0) + (r.cacheRead || 0) + (r.cacheWrite || 0) + (r.output || 0);
    out.cost += r.cost || 0;
    out.costN += r.costN || 0;
    out.listCost += r.listCost || 0;
    out.listCostN += r.listCostN || 0;
  }
  return out.requests ? out : null;
}

/**
 * A Ping's answer in words: the model that answered where a coding agent says it, first where it is not the one asked
 * for (`otherModel`).
 * @param {any} r
 */
export function pingWords(r) {
  if (!r) return "";
  const other = r.otherModel;
  if (r.ok) return `${other ? `Another model answered: ${other.answered}, not ${other.chosen},` : r.agentModel ? `Answered by ${r.agentModel}` : "Answered"} in ${r.ms >= 1000 ? `${(r.ms / 1000).toFixed(1)} s` : `${r.ms} ms`}${r.text ? `: “${String(r.text).slice(0, 60)}”` : ""}`;
  return `Failed${r.status ? ` (${r.status})` : ""}: ${String(r.error || "no answer").slice(0, 160)}`;
}

/** A button in the harness's own markup (lib/ui.js `button`), built with the injected `h`. */
export const btn = (/** @type {typeof h} */ m, /** @type {string} */ label, /** @type {string} */ variant, /** @type {() => void} */ onClick, /** @type {Record<string, any>} */ extra = {}) =>
  m("button", { class: `zc-btn zc-btn-v-${variant} zc-btn-s-sm${extra.class ? ` ${extra.class}` : ""}`, type: "button", onclick: onClick, ...(extra.title ? { title: extra.title } : {}), ...(extra.label ? { "aria-label": extra.label } : {}), ...(extra.disabled ? { disabled: "" } : {}) },
    extra.html ? m("span", { class: "zc-btn-ic", html: extra.html }) : null, label ? m("span", { class: "zc-btn-label" }, label) : null);

/** @typedef {{ h?: typeof h, api?: typeof api, dialog?: typeof dialog, confirm?: typeof confirmDialog }} ModelIO */

/**
 * The harness's face for the Tune sheet: a wide dialog that asks before edits Save has not taken go.
 * @param {ModelIO} [io]
 * @returns {import("../../lib/model-tune.js").TuneKit}
 */
export function tuneKit(io = {}) {
  const m = io.h || h;
  const openDialog = io.dialog || dialog;
  const ask = io.confirm || confirmDialog;
  return {
    h: m,
    applyLabel: "Save",
    open: (title, box, g) => {
      let asking = false;
      const d = openDialog({
        title,
        body: box,
        wide: true,
        guard: () => {
          if (!g.dirty()) return true;
          if (!asking) {
            asking = true;
            const [q, ...rest] = g.discard.split("? ");
            void ask({ title: `${q}?`, description: rest.join("? "), confirmLabel: "Discard", destructive: true }).then((yes) => {
              asking = false;
              if (yes) d.close(true);
            });
          }
          return false;
        },
      });
      return { close: (force) => d.close(!!force) };
    },
    button: (b) => btn(m, b.label, b.primary ? "default" : "outline", b.onClick || (() => {}), { title: b.title }),
  };
}

/**
 * The acts of one provider's list of models, or one coding agent account's.
 * @param {{ state: ReturnType<typeof import("./providers-state.js").providersState>, id: string, paint: () => void,
 *   toast: (msg: string, kind?: string) => void, now: () => number, inTurn?: <T>(work: () => Promise<T>) => Promise<T> }} o  `paint`: the list drawn again;
 *   `inTurn`: work that changes the provider run once the list's changes before it are kept, the ones after it waiting
 * @param {ModelIO} [io]
 */
export function modelActs(o, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const { toast, now, paint } = o;
  const inTurn = o.inTurn || ((work) => work());
  const loadCaps = capsLoader(call, { families: true });
  /** Each id's last Ping: null while it is on its way. @type {Record<string, any>} */
  const pings = {};
  /** The provider's typed names the caps answer was read with: a change reads the families again. */
  let typedAt = "";
  /** @type {Promise<any> | null} */
  let modelsP = null;
  /** @type {{ at: number, p: Promise<Map<string, any>> } | null} */
  let useP = null;
  /** Each model's limit across your chats and what holds it now, by `upstream\0model`, read at most every 15 s. @type {{ at: number, p: Promise<Map<string, any>> } | null} */
  let slotsP = null;

  /** The catalogue; `force` asks every provider for its models again. */
  const models = (force = false) => {
    if (force || !modelsP) modelsP = call(`/models${force ? "?refresh=1" : ""}`).catch((e) => ({ models: [], upstreams: {}, error: errText(e) }));
    return modelsP;
  };
  const usage = () => {
    const t = now();
    if (useP && t - useP.at < 60_000) return useP.p;
    const p = call(`/usage/days?from=${dayBefore(t, 29)}`)
      .then((r) => new Map((r?.total?.rows || []).map((/** @type {any} */ x) => [`${x.upstream}|${x.model}`, x])))
      .catch(() => new Map());
    useP = { at: t, p };
    return p;
  };

  /** @param {any} v */
  const slotMap = (v) => new Map((v?.rows || []).map((/** @type {any} */ r) => [`${r.upstream}\0${low(r.model)}`, r]));
  const slots = () => {
    const t = now();
    if (slotsP && t - slotsP.at < 15_000) return slotsP.p;
    const p = call("/subagents/slots").then(slotMap).catch(() => new Map());
    slotsP = { at: t, p };
    return p;
  };
  /** A model's limit row as the server read it: its number set, and what holds it now — its name in any case, as the server matches it. @param {Map<string, any>} held @param {any} x */
  const slotOf = (held, x) => held.get(`${o.id}\0${low(x.name)}`) || null;
  /** The limits written, one after another: the last set is the one that stands. @type {Promise<unknown>} */
  let limits = Promise.resolve();
  /**
   * A model's limit written at once (`PUT /api/subagents/slots`), or taken away (`n` null); the answer is every row again.
   * @param {string} model @param {number | null} n @returns {Promise<boolean>}  whether it was kept
   */
  function setLimit(model, n) {
    const mine = limits.then(async () => {
      try {
        const v = await call("/subagents/slots", { method: "PUT", body: { upstream: o.id, model, n } });
        slotsP = { at: now(), p: Promise.resolve(slotMap(v)) };
        toast(n == null ? `${model} runs agents with no limit` : `${model} runs up to ${n} agent${n === 1 ? "" : "s"} at once across your chats`);
        return true;
      } catch (e) {
        toast(errText(e), "err");
        return false;
      } finally {
        paint();
      }
    });
    limits = mine;
    return mine;
  }

  const name = () => String(o.state.get(o.id)?.name || o.id);

  return {
    pings,
    loadCaps,
    models,
    name,
    slotOf,
    /** Everything the list is drawn from, for the provider as it stands. @param {any} u */
    read(u) {
      const typed = JSON.stringify(u.models || []);
      if (typed !== typedAt) {
        typedAt = typed;
        loadCaps.clear();
      }
      return Promise.all([models(), usage(), loadCaps(u), slots()]);
    },
    /** What it was drawn from is read again at the next draw. @param {boolean} [cards]  each model's card too */
    stale(cards = false) {
      modelsP = null;
      if (cards) loadCaps.clear();
    },
    /** A change of the provider's, kept at once; its toast once kept — none where the list says it (`words` null) —, its refusal said. @param {Record<string, any>} patch @param {string | null} words */
    async keep(patch, words) {
      try {
        await o.state.patch(o.id, patch);
        if (words) toast(words);
        return true;
      } catch (e) {
        toast(refusedWords(e, name()), "err");
        paint();
        return false;
      }
    },
    /** @param {string} id */
    async ping(id) {
      pings[id] = null;
      paint();
      try {
        pings[id] = await call("/models/ping", { method: "POST", body: { model: id } });
      } catch (e) {
        pings[id] = { ok: false, error: errText(e) };
      }
      paint();
    },
    /**
     * How many agents run on a model at once across your chats: its field, empty for no limit (the owner's of 11-05:
     * none set, none), each change written as it is made.
     * @param {Map<string, any>} held @param {any} x @param {{ stands?: boolean }} [a]  `stands`: the list keeps the field
     *   being typed in across its redraws, which then write nothing of it
     */
    limitField(held, x, { stands = false } = {}) {
      const r = slotOf(held, x);
      const busy = atWorkWords(r);
      const field = /** @type {any} */ (m("input", { class: "zc-input mrow-limit-in", type: "number", min: "1", max: String(LIMIT_MOST), step: "1", placeholder: "no limit",
        "aria-label": `${x.name}: how many agents at once across your chats — empty for no limit`,
        title: `How many of Filament's agents run on ${x.name} at once, across your chats: empty, no limit${busy ? ` · now ${busy}` : ""}` }));
      /** What was set last, from here or as it was read: what a refusal puts back. @type {number | null} */
      let set = r?.set ?? null;
      const say = () => (field.value = set == null ? "" : String(set));
      const commit = () => {
        if (stands && redrawing()) return;
        const n = limitOf(field.value);
        if (Number.isNaN(n)) {
          toast(`Agents at once is a whole number from 1 to ${LIMIT_MOST}, or empty for no limit`, "err");
          return void say();
        }
        if (n === set) return;
        const was = set;
        set = n;
        void setLimit(x.name, n).then((ok) => {
          if (ok || set !== n) return;
          set = was;
          say();
        });
      };
      say();
      field.onchange = commit;
      // What a redraw kept back is written as the field is left, though nothing more was typed in it.
      if (stands) field.onblur = commit;
      field.onkeydown = (/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter") { e.preventDefault(); field.blur?.(); } };
      return field;
    },
    /** The Tune sheet of a family of the list's. @param {any} u @param {any} f @param {any} cr  its cards, as `read` answers them */
    tune(u, f, cr) {
      const who = name();
      const entry = cr.byId.get(f.lead);
      const lead = f.members.find((/** @type {any} */ x) => x.id === f.lead) || f.members[0];
      if (!entry?.caps) return toast(cr.error ? `Could not read what ${lead.id} can do: ${cr.error}` : `${lead.id} does not reach ${who} in the saved configuration`, "err");
      openTune({
        u, x: { id: lead.id, upstreamModel: lead.name }, entry, load: loadCaps, agent: !!u.agent,
        models: (cr.families || []).flatMap((/** @type {any} */ g) => g.members).map((/** @type {any} */ x) => ({ id: x.id, upstreamModel: x.name })),
        onApply: async ({ key, row }) => {
          try {
            await inTurn(() => o.state.patch(o.id, { pricingRow: { key, row } }));
          } catch (e) {
            throw new Error(refusedWords(e, who));
          }
          toast(`${key} saved; every model picker reads it again`);
        },
      }, tuneKit(io));
    },
    /**
     * Add a model by name (HarnessV4_Tasks E9, HC-38): kept in the provider's typed names, so every picker offers it; a
     * name it lists already but is out of the picker comes back in. Built once while it is open; what it checks against
     * is the provider as it stands when Add is pressed.
     * @param {{ close: () => void, test: string, saw: () => { listedLow: Set<string> | null, notListed: string, ownRow?: (n: string) => string | null } }} a
     *   `test`: the word for a Ping there; `saw`: what the last draw read of the provider's own list: its listed names, what
     *   a turn on another says, and the row of a coding agent's own that a name is
     */
    addRow({ close, test, saw }) {
      const said = m("span", { class: "mrows-said", role: "status" });
      const field = /** @type {any} */ (m("input", { class: "zc-input mrows-name-in", type: "text", placeholder: "Its name, as the provider spells it", "aria-label": `A model's name at ${name()}`, spellcheck: "false", autocomplete: "off" }));
      const add = () => inTurn(async () => {
        const u = o.state.get(o.id);
        const n = String(field.value || "").trim();
        if (!u) return;
        if (!n) return void said.replaceChildren("Type a model's name first");
        if (n.includes(",")) return void said.replaceChildren("A model's name has no comma");
        const who = u.name || u.id;
        const typedLow = new Set((u.models || []).map(low));
        const { listedLow, notListed, ownRow } = saw();
        const out = u.hiddenModels || [];
        const l = low(n);
        const hiddenNow = out.some((/** @type {string} */ x) => low(x) === l);
        const listedHere = !!listedLow?.has(l);
        if ((typedLow.has(l) || listedHere) && !hiddenNow) return void said.replaceChildren(typedLow.has(l) ? `${n} is one of your typed names already` : `${n} is in ${who}'s own list already`);
        // A coding agent's own model under another name is in the picker already: a second name for it would add nothing.
        const own = typedLow.has(l) || listedHere ? null : ownRow?.(n);
        if (own) return void said.replaceChildren(`${n} is ${who}'s own ${own}, in the picker already`);
        /** @type {Record<string, any>} */
        const patch = {};
        if (hiddenNow) patch.hiddenModels = out.filter((/** @type {string} */ x) => low(x) !== l);
        if (!typedLow.has(l) && !listedHere) patch.models = [...(u.models || []), n];
        // a refused change leaves the row open, with the name still in it
        if (await this.keep(patch, `${n} ${hiddenNow && (typedLow.has(l) || listedHere) ? "is in every picker again" : "is kept: every picker offers it"}${!hiddenNow && listedLow && !listedHere ? `. ${notListed}` : ""}`)) {
          close();
          paint();
        }
      });
      field.onkeydown = (/** @type {KeyboardEvent} */ e) => {
        if (e.key === "Enter") { e.preventDefault(); void add(); }
        else if (e.key === "Escape") { e.preventDefault(); close(); paint(); }
      };
      const pingIt = () => {
        const n = String(field.value || "").trim();
        if (!n) return void said.replaceChildren("Type a model's name first");
        const prefix = o.state.get(o.id)?.prefix;
        const id = prefix ? `${prefix}/${n}` : n;
        said.replaceChildren("Pinging…");
        call("/models/ping", { method: "POST", body: { model: id } }).then((r) => said.replaceChildren(pingWords(r)), (e) => said.replaceChildren(pingWords({ ok: false, error: errText(e) })));
      };
      queueMicrotask(() => field.focus?.());
      return m("div", { class: "mrows-add" }, field, btn(m, "Add", "default", () => void add()), btn(m, test, "ghost", pingIt, { title: PING_SAYS }), btn(m, "Cancel", "ghost", () => { close(); paint(); }), said);
    },
  };
}
