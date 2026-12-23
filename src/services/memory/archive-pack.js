// @ts-check
// Packs the archive's messages kept whole, on a thread of its own: those written before bodies were packed, and the
// large ones `sealText` leaves. It goes by rowid from where the last run stopped (`packedTo` in schema_meta, written
// with each slice), so a run cut short goes on at the next. A slice is read and packed outside any transaction and
// written in a short one, and the thread rests twice as long as it worked: the archive's own connection never waits
// long for its turn to write. `state` holds it between two slices (a backup under way) or ends it.
import { workerData } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import { takenOver } from "../lease.js";
import { PACKING, repacked } from "./archive-body.js";

/** What a slice reads at most: bytes of bodies, and messages. */
const SLICE_BYTES = 1024 * 1024;
const SLICE_ROWS = 256;
const { file, state, delay, drive, ...data } = /** @type {{ file: string, key: Uint8Array | null, state: Int32Array, delay: number, drive: import("../lease.js").Held | null }} */ (workerData);
const key = data.key && Buffer.from(data.key);
const { GO, STOP, HOLD } = PACKING;

/** Waits `ms`, and as long as it is held; false once it is to end. @param {number} ms */
function rest(ms) {
  Atomics.wait(state, 0, GO, ms);
  while (Atomics.load(state, 0) === HOLD) Atomics.wait(state, 0, HOLD);
  return Atomics.load(state, 0) !== STOP;
}

/** @param {DatabaseSync} db */
function run(db) {
  // Checkpointed here, by the thread that fills the WAL, before it grows to where the archive's connection would.
  db.exec("PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL; PRAGMA wal_autocheckpoint=500;");
  const next = db.prepare("SELECT rowid AS id, hash, body FROM messages WHERE rowid > ? ORDER BY rowid");
  const put = db.prepare("UPDATE messages SET body = ? WHERE rowid = ? AND hash = ?");
  const mark = db.prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('packedTo', ?)");
  let at = Number(JSON.parse(String(db.prepare("SELECT value FROM schema_meta WHERE key = 'packedTo'").get()?.value ?? "0")));
  for (;;) {
    const began = performance.now();
    /** @type {[Buffer, number, string][]} */
    const small = [];
    let read = 0,
      rows = 0,
      to = at;
    for (const r of next.iterate(at)) {
      const body = /** @type {Uint8Array} */ (r.body);
      to = Number(r.id);
      const less = repacked(body, key);
      if (less) small.push([less, to, String(r.hash)]);
      read += body.length;
      if (++rows >= SLICE_ROWS || read >= SLICE_BYTES) break;
    }
    if (!rows || (drive && takenOver(drive))) return;
    db.exec("BEGIN IMMEDIATE");
    for (const s of small) put.run(...s);
    mark.run(String(to));
    db.exec("COMMIT");
    at = to;
    if (!rest(2 * (performance.now() - began))) return;
  }
}

if (rest(delay)) {
  const db = new DatabaseSync(file);
  try {
    run(db);
  } finally {
    db.close();
  }
}
