// @ts-check
// Ending a process Filament started, with everything that process started: an agent and its helpers, an MCP server, a
// terminal's shell, a hook's command, memory's engine. One kill, so each of them is carried out the same way.
import { spawn } from "node:child_process";
import { durationWords } from "../../core/text.js";

/** How long taskkill may take: one that hangs past it would hold every stop that waits for the kill (shell.js's too). */
export const TASKKILL_MS = 10_000;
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
 * End `child` with its tree. On Windows a bare kill leaves what the child started running, so the tree goes through
 * taskkill while the child still runs (`/T` finds children through their parent's id). taskkill's exit is read: one
 * that failed, could not start, or did not finish in its time (`waitMs`) leaves the child to the direct kill and says
 * why through `warn` — a process Filament believes gone must not keep running, nor hold its pipes open. A child Node
 * has already seen end gets no taskkill: its id may be another process's by now; and one that ended while taskkill
 * looked for it is not a failure. Elsewhere there is only the direct kill. Settles once the kill is carried out and,
 * on Windows, the child itself is seen to end (END_SEEN_MS at most; what it started, taskkill ended, unwatched) — so
 * what its exit sets going (an agent's terminals ended with it) has begun by then; kept among the ends under way till
 * then (`endsCarriedOut`). KILL_MS in all.
 * @param {import("node:child_process").ChildProcess | null | undefined} child
 * @param {object} [o]
 * @param {boolean} [o.gone]  the caller already knows the child ended, or has a kill under way
 * @param {string} [o.platform]
 * @param {(what: string) => void} [o.warn]  why taskkill did not do it: "exited 2", "could not start (…)", "did not
 *   finish in 10 s"
 * @param {() => void} [o.direct]  the kill without taskkill; the child's own `kill()` when not given
 * @param {number} [o.waitMs]  how long taskkill may take, `TASKKILL_MS`
 * @returns {Promise<void>}
 */
export function killTree(child, { gone = false, warn = () => {}, direct, platform = process.platform, waitMs = TASKKILL_MS } = {}) {
  if (!child) return Promise.resolve();
  const kill = () => {
    try {
      if (direct) direct();
      else child.kill();
    } catch {}
  };
  const ended = () => child.exitCode != null || child.signalCode != null;
  if (platform !== "win32" || !child.pid || gone || ended()) {
    kill();
    return Promise.resolve();
  }
  const carried = new Promise((done) => {
    let settled = false;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    /** @param {string} what */
    const fallback = (what) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      warn(what);
      kill();
      done(undefined);
    };
    try {
      const k = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      // A taskkill that hangs is ended, and the kill goes on without it.
      timer = setTimeout(() => {
        try {
          k.kill();
        } catch {}
        fallback(`did not finish in ${durationWords(waitMs)}`);
      }, waitMs);
      k.on("error", (e) => fallback(`could not start (${e.message})`));
      k.on("exit", (code) => {
        clearTimeout(timer);
        // A taskkill that found nothing because the child ended meanwhile has nothing left to do, or to say.
        if (code !== 0 && !ended()) return fallback(`exited ${code}`);
        settled = true;
        done(undefined);
      });
    } catch (e) {
      fallback(`could not start (${e instanceof Error ? e.message : e})`);
    }
  });
  return keepEnding(carried.then(() => endSeen(child, END_SEEN_MS)).then(() => {}));
}
