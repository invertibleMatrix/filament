// @ts-check
// Whether a database reads whole, on a thread of its own: the look a start takes on a drive whose last machine died
// (services/safe-copies.js), before anything opens it.
import { parentPort, workerData } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";

/** SQLite's own words for a file that is no longer a whole database: SQLITE_CORRUPT and SQLITE_NOTADB. */
const DAMAGED = new Set([11, 26]);
/** @type {{ file: string }} */
const { file } = workerData;
/** @type {{ state: "whole" | "damaged" | "unread", why: string, empty?: true }} */
let said = { state: "whole", why: "" };
try {
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout=5000");
    const found = db.prepare("PRAGMA quick_check(3)").all().map((r) => String(Object.values(r)[0]));
    if (found.join() !== "ok") said = { state: "damaged", why: found.join("; ") };
    // SQLite reads a file cut to nothing as a new database.
    else if (!db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) said = { state: "whole", why: "it holds no table", empty: true };
  } finally {
    db.close();
  }
} catch (/** @type {any} */ e) {
  said = { state: DAMAGED.has(Number(e?.errcode) & 0xff) ? "damaged" : "unread", why: String(e?.message || e) };
}
parentPort?.postMessage(said);
