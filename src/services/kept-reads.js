// @ts-check
// A file's reading kept while the file stands as it was read. Every model round of a turn is a request of its own, and
// each reads again the skills, plugins and values on at its chat's place: a file whose stat — its size, its written and
// changed times, its id — is the one it had when it was last read gives that reading again without being opened. A
// stat is never trusted for a file changed within RACY_MS of its read (git's racy files: a second write within one tick
// of a disk's coarse clock keeps the stat): such a reading is not kept, and the next read opens the file again. A
// reader forgets a file it writes itself (`forget`), so its own write is read at once whatever the stat says. On a
// network share the stat is the one Windows' or NFS's own cache holds, as `git status` reads it: an edit made on
// another machine is seen once that cache gives its new stat, a few seconds at most.
import { readFileSync, statSync } from "node:fs";

/** How near a read a file's last change may be and its stat still stand for it: past the coarsest clock a disk keeps (FAT's 2 s). */
export const RACY_MS = 3_000;

/** A file's stat as one key: its size, its written and changed times, and its id. @param {import("node:fs").Stats} st */
export const statKey = (st) => `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`;

/**
 * Whether a stat may stand for its file at `at`: the file was last changed RACY_MS or more before.
 * @param {import("node:fs").Stats} st @param {number} at
 */
export const statStands = (st, at) => Math.max(st.mtimeMs, st.ctimeMs) <= at - RACY_MS;

/**
 * Files' readings, each kept by its path while its stat stands. `parse` makes a reading of a file's text; what it makes
 * is handed to every reader of the file as it is, so it is never changed by one (a string, or frozen). The ones read
 * last are kept, at most `max` of them and `total` of their weight — what `weigh` says a reading holds, its file's
 * bytes where it says nothing —, and none of a file past `bytes`: `max` holds every file a round reads, or each round
 * would let go of the one it reads next.
 * @template T
 * @param {(text: string, path: string) => T} parse
 * @param {{ max?: number, bytes?: number, total?: number, weigh?: ((value: T, st: import("node:fs").Stats) => number) | null, now?: () => number }} [o]
 */
export function keptReads(parse, { max = 256, bytes = 1 << 20, total = 16 << 20, weigh = null, now = Date.now } = {}) {
  /** @type {Map<string, { key: string, weight: number, value: T }>} */
  const kept = new Map();
  /** The weight of the readings kept. */
  let held = 0;
  /** @param {string} path */
  const drop = (path) => {
    const had = kept.get(path);
    if (!had) return;
    kept.delete(path);
    held -= had.weight;
  };
  return {
    /**
     * The file's reading: the one kept while its stat stands, else made from its text as it reads now. Throws as
     * `statSync` and `readFileSync` do, for a file that is not there or cannot be read.
     * @param {string} path @param {import("node:fs").Stats} [st]  its stat, where the caller took it just now
     * @returns {T}
     */
    read(path, st = statSync(path)) {
      const key = statKey(st);
      const had = kept.get(path);
      if (had && had.key === key) {
        // Read last now: the last let go.
        kept.delete(path);
        kept.set(path, had);
        return had.value;
      }
      const value = parse(readFileSync(path, "utf8"), path);
      drop(path);
      if (st.size <= bytes && statStands(st, now())) {
        const weight = weigh ? weigh(value, st) : st.size;
        kept.set(path, { key, weight, value });
        held += weight;
        while (kept.size > max || held > total) drop(/** @type {string} */ (kept.keys().next().value));
      }
      return value;
    },
    /** The file read anew next time: one its reader wrote itself. @param {string} path */
    forget(path) {
      drop(path);
    },
    /** How many readings are kept. */
    get size() {
      return kept.size;
    },
  };
}
