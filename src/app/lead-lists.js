// @ts-check
// What a thread's agents run on until it says otherwise (the owner's of 12-27: "those child thread should inherit the
// model list from of root parent until changed per thread"): the lists the chats above it hold in their own Agents in
// this chat — the rows for an agent (`subagents.byCard`) and the list for all of them (`subagents.pool`) —, read as they
// stand at each launch, up the threads' links to the chat at their head. The thread's settings hold none of it: a list
// changed above is its agents' at their next start, and nothing of the thread's own document moves. Above a chat another
// machine's chat leads stands what that machine sent of its agents (app/lead-agents.js).

/** @typedef {{ rows: unknown[], chat: string }} LeadList  rows as a chat's setting holds them, and the chat that set them */
/**
 * @typedef {{ byCard: Record<string, LeadList>, pool: LeadList | null, sent?: { cards: import("./lead-agents.js").AgentsHere["cards"],
 *   list: import("./lead-agents.js").SentRow[] | null, missed: import("./lead-agents.js").MissedAgents, chat: string } }} LeadLists
 *   `sent`: what stands under them where a chat on another machine leads them: each agent's own models there and the list
 *   for every other, as this machine can run them, with the lists it can run none of; `chat`, that chat's id there
 */

/** The chats above a thread, its lead first, up to the one at their head; none for a chat that is no thread. @param {string} chainId @param {(id: string) => string | null} leadOf */
export function chatsAbove(chainId, leadOf) {
  const seen = new Set([String(chainId || "")]);
  for (let at = leadOf(String(chainId || "")); at && !seen.has(at); at = leadOf(at)) seen.add(at);
  return [...seen].slice(1);
}

/** @param {unknown} v @returns {v is unknown[]} */
const rowed = (v) => Array.isArray(v) && v.length > 0;

/**
 * The lists some chats hold, the nearest first: for each agent, and for all of them, which stands over everything further
 * up. @param {readonly string[]} chats @param {(id: string) => { pool?: unknown, byCard?: unknown } | null | undefined} ownOf
 * @returns {{ byCard: Record<string, LeadList>, pool: LeadList | null }}
 */
export function listsOver(chats, ownOf) {
  /** @type {{ byCard: Record<string, LeadList>, pool: LeadList | null }} */
  const out = { byCard: {}, pool: null };
  for (const at of chats) {
    const own = ownOf(at);
    const cards = own?.byCard;
    if (cards && typeof cards === "object" && !Array.isArray(cards)) for (const [tag, rows] of Object.entries(cards)) if (rowed(rows) && !Object.hasOwn(out.byCard, tag)) out.byCard[tag] = { rows, chat: at };
    if (rowed(own?.pool)) {
      out.pool = { rows: own.pool, chat: at };
      break;
    }
  }
  return out;
}

/**
 * The lists a chat takes from those above it, the nearest first; null for a chat that is no thread, or where none above
 * holds one. A list for all the agents, the thread's own too, stands over everything further up, as it does over what is
 * below it in its own chat (core/worker-model.js). Where the chat at their head is led from another machine, what that
 * machine sent of its agents comes after its own.
 * @param {string} chainId
 * @param {{ leadOf: (id: string) => string | null, ownOf: (id: string) => { pool?: unknown, byCard?: unknown } | null | undefined,
 *   sentTo?: (id: string) => { agents: import("./lead-agents.js").AgentsHere, chat: string } | null }} o
 *   `leadOf`: the chat whose agent started one; `ownOf`: what a chat's own settings say of its agents; `sentTo`: what a
 *   chat was sent by its lead on another machine, as it runs here, and that lead's id there
 * @returns {LeadLists | null}
 */
export function leadLists(chainId, { leadOf, ownOf, sentTo }) {
  const above = chatsAbove(chainId, leadOf);
  const sent = sentTo?.(above.at(-1) ?? String(chainId)) ?? null;
  const ownAll = rowed(ownOf(String(chainId))?.pool);
  if (!sent && (!above.length || ownAll)) return null;
  /** @type {LeadLists} */
  const out = ownAll ? { byCard: {}, pool: null } : listsOver(above, ownOf);
  if (!sent) return out.pool || Object.keys(out.byCard).length ? out : null;
  const { agents, chat } = sent;
  /** Whether a list for all the agents, here, stands over the one sent. */
  const over = ownAll || !!out.pool;
  /** @type {import("./lead-agents.js").MissedAgents} */
  const missed = { byCard: {}, pool: over ? null : agents.missed.pool, cards: agents.missed.cards, list: over ? null : agents.missed.list };
  if (!over) {
    for (const [tag, rows] of Object.entries(agents.byCard)) if (!Object.hasOwn(out.byCard, tag)) out.byCard[tag] = { rows, chat };
    for (const [tag, rows] of Object.entries(agents.missed.byCard)) if (!Object.hasOwn(out.byCard, tag)) missed.byCard[tag] = rows;
    if (agents.pool) out.pool = { rows: agents.pool, chat };
  }
  return { ...out, sent: { cards: agents.cards, list: over || agents.pool ? null : agents.list, missed, chat } };
}
