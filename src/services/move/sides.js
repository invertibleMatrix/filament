// @ts-check
// The calls each side of a copy answers, by name, whoever asks: the pump beside it (pump.js) or the other machine over
// the wire (far-side.js). A call answers in a request's time: one that takes longer says there is more, and is asked
// again.
import { copyFailure } from "../../core/move-wire.js";

/** How long a call for the folders to be read waits before it says how far that is. */
const LOOK_MS = 1000;

/** @typedef {(head: any, body: Uint8Array | null) => Promise<any>} Call  its answer's head, its bytes as `body` */

/**
 * The side that has the files. @param {import("./source.js").Source} s
 * @param {{ since?: import("./source.js").Since | null, roots: import("./scan.js").Root[], take?: string[], leave?: import("./scan.js").Left[], works?: string[], git?: import("./scan.js").Git | null }} what
 * @returns {{ calls: Record<string, Call>, stop: () => Promise<void> }}
 */
export function sourceCalls(s, what) {
  /**
   * The reading of the folders under way, or the last one, by the pass that asked: `read` once every entry is known,
   * `done` once what stays is measured too. @typedef {{ pass: string, read: boolean, done: boolean, error: any, ended: Promise<void>, stop: AbortController }} Look
   */
  /** @type {Look | null} */
  let look = null;
  /** @param {string} pass @param {boolean} measure @returns {Look} */
  const begin = (pass, measure) => {
    const stop = new AbortController();
    /** @type {Look} */
    const mine = { pass, read: false, done: false, error: null, ended: Promise.resolve(), stop };
    mine.ended = s.scan({ ...what, measure, signal: stop.signal, onRead: () => void (mine.read = true) }).then(
      () => void (mine.done = true),
      (e) => void (mine.error = e),
    );
    return mine;
  };
  /** One reading at a time: the one before is ended first. */
  const ended = async () => {
    look?.stop.abort(copyFailure("the copy was stopped", "STOPPED"));
    await look?.ended;
  };
  return {
    stop: ended,
    calls: {
      /** The folders read for a pass, or for the person to look at first (`measure`: what stays is measured too). */
      async scan({ pass, measure = false }) {
        const as = `${pass}${measure ? " measured" : ""}`;
        if (look?.pass !== as || look.error) {
          await ended();
          look = begin(as, measure);
        }
        const l = look;
        await Promise.race([l.ended, new Promise((r) => setTimeout(r, LOOK_MS))]);
        if (l.error) throw l.error;
        return { done: l.done, read: l.read, ...s.reading() };
      },
      summary: async (o) => s.summary(o),
      repositories: async () => s.repositories(),
      amiss: async (o) => s.amiss(o),
      rows: async (o) => s.rows(o),
      unit: async (o) => s.unit(o),
      whole: async (o) => s.whole(o),
      digest: async () => s.digest(),
      known: async (o) => s.known(o),
      keep: async (o) => (await s.keep(o), {}),
    },
  };
}

/**
 * The side that takes them. `into`: they are what changed of a project that stands here, and go in it where the person
 * says so. @param {import("./landing.js").Landing} l @param {import("./put-in-place.js").Into | null} [into]
 * @returns {{ calls: Record<string, Call>, stop: () => Promise<void> }}
 */
export const landingCalls = (l, into = null) => ({
  stop: async () => {},
  calls: {
    ...(into ? puttingCalls(l.putting(into)) : {}),
    keep: async (o) => (l.keep(o), {}),
    state: async () => l.state(),
    rows: async (o) => l.rows(o),
    clear: async (o) => l.clear(o),
    borrow: async (o) => l.borrow(o),
    lacks: async (o) => l.lacks(o),
    repositories: async () => l.repositories(),
    held: async (o) => l.held(o),
    put: async (o, body) => l.put(o, body ?? new Uint8Array(0)),
    whole: async (o) => l.whole(o),
    finish: async (o) => l.finish(o),
    digest: async (o) => l.digest(o),
  },
});

/** What came, put in the project that stands here: this machine's own calls, no other's. @param {import("./put-in-place.js").Putting} p @returns {Record<string, Call>} */
const puttingCalls = (p) => ({
  unlooked: async (o) => p.unlooked(o),
  named: async (o) => p.named(o),
  owned: async (o) => p.owned(o),
  weigh: async (o) => p.weigh(o),
  able: async (o) => p.able(o),
  plan: async () => p.summary(),
  made: async (o) => ({ paths: p.made(o.paths) }),
  page: async (o) => p.page(o),
  texts: async (o) => p.texts(o),
  merged: async (o) => p.merged(o),
  choose: async (o) => p.choose(o),
  settle: async () => p.put(),
  undo: async () => p.undo(),
});

/**
 * A side as the pump asks it: a call by its `op`, answered with a head and bytes; one that fails throws.
 * @param {Record<string, Call>} calls @returns {import("./pump.js").End}
 */
export const endOf = (calls) => async (head, body = null) => {
  const call = Object.hasOwn(calls, head?.op) ? calls[head.op] : null;
  if (!call) throw copyFailure("this Filament knows no such step of a copy", "BAD");
  const { body: out = null, ...rest } = await call(head, body);
  return { head: rest, body: out };
};
