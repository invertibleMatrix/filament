// @ts-check
// A folder deleted with all it holds, its tries bounded. Node's own `maxRetries` on a recursive rm is no bound: each
// folder of the tree tries its children again with tries of their own, so a file a running program holds three folders
// down is tried (tries + 1)³ times, the waits growing at each level — ten tries 300 ms apart come to about 37 minutes
// before the rm gives up. Here the tree is removed whole by one rm with no tries of Node's, and only the whole is tried
// again: the waits are those Node's documentation gives its own option.
import { rm } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

/** What a removal is tried again for, as Node's own retries: a file a program holds, or too many open at once. */
const AGAIN = new Set(["EBUSY", "EPERM", "ENOTEMPTY", "EMFILE", "ENFILE"]);

/**
 * `path` deleted with all it holds (gone already is done). Where a file in it is still held (`AGAIN`), the removal is
 * tried again up to `tries` times, waiting `delayMs` longer before each: at most delayMs × tries × (tries + 1) / 2 in
 * all, 16.5 s for ten tries 300 ms apart. Rejects with the last try's failure; what came free by then stays deleted.
 * @param {string} path @param {{ tries?: number, delayMs?: number }} [o]
 * @returns {Promise<void>}
 */
export async function removeTree(path, { tries = 0, delayMs = 100 } = {}) {
  for (let n = 1; ; n++) {
    try {
      return await rm(path, { recursive: true, force: true });
    } catch (/** @type {any} */ e) {
      if (n > tries || !AGAIN.has(e?.code)) throw e;
      await sleep(n * delayMs);
    }
  }
}
