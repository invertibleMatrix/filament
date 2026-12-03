// @ts-check
// The desktop app's server writes to `<dataDir>\desktop\server.log` what it would print to a terminal, with the app's
// own lines among them (HarnessV3-Native NA2): kept to a few megabytes, the older half moved to `server.log.1`. Plain
// Node (NA-D13).
import { appendFileSync, closeSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync } from "node:fs";
import { appendFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";

/** Past this the log starts again, the old one kept beside it once. */
export const LOG_MAX_BYTES = 5 * 1024 * 1024;

/**
 * A writer for one log file. A write that fails is lost, never thrown: a log must not stop the app.
 * With `async: true` (the desktop main process), writes are coalesced and written asynchronously off the main thread
 * while tracking file size in memory; `flushSync()` drains any buffered lines synchronously before shutdown or reading
 * the tail.
 * @param {string} file @param {{ max?: number, now?: () => Date, async?: boolean }} [o]
 * @returns {{ write: (text: string) => void, line: (text: string) => void, flushSync: () => void }}
 */
export function createLog(file, { max = LOG_MAX_BYTES, now = () => new Date(), async: asyncMode = false } = {}) {
  let made = false;
  /** @type {number | null} */
  let knownSize = null;
  /** @type {string[]} */
  let pending = [];
  let inFlight = "";
  let scheduled = false;
  let draining = false;
  let drainGen = 0;

  const initSizeSync = () => {
    if (knownSize !== null) return knownSize;
    try {
      knownSize = statSync(file).size;
    } catch {
      knownSize = 0;
    }
    return knownSize;
  };

  /** @param {string} text */
  const writeSync = (text) => {
    try {
      if (!made) {
        mkdirSync(dirname(file), { recursive: true });
        made = true;
      }
      const bytes = Buffer.byteLength(text);
      const size = initSizeSync();
      if (size + bytes > max && size > 0) {
        rmSync(`${file}.1`, { force: true });
        renameSync(file, `${file}.1`);
        knownSize = 0;
      }
      appendFileSync(file, text);
      knownSize = (knownSize ?? 0) + bytes;
    } catch {
      knownSize = null;
    }
  };

  const scheduleDrain = () => {
    if (scheduled || draining || !pending.length) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      void drain();
    });
  };

  const drain = async () => {
    if (draining || !pending.length) return;
    draining = true;
    const gen = drainGen;
    try {
      while (pending.length && gen === drainGen) {
        inFlight = pending.join("");
        pending = [];
        try {
          if (!made) {
            await mkdir(dirname(file), { recursive: true });
            if (gen !== drainGen) return;
            made = true;
          }
          if (knownSize === null) {
            const size = await stat(file).then((s) => s.size, () => 0);
            if (gen !== drainGen) return;
            knownSize = size;
          }
          const bytes = Buffer.byteLength(inFlight);
          if (knownSize + bytes > max && knownSize > 0) {
            await rm(`${file}.1`, { force: true }).catch(() => {});
            if (gen !== drainGen) return;
            await rename(file, `${file}.1`).catch(() => {});
            if (gen !== drainGen) return;
            knownSize = 0;
          }
          const chunk = inFlight;
          inFlight = "";
          await appendFile(file, chunk);
          if (gen === drainGen) knownSize = (knownSize ?? 0) + bytes;
        } catch {
          if (gen === drainGen) {
            inFlight = "";
            knownSize = null;
          }
        }
      }
    } finally {
      draining = false;
      scheduleDrain();
    }
  };

  /** @param {string} text */
  const write = (text) => {
    if (!asyncMode) return writeSync(text);
    pending.push(text);
    scheduleDrain();
  };

  const flushSync = () => {
    if (!inFlight && !pending.length) return;
    drainGen++;
    const chunk = inFlight + pending.join("");
    inFlight = "";
    pending = [];
    writeSync(chunk);
  };

  return {
    write,
    line: (text) => write(`[desktop] ${now().toISOString()} ${text}\n`),
    flushSync,
  };
}

/**
 * What Filament itself said last, for a dialog: the log's last `n` lines that are not the app's own, each cut at 200
 * characters, read from its last 16 kB. A log that does not read is none.
 * @param {string} file @param {number} [n]
 * @returns {string[]}
 */
export function serverTail(file, n = 6) {
  let text = "";
  try {
    const size = statSync(file).size;
    const fd = openSync(file, "r");
    try {
      const want = Math.min(size, 16 * 1024);
      const buf = Buffer.alloc(want);
      readSync(fd, buf, 0, want, size - want);
      text = buf.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return [];
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("[desktop] "));
  return lines.slice(-n).map((l) => (l.length > 200 ? `${l.slice(0, 199)}…` : l));
}
