// @ts-check
// The side of a copy that takes the files (copier.js): the other side's list written down, what of it is not here yet,
// and each unit put where it goes once its bytes are those its hash says. What is here is known by this journal, a small
// database of the transfer's own, never by an answer the other side may not have heard: a copy ended at any point goes
// on from it, on either side. Everything goes in the folders it was opened with, which stand beside the real ones until
// the whole is right (services/move/place.js); nothing outside them is touched.
import { existsSync, mkdirSync, symlinkSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { uptime } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ROWS_CHARS, ROWS_PAGE, UNIT_BYTES, copyFailure, isWirePath, linkStays, nameTrouble } from "../../core/move-wire.js";
import { createHands } from "./disk-hands.js";
import { LEFT_MOST, keepList, readNow, readOf } from "./kept-list.js";
import { createPutting } from "./put-in-place.js";
import { FILE, FOLDER, GONE, LINK, longPath } from "./scan.js";
import { digestOf } from "./source.js";

/** How many threads write. */
const WRITERS = 8;
/** How long one answer works before it says there is more: well under a request's time (core/move-wire.js REQUEST_MS). */
const SLICE_MS = 10_000;
/** How many files a hand is given at once where it reads or marks them. */
const HANDFUL = 256;
/** Two starts of the machine are told apart by this much: its clock may be set meanwhile. */
const BOOT_MS = 60_000;

/** How many blocks' hashes one answer carries. */
export const HELD_MOST = 32_768;

/**
 * @param {{ file: string, writers?: number, bootedAt?: number, sliceMs?: number }} o  `file`: the journal; `bootedAt`:
 *   when this machine started
 */
export function createLanding({ file, writers = WRITERS, bootedAt = Date.now() - uptime() * 1000, sliceMs = SLICE_MS }) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS entries(path TEXT PRIMARY KEY, kind INTEGER, size INTEGER, mtime REAL, mode INTEGER, target TEXT, sha BLOB, have INTEGER, want INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS blocks(path TEXT, i INTEGER, sha BLOB, file TEXT, PRIMARY KEY(path, i)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS gone(path TEXT PRIMARY KEY, kind INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS facts(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS lacking ON entries(path) WHERE have=0;`);
  const hands = createHands("write", writers);
  const fact = {
    get: (/** @type {string} */ k) => JSON.parse(String(/** @type {any} */ (db.prepare("SELECT v FROM facts WHERE k=?").get(k))?.v ?? "null")),
    set: (/** @type {string} */ k, /** @type {any} */ v) => void db.prepare("INSERT OR REPLACE INTO facts VALUES(?,?)").run(k, JSON.stringify(v)),
  };
  /** @type {Record<string, LandingRoot>} */
  let roots = fact.get("roots") ?? {};
  const at = () => Object.fromEntries(Object.entries(roots).map(([k, r]) => [k, r.at]));
  let pass = Number(fact.get("pass")) || 0;
  /** Units being written: a list that changes waits for them, so none lands over what came after it. */
  let writing = 0;
  /** @type {(() => void)[]} */
  let still = [];
  const quiet = () => new Promise((/** @type {(v?: any) => void} */ done) => (writing ? still.push(done) : done()));
  /** @typedef {{ root: string, ended: boolean, error: any, work: Promise<void> }} Borrowing */
  /** What other folders here give, being taken in (`borrow`). @type {Borrowing | null} */
  let borrowing = null;
  /** @type {import("./put-in-place.js").Putting | null} */
  let putting = null;
  /** What goes in a project that stands here is on the drive before the journal says it came: all that follows is renames. */
  let flush = false;
  /** @template T @param {() => Promise<T>} work @returns {Promise<T>} */
  const asWriting = async (work) => {
    writing++;
    try {
      return await work();
    } finally {
      if (!--writing) for (const f of still.splice(0)) f();
    }
  };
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
  /** The pass a call is of: one from before, come late, changes nothing. @param {any} n */
  const ofPass = (n) => {
    if (Number(n) !== pass) throw copyFailure("that pass is over", "PASS");
  };
  /**
   * A list's rows given to the hands a handful at a time, until they end or the slice does. Answers where to go on.
   * @param {string} sql  `path>?` its one parameter @param {(rows: any[]) => Promise<void>} work @param {string} after
   */
  const sliced = async (sql, work, after) => {
    const until = Date.now() + sliceMs;
    const q = db.prepare(`${sql} ORDER BY path LIMIT ${HANDFUL * writers}`);
    for (;;) {
      const rows = /** @type {any[]} */ (q.all(after));
      if (!rows.length) return null;
      const parts = [];
      for (let i = 0; i < rows.length; i += HANDFUL) parts.push(work(rows.slice(i, i + HANDFUL)));
      await Promise.all(parts);
      after = rows[rows.length - 1].path;
      if (Date.now() > until) return after;
    }
  };
  /** Those being written, by what they are of: a slow drive outlives the request, and the same one sent again waits for it. @type {Map<string, Promise<{ failed: { path: string, code: string }[] }>>} */
  const under = new Map();
  /** @param {any} head @param {() => Promise<{ failed: { path: string, code: string }[] }>} work */
  const once = (head, work) => {
    const key = JSON.stringify(head);
    const running = under.get(key) ?? asWriting(work).finally(() => under.delete(key));
    under.set(key, running);
    return running;
  };
  const at1 = (/** @type {string} */ path) => ({ key: path.slice(0, path.indexOf("/")), rel: path.slice(path.indexOf("/") + 1) });
  // A file's hash is kept for as long as its bytes here are those it says, wanted as they are or not (`lacks` offers it).
  const noFile = db.prepare("UPDATE entries SET have=0, sha=NULL WHERE path=?");
  const unsaid = db.prepare("UPDATE entries SET sha=NULL WHERE path=?");
  const have = db.prepare("UPDATE entries SET have=1, sha=? WHERE path=? AND kind=0 AND size=? AND mtime=?");
  const rowOf = db.prepare("SELECT kind, size, mtime, mode, have, sha FROM entries WHERE path=?");
  const blockOf = db.prepare("SELECT sha FROM blocks WHERE path=? AND i=?");
  const noBlocks = db.prepare("DELETE FROM blocks WHERE path=?");
  // Each with the file it was written in: another may stand under that name since, as where a guard took the first away.
  const wrote = db.prepare("INSERT OR REPLACE INTO blocks VALUES(?,?,?,?)");

  return {
    /**
     * The folders it all goes in, by the root's key, in the order they are sent: a later one may lend from one before.
     * Each is made as it is asked for (`anew`): gone on with later, one that is not there took its place already. What was
     * known of one that is not there, or comes no more, is forgotten: whoever opens it took that folder away.
     * @param {Record<string, LandingRoot>} given @param {boolean} [anew]
     */
    open(given, anew = true) {
      const known = fact.get("roots") ?? {};
      roots = given;
      const forget = (/** @type {string} */ k) => {
        for (const table of ["entries", "blocks", "gone"]) db.prepare(`DELETE FROM ${table} WHERE path>? AND path<?`).run(...span(k));
      };
      for (const k of Object.keys(known)) if (!roots[k]) forget(k);
      for (const [k, r] of anew ? Object.entries(roots) : []) {
        if (existsSync(longPath(r.at))) continue;
        forget(k);
        mkdirSync(longPath(r.at), { recursive: true });
      }
      fact.set("roots", roots);
    },
    /**
     * How it stands: the pass it is in, whether this machine takes links to files, and `more` while it reads again what
     * the journal says is here — after the machine went off, whose last writes may never have reached the disk.
     */
    async state() {
      const had = fact.get("booted");
      let more = false;
      if (had == null) fact.set("booted", bootedAt);
      else if (Math.abs(had - bootedAt) > BOOT_MS) {
        const step = fact.get("again") ?? { of: "files", after: "" };
        if (step.of === "files") {
          const next = await sliced("SELECT path, size, sha FROM entries WHERE kind=0 AND have=1 AND path>?", async (rows) => {
            const { failed } = await hands.do({ op: "check", deep: true, unit: UNIT_BYTES, roots: at(), files: rows });
            for (const f of failed) noFile.run(f.path);
          }, step.after);
          fact.set("again", next == null ? { of: "blocks", after: "" } : { of: "files", after: next });
          more = true;
        } else {
          // A large file not whole yet: each block it holds, by its own hash.
          const until = Date.now() + sliceMs;
          let path = step.after;
          for (;;) {
            const e = /** @type {any} */ (db.prepare("SELECT path FROM entries WHERE kind=0 AND have=0 AND path>? AND path IN (SELECT path FROM blocks) ORDER BY path LIMIT 1").get(path));
            if (!e) break;
            path = e.path;
            const held = /** @type {any[]} */ (db.prepare("SELECT path, i, sha FROM blocks WHERE path=? ORDER BY i").all(path));
            /** @type {Promise<void>[]} */
            const parts = [];
            for (let i = 0; i < held.length; i += 16)
              parts.push(...held.slice(i, i + 16).map(async (b) => {
                const { failed } = await hands.do({ op: "blocks", unit: UNIT_BYTES, roots: at(), files: [b] });
                if (failed.length) db.prepare("DELETE FROM blocks WHERE path=? AND i=?").run(b.path, b.i);
              }));
            await Promise.all(parts);
            if (Date.now() > until) {
              more = true;
              break;
            }
          }
          if (more) fact.set("again", { of: "blocks", after: path });
          else {
            db.exec("UPDATE entries SET have=0, sha=NULL WHERE kind IN (1, 2) OR have=0");
            db.prepare("DELETE FROM facts WHERE k='again'").run();
            fact.set("booted", bootedAt);
          }
        }
      }
      return { pass, more, platform: process.platform, links: linksHere(Object.values(roots)[0]?.at), roots: Object.keys(roots) };
    },
    /**
     * A page of the other side's list, of pass `pass`. A row as it was is here still, unless the other side has no hash
     * of it (`check`): its bytes are then asked about, by theirs. One whose kind changed is taken away first (`clear`).
     * One that says a file is gone there has nothing to bring.
     * @param {{ pass: number, rows: any[][] }} o
     */
    async rows({ pass: of, rows }) {
      if (!Number.isSafeInteger(of) || of < pass) throw copyFailure("that pass is over", "PASS");
      if (!Array.isArray(rows) || rows.length > ROWS_PAGE) throw copyFailure("a page of the list is too long", "BAD");
      await quiet();
      for (const [path, kind, size, mtime, mode, target] of rows) {
        const own = isWirePath(path) && roots[path.slice(0, path.indexOf("/"))];
        if (!own || ![FILE, FOLDER, LINK, GONE].includes(kind) || !Number.isSafeInteger(size) || size < 0 || !Number.isFinite(mtime) || !Number.isSafeInteger(mode)) throw copyFailure("a row of the list is none", "BAD");
        const why = path.split("/").slice(1).map((n) => nameTrouble(n, process.platform)).find(Boolean);
        if (why) throw copyFailure(`${path}: ${why}`, "NAME");
        if (kind === LINK && !linkStays(path, target)) throw copyFailure(`${path} links out of its folder`, "BAD");
      }
      const other = db.prepare("INSERT OR IGNORE INTO gone SELECT path, kind FROM entries WHERE path=? AND (kind<>? OR (kind=2 AND target IS NOT ?))");
      const row = db.prepare(`INSERT INTO entries VALUES(?1,?2,?3,?4,?5,?6,NULL,?2=3,?7) ON CONFLICT(path) DO UPDATE SET
        sha=CASE WHEN kind=0 AND ?2=0 AND size=?3 THEN sha ELSE NULL END,
        have=CASE WHEN ?2=3 THEN 1 WHEN ?8=0 AND have=1 AND kind=?2 AND target IS ?6 AND (kind<>0 OR (size=?3 AND mtime=?4 AND mode=?5)) THEN 1 ELSE 0 END,
        kind=?2, size=?3, mtime=?4, mode=?5, target=?6, want=?7`);
      const cut = db.prepare("DELETE FROM blocks WHERE path=? AND i>=?");
      together(() => {
        if (of !== pass) {
          pass = of;
          fact.set("pass", pass);
        }
        for (const [path, kind, size, mtime, mode, target, check] of rows) {
          other.run(path, kind, target ?? null);
          row.run(path, kind, size, mtime, mode & (kind === FILE ? 0o777 : 1), target ?? null, pass, kind === FILE && check ? 1 : 0);
          if (kind !== FILE || size > UNIT_BYTES) cut.run(path, kind === FILE ? Math.ceil(size / UNIT_BYTES) : 0);
        }
      });
      return {};
    },
    /**
     * The whole list is here, `count` rows of it: what an earlier pass had and this one has not is taken away, files
     * first, then folders from the deepest up. @param {{ pass: number, count: number }} o
     */
    async clear({ pass: of, count }) {
      ofPass(of);
      await quiet();
      if (Number(/** @type {any} */ (db.prepare("SELECT count(*) n FROM entries WHERE want=?").get(pass)).n) !== count) throw copyFailure("the list did not come whole", "LIST");
      together(() => {
        db.prepare("INSERT OR IGNORE INTO gone SELECT path, kind FROM entries WHERE want<>?").run(pass);
        db.exec("DELETE FROM blocks WHERE path IN (SELECT path FROM gone)");
        db.prepare("DELETE FROM entries WHERE want<>?").run(pass);
      });
      const until = Date.now() + sliceMs;
      for (const folders of [false, true]) {
        // A folder goes after what is in it: one hand, the longest paths first.
        const q = db.prepare(folders ? "SELECT path FROM gone WHERE kind=1 ORDER BY path DESC LIMIT 256" : "SELECT path FROM gone WHERE kind<>1 ORDER BY path LIMIT 2048");
        for (let rows; (rows = /** @type {any[]} */ (q.all())).length; ) {
          if (Date.now() > until) return { more: true };
          const parts = [];
          for (let i = 0; i < rows.length; i += HANDFUL) parts.push(hands.do({ op: "gone", roots: at(), files: rows.slice(i, i + HANDFUL) }));
          await Promise.all(parts);
          together(() => {
            for (const r of rows) db.prepare("DELETE FROM gone WHERE path=?").run(r.path);
          });
        }
      }
      hands.all({ op: "forget" });
      return { more: false };
    },
    /**
     * What other folders of this machine hold of the same project, taken in from them: a file of the same path and size,
     * copied here and hashed. The other side says whether it is its own (`lacks` names the hash), so nothing is taken
     * for equal by its name. One root's at a time: what an earlier root brought may lend to it.
     * @param {{ pass: number, root: string }} o
     */
    async borrow({ pass: of, root }) {
      ofPass(of);
      if (!roots[root]?.lend?.length) return { more: false };
      if (!borrowing || borrowing.ended) {
        /** @type {Borrowing} */
        const b = (borrowing = { root, ended: false, error: null, work: Promise.resolve() });
        const lend = async () => {
          const [first, last] = span(root);
          for (let after = first, n = 1; n; ) {
            const rows = /** @type {any[]} */ (db.prepare("SELECT path, size FROM entries WHERE kind=0 AND have=0 AND sha IS NULL AND size>0 AND path>? AND path<? AND path NOT IN (SELECT path FROM blocks) ORDER BY path LIMIT ?").all(after, last, HANDFUL * writers));
            if (!(n = rows.length)) break;
            after = rows[n - 1].path;
            const files = rows.map((r) => ({ path: r.path, size: r.size, from: (roots[at1(r.path).key].lend || []).map((f) => join(f, at1(r.path).rel)) }));
            // A large one by itself, so the small ones beside it do not wait for it in one hand.
            const lots = [...files.filter((f) => f.size > UNIT_BYTES).map((f) => [f])];
            const small = files.filter((f) => f.size <= UNIT_BYTES);
            for (let i = 0; i < small.length; i += HANDFUL) lots.push(small.slice(i, i + HANDFUL));
            await Promise.all(lots.map(async (lot) => {
              const { lent } = await hands.do({ op: "lend", unit: UNIT_BYTES, roots: at(), files: lot });
              together(() => {
                for (const l of lent) {
                  if (l.shas.length === 1) db.prepare("UPDATE entries SET sha=? WHERE path=? AND kind=0").run(l.shas[0], l.path);
                  else l.shas.forEach((/** @type {Uint8Array} */ s, /** @type {number} */ i) => wrote.run(l.path, i, s, l.file));
                }
              });
            }));
          }
        };
        b.work = asWriting(lend).then(() => void (b.ended = true), (e) => ((b.error = e), void (b.ended = true)));
      }
      const b = borrowing;
      let slow = /** @type {NodeJS.Timeout | undefined} */ (undefined);
      await Promise.race([b.work, new Promise((r) => (slow = setTimeout(r, sliceMs)))]);
      clearTimeout(slow);
      if (b.error) throw b.error;
      return { more: !b.ended || b.root !== root };
    },
    /**
     * A page of a root's files not here yet, `[path, size]`, and with the first how many they are in every root. A small
     * one whose bytes may be here — another folder lent it, or it was here before its row changed — carries their hash; a
     * large one says how many of its blocks are held (`held` reads their hashes).
     * @param {{ pass: number, root: string, after?: string }} o
     */
    async lacks({ pass: of, root, after = "" }) {
      ofPass(of);
      const [first, last] = span(root);
      const found = /** @type {any[]} */ (db.prepare("SELECT path, size, sha FROM entries WHERE kind=0 AND have=0 AND path>? AND path<? ORDER BY path LIMIT ?").all(after || first, last, ROWS_PAGE));
      let chars = 0;
      const rows = found.filter((r) => (chars += r.path.length + 80) <= ROWS_CHARS);
      const held = db.prepare("SELECT count(*) n FROM blocks WHERE path=?");
      const all = after ? null : /** @type {any} */ (db.prepare("SELECT count(*) files, coalesce(sum(size),0) bytes FROM entries WHERE kind=0 AND have=0").get());
      return {
        files: rows.map((r) => (r.size > UNIT_BYTES ? [r.path, r.size, Number(/** @type {any} */ (held.get(r.path)).n)] : r.sha ? [r.path, r.size, Buffer.from(r.sha).toString("hex")] : [r.path, r.size])),
        next: found.length === ROWS_PAGE || rows.length < found.length ? rows[rows.length - 1].path : "",
        ...(all ? { all: { files: Number(all.files), bytes: Number(all.bytes) } } : {}),
      };
    },
    /** The hashes of a large file's held blocks, 32 bytes each, zeros where one is not. @param {{ path: string, from: number, count: number }} o */
    async held({ path, from, count }) {
      const all = Buffer.alloc(32 * Math.min(Math.max(0, count), HELD_MOST));
      for (const b of /** @type {Iterable<any>} */ (db.prepare("SELECT i, sha FROM blocks WHERE path=? AND i>=? AND i<?").iterate(path, from, from + all.length / 32))) all.set(b.sha, (b.i - from) * 32);
      return { held: all.toString("base64") };
    },
    /**
     * One unit written, and only then in the journal: sent again after that, it is here. What the list no longer holds
     * as it came is let go: a later pass has it. @param {any} u  its head, as the source's `unit` made it @param {Uint8Array} body
     */
    async put(u, body) {
      return once(u, async () => {
        const has = (/** @type {any} */ row, /** @type {string} */ sha) => !!row?.sha && Buffer.from(row.sha).toString("hex") === sha;
        if (u.kind === "block") {
          const e = /** @type {any} */ (rowOf.get(String(u.path)));
          if (!e || e.kind !== FILE || e.size !== u.size || e.mtime !== u.mtime || !Number.isSafeInteger(u.i) || u.i < 0 || u.i * UNIT_BYTES >= e.size) return { failed: [{ path: u.path, code: "STALE" }] };
          if (has(blockOf.get(u.path, u.i), String(u.sha))) return { failed: [] };
          const raw = Math.min(UNIT_BYTES, e.size - u.i * UNIT_BYTES);
          // What the journal says of a place goes before its bytes do: a write cut short is then known for none.
          unsaid.run(u.path);
          db.prepare("DELETE FROM blocks WHERE path=? AND i=?").run(u.path, u.i);
          const { failed, file } = await hands.do({ op: "block", path: u.path, from: u.i * UNIT_BYTES, sha: u.sha, z: u.z === true, raw, body, roots: at() });
          if (!failed.length) wrote.run(u.path, u.i, Buffer.from(u.sha, "hex"), file);
          return { failed };
        }
        let raw = 0;
        let lacks = 0;
        for (const f of u.files) {
          const e = /** @type {any} */ (rowOf.get(String(f.path)));
          if (!e || e.kind !== FILE || e.size !== f.size || e.mtime !== f.mtime || e.size > UNIT_BYTES) return { failed: u.files.map((/** @type {any} */ x) => ({ path: x.path, code: "STALE" })) };
          if (!e.have || !has(e, String(f.sha))) lacks++;
          if (!f.same) raw += e.size;
          else if (!has(e, String(f.sha))) throw copyFailure("a file said to be here is not", "BAD");
        }
        if (raw > UNIT_BYTES) throw copyFailure("a pack is too large", "BAD");
        if (!lacks) return { failed: [] };
        const files = u.files.map((/** @type {any} */ f) => ({ path: f.path, size: f.size, mtime: f.mtime, mode: Number(f.mode) & 0o777, sha: String(f.sha), same: f.same === true }));
        const came = files.filter((/** @type {any} */ f) => !f.same);
        const here = files.filter((/** @type {any} */ f) => f.same);
        together(() => {
          for (const f of came) unsaid.run(f.path);
        });
        const failed = [
          ...(came.length ? (await hands.do({ op: "pack", flush, files: came, z: u.z === true, raw, body, roots: at() })).failed : []),
          ...(here.length ? (await hands.do({ op: "whole", flush, files: here, roots: at() })).failed : []),
        ];
        const not = new Set(failed.map((/** @type {any} */ f) => f.path));
        together(() => {
          for (const f of files) if (!not.has(f.path)) have.run(Buffer.from(f.sha, "hex"), f.path, f.size, f.mtime);
          for (const f of here) if (not.has(f.path)) unsaid.run(f.path);
        });
        return { failed };
      });
    },
    /**
     * Large files whose every block was sent: each is here where its blocks are those of the file the other side read.
     * @param {{ files: { path: string, size: number, mtime: number, mode: number, sha: string }[] }} o
     */
    async whole({ files }) {
      return once({ whole: files }, async () => {
        /** @type {{ path: string, code: string }[]} */
        const failed = [];
        /** @type {any[]} */
        const right = [];
        for (const f of files) {
          const e = /** @type {any} */ (rowOf.get(String(f.path)));
          const h = createHash("sha256");
          let n = 0;
          for (const b of /** @type {Iterable<any>} */ (db.prepare("SELECT i, sha FROM blocks WHERE path=? ORDER BY i").iterate(f.path))) if (b.i === n) (h.update(b.sha), n++);
          if (!e || e.kind !== FILE || e.size !== f.size || e.mtime !== f.mtime) failed.push({ path: f.path, code: "STALE" });
          else if (e.have && e.sha && Buffer.from(e.sha).toString("hex") === f.sha) continue;
          else if (n !== Math.ceil(e.size / UNIT_BYTES) || h.digest("hex") !== f.sha) failed.push({ path: f.path, code: "BLOCKS" });
          else right.push({ path: f.path, size: f.size, mtime: f.mtime, mode: Number(f.mode) & 0o777, sha: f.sha, in: db.prepare("SELECT DISTINCT file FROM blocks WHERE path=?").all(f.path).map((/** @type {any} */ b) => b.file) });
        }
        if (right.length) failed.push(...(await hands.do({ op: "whole", flush, files: right, roots: at() })).failed);
        const not = new Set(failed.map((f) => f.path));
        together(() => {
          for (const f of right) not.has(f.path) ? noBlocks.run(f.path) : have.run(Buffer.from(f.sha, "hex"), f.path, f.size, f.mtime);
        });
        return { failed };
      });
    },
    /**
     * What is left once the bytes are here: the folders with nothing in them, the links, and a look at each file —
     * what a guard on this machine took away as it landed is asked for again. `at`: where the answer before said to go
     * on. @param {{ pass: number, at?: { of: string, after: string } | null }} o
     */
    async finish({ pass: of, at: from }) {
      ofPass(of);
      await quiet();
      const step = from ?? { of: "folders", after: "" };
      /** @type {{ path: string, code: string }[]} */
      const failed = [];
      const marked = db.prepare("UPDATE entries SET have=1 WHERE path=? AND kind<>0");
      const said = (/** @type {any[]} */ rows, /** @type {any[]} */ out) => {
        failed.push(...out);
        const not = new Set(out.map((f) => f.path));
        together(() => {
          for (const r of rows) if (!not.has(r.path)) marked.run(r.path);
        });
      };
      if (step.of === "folders") {
        const next = await sliced("SELECT path FROM entries WHERE kind=1 AND have=0 AND path>?", async (rows) => said(rows, (await hands.do({ op: "folders", files: rows, roots: at() })).failed), step.after);
        return { failed, at: next == null ? { of: "links", after: "" } : { of: "folders", after: next } };
      }
      if (step.of === "links") {
        const next = await sliced("SELECT path, target, mode FROM entries WHERE kind=2 AND have=0 AND path>?", async (rows) => {
          const files = rows.map((r) => {
            const key = r.path.slice(0, r.path.indexOf("/"));
            return { path: r.path, target: r.target, dir: r.mode === 1, to: join(roots[key].final, r.path.slice(key.length + 1), "..", r.target) };
          });
          said(rows, (await hands.do({ op: "links", files, roots: at() })).failed);
        }, step.after);
        return { failed, at: next == null ? { of: "files", after: "" } : { of: "links", after: next } };
      }
      const next = await sliced("SELECT path, size FROM entries WHERE kind=0 AND have=1 AND path>?", async (rows) => {
        const out = (await hands.do({ op: "check", files: rows, roots: at() })).failed;
        for (const f of out) {
          noFile.run(f.path);
          noBlocks.run(f.path);
          failed.push({ path: f.path, code: "LOST" });
        }
      }, step.after);
      return { failed, at: next == null ? null : { of: "files", after: next } };
    },
    /** One digest of everything here, as this side wrote it, for the other side's to be compared with. @param {{ pass: number }} o */
    async digest({ pass: of }) {
      ofPass(of);
      await quiet();
      const lacks = Number(/** @type {any} */ (db.prepare("SELECT count(*) n FROM entries WHERE have=0").get()).n);
      return { ...digestOf(db), lacks };
    },
    /**
     * The git folders that came — a project's own, a module's, a bare repository —, and the `.git` files, which name one:
     * what git keeps of a machine in them is put right once they stand (adapters/git/move-repo.js). A folder of a
     * project that only looks like one, a test's, is its own.
     */
    async repositories() {
      const folder = db.prepare("SELECT 1 FROM entries WHERE path=? AND kind=1");
      /** @type {{ dirs: string[], files: string[] }} */
      const out = { dirs: [], files: [] };
      for (const { path } of /** @type {Iterable<any>} */ (db.prepare("SELECT path FROM entries WHERE kind=0 AND (path LIKE '%/HEAD' OR path LIKE '%/.git') ORDER BY path").iterate())) {
        if (path.endsWith("/.git")) out.files.push(path);
        const dir = path.endsWith("/HEAD") ? path.slice(0, -"/HEAD".length) : "";
        if (dir && (!dir.includes("/") || dir.endsWith("/.git") || dir.includes("/.git/modules/")) && folder.get(`${dir}/objects`)) out.dirs.push(dir);
      }
      return out;
    },
    /**
     * What came kept as a list of its own, for what changes after to be told by; what could not be put here is on it as
     * it was before, and named in it for the other machine's list to say the same.
     * @param {{ to: string, facts: Omit<import("./kept-list.js").KeptFacts, "read">, over?: string }} o
     */
    keep(o) {
      const without = putting ? putting.left() : [];
      // A list over another is true since that one was: what changed here meanwhile and was not asked about is not in it.
      const read = o.over ? readOf(o.over) : readNow();
      keepList(db, { ...o, without, facts: { ...o.facts, read, left: without.length > LEFT_MOST ? null : without } });
    },
    /** What came put in folders that stand here (put-in-place.js). @param {import("./put-in-place.js").Into} into */
    putting(into) {
      flush = true;
      return (putting = createPutting({ db, fact, hands, staged: at, bootedAt, sliceMs, into }));
    },
    fact,
    async close() {
      await hands.close();
      putting?.close();
      db.close();
    },
  };
}

/**
 * @typedef {ReturnType<typeof createLanding>} Landing
 * A root as it lands: its folder while it arrives, where it will stand, and the folders here that may hold the same
 * files already. @typedef {{ at: string, final: string, lend?: string[] }} LandingRoot
 */

/** The paths of a root, between two that are none: "/" and the character after it. @param {string} root */
const span = (root) => [`${root}/`, `${root}0`];

/**
 * Whether a link to a file can be made in a folder: Windows lets not every account make one. Tried with a link of its
 * own, taken away again. @param {string | undefined} folder
 */
function linksHere(folder) {
  if (process.platform !== "win32") return true;
  if (!folder) return false;
  const probe = longPath(join(folder, `.filament-link-${process.pid}`));
  try {
    symlinkSync("nowhere", probe, "file");
  } catch {
    return false;
  }
  unlinkSync(probe);
  return true;
}
