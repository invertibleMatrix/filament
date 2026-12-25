// @ts-check
// What a project was as it went to another machine, kept on both once it stands there
// (`<dataDir>/moves-kept/<transfer>.sqlite`): every file and link by its path, size, time and hash, every folder by its
// path. It is what both sides changed from: the machine that has the chat says by it what changed there since
// (source.js), and this one tells by it a file of the person's own from one that stands as it went (put-in-place.js).
// What git keeps of its own is in none of it.
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isTransfer } from "../../core/move-wire.js";
import { removeFileSync, removeTree } from "../../files/remove-tree.js";
import { replaceFileSync } from "../../files/replace-file.js";
import { GONE, modeOf } from "./scan.js";

/** Where the lists are, in the data folder. */
export const KEPT_DIR = "moves-kept";
/** What came, in the journal of a landing, each file as it is written here (put-in-place.js). */
export const CAME = "came";
/** How long this machine's own files are kept that a chat that came back had others of. */
const ASIDE_MS = 30 * 86_400_000;
/** Two times that are one: a drive rounds what it is given. */
const TIME_MS = 2;
/** How coarse a drive's own clock may be. */
const CLOCK_MS = 2000;
/** How many of what could not be put a list names: with more, only the machine it could not be put on has one. */
export const LEFT_MOST = 2000;

/** A transfer's list. @param {string} dataDir @param {string} transfer */
export const keptFile = (dataDir, transfer) => {
  if (!isTransfer(transfer)) throw new Error("no such transfer");
  return join(dataDir, KEPT_DIR, `${transfer}.sqlite`);
};

/** Whether a path is git's own: its folder, all in it, and the file that names one. @param {string} path */
export const isGits = (path) => /\/\.git(?:\/|$)/i.test(path);

/**
 * @typedef {{ kind: number, size: number, mtime: number, mode: number, target: string | null, sha: Uint8Array | null }} Look  how one stands
 * @typedef {Look & { path: string, brought: number, theirs?: { size: number, sha: Uint8Array } }} Kept
 *   `brought`: how it stands is known from the other machine, since the project went; of kind GONE, it is gone there;
 *   `theirs`: how that one has it, where its line ends are others there
 * @typedef {{ roots: Record<string, string>, other: { id: string, name: string }, at: number, read: number, marks: boolean, left?: string[] | null, take?: string[], works?: string[], heads?: Record<string, string>, none?: string[], clone?: { folder: string, main: string }, stood?: any, shared?: import("../../core/move-wire.js").Common, git?: any }} KeptFacts
 *   `roots`: each folder that went, by its key, where it stands on this machine; `other`: the machine at the other end;
 *   `read`: a file not touched since is as the list has it, by this machine's clock; `left`: what could not be put here,
 *   which is on the list as it was before; null where it is more than a list names;
 *   `marks`: a file's run and write marks say the same on both; `take` and `works`: what the reading of the folders was
 *   told as they went; `none`: those of the folders no chat works in, of which nothing is on the list; `clone`: the one here
 *   the project came into by git (app/project-clone.js), and its main folder, and `stood`: where the chat worked in that very
 *   one, how git saw it as the chat left; `shared`: the repository is the person's own on one of the two, and what they have in common; `heads`: the commit each repository's folder was on; `git`: how the repositories stood, on the
 *   machine they went from (adapters/git/repo-back.js `gitOf`)
 */

/** Whether what stands on the disk has the size and time of a file of the list. @param {{ size: number, mtime: number }} b @param {{ size: number, mtime: number }} st */
export const asItWas = (b, st) => b.size === st.size && Math.abs(b.mtime - st.mtime) <= TIME_MS;
/** …and nothing touched it since the list was true: a time can be set back, not when that was done. @param {{ size: number, mtime: number }} b @param {{ size: number, mtime: number, ctime: number }} st @param {number} read */
export const untouched = (b, st, read) => asItWas(b, st) && st.ctime <= read;
/** From when on what is touched is not known, for a reading that begins now. */
export const readNow = () => Date.now() - CLOCK_MS;
/** Whether its marks are the ones the list has, as this system reads them. @param {number} was @param {number} now */
export const marksAsWere = (was, now) => modeOf(was) === now;

/**
 * A journal's rows kept as such a list: whole under its name, or not there. @param {DatabaseSync} db  the journal, either
 * side's @param {{ to: string, facts: KeptFacts, over?: string, without?: string[] }} o  `over`: the list the journal says
 *   the changes since of: what is kept is that one with them in it, the same on both sides; `without`: the paths, of
 *   files or of folders whole, it stays as it was for
 */
export function keepList(db, { to, facts, over = "", without = [] }) {
  const fresh = `${to}.new`;
  mkdirSync(dirname(to), { recursive: true });
  if (existsSync(fresh)) removeFileSync(fresh);
  db.prepare("ATTACH ? AS list").run(fresh);
  if (over) db.prepare("ATTACH ? AS prior").run(over);
  try {
    db.exec(`CREATE TABLE list.entries(path TEXT PRIMARY KEY, kind INTEGER, size INTEGER, mtime REAL, mode INTEGER, target TEXT, sha BLOB, brought INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
      CREATE TABLE list.facts(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
      CREATE TABLE list.theirs(path TEXT PRIMARY KEY, size INTEGER, sha BLOB) WITHOUT ROWID;`);
    db.exec("BEGIN");
    db.function("gits", { deterministic: true }, (/** @type {any} */ p) => (isGits(String(p)) ? 1 : 0));
    const has = (/** @type {string} */ name) => !!db.prepare("SELECT 1 FROM main.sqlite_master WHERE name=?").get(name);
    const keys = JSON.stringify(Object.keys(facts.roots));
    const rows = (/** @type {string} */ from) => db.prepare(`INSERT OR REPLACE INTO list.entries SELECT path, kind, size, mtime, mode, target, sha, 0 FROM ${from}
      WHERE substr(path, 1, instr(path, '/') - 1) IN (SELECT value FROM json_each(?)) AND NOT gits(path)`).run(keys);
    if (over) {
      rows("prior.entries");
      if (has("known")) rows("main.known");
    }
    rows(has(CAME) ? `main.${CAME}` : "main.entries");
    const not = db.prepare("DELETE FROM list.entries WHERE path=?1 OR (path>?1||'/' AND path<?1||'0')");
    const as = over ? db.prepare("INSERT INTO list.entries SELECT path, kind, size, mtime, mode, target, sha, 0 FROM prior.entries WHERE path=?1 OR (path>?1||'/' AND path<?1||'0')") : null;
    for (const path of without) (not.run(path), as?.run(path));
    db.exec(`DELETE FROM list.entries WHERE kind=${GONE}`);
    db.prepare("INSERT INTO list.facts VALUES('facts', ?)").run(JSON.stringify(facts));
    db.exec("COMMIT");
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  } finally {
    db.exec("DETACH list");
    if (over) db.exec("DETACH prior");
  }
  replaceFileSync(fresh, to);
}

/**
 * As Filament starts: the lists that say nothing any more go, and what was kept of this machine's own files as a chat came
 * back (`<transfer>/`), after a while. @param {string} dataDir
 * @param {{ needed: (transfer: string) => boolean, stands: (transfer: string) => boolean, now: number }} o  `needed`: a transfer is
 *   under way that they are of; `stands`: a chat is where it is by that transfer
 */
export async function sweepKept(dataDir, { needed, stands, now }) {
  const lists = join(dataDir, KEPT_DIR);
  for (const n of existsSync(lists) ? readdirSync(lists) : []) {
    const transfer = n.slice(0, 32);
    if (needed(transfer)) continue;
    if (n === transfer ? now - (statSync(join(lists, n), { throwIfNoEntry: false })?.mtimeMs ?? now) > ASIDE_MS : !stands(transfer)) await removeTree(join(lists, n)).catch(() => {}); // held, it goes at the next start
  }
}

/** Since when a file touched may be another than a list says. @param {string} file */
export function readOf(file) {
  const list = openKept(file);
  try {
    return list.facts().read;
  } finally {
    list.close();
  }
}

/** A list opened. @param {string} file @param {{ write?: boolean }} [o] */
export function openKept(file, { write = false } = {}) {
  if (!existsSync(file)) throw Object.assign(new Error("what the project was as it went is not kept here any more"), { code: "NO_LIST" });
  const db = new DatabaseSync(file, { readOnly: !write });
  // A list of before has none.
  if (write) db.exec("CREATE TABLE IF NOT EXISTS theirs(path TEXT PRIMARY KEY, size INTEGER, sha BLOB) WITHOUT ROWID");
  const differs = !!db.prepare("SELECT 1 FROM sqlite_master WHERE name='theirs'").get();
  const one = db.prepare("SELECT path, kind, size, mtime, mode, target, sha, brought FROM entries WHERE path=?");
  return {
    /** @returns {KeptFacts} */
    facts: () => JSON.parse(String(/** @type {any} */ (db.prepare("SELECT v FROM facts WHERE k='facts'").get()).v)),
    /** @param {string} path @returns {Kept | null} */
    get: (path) => /** @type {any} */ (one.get(path) ?? null),
    /** What each is from now on; null takes it off the list. @param {{ path: string, now: Omit<Kept, "path"> | null }[]} rows */
    set(rows) {
      const put = db.prepare("INSERT OR REPLACE INTO entries VALUES(?,?,?,?,?,?,?,?)");
      const drop = db.prepare("DELETE FROM entries WHERE path=?");
      const theirs = db.prepare("INSERT OR REPLACE INTO theirs VALUES(?,?,?)");
      const same = db.prepare("DELETE FROM theirs WHERE path=?");
      db.exec("BEGIN");
      try {
        for (const { path, now: r } of rows) {
          r ? put.run(path, r.kind, r.size, r.mtime, r.mode, r.target, r.sha, r.brought) : drop.run(path);
          r?.theirs ? theirs.run(path, r.theirs.size, r.theirs.sha) : same.run(path);
        }
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    /** What is known from the other machine since the project went, as it has it, a page after a path. @param {string} after @param {number} most @returns {Kept[]} */
    brought: (after, most) => /** @type {any[]} */ (db.prepare(`SELECT e.path, kind, ${differs ? "coalesce(t.size, e.size) size, coalesce(t.sha, e.sha) sha" : "e.size, e.sha"}, mtime, mode, target, brought FROM entries e ${differs ? "LEFT JOIN theirs t ON t.path=e.path" : ""} WHERE brought=1 AND e.path>? ORDER BY e.path LIMIT ?`).all(after, most)),
    close: () => db.close(),
  };
}
