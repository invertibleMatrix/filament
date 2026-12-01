// @ts-check
// Throwaway folders of a test or a parity run (t-parity-leak). Each process keeps its own under one folder of the
// system's temp, `<tmp>/filament-scratch/<pid>-<random>`: removed as the process exits, and — where it never ran its
// exit (a test file killed on its timeout, a run stopped with Ctrl-C, the machine turned off) — by the next process
// that makes one, which removes every folder there whose process is gone. A folder is never judged by its age: a
// process that lives (or one whose id the system gave again) keeps its own. 36 parity stages had piled up in %TEMP% by
// 11-27, each up to 30 MB, every one from a run that never reached its stop.
// The folders a parity probe's coding agent works in are kept the same way under another base, outside the person's
// home (`WORK_SCRATCH`).
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, parse, relative, sep } from "node:path";

/** Where every process's own folder is. */
export const SCRATCH = join(tmpdir(), "filament-scratch");

/** Whether `dir` is `folder` or lies inside it. @param {string} dir @param {string} folder */
export const insideOf = (dir, folder) => {
  const r = relative(folder, dir);
  return r === "" || (r !== ".." && !r.startsWith(`..${sep}`) && !isAbsolute(r));
};

/**
 * Where the folders a coding agent works in are kept, for a parity probe: outside the person's home. An agent's own
 * program reads instruction files in the folders above its own — Claude Code its CLAUDE.md, .claude/CLAUDE.md and
 * .claude/rules, Cursor's CLI its AGENTS.md, CLAUDE.md and .cursor/rules, each up to the drive's root, past a
 * repository's (read on 2.1.300 and 2026.09.10) — and on Windows the system's temp lies in the home, so a probe there
 * read the person's own. The system's temp where it lies outside `home`; else the machine's ProgramData on Windows,
 * /tmp elsewhere. @param {string} [home] @param {string} [temp]
 */
export function workScratchOf(home = homedir(), temp = tmpdir()) {
  if (!insideOf(temp, home)) return join(temp, "filament-scratch");
  return join(process.platform === "win32" ? process.env.ProgramData || join(parse(temp).root, "ProgramData") : "/tmp", "filament-scratch");
}

/** Where every process's own folder of the folders its coding agents work in is (`workScratchOf`). */
export const WORK_SCRATCH = workScratchOf();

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
 * The folders under `base` of processes that are gone, removed; one still held (a program it started may still run)
 * stays for the next sweep. This process's own is never one of them. → the folders removed.
 * @param {{ retries?: number, base?: string }} [o]  retries of a removal (10 by 200 ms at an end that waits for one;
 *   none by default); `base`, SCRATCH where none is named
 * @returns {string[]}
 */
export function sweepScratch({ retries = 0, base = SCRATCH } = {}) {
  /** @type {string[]} */
  const gone = [];
  /** @type {string[]} */
  let names = [];
  try {
    names = readdirSync(base);
  } catch {
    return gone;
  }
  for (const name of names) {
    const pid = Number(/^(\d+)-/.exec(name)?.[1]);
    if (!pid || pid === process.pid || alive(pid)) continue;
    try {
      rmSync(join(base, name), { recursive: true, force: true, maxRetries: retries, retryDelay: 200 });
      gone.push(join(base, name));
    } catch {}
  }
  return gone;
}

/** This process's folder under each base, once made. @type {Map<string, string>} */
const own = new Map();

/**
 * This process's own folder under `base` (SCRATCH where none is named): made, and the gone processes' there swept, at
 * its first use; removed as the process exits. @param {string} [base]
 */
export function scratchRoot(base = SCRATCH) {
  const made = own.get(base);
  if (made) return made;
  mkdirSync(base, { recursive: true });
  sweepScratch({ base });
  const root = mkdtempSync(join(base, `${process.pid}-`));
  own.set(base, root);
  process.on("exit", () => {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {}
  });
  return root;
}

/**
 * A throwaway folder of this process's under `base` (SCRATCH where none is named), its name after `prefix` (as
 * `mkdtempSync` makes one). @param {string} prefix @param {string} [base]
 */
export const scratchDir = (prefix, base = SCRATCH) => mkdtempSync(join(scratchRoot(base), prefix));
