// @ts-check
// A copy driven here whose other machine cannot be reached from here: it asked for the chat itself (app/chat-calling.js),
// and holds a line open, each request of its own bringing the answer to one call and waiting for the next. So a call
// goes where a way there would take it (far-side.js), over the one way there is. Each request says what that machine
// waits for and what it is at: a call in neither was lost on the way, and is handed out again.
import { copyFailure } from "../../core/move-wire.js";
import { randomBytes } from "node:crypto";

/** How long a request waits for a call before it is answered with none. */
const WAIT_MS = 20_000;
/** How long the line may be silent, a call waiting, before that is said. */
const QUIET_MS = 30_000;

/**
 * @typedef {{ id: string, head: any, body: Uint8Array | null, to: number, done: (v: { head: any, body: Uint8Array | null }) => void, fail: (e: any) => void }} Call
 *   `to`: the request it was handed to, 0 where none has it
 * @typedef {{ calls: Map<string, Call>, waits: Map<number, (over?: boolean) => void>, heard: number, news: { v: string, what: any } | null }} Line
 * @typedef {{ n: number, polls?: number[], busy?: string[], seen?: string, answer?: string, head?: any }} Asked  `n`: the
 *   request's number, each above the last; `polls`: the others that wait; `busy`: the calls that machine is at; `seen`: the
 *   last news it heard; `answer`: the call answered with `head` and the bytes
 */

/** @param {{ waitMs?: number, quietMs?: number, now?: () => number }} [o] */
export function createLines({ waitMs = WAIT_MS, quietMs = QUIET_MS, now = () => performance.now() } = {}) {
  /** No answer to a call of an earlier start is taken for one of this. */
  const start = randomBytes(6).toString("hex");
  let seq = 0;
  /** @type {Map<string, Line>} */
  const lines = new Map();
  /** @param {string} transfer */
  const lineOf = (transfer) => {
    let l = lines.get(transfer);
    if (!l) lines.set(transfer, (l = { calls: new Map(), waits: new Map(), heard: now(), news: null }));
    return l;
  };
  /** One request that waits woken. @param {Line} l */
  const wake = (l) => {
    for (const w of l.waits.values()) return w();
  };

  return {
    /**
     * The other machine as a copy asks it (pump.js `End`). @param {{ transfer: string, signal: AbortSignal, onLink?: (up: boolean, why: string) => void }} o
     * @returns {import("./pump.js").End}
     */
    end({ transfer, signal, onLink = () => {} }) {
      let up = true;
      const said = (/** @type {boolean} */ is, why = "") => {
        if (is === up) return;
        up = is;
        onLink(up, why);
      };
      return (head, body = null) =>
        new Promise((done, fail) => {
          if (signal.aborted) return fail(signal.reason);
          const l = lineOf(transfer);
          const id = `${start}.${++seq}`;
          const since = now();
          const over = () => {
            clearInterval(look);
            signal.removeEventListener("abort", stopped);
            l.calls.delete(id);
          };
          const stopped = () => (over(), fail(signal.reason));
          const look = setInterval(() => said(now() - Math.max(l.heard, since) < quietMs, "it does not hold its line"), quietMs / 4);
          signal.addEventListener("abort", stopped, { once: true });
          l.calls.set(id, { id, head, body, to: 0, done: (v) => (over(), said(true), done(v)), fail: (e) => (over(), said(true), fail(e)) });
          wake(l);
        });
    },

    /**
     * One request of the machine that holds the line → the next call, and the news it has not heard; neither after a while.
     * @param {string} transfer @param {Asked} o @param {Uint8Array | null} [body]
     * @returns {Promise<{ call?: { id: string, head: any }, news?: { v: string, what: any }, body?: Uint8Array | null }>}
     */
    async take(transfer, { n, polls = [], busy = [], seen = "", answer, head }, body = null) {
      const l = lineOf(transfer);
      l.heard = now();
      const c = answer ? l.calls.get(answer) : null;
      if (c && head?.error) c.fail(copyFailure(String(head.error), String(head.code || "FAILED"), head.files || [], head.more || 0));
      else if (c) c.done({ head: head ?? {}, body: body?.length ? body : null });
      // The same request again: the connection of the one before ended, and what it was handed with it.
      l.waits.get(n)?.(true);
      for (const x of l.calls.values()) if (x.to && x.to <= n && !busy.includes(x.id) && (x.to === n || !polls.includes(x.to))) x.to = 0;
      for (const until = now() + waitMs; ; ) {
        const next = [...l.calls.values()].find((x) => !x.to);
        const news = l.news && l.news.v !== seen ? { news: l.news } : {};
        if (next) {
          next.to = n;
          if ([...l.calls.values()].some((x) => !x.to)) wake(l);
          return { call: { id: next.id, head: next.head }, ...news, body: next.body };
        }
        const left = until - now();
        if ("news" in news || left <= 0) return news;
        const over = await new Promise((/** @type {(over?: boolean) => void} */ go) => {
          const t = setTimeout(() => end(), left);
          const end = (/** @type {boolean | undefined} */ is = false) => {
            clearTimeout(t);
            if (l.waits.get(n) === end) l.waits.delete(n);
            go(is);
          };
          l.waits.set(n, end);
        });
        if (over) return {};
        l.heard = now();
      }
    },
    /** A line about to be held, `news` the first word on it. @param {string} transfer @param {any} news */
    open(transfer, news) {
      lineOf(transfer);
      this.tell(transfer, news);
    },
    /** What the machine that holds a line hears of the copy: the newest alone. @param {string} transfer @param {any} what */
    tell(transfer, what) {
      const l = lines.get(transfer);
      if (!l) return;
      l.news = { v: `${start}.${++seq}`, what };
      wake(l);
    },
    /** Whether a first word stands on it. @param {string} transfer */
    held: (transfer) => !!lines.get(transfer)?.news,
    /** The copy is over: nothing waits on it any more. @param {string} transfer */
    close(transfer) {
      const l = lines.get(transfer);
      lines.delete(transfer);
      for (const c of [...(l?.calls.values() ?? [])]) c.fail(copyFailure("the copy is over", "ENDED"));
      for (const w of [...(l?.waits.values() ?? [])]) w(true);
    },
  };
}

/** @typedef {ReturnType<typeof createLines>} Lines */
