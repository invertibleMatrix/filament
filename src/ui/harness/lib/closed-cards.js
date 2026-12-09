// @ts-check
// The agents' cards the person closed (HarnessV4_Tasks_Logs E37, the owner's 10-24: "i should be able to press a close
// button that will remove that from the transcript"), by chat: kept by this browser — how the person looks at a chat,
// not what happened in it (E37-D1) — so a closed card stays off the chat after a reload, and the chat menu brings a
// chat's back. Read once and kept in memory: a card asks at each paint, and a running agent's cards paint often. A closed
// card whose agent runs again stands while it runs, and is not counted hidden meanwhile. A card whose answer reached the
// main agent leaves the chat by itself, once (the owner's of 11-25: "it is just a clutter at that point"), and so do a
// finished agent's cards once its thread is opened (the owner's of 12-04): one the chat menu brought back stays.

/** The chats whose closed cards are kept, the last closed in last; and the cards a chat keeps. */
export const CLOSED_CHATS_MAX = 100;
export const CLOSED_PER_CHAT_MAX = 500;
const KEY = "closedCards";
/** The cards that left the chat by themselves, their answer the main agent's or their thread opened (`closeOnce`): by chat, as `KEY`. */
const ONCE_KEY = "closedCardsOnce";

/**
 * @param {{ get: (k: string) => string | null, set: (k: string, v: string) => void }} store
 */
export function createClosedCards(store) {
  /** @type {Map<string, Set<string>> | null} chat → its closed cards' keys (`agent:exchange`), oldest chat first */
  let byChat = null;
  /** @param {string} key */
  const readMap = (key) => {
    /** @type {Map<string, Set<string>>} */
    const out = new Map();
    try {
      const j = JSON.parse(store.get(key) || "{}");
      if (j && typeof j === "object" && !Array.isArray(j))
        for (const [chat, keys] of Object.entries(j)) if (Array.isArray(keys)) out.set(chat, new Set(keys.map(String)));
    } catch {}
    return out;
  };
  /** @param {Map<string, Set<string>>} all */
  const serializeMap = (all) => {
    /** @type {Record<string, string[]>} */
    const obj = {};
    for (const [chat, keys] of all) obj[chat] = [...keys];
    return JSON.stringify(obj);
  };
  const load = () => (byChat ||= readMap(KEY));
  const save = () => store.set(KEY, serializeMap(load()));
  /** @type {Map<string, Set<string>> | null} chat → the cards that left it by themselves, oldest chat first */
  let onceByChat = null;
  const loadOnce = () => (onceByChat ||= readMap(ONCE_KEY));
  /** A key put last in a chat's set of `all`, the chat moved to the end, both bounded. @param {Map<string, Set<string>>} all @param {string} chat @param {string} key */
  const putIn = (all, chat, key) => {
    const keys = all.get(chat) || new Set();
    keys.delete(key);
    keys.add(key);
    while (keys.size > CLOSED_PER_CHAT_MAX) {
      const oldest = keys.values().next().value;
      if (oldest === undefined) break;
      keys.delete(oldest);
    }
    // The chat moves to the end: the chats closed in longest ago go first.
    all.delete(chat);
    all.set(chat, keys);
    while (all.size > CLOSED_CHATS_MAX) {
      const oldest = all.keys().next().value;
      if (oldest === undefined) break;
      all.delete(oldest);
    }
  };
  /** @param {string} id @param {number} exchange */
  const keyOf = (id, exchange) => `${id}:${Number(exchange) || 0}`;
  /**
   * The closed cards that stand all the same — one whose agent runs again shows (agent-card.js `frame`) — each by the
   * row drawn of it, while that row is in the document: a card drawn again and the row it replaced never undo each other.
   * In memory alone: a card says it at each paint.
   * @type {Map<{ readonly isConnected: boolean }, { chat: string, key: string }>}
   */
  const standing = new Map();
  /**
   * The card leaves the chat by itself, as `close` takes it off, the first time it is asked: never again once the
   * chat menu brought it back. Whether it left now. @param {string | null | undefined} chat @param {string} id @param {number} exchange
   */
  const closeOnce = (chat, id, exchange) => {
    const k = keyOf(id, exchange);
    if (!chat || loadOnce().get(chat)?.has(k)) return false;
    putIn(loadOnce(), chat, k);
    store.set(ONCE_KEY, serializeMap(loadOnce()));
    putIn(load(), chat, k);
    save();
    return true;
  };
  return {
    /** Whether the person closed this card in this chat. @param {string | null | undefined} chat @param {string} id @param {number} exchange */
    has: (chat, id, exchange) => !!chat && (load().get(chat)?.has(keyOf(id, exchange)) ?? false),
    /**
     * How many of a chat's closed cards are off it: one that stands all the same is no hidden card (the Hunter's of
     * 11-01). @param {string | null | undefined} chat
     */
    count(chat) {
      if (!chat) return 0;
      const keys = load().get(chat);
      if (!keys?.size) return 0;
      /** @type {Set<string>} */
      const up = new Set();
      for (const [row, s] of standing) {
        if (!row.isConnected) standing.delete(row);
        else if (s.chat === chat) up.add(s.key);
      }
      if (!up.size) return keys.size;
      let n = 0;
      for (const k of keys) if (!up.has(k)) n++;
      return n;
    },
    /**
     * A closed card's row says whether it stands all the same, at each paint and once it has left the document.
     * @param {string | null | undefined} chat @param {{ readonly isConnected: boolean }} row @param {string} id
     * @param {number} exchange @param {boolean} on
     */
    standing(chat, row, id, exchange, on) {
      if (on && chat) standing.set(row, { chat, key: keyOf(id, exchange) });
      else standing.delete(row);
    },
    /** The card leaves the chat. @param {string | null | undefined} chat @param {string} id @param {number} exchange */
    close(chat, id, exchange) {
      if (!chat) return;
      putIn(load(), chat, keyOf(id, exchange));
      save();
    },
    closeOnce,
    /**
     * A finished agent's thread opened: its cards leave the chat by themselves, each once (`closeOnce`), none while it
     * runs. Only those the chat holds (`holds`, by exchange): the chat menu counts the cards that left. Whether any left now.
     * @param {string | null | undefined} chat @param {{ id: string, status: string, exchanges: readonly unknown[] }} row
     * @param {(exchange: number) => boolean} holds
     */
    closeThread(chat, row, holds) {
      if (row.status === "running") return false;
      let left = false;
      for (let i = 0; i < row.exchanges.length; i++) if (holds(i) && closeOnce(chat, row.id, i)) left = true;
      return left;
    },
    /**
     * One closed card comes back, as the chat menu brings them all: a turn's Made chip picked what its agent drew. It
     * never leaves by itself again (`closeOnce`). Whether it was closed.
     * @param {string | null | undefined} chat @param {string} id @param {number} exchange
     */
    reopenOne(chat, id, exchange) {
      const keys = chat ? load().get(chat) : null;
      if (!chat || !keys?.delete(keyOf(id, exchange))) return false;
      if (!keys.size) load().delete(chat);
      save();
      return true;
    },
    /** The chat's closed cards come back; how many did. @param {string | null | undefined} chat */
    reopen(chat) {
      if (!chat) return 0;
      const n = load().get(chat)?.size ?? 0;
      if (load().delete(chat)) save();
      return n;
    },
  };
}
