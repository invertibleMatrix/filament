// @ts-check
// A finished file put in the place of the one it replaces. On Windows a virus scanner, an indexer or a backup may hold
// a file for a moment, and what is asked of it is refused: it is tried again for a short while.
import { renameSync } from "node:fs";
import { rename as renameSoon } from "node:fs/promises";
import { keepName, mayWrite } from "./write-fence.js";

const HELD = new Set(["EPERM", "EBUSY", "EACCES"]);
/** The waits between the tries, in ms: 300 ms in all. */
const WAITS_MS = [10, 20, 40, 80, 150];
const pause = (/** @type {number} */ ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** What `ask` answers, asked again while a program holds the file. @template T @param {() => T} ask @returns {T} */
export function whileHeldSync(ask) {
  for (let i = 0; ; i++) {
    try {
      return ask();
    } catch (/** @type {any} */ e) {
      if (process.platform !== "win32" || i >= WAITS_MS.length || !HELD.has(e?.code)) throw e;
      pause(WAITS_MS[i]);
    }
  }
}
/** `renameSync`, tried again while a program holds either file. @param {string} from @param {string} to @param {(from: string, to: string) => void} [rename]  a test's */
export const replaceFileSync = (from, to, rename = renameSync) => {
  mayWrite();
  whileHeldSync(() => rename(from, to));
  keepName(to);
};
/** The same off the thread, tried once. @param {string} from @param {string} to */
export const replaceFile = async (from, to) => {
  mayWrite();
  await renameSoon(from, to);
  keepName(to);
};
