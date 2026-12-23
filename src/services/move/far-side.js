// @ts-check
// The end of a copy that is on the other machine (pump.js), asked over the wire: each call one frame there and one back
// (core/move-wire.js), under the transfer's ticket, over a way no one between reads. What the link does — a cut, a
// machine asleep, a Filament that restarts there — is waited out and asked again, over the machine's next way: every
// call may be made twice. What that Filament answers with a refusal ends the copy.
import { FRAME_MOST, REQUEST_MS, copyFailure, frameOf, readFrame } from "../../core/move-wire.js";
import { pinnedFetch } from "../machines/pinned.js";

/** How long a way may take to be reached before the next is tried. */
const CONNECT_MS = 8000;
/** The waits between two tries, the last one over again. */
const WAITS_MS = [250, 500, 1000, 2000, 4000, 8000, 15_000];
/** What an answer's status says of the next try: the machine is there and not ready. */
const LATER = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * @typedef {{ url: string, fingerprint?: string | null }} Way  an address of that machine, and its certificate's print
 *   where no authority vouches for it
 */

/**
 * @param {{ ways: readonly Way[], transfer: string, ticket: string, signal: AbortSignal, onLink?: (up: boolean, why: string) => void,
 *   fetchOf?: (way: Way) => typeof fetch }} o  `onLink`: told as the machine stops answering, and as it answers again
 * @returns {import("./pump.js").End}
 */
export function farEnd({ ways, transfer, ticket, signal, onLink = () => {}, fetchOf = (w) => (w.fingerprint ? pinnedFetch(w.fingerprint, { connectMs: CONNECT_MS }) : fetch) }) {
  if (!ways.length) throw copyFailure("no address of that machine is known", "NO_WAY");
  /** The way that answered last. */
  let way = 0;
  let up = true;
  const said = (/** @type {boolean} */ now, why = "") => {
    if (now === up) return;
    up = now;
    onLink(up, why);
  };
  /** @param {Buffer} frame */
  const ask = async (frame) => {
    const w = ways[way % ways.length];
    const own = AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]);
    const r = await fetchOf(w)(`${w.url.replace(/\/+$/, "")}/api/moves/wire/${transfer}`, {
      method: "POST",
      headers: { authorization: `Bearer ${ticket}`, "content-type": "application/octet-stream" },
      body: /** @type {any} */ (frame),
      redirect: "manual",
      signal: own,
    });
    if (Number(r.headers.get("content-length")) > FRAME_MOST) {
      void r.body?.cancel().catch(() => {});
      throw copyFailure("that machine's answer is no part of a copy", "BAD");
    }
    const buf = Buffer.from(await r.arrayBuffer());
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
      try {
        const f = await ask(frame);
        said(true);
        if (f.head.error) throw copyFailure(String(f.head.error), String(f.head.code || "FAILED"), f.head.files || [], f.head.more || 0);
        return { head: f.head, body: f.body.length ? f.body : null };
      } catch (/** @type {any} */ e) {
        signal.throwIfAborted();
        // A refusal in words, or another machine's certificate at the last way there is: nothing to wait for.
        if (e?.files) throw e;
        if (e?.code === "FILAMENT_PIN" && n + 1 >= ways.length) throw copyFailure(String(e.message), "REFUSED");
        if (!e?.later) way++;
        if (n >= Math.min(ways.length, 2)) said(false, String(e?.cause?.message || e?.message || e));
        await rest(WAITS_MS[Math.min(n, WAITS_MS.length - 1)], signal);
      }
    }
  };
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
