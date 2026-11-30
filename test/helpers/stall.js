// @ts-check
// Loaded into each test file's process by the runner (scripts/test.mjs, `--import`). Once a file's tests have all
// ended, its process has STALL_GRACE_MS to end: what its teardown began to close — a server, a child process — takes
// a moment. One still running past that is held by something the file left open — a server with a request still on
// it, a socket, a timer, a child process — and would hold the whole run waiting on it with no end. What holds it is
// named on its error output, the file fails, and its process ends.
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

// A file's own process alone, on its main thread: the runner marks each process it starts for a file, never itself.
if (process.env.NODE_TEST_CONTEXT && isMainThread) {
  // The file's output reaches the runner through its two pipes: made now, they are what every file holds.
  void process.stdout;
  void process.stderr;
  const before = counted(process.getActiveResourcesInfo());
  const { after } = await import("node:test");
  // Registered ahead of the file's own: it runs once every test of the file has ended. Its clock holds nothing open,
  // so a process that ends by itself never hears it.
  after(() => {
    setTimeout(() => {
      const left = leftOpen(before, counted(process.getActiveResourcesInfo()));
      process.stderr.write(`[stall] ${process.argv[1]} still ran ${STALL_GRACE_MS / 1000} s after its tests ended, held by ${left || "what it left open"}. Close it in the test's own teardown.\n`);
      process.exit(1);
    }, STALL_GRACE_MS).unref();
  });
}
