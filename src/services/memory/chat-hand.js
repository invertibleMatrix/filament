// @ts-check
// A package of chats made, staged or settled (chat-pack.js) on a thread of its own: a long chat's messages are hundreds of
// megabytes to open and seal. The thread has its own connection to the archive, writes to it in short transactions and
// rests between them as long as each took, so the server's own writes wait for none of it. It ends its work where it is
// told to (`state`), never by being cut off: a thread that dies in a write would leave the archive locked.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { parentPort, workerData } from "node:worker_threads";
import { pathsThere } from "../../core/chat-rows.js";
import { removeTreeSync } from "../../files/remove-tree.js";
import { fenceWrites, mayWrite } from "../../files/write-fence.js";
import { takenOver } from "../lease.js";
import { Archive } from "./archive.js";
import { STORES, indexChat, packChats, readChats, settleChats, settleFiles, takeIn } from "./chat-pack.js";

const { op, file, drive, state, ...o } = /** @type {any} */ (workerData);
const buffer = (/** @type {Uint8Array | null} */ k) => k && Buffer.from(k);
const keys = { key: buffer(o.key), secretKey: buffer(o.secretKey) };

const look = () => {
  if (Atomics.load(state, 0)) throw Object.assign(new Error("stopped"), { code: "STOPPED" });
};
// On a drive that moves between machines: nothing more is written once another has it, and each file's name is on the
// drive as it is given.
if (drive)
  fenceWrites(() => {
    if (takenOver(drive)) throw Object.assign(new Error("another machine has the data folder now"), { code: "TAKEN_OVER" });
  });
/** Between two writes to the archive in use. @param {number} ms */
const rest = (ms) => {
  Atomics.wait(state, 0, 0, ms);
  look();
  mayWrite();
};
/** The stores' files as a staged chat keeps them. @param {string} dir */
const storesIn = (dir) => STORES.map((name) => ({ name, dir: join(dir, name) }));
/** @template T @param {DatabaseSync} db @param {(db: DatabaseSync) => T} fn */
const closing = (db, fn) => {
  try {
    return fn(db);
  } finally {
    db.close();
  }
};

const work = {
  pack: () => closing(new DatabaseSync(file, { readOnly: true }), (db) => packChats(db, o.ids, keys, { out: o.out, seal: Buffer.from(o.seal), stores: o.stores, machine: { name: o.machine, named: new Set(o.named), models: o.models }, look })),

  /** The package in an archive of its own, packed again there: what it came to is what was sent, or it is refused. */
  stage() {
    const staged = join(o.at, "chat.db"), files = join(o.at, "files");
    removeTreeSync(o.at);
    mkdirSync(files, { recursive: true });
    const a = new Archive({ file: staged, ...keys, index: false });
    try {
      const packed = takeIn(a.db, keys, { from: o.from, seal: Buffer.from(o.seal), files, look });
      const again = readChats(a.db, packed.chats.map((c) => c.id), keys, { stores: storesIn(files), look });
      if (again.digest !== packed.digest || !isDeepStrictEqual(again.chats, packed.chats)) throw Object.assign(new Error("the chat taken in here does not read as the one that was sent"), { code: "DIFFERS" });
      a.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); // whole in its file, and on the disk
      return packed;
    } finally {
      a.close();
    }
  },

  settle: () =>
    closing(new DatabaseSync(file), (db) => {
      // Checkpointed here, by the thread that fills the WAL, before it grows to where the server's connection would.
      db.exec(`PRAGMA busy_timeout=5000; PRAGMA synchronous=${drive ? "FULL" : "NORMAL"}; PRAGMA foreign_keys=ON; PRAGMA wal_autocheckpoint=500;`);
      const staged = join(o.at, "chat.db"), paths = pathsThere(o.homes);
      const there = (/** @type {any} */ meta) => meta?.arrived?.transfer === o.transfer;
      const put = closing(new DatabaseSync(staged, { readOnly: true }), (chat) =>
        settleChats(db, staged, chat, keys, { ids: o.ids, projects: o.projects, works: o.works, paths, me: o.me, meta: { arrived: { transfer: o.transfer, rest: true, due: true }, ...(o.went && { machine: { ...o.went, id: o.transfer, homes: o.homes } }) }, there, back: o.back, rest }));
      const apart = settleFiles(join(o.at, "files"), o.stores, paths, { back: o.back });
      if (o.chars) for (const id of o.ids) indexChat(db, id, keys, { chars: o.chars, rest });
      return { put, apart };
    }),
};

try {
  parentPort?.postMessage({ done: work[/** @type {keyof typeof work} */ (op)]() });
} catch (/** @type {any} */ e) {
  parentPort?.postMessage({ error: String(e?.message || e), code: e?.code });
}
