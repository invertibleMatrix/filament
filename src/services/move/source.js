// @ts-check
// The side of a copy that has the files (copier.js): the folders read into a list on disk (scan.js), a page of it at a
// time, the bytes of each unit asked for, and one digest of the whole. The list is a small database of the transfer's
// own, so a scan again knows what stands as it did, and a restart goes on from it. Nothing here writes in the folders.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, statSync } from "node:fs";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PACK_FILES, ROWS_CHARS, ROWS_PAGE, UNIT_BYTES, copyFailure, foldedPath, foldsNames, isWirePath, nameTrouble } from "../../core/move-wire.js";
import { IGNORED, MISSED, madeAgain } from "../../core/stays-behind.js";
import { createHands } from "./disk-hands.js";
import { keepList, marksAsWere, readNow, readOf, untouched } from "./kept-list.js";
import { FILE, FOLDER, GONE, LINK, longPath, scanRoots } from "./scan.js";

/** How many threads read. */
const READERS = 6;
/** How many of what stays, and of what cannot go, a summary names. */
const NAMED_MOST = 500;
/** …and of what git ignores: a log beside each file may be thousands. */
const IGNORED_MOST = 50;
/** How often the folders are read again for a file that was away for a moment. */
const LOOKS = 3;
/** How many files a hand hashes in one call. */
const HANDFUL = 64;
/** How many rows of a list are looked through at a time. */
const LOT = 2000;
/** Those of the list this copy sends itself: what git brings (scan.js `byGit`) is on it, to be known by later. */
const COPIED = "path NOT IN (SELECT path FROM tracked)";

/**
 * @param {{ file: string, readers?: number }} o  `file`: the list's database
 */
export function createSource({ file, readers = READERS }) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS entries(path TEXT PRIMARY KEY, kind INTEGER, size INTEGER, mtime REAL, ctime REAL, mode INTEGER, target TEXT, sha BLOB, seen INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS stays(path TEXT PRIMARY KEY, kind TEXT, why TEXT, folder INTEGER, files INTEGER, bytes INTEGER, seen INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS troubles(path TEXT PRIMARY KEY, why TEXT, seen INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS blocks(path TEXT, i INTEGER, sha BLOB, PRIMARY KEY(path, i)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS facts(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS repositories(path TEXT PRIMARY KEY, seen INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS tracked(path TEXT PRIMARY KEY, seen INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS known(path TEXT PRIMARY KEY, kind INTEGER, size INTEGER, mtime REAL, mode INTEGER, target TEXT, sha BLOB) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS stood(path TEXT PRIMARY KEY, seen INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS doubt(path TEXT PRIMARY KEY, size INTEGER, mtime REAL, ctime REAL, same INTEGER, seen INTEGER) WITHOUT ROWID;`);
  const hands = createHands("read", readers);
  const fact = {
    get: (/** @type {string} */ k) => JSON.parse(String(/** @type {any} */ (db.prepare("SELECT v FROM facts WHERE k=?").get(k))?.v ?? "null")),
    set: (/** @type {string} */ k, /** @type {any} */ v) => void db.prepare("INSERT OR REPLACE INTO facts VALUES(?,?)").run(k, JSON.stringify(v)),
  };
  /** Each root's folder, by its key. @type {Record<string, string>} */
  let roots = fact.get("roots") ?? {};
  let pass = Number(fact.get("pass")) || 0;
  /** How far the scan under way is, for its asker. */
  let reading = { files: 0, bytes: 0 };
  const at = (/** @type {string} */ path) => join(roots[path.slice(0, path.indexOf("/"))], path.slice(path.indexOf("/") + 1));

  /** Writes gathered into one transaction, so a million rows are not a million of them. @param {number} most */
  const gathered = (most = 1000) => {
    let n = 0;
    return {
      /** @param {() => void} fn */
      add(fn) {
        if (!n++) db.exec("BEGIN");
        fn();
        if (n >= most) this.end();
      },
      end() {
        if (n) db.exec("COMMIT");
        n = 0;
      },
    };
  };
  /**
   * What goes and the other machine cannot hold, each with why: the first of them, and how many more. SQLite does the
   * sorting, so a million paths are not held here. @param {string} platform @param {boolean} links @param {number} [most]
   */
  const namesAmiss = (platform, links, most = NAMED_MOST) => {
    /** @type {{ path: string, why: string }[]} */
    const names = [];
    let more = 0;
    const say = (/** @type {string} */ path, /** @type {string} */ why) => (names.length < most ? void names.push({ path, why }) : void more++);
    const last = (/** @type {string} */ path) => path.slice(path.lastIndexOf("/") + 1);
    for (const { path, kind, mode } of /** @type {Iterable<any>} */ (db.prepare("SELECT path, kind, mode FROM entries WHERE kind<>3 ORDER BY path").iterate())) {
      const why = nameTrouble(last(path), platform) || (!links && kind === LINK && mode !== 1 ? "it is a link to a file, which Windows lets this account make only in its Developer Mode" : "");
      if (why) say(path, why);
    }
    if (foldsNames(platform)) {
      db.function("folded", { deterministic: true }, (/** @type {any} */ p) => foldedPath(String(p)));
      // Two folders told apart by case alone clash once, not each file they both hold.
      const clash = new Set();
      for (const { f, first, path } of /** @type {Iterable<any>} */ (db.prepare(`WITH e AS MATERIALIZED (SELECT path, folded(path) f FROM entries WHERE kind<>3), c AS (SELECT f, min(path) first FROM e GROUP BY f HAVING count(*)>1)
        SELECT e.f, c.first, e.path FROM e JOIN c ON c.f=e.f WHERE e.path<>c.first ORDER BY e.f, e.path`).iterate())) {
        clash.add(f);
        if (!clash.has(f.slice(0, f.lastIndexOf("/")))) say(path, `that machine takes ${last(path)} and ${last(first)} for one name`);
      }
    }
    return { names, more };
  };
  /** Files without a hash of this reading, one the pack or the block read gives. */
  const setSha = db.prepare("UPDATE entries SET sha=? WHERE path=? AND kind=0 AND size=? AND mtime=?");

  /** Files read for their hash alone, in lots the hands take at once. @param {{ path: string, size: number, mtime: number }[]} rows @param {(f: any) => void} each  one read */
  const hashes = async (rows, each) => {
    const files = rows.map((r) => ({ ...r, at: at(r.path) }));
    const lots = files.filter((f) => f.size > UNIT_BYTES).map((f) => [f]);
    const small = files.filter((f) => f.size <= UNIT_BYTES);
    for (let i = 0; i < small.length; i += HANDFUL) lots.push(small.slice(i, i + HANDFUL));
    const keep = gathered();
    for (const out of await Promise.all(lots.map((lot) => hands.do({ op: "hash", unit: UNIT_BYTES, files: lot })))) for (const f of out.files) keep.add(() => each(f));
    keep.end();
  };

  /** Whether a path of the list has something on the disk, under that very name, for as long as one lot of them is asked about. */
  const standsHere = () => {
    const name = foldsNames(process.platform);
    if (name) {
      db.function("folded", { deterministic: true }, (/** @type {any} */ p) => foldedPath(String(p)));
      db.exec("DROP TABLE IF EXISTS temp.named");
    }
    let named = false;
    /** A name whose case alone changed is another one, which the reading saw. @param {string} path */
    const asAnother = (path) => {
      if (!name) return false;
      if (!named) db.exec("CREATE TEMP TABLE named AS SELECT folded(path) f FROM stood; CREATE INDEX temp.nameds ON named(f)");
      named = true;
      return Boolean(db.prepare("SELECT 1 FROM temp.named WHERE f=folded(?) LIMIT 1").get(path));
    };
    const look = (/** @type {string} */ path) => {
      try {
        return lstatSync(longPath(at(path)), { throwIfNoEntry: false }) ?? null;
      } catch {
        return undefined; // it does not say: that is not gone
      }
    };
    /** @type {Map<string, boolean>} */
    const folders = new Map();
    /** @param {string} path @returns {boolean} */
    const isFolder = (path) => {
      if (!path.includes("/")) return true;
      const had = folders.get(path);
      if (had != null) return had;
      const is = isFolder(path.slice(0, path.lastIndexOf("/"))) && look(path)?.isDirectory() === true;
      folders.set(path, is);
      return is;
    };
    return (/** @type {string} */ path) => isFolder(path.slice(0, path.lastIndexOf("/"))) && look(path) !== null && !asAnother(path);
  };

  /** The list of what the project was as it came, open beside this one; and whether all that changed must go. */
  let beside = "";
  let every = false;
  /**
   * What the folders were as this project came to this machine (kept-list.js), with what the other machine knows since
   * (`known`) over it: a reading by it lists what changed alone. @param {Since} since
   */
  const against = (since) => {
    if (beside !== since.file) {
      if (beside) db.exec("DETACH was");
      beside = "";
      if (!existsSync(since.file)) throw copyFailure("what the project was as it came is not kept there any more", "NO_LIST");
      db.prepare("ATTACH ? AS was").run(since.file);
      beside = since.file;
    }
    for (const [k, folder] of Object.entries(roots)) if (!statSync(longPath(folder), { throwIfNoEntry: false })?.isDirectory()) throw copyFailure(`the project is not at ${roots[k]} any more`, "NO_ROOT");
    const read = readOf(since.file);
    const known = db.prepare("SELECT kind, size, mtime, mode, target, sha FROM known WHERE path=?");
    const was = db.prepare("SELECT kind, size, mtime, mode, target, sha FROM was.entries WHERE path=?");
    const stood = db.prepare("INSERT OR REPLACE INTO stood VALUES(?,?)");
    const doubt = db.prepare(`INSERT INTO doubt VALUES(?,?,?,?,NULL,?) ON CONFLICT(path) DO UPDATE SET
      same=CASE WHEN size=excluded.size AND mtime=excluded.mtime AND ctime=excluded.ctime THEN same ELSE NULL END, size=excluded.size, mtime=excluded.mtime, ctime=excluded.ctime, seen=excluded.seen`);
    const baseOf = (/** @type {string} */ path) => /** @type {any} */ (known.get(path) ?? was.get(path));
    return {
      /** Whether one went along as the project came here. @param {string} path */
      went: (path) => (baseOf(path)?.kind ?? GONE) !== GONE,
      /** Whether an entry stands as it did; one touched since, of the same size, is looked into after. @param {import("./scan.js").Entry} e @param {number} now */
      same(e, now) {
        stood.run(e.path, now);
        const b = baseOf(e.path);
        if (b?.kind !== e.kind) return false;
        if (e.kind !== FILE) return e.kind === FOLDER || b.target === e.target;
        if (b.size !== e.size || (since.marks && !marksAsWere(b.mode, e.mode))) return false;
        if (untouched(b, e, read)) return true;
        doubt.run(e.path, e.size, e.mtime, e.ctime, now);
        return false;
      },
      /**
       * The files whose time alone changed, by their bytes; then what stood and stands no more. Answers those the reading
       * did not see and that stand all the same: a program had them away for a moment, as one that saves a file does.
       * @param {number} now @param {AbortSignal} signal @returns {Promise<string[]>}
       */
      async settle(now, signal) {
        for (const t of ["doubt", "stood"]) db.prepare(`DELETE FROM ${t} WHERE seen<?`).run(now);
        for (const [k, folder] of Object.entries(roots)) {
          const span = [`${k}/`, `${k}0`];
          if (db.prepare("SELECT 1 FROM was.entries WHERE path>? AND path<? LIMIT 1").get(...span) && !db.prepare("SELECT 1 FROM stood WHERE path>? AND path<? LIMIT 1").get(...span)) throw copyFailure(`there is nothing in ${folder} any more`, "EMPTY");
        }
        const said = db.prepare("UPDATE doubt SET same=? WHERE path=?");
        for (let after = "", rows; (rows = /** @type {any[]} */ (db.prepare("SELECT path, size, mtime FROM doubt WHERE same IS NULL AND path>? ORDER BY path LIMIT ?").all(after, HANDFUL * readers))).length; ) {
          signal.throwIfAborted();
          after = rows[rows.length - 1].path;
          const of = new Map(rows.map((r) => [r.path, r]));
          await hashes(rows, (f) => {
            const b = baseOf(f.path);
            const { size, mtime } = of.get(f.path);
            said.run(b?.sha && !Buffer.compare(f.sha, b.sha) ? 1 : 0, f.path);
            setSha.run(f.sha, f.path, size, mtime);
          });
        }
        db.exec("DELETE FROM entries WHERE path IN (SELECT path FROM doubt WHERE same=1)");
        const apart = db.prepare("SELECT 1 FROM stays WHERE path=?1 UNION ALL SELECT 1 FROM troubles WHERE path=?1 LIMIT 1");
        /** Whether it is where nothing was read: under what stays, or what could not be read. @param {string} path */
        const unread = (path) => {
          for (let p = path; p.includes("/"); p = p.slice(0, p.lastIndexOf("/"))) if (apart.get(p)) return true;
          return false;
        };
        /** @type {string[]} */
        const missed = [];
        const stands = standsHere();
        const gone = db.prepare("INSERT OR REPLACE INTO entries VALUES(?,3,0,0,0,0,NULL,NULL,?)");
        const lot = db.prepare(`SELECT path FROM (SELECT path FROM known WHERE kind<>3 UNION SELECT path FROM was.entries WHERE path NOT IN (SELECT path FROM known))
          WHERE path>? AND path NOT IN (SELECT path FROM stood) ORDER BY path LIMIT ?`);
        for (let after = "", rows; (rows = lot.all(after, LOT)).length; ) {
          signal.throwIfAborted();
          const keep = gathered(LOT);
          for (const { path } of /** @type {any[]} */ (rows)) if (roots[path.slice(0, path.indexOf("/"))] && !unread(path)) stands(path) ? missed.push(path) : keep.add(() => gone.run(path, now));
          keep.end();
          after = String(rows[rows.length - 1].path);
        }
        return missed;
      },
    };
  };

  return {
    /**
     * The folders read anew: what stands as it did keeps its hash, what is gone goes from the list. `since`: what changed
     * alone, with what stood and is gone; what git keeps of its own is in no such list.
     * @param {{ since?: Since | null, roots: import("./scan.js").Root[], take?: string[], leave?: import("./scan.js").Left[], works?: string[], git?: import("./scan.js").Git | null, measure?: boolean, signal: AbortSignal, onRead?: () => void }} o
     */
    async scan(o) {
      const now = ++pass;
      reading = { files: 0, bytes: 0 };
      roots = Object.fromEntries(o.roots.map((r) => [r.key, r.path]));
      fact.set("roots", roots);
      fact.set("pass", pass);
      fact.set("scanned", 0);
      fact.set("read", readNow());
      const entry = db.prepare(`INSERT INTO entries VALUES(?,?,?,?,?,?,?,NULL,?) ON CONFLICT(path) DO UPDATE SET
        sha=CASE WHEN kind=excluded.kind AND size=excluded.size AND mtime=excluded.mtime AND ctime=excluded.ctime THEN sha ELSE NULL END,
        kind=excluded.kind, size=excluded.size, mtime=excluded.mtime, ctime=excluded.ctime, mode=excluded.mode, target=excluded.target, seen=excluded.seen`);
      const stay = db.prepare("INSERT INTO stays VALUES(?,?,?,?,NULL,NULL,?) ON CONFLICT(path) DO UPDATE SET kind=excluded.kind, why=excluded.why, folder=excluded.folder, seen=excluded.seen");
      const measure = db.prepare("UPDATE stays SET files=?, bytes=? WHERE path=?");
      const trouble = db.prepare("INSERT OR REPLACE INTO troubles VALUES(?,?,?)");
      const repository = db.prepare("INSERT OR REPLACE INTO repositories VALUES(?,?)");
      const tracked = db.prepare("INSERT OR REPLACE INTO tracked VALUES(?,?)");
      const changed = o.since ? against(o.since) : null;
      every = o.since?.every === true;
      const rows = gathered();
      const gone = () => {
        rows.end();
        for (const t of ["entries", "stays", "troubles", "repositories", "tracked"]) db.prepare(`DELETE FROM ${t} WHERE seen<?`).run(now);
        db.exec("DELETE FROM blocks WHERE path NOT IN (SELECT path FROM entries WHERE kind=0 AND sha IS NULL)");
        fact.set("scanned", now);
        o.onRead?.();
      };
      const reads = () => scanRoots({
        ...o,
        gits: !changed,
        went: changed?.went,
        onEntry: (e) => {
          if (e.kind === FILE) {
            reading.files++;
            reading.bytes += e.size;
          }
          rows.add(() => {
            // One git brought here that leads out of the project stays as it is on both.
            if (changed?.same(e, now)) return;
            if (e.out) trouble.run(e.path, e.out, now);
            else entry.run(e.path, e.kind, e.size, e.mtime, e.ctime, e.mode, e.target, now);
          });
        },
        onStay: (s) => rows.add(() => stay.run(s.path, s.kind, s.why, s.folder ? 1 : 0, now)),
        onTrouble: (path, why) => rows.add(() => trouble.run(path, why, now)),
        onRepository: (path) => rows.add(() => repository.run(path, now)),
        onTracked: (path) => rows.add(() => tracked.run(path, now)),
        onMeasure: (path, files, bytes) => rows.add(() => measure.run(files, bytes, path)),
        onRead: changed ? () => {} : gone,
      });
      try {
        await reads();
        rows.end();
        if (!changed) return;
        for (let n = 1, missed; (missed = await changed.settle(now, o.signal)).length; n++) {
          if (n >= LOOKS) {
            for (const path of missed) trouble.run(path, "it comes and goes while the folder is read", now);
            break;
          }
          // Whatever that reading said is said anew.
          for (const t of ["entries", "stays", "troubles", "repositories", "tracked", "stood", "doubt"]) db.prepare(`UPDATE ${t} SET seen=?`).run(now - 1);
          fact.set("read", readNow());
          reading = { files: 0, bytes: 0 };
          await reads();
          rows.end();
        }
        gone();
      } finally {
        rows.end();
      }
    },
    /** How far the scan under way is. */
    reading: () => reading,
    /**
     * What goes, what stays and what cannot go. `platform`: the other machine's system, whose names are weighed: a
     * name it cannot hold, two it would take for one, and (`links` false) a link to a file, where it may make none.
     * @param {{ platform?: string, links?: boolean }} [o]
     */
    summary({ platform = "", links = true } = {}) {
      const one = (/** @type {string} */ sql, /** @type {any[]} */ ...p) => /** @type {any} */ (db.prepare(sql).get(...p));
      const all = one("SELECT count(*) files, coalesce(sum(size),0) bytes FROM entries WHERE kind=0");
      const copied = one(`SELECT count(*) files, coalesce(sum(size),0) bytes FROM entries WHERE kind=0 AND ${COPIED}`);
      const { names, more: namesMore } = platform ? namesAmiss(platform, links) : { names: [], more: 0 };
      // What will be missing there is named before what is made again, however small it is; of what git ignores, the largest.
      const named = db.prepare(`SELECT path, kind, why, folder, files, bytes FROM stays WHERE kind<>? ORDER BY kind IN (${MISSED.map(() => "?")}) DESC, coalesce(bytes,0) DESC, path LIMIT ?`).all(IGNORED, ...MISSED, NAMED_MOST);
      const stays = [...named, ...db.prepare("SELECT path, kind, why, folder, files, bytes FROM stays WHERE kind=? ORDER BY coalesce(bytes,0) DESC, path LIMIT ?").all(IGNORED, IGNORED_MOST)];
      const ignored = one("SELECT count(*) n, coalesce(sum(bytes),0) bytes FROM stays WHERE kind=?", IGNORED);
      const troubles = db.prepare("SELECT path, why FROM troubles ORDER BY path LIMIT ?").all(NAMED_MOST);
      return {
        scanned: fact.get("scanned") === pass && pass > 0,
        files: Number(all.files),
        bytes: Number(all.bytes),
        // …of which this copy sends itself, where git brings the rest.
        copied: { files: Number(copied.files), bytes: Number(copied.bytes) },
        folders: Number(one("SELECT count(*) n FROM entries WHERE kind=1").n),
        gone: Number(one("SELECT count(*) n FROM entries WHERE kind=3").n),
        // …of which each folder that goes, by its name on the wire.
        roots: Object.fromEntries(db.prepare(`SELECT substr(path,1,instr(path,'/')-1) root, count(*) files, sum(size) bytes, sum(${COPIED}) copied, sum(iif(${COPIED}, size, 0)) sent FROM entries WHERE kind=0 GROUP BY root`).all().map((/** @type {any} */ r) => [r.root, { copied: { files: Number(r.copied), bytes: Number(r.sent) }, files: Number(r.files), bytes: Number(r.bytes) }])),
        largest: Number(one("SELECT coalesce(max(size),0) n FROM entries WHERE kind=0").n),
        stays: stays.map((/** @type {any} */ s) => ({ ...s, folder: s.folder === 1, made: madeAgain(s.kind) })),
        staysMore: Math.max(0, Number(one("SELECT count(*) n FROM stays").n) - Number(ignored.n) - named.length),
        ignored: { count: Number(ignored.n), bytes: Number(ignored.bytes) },
        staysBytes: Number(one("SELECT coalesce(sum(bytes),0) n FROM stays").n),
        measured: Number(one("SELECT count(*) n FROM stays WHERE bytes IS NULL").n) === 0,
        troubles: troubles.map((/** @type {any} */ t) => ({ ...t })),
        troublesMore: Math.max(0, Number(one("SELECT count(*) n FROM troubles").n) - troubles.length),
        names,
        namesMore,
      };
    },
    /** The folders of the repositories whose own files were passed over, as a reading of what changed does. */
    repositories: () => ({ trees: db.prepare("SELECT path FROM repositories ORDER BY path").all().map((/** @type {any} */ r) => String(r.path)) }),
    /**
     * What keeps the copy from being whole there: files that could not be read here, and what that machine cannot hold.
     * Of what changed since, such a file stays there, named with the others that do, and the rest goes — but where every
     * change must.
     * @param {{ platform: string, links: boolean }} o
     */
    amiss({ platform, links }) {
      if (beside && !every) {
        const keep = gathered();
        for (const { path, why } of namesAmiss(platform, links, Infinity).names) keep.add(() => (db.prepare("INSERT OR REPLACE INTO troubles VALUES(?,?,?)").run(path, why, pass), db.prepare("DELETE FROM entries WHERE path=?").run(path)));
        keep.end();
        return { files: [], more: 0 };
      }
      const troubles = db.prepare("SELECT path, why FROM troubles ORDER BY path LIMIT ?").all(NAMED_MOST);
      const names = namesAmiss(platform, links);
      return { files: [...troubles.map((/** @type {any} */ t) => ({ ...t })), ...names.names], more: names.more + Math.max(0, Number(/** @type {any} */ (db.prepare("SELECT count(*) n FROM troubles").get()).n) - troubles.length) };
    },
    /**
     * A page of the list after a path: `[path, kind, size, mtime, mode, target, check]`, `check` for a file with no
     * hash kept here, whose bytes the other side's are not to be taken for. What git brings is in none. @param {{ after?: string }} o
     */
    async rows({ after = "" }) {
      /** @type {any[][]} */
      const rows = [];
      let chars = 0;
      let next = "";
      for (const e of /** @type {Iterable<any>} */ (db.prepare(`SELECT path, kind, size, mtime, mode, target, sha IS NULL AS fresh FROM entries WHERE path>? AND ${COPIED} ORDER BY path LIMIT ?`).iterate(after, ROWS_PAGE))) {
        rows.push([e.path, e.kind, e.size, e.mtime, e.mode, e.target, e.kind === FILE && e.fresh ? 1 : 0]);
        chars += e.path.length + 48;
        next = e.path;
        if (chars > ROWS_CHARS) break;
      }
      return { rows, next: rows.length === ROWS_PAGE || chars > ROWS_CHARS ? next : "" };
    },
    /**
     * One unit's bytes: a pack's files, each whole, or a large file's block — `skip` where the other side has it. What
     * could not be read as the scan saw it is `moved`. Its hashes are kept, for the digest. `hashes`: a pack's files the
     * other side may hold already, by their hash: those that are the same go by name alone.
     * @param {{ paths?: string[], hashes?: Record<string, string>, path?: string, i?: number, has?: string | null, press?: boolean }} u
     * @returns {Promise<any>}
     */
    async unit(u) {
      const row = db.prepare("SELECT size, mtime, mode FROM entries WHERE path=? AND kind=0");
      if (u.paths) {
        if (!Array.isArray(u.paths) || u.paths.length > PACK_FILES) throw copyFailure("a pack is too large", "BAD");
        /** @type {any[]} */
        const files = [];
        /** @type {{ path: string, why: string }[]} */
        const moved = [];
        for (const path of u.paths) {
          const e = /** @type {any} */ (row.get(path));
          if (e) files.push({ path, at: at(path), size: e.size, mtime: e.mtime, mode: e.mode, has: u.hashes?.[path] ?? "" });
          else moved.push({ path, why: "gone" });
        }
        if (files.reduce((n, f) => n + f.size, 0) > UNIT_BYTES) throw copyFailure("a pack is too large", "BAD");
        const out = await hands.do({ op: "pack", files, press: u.press === true });
        const keep = gathered();
        for (const f of out.files) keep.add(() => setSha.run(Buffer.from(f.sha, "hex"), f.path, f.size, f.mtime));
        keep.end();
        return { kind: "pack", files: out.files, moved: [...moved, ...out.moved], ...(out.z ? { z: true } : {}), body: out.body };
      }
      const path = String(u.path);
      const i = Number(u.i);
      const e = /** @type {any} */ (row.get(path));
      if (!e || !(i * UNIT_BYTES < e.size)) return { kind: "block", path, i, moved: [{ path, why: "gone" }], body: null };
      const from = i * UNIT_BYTES;
      const out = await hands.do({ op: "block", path, at: at(path), from, len: Math.min(UNIT_BYTES, e.size - from), press: u.press === true, has: u.has ? Buffer.from(u.has, "base64") : null });
      if (out.sha) db.prepare("INSERT OR REPLACE INTO blocks VALUES(?,?,?)").run(path, i, out.sha);
      return { kind: "block", path, i, size: e.size, mtime: e.mtime, moved: out.moved, ...(out.sha ? { sha: Buffer.from(out.sha).toString("hex") } : {}), ...(out.skip ? { skip: true } : {}), ...(out.z ? { z: true } : {}), body: out.body };
    },
    /**
     * Large files whose every block was read: the one hash of each, where it is still the file the scan saw; the rest
     * are `moved`, for the next pass. @param {{ paths: string[] }} o
     */
    async whole({ paths }) {
      if (!Array.isArray(paths) || paths.length > PACK_FILES) throw copyFailure("a list of files is too long", "BAD");
      /** @type {{ path: string, size: number, mtime: number, mode: number, sha: string }[]} */
      const files = [];
      /** @type {{ path: string, why: string }[]} */
      const moved = [];
      for (const path of paths) {
        const e = /** @type {any} */ (db.prepare("SELECT size, mtime, mode FROM entries WHERE path=? AND kind=0").get(path));
        const st = e ? await lstat(longPath(at(path))).catch(() => null) : null;
        const shas = db.prepare("SELECT sha FROM blocks WHERE path=? ORDER BY i").all(path);
        db.prepare("DELETE FROM blocks WHERE path=?").run(path);
        if (!st || st.size !== e.size || st.mtimeMs !== e.mtime || shas.length !== Math.ceil(e.size / UNIT_BYTES)) {
          moved.push({ path, why: st ? "changed" : "gone" });
          continue;
        }
        const h = createHash("sha256");
        for (const x of shas) h.update(/** @type {any} */ (x).sha);
        const sha = h.digest();
        setSha.run(sha, path, e.size, e.mtime);
        files.push({ path, size: Number(e.size), mtime: Number(e.mtime), mode: Number(e.mode), sha: sha.toString("hex") });
      }
      return { files, moved };
    },
    /** One digest of everything that goes, as this side read it, for the other side's to be compared with. */
    digest: () => digestOf(db, COPIED),
    /**
     * What the other machine has taken from here since the project came, or said no to: how it knows each, said before the
     * folders are read, for what changed after that alone to be listed. `start`: the first page of them.
     * @param {{ rows: any[][], start?: boolean }} o  `[path, kind, size, mtime, mode, target, sha]`
     */
    known({ rows, start = false }) {
      if (!Array.isArray(rows) || rows.length > ROWS_PAGE) throw copyFailure("a page of the list is too long", "BAD");
      const put = db.prepare("INSERT OR REPLACE INTO known VALUES(?,?,?,?,?,?,?)");
      const keep = gathered(rows.length + 1);
      if (start) keep.add(() => void db.exec("DELETE FROM known"));
      for (const [path, kind, size, mtime, mode, target, sha] of rows) {
        if (!isWirePath(path) || ![FILE, FOLDER, LINK, GONE].includes(kind)) continue;
        keep.add(() => put.run(path, kind, Number(size) || 0, Number(mtime) || 0, Number(mode) || 0, target == null ? null : String(target), sha ? Buffer.from(String(sha), "hex") : null));
      }
      keep.end();
      return {};
    },
    /**
     * What went kept as a list of its own, for what changes after to be told by. `without`: what the other machine
     * could not put. @param {{ to: string, facts: Omit<import("./kept-list.js").KeptFacts, "read">, over?: string, without?: string[] }} o
     */
    async keep(o) {
      // One that git brings was not read here: it is told by its bytes later, as any other.
      for (let after = "", rows; (rows = /** @type {any[]} */ (db.prepare("SELECT path, size, mtime FROM entries WHERE kind=0 AND sha IS NULL AND path>? ORDER BY path LIMIT ?").all(after, HANDFUL * readers))).length; after = rows[rows.length - 1].path) {
        const of = new Map(rows.map((r) => [r.path, r]));
        await hashes(rows, (f) => setSha.run(f.sha, f.path, of.get(f.path).size, of.get(f.path).mtime));
      }
      keepList(db, { ...o, facts: { ...o.facts, read: fact.get("read") } });
    },
    fact,
    async close() {
      await hands.close();
      db.close();
    },
  };
}

/**
 * @typedef {ReturnType<typeof createSource>} Source
 * What a reading lists the changes since: the list of what the project was as it came (kept-list.js), and whether a
 * file's run and write marks say anything between the two systems; `every`: one that cannot go ends the copy.
 * @typedef {{ file: string, marks: boolean, every?: boolean }} Since
 */

/**
 * One digest over a list's entries in their order: every file by its path, size and hash, every folder and link by its
 * path. Both sides' lists are read by it. `open`: how many files have no hash yet. @param {DatabaseSync} db @param {string} [which]
 */
export function digestOf(db, which = "1") {
  const h = createHash("sha256");
  let files = 0;
  let open = 0;
  for (const e of /** @type {Iterable<any>} */ (db.prepare(`SELECT path, kind, size, target, sha FROM entries WHERE ${which} ORDER BY path`).iterate())) {
    h.update(`${e.kind}\0${e.path}\0${e.kind === FILE ? e.size : e.kind === FOLDER ? "" : e.target}\0`);
    if (e.kind !== FILE) continue;
    files++;
    if (e.sha) h.update(e.sha);
    else open++;
  }
  return { digest: h.digest("hex"), files, open };
}
