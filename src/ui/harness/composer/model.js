// @ts-check
// The model picker (HarnessV3 §15 item 92): a macOS popover over the catalogue as models, not ids — the server's
// families (`/api/models` → `families`): one row per model with its variants folded in, the sources on the left, a
// search field that crosses them all, and a quiet line per row (what the model is, its window, its price). Picking a
// row writes the model with the tuning it keeps; the tuning itself is the chip beside this one (effort.js). ↑/↓ walk
// the rows, ←/→ the sources while the query is empty, Enter picks, Esc closes. A session started on an `agent/` name
// shows its base: the harness runs plain routes on the loop anyway. In a chat a coding agent has one tab whatever its
// logins, since the foot's Fallback chip says which of them run it; elsewhere each login has its own. Its tab
// carries a chip from 80 % of its plan. A
// coding agent nobody is signed in to, or whose program isn't on this computer, has no tab (the owner's of 10-30): it
// comes back once its account says someone is — at a page's next read of the accounts, a turn it serves, Check now.
// Another machine's models (the remote-agents plan's m-ui) have a tab named for the machine, with a dot: green while it
// answers, amber while it was found offline or its listing failed, grey while that is not known (being asked, or never
// asked), the words why on its title and under its list. A machine whose models this Filament keeps has its tab before
// its listing has any (`setMachines`), saying why it lists nothing.
import { h, morphChildren, standing } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { ICONS } from "../lib/icons.js";
import { popover } from "../lib/ui.js";
import { accountOrderDialog, whereNext } from "../lib/account-order.js";
import { openFallbackPin } from "../lib/fallback-pin.js";
import { leftWords, rowNames } from "../lib/fallback-words.js";
import { VENDORS, familyName, prettyModel, windowWords, locate, levelWords, pickable } from "../lib/families.js";
import { makerGlyph, makerNamed, makerOf } from "../lib/makers.js";
import { cardIcon, cardTone, parallelWriters, tagOf } from "../lib/agent-cards.js";
import { CONNECT_URL, CONSOLE_WINDOW } from "../lib/catalogue.js";
import { accountState, glanceOf, offered, summaryWords, whoOf } from "../../lib/accounts.js";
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
 * What the list says when it shows no row: a search that matched nothing, a source with no model, or no model at all
 * (HarnessV3-Launch LD-D4) — then the way to connect one, the console's catalogue in its own window.
 * @param {string} query  the search as typed ("" for none) @param {boolean} none  no model anywhere
 * @param {() => void} [onLeave]  the menu closes as the console opens @param {typeof h} [mk]
 */
export function emptyList(query, none, onLeave = () => {}, mk = h) {
  if (none && !query)
    return mk("div", { class: "mp-empty" },
      mk("span", { class: "mp-empty-ic", html: ICONS.sparkles }),
      mk("span", {}, "No models yet"),
      mk("a", { class: "mp-empty-link", href: CONNECT_URL, target: CONSOLE_WINDOW, onclick: () => onLeave() }, "Connect a model"));
  return mk("div", { class: "mp-empty" }, mk("span", { class: "mp-empty-ic", html: ICONS.search }), query ? `No model matches “${query}”` : "No models here");
}

/**
 * The way back to the default, under the sources. None where no model is there to pick, nor for a caller with no default
 * to go back to (a row of a pool's list).
 * @param {{ none: boolean, title: string, onUseDefault: (() => void) | null }} o  `none`: no model anywhere; `title`: what the default is
 * @param {typeof h} [mk]
 */
export function defaultButton({ none, title, onUseDefault }, mk = h) {
  if (none || !onUseDefault) return null;
  return mk("button", { class: "mp-default", type: "button", title, onclick: onUseDefault },
    mk("span", { class: "mp-default-ic", html: ICONS.rotateCcw }), "Use the default");
}

/**
 * A model's tile, a rounded square like an app icon: its maker's mark in white on its hue, as the left bar and Now draw
 * it (lib/makers.js) — its letter where Filament has no mark of its maker's, a coding agent's glyph where nothing names
 * one. `on`: its name, or what it runs on (`familyOn`): a model that names none ("default", "auto") is its coding
 * agent's maker's. `class`: the tile's own beside `mp-tile` (a team's seat, the Changes pane's agent).
 * @param {import("../lib/makers.js").RanOn | string} on @param {{ size?: "sm" | "md", class?: string }} [o] @param {typeof h} [mk]
 */
export function modelTile(on, o = {}, mk = h) {
  const maker = makerOf(on);
  const attrs = { class: ["mp-tile", o.size === "sm" ? "is-sm" : "", o.class || ""].filter(Boolean).join(" "), style: `--tile:${maker.hue}`, "aria-hidden": "true" };
  return makerNamed(maker) ? makerGlyph(mk, maker, attrs) : mk("span", { ...attrs, html: ICONS.bot });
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
  const name = familyName(f).toLowerCase();
  const said = String(f.note || "").split(" · ").map((x) => x.trim().replace(/\.$/, "")).filter((x) => x && x.toLowerCase() !== name);
  if (said.length) out.push({ text: said.join(" · "), title: String(f.note), said: true });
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
  if (f.noTools) out.push({ text: "No tools", title: `Takes no tools — ${f.noTools === "operator" ? "your Tune sheet on the Upstreams page says so" : "its provider's model list says so"}. The agent answers on it in words only: it cannot read, change or run anything.` });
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
/** The Providers tab over several providers, each a tab under it. */
const PROVIDERS = "__providers__";

/**
 * The rounded app-icon tile of the card a chat runs as: its card's glyph on its system colour — an orchestrator's, or a
 * worker card's as a Custom agent (`meta: false`); a tag whose card is not read yet wears the orchestrators' crown.
 * @param {{ tag?: string, from?: string | null, meta?: boolean } | null | undefined} card
 * @param {{ size?: "sm" | "md", class?: string }} [o] @param {typeof h} [mk]
 */
export function orchestratorTile(card, o = {}, mk = h) {
  const shown = card?.meta === false ? card : { ...card, meta: true };
  const icon = cardIcon(shown);
  const tone = cardTone(shown);
  const attrs = {
    class: ["mp-tile is-orch", o.size === "sm" ? "is-sm" : "", o.class || ""].filter(Boolean).join(" "),
    style: `--tile:var(--color-sys-${tone})`,
    "aria-hidden": "true",
    html: /** @type {any} */ (ICONS)[icon] || ICONS.crown,
  };
  return mk("span", attrs);
}

/**
 * The quiet line on an orchestrator's or a Custom agent's row in the model picker: resolved backing model (or "Current
 * model"), an orchestrator's read-only badge when `may === "read"` (a Custom agent's level holds nothing: the chat's
 * mode decides), parallel workers indicator, and default worker models if pinned.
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
  if (card?.meta && card.may === "read") {
    out.push({ text: "Read-only", title: "Changes no files; keeps your permission mode's read scope" });
  }
  if (parallelWriters(card)) {
    out.push({ text: "Parallel workers", title: "Runs parallel workers automatically" });
  }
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

/**
 * @typedef {{ automatic?: string | null, recovery?: boolean, session?: string, model: string,
 *   effort?: string | null, codexSpeed?: string | null, onOrder?: boolean, upstream?: string,
 *   save: (automatic: string | null, recovery: boolean, policy: import('../../lib/accounts.js').AccountOrder | null,
 *     target?: { upstream: string, model: string, effort?: string | null }) => Promise<boolean> }} AccountChoice
 */

/**
 * @param {{ accountChoice?: () => AccountChoice | null, fallback?: () => { upstream: string, model?: string | null, from: string, why: string } | null, onPick?: (family: any, member: any) => void, onChange?: (name: string) => void, onUseDefault?: () => void, defaultDesc?: string,
 *   blank?: string, align?: "start" | "end", includeOrchestrators?: boolean,
 *   onPickMeta?: (card: any) => void, onClearMeta?: () => void, onOpenWorkers?: () => void }} [cb]
 *   `onPick` writes the family (the composer plans the write with the tuning in force); a caller without families
 *   takes `onChange` with the picked id; `blank`: the chip's words while no model is chosen ("Your chat's model");
 *   `align`: the popover's edge against the chip's — its right (the composer's, at the box's right) unless `start`;
 *   `accountChoice`: a chat's place in the Fallback order: its foot, and one tab per coding agent;
 *   `includeOrchestrators`: opt-in Orchestrators tab and active-orchestrator banner (chat composer only, never Settings or Library pickers)
 * @returns {{ el: HTMLElement, name: () => string, set: (name: string) => void, setModels: (models: any[]) => void, setFamilies: (families: any[]) => void, setNote: (note: string | null) => void, setLocked: (reason: string | null) => void, setRunning: (line: string | null) => void,
 *   setAccounts: (rows: AgentRow[]) => void, setMachines: (list: ReturnType<typeof machinesOf>) => void,
 *   setOrchestrators: (cards: any[], read?: boolean) => void, setCustom: (cards: any[]) => void, setMeta: (tag: string | null) => void, meta: () => string | null,
 *   openAccounts: (agent?: string, toast?: (msg: string) => void) => void, open: (query?: string, o?: { onClose?: () => void }) => void, matches: (query: string) => boolean, family: () => any | null }}
 */
export function createModelSelect(cb = {}) {
  /** @type {any[]} */
  let models = [];
  /** @type {any[]} */
  let families = [];
  let current = "";
  /** @type {any[]} orchestrator cards (`meta: true`), populated only when `cb.includeOrchestrators` is true */
  let orchestrators = [];
  /** @type {any[]} worker cards the chat can run as a Custom agent, shown with the orchestrators (`cb.includeOrchestrators`) */
  let custom = [];
  /** @type {string | null} active orchestrator tag, or null */
  let metaTag = null;
  /** The cards were read once: a tag none of them holds is gone from Library, not merely unread. */
  let orchRead = false;
  /** @type {string | null} */
  let note = null;
  /** @type {string | null} why the chip shows a model nobody may change here, while it does */
  let locked = null;
  /** @type {string | null} what a turn running in the chat runs on, and when a change picked here reaches it */
  let running = null;
  /** The coding agents' accounts (HarnessV3-ACP AC3-6): an agent's tab carries its plan, and one nobody is signed in to
   *  has none. @type {AgentRow[]} */
  let accounts = [];
  /** @type {(() => void) | null} */
  let refreshMenu = null;
  /** @type {ReturnType<typeof accountOrderDialog> | undefined} */
  let refreshOrder;
  /** The machines whose models this Filament keeps (`machinesOf`): each has its tab, listed or not yet. @type {ReturnType<typeof machinesOf>} */
  let machines = [];
  const tileBox = h("span", { class: "model-chip-tile" });
  const blank = cb.blank || "Choose a model";
  const label = h("span", { class: "model-name" }, blank);
  const chip = h("button", { class: "model-chip", type: "button", title: "Model", "aria-haspopup": "dialog" },
    tileBox, label, h("span", { class: "mode-caret", html: ICONS.chevronsUpDown }));

  /** The family and member the chip's name belongs to (a name no family knows is shown as it is). */
  const located = () => (current ? locate(listed(), shownName(current)) : null);
  const accountContext = (here = located()) => {
    const choice = cb.accountChoice?.();
    if (!choice || here?.family.onMachine || metaTag) return null;
    const show = (pin = false, preview = /** @type {Promise<any> | undefined} */ (undefined)) => {
      if (pin) return void openFallbackPin(chip, { choice, accounts, models, families, preview, onEdit: () => show(false, preview), onClose: () => chip.focus() });
      refreshOrder = accountOrderDialog(accounts, { choice, preview, onClose: () => { refreshOrder = undefined; } });
    };
    return { choice, show };
  };
  /**
   * The card the chat runs as — an orchestrator, or a Custom agent —, else a stand-in for its tag: while the cards are
   * unread, the tag alone; once they are read, a tag none holds is gone from Library, and the chat only reads as the
   * server holds it (subagents.js `readOnlyMetaOf`).
   */
  const activeMeta = () => {
    if (!cb.includeOrchestrators || !metaTag) return null;
    const card = orchestrators.find((c) => c.tag === metaTag) || custom.find((c) => c.tag === metaTag);
    if (card) return card;
    return orchRead
      ? { tag: metaTag, name: `${metaTag} (not in Library)`, may: "read", models: [], workers: null }
      : { tag: metaTag, name: metaTag, models: [], workers: null };
  };
  const paint = () => {
    const at = located();
    const meta = activeMeta();
    const backing = current ? (at ? familyName(at.family) : prettyModel(shownName(current))) : "";
    const active = current ? cb.fallback?.() : null;
    const names = rowNames({ accounts, models, families });
    label.textContent = chipLabelOf(meta, backing, blank) + (active ? ` → on ${names.login(active.upstream) ? names.place(active) : names.model(active) || names.full(active)}` : "");
    // Painted at every view of the chat: the tile drawn in place, under a resting pointer the element that stood.
    morphChildren(tileBox, [
      current ? modelTile(at ? familyOn(at.family, accounts) : shownName(current), { size: "sm" })
        : meta ? orchestratorTile(meta, { size: "sm" })
        : h("span", { class: "mp-tile is-sm is-empty", html: ICONS.sparkles }),
    ]);
    chip.title = locked || (active ? `${active.from} → ${current} · ${active.why}` : meta
      ? [`${meta.meta === false ? "Custom agent" : meta.meta ? "Orchestrator" : "Runs as"}: ${meta.name}${meta.meta !== false && meta.may === "read" ? " (Read-only)" : ""}`, `Backing: ${[shownName(current), note].filter(Boolean).join(" · ") || "Model"}`, running].filter(Boolean).join("\n")
      : [[shownName(current), note].filter(Boolean).join(" · ") || "Model", running].filter(Boolean).join("\n"));
    chip.toggleAttribute("disabled", !!locked);
    chip.classList.toggle("is-locked", !!locked);
    chip.classList.toggle("is-meta", !!meta || !!active);
  };

  /** The families to list: the server's — never a model that is not for chat (an embedding or image model, kind
   *  "other": its name still routes) — or, for a caller that has only the rows, one plain family per row. */
  const listed = () => (families.length ? /** @type {any[]} */ (pickable(families)) : models.map((m) => ({
    id: String(m.id || m), upstream: m.upstream || "models", kind: "model",
    members: [{ id: String(m.id || m), effort: null, speed: null, thinking: null, window: null }],
    effort: null, speed: null, thinking: null, window: null,
    ...(m.context_window ? { context_window: m.context_window } : {}), ...(m.codingAgent ? { codingAgent: true } : {}),
  })));
  /** The upstream names as the dashboard spells them (the rows carry them once the config lands). */
  const upstreamName = (/** @type {string} */ id) => (id === ORCH_SOURCE ? "Orchestrators" : id === CUSTOM_SOURCE ? "Custom" : models.find((m) => m.upstream === id && m.upstreamName)?.upstreamName || machines.find((m) => m.upstream === id)?.name || id);
  /** The source a name is of where no family holds it, by the prefix its models are routed under ("claude-code/"); null
   *  for a name that says none. @param {string} name */
  const sourceOf = (name) => {
    const prefix = shownName(name).slice(0, shownName(name).indexOf("/") + 1);
    return prefix ? listed().find((f) => f.members.some((/** @type {any} */ m) => String(m.id).startsWith(prefix)))?.upstream || null : null;
  };
  /** What a query matches: the ids and the name, the maker as its tile wears it (`familyOn`) and the source, and what
   *  the model can be tuned for. @param {any} f @param {string} key */
  const haystack = (f, key) => [
    f.id, prettyModel(f.id), f.label || "", f.note || "", ...f.members.map((/** @type {any} */ m) => m.id), ...makerNames(makerOf(familyOn(f, accounts))), upstreamName(key),
    f.speed?.options?.includes("fast") ? "fast" : "", f.speed?.options?.includes("flex") ? "flex" : "", f.thinking ? "thinking" : "",
    ...(f.effort?.levels || []).map((/** @type {string} */ l) => levelWords(l)), ...(f.window?.options || []).map((/** @type {number} */ n) => windowWords(n)),
    f.codingAgent ? "coding agent" : "", f.noTools ? "no tools" : "",
  ].join(" ").toLowerCase();
  /** What a search query matches on an orchestrator card (never "meta", avoiding Llama clashes). @param {any} c */
  const orchHaystack = (c) => [
    c.tag, c.name, c.goodFor || "", "orchestrator", "orchestrators",
    c.may === "read" ? "read-only read only" : "",
    parallelWriters(c) ? "parallel" : "",
    ...(Array.isArray(c.models) ? c.models.map((/** @type {string} */ m) => `${m} ${prettyModel(shownName(m))}`) : []),
    ...(Array.isArray(c.workers?.models) ? c.workers.models.map((/** @type {string} */ m) => `${m} ${prettyModel(shownName(m))}`) : []),
  ].join(" ").toLowerCase();
  /** What a search query matches on a Custom agent's card: its tag, name and what it is good for, and its models. @param {any} c */
  const customHaystack = (c) => [
    c.tag, c.name, c.goodFor || "", "custom agent", "custom agents",
    ...(Array.isArray(c.models) ? c.models.map((/** @type {string} */ m) => `${m} ${prettyModel(shownName(m))}`) : []),
  ].join(" ").toLowerCase();
  /** A source's plan on its tab (`sourcePlan`): its sentence for the tab's title, and its chip. @param {string} key */
  const planOf = (key) => {
    const p = sourcePlan(accounts.find((x) => x.upstream === key));
    return { title: p.title, chip: p.chip ? h("span", { class: `mp-source-chip is-${p.chip.tone}` }, p.chip.figure) : null };
  };
  /** The sources the picker offers (`offered`), in the catalogue's order; then a machine's whose listing has no model yet. */
  const sources = () => {
    /** @type {Map<string, any[]>} */
    const map = new Map();
    for (const f of listed()) {
      if (!offered(accounts, f.upstream)) continue;
      if (!map.has(f.upstream)) map.set(f.upstream, []);
      /** @type {any[]} */ (map.get(f.upstream)).push(f);
    }
    for (const m of machines) if (!map.has(m.upstream)) map.set(m.upstream, []);
    return [...map.entries()];
  };
  /**
   * One coding agent's models, each once: as the login the chat's model is on offers it, else the first login of the
   * order that does.
   * @param {[string, any[]][]} logins @param {string | undefined} mine
   */
  const merged = (logins, mine) => {
    const order = accounts.find((r) => r.priority?.policy && logins.some(([id]) => id === r.upstream))?.priority?.policy?.order || [];
    const rank = (/** @type {string} */ id) => (id === mine ? -1 : order.includes(id) ? order.indexOf(id) : order.length);
    /** @type {Map<string, any>} */
    const out = new Map();
    for (const [, fams] of [...logins].sort((a, b) => rank(a[0]) - rank(b[0])))
      for (const f of fams) {
        const sent = String(f.id).slice(String(f.id).indexOf("/") + 1);
        if (!out.has(sent)) out.set(sent, f);
      }
    return [...out.values()];
  };
  /**
   * @typedef {{ key: string, ups: string[], items: any[], name: string, tile: HTMLElement | null, title?: string | null, chip?: HTMLElement | null,
   *   machine?: ReturnType<typeof sourceMachine>, cards?: boolean, provider?: boolean }} Tab
   *   `ups`: the sources whose models it lists; `cards`: it lists orchestrators or Custom agents
   */
  /**
   * The tabs: the coding agents, the providers, the orchestrators and Custom agents (where opted in, once there are
   * models to run them on), then other machines. @param {string | undefined} mine  the source of the chat's model @returns {Tab[]}
   */
  const tabs = (mine) => {
    /** @type {{ agents: Tab[], providers: Tab[], machines: Tab[] }} */
    const by = { agents: [], providers: [], machines: [] };
    const all = sources();
    const together = !metaTag && !!cb.accountChoice?.();
    for (const [key, fams] of all) {
      const login = accounts.find((r) => r.upstream === key);
      const machine = login ? null : sourceMachine(models, key, machines);
      if (machine) {
        by.machines.push({ key, ups: [key], items: fams, name: upstreamName(key), title: machine.title, machine, tile: h("span", { class: "mp-tile is-sm is-plain", "aria-hidden": "true", html: ICONS.laptop }) });
        continue;
      }
      if (!login && !fams.some((f) => f.codingAgent)) {
        by.providers.push({ key, ups: [key], items: fams, name: upstreamName(key), tile: null, provider: true });
        continue;
      }
      const tile = modelTile({ agent: login?.agent || null, upstream: key }, { size: "sm" });
      if (!login || !together) {
        by.agents.push({ key, ups: [key], items: fams, name: upstreamName(key), tile, ...planOf(key) });
        continue;
      }
      if (by.agents.some((t) => t.ups.includes(key))) continue;
      const logins = all.filter(([id]) => accounts.find((r) => r.upstream === id)?.agent === login.agent);
      const plans = logins.map(([id]) => planOf(id));
      by.agents.push({
        key: `agent:${login.agent}`, ups: logins.map(([id]) => id), items: merged(logins, mine), name: login.agentName, tile,
        title: plans.map((p) => p.title).filter(Boolean).join("\n"),
        chip: plans.every((p) => p.chip) ? plans[0].chip : null,
      });
    }
    /** @type {Tab[]} */
    const cards = [];
    if (cb.includeOrchestrators && all.length) {
      const tile = (/** @type {string} */ icon) => h("span", { class: "mp-tile is-sm is-plain", "aria-hidden": "true", html: icon });
      if (orchestrators.length) cards.push({ key: ORCH_SOURCE, ups: [], items: orchestrators, cards: true, name: "Orchestrators", title: "Orchestrators: meta-models that plan and delegate to worker agents", tile: tile(ICONS.crown) });
      if (custom.length) cards.push({ key: CUSTOM_SOURCE, ups: [], items: custom, cards: true, name: "Custom", title: "Custom: your agents from Library › Agents, run as this chat's own agent", tile: tile(ICONS.bot) });
    }
    return [...by.agents, ...by.providers, ...cards, ...by.machines];
  };

  /** Whether words find a model (or an orchestrator or a Custom agent when opted in), as the picker's search finds them. @param {string} query */
  const matches = (query) => {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return false;
    const s = sources();
    if (s.some(([key, fams]) => fams.some((f) => haystack(f, key).includes(q)))) return true;
    return !!(cb.includeOrchestrators && s.length && (orchestrators.some((c) => orchHaystack(c).includes(q)) || custom.some((c) => customHaystack(c).includes(q))));
  };

  /**
   * `query`: words already in its search, its first match highlighted (the message box's /opus, the Designer's of
   * 10-28); `onClose`: where the focus goes back once it closes, picked or not.
   * @param {string} [query] @param {{ onClose?: () => void }} [o]
   */
  const openMenu = (query = "", o = {}) => {
    if (locked) return;
    const search = h("input", { class: "mp-search-input", type: "text", placeholder: "Search models", title: `A name, a maker, or what it can do: fast, thinking, 1M${cb.includeOrchestrators ? ", or an orchestrator or agent of yours" : ""}`, "aria-label": "Search models", spellcheck: "false", role: "combobox", "aria-expanded": "true", "aria-controls": "mp-list" });
    /** @type {any} */ (search).value = String(query || "");
    const nav = h("div", { class: "mp-tabs", role: "tablist", "aria-label": "Sources" });
    const list = h("div", { class: "mp-list", id: "mp-list", role: "listbox", "aria-label": "Models" });
    let here = located();
    const meta = activeMeta();
    let active = here ? here.family.upstream : meta?.meta === false && custom.length ? CUSTOM_SOURCE : meta && orchestrators.length ? ORCH_SOURCE : null;
    // A model its provider does not list opens on that provider's tab, never the first one's, as if it ran there (the
    // owner's of 12-22).
    const homeless = here ? null : sourceOf(current);
    active ||= homeless;
    let hi = 0;
    let rowSeq = 0;
    /** The rows as this draw made them; the list is drawn in place, so the one on the page is `standing(el)`. @type {{ el: HTMLElement, id: string, isCurrent: boolean, pick: () => void }[]} */
    let rows = [];

    /** @param {string} id @param {boolean} isCurrent @param {() => void} onPickRow @param {{ cls?: string, title: string, tile: HTMLElement | null, name: string, sub?: string, facts: { text: string, title?: string, said?: true }[] }} o */
    const row = (id, isCurrent, onPickRow, o) => ({
      id, isCurrent, pick: onPickRow,
      el: h("button", {
        class: ["mp-row", o.cls || "", isCurrent ? "is-current" : ""].filter(Boolean).join(" "), type: "button", role: "option", id: `mp-row-${++rowSeq}`, "data-key": id,
        "aria-selected": isCurrent ? "true" : "false",
        title: o.title,
        onclick: onPickRow,
        // One highlight, the way a macOS list keeps it: the pointer and the arrow keys move the same one.
        onpointermove: () => { const i = rows.findIndex((r) => r.id === id); if (i >= 0 && i !== hi) { hi = i; paintHi(false); } },
      },
        o.tile,
        h("span", { class: "mp-row-text" },
          h("span", { class: "mp-row-name" }, o.name),
          o.sub ? h("span", { class: "mp-row-sub" }, o.sub) : null,
          h("span", { class: "mp-row-facts" }, ...o.facts.map((x) => h("span", { class: `mp-fact${x.said ? " is-said" : ""}`, ...(x.title ? { title: x.title } : {}) }, x.text)))),
        isCurrent ? h("span", { class: "mp-row-check", html: ICONS.check }) : null),
    });
    /** @param {any} f @param {boolean} tiled  the rows beside it are other makers' */
    const rowOf = (f, tiled) => row(`row:${f.upstream}:${f.id}`, !!here && here.family === f, () => pick(f), {
      title: [f.kind === "variants" ? `${f.id} — ${f.members.length} variants` : f.id, f.note, familyTuning(f)].filter(Boolean).join("\n"),
      tile: tiled ? modelTile(familyOn(f, accounts)) : null, name: familyName(f), facts: familyFacts(f),
    });
    const orchRowOf = (/** @type {any} */ c) => row(`orch:${c.tag}`, metaTag === c.tag, () => pickMeta(c), {
      cls: "is-orch", title: [c.name, c.goodFor || ""].filter(Boolean).join("\n"), tile: orchestratorTile(c), name: c.name, sub: c.goodFor, facts: orchestratorFacts(c, listed()),
    });
    /** Whether models have different makers, so that a tile tells them apart. @param {any[]} fams */
    const mixed = (fams) => new Set(fams.map((f) => { const maker = makerOf(familyOn(f, accounts)); return `${maker.key}:${maker.letter || ""}`; })).size > 1;
    /** The height the list has had: it never shrinks while the menu stands, which would move the tabs under the pointer. */
    let tall = 0;
    /** @type {ReturnType<typeof popover> | undefined} */
    let d;

    // Drawn again at each word typed and each source chosen: in place, the tab just pressed and the rows under the
    // pointer the elements that stood (the owner's of 11-01: buttons blinking under a resting pointer, clicks lost).
    const draw = (keep = "") => {
      const all = tabs(here?.family.upstream);
      // Where nothing chose a tab (the model in force is in no family), a source of models, never Orchestrators or
      // Custom: the picker is for a model first.
      const on = all.find((t) => t.key === active) || all.find((t) => active && t.ups.includes(active)) || all.find((t) => here && t.ups.includes(here.family.upstream)) || all.find((t) => !t.cards) || null;
      active = on?.key || null;
      const q = search.value.trim().toLowerCase();
      const go = (/** @type {string} */ key) => { active = key; search.value = ""; hi = 0; draw(); search.focus(); };
      /** @param {Tab} t @param {boolean} [under] */
      const tabOf = (t, under = false) => h("button", {
        class: ["mp-source", under ? "is-sub" : "", t.key === active && !q ? "is-on" : ""].filter(Boolean).join(" "), type: "button", role: "tab", "data-key": t.key,
        "aria-selected": t.key === active && !q ? "true" : "false",
        ...(t.title ? { title: t.title } : {}),
        onclick: () => go(t.key),
      },
        under ? null : t.tile,
        h("span", { class: "mp-source-name" }, t.name),
        t.machine ? h("span", { class: `mp-source-dot is-${t.machine.dot}`, "aria-hidden": "true" }) : null,
        t.chip || null);
      const providers = all.filter((t) => t.provider);
      const cable = () => h("span", { class: "mp-tile is-sm is-providers", "aria-hidden": "true", html: ICONS.cable });
      const open = providers.some((t) => t.key === active);
      morphChildren(nav, all.flatMap((t) => {
        if (!t.provider) return [tabOf(t)];
        if (providers.length < 2) return [tabOf({ ...t, name: "Providers", tile: cable(), title: t.name })];
        if (t !== providers[0]) return open ? [tabOf(t, true)] : [];
        return [
          h("button", { class: `mp-source${open && !q ? " is-open" : ""}`, type: "button", "data-key": PROVIDERS, "aria-expanded": open ? "true" : "false", onclick: () => go(open ? /** @type {string} */ (active) : t.key) },
            cable(), h("span", { class: "mp-source-name" }, "Providers")),
          ...(open ? [tabOf(t, true)] : []),
        ];
      }));
      /** @type {HTMLElement[]} */
      const out = [];
      rows = [];
      /** The list shows no row and has said why already: a machine's whose listing has none. */
      let saidWhy = false;
      if (q) {
        // A query crosses every source (including Orchestrators and Custom when opted in); each group keeps its name as
        // a header. The cards come last: one whose backing or worker models match the words is found too, but Enter on
        // a model's name picks the model, never a card that runs on it.
        const found = [...all.filter((t) => !t.cards), ...all.filter((t) => t.cards)].map((t) => ({ t, hits: t.items.filter((x) => (t.key === ORCH_SOURCE ? orchHaystack(x) : t.key === CUSTOM_SOURCE ? customHaystack(x) : haystack(x, x.upstream)).includes(q)) })).filter((g) => g.hits.length);
        const tiled = mixed(found.flatMap((g) => (g.t.cards ? [] : g.hits)));
        for (const { t, hits } of found) {
          out.push(h("div", { class: "mp-group", "data-key": `group:${t.key}` }, t.name));
          for (const x of hits) { const r = t.cards ? orchRowOf(x) : rowOf(x, tiled); rows.push(r); out.push(r.el); }
        }
      } else if (on) {
        // A model its provider does not list: said over the list it is not in.
        if (homeless && on.ups.includes(homeless)) out.push(h("div", { class: "mp-own", role: "note", "data-key": "own" }, `${prettyModel(shownName(current))} · not in ${on.name}'s list`));
        const tiled = !on.cards && mixed(on.items);
        if (on.provider && providers.length < 2) out.push(h("div", { class: "mp-group", "data-key": `group:${on.key}` }, on.name));
        for (const x of on.items) { const r = on.cards ? orchRowOf(x) : rowOf(x, tiled); rows.push(r); out.push(r.el); }
        // A machine found offline: why, under its models — a chat on one reaches it again once it answers. One whose
        // listing has no model yet says why in the list's place.
        const machine = on.machine;
        if (machine?.offline) out.push(h("div", { class: "mp-source-note", role: "note", "data-key": `note:${on.key}` }, `Offline: ${machine.offline}`));
        else if (machine?.empty) out.push(h("div", { class: "mp-empty", role: "note", "data-key": `empty:${on.key}` }, h("span", { class: "mp-empty-ic", html: ICONS.sparkles }), machine.empty));
        saidWhy = !!machine?.empty;
      }
      if (!rows.length && !saidWhy) out.push(emptyList(search.value.trim(), !all.length, () => d?.close()));
      morphChildren(list, out);
      if (keep) hi = Math.max(0, rows.findIndex((r) => r.id === keep));
      if (hi >= rows.length) hi = Math.max(0, rows.length - 1);
      paintHi(false);
      settle();
    };
    /** The list's height held, and the menu placed by it. */
    const settle = () => {
      if (list.offsetHeight > tall) {
        tall = list.offsetHeight;
        list.style.minHeight = `${tall}px`;
      }
      d?.place?.();
    };
    const paintHi = (scroll = true) => {
      rows.forEach((r, i) => standing(r.el).classList.toggle("is-hi", i === hi));
      if (rows[hi]) search.setAttribute("aria-activedescendant", standing(rows[hi].el).id);
      else search.removeAttribute("aria-activedescendant");
      if (scroll && rows[hi]) standing(rows[hi].el).scrollIntoView({ block: "nearest" });
    };
    const pick = (/** @type {any} */ f) => {
      d?.close();
      if (cb.onPick) return cb.onPick(f, f.members[0]);
      current = f.members[0].id;
      paint();
      cb.onChange?.(current);
    };
    const pickMeta = (/** @type {any} */ c) => {
      d?.close();
      cb.onPickMeta?.(c);
    };
    search.oninput = () => { hi = 0; draw(); };
    search.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (rows.length) { hi = (hi + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length; paintHi(); }
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !search.value) {
        e.preventDefault();
        const all = tabs(here?.family.upstream);
        if (!all.length) return;
        const at = all.findIndex((t) => t.key === active);
        active = all[(at + (e.key === "ArrowRight" ? 1 : all.length - 1)) % all.length]?.key || active;
        hi = 0;
        draw();
      } else if (e.key === "Enter") {
        const r = rows[hi];
        if (r) { e.preventDefault(); r.pick(); }
      }
    });
    draw();
    // Open on the current model's (or active orchestrator's) row; on words searched, on their first match.
    const at = query ? -1 : rows.findIndex((r) => r.isCurrent);
    if (at >= 0) { hi = at; paintHi(); }
    // The card the chat runs as, over the list: an orchestrator's with its Workers…, a Custom agent's without (its
    // sub-agents are the chat's own), each with the way back to a standard agent.
    const asCustom = meta?.meta === false;
    const orchBanner = meta
      ? h("div", { class: "mp-orch-banner", role: "region", "aria-label": asCustom ? "Active agent" : "Active orchestrator" },
          orchestratorTile(meta, { size: "sm" }),
          h("div", { class: "mp-orch-text" },
            h("div", { class: "mp-orch-head" },
              h("span", { class: "mp-orch-name" }, meta.name),
              !asCustom && meta.may === "read" ? h("span", { class: "mp-orch-pill" }, "Read-only") : null),
            h("span", { class: "mp-orch-sub" }, "Picking a model below switches only the backing model")),
          h("div", { class: "mp-orch-acts" },
            cb.onOpenWorkers && !asCustom ? h("button", { class: "mp-orch-btn", type: "button", title: "Configure worker models for this chat", onclick: () => { d?.close(); cb.onOpenWorkers?.(); } }, "Workers…") : null,
            cb.onClearMeta ? h("button", { class: "mp-orch-btn", type: "button", title: `Leave this ${asCustom ? "agent" : "orchestrator"} and continue as a standard agent on the same backing model`, onclick: () => { d?.close(); cb.onClearMeta?.(); } }, "Standard agent") : null))
      : null;
    const back = defaultButton({
      none: !sources().length,
      title: cb.defaultDesc || (meta?.models?.length
        ? `Unset this session's own model: ${meta.name}'s backing models apply`
        : "Use the model new chats start on, or keep this chat’s model if no default is available"),
      onUseDefault: cb.onUseDefault ? () => { d?.close(); cb.onUseDefault?.(); } : null,
    });
    const accountFoot = h("div");
    let accountKey = "";
    const refreshAccount = () => {
      const context = accountContext(here);
      if (!context) {
        if (accountKey) accountFoot.replaceChildren();
        accountFoot.classList.remove("mp-foot");
        accountKey = "";
        return;
      }
      const { choice } = context;
      const key = JSON.stringify([choice, accounts.map((r) => {
        const pay = r.priority?.payment;
        return [r.upstream, r.label, r.priority?.policy, accountState(r), whoOf(r), pay?.billing, pay?.busy, pay?.until, pay?.reason,
          r.account?.windows?.map((w) => [w.id, w.state, w.usedPercent])];
      })]);
      if (key === accountKey) return;
      accountKey = key;
      const own = { upstream: choice.upstream || "", model: null };
      const left = (/** @type {{ upstream: string }} */ row) => leftWords(accounts.find((r) => r.upstream === row.upstream), Date.now());
      const alone = rowNames({ accounts, models, families, rows: [own] });
      const words = h("span", { class: "mp-foot-note" }, ...(choice.onOrder ? ["Reading where it runs…"]
        : ["Stays on ", h("b", {}, alone.full(own)), left(own) ? ` · ${left(own)}` : ""]));
      const preview = choice.onOrder ? whereNext(accounts, choice) : undefined;
      accountFoot.classList.add("mp-foot");
      const focused = accountFoot.contains(document.activeElement);
      const show = (/** @type {boolean} */ pin) => {
        d?.close();
        chip.focus();
        context.show(pin, preview);
      };
      const button = h("button", { class: "mp-account", type: "button", "data-writes": "", "aria-haspopup": "dialog", onclick: () => show(true) },
        h("span", { class: "mp-account-name" }, choice.onOrder ? "Fallback order" : `Only ${alone.short(own)}`), h("span", { class: "mp-account-caret", "aria-hidden": "true", html: ICONS.chevronDown }));
      accountFoot.replaceChildren(h("span", {}, "Fallback"), button, words, h("button", { class: "mp-edit-order", type: "button",
        "data-writes": "", onclick: () => show(false) }, "Edit…"));
      if (focused) button.focus();
      void preview?.then(async (where) => {
        const order = where?.now ? [] : (await api("/fallback-order")).rows || [];
        if (!words.isConnected || key !== accountKey) return;
        words.replaceChildren(...whereWords(where, left, order));
        d?.place?.();
      }).catch((e) => { words.replaceChildren(e instanceof Error ? e.message : String(e)); });
    };
    /** "Now **Work** · 38% left of 5-hour · next **Personal**"; by the order's rows where a chat has not run on it yet. @param {Awaited<ReturnType<typeof whereNext>>} where @param {(row: { upstream: string }) => string} left @param {any[]} order */
    const whereWords = (where, left, order) => {
      const names = rowNames({ accounts, models, families, rows: where?.now ? where.view?.rows || [where.now, where.to].filter(Boolean) : order });
      const b = (/** @type {any} */ row) => h("b", {}, names.short(row));
      if (!where?.now) {
        const next = order.find((r) => r.model && !r.reason);
        return next ? ["Out of room, next ", b(next)] : [order.length ? "Nothing in the order can run now" : "The order is empty: add a fallback."];
      }
      if (where.stays) return ["Now ", b(where.now), left(where.now) ? ` · ${left(where.now)}` : "", ...(where.to ? [" · next ", b(where.to)] : [" · nothing after it"])];
      return where.to ? [b(where.now), " is out of room · next turn on ", b(where.to)] : ["Nothing in the order has room"];
    };
    refreshAccount();
    const box = h("div", { class: "mp" },
      h("div", { class: "mp-search" }, h("span", { class: "mp-search-ic", html: ICONS.search }), search),
      orchBanner,
      h("div", { class: "mp-body" }, h("div", { class: "mp-sources" }, nav, back), list),
      accountFoot);
    d = popover(chip, box, {
      side: "top", align: cb.align || "end", width: 580, label: "Choose a model",
      onClose: () => { refreshMenu = null; o.onClose?.(); },
    });
    if (!d.el.isConnected) return;
    let pending = false;
    refreshMenu = () => {
      if (pending) return;
      pending = true;
      queueMicrotask(() => {
        pending = false;
        if (!d?.el.isConnected) return;
        here = located();
        refreshAccount();
        draw(rows[hi]?.id);
      });
    };
    d.el.classList.add("aq-pop", "is-raised", "is-model-picker");
    settle();
    search.focus();
  };
  chip.onclick = (/** @type {Event} */ e) => { e.stopPropagation(); openMenu(); };
  paint();

  return {
    el: chip,
    name: () => current,
    /** @param {string} name */
    set(name) { current = name || ""; paint(); if (cb.accountChoice) refreshMenu?.(); },
    /** @param {any[]} list */
    setModels(list) { models = list || []; paint(); refreshMenu?.(); },
    /** @param {any[]} list */
    setFamilies(list) { families = Array.isArray(list) ? list : []; paint(); refreshMenu?.(); },
    /** Whose model the chip is showing (the session's words: "this session"…), for its title. */
    setNote(n) { note = n || null; paint(); },
    /** Fixed to the model it shows, the reason on its title (a fork runs on the main agent's) — or free again with null. */
    setLocked(reason) { locked = reason || null; paint(); },
    /** A turn runs in the chat: what it runs on and when a change picked here reaches it (the owner's of 12-05), on the
     *  chip's title and over the picker's foot as it opens; none with null. The chip itself names the setting. */
    setRunning(line) { running = line || null; paint(); },
    /** @param {AgentRow[]} rows */
    setAccounts(rows) { accounts = Array.isArray(rows) ? rows : []; paint(); refreshMenu?.(); refreshOrder?.(accounts); },
    /** The machines whose models this Filament keeps (`machinesOf`): a tab for each, before its listing has a model too (the next open draws them). @param {ReturnType<typeof machinesOf>} list */
    setMachines(list) { machines = Array.isArray(list) ? list : []; },
    /** Orchestrator presets (`meta: true` cards) shown under the Orchestrators tab when `includeOrchestrators` is true. @param {any[]} list */
    setOrchestrators(list, read = true) {
      orchestrators = Array.isArray(list) ? list.filter((c) => !!c?.meta) : [];
      orchRead = !!read;
      paint();
    },
    /** The worker cards (`meta` false) shown under the Custom tab when `includeOrchestrators` is true: each one the chat
     *  can run as its own agent. @param {any[]} list */
    setCustom(list) {
      custom = Array.isArray(list) ? list.filter((c) => c && !c.meta) : [];
      paint();
    },
    /** The tag of the card the chat runs as (`model.meta`: an orchestrator or a Custom agent), or null for a standard agent. @param {string | null} tag */
    setMeta(tag) { metaTag = tagOf(tag) || null; paint(); },
    /** The tag of the card the chat runs as, or null. */
    meta: () => metaTag,
    openAccounts(_agent, toast) {
      const context = accountContext();
      if (context) context.show();
      else refreshOrder = accountOrderDialog(accounts, { toast, onClose: () => { refreshOrder = undefined; } });
    },
    open: (query, o) => openMenu(query, o),
    matches,
    /** The located family of the model in force, or null. */
    family: () => located()?.family || null,
  };
}
