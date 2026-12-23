// @ts-check
// This journal belongs to the external reader only. A position counts occurrences on one grant,
// never bus messages or activity on other grants. No database exists until the owner opts in.
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mayWrite } from "../files/write-fence.js";
import { DatabaseSync } from "node:sqlite";
import { same, sha256 } from "../core/hash.js";
import { eventCallback, eventCatalog, eventFilter, eventOccurrence, eventVisible } from "../core/mcp-events.js";

/** @typedef {import("../core/mcp-events.js").EventGrant} Grant */
/** @typedef {import("../core/mcp-events.js").EventFilter} Filter */
/** @typedef {import("../core/mcp-events.js").Audience} Audience */
/** @typedef {import("../core/mcp-events.js").EventFact} Fact */
/** @typedef {import("../core/mcp-events.js").Occurrence} Occurrence */
/** @typedef {{cursor?: string | null, maxEvents?: number, maxAgeMs?: number, args?: unknown}} ReadOptions */

const SCHEMA = `
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 1000;
  CREATE TABLE IF NOT EXISTS grants (
    id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, cursor_key BLOB NOT NULL,
    scope TEXT NOT NULL, expires INTEGER NOT NULL, head INTEGER NOT NULL DEFAULT 0,
    floor INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS occurrences (
    owner TEXT NOT NULL REFERENCES grants(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
    at INTEGER NOT NULL, name TEXT NOT NULL, chat TEXT NOT NULL, turn INTEGER, record TEXT NOT NULL,
    PRIMARY KEY (owner, seq)
  );
  CREATE INDEX IF NOT EXISTS by_age ON occurrences (owner, at);
  CREATE INDEX IF NOT EXISTS by_type ON occurrences (owner, name, seq);
  DROP INDEX IF EXISTS by_turn;
  CREATE INDEX IF NOT EXISTS last_settlement ON occurrences (owner, chat, turn, seq DESC) WHERE turn IS NOT NULL;
  CREATE TABLE IF NOT EXISTS transitions (
    owner TEXT NOT NULL REFERENCES grants(id) ON DELETE CASCADE, chat TEXT NOT NULL,
    source TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (owner, chat, source)
  );
  CREATE INDEX IF NOT EXISTS by_pending ON transitions (owner, (value IN ('open', 'replying')));
  CREATE TABLE IF NOT EXISTS input_gaps (
    owner TEXT PRIMARY KEY REFERENCES grants(id) ON DELETE CASCADE, seq INTEGER NOT NULL
  );
`;

export class EventReadError extends Error {
  /** @param {"access" | "cursor" | "params" | "limit"} reason */
  constructor(reason) {
    super(reason === "limit" ? "Too many pending event grants" : reason === "access" ? "No access to these events" : reason === "cursor" ? "Invalid event cursor" : "Invalid event parameters");
    this.reason = reason;
  }
}

/** @param {Grant} grant @param {Audience | null} who */
function allows(grant, who) {
  return !!who && grant.projectId === who.projectId &&
    (grant.chatId === null ? who.child === false : grant.chatId === who.chatId);
}

/** @param {Uint8Array} key @param {Filter} filter */
function positions(key, filter) {
  /** @param {number} seq @param {boolean} [gap] */
  function encode(seq, gap = false) {
    const position = gap ? "g" + seq : seq;
    const mac = createHmac("sha256", key).update(JSON.stringify([filter.name, filter.chatId, position])).digest("base64url");
    return position + "." + mac;
  }
  /** @param {string} cursor */
  function decode(cursor) {
    if (typeof cursor !== "string" || cursor.length > 64) throw new EventReadError("cursor");
    const gap = cursor.startsWith("g");
    const seq = Number(cursor.slice(gap ? 1 : 0).split(".", 1)[0]);
    if (!Number.isSafeInteger(seq) || seq < 0 || !same(encode(seq, gap), cursor)) throw new EventReadError("cursor");
    return { seq, gap };
  }
  return { encode, decode };
}

/** @param {string} file */
function open(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec(SCHEMA);
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

/**
 * @param {{ file: string, audience: (chat: string) => Audience | null, projectAllowed: (id: string) => boolean, now?: () => number,
 *   capacity?: number, retentionMs?: number, changed?: (id: string, reason: "change" | "revoke") => void, empty?: () => void,
 *   log?: (level: string, message: string) => void }} options
 */
export function createEventJournal({ file, audience, projectAllowed, now = Date.now, capacity = 4096, retentionMs = 86400000, changed = () => {}, empty = () => {}, log = () => {} }) {
  /** @type {DatabaseSync | null} */
  let db = null;
  let closed = false;
  /** A screen can disappear before the owner receives a token. Keep only
   * its digest until the screen confirms delivery. No capture before then.
   * @type {Map<string, { grant: Grant, digest: string, activateBy: number, timer: NodeJS.Timeout }>} */
  const pending = new Map();
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  function sweep() {
    if (!db) return;
    mayWrite();
    const at = now();
    expire(at);
    const rows = db.prepare("SELECT id FROM grants").all();
    for (const { id } of rows) {
      const floor = aged(db, String(id), at - retentionMs);
      if (floor) discard(db, String(id), floor);
    }
    if (!rows.length && timer) {
      clearInterval(timer);
      timer = null;
      empty();
    }
  }

  function schedule() {
    if (timer || !db?.prepare("SELECT 1 FROM grants LIMIT 1").get()) return;
    timer = setInterval(() => {
      try { sweep(); } catch { log("warn", "Could not prune the event journal. Will try again in a minute."); }
    }, 60000);
    timer.unref?.();
  }

  /** @param {string} id */
  function takePending(id) {
    const row = pending.get(id);
    if (row) {
      pending.delete(id);
      clearTimeout(row.timer);
    }
    return row;
  }

  /** @param {string} id */
  function revoke(id) {
    if (takePending(id)) return true;
    mayWrite();
    if (!db?.prepare("DELETE FROM grants WHERE id = ?").run(id).changes) return false;
    changed(id, "revoke");
    return true;
  }

  /** @param {number} at */
  function expire(at) {
    if (!db) return;
    const gone = db.prepare("DELETE FROM grants WHERE expires <= ? RETURNING id").all(at);
    for (const row of gone) changed(String(row.id), "revoke");
  }

  /** @param {Record<string, import("node:sqlite").SQLOutputValue> | undefined} row @param {number} at @returns {Grant | null} */
  function scopeOf(row, at) {
    if (!row) return null;
    try {
      const grant = /** @type {Grant} */ (JSON.parse(String(row.scope)));
      if (grant.id === row.id && grant.expiresAt === row.expires && eventCatalog(grant, at).length) return grant;
    } catch {}
    return null;
  }

  /** @param {number} at */
  function active(at) {
    if (!db) return [];
    return db.prepare("SELECT id, scope, expires FROM grants WHERE expires > ?").all(at)
      .map((row) => scopeOf(row, at)).filter((grant) => grant !== null);
  }

  /** @param {Grant} grant @param {string | null} chatId */
  function allowed(grant, chatId) {
    if (chatId === null) return projectAllowed(grant.projectId);
    const who = audience(chatId);
    return who?.chatId === chatId && allows(grant, who);
  }

  /** @param {Omit<Grant, "id" | "issuedAt" | "webhook">} selection */
  function make({ projectId, chatId, events, expiresAt }, issuedAt = now()) {
    if (closed) throw new Error("Event journal has closed");
    const token = "fev_" + randomBytes(32).toString("base64url");
    /** @type {Grant} */
    const grant = { id: randomUUID(), projectId, chatId, events, issuedAt, expiresAt };
    const catalog = eventCatalog(grant, issuedAt);
    if (!catalog.length || catalog.length !== events.length) throw new EventReadError("params");
    if (!allowed(grant, chatId)) throw new EventReadError("access");
    return { grant, token };
  }

  /** @param {Pick<Grant, "projectId" | "chatId" | "events"> & {lifetimeMs: number, callbackUrl?: unknown}} selection */
  function prepare({ lifetimeMs, callbackUrl, ...selection }) {
    if (pending.size >= 64) throw new EventReadError("limit");
    const issuedAt = now();
    const { grant, token } = make({ ...selection, expiresAt: issuedAt + lifetimeMs }, issuedAt);
    if (callbackUrl !== undefined) {
      const target = eventCallback(callbackUrl);
      if (!target) throw new EventReadError("params");
      grant.webhook = target;
    }
    const activateBy = issuedAt + 300000;
    const timer = setTimeout(takePending, activateBy - issuedAt, grant.id);
    timer.unref();
    pending.set(grant.id, { grant: structuredClone(grant), digest: sha256(token), activateBy, timer });
    return { grant, token, activateBy };
  }

  /** A repeated confirmation can recover a lost response, never revive a revoked grant.
   * @param {string} id */
  function activate(id) {
    if (closed) return null;
    const at = now();
    const row = takePending(id);
    if (!row) {
      const issued = scopeOf(db?.prepare("SELECT id, scope, expires FROM grants WHERE id = ?").get(id), at);
      return issued && allowed(issued, issued.chatId) ? issued : null;
    }
    const { grant, digest, activateBy } = row;
    if (at >= activateBy || at < grant.issuedAt) return null;
    if (!allowed(grant, grant.chatId)) throw new EventReadError("access");
    grant.expiresAt += at - grant.issuedAt;
    grant.issuedAt = at;
    save(grant, digest);
    return grant;
  }

  /** @param {Grant} grant @param {string} digest */
  function save(grant, digest) {
    const { id, issuedAt: at } = grant;
    mayWrite();
    db ??= open(file);
    expire(at);
    db.prepare("INSERT INTO grants (id, digest, cursor_key, scope, expires) VALUES (?, ?, ?, ?, ?)")
      .run(id, digest, randomBytes(32), JSON.stringify(grant), grant.expiresAt);
    schedule();
  }

  /** @param {Parameters<typeof make>[0]} selection */
  function issue(selection) {
    const { grant, token } = make(selection);
    save(grant, sha256(token));
    return { grant, token };
  }

  /** @param {string} token */
  function authenticate(token) {
    if (!db || typeof token !== "string" || !token.startsWith("fev_")) return null;
    const grant = scopeOf(db.prepare("SELECT id, scope, expires FROM grants WHERE digest = ?").get(sha256(token)), now());
    if (!grant || allowed(grant, grant.chatId)) return grant;
    // An inaccessible grant is rejected before the request reaches its reader.
    // End existing deliveries too, even if access returns before their expiry.
    changed(grant.id, "revoke");
    return null;
  }

  // State and the occurrence it produced commit together. Resolving an input requires an
  // observed open, even when this grant only delivers the resolution.
  /** @param {DatabaseSync} store @param {string} id @param {Fact} fact @param {boolean} visible
   * @param {"live" | "replying" | "recover"} mode */
  function transition(store, id, { name, data }, visible, mode) {
    if ("turn" in data) {
      // A client can finish the same turn again after an upstream failure.
      if (!visible) return false;
      const last = store.prepare(`SELECT json_extract(record, '$.event.data.outcome') AS outcome
        FROM occurrences WHERE owner = ? AND chat = ? AND turn = ? ORDER BY seq DESC LIMIT 1`)
        .get(id, data.chatId, data.turn);
      return last?.outcome !== data.outcome;
    }
    const source = "flowId" in data ? data.flowId : data.inputId;
    const key = [id, data.chatId, source];
    const last = store.prepare("SELECT value FROM transitions WHERE owner = ? AND chat = ? AND source = ?").get(...key);
    if (mode === "recover" && !last) return false;
    if (!visible || name === "input.resolved") {
      // An answer hides its question immediately but the saved pause survives a lost turn.
      // Keep its marker until the turn releases it. A second close only retires the marker.
      if (visible && mode === "replying" && last) {
        store.prepare("UPDATE transitions SET value = 'replying' WHERE owner = ? AND chat = ? AND source = ?").run(...key);
      } else if (last) {
        store.prepare("DELETE FROM transitions WHERE owner = ? AND chat = ? AND source = ?").run(...key);
      } else if (visible && store.prepare("SELECT 1 FROM input_gaps WHERE owner = ?").get(id)) return "gap";
      return last?.value === "open";
    }
    const value = "state" in data ? data.state : "open";
    if (last?.value === value) return false;
    // REPLACE gives a changed source a new rowid. Bound the most recently changed sources
    // separately so a burst of turns never evicts pending input or a running flow.
    store.prepare("INSERT OR REPLACE INTO transitions (owner, chat, source, value) VALUES (?, ?, ?, ?)").run(...key, value);
    if (!last) {
      // Only another outstanding question may displace a question. If this ever happens,
      // an unmatched close can no longer safely be assumed to predate the grant.
      const evicted = store.prepare(`DELETE FROM transitions WHERE rowid IN (
        SELECT rowid FROM transitions WHERE owner = ?
        ORDER BY (value IN ('open', 'replying')) DESC, rowid DESC LIMIT -1 OFFSET ?
      ) RETURNING value`).all(id, capacity);
      if (evicted.some((r) => r.value === "open"))
        store.prepare("INSERT OR IGNORE INTO input_gaps (owner, seq) VALUES (?, 0)").run(id);
    }
    return true;
  }

  /** @param {DatabaseSync} store @param {string} id @param {number} floor */
  function discard(store, id, floor) {
    store.prepare("UPDATE grants SET floor = ? WHERE id = ? AND floor < ?").run(floor, id, floor);
    store.prepare("DELETE FROM occurrences WHERE owner = ? AND seq <= ?").run(id, floor);
  }

  /** @param {DatabaseSync} store @param {string} id @param {number} before */
  function aged(store, id, before) {
    return Number(store.prepare("SELECT MAX(seq) AS seq FROM occurrences WHERE owner = ? AND at < ?").get(id, before)?.seq || 0);
  }

  /** @param {Fact | null} fact @param {"live" | "replying" | "recover"} [mode] */
  function capture(fact, mode = "live") {
    if (!db || !fact) return;
    const at = now();
    const grants = active(at).filter((grant) => grant.events.includes(fact.name) ||
      ("inputId" in fact.data && grant.events.some((name) => name === "input.needed" || name === "input.resolved")));
    if (!grants.length) return;
    const who = audience(fact.data.chatId);
    const event = eventOccurrence(fact, at);
    const wake = [];
    mayWrite();
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const grant of grants) {
        const id = grant.id;
        const visible = who?.chatId === fact.data.chatId && allows(grant, who);
        const change = transition(db, id, fact, visible, mode);
        if (!change || !visible || !grant.events.includes(event.name)) continue;
        const row = db.prepare("UPDATE grants SET head = head + 1 WHERE id = ? RETURNING head").get(id);
        if (!row) throw new EventReadError("access");
        const seq = Number(row.head);
        if (change === "gap") {
          db.prepare("UPDATE input_gaps SET seq = ? WHERE owner = ?").run(seq, id);
          wake.push(id);
          continue;
        }
        const record = JSON.stringify({ grantId: id, audience: who, event });
        db.prepare("INSERT INTO occurrences (owner, seq, at, name, chat, turn, record) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .run(id, seq, at, event.name, fact.data.chatId, "turn" in fact.data ? fact.data.turn : null, record);
        const floor = Math.max(seq - capacity, aged(db, id, at - retentionMs));
        if (floor > 0) discard(db, id, floor);
        wake.push(id);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    for (const id of wake) changed(id, "change");
  }

  /** @param {string} id @param {string} name @param {ReadOptions} [options] */
  function read(id, name, { args, cursor = null, maxEvents = 50, maxAgeMs } = {}) {
    const at = now();
    const row = db?.prepare("SELECT id, scope, expires, floor, head, cursor_key FROM grants WHERE id = ?").get(id);
    const grant = scopeOf(row, at);
    const filter = eventFilter(grant, name, args, at);
    if (!db || !row || !grant || !filter || !allowed(grant, filter.chatId)) throw new EventReadError("access");
    if (!Number.isSafeInteger(maxEvents) || maxEvents < 1 ||
        (maxAgeMs !== undefined && (!Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0))) throw new EventReadError("params");
    const head = Number(row.head);
    const { encode, decode } = positions(/** @type {Uint8Array} */ (row.cursor_key), filter);
    const { seq: since, gap } = cursor === null ? { seq: head, gap: false } : decode(cursor);
    if (since > head) throw new EventReadError("cursor");
    const expired = aged(db, id, at - retentionMs);
    if (expired) discard(db, id, expired);
    const missing = name === "input.resolved" ? db.prepare("SELECT seq FROM input_gaps WHERE owner = ?").get(id) : null;
    const floor = Math.max(Number(row.floor), Number(missing?.seq || 0), expired,
      maxAgeMs === undefined ? 0 : aged(db, id, at - maxAgeMs));
    const truncated = floor > since;
    // The first gap preserves every survivor. If that recovery cursor was
    // itself overtaken, report the second gap at the head so a full window
    // of writes can arrive before the next poll.
    const first = truncated ? (gap ? head : floor) : since;
    let start = encode(first, truncated);
    /** @type {{event: Occurrence, cursor: string}[]} */
    const events = [];
    let last = first;
    let hasMore = false;
    if (first < head) {
      // A synchronous page is one snapshot. Sample each chat's current visibility once per
      // page, never across a yield to another request.
      const visibility = new Map();
      const query = db.prepare(`SELECT seq, chat, record FROM occurrences WHERE owner = ? AND name = ?
        AND seq > ? AND seq <= ? AND (? IS NULL OR chat = ?) ORDER BY seq`);
      for (const hit of query.iterate(id, name, first, head, filter.chatId, filter.chatId)) {
        const chat = String(hit.chat);
        if (!visibility.has(chat)) visibility.set(chat, audience(chat));
        let record;
        try { record = JSON.parse(String(hit.record)); } catch { continue; }
        if (!eventVisible(grant, filter, record, visibility.get(chat), at)) continue;
        if (truncated || events.length === Math.min(maxEvents, 200)) {
          hasMore = true;
          break;
        }
        last = Number(hit.seq);
        // A retry must resume just before the first visible occurrence. Earlier
        // filtered rows stay skipped if a chat becomes visible again.
        if (!events.length && last > first + 1) start = encode(last - 1);
        events.push({ event: record.event, cursor: encode(last) });
      }
    }
    return { events, start, cursor: truncated ? start : encode(hasMore ? last : head), truncated, hasMore };
  }

  // Only interrupted sources need reconciliation on startup. Never return raw input ids.
  function interrupted() {
    if (!db) return [];
    const at = now();
    return db.prepare(`SELECT DISTINCT t.chat, t.source, t.value FROM transitions t
      JOIN grants g ON g.id = t.owner WHERE g.expires > ? AND t.value IN ('open', 'replying', 'running', 'holds')`)
      .all(at).map((r) => ({ chatId: String(r.chat), source: String(r.source), state: String(r.value) }));
  }

  try {
    if (existsSync(file)) {
      db = open(file);
      schedule();
    }
  } catch {
    db?.close();
    db = null;
    closed = true;
    log("warn", "Could not open the MCP event journal. Event access is disabled until restart.");
  }
  return {
    issue, prepare, activate, authenticate, revoke, capture, read, interrupted,
    list: () => active(now()),
    close() {
      closed = true;
      for (const id of pending.keys()) takePending(id);
      if (timer) clearInterval(timer);
      timer = null;
      db?.close();
      db = null;
    },
  };
}
