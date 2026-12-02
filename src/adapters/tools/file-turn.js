// @ts-check
// A file's turn: the calls Filament makes on a person's file go one at a time, each whole — the hands' read, write
// and edit (hands.js), a Git LFS file fetched in its pointer's place for a read, an agent's own read and write through
// Filament (local-hands.js), a Cursor agent's delete (cursor-sdk.js), a file copied up into a patch workspace
// (git/patch.js). A write's check and its write are one step to every other call, an edit's read, change and write
// too, and a read's bytes are never a write's half made. The disk's waits are each call's own, off the server's thread.
// Filament's looks for what changed never wait for a turn: they pass over a file one has under way (`busy`). In this
// process alone: a command, an agent's own tools and the developer write the file without it.
import { realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

/** @param {string} p */
const fold = (p) => (process.platform === "win32" ? p.toLowerCase() : p);

/**
 * A file as its turn keys it: where the filesystem resolves it (`realpath`: a junction or a link on its way at what it
 * opens, and on Windows a short name at its long one), through its deepest part that is there — a file not yet made
 * keys as its folder's real path and its name —, and as resolved where no part of it resolves; case-folded on Windows.
 * Never rejects. @param {string} abs @returns {Promise<string>}
 */
const keyOf = async (abs) => {
  const at = resolve(abs);
  /** @type {string[]} */
  const rest = [];
  for (let probe = at; ; probe = dirname(probe)) {
    try {
      return fold(join((await realpath(probe)).replace(/^\\\\\?\\(?=[A-Za-z]:)/, ""), ...rest));
    } catch {
      if (dirname(probe) === probe) return fold(at);
      rest.unshift(basename(probe));
    }
  }
};

/**
 * Each file's newest call, begun or not, by its key (`keyOf`): a promise that settles once that call has ended, and
 * never rejects.
 * @type {Map<string, Promise<void>>}
 */
const turns = new Map();
/**
 * Each path's newest call to take its place in its file's turn, by the path as it was named, resolved and case-folded
 * on Windows: a promise that settles once that call has its place, and never rejects.
 * @type {Map<string, Promise<void>>}
 */
const placing = new Map();
/** How many calls on each path are asked and not ended, by the path as named (`placing`'s key). @type {Map<string, number>} */
const asked = new Map();

/**
 * Whether a call on the file at `path` is asked and not ended — one that may be writing it now —, known at once,
 * without a look at the disk. By the path as named, resolved and case-folded on Windows (as a sighting keys it,
 * hands.js `sightingKey`), and by the real path the turns are keyed by (`keyOf`), once a call's is known: a call that
 * names the file as `path` does is seen, and so is a call by any name once `path` is the file's real path. A call by
 * another name — through a junction or a link, by a short name, by another drive's name for a share — is not, where
 * `path` goes through such a name itself, nor before the call's real path is known.
 * @param {string} path
 */
export const busy = (path) => {
  const named = fold(resolve(path));
  return asked.has(named) || turns.has(named);
};

/**
 * `work` in the turn of the file at `abs`: once the calls on that file placed before it have ended, and alone with the
 * file until it ends. Calls that name a file alike take their places in the order they are asked; one that names it
 * otherwise (through a junction, a link or a short name) takes its place once its real path is known, after every
 * call on the file placed by then — a look that waits on a slow disk or a share holds only the calls on that path.
 * A call's `work` never asks for its own file's turn: it would wait for itself. → what `work` answers, or its error.
 * @template T @param {string} abs @param {() => Promise<T>} work @returns {Promise<T>}
 */
export function inFileTurn(abs, work) {
  const named = fold(resolve(abs));
  asked.set(named, (asked.get(named) ?? 0) + 1);
  const key = keyOf(abs);
  /** @type {() => void} */
  let ended = () => {};
  const end = /** @type {Promise<void>} */ (new Promise((r) => (ended = () => r(undefined))));
  const placed = (placing.get(named) ?? Promise.resolve()).then(async () => {
    const k = await key;
    const before = turns.get(k) ?? Promise.resolve();
    turns.set(k, end);
    void end.then(() => turns.get(k) === end && turns.delete(k));
    return { before };
  });
  const hasPlace = placed.then(() => {});
  placing.set(named, hasPlace);
  void hasPlace.then(() => placing.get(named) === hasPlace && placing.delete(named));
  const run = placed.then(({ before }) => before).then(work);
  const done = () => {
    const n = (asked.get(named) ?? 1) - 1;
    if (n > 0) asked.set(named, n);
    else asked.delete(named);
    ended();
  };
  run.then(done, done);
  return run;
}
