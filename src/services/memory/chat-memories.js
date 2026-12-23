// @ts-check
// The memories that go with a chat to another machine (chat-pack.js): its project's, retired ones too, and of those that
// hold in every project the ones it was shown, wrote or named. An always-allow offer never goes, nor another project's
// memory: a chat that read one is told there that it stayed. Each goes with what is known of it — its history, the
// files it is about, the calls it is said at.
//
// There a memory keeps its number where that is free, and takes a new one where it is not. One that says what a memory
// there says already is that one: where its history goes on from what stands there it is taken as it came, else the
// person's own word wins, then the later change. What each number the chat has read names from then on is kept for it
// (chat-refs.js).
import { NO_PROJECT_ID } from "../../core/project-id.js";
import { ITEM_ORIGINS, ITEM_STATUSES, isRetired, normItem } from "./archive.js";
import { APART, ID_SAID } from "./chat-refs.js";
import { speaksForUser, userBacked } from "./port.js";

/** @typedef {import("node:sqlite").DatabaseSync} Db */

const ITEM = ["kind", "text", "status", "importance", "created_at", "updated_at", "origin", "invalid_reason", "invalid_at", "slot", "slot_value", "slot_multi"];
const EVENT = ["at", "action", "by", "reason", "undone_at"];
const ANCHOR = ["path", "name", "kind", "hash", "size", "mtime", "head", "symbols_json", "state", "at", "checked_at"];
const TRIGGER = ["tool", "shape", "args", "unless", "source", "at"];
/** Where an event names another memory by its number. */
const OTHER = ["other", "replacement", "correction"];
/** The events that say what a memory is: the rest say what it went through. */
const CHANGES = new Set(["created", "status", "heard", "slot", "kind", "moved"]);
/** The events whose turn is a turn's number in its chat, not its row. */
const NTH = new Set(["created", "heard", "grounded"]);

/** @param {any} r @param {readonly string[]} names */
const only = (r, names) => Object.fromEntries(names.map((n) => [n, r[n] ?? null]));
/** @param {unknown} text */
const read = (text) => {
  try {
    return text == null ? null : JSON.parse(String(text));
  } catch {
    return null;
  }
};

/**
 * A chat's memories in a package's form: `memory` rows by their number, then a `ref` for each number the chat has read
 * and what it names, none for one that does not go or is gone. `stay`: how many of those it was shown do not go.
 * @param {Db} db
 * @param {{ id: string, project: string | null, shown: Iterable<number>, shows?: Iterable<number>, names?: Iterable<number>, turn: (id: number) => number | null }} o
 *   `shown`: the memories it was shown, by their number here; `shows`: those its messages show, by the number it knows
 *   each by; `names`: every number they may name one by; `turn`: a turn of the chat's by its place
 * @returns {{ rows: [string, any][], stay: number }}
 */
export function memoryRows(db, { id, project, shown, shows = [], names = [], turn }) {
  /** What each number the chat has read names here. @type {Map<number, number | null>} */
  const refs = new Map();
  for (const r of db.prepare("SELECT n, item_id FROM chat_refs WHERE chain_id = ?").all(id)) refs.set(Number(r.n), r.item_id == null ? null : Number(r.item_id));
  const known = new Set(refs.values());
  for (const item of shown) if (!known.has(item) && !refs.has(item)) refs.set(item, item);
  const seen = new Set([...refs.values(), ...shown, ...Array.from(shows, (n) => (refs.has(n) ? refs.get(n) : n))]);
  // A number no memory here has had is only a word.
  const most = Number(db.prepare("SELECT MAX(MAX(id), (SELECT IFNULL(MAX(item_id), 0) FROM claim_feed)) AS id FROM items").get()?.id) || 0;
  for (const n of [...shows, ...names]) if (n <= most && !refs.has(n)) refs.set(n, n);

  const one = db.prepare("SELECT id, project_id, kind FROM items WHERE id = ?");
  const there = [...seen].map((item) => /** @type {any} */ (item == null ? null : one.get(item))).filter(Boolean);
  const everywhere = there.filter((it) => it.project_id == null && it.kind !== "permission").map((it) => Number(it.id));
  // Chats in no folder share no project: of theirs, this one's own and those it was shown.
  const own = !project || project === NO_PROJECT_ID
    ? [...there.filter((it) => it.project_id === NO_PROJECT_ID && it.kind !== "permission"), ...db.prepare("SELECT id FROM items WHERE project_id = ? AND chain_id = ? AND kind <> 'permission'").all(NO_PROJECT_ID, id)].map((r) => Number(r.id))
    : db.prepare("SELECT id FROM items WHERE project_id = ? AND kind <> 'permission'").all(project).map((r) => Number(r.id));
  const wrote = db.prepare("SELECT id FROM items WHERE project_id IS NULL AND chain_id = ? AND kind <> 'permission'").all(id).map((r) => Number(r.id));
  const goes = new Set([...own, ...wrote, ...everywhere].sort((a, b) => a - b));

  const row = db.prepare("SELECT * FROM items WHERE id = ?");
  const events = db.prepare("SELECT * FROM item_events WHERE item_id = ? ORDER BY id");
  const anchors = db.prepare("SELECT * FROM item_anchors WHERE item_id = ? ORDER BY path");
  const triggers = db.prepare("SELECT * FROM item_triggers WHERE item_id = ? ORDER BY tool, shape, args");
  /** @type {[string, any][]} */
  const rows = [];
  for (const n of goes) {
    const it = /** @type {any} */ (row.get(n));
    rows.push(["memory", {
      n, everywhere: it.project_id == null, chat: it.chain_id, turn: it.chain_id === id && it.turn_id != null ? turn(Number(it.turn_id)) : null, ...only(it, ITEM),
      by: it.superseded_by != null && goes.has(Number(it.superseded_by)) ? Number(it.superseded_by) : null,
      events: events.all(n).flatMap((e) => {
        const detail = read(e.detail_json);
        // A turn is told by its place, which only this chat's own have there.
        if (detail?.turn != null && !NTH.has(String(e.action))) detail.turn = (detail.chain ?? it.chain_id) === id ? turn(Number(detail.turn)) : null;
        for (const k of OTHER) if (detail?.[k] != null && !goes.has(Number(detail[k]))) return k === "other" ? [] : [{ ...only(e, EVENT), detail: { ...detail, [k]: null } }];
        return [{ ...only(e, EVENT), detail }];
      }),
      anchors: anchors.all(n).map((a) => only(a, ANCHOR)),
      triggers: triggers.all(n).map((t) => only(t, TRIGGER)),
    }]);
  }
  // One that names nothing is kept as one that does: there it would be read as the memory that has it.
  for (const [n, item] of [...refs].sort((a, b) => a[0] - b[0])) rows.push(["ref", { n, item: item != null && goes.has(item) ? item : null }]);
  return { rows, stay: there.filter((it) => !goes.has(Number(it.id))).length };
}

/** Whether a package's memories are ones an archive holds: an always-allow is given on the machine it holds on. @param {any[]} rows */
export function memoriesWhole(rows) {
  const numbers = new Set();
  return rows.every(([kind, r]) => {
    if (kind === "ref") return Number.isSafeInteger(r.n) && r.n > 0;
    if (kind !== "memory") return true;
    if (!(Number.isSafeInteger(r.n) && r.n > 0 && r.n < APART) || numbers.has(r.n)) return false;
    numbers.add(r.n);
    return typeof r.text === "string" && !!r.text && typeof r.kind === "string" && !!r.kind && r.kind !== "permission" &&
      ITEM_STATUSES.includes(r.status) && (r.origin == null || ITEM_ORIGINS.includes(r.origin)) && [r.events, r.anchors, r.triggers].every(Array.isArray);
  });
}

/**
 * The same written into an archive, within the caller's transaction. → `at`: a memory's number there, by the one it came
 * with, null for one that has not come; `moved`: those that were there and stand otherwise now, by their number there.
 * @param {Db} db @param {any[]} rows  a package's
 * @param {{ id: string, project: string, turn: (place: any) => number | null, paths: (path: string, other: null) => string | null, now: number, whole?: boolean }} o
 *   `whole`: the archive is the chat's own (a staged one), which keeps every number as it came and what each names
 * @returns {{ at: (n: number) => number | null, moved: number[] }}
 */
export function writeMemories(db, rows, { id, project, turn, paths, now, whole = false }) {
  const came = rows.flatMap(([kind, r]) => (kind === "memory" ? [r] : []));
  const twin = db.prepare("SELECT id FROM items WHERE project_id IS ? AND kind = ? AND text_norm = ? ORDER BY status IN ('dismissed', 'superseded'), id LIMIT 1");
  const taken = db.prepare("SELECT 1 FROM items WHERE id = ?");
  let next = came.reduce((most, m) => Math.max(most, m.n), Number(db.prepare("SELECT MAX(id) AS id FROM items").get()?.id) || 0);
  /** @type {Map<number, number>} */
  const numbers = new Map();
  /** Those there already, each by its number there. @type {Map<any, number>} */
  const joined = new Map();
  for (const m of came) {
    const was = whole ? null : twin.get(m.everywhere ? null : project, m.kind, normItem(m.text));
    if (was) joined.set(m, Number(was.id));
    numbers.set(m.n, was ? Number(was.id) : !taken.get(m.n) ? m.n : ++next);
  }
  const to = (/** @type {any} */ n) => (n == null ? null : (numbers.get(Number(n)) ?? null));
  /** Words of a memory's history, the memories in them by their number there. @param {string | null} text */
  const told = (text) => (whole || text == null ? text : text.replace(ID_SAID, (w, d) => (numbers.has(Number(d)) ? `i${to(d)}` : w)));
  const insert = (/** @type {string} */ table, /** @type {readonly string[]} */ names, or = "") =>
    db.prepare(`INSERT ${or} INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`);
  const item = insert("items", ["id", "project_id", "chain_id", "turn_id", "superseded_by", "text_norm", ...ITEM]);
  const event = insert("item_events", ["item_id", ...EVENT, "detail_json"]);
  const anchor = insert("item_anchors", ["item_id", ...ANCHOR], "OR IGNORE");
  const trigger = insert("item_triggers", ["item_id", ...TRIGGER], "OR IGNORE");
  const values = (/** @type {any} */ m) => ITEM.map((k) => (k === "invalid_reason" ? told(m[k]) : m[k]));
  /** What is known of a memory, added to it. @param {number} n @param {any} m @param {any[]} events */
  const known = (n, m, events) => {
    for (const e of events) {
      const detail = e.detail && { ...e.detail, ...(e.detail.turn != null && !NTH.has(e.action) && { turn: turn(e.detail.turn) }), ...Object.fromEntries(OTHER.filter((k) => e.detail[k] != null).map((k) => [k, to(e.detail[k])])) };
      event.run(n, ...EVENT.map((k) => (k === "reason" ? told(e[k]) : e[k])), detail ? JSON.stringify(detail) : null);
    }
    for (const a of m.anchors) {
      const path = paths(a.path, null); // one of a file that has not come would hold it back as gone
      if (path != null) anchor.run(n, ...ANCHOR.map((k) => (k === "path" ? path : a[k])));
    }
    for (const t of m.triggers) trigger.run(n, ...TRIGGER.map((k) => t[k]));
  };
  // The engine's copies are made, retired or brought back there, by its own outbox; its other chats and its pages hear of
  // each by the claims feed.
  const queue = db.prepare("INSERT INTO engine_outbox (item_id, op, args_json, next_at, created_at) VALUES (?, ?, ?, ?, ?)");
  const engine = (/** @type {number} */ n, /** @type {string} */ op, args = {}) => queue.run(n, op, JSON.stringify(args), now, now);
  const fed = db.prepare("INSERT INTO claim_feed (at, item_id, action, project_id, chain_id, by) SELECT ?, id, ?, project_id, chain_id, ? FROM items WHERE id = ?");
  for (const m of came) {
    if (joined.has(m)) continue;
    const n = /** @type {number} */ (to(m.n));
    item.run(n, m.everywhere ? null : project, m.chat, turn(m.turn), to(m.by), normItem(m.text), ...values(m));
    known(n, m, m.events);
    if (whole) continue;
    fed.run(now, "created", null, n);
    if (!isRetired(m.status)) engine(n, "mirror");
  }

  const row = db.prepare("SELECT * FROM items WHERE id = ?");
  const history = db.prepare("SELECT * FROM item_events WHERE item_id = ? ORDER BY id");
  const change = db.prepare(`UPDATE items SET superseded_by = ?, ${ITEM.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`);
  const undone = db.prepare("UPDATE item_events SET undone_at = ? WHERE id = ?");
  const key = (/** @type {any} */ e) => `${e.at} ${e.action} ${e.by ?? ""}`;
  /** Whether how a memory stands is the person's own doing. @param {any} it @param {any[]} events */
  const persons = (it, events) => ((last) => (last ? speaksForUser(last.by) : userBacked(it)))(events.findLast((e) => e.action === "status"));
  /** Whether what replaces a memory leads back to it, and would leave none standing. @param {number | null} by @param {number} n */
  const leadsBack = (by, n) => {
    for (const seen = new Set(); by != null && !seen.has(by); by = /** @type {any} */ (row.get(by))?.superseded_by ?? null) {
      if (by === n) return true;
      seen.add(by);
    }
    return false;
  };
  /** @type {number[]} */
  const moved = [];
  for (const [m, n] of joined) {
    const was = /** @type {any} */ (row.get(n)), had = history.all(n);
    const [mine, theirs] = [new Map(m.events.map((/** @type {any} */ e) => [key(e), e])), new Set(had.map(key))];
    const fresh = m.events.filter((/** @type {any} */ e) => !theirs.has(key(e)));
    const [here, there] = [had, m.events].map((l) => l.filter((/** @type {any} */ e) => CHANGES.has(String(e.action))));
    const onward = here.every((e) => mine.has(key(e)));
    const newer = there.some((/** @type {any} */ e) => !theirs.has(key(e)));
    const [ours, its] = [persons(was, had), persons(m, m.events)];
    const takes = newer && (onward || (its === ours ? m.updated_at > was.updated_at : its)) && !leadsBack(to(m.by), n);
    if (onward) for (const e of had) if (e.undone_at == null && mine.get(key(e))?.undone_at) undone.run(mine.get(key(e)).undone_at, e.id);
    known(n, m, takes ? fresh : fresh.filter((/** @type {any} */ e) => !CHANGES.has(e.action)));
    if (takes) change.run(to(m.by), ...values(m), n);
    if (!takes || m.status === was.status) {
      if (fresh.length) fed.run(now, "evidence", null, n);
      continue;
    }
    fed.run(now, "status", fresh.findLast((/** @type {any} */ e) => e.action === "status")?.by ?? null, n);
    if (isRetired(m.status) === isRetired(was.status)) continue;
    engine(n, isRetired(m.status) ? "invalidate" : "restore", isRetired(m.status) && to(m.by) != null ? { replacement: to(m.by) } : {});
    moved.push(n);
  }
  const ref = insert("chat_refs", ["chain_id", "n", "item_id"], "OR REPLACE");
  for (const [kind, r] of rows) if (kind === "ref" && (whole || to(r.item) !== r.n)) ref.run(id, r.n, to(r.item));
  return { at: whole ? (n) => n : to, moved };
}
