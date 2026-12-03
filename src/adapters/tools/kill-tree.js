// @ts-check
// Ending a process Filament started, with everything that process started: an agent and its helpers, an MCP server, a
// terminal's shell, a hook's command, memory's engine. One kill, so each of them is carried out the same way.
import { spawn } from "node:child_process";
import { win32 } from "node:path";
import { durationWords } from "../../core/text.js";
import { freezeUnder, listProcesses } from "../agents/left-running.js";
import { endTrees } from "./proc-tree.js";

/**
 * How long a tree's end may take on Windows: one that hangs past it would hold every stop that waits for the kill
 * (shell.js's too).
 */
export const TASKKILL_MS = 10_000;

/**
 * What a tree's end did: whether it ran through (`through`: not when it could not start, nor when it outran its time
 * — what it had ended by then stays ended —; taskkill's exit code of its own, an id already gone among several, is a
 * run through), and "" where it ended well, else why not, naming what ended it ("taskkill exited 128", "its tree's
 * end did not settle in 10 s").
 * @typedef {{ through: boolean, why: string }} Kill
 */

/** Windows' own taskkill, by its full path: a bare name is looked for in the working folder first. */
const SYSTEM_TASKKILL = () => win32.join(process.env.SystemRoot || process.env.SYSTEMROOT || "C:\\Windows", "System32", "taskkill.exe");
/**
 * The taskkill Windows' trees end through alone, skipping its own table (proc-tree.js): none — the table each time
 * first, as a type that could not load once (a machine under load) may the next time, and System32's taskkill where it
 * cannot run — but where a test gives one (`useTaskkill`: a taskkill that refuses, hangs, or is not there).
 * @type {string | null}
 */
let taskkillAlone = null;
/** Trees end through the taskkill at `file` alone from now on; null, as they do by default. @param {string | null} file */
export const useTaskkill = (file) => {
  taskkillAlone = file;
};

/**
 * taskkill /F /T over `pids`: each with the processes under it, given `waitMs`.
 * @param {string[]} pids @param {number} waitMs @param {string} [file] @returns {Promise<Kill>}
 */
export const taskkillTrees = (pids, waitMs, file = SYSTEM_TASKKILL()) =>
  new Promise((done) => {
    /** @type {import("node:child_process").ChildProcess | undefined} */
    let k;
    let over = false;
    /** @param {Kill} kill */
    const settle = (kill) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      done(kill);
    };
    const timer = setTimeout(() => {
      try {
        k?.kill();
      } catch {}
      settle({ through: false, why: `taskkill did not finish in ${durationWords(waitMs)}` });
    }, waitMs);
    try {
      k = spawn(file, ["/F", "/T", ...pids.flatMap((p) => ["/PID", p])], { windowsHide: true, stdio: "ignore" });
      k.on("error", (e) => settle({ through: false, why: `taskkill could not start (${e.message})` }));
      k.on("exit", (code) => settle(code === 0 ? { through: true, why: "" } : { through: code != null, why: `taskkill exited ${code}` }));
    } catch (e) {
      settle({ through: false, why: `taskkill could not start (${e instanceof Error ? e.message : e})` });
    }
  });

/**
 * Each of `roots` ended with everything under it, on Windows, within `waitMs`: through Windows' own table
 * (proc-tree.js `endTrees`) — no WMI, which taskkill /T walks the tree through and a busy machine stalls (t-wmi-stop)
 * —, else through taskkill /T where the table's type cannot run here at all.
 * @param {import("./proc-tree.js").Root[]} roots @param {{ waitMs?: number }} [o] @returns {Promise<Kill>}
 */
export async function endWindowsTrees(roots, { waitMs = TASKKILL_MS } = {}) {
  if (!roots.length) return { through: true, why: "" };
  if (taskkillAlone) return taskkillTrees(roots.map((r) => String(r.pid)), waitMs, taskkillAlone);
  const began = Date.now();
  const r = await endTrees(roots, { waitMs });
  if (r.ran) return { through: r.through, why: r.why };
  // The table's type never ran: nothing was ended, and taskkill has what is left of the time — none past it, which
  // Filament's stop counts on (KILL_MS).
  const left = waitMs - (Date.now() - began);
  if (left < TASKKILL_LEAST_MS) return { through: false, why: `${r.why}, and no time was left for taskkill` };
  const k = await taskkillTrees(roots.map((x) => String(x.pid)), left);
  return k.through && !k.why ? k : { through: k.through, why: `${r.why}, and ${k.why}` };
}
/** The least time taskkill is started with where Windows' own table could not run. */
const TASKKILL_LEAST_MS = 1_000;
/**
 * How long a Windows kill, once carried out, waits to see its child end: Windows ends a process a moment after the
 * kill that ends it, and the folder it works in stays held until then.
 */
export const END_SEEN_MS = 2_000;
/** The longest a kill takes, its taskkill and its wait for the child's end; Filament's stop waits for kills that long. */
export const KILL_MS = TASKKILL_MS + END_SEEN_MS;

/** The ends under way of processes Filament started — each kill here, each command's stop (shell.js) — until each is carried out. @type {Set<Promise<unknown>>} */
const ending = new Set();
/**
 * `end`, kept among the ends under way until it settles (`endsCarriedOut`).
 * @template T @param {Promise<T>} end @returns {Promise<T>}
 */
export function keepEnding(end) {
  ending.add(end);
  const done = () => void ending.delete(end);
  end.then(done, done);
  return end;
}
/**
 * Settles once no end of a process Filament began is under way, or `ms` from now. It looks again as those it waited
 * for settle, for one may begin another: an agent's exit ends the terminals Filament ran for it. Filament's stop waits
 * on it last, so nothing it began ending still holds a folder when it returns — on Windows a folder a process works in
 * stays held until it has ended, for whoever stopped Filament to remove next (t-idle-eperm, t-stop-all).
 * @param {number} ms @returns {Promise<void>}
 */
export async function endsCarriedOut(ms) {
  const by = Date.now() + ms;
  while (ending.size && Date.now() < by) {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    await Promise.race([Promise.allSettled([...ending]), new Promise((r) => (timer = setTimeout(r, by - Date.now())))]);
    clearTimeout(timer);
    // What their settling set going (an exit's handlers) begins its ends first.
    await new Promise((r) => setImmediate(r));
  }
}
/**
 * Settles once `child` is seen to end, or `ms` on; at once for one that says no end of its own (a stand-in with no
 * `once`). @param {import("node:child_process").ChildProcess} child @param {number} ms
 */
const endSeen = (child, ms) =>
  new Promise((seen) => {
    if (child.exitCode != null || child.signalCode != null || typeof child.once !== "function") return seen(undefined);
    const timer = setTimeout(seen, ms);
    timer.unref?.();
    child.once("exit", () => {
      clearTimeout(timer);
      seen(undefined);
    });
  });

/**
 * End `child` with its tree. A bare kill leaves what the child started running. On Windows the tree is ended while
 * the child still runs (`endWindowsTrees`: its children are found through their parent's id, which Node's hold on the
 * child keeps its own). What that end did is read: one that failed, could not start, or did not finish in its time
 * (`waitMs`) leaves the child to the direct kill and says why through `warn` — a process Filament believes gone must
 * not keep running, nor hold its pipes open. A child Node has already seen end gets no tree's end: its id may be
 * another process's by now; and one that ended while its tree was looked for is not a failure. Elsewhere, where no id
 * is held while the table is read, its tree is frozen from the top and killed from the bottom (left-running.js
 * `freezeUnder`), then the child takes the direct kill and is let go on (SIGCONT) to take it — unless it ended
 * meanwhile. Settles once the kill is carried out and, on Windows, the child itself is seen to end (END_SEEN_MS at
 * most, after which one still running is killed directly, and said; what it started, its tree's end ended,
 * unwatched) — so what its exit sets going (an agent's terminals ended with it) has begun by then; kept among the ends
 * under way till then (`endsCarriedOut`). KILL_MS in all.
 * @param {import("node:child_process").ChildProcess | null | undefined} child
 * @param {object} [o]
 * @param {boolean} [o.gone]  the caller already knows the child ended, or has a kill under way
 * @param {string} [o.platform]
 * @param {(what: string) => void} [o.warn]  why its tree's end did not do it, naming what ended it: "taskkill exited
 *   2", "taskkill could not start (…)", "its tree's end did not settle in 10 s", "it still ran after its tree's end"
 * @param {() => void} [o.direct]  the kill of the child alone; its own `kill()` when not given
 * @param {number} [o.waitMs]  how long its tree's end may take, `TASKKILL_MS`
 * @param {typeof listProcesses} [o.list]  what reads the table elsewhere than Windows: the system's, for tests
 * @param {(pid: number, signal: NodeJS.Signals) => unknown} [o.signal]  what sends a signal there: `process.kill`, for tests
 * @returns {Promise<void>}
 */
export function killTree(child, { gone = false, warn = () => {}, direct, platform = process.platform, waitMs = TASKKILL_MS, list = listProcesses, signal = (p, s) => process.kill(p, s) } = {}) {
  if (!child) return Promise.resolve();
  const kill = () => {
    try {
      if (direct) direct();
      else child.kill();
    } catch {}
  };
  const ended = () => child.exitCode != null || child.signalCode != null;
  if (!child.pid || gone || ended()) {
    kill();
    return Promise.resolve();
  }
  if (platform !== "win32") {
    const pid = child.pid;
    return keepEnding(
      freezeUnder(pid, { waitMs, list, signal })
        .catch(() => true)
        .then((frozen) => {
          // Ended meanwhile (another's kill), its id may be another process's by now.
          if (ended()) return;
          kill();
          if (frozen)
            try {
              signal(pid, "SIGCONT");
            } catch {}
        }),
    );
  }
  // Named with the moment it was: Node lets go of the child as it ends, and its id may be another's by the time its
  // tree is looked for.
  const carried = endWindowsTrees([{ pid: child.pid, notAfter: Date.now() }], { waitMs }).then((r) => {
    // One that found nothing because the child ended meanwhile has nothing left to do, or to say; taskkill's exit
    // code of its own is a failure here, where it was given the one id.
    if ((!r.through || r.why) && !ended()) {
      warn(r.why);
      kill();
      return false;
    }
    return true;
  });
  return keepEnding(
    carried
      .then(async (quiet) => {
        await endSeen(child, END_SEEN_MS);
        // A tree's end that ran through and left the child running — one the table did not take for it (the clock
        // set back since it was made) — leaves it to the direct kill. Node's hold on a child it has not seen end keeps
        // its id its own, so the look is of the child.
        if (quiet && !ended() && running(child.pid)) {
          warn("it still ran after its tree's end");
          kill();
        }
      })
      .then(() => {}),
  );
}

/** Whether the process of `pid` still runs: one this process may not signal runs too. @param {number | undefined} pid */
const running = (pid) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return /** @type {NodeJS.ErrnoException} */ (e).code === "EPERM";
  }
};
