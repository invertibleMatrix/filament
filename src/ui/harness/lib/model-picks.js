// @ts-check
// What a model picker offers, for the page's (composer/model.js) and the phone's app: the sources — each login of a coding
// agent, the providers, the orchestrators and agents of the person's own, other machines — with their models, a model's
// quiet line and what it can be tuned for, and how a search goes through all of them (`pickerOf`). Pure: nothing here
// draws.
import { VENDORS, familyName, levelWords, locate, noteWords, pickable, prettyModel, windowWords } from "./families.js";
import { cardWriters } from "./card-look.js";
import { makerOf } from "./makers.js";
import { glanceOf, offered, summaryWords } from "../../lib/accounts.js";
import { sourceNames } from "../../lib/providers.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */

/**
 * The model a fresh start chooses where none is remembered, so the very first send works: the catalogue's first that
 * the picker offers (`offered`: never a coding agent nobody is signed in to, nor one whose program isn't here), and never
 * an effort twin. "" for none.
 * @param {any[]} models  `/api/models`' rows @param {AgentRow[]} accounts
 */
export function firstModel(models, accounts) {
  const first = (models || []).find((m) => !(m?.source === "effort-variant" && /-(low|medium|high|xhigh|max)$/.test(String(m.id || m))) && offered(accounts, m?.upstream));
  return first ? String(first.id || first) : "";
}

/** The name as the harness shows it: the loop's prefix is Filament's own name for its loop, never displayed here. @param {string} name */
export const shownName = (name) => String(name || "").replace(/^agent\//, "");

/**
 * A coding agent's plan on its source tab: its sentence for the tab's title, and a chip where it warns or stops, so a
 * login that is out is seen before it is chosen. Nothing for a source that is no coding agent's.
 * @param {AgentRow | undefined} row @param {number} [now]
 * @returns {{ title: string | null, chip: { tone: "warn" | "error", figure: string } | null }}
 */
export function sourcePlan(row, now = Date.now()) {
  if (!row) return { title: null, chip: null };
  const g = row.account?.identity ? glanceOf(row.account) : null;
  return { title: summaryWords(row, now), chip: g?.tone ? { tone: g.tone, figure: g.figure } : null };
}

/**
 * The machines whose models this Filament keeps — the configuration's upstreams of type `filament`, switched on —, each
 * with what `/api/models` said of its listing (`upstreams`): offline and why, still asked, never asked, why it failed,
 * and how many names it listed. What the picker's `setMachines` takes: a tab for each, before its listing has a model too,
 * named as every source is (`sourceNames`).
 * @param {any[] | undefined} ups  the configuration's upstreams @param {Record<string, any> | undefined} info  `/api/models`' `upstreams`
 * @returns {{ upstream: string, name: string, offline: string | null, asking: boolean, unasked: boolean, error: string | null, listed: number }[]}
 */
export const machinesOf = (ups, info) => {
  const names = sourceNames(ups);
  return (ups || [])
    .filter((u) => u?.type === "filament" && u.enabled !== false)
    .map((u) => {
      const i = info?.[u.id] || {};
      return { upstream: String(u.id), name: names.get(String(u.id)) || String(u.name || u.id), offline: i.offline ? String(i.offline) : null, asking: i.discovering === true, unasked: i.unasked === true, error: i.error ? String(i.error) : null, listed: Number(i.count) || 0 };
    });
};

/**
 * Another machine's models on their source tab (the remote-agents plan's m-ui): whether the machine was found offline —
 * why, in words, as `/api/models` says it on each of its rows (`offline`), or of its listing where it has none —, and
 * the tab's title. A machine this Filament keeps (`machinesOf`) whose listing has no model yet says why it lists
 * nothing (`empty`): still asked, never asked, failed, its names kept out of the picker here, or none answers there.
 * Null for a source that is no machine's.
 * @param {any[]} models  `/api/models`' rows, named (`upstreamName`) @param {string} key  the source
 * @param {ReturnType<typeof machinesOf>} [machines]
 * `dot`: whether it answers — "ok", "off" (offline, or its listing failed), "unknown" (asked now, or never).
 * @returns {{ offline: string | null, title: string, dot: "ok" | "off" | "unknown", empty?: string } | null}
 */
export function sourceMachine(models, key, machines = []) {
  const row = (models || []).find((m) => m?.upstream === key && m.machine);
  const kept = row ? null : (machines || []).find((m) => m?.upstream === key);
  if (!row && !kept) return null;
  if (row) {
    const name = String(row.upstreamName || key);
    const offline = row.offline ? String(row.offline) : null;
    return { offline, title: offline ? `Offline: ${offline}` : `On ${name}: its models run on its keys and sign-ins, and each call goes there`, dot: offline ? "off" : "ok" };
  }
  const k = /** @type {ReturnType<typeof machinesOf>[number]} */ (kept);
  const empty = k.asking
    ? `Asking ${k.name} for its models…`
    : k.error && !k.offline
      ? `${k.name} did not list its models: ${k.error.replace(/\.\s*$/, "")}.`
      : k.unasked
        ? `${k.name} has not been asked for its models yet.`
        : k.listed
          ? `${k.name} lists ${k.listed} ${k.listed === 1 ? "model" : "models"}, and none is in the picker: hidden here, or no route reaches ${k.listed === 1 ? "it" : "them"}.`
          : `${k.name} lists no models: none answers there yet. Connect one in its own Settings › Providers.`;
  const dot = k.offline || k.error ? "off" : k.asking || k.unasked ? "unknown" : "ok";
  return { offline: k.offline, title: k.offline ? `Offline: ${k.offline}` : empty, dot, empty: k.offline ? `Offline: ${k.offline}` : empty };
}

/**
 * What a family runs on, as its tile reads it (lib/makers.js `makerOf`): its model, its source, and the coding agent
 * that source is, as the page's accounts say it.
 * @param {{ id: string, upstream?: string }} f @param {readonly AgentRow[]} accounts
 * @returns {import("../lib/makers.js").RanOn}
 */
export const familyOn = (f, accounts) => ({ model: String(f.id), upstream: String(f.upstream || ""), agent: accounts.find((r) => r.upstream === f.upstream)?.agent || null });

/** A maker's names a search finds it by: its mark's ("Z.ai") and its company's ("Zhipu"); none for no maker known. @param {import("../lib/makers.js").Maker} mk */
const makerNames = (mk) => [mk.name, VENDORS[mk.key]?.name || ""];

/** @param {number} n */
const usd = (n) => `$${n >= 10 ? Math.round(n) : Number(n.toFixed(2)).toString()}`;

/**
 * The row's quiet line: what its agent says the model is, its window (a range when it can grow), and its price per
 * million tokens in and out. What it can be tuned for is `familyTuning`, on the row's title.
 * @param {any} f  a family
 * @returns {{ text: string, title?: string, said?: true }[]}  `said`: the agent's words, which give way to the rest
 */
export function familyFacts(f) {
  /** @type {{ text: string, title?: string, said?: true }[]} */
  const out = [];
  const said = noteWords(f);
  if (said) out.push({ text: said, title: String(f.note), said: true });
  const opts = (f.window?.options || []).map(Number).filter((n) => n > 0);
  const std = Number(f.window?.standard || f.context_window) || 0;
  const most = Math.max(std, ...opts);
  // A family sold as a name per window can reach below its standard one too (Kimi's k3 at 1M, k3-256k at 256K).
  const least = Math.min(...[std, ...opts].filter((n) => n > 0));
  if (std && most > std) out.push({ text: `${windowWords(std)}–${windowWords(most)} context`, title: `A ${windowWords(std)} context window, or ${windowWords(most)} when you choose it` });
  else if (std && least < std) out.push({ text: `${windowWords(least)}–${windowWords(std)} context`, title: `A ${windowWords(std)} context window, or ${windowWords(least)} when you choose it` });
  else if (std || most) out.push({ text: `${windowWords(std || most)} context`, title: `A ${windowWords(std || most)} context window` });
  // Another machine's model runs on its keys and sign-ins: its name in a price's place, the list price in its title.
  if (f.onMachine) out.push({ text: `On ${f.onMachine}`, title: `Runs on ${f.onMachine}'s keys and sign-ins${f.price && (f.price.input || f.price.output) ? `. At list price: ${usd(f.price.input)} in and ${usd(f.price.output)} out per million tokens` : ""}` });
  else if (!f.codingAgent && f.price && (f.price.input || f.price.output)) {
    const card = `${usd(f.price.input)} in and ${usd(f.price.output)} out per million tokens`;
    out.push({ text: `${usd(f.price.input)} in, ${usd(f.price.output)} out`, title: f.billing === "plan" ? `On your plan: paid $0, the plan's usage instead. At list price: ${card}` : card });
  } else if (!f.codingAgent && f.billing === "plan") out.push({ text: "On your plan", title: "On your subscription plan: paid $0, the plan's usage instead" });
  // A model that takes no tools (HarnessV4_Tasks E4): said where the choice is made, never on every turn after it.
  if (f.noTools) out.push({ text: "No tools", title: `Takes no tools — ${f.noTools === "operator" ? "your Tune sheet in Settings › Providers says so" : "its provider's model list says so"}. The agent answers on it in words only: it cannot read, change or run anything.` });
  return out;
}

/** What a model can be tuned for, in words: "Reasoning: Low, High · Fast mode". @param {any} f */
export const familyTuning = (f) => [
  f.effort ? `Reasoning: ${f.effort.levels.map((/** @type {string} */ l) => levelWords(l)).join(", ")}${f.effort.default ? ` (its own default: ${levelWords(f.effort.default)})` : ""}` : "",
  f.speed ? (f.speed.options.includes("fast") ? "Fast mode" : "Flex tier") : "",
  f.thinking && f.thinking.via === "name" ? "With and without thinking" : "",
].filter(Boolean).join(" · ");

/** The source-tab key for Orchestrators (distinct from `VENDORS.meta` / Llama in families.js). */
export const ORCH_SOURCE = "__orchestrators__";
/** The source-tab key for Custom: the worker cards a chat can run as its own agent (the owner's of 12-11). */
export const CUSTOM_SOURCE = "__custom__";

/**
 * The quiet line on an orchestrator's or a Custom agent's row in the model picker: resolved backing model (or "Current
 * model"), parallel workers indicator, and default worker models if pinned. Never its card's level: in a chat you give
 * it, the chat's mode decides.
 * @param {any} card @param {readonly any[]} [families]
 * @returns {{ text: string, title?: string }[]}
 */
export function orchestratorFacts(card, families = []) {
  /** @type {{ text: string, title?: string }[]} */
  const out = [];
  const backingList = Array.isArray(card?.models) ? card.models.filter(Boolean).map(String) : [];
  if (backingList.length) {
    const first = backingList[0];
    const at = families.length ? locate(/** @type {any[]} */ (families), shownName(first)) : null;
    const base = at ? familyName(at.family) : prettyModel(shownName(first));
    const eff = card?.efforts?.[first] ? ` · ${levelWords(card.efforts[first])}` : "";
    const more = backingList.length > 1 ? ` +${backingList.length - 1}` : "";
    out.push({
      text: `${base}${eff}${more}`,
      title: `Backing models (in priority order): ${backingList.map((m) => prettyModel(shownName(m))).join(", ")}`,
    });
  } else {
    out.push({ text: "Current model", title: "Runs on the chat's current backing model" });
  }
  const writers = cardWriters(card);
  if (writers) out.push(writers === "one"
    ? { text: "One writer at a time", title: "Its workers that change files run one after the other, with no confirmation card" }
    : { text: "Parallel workers", title: "Runs parallel workers automatically" });
  const workerModels = Array.isArray(card?.workers?.models) ? card.workers.models.filter(Boolean).map(String) : [];
  if (workerModels.length) {
    const firstW = prettyModel(shownName(workerModels[0]));
    const moreW = workerModels.length > 1 ? ` +${workerModels.length - 1}` : "";
    out.push({
      text: `Workers: ${firstW}${moreW}`,
      title: `Default worker models: ${workerModels.map((m) => prettyModel(shownName(m))).join(", ")}`,
    });
  }
  return out;
}

/**
 * The composer chip's label: `<Orchestrator> · <Backing>` while an orchestrator is active, else the backing model
 * alone, else `blank`.
 * @param {{ name?: string, tag?: string } | null} meta @param {string} backing @param {string} blank
 */
export function chipLabelOf(meta, backing, blank) {
  if (!meta) return backing || blank;
  const orch = String(meta.name || meta.tag || "").trim();
  return backing ? `${orch} · ${backing}` : orch || blank;
}

/** Where a chat went on by itself, after its model's name on the chip: " → on Work". @param {{ upstream: string, model?: string | null } | null | undefined} active @param {ReturnType<typeof import("./fallback-words.js").rowNames>} names */
export const wentOnto = (active, names) => (active ? ` → on ${names.login(active.upstream) ? names.place(active) : names.model(active) || names.full(active)}` : "");

/**
 * A source as the picker lists it, whatever its kind: `items`, its models' families — cards for `orchestrators` and
 * `custom` —; `on`, whose mark it wears where it is a coding agent's login; `chip`, its plan where that warns or stops;
 * `machine`, how another machine answers.
 * @typedef {{ key: string, kind: "login" | "provider" | "orchestrators" | "custom" | "machine", name: string, items: any[],
 *   title: string | null, on: import("./makers.js").RanOn | null, chip: { tone: "warn" | "error", figure: string } | null,
 *   machine: ReturnType<typeof sourceMachine> }} PickTab
 */

/**
 * What a picker offers and how a search goes through it, of what its page was told.
 * @param {{ models?: any[], families?: any[], accounts?: AgentRow[], machines?: ReturnType<typeof machinesOf>, orchestrators?: any[], custom?: any[],
 *   only?: readonly string[] | null }} o
 *   `families`: the server's, none for a caller that has the rows alone; `orchestrators`, `custom`: the cards offered
 *   beside the models, where the picker is a chat's; `only`: the ids of the models left to pick, null for all of them
 */
export function pickerOf({ models = [], families = [], accounts = [], machines = [], orchestrators = [], custom = [], only = null }) {
  /** The families to list: the server's — never a model that is not for chat (an embedding or image model, kind
   *  "other": its name still routes) — or, for a caller that has only the rows, one plain family per row. */
  const listed = () => (families.length ? /** @type {any[]} */ (pickable(families)) : models.map((m) => ({
    id: String(m.id || m), upstream: m.upstream || "models", kind: "model",
    members: [{ id: String(m.id || m), effort: null, speed: null, thinking: null, window: null }],
    effort: null, speed: null, thinking: null, window: null,
    ...(m.context_window ? { context_window: m.context_window } : {}), ...(m.codingAgent ? { codingAgent: true } : {}),
  })));
  /** The upstream names as Settings spells them (the rows carry them once the config lands). */
  const nameOf = (/** @type {string} */ id) => (id === ORCH_SOURCE ? "Orchestrators" : id === CUSTOM_SOURCE ? "Custom" : models.find((m) => m.upstream === id && m.upstreamName)?.upstreamName || machines.find((m) => m.upstream === id)?.name || id);
  /** The sources the picker offers (`offered`), in the catalogue's order; then a machine's whose listing has no model yet. @returns {[string, any[]][]} */
  const sources = () => {
    /** @type {Map<string, any[]>} */
    const map = new Map();
    for (const f of listed()) {
      if (!offered(accounts, f.upstream) || (only && !only.includes(f.id) && !only.includes(f.members[0].id))) continue;
      if (!map.has(f.upstream)) map.set(f.upstream, []);
      /** @type {any[]} */ (map.get(f.upstream)).push(f);
    }
    if (!only) for (const m of machines) if (!map.has(m.upstream)) map.set(m.upstream, []);
    return [...map.entries()];
  };
  /**
   * The tabs: the coding agents' logins, the providers, the orchestrators and Custom agents (once there are models to run
   * them on), then other machines. @returns {PickTab[]}
   */
  const tabs = () => {
    /** @type {{ agents: PickTab[], providers: PickTab[], machines: PickTab[] }} */
    const by = { agents: [], providers: [], machines: [] };
    const all = sources();
    for (const [key, items] of all) {
      const name = nameOf(key);
      const login = accounts.find((r) => r.upstream === key);
      const machine = login ? null : sourceMachine(models, key, machines);
      if (machine) by.machines.push({ key, kind: "machine", name, items, title: machine.title, on: null, chip: null, machine });
      else if (!login && !items.some((f) => f.codingAgent)) by.providers.push({ key, kind: "provider", name, items, title: null, on: null, chip: null, machine: null });
      else {
        const plan = sourcePlan(login);
        by.agents.push({ key, kind: "login", name, items, title: [name, plan.title].filter(Boolean).join("\n"), on: { agent: login?.agent || null, upstream: key }, chip: plan.chip, machine: null });
      }
    }
    /** @type {PickTab[]} */
    const cards = [];
    if (all.length && orchestrators.length) cards.push({ key: ORCH_SOURCE, kind: "orchestrators", name: "Orchestrators", items: orchestrators, title: "Orchestrators: meta-models that plan and delegate to worker agents", on: null, chip: null, machine: null });
    if (all.length && custom.length) cards.push({ key: CUSTOM_SOURCE, kind: "custom", name: "Custom", items: custom, title: "Custom: your agents from Library › Agents, run as this chat's own agent", on: null, chip: null, machine: null });
    return [...by.agents, ...by.providers, ...cards, ...by.machines];
  };

  /** What a query matches: the ids and the name, the maker as its tile wears it (`familyOn`) and the source, and what
   *  the model can be tuned for. @param {any} f */
  const haystack = (f) => [
    f.id, prettyModel(f.id), f.label || "", f.note || "", ...f.members.map((/** @type {any} */ m) => m.id), ...makerNames(makerOf(familyOn(f, accounts))), nameOf(f.upstream),
    f.speed?.options?.includes("fast") ? "fast" : "", f.speed?.options?.includes("flex") ? "flex" : "", f.thinking ? "thinking" : "",
    ...(f.effort?.levels || []).map((/** @type {string} */ l) => levelWords(l)), ...(f.window?.options || []).map((/** @type {number} */ n) => windowWords(n)),
    f.codingAgent ? "coding agent" : "", f.noTools ? "no tools" : "",
  ];
  /** What it matches on an orchestrator's card (never "meta", avoiding Llama clashes): its tag, name, what it is good for, and its models and workers'. @param {any} c */
  const orchHaystack = (c) => [
    c.tag, c.name, c.goodFor || "", "orchestrator", "orchestrators",
    cardWriters(c) === true ? "parallel" : "",
    ...(Array.isArray(c.models) ? c.models : []).flatMap((/** @type {string} */ m) => [m, prettyModel(shownName(m))]),
    ...(Array.isArray(c.workers?.models) ? c.workers.models : []).flatMap((/** @type {string} */ m) => [m, prettyModel(shownName(m))]),
  ];
  /** …and on a Custom agent's card. @param {any} c */
  const customHaystack = (c) => [
    c.tag, c.name, c.goodFor || "", "custom agent", "custom agents",
    ...(Array.isArray(c.models) ? c.models : []).flatMap((/** @type {string} */ m) => [m, prettyModel(shownName(m))]),
  ];
  const haystacks = { orchestrators: orchHaystack, custom: customHaystack, login: haystack, provider: haystack, machine: haystack };

  return {
    listed,
    sources,
    tabs,
    /** The source a name is of where no family holds it, by the prefix its models are routed under ("claude-code/"); null
     *  for a name that says none. @param {string} name @returns {string | null} */
    sourceOf(name) {
      const prefix = shownName(name).slice(0, shownName(name).indexOf("/") + 1);
      return prefix ? listed().find((f) => f.members.some((/** @type {any} */ m) => String(m.id).startsWith(prefix)))?.upstream || null : null;
    },
    /**
     * What a search finds, by source. A query crosses every one of them. The source the chat runs on (`own`) comes first, so
     * that the first match of a model's name keeps its account; the cards last: one whose backing or worker models match
     * the words is found too, but the first match is the model, never a card that runs on it.
     * @param {string} query @param {string | null} [own] @returns {{ tab: PickTab, hits: any[] }[]}
     */
    find(query, own = null) {
      const q = String(query || "").trim().toLowerCase();
      if (!q) return [];
      const rank = (/** @type {PickTab} */ t) => (t.kind === "orchestrators" || t.kind === "custom" ? 2 : t.key === own ? 0 : 1);
      return tabs().sort((a, b) => rank(a) - rank(b))
        .map((tab) => ({ tab, hits: tab.items.filter((x) => haystacks[tab.kind](x).join(" ").toLowerCase().includes(q)) }))
        .filter((g) => g.hits.length);
    },
    /** Whether models have different makers, so that a tile tells them apart. @param {readonly any[]} fams */
    mixed: (fams) => new Set(fams.map((f) => { const maker = makerOf(familyOn(f, accounts)); return `${maker.key}:${maker.letter || ""}`; })).size > 1,
  };
}
