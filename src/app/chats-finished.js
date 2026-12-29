// @ts-check
// A chat's unread mark as its work ends (the phone's plan of 12-28): Filament marks it, so it is the same on every page,
// the desktop app and a phone, whichever of them is open, or none. A chat takes it as a turn of its own ends well or
// fails, the moment nothing goes on with it: its lock let go of, its work stretch over (sessions/stretch.js) — a page
// draws the end and the mark as one. A turn that begins right after, a queued message's, takes the mark back. Not where
// the person stopped it, nor where it asks something, which its question says; nor where some window has it in sight
// (services/session-writers.js) — unless nobody has touched that window since: then it is marked as the window says so.
// Nor where Filament's own stop cut it: the next start marks it, unless it goes on there.
//
// A mark set here goes as the chat comes into sight again, and a thread's as it works again. One put by hand stays
// (`display.unreadStays`) until the chat is opened, which clears any (the page's own write). A thread under its lead
// that ended well is seen by itself a quiet minute after (the owner's of 12-27): its lead's agent has its answer; one
// that failed is not.

/** A turn begun this soon after an end goes on with it: a queued message's, a move's to another engine. */
const FOLLOWS_MS = 5000;
/** How long a turn an earlier start left open waits to be taken up again. */
const LEFT_MS = 60_000;
/** How long a thread that ended well keeps its mark. */
const QUIET_MS = 60_000;
/** The most threads seen by themselves at once: each is a write. */
const AT_ONCE = 8;
/** The most ends kept that were in sight. */
const SEEN_MOST = 200;

/** The runs that are a chat's own turns, and the ways one ends that say it failed (services/runs.js). */
const TURNS = new Set(["agent-turn", "coding-agent"]);
const FAILED = new Set(["error", "failed", "aborted"]);

/** Whether a chat's turn, as the archive keeps it, ended well: one that failed on its first call says so by its want of a reply alone. @param {any} turn */
export const endedWell = (turn) => !!turn?.final_hash && !turn.meta?.failed;

/**
 * A chat as a mark is weighed: `unread`, its mark now, and `stays`, that the person put it there; `thread`: an agent started it, and `led`: a chat above it is not archived.
 * @typedef {{ unread: boolean, stays: boolean, thread: boolean, led: boolean }} Marked
 * @typedef {{ failed: boolean, at: number }} End  a turn's end no mark says yet
 */

/**
 * @param {{
 *   events: { subscribe: (topic: string, fn: (p: any) => void) => () => void },
 *   chat: (chain: string) => Marked | null, busy: (chain: string) => boolean, seenNow: (chain: string) => boolean,
 *   mark: (chain: string, display: { unread: boolean, unreadStays: boolean }) => void, quiet: () => string[], leaving?: () => boolean,
 *   log?: (level: string, line: string) => void, now?: () => number, leftMs?: number, quietMs?: number,
 * }} o  `chat`: null for one no list marks (gone, archived, another machine's); `busy`: a turn runs in it, or its question
 *   waits; `quiet`: the threads whose mark may go by itself, as an earlier start left them; `leaving`: Filament stops
 */
export function createFinishedMarks({ events, chat, busy, seenNow, mark, quiet, leaving = () => false, log = () => {}, now = Date.now, leftMs = LEFT_MS, quietMs = QUIET_MS }) {
  /** The turns' runs that go, begun since this start. @type {Set<string>} */
  const going = new Set();
  /** The chats whose work stretch goes on. @type {Set<string>} */
  const stretched = new Set();
  /** The ends to be marked once nothing goes on with them. @type {Map<string, End>} */
  const ended = new Map();
  /** Those in sight as they came, until the person is known to have been there since. @type {Map<string, End>} */
  const seen = new Map();
  /** The end each mark that stands since this start was set for here, as of when it was set. @type {Map<string, End>} */
  const markedAt = new Map();
  /** One wait a chat: a left open turn's, then a quiet thread's. @type {Map<string, ReturnType<typeof setTimeout>>} */
  const waits = new Map();

  /** @param {string} chain @param {(chain: string) => void} step */
  const logged = (chain, step) => {
    try {
      step(chain);
    } catch (/** @type {any} */ e) {
      log("warn", `chat ${chain}: its unread mark was not written as its work ended (${e?.message || e})`);
    }
  };
  /** @param {string} chain @param {number} ms @param {(chain: string) => void} then */
  const later = (chain, ms, then) => {
    clearTimeout(waits.get(chain));
    const timer = setTimeout(() => {
      waits.delete(chain);
      logged(chain, then);
    }, ms);
    timer.unref?.();
    waits.set(chain, timer);
  };
  /** @param {string} chain */
  const forget = (chain) => {
    clearTimeout(waits.get(chain));
    waits.delete(chain);
  };
  /** The ends the person was there after: seen. @param {string} chain @param {number} at  when they were last there */
  const wasThere = (chain, at) => {
    for (const kept of [ended, seen]) if ((kept.get(chain)?.at ?? Infinity) <= at) kept.delete(chain);
  };
  /** An end in sight as nobody was there: marked, unless some window shows it still. @param {string} chain @param {number} ms  for how long nobody was */
  const unseen = (chain, ms) => {
    const e = seen.get(chain);
    if (!e || e.at <= now() - ms || seenNow(chain)) return;
    seen.delete(chain);
    put(chain, e.failed);
  };
  /** An end that was in sight. @param {string} chain @param {End} e */
  const keepSeen = (chain, e) => {
    seen.delete(chain);
    seen.set(chain, e);
    if (seen.size > SEEN_MOST) seen.delete(/** @type {string} */ (seen.keys().next().value));
  };
  /** The chat's end marked. @param {string} chain @param {boolean} failed */
  const put = (chain, failed) => {
    const c = chat(chain);
    // The person's own stands on it already.
    if (!c || (c.unread && c.stays)) return;
    markedAt.set(chain, { failed, at: now() });
    mark(chain, { unread: true, unreadStays: false });
    if (c.thread && !failed) later(chain, quietMs, rest);
  };
  /** A thread's mark goes by itself. @param {string} chain */
  const rest = (chain) => {
    const c = chat(chain);
    if (c?.thread && c.led && c.unread && !c.stays && !stretched.has(chain) && !busy(chain)) clear(chain);
  };
  /** Its mark gone, unless the person put it there: whether it went. @param {string} chain */
  const clear = (chain) => {
    const c = chat(chain);
    const goes = !!c?.unread && !c.stays;
    markedAt.delete(chain);
    if (goes) mark(chain, { unread: false, unreadStays: false });
    return goes;
  };
  /** What a chat's end comes to: nothing yet while it goes on, whose end says so again. @param {string} chain */
  const weigh = (chain) => {
    const e = ended.get(chain);
    if (!e || stretched.has(chain) || busy(chain)) return;
    ended.delete(chain);
    if (seenNow(chain)) keepSeen(chain, e);
    else put(chain, e.failed);
  };

  /** @param {any} p  a run's move (services/runs.js `run-moved`) */
  const ranOn = (p) => {
    if (p?.type !== "run-moved" || !p.chain || !TURNS.has(p.kind)) return;
    const chain = String(p.chain);
    if (p.status === "running") {
      if (going.has(p.id)) return;
      going.add(p.id);
      ended.delete(chain);
      seen.delete(chain);
      forget(chain);
      if (now() - (markedAt.get(chain)?.at ?? -Infinity) < FOLLOWS_MS || chat(chain)?.thread) logged(chain, clear);
      return;
    }
    const here = going.delete(p.id);
    const failed = FAILED.has(p.status);
    if (p.status === "paused" || p.status === "stopped" || (failed && leaving())) return;
    ended.set(chain, { failed, at: now() });
    if (here) logged(chain, weigh);
    else later(chain, leftMs, weigh);
  };
  /** @param {any} p */
  const turned = (p) => {
    const chain = String(p?.chainId || "");
    if (!chain) return;
    if (p.type === "stretch" && Number(p.since) > 0) return void stretched.add(chain);
    if (p.type === "stretch") stretched.delete(chain);
    else if (p.type !== "turn" || p.holder) return;
    logged(chain, weigh);
  };
  /** A chat's mark cleared by whoever opened it is no more this one's. @param {any} p */
  const written = (p) => {
    const chain = String(p?.chainId || "");
    if (p?.type === "settings" && markedAt.has(chain) && !chat(chain)?.unread) clear(chain);
  };
  // A stretch is told on the compactions' topic, as every page's word of a chat's work is (server.js `publish`).
  const offs = [events.subscribe("runs", ranOn), events.subscribe("turns", turned), events.subscribe("compactions", turned), events.subscribe("settings", written)];
  // The threads an earlier start marked and did not live to see quiet.
  /** @param {string[]} chains */
  const settle = (chains) => {
    for (const chain of chains.slice(0, AT_ONCE)) rest(chain);
    if (chains.length > AT_ONCE) later("", quietMs, () => settle(chains.slice(AT_ONCE)));
  };
  later("", quietMs, () => settle(quiet()));

  return {
    /**
     * A window came to show the chat: its end's mark goes. The person was last at that window `ms` ago (its stream came
     * back with nobody there), or it does not say (Infinity): an end since is not known to be seen yet.
     * @param {string} chain @param {number} [ms]
     */
    cameToSight(chain, ms = 0) {
      const since = now() - ms;
      wasThere(chain, since);
      if (!ended.has(chain)) forget(chain);
      const mine = markedAt.get(chain);
      if (clear(chain) && mine && mine.at > since) keepSeen(chain, mine);
    },
    /** The window that showed it does no more, the person last there `ms` ago: an end since then was seen by nobody. @param {string} chain @param {number} ms */
    leftAlone(chain, ms) {
      wasThere(chain, now() - ms);
      unseen(chain, ms);
    },
    /** The window that showed it is gone with no word, last heard `ms` ago: whether the person was there before, it cannot say. */
    wentQuiet: unseen,
    /** The chats whose turn the last stop cut: each marked in a while, unless it goes on. @param {string[]} chains */
    cutOff(chains) {
      for (const chain of chains) {
        ended.set(chain, { failed: true, at: now() });
        later(chain, leftMs, weigh);
      }
    },
    stop() {
      for (const off of offs) off();
      for (const timer of waits.values()) clearTimeout(timer);
      waits.clear();
    },
  };
}
