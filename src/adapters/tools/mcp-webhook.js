// @ts-check
// Each attempt uses a new verified connection. Hold the headers and body until
// the caller has checked the subscription again on that connection.
import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { eventCallback } from "../../core/mcp-events.js";
import { hostProblem, judgedLookup } from "./web-hands.js";

/** @typedef {(host: string) => Promise<string[]>} Resolve */
/** @typedef {(to: URL, options: import("node:https").RequestOptions, reply: (res: import("node:http").IncomingMessage) => void) => import("node:http").ClientRequest} Request */
/** @typedef {() => {headers: Record<string, string>, body: string} | null} Prepare */
/** @typedef {number | "timeout" | "connection_refused" | "tls_error"} Result */

// In addition to the web hands' private ranges, exclude special-use networks
// and require native global unicast for IPv6 callbacks.
const reserved = new BlockList();
reserved.addSubnet("192.0.0.0", 24);
reserved.addSubnet("192.0.2.0", 24);
reserved.addSubnet("192.88.99.0", 24);
reserved.addSubnet("198.18.0.0", 15);
reserved.addSubnet("198.51.100.0", 24);
reserved.addSubnet("203.0.113.0", 24);
reserved.addSubnet("2001::", 23, "ipv6");
reserved.addSubnet("2001:db8::", 32, "ipv6");
reserved.addSubnet("2002::", 16, "ipv6");
reserved.addSubnet("3fff::", 20, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

/** @param {string} address */
function special(address) {
  if (isIP(address) === 4) return reserved.check(address);
  return !globalV6.check(address, "ipv6") || reserved.check(address, "ipv6");
}

/** @param {string} host */
const addressesOf = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** @param {{ resolve?: Resolve, request?: Request, timeoutMs?: number }} [options] */
export function webhookPost({ resolve = addressesOf, request = httpsRequest, timeoutMs = 5000 } = {}) {
  /** @param {string} address @param {AbortSignal} cancelled @param {Prepare} prepare @returns {Promise<Result>} */
  return async function post(address, cancelled, prepare) {
    if (cancelled.aborted || !eventCallback(address)) return "connection_refused";
    const to = new URL(address);
    const until = performance.now() + timeoutMs;
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([cancelled, deadline]);
    const expired = () => deadline.aborted || performance.now() >= until;
    /** @type {(() => void) | undefined} */
    let abort;
    try {
      return await new Promise((resolveResult, reject) => {
        /** @param {Result} result */
        const finish = (result) => resolveResult(expired() ? "timeout" : result);
        abort = () => finish("connection_refused");
        signal.addEventListener("abort", abort, { once: true });
        let addresses = [to.hostname.replace(/^\[|\]$/g, "")];
        hostProblem(to, { resolve: async (host) => (addresses = [...await resolve(host)]) }).then((problem) => {
          if (signal.aborted) return;
          if (problem || expired() || addresses.some(special)) return finish("connection_refused");
          const lookup = judgedLookup({ allowPrivate: false, resolve: async () => addresses });
          const req = request(to, { method: "POST", agent: false, rejectUnauthorized: true, lookup, signal }, (res) => {
            finish(res.statusCode ?? "connection_refused");
            res.destroy();
          });
          req.on("error", (error) => {
            const code = /** @type {NodeJS.ErrnoException} */ (error).code ?? "";
            finish(/CERT|TLS|SSL|VERIFY|ISSUER|INVALID_CA|INVALID_PURPOSE/.test(code) ? "tls_error" : "connection_refused");
          });
          req.once("socket", (socket) => socket.once("secureConnect", () => {
            if (signal.aborted || req.destroyed) return;
            try {
              // The timer cannot run during the synchronous journal read and HMAC.
              const message = expired() ? null : prepare();
              if (!message || signal.aborted || expired()) {
                req.destroy();
                return finish("connection_refused");
              }
              for (const [name, value] of Object.entries(message.headers)) req.setHeader(name, value);
              req.setHeader("content-length", Buffer.byteLength(message.body));
              req.end(message.body);
            } catch (error) {
              req.destroy();
              reject(error);
            }
          }));
        }).catch(() => finish("connection_refused"));
      });
    } finally {
      if (abort) signal.removeEventListener("abort", abort);
    }
  };
}
