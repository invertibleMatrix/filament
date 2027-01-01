// @ts-check
// Who runs on what (the owner's plan of 11-05: three places at most — a card in Library, this chat's Agents tab, a
// launch's pick): each agent, with the models it runs on in this chat — this chat's own rows for it, else this chat's
// all-workers list, else, for a thread, those two of the chat above it (app/lead-lists.js), else the active orchestrator's rows for it or for its workers, else its card's in Library, else this
// chat's list (everyone else's). An agent of yours with models on its card takes none of the lists for all workers: its
// card's, or the rows set for it. Each is a list's chip (pool.js), each row at its effort, whose editor sets this chat's
// own rows (`subagents.byCard`); its Use the default drops them, and what comes after holds again. Under one row:
// unfolded in the Agents tab's gear, above the chat's list (views/side.js), and folded on the Start board. Each line
// says what the server runs (app/agent/subagents.js `workerListFor`). A coding agent's chat reads them alike: its
// nameless row is the agent's own model (the owner's of 11-06).
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { prettyModel } from "../lib/families.js";
import { orderOf, poolRows } from "../lib/pool.js";
import { createPoolChip } from "./pool.js";
import { group, row } from "./kit.js";

/** @typedef {{ model: string, effort?: string, codexSpeed?: string }} Row */
/** @typedef {{ model: string, why: string }} Missed */
/** @typedef {{ tag: string, name: string, model?: string | null, models?: readonly string[], efforts?: Record<string, string>, always?: boolean, shipped?: boolean, from?: string | null, partOf?: string | null, meta?: boolean }} RunsOnCard */
/** @typedef {{ tag: string, name: string, workers?: { models?: readonly string[], efforts?: Record<string, string>, byCard?: Record<string, readonly Row[]> } | null }} RunsOnMeta */
/**
 * @typedef {object} RunsOnIO
 * @property {() => readonly RunsOnCard[]} cards  the agents a chat may name: Builder and Reviewer `always`
 * @property {() => RunsOnMeta | null} [meta]  the active orchestrator for this chat, if any: its worker overrides and
 *   default worker models sit below this chat's own overrides and above each worker card's Library defaults
 * @property {() => unknown} byCard  this chat's own rows, by card (`subagents.byCard`)
 * @property {(next: Record<string, Row[]> | null) => void} setByCard  the whole map; null where none is left
 * @property {() => unknown} everyone  this chat's list (`subagents.pool`): what an agent with none runs on
 * @property {() => { names?: Record<string, string>, byCard?: Record<string, { rows: unknown, chat: string }>, pool?: { rows: unknown, chat: string } | null,
 *     sent?: { cards: Record<string, { rows: unknown, own?: boolean }>, list: unknown, missed: { byCard: Record<string, Missed[]>, pool: Missed[] | null, cards: Record<string, Missed[]>, list: Missed[] | null }, chat: string, machine?: string } } | null} [lead]
 *   a thread's: what its agents take from the chats above it, and those chats' names; `sent`, under them, where a chat on
 *   another machine leads them: its agents' own models there and the list for every other, as this machine runs them,
 *   with the rows it runs nowhere (app/lead-agents.js)
 * @property {() => string} main  the main agent's model
 * @property {() => any[]} models @property {() => any[]} [families] @property {() => any[]} [accounts]
 * @property {import("./pool.js").PoolChipIO["facts"]} [facts]
 * @property {() => { level: string, desc: string }} [inherit]
 * @property {() => boolean} [ownList]  whether this chat holds a list of its own (`sources["subagents.pool"] === "session"`):
 *   when true, `subagents.pool` acts as this chat's all-workers override ahead of orchestrator and Library defaults
 */

/**
 * One line of Who runs on what: an agent's. `rows`: the list in force; `whose`: where it comes from — this chat's own
 * rows, this chat's all-workers list, the active orchestrator's per-card or default worker list, Library's, this
 * chat's inherited list, the main agent's model.
 * @typedef {"chat" | "chatPool" | "leadCard" | "leadPool" | "metaCard" | "metaWorkers" | "leadLibrary" | "library" | "leadList" | "everyone" | "main"} Whose
 * @typedef {{ id: string, key: string, name: string, rows: Row[], whose: Whose, metaName?: string, leadName?: string, missed?: Missed[] }} RunsOnLine
 *   `missed`: its lead's rows for it that run nowhere on this machine, which it was passed for
 */

/** Where a line's list comes from, in the chip's tag and the editor's note. */
export const WHOSE = Object.freeze({
  chat: { tag: "This chat", note: "this chat's own" },
  chatPool: { tag: "All workers (this chat)", note: "this chat's all-workers override, for agents with no model of their own" },
  leadCard: { tag: "From its lead", note: "as the lead chat sets it for this agent" },
  leadPool: { tag: "From its lead", note: "the lead chat's list for all workers" },
  metaCard: { tag: "Orchestrator", note: "as the active orchestrator sets it for this agent" },
  metaWorkers: { tag: "Orchestrator", note: "the active orchestrator's default for workers" },
  leadLibrary: { tag: "From its lead", note: "as the lead chat's machine sets it" },
  library: { tag: "Library", note: "as in Library" },
  leadList: { tag: "From its lead", note: "the lead chat's list for everyone else" },
  everyone: { tag: "Everyone else", note: "this chat's list, as everyone else" },
  main: { tag: "Main agent", note: "the main agent's model" },
});

/** The editor's foot here: how an agent takes a model, and what comes first. */
export const RUNS_FOOT =
  "An agent takes the first model with room, from the top: one at its limit, one that cannot run now or one that fails passes it to the next. This chat's rows here come before Library's. A model's limit across your chats is set on its row under its provider in Settings; with none set, it has none.";

/** A plain object's own entries, or none. @param {unknown} v @returns {Record<string, any>} */
const mapOf = (v) => (v && typeof v === "object" && !Array.isArray(v) ? /** @type {Record<string, any>} */ (v) : {});
/** Rows a setting holds, or null where it holds none. @param {unknown} v @returns {Row[] | null} */
const rowsIn = (v) => (Array.isArray(v) && v.length ? orderOf(poolRows(v)) : null);
/** A Library list's rows: its models in order, each at its effort. @param {readonly string[] | undefined} models @param {Record<string, string> | undefined} efforts */
const libraryRows = (models, efforts = {}) => (models || []).filter(Boolean).map((m) => ({ model: m, ...(efforts[m] ? { effort: efforts[m] } : {}) }));

/** Where a list comes from below this chat's own, in order. */
const BELOW = ["leadCard", "leadPool", "metaCard", "metaWorkers", "leadLibrary", "library", "leadList", "everyone", "main"];
/**
 * The lead's rows for an agent that run nowhere here, where its list came from further down for it: as the server reads
 * them (app/lead-agents.js `missedFor`).
 * @param {{ byCard: Record<string, Missed[]>, pool: Missed[] | null, cards: Record<string, Missed[]>, list: Missed[] | null } | undefined} missed
 * @param {string} tag @param {Whose} whose @param {boolean} own @returns {Missed[] | null}
 */
function missedOf(missed, tag, whose, own) {
  const at = BELOW.indexOf(whose);
  if (!missed || at < 0) return null;
  return (at > 0 && missed.byCard[tag]) || (at > 1 && !own && missed.pool) || (at > 3 && missed.cards[tag]) || (at > 5 && missed.list) || null;
}

/**
 * Every line, in order: the agents. DOM-free.
 * @param {RunsOnIO} io @returns {RunsOnLine[]}
 */
export function runsOnLines(io) {
  const byCard = mapOf(io.byCard());
  const list = orderOf(poolRows(io.everyone()));
  const chatPoolOwn = io.ownList ? io.ownList() : false;
  // Bare as the server reads it (subagents.js `isBarePool`): the main agent's model alone at no effort of its own. A row
  // that names an effort or speed is the chat's own list, which comes before the orchestrator's and the cards' own.
  const everyone = poolRows(io.everyone());
  const barePool = everyone.length === 1 && !everyone[0].model && !everyone[0].effort && !everyone[0].codexSpeed;
  const cards = io.cards().filter((c) => !c.meta);
  const meta = io.meta?.() || null;
  // As the server reads it: a list of the thread's own for all its workers stands over all that is above.
  const lead = chatPoolOwn ? null : io.lead?.() || null;
  const leadPoolRows = rowsIn(lead?.pool?.rows);
  const bareLead = leadPoolRows?.length === 1 && !leadPoolRows[0].model && !leadPoolRows[0].effort && !leadPoolRows[0].codexSpeed;
  const metaWorkersRows = meta?.workers?.models?.length ? libraryRows(meta.workers.models, meta.workers.efforts) : null;
  /** A Library card's rows, its models in order. @param {ReturnType<RunsOnIO["cards"]>[number] | undefined} c */
  const cardRows = (c) => (c ? libraryRows(c.models?.length ? c.models : c.model ? [c.model] : [], c.efforts) : []);
  /**
   * The first list that holds a row, with whose it is; none, the main agent's model.
   * @param {...[RunsOnLine["whose"], Row[] | null]} lists @returns {{ rows: Row[], whose: RunsOnLine["whose"] }}
   */
  const first = (...lists) => {
    for (const [whose, rows] of lists) if (rows?.length) return { rows, whose };
    return { rows: [{ model: "" }], whose: "main" };
  };
  /** @type {RunsOnLine[]} */
  const out = [];
  for (const c of cards) {
    const metaCardRows = meta?.workers?.byCard?.[c.tag] ? rowsIn(meta.workers.byCard[c.tag]) : null;
    // Its card's models on the machine its lead runs on stand in place of this one's, where they run here.
    const sentCard = lead?.sent?.cards?.[c.tag] || null;
    const cardOwnRows = sentCard ? rowsIn(sentCard.rows) || [] : cardRows(c);
    const hasLower = !!(metaCardRows?.length || metaWorkersRows?.length || cardOwnRows.length);
    // Match server precedence (app/agent/subagents.js `workerListFor`): session-layer `subagents.pool` overrides
    // orchestrator and Library defaults for all workers without a per-card override, but for an agent someone made with
    // models of its own, which is that agent on those.
    const own = (sentCard ? sentCard.own === true : !c.shipped && !c.always) && cardOwnRows.length > 0;
    const chatPoolRows = !own && chatPoolOwn && (!barePool || hasLower) ? list : null;
    const picked = first(
      ["chat", rowsIn(byCard[c.tag])],
      ["chatPool", chatPoolRows],
      ["leadCard", rowsIn(lead?.byCard?.[c.tag]?.rows)],
      ["leadPool", !own && (!bareLead || hasLower) ? leadPoolRows : null],
      ["metaCard", metaCardRows],
      ["metaWorkers", own ? null : metaWorkersRows],
      [sentCard ? "leadLibrary" : "library", cardOwnRows],
      ["leadList", chatPoolOwn ? null : rowsIn(lead?.sent?.list)],
      ["everyone", list],
    );
    const from = picked.whose === "leadCard" ? lead?.byCard?.[c.tag]?.chat : picked.whose === "leadPool" ? lead?.pool?.chat : picked.whose === "leadLibrary" || picked.whose === "leadList" ? lead?.sent?.chat : null;
    const passed = missedOf(lead?.sent?.missed, c.tag, picked.whose, own);
    out.push({
      id: `card:${c.tag}`,
      key: c.tag,
      name: c.name,
      ...picked,
      ...(meta && (picked.whose === "metaCard" || picked.whose === "metaWorkers") ? { metaName: meta.name } : {}),
      ...(from && lead?.names?.[from] ? { leadName: lead.names[from] } : {}),
      ...(passed ? { missed: passed } : {}),
    });
  }
  return out;
}

/**
 * This chat's rows for one line set, or dropped (`rows` null): the whole map as it is written — null where none is left.
 * @param {RunsOnIO} io @param {RunsOnLine} line @param {Row[] | null} rows
 * @returns {Record<string, Row[]> | null}
 */
export function runsOnWrite(io, line, rows) {
  const next = /** @type {Record<string, Row[]>} */ ({ ...mapOf(io.byCard()) });
  if (rows) next[line.key] = orderOf(poolRows(rows));
  else delete next[line.key];
  return Object.keys(next).length ? next : null;
}

/**
 * This chat's rows written and not answered yet, by a key of its owner's — its chat's and its setting's (the review of
 * 11-05): a read takes the newest, so a second edit before the first's answer builds on it, not on what the server
 * said last. A write's value goes once its answer is in, unless a newer one took its place.
 * @returns {{ read: (key: string, stored: unknown) => unknown, write: (key: string, next: unknown, go: () => Promise<unknown>) => Promise<void> }}
 */
export function rowsAhead() {
  /** @type {Map<string, { next: unknown }>} */
  const ahead = new Map();
  return {
    read: (key, stored) => (ahead.has(key) ? ahead.get(key)?.next : stored),
    async write(key, next, go) {
      const mine = { next };
      ahead.set(key, mine);
      try {
        await go();
      } finally {
        if (ahead.get(key) === mine) ahead.delete(key);
      }
    },
  };
}

/** What a line says where its lead's models for it run nowhere here. @param {RunsOnLine} line */
export const missedWords = (line) => `${WHOSE[line.whose].tag}: its lead's ${(line.missed || []).map((m) => prettyModel(m.model)).join(", ")} can't run on this machine`;

/** The folded row's line: how many are set here. @param {RunsOnLine[]} lines @param {string} [metaName] */
export const runsOnSub = (lines, metaName = "") => {
  const n = lines.filter((l) => l.whose === "chat").length;
  if (n) return `${n} set in this chat`;
  if (lines.some((l) => l.whose === "chatPool")) return "All workers overridden in this chat";
  const above = lines.find((l) => l.whose === "leadCard" || l.whose === "leadPool" || l.whose === "leadLibrary" || l.whose === "leadList");
  if (above) return `As ${above.leadName || "its lead"} sets them`;
  if (metaName) return `As ${metaName} and Library set them`;
  return "As in Library, else this chat's list";
};

/**
 * @param {RunsOnIO} io
 * @param {{ h?: typeof h, poolChip?: typeof createPoolChip, open?: boolean }} [o]  the test's stand-ins; `open`: unfolded
 *   to start with (the Agents tab's gear sheet, which is for it)
 * @returns {{ el: HTMLElement, paint: () => void, unfold: () => void }}  `paint` is its owner's to call, the first time
 *   too; `unfold`: open it, as its head's press does (the model picker's Workers… on a new chat)
 */
export function createRunsOn(io, o = {}) {
  const mk = o.h || h;
  const poolChip = o.poolChip || createPoolChip;
  let open = !!o.open;
  let key = "";
  const sub = mk("span", { class: "runs-on-sub" });
  const chev = mk("span", { class: "runs-on-chev", "aria-hidden": "true", html: ICONS.chevronRight });
  const head = row(mk, { label: "Who runs on what", sub, value: chev, cls: "runs-on-head", chevron: false, onClick: () => { open = !open; key = ""; paint(); } });
  head.setAttribute("aria-expanded", "false");
  const list = mk("div", { class: "runs-on-list hidden" });
  const el = mk("div", { class: "runs-on", role: "group", "aria-label": "Who runs on what" }, group(mk, head), list);

  /** @param {RunsOnLine} line */
  const whoseTag = (line) => (line.leadName ? `From ${line.leadName}` : line.metaName && (line.whose === "metaCard" || line.whose === "metaWorkers") ? line.metaName : WHOSE[line.whose].tag);
  /** @param {RunsOnLine} line */
  const whoseNote = (line) =>
    line.leadName ? `as ${line.leadName} sets it${line.whose === "leadPool" ? " for all workers" : line.whose === "leadList" ? " for everyone else" : " for this agent"}`
      : line.metaName && line.whose === "metaCard" ? `as ${line.metaName} sets it for this agent`
      : line.metaName && line.whose === "metaWorkers" ? `${line.metaName}'s default for workers`
      : WHOSE[line.whose].note;

  /** @param {RunsOnLine} line */
  const chipOf = (line) => {
    const note = whoseNote(line);
    /** @param {Row[] | null} rows */
    const write = (rows) => io.setByCard(runsOnWrite(io, line, rows));
    const meta = io.meta?.() || null;
    const chip = poolChip({
      rows: () => line.rows,
      foot: RUNS_FOOT,
      from: () => ({ note, title: `${line.name}: ${note}. A change here is this chat's own.` }),
      main: io.main,
      models: io.models,
      ...(io.families ? { families: io.families } : {}),
      ...(io.accounts ? { accounts: io.accounts } : {}),
      ...(io.facts ? { facts: io.facts } : {}),
      ...(io.inherit ? { inherit: io.inherit } : {}),
      label: `What ${line.name} runs on in this chat`,
      defaultWords: meta
        ? `Drop this chat's rows for it: this chat's all-workers override, ${meta.name}'s settings, or Library's hold again`
        : "Drop this chat's rows for it: Library's hold again, else this chat's list",
      onChange: (rows) => write(rows),
      // Nothing of this chat's to drop: nothing is written.
      onUseDefault: () => { if (line.whose === "chat") write(null); },
    });
    chip.paint();
    return chip.el;
  };

  const paint = () => {
    const lines = runsOnLines(io);
    const meta = io.meta?.() || null;
    sub.replaceChildren(runsOnSub(lines, meta?.name || ""));
    head.setAttribute("aria-expanded", String(open));
    chev.classList.toggle("is-open", open);
    list.classList.toggle("hidden", !open);
    const next = open ? JSON.stringify([lines, io.main(), meta?.tag || "", meta?.name || ""]) : "";
    if (next === key) return;
    key = next;
    // Whose list it is under its name (the look of 11-05: on the chip it left the list "Yo…").
    list.replaceChildren(...(open && lines.length ? [group(mk, ...lines.map((l) => row(mk, { label: l.name, sub: l.missed ? missedWords(l) : whoseTag(l), trailing: chipOf(l), cls: "runs-on-row is-card" })))] : []));
  };
  const unfold = () => {
    if (open) return;
    open = true;
    key = "";
    paint();
  };
  return { el, paint, unfold };
}
