// @ts-check
// What a thread on another machine takes of its lead's agents (the owner's of 2027-01-01: every thread's agents are set
// as the chat at the head of its threads has them, and a machine without that model or provider "cannot inherit it's
// parent's agents"): the setup in force for a thread started from a chat — the lists of the chats above it, what each
// agent's own card runs on there, and the list for every other —, each row with its provider's name. The lead's machine
// sends it with the thread's start and again as it changes (`agentsSent`); the thread's machine keeps it on the chat
// (`leadAgents`), and reads it at each launch against what runs there then (`agentsHere`): a row counts only where that
// same model runs there at that same provider, never at another that serves it too. An agent left with none runs as
// that machine sets it, and its launch says so (`missedFor`).
import { CHAT_ROWS_MOST, byCardProblem, poolKept, poolProblem } from "../core/pool.js";
import { chatsAbove, listsOver } from "./lead-lists.js";

/** @typedef {{ model: string, provider?: string, effort?: string, codexSpeed?: string }} SentRow  `model` "" is the thread's own; `provider`: who serves it there, by the name another Filament knows it by */
/**
 * @typedef {object} SentAgents
 * @property {Record<string, SentRow[]>} byCard  the rows a chat above sets for one agent
 * @property {SentRow[] | null} pool  the list a chat above sets for all of them
 * @property {Record<string, { rows: SentRow[], own?: true }>} cards  each agent's own models on the lead's machine, none
 *   for one that names none; `own`: one someone made, whose models no list for all agents replaces
 * @property {SentRow[] | null} list  what that machine gives every agent nothing else names a model for
 */
/** @typedef {{ model: string, why: string }} Missed  a row that runs nowhere here, and why */
/** @typedef {{ byCard: Record<string, Missed[]>, pool: Missed[] | null, cards: Record<string, Missed[]>, list: Missed[] | null }} MissedAgents */
/** @typedef {Omit<SentAgents, "cards"> & { cards: Record<string, { rows: SentRow[], own?: true }>, missed: MissedAgents }} AgentsHere */

/** How many agents' own models are sent at most, and how long a provider's name is. */
const CARDS_MOST = 300;
const PROVIDER_MOST = 100;
const TAG = /^[a-z0-9][a-z0-9._:-]{0,128}$/;

/** @param {unknown} v @returns {v is Record<string, any>} */
const plain = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** A list's rows without their provider's name, as a list is kept. @param {unknown} rows */
const bare = (rows) => (Array.isArray(rows) ? rows.map((r) => (plain(r) ? (({ provider: _p, ...rest }) => rest)(r) : r)) : rows);

/**
 * Why `v` is no setup a lead's machine sends, in words; null where it is one.
 * @param {unknown} v @returns {string | null}
 */
export function agentsSentProblem(v) {
  if (!plain(v)) return "agents is what the lead's agents run on: { byCard, pool, cards, list }";
  const more = Object.keys(v).find((k) => !["byCard", "pool", "cards", "list"].includes(k));
  if (more) return `agents holds byCard, pool, cards and list alone; ${more} is more than that`;
  /** @param {unknown} rows @param {string} at */
  const listProblem = (rows, at) => {
    const p = poolProblem(bare(rows));
    if (p) return `agents.${at} ${p}`;
    const named = /** @type {any[]} */ (rows).every((r) => r.provider === undefined || (typeof r.provider === "string" && r.provider.length <= PROVIDER_MOST && !/[\r\n]/.test(r.provider)));
    return named ? null : `agents.${at}: a row's provider is its name, ${PROVIDER_MOST} characters at most`;
  };
  if (!plain(v.byCard) || !plain(v.cards)) return "agents.byCard and agents.cards are each a list by agent";
  const keys = byCardProblem(Object.fromEntries(Object.entries(v.byCard).map(([k, rows]) => [k, bare(rows)])));
  if (keys) return `agents.byCard ${keys}`;
  for (const [tag, rows] of Object.entries(v.byCard)) {
    const p = listProblem(rows, `byCard.${tag}`);
    if (p) return p;
  }
  for (const at of /** @type {const} */ (["pool", "list"])) {
    const p = v[at] == null ? null : listProblem(v[at], at);
    if (p) return p;
  }
  const cards = Object.entries(v.cards);
  if (cards.length > CARDS_MOST) return `agents.cards holds at most ${CARDS_MOST} agents`;
  for (const [tag, c] of cards) {
    if (!TAG.test(tag)) return `agents.cards: "${tag}" is no agent's tag`;
    if (!plain(c) || !Array.isArray(c.rows) || Object.keys(c).some((k) => k !== "rows" && k !== "own") || (c.own !== undefined && c.own !== true)) return `agents.cards.${tag} is { rows, own? }`;
    const p = c.rows.length ? listProblem(c.rows, `cards.${tag}`) : null;
    if (p) return p;
  }
  return null;
}

/** An agent's own card as rows: its models in order, each at its effort. @param {any} card */
const cardRows = (card) => {
  const models = Array.isArray(card.models) && card.models.length ? card.models : card.model ? [card.model] : [];
  return models.map((/** @type {string} */ model) => ({ model, ...(card.efforts?.[model] ? { effort: card.efforts[model] } : {}) }));
};
/** @param {Record<string, any>} map  in one order, so what is sent reads alike while nothing of it moved */
const sorted = (map) => Object.fromEntries(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1)));

/**
 * What the agents of a thread started from a chat run on, to send to its machine: the lists that chat and those above it
 * hold, and under them the setup the chat at their head was itself sent, else this machine's own cards and list.
 * @param {string} starter
 * @param {{ leadOf: (id: string) => string | null, ownOf: (id: string) => { pool?: unknown, byCard?: unknown } | null | undefined,
 *   sentTo: (id: string) => SentAgents | null, cards: () => readonly any[], list: () => unknown, provider: (model: string) => string | null }} o
 *   `sentTo`: what a chat was sent by its own lead on another machine, as it came; `list`: this machine's for every
 *   agent nothing else names one for; `provider`: who serves a model here, by the name another Filament knows it by
 * @returns {SentAgents}
 */
export function agentsSent(starter, { leadOf, ownOf, sentTo, cards, list, provider }) {
  const chats = [String(starter), ...chatsAbove(starter, leadOf)];
  const from = sentTo(chats[chats.length - 1]);
  const over = listsOver(chats, ownOf);
  /** @param {unknown} rows @returns {SentRow[]} */
  const told = (rows) =>
    poolKept(rows).map((r) => {
      const at = r.model ? provider(r.model) : null;
      return { ...r, ...(at ? { provider: at.slice(0, PROVIDER_MOST) } : {}) };
    });
  /** Rows a list keeps, or none where it holds none that read. @param {unknown} rows */
  const sendable = (rows) => (poolProblem(rows) ? null : told(rows));
  /** @type {Record<string, SentRow[]>} */
  const byCard = {};
  for (const [tag, l] of Object.entries(over.byCard)) {
    const rows = TAG.test(tag) && Object.keys(byCard).length < CHAT_ROWS_MOST ? sendable(l.rows) : null;
    if (rows) byCard[tag] = rows;
  }
  if (!over.pool) for (const [tag, rows] of Object.entries(from?.byCard ?? {})) if (!Object.hasOwn(byCard, tag) && Object.keys(byCard).length < CHAT_ROWS_MOST) byCard[tag] = rows;
  /** @type {SentAgents["cards"]} */
  const own = {};
  if (!from)
    for (const c of cards()) {
      if (c.meta || !TAG.test(String(c.tag)) || Object.keys(own).length >= CARDS_MOST) continue;
      const rows = sendable(cardRows(c)) ?? [];
      own[c.tag] = { rows, ...(rows.length && c.shipped !== true ? { own: /** @type {const} */ (true) } : {}) };
    }
  return {
    byCard: sorted(byCard),
    pool: over.pool ? sendable(over.pool.rows) : (from?.pool ?? null),
    cards: from ? from.cards : sorted(own),
    list: from ? from.list : sendable(list()),
  };
}

/**
 * A setup sent here, as this machine can run it now: each list's rows that run here, by the name each has here, and the
 * lists left with none (`missed`), which count for nothing.
 * @param {SentAgents} sent @param {(row: SentRow) => { model: string } | { why: string }} here  a row's model here, at the same provider
 * @returns {AgentsHere}
 */
export function agentsHere(sent, here) {
  /** @param {SentRow[]} rows @returns {{ rows: SentRow[], missed: Missed[] | null }} */
  const read = (rows) => {
    /** @type {SentRow[]} */
    const kept = [];
    /** @type {Missed[]} */
    const missed = [];
    for (const { provider: _p, ...r } of rows) {
      const at = r.model ? here({ ...r, ...(_p ? { provider: _p } : {}) }) : r;
      // Two accounts of one provider there may be one here: one row of it.
      if (!("model" in at)) missed.push({ model: r.model, why: at.why });
      else if (!kept.some((k) => k.model.toLowerCase() === at.model.toLowerCase())) kept.push({ ...r, model: at.model });
    }
    return { rows: kept, missed: !kept.length && missed.length ? missed : null };
  };
  /** @type {AgentsHere} */
  const out = { byCard: {}, pool: null, cards: {}, list: null, missed: { byCard: {}, pool: null, cards: {}, list: null } };
  for (const [tag, rows] of Object.entries(sent.byCard)) {
    const got = read(rows);
    if (got.missed) out.missed.byCard[tag] = got.missed;
    else out.byCard[tag] = got.rows;
  }
  for (const [tag, c] of Object.entries(sent.cards)) {
    const got = read(c.rows);
    if (got.missed) out.missed.cards[tag] = got.missed;
    else out.cards[tag] = { ...c, rows: got.rows };
  }
  for (const at of /** @type {const} */ (["pool", "list"])) {
    const got = sent[at] ? read(sent[at]) : null;
    if (got?.missed) out.missed[at] = got.missed;
    else out[at] = got?.rows ?? null;
  }
  return out;
}

/** Where a worker takes its model, from what the lead's machine sent down (core/worker-model.js). */
const ORDER = Object.freeze(["lead-card", "lead-pool", "meta-card", "meta-workers", "card", "list"]);
/**
 * The lead's rows for an agent that run nowhere here, where its model came from further down for it: what its launch and
 * its page say. Null where none of them was passed.
 * @param {MissedAgents | null | undefined} missed @param {string} tag
 * @param {{ from: string, own: boolean }} at  where its model came from (`WorkerFrom`), and whether its card is one someone made with models of its own
 * @returns {Missed[] | null}
 */
export function missedFor(missed, tag, { from, own }) {
  const at = ORDER.indexOf(from);
  if (!missed || at < 0) return null;
  return (at > 0 && missed.byCard[tag]) || (at > 1 && !own && missed.pool) || (at > 3 && missed.cards[tag]) || (from === "list" && missed.list) || null;
}
