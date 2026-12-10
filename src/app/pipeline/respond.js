// @ts-check
// Writing a reply to the client's socket: a JSON body, the head of an event stream — once, a candidate's stream going
// on under the head a coding agent before it opened —, a failure whichever way the head went, and the whole of a reply
// Filament authored itself (a chat command's answer, a housekeeping title) in the client's wire format, streamed or not.
import { gzipSync } from "node:zlib";
import { jsonToSse } from "../../core/wire/sse.js";
import { streamError } from "../../core/wire/errors.js";

/** @typedef {import("../../core/types.js").WireFormat} WireFormat */
/** @typedef {import("node:http").ServerResponse} ServerResponse */

/** Minimum JSON payload size (bytes) worth gzipping when the caller accepts gzip. */
const COMPRESS_MIN_BYTES = 16_384;

/**
 * A JSON reply. A no-op once the response has ended: some helper already answered (the JSON body parser's 400).
 * Compresses large payloads (>= 16 KB) with fast level-1 gzip when the client advertises `Accept-Encoding: gzip`.
 * → true: the request is answered, so a refusal that returns it stops its row, as `refuse(r) || act(r)` and
 * `const no = refuse(r); if (no) return no;` read it (the bug hunt of 12-10: it said nothing, and a row refused in
 * words went on and acted — a pairing opened, a chat's servers written).
 * @param {ServerResponse} res
 * @param {number} status
 * @param {unknown} obj
 * @param {Record<string, string | string[]>} [extra]  headers beside content-type and content-length (a list: one line each, as Set-Cookie takes)
 * @returns {true}
 */
export function sendJson(res, status, obj, extra = {}) {
  if (res.writableEnded || res.destroyed) return true;
  const body = JSON.stringify(obj);
  const rawLen = Buffer.byteLength(body);
  const req = /** @type {any} */ (res).req;
  const hasEnc = Object.keys(extra).some((k) => k.toLowerCase() === "content-encoding");
  if (rawLen >= COMPRESS_MIN_BYTES && !hasEnc && req?.method !== "HEAD" && /\bgzip\b/i.test(String(req?.headers?.["accept-encoding"] || ""))) {
    const gz = gzipSync(body, { level: 1 });
    if (gz.length < rawLen) {
      const varyKey = Object.keys(extra).find((k) => k.toLowerCase() === "vary");
      const prevVary = varyKey ? String(extra[varyKey]) : "";
      const vary = prevVary ? (/\baccept-encoding\b/i.test(prevVary) ? prevVary : `${prevVary}, Accept-Encoding`) : "Accept-Encoding";
      res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        ...extra,
        "content-encoding": "gzip",
        vary,
        "content-length": gz.length,
      });
      res.end(gz);
      return true;
    }
  }
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": rawLen,
    ...extra,
  });
  res.end(body);
  return true;
}

/**
 * The headers that open an SSE reply, plus the caller's (the request id, the upstream, proxy hints).
 * @param {Record<string, string>} [extra]
 * @returns {Record<string, string>}
 */
export const sseHead = (extra = {}) => ({
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache",
  connection: "keep-alive",
  ...extra,
});

/**
 * A reply's head where none is out yet. One is out where a coding agent opened its stream at its run's start and
 * failed before its message began, handing the turn on to its route's next candidate (acp-turn.js `mayHandOn`): the
 * candidate's reply goes on in that stream, under the head it went out with. → whether it was written now.
 * @param {ServerResponse} res @param {number} status @param {Record<string, string | string[]>} headers
 */
export function openHead(res, status, headers) {
  if (res.headersSent) return false;
  res.writeHead(status, headers);
  return true;
}

/**
 * A failure answered whether or not the reply's head is out (`openHead`): its status and body where none is, else an
 * error event in the client's format, ending the stream that went out as 200. → the status the client got, which the
 * record closes with; the failure's own then rides as `_upstreamStatus` where they differ (finish.js).
 * @param {ServerResponse} res @param {WireFormat} format @param {number} status
 * @param {unknown} body  the failure's body in the client's format
 * @param {string} message  its words, as the error event says them
 * @param {Record<string, string | string[]>} [extra]
 */
export function sendFailure(res, format, status, body, message, extra = {}) {
  if (!res.headersSent) {
    sendJson(res, status, body, extra);
    return status;
  }
  endStreamFailed(res, format, message);
  return 200;
}

/**
 * A stream whose head is out ends on a failure's error event in the client's format, as a stream that has begun does.
 * @param {ServerResponse} res @param {WireFormat} format @param {string} message
 */
export function endStreamFailed(res, format, message) {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(streamError(format, message));
  } catch {}
  res.end();
}

/**
 * A reply Filament wrote itself, delivered whole: as one SSE burst when the client asked for a stream, else as JSON.
 * The request id travels as a header either way.
 * @param {ServerResponse} res
 * @param {{ format: WireFormat, stream: boolean, requestId: string, msg: unknown }} reply
 */
export function replyLocally(res, { format, stream, requestId, msg }) {
  if (stream) {
    res.writeHead(200, sseHead({ "x-filament-request-id": requestId }));
    res.end(jsonToSse(format, msg));
  } else sendJson(res, 200, msg, { "x-filament-request-id": requestId });
}
