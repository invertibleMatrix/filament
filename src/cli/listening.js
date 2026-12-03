// @ts-check
// Where a running Filament listens, for the command line (the owner's of 11-05: "a full Filament CLI that drives and
// controls Filament"): the server writes `listening.json` in its data folder once it listens — its address, its process
// and its version — and takes it away as it stops. `filament status` and every command that asks the server reads it,
// so a port picked at start (`--port 0`) or changed since is found, never guessed from the config. A file whose process
// is gone (Filament was killed) is no Filament.
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The file's name, in the data folder. */
export const LISTENING_FILE = "listening.json";

/**
 * A file written whole: beside it first and on the disk, then renamed over it, so a read meanwhile (the CLI's, filament
 * update's) never finds it cut short, nor a crash (x92). Written in place where the rename is refused.
 * @param {string} file @param {string} text
 */
export const writeWhole = (file, text) => {
  const part = `${file}.${process.pid}.part`;
  try {
    writeFileSync(part, text, { flush: true });
    renameSync(part, file);
  } catch {
    rmSync(part, { force: true });
    writeFileSync(file, text, { flush: true });
  }
};

/**
 * What the file says. `url`: where this machine reaches it — a wildcard host is 127.0.0.1, an IPv6 address bracketed.
 * @typedef {{ url: string, host: string, port: number, pid: number, version: string, startedAt: number }} Listening
 */

/**
 * The URL this machine reaches a listener at. @param {string} host @param {number} port
 */
export function listeningUrl(host, port) {
  const h = String(host || "").trim();
  const at = !h || h === "0.0.0.0" || h === "::" || h === "[::]" ? "127.0.0.1" : h.includes(":") && !h.startsWith("[") ? `[${h}]` : h;
  return `http://${at}:${port}`;
}

/**
 * Write it, whole, as the server listens. What fails is the caller's to log: a Filament that cannot write it still serves.
 * @param {string} dataDir @param {Omit<Listening, "url">} o
 */
export function writeListening(dataDir, o) {
  /** @type {Listening} */
  const row = { url: listeningUrl(o.host, o.port), ...o };
  writeWhole(join(dataDir, LISTENING_FILE), `${JSON.stringify(row, null, 2)}\n`);
  return row;
}

/**
 * Take it away, as the server stops — only where it is this process's: a second Filament's on the same folder stays.
 * @param {string} dataDir @param {number} pid
 */
export function removeListening(dataDir, pid) {
  const now = readListening(dataDir, { alive: () => true });
  if (now && now.pid !== pid) return;
  rmSync(join(dataDir, LISTENING_FILE), { force: true });
}

/** Whether a process runs. @param {number} pid */
export const processRuns = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (/** @type {any} */ e) {
    // EPERM: it runs, as another user's.
    return e?.code === "EPERM";
  }
};

/**
 * What the file says, or null: none, unreadable, or its process gone.
 * @param {string} dataDir @param {{ alive?: (pid: number) => boolean }} [o]
 * @returns {Listening | null}
 */
export function readListening(dataDir, { alive = processRuns } = {}) {
  try {
    const row = JSON.parse(readFileSync(join(dataDir, LISTENING_FILE), "utf8"));
    if (!row || typeof row.url !== "string" || !Number.isInteger(row.port) || !Number.isInteger(row.pid)) return null;
    return alive(row.pid) ? row : null;
  } catch {
    return null;
  }
}

/**
 * The start lock's name, in the data folder: the Filament that starts there holds it from before it opens anything —
 * its config, its devices, its archive — until it ends. `listening.json` comes only once it listens, and a first start
 * opens memory for a minute or more before that (the hunt on x46).
 */
export const START_LOCK = "filament.lock";
/** The exit of a start refused because another Filament of its data folder starts or runs there (the app waits for it). */
export const STARTED_ALREADY = 6;

/** What the lock says, or null: none, or not (yet) a lock. @param {string} file @returns {{ pid: number, startedAt: number | null } | null} */
const lockOf = (file) => {
  try {
    const row = JSON.parse(readFileSync(file, "utf8"));
    return row && Number.isInteger(row.pid) && row.pid > 0 ? { pid: row.pid, startedAt: Number.isFinite(row.startedAt) ? row.startedAt : null } : null;
  } catch {
    return null;
  }
};

/**
 * Take the data folder's start lock for this process, before anything in the folder is opened: a second Filament on one
 * folder raced the first on its files while the first opened memory, before either listened (`takeLock`).
 * @param {string} dataDir
 * @param {{ pid?: number, alive?: (pid: number) => boolean, now?: () => number, pause?: (ms: number) => void }} [o]
 */
export function takeStartLock(dataDir, o = {}) {
  try {
    mkdirSync(dataDir, { recursive: true });
  } catch {}
  return takeLock(join(dataDir, START_LOCK), o);
}

/**
 * A lock file taken for this process: made only where none is, and on the disk at once, as a file renamed is (`row`,
 * its words — the pid and when, or a caller's own that say the pid). A lock whose process is gone (killed, crashed) is taken over; one just made, its words not yet
 * written, is read again a moment later first. One taken over is moved aside before it goes, and judged again there:
 * another process's that took it over first is put back, never removed in its place — two that found the same gone
 * lock never both hold it. A folder that takes no lock file (read-only, say) is unlocked: what fails there says itself.
 * @param {string} file
 * @param {{ pid?: number, alive?: (pid: number) => boolean, now?: () => number, pause?: (ms: number) => void, row?: { pid: number } & Record<string, any> }} [o]
 * @returns {{ ok: true, release: () => void } | { ok: false, pid: number, startedAt: number | null, file: string }}
 */
export function takeLock(file, { pid = process.pid, alive = processRuns, now = Date.now, pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms), row } = {}) {
  const release = () => {
    if (lockOf(file)?.pid === pid) rmSync(file, { force: true });
  };
  /** The lock at `at`, where another process that runs holds it: read again a moment later where its words are not yet written. @param {string} at */
  const heldAt = (at) => {
    let held = lockOf(at);
    for (let looks = 0; !held && looks < 5 && existsSync(at); looks++) {
      pause(100);
      held = lockOf(at);
    }
    return held && held.pid !== pid && alive(held.pid) ? held : null;
  };
  for (let tries = 0; tries < 4; tries++) {
    try {
      writeFileSync(file, `${JSON.stringify(row || { pid, startedAt: now() })}\n`, { flag: "wx", flush: true });
      return { ok: true, release };
    } catch (/** @type {any} */ e) {
      if (e?.code !== "EEXIST") return { ok: true, release: () => {} };
    }
    const held = heldAt(file);
    if (held) return { ok: false, pid: held.pid, startedAt: held.startedAt, file };
    // Its process gone, never a lock, or this very process's (a pid used again): taken over.
    const aside = `${file}.${pid}.gone`;
    try {
      renameSync(file, aside);
    } catch {
      continue;
    }
    if (heldAt(aside))
      try {
        copyFileSync(aside, file, constants.COPYFILE_EXCL);
      } catch {}
    rmSync(aside, { force: true });
  }
  const held = lockOf(file);
  return { ok: false, pid: held?.pid ?? 0, startedAt: held?.startedAt ?? null, file };
}
