// @ts-check
// Loaded into each test file's process by the runner (scripts/test.mjs, `--import`). Once a file's tests have all
// ended, its process has STALL_GRACE_MS to end: what its teardown began to close — a server, a child process — takes
// a moment. One still running past that is held by something the file left open — a server with a request still on
// it, a socket, a timer, a child process — and would hold the whole run waiting on it with no end. What holds it is
// named on its error output, a timer by where it was made, the file fails, and its process ends.
import { createRequire, syncBuiltinESMExports } from "node:module";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";

/** How long a file's process may run on once its tests have ended: FILAMENT_TEST_STALL_MS, where a test of this sets it. */
export const STALL_GRACE_MS = Number(process.env.FILAMENT_TEST_STALL_MS) > 0 ? Number(process.env.FILAMENT_TEST_STALL_MS) : 60_000;

/** How many resources of each kind. @param {string[]} kinds @returns {Map<string, number>} */
const counted = (kinds) => kinds.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());

/**
 * What `now` holds past `before`, as words: "TCPServerWrap, 2 TCPSocketWrap". Empty where it holds nothing more.
 * @param {Map<string, number>} before @param {Map<string, number>} now
 */
function leftOpen(before, now) {
  const left = [];
  for (const [kind, n] of now) {
    const more = n - (before.get(kind) || 0);
    if (more > 0) left.push(more === 1 ? kind : `${more} ${kind}`);
  }
  return left.join(", ");
}

/**
 * The file's timers that may still run, each with its delay and where it was made: those fired or cleared are let go
 * of as more are made (`room`). Each is held weakly, and where it was made as text: a fired timer still holds what its
 * callback does, and a file that measures its heap (turn-freed.test.js) would read what this held as its own.
 * @type {Map<WeakRef<NodeJS.Timeout>, { ms: number, repeats: boolean, stack: string }>}
 */
const made = new Map();
/** How many timers `made` holds before the fired, cleared and collected are let go of. */
let room = 256;
/** Whether a timer has fired for good, or was cleared: Node's own mark, which it has no public word for. @param {any} timer */
const over = (timer) => timer._destroyed === true;

/**
 * `make` (setTimeout, setInterval), its timers kept in `made` with where they were made; what util.promisify reads off
 * it, and its name, kept. @param {(...a: any[]) => NodeJS.Timeout} make @param {boolean} repeats
 */
function keptBy(make, repeats) {
  /** @this {any} @param {any[]} a */
  const own = function (...a) {
    const timer = make.apply(this, a);
    made.set(new WeakRef(timer), { ms: Number(a[1]) || 0, repeats, stack: String(new Error().stack) });
    if (made.size > room) {
      for (const r of made.keys()) {
        const t = r.deref();
        if (!t || over(t)) made.delete(r);
      }
      room = Math.max(256, made.size * 2);
    }
    return timer;
  };
  for (const k of Object.getOwnPropertySymbols(make)) Object.defineProperty(own, k, /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(make, k)));
  Object.defineProperty(own, "name", { value: make.name });
  return own;
}

/** A stack frame's place: what its parentheses hold, else the frame. @param {string} frame */
const placeOf = (frame) => /\(([^()]*)\)$/.exec(frame)?.[1] ?? frame;

/**
 * Where a timer was made: the frames of its stack outside Node's own and this file, three at most, each place's file
 * from the project's folder — "connectStdio (src\adapters\tools\mcp-client.js:334:15) ← …". @param {string} stack
 */
function madeAt(stack) {
  const frames = stack
    .split("\n")
    .slice(1)
    .map((l) => l.trim().replace(/^at /, ""))
    .filter((f) => {
      const p = placeOf(f);
      return !/^(node:|<anonymous>$|native$)/.test(p) && !p.startsWith(import.meta.url);
    });
  return (
    frames
      .slice(0, 3)
      .map((f) => f.replace(/file:\/\/\/[^()\s]+?(?=:\d+:\d+\)?$)/, (url) => relative(process.cwd(), fileURLToPath(url))))
      .join(" ← ") || "where no frame of the file's own was"
  );
}

/** The file's timers that hold its process, a line each: its delay and where it was made. @returns {string[]} */
function heldBy() {
  const held = [...made].filter(([r]) => {
    const t = r.deref();
    return t && !over(t) && t.hasRef();
  });
  const lines = held.slice(0, 8).map(([, w]) => `${w.repeats ? "an interval" : "a timer"} of ${w.ms} ms, made at ${madeAt(w.stack)}`);
  if (held.length > 8) lines.push(`and ${held.length - 8} more`);
  return lines;
}

// A file's own process alone, on its main thread: the runner marks each process it starts for a file, never itself.
if (process.env.NODE_TEST_CONTEXT && isMainThread) {
  // The file's output reaches the runner through its two pipes: made now, they are what every file holds.
  void process.stdout;
  void process.stderr;
  // Every timer the file makes, through the global or node:timers, is kept with where it was made: a stall names those
  // holding it by that (node:timers/promises' own are counted, not named).
  const timers = createRequire(import.meta.url)("node:timers");
  for (const [name, repeats] of /** @type {const} */ ([["setTimeout", false], ["setInterval", true]])) {
    const own = keptBy(globalThis[name], repeats);
    globalThis[name] = /** @type {any} */ (own);
    timers[name] = own;
  }
  syncBuiltinESMExports();
  const before = counted(process.getActiveResourcesInfo());
  const { after } = await import("node:test");
  // Registered ahead of the file's own: it runs once every test of the file has ended. Its clock holds nothing open,
  // so a process that ends by itself never hears it.
  after(() => {
    setTimeout(() => {
      const left = leftOpen(before, counted(process.getActiveResourcesInfo()));
      const where = heldBy().map((l) => `[stall]   ${l}\n`).join("");
      process.stderr.write(`[stall] ${process.argv[1]} still ran ${STALL_GRACE_MS / 1000} s after its tests ended, held by ${left || "what it left open"}. Close it in the test's own teardown.\n${where}`);
      process.exit(1);
    }, STALL_GRACE_MS).unref();
  });
}
