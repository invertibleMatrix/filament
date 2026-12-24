// @ts-check
// Idle compaction (Settings › Experimental, the owner's of 12-19): a chat left idle is compacted once, five minutes
// before its hour-long cache ends, so the summary reads that cache at its low price and the next message writes a short
// conversation in place of all the chat held. One timer per chat, set anew as each turn ends, so an idle spell has one
// compaction at most. Whether there is anything to save, a turn running among it, is judged as the time comes (`weigh`,
// sessions/service.js). No timer outlives Filament: a restart lets go of the request a summary would fork, so a stop that
// can wait for them has the chats compacted ahead of their time (`now`).
import { SYSTEM_WAKE_CLOCK } from "../../adapters/tools/wake-clock.js";
import { AGENT_CACHE_MS } from "./cache-clock.js";

/** How long before the cache ends the compaction starts. */
export const IDLE_COMPACT_LEAD_MS = 5 * 60_000;
/** What the chat must hold, in tokens: under it a summary costs about what it saves. */
export const IDLE_COMPACT_MIN_TOKENS = 100_000;
/** With less than this left, the summary could find the cache gone. */
const LEFT_MIN_MS = 60_000;

/**
 * @template {{ leftMs: number }} T
 * @param {{ weigh: (chat: string) => T | null, compact: (chat: string, at: T) => Promise<unknown>,
 *   clock?: import("../../core/ports.js").WakeClock, log?: (level: string, msg: string) => void }} o
 *   `weigh`: what is left of the cache the chat would be compacted from, null where it is not to be compacted now
 */
export function createIdleCompactor({ weigh, compact, clock = SYSTEM_WAKE_CLOCK, log = () => {} }) {
  /** @type {Map<string, unknown>} */
  const timers = new Map();
  /** The chats being compacted. @type {Set<string>} */
  const making = new Set();
  /** @param {string} chat */
  const drop = (chat) => {
    if (!timers.has(chat)) return;
    clock.clearTimeout(timers.get(chat));
    timers.delete(chat);
  };
  /** @param {string} chat @param {number} leftMs */
  const arm = (chat, leftMs) => {
    drop(chat);
    timers.set(chat, clock.setTimeout(() => void fire(chat), Math.max(0, leftMs - IDLE_COMPACT_LEAD_MS)));
  };
  /** @param {string} chat */
  const fire = async (chat) => {
    timers.delete(chat);
    try {
      const at = weigh(chat);
      if (!at || at.leftMs < LEFT_MIN_MS) return;
      // Something read the cache since, or it lives longer than an hour.
      if (at.leftMs > IDLE_COMPACT_LEAD_MS + LEFT_MIN_MS) return arm(chat, at.leftMs);
      await make(chat, at);
    } catch (/** @type {any} */ e) {
      wroteNothing(chat, e);
    }
  };
  /** @param {string} chat @param {any} e */
  const wroteNothing = (chat, e) => log("warn", `sessions: ${chat}: idle compaction wrote nothing (${e?.message || e})`);
  /** @param {string} chat @param {T} at */
  const make = async (chat, at) => {
    log("info", `sessions: ${chat} is idle and its cache ends in ${Math.round(at.leftMs / 60_000)} min: compacted now, from that cache`);
    making.add(chat);
    try {
      await compact(chat, at);
    } finally {
      making.delete(chat);
    }
  };
  return {
    /** A turn of the chat's ended. @param {string} chat @param {number} [leftMs]  what is left of a cache it is known to have */
    ended: (chat, leftMs = 0) => arm(chat, leftMs > IDLE_COMPACT_LEAD_MS ? leftMs : AGENT_CACHE_MS),
    /** Filament is asked to stop: every resting chat worth it is compacted now. @returns {number} how many are being compacted, one begun before among them */
    now() {
      for (const chat of [...timers.keys()])
        try {
          const at = weigh(chat);
          if (!at || at.leftMs < LEFT_MIN_MS) continue;
          drop(chat);
          make(chat, at).catch((e) => wroteNothing(chat, e));
        } catch (/** @type {any} */ e) {
          drop(chat);
          wroteNothing(chat, e);
        }
      return making.size;
    },
    pending: () => timers.size,
    dispose() {
      for (const chat of [...timers.keys()]) drop(chat);
    },
  };
}
