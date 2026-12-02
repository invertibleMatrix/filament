// @ts-check
// A repository's worktree records, read and written in one line per repository (x94). git lists the repository's
// worktrees from its records under its git folder's `worktrees`, in `git worktree list` and as every `add`, `remove` and
// `move` starts; on Windows a record another process is deleting cannot be read ("failed to read
// .git/worktrees/<name>/commondir: Permission denied"), and git gives up. Archiving a thread and its thread at once
// removed two worktrees of one repository so, and one of them kept its folder; a list read as a record went said the
// repository could not be read, and kept a folder too. A call that deletes a record (git's remove and move, and
// Filament's own drop of a record whose folder is gone) runs alone in its repository's line; the calls that read the
// records, an add among them, run beside one another. Each that runs alone is short (a remove here takes a record whose
// folder was moved aside first, a move renames a folder), so a read waits for little. The line is this Filament's:
// another program's git is no part of it, nor are git's commands that look over the worktrees in passing (a branch's
// delete).
import { readFile, rm, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { normalizeCwd } from "../../core/project-id.js";

/**
 * The git folder a repository's folders share, read from the disk as git reads it, as a key: `<folder>/.git` where it
 * is a folder; where it is a worktree's file, the record its `gitdir:` names and that record's `commondir`; a git
 * folder itself (bare, or one named, or a worktree's record) as it names its own. A record whose `commondir` cannot be
 * read is keyed by where git keeps every record, `<common>/worktrees/<name>`. A folder in none, or one that cannot be
 * read, is its own key. Read off the server's thread: a folder on a share that does not answer holds no request.
 * @param {string} at  a folder of the repository's: its main folder, a worktree's, or a git folder
 * @returns {Promise<string>}
 */
export async function commonOf(at) {
  const key = (/** @type {string} */ p) => normalizeCwd(resolve(p));
  try {
    const dot = join(at, ".git");
    const st = await stat(dot).catch(() => null);
    /** @type {string | null} */
    let gitDir = st?.isDirectory() ? dot : null;
    if (st?.isFile()) {
      const named = /^gitdir:\s*(.+?)\s*$/m.exec(await readFile(dot, "utf8"))?.[1];
      if (named) gitDir = resolve(at, named);
    }
    if (!gitDir && (await stat(join(at, "HEAD")).then((s) => s.isFile(), () => false))) gitDir = at;
    if (!gitDir) return key(at);
    const dir = gitDir;
    return key(
      await readFile(join(dir, "commondir"), "utf8").then(
        (s) => resolve(dir, s.trim()),
        (/** @type {any} */ e) => (e?.code !== "ENOENT" && basename(dirname(dir)) === "worktrees" ? dirname(dirname(dir)) : dir),
      ),
    );
  } catch {
    return key(at);
  }
}

/**
 * Each repository's line, by its git folder (`commonOf`): the reads under way (`shared`), the newest call that runs
 * alone, as settled (`alone`), and how many of its calls have not ended (`n`), which lets it go at none.
 * @type {Map<string, { shared: Set<Promise<void>>, alone: Promise<void>, n: number }>}
 */
const lines = new Map();

/**
 * `fn`, a call that reads or writes a repository's worktree records, in its turn in that repository's line, which it
 * joins once its repository's git folder is read (`commonOf`). `alone` (one that deletes a record): after every call
 * that joined before it has ended, and before any that joins after it starts. Else (a read, an add): once the newest
 * call that runs alone that joined before it has ended, beside the other reads. Its answer is `fn`'s, its throw too.
 * @template T @param {string} at  a folder of the repository's @param {{ alone: boolean }} how @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function worktreeRecords(at, { alone }, fn) {
  const key = await commonOf(at);
  let line = lines.get(key);
  if (!line) lines.set(key, (line = { shared: new Set(), alone: Promise.resolve(), n: 0 }));
  const l = line;
  l.n++;
  const run = alone ? Promise.allSettled([l.alone, ...l.shared]).then(fn) : l.alone.then(fn);
  const settled = run.then(
    () => {},
    () => {},
  );
  if (alone) l.alone = settled;
  else {
    l.shared.add(settled);
    void settled.then(() => l.shared.delete(settled));
  }
  void settled.then(() => {
    if (--l.n === 0 && lines.get(key) === l) lines.delete(key);
  });
  return run;
}

/**
 * A worktree made as git's `worktree add` makes one, in two steps, so that a checkout's while holds no call of the line:
 * `add` (git's add with `--no-checkout`, which reads the records and writes its own) in its turn beside the other
 * reads, then `fill` (the checkout in its folder, `reset --hard` as git's add runs it) outside the line. A fill that
 * fails takes back what the add made, as git's failed add does: the folder, then its record, alone (`forgetWorktree`).
 * The step that failed and its answer, else the fill's.
 * @template {{ code: number }} R
 * @param {string} at  a folder of the repository's @param {string} dest  the new worktree's folder
 * @param {() => Promise<R>} add @param {() => Promise<R>} fill
 * @returns {Promise<{ step: "add" | "checkout", r: R }>}
 */
export async function addThenCheckout(at, dest, add, fill) {
  const a = await worktreeRecords(at, { alone: false }, add);
  if (a.code !== 0) return { step: "add", r: a };
  const f = await fill();
  if (f.code !== 0) await forgetWorktree(at, dest);
  return { step: "checkout", r: f };
}

/** The words of the checkout's own reset, after the config a call gives first: `reset --hard` as git's add runs it. */
export const CHECKOUT_RESET = Object.freeze(["reset", "--hard", "--no-recurse-submodules", "--quiet"]);

/**
 * A worktree a checkout left half made goes: its folder, then git's record of it, which its `.git` file names, alone
 * in the line. A record is dropped only where git keeps its records (`<common>/worktrees/<name>`), and only once the
 * folder is gone.
 * @param {string} at  a folder of the repository's @param {string} dest
 */
export async function forgetWorktree(at, dest) {
  const named = await readFile(join(dest, ".git"), "utf8").then((s) => /^gitdir:\s*(.+?)\s*$/m.exec(s)?.[1] ?? null, () => null);
  const record = named ? resolve(dest, named) : null;
  await rm(dest, { recursive: true, force: true }).catch(() => {});
  if (!record || basename(dirname(record)) !== "worktrees" || (await stat(dest).then(() => true, () => false))) return;
  await worktreeRecords(at, { alone: true }, () => rm(record, { recursive: true, force: true }).catch(() => {}));
}

/** How many repositories' lines hold a call now: none once every call has ended. */
export const linesHeld = () => lines.size;

/** How many calls the line of the repository `at` is in holds now, running or waiting. @param {string} at */
export const callsIn = async (at) => lines.get(await commonOf(at))?.n ?? 0;
