// How the archive keeps its messages' bodies: packed where that makes them smaller, the ones written before that packed
// on a thread of their own while the archive is in use, and the room it leaves given back to the disk when asked.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Archive } from "../src/services/memory/archive.js";
import { openText, sealBytes } from "../src/services/memory/archive-body.js";
import { sha256 } from "../src/core/hash.js";
import { world } from "./fixtures/memory-world.mjs";
import { removeDirs, until } from "./helpers/wait.js";

const dir = mkdtempSync(join(tmpdir(), "filament-archive-pack-"));
let seq = 0;
/** @type {Archive[]} */
const opened = [];
const open = (/** @type {{ file?: string, key?: Buffer | null, onShrink?: (free: number) => void }} */ o = {}) => {
  const a = new Archive({ ...o, file: o.file || join(dir, `a${++seq}.db`) });
  opened.push(a);
  return a;
};
after(async () => {
  for (const a of opened) a.close();
  await Promise.all(opened.map((a) => a.messagesPacked()));
  await removeDirs(dir);
});

const say = (/** @type {string} */ text) => ({ role: "user", content: [{ type: "text", text }] });
const long = (/** @type {number} */ i, lines = 60) => Array.from({ length: lines }, (_, n) => `${i}: line ${n} of the file src/services/part-${n % 7}.js`).join("\n");
const stored = (/** @type {Archive} */ a, /** @type {string} */ hash) => /** @type {Uint8Array} */ (a.db.prepare("SELECT body FROM messages WHERE hash = ?").get(hash)?.body);

/** An archive whose `n` messages were written before bodies were packed. @param {Buffer | null} key @param {number} n */
function writtenBefore(key, n, lines = 60) {
  const file = join(dir, `old${++seq}.db`);
  new Archive({ file, key }).close();
  const db = new DatabaseSync(file);
  db.exec("BEGIN");
  const put = db.prepare("INSERT INTO messages (hash, role, kind, bytes, truncated, body, created_at) VALUES (?, 'user', 'text', ?, 0, ?, 0)");
  /** @type {Map<string, any>} */
  const said = new Map();
  for (let i = 0; i < n; i++) {
    const json = JSON.stringify(say(i % 10 ? long(i, lines) : `short ${i}`));
    said.set(sha256(json), JSON.parse(json));
    put.run(sha256(json), Buffer.byteLength(json), sealBytes(Buffer.from(json), key));
  }
  db.exec("COMMIT");
  db.close();
  return { file, said };
}
/** @param {Archive} a @param {Map<string, any>} said */
const readsAlike = (a, said) => {
  for (const [hash, msg] of said) assert.deepEqual(a.getMessage(hash)?.message, msg);
};

for (const [name, key] of /** @type {[string, Buffer | null][]} */ ([["an encrypted archive", randomBytes(32)], ["a plaintext archive", null]])) {
  test(`${name}: a long message is packed as it is written, a short or a very large one is not, and each reads back as it was`, async () => {
    const a = open({ key });
    const over = key ? 28 : 0;
    const short = say("a short one");
    const msg = say(long(1));
    const large = say(long(2, 8000));
    const [s, m, l] = [short, msg, large].map((x) => a.putMessage("user", x));
    assert.equal(stored(a, s.hash).length, s.bytes + over, "short: as it is");
    assert.ok(stored(a, m.hash).length < m.bytes / 2, "long: packed");
    assert.equal(stored(a, l.hash).length, l.bytes + over, "very large: whole, so the write does not wait on it");
    assert.equal(m.bytes, Buffer.byteLength(JSON.stringify(msg)), "its size is still the message's");
    assert.deepEqual([s, m, l].map((x) => a.getMessage(x.hash)?.message), [short, msg, large]);
    assert.equal(a.messageTexts([m.hash]).get(m.hash), JSON.stringify(msg));
    a.packMessages();
    await a.messagesPacked();
    assert.ok(stored(a, l.hash).length < l.bytes / 2, "the very large one is packed on the thread");
    assert.deepEqual(a.getMessage(l.hash)?.message, large);
  });

  test(`${name}: older messages are packed while new ones are written, and all read as they did`, async () => {
    const { file, said } = writtenBefore(key, 1500);
    const a = open({ file, key });
    await a.messagesCounted();
    const before = a.counts();
    a.packMessages();
    let wrote = 0;
    while (a.space().packing != null) {
      const msg = say(long(10_000 + wrote++));
      said.set(a.putMessage("user", msg).hash, msg);
      await new Promise((r) => setTimeout(r, 5));
    }
    readsAlike(a, said);
    const now = a.counts();
    assert.equal(now.messages, Number(before.messages) + wrote);
    const hash = [...said.keys()][1];
    assert.ok(stored(a, hash).length < Buffer.byteLength(JSON.stringify(said.get(hash))) / 2);
    assert.equal(openText(stored(a, hash), key), JSON.stringify(said.get(hash)));
  });
}

test("packing cut short goes on from where it stopped, and one that does not open is left as it is", async () => {
  const key = randomBytes(32);
  const { file, said } = writtenBefore(key, 4000);
  const lost = [...said.keys()][5];
  const db = new DatabaseSync(file);
  db.prepare("UPDATE messages SET body = ? WHERE hash = ?").run(randomBytes(2000), lost);
  db.close();
  const a = open({ file, key });
  a.packMessages();
  await until(() => Number(a.schemaMetaGet("packedTo")) > 0, "a slice packed");
  a.close();
  await a.messagesPacked();
  const b = open({ file, key });
  const at = Number(b.schemaMetaGet("packedTo"));
  assert.ok(at > 0 && at < 4000, `stopped at ${at}`);
  b.packMessages();
  await b.messagesPacked();
  assert.equal(b.schemaMetaGet("packedTo"), 4000);
  assert.equal(stored(b, lost).length, 2000);
  said.delete(lost);
  readsAlike(b, said);
  b.packMessages();
  assert.equal(b.space().packing, null, "nothing left: no thread starts");
});

test("a backup taken while older messages are packed holds every one", async () => {
  const { file, said } = writtenBefore(null, 3000);
  const a = open({ file });
  a.packMessages();
  const copy = join(dir, "copy.db");
  await a.backupTo(copy);
  readsAlike(open({ file: copy }), said);
  await a.messagesPacked();
  assert.equal(a.schemaMetaGet("packedTo"), 3000, "and the packing went on after it");
});

test("the room packing leaves goes back to the disk at the next opening once asked, and not before", async () => {
  const key = randomBytes(32);
  const { file, said } = writtenBefore(key, 3000, 200);
  const a = open({ file, key });
  a.packMessages();
  await a.messagesPacked();
  const full = a.space();
  assert.ok(full.free > full.bytes / 4, `${full.free} of ${full.bytes} is empty`);
  assert.equal(a.shrinkAtOpen(true), null);
  assert.equal(a.space().asked, true);
  a.shrinkAtOpen(false);
  a.close();
  const b = open({ file, key });
  assert.equal(b.shrunk, null, "taken back: nothing happens");
  assert.equal(b.space().bytes, full.bytes);
  b.shrinkAtOpen(true);
  b.close();
  /** @type {number[]} */
  const told = [];
  const c = open({ file, key, onShrink: (free) => told.push(free) });
  assert.deepEqual(told, [full.free]);
  assert.ok(Number(c.shrunk?.freed) >= full.free / 2, `freed ${c.shrunk?.freed}`);
  const now = c.space();
  assert.deepEqual([now.asked, now.bytes < full.bytes - full.free / 2, now.last?.freed], [false, true, c.shrunk?.freed]);
  assert.ok(statSync(file).size <= now.bytes, "the file itself is smaller");
  assert.ok(statSync(`${file}-wal`).size < 2 ** 20, "and its log did not keep the room");
  readsAlike(c, said);
  c.close();
  assert.equal(open({ file, key }).shrunk, null, "once");
});

test("memory says the archive's size in words, and what giving its room back came to", () =>
  world({}, async (w) => {
    const a = w.svc.archive;
    const real = a.space.bind(a);
    const GB = 1024 ** 3;
    const words = (/** @type {Partial<ReturnType<Archive["space"]>>} */ s) => {
      a.space = () => ({ bytes: 10.5 * GB, free: 0, packing: null, asked: false, last: null, ...s });
      const { words, canShrink } = w.svc.archiveSpace();
      return [words, canShrink];
    };
    assert.deepEqual(words({}), ["10.5 GB on disk.", false]);
    assert.deepEqual(words({ packing: 0.417, free: GB }), ["10.5 GB on disk. Older messages are being packed smaller in the background, 41% so far.", false]);
    assert.deepEqual(words({ packing: 0.995, free: 6 * GB }), ["10.5 GB on disk, 6.0 GB of it empty. New chats fill that first.", true], "a day's few new ones are no news");
    assert.deepEqual(words({ asked: true, free: 6 * GB }), ["6.0 GB goes back to the disk when Filament next starts. That start takes about 2 minutes longer.", false]);
    assert.deepEqual(words({ free: 6 * GB, last: { at: 1, why: "the disk is full" } }), ["10.5 GB on disk, 6.0 GB of it empty. New chats fill that first. The last try to give room back stopped: the disk is full.", true]);
    a.space = real;
    assert.equal(w.svc.shrinkArchive(true).asked, true);
    w.svc.stop();
    w.svc.openedWith = null;
    await w.withEngine(() => w.svc.start());
    assert.equal(w.svc.archiveSpace().asked, false);
    assert.equal(typeof w.svc.archiveSpace().last.freed, "number");
  }));
