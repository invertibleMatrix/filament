// @ts-check
// The archive's checkpoints on a thread of their own: what was written reaches the file while the archive is in use and
// its own connection only appends, the WAL is written from its start again, and a close lets the file go.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, renameSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Archive } from "../src/services/memory/archive.js";
import { removeDirs, until } from "./helpers/wait.js";

const dir = mkdtempSync(join(tmpdir(), "filament-archive-checkpoint-"));
/** @type {Archive[]} */
const opened = [];
after(async () => {
  for (const a of opened) a.close();
  await Promise.all(opened.map((a) => a.checkpointsEnded()));
  await removeDirs(dir);
});
const size = (/** @type {string} */ file) => statSync(file, { throwIfNoEntry: false })?.size ?? 0;
/** About `mb` of messages, that pack to no less. @param {Archive} a @param {number} mb @returns {string[]} */
const write = (a, mb) => Array.from({ length: mb * 20 }, () => a.putMessage("user", { role: "user", content: [{ type: "text", text: randomBytes(50_000).toString("base64") }] }).hash);

// (fails before: yes — the commit that passed 1,000 pages moved them and waited for the disk, on the server's thread)
test("what is written reaches the file while the archive is in use, by the thread alone", async () => {
  const file = join(dir, "apart.db");
  const a = new Archive({ file });
  opened.push(a);
  a.checkpointApart();
  const autocheckpoint = () => Number(Object.values(a.db.prepare("PRAGMA wal_autocheckpoint").get() || {})[0]);
  assert.ok(autocheckpoint() > 20_000, "this connection's own only where the thread is far behind");
  const before = size(file);
  const hashes = write(a, 8);
  assert.equal(size(file), before, "the write itself moved nothing");
  await until(() => size(file) > before + 6 * 1024 ** 2, "the thread's checkpoint", { timeoutMs: 15_000 });
  // All of it moved, the WAL is written from its start again: it does not grow by what comes after.
  await until(() => Number(a.db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get()?.log) >= 0, "the WAL settled");
  const wal = size(`${file}-wal`);
  hashes.push(...write(a, 4));
  assert.equal(size(`${file}-wal`), wal);
  for (const h of hashes) assert.ok(a.getMessage(h), h);
  a.close();
  await a.checkpointsEnded();
  renameSync(file, join(dir, "moved.db"));
  const again = new Archive({ file: join(dir, "moved.db") });
  opened.push(again);
  for (const h of hashes) assert.ok(again.getMessage(h), h);
});

test("less than a checkpoint's worth waits in the WAL, and the last close moves it", async () => {
  const file = join(dir, "little.db");
  const a = new Archive({ file });
  opened.push(a);
  a.checkpointApart();
  const before = size(file);
  write(a, 1);
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(size(file), before);
  a.close();
  await a.checkpointsEnded();
  assert.ok(size(file) > before + 0.8 * 1024 ** 2);
  assert.equal(size(`${file}-wal`), 0);
});

test("a database in memory, and an archive on a drive that is handed on, do their own", () => {
  const own = (/** @type {Archive} */ a) => Number(Object.values(a.db.prepare("PRAGMA wal_autocheckpoint").get() || {})[0]);
  const a = new Archive({ file: ":memory:" });
  const b = new Archive({ file: join(dir, "drive.db"), drive: /** @type {any} */ ({}) });
  opened.push(a, b);
  for (const x of [a, b]) {
    x.checkpointApart();
    assert.equal(own(x), 1000);
  }
});
