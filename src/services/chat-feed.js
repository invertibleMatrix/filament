// @ts-check
// One feed of this machine's chats (the phone's plan of 12-28): the rows a left bar and an inbox are made of, kept here
// and told by their versions. A reader is given all of them once, then only those that moved since the version it last
// had, live on the socket it holds (http/admin/run-socket.js) or at its next ask (http/admin/feed.js); after a gap it
// asks from that version again. A version of another start of Filament's, or one older than the rows known to have gone,
// is answered whole, so no reader is ever left with a row that is not there.
//
// What the rows are is not known here: `hears` says which of them an event moves, `look` reads those anew
// (app/feed-reads.js). The first thing to move after a quiet while is looked at once, then at most every `gapMs`
// however much moves; while nobody listens nothing is read, what moved only noted for the next to ask.
import { randomBytes } from "node:crypto";

/** At most one look this often while things move. */
export const FEED_GAP_MS = 500;
/** How long a look that failed waits before the next. */
const AGAIN_MS = 10_000;
/** How often what is due by its age alone is looked for, while someone listens. */
const DUE_MS = 10_000;
/** The most that is noted to have moved while nobody listens: past it, everything has. */
const NOTED_MOST = 500;
/** The rows gone whose going is still told one by one: a reader from before the oldest of them is given everything. */
const GONE_MOST = 2000;

/** @typedef {{ id: string } & Record<string, any>} FeedRow */
/**
 * The feed as a reader is answered: the version it stands at, whether `rows` are all of them (`whole`: what the reader
 * kept is thrown away), the rows that moved, and the ids of those that went.
 * @typedef {{ version: string, whole: boolean, rows: FeedRow[], gone: string[] }} FeedAnswer
 */

/** The rows as last looked at, each with the version it last moved at. @param {string} boot  this start's own name */
export function rowsKept(boot) {
  let n = 0;
  /** The newest version a forgotten going was of: a reader from before it is answered whole. */
  let floor = 0;
  /** @type {Map<string, { row: FeedRow, json: string, kind: string, n: number }>} */
  const rows = new Map();
  /** Each row that went, by its id, and the version it went at: the oldest first. @type {Map<string, number>} */
  const gone = new Map();
  const version = () => `${boot}.${n}`;
  return {
    version,
    /**
     * Each kind's rows, all of that kind there are now: true where any came, moved or went.
     * @param {Record<string, readonly FeedRow[]>} said
     */
    put(said) {
      const next = n + 1;
      let moved = false;
      for (const [kind, list] of Object.entries(said)) {
        const here = new Set();
        for (const row of list) {
          here.add(row.id);
          const json = JSON.stringify(row);
          if (rows.get(row.id)?.json === json) continue;
          rows.set(row.id, { row, json, kind, n: next });
          gone.delete(row.id);
          moved = true;
        }
        for (const [id, r] of rows) {
          if (r.kind !== kind || here.has(id)) continue;
          rows.delete(id);
          gone.set(id, next);
          moved = true;
        }
      }
      if (moved) n = next;
      for (const [id, at] of gone) {
        if (gone.size <= GONE_MOST) break;
        gone.delete(id);
        floor = at;
      }
      return moved;
    },
    /** What a reader at `from` lacks. @param {unknown} from @returns {FeedAnswer} */
    since(from) {
      const m = /^([0-9a-z]+)\.(\d{1,15})$/.exec(String(from ?? ""));
      const at = m?.[1] === boot ? Number(m[2]) : -1;
      const whole = at < floor || at > n;
      return {
        version: version(),
        whole,
        rows: [...rows.values()].filter((r) => whole || r.n > at).map((r) => r.row),
        gone: whole ? [] : [...gone].filter(([, went]) => went > at).map(([id]) => id),
      };
    },
  };
}

/**
 * @param {{
 *   events: { subscribe: (topic: string, fn: (p: any, entry: { topic: string }) => void) => () => void },
 *   hears: (p: any, topic: string) => readonly string[],
 *   look: (moved: ReadonlySet<string>, poke: (keys: readonly string[]) => void) => Promise<Record<string, readonly FeedRow[]>>,
 *   every?: Record<string, number>, gapMs?: number, log?: (level: string, line: string) => void, now?: () => number, boot?: string,
 * }} o  `hears`: the keys of what an event moved, none where it moves no row; `look`: the rows of the kinds those keys
 *   touch, each kind whole ("all": every kind), `poke` saying later that a slow read landed; `every`: how old each key
 *   may grow before it is looked at with no event of it
 */
export function createChatFeed({ events, hears, look, every = {}, gapMs = FEED_GAP_MS, log = () => {}, now = Date.now, boot = randomBytes(6).toString("hex") }) {
  const kept = rowsKept(boot);
  /** What moved since the last look. @type {Set<string>} */
  let moved = new Set(["all"]);
  /** @type {Set<() => void>} */
  const listeners = new Set();
  /** @type {Promise<void> | null} */
  let looking = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let clock = null;
  /** The next look waits until then. */
  let notBefore = 0;
  let ready = false;
  /** Why the last look failed; null where it did not. @type {any} */
  let failure = null;
  /** When each key of `every` was last looked at. @type {Map<string, number>} */
  const seen = new Map();

  const due = () => Object.entries(every).filter(([key, ms]) => now() - (seen.get(key) ?? -Infinity) >= ms).map(([key]) => key);
  const soon = () => {
    if (!listeners.size || looking || timer || !moved.size) return;
    timer = setTimeout(() => void take(), Math.max(0, notBefore - now()));
    timer.unref?.();
  };
  /** @param {readonly string[]} keys */
  const poke = (keys) => {
    for (const key of keys) moved.add(key);
    if (moved.size > NOTED_MOST) moved = new Set(["all"]);
    soon();
  };
  /** A look at what moved, and at what is due. */
  const take = () => {
    if (looking) return looking;
    if (timer) clearTimeout(timer);
    timer = null;
    for (const key of due()) moved.add(key);
    const mine = moved;
    moved = new Set();
    const at = now();
    for (const key of Object.keys(every)) if (mine.has(key) || mine.has("all")) seen.set(key, at);
    looking = (async () => {
      let news = false;
      try {
        news = kept.put(await look(mine, poke));
        [ready, failure, notBefore] = [true, null, now() + gapMs];
      } catch (/** @type {any} */ e) {
        for (const key of mine) moved.add(key);
        if (!failure) log("warn", `the feed of this machine's chats could not be read: ${e?.message || e}`);
        [failure, notBefore] = [e, now() + AGAIN_MS];
      }
      looking = null;
      if (news) for (const fn of [...listeners]) fn();
      soon();
    })();
    return looking;
  };
  const unhear = events.subscribe("*", (p, { topic }) => {
    const keys = hears(p, topic);
    if (keys.length) poke(keys);
  });

  return {
    /**
     * What a reader at `version` lacks, all that moved until now looked at first; no version, or one this start does not
     * know, everything. Rejects where the rows were never read yet and cannot be.
     * @param {unknown} [version] @returns {Promise<FeedAnswer>}
     */
    async since(version) {
      if (looking) await looking;
      // Another who waited beside this one may have begun the next look, with what moved meanwhile in it.
      if (looking || moved.size || due().length) await take();
      if (!ready) throw failure;
      return kept.since(version);
    },
    /** What a reader at `version` lacks of the rows as last looked at. @param {unknown} version */
    at: (version) => kept.since(version),
    version: () => kept.version(),
    /** `fn` is called each time a row moved, until the stop it answers with. @param {() => void} fn */
    listen(fn) {
      const heard = () => fn();
      listeners.add(heard);
      clock ??= setInterval(() => poke(due()), DUE_MS);
      clock.unref?.();
      soon();
      return () => {
        listeners.delete(heard);
        if (listeners.size) return;
        if (clock) clearInterval(clock);
        if (timer) clearTimeout(timer);
        clock = timer = null;
      };
    },
    stop() {
      unhear();
      listeners.clear();
      if (clock) clearInterval(clock);
      if (timer) clearTimeout(timer);
      clock = timer = null;
    },
  };
}
/** @typedef {ReturnType<typeof createChatFeed>} ChatFeed */
