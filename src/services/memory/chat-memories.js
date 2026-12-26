// @ts-check
// The memories that go with a chat to another machine (chat-pack.js): its project's, retired ones too, and of those that
// hold in every project the ones it was shown, wrote or named. An always-allow offer never goes, nor another project's
// memory: a chat that read one is told there that it stayed. Each goes with what is known of it — its history, the
// files it is about, the calls it is said at.
//
// There a memory keeps its number where no memory there ever had it, and takes a new one where one did. One that says what a memory
// there says already is that one: where its history goes on from what stands there it is taken as it came, else the
// person's own word wins, then the later change. What each number the chat has read names from then on is kept for it
// (chat-refs.js).
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { NO_PROJECT_ID } from "../../core/project-id.js";
import { ITEM_ORIGINS, ITEM_STATUSES, isRetired, normItem } from "./archive.js";
import { APART, ID_SAID } from "./chat-refs.js";
import { speaksForUser, userBacked } from "./port.js";

/** @typedef {import("node:sqlite").DatabaseSync} Db */

const ITEM = ["kind", "text", "status", "importance", "created_at", "updated_at", "origin", "invalid_reason", "invalid_at", "slot", "slot_value", "slot_multi"];
const EVENT = ["at", "action", "by", "reason", "undone_at"];
export const ANCHOR = ["path", "name", "kind", "hash", "size", "mtime", "head", "symbols_json", "state", "at", "checked_at"];
export const TRIGGER = ["tool", "shape", "args", "unless", "source", "at"];
/** Where an event names another memory by its number. */
export const OTHER = ["other", "replacement", "correction"];
/** The events that say what a memory is: the rest say what it went through. */
const CHANGES = new Set(["created", "status", "heard", "slot", "kind", "moved"]);
/** The events whose turn is a turn's number in its chat, not its row. */
export const NTH = new Set(["created", "heard", "grounded"]);

/** @param {any} r @param {readonly string[]} names */
export const only = (r, names) => Object.fromEntries(names.map((n) => [n, r[n] ?? null]));
/** @param {unknown} text */
export const readJson = (text) => {
  try {
    return text == null ? null : JSON.parse(String(text));
  } catch {
    return null;
  }
};

/**
 * The memories of the chats of a package in its form: `memory` rows by their number, and for each chat a `ref` for each
 * number it has read and what it names, none for one that does not go or is gone. `stay`: how many of those the chats
 * were shown do not go.
 * @param {Db} db @param {{ id: string, project: string, shown: Iterable<number>, shows?: Iterable<number>, names?: Iterable<number> }[]} chats
 *   `shown`: the memories it was shown, by their number here; `shows`: those its messages show, by the number it knows
 *   each by; `names`: every number they may name one by
 * @param {{ projects: string[], turn: (chain: any, id: number) => number | null }} o  `projects`: the chats', in the order
 *   a memory names its own by; `turn`: a turn of one of the chats by its place
 * @returns {{ memories: [string, any][], refs: [string, any][][], stay: number }}
 */
export function memoryRows(db, chats, { projects, turn }) {
  const refsOf = db.prepare("SELECT n, item_id FROM chat_refs WHERE chain_id = ?");
  // A number no memory here has had is only a word.
  const most = Number(db.prepare("SELECT MAX(MAX(id), (SELECT IFNULL(MAX(item_id), 0) FROM claim_feed)) AS id FROM items").get()?.id) || 0;
  /** @type {Set<any>} */
  const seen = new Set();
  /** What each number a chat has read names here, for each. */
  const read = chats.map(({ id, shown, shows = [], names = [] }) => {
    /** @type {Map<number, number | null>} */
    const refs = new Map();
    for (const r of refsOf.all(id)) refs.set(Number(r.n), r.item_id == null ? null : Number(r.item_id));
    const known = new Set(refs.values());
    for (const item of shown) if (!known.has(item) && !refs.has(item)) refs.set(item, item);
    for (const item of [...refs.values(), ...shown, ...Array.from(shows, (n) => (refs.has(n) ? refs.get(n) : n))]) seen.add(item);
    for (const n of [...shows, ...names]) if (n <= most && !refs.has(n)) refs.set(n, n);
    return refs;
  });

  const one = db.prepare("SELECT id, project_id, kind FROM items WHERE id = ?");
  const there = [...seen].map((item) => /** @type {any} */ (item == null ? null : one.get(item))).filter(Boolean);
  // Chats in no folder share no project: of theirs, the package's own and those they were shown.
  const apart = projects.includes(NO_PROJECT_ID);
  const taken = there.filter((it) => it.kind !== "permission" && (it.project_id == null || (apart && it.project_id === NO_PROJECT_ID))).map((it) => Number(it.id));
  const ofProject = db.prepare("SELECT id FROM items WHERE project_id = ? AND kind <> 'permission'");
  const wrote = db.prepare("SELECT id FROM items WHERE chain_id = ? AND (project_id IS NULL OR project_id = ?) AND kind <> 'permission'");
  const all = [...projects.flatMap((p) => (p === NO_PROJECT_ID ? [] : ofProject.all(p))), ...chats.flatMap((c) => wrote.all(c.id, apart ? NO_PROJECT_ID : null))].map((r) => Number(r.id));
  const goes = new Set([...taken, ...all].sort((x, y) => x - y));

  const row = db.prepare("SELECT * FROM items WHERE id = ?");
  const uids = db.prepare("SELECT uid, chat FROM claim_uids WHERE item_id = ? ORDER BY uid");
  const events = db.prepare("SELECT * FROM item_events WHERE item_id = ? ORDER BY id");
  const anchors = db.prepare("SELECT * FROM item_anchors WHERE item_id = ? ORDER BY path");
  const triggers = db.prepare("SELECT * FROM item_triggers WHERE item_id = ? ORDER BY tool, shape, args");
  /** @type {[string, any][]} */
  const memories = [];
  for (const n of goes) {
    const it = /** @type {any} */ (row.get(n));
    const named = uids.all(n);
    memories.push(["memory", {
      ...(named.length && { uids: named.map((r) => String(r.uid)), chats: named.map((r) => r.chat) }),
      n, of: it.project_id == null ? null : projects.indexOf(it.project_id), chat: it.chain_id, turn: it.turn_id != null ? turn(it.chain_id, Number(it.turn_id)) : null, ...only(it, ITEM),
      by: it.superseded_by != null && goes.has(Number(it.superseded_by)) ? Number(it.superseded_by) : null,
      events: events.all(n).flatMap((e) => {
        const detail = readJson(e.detail_json);
        // A turn is told by its place, which only the package's chats' own have there.
        if (detail?.turn != null && !NTH.has(String(e.action))) detail.turn = turn(detail.chain ?? it.chain_id, Number(detail.turn));
        for (const k of OTHER) if (detail?.[k] != null && !goes.has(Number(detail[k]))) return k === "other" ? [] : [{ ...only(e, EVENT), detail: { ...detail, [k]: null } }];
        return [{ ...only(e, EVENT), detail }];
      }),
      anchors: anchors.all(n).map((a) => only(a, ANCHOR)),
      triggers: triggers.all(n).map((t) => only(t, TRIGGER)),
    }]);
  }
  return {
    memories,
    // One that names nothing is kept as one that does: there it would be read as the memory that has it.
    refs: read.map((refs) => [...refs].sort((x, y) => x[0] - y[0]).map(([n, item]) => ["ref", { n, item: item != null && goes.has(item) ? item : null }])),
    stay: there.filter((it) => !goes.has(Number(it.id))).length,
  };
}

/** Whether a package's memories are ones an archive holds: an always-allow is given on the machine it holds on. @param {any[]} rows @param {number} projects  how many it has */
export function memoriesWhole(rows, projects) {
  const numbers = new Set();
  return rows.every(([kind, r]) => {
    if (kind === "ref") return Number.isSafeInteger(r.n) && r.n > 0;
    if (kind !== "memory") return true;
    if (!(Number.isSafeInteger(r.n) && r.n > 0 && r.n < APART) || numbers.has(r.n) || !(r.of === null || (Number.isSafeInteger(r.of) && r.of >= 0 && r.of < projects))) return false;
    numbers.add(r.n);
    return typeof r.text === "string" && !!r.text && typeof r.kind === "string" && !!r.kind && r.kind !== "permission" &&
      (r.uids === undefined || (Array.isArray(r.uids) && r.uids.every((/** @type {any} */ u) => typeof u === "string" && !!u) && Array.isArray(r.chats) && r.chats.length === r.uids.length && r.chats.every((/** @type {any} */ c) => c === null || typeof c === "string"))) && ITEM_STATUSES.includes(r.status) && (r.origin == null || ITEM_ORIGINS.includes(r.origin)) && [r.events, r.anchors, r.triggers].every(Array.isArray);
  });
}
/** What a memory's history says of it, its own beginning first: what two machines both know is one event. @param {any} e */
export const key = (e) => `${e.at} ${e.action} ${e.by ?? ""}`;
/**
 * The name a memory gets here (claim-sync.js), made of what it is: a backup put back, or a copy of the archive on
 * another machine, names it the same. @param {any} it
 */
export const claimName = (it) => createHash("sha256").update(JSON.stringify([it.id, it.created_at, it.kind, it.chain_id, it.text_norm])).digest("hex").slice(0, 24);
/** The name a memory has of a chat that said it again (claim-sync.js `taught`), the same wherever it is given. @param {{ at: unknown, chat: unknown }} said @param {any} it */
export const saidName = ({ at, chat }, it) => createHash("sha256").update(JSON.stringify(["said", at, chat, it.text_norm])).digest("hex").slice(0, 24);
/** Those of a history that say what the memory is. @param {any[]} events */
const changes = (events) => events.filter((e) => CHANGES.has(String(e.action)));
/** Whether how a memory stands is the person's own doing. @param {any} it @param {any[]} events */
const persons = (it, events) => ((last) => (last ? speaksForUser(last.by) : userBacked(it)))(events.findLast((e) => e.action === "status"));
/** When a memory last became what it is. @param {any} it @param {any[]} events */
const changedAt = (it, events) => changes(events).reduce((most, e) => Math.max(most, Number(e.at) || 0), Number(it.created_at) || 0);

/**
 * Which memory of here each that came is, if any: the one of its name (claim-sync.js), then the one that began as it
 * did, before one that only says the same, and none twice. @param {any[]} came @param {(m: any) => any} known  the row of its name @param {(m: any) => any[]} alike  the rows of here that say what one says, standing ones first
 * @param {(n: number) => any[]} historyOf @returns {Map<any, any>}
 */
function twins(came, known, alike, historyOf) {
  /** @type {Map<any, any>} */
  const found = new Map();
  const claimed = new Set();
  const claim = (/** @type {any} */ m, /** @type {any} */ row) => {
    if (!row) return;
    found.set(m, row);
    claimed.add(row.id);
  };
  const free = (/** @type {any} */ m) => alike(m).filter((r) => !claimed.has(r.id));
  for (const m of came) claim(m, ((row) => (claimed.has(row?.id) ? null : row))(known(m)));
  for (const m of came) {
    if (found.has(m)) continue;
    const began = new Set(m.events.filter((/** @type {any} */ e) => e.action === "created").map(key));
    claim(m, began.size ? free(m).find((r) => historyOf(r.id).some((e) => began.has(key(e)))) : null);
  }
  for (const retired of [false, true]) for (const m of came) if (!found.has(m) && isRetired(m.status) === retired) claim(m, free(m)[0]);
  return found;
}

/**
 * The same written into an archive, within the caller's transaction. → `at`: a memory's number there, by the one it came
 * with, null for one that has not come; `moved`: those that were there and stand otherwise now, by their number there;
 * `stale`: those that came standing and do not stand there.
 * @param {Db} db @param {any[]} packed  a package's memories @param {Map<string, { n: number, item: number | null }[]>} read  what each chat's numbers name, by the chat
 * @param {{ projects: string[], turn: (chain: any, place: any) => number | null, paths: (path: string, other: null) => string | null, now: number, whole?: boolean, wrote?: (id: number, write: () => any[]) => void }} o
 *   `projects`: the package's, by what each is there; `wrote`: a memory there whose history is written into (claim-sync.js); `whole`: the archive is the package's own (a staged one), which keeps
 *   every number as it came and what each names
 * @returns {{ at: (n: number) => number | null, moved: number[], stale: number[] }}
 */
export function writeMemories(db, packed, read, { projects, turn, paths, now, whole = false, wrote = (_, write) => void write() }) {
  const goneHere = db.prepare("SELECT 1 FROM claim_gone WHERE uid = ?");
  const byName = db.prepare("SELECT i.* FROM claim_uids u JOIN items i ON i.id = u.item_id WHERE u.uid = ?");
  // One the person deleted for good on a machine this one has heard from comes back with no chat.
  const came = whole ? packed : packed.filter((m) => !m.uids || m.uids.some((/** @type {string} */ u) => !goneHere.get(u) || byName.get(u)));
  const homeOf = (/** @type {any} */ m) => (m.of === null ? null : projects[m.of]);
  const same = db.prepare("SELECT * FROM items WHERE project_id IS ? AND kind = ? AND text_norm = ? ORDER BY status IN ('dismissed', 'superseded'), id");
  const alike = (/** @type {any} */ m) => same.all(homeOf(m), m.kind, normItem(m.text));
  const history = db.prepare("SELECT * FROM item_events WHERE item_id = ? ORDER BY id");
  const taken = db.prepare("SELECT 1 FROM items WHERE id = ?");
  /** Those there already, each as it stands there. @type {Map<any, any>} */
  const joined = whole ? new Map() : twins(came, (m) => (m.uids ?? []).map((/** @type {string} */ u) => byName.get(u)).filter(Boolean).sort((/** @type {any} */ a, /** @type {any} */ b) => Number(b.project_id === homeOf(m)) - Number(a.project_id === homeOf(m)))[0], alike, (n) => history.all(n));
  const top = Number(db.prepare("SELECT top FROM claim_head").get()?.top) || 0;
  let next = came.reduce((most, m) => Math.max(most, m.n), top);
  /** @type {Map<number, number>} */
  const numbers = new Map();
  const place = (/** @type {any} */ m) => void numbers.set(m.n, joined.has(m) ? Number(joined.get(m).id) : m.n > top ? m.n : ++next);
  came.forEach(place);
  const to = (/** @type {any} */ n) => (n == null ? null : (numbers.get(Number(n)) ?? null));

  // How each that is there already stands from now on, all weighed before any is written: as it came, or as it stood.
  /** @type {Set<any>} */
  const takes = new Set();
  /** Whether a history that came goes on from the one there. @type {Set<any>} */
  const onward = new Set();
  for (const [m, was] of joined) {
    const had = history.all(was.id);
    const [mine, theirs] = [new Set(m.events.map(key)), new Set(had.map(key))];
    if (changes(had).length && changes(had).every((e) => mine.has(key(e)))) onward.add(m);
    if (!changes(m.events).some((e) => !theirs.has(key(e)))) continue;
    const [ours, its] = [persons(was, had), persons(m, m.events)];
    if (onward.has(m) || (its === ours ? changedAt(m, m.events) > changedAt(was, had) : its)) takes.add(m);
  }
  // Of those that say the same, one stands: the one there, where another that came would stand beside it.
  const stands = (/** @type {any} */ m) => !isRetired((!joined.has(m) || takes.has(m) ? m : joined.get(m)).status);
  const whose = new Map([...joined].map(([m, was]) => [was.id, m]));
  for (const m of whole ? [] : came) {
    if (isRetired(m.status) || !stands(m)) continue;
    const beside = alike(m).find((r) => r.id !== joined.get(m)?.id && (whose.has(r.id) ? stands(whose.get(r.id)) : !isRetired(String(r.status))));
    if (!beside) continue;
    joined.set(m, beside);
    takes.delete(m);
    onward.delete(m);
    place(m);
  }
  const asCame = new Map(came.flatMap((m) => (!joined.has(m) || takes.has(m) ? [[to(m.n), m]] : [])));
  const replacedBy = db.prepare("SELECT superseded_by FROM items WHERE id = ?");
  /** What replaces a memory of here from now on. @param {any} n @returns {any} */
  const replaces = (n) => (asCame.has(n) ? to(asCame.get(n).by) : (replacedBy.get(n)?.superseded_by ?? null));
  // Two that replace each other would leave neither: the one there stays as it stood.
  for (const m of [...takes].sort((a, b) => changedAt(a, a.events) - changedAt(b, b.events))) {
    const n = /** @type {number} */ (to(m.n));
    const seen = new Set();
    for (let by = replaces(n); by != null && !seen.has(by); by = replaces(by)) {
      seen.add(by);
      if (by === n) {
        takes.delete(m);
        asCame.delete(n);
        break;
      }
    }
  }

  /** Words of a memory's history, the memories in them by their number there; `i0` for one that has not come, where its number is another's. @param {string | null} text */
  const told = (text) => (whole || text == null ? text : text.replace(ID_SAID, (w, d) => (numbers.has(Number(d)) ? `i${to(d)}` : taken.get(Number(d)) ? "i0" : w)));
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
      const detail = e.detail && { ...e.detail, ...(!whole && { event: undefined }), ...(e.detail.turn != null && !NTH.has(e.action) && { turn: turn(e.detail.chain ?? m.chat, e.detail.turn) }), ...Object.fromEntries(OTHER.filter((k) => e.detail[k] != null).map((k) => [k, to(e.detail[k])])) };
      event.run(n, ...EVENT.map((k) => (k === "reason" ? told(e[k]) : e[k])), detail ? JSON.stringify(detail) : null);
    }
    for (const a of m.anchors) {
      // A file that is not there, one git ignores or one of a folder that has not come, would retire the memory as gone.
      const path = whole ? a.path : paths(a.path, null);
      if (path != null && (whole || existsSync(path))) anchor.run(n, ...ANCHOR.map((k) => (k === "path" ? path : a[k])));
    }
    for (const t of m.triggers) trigger.run(n, ...TRIGGER.map((k) => t[k]));
  };
  // The engine's copies are made, retired or brought back there, by its own outbox; its other chats and its pages hear of
  // each by the claims feed.
  const queue = db.prepare("INSERT INTO engine_outbox (item_id, op, args_json, next_at, created_at) VALUES (?, ?, ?, ?, ?)");
  const engine = (/** @type {number} */ n, /** @type {string} */ op, args = {}) => queue.run(n, op, JSON.stringify(args), now, now);
  const fed = db.prepare("INSERT INTO claim_feed (at, item_id, action, project_id, chain_id, by) SELECT ?, id, ?, project_id, chain_id, ? FROM items WHERE id = ?");
  const hasName = db.prepare("SELECT 1 FROM claim_uids WHERE item_id = ?");
  const named = db.prepare("INSERT OR IGNORE INTO claim_uids (uid, item_id, chat) VALUES (?, ?, ?)");
  // One of here that takes another's name has its own first: it is its own chat's too, whoever deletes the other's.
  for (const [m, was] of joined) if (m.uids && !hasName.get(was.id)) named.run(claimName(was), was.id, was.chain_id);
  for (const m of came) {
    for (const [i, uid] of (m.uids ?? []).entries()) named.run(uid, to(m.n), m.chats[i]);
    if (joined.has(m)) continue;
    const n = /** @type {number} */ (to(m.n));
    item.run(n, homeOf(m), m.chat, turn(m.chat, m.turn), to(m.by), normItem(m.text), ...values(m));
    known(n, m, m.events);
    if (whole) continue;
    fed.run(now, "created", null, n);
    if (!isRetired(m.status)) engine(n, "mirror");
  }

  const change = db.prepare(`UPDATE items SET superseded_by = ?, project_id = ?, ${ITEM.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`);
  const undone = db.prepare("UPDATE item_events SET undone_at = ? WHERE id = ?");
  /** @type {number[]} */
  const moved = [], stale = [];
  for (const [m, was] of joined) {
    const n = Number(was.id), had = history.all(n);
    const [mine, theirs] = [new Map(m.events.map((/** @type {any} */ e) => [key(e), e])), new Set(had.map(key))];
    const fresh = m.events.filter((/** @type {any} */ e) => !theirs.has(key(e)));
    wrote(n, () => {
      if (onward.has(m)) for (const e of had) if (e.undone_at == null && mine.get(key(e))?.undone_at) undone.run(mine.get(key(e)).undone_at, e.id);
      const came = takes.has(m) ? fresh : fresh.filter((/** @type {any} */ e) => !CHANGES.has(e.action));
      known(n, m, came);
      inTime(db, history.all(n));
      // Its chat moved to another project where it was: it did too.
      if (takes.has(m)) change.run(to(m.by), came.some((/** @type {any} */ e) => e.action === "moved") ? homeOf(m) : was.project_id, ...values(m), n);
      return came;
    });
    if (!takes.has(m) && !isRetired(m.status) && isRetired(was.status)) stale.push(n);
    if (!takes.has(m) || m.status === was.status) {
      if (fresh.length) fed.run(now, "evidence", null, n);
      continue;
    }
    fed.run(now, "status", fresh.findLast((/** @type {any} */ e) => e.action === "status")?.by ?? null, n);
    if (isRetired(m.status) === isRetired(was.status)) continue;
    engine(n, isRetired(m.status) ? "invalidate" : "restore", isRetired(m.status) && to(m.by) != null ? { replacement: to(m.by) } : {});
    moved.push(n);
  }
  const ref = insert("chat_refs", ["chain_id", "n", "item_id"], "OR REPLACE");
  for (const [id, refs] of read) for (const r of refs) if (whole || to(r.item) !== r.n) ref.run(id, r.n, to(r.item));
  return { at: whole ? (n) => n : to, moved, stale };
}

/**
 * A memory's history in its order, as every reader of one takes it to stand: what came is older than some of what was
 * there, and takes its place among it. @param {Db} db @param {any[]} events  the whole of it, as it stands
 */
export function inTime(db, events) {
  const sorted = [...events].sort((a, b) => a.at - b.at || a.id - b.id);
  if (sorted.every((e, i) => e === events[i])) return;
  const now = new Map(sorted.map((e, i) => [e.id, events[i].id]));
  db.prepare("DELETE FROM item_events WHERE item_id = ?").run(events[0].item_id);
  const names = Object.keys(events[0]);
  const put = db.prepare(`INSERT INTO item_events (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`);
  for (const e of sorted) {
    const detail = readJson(e.detail_json);
    const row = { ...e, id: now.get(e.id), ...(now.has(detail?.event) && { detail_json: JSON.stringify({ ...detail, event: now.get(detail.event) }) }) };
    put.run(...names.map((k) => row[k]));
  }
  // A question asked over a suspicion goes by its number (curator.js): it goes by the new one.
  const asked = [...now].filter(([was, id]) => was !== id).map(([was, id]) => [db.prepare("SELECT id FROM inbox WHERE key = ?").get(`suspect:${events[0].item_id}:e${was}`)?.id, id]).filter(([q]) => q != null);
  const name = db.prepare("UPDATE inbox SET key = ? WHERE id = ?");
  for (const [q] of asked) name.run(`suspect:${events[0].item_id}:moving:${q}`, q);
  for (const [q, id] of asked) name.run(`suspect:${events[0].item_id}:e${id}`, q);
}
