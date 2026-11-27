// @ts-check
// Throwaway folders of a test or a parity run (t-parity-leak). Each process keeps its own under one folder of the
// system's temp, `<tmp>/filament-scratch/<pid>-<random>`: removed as the process exits, and — where it never ran its
// exit (a test file killed on its timeout, a run stopped with Ctrl-C, the machine turned off) — by the next process
// that makes one, which removes every folder there whose process is gone. A folder is never judged by its age: a
// process that lives (or one whose id the system gave again) keeps its own. 36 parity stages had piled up in %TEMP% by
// 11-27, each up to 30 MB, every one from a run that never reached its stop.
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Where every process's own folder is. */
export const SCRATCH = join(tmpdir(), "filament-scratch");

/** Whether a process with this id runs: one the system refuses to signal runs too. @param {number} pid */
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (/** @type {any} */ e) {
    return e?.code === "EPERM";
  }
}

/**
 * The folders of processes that are gone, removed; one still held (a program it started may still run) stays for the
 * next sweep. This process's own is never one of them. → the folders removed.
 * @param {{ retries?: number }} [o]  retries of a removal (10 by 200 ms at an end that waits for one; none by default)
 * @returns {string[]}
 */
export function sweepScratch({ retries = 0 } = {}) {
  /** @type {string[]} */
  const gone = [];
  /** @type {string[]} */
  let names = [];
  try {
    names = readdirSync(SCRATCH);
  } catch {
    return gone;
  }
  for (const name of names) {
    const pid = Number(/^(\d+)-/.exec(name)?.[1]);
    if (!pid || pid === process.pid || alive(pid)) continue;
    try {
      rmSync(join(SCRATCH, name), { recursive: true, force: true, maxRetries: retries, retryDelay: 200 });
      gone.push(join(SCRATCH, name));
    } catch {}
  }
  return gone;
}

/** This process's folder, once made. @type {string | null} */
let own = null;

/** This process's own folder: made, and the gone processes' swept, at its first use; removed as the process exits. */
export function scratchRoot() {
  if (own) return own;
  mkdirSync(SCRATCH, { recursive: true });
  sweepScratch();
  own = mkdtempSync(join(SCRATCH, `${process.pid}-`));
  const root = own;
  process.on("exit", () => {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {}
  });
  return own;
}

/** A throwaway folder of this process's, its name after `prefix` (as `mkdtempSync` makes one). @param {string} prefix */
export const scratchDir = (prefix) => mkdtempSync(join(scratchRoot(), prefix));
