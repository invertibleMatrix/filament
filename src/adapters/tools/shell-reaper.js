// @ts-check
// What ends Filament's commands when Filament itself ends without stopping them (t-shell-crash): killed, crashed, the
// app forced to quit, or its stop cut short while a command's stop was still under way. Filament starts this once, by
// itself (detached: no Filament's end ends it), and tells it on its stdin, a line of JSON each, every command it starts
// and when each is done with (shell.js `watchCommand`). When that stdin ends, whatever is still listed is stopped as a
// stop of Filament's would: on Windows, every MSYS process carrying the command's tag, the MSYS way, and the Windows
// programs that names (shell.js `stopRounds` over `stopTagged`, its shell already gone); then what Windows' own process
// table still holds under each command's shell — Node's job object ends the shell with Filament, and Windows lets what
// the shell started live on, orphaned —: the shell's children made between its start and its end (so a process given
// its id since is never one), with everything under them (shell.js `endOrphans`). Elsewhere, each command's
// process group. Filament's own stop
// ends its commands first, so at its end nothing is listed, and this ends at once. What it stopped it writes where
// Filament said (`report`), for the next start's log. It exits once the ends it began are carried out (kill-tree.js
// `endsCarriedOut`), as Filament's own stop does: a pass cut while its bash was blocked has its tree ended beside the
// rounds (shell.js `stopTagged`), and Node's job object would not end that bash at the exit. Node's own modules,
// shell.js, kill-tree.js and left-running.js alone: it runs on the app's own program as Node (ELECTRON_RUN_AS_NODE).
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { SHELL, endOrphans, endTreesOf, stopRounds, tagRound } from "./shell.js";
import { KILL_MS, endsCarriedOut } from "./kill-tree.js";

/**
 * A command as Filament listed it: its key, its tag on Windows, its shell's id, when Filament started it and, where its
 * shell ended, when that was (ms).
 * @typedef {{ key: string, tag?: string, pid?: number, group?: number, at: number, ended?: number }} Listed
 */

/** How long Windows' table is waited for: nobody waits on this, and a table not read ends nothing. */
const TABLE_WAIT_MS = 30_000;

/** A shell Node no longer holds: `stopRounds` takes no kill of it, only of what carries its tag. */
const GONE = /** @type {any} */ ({ pid: undefined, exitCode: 0, signalCode: null });

/**
 * Every command still listed, stopped (see the head of this file). → how many Windows processes were found under their
 * shells to end, and what could not be told ended, in words ("" for nothing).
 * @param {Listed[]} listed @param {number} endedAt
 * @returns {Promise<{ processes: number, left: string }>}
 */
export async function reap(listed, endedAt) {
  if (!listed.length) return { processes: 0, left: "" };
  if (process.platform !== "win32") {
    for (const e of listed)
      try {
        if (e.group) process.kill(-e.group, "SIGKILL");
      } catch {}
    return { processes: 0, left: "" };
  }
  const gitBash = SHELL.kind === "git-bash" ? SHELL.file : null;
  const left = await Promise.all(
    listed
      .filter((e) => e.tag && gitBash)
      .map((e) =>
        stopRounds(GONE, {
          scan: (round, until, last) => tagRound(/** @type {string} */ (e.tag), /** @type {string} */ (gitBash), round, until, { at: e.at, last }),
          kill: endTreesOf,
          gone: async () => true,
        }),
      ),
  );
  const orphans = await endOrphans(listed, endedAt, { waitMs: TABLE_WAIT_MS });
  return { processes: orphans.processes, left: [...left, orphans.left].filter(Boolean).join("; ") };
}

/** Whether a process with this id runs: one the system refuses to signal runs too. @param {number} pid */
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (/** @type {any} */ e) {
    return e?.code === "EPERM";
  }
};
/** How often a listed shell is looked at: once seen gone, a process given its id after that is never taken for it. */
const LOOK_MS = 500;

/** Run as Filament's watcher: list what its stdin says, and reap what is listed once it ends. */
function main() {
  /** @type {Map<string, Listed>} */
  const listed = new Map();
  let report = "";
  // A shell's end, as seen here: Filament's word of it may never come (its last lines unsent as it ended). A process
  // group with nothing left in it is let go: nothing of it is to end, and its id may be given to another.
  // The timer runs only while at least one listed command still needs liveness checks, keeping idle wakeups at zero.
  /** @type {ReturnType<typeof setInterval> | null} */
  let look = null;
  const needsLook = () => {
    for (const e of listed.values()) if (e.group || (e.pid && e.ended == null)) return true;
    return false;
  };
  const stopLook = () => {
    if (!look) return;
    clearInterval(look);
    look = null;
  };
  const syncLook = () => {
    if (needsLook()) {
      if (look) return;
      look = setInterval(() => {
        for (const e of listed.values())
          if (e.group) {
            if (!alive(-e.group)) listed.delete(e.key);
          } else if (e.pid && e.ended == null && !alive(e.pid)) e.ended = Date.now();
        if (!needsLook()) stopLook();
      }, LOOK_MS);
    } else stopLook();
  };
  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    /** @type {any} */
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (m?.add && typeof m.add.key === "string") {
      listed.set(m.add.key, m.add);
      syncLook();
    } else if (typeof m?.drop === "string") {
      listed.delete(m.drop);
      syncLook();
    } else if (typeof m?.report === "string") report = m.report;
    else if (typeof m?.ended === "string" && listed.has(m.ended)) {
      const e = /** @type {Listed} */ (listed.get(m.ended));
      e.ended = Math.min(e.ended ?? Infinity, Number(m.at) || Date.now());
      syncLook();
    }
  });
  lines.on("close", () => {
    stopLook();
    const endedAt = Date.now();
    const all = [...listed.values()];
    void reap(all, endedAt)
      .then((r) => {
        if (all.length && report) writeFileSync(report, JSON.stringify({ at: endedAt, commands: all.length, ...r }));
      })
      .catch(() => {})
      // Each end it began is a tree's end (kill-tree.js `killTree`), begun before its reap was over: KILL_MS holds them.
      .then(() => endsCarriedOut(KILL_MS))
      .finally(() => process.exit(0));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
