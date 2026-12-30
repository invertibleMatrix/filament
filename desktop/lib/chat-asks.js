// @ts-check
// What This computer's page asks of another machine's chat shown in place beside its list — for its Ctrl+K, or a key of
// the chat's pressed in the bar (src/ui/harness/lib/chat-ask.js) —, carried to that chat's page and its answer back. Each
// ask waits for one answer, from the machine it went to: `ASK_MS` at most, and one longer than `ANSWER_MAX` is none.

/** How long a page is waited for: a search of its folder goes over the network. */
export const ASK_MS = 8_000;
/** The longest answer taken, in characters of JSON. */
export const ANSWER_MAX = 200_000;

/** What reads alone: anything else a page asks changes that chat, and needs the person's hand in the page. */
const READS = Object.freeze(["part", "changes", "files"]);
const WRITES = Object.freeze(["act", "set", "insert", "key"]);
/** The longest ask passed on, in characters of JSON. */
const ASK_MAX = 50_000;

/**
 * An ask as it is passed on: its fields alone; null for one that is none, or that changes the chat with no press of the
 * person's in the page it comes from — another machine's page may ask for a chat of this computer's.
 * @param {any} p @param {() => boolean} pressed @returns {{ machine: string, op: string, raw?: string, id?: string, text?: string, row?: any } | null}
 */
export function askOf(p, pressed) {
  const op = String(p?.op ?? "");
  if (!READS.includes(op) && !(WRITES.includes(op) && pressed())) return null;
  /** @type {any} */
  const q = { machine: String(p.machine), op };
  for (const k of ["raw", "id", "text"]) if (typeof p[k] === "string") q[k] = p[k];
  if (p.row && typeof p.row === "object") q.row = p.row;
  return JSON.stringify(q).length > ASK_MAX ? null : q;
}

/** @param {{ waitMs?: number }} [o] */
export function createChatAsks({ waitMs = ASK_MS } = {}) {
  let last = 0;
  /** @type {Map<number, { machine: string, done: (a: any) => void }>} */
  const waits = new Map();
  return {
    /** @param {string} machine @param {{ send: (channel: string, ...args: any[]) => void }} page  its chat's @param {any} p @returns {Promise<any>} */
    ask: (machine, page, p) => {
      const n = ++last;
      return new Promise((resolve) => {
        const timer = setTimeout(() => done(null), waitMs);
        const done = (/** @type {any} */ a) => {
          clearTimeout(timer);
          waits.delete(n);
          resolve(a);
        };
        waits.set(n, { machine, done });
        page.send("filament:machines-ask", n, p);
      });
    },
    /** A page's answer. @param {string} machine  whose page it is @param {any} n  the ask it answers @param {any} a */
    answered: (machine, n, a) => {
      const w = waits.get(n);
      if (w?.machine === machine) w.done((JSON.stringify(a ?? null) || "").length > ANSWER_MAX ? null : (a ?? null));
    },
  };
}
