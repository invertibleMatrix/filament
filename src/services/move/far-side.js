// @ts-check
// The end of a copy that is on the other machine (pump.js), asked over the wire: each call one frame there and one back
// (core/move-wire.js), under the transfer's ticket, over a way no one between reads. What the link does — a cut, a
// machine asleep, a Filament that restarts there — is waited out and asked again, over the machine's next way: every
// call may be made twice. What that Filament answers with a refusal ends the copy. The ticket goes to that machine
// alone: by its own certificate, or, on a way that has none pinned, once what answers there said it is that one.
import { FRAME_MOST, REQUEST_MS, copyFailure, frameOf, readFrame } from "../../core/move-wire.js";
import { pinnedFetch } from "../machines/pinned.js";

/** How long a way may take to be reached before the next is tried. */
const CONNECT_MS = 8000;
/** How long a way with no pinned certificate may be quiet before it is asked again who answers there: its connection is another then. */
const QUIET_MS = 3000;
/** The most that is read of who a machine says it is. */
const WHO_MOST = 8 * 1024;
/** After how many answers in a row that say "not now" the next way is tried. */
const LATERS = 3;
/** The waits between two tries, the last one over again. */
const WAITS_MS = [250, 500, 1000, 2000, 4000, 8000, 15_000];
/** What an answer's status says of the next try: the machine is there and not ready. */
const LATER = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * @typedef {{ url: string, fingerprint?: string | null }} Way  an address of that machine, and its certificate's print
 *   where no authority vouches for it
 */

/**
 * @param {{ ways: readonly Way[], machine: string, transfer: string, ticket: string, signal: AbortSignal, onLink?: (up: boolean, why: string) => void,
 *   fetchOf?: (way: Way) => typeof fetch }} o  `machine`: that machine's id; `onLink`: told as the machine stops answering, and as it answers again
 * @returns {import("./pump.js").End}
 */
export function farEnd({ ways, machine, transfer, ticket, signal, onLink = () => {}, fetchOf = (w) => (w.fingerprint ? pinnedFetch(w.fingerprint, { connectMs: CONNECT_MS }) : fetch) }) {
  if (!ways.length) throw copyFailure("no address of that machine is known", "NO_WAY");
  /** The way that answered last. */
  let way = 0;
  let laters = 0;
  /** When each way last answered as that machine. @type {number[]} */
  const known = [];
  /** The ways another certificate stood at, since one answered. @type {Set<number>} */
  const others = new Set();
  let up = true;
  const said = (/** @type {boolean} */ now, why = "") => {
    if (now === up) return;
    up = now;
    onLink(up, why);
  };
  /** Whether that machine is what answers at a way, asked before anything is sent there. @param {Way} w @param {number} i */
  const isThat = async (w, i) => {
    const quiet = Date.now() - (known[i] ?? 0);
    if (w.fingerprint || (quiet >= 0 && quiet < QUIET_MS)) return;
    const r = await fetchOf(w)(`${addressOf(w)}/.well-known/filament`, { redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(CONNECT_MS)]) });
    let who = null;
    try {
      who = JSON.parse((await bytesOf(r, WHO_MOST)).toString("utf8"));
    } catch {}
    if (who?.id !== machine) throw new Error(`${who?.id ? "another" : "no"} Filament answers at ${w.url}`);
  };
  /** @param {Buffer} frame */
  const ask = async (frame) => {
    const w = ways[way % ways.length];
    await isThat(w, way % ways.length);
    const own = AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]);
    const r = await fetchOf(w)(`${addressOf(w)}/api/moves/wire/${transfer}`, {
      method: "POST",
      headers: { authorization: `Bearer ${ticket}`, "content-type": "application/octet-stream" },
      body: /** @type {any} */ (frame),
      redirect: "manual",
      signal: own,
    });
    const buf = await bytesOf(r, FRAME_MOST);
    if (r.status === 200) {
      const f = readFrame(buf);
      if (f) return f;
      throw copyFailure("that machine's answer is no part of a copy", "BAD");
    }
    let words = "";
    try {
      words = String(JSON.parse(buf.toString("utf8"))?.error || "");
    } catch {}
    if (LATER.has(r.status)) throw Object.assign(new Error(words || `HTTP ${r.status}`), { later: true });
    throw copyFailure(words || `that machine refused a part of the copy (HTTP ${r.status})`, r.status === 401 ? "TICKET" : "REFUSED");
  };
  return async (head, body = null) => {
    const frame = frameOf(head, body);
    for (let n = 0; ; n++) {
      signal.throwIfAborted();
      const i = way % ways.length;
      try {
        const f = await ask(frame);
        said(true);
        known[i] = Date.now();
        laters = 0;
        others.clear();
        if (f.head.error) throw copyFailure(String(f.head.error), String(f.head.code || "FAILED"), f.head.files || [], f.head.more || 0);
        return { head: f.head, body: f.body.length ? f.body : null };
      } catch (/** @type {any} */ e) {
        signal.throwIfAborted();
        // A refusal in words, or another machine's certificate at every way there is: nothing to wait for.
        if (e?.files) throw e;
        if (e?.code === "FILAMENT_PIN") others.add(i);
        else others.delete(i);
        if (others.size === ways.length) throw copyFailure(String(e.message), "REFUSED");
        laters = e?.later ? laters + 1 : 0;
        if (!e?.later) known[i] = 0;
        // Calls side by side leave a way once, whichever of them hears of it first.
        if ((!e?.later || laters >= LATERS) && way % ways.length === i) [way, laters] = [way + 1, 0];
        if (n >= Math.min(ways.length, 2)) said(false, String(e?.cause?.message || e?.message || e));
        await rest(WAITS_MS[Math.min(n, WAITS_MS.length - 1)], signal);
      }
    }
  };
}

/** @param {Way} w */
const addressOf = (w) => w.url.replace(/\/+$/, "");
/** An answer's bytes, read no further than what an answer may have. @param {Response} r @param {number} most */
async function bytesOf(r, most) {
  /** @type {Uint8Array[]} */
  const parts = [];
  let n = Number(r.headers.get("content-length")) > most ? Infinity : 0;
  if (n) void r.body?.cancel().catch(() => {});
  else if (r.body) for await (const b of /** @type {AsyncIterable<Uint8Array>} */ (/** @type {any} */ (r.body))) {
    if ((n += b.length) > most) break; // which ends the answer
    parts.push(b);
  }
  if (n > most) throw copyFailure("that machine's answer is no part of a copy", "BAD");
  return Buffer.concat(parts);
}

/** @param {number} ms @param {AbortSignal} signal */
const rest = (ms, signal) =>
  new Promise((/** @type {(v?: unknown) => void} */ done) => {
    const end = () => {
      clearTimeout(t);
      signal.removeEventListener("abort", end);
      done();
    };
    const t = setTimeout(end, ms);
    signal.addEventListener("abort", end, { once: true });
  });
