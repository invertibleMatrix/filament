// @ts-check
// What changed on the machine a project went to, put in the project here (landing.js holds it beside, whole and
// hashed). Three looks decide each file: as it went (kept-list.js), as it is there, as it is here. One this machine did
// not touch since takes the other's; one both changed waits for the person; one that is the same already is left. The
// file that stood here is kept in a folder of the transfer's own first, so all of it can be taken back; each step is in
// the journal before it is made, so one cut short is gone on with, or taken back.
//
// A chat that comes back brings its project with it (`wins`): nobody is asked then. Where both changed a file the chat's
// is taken, and the one that stood here is kept; a file another program holds is waited for, never left out.
import * as fs from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { UNIT_BYTES, copyFailure, foldedPath, foldsNames } from "../../core/move-wire.js";
import { CAME, marksAsWere, openKept, untouched } from "./kept-list.js";
import { emptied, flushed, moved, nameHere, removeOne, renamesKept } from "./one-file.js";
import { FILE, FOLDER, GONE, LINK, leadsTo, longPath, modeOf } from "./scan.js";

/** How many files are weighed, or put, as one step of the journal. */
const WEIGHED = 512;
const PUT = 64;
/** How many files a hand hashes in one call. */
const HANDFUL = 64;
/** How often one another program holds is tried again, and what is waited before. */
const ROUNDS = 3;
const ROUND_MS = 400;
/** How many rows a page of the plan has. */
const PAGE = 500;
/** How far apart two readings of when a machine started may be, its clock set right between them. */
const BOOT_MS = 60_000;
/** What says another program holds a file, or this account may not touch it. */
const HELD = new Set(["EBUSY", "EPERM", "EACCES", "ETXTBSY"]);
/** What ends the work whatever file it was on. */
const STOPS = new Set(["ENOSPC", "EDQUOT", "EROFS", "EIO"]);
/** Where a file that is nobody's any more waits to go with what came: beside it, for one a program runs can be renamed alone. */
const OLD = ".filament-old";
/** Where one that came with the line ends of the other machine is, with this one's. */
const OWN = ".filament-own";

/**
 * Where one stands: not begun, begun, put, left as it is here; being taken back, taken back, left as it was put. One
 * begun and named in `left` has nothing where it stood: a program holds it, and it is gone on with.
 */
const OPEN = 0;
const BEGUN = 1;
const DONE = 2;
const LEFT = 3;
const BACK_BEGUN = 4;
const BACK = 5;
const BACK_LEFT = 6;

/**
 * @typedef {{ roots: Record<string, string>, kept: string, was: string, marks: boolean, wins?: boolean }} Into
 *   `roots`: each root's folder here; `kept`: the list of what the project was as it went; `was`: the folder what stood
 *   here is kept in; `marks`: a file's run and write marks say the same on both machines; `wins`: the other machine's is
 *   taken where both changed one, and only what is this machine's own is kept in `was`
 * @typedef {{ kind: number, size: number, mtime: number, ctime: number, mode: number, target: string | null, sha?: Uint8Array | null }} Here  how one stands here
 * @typedef {"take" | "keep" | "merge" | "wait"} Choice  the other machine's, this one's, both made one, not said yet
 * @typedef {{ path: string, why: string, act: string, open: boolean, meta: boolean, merged: boolean, there: { size: number, mtime: number } | null, here: { size: number, mtime: number } | null }} Listed
 *   `why`: "new" | "changed" | "gone" there, or "both" where it changed here too; `open`: the person says which;
 *   `meta`: Unity's own file beside it goes with it; `merged`: both changes were made one
 */

/**
 * @param {{ db: import("node:sqlite").DatabaseSync, fact: { get: (k: string) => any, set: (k: string, v: any) => void }, hands: ReturnType<typeof import("./disk-hands.js").createHands>, staged: () => Record<string, string>, bootedAt: number, sliceMs: number, into: Into }} o
 *   `db`: the landing's journal, `fact`: what it says of itself; `staged`: each root's folder with what came;
 *   `bootedAt`: when this machine started
 */
export function createPutting({ db, fact, hands, staged, bootedAt, sliceMs, into }) {
  db.exec(`CREATE TABLE IF NOT EXISTS plan(path TEXT PRIMARY KEY, kind INTEGER, why TEXT, act TEXT, open INTEGER NOT NULL DEFAULT 0, pair TEXT, twin TEXT, now TEXT, base TEXT, merged TEXT, phase INTEGER,
      state INTEGER NOT NULL DEFAULT 0, round INTEGER NOT NULL DEFAULT 0, put TEXT, left TEXT, aside TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS folds(f TEXT, path TEXT, gone INTEGER, PRIMARY KEY(f, path)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS steps ON plan(state, phase, path);
    CREATE TABLE IF NOT EXISTS own(path TEXT PRIMARY KEY, came BLOB, size INTEGER, sha BLOB) WITHOUT ROWID;
    CREATE VIEW IF NOT EXISTS ${CAME} AS SELECT e.path path, kind, coalesce(o.size, e.size) size, mtime, mode, target, coalesce(o.sha, e.sha) sha, o.sha IS NOT NULL own, e.size cameSize, e.sha cameSha
      FROM entries e LEFT JOIN own o ON o.path=e.path AND o.came=e.sha AND o.sha IS NOT NULL;`);
  const kept = openKept(into.kept, { write: true });
  /** One touched after this is read, whatever its size and time say. */
  const since = kept.facts().read;
  const folds = foldsNames(process.platform);
  const splits = (/** @type {string} */ path) => ({ key: path.slice(0, path.indexOf("/")), rel: path.slice(path.indexOf("/") + 1) });
  const under = (/** @type {Record<string, string>} */ roots, /** @type {string} */ path) => longPath(join(roots[splits(path).key], splits(path).rel));
  const place = (/** @type {string} */ path) => under(into.roots, path);
  const wasAt = (/** @type {string} */ path) => longPath(join(into.was, path));
  const came = db.prepare(`SELECT kind, size, mtime, mode, target, sha, own, cameSize, cameSha FROM ${CAME} WHERE path=?`);

  /** @param {() => void} work */
  const together = (work) => {
    db.exec("BEGIN");
    try {
      work();
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };

  /** How one stands here, nothing followed. @param {string} at @returns {Here | null} */
  const look = (at) => {
    const st = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!st) return null;
    const kind = st.isSymbolicLink() ? LINK : st.isDirectory() ? FOLDER : st.isFile() ? FILE : -1;
    return { kind, size: kind === FILE ? st.size : 0, mtime: st.mtimeMs, ctime: st.ctimeMs, mode: kind === FILE ? modeOf(st.mode) : 0, target: kind === LINK ? leadsTo(at.replace(/^\\\\\?\\/, ""), fs.readlinkSync(at)).target : null };
  };
  /** The folders found to be folders, for as long as one lot of files is worked. @type {Set<string>} */
  const sure = new Set();
  /** What the folders on a path's way are here: each a folder, none there, or something else in the way. @param {string} path @returns {"folder" | "none" | "other"} */
  const way = (path) => {
    const cut = path.lastIndexOf("/");
    const folder = path.slice(0, cut);
    if (sure.has(folder)) return "folder";
    const top = !folder.includes("/");
    const above = top ? "folder" : way(folder);
    if (above !== "folder") return above;
    const st = fs.lstatSync(top ? longPath(into.roots[folder]) : place(folder), { throwIfNoEntry: false });
    if (!st) return "none";
    if (!top && !st.isDirectory()) return "other";
    sure.add(folder);
    return "folder";
  };
  /** Whether what is in a path's way becomes a folder by what came. @param {string} path */
  const opens = (path) => {
    for (let p = path.slice(0, path.lastIndexOf("/")); p.includes("/"); p = p.slice(0, p.lastIndexOf("/"))) if (/** @type {any} */ (came.get(p))?.kind === FOLDER) return true;
    return false;
  };
  /** Whether two are one: a folder is a folder, a link its target, a file its bytes and marks. @param {any} a @param {any} b */
  const equal = (a, b) => {
    if (!a || !b) return !a && !b;
    if (a.kind !== b.kind) return false;
    if (a.kind !== FILE) return a.kind === FOLDER || a.target === b.target;
    return a.size === b.size && !!a.sha && !!b.sha && !Buffer.compare(a.sha, b.sha) && (!into.marks || modeOf(a.mode) === modeOf(b.mode));
  };
  /** One of a list, null where it says there is none. @param {any} r */
  const there = (r) => (!r || r.kind === GONE ? null : r);
  const written = (/** @type {any} */ r) => (r ? JSON.stringify({ ...r, sha: r.sha ? Buffer.from(r.sha).toString("hex") : null }) : null);
  const readBack = (/** @type {any} */ s) => {
    const r = s ? JSON.parse(String(s)) : null;
    return r ? { ...r, sha: r.sha ? Buffer.from(r.sha, "hex") : null } : null;
  };
  /** Whether what stands is what was looked at. @param {Here | null} a @param {Here | null} b */
  const alike = (a, b) => (!a || !b ? !a && !b : a.kind === b.kind && (a.kind === FOLDER || (a.kind === LINK ? a.target === b.target : a.size === b.size && Math.abs(a.mtime - b.mtime) <= 2)));
  /** Whether it was not touched either. @param {Here | null} a @param {Here | null} b */
  const still = (a, b) => alike(a, b) && (!a || !b || a.kind === FOLDER || (a.mtime === b.mtime && a.ctime === b.ctime));

  /** Whether the putting was begun: the plan stands then. One left as it was weighed says nothing of that. */
  const begun = () => Boolean(db.prepare(`SELECT 1 FROM plan WHERE state NOT IN (${OPEN}, ${LEFT}) LIMIT 1`).get());

  /** One page of what came, weighed. @param {any[]} rows */
  const weighed = async (rows) => {
    sure.clear();
    const twinOf = db.prepare("SELECT path FROM folds WHERE f=? AND path<>? AND gone=? LIMIT 1");
    const out = [];
    /** @type {{ path: string, at: string, size: number, mtime: number }[]} */
    const read = [];
    for (const r of rows) {
      const twin = folds ? /** @type {any} */ (twinOf.get(foldedPath(r.path), r.path, r.kind === GONE ? 0 : 1))?.path ?? null : null;
      // Its name's case alone changed there: the one that stands says it all.
      if (r.kind === GONE && twin) continue;
      const base = there(kept.get(twin ?? r.path));
      const passable = way(r.path);
      const here = passable === "folder" ? look(place(r.path)) : null;
      const x = { path: r.path, t: there(r), base, here, twin, passable, moved: false };
      out.push(x);
      if (here?.kind !== FILE) continue;
      // Not touched since the list was made: its bytes need no reading.
      if (base?.kind === FILE && untouched(base, here, since) && (!into.marks || marksAsWere(base.mode, here.mode))) here.sha = base.sha;
      else if ([base, x.t].some((b) => b?.kind === FILE && b.size === here.size)) read.push({ path: r.path, at: join(into.roots[splits(r.path).key], splits(r.path).rel), size: here.size, mtime: here.mtime });
    }
    const lots = read.filter((f) => f.size > UNIT_BYTES).map((f) => [f]);
    const small = read.filter((f) => f.size <= UNIT_BYTES);
    for (let i = 0; i < small.length; i += HANDFUL) lots.push(small.slice(i, i + HANDFUL));
    const shas = new Map((await Promise.all(lots.map((files) => hands.do({ op: "hash", unit: UNIT_BYTES, files })))).flatMap((o) => o.files.map((/** @type {any} */ f) => [f.path, f.sha])));
    const row = db.prepare("INSERT OR REPLACE INTO plan(path, kind, why, act, twin, now, base, phase, state, left) VALUES(?,?,?,?,?,?,?,?,?,?)");
    together(() => {
      for (const { path, t, base, here, twin, passable } of out) {
        if (here && shas.has(path)) here.sha = shas.get(path);
        if (equal(t, base) && !twin) continue;
        const phase = t ? 3 : base?.kind === FOLDER ? 2 : 1;
        const why = !base ? "new" : !t ? "gone" : "changed";
        const say = (/** @type {string} */ w, /** @type {string} */ act, /** @type {string | null} */ left = null) => row.run(path, t ? t.kind : base.kind, w, act, twin, written(here), written(kept.get(twin ?? path)), phase, left ? LEFT : OPEN, left);
        if (passable === "other" && !opens(path)) say(why, "take", "WAY");
        else if (here?.kind === -1) say(why, "take", "ODD");
        else if (equal(here, t) && !(twin && nameHere(place(path)) !== basename(path))) say("same", "note");
        else if (equal(here, base) || (twin && equal(here, t))) say(why, "take");
        else if (!base && here && folds && nameHere(place(path)) !== basename(path)) say("both", "take", "NAME");
        else say("both", into.wins ? "take" : "wait");
      }
    });
  };

  const ownAt = (/** @type {string} */ path) => join(staged()[splits(path).key], OWN, splits(path).rel);
  /** Where one that came waits, with the line ends it has here. @param {string} path */
  const waits = (path) => (/** @type {any} */ (came.get(path))?.own ? longPath(ownAt(path)) : under(staged(), path));
  /** Where what is put of one waits: the text both changes were made one in, or what came. @param {any} p */
  const fromOf = (p) => (p.act === "merge" ? longPath(p.merged) : waits(p.path));
  /** One put where the plan has it, what stood there kept. @param {any} p  its row, begun @returns {string}  why it is left, "" where it is put */
  const putOne = (p) => {
    const at = place(p.path);
    const now = /** @type {Here | null} */ (readBack(p.now));
    if (p.act === "keep" || p.act === "note") return "";
    const passable = way(p.path);
    if (passable === "other") return "WAY";
    const row = /** @type {any} */ (came.get(p.path));
    const gone = row.kind === GONE;
    const stands = passable === "folder" ? look(at) : null;
    const seen = still(stands, now);
    if (row.kind === FOLDER) {
      if (stands?.kind === FOLDER) {
        if (p.twin) fs.renameSync(place(p.twin), at);
        return "";
      }
      if (stands && !seen && !into.wins) return "MOVED";
      if (stands) setAside(p, at, seen);
      fs.mkdirSync(at, { recursive: true });
      return "";
    }
    if (gone && now?.kind === FOLDER) {
      // Taken away only where nothing is in it: what is the person's own stays, and its folder with it.
      if (stands?.kind === FOLDER) emptied(at);
      return "";
    }
    const from = fromOf(p);
    const comes = gone ? null : look(from);
    // Put already, before the journal could say so; else what came is not there any more.
    if (!gone && !comes) {
      if (p.state === BEGUN && stands && !seen) return "";
      if (into.wins) throw copyFailure("what came of the project is not here any more", "GONE");
      return "MOVED";
    }
    // Copied from another drive, and cut before what it was copied from went.
    if (comes && stands && !seen && p.state === BEGUN && alike(stands, comes)) {
      removeOne(from);
      return "";
    }
    if (!into.wins && (stands ? !seen : !gone && now && now.kind !== FOLDER && !look(wasAt(p.path)))) return "MOVED";
    const aside = stands && stands.kind !== FOLDER ? setAside(p, at, seen) : "";
    if (stands?.kind === FOLDER && !emptied(at)) return "FOLDER";
    if (gone) return "";
    try {
      fs.mkdirSync(dirname(at), { recursive: true });
      // Windows says nothing of what runs: the mark the file has here stays its own.
      if (!into.marks && process.platform !== "win32" && now?.kind === FILE && comes?.kind === FILE) fs.chmodSync(from, now.mode);
      moved(from, at);
    } catch (e) {
      if (aside) {
        moved(aside, at);
        if (seen) standsAgain(p);
      }
      throw e;
    }
    return "";
  };
  /** Moved there and back, what stands is still the one that was weighed, whatever the drive says of when it was touched. @param {any} p */
  const standsAgain = (p) => {
    const stands = look(place(p.path));
    const now = readBack(p.now);
    if (stands && now) db.prepare("UPDATE plan SET now=? WHERE path=?").run(written({ ...now, mtime: stands.mtime, ctime: stands.ctime }), p.path);
  };
  /** What stands here put out of the way, and kept. @param {any} p @param {string} at @param {boolean} seen  it is what was weighed @returns {string}  where */
  const setAside = (p, at, seen) => {
    let to = wasAt(p.path);
    if (into.wins && seen && p.why !== "both") to = longPath(join(staged()[splits(p.path).key], OLD, splits(p.path).rel));
    else if (into.wins) {
      let as = p.path;
      for (let n = 2; look(wasAt(as)); n++) as = `${p.path} (${n})`;
      to = wasAt(as);
      db.prepare("UPDATE plan SET aside=? WHERE path=?").run(as, p.path);
    }
    fs.mkdirSync(dirname(to), { recursive: true });
    const had = look(to);
    try {
      moved(at, to);
    } catch (e) {
      // Kept on another drive, and what runs from here cannot go: tried again, it is copied again.
      if (!had && look(at) && look(to)) removeOne(to);
      throw e;
    }
    return to;
  };

  /** One taken back. @param {any} p @returns {string}  why it is left as it was put */
  const backOne = (p) => {
    if (p.act === "keep" || p.act === "note") return "";
    const at = place(p.path);
    const now = /** @type {Here | null} */ (readBack(p.now));
    const put = /** @type {Here | null} */ (readBack(p.put));
    if (way(p.path) === "other") return "WAY";
    const stands = look(at);
    const row = /** @type {any} */ (came.get(p.path));
    if (row?.kind === FOLDER && now?.kind === FOLDER) {
      if (p.twin && stands) fs.renameSync(at, place(p.twin));
      return "";
    }
    const own = asideOf(p);
    // Never put out of the way, or back already; else what is put stays, for there is nothing to stand in its place.
    if (now && now.kind !== FOLDER && !own) return alike(stands, now) ? "" : "LOST";
    if (stands && !alike(stands, put)) return alike(stands, now) ? "" : "CHANGED";
    if (!stands && put && p.state === DONE) return "CHANGED";
    if (stands?.kind === FOLDER) {
      // What the person put in it since stays, and the folder with it.
      if (!emptied(at)) return now ? "FOLDER" : "";
    } else if (stands && !(own?.kind === FILE && stands.kind === FILE && !p.twin)) removeOne(at); // a file takes another's place in one step
    if (now?.kind === FOLDER) fs.mkdirSync(at, { recursive: true });
    else if (own) {
      const to = p.twin ? place(p.twin) : at;
      fs.mkdirSync(dirname(to), { recursive: true });
      moved(wasAt(p.path), to);
    }
    return "";
  };
  /** What stood where one was put, as it is kept: none of a folder, which is made again. @param {any} p */
  const asideOf = (p) => {
    const now = readBack(p.now);
    return now && now.kind !== FOLDER ? look(wasAt(p.path)) : null;
  };

  /**
   * After the machine went off: the last renames the journal says were made may never have reached the drive, though
   * every byte that came did before it was named here (landing.js). Such a one is begun again.
   * @param {number} until @returns {boolean}  whether some are not looked at yet
   */
  const lookedAgain = (until) => {
    const had = fact.get("putting") ?? { booted: bootedAt, after: "" };
    if (Math.abs(had.booted - bootedAt) > BOOT_MS) {
      const lot = db.prepare(`SELECT * FROM plan WHERE state IN (${DONE}, ${BACK}) AND act NOT IN ('keep', 'note') AND path>? ORDER BY path LIMIT ${WEIGHED}`);
      const mark = db.prepare("UPDATE plan SET state=? WHERE path=?");
      for (let rows; (rows = /** @type {any[]} */ (lot.all(had.after))).length; ) {
        sure.clear();
        const again = rows.filter((p) => {
          if (way(p.path) === "other") return false;
          const [stands, now, put] = [look(place(p.path)), readBack(p.now), readBack(p.put)];
          const [is, was] = p.state === DONE ? [put, now] : [now, put];
          if (!is) return !!stands && alike(stands, was);
          return !alike(stands, is) && (is.kind === FOLDER ? !stands : !!(p.state === DONE ? look(fromOf(p)) : asideOf(p)));
        });
        had.after = rows[rows.length - 1].path;
        together(() => {
          for (const p of again) {
            mark.run(p.state === DONE ? BEGUN : BACK_BEGUN, p.path);
            if (p.state === DONE && alike(look(place(p.path)), readBack(p.now))) standsAgain(p);
          }
          fact.set("putting", had);
        });
        if (Date.now() > until) return true;
      }
    }
    fact.set("putting", { booted: bootedAt, after: "" });
    return false;
  };

  /**
   * Rows worked a lot at a time, each lot in the journal before and after, until none is left or the slice ends.
   * `from`: the states of those to work; `again`: where one stands that a program holds, till it is tried again.
   * @param {{ from: number[], again: number, begun: number, done: number, left: number, order: string, where: string, until: number, work: (p: any) => string, after: (rows: any[]) => void }} o
   */
  const worked = async ({ from, again: waits, begun: under, done, left, order, where, until, work, after }) => {
    const open = `state IN (${from.join(", ")}) AND round=? AND ${where}`;
    const lot = db.prepare(`SELECT * FROM plan WHERE ${open} ORDER BY ${order} LIMIT ${PUT}`);
    const mark = db.prepare("UPDATE plan SET state=?, put=? WHERE path=?");
    const said = db.prepare("UPDATE plan SET state=?, left=?, round=? WHERE path=?");
    for (let round = 0, any = false; round < ROUNDS; round++) {
      for (let rows; (rows = /** @type {any[]} */ (lot.all(round))).length; any = true) {
        if (any && Date.now() > until) return true;
        sure.clear();
        together(() => {
          for (const p of rows) {
            // How what is put stands is known before it is: one cut short can be told from the person's own.
            if (done === DONE && p.act !== "keep" && p.act !== "note") p.put = written(came.get(p.path)?.kind === GONE ? null : look(fromOf(p))) ?? p.put;
            mark.run(under, p.put, p.path);
          }
        });
        /** @type {{ p: any, why: string, state: number, round: number }[]} */
        const ended = [];
        try {
          for (const p of rows) {
            let why = "";
            let [state, next] = [done, 0];
            try {
              why = work(p);
            } catch (/** @type {any} */ e) {
              if (e?.code === "GONE") throw e;
              if (STOPS.has(e?.code)) throw copyFailure("the drive is full, or takes nothing: what is not put yet waits", e.code === "ENOSPC" || e.code === "EDQUOT" ? "FULL" : "WRITE");
              why = HELD.has(e?.code) ? "HELD" : String(e?.code || e?.message || e);
              const again = why === "HELD" && (into.wins === true || round + 1 < ROUNDS);
              // What stood here is not back in its place: begun it stays, for it to be put, or taken back.
              const bare = !look(place(p.path)) && !!asideOf(p);
              if (again || bare) [state, next] = [bare ? under : waits, again ? round + 1 : ROUNDS];
            }
            ended.push({ p, why, state: why && state === done ? left : state, round: next });
          }
        } finally {
          after(ended.filter((x) => !x.why).map((x) => x.p));
          together(() => ended.forEach((x) => said.run(x.state, x.why || null, x.round, x.p.path)));
        }
      }
      if (db.prepare(`SELECT 1 FROM plan WHERE ${open} LIMIT 1`).get(round + 1)) await sleep(ROUND_MS);
    }
    return false;
  };

  /** Those a program holds still named, to be tried again when the person closed it: where the chat's must be, or nothing stands. */
  const waited = () => {
    const held = `round>=${ROUNDS} AND (state=${OPEN} OR (state IN (${BEGUN}, ${BACK_BEGUN}) AND left IS NOT NULL))`;
    const rows = /** @type {any[]} */ (db.prepare(`SELECT path FROM plan WHERE ${held} ORDER BY path`).all());
    if (!rows.length) return;
    db.exec(`UPDATE plan SET round=0, left=NULL WHERE ${held}`);
    throw heldBy(rows.map((r) => String(r.path)), "it goes on");
  };

  /** A file, and Unity's own beside it, taken as made one of both, where each that both changed was. @param {string} path */
  const joined = (path) =>
    db.prepare(`UPDATE plan SET act=CASE WHEN merged IS NULL THEN 'take' ELSE 'merge' END WHERE open=1 AND state=0 AND (path=?1 OR pair=?1)
      AND NOT EXISTS (SELECT 1 FROM plan x WHERE (x.path=?1 OR x.pair=?1) AND x.why='both' AND x.merged IS NULL)`).run(path);

  return {
    /** A page of the files that came whose line ends nobody has looked at yet. @param {{ after?: string, most: number }} o  `most`: the largest that is looked at */
    unlooked({ after = "", most }) {
      const rows = /** @type {any[]} */ (db.prepare(`SELECT e.path FROM entries e LEFT JOIN own o ON o.path=e.path AND o.came=e.sha WHERE e.path>? AND e.kind=${FILE} AND e.size<=? AND e.sha IS NOT NULL AND o.path IS NULL ORDER BY e.path LIMIT ${WEIGHED}`).all(after, most));
      return { paths: rows.map((r) => String(r.path)).filter((p) => into.roots[splits(p).key]), next: rows.length === WEIGHED ? rows[rows.length - 1].path : "" };
    },
    /** The files that came by a name, in whatever folder, and where each waits; null for one that is gone there. @param {{ name: string }} o */
    named({ name }) {
      const rows = /** @type {any[]} */ (db.prepare(`SELECT path, kind FROM entries WHERE kind IN (${FILE}, ${GONE}) AND substr(path, -length(?1))=?1`).all(`/${name}`));
      return { files: rows.map((r) => ({ path: String(r.path), at: r.kind === FILE ? under(staged(), r.path) : null })) };
    },
    /** Those written as the git here writes them (core/line-ends.js), beside what came; the others stay as they are. @param {{ paths: string[], rules: Record<string, import("../../core/line-ends.js").Rule>, start?: boolean }} o  `start`: what was written before is let go of, for it all came anew */
    async owned({ paths, rules, start = false }) {
      if (start) db.exec("DELETE FROM own");
      const row = db.prepare("SELECT size, mtime, mode, sha FROM entries WHERE path=? AND kind=0");
      const said = db.prepare("INSERT OR REPLACE INTO own VALUES(?,?,?,?)");
      const files = paths.map((path) => ({ path, .../** @type {any} */ (row.get(path)) }));
      const changes = files.filter((f) => rules[f.path]).map((f) => ({ ...f, at: join(staged()[splits(f.path).key], splits(f.path).rel), to: ownAt(f.path), rule: rules[f.path] }));
      const lots = [];
      for (let i = 0; i < changes.length; i += HANDFUL) lots.push(changes.slice(i, i + HANDFUL));
      const made = new Map((await Promise.all(lots.map((lot) => hands.do({ op: "ends", unit: UNIT_BYTES, files: lot, flush: true })))).flatMap((o) => o.files.map((/** @type {any} */ f) => [f.path, f])));
      together(() => files.forEach((f) => said.run(f.path, f.sha, made.get(f.path)?.size ?? f.size, made.get(f.path)?.sha ?? null)));
      return {};
    },
    /**
     * Everything that came weighed against what stands here, a slice at a time: `after`, where the answer before said to
     * go on. Nothing is changed. `anew`: it came once more, and what was put of it before is what stands here.
     * @param {{ after?: string, anew?: boolean }} [o]
     */
    async weigh({ after = "", anew = false } = {}) {
      if (begun() && !anew) throw copyFailure("what came is being put in place already", "BEGUN");
      if (!after) {
        db.exec("DELETE FROM plan; DELETE FROM folds;");
        if (folds) {
          db.function("folded", { deterministic: true }, (/** @type {any} */ p) => foldedPath(String(p)));
          db.exec("INSERT OR IGNORE INTO folds SELECT folded(path), path, kind=3 FROM entries");
        }
      }
      const until = Date.now() + sliceMs;
      const q = db.prepare(`SELECT path, kind, size, mtime, mode, target, sha FROM ${CAME} WHERE path>? ORDER BY path LIMIT ?`);
      for (let rows; (rows = /** @type {any[]} */ (q.all(after, WEIGHED))).length; ) {
        await weighed(rows.filter((r) => into.roots[splits(r.path).key])); // what comes beside the project's folders is no part of it
        after = rows[rows.length - 1].path;
        if (Date.now() > until) return { after };
      }
      together(() => {
        // Unity's own file beside another goes the way that one goes.
        const live = "act IN ('take', 'wait') AND state=0";
        db.exec(`UPDATE plan SET pair=substr(path, 1, length(path)-5) WHERE path LIKE '%.meta' AND ${live}
          AND EXISTS (SELECT 1 FROM plan x WHERE x.path=substr(plan.path, 1, length(plan.path)-5) AND x.act IN ('take', 'wait') AND x.state=0 AND 'wait' IN (plan.act, x.act))`);
        db.exec("UPDATE plan SET act='wait' WHERE pair IS NOT NULL OR path IN (SELECT pair FROM plan WHERE pair IS NOT NULL)");
        db.exec("UPDATE plan SET open=1 WHERE act='wait'");
      });
      return { after: null };
    },
    /** What was not put, by its path. */
    left: () => /** @type {any[]} */ (db.prepare(`SELECT path FROM plan WHERE state=${LEFT} ORDER BY path`).all()).map((r) => String(r.path)),
    /** Those of some files that came where none stood. @param {string[]} paths */
    made(paths) {
      const q = db.prepare(`SELECT 1 FROM plan WHERE path=? AND kind=${FILE} AND act='take' AND now IS NULL AND state=${DONE}`);
      return paths.filter((p) => q.get(p));
    },
    /** What the plan comes to: files by what is done with them, and why some are left. */
    summary() {
      const files = "kind<>1 AND act<>'note'";
      const counts = (/** @type {string} */ sql) => Object.fromEntries(/** @type {any[]} */ (db.prepare(sql).all()).map((r) => [r.k, Number(r.n)]));
      const one = (/** @type {string} */ sql) => Number(/** @type {any} */ (db.prepare(sql).get()).n);
      return {
        begun: begun(),
        /** Files both changed whose changes were made one. */
        merged: one("SELECT count(*) n FROM plan WHERE act='merge'"),
        /** By what happened there, those nobody has to say anything of. */
        plain: counts(`SELECT why k, count(*) n FROM plan WHERE ${files} AND open=0 AND state<>${LEFT} GROUP BY why`),
        /** Those the person says which of, by what was said. */
        open: counts(`SELECT act k, count(*) n FROM plan WHERE open=1 AND pair IS NULL GROUP BY act`),
        states: counts(`SELECT CASE state WHEN ${OPEN} THEN act WHEN ${BEGUN} THEN 'begun' WHEN ${DONE} THEN 'put' WHEN ${LEFT} THEN 'left' WHEN ${BACK_BEGUN} THEN 'begun' WHEN ${BACK} THEN 'back' ELSE 'stays' END k, count(*) n FROM plan WHERE ${files} AND act<>'keep' GROUP BY k`),
        bytes: one(`SELECT coalesce(sum(e.size), 0) n FROM plan p JOIN ${CAME} e ON e.path=p.path WHERE p.act='take' AND p.state=0`),
        left: /** @type {any[]} */ (db.prepare(`SELECT path, left why FROM plan WHERE left IS NOT NULL ORDER BY path LIMIT ${PAGE}`).all()).map((r) => ({ path: r.path, why: r.why })),
        /** This machine's own that the other's took the place of, where the chat's is taken: by where they are kept. */
        aside: { files: one("SELECT count(*) n FROM plan WHERE aside IS NOT NULL"), paths: /** @type {any[]} */ (db.prepare(`SELECT aside FROM plan WHERE aside IS NOT NULL ORDER BY path LIMIT ${PAGE}`).all()).map((r) => String(r.aside)) },
      };
    },
    /**
     * A page of the plan's files. `of`: "open", the ones the person says which of, or what happened there.
     * @param {{ of: string, after?: string }} o @returns {{ files: Listed[], next: string }}
     */
    page({ of, after = "" }) {
      const rows = /** @type {any[]} */ (db.prepare(`SELECT p.path, p.why, p.act, p.open, p.now, e.kind, e.size, e.mtime, EXISTS (SELECT 1 FROM plan x WHERE x.pair=p.path) meta, EXISTS (SELECT 1 FROM plan x WHERE (x.path=p.path OR x.pair=p.path) AND x.merged IS NOT NULL) merged FROM plan p JOIN ${CAME} e ON e.path=p.path
        WHERE p.path>? AND p.pair IS NULL AND ${of === "open" ? "p.open=1" : "p.open=0 AND p.kind<>1 AND p.why=? AND p.state<>3"} ORDER BY p.path LIMIT ${PAGE}`).all(...(of === "open" ? [after] : [after, of])));
      return {
        files: rows.map((r) => {
          const now = readBack(r.now);
          return { path: r.path, why: r.why, act: r.act, open: r.open === 1, meta: r.meta === 1, merged: r.merged === 1, there: r.kind === GONE ? null : { size: r.size, mtime: r.mtime }, here: now ? { size: now.size, mtime: now.mtime } : null };
        }),
        next: rows.length === PAGE ? rows[rows.length - 1].path : "",
      };
    },
    /**
     * Files both changed whose texts may be made one: each with the hash it had as it went, a page after a path.
     * @param {{ after?: string, most: number }} o  `most`: the largest text
     */
    texts({ after = "", most }) {
      const rows = /** @type {any[]} */ (db.prepare(`SELECT p.path, p.now, p.base FROM plan p JOIN ${CAME} e ON e.path=p.path WHERE p.path>? AND p.why='both' AND p.open=1 AND p.state=0 AND e.kind=0 AND e.size<=? ORDER BY p.path LIMIT ${PAGE}`).all(after, most));
      return {
        files: rows.flatMap((r) => {
          const [now, base] = [readBack(r.now), readBack(r.base)];
          return now?.kind === FILE && base?.kind === FILE && now.size <= most && base.sha ? [{ path: r.path, sha: base.sha.toString("hex"), here: place(r.path), there: waits(r.path) }] : [];
        }),
        next: rows.length === PAGE ? rows[rows.length - 1].path : "",
      };
    },
    /** The text both changes were made one in (`file`), which is what is taken unless the person says otherwise. @param {{ path: string, file: string }} o */
    merged({ path, file }) {
      flushed(longPath(file));
      db.prepare("UPDATE plan SET merged=? WHERE path=? AND open=1 AND state=0").run(file, path);
      joined(/** @type {any} */ (db.prepare("SELECT coalesce(pair, path) g FROM plan WHERE path=?").get(path))?.g ?? path);
      return {};
    },
    /** What the person says of files both changed: one, or all. @param {{ path?: string, act: Choice }} o */
    choose({ path, act }) {
      if (!["take", "keep", "merge", "wait"].includes(act) || (act === "merge" && path == null)) throw copyFailure("no such choice", "BAD");
      if (act === "merge") joined(String(path));
      else if (path == null) db.prepare("UPDATE plan SET act=? WHERE open=1 AND state=0").run(act);
      else db.prepare("UPDATE plan SET act=? WHERE open=1 AND state=0 AND (path=? OR pair=?)").run(act, path, path);
      return {};
    },
    /**
     * Whether what stands here can make way for all the plan takes, a slice at a time: there is room to keep what is
     * kept, and no program holds one of the files. Nothing is changed. @param {{ after?: string }} [o]
     */
    able({ after = "" } = {}) {
      if (!after) roomFor(db, into);
      const until = Date.now() + sliceMs;
      /** @type {string[]} */
      const held = [];
      const q = db.prepare(`SELECT path FROM plan WHERE path>? AND state=${OPEN} AND act='take' AND now IS NOT NULL ORDER BY path LIMIT ${PUT}`);
      for (let rows; (rows = /** @type {any[]} */ (q.all(after))).length; ) {
        for (const { path } of rows) {
          const at = place(path);
          const stands = look(at);
          if (!stands || stands.kind === FOLDER) continue;
          try {
            fs.renameSync(at, at); // changes nothing, and is refused as the real one would be
          } catch (/** @type {any} */ e) {
            if (HELD.has(e?.code)) held.push(path);
          }
        }
        after = rows[rows.length - 1].path;
        if (Date.now() > until && !held.length) return { after };
      }
      if (held.length) throw heldBy(held, "try again");
      return { after: null };
    },
    /**
     * What the plan takes, put in place a slice at a time: what is gone there first, then the folders left empty by it,
     * then the rest from the top down. What waits for the person's word stays as it is here. @returns {Promise<{ more: boolean }>}
     */
    async put() {
      const until = Date.now() + sliceMs;
      db.exec("PRAGMA synchronous=FULL");
      try {
        if (lookedAgain(until)) return { more: true };
        roomFor(db, into);
        const steps = [["phase=1", "path"], ["phase=2", "path DESC"], ["phase=3", "path"]];
        for (const [phase, order] of steps) {
          const more = await worked({
            from: [OPEN, BEGUN], again: OPEN, begun: BEGUN, done: DONE, left: LEFT, order, where: `act<>'wait' AND ${phase}`, until, work: putOne,
            // How it stands there is what both changed from now on, whether it was taken, or not wanted.
            after: (rows) => kept.set(rows.flatMap((p) => {
              const t = /** @type {any} */ (came.get(p.path));
              const none = { kind: GONE, size: 0, mtime: 0, mode: 0, target: null, sha: null, brought: 1 };
              return [{ path: p.path, now: t.kind === GONE ? none : { ...t, brought: 1, ...(t.own ? { theirs: { size: t.cameSize, sha: t.cameSha } } : {}) } }, ...(p.twin ? [{ path: p.twin, now: none }] : [])];
            })),
          });
          if (more) return { more };
          waited();
        }
        Object.values(into.roots).forEach(renamesKept);
      } finally {
        db.exec("PRAGMA synchronous=NORMAL");
      }
      return { more: false };
    },
    /** All that was put taken back, one cut short too, but what changed here since. @returns {Promise<{ more: boolean }>} */
    async undo() {
      const until = Date.now() + sliceMs;
      db.exec("PRAGMA synchronous=FULL");
      try {
        if (lookedAgain(until)) return { more: true };
        const steps = [["phase=3", "path DESC"], ["phase=2", "path"], ["phase=1", "path"]];
        for (const [phase, order] of steps) {
          const more = await worked({
            from: [DONE, BEGUN, BACK_BEGUN], again: BACK_BEGUN, begun: BACK_BEGUN, done: BACK, left: BACK_LEFT, order, where: phase, until, work: backOne,
            after: (rows) => kept.set(rows.flatMap((p) => {
              const base = readBack(p.base);
              return p.twin ? [{ path: p.path, now: null }, { path: p.twin, now: base }] : [{ path: p.path, now: base }];
            })),
          });
          if (more) return { more };
          waited();
        }
        Object.values(into.roots).forEach(renamesKept);
      } finally {
        db.exec("PRAGMA synchronous=NORMAL");
      }
      return { more: false };
    },
    close: () => kept.close(),
  };
}

/** @typedef {ReturnType<typeof createPutting>} Putting */

/** @param {string[]} paths @param {string} then */
const heldBy = (paths, then) => copyFailure(`a program holds ${paths.length === 1 ? paths[0] : `${paths.length} files, ${paths[0]} the first`}: close it, and ${then}`, "HELD", paths.map((path) => ({ path, why: "a program holds it" })));

/** Refused where what stands here has no room to be kept in. @param {import("node:sqlite").DatabaseSync} db @param {Into} into */
function roomFor(db, into) {
  /** The folder there is, at or above one. @param {string} p @returns {string} */
  const stands = (p) => (fs.existsSync(longPath(p)) ? p : stands(dirname(p)));
  const was = stands(into.was);
  const drive = fs.statSync(longPath(was)).dev;
  let needs = 0;
  for (const [key, folder] of Object.entries(into.roots)) {
    if (fs.statSync(longPath(stands(folder))).dev === drive) continue;
    needs += Number(/** @type {any} */ (db.prepare(`SELECT coalesce(sum(json_extract(now, '$.size')), 0) n FROM plan WHERE state=${OPEN} AND act IN ('take', 'merge') AND ${into.wins ? "why='both'" : "1"} AND path>? AND path<?`).get(`${key}/`, `${key}0`)).n);
  }
  const free = needs ? fs.statfsSync(was) : null;
  if (free && free.bavail * free.bsize < needs * 1.05) throw copyFailure("there is no room to keep the files that stand here now: make room on the drive Filament keeps its data on", "FULL");
}
