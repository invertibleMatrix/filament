// @ts-check
// What a thread's agents run on until it says otherwise (the owner's of 12-27: "those child thread should inherit the
// model list from of root parent until changed per thread"): the lists the chats above it hold in their own Agents in
// this chat — the rows for an agent (`subagents.byCard`) and the list for all of them (`subagents.pool`) —, read as they
// stand at each launch, up the threads' links to the chat at their head. The thread's settings hold none of it: a list
// changed above is its agents' at their next start, and nothing of the thread's own document moves.

/** @typedef {{ rows: unknown[], chat: string }} LeadList  rows as a chat's setting holds them, and the chat that set them */
/** @typedef {{ byCard: Record<string, LeadList>, pool: LeadList | null }} LeadLists */

/** The chats above a thread, its lead first, up to the one at their head; none for a chat that is no thread. @param {string} chainId @param {(id: string) => string | null} leadOf */
export function chatsAbove(chainId, leadOf) {
  const seen = new Set([String(chainId || "")]);
  for (let at = leadOf(String(chainId || "")); at && !seen.has(at); at = leadOf(at)) seen.add(at);
  return [...seen].slice(1);
}

/** @param {unknown} v @returns {v is unknown[]} */
const rowed = (v) => Array.isArray(v) && v.length > 0;

/**
 * The lists a chat takes from those above it, the nearest first; null for a chat that is no thread, or where none above
 * holds one. A list for all the agents, the thread's own too, stands over everything further up, as it does over what is
 * below it in its own chat (core/worker-model.js).
 * @param {string} chainId
 * @param {{ leadOf: (id: string) => string | null, ownOf: (id: string) => { pool?: unknown, byCard?: unknown } | null | undefined }} o
 *   `leadOf`: the chat whose agent started one; `ownOf`: what a chat's own settings say of its agents
 * @returns {LeadLists | null}
 */
export function leadLists(chainId, { leadOf, ownOf }) {
  const above = chatsAbove(chainId, leadOf);
  if (!above.length || rowed(ownOf(String(chainId))?.pool)) return null;
  /** @type {LeadLists} */
  const out = { byCard: {}, pool: null };
  for (const at of above) {
    const own = ownOf(at);
    const cards = own?.byCard;
    if (cards && typeof cards === "object" && !Array.isArray(cards)) for (const [tag, rows] of Object.entries(cards)) if (rowed(rows) && !Object.hasOwn(out.byCard, tag)) out.byCard[tag] = { rows, chat: at };
    if (rowed(own?.pool)) {
      out.pool = { rows: own.pool, chat: at };
      break;
    }
  }
  return out.pool || Object.keys(out.byCard).length ? out : null;
}
