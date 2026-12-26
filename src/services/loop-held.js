// @ts-check
// Where the server's thread is while it is held, read on a thread of its own (loop-stall.js starts it). What is under
// way names the requests that wait; this names the function that makes them wait. The server's thread moves `beat` at
// each tick: once it has stood still for `heldMs`, that thread is paused for a moment by the inspector, inside the
// process, its call stack read, and let go on. A call into SQLite or the disk cannot be stopped: the stack is read at the
// next function called after it, so the callers told are those around it. Content-free: functions, files and lines.
import { parentPort, workerData } from "node:worker_threads";
import { Session } from "node:inspector";

/** How often the beat is looked at. */
const LOOK_MS = 100;
/** How many of Filament's own frames are told, the innermost first. */
const FRAMES = 6;
const { beat, heldMs } = /** @type {{ beat: Int32Array, heldMs: number }} */ (workerData);

/**
 * The frames in words: Filament's own, and before them the one of node's own that they called, if any.
 * @param {{ functionName: string, location: { scriptId: string, lineNumber: number } }[]} frames
 * @param {Map<string, string>} urls  each script's address, by its id
 */
function told(frames, urls) {
  const all = frames.map((f) => ({ name: f.functionName || "(anonymous)", url: urls.get(f.location.scriptId) || "", line: f.location.lineNumber + 1 }));
  const own = all.filter((f) => f.url.startsWith("file:")).slice(0, FRAMES);
  const inner = all[0];
  return [...(inner && !own.includes(inner) ? [inner] : []), ...own].map((f) => `${f.name} ${f.url.replace(/^.*\/src\//, "")}:${f.line}`);
}

function look() {
  const s = new Session();
  // Let go of whatever comes: a session that ends takes its pause with it.
  const end = () => {
    try {
      s.disconnect();
    } catch {}
  };
  /** @type {Map<string, string>} */
  const urls = new Map();
  s.on("Debugger.scriptParsed", ({ params }) => void urls.set(params.scriptId, params.url));
  s.on("Debugger.paused", ({ params }) => {
    const at = told(params.callFrames, urls);
    end();
    parentPort?.postMessage(at);
  });
  try {
    s.connectToMainThread();
    s.post("Debugger.enable");
    s.post("Debugger.pause");
  } catch {
    end();
  }
}

let last = Atomics.load(beat, 0);
// Looks counted, not a clock: a computer that slept did not hold the thread.
let still = 0;
setInterval(() => {
  const now = Atomics.load(beat, 0);
  if (now !== last) {
    last = now;
    still = 0;
  } else if (++still === Math.ceil(heldMs / LOOK_MS)) look();
}, LOOK_MS);
