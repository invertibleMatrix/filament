// @ts-check
// The event-loop stall detector (HarnessV3-FixRound F3 item 17, BUG-19): about 60 s passed between the owner's Enter
// and the server seeing the turn, and nothing on the server's side could say whether the process itself had been
// held. A stall past the threshold is now an operation — a warning on the System tab ("Warnings and errors") saying
// how long the loop was held, and what was under way as it ended (core/doing.js). Content-free: a duration, the
// threshold, and the names of the routes and tools under way.
//
// The watcher times its own tick. It first read `monitorEventLoopDelay` and reset it after each look, but a reset also
// forgets the histogram's last sample time, so a stall that began within one sample of a reset was never recorded (a
// probe on Node 24: 0 of 10 seen) — about 2 % of the server's stalls, and the F3 test failed one run in three (found
// in F4's gates).
//
// The names under way are of those that waited, not of what held them: 268 stalls in the owner's log of December named
// `wait` and `git/where` most, and none was either's doing. So from the first stall on, a thread of its own reads where
// this one stands while it is held (loop-held.js), and each stall after it names the functions. A process that is never
// held starts none.
import { performance } from "node:perf_hooks";
import { Worker } from "node:worker_threads";
import { underWay } from "../core/doing.js";

/** A held loop worth a line: every request waits while it lasts. */
export const STALL_MS = 2000;
/** How many of the works under way a stall's line names. */
const STALL_NAMED = 4;
/** How long the thread is held before where it stands is read. */
const HELD_MS = 1000;
/** How long a stall's line waits for what was read of it. */
const READ_MS = 500;

/**
 * Watch the event loop: a tick every `everyMs`; one that comes late by `thresholdMs` or more is a stall, recorded as a
 * `log` operation (`sub: "stall"`, level warn) with how late it came — the stall's length, short by at most one tick
 * (100 ms by default: the tenth of a second the warning shows) — and, from the second on, where the thread was held. One
 * stall, one tick, one warning. → `{ stop }`.
 * @param {{ ops: { record: (kind: string, title: string, o?: any) => any }, thresholdMs?: number, everyMs?: number, heldMs?: number }} o
 */
export function watchLoopStalls({ ops, thresholdMs = STALL_MS, everyMs = 100, heldMs = Math.min(HELD_MS, thresholdMs / 2) }) {
  const beat = new Int32Array(new SharedArrayBuffer(4));
  /** @type {Worker | null} */
  let reader = null;
  /** Where the thread stood, as the reader last told; and the stall that waits to hear it. @type {string[] | null} */
  let where = null;
  /** @type {(() => void) | null} */
  let waiting = null;
  const read = () => {
    try {
      reader = new Worker(new URL("./loop-held.js", import.meta.url), { workerData: { beat, heldMs }, execArgv: ["--no-warnings"] });
    } catch {
      return;
    }
    reader.unref();
    reader.on("message", (/** @type {string[]} */ at) => {
      where = at;
      waiting?.();
    });
    reader.on("error", () => {});
  };
  let last = performance.now();
  const timer = setInterval(() => {
    Atomics.add(beat, 0, 1);
    const t = performance.now();
    const ms = t - last - everyMs;
    const from = last;
    last = t;
    if (!(ms >= thresholdMs)) return;
    // What was under way while it lasted (core/doing.js) — running still, or ended since the tick before —, the newest
    // begun first: those that waited.
    const busy = underWay(STALL_NAMED, from);
    const named = busy.length ? `; under way: ${busy.map((w) => `${w.what} (${(w.ms / 1000).toFixed(1)} s)`).join(", ")}` : "";
    /** @type {NodeJS.Timeout | undefined} */
    let late;
    const record = () => {
      clearTimeout(late);
      waiting = null;
      const at = where;
      where = null;
      ops.record("log", `the server's event loop was held for ${(ms / 1000).toFixed(1)} s${at?.length ? ` in ${at.slice(0, 3).join(" < ")}` : ""} — every request waited meanwhile${named}`, {
        level: "warn",
        sub: "stall",
        ms,
        detail: { ms: Math.round(ms), thresholdMs, underWay: busy, ...(at?.length ? { where: at } : {}) },
      });
    };
    waiting?.();
    if (!reader) {
      record();
      return read();
    }
    if (where) return record();
    waiting = record;
    late = setTimeout(record, READ_MS);
    late.unref();
  }, everyMs);
  timer.unref();
  return {
    stop() {
      clearInterval(timer);
      void reader?.terminate();
    },
  };
}
