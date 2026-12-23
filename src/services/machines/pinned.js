// @ts-check
// A fetch pinned to one certificate (the owner's remote Filament of 11-06, Part 2): the network's listener on another
// machine serves a certificate no authority vouches for (services/lan-tls.js), so the command line and this Filament's
// own calls to its machines (index.js) trust the one whose SHA-256 fingerprint they were given — by the pairing's link,
// which came from that machine's own Settings, or by --fingerprint — and the ones its key signs as it is renewed
// (key-pins.js), no other: any other certificate ends the
// connection before a byte of the request is sent, the device token included. Names are not read: a machine's address
// changes, its certificate does not. A connection is kept for the next request to the same address under the same pin
// (`PinnedAgent`), so a run of calls to one machine pays one handshake, not one each. Answers a real Response, so the
// client reads it as it reads fetch's: its JSON, its text, its event stream. Moved from cli/pinned.js, which says it still.
import http from "node:http";
import tls from "node:tls";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { printOf } from "../../core/x509.js";
import { pinHolds } from "./key-pins.js";

/** Statuses whose answer has no body: a Response with one is refused. */
const NO_BODY = new Set([101, 204, 205, 304]);
/**
 * How long a connection may be quiet before the system asks the machine whether it is still there, as fetch's own
 * connections do: one that went to sleep, its link half open, answers no such question, and the connection ends — a
 * request waiting for its answer's head with it, which no limit of its own ends.
 */
const KEEP_ALIVE_MS = 60_000;
/** The methods a request may be sent again with, where its kept connection was closed under it: they change nothing there. */
const SAFE_METHODS = new Set(["GET", "HEAD"]);
/** How a connection the other end closed ends a request on it. */
const CLOSED_CODES = new Set(["ECONNRESET", "EPIPE", "ECONNABORTED"]);

/**
 * The fingerprint of the certificate an https address serves, read without trusting it — for the person to compare
 * with the one the machine shows before anything is sent there.
 * @param {string} url @param {{ timeoutMs?: number }} [o]
 * @returns {Promise<string>}
 */
export function certificateAt(url, { timeoutMs = 5000 } = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host: u.hostname, port: Number(u.port || 443), ...(isIP(u.hostname) ? {} : { servername: u.hostname }), rejectUnauthorized: false, timeout: timeoutMs });
    s.once("secureConnect", () => {
      const fp = s.getPeerCertificate()?.fingerprint256 || "";
      s.destroy();
      resolve(printOf(fp));
    });
    s.once("timeout", () => s.destroy(new Error(`no answer from ${u.host} in ${timeoutMs / 1000} s`)));
    s.once("error", reject);
  });
}

/**
 * A connection's refusal where its certificate is not the pinned one: nothing was sent over it.
 * @param {string} at  its address, as a URL's host says it @param {string} got  its certificate's fingerprint @param {string} pin
 */
const pinRefused = (at, got, pin) => Object.assign(new Error(`the certificate at ${at} is ${printOf(got) || "none"}, not the one this command line pinned (${printOf(pin)}): nothing was sent`), { code: "FILAMENT_PIN" });

/**
 * The connections made under one pin, kept between requests (http.Agent's keep-alive), one set for each address and
 * port: a request takes one an earlier request finished on, else a new one made here (`createConnection`), which is
 * handed to it only once its certificate is the pinned one. A connection's certificate is the one its handshake showed
 * for as long as it lasts — TLS binds every byte on it to that handshake's keys, and a renegotiation, the one way a
 * server shows another on a connection open (TLS 1.2; 1.3 has none), ends it instead (`disableRenegotiation`) —, so one
 * kept is still the pinned machine's; it is read again all the same as each request takes it (`pinnedFetch`). One kept
 * goes a second before the other machine's server says it closes it (its `Keep-Alive: timeout`, the agent's
 * `agentKeepAliveTimeoutBuffer`), and holds no process open.
 */
class PinnedAgent extends http.Agent {
  /** @param {string} pin */
  constructor(pin) {
    super({ keepAlive: true, keepAliveMsecs: KEEP_ALIVE_MS });
    this.pin = pin;
  }

  /**
   * A new connection, TLS, made here: handed to the request only once its certificate is the pinned one. The request's
   * options carry `connectMs` (`pinnedFetch`'s) and `connecting`, told of the connection while it is made, so a request
   * that ends first ends it.
   * @param {any} o @param {(e: Error | null, s?: any) => void} [done]
   */
  createConnection(o, done = () => {}) {
    const host = String(o.host);
    const port = Number(o.port);
    const at = port === 443 ? host : `${host}:${port}`;
    const connectMs = Number(o.connectMs) || 0;
    const s = tls.connect({ host, port, ...(isIP(host) ? {} : { servername: host }), rejectUnauthorized: false });
    o.connecting?.(s);
    const slow = connectMs > 0 ? setTimeout(() => s.destroy(Object.assign(new Error(`no answer from ${at} in ${Math.round(connectMs / 100) / 10} s`), { code: "ETIMEDOUT" })), connectMs) : null;
    s.once("close", () => slow && clearTimeout(slow));
    s.once("secureConnect", () => {
      if (slow) clearTimeout(slow);
      const peer = s.getPeerCertificate();
      // The pinned certificate, or one its key signed since (a renewal: key-pins.js) — the connection's for its life.
      if (pinHolds(this.pin, peer)) {
        s.disableRenegotiation();
        return done(null, s.setKeepAlive(true, KEEP_ALIVE_MS));
      }
      s.destroy();
      done(pinRefused(at, peer?.fingerprint256 || "", this.pin));
    });
    s.once("error", (e) => done(e));
    return undefined;
  }
}

/** The connections kept under each pin, by the pin as given. @type {Map<string, PinnedAgent>} */
const kept = new Map();
/** The kept connections under `pin`, its agent made the first time. @param {string} pin */
const agentOf = (pin) => {
  let a = kept.get(pin);
  if (!a) kept.set(pin, (a = new PinnedAgent(pin)));
  return a;
};

/**
 * fetch, for https addresses whose certificate is the pinned one; any other address is fetch's own. `connectMs`: how
 * long its connection may take to be made and its certificate read — a machine switched off answers no packet, and
 * the system's own wait is twenty seconds or more —, past which the fetch fails (ETIMEDOUT); none by default. A request
 * goes over a connection kept from an earlier one under the same pin to the same address where there is one, its
 * certificate read again first (`PinnedAgent`).
 * @param {string} pin  the certificate's SHA-256 fingerprint, in any spelling
 * @param {{ connectMs?: number }} [o]
 * @returns {typeof fetch}
 */
export function pinnedFetch(pin, { connectMs = 0 } = {}) {
  const agent = agentOf(String(pin));
  return /** @type {any} */ (
    (/** @type {any} */ input, /** @type {any} */ init = {}) => {
      const u = new URL(String(input instanceof Request ? input.url : input));
      if (u.protocol !== "https:") return fetch(input, init);
      return new Promise((resolve, reject) => {
        const signal = /** @type {AbortSignal | undefined} */ (init.signal);
        // Ended already: no request is made, which would open its connection and be heard by nothing.
        if (signal?.aborted) return reject(signal.reason);
        /** @type {Record<string, string>} */
        const headers = {};
        new Headers(init.headers || {}).forEach((v, k) => (headers[k] = v));
        // Raw bytes go as they are (a frame of a copy: services/move/far-side.js); anything else as its text.
        const body = init.body == null ? null : init.body instanceof Uint8Array ? init.body : Buffer.from(String(init.body));
        if (body) headers["content-length"] = String(body.length);
        const port = Number(u.port || 443);
        const method = String(init.method || "GET");
        /** The connection made for it: until it is handed to the request, the request's end is not its own. @type {import("node:tls").TLSSocket | null} */
        let made = null;
        /** The request under way: the first, or the one sent again (`send`). @type {import("node:http").ClientRequest | null} */
        let req = null;
        // Ended before its handshake did, the connection goes with it, and the fetch ends: a request handed no
        // connection yet heard nothing of its end, and waited for good on a port that never said a word of TLS — the
        // tray's look at that machine with it (the review of p3-watch).
        const onAbort = () => (made?.destroy(), req?.destroy(signal?.reason), reject(signal?.reason));
        signal?.addEventListener("abort", onAbort, { once: true });
        const send = () => {
          made = null;
          let answered = false;
          const r = (req = http.request(
            /** @type {any} */ ({
              host: u.hostname,
              port,
              path: `${u.pathname}${u.search}`,
              method,
              headers: { host: u.host, ...headers },
              agent,
              // Read by the agent's createConnection, where this request takes a new connection.
              connectMs,
              connecting: (/** @type {import("node:tls").TLSSocket} */ s) => (made = s),
            }),
          ));
          // A kept connection's certificate, read again as this request takes it — before a byte of the request is
          // written to it (Node writes a request once its 'socket' event is heard) —: every request goes over a
          // connection whose certificate is the pinned one, its own handshake's or this look's.
          r.once("socket", (s) => {
            if (!r.reusedSocket) return;
            const peer = /** @type {import("node:tls").TLSSocket} */ (s).getPeerCertificate?.();
            if (pinHolds(pin, peer)) return;
            const e = pinRefused(u.host, peer?.fingerprint256 || "", pin);
            reject(e);
            r.destroy(e);
          });
          // Its answer read whole, or the request ended: its connection may be another request's from here on, which an
          // end of this one's signal later must not touch.
          r.once("close", () => req === r && signal?.removeEventListener("abort", onAbort));
          r.on("response", (res) => {
            answered = true;
            const h = new Headers();
            for (const [k, v] of Object.entries(res.headers)) for (const one of Array.isArray(v) ? v : [v]) if (one != null) h.append(k, String(one));
            const status = Number(res.statusCode);
            resolve(new Response(NO_BODY.has(status) ? (res.resume(), null) : /** @type {any} */ (Readable.toWeb(res)), { status, statusText: res.statusMessage, headers: h }));
          });
          r.on("error", (/** @type {any} */ e) => {
            // A kept connection the other machine had closed as this request took it — Filament there restarted, or the
            // while it keeps one ran out as the request went — ends with no answer: a request that changes nothing there
            // goes again, over another. One that changes something there may have been heard, and is never sent twice.
            if (r.reusedSocket && !answered && SAFE_METHODS.has(method.toUpperCase()) && CLOSED_CODES.has(e?.code) && !signal?.aborted) return send();
            reject(e);
          });
          r.end(body ?? undefined);
        };
        send();
      });
    }
  );
}
