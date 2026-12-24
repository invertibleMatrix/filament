// @ts-check
// The process one copy to or from another machine runs in, apart from Filament's (copiers.js starts it): reading a
// folder, hashing and pressing its bytes, writing them, the journal, and — on the machine that asked for the copy — the
// calls to the other one. It holds one side (source.js or landing.js) and answers frames on one pipe, by number; it
// ends as the pipe does, and what it had under way with it: the journal says what stands.
import net from "node:net";
import { FRAME_MOST, copyFailure, failureHead, frameOf, frameReader } from "../../core/move-wire.js";
import { usePinBook } from "../machines/key-pins.js";
import { farEnd } from "./far-side.js";
import { createLanding } from "./landing.js";
import { STREAMS, copy } from "./pump.js";
import { endOf, landingCalls, sourceCalls } from "./sides.js";
import { createSource } from "./source.js";

/** The pipe's place among the process's files, as copiers.js opens it. */
const PIPE = 3;
const pipe = new net.Socket({ fd: PIPE, readable: true, writable: true });
pipe.on("error", () => process.exit(0));
pipe.on("close", () => process.exit(0));

/** The side this process holds. @type {{ role: string, end: import("./pump.js").End, stop: () => Promise<void>, close: () => Promise<void> } | null} */
let side = null;
/** The copy it drives, where this machine asked for it. @type {AbortController | null} */
let driving = null;
/** How many units may be under way in it, as Filament last said. */
let pace = STREAMS;
/** The calls to a machine Filament itself speaks with, over the line that one holds (lines.js), by number. @type {Map<number, { done: (v: any) => void, fail: (e: any) => void }>} */
const asked = new Map();
let calls = 0;

/** @param {any} head @param {Uint8Array | null} [body] */
const say = (head, body = null) => {
  const frame = frameOf(head, body);
  // One that Filament would not take is said as a failure: the call has an answer all the same.
  pipe.write(frame.length <= FRAME_MOST ? frame : frameOf({ id: head.id, failed: failureHead(copyFailure("an answer of the copy is too large", "BAD")) }));
};

/** That machine, asked through Filament. @param {number} id  the run it is for @param {AbortSignal} signal @returns {import("./pump.js").End} */
const byLine = (id, signal) => (head, body = null) =>
  new Promise((done, fail) => {
    if (signal.aborted) return fail(signal.reason);
    const n = ++calls;
    const abort = () => (asked.delete(n), fail(signal.reason));
    const over = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort, { once: true });
    asked.set(n, { done: (v) => (over(), done(v)), fail: (e) => (over(), fail(e)) });
    say({ id, far: n, head }, body);
  });

/** @type {Record<string, (m: any, body: Uint8Array) => Promise<{ head: any, body?: Uint8Array | null }>>} */
const does = {
  /** The side opened, or opened again with what the person chose since. */
  async open({ role, file, what, anew }) {
    await side?.stop();
    await side?.close();
    if (role === "source") {
      const s = createSource({ file });
      const { calls, stop } = sourceCalls(s, what);
      side = { role, end: endOf(calls), stop, close: () => s.close() };
    } else {
      const l = createLanding({ file });
      l.open(what.roots, anew);
      const { calls, stop } = landingCalls(l, what.into);
      side = { role, end: endOf(calls), stop, close: () => l.close() };
    }
    return { head: {} };
  },
  async call({ head }, body) {
    if (!side) throw copyFailure("this copy is not open", "CLOSED");
    return side.end(head, body);
  },
  /** The copy made, from this side or to it: what it came to. */
  async run({ id, far, book, passes, streams = STREAMS }) {
    if (!side) throw copyFailure("this copy is not open", "CLOSED");
    if (driving) throw copyFailure("this copy is under way", "BUSY");
    usePinBook(book); // a certificate its key renewed is that machine's still
    const stop = (driving = new AbortController());
    pace = streams;
    try {
      const there = far.line ? byLine(id, stop.signal) : farEnd({ ...far, signal: stop.signal, onLink: (up, why) => say({ id, link: { up, why } }) });
      const [source, landing] = side.role === "source" ? [side.end, there] : [there, side.end];
      return { head: await copy({ source, landing, signal: stop.signal, onProgress: (p) => say({ id, progress: p }), pace: () => pace, ...(passes ? { passes } : {}) }) };
    } finally {
      driving = null;
    }
  },
  /** What that machine answered to a call Filament took to it. */
  async heard({ n, head, failed }, body) {
    const a = asked.get(n);
    asked.delete(n);
    if (failed) a?.fail(copyFailure(failed.error, failed.code, failed.files, failed.more));
    else a?.done({ head, body: body.length ? body : null });
    return { head: {} };
  },
  async pace({ streams }) {
    pace = streams;
    return { head: {} };
  },
  async halt() {
    driving?.abort(copyFailure("the copy was stopped", "STOPPED"));
    return { head: {} };
  },
};

const read = frameReader((m, body) => {
  const act = Object.hasOwn(does, m.op) ? does[m.op] : null;
  (act ? act(m, body) : Promise.reject(copyFailure("no such step", "BAD"))).then(
    (out) => say({ id: m.id, head: out.head }, out.body),
    (e) => say({ id: m.id, failed: failureHead(e) }),
  );
});
pipe.on("data", (chunk) => read(/** @type {Buffer} */ (chunk)));
say({ ready: true });
