// @ts-check
// A repository's turn over its worktrees' records. git writes a new worktree's record in the repository's git folder
// (`worktrees/<name>`: its gitdir, commondir, HEAD, a `locked` mark while it is made) a file at a time, and removes one
// a file at a time; every git command that reads them — `worktree add`, `list`, `move`, `remove`, `branch -D` — can meet
// one half written and stop ("fatal: failed to read .git/worktrees/<name>/commondir"), and on Windows meet one half
// deleted. Every git call of Filament's that writes those records, and every read of them, runs in the turn of its
// repository — a helper's copy made, moved or let go, a thread's or a first send's worktree made, a worktree removed or
// put back, a fork checked out —, one at a time, keyed by the git folder the repository's worktrees share, so every
// worktree of one repository, and every caller, shares one turn. A turn is held only while git touches the records:
// a new worktree is made with nothing checked out (`worktree add --no-checkout`) and its files are written after its
// turn, as git's own `worktree add` writes them, by a `reset --hard` in the new worktree. A helper's copy takes the
// turn inside its own checkout, which waits for the checkout before it in its repository (worktree.js `checkout`);
// nothing that holds a turn waits for a checkout, so neither ever waits for the other, and a thread's worktree, a Put
// back or an archive waits for no copy's files. In this process alone: the developer's git and another Filament take
// no turn here.
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { normalizeCwd } from "../../core/project-id.js";

/** Each repository's newest turn, taken or waited for, by its key (`keyOf`): it settles once that turn has ended. @type {Map<string, Promise<void>>} */
const turns = new Map();
/** Each common git folder's key, by the folder as named (`normalizeCwd`), once its real path is read. @type {Map<string, Promise<string>>} */
const keys = new Map();

/**
 * A repository's key: its common git folder where the filesystem resolves it — a junction, a link or a short name on its
 * way at what it opens: git names the folder so with `--path-format=absolute`, and a folder reached through a junction
 * names it otherwise —, as places.js compares folders (`normalizeCwd`); as named where it does not resolve. Read once
 * for each name: the calls that name it alike take their turns in the order they ask.
 * @param {string} common @returns {Promise<string>}
 */
const keyOf = (common) => {
  const named = normalizeCwd(resolve(common));
  let key = keys.get(named);
  if (!key) {
    key = realpath(common).then(
      (real) => normalizeCwd(real.replace(/^\\\\\?\\(?=[A-Za-z]:)/, "")),
      () => {
        keys.delete(named);
        return named;
      },
    );
    keys.set(named, key);
  }
  return key;
};

/**
 * `p` settled, or `signal` stopped the wait; it listens for the stop only while it waits: a signal may outlive many
 * waits. @param {Promise<void>} p @param {AbortSignal | null} signal
 */
const untilStopped = (p, signal) => {
  if (!signal) return p;
  if (signal.aborted) return Promise.resolve();
  /** @type {() => void} */
  let stopped = () => {};
  const stop = new Promise((r) => (stopped = () => r(undefined)));
  signal.addEventListener("abort", stopped, { once: true });
  return Promise.race([p, stop]).finally(() => signal.removeEventListener("abort", stopped));
};

/**
 * `fn` in the turn of the repository whose common git folder is `common`: once every turn asked before it has ended, and
 * alone with the repository's worktrees' records until it ends. Null, `fn` not run, where `signal` stopped the wait: it
 * ends its own part, and the next taker still waits for the turn under way. `common` null — no repository to name —:
 * `fn` runs at once. `fn` never asks for its own repository's turn: it would wait for itself.
 * @template T @param {string | null} common @param {AbortSignal | null} signal @param {() => Promise<T>} fn
 * @returns {Promise<T | null>}
 */
export async function inRepoTurnUnless(common, signal, fn) {
  if (signal?.aborted) return null;
  if (!common) return fn();
  const key = await keyOf(common);
  const before = turns.get(key) || Promise.resolve();
  /** @type {() => void} */
  let done = () => {};
  /** @type {Promise<void>} */
  const mine = new Promise((r) => (done = () => r()));
  const turn = before.then(() => mine);
  turns.set(key, turn);
  // The entry goes once every turn before it and this one are over.
  void turn.then(() => {
    if (turns.get(key) === turn) turns.delete(key);
  });
  try {
    await untilStopped(before, signal);
    if (signal?.aborted) return null;
    return await fn();
  } finally {
    done();
  }
}

/**
 * `fn` in the turn of the repository whose common git folder is `common` (`inRepoTurnUnless`), with no stop to leave
 * the wait. @template T @param {string | null} common @param {() => Promise<T>} fn @returns {Promise<T>}
 */
export async function inRepoTurn(common, fn) {
  return /** @type {T} */ (await inRepoTurnUnless(common, null, fn));
}
