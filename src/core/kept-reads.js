// @ts-check
// Reads answered at once from the last one (the slowness of 11-02): a git mark's read is several processes, seconds
// each in a large repository, and the page waited on it with one of its six connections while its other reads queued.
// A read kept answers every ask at once; past `freshMs` an ask starts the read again behind it, one under way at a time,
// and an answer that differs from the one kept is told (`onMoved`) with every spelling it was asked by, so the page asks
// again and is answered at once. Only a key with nothing kept yet waits for its read; `fresh` reads anew and waits.
//
// The reads behind answers run a few at a time (12-30): each ask was answered at once, so an asker that went through its
// list a few at a time started every one's read together — 160 git processes a minute for the 78 worktrees of one left
// bar, each waiting on the others for up to 50 s. And one that takes over a second is made less often: it rests
// `REST_OF` times what it took, `REST_MOST_MS` at most, unless its asker is `prompt`.
import { AT_ONCE } from "./at-once.js";

/**
 * @typedef {{ has: boolean, value: any, sig: string, at: number, took: number, started: number, landed: number,
 *   p: Promise<any> | null, waits: boolean, asked: Set<string> }} Kept
 */

/** A read that took longer than this rests after it, in times what it took: a twentieth of the time at most goes to one key. */
export const RESTS_FROM_MS = 1_000;
export const REST_OF = 20;
/** The longest a read rests for what it took. */
export const REST_MOST_MS = 5 * 60_000;

/** The spellings one key keeps, for the page to know its own by. */
const ASKED_MOST = 8;

/**
 * @param {{ freshMs: number, most?: number, atOnce?: number, restsFrom?: number, onMoved?: (key: string, asked: string[]) => void }} o
 *   `atOnce`: the reads behind answers that run at once; `restsFrom`: a read that took longer rests, for tests
 */
export function keptReads({ freshMs, most = 200, atOnce = AT_ONCE, restsFrom = RESTS_FROM_MS, onMoved = () => {} }) {
  /** @type {Map<string, Kept>} */
  const reads = new Map();
  /**
   * A read of `key` begun now; its answer kept unless a read begun after it landed first, and told where it moved what
   * was kept.
   * @param {string} key @param {Kept} e @param {() => Promise<any>} read
   */
  const start = (key, e, read) => {
    const n = ++e.started;
    const began = Date.now();
    const p = new Promise((land) => land(read()))
      .then((value) => {
        if (n < e.landed) return e.value;
        const sig = JSON.stringify(value);
        const moved = e.has && sig !== e.sig;
        Object.assign(e, { has: true, value, sig, at: Date.now(), took: Date.now() - began, landed: n });
        if (moved && reads.get(key) === e) onMoved(key, [...e.asked]);
        return value;
      })
      .finally(() => {
        if (e.p === p) e.p = null;
      });
    e.p = p;
    return p;
  };
  /** The reads behind answers not begun yet, a prompt asker's first. @type {(() => Promise<any>)[]} */
  const waiting = [];
  let running = 0;
  const next = () => {
    while (running < atOnce && waiting.length) {
      running++;
      /** @type {() => Promise<any>} */ (waiting.shift())().catch(() => {}).finally(() => {
        running--;
        next();
      });
    }
  };
  /** `key`'s read made behind its answer, as its turn comes: none where one began meanwhile, or it is kept no more. @param {string} key @param {Kept} e @param {() => Promise<any>} read @param {boolean} prompt */
  const behind = (key, e, read, prompt) => {
    const from = e.started;
    const run = async () => {
      e.waits = false;
      if (e.started === from && reads.get(key) === e) await start(key, e, read);
    };
    e.waits = true;
    if (prompt) waiting.unshift(run);
    else waiting.push(run);
    next();
  };
  return {
    /**
     * `key`'s answer: the one kept, at once — read again behind it once `freshMs` old and rested —, else its read's.
     * @param {string} key @param {() => Promise<any>} read
     * @param {{ asked?: string, fresh?: boolean, prompt?: boolean }} [o]  `asked`: the spelling the page asked by;
     *   `prompt`: what the person has open, read again once `freshMs` old whatever it takes, before the others
     * @returns {Promise<any>}
     */
    get(key, read, { asked = "", fresh = false, prompt = false } = {}) {
      let e = reads.get(key);
      if (e) reads.delete(key);
      else e = { has: false, value: null, sig: "", at: 0, took: 0, started: 0, landed: 0, p: null, waits: false, asked: new Set() };
      reads.set(key, e);
      while (reads.size > most) reads.delete(/** @type {string} */ (reads.keys().next().value));
      if (asked && !e.asked.has(asked)) {
        e.asked.add(asked);
        if (e.asked.size > ASKED_MOST) e.asked.delete(/** @type {string} */ (e.asked.values().next().value));
      }
      if (fresh) return start(key, e, read);
      if (!e.has) return e.p || start(key, e, read);
      const rest = prompt || e.took <= restsFrom ? 0 : Math.min(REST_MOST_MS, e.took * REST_OF);
      if (!e.p && !e.waits && Date.now() - e.at >= Math.max(freshMs, rest)) behind(key, e, read, prompt);
      return Promise.resolve(e.value);
    },
    /** Every read forgotten: a worktree removed or put back, which each read of its repository may name. */
    forget() {
      reads.clear();
    },
    /** How many keys are kept. */
    size: () => reads.size,
  };
}
