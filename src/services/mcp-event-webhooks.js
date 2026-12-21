// @ts-check
// Short leases keep callback addresses and signing keys in memory. The client
// refreshes from its own cursor after a restart. The journal is the only queue.
import { createHmac, randomUUID } from "node:crypto";
import { same, shortHash } from "../core/hash.js";
import { eventArguments, eventCallback } from "../core/mcp-events.js";
import { EventReadError } from "./mcp-event-journal.js";

/** @typedef {import("../core/mcp-events.js").EventGrant} Grant */
/** @typedef {ReturnType<typeof import("./mcp-event-journal.js").createEventJournal>["read"]} Read */
/** @typedef {"timeout" | "connection_refused" | "tls_error" | "http_4xx" | "http_5xx"} Failure */
/** @typedef {{ headers: Record<string, string>, body: string }} Signed */
/** @typedef {(url: string, signal: AbortSignal, prepare: () => Signed | null) => Promise<number | "timeout" | "connection_refused" | "tls_error">} WebhookPost */
/** @typedef {{ id: string, grantId: string, url: string, name: string, args: {chatId?: string}, cursor: string,
 *    expires: number, key: Buffer, previous?: Buffer, rotate?: NodeJS.Timeout, expiry?: NodeJS.Timeout,
 *    controller: AbortController, queued?: NodeJS.Immediate, retry?: NodeJS.Timeout, busy: boolean,
 *    gapNotice: boolean, pending?: { cursor: string, gap: boolean, id: string, attempts: number, started: number },
 *    lastError: Failure | null, lastHttpStatus?: number, failedSince?: string, lastDeliveryAt?: string, abandoned: number }} Subscription */

const LEASE_MS = 300000;
const BACKOFF = [2000, 8000, 32000];
const MAX_SUBSCRIPTIONS = 64;
const PER_GRANT = 8;

export class SubscriptionError extends Error {
  /** @param {"missing" | "full" | "unsupported"} reason @param {number} [max] */
  constructor(reason, max) {
    super(reason === "missing" ? "Subscription not found" : reason === "full" ? "Too many subscriptions" : "Unsupported delivery mode");
    this.reason = reason;
    this.max = max;
  }
}

/** @param {unknown} value */
function signingKey(value) {
  if (typeof value !== "string" || !/^whsec_[A-Za-z0-9+/]{32,86}={0,2}$/.test(value)) throw new EventReadError("params");
  const bytes = Buffer.from(value.slice(6), "base64");
  if (bytes.length < 24 || bytes.length > 64 || bytes.toString("base64") !== value.slice(6)) throw new EventReadError("params");
  return bytes;
}

/** @param {Grant} grant @param {any} p */
function identity(grant, p) {
  const target = eventCallback(p?.delivery?.url);
  if (!target || !eventArguments(p.arguments) || typeof p.name !== "string" || "id" in p) throw new EventReadError("params");
  if (!grant.webhook || target.origin !== grant.webhook.origin || !same(target.digest, grant.webhook.digest)) throw new EventReadError("access");
  // chatId is the only possible argument. An omitted filter and {} are identical.
  const args = p.arguments?.chatId ? { chatId: p.arguments.chatId } : {};
  const id = "sub_" + shortHash(JSON.stringify([grant.id, target.digest, p.name, args]), 32);
  return { id, grantId: grant.id, name: String(p.name), args, url: String(p.delivery.url) };
}

/** @param {Subscription} sub @param {string} messageId @param {string} body @returns {Signed} */
function sign(sub, messageId, body) {
  const at = String(Math.floor(Date.now() / 1000));
  const keys = sub.previous ? [sub.key, sub.previous] : [sub.key];
  const signatures = keys.map((key) => "v1," + createHmac("sha256", key).update(messageId + "." + at + "." + body).digest("base64"));
  return { body, headers: {
    "content-type": "application/json", "x-mcp-subscription-id": sub.id,
    "webhook-id": messageId, "webhook-timestamp": at, "webhook-signature": signatures.join(" "),
  } };
}

/** @param {Subscription} sub */
function status(sub) {
  return {
    active: true, abandoned: sub.abandoned, lastError: sub.lastError, lastDeliveryAt: sub.lastDeliveryAt ?? null,
    ...(sub.failedSince ? { failedSince: sub.failedSince } : {}),
  };
}

/** @param {Subscription} sub */
function forgetPrevious(sub) {
  clearTimeout(sub.rotate);
  sub.previous?.fill(0);
  sub.previous = undefined;
}

/** @param {{read: Read, post: WebhookPost}} options */
export function createEventWebhooks({ read, post }) {
  /** @type {Map<string, Subscription>} */
  const live = new Map();

  /** @param {Subscription} sub */
  function stop(sub) {
    if (live.get(sub.id) !== sub) return;
    live.delete(sub.id);
    clearTimeout(sub.expiry);
    clearTimeout(sub.retry);
    clearImmediate(sub.queued);
    sub.controller.abort();
    forgetPrevious(sub);
    sub.key.fill(0);
  }

  /** @param {Subscription} sub */
  function active(sub) {
    if (live.get(sub.id) !== sub) return false;
    if (sub.expires > Date.now()) return true;
    stop(sub);
    return false;
  }

  /** @param {ReturnType<typeof identity>} target @param {Parameters<Read>[2]} [options] */
  function pageFor(target, options) {
    try {
      return read(target.grantId, target.name, { ...options, args: target.args, maxEvents: 1 });
    } catch (e) {
      const sub = live.get(target.id);
      if (sub && e instanceof EventReadError && e.reason === "access") stop(sub);
      throw e;
    }
  }

  /** @param {string} grantId */
  function list(grantId) {
    return Array.from(live.values()).filter((s) => {
      if (s.grantId !== grantId || !active(s)) return false;
      try { pageFor(s); } catch (e) {
        if (e instanceof EventReadError && e.reason === "access") return false;
        throw e;
      }
      return active(s);
    }).map((s) => ({
      id: s.id, name: s.name, arguments: { ...s.args }, refreshBefore: new Date(s.expires).toISOString(),
      deliveryStatus: status(s), abandoned: s.abandoned,
      ...(s.lastHttpStatus ? { lastHttpStatus: s.lastHttpStatus } : {}),
    }));
  }

  /** @param {Grant} grant @param {any} p */
  function subscribe(grant, p) {
    const target = identity(grant, p);
    if (typeof p.delivery.mode !== "string" || !p.delivery.mode) throw new EventReadError("params");
    if (p.delivery.mode !== "webhook") throw new SubscriptionError("unsupported");
    if (p.ttlMs != null && (!Number.isSafeInteger(p.ttlMs) || p.ttlMs < 1)) throw new EventReadError("params");
    const page = pageFor(target, { cursor: p.cursor, maxAgeMs: p.maxAgeMs });
    const key = signingKey(p.delivery.secret);
    let sub = live.get(target.id);
    const current = sub && active(sub) && !sub.busy && !sub.pending ? pageFor(sub, { cursor: sub.cursor }) : null;
    const now = Date.now();
    if (now >= grant.expiresAt) {
      if (sub) stop(sub);
      key.fill(0);
      throw new EventReadError("access");
    }
    const expires = Math.min(grant.expiresAt, now + Math.min(LEASE_MS, Math.max(1000, p.ttlMs ?? LEASE_MS)));
    if (sub && active(sub)) {
      // Refresh never seeks past pending work, even on a null cursor.
      // Repeat a lost gap notice until the client supplies a surviving cursor.
      if (p.cursor != null && !page.truncated) sub.gapNotice = false;
      if (current && !current.events.length) {
        sub.gapNotice ||= current.truncated;
        sub.cursor = current.cursor;
      }
      if (!key.equals(sub.key)) {
        forgetPrevious(sub);
        sub.previous = sub.key;
        sub.key = key;
        sub.rotate = setTimeout(forgetPrevious, 30000, sub);
        sub.rotate.unref();
      } else key.fill(0);
      clearTimeout(sub.expiry);
      sub.expires = expires;
    } else {
      const count = Array.from(live.values()).filter((s) => active(s) && s.grantId === grant.id).length;
      if (count >= PER_GRANT) throw new SubscriptionError("full", PER_GRANT);
      if (live.size >= MAX_SUBSCRIPTIONS) throw new SubscriptionError("full", MAX_SUBSCRIPTIONS);
      sub = { ...target, key, expires, controller: new AbortController(), busy: false, gapNotice: page.truncated,
        cursor: page.events.length ? page.start : page.cursor, lastError: null, abandoned: 0 };
      live.set(sub.id, sub);
    }
    sub.expiry = setTimeout(stop, Math.max(1, expires - Date.now()), sub);
    sub.expiry.unref();
    wake(sub);
    return { id: sub.id, refreshBefore: new Date(expires).toISOString(), cursor: sub.cursor, truncated: sub.gapNotice, deliveryStatus: status(sub) };
  }

  /** @param {Grant} grant @param {any} p */
  function unsubscribe(grant, p) {
    const { id } = identity(grant, p);
    const sub = live.get(id);
    if (!sub || !active(sub)) throw new SubscriptionError("missing");
    stop(sub);
    return {};
  }

  /** @param {Subscription} sub */
  function wake(sub) {
    if (sub.queued || sub.busy || sub.retry || !active(sub)) return;
    sub.queued = setImmediate(() => {
      sub.queued = undefined;
      if (!active(sub)) return;
      sub.busy = true;
      void deliver(sub).then((again) => {
        sub.busy = false;
        if (again) wake(sub);
      }, () => stop(sub));
    });
  }

  /** Read one item in order. The client can persist that item's cursor on
   * acceptance. Our refresh response advances only after its acknowledgement.
   * @param {Subscription} sub */
  async function deliver(sub) {
    const first = () => read(sub.grantId, sub.name, { args: sub.args, cursor: sub.cursor, maxEvents: 1 });
    const page = first();
    const item = page.events[0];
    if (!item && !page.truncated) {
      sub.cursor = page.cursor;
      sub.pending = undefined;
      return false;
    }
    // A gap contains no chat data. Keep its cursor even if retention advances
    // during delivery. The next read can report a further gap.
    const cursor = page.truncated ? (sub.pending?.gap ? sub.pending.cursor : page.start) : item.cursor;
    const pending = sub.pending?.cursor === cursor ? sub.pending : {
      cursor, gap: page.truncated, id: (page.truncated ? "msg_gap_" : "msg_") + randomUUID(), attempts: 0, started: Date.now(),
    };
    let changed = false;
    const prepare = () => {
      if (!active(sub)) return null;
      // Resolution and connection can yield while a chat moves or goes private.
      const fresh = first();
      if (!active(sub)) return null;
      const event = fresh.events[0];
      if (page.truncated ? fresh.truncated : event?.cursor === cursor) {
        const message = page.truncated ? { type: "gap", cursor } : { ...event.event, cursor };
        return sign(sub, pending.id, JSON.stringify(message));
      }
      changed = true;
      return null;
    };
    let response;
    try {
      response = await post(sub.url, sub.controller.signal, prepare);
    } catch (e) {
      if (e instanceof EventReadError) throw e;
      response = /** @type {const} */ ("connection_refused");
    }
    if (!active(sub)) return false;
    if (changed) return true;
    const now = Date.now();
    sub.lastHttpStatus = typeof response === "number" && response >= 300 ? response : undefined;
    if (typeof response === "number" && response >= 200 && response < 300) {
      sub.lastError = null;
      sub.failedSince = undefined;
      sub.lastDeliveryAt = new Date(now).toISOString();
    } else {
      sub.lastError = typeof response !== "number" ? response :
        response >= 500 ? "http_5xx" : response >= 400 ? "http_4xx" : "connection_refused";
      sub.failedSince ??= new Date(now).toISOString();
      const delay = BACKOFF[pending.attempts++];
      if (response !== 410 && response !== 413 && delay && now + delay - pending.started < 90000) {
        if (!pending.gap) sub.cursor = page.start;
        sub.pending = pending;
        sub.retry = setTimeout(() => {
          sub.retry = undefined;
          wake(sub);
        }, delay);
        sub.retry.unref();
        return false;
      }
      sub.abandoned++;
    }
    sub.cursor = cursor;
    sub.pending = undefined;
    return true;
  }

  return {
    subscribe, unsubscribe, list,
    /** @param {string} grantId @param {"change" | "revoke"} reason */
    change(grantId, reason) {
      for (const sub of live.values()) {
        if (sub.grantId === grantId) reason === "revoke" ? stop(sub) : wake(sub);
      }
    },
    close() { for (const sub of live.values()) stop(sub); },
  };
}
