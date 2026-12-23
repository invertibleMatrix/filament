// @ts-check
// The copies Filament keeps by itself of a data folder that moves between machines (services/safe-copies.js): a
// database a machine that died left damaged is put back from the newest copy that reads whole, and what another version
// of Filament wrote is copied before this one opens it.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, writeFileSync, writeSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fenceWrites } from "../src/files/write-fence.js";
import { BackupManager, SAFE_COPIES_DIR } from "../src/services/memory/backup.js";
import { checkDb, copyStores, createSafeCopies } from "../src/services/safe-copies.js";
import { scratchDir } from "./helpers/scratch.js";
import { hosted } from "./helpers/embed.js";
import { until } from "./helpers/wait.js";

const fs = createRequire(import.meta.url)("node:fs");
const T0 = Date.parse("2026-12-23T09:00:00Z");
const DAY = 24 * 3600_000;

/** A database of `rows` rows, one of them `words`. @param {string} file @param {string} words */
function database(file, words, rows = 400) {
  mkdirSync(join(file, ".."), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY, words TEXT); CREATE INDEX IF NOT EXISTS ti ON t (words)");
  const put = db.prepare("INSERT INTO t (words) VALUES (?)");
  for (let i = 0; i < rows; i++) put.run(i ? `row ${i} ${"x".repeat(100)}` : words);
  db.close();
}
/** Its middle pages written over, as a drive that lost some leaves it. @param {string} file */
function damage(file) {
  const fd = openSync(file, "r+");
  writeSync(fd, Buffer.alloc(12_288, 7), 0, 12_288, 8192);
  closeSync(fd);
}
/** @param {string} file */
const firstOf = (file) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare("SELECT words FROM t ORDER BY id LIMIT 1").get()?.words;
  } finally {
    db.close();
  }
};

/** @param {{ left?: any, version?: string, room?: () => number, dir?: string }} [o] */
function copies({ left = null, version = "2.0.0", room, dir = scratchDir("filament-safe-") } = {}) {
  let at = T0;
  const folder = join(dir, "memory");
  /** @type {string[]} */
  const said = [];
  const backups = new BackupManager({ service: /** @type {any} */ ({ dataDir: dir, folder }), now: () => at });
  const safe = createSafeCopies({ dataDir: dir, folder: () => folder, version, left, now: () => at, say: (t) => void said.push(t), ...(room ? { room } : {}) });
  return { dir, folder, archive: join(folder, "archive.db"), engine: join(folder, "mnemosyne", "mnemosyne.db"), safe, backups, said, pass: (/** @type {number} */ ms) => void (at += ms), list: () => backups.safeCopies() };
}
/** What a machine that died left, unless said. */
const leftBy = (/** @type {any} */ o = {}) => ({ version: "2.0.0", clean: false, lastAt: T0 - 60_000, ...o });

describe("safe copies", () => {
  test("a look at a database tells one that is damaged from one that is not there to read", async () => {
    const dir = scratchDir("filament-look-");
    const file = join(dir, "a.db");
    database(file, "whole");
    assert.deepEqual(await checkDb(file), { state: "whole", why: "" });
    damage(file);
    assert.equal((await checkDb(file)).state, "damaged");
    writeFileSync(join(dir, "nothing.db"), "");
    assert.deepEqual(await checkDb(join(dir, "nothing.db")), { state: "whole", why: "it holds no table", empty: true });
    writeFileSync(join(dir, "text.db"), "no database at all, and long enough to have a header of its own".repeat(20));
    assert.equal((await checkDb(join(dir, "text.db"))).state, "damaged");
    assert.equal((await checkDb(join(dir, "none", "b.db"))).state, "unread");
  });

  test("a damaged database is set aside and the newest whole copy takes its place; the others stay as they are", async () => {
    const c = copies({ left: leftBy() });
    database(c.archive, "monday");
    database(c.engine, "engine monday");
    await c.safe.daily();
    c.pass(DAY + 1);
    writeFileSync(join(c.folder, "memory.json"), "{}");
    const db = new DatabaseSync(c.archive);
    db.exec("UPDATE t SET words = 'tuesday' WHERE id = 1");
    db.close();
    await c.safe.daily();
    assert.equal(c.list().length, 2);
    const e = new DatabaseSync(c.engine);
    e.exec("UPDATE t SET words = 'engine today' WHERE id = 1");
    e.close();
    damage(c.archive);
    await c.safe.beforeOpen();
    assert.equal(firstOf(c.archive), "tuesday");
    assert.equal(firstOf(c.engine), "engine today", "the engine's own was whole");
    assert.deepEqual(c.safe.state(), { state: "restored", copy: c.list()[0].at });
    assert.equal(readdirSync(c.folder).filter((n) => /^archive\.db\.damaged-/.test(n)).length, 1, "the damaged one is kept");
    assert.match(c.said.join(), /archive\.db was damaged as the machine before died; the copy of 2026-12-24T09:00:00.001Z took its place/);

    // The newest copy damaged too, on the same drive: the one before it.
    const newest = join(c.list()[0].dir, "archive.db.gz");
    writeFileSync(newest, readFileSync(newest).subarray(0, 100));
    damage(c.archive);
    await c.safe.beforeOpen();
    assert.equal(firstOf(c.archive), "monday");
  });

  test("a database cut to nothing is put back where a copy holds more, and is a new one where none does", async () => {
    const c = copies({ left: leftBy() });
    database(c.archive, "monday");
    await c.safe.daily();
    c.pass(1000);
    writeFileSync(c.archive, "");
    await c.safe.beforeOpen();
    assert.deepEqual([firstOf(c.archive), c.safe.state().state], ["monday", "restored"]);
    const first = copies({ left: leftBy() });
    mkdirSync(first.folder, { recursive: true });
    writeFileSync(first.archive, "");
    assert.equal(await first.safe.beforeOpen(), true);
    assert.deepEqual([first.safe.state().state, first.said], ["whole", []]);
  });

  test("a start that died with the damaged database set aside and nothing in its place yet does it over, and none begins empty", async () => {
    const c = copies({ left: leftBy() });
    database(c.archive, "monday");
    await c.safe.daily();
    const db = new DatabaseSync(c.archive);
    db.exec("UPDATE t SET words = 'tuesday' WHERE id = 1");
    db.close();
    // Set aside, and whole after all: it goes back as it was.
    renameSync(c.archive, `${c.archive}.damaged-2026-12-23T08-59-00`);
    await c.safe.beforeOpen();
    assert.deepEqual([firstOf(c.archive), c.safe.state().state], ["tuesday", "whole"]);
    damage(c.archive);
    renameSync(c.archive, `${c.archive}.damaged-2026-12-23T08-59-30`);
    await c.safe.beforeOpen();
    assert.deepEqual([firstOf(c.archive), c.safe.state().state], ["monday", "restored"]);
  });

  // An older copy of it would bring back what the person had forgotten since.
  test("the engine's own database, damaged beside a whole archive, is set aside for it to begin anew", async () => {
    const c = copies({ left: leftBy({ version: "1.0.0" }) });
    database(c.archive, "chats");
    database(c.engine, "engine");
    await c.safe.daily();
    damage(c.engine);
    c.pass(1000);
    assert.equal(await c.safe.beforeOpen(), true);
    assert.deepEqual([existsSync(c.engine), c.safe.engineAnew(), firstOf(c.archive), c.safe.state()], [false, true, "chats", { state: "restored", copy: null }]);
    assert.equal(readdirSync(join(c.engine, "..")).filter((n) => /^mnemosyne\.db\.damaged-/.test(n)).length, 1, "the damaged one is kept");
    assert.equal(c.list()[0].reason, "before 2.0.0", "put right, what another version wrote is copied all the same");
    const both = copies({ left: leftBy() });
    database(both.archive, "chats");
    await both.safe.beforeOpen();
    assert.equal(both.safe.engineAnew(), false);
  });

  test("a restore a machine died in is ended before memory opens: taken back while a copy is not in its place, else done", async () => {
    // As it dies with each of its files where the step before left them.
    const steps = /** @type {[string, string][][]} */ ([
      [["archive.db", "archive.db.replaced"]],
      [["archive.db", "archive.db.replaced"], ["engine.db", "engine.db.replaced"]],
      [["archive.db", "archive.db.replaced"], ["engine.db", "engine.db.replaced"], ["archive.db.restoring", "archive.db"]],
      [["archive.db", "archive.db.replaced"], ["engine.db", "engine.db.replaced"], ["archive.db.restoring", "archive.db"], ["engine.db.restoring", "engine.db"]],
    ]);
    for (const [i, moves] of [[], ...steps].entries()) {
      const c = copies({ left: leftBy() });
      const at = (/** @type {string} */ n) => (n.startsWith("engine") ? c.engine + n.slice(9) : join(c.folder, n));
      for (const n of ["archive.db", "engine.db"]) {
        database(at(n), "live", 3);
        database(at(`${n}.restoring`), "copy", 3);
      }
      for (const [from, to] of moves) renameSync(at(from), at(to));
      assert.equal(await c.safe.beforeOpen(), true);
      const done = i === steps.length;
      assert.deepEqual([firstOf(c.archive), firstOf(c.engine), c.safe.state().state], done ? ["copy", "copy", "whole"] : ["live", "live", "whole"], `after ${i} steps`);
      assert.deepEqual([...readdirSync(c.folder), ...readdirSync(join(c.engine, ".."))].sort(), ["archive.db", "mnemosyne", "mnemosyne.db"]);
    }
  });

  // Whichever two of its steps the drive refuses, one of them while it puts the first right.
  test("a restore that fails, and fails to put itself right, loses no database: the next start has all of them as they were", async () => {
    const from = copies();
    for (const [f, words] of [[from.archive, "copy"], [from.engine, "copy"]]) database(f, words, 3);
    const { dir: backup } = await from.backups.run({ folder: join(from.dir, "mine") });
    // As a machine that died leaves them: what was written last is in the file beside it.
    const live = copies();
    const open = [live.archive, live.engine].map((f) => {
      database(f, "checkpointed", 3);
      const db = new DatabaseSync(f);
      db.exec("PRAGMA journal_mode=WAL; UPDATE t SET words = 'live' WHERE id = 1");
      return db;
    });
    /** @param {number[]} refused */
    const restored = async (refused) => {
      const c = copies({ left: leftBy({ clean: true }) });
      mkdirSync(join(c.engine, ".."), { recursive: true });
      for (const [a, b] of [[live.archive, c.archive], [live.engine, c.engine]]) for (const end of ["", "-wal"]) copyFileSync(a + end, b + end);
      let asked = 0;
      const allow = fenceWrites(() => {
        if (refused.includes(++asked)) throw new Error("the drive takes nothing");
      });
      const failed = await c.backups.restoreFiles(backup, c.folder).then(() => false, () => true).finally(allow);
      assert.equal(await c.safe.beforeOpen(), true);
      const found = [firstOf(c.archive), firstOf(c.engine)];
      assert.deepEqual(found, failed ? ["live", "live"] : ["copy", "copy"], `refused ${refused}`);
      assert.deepEqual(readdirSync(c.folder).filter((n) => /restoring|replaced/.test(n)), [], `refused ${refused}`);
      return asked;
    };
    const steps = await restored([]);
    assert.ok(steps >= 6);
    for (let a = 1; a <= steps; a++) for (let b = a; b <= a + 5; b++) await restored([a, b]);
    for (const db of open) db.close();

    const c = copies({ left: leftBy() });
    database(c.archive, "live", 3);
    renameSync(c.archive, `${c.archive}.replaced`);
    assert.equal(await c.safe.beforeOpen(), true);
    assert.equal(firstOf(c.archive), "live", "with no copy beside it, nothing else is what it was");
  });

  test("a copy the drive does not answer for is kept: it is neither damaged nor gone", async () => {
    const c = copies();
    database(c.archive, "one");
    await c.safe.daily();
    c.pass(DAY);
    const first = c.list()[0].dir;
    const { statSync, existsSync: exists } = fs;
    const unread = (/** @type {unknown} */ f) => String(f) === join(first, "archive.db.gz");
    fs.statSync = (/** @type {any[]} */ ...a) => {
      if (unread(a[0])) throw Object.assign(new Error("EIO: i/o error, stat"), { code: "EIO" });
      return statSync(...a);
    };
    fs.existsSync = (/** @type {string} */ f) => !unread(f) && exists(f);
    syncBuiltinESMExports();
    try {
      await c.safe.daily();
    } finally {
      Object.assign(fs, { statSync, existsSync: exists });
      syncBuiltinESMExports();
    }
    assert.deepEqual([c.list().length, (await c.backups.verify(first)).ok], [2, true]);
  });

  test("where a database set aside cannot go back, memory stays closed: an empty one would take its place", async () => {
    const c = copies({ left: leftBy() });
    database(c.archive, "monday");
    renameSync(c.archive, `${c.archive}.damaged-2026-12-23T08-59-00`);
    const open = fenceWrites(() => { throw new Error("the drive takes nothing"); });
    try {
      assert.equal(await c.safe.beforeOpen(), false);
    } finally {
      open();
    }
    assert.deepEqual([c.safe.state().state, existsSync(c.archive)], ["unread", false]);
    assert.equal(await c.safe.beforeOpen(), true);
    assert.equal(firstOf(c.archive), "monday");
  });

  test("a database that could not be looked at is said, and opens as it is", async () => {
    const dir = scratchDir("filament-safe-");
    const file = join(dir, "memory", "archive.db");
    database(file, "one");
    const safe = createSafeCopies({ dataDir: dir, folder: () => join(dir, "memory"), version: "2.0.0", left: leftBy(), check: async () => ({ state: "unread", why: "no memory for it" }) });
    await safe.beforeOpen();
    assert.deepEqual([safe.state(), firstOf(file)], [{ state: "unread", copy: null }, "one"]);
  });

  test("a copy its machine died making is taken away, and a copy that no longer reads whole keeps no place of a good one", async () => {
    const c = copies();
    database(c.archive, "one");
    await c.safe.daily();
    const first = c.list()[0];
    const half = join(c.dir, SAFE_COPIES_DIR, "filament-memory-2026-12-23T10-00-00");
    mkdirSync(half);
    writeFileSync(join(half, "archive.db.gz"), "half of it");
    for (let i = 0; i < 2; i++) {
      c.pass(DAY);
      await c.safe.daily();
      if (!i) writeFileSync(join(c.list()[0].dir, "archive.db.gz"), "no longer a copy");
    }
    assert.equal(existsSync(half), false);
    assert.equal(c.list().length, 2);
    assert.equal(c.list()[1].name, first.name, "the damaged one went in its stead");
  });

  test("a copy the drive does not give now is no damaged one, two in one second have a name each, and those of another memory folder are its own", async () => {
    const c = copies();
    database(c.archive, "one");
    await c.safe.daily();
    c.pass(DAY);
    const read = BackupManager.prototype.verify;
    BackupManager.prototype.verify = async () => { throw new Error("EIO"); };
    try {
      await c.safe.daily();
    } finally {
      BackupManager.prototype.verify = read;
    }
    assert.equal(c.list().length, 2);
    const [a, b] = [await c.backups.run({ folder: join(c.dir, "mine") }), await c.backups.run({ folder: join(c.dir, "mine") })];
    assert.notEqual(a.name, b.name);
    const elsewhere = new BackupManager({ service: /** @type {any} */ ({ dataDir: c.dir, folder: join(c.dir, "other") }) });
    assert.deepEqual(elsewhere.safeCopies(), []);
    // A file its manifest does not name was never looked at: it takes no database's place.
    const dir = c.list()[0].dir;
    writeFileSync(join(dir, "mnemosyne.db.gz"), "put there since");
    await c.backups.restoreFiles(dir, c.folder);
    assert.equal(existsSync(c.engine), false);
  });

  test("with no copy it opens as it is and says so; a machine that stopped cleanly is not looked at", async () => {
    const c = copies({ left: leftBy() });
    database(c.archive, "first");
    damage(c.archive);
    const was = readFileSync(c.archive);
    await c.safe.beforeOpen();
    assert.deepEqual(c.safe.state(), { state: "damaged", copy: null });
    assert.deepEqual(readFileSync(c.archive), was, "nothing is taken away");
    assert.match(c.said.join(), /no copy of it reads whole/);
    const clean = copies({ left: leftBy({ clean: true }), dir: c.dir });
    await clean.safe.beforeOpen();
    assert.deepEqual([clean.safe.state().state, clean.said], ["whole", []]);
  });

  test("a copy is made once a day, of a database that reads whole, where the drive has room for it", async () => {
    const c = copies();
    await c.safe.daily();
    assert.equal(c.list().length, 0, "nothing to copy yet");
    database(c.archive, "one");
    const copying = c.safe.daily();
    assert.equal(c.safe.copying(), T0, "a website that asks is told, and lets the machine run");
    await copying;
    assert.equal(c.safe.copying(), null);
    c.pass(DAY - 1000);
    await c.safe.daily();
    assert.equal(c.list().length, 1);
    for (let i = 0; i < 3; i++) {
      c.pass(DAY);
      await c.safe.daily();
    }
    assert.equal(c.list().length, 2, "the older ones went");
    c.pass(DAY);
    damage(c.archive);
    const had = c.list().map((x) => x.name);
    await c.safe.daily();
    assert.deepEqual(c.list().map((x) => x.name), had, "a damaged database takes no good copy's place");
    const full = copies({ room: () => 10 });
    database(full.archive, "one");
    await full.safe.daily();
    assert.equal(full.list().length, 0);
  });

  test("what another version wrote is copied before this one opens it, and stays beside the daily ones", async () => {
    const c = copies({ left: leftBy({ version: "1.0.0", clean: true }) });
    database(c.archive, "by 1.0.0");
    await c.safe.beforeOpen();
    assert.deepEqual(c.list().map((x) => x.reason), ["before 2.0.0"]);
    for (let i = 0; i < 3; i++) {
      c.pass(DAY);
      await c.safe.daily();
    }
    assert.deepEqual(c.list().map((x) => x.reason), ["daily", "daily", "before 2.0.0"]);
    const same = copies({ left: leftBy({ clean: true }) });
    database(same.archive, "by 2.0.0");
    await same.safe.beforeOpen();
    assert.equal(same.list().length, 0);
    assert.equal(c.backups.heldSince(), T0, "a chat deleted since may be in it");
  });

  test("the settings files are copied at the start: once a day, and before another version reads them", () => {
    const dir = scratchDir("filament-stores-");
    mkdirSync(join(dir, "spaces"));
    writeFileSync(join(dir, "agents.json"), "one");
    writeFileSync(join(dir, "secret.key"), "k");
    writeFileSync(join(dir, "ops.jsonl"), "a log");
    writeFileSync(join(dir, "spaces", "p.json"), "space");
    const first = copyStores({ dataDir: dir, version: "1.0.0", left: null, now: () => T0 });
    assert.ok(first);
    assert.deepEqual(readdirSync(first).sort(), ["agents.json", "secret.key", "spaces"]);
    assert.equal(copyStores({ dataDir: dir, version: "1.0.0", left: leftBy({ version: "1.0.0" }), now: () => T0 + 1000 }), null);
    writeFileSync(join(dir, "agents.json"), "two");
    const moved = copyStores({ dataDir: dir, version: "2.0.0", left: leftBy({ version: "1.0.0", lastAt: T0 + 30_000 }), now: () => T0 + 60_000 });
    assert.match(String(moved), /-1\.0\.0$/);
    assert.equal(readFileSync(join(String(moved), "agents.json"), "utf8"), "two");
    assert.deepEqual(readdirSync(join(dir, SAFE_COPIES_DIR)).filter((n) => n.endsWith(".part")), []);
  });
});

test("a Filament whose machine died starts with yesterday's copy in a damaged file's place, and says so to the website", async () => {
  const lease = (/** @type {number} */ number, /** @type {any} */ left) => ({ number, left, held: { dir: scratchDir("filament-claims-"), number, by: `m${number}` }, guard: () => {}, opens: () => {}, onLost: () => {}, release: () => {} });
  const one = await hosted({ start: { keep: true, overrides: { lease: lease(1, null) } } });
  const dir = one.t.dataDir;
  try {
    const own = await one.own({ title: "The race game" });
    assert.ok(own);
    assert.deepEqual((await one.site.call(one.door, "GET", "/embed/v1/state")).body.machine, { number: 1, data: { state: "whole", copy: null } });
    const app = /** @type {any} */ (one.t.app);
    const safe = createSafeCopies({ dataDir: dir, folder: () => app.memory.folderPath(), archive: () => app.memory.archive, version: "1.0.0", left: null });
    await safe.daily();
  } finally {
    await one.stop();
  }
  damage(join(dir, "mem", "archive.db"));
  const two = await hosted({ start: { dataDir: dir, overrides: { lease: lease(2, leftBy()) } } });
  try {
    await until(async () => (await two.site.call(two.door, "GET", "/embed/v1/state")).status === 200, "memory is open");
    const state = (await two.site.call(two.door, "GET", "/embed/v1/state")).body;
    assert.deepEqual([state.machine.number, state.machine.data.state], [2, "restored"]);
    const list = await (await two.t.api("/api/memory/sessions?limit=20")).json();
    assert.match(JSON.stringify(list), /The race game/);
    const { backups } = await (await two.t.api("/api/memory/backups")).json();
    assert.deepEqual(backups.map((/** @type {any} */ b) => b.reason.split(" ")[0]), ["before", "daily"], "the Memory page can put either back too");
    // The engine begins empty: each memory that stands is told it again, by itself.
    const { memory } = /** @type {any} */ (two.t.app);
    await memory.engineStart;
    const items = memory.archive.items;
    const [stands, gone] = ["The track is a loop.", "The track is a line."].map((text) => items.add({ kind: "fact", text, status: "inferred", memoryId: `old-${text.at(-2)}` }).id);
    items.setStatus(gone, "dismissed");
    memory.engineAnew();
    assert.deepEqual([items.get(stands).memory_id, items.get(gone).memory_id], [null, null]);
    memory.brain.outbox.drain();
    await until(() => !!items.get(stands).memory_id, "the engine was told again");
    assert.equal(items.get(gone).memory_id, null, "what was forgotten stays so");
  } finally {
    await two.stop();
  }
});
