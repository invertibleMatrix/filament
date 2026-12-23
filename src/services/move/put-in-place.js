// @ts-check
// What changed on the machine a project went to, put in the project here (landing.js holds it beside, whole and
// hashed). Three looks decide each file: as it went (kept-list.js), as it is there, as it is here. One this machine did
// not touch since takes the other's; one both changed waits for the person; one that is the same already is left. The
// file that stood here is kept in a folder of the transfer's own first, so all of it can be taken back; each step is in
// the journal before it is made, so one cut short is gone on with.
//
// A chat that comes back brings its project with it (`wins`): nobody is asked then. Where both changed a file the chat's
// is taken, and the one that stood here is kept; a file another program holds is waited for, never left out.
import * as fs from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { UNIT_BYTES, copyFailure, foldedPath, foldsNames } from "../../core/move-wire.js";
import { removeEmptyDirSync } from "../../files/remove-tree.js";
import { asItWas, marksAsWere, openKept } from "./kept-list.js";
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
/** What says another program holds a file, or this account may not touch it. */
const HELD = new Set(["EBUSY", "EPERM", "EACCES", "ETXTBSY"]);
/** What ends the work whatever file it was on. */
const STOPS = new Set(["ENOSPC", "EDQUOT", "EROFS", "EIO"]);
/** Where a file that is nobody's any more waits to go with what came: beside it, for one a program runs can be renamed alone. */
const OLD = ".filament-old";

/** Where one stands: not begun, begun, put, left as it is here; being taken back, taken back, left as it was put. */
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
 * @param {{ db: import("node:sqlite").DatabaseSync, hands: ReturnType<typeof import("./disk-hands.js").createHands>, staged: () => Record<string, string>, sliceMs: number, into: Into }} o
 *   `db`: the landing's journal; `staged`: each root's folder with what came
 */
export function createPutting({ db, hands, staged, sliceMs, into }) {
  db.exec(`CREATE TABLE IF NOT EXISTS plan(path TEXT PRIMARY KEY, kind INTEGER, why TEXT, act TEXT, open INTEGER NOT NULL DEFAULT 0, pair TEXT, twin TEXT, now TEXT, base TEXT, merged TEXT, phase INTEGER,
      state INTEGER NOT NULL DEFAULT 0, round INTEGER NOT NULL DEFAULT 0, put TEXT, left TEXT, aside TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS folds(f TEXT, path TEXT, gone INTEGER, PRIMARY KEY(f, path)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS steps ON plan(state, phase, path);`);
  const kept = openKept(into.kept, { write: true });
  const folds = foldsNames(process.platform);
  const splits = (/** @type {string} */ path) => ({ key: path.slice(0, path.indexOf("/")), rel: path.slice(path.indexOf("/") + 1) });
  const under = (/** @type {Record<string, string>} */ roots, /** @type {string} */ path) => longPath(join(roots[splits(path).key], splits(path).rel));
  const place = (/** @type {string} */ path) => under(into.roots, path);
  const wasAt = (/** @type {string} */ path) => longPath(join(into.was, path));
  const came = db.prepare("SELECT kind, size, mtime, mode, target, sha FROM entries WHERE path=?");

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
  const alike = (a, b) => (!a || !b ? !a && !b : a.kind === b.kind && (a.kind === FOLDER || (a.size === b.size && Math.abs(a.mtime - b.mtime) <= 2 && a.target === b.target)));
  /** Whether it was not touched either. @param {Here | null} a @param {Here | null} b */
  const still = (a, b) => alike(a, b) && (!a || !b || a.kind === FOLDER || (a.mtime === b.mtime && a.ctime === b.ctime));

  /** Whether the putting was begun: the plan stands then. */
  const begun = () => Boolean(db.prepare("SELECT 1 FROM plan WHERE state>0 LIMIT 1").get());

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
      // By its size and time it is as it went: its bytes need no reading.
      if (base?.kind === FILE && asItWas(base, here) && (!into.marks || marksAsWere(base.mode, here.mode))) here.sha = base.sha;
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
    const from = p.act === "merge" ? longPath(p.merged) : under(staged(), p.path);
    const comes = gone ? null : look(from);
    // Put already, before the journal could say so; else what came is not there any more.
    if (!gone && !comes) {
      if (p.state === BEGUN && stands && !seen) return "";
      if (into.wins) throw copyFailure("what came of the project is not here any more", "GONE");
      return "MOVED";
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
      if (aside) moved(aside, at);
      throw e;
    }
    return "";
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
    moved(at, to);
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
    const back = !now || now.kind === FOLDER ? null : look(wasAt(p.path));
    if (stands && !alike(stands, put)) return p.state === BACK_BEGUN && !back && alike(stands, now) ? "" : "CHANGED";
    if (!stands && put && p.state === DONE) return "CHANGED";
    if (stands?.kind === FOLDER) {
      if (now?.kind === FOLDER) return "";
      // What the person put in it since stays, and the folder with it.
      if (!emptied(at)) return now ? "FOLDER" : "";
    } else if (stands) removeOne(at);
    if (now?.kind === FOLDER) fs.mkdirSync(at, { recursive: true });
    else if (back) {
      const to = p.twin ? place(p.twin) : at;
      fs.mkdirSync(dirname(to), { recursive: true });
      moved(wasAt(p.path), to);
    }
    return "";
  };

  /**
   * Rows worked a lot at a time, each lot in the journal before and after, until none is left or the slice ends.
   * @param {{ from: number, begun: number, done: number, left: number, order: string, where?: string, work: (p: any) => string, after: (rows: any[]) => void }} o
   */
  const worked = async ({ from, begun: under, done, left, order, where = "1", work, after }) => {
    const until = Date.now() + sliceMs;
    const lot = db.prepare(`SELECT * FROM plan WHERE state IN (${from}, ${under}) AND round=? AND ${where} ORDER BY ${order} LIMIT ${PUT}`);
    const mark = db.prepare("UPDATE plan SET state=? WHERE path=?");
    const said = db.prepare("UPDATE plan SET state=?, left=?, put=?, round=? WHERE path=?");
    for (let round = 0; round < ROUNDS; round++) {
      for (let rows; (rows = /** @type {any[]} */ (lot.all(round))).length; ) {
        if (Date.now() > until) return true;
        sure.clear();
        together(() => rows.forEach((p) => mark.run(under, p.path)));
        /** @type {{ p: any, why: string, put: string | null, again: boolean }[]} */
        const ended = [];
        try {
          for (const p of rows) {
            let why = "";
            let again = false;
            try {
              why = work(p);
            } catch (/** @type {any} */ e) {
              if (e?.code === "GONE") throw e;
              if (STOPS.has(e?.code)) throw copyFailure("the drive is full, or takes nothing: what is not put yet waits", e.code === "ENOSPC" || e.code === "EDQUOT" ? "FULL" : "WRITE");
              why = HELD.has(e?.code) ? "HELD" : String(e?.code || e?.message || e);
              again = why === "HELD" && (into.wins === true || round + 1 < ROUNDS);
            }
            ended.push({ p, why, put: !why && done === DONE ? written(look(place(p.path))) : p.put, again });
          }
        } finally {
          after(ended.filter((x) => !x.why).map((x) => x.p));
          together(() => ended.forEach((x) => said.run(x.again ? from : x.why ? left : done, x.why || null, x.put, x.again ? round + 1 : 0, x.p.path)));
        }
      }
      if (db.prepare(`SELECT 1 FROM plan WHERE state=${from} AND round=? LIMIT 1`).get(round + 1)) await sleep(ROUND_MS);
    }
    return false;
  };

  /** Those a program holds still named, to be tried again when the person closed it. */
  const waited = () => {
    const rows = /** @type {any[]} */ (db.prepare(`SELECT path FROM plan WHERE state=${OPEN} AND round>=${ROUNDS} ORDER BY path`).all());
    if (!rows.length) return;
    db.exec(`UPDATE plan SET round=0 WHERE state=${OPEN}`);
    throw heldBy(rows.map((r) => String(r.path)), "it goes on");
  };

  /** A file, and Unity's own beside it, taken as made one of both, where each that both changed was. @param {string} path */
  const joined = (path) =>
    db.prepare(`UPDATE plan SET act=CASE WHEN merged IS NULL THEN 'take' ELSE 'merge' END WHERE open=1 AND state=0 AND (path=?1 OR pair=?1)
      AND NOT EXISTS (SELECT 1 FROM plan x WHERE (x.path=?1 OR x.pair=?1) AND x.why='both' AND x.merged IS NULL)`).run(path);

  return {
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
      const q = db.prepare("SELECT path, kind, size, mtime, mode, target, sha FROM entries WHERE path>? ORDER BY path LIMIT ?");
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
        bytes: one(`SELECT coalesce(sum(e.size), 0) n FROM plan p JOIN entries e ON e.path=p.path WHERE p.act='take' AND p.state=0`),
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
      const rows = /** @type {any[]} */ (db.prepare(`SELECT p.path, p.why, p.act, p.open, p.now, e.kind, e.size, e.mtime, EXISTS (SELECT 1 FROM plan x WHERE x.pair=p.path) meta, EXISTS (SELECT 1 FROM plan x WHERE (x.path=p.path OR x.pair=p.path) AND x.merged IS NOT NULL) merged FROM plan p JOIN entries e ON e.path=p.path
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
      const rows = /** @type {any[]} */ (db.prepare(`SELECT p.path, p.now, p.base FROM plan p JOIN entries e ON e.path=p.path WHERE p.path>? AND p.why='both' AND p.open=1 AND p.state=0 AND e.kind=0 AND e.size<=? ORDER BY p.path LIMIT ${PAGE}`).all(after, most));
      return {
        files: rows.flatMap((r) => {
          const [now, base] = [readBack(r.now), readBack(r.base)];
          return now?.kind === FILE && base?.kind === FILE && now.size <= most && base.sha ? [{ path: r.path, sha: base.sha.toString("hex"), here: place(r.path), there: under(staged(), r.path) }] : [];
        }),
        next: rows.length === PAGE ? rows[rows.length - 1].path : "",
      };
    },
    /** The text both changes were made one in (`file`), which is what is taken unless the person says otherwise. @param {{ path: string, file: string }} o */
    merged({ path, file }) {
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
      roomFor(db, into);
      db.exec("PRAGMA synchronous=FULL");
      try {
        const steps = [["phase=1", "path"], ["phase=2", "path DESC"], ["phase=3", "path"]];
        for (const [phase, order] of steps) {
          const more = await worked({
            from: OPEN, begun: BEGUN, done: DONE, left: LEFT, order, where: `act<>'wait' AND ${phase}`, work: putOne,
            // How it stands there is what both changed from now on, whether it was taken, or not wanted.
            after: (rows) => kept.set(rows.flatMap((p) => {
              const t = /** @type {any} */ (came.get(p.path));
              const none = { kind: GONE, size: 0, mtime: 0, mode: 0, target: null, sha: null, brought: 1 };
              return [{ path: p.path, now: t.kind === GONE ? none : { ...t, brought: 1 } }, ...(p.twin ? [{ path: p.twin, now: none }] : [])];
            })),
          });
          if (more) return { more };
          if (into.wins) waited();
        }
      } finally {
        db.exec("PRAGMA synchronous=NORMAL");
      }
      return { more: false };
    },
    /** All that was put taken back, but what changed here since. @returns {Promise<{ more: boolean }>} */
    async undo() {
      db.exec("PRAGMA synchronous=FULL");
      try {
        const steps = [["phase=3", "path DESC"], ["phase=2", "path"], ["phase=1", "path"]];
        for (const [phase, order] of steps) {
          const more = await worked({
            from: DONE, begun: BACK_BEGUN, done: BACK, left: BACK_LEFT, order, where: phase, work: backOne,
            after: (rows) => kept.set(rows.flatMap((p) => {
              const base = readBack(p.base);
              return p.twin ? [{ path: p.path, now: null }, { path: p.twin, now: base }] : [{ path: p.path, now: base }];
            })),
          });
          if (more) return { more };
        }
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

/** A folder taken away where nothing is in it: whether it was. @param {string} at */
function emptied(at) {
  try {
    removeEmptyDirSync(at);
    return true;
  } catch (/** @type {any} */ e) {
    if (e?.code === "ENOTEMPTY" || e?.code === "EEXIST") return false;
    throw e;
  }
}

/** A name as the folder has it, whatever its case was asked in. @param {string} at */
function nameHere(at) {
  const asked = basename(at);
  try {
    const names = fs.readdirSync(dirname(at));
    return names.includes(asked) ? asked : (names.find((n) => foldedPath(n) === foldedPath(asked)) ?? asked);
  } catch {
    return asked;
  }
}

/** A file or link taken away, read-only or not. @param {string} at */
function removeOne(at) {
  try {
    fs.unlinkSync(at);
  } catch (/** @type {any} */ e) {
    if (e?.code !== "EPERM" && e?.code !== "EACCES") throw e;
    fs.chmodSync(at, 0o600);
    fs.unlinkSync(at);
  }
}

/** One moved, whole or not at all, to another drive too. @param {string} from @param {string} to */
function moved(from, to) {
  try {
    return fs.renameSync(from, to);
  } catch (/** @type {any} */ e) {
    if (e?.code !== "EXDEV") throw e;
  }
  const st = fs.lstatSync(from);
  if (st.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(from), to);
  else {
    const part = `${to}.filament-part`;
    fs.copyFileSync(from, part);
    fs.utimesSync(part, st.atimeMs / 1000, st.mtimeMs / 1000);
    fs.renameSync(part, to);
  }
  removeOne(from);
}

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
