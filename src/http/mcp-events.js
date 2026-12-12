// @ts-check
// The per-request MCP protocol has no turn token or initialized session. The journal
// is the only queue for a reader, including the handover from replay to live delivery.
import { sendJson } from "../app/pipeline/respond.js";
import { EVENTS_EXTENSION, EVENTS_PROTOCOL, eventArguments, eventCatalog, knownEvent } from "../core/mcp-events.js";
import { EventReadError } from "../services/mcp-event-journal.js";
import { SubscriptionError } from "../services/mcp-event-webhooks.js";
import { writeHeld } from "./events.js";
import { readBody } from "./guards.js";

/** @typedef {ReturnType<typeof import("../app/sessions/mcp-events.js").createChatEvents>} Feed */
/** @typedef {import("../core/mcp-events.js").EventGrant} Grant */
/** @typedef {import("node:http").ServerResponse} Response */
/** @typedef {ReturnType<Feed["read"]>} Page */

const jsonrpc = "2.0";
const forbidden = { code: -32024, message: "Forbidden" };
const invalid = { code: -32602, message: "Invalid params" };
const internal = { code: -32603, message: "Event reader unavailable" };

/** @param {unknown} error */
function failure(error) {
  if (error instanceof SubscriptionError) {
    if (error.reason === "missing") return { code: -32023, message: "NotFound", data: { kind: "subscription" } };
    if (error.reason === "full") return { code: -32025, message: "ResourceExhausted", data: { limit: "subscriptions", max: error.max } };
    return { code: -32026, message: "Unsupported", data: { feature: "deliveryMode" } };
  }
  if (!(error instanceof EventReadError)) return internal;
  return error.reason === "access" ? forbidden : invalid;
}

/**
 * @param {Response} res @param {Feed} feed @param {Grant} grant @param {string | number} id
 * @param {{name: string, arguments?: unknown, heartbeatMs?: number}} params @param {Page} initial
 */
export function streamEvents(res, feed, grant, id, params, initial) {
  const heartbeatMs = Math.max(1000, Math.min(30000, params.heartbeatMs ?? 30000));
  const _meta = { "io.modelcontextprotocol/subscriptionId": id };
  let cursor = initial.start;
  let sentAt = Date.now();
  let done = false;
  /** @type {NodeJS.Immediate | undefined} */
  let queued;
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  let blocked = false;
  const off = feed.follow(grant.id, (reason) => {
    if (reason === "change") wake();
    else finish(reason === "revoke" ? forbidden : undefined);
  });
  res.once("close", cleanup);
  res.once("error", cleanup);

  function cleanup() {
    if (done) return;
    done = true;
    clearImmediate(queued);
    clearTimeout(timer);
    off();
    res.off("drain", drained);
    res.off("close", cleanup);
    res.off("error", cleanup);
  }

  /** @param {object} message */
  function send(message) {
    sentAt = Date.now();
    if (writeHeld(res, "data: " + JSON.stringify({ jsonrpc, ...message }) + "\n\n", 128 * 1024)) return true;
    cleanup();
    return false;
  }

  /** @param {string} type @param {object} data */
  function notify(type, data) {
    return send({ method: "notifications/events/" + type, params: { ...data, _meta } });
  }

  /** @param {{code: number, message: string}} [error] */
  function finish(error) {
    if (done) return;
    cleanup();
    if (blocked) return void res.destroy();
    if (error && !notify("terminated", { error })) return;
    if (send({ id, result: { resultType: "complete", _meta } })) res.end();
  }

  function drained() {
    blocked = false;
    wake();
  }

  // Resume at the last accepted frame, reading the rest again with fresh access
  // checks. A blocked socket owns no queued events or outstanding journal read.
  function waitForDrain() {
    if (!res.writableNeedDrain) return false;
    blocked = true;
    res.once("drain", drained);
    timer = setTimeout(() => finish(), Math.min(5000, Math.max(1, grant.expiresAt - Date.now())));
    timer.unref?.();
    return true;
  }

  // A synchronous page checks current access once. Yield between pages and recheck
  // before the next one. A wake only schedules a read, never copies an occurrence.
  function wake() {
    if (done || queued || blocked) return;
    clearTimeout(timer);
    queued = setImmediate(() => {
      queued = undefined;
      try {
        deliver(feed.read(grant.id, params.name, { args: params.arguments, cursor }));
      } catch (e) {
        finish(failure(e));
      }
    });
  }

  /** @param {Page} page @param {boolean} [first] */
  function deliver(page, first = false) {
    if (done) return;
    if (first || page.truncated) {
      cursor = page.start;
      if (!notify("active", { cursor, truncated: page.truncated, heartbeatMs }) || waitForDrain()) return;
    }
    for (const item of page.events) {
      if (!notify("event", { ...item.event, cursor: item.cursor })) return;
      cursor = item.cursor;
      if (waitForDrain()) return;
    }
    cursor = page.cursor;
    if (page.hasMore) return wake();
    const now = Date.now();
    if (now - sentAt >= heartbeatMs && (!notify("heartbeat", { cursor }) || waitForDrain())) return;
    timer = setTimeout(wake, Math.max(1, Math.min(grant.expiresAt, sentAt + heartbeatMs) - now));
    timer.unref?.();
  }

  try {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" });
    deliver(initial, true);
  } catch (e) {
    cleanup();
    throw e;
  }
}

/** @param {unknown} value */
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** @param {string | string[] | undefined} value */
function headerName(value) {
  if (typeof value !== "string" || !value.startsWith("=?base64?")) return value;
  const encoded = /^=\?base64\?([A-Za-z0-9+/]+=*)\?=$/.exec(value)?.[1];
  if (!encoded) return null;
  const decoded = Buffer.from(encoded, "base64");
  return decoded.toString("base64") === encoded ? decoded.toString("utf8") : null;
}

/**
 * @param {import("node:http").IncomingMessage} req @param {Response} res
 * @param {Feed} feed @param {string} version @param {number} maxBodyBytes
 */
export async function serveEvents(req, res, feed, version, maxBodyBytes) {
  res.setHeader("cache-control", "no-store");
  if (req.method !== "POST") return sendJson(res, 405, { error: "Use POST" }, { allow: "POST" });
  const headers = req.headers;
  const token = /^Bearer (fev_[A-Za-z0-9_-]{43})$/i.exec(headers.authorization || "")?.[1];
  const refuse = () => sendJson(res, 401, { error: "Event grant required" }, { "www-authenticate": 'Bearer realm="Filament events"' });
  if (!token || !feed.authenticate(token)) return refuse();
  if (headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json")
    return sendJson(res, 415, { error: "Expected application/json" });
  const accept = (headers.accept || "").toLowerCase().split(",").map((item) => item.split(";")[0].trim());
  if (!accept.includes("application/json") || !accept.includes("text/event-stream"))
    return sendJson(res, 406, { error: "Accept application/json and text/event-stream" });

  let message;
  try {
    message = JSON.parse(await readBody(req, Math.min(maxBodyBytes, 16384)));
  } catch (/** @type {any} */ e) {
    if (e?.status === 413) return sendJson(res, 413, { error: "Request too large" });
    return sendJson(res, 400, { jsonrpc, error: { code: -32700, message: "Parse error" } });
  }
  if (res.destroyed) return;
  const grant = feed.authenticate(token);
  if (!grant) return refuse();
  const { id, method, params } = message || {};
  if (message?.jsonrpc !== jsonrpc || typeof method !== "string" || (typeof id !== "string" && !Number.isSafeInteger(id)))
    return sendJson(res, 400, { jsonrpc, error: { code: -32600, message: "Invalid Request" } });

  /** @param {{code: number, message: string, data?: object}} error */
  const reject = (error) => sendJson(res, error === internal ? 500 : 400, { jsonrpc, id, error });
  const _meta = { "io.modelcontextprotocol/serverInfo": { name: "Filament", version } };
  /** @param {object} fields */
  const result = (fields) => sendJson(res, 200, { jsonrpc, id, result: { resultType: "complete", _meta, ...fields } });
  const requested = params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  if (typeof requested !== "string" || !object(params?._meta?.["io.modelcontextprotocol/clientCapabilities"])) return reject(invalid);
  const named = ["events/poll", "events/stream", "events/subscribe", "events/unsubscribe"].includes(method);
  if (headers["mcp-protocol-version"] !== requested || headers["mcp-method"] !== method ||
      (named && (typeof params.name !== "string" || headerName(headers["mcp-name"]) !== params.name)))
    return reject({ code: -32020, message: "HeaderMismatch" });
  if (requested !== EVENTS_PROTOCOL)
    return reject({ code: -32022, message: "Unsupported protocol version", data: { supported: [EVENTS_PROTOCOL], requested } });
  if (method === "server/discover")
    return result({ supportedVersions: [EVENTS_PROTOCOL], capabilities: { extensions: { [EVENTS_EXTENSION]: {} } } });
  if (method === "events/list") {
    if (params.cursor != null) return reject(invalid);
    return result({ events: eventCatalog(grant, Date.now()) });
  }
  if (!named) return reject({ code: -32601, message: "Method not found" });
  const { name, cursor, maxEvents, maxAgeMs, heartbeatMs } = params;
  if (!knownEvent(name)) return reject({ code: -32023, message: "NotFound", data: { kind: "event" } });
  if (!eventArguments(params.arguments)) return reject(invalid);
  const push = method === "events/stream";
  if (push && heartbeatMs !== undefined && (!Number.isSafeInteger(heartbeatMs) || heartbeatMs < 1)) return reject(invalid);

  try {
    if (method === "events/subscribe") return result(feed.webhooks.subscribe(grant, params));
    if (method === "events/unsubscribe") return result(feed.webhooks.unsubscribe(grant, params));
    const page = feed.read(grant.id, name, { args: params.arguments, cursor, maxEvents: push ? undefined : maxEvents, maxAgeMs });
    if (push) return streamEvents(res, feed, grant, id, params, page);
    return result({
      events: page.events.map((item) => item.event), cursor: page.cursor,
      truncated: page.truncated, hasMore: page.hasMore, nextPollMs: 5000,
    });
  } catch (e) {
    if (res.headersSent) return res.destroy();
    return reject(failure(e));
  }
}
