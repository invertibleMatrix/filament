// @ts-check
// Moves what the archive wrote from its WAL into its file (a checkpoint), on a thread of its own. SQLite does it by
// itself on whichever connection's commit passes 1,000 pages: the server's thread, which then copied 4 MB to wherever
// they belong in a file of gigabytes and waited twice for the disk to say it has them — 130 ms on a computer at rest,
// one to two seconds beside a test suite or a build. Here the server's thread only ever appends.
//
// How much waits is read from the WAL itself, by SQLite's published format: each frame carries the salts of the header
// it was written under, and the frames of one header stand first, so a few reads find where they end.
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { workerData } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import { PACKING } from "./archive-body.js";

/** How often the WAL is looked at. */
const LOOK_MS = 1000;
/** The pages that make a checkpoint worth its two waits for the disk: SQLite's own figure. */
const PAGES = 1000;
/** How often one is tried again at once, for what was written while it ran: a WAL all moved is written from its start again. */
const PASSES = 3;
const HEADER = 32;
const FRAME = 24;
const { file, state } = /** @type {{ file: string, state: Int32Array }} */ (workerData);

/** The frames the WAL holds under its header, and which header that is. @param {number} fd @returns {{ salt: string, frames: number }} */
function waiting(fd) {
  const head = Buffer.alloc(HEADER);
  if (readSync(fd, head, 0, HEADER, 0) < HEADER) return { salt: "", frames: 0 };
  const size = head.readUInt32BE(8) + FRAME;
  const salt = head.toString("hex", 16, 24);
  const at = Buffer.alloc(8);
  const mine = (/** @type {number} */ i) => readSync(fd, at, 0, 8, HEADER + i * size + 8) === 8 && at.toString("hex") === salt;
  let lo = 0,
    hi = Math.max(0, Math.floor((fstatSync(fd).size - HEADER) / size));
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (mine(mid)) lo = mid + 1;
    else hi = mid;
  }
  return { salt, frames: lo };
}

/** @param {DatabaseSync} db @param {number} fd */
function run(db, fd) {
  const move = db.prepare("PRAGMA wal_checkpoint(PASSIVE)");
  let done = { salt: "", frames: 0 };
  while (Atomics.wait(state, 0, PACKING.GO, LOOK_MS) === "timed-out") {
    const { salt, frames } = waiting(fd);
    if (frames - (salt === done.salt ? done.frames : 0) < PAGES) continue;
    let moved = 0;
    for (let i = 0; i < PASSES && Atomics.load(state, 0) === PACKING.GO; i++) {
      const r = /** @type {{ log: number, checkpointed: number }} */ (/** @type {unknown} */ (move.get()));
      moved = r.checkpointed;
      if (moved >= r.log) break;
    }
    done = { salt, frames: moved };
  }
}

const db = new DatabaseSync(file);
try {
  db.exec("PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL; PRAGMA wal_autocheckpoint=0;");
  // Read once, so the WAL is there to open.
  db.prepare("SELECT COUNT(*) FROM schema_meta").get();
  const fd = openSync(`${file}-wal`, "r");
  try {
    run(db, fd);
  } finally {
    closeSync(fd);
  }
} finally {
  db.close();
}
