// @ts-check
// The same memories on every machine of the person's own. Each machine keeps an archive of its own and is often asleep,
// and no machine is the first: what one knows of a memory is taken over by another in any order, by way of a third, twice
// or late, and all of them end with the same.
//
// A memory goes by names (`claim_uids`) that hold on every machine; two that turn out to be one keep both. How it stands,
// what it is about, whose word it is and where it belongs are each decided alone, by a stamp (`Stamp`) that says how much
// the change knew: a change of the person's own wins over any made without knowing of it, then the later one wins. A time
// is this machine's clock, and always past the time of what it changed, so no wrong clock turns an order round. The
// stamps are read from the memory's own history as they are first asked for: nothing that writes one has to know of
// them, and what an older Filament wrote counts the same.
//
// What is only this machine's stays here: the checks against its files, what was shown and used, an always-allow
// (`permission`), and the memories of chats with no folder. A memory deleted for good leaves its names (`claim_gone`),
// never a word of it, and no copy that comes later brings it back.
import { existsSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { NO_PROJECT_ID } from "../../core/project-id.js";
import { ITEM_ORIGINS, ITEM_STATUSES, isRetired, normItem } from "./archive.js";
import { ANCHOR, OTHER, NTH, TRIGGER, claimName, inTime, key, only, readJson, saidName } from "./chat-memories.js";
import { ID_SAID } from "./chat-refs.js";
import { speaksForUser } from "./port.js";

/** @typedef {import("node:sqlite").DatabaseSync} Db */
/**
 * How much a change knew: when the person last changed this very thing, when they last had a word on the memory at all,
 * when it was made, on which machine, and by whom. The greater, from the first on, is what holds.
 * @typedef {[own: number, person: number, at: number, machine: string, by: string | null]} Stamp
 * @typedef {"stand" | "slot" | "origin" | "home"} Register
 * @typedef {{ k: number } & Record<Register, Stamp>} Stamps  `k`: when the person last had a word on it
 * @typedef {{
 *   uids: string[], chats: (string | null)[], kind: string, text: string, importance: number | null, created: number, updated: number, chat: string | null, turn: number | null,
 *   stamps: Stamps, stand: { status: string, reason: string | null, at: number | null, by: string | null },
 *   slot: { slot: string | null, value: string | null, multi: number | null }, origin: string | null, used: number,
 *   events: any[], anchors: any[], triggers: any[] }} Claim  one memory as a machine tells it to another; `chats`: the chat it was learned in under each of its names
 * @typedef {{ epoch: string, from: number, to: number, more: boolean, claims: Claim[], left: { uids: string[], stamp: Stamp }[] }} Page
 */

/** Each change of what another machine is told gives the memory the next number, whoever makes it. @param {string} item */
const changed = (item) => `
  INSERT INTO claim_sync (item_id, rev) SELECT ${item}, 0 WHERE NOT EXISTS (SELECT 1 FROM claim_sync WHERE item_id = ${item});
  UPDATE claim_head SET rev = rev + 1;
  UPDATE claim_sync SET rev = (SELECT rev FROM claim_head) WHERE item_id = ${item};`;
const HOUR = 3600_000, DAY = 24 * HOUR;
/** A memory's use (`memory_last_used`, by its id), told to the others once a day at most: what no chat here uses, another machine's may. */
const ITS_USE = `item_id = CASE WHEN NEW.memory_id GLOB 'i[0-9]*' THEN CAST(substr(NEW.memory_id, 2) AS INT) END AND used < NEW.at - ${DAY}`;
const USED = `
  UPDATE claim_head SET rev = rev + 1 WHERE EXISTS (SELECT 1 FROM claim_sync WHERE ${ITS_USE});
  UPDATE claim_sync SET used = NEW.at, rev = (SELECT rev FROM claim_head) WHERE ${ITS_USE};`;
/** What is noted of a memory on this machine alone: its files, its reminders, a skill written from it. */
const HERE_ONLY = ["anchor", "checked", "contested", "fired", "followed", "kept", "skill"];
/** The next memory's number: one a chat may have read of a deleted memory is given to no other. */
export const NEXT_ID = "(SELECT top + 1 FROM claim_head)";
/**
 * The tables, in the archive's file. `claim_head.top`: the highest number a memory here ever had. `claim_opens`: where the numbers stood each time the file was opened, so a cursor
 * from before a backup was put back is known for one (`stands`). `claim_sync.through`: the newest event its stamps count;
 * `by_uid`: what replaced it, where that has not come yet; `twin_of`: the memory it turned out to be, told no more itself;
 * `arrived`: when it came from another machine; `met`: its slot came from one, and the curator has not settled it here yet; `used`: when a chat of any machine last used it, to a day.
 * `claim_waits`: words here that name a memory that has not come yet, of one of a memory's events, or of why it was
 * retired (""). `claim_uids.chat`: the chat it was learned in under that name. `claim_gone`: names deleted for good; a
 * memory that has another stays, and is known by both still. `claim_was`: every name of each number that was let go,
 * by which what still names it finds the memory, should it come back by a name that was not deleted. `claim_left`: the project a memory was moved out of;
 * `claim_leaves`: those another machine moved out of one here, till it has heard all this one has to say of them (`leaves`).
 * `claim_peers`: how far each machine was heard; `claim_passes`: when another machine last tidied a scope;
 * `project_names`: what a project is called on every machine a chat of it moved between. A scope is a project's
 * id, on the machine that is heard, or "*" for what holds everywhere, "-" for what is gone.
 */
const CLAIM_SYNC = `
CREATE TABLE IF NOT EXISTS claim_head (id INTEGER PRIMARY KEY CHECK (id = 1), rev INT NOT NULL, top INT NOT NULL);
CREATE TABLE IF NOT EXISTS claim_opens (n INTEGER PRIMARY KEY, name TEXT NOT NULL, rev INT NOT NULL);
CREATE TABLE IF NOT EXISTS claim_sync (item_id INTEGER PRIMARY KEY, rev INT NOT NULL, through INT NOT NULL DEFAULT 0, stamps TEXT, by_uid TEXT, twin_of INT, arrived INT, met INT, used INT NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS claim_sync_rev ON claim_sync (rev);
CREATE INDEX IF NOT EXISTS claim_sync_by ON claim_sync (by_uid) WHERE by_uid IS NOT NULL;
CREATE INDEX IF NOT EXISTS claim_sync_twin ON claim_sync (twin_of) WHERE twin_of IS NOT NULL;
CREATE TABLE IF NOT EXISTS claim_uids (uid TEXT PRIMARY KEY, item_id INT NOT NULL, chat TEXT) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS claim_uids_item ON claim_uids (item_id);
CREATE INDEX IF NOT EXISTS claim_uids_chat ON claim_uids (chat) WHERE chat IS NOT NULL;
CREATE TABLE IF NOT EXISTS claim_gone (uid TEXT PRIMARY KEY, at INT NOT NULL, rev INT NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS claim_gone_rev ON claim_gone (rev);
CREATE TABLE IF NOT EXISTS claim_was (item_id INT NOT NULL, uid TEXT NOT NULL, PRIMARY KEY (item_id, uid)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS claim_was_uid ON claim_was (uid);
CREATE TABLE IF NOT EXISTS claim_waits (uid TEXT NOT NULL, item_id INT NOT NULL, event TEXT NOT NULL, words_json TEXT NOT NULL, PRIMARY KEY (uid, item_id, event)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS claim_waits_item ON claim_waits (item_id);
CREATE TABLE IF NOT EXISTS claim_left (item_id INT NOT NULL, project_id TEXT NOT NULL, rev INT NOT NULL, PRIMARY KEY (item_id, project_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS claim_leaves (peer TEXT NOT NULL, item_id INT NOT NULL, project_id TEXT NOT NULL, stamp TEXT NOT NULL, PRIMARY KEY (peer, item_id, project_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS claim_leaves_item ON claim_leaves (item_id);
CREATE TABLE IF NOT EXISTS project_names (project_id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (project_id, name)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS claim_passes (scope TEXT PRIMARY KEY, at INT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS claim_peers (peer TEXT NOT NULL, scope TEXT NOT NULL, project_id TEXT, epoch TEXT NOT NULL, rev INT NOT NULL, at INT NOT NULL, PRIMARY KEY (peer, scope)) WITHOUT ROWID;
INSERT OR IGNORE INTO claim_sync (item_id, rev, used) SELECT id, id, IFNULL((SELECT u.at FROM memory_last_used u WHERE u.memory_id = 'i' || items.id), 0) FROM items WHERE NOT EXISTS (SELECT 1 FROM claim_head);
INSERT INTO claim_head (id, rev, top) SELECT 1, (SELECT IFNULL(MAX(rev), 0) FROM claim_sync), MAX((SELECT IFNULL(MAX(id), 0) FROM items), (SELECT IFNULL(MAX(item_id), 0) FROM claim_feed)) WHERE NOT EXISTS (SELECT 1 FROM claim_head);
INSERT INTO claim_opens (name, rev) SELECT lower(hex(randomblob(6))), rev FROM claim_head;
DELETE FROM claim_opens WHERE n <= (SELECT MAX(n) FROM claim_opens) - 1000;
`;
/** What keeps them, by name: a change gives the memory its next number whoever makes it. */
const TRIGGERS = {
  claim_filed: `AFTER INSERT ON items BEGIN ${changed("NEW.id")}
  UPDATE claim_head SET top = MAX(top, NEW.id);
END`,
  claim_changed: `AFTER UPDATE OF status, superseded_by, invalid_at, invalid_reason, slot, slot_value, slot_multi, origin, project_id, text, importance ON items BEGIN ${changed("NEW.id")} END`,
  claim_moved: `AFTER UPDATE OF project_id ON items WHEN OLD.project_id IS NOT NEW.project_id BEGIN
  UPDATE claim_head SET rev = rev + 1;
  DELETE FROM claim_left WHERE item_id = NEW.id AND (project_id = NEW.project_id OR project_id = OLD.project_id);
  INSERT INTO claim_left (item_id, project_id, rev) SELECT NEW.id, OLD.project_id, (SELECT rev FROM claim_head) WHERE OLD.project_id IS NOT NULL;
END`,
  claim_dropped: `AFTER DELETE ON items BEGIN
  UPDATE claim_sync SET by_uid = (SELECT MIN(uid) FROM claim_uids WHERE item_id = OLD.id) WHERE item_id IN (SELECT id FROM items WHERE superseded_by = OLD.id);
  DELETE FROM claim_sync WHERE item_id = OLD.id;
  DELETE FROM claim_uids WHERE item_id = OLD.id;
  DELETE FROM claim_left WHERE item_id = OLD.id;
  DELETE FROM claim_leaves WHERE item_id = OLD.id;
  DELETE FROM claim_waits WHERE item_id = OLD.id;
  UPDATE items SET superseded_by = NULL WHERE superseded_by = OLD.id;
END`,
  claim_event: `AFTER INSERT ON item_events WHEN NEW.action NOT IN (${HERE_ONLY.map((a) => `'${a}'`).join(", ")}) BEGIN ${changed("NEW.item_id")} END`,
  claim_event_undone: `AFTER UPDATE OF undone_at ON item_events BEGIN ${changed("NEW.item_id")} END`,
  claim_anchored: `AFTER INSERT ON item_anchors BEGIN ${changed("NEW.item_id")} END`,
  claim_triggered: `AFTER INSERT ON item_triggers BEGIN ${changed("NEW.item_id")} END`,
  claim_used: `AFTER INSERT ON memory_last_used BEGIN ${USED} END`,
  claim_used_again: `AFTER UPDATE OF at ON memory_last_used BEGIN ${USED} END`,
};
/** The tables made where they are not there yet, and the triggers as this build has them, whatever build made those there. @param {Db} db */
export function openClaimSync(db) {
  db.exec(CLAIM_SYNC);
  for (const [name, body] of Object.entries(TRIGGERS)) {
    const sql = `CREATE TRIGGER ${name} ${body}`;
    if (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(name)?.sql !== sql) db.exec(`DROP TRIGGER IF EXISTS ${name}; ${sql}`);
  }
}

/** The registers a history's event speaks of. @type {Record<string, Register>} */
const SPEAKS_OF = { status: "stand", slot: "slot", undo: "slot", heard: "origin", moved: "home" };
/** @type {readonly Register[]} */
const REGISTERS = ["stand", "slot", "origin", "home"];
/** Whose word is the person's own as a memory is filed (port.js `userBacked`). */
const USERS = new Set(["person", "owner", "correction", "capture"]);
/** An event of a chat that said a memory again, one that was only shown it and found it right apart. */
const AGAIN = "action IN ('evidence', 'heard') AND json_extract(detail_json, '$.chain') IS NOT NULL AND json_extract(detail_json, '$.shown') IS NULL";
/** A memory in Filament's own words of one, by its name: its number is another on every machine. */
const NAMED = /\bi<([0-9a-f]{8,64})>/g;
const UID = /^[0-9a-f]{8,64}$/;
/** What one page holds at most: memories, and bytes of their text. */
export const PAGE = Object.freeze({ claims: 200, bytes: 900_000, events: 400, gone: 10_000 });
/** The most names one memory comes with: one for each chat that said it, over years. */
const NAMES_MOST = 10_000;

/** The greater of two stamps is what holds. @param {Stamp} a @param {Stamp} b */
const over = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || (a[3] < b[3] ? -1 : Number(a[3] > b[3]));
/** @param {unknown} s @returns {s is Stamp} */
const isStamp = (s) => Array.isArray(s) && s.length === 5 && [0, 1, 2].every((i) => Number.isSafeInteger(s[i]) && s[i] >= 0) && typeof s[3] === "string" && (s[4] === null || typeof s[4] === "string");
const textOr = (/** @type {unknown} */ v) => v === null || typeof v === "string";
const timeOr = (/** @type {unknown} */ v) => v === null || Number.isSafeInteger(v);

/** Of a memory's names, each with the chat it was learned in under it, some. @param {Claim} c @param {(uid: string, i: number) => boolean} which @returns {Claim} */
const namedOf = (c, which) => {
  const its = c.uids.flatMap((u, i) => (which(u, i) ? [i] : []));
  return { ...c, uids: its.map((i) => c.uids[i]), chats: its.map((i) => c.chats[i]) };
};
/** What a column takes as it came: words, a number, nothing. */
const bare = (/** @type {unknown} */ v) => v == null || typeof v === "string" || (typeof v === "number" && Number.isFinite(v));
const bareAll = (/** @type {any} */ o, /** @type {readonly string[]} */ names) => !!o && typeof o === "object" && names.every((k) => bare(o[k]));

/** Whether a page is one a machine of the person's sends: what is not is taken nothing of. @param {any} p @returns {p is Page} */
export function pageWhole(p) {
  const names = (/** @type {any} */ v) => Array.isArray(v) && v.length > 0 && v.length <= NAMES_MOST && v.every((u) => typeof u === "string" && UID.test(u));
  return !!p && typeof p.epoch === "string" && Number.isSafeInteger(p.to) && Array.isArray(p.claims) && Array.isArray(p.left) &&
    p.left.every((/** @type {any} */ l) => names(l?.uids) && isStamp(l.stamp)) &&
    p.claims.every((/** @type {any} */ c) =>
      names(c?.uids) && Array.isArray(c.chats) && c.chats.length === c.uids.length && c.chats.every(textOr) && typeof c.kind === "string" && !!c.kind && c.kind !== "permission" && typeof c.text === "string" && !!c.text &&
      Number.isSafeInteger(c.created) && Number.isSafeInteger(c.updated) && Number.isSafeInteger(c.used) && (c.importance === null || typeof c.importance === "number") && textOr(c.chat) && timeOr(c.turn) &&
      Number.isSafeInteger(c.stamps?.k) && REGISTERS.every((r) => isStamp(c.stamps[r])) &&
      ITEM_STATUSES.includes(c.stand?.status) && textOr(c.stand.reason) && timeOr(c.stand.at) && textOr(c.stand.by) && (c.stand.by === null || UID.test(c.stand.by)) &&
      !!c.slot && textOr(c.slot.slot) && textOr(c.slot.value) && timeOr(c.slot.multi) && (c.origin === null || ITEM_ORIGINS.includes(c.origin)) &&
      [c.events, c.anchors, c.triggers].every(Array.isArray) && c.events.every((/** @type {any} */ e) => Number.isSafeInteger(e?.at) && typeof e.action === "string" && bareAll(e, ["by", "reason", "undone_at"])) &&
      c.anchors.every((/** @type {any} */ a) => bareAll(a, ANCHOR)) && c.triggers.every((/** @type {any} */ t) => bareAll(t, TRIGGER)));
}

/**
 * The memories of one archive as other machines are told them and hear of theirs. Every call runs in the caller's
 * transaction (archive.js `sync`).
 * @param {Db} db @param {{ now?: () => number }} [o]
 */
export function createClaimSync(db, { now = () => Date.now() } = {}) {
  /** @type {Map<string, import("node:sqlite").StatementSync>} */
  const made = new Map();
  const q = (/** @type {string} */ sql) => made.get(sql) ?? (made.set(sql, db.prepare(sql)), /** @type {import("node:sqlite").StatementSync} */ (made.get(sql)));
  const item = (/** @type {number} */ id) => /** @type {any} */ (q("SELECT * FROM items WHERE id = ?").get(id));
  const synced = (/** @type {number} */ id) => /** @type {any} */ (q("SELECT * FROM claim_sync WHERE item_id = ?").get(id));
  const eventsOf = (/** @type {number} */ id) => /** @type {any[]} */ (q("SELECT * FROM item_events WHERE item_id = ? ORDER BY id").all(id));
  const isGone = (/** @type {string} */ uid) => !!q("SELECT 1 FROM claim_gone WHERE uid = ?").get(uid);
  const uidsOf = (/** @type {number} */ id) => q("SELECT uid FROM claim_uids WHERE item_id = ? ORDER BY uid").all(id).map((r) => String(r.uid));
  const itemOf = (/** @type {string} */ uid) => {
    const r = q("SELECT item_id FROM claim_uids WHERE uid = ?").get(uid);
    return r ? Number(r.item_id) : null;
  };
  const named = (/** @type {string} */ uid, /** @type {number} */ id, /** @type {string | null} */ chat) => void q("INSERT INTO claim_uids (uid, item_id, chat) VALUES (?, ?, ?) ON CONFLICT (uid) DO UPDATE SET item_id = excluded.item_id").run(uid, id, chat);
  /** The memory a memory turned out to be, itself for most. @param {number} id @returns {number} */
  const canon = (id) => {
    const seen = new Set();
    for (let at = id; ; ) {
      const twin = q("SELECT twin_of FROM claim_sync WHERE item_id = ?").get(at)?.twin_of;
      if (twin == null || seen.has(at)) return at;
      seen.add(at);
      at = Number(twin);
    }
  };
  /** A memory's names, one given to it now where it has none; null for one that is told to nobody. @param {number} id */
  const namesOf = (id) => {
    const at = canon(id), it = item(at);
    if (!it || !told(it)) return null;
    const had = uidsOf(at);
    if (had.length) return had;
    const uid = claimName(it);
    named(uid, at, it.chain_id ?? null);
    return [uid];
  };
  /** What chats said it again, and when. @param {number} id */
  const saidBy = (id) => /** @type {any[]} */ (q(`SELECT at, action, undone_at, json_extract(detail_json, '$.chain') AS chat FROM item_events WHERE item_id = ? AND ${AGAIN}`).all(id));
  /**
   * A chat that said a memory again taught it too: the memory has a name of that chat's as well, given on the machine the
   * chat is on, and stays when the one it was learned in is deleted. One whose word was taken back has none, but where
   * that is the last it stands by, till it goes for another reason (`going`). → whether a name was given.
   * @param {number} id @param {boolean} [going]
   */
  const taught = (id, going = false) => {
    const at = canon(id), it = item(at);
    if (!namesOf(at)) return false;
    const names = q("SELECT uid, chat FROM claim_uids WHERE item_id = ?").all(at).filter((n) => !isGone(String(n.uid)));
    let did = false;
    for (const e of saidBy(at)) {
      const uid = saidName(e, it);
      if (isGone(uid)) continue;
      if (e.undone_at != null) {
        if ((going || names.length > 1) && names.some((n) => n.uid === uid)) mark([uid], now());
      } else if (!names.some((n) => n.chat === e.chat) && itemOf(uid) == null && q("SELECT 1 FROM chains WHERE id = ?").get(e.chat)) {
        named(uid, at, e.chat);
        names.push({ uid, chat: e.chat });
        did = true;
      }
    }
    return did;
  };
  /** The name another machine is told a memory by: one that is not deleted, where it is here still. @param {number} id @returns {string | null} */
  const nameOf = (id) => namesOf(id)?.find((uid) => !isGone(uid)) ?? /** @type {any} */ (q("SELECT MIN(uid) AS uid FROM claim_was WHERE item_id = ?").get(id))?.uid ?? null;
  /** One that stays where its chat was deleted is the chat's it was learned in too. @param {number} id */
  const rechat = (id) => {
    const of = q("SELECT uid, chat FROM claim_uids WHERE item_id = ? ORDER BY uid").all(id), chat = item(id)?.chain_id;
    if (chat == null || !of.some((n) => n.chat === chat && isGone(String(n.uid))) || of.some((n) => n.chat === chat && !isGone(String(n.uid)))) return;
    q("UPDATE items SET chain_id = ?, turn_id = NULL WHERE id = ?").run(of.find((n) => !isGone(String(n.uid)))?.chat ?? null, id);
  };
  /** Those of these memories that go: what another chat taught too has a name that is not deleted, and stays. @param {Iterable<number>} ids */
  const dead = (ids) => [...ids].filter((id) => {
    if (taught(id, true)) changedNow(id);
    const goes = uidsOf(id).every(isGone);
    if (!goes) rechat(id);
    return goes;
  });
  /** Whether a memory is one other machines are told. @param {any} it */
  const told = (it) => it.kind !== "permission" && it.project_id !== NO_PROJECT_ID;
  const turnAt = (/** @type {unknown} */ id) => (id == null ? null : (/** @type {any} */ (q("SELECT n FROM turns WHERE id = ?").get(Number(id)))?.n ?? null));
  const turnOf = (/** @type {unknown} */ chat, /** @type {unknown} */ n) => (chat == null || n == null ? null : (/** @type {any} */ (q("SELECT id FROM turns WHERE chain_id = ? AND n = ?").get(String(chat), Number(n)))?.id ?? null));

  /** Stamps read on over what a history says next. @param {Stamps} st @param {any[]} events @param {string} me */
  const step = (st, events, me) => {
    for (const e of events) {
      if (e.action === "created" || HERE_ONLY.includes(e.action)) continue;
      const r = SPEAKS_OF[e.action];
      const users = e.action === "heard" || speaksForUser(String(e.by));
      const at = Math.max(Number(e.at) || 0, (r ? st[r][2] : st.k) + 1);
      if (users && e.action !== "moved") {
        st.k = Math.max(st.k, at);
        for (const x of REGISTERS) st[x][1] = st.k;
      }
      if (r) st[r] = [users ? at : st[r][0], st.k, at, me, e.by ?? null];
    }
  };
  /**
   * The stamps of how a memory stands here, read on from what of its history they did not count yet. `me`: this machine.
   * @param {any} it @param {string} me @returns {Stamps}
   */
  const settle = (it, me) => {
    const s = synced(it.id);
    /** @type {Stamps | null} */
    const had = readJson(s?.stamps);
    const events = eventsOf(it.id).filter((e) => e.id > (had ? s.through : 0));
    if (had && !events.length) return had;
    const by = events.find((e) => e.action === "created")?.by ?? it.origin ?? null;
    const born = Number(it.created_at) || 0, word = USERS.has(by) ? born : 0;
    /** @type {Stamps} */
    const st = had ?? { k: word, stand: [word, word, born, me, by], slot: [word, word, born, me, by], origin: [word, word, born, me, by], home: [word, word, born, me, by] };
    step(st, events, me);
    const stood = had && !events.some((e) => e.action === "status");
    q("UPDATE claim_sync SET stamps = ?, through = ?, by_uid = ? WHERE item_id = ?").run(JSON.stringify(st), Number(events.at(-1)?.id ?? s?.through ?? 0), stood ? (s?.by_uid ?? null) : null, it.id);
    return st;
  };

  /** Whether a number was ever a memory's here, or is the next one's: what is past it is only a word. @param {string} d */
  const given = (d) => Number(d) <= Number(q(`SELECT ${NEXT_ID} AS id`).get()?.id);
  /** Filament's words of a memory, others in them by their names, as every machine reads them. @param {unknown} text */
  const out = (text) => (typeof text === "string" ? text.replace(ID_SAID, (w, d) => ((name) => (name ? `i<${name}>` : given(d) ? "i0" : w))(nameOf(Number(d)))) : null);
  /** The same with the numbers they have here; `i0` for one that is not here. @param {unknown} text */
  const back = (text) => (typeof text === "string" ? text.replace(ID_SAID, (w, d) => (given(d) ? "i0" : w)).replace(NAMED, (_, uid) => `i${itemOf(uid) ?? 0}`) : null);
  /** What an event says beside its words. @param {any} e @param {any} it */
  const detailOut = (e, it) => {
    const d = readJson(e.detail_json);
    if (!d) return null;
    const { event: _event, project: _project, from, to, ...rest } = d;
    if (e.action !== "moved") Object.assign(rest, from !== undefined && { from }, to !== undefined && { to });
    if (rest.turn != null && !NTH.has(e.action)) rest.turn = turnAt(rest.turn);
    if (rest.turn == null) delete rest.turn;
    else if (rest.chain == null && it.chain_id == null) delete rest.turn;
    for (const k of OTHER) if (rest[k] != null) rest[k] = nameOf(Number(rest[k]));
    if (Array.isArray(rest.corrections)) rest.corrections = rest.corrections.map(out).filter((/** @type {any} */ c) => /^i</.test(String(c)));
    return rest;
  };
  /** @param {any} e @param {string | null} chat */
  const detailBack = (e, chat) => {
    if (!e.detail || typeof e.detail !== "object") return null;
    const d = { ...e.detail };
    if (d.turn != null && !NTH.has(e.action)) d.turn = turnOf(d.chain ?? chat, d.turn);
    for (const k of OTHER) if (d[k] != null) d[k] = itemOf(String(d[k]));
    if (Array.isArray(d.corrections)) d.corrections = d.corrections.map(back);
    return d;
  };

  /**
   * What is said of a memory, the ones it names by their names: as it came, where it names one that is not here. →
   * `why` it was retired, and an event's own `words`. @param {any} it
   */
  const saidOf = (it) => {
    /** @type {Map<string, any>} */
    const waiting = new Map();
    for (const r of q("SELECT event, words_json FROM claim_waits WHERE item_id = ?").all(it.id)) {
      const w = readJson(r.words_json);
      // One of a reason it was retired for before says nothing of this one.
      if (r.event !== "" || w.is === it.invalid_reason) waiting.set(String(r.event), w);
    }
    return {
      why: () => waiting.get("")?.reason ?? out(it.invalid_reason),
      words: (/** @type {any} */ e) => {
        const { reason = out(e.reason), detail = detailOut(e, it) } = waiting.get(key(e)) ?? {};
        return { reason, detail };
      },
    };
  };
  /** A memory as another machine is told it. @param {any} it @param {string} me @param {string | null} root  its project's folder here @returns {Claim} */
  const claimOf = (it, me, root) => {
    const stamps = settle(it, me);
    const s = synced(it.id);
    const by = it.status !== "superseded" ? null : it.superseded_by != null && item(it.superseded_by) ? nameOf(it.superseded_by) : (s.by_uid ?? null);
    const events = eventsOf(it.id).filter((e) => !HERE_ONLY.includes(e.action) && !(e.action === "verified" && e.by === "curator") && !readJson(e.detail_json)?.synced);
    taught(it.id);
    const uids = uidsOf(it.id);
    const said = saidOf(it);
    return {
      uids, chats: uids.map((uid) => /** @type {any} */ (q("SELECT chat FROM claim_uids WHERE uid = ?").get(uid))?.chat ?? null), kind: it.kind, text: it.text, importance: it.importance ?? null, created: Number(it.created_at) || 0, updated: Number(it.updated_at) || 0,
      chat: it.chain_id ?? null, turn: turnAt(it.turn_id), stamps,
      stand: { status: it.status, reason: said.why(), at: it.invalid_at ?? null, by },
      slot: { slot: it.slot ?? null, value: it.slot_value ?? null, multi: it.slot_multi ?? null }, origin: it.origin ?? null, used: Number(s.used) || 0,
      events: events.slice(-PAGE.events).map((e) => ({ at: Number(e.at) || 0, action: e.action, by: e.by ?? null, undone_at: e.undone_at ?? null, ...said.words(e) })),
      anchors: !root ? [] : q("SELECT * FROM item_anchors WHERE item_id = ? ORDER BY path").all(it.id).flatMap((a) => {
        const path = relative(root, String(a.path));
        return path && !path.startsWith("..") && !isAbsolute(path) ? [{ ...only(a, ANCHOR), path: path.split(sep).join("/") }] : [];
      }),
      triggers: q("SELECT * FROM item_triggers WHERE item_id = ? ORDER BY tool, shape, args").all(it.id).map((t) => only(t, TRIGGER)),
    };
  };

  /** Words of a memory kept as they came for each it names that is not here yet (`resolved`). @param {number} id @param {string} at @param {any} words */
  const waits = (id, at, words) => {
    const uids = new Set([...Array.from(String(words.reason ?? "").matchAll(NAMED), (m) => m[1]), ...OTHER.map((k) => words.detail?.[k]), ...[words.detail?.corrections ?? []].flat().map((c) => String(c).slice(2, -1))]);
    for (const uid of uids) if (typeof uid === "string" && UID.test(uid) && itemOf(uid) == null) q("INSERT INTO claim_waits (uid, item_id, event, words_json) VALUES (?, ?, ?, ?) ON CONFLICT (uid, item_id, event) DO UPDATE SET words_json = excluded.words_json").run(uid, id, at, JSON.stringify(words));
  };
  /** One that came: what was replaced by it is, and the words that name it say its number. @param {string} uid @param {number} id @returns {number[]} the memories it was waited for in */
  const resolved = (uid, id) => {
    const its = [];
    for (const r of q("SELECT item_id FROM claim_sync WHERE by_uid = ?").all(uid)) {
      q("UPDATE items SET superseded_by = ? WHERE id = ? AND status = 'superseded'").run(id, r.item_id);
      q("UPDATE claim_sync SET by_uid = NULL WHERE item_id = ?").run(r.item_id);
      its.push(Number(r.item_id));
    }
    for (const r of q("SELECT item_id, event, words_json FROM claim_waits WHERE uid = ?").all(uid)) {
      const w = readJson(r.words_json);
      if (r.event === "") {
        q("UPDATE items SET invalid_reason = ? WHERE id = ? AND invalid_reason = ?").run(back(w.reason), r.item_id, w.is);
        q("UPDATE claim_waits SET words_json = json_set(words_json, '$.is', ?) WHERE item_id = ? AND event = '' AND json_extract(words_json, '$.is') = ?").run(back(w.reason), r.item_id, w.is);
      } else for (const e of eventsOf(Number(r.item_id)).filter((x) => key(x) === r.event)) q("UPDATE item_events SET reason = ?, detail_json = ? WHERE id = ?").run(back(w.reason), w.detail ? JSON.stringify(detailBack(w, w.chat)) : null, e.id);
    }
    q("DELETE FROM claim_waits WHERE uid = ?").run(uid);
    return its;
  };

  const event = (/** @type {number} */ id, /** @type {any} */ e, /** @type {any} */ detail) =>
    void q("INSERT INTO item_events (item_id, at, action, by, reason, undone_at, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, e.at, e.action, e.by ?? null, e.reason ?? null, e.undone_at ?? null, detail ? JSON.stringify(detail) : null);
  /** An event of another machine's, in this one's numbers. @param {number} id @param {any} e @param {string | null} chat */
  const came = (id, e, chat) => {
    event(id, { ...e, reason: back(e.reason) }, detailBack(e, chat));
    waits(id, key(e), { reason: e.reason, detail: e.detail, action: e.action, chat });
  };
  const fed = (/** @type {number} */ id, /** @type {string} */ action, /** @type {string | null} */ by = null, /** @type {string | null} */ from = null) =>
    void q("INSERT INTO claim_feed (at, item_id, action, project_id, from_project, chain_id, by) SELECT ?, id, ?, project_id, ?, chain_id, ? FROM items WHERE id = ?").run(now(), action, from, by, id);
  /** The engine's copy made, retired or brought back, by its own outbox. @param {number} id @param {string} op @param {any} [args] */
  const engine = (id, op, args = {}) => void q("INSERT INTO engine_outbox (item_id, op, args_json, next_at, created_at) VALUES (?, ?, ?, ?, ?)").run(id, op, JSON.stringify(args), now(), now());
  /** What is known beside how it stands: the files it is about, where they are here too, and the calls it is said at. @param {number} id @param {Claim} c @param {string | null} root */
  const beside = (id, c, root) => {
    for (const a of c.anchors) {
      const path = typeof a?.path === "string" && root ? join(root, a.path) : null;
      // A file that is not here says nothing of a memory: kept, it would retire it as gone.
      if (!path || relative(/** @type {string} */ (root), path).startsWith("..") || isAbsolute(a.path) || q("SELECT 1 FROM item_anchors WHERE item_id = ? AND path = ?").get(id, path) || !existsSync(path)) continue;
      q(`INSERT INTO item_anchors (item_id, ${ANCHOR.join(", ")}) VALUES (?, ${ANCHOR.map(() => "?").join(", ")})`).run(id, ...ANCHOR.map((k) => (k === "path" ? path : (a[k] ?? null))));
    }
    for (const t of c.triggers) {
      if (typeof t?.tool !== "string" || typeof t.shape !== "string" || q("SELECT 1 FROM item_triggers WHERE item_id = ? AND tool = ? AND shape = ? AND args = ?").get(id, t.tool, t.shape, t.args ?? "")) continue;
      q(`INSERT INTO item_triggers (item_id, ${TRIGGER.join(", ")}) VALUES (?, ${TRIGGER.map(() => "?").join(", ")})`).run(id, ...TRIGGER.map((k) => t[k] ?? (k === "args" || k === "source" ? "" : null)));
    }
  };
  /** Told to the others anew, though nothing its row says is another. @param {number} id */
  const changedNow = (id) => {
    q("UPDATE claim_head SET rev = rev + 1").run();
    q("UPDATE claim_sync SET rev = (SELECT rev FROM claim_head) WHERE item_id = ?").run(id);
  };
  const newest = (/** @type {number} */ id) => Number(q("SELECT MAX(id) AS id FROM item_events WHERE item_id = ?").get(id)?.id) || 0;
  /** What a memory that comes is replaced by, by its number here: null where that has not come. @param {Claim} c @param {number} [id] */
  const replacer = (c, id) => {
    const by = c.stand.status === "superseded" && c.stand.by ? itemOf(c.stand.by) : null;
    return by === id ? null : by;
  };

  /**
   * One that came, taken into the memory it is here. → whether anything changed.
   * @param {number} id @param {Claim} c @param {string} me @param {string | null} root @param {string | null} home  where it is told to belong, by the project here
   */
  const join1 = (id, c, me, root, home) => {
    const it = item(id);
    const mine = settle(it, me);
    /** @type {Set<Register>} */
    const takes = new Set(REGISTERS.filter((r) => over(c.stamps[r], mine[r]) > 0));
    // Retired for one that turned out to be itself, it is not retired: here, or as it comes.
    const names = new Set([...uidsOf(id), ...c.uids]);
    const itself = (/** @type {string} */ status, /** @type {string | null | undefined} */ by) => status === "superseded" && by != null && names.has(by);
    const never = !itself(c.stand.status, c.stand.by) && itself(it.status, it.superseded_by != null ? uidsOf(canon(it.superseded_by))[0] : synced(id).by_uid);
    if (itself(c.stand.status, c.stand.by)) takes.delete("stand");
    else if (never) {
      // What takes its place weighs what it does where it comes from: by the weight of what never was, two that each took another's would both stay.
      takes.add("stand");
      mine.stand = c.stamps.stand;
    }
    const had = eventsOf(id);
    const theirs = new Map(c.events.map((e) => [key(e), e])), ours = new Set(had.map(key));
    /** When each thing last changed here: a change that lost is told only as one something later stands over. */
    const last = (/** @type {Register} */ r) => had.reduce((most, e) => (SPEAKS_OF[e.action] === r ? Math.max(most, Number(e.at) || 0) : most), 0);
    const fresh = c.events.filter((e) => {
      const r = SPEAKS_OF[e.action];
      return !ours.has(key(e)) && !HERE_ONLY.includes(e.action) && (e.action !== "created" || !had.some((x) => x.action === "created")) && (!r || takes.has(r) || Number(e.at) < last(r));
    });
    let did = fresh.length > 0;
    // Its own name first: it is its own chat's too, whoever deletes the other's.
    namesOf(id);
    for (const [i, uid] of c.uids.entries()) if (itemOf(uid) !== id) {
      named(uid, id, c.chats[i]);
      did = true;
      // The others hear of both names, though nothing else of it is new.
      changedNow(id);
    }
    for (const e of fresh) came(id, e, c.chat);
    for (const e of had) if (e.undone_at == null && theirs.get(key(e))?.undone_at) q("UPDATE item_events SET undone_at = ? WHERE id = ?").run(theirs.get(key(e)).undone_at, e.id), (did = true);
    if (fresh.length) inTime(db, eventsOf(id));
    beside(id, c, root);
    // Two that say the same in letters a little apart: the words first filed.
    if (c.created < it.created_at || (c.created === it.created_at && c.text < it.text)) q("UPDATE items SET text = ?, importance = ?, created_at = ? WHERE id = ?").run(c.text, c.importance, c.created, id), (did = true);
    if (takes.has("slot") && (it.slot !== c.slot.slot || it.slot_value !== c.slot.value || it.slot_multi !== c.slot.multi)) q("UPDATE items SET slot = ?, slot_value = ?, slot_multi = ? WHERE id = ?").run(c.slot.slot, c.slot.value, c.slot.multi, id), (did = true);
    if (takes.has("origin") && it.origin !== c.origin) q("UPDATE items SET origin = ? WHERE id = ?").run(c.origin, id), (did = true);
    if (takes.has("home") && it.project_id !== home) {
      q("UPDATE items SET project_id = ? WHERE id = ?").run(home, id);
      fed(id, "moved", c.stamps.home[4], it.project_id ?? null);
      did = true;
    }
    const by = replacer(c, id);
    const reason = back(c.stand.reason);
    const stands = takes.has("stand") && (it.status !== c.stand.status || (it.superseded_by ?? null) !== by || it.invalid_reason !== reason || it.invalid_at !== c.stand.at);
    if (stands) {
      did = true;
      q("UPDATE items SET status = ?, invalid_reason = ?, invalid_at = ?, superseded_by = ? WHERE id = ?").run(c.stand.status, reason, c.stand.at, by, id);
      q("DELETE FROM claim_waits WHERE item_id = ? AND event = ''").run(id);
      waits(id, "", { reason: c.stand.reason, is: reason });
      // Its history ends with what holds now, whatever was noted here meanwhile without knowing of it.
      const now1 = eventsOf(id).findLast((e) => e.action === "status");
      if ((now1 ? readJson(now1.detail_json)?.to : it.status) !== c.stand.status)
        event(id, { at: Math.max(now(), Number(now1?.at) || 0), action: "status", by: c.stamps.stand[4], reason }, { from: it.status, to: c.stand.status, ...(by != null && { replacement: by }), synced: true });
      if (it.status !== c.stand.status) fed(id, "status", c.stamps.stand[4]);
      if (isRetired(it.status) !== isRetired(c.stand.status)) engine(id, isRetired(c.stand.status) ? "invalidate" : "restore", isRetired(c.stand.status) && by != null ? { replacement: by } : {});
    }
    if (did) {
      if (!stands || it.status === c.stand.status) fed(id, "evidence");
      q("UPDATE items SET updated_at = MAX(updated_at, ?) WHERE id = ?").run(c.updated, id);
    }
    const raised = never || c.stamps.k > mine.k || [...takes].some((r) => over(c.stamps[r], mine[r]) > 0);
    for (const r of takes) mine[r] = over(c.stamps[r], mine[r]) > 0 ? c.stamps[r] : mine[r];
    // A third machine may know this one alone: how much the change knew is told on, though it changed nothing here.
    if (raised && !did) changedNow(id);
    if (did || takes.size || raised) {
      mine.k = Math.max(mine.k, c.stamps.k);
      q("UPDATE claim_sync SET stamps = ?, through = ?, by_uid = CASE WHEN ? THEN ? ELSE by_uid END WHERE item_id = ?").run(JSON.stringify(mine), newest(id), Number(takes.has("stand")), by == null ? c.stand.by : null, id);
    }
    if (takes.has("slot")) q("UPDATE claim_sync SET met = ? WHERE item_id = ?").run(c.slot.slot ? 1 : null, id);
    const used = Number(synced(id).used) || 0;
    if (c.used > used) q("UPDATE claim_sync SET used = ? WHERE item_id = ?").run(c.used, id);
    // Passed on: a machine that never meets the one that used it would let it lapse.
    if (c.used > used + DAY) changedNow(id);
    return did;
  };

  /** What stamps speak of, as a row holds it. @type {Record<Exclude<Register, "home">, readonly string[]>} */
  const HOLDS = { stand: ["status", "superseded_by", "invalid_at", "invalid_reason"], slot: ["slot", "slot_value", "slot_multi"], origin: ["origin"] };
  /**
   * A memory's history written into by a chat's package (chat-memories.js), which puts what came in its place in time
   * among what was here: its stamps are read before, and count it after, in whatever place it stands now.
   * @param {number} id @param {string} me @param {() => any[]} write  → the events that came
   */
  const wrote = (id, me, write) => {
    const was = item(id), st = settle(was, me);
    const came = write().sort((a, b) => a.at - b.at);
    const is = item(id);
    if (!came.length && ["project_id", ...Object.values(HOLDS).flat()].every((n) => was[n] === is[n])) return;
    step(st, came, me);
    for (const [r, names] of /** @type {["stand" | "slot" | "origin", readonly string[]][]} */ (Object.entries(HOLDS)))
      if (names.some((n) => was[n] !== is[n]) && !came.some((e) => SPEAKS_OF[e.action] === r)) st[r] = [st[r][0], st.k, st[r][2] + 1, me, st[r][4]];
    q("UPDATE claim_sync SET stamps = ?, through = ?, by_uid = CASE WHEN ? THEN by_uid END WHERE item_id = ?").run(JSON.stringify(st), newest(id), Number(was.status === is.status && was.superseded_by === is.superseded_by), id);
    changedNow(id);
  };

  /** One that came and is none here: filed as it stands there. @param {Claim} c @param {string | null} root @param {string | null} home @returns {number} */
  const file = (c, root, home) => {
    // Named first: its own words may name it.
    const id = Number(q(`SELECT ${NEXT_ID} AS id`).get()?.id);
    for (const [i, uid] of c.uids.entries()) named(uid, id, c.chats[i]);
    const by = replacer(c, id);
    q(`INSERT INTO items (id, project_id, chain_id, turn_id, kind, text, text_norm, status, importance, created_at, updated_at, origin, superseded_by, invalid_reason, invalid_at, slot, slot_value, slot_multi)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, home, c.chat, turnOf(c.chat, c.turn), c.kind, c.text, normItem(c.text), c.stand.status, c.importance, c.created, c.updated, c.origin, by, back(c.stand.reason), c.stand.at, c.slot.slot, c.slot.value, c.slot.multi,
      );
    for (const e of c.events) if (!HERE_ONLY.includes(e.action)) came(id, e, c.chat);
    waits(id, "", { reason: c.stand.reason, is: back(c.stand.reason) });
    beside(id, c, root);
    q("UPDATE claim_sync SET stamps = ?, through = ?, by_uid = ?, arrived = ?, met = ?, used = ? WHERE item_id = ?").run(JSON.stringify(c.stamps), newest(id), by == null ? c.stand.by : null, now(), c.slot.slot ? 1 : null, c.used, id);
    fed(id, "created");
    if (!isRetired(c.stand.status)) engine(id, "mirror");
    return id;
  };

  /** Two memories here that are one: the one that stands, else the older, is both from now on. @param {number} a @param {number} b @param {string} me @param {string | null} root @returns {number} the one kept */
  const unite = (a, b, me, root) => {
    const [x, y] = [item(a), item(b)];
    const [keep, goes] = (isRetired(x.status) === isRetired(y.status) ? x.id < y.id : !isRetired(x.status)) ? [x, y] : [y, x];
    const c = claimOf(goes, me, root);
    join1(keep.id, c, me, root, goes.project_id ?? null);
    q("UPDATE items SET superseded_by = ? WHERE superseded_by = ? AND id <> ?").run(keep.id, goes.id, keep.id);
    const reason = `it says the same as i${keep.id}`;
    q("UPDATE items SET status = 'superseded', superseded_by = ?, invalid_at = ?, invalid_reason = ?, updated_at = ? WHERE id = ?").run(keep.id, now(), reason, now(), goes.id);
    event(goes.id, { at: now(), action: "status", by: "curator", reason }, { from: goes.status, to: "superseded", replacement: keep.id, quiet: true, synced: true });
    q("UPDATE claim_sync SET twin_of = ?, through = ? WHERE item_id = ?").run(keep.id, newest(goes.id), goes.id);
    if (!isRetired(goes.status)) engine(goes.id, "invalidate", { replacement: keep.id });
    fed(goes.id, "status", "curator");
    return keep.id;
  };

  /**
   * Memories retired for one another all the way round, each on a machine that did not know of the other's: none would
   * stand. The one retired last does, on every machine. @param {number} id @param {string} me
   */
  const unlock = (id, me) => {
    const ring = [];
    for (let at = /** @type {any} */ (item(id)); at && at.status === "superseded" && at.superseded_by != null; at = item(Number(at.superseded_by))) {
      if (ring.some((x) => x.id === at.id)) break;
      ring.push(at);
      if (ring.length > 50) return;
    }
    if (!ring.length || Number(ring[ring.length - 1].superseded_by) !== ring[0].id) return;
    const stamped = ring.map((it) => ({ it, s: settle(it, me) })).sort((a, b) => over(b.s.stand, a.s.stand));
    const { it, s } = stamped[0];
    const was = readJson(eventsOf(it.id).findLast((e) => e.action === "status")?.detail_json)?.from;
    const status = isRetired(was) || !ITEM_STATUSES.includes(was) ? "inferred" : was;
    const at = Math.max(now(), s.stand[2] + 1);
    q("UPDATE items SET status = ?, superseded_by = NULL, invalid_at = NULL, invalid_reason = NULL, updated_at = ? WHERE id = ?").run(status, at, it.id);
    event(it.id, { at, action: "status", by: "curator", reason: "two of your machines each put the other in its place: the last of them stands" }, { from: "superseded", to: status, quiet: true });
    settle(item(it.id), me);
    engine(it.id, "restore");
    fed(it.id, "status", "curator");
  };

  /** Memories deleted for good: their names stay, so no other machine's copy brings one back. @param {Iterable<string>} uids @param {number} at */
  const mark = (uids, at) => {
    for (const uid of uids) {
      if (isGone(uid)) continue;
      q("UPDATE claim_head SET rev = rev + 1").run();
      q("INSERT INTO claim_gone (uid, at, rev) SELECT ?, ?, rev FROM claim_head").run(uid, at);
    }
  };
  const head = () => ({
    epoch: String(q("SELECT name FROM claim_opens ORDER BY n DESC LIMIT 1").get()?.name ?? ""),
    rev: Number(q("SELECT rev FROM claim_head").get()?.rev) || 0,
  });
  /** Whether a cursor is one of this file's as it is: from an opening it had, and no further than that one went. @param {string} epoch @param {number} rev */
  const stands = (epoch, rev) => {
    const open = /** @type {any} */ (q("SELECT n FROM claim_opens WHERE name = ?").get(epoch));
    if (!open) return false;
    const next = q("SELECT rev FROM claim_opens WHERE n > ? ORDER BY n LIMIT 1").get(open.n);
    return rev <= Number(next ? next.rev : head().rev);
  };

  /** How far a machine was heard in a scope. @param {string} peer @param {string} scope @param {{ epoch: string, rev: number, project?: string | null }} o */
  const hearTo = (peer, scope, { epoch, rev, project = null }) =>
    void q("INSERT INTO claim_peers (peer, scope, project_id, epoch, rev, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (peer, scope) DO UPDATE SET project_id = excluded.project_id, epoch = excluded.epoch, rev = excluded.rev, at = excluded.at")
      .run(peer, scope, project, epoch, rev, now());

  return {
    head,
    canon,
    wrote,
    /** Where the changes of each scope stand: what holds everywhere, each project, and what is gone. */
    scopes: () => {
      /** @type {Map<string | null, number>} */
      const of = new Map();
      const add = (/** @type {any} */ r) => void of.set(r.project_id ?? null, Math.max(of.get(r.project_id ?? null) ?? 0, Number(r.rev)));
      for (const r of q("SELECT i.project_id, MAX(s.rev) AS rev FROM items i JOIN claim_sync s ON s.item_id = i.id WHERE i.kind <> 'permission' AND s.twin_of IS NULL GROUP BY i.project_id").all()) add(r);
      for (const r of q("SELECT project_id, MAX(rev) AS rev FROM claim_left GROUP BY project_id").all()) add(r);
      of.delete(NO_PROJECT_ID);
      const everywhere = of.get(null) ?? 0;
      of.delete(null);
      return { ...head(), everywhere, gone: Number(q("SELECT IFNULL(MAX(rev), 0) AS rev FROM claim_gone").get()?.rev) || 0, projects: new Map(/** @type {[string, number][]} */ ([...of])) };
    },
    /**
     * A scope's memories changed after `from`, in the order they changed; all of them where that cursor is none of this
     * file's. @param {{ project: string | null, epoch: string, from: number, me: string, root: string | null }} o @returns {Page}
     */
    page: ({ project, epoch, from, me, root }) => {
      const at = head();
      const since = stands(epoch, from) ? from : 0;
      const rows = q("SELECT i.id, s.rev FROM claim_sync s JOIN items i ON i.id = s.item_id WHERE s.rev > ? AND i.project_id IS ? AND i.kind <> 'permission' AND s.twin_of IS NULL ORDER BY s.rev LIMIT ?").all(since, project, PAGE.claims + 1);
      /** @type {Claim[]} */
      const claims = [];
      let bytes = 0, to = since;
      for (const r of rows.slice(0, PAGE.claims)) {
        const c = claimOf(item(Number(r.id)), me, root);
        bytes += Buffer.byteLength(JSON.stringify(c));
        // Two of one number go together: a cursor between them would pass the second by.
        if (claims.length && bytes > PAGE.bytes && Number(r.rev) !== to) break;
        claims.push(c);
        to = Number(r.rev);
      }
      const more = claims.length < rows.length;
      if (!more) to = at.rev;
      const left = project == null ? [] : q("SELECT item_id FROM claim_left WHERE project_id = ? AND rev > ? AND rev <= ? ORDER BY rev").all(project, since, to).flatMap((r) => {
        const it = item(Number(r.item_id)), uids = it ? uidsOf(it.id) : [];
        return uids.length ? [{ uids, stamp: settle(it, me).home }] : [];
      });
      return { epoch: at.epoch, from: since, to, more, claims, left };
    },
    /** The names of what was deleted for good after `from`. @param {{ epoch: string, from: number }} o */
    gone: ({ epoch, from }) => {
      const at = head();
      const rows = q("SELECT uid, at, rev FROM claim_gone WHERE rev > ? ORDER BY rev LIMIT ?").all(stands(epoch, from) ? from : 0, PAGE.gone + 1);
      const more = rows.length > PAGE.gone;
      const page = rows.slice(0, PAGE.gone);
      return { epoch: at.epoch, to: more ? Number(page[page.length - 1].rev) : at.rev, more, gone: page.map((r) => [String(r.uid), Number(r.at)]) };
    },

    /**
     * Another machine's page taken in: its memories, each into the one it is here or as a new one, in `project`. Where
     * this machine has the repository more than once (`clones`), a memory each of them has is taken into each, and stays
     * there. → `arrived`: those new here; `moved`: those that stood and stand no more, or do again; `changed`: how many it
     * changed anything of; null, and nothing taken, where the project was deleted here meanwhile.
     * @param {{ page: Page, project: string | null, clones?: (string | null)[], kin?: (a: string, b: string) => boolean, peer?: string, scope?: string, me: string, root: string | null }} o  `peer`: the machine whose page it is, and
     *   `scope`, what it calls the project; `kin`: whether two projects here are one repository
     */
    take: ({ page, project, clones: all = [project], kin = () => false, peer = "", scope, me, root }) => {
      const isHere = (/** @type {string | null} */ p) => p == null || !!q("SELECT 1 FROM projects WHERE id = ?").get(p);
      if (!isHere(project)) return null;
      const clones = all.filter(isHere);
      /** @type {number[]} */
      const arrived = [];
      /** @type {Map<number, boolean>} those here before that something was changed of, and whether each stood */
      const stood = new Map();
      /** @type {Set<number>} */
      const touched = new Set();
      const seen = (/** @type {number} */ id) => void (stood.has(id) || stood.set(id, !isRetired(item(id).status)));
      const homeOf = (/** @type {number} */ id) => /** @type {string | null} */ (item(id).project_id ?? null);
      /** Whether one is a clone's own copy of another that was moved out of its clone here, as late as `home` says: it was not moved. @param {number} n @param {number[]} others @param {Stamp} home */
      const copyOf = (n, others, home) => others.some((m) => {
        const at = homeOf(n);
        return m !== n && at != null && at !== homeOf(m) && over(settle(item(m), me).home, home) >= 0 && q("SELECT project_id FROM claim_left WHERE item_id = ?").all(m).some((r) => r.project_id !== at && kin(String(r.project_id), at));
      });
      /** One told as in a project it was moved out of here since: whoever still has it there hears so again, who may have it of a machine that slept. @param {number} id @param {Claim} c */
      const leftSince = (id, c) => {
        if (project == null || clones.includes(homeOf(id)) || over(settle(item(id), me).home, c.stamps.home) <= 0) return;
        q("UPDATE claim_head SET rev = rev + 1").run();
        q("INSERT INTO claim_left (item_id, project_id, rev) SELECT ?, ?, rev FROM claim_head WHERE true ON CONFLICT (item_id, project_id) DO UPDATE SET rev = excluded.rev").run(id, project);
      };
      const rootOf = (/** @type {string | null} */ p) => (p === project ? root : p == null ? null : (String(q("SELECT cwd FROM projects WHERE id = ?").get(p)?.cwd ?? "") || null));
      /** One that came taken into those it is here, which are one from now on. @param {number[]} known @param {Claim} c */
      const into = (known, c) => {
        let id = known[0];
        // One that is in the project here, whichever clone of it, is at home.
        const home = clones.includes(homeOf(id)) ? homeOf(id) : project, at = rootOf(home);
        for (const n of known) seen(n);
        for (const other of known.slice(1)) id = unite(id, other, me, at);
        if (join1(id, c, me, at, home)) touched.add(id);
        const it = item(id);
        for (const r of q("SELECT i.id FROM items i LEFT JOIN claim_sync s ON s.item_id = i.id WHERE i.project_id IS ? AND i.kind = ? AND i.text_norm = ? AND i.id <> ? AND s.twin_of IS NULL").all(it.project_id ?? null, it.kind, it.text_norm, it.id)) {
          seen(Number(r.id));
          touched.add((id = unite(id, Number(r.id), me, at)));
        }
        leftSince(id, c);
      };
      for (const whole of page.claims) {
        const its = [...new Set(whole.uids.map(itemOf).flatMap((n) => (n == null ? [] : [canon(n)])))];
        const copies = its.filter((n) => copyOf(n, its, whole.stamps.home));
        for (const n of copies) {
          seen(n);
          const c = namedOf(whole, (u) => itemOf(u) !== null && canon(/** @type {number} */ (itemOf(u))) === n);
          if (join1(n, { ...c, stamps: { ...c.stamps, home: settle(item(n), me).home } }, me, rootOf(homeOf(n)), homeOf(n))) touched.add(n);
        }
        const came = copies.length ? namedOf(whole, (u) => !copies.includes(canon(itemOf(u) ?? 0))) : whole;
        // It is known by the names it went by here before it was let go, too.
        const more = q("SELECT DISTINCT b.uid FROM claim_was a JOIN claim_was b ON b.item_id = a.item_id WHERE a.uid IN (SELECT value FROM json_each(?))").all(JSON.stringify(came.uids)).map((r) => String(r.uid)).filter((u) => !came.uids.includes(u));
        const c = more.length ? { ...came, uids: [...came.uids, ...more], chats: [...came.chats, ...more.map(() => null)] } : came;
        const { uids } = c;
        const norm = normItem(c.text);
        const alike = () => q("SELECT i.id FROM items i LEFT JOIN claim_sync s ON s.item_id = i.id WHERE i.project_id IS ? AND i.kind = ? AND i.text_norm = ? AND s.twin_of IS NULL ORDER BY i.status IN ('dismissed', 'superseded'), i.id").all(project, c.kind, norm).map((r) => Number(r.id));
        const known = [...new Set(uids.map(itemOf).filter((n) => n != null).map((n) => canon(/** @type {number} */ (n))))];
        // Deleted for good, by every name it goes by there: it brings nothing back.
        if (!known.length && uids.every(isGone)) continue;
        if (!known.length) known.push(...alike().slice(0, 1));
        const apart = [...new Set(known.map(homeOf))].filter((p) => clones.includes(p));
        if (!known.length) {
          const id = file(c, root, project);
          arrived.push(id);
          touched.add(id);
        } else if (apart.length < 2) into(known, c);
        else {
          const owner = uids.map((u) => ((n) => (n == null ? null : homeOf(canon(n))))(itemOf(u)));
          for (const [i, p] of apart.entries()) {
            const its = known.filter((n) => homeOf(n) === p || (i === 0 && !clones.includes(homeOf(n))));
            into(its, namedOf(c, (_, k) => owner[k] === p || (i === 0 && !apart.includes(owner[k]))));
          }
        }
        for (const id of new Set(uids.map((u) => canon(/** @type {number} */ (itemOf(u))))))
          for (const u of uidsOf(id)) for (const other of resolved(u, id)) touched.add(other);
      }
      for (const { uids, stamp } of page.left)
        for (const [id, its] of [...new Set(uids.map(itemOf).flatMap((n) => (n == null ? [] : [canon(n)])))].map((n, _, all) => /** @type {const} */ ([n, all])))
          if (clones.includes(homeOf(id)) && !copyOf(id, its, stamp)) q("INSERT INTO claim_leaves (peer, item_id, project_id, stamp) VALUES (?, ?, ?, ?) ON CONFLICT (peer, item_id, project_id) DO UPDATE SET stamp = excluded.stamp").run(peer, id, homeOf(id), JSON.stringify(stamp));
      for (const id of touched) {
        rechat(id);
        unlock(id, me);
      }
      const moved = [...stood].filter(([id, was]) => !arrived.includes(id) && was === isRetired(item(id).status) && synced(id).twin_of == null).map(([id]) => id);
      if (scope != null) hearTo(peer, scope, { epoch: page.epoch, rev: page.to, project });
      return { arrived, moved, changed: touched.size };
    },
    /**
     * What another machine moved out of a project, to one this machine has not: which of them to let go here. One that
     * was moved here since, or that this machine moved itself, stays; one this machine has a word to say of waits till
     * that machine has heard it. @param {string} peer @param {Map<string, { epoch: string, rev: number } | null>} took  how far it took each project of here in @param {string} me @returns {number[]}
     */
    leaves: (peer, took, me) => {
      const { epoch } = head();
      return q("SELECT item_id, project_id, stamp FROM claim_leaves WHERE peer = ?").all(peer).flatMap((r) => {
        const it = item(Number(r.item_id));
        if (it?.project_id === r.project_id && over(readJson(r.stamp), settle(it, me).home) > 0) return ((at) => at?.epoch === epoch && at.rev >= Number(synced(it.id).rev) ? [Number(it.id)] : [])(took.get(String(r.project_id)));
        q("DELETE FROM claim_leaves WHERE peer = ? AND item_id = ? AND project_id = ?").run(peer, r.item_id, r.project_id);
        return [];
      });
    },
    /** The projects here a machine moved memories out of, that wait for it (`leaves`). @param {string} peer @returns {string[]} */
    leavesIn: (peer) => q("SELECT DISTINCT project_id FROM claim_leaves WHERE peer = ?").all(peer).map((r) => String(r.project_id)),
    /** The memories here that turned out to be these, and go with them. @param {number[]} ids @returns {number[]} */
    twinsOf: (ids) => ids.flatMap((id) => q("SELECT item_id FROM claim_sync WHERE twin_of = ?").all(id).map((r) => Number(r.item_id))),
    /**
     * A chat deleted for good: what it taught goes by its name for good. → the memories that go with it, those that no
     * other chat taught, on whichever machine. @param {string} chat @returns {number[]}
     */
    chatGone: (chat) => {
      for (const r of q("SELECT id FROM items i WHERE chain_id = ? AND NOT EXISTS (SELECT 1 FROM claim_uids u WHERE u.item_id = i.id)").all(chat)) if (synced(Number(r.id))?.twin_of == null) namesOf(Number(r.id));
      for (const r of q(`SELECT DISTINCT item_id FROM item_events WHERE ${AGAIN} AND json_extract(detail_json, '$.chain') = ?`).all(chat)) taught(Number(r.item_id));
      const its = q("SELECT uid, item_id FROM claim_uids WHERE chat = ?").all(chat);
      mark(its.map((r) => String(r.uid)), now());
      const ids = new Set([...its.map((r) => r.item_id), ...q("SELECT id FROM items WHERE chain_id = ?").all(chat).map((r) => r.id)].map(Number));
      return dead(ids);
    },
    /**
     * These memories are about to go, for good or from here alone, where another machine's may come again. → what is to be
     * called once they are: the words of others that name one wait for it from then on, as for one that has not come. @param {number[]} ids
     */
    leaving: (ids) => {
      const its = new Set(ids);
      for (const id of its) for (const uid of uidsOf(canon(id))) q("INSERT OR IGNORE INTO claim_was (item_id, uid) VALUES (?, ?)").run(id, uid);
      // One that turned out to be another, which stays: what named it names that one.
      const stay = new Map([...its].map((id) => /** @type {const} */ ([id, canon(id)])).filter(([, at]) => !its.has(at)));
      for (const [id, at] of stay) q("UPDATE items SET superseded_by = ? WHERE superseded_by = ? AND id <> ?").run(at, id, at);
      const said = (/** @type {unknown} */ text) => (typeof text === "string" ? text.replace(ID_SAID, (w, d) => (stay.has(Number(d)) ? `i${stay.get(Number(d))}` : w)) : null);
      const detailed = (/** @type {unknown} */ json) => {
        const d = readJson(json);
        if (!d) return null;
        for (const k of OTHER) if (stay.has(Number(d[k]))) d[k] = stay.get(Number(d[k]));
        if (Array.isArray(d.corrections)) d.corrections = d.corrections.map(said);
        return JSON.stringify(d);
      };
      return () => {
        const names = (/** @type {any} */ e) => Array.from(String(e.reason ?? "").matchAll(ID_SAID), (m) => Number(m[1])).some((n) => its.has(n)) || ((d) => OTHER.some((k) => its.has(Number(d?.[k]))) || String(d?.corrections ?? "").split(",").some((c) => its.has(Number(c.slice(1)))))(readJson(e.detail_json));
        for (const e of q(`SELECT * FROM item_events WHERE reason GLOB '*i[0-9]*' OR detail_json GLOB '*"${OTHER.join("\"*' OR detail_json GLOB '*\"")}"*' OR detail_json GLOB '*"corrections"*'`).all()) {
          const it = names(e) ? item(Number(e.item_id)) : null;
          if (!it) continue;
          waits(it.id, key(e), { ...saidOf(it).words(e), action: e.action, chat: it.chain_id ?? null });
          if (stay.size) q("UPDATE item_events SET reason = ?, detail_json = ? WHERE id = ?").run(said(e.reason), detailed(e.detail_json), e.id);
        }
        for (const r of q("SELECT id, invalid_reason AS reason FROM items WHERE invalid_reason GLOB '*i[0-9]*'").all()) if (names(r)) {
          const reason = said(r.reason);
          waits(Number(r.id), "", { reason: saidOf(item(Number(r.id))).why(), is: reason });
          if (reason !== r.reason) q("UPDATE items SET invalid_reason = ? WHERE id = ?").run(reason, r.id);
        }
      };
    },
    /** The names another machine knows as gone, taken over. → the memories here that have no other. @param {[string, number][]} gone @returns {number[]} */
    hearGone: (gone) => {
      const ids = new Set();
      // One told to no machine yet, as in a backup from before it was, is given its names first: it may be among these.
      if (gone.length) for (const r of q("SELECT id FROM items WHERE NOT EXISTS (SELECT 1 FROM claim_uids WHERE item_id = items.id)").all()) taught(Number(r.id));
      for (const [uid, at] of gone) {
        if (typeof uid !== "string" || !UID.test(uid)) continue;
        const id = itemOf(uid);
        mark([uid], Number(at) || now());
        if (id != null) ids.add(id);
      }
      return dead(ids);
    },

    /** How far a machine was heard in a scope, and the project here it was taken into. @param {string} peer @param {string} scope */
    heard: (peer, scope) => {
      const r = /** @type {any} */ (q("SELECT epoch, rev, project_id, at FROM claim_peers WHERE peer = ? AND scope = ?").get(peer, scope));
      return r ? { epoch: String(r.epoch), rev: Number(r.rev), project: r.project_id == null ? null : String(r.project_id), at: Number(r.at) } : null;
    },
    hearTo,
    /** The projects here some machine's are taken into: of two clones of a repository, always the same one. @returns {Set<string>} */
    bound: () => new Set(q("SELECT DISTINCT project_id FROM claim_peers WHERE project_id IS NOT NULL").all().map((r) => String(r.project_id))),
    /** The machines heard so far. @returns {string[]} */
    peers: () => q("SELECT DISTINCT peer FROM claim_peers").all().map((r) => String(r.peer)),
    /** Those whose memories of a project here were taken into it. @param {string} project @returns {string[]} */
    peersOf: (project) => q("SELECT DISTINCT peer FROM claim_peers WHERE project_id = ?").all(project).map((r) => String(r.peer)),
    /** A project is let go here, or a machine is the person's no more: heard from the start, should it come again, by the names it had. @param {{ project?: string, peer?: string }} o */
    unhear: ({ project, peer }) => {
      // Asked for again as soon as it is here again, though nothing changed there since.
      if (project != null) q("DELETE FROM claim_peers WHERE scope = '#' AND peer IN (SELECT peer FROM claim_peers WHERE project_id = ?)").run(project);
      if (project != null) for (const table of ["claim_peers", "claim_left", "claim_leaves"]) q(`DELETE FROM ${table} WHERE project_id = ?`).run(project);
      if (project != null) q("DELETE FROM claim_passes WHERE scope = ?").run(project);
      if (peer != null) for (const table of ["claim_peers", "claim_leaves"]) q(`DELETE FROM ${table} WHERE peer = ?`).run(peer);
    },
    /** The projects here, when each was last worked in, and its folder. @returns {{ id: string, cwd: string, last: number }[]} */
    projects: () => q("SELECT id, cwd, last_seen FROM projects ORDER BY id").all().filter((r) => r.id !== NO_PROJECT_ID).map((r) => ({ id: String(r.id), cwd: String(r.cwd ?? ""), last: Number(r.last_seen) || 0 })),
    /** What a project is called on every machine a chat of it moved between. @param {string} project @returns {string[]} */
    projectNames: (project) => q("SELECT name FROM project_names WHERE project_id = ? ORDER BY name").all(project).map((r) => String(r.name)),
    /** What goes with these chats, about to move, by the names it is known by on every machine (chat-pack.js): their projects and the memories, each given one where it has none. @param {readonly string[]} chats */
    nameWith: (chats) => {
      for (const id of chats) {
        q("INSERT INTO project_names (project_id, name) SELECT c.project_id, lower(hex(randomblob(12))) FROM chains c WHERE c.id = ? AND c.project_id <> ? AND NOT EXISTS (SELECT 1 FROM project_names n WHERE n.project_id = c.project_id)").run(id, NO_PROJECT_ID);
        for (const r of q("SELECT i.id FROM items i JOIN claim_sync s ON s.item_id = i.id WHERE (i.project_id IS NULL OR i.project_id = (SELECT project_id FROM chains WHERE id = ?)) AND s.twin_of IS NULL").all(id)) taught(Number(r.id));
      }
    },
    /** Those whose slot came from another machine and was not settled here since (curator.js `#key`). @param {string | null} project @returns {Set<number>} */
    met: (project) => new Set(q("SELECT s.item_id AS id FROM claim_sync s JOIN items i ON i.id = s.item_id WHERE s.met = 1 AND i.project_id IS ?").all(project).map((r) => Number(r.id))),
    /** @param {number} id */
    metSettled: (id) => void q("UPDATE claim_sync SET met = NULL WHERE item_id = ?").run(id),
    /** Which of these memories a chat of any machine has used. @param {number[]} ids @returns {Set<number>} */
    used: (ids) => new Set(ids.filter((id) => Number(synced(id)?.used) > 0)),
    /** When any machine last tidied it: a pass with no model, or one that failed, left the work to the next. @param {string | null} project */
    tidied: (project) => Math.max(Number(q("SELECT MAX(started_at) AS at FROM curator_runs WHERE project_id IS ? AND model IS NOT NULL AND ended_at IS NOT NULL AND error IS NULL").get(project)?.at) || 0, Number(q("SELECT at FROM claim_passes WHERE scope = ?").get(project ?? "*")?.at) || 0),
    /** When another machine last tidied a project here, or what holds everywhere (null); 0 for never. @param {string | null} project */
    tidiedElsewhere: (project) => Number(q("SELECT at FROM claim_passes WHERE scope = ?").get(project ?? "*")?.at) || 0,
    /** Another machine's word of it, but by a clock that is ahead: its passes would keep every other's away till then. @param {string | null} project @param {number} at */
    hearTidied: (project, at) => void (at <= now() + HOUR && q("INSERT INTO claim_passes (scope, at) VALUES (?, ?) ON CONFLICT (scope) DO UPDATE SET at = MAX(at, excluded.at)").run(project ?? "*", at)),
  };
}
