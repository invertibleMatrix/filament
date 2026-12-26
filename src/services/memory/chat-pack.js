// @ts-check
// A chat, with the threads it has, as a package another machine's archive takes in (Continue on another machine):
// everything the archive holds of them, in one order and one form that name nothing of the archive they came from
// (core/chat-rows.js), so the package of chats taken in elsewhere has the digest of the one they came in. What they
// share — a message, a memory, a letter between two — is in it once. It is written in parts named by their content — the
// messages in the order its turns name them, its other messages, its rows, its files —, so a chat packed again after
// one more turn writes that turn's parts alone, and only those are sent. Message bodies are opened here and sealed again
// with the other archive's key; what a sign-in or the person's own yes made is left out.
//
// It is taken in in two steps. `stage` writes it to an archive file of its own and packs that again: the digest it
// comes to is the proof, and the machine's own archive has not been written. `settle` puts the staged chats there, their
// messages in slices and their rows in one transaction, so all of them are there whole or none is.
import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, utimesSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { bulkFolders, bulkRows, flowFolders, metaFolders, metaRows, promptRows, stripped, turnFolders, turnRows, turnStripped } from "../../core/chat-rows.js";
import { textOfMessage, withoutAskLine } from "../../core/messages.js";
import { NO_PROJECT_ID } from "../../core/project-id.js";
import { THREAD_LINK } from "../../core/threads.js";
import { startOf } from "../../core/turn-facts.js";
import { anchorsOf } from "../../core/withheld.js";
import { removeFileSync } from "../../files/remove-tree.js";
import { replaceFileSync } from "../../files/replace-file.js";
import { bareLayer, cryptLayer, signedLayer } from "../mcp-servers.js";
import { memoriesWhole, memoryRows, writeMemories } from "./chat-memories.js";
import { createClaimSync } from "./claim-sync.js";
import { numbersIn, shownIn } from "./chat-refs.js";
import { layerAway, layerBack } from "../session-settings.js";
import { openBytes, openText, sealBytes, sealText } from "./archive-body.js";
import { hasUnspaced } from "./words.js";

/** The package's form: one of another is not this build's to take in. */
export const CHAT_FORMAT = 1;
/** A package's list of its parts, and the folder they are in. */
const LIST = "chat.bin";
const PARTS = "parts";
/** What a part holds before the next begins, in bytes as they are read; and at most, one long message in it. */
const PART_BYTES = 4 * 1024 * 1024;
const PART_MOST = 512 * 1024 * 1024;
/** What one write to an archive in use puts there at most, and how long the thread rests after, as long as it worked. */
const SLICE_BYTES = 1024 * 1024;
const HASH = /^[0-9a-f]{64}$/;
const ID = /^[a-z0-9]{1,40}$/i;
/** The stores a chat's files are in, beside its archive. */
export const STORES = Object.freeze(["artifacts", "flows", "notes", "results"]);
/** What a store writes beside a file before it takes its name, by the path in the store: no file of it yet. @type {Readonly<Record<string, RegExp>>} */
const UNFINISHED = {
  artifacts: /^[^/]+\/(?:\.v\d+\.\d+\.[^/]+\.tmp\/|(?:artifact|deleted)\.json\.\d+\.tmp$|data\/[^/]+\.json\.\d+\.tmp$)/,
  flows: /\.tmp$/,
  notes: /(?:^|\/)(?:index\.json|notes\/\d+\.md)\.\d+\.tmp$/,
  results: /(?:^|\/)\.[^/]+\.\d+\.\d+\.part$/,
};
/** The finest a drive of any kind keeps when a file was written, in ms: a file has the one time on each. */
const WRITTEN_MS = 2000;
/** One step of a file's path in a package: a name on either system, and never a way out of its folder. */
const STEP = /^(?!\.{1,2}$)[^\\/:*?"<>|\u0000-\u001f]+$/;

/** @typedef {import("node:sqlite").DatabaseSync} Db @typedef {{ key: Buffer | null, secretKey: Buffer | null }} Keys */
/**
 * @typedef {{ format: number, id: string, digest: string, parts: { turns: string[], kept: string[], rows: string[], files: string[] },
 *   counts: { turns: number, messages: number, compactions: number, files: number, bytes: number, memories: number, memoriesStay: number }, unread: number,
 *   servers: string[], stays: string[], chats: { id: string, title: string, lead: string | null, archived: boolean, project: number }[],
 *   projects: { id: string, cwd: string | null, name: string | null }[] }} Packed  `id`: the chat, first of `chats`, its threads
 *   after it; `lead`: the one of them it is a thread of; `project`: which of `projects` it is in, as they were where it came from.
 *   `memoriesStay`: those it was shown that do not go, another project's; `unread`: its messages the archive could not open
 *   itself; `servers`: those of its settings whose sign-in stays; `stays`: where it held a standing yes of the person's, which stays too — a knob's path, `alwaysRun`, a worker's `grants`
 */

/** An error the callers tell by its code. @param {string} code @param {string} words */
const refusal = (code, words) => Object.assign(new Error(words), { code });
const shaOf = (/** @type {Uint8Array | string} */ b) => createHash("sha256").update(b).digest("hex");
/** What a package comes to, by its parts. @param {string} id @param {Packed["parts"]} p */
const digestOf = (id, { turns, kept, rows, files }) => shaOf(JSON.stringify([CHAT_FORMAT, id, { turns, kept, rows, files }]));
/** A stored JSON text read; null for none and for one that does not read, as the archive's own readers take it. @param {unknown} text */
const read = (text) => {
  if (text == null) return null;
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
};
const written = (/** @type {any} */ v) => (v == null ? null : JSON.stringify(v));
/** A line of a package read. @param {string} line */
const sent = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    throw refusal("DAMAGED", "a line of the chat's package does not read");
  }
};
/** @param {any} r @param {readonly string[]} names */
const only = (r, names) => Object.fromEntries(names.map((n) => [n, r[n] ?? null]));

/** The columns that go as they are; those named beside each are read, mapped or left out. */
const CHAIN = ["id", "key", "client", "model", "title", "started_at", "last_at", "turns", "parent_id", "briefing", "kind", "preview"];
const TURN = ["n", "started_at", "ended_at", "model", "upstream", "user_hash", "final_hash", "input_chars", "output_chars", "summary"];
const COMPACTION = ["from_turn", "to_turn", "summary_hash", "kind", "window", "created_at", "method"];
const OUTCOME = ["at", "request_id", "kind", "agent", "model", "did", "counts_json", "ended", "corrected", "corrected_at", "rounds", "calls", "tokens_in", "tokens_out", "usd", "ms"];
const ROUND = ["seq", "place", "round", "agent", "before_commit", "after_commit", "base", "own_json", "command", "at"];
const INJECTION = ["request_id", "kind", "ids_json", "tokens", "used", "created_at"];

/** Every hash a value holds, as deep as it goes, handed to `on`. @param {any} v @param {(hash: string) => void} on */
function hashesIn(v, on) {
  if (typeof v === "string") {
    if (v.length === 64 && HASH.test(v)) on(v);
  } else if (Array.isArray(v)) for (const x of v) hashesIn(x, on);
  else if (v && typeof v === "object") for (const x of Object.values(v)) hashesIn(x, on);
}

/**
 * A turn's meta there: a chat goes at rest, so one still marked running (`meta.running`, when it began) was cut off here,
 * before any start of the Filament there (app/sessions/shapes.js `cutOffBefore`), whatever the two clocks say.
 * @param {any} meta
 */
const cutThere = (meta) => (meta?.running != null ? { ...meta, running: 1 } : meta);

/**
 * @typedef {{ name: string, named: Set<string>, models?: Map<string, string> }} Here  this machine's name, the chats on it
 *   whose names are told there, and the chats' models, each with its name there
 */
/**
 * A chat's rows in a package's form and order, and the messages they name: its turns' and the others'.
 * @param {Db} db @param {string} id @param {Keys} keys
 * @param {{ among: Set<string>, once: Set<string>, machine?: Here }} o  `among`: the package's chats; `once`: the letters
 *   and links between them said already; `machine`: this one, where the other chats it wrote with stay
 */
function rowsOf(db, id, { key, secretKey }, { among, once, machine = { name: "", named: new Set() } }) {
  const all = (/** @type {string} */ sql, /** @type {any[]} */ ...args) => /** @type {any[]} */ (db.prepare(sql).all(...args));
  const chain = /** @type {any} */ (db.prepare("SELECT * FROM chains WHERE id = ?").get(id));
  if (!chain) throw refusal("GONE", "this chat is not in the archive");
  const meta = read(chain.meta_json) ?? {};
  const stays = meta.alwaysRun?.length ? ["alwaysRun"] : [];
  // When its turns began to be marked with who began each: where it came from, for one that came (archive.js `bySince`).
  const since = meta.bySince ?? read(db.prepare("SELECT value FROM schema_meta WHERE key = 'bySince'").get()?.value);
  stripped(meta);
  delete meta.bySince;
  const bulk = all("SELECT key, value FROM chain_bulk WHERE chain_id = ? ORDER BY key", id).map((r) => ({ key: String(r.key), value: read(r.value) }));
  // What a worker was let run at its launch is the person's yes on this machine.
  for (const b of bulk)
    if (b.key === "subagentThreads" && Array.isArray(b.value))
      for (const t of b.value) {
        if (t?.grants && !stays.includes("grants")) stays.push("grants");
        delete t?.grants;
      }
  const turns = all("SELECT * FROM turns WHERE chain_id = ? ORDER BY id", id).map((r) => ({ r, meta: cutThere(read(r.meta_json)), work: read(r.work_json) }));
  const compactions = all("SELECT * FROM compactions WHERE chain_id = ? ORDER BY id", id).map((r) => ({ r, detail: read(r.detail_json) }));
  const placeOf = (/** @type {Iterable<number>} */ ids) => new Map([...ids].sort((a, b) => a - b).map((v, i) => [v, i + 1]));
  const turnAt = placeOf(turns.map((t) => Number(t.r.id)));
  const prompts = all("SELECT window, fingerprint FROM last_prompts WHERE chain_id = ? ORDER BY window", id).flatMap((r) => {
    let prompt = null;
    try {
      prompt = read(openText(r.fingerprint, key));
    } catch {} // sealed under a key this archive no longer has: no reader here opens it either
    // One that names a turn the chat has not got is left out: with none to compare with, the next request makes it anew.
    let whole = !!prompt;
    if (prompt) promptRows(prompt, { turn: (v) => ((whole &&= turnAt.has(v)), v), compaction: (v) => v, memory: (v) => v });
    return whole ? [{ window: String(r.window), prompt }] : [];
  });

  // A compaction undone since may still be named: it has a place among the others, and no row.
  /** @type {Set<number>} */
  const named = new Set(compactions.map((c) => Number(c.r.id)));
  /** The memories it was shown, by their number. @type {Set<number>} */
  const shownHere = new Set(all("SELECT DISTINCT memory_id AS id FROM injection_ids WHERE memory_id GLOB 'i[1-9]*' AND injection_id IN (SELECT id FROM injections WHERE chain_id = ?)", id).map((r) => Number(String(r.id).slice(1))));
  const see = { compaction: (/** @type {number} */ v) => (named.add(v), v), turn: (/** @type {number} */ v) => v, memory: (/** @type {number} */ v) => (shownHere.add(v), v) };
  metaRows(meta, see);
  for (const b of bulk) bulkRows(b.key, b.value, see);
  for (const t of turns) turnRows(t.meta, see);
  for (const p of prompts) promptRows(p.prompt, see);
  const compactionAt = placeOf(named);
  const compaction = (/** @type {number} */ v) => /** @type {number} */ (compactionAt.get(v));
  const places = { compaction, turn: (/** @type {number} */ v) => turnAt.get(v) ?? null, memory: (/** @type {number} */ v) => v };

  /** @type {Set<string>} */
  const said = new Set(), kept = new Set();
  /** @type {any[]} */
  const rows = [];
  const settings = bareLayer(cryptLayer(read(chain.settings_json), secretKey, "open"));
  const away = layerAway(settings.layer);
  const modelThere = (/** @type {any} */ name) => machine.models?.get(name) ?? name;
  if (away.layer?.model?.name) away.layer = { ...away.layer, model: { ...away.layer.model, name: modelThere(away.layer.model.name) } };
  const letters = all("SELECT * FROM letters WHERE from_chain = ? OR to_chain = ? ORDER BY id", id, id);
  const links = all("SELECT * FROM links WHERE src = ? OR dst = ? ORDER BY src, dst, type", id, id);
  // The chats it is tied to that do not go are known there by their names, and by the machine they are on.
  const nameOf = db.prepare("SELECT COALESCE(NULLIF(title, ''), preview) AS title FROM chains WHERE id = ?");
  for (const other of new Set([...letters.flatMap((r) => [r.from_chain, r.to_chain]), ...links.flatMap((r) => [r.src, r.dst])])) {
    const r = among.has(other) ? null : /** @type {any} */ (nameOf.get(other));
    if (r) meta.away = { ...meta.away, [other]: { title: machine.named.has(other) ? (r.title ?? "") : "", on: machine.name } };
  }
  rows.push(["chat", { ...only(chain, CHAIN), model: modelThere(chain.model), state: read(chain.state_json), settings: away.layer, meta: metaRows(meta, places), marks: named.size, since }]);
  hashesIn(meta, (h) => kept.add(h));
  for (const b of bulk) {
    rows.push(["bulk", { key: b.key, value: bulkRows(b.key, b.value, places) }]);
    hashesIn(b.value, (h) => kept.add(h));
  }
  for (const t of turns) {
    for (const h of [t.r.user_hash, ...(Array.isArray(t.work) ? t.work : []), t.r.final_hash]) if (h) said.add(String(h));
    hashesIn(t.meta, (h) => said.add(h));
    rows.push(["turn", { ...only(t.r, TURN), requests: read(t.r.request_ids_json), work: t.work, meta: turnRows(turnStripped(t.meta), places) }]);
  }
  for (const c of compactions) {
    rows.push(["compaction", { place: compaction(Number(c.r.id)), ...only(c.r, COMPACTION), detail: c.detail }]);
    hashesIn([c.r.summary_hash, c.detail], (h) => kept.add(h));
  }
  for (const r of all("SELECT hash, block, nth, kind, created_at FROM blocks WHERE chain_id = ? ORDER BY hash", id)) rows.push(["block", { ...r }]);
  for (const r of all("SELECT hash, kind, created_at FROM local_texts WHERE chain_id = ? ORDER BY hash", id)) rows.push(["words", { ...r }]);
  for (const r of all("SELECT p.hash, p.body FROM loop_pins l JOIN loop_prefixes p USING (hash) WHERE l.chain_id = ?", id))
    try {
      rows.push(["prefix", { hash: r.hash, body: openText(r.body, key) }]);
    } catch {} // the next request writes it anew, as it would here
  for (const p of prompts) rows.push(["prompt", { window: p.window, prompt: promptRows(p.prompt, places) }]);
  for (const r of all("SELECT * FROM learning_spans WHERE chain_id = ? ORDER BY through_n", id))
    rows.push(["span", { through_n: r.through_n, learned_n: r.learned_n, own: r.project_id != null && r.project_id === chain.project_id, cwd: r.cwd, model: r.model }]);
  // What its project is called on every machine a chat of it goes to (claim-sync.js `projectNames`): there both are one.
  const names = all("SELECT name FROM project_names WHERE project_id = ? ORDER BY name", String(chain.project_id ?? NO_PROJECT_ID)).map((r) => String(r.name));
  if (names.length) rows.push(["project", { names }]);
  const first = (/** @type {string} */ what) => !once.has(what) && !!once.add(what);
  for (const r of letters) {
    if (!first(`letter ${r.id}`)) continue;
    let words = null;
    try {
      words = r.words == null ? null : openText(r.words, key);
    } catch {}
    rows.push(["letter", { id: r.id, from: r.from_chain, to: r.to_chain, at: r.at, words, chars: r.chars }]);
  }
  for (const r of links) if (first(`link ${r.src} ${r.dst} ${r.type}`)) rows.push(["link", only(r, ["src", "dst", "type", "weight", "created_at"])]);
  const turnOf = (/** @type {any} */ v) => (v == null ? null : (turnAt.get(Number(v)) ?? null));
  const shown = db.prepare("SELECT memory_id, used FROM injection_ids WHERE injection_id = ? ORDER BY memory_id");
  for (const r of all("SELECT * FROM injections WHERE chain_id = ? ORDER BY id", id))
    rows.push(["shown", { turn: turnOf(r.turn_id), ...only(r, INJECTION), ids: shown.all(r.id).map((/** @type {any} */ x) => [x.memory_id, x.used]) }]);
  for (const r of all("SELECT * FROM outcomes WHERE chain_id = ? ORDER BY id", id)) rows.push(["outcome", { turn: turnOf(r.turn_id), ...only(r, OUTCOME) }]);
  for (const r of all("SELECT c.*, w.since AS w_since, w.solo AS w_solo FROM round_changes c LEFT JOIN round_windows w ON w.turn_id = c.turn_id AND w.seq = c.seq WHERE c.chain_id = ? ORDER BY c.turn_id, c.seq", id))
    if (turnAt.has(Number(r.turn_id))) rows.push(["round", { turn: turnOf(r.turn_id), ...only(r, ROUND), window: r.w_since == null ? null : [r.w_since, r.w_solo] }]);
  const lead = links.find((r) => r.src === id && r.type === THREAD_LINK && among.has(r.dst))?.dst ?? null;
  return {
    id, rows, said, kept, shown: shownHere, shows: new Set(/** @type {number[]} */ ([])), names: new Set(/** @type {number[]} */ ([])), turnAt: places.turn,
    project: String(chain.project_id ?? NO_PROJECT_ID), servers: settings.servers, stays: [...stays, ...away.stays], turns: turns.length, compactions: compactions.length,
    chat: { id, title: String(chain.title || chain.preview || ""), lead, archived: !!meta.archived },
  };
}

/** The chats of a package, read one after another, and the projects they are in. @param {Db} db @param {string[]} ids @param {Keys} keys @param {Here} [machine] */
function chatsOf(db, ids, keys, machine) {
  const among = new Set(ids), once = new Set();
  const chats = ids.map((id) => rowsOf(db, id, keys, { among, once, machine }));
  const projects = [...new Set(chats.map((c) => c.project))];
  for (const c of chats) c.rows[0][1].project = projects.indexOf(c.project);
  const byId = new Map(chats.map((c) => [c.id, c]));
  /** Their memories, by what they were shown and what their messages show and name (`shows`, `names`). */
  const memories = () => memoryRows(db, chats, { projects, turn: (chain, id) => byId.get(chain)?.turnAt(id) ?? null });
  return { chats, projects, memories };
}

/** @typedef {{ name: string, dir: string, under?: string, file?: string }} Store  a folder of a chat's files: the store's name in a package, and what the paths of this folder begin with there; `file`: its one file, in a folder all chats share */
/** The files of a chat's stores, by their path in each, in one order. @param {Store[]} stores */
function filesOf(stores) {
  /** @type {{ store: string, path: string, at: string }[]} */
  const out = [];
  const walk = (/** @type {string} */ store, /** @type {string} */ dir, /** @type {string} */ under, file = "") => {
    let names;
    try {
      names = readdirSync(dir, { withFileTypes: true });
    } catch (/** @type {any} */ e) {
      if (e?.code === "ENOENT") return;
      throw e;
    }
    for (const e of names)
      if ((file && e.name !== file) || UNFINISHED[store].test(under + e.name + (e.isDirectory() ? "/" : ""))) continue;
      else if (e.isDirectory()) walk(store, join(dir, e.name), `${under}${e.name}/`);
      else if (e.isFile()) out.push({ store, path: under + e.name, at: join(dir, e.name) });
  };
  for (const s of stores) walk(s.name, s.dir, s.under ? `${s.under}/` : "", s.file);
  return out.sort((a, b) => (a.store + "/" + a.path < b.store + "/" + b.path ? -1 : 1));
}

/**
 * Chats read whole, their parts handed to `put` as they fill, and what the package comes to. Every body is opened and
 * held against its hash, so what the digest says was read. No part holds two chats' words or rows: one that goes on
 * changes its own alone.
 * @param {Db} db @param {string[]} ids  the chat, then its threads @param {Keys} keys
 * @param {{ stores?: Store[], put?: (sha: string, part: Buffer) => void, look?: () => void, machine?: Here }} [o]
 *   `look` is called all along, here and below: it throws where the work is to stop
 * @returns {Packed}
 */
export function readChats(db, ids, keys, { stores = [], put = () => {}, look = () => {}, machine } = {}) {
  db.exec("BEGIN"); // one moment of the archive, whatever is written to it meanwhile
  try {
    const { chats, projects, memories } = chatsOf(db, ids, keys, machine);
    const sum = (/** @type {"turns" | "compactions"} */ k) => chats.reduce((n, c) => n + c[k], 0);
    const counts = { turns: sum("turns"), messages: 0, compactions: sum("compactions"), files: 0, bytes: 0, memories: 0, memoriesStay: 0 };
    /** The memories a chat's texts show, by the number each has there, and every number that may name one. @param {string} text @param {typeof chats[number]} chat */
    const scan = (text, chat) => {
      for (const n of shownIn(text)) chat.shows.add(n);
      for (const n of numbersIn(text)) chat.names.add(n);
    };
    let unread = 0;
    const parts = () => {
      /** @type {string[]} */
      const names = [];
      /** @type {string[]} */
      let held = [];
      let size = 0;
      const end = () => {
        if (!held.length) return;
        const part = Buffer.from(held.join(""));
        held = [];
        size = 0;
        const sha = shaOf(part);
        names.push(sha);
        counts.bytes += part.length;
        put(sha, part);
      };
      return {
        names,
        end,
        add(/** @type {string} */ line) {
          held.push(line, "\n");
          size += line.length + 1;
          if (size >= PART_BYTES) end();
        },
      };
    };

    const body = db.prepare("SELECT role, kind, bytes, truncated, body FROM messages WHERE hash = ?");
    const noted = db.prepare("SELECT entry, created_at FROM withheld WHERE anchor = ?");
    const anchors = new Set(db.prepare("SELECT anchor FROM withheld").all().map((r) => String(r.anchor)));
    /** @type {Map<string, any>} */
    const withheld = new Map();
    const told = new Set();
    /** The chats each message was read for. @type {Map<string, Set<object>>} */
    const readFor = new Map();
    /** A message of a chat's, and the messages it is a list of (a helper's conversation), each once. @param {string} hash @param {ReturnType<typeof parts>} to @param {typeof chats[number]} chat */
    const take = (hash, to, chat) => {
      const had = readFor.get(hash);
      if (had?.has(chat)) return;
      if (had) had.add(chat);
      else readFor.set(hash, new Set([chat]));
      look();
      const r = /** @type {any} */ (body.get(hash));
      if (!r) return; // another thing's hash, or a message the archive has not got
      let text;
      try {
        text = openText(r.body, keys.key);
      } catch {
        if (!had) unread++;
        return;
      }
      scan(text, chat);
      if (!had) {
        const own = shaOf(text);
        // When it was first kept here is not said: a message is every chat's that holds it, and nothing reads that time.
        to.add(`${JSON.stringify({ hash, role: r.role, kind: r.kind, bytes: r.bytes, truncated: r.truncated, ...(own === hash ? {} : { own }) })}\t${text}`);
        counts.messages++;
      }
      if (text.startsWith('{"role":"system","content":"{\\"convo\\":[')) for (const h of read(read(text)?.content)?.convo ?? []) take(String(h), to, chat);
      if (anchors.size && r.role === "assistant" && /"(?:tool_use|tool_calls|signature)"/.test(text)) {
        const m = read(text);
        for (const a of [...anchorsOf("anthropic", m), ...anchorsOf("openai", m)]) if (anchors.has(a) && !withheld.has(a)) withheld.set(a, noted.get(a));
      }
    };
    const turnParts = parts(), keptParts = parts(), rowParts = parts(), fileParts = [];
    /** @type {string[][]} */
    const said = [];
    for (const chat of chats) {
      for (const h of chat.said) take(h, turnParts, chat);
      turnParts.end();
      for (const h of chat.kept) take(h, keptParts, chat);
      // The calls memory made itself are messages no turn names: an exchange found by one of the chat's own (`withheld`).
      for (const [anchor, r] of withheld) {
        hashesIn(read(r.entry), (h) => take(h, keptParts, chat));
        if (!told.has(anchor)) chat.rows.push(["withheld", { anchor, entry: r.entry, created_at: r.created_at }]);
        told.add(anchor);
      }
      withheld.clear();
      keptParts.end();
      const lines = chat.rows.map((r) => JSON.stringify(r));
      for (const line of lines) scan(line, chat); // a summary's, a prompt's
      said.push(lines);
    }
    const its = memories();
    for (const [i, lines] of said.entries()) {
      for (const line of lines) rowParts.add(line);
      for (const r of its.refs[i]) rowParts.add(JSON.stringify(r));
      rowParts.end();
    }
    for (const r of its.memories) rowParts.add(JSON.stringify(r));
    rowParts.end();
    counts.memories = its.memories.length;
    counts.memoriesStay = its.stay;
    /** @type {string[]} */
    const lines = [];
    for (const f of filesOf(stores)) {
      look();
      let bytes, at;
      try {
        bytes = readFileSync(f.at);
        at = Math.floor(statSync(f.at).mtimeMs / WRITTEN_MS) * WRITTEN_MS;
      } catch (/** @type {any} */ e) {
        if (e?.code === "ENOENT") continue; // its store let it go meanwhile
        throw e;
      }
      const sha = shaOf(bytes);
      lines.push(JSON.stringify(["file", { store: f.store, path: f.path, sha, bytes: bytes.length, at }]));
      fileParts.push(sha);
      counts.files++;
      counts.bytes += bytes.length;
      put(sha, bytes);
    }
    for (const line of lines) rowParts.add(line);
    rowParts.end();
    const named = { turns: turnParts.names, kept: keptParts.names, rows: rowParts.names, files: [...new Set(fileParts)] };
    const project = db.prepare("SELECT cwd, name FROM projects WHERE id = ?");
    const all = (/** @type {"servers" | "stays"} */ k) => [...new Set(chats.flatMap((c) => c[k]))];
    return {
      format: CHAT_FORMAT, id: ids[0], digest: digestOf(ids[0], named), parts: named, counts, unread, servers: all("servers"), stays: all("stays"),
      chats: chats.map((c) => ({ ...c.chat, project: projects.indexOf(c.project) })),
      projects: projects.map((id) => /** @type {any} */ ({ id, cwd: null, name: null, ...project.get(id) })),
    };
  } finally {
    db.exec("ROLLBACK");
  }
}

/** A file written whole or not at all. @param {string} path @param {Uint8Array} bytes */
function writeWhole(path, bytes) {
  const temp = `${path}.${process.pid}.tmp`;
  const fd = openSync(temp, "w", 0o600);
  try {
    for (let at = 0; at < bytes.length; ) at += writeSync(fd, bytes, at);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  replaceFileSync(temp, path);
}

/**
 * Chats packed into a folder, sealed with `seal`: a part there already is left as it is, and one they no longer name
 * goes. @param {Db} db @param {string[]} ids @param {Keys} keys
 * @param {{ out: string, seal: Buffer, stores?: Store[], look?: () => void, machine?: Here }} o @returns {Packed}
 */
export function packChats(db, ids, keys, { out, seal, stores, look, machine }) {
  const dir = join(out, PARTS);
  mkdirSync(dir, { recursive: true });
  const packed = readChats(db, ids, keys, {
    stores,
    look,
    machine,
    put(sha, part) {
      const at = join(dir, sha);
      if (!existsSync(at)) writeWhole(at, sealBytes(gzipSync(part, { level: 3 }), seal));
    },
  });
  const named = new Set(Object.values(packed.parts).flat());
  writeWhole(join(out, LIST), sealBytes(Buffer.from(JSON.stringify(packed)), seal));
  for (const n of readdirSync(dir)) if (!named.has(n)) removeFileSync(join(dir, n));
  return packed;
}

/** A package's list of its parts; refused where it is not one this build reads. @param {string} from @param {Buffer} seal @returns {Packed} */
export function packedIn(from, seal) {
  let packed;
  try {
    packed = JSON.parse(openBytes(readFileSync(join(from, LIST)), seal).toString("utf8"));
  } catch (/** @type {any} */ e) {
    throw refusal("DAMAGED", `the chat's package does not read (${e?.code || e?.message || e})`);
  }
  if (packed?.format !== CHAT_FORMAT) throw refusal("FORMAT", "the chat was packed by a Filament of another version: update both machines, then try again");
  const { parts, id, chats, projects } = packed;
  const lists = [parts?.turns, parts?.kept, parts?.rows, parts?.files].every((l) => Array.isArray(l) && l.every((/** @type {any} */ n) => typeof n === "string" && HASH.test(n)));
  const named = Array.isArray(projects) && Array.isArray(chats) && chats.length > 0 && new Set(chats.map((c) => c?.id)).size === chats.length &&
    chats.every((c) => typeof c?.id === "string" && ID.test(c.id) && Number.isSafeInteger(c.project) && c.project >= 0 && c.project < projects.length);
  if (!lists || !named || id !== chats[0].id || packed.digest !== digestOf(id, parts))
    throw refusal("DAMAGED", "the chat's package does not read");
  return packed;
}

/** A part opened, its bytes those its name says. @param {string} from @param {Buffer} seal @param {string} sha @param {number} [most]  what it may hold */
function partOf(from, seal, sha, most = PART_MOST) {
  let bytes;
  try {
    bytes = gunzipSync(openBytes(readFileSync(join(from, PARTS, sha)), seal), { maxOutputLength: Math.max(1, most) });
  } catch (/** @type {any} */ e) {
    throw refusal("DAMAGED", `a part of the chat does not read (${e?.code || e?.message || e})`);
  }
  if (shaOf(bytes) !== sha) throw refusal("DAMAGED", "a part of the chat is not the one that was sent");
  return bytes;
}
/** A part's lines. @param {Buffer} part */
const linesOf = (part) => part.toString("utf8").split("\n").slice(0, -1);

/**
 * A package taken into an archive of its own, `db`, and its files beside it: every part held against its name and every
 * message against its hash. @param {Db} db @param {Keys} keys
 * @param {{ from: string, seal: Buffer, files: string, now?: number, look?: () => void }} o @returns {Packed}  what the package says it is
 */
export function takeIn(db, keys, { from, seal, files, now = Date.now(), look = () => {} }) {
  const packed = packedIn(from, seal);
  const put = db.prepare("INSERT OR IGNORE INTO messages (hash, role, kind, bytes, truncated, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (const sha of [...packed.parts.turns, ...packed.parts.kept]) {
    const lines = linesOf(partOf(from, seal, sha));
    db.exec("BEGIN IMMEDIATE");
    for (const line of lines) {
      look();
      const tab = line.indexOf("\t");
      const m = sent(line.slice(0, tab)), text = line.slice(tab + 1);
      // Only one kept cut has another hash than its own: any other said to is not the message its name is of.
      if (shaOf(text) !== (m.truncated === 1 ? (m.own ?? m.hash) : m.hash) || ![0, 1].includes(m.truncated)) throw refusal("DAMAGED", "a message of the chat is not the one its hash says");
      put.run(m.hash, m.role, m.kind, m.bytes, m.truncated, sealText(text, keys.key), now);
    }
    db.exec("COMMIT");
  }
  const rows = packed.parts.rows.flatMap((sha) => linesOf(partOf(from, seal, sha)).map(sent));
  if (!isDeepStrictEqual(rows.flatMap(([kind, r]) => (kind === "chat" ? [[r.id, r.project]] : [])), packed.chats.map((c) => [c.id, c.project]))) throw refusal("DAMAGED", "the package's chats are not those it says");
  if (!memoriesWhole(rows, packed.projects.length)) throw refusal("DAMAGED", "a memory of the chat is none this machine takes in");
  for (const [kind, f] of rows) {
    if (kind !== "file") continue;
    look();
    const steps = String(f.path).split("/");
    if (!STORES.includes(f.store) || !steps.every((s) => STEP.test(s))) throw refusal("DAMAGED", "a file of the chat has no name this machine can give it");
    const at = join(files, f.store, ...steps);
    if (existsSync(at)) throw refusal("NAMES", `two files of the chat have a name this machine takes for one (${steps.at(-1)})`);
    mkdirSync(dirname(at), { recursive: true });
    writeWhole(at, partOf(from, seal, f.sha, f.bytes));
    utimesSync(at, f.at / 1000, f.at / 1000);
  }
  db.exec("BEGIN IMMEDIATE");
  const projects = packed.projects.map((_p, i) => `staged-${i}`);
  for (const p of projects) db.prepare("INSERT OR IGNORE INTO projects (id) VALUES (?)").run(p);
  writeRows(db, rows, keys, { projects, whole: true });
  db.exec("COMMIT");
  return packed;
}

/** What tells one turn of a chat from another on every machine it is on. @param {any} r */
const sameTurn = (r) => `${r.n} ${r.started_at}`;
/**
 * What this machine kept with the copy a chat left here, for the chat that comes back: its turns by `sameTurn`, whose
 * numbers the memories and the search index here name, and what the person allowed it here, which stayed.
 * @param {Db} db @param {string} id @param {Buffer | null} secretKey
 */
function leftHere(db, id, secretKey) {
  const chain = db.prepare("SELECT settings_json, meta_json FROM chains WHERE id = ?").get(id);
  if (!chain) return null;
  const workers = read(db.prepare("SELECT value FROM chain_bulk WHERE chain_id = ? AND key = 'subagentThreads'").get(id)?.value);
  return {
    turns: new Map(/** @type {any[]} */ (db.prepare("SELECT id, n, started_at, user_hash, final_hash FROM turns WHERE chain_id = ?").all(id)).map((r) => [sameTurn(r), r])),
    allowed: read(chain.meta_json)?.alwaysRun, layer: cryptLayer(read(chain.settings_json), secretKey, "open"),
    grants: new Map((Array.isArray(workers) ? workers : []).flatMap((t) => (t?.grants ? [[t.id, t.grants]] : []))),
  };
}
/** The copy a chat left here gone, but for the memories; `indexed`: its turns the search index still has right. @param {Db} db @param {string} id @param {number[]} indexed */
function dropCopy(db, id, indexed) {
  db.prepare("DELETE FROM injection_ids WHERE injection_id IN (SELECT id FROM injections WHERE chain_id = ?)").run(id);
  db.prepare("DELETE FROM round_windows WHERE turn_id IN (SELECT id FROM turns WHERE chain_id = ?)").run(id);
  for (const table of ["fts_text", "fts_tri"]) db.prepare(`DELETE FROM ${table} WHERE chain_id = ? AND turn_id NOT IN (SELECT value FROM json_each(?))`).run(id, JSON.stringify(indexed));
  for (const table of ["turns", "compactions", "blocks", "injections", "local_texts", "outcomes", "round_changes"]) db.prepare(`DELETE FROM ${table} WHERE chain_id = ?`).run(id);
  db.prepare("DELETE FROM chains WHERE id = ?").run(id);
}

/**
 * A package's rows written, each number this archive's own, within the caller's transaction.
 * @param {Db} db @param {any[]} rows @param {Keys} keys
 * @param {{ projects: string[], paths?: (path: string, other?: any) => string, meta?: Record<string, any>, whole?: boolean, back?: boolean, works?: (string | null)[], me?: string }} o  `projects`:
 *   what each of the package's is here; `paths`: where a folder of the chats' stands here; `meta`: what is added to each
 *   one's own; `whole`: the archive is the package's own; `back`: a chat whose copy is here takes that copy's place; `me`: this machine's mark in the group (claim-sync.js)
 */
function writeRows(db, rows, { key, secretKey }, { projects, works = [], paths = (p) => p, meta: added = {}, whole = false, back = false, me = "" }) {
  /** @type {Map<string, import("node:sqlite").StatementSync>} */
  const made = new Map();
  /** @param {string} table @param {Record<string, any>} r */
  const insert = (table, r, or = "") => {
    const names = Object.keys(r);
    const sql = `INSERT ${or} INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`;
    const st = made.get(sql) ?? db.prepare(sql);
    made.set(sql, st);
    return Number(st.run(...names.map((n) => r[n])).lastInsertRowid);
  };
  // The compactions' numbers after the last one given, an undone row's too (archive.js `#nextCompactionId`), and the
  // turns', one after another: what names one is written before it is.
  const top = Number(db.prepare("SELECT MAX(id) AS id FROM compactions").get()?.id) || 0;
  let first = Math.max(top, Number(read(db.prepare("SELECT value FROM schema_meta WHERE key = 'compactionIdGiven'").get()?.value)) || 0);
  let before = Number(db.prepare("SELECT MAX(id) AS id FROM turns").get()?.id) || 0;
  const given = first;
  /** @typedef {{ chat: any, rows: any[], first: number, turns: number[], left: ReturnType<typeof leftHere>, indexed: number[] }} Coming */
  /** Each chat: its rows after its own (`chat`), the number its compactions begin at, its turns' numbers, and what of it was `left` here. @type {Map<string, Coming>} */
  const chats = new Map();
  /** @type {any[]} */
  const memories = [], shared = [];
  /** @type {Coming | null} */
  let at = null;
  for (const row of rows) {
    const [kind, r] = row;
    if (kind === "chat") {
      if (at) first = at.first + at.chat.marks;
      chats.set(String(r.id), (at = { chat: r, rows: [], first, turns: [], left: back ? leftHere(db, String(r.id), secretKey) : null, indexed: [] }));
    } else if (kind === "memory") memories.push(r);
    else if (kind === "withheld" || kind === "file") shared.push(row);
    else if (!at) throw refusal("DAMAGED", "the chat's package has no chat in it");
    else {
      at.rows.push(row);
      if (kind !== "turn") continue;
      const had = at.left?.turns.get(sameTurn(r));
      at.left?.turns.delete(sameTurn(r));
      at.turns.push(had ? Number(had.id) : ++before);
      if (had && had.user_hash === r.user_hash && had.final_hash === r.final_hash) at.indexed.push(Number(had.id));
    }
  }
  if (!at) throw refusal("DAMAGED", "the chat's package has no chat in it");
  if (at.first + at.chat.marks > given) db.prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('compactionIdGiven', ?)").run(JSON.stringify(at.first + at.chat.marks));
  const turnIn = (/** @type {any} */ chain, /** @type {any} */ place) => {
    return (Number.isSafeInteger(place) && chats.get(chain)?.turns[place - 1]) || null;
  };
  const refs = new Map([...chats].map(([id, c]) => [id, c.rows.flatMap(([kind, r]) => (kind === "ref" ? [r] : []))]));
  const sync = createClaimSync(db);
  const { at: memory, moved, stale } = writeMemories(db, memories, refs, { projects, turn: turnIn, paths, now: Date.now(), whole, wrote: (id, write) => sync.wrote(id, me, write) });
  for (const [id, c] of chats) if (c.left) dropCopy(db, id, c.indexed);
  // Between themselves they are tied as they came: a thread made a chat of its own there is no thread of theirs here.
  if (back) db.prepare("DELETE FROM links WHERE src IN (SELECT value FROM json_each(?1)) AND dst IN (SELECT value FROM json_each(?1))").run(JSON.stringify([...chats.keys()]));
  for (const [id, c] of chats) {
    // Said to the chats here, once, and to each that came (brain.js `chatArrived`).
    const told = { ...(moved.length && c === chats.values().next().value && { moved }), ...(stale.length && { stale }) };
    writeChat(id, c, Object.keys(told).length ? { ...added, arrived: { ...added.arrived, ...told } } : added);
  }
  for (const [kind, r] of shared) if (kind === "withheld") insert("withheld", r, "OR IGNORE");

  /** @param {string} id @param {Coming} c @param {Record<string, any>} added */
  function writeChat(id, { chat, rows, first, left }, added) {
    const { state, settings, meta, marks: _marks, since, project: of, ...chain } = chat;
    const project = projects[of];
    // One that worked in its project's own folder works beside it here (app/project-clone.js).
    const own = works[of] && !meta.cwd && !meta.tree?.worktree ? { cwd: works[of] } : null;
    const compaction = (/** @type {number} */ place) => first + place;
    const turn = (/** @type {any} */ place) => turnIn(id, place);
    const numbers = { compaction, turn, memory };
    const memoryId = (/** @type {unknown} */ ref) => (/^i[1-9]\d*$/.test(String(ref)) ? ((n) => (n == null ? null : `i${n}`))(memory(Number(String(ref).slice(1)))) : ref);
    /** A worker let run something here may again. @param {string} key @param {any} value */
    const granted = (key, value) => (key === "subagentThreads" && left?.grants.size && Array.isArray(value) ? value.map((t) => (left.grants.has(t?.id) ? { ...t, grants: left.grants.get(t.id) } : t)) : value);
    let turns = 0;
    const newest = rows.reduce((/** @type {any} */ last, [kind, r]) => (kind === "turn" && !(last?.n > r.n) ? r : last), null);
    // What its agent is told of it once (core/move-note.js), and after which of its turns it went.
    const went = added.machine && { machines: [...(meta.machines ?? []), { ...added.machine, turn: newest?.n ?? 0, start: newest ? startOf({ startedAt: newest.started_at, meta: newest.meta }) : undefined, from: { ...added.machine.from, cwd: meta.cwd ?? "" }, to: { ...added.machine.to, cwd: meta.cwd ? paths(meta.cwd) : (own?.cwd ?? "") } }] };

    // One of an outside session's (`cc:…`) that was taken in here too, as another chat, is known by its own id alone.
    const taken = chain.key != null && !!db.prepare("SELECT 1 FROM chains WHERE key = ?").get(chain.key);
    insert("chains", {
      ...chain, ...(taken && { key: `n:${id}` }), project_id: project, state_json: written(state),
      settings_json: written(cryptLayer(left ? layerBack(signedLayer(settings, left.layer), left.layer) : settings, secretKey, "seal")),
      meta_json: JSON.stringify({ ...metaFolders(metaRows(meta, numbers), paths), ...own, ...(since != null && { bySince: since }), ...(left?.allowed && { alwaysRun: left.allowed }), ...added, machine: undefined, ...went }),
    });
    for (const [kind, r] of rows) {
      if (kind === "ref") continue;
      else if (kind === "project") for (const name of r.names) insert("project_names", { project_id: project, name }, "OR IGNORE");
      else if (kind === "bulk") insert("chain_bulk", { chain_id: id, key: r.key, value: JSON.stringify(granted(r.key, bulkFolders(r.key, bulkRows(r.key, r.value, numbers), paths))) });
      else if (kind === "turn") {
        const { requests, work, meta: m, ...rest } = r;
        insert("turns", { id: turn(++turns), chain_id: id, ...rest, request_ids_json: written(requests), work_json: written(work), meta_json: written(turnFolders(turnRows(m, numbers), paths)) });
      } else if (kind === "compaction") {
        const { place, detail, ...rest } = r;
        insert("compactions", { id: compaction(place), chain_id: id, ...rest, detail_json: written(detail) });
      } else if (kind === "block") insert("blocks", { chain_id: id, ...r });
      else if (kind === "words") insert("local_texts", { chain_id: id, ...r });
      else if (kind === "prefix") {
        insert("loop_prefixes", { hash: r.hash, body: sealText(r.body, key) }, "OR IGNORE");
        insert("loop_pins", { chain_id: id, hash: r.hash });
      } else if (kind === "prompt") insert("last_prompts", { chain_id: id, window: r.window, fingerprint: sealText(JSON.stringify(promptRows(r.prompt, numbers)), key) });
      else if (kind === "span") insert("learning_spans", { chain_id: id, through_n: r.through_n, learned_n: r.learned_n, project_id: r.own ? project : null, cwd: r.cwd && paths(r.cwd), model: r.model });
      else if (kind === "letter") insert("letters", { id: r.id, from_chain: r.from, to_chain: r.to, at: r.at, words: r.words == null ? null : sealText(r.words, key), chars: r.chars }, "OR IGNORE");
      else if (kind === "link") insert("links", r, "OR IGNORE");
      else if (kind === "shown") {
        const { turn: place, ids, ids_json, ...rest } = r;
        const listed = read(ids_json);
        const shown = insert("injections", { chain_id: id, turn_id: turn(place), ...rest, ids_json: Array.isArray(listed) ? JSON.stringify(listed.flatMap((x) => memoryId(x) ?? [])) : ids_json });
        for (const [ref, used] of ids) {
          const memory_id = memoryId(ref);
          if (memory_id != null) insert("injection_ids", { injection_id: shown, memory_id, used }, "OR IGNORE");
        }
      } else if (kind === "outcome") {
        const { turn: place, ...rest } = r;
        insert("outcomes", { chain_id: id, turn_id: turn(place), ...rest });
      } else if (kind === "round") {
        const { turn: place, window, ...rest } = r;
        insert("round_changes", { chain_id: id, turn_id: turn(place), ...rest, place: paths(rest.place) });
        if (window) insert("round_windows", { turn_id: turn(place), seq: rest.seq, since: window[0], solo: window[1] });
      } else throw refusal("FORMAT", `the chat's package holds something this Filament does not know (${kind}): update both machines, then try again`);
    }
  }
}

/**
 * Staged chats put into the machine's own archive, which goes on being used: their messages a slice at a time, then
 * everything else in one transaction. Those there already as this same move put them are left as they are; those `back` on
 * the machine they left take the place of the copy kept there since.
 * @param {Db} db  the machine's archive, on a connection of the caller's own @param {string} staged  the staged archive's file
 * @param {Db} chat  the same, opened to read @param {Keys} keys
 * @param {{ ids: string[], projects: string[], works?: (string | null)[], paths?: (path: string) => string, meta?: Record<string, any>, there?: (meta: any) => boolean,
 *   back?: boolean, me?: string, rest?: (ms: number) => void }} o  `projects`: what each of the package's is here, `works`: the folder a chat of it works in where that is another; `there`: whether a chat of one's id
 *   was put here by this move; `rest` is told how long each write held the archive, and throws where the work is to stop
 * @returns {boolean}  whether they were put there now
 */
export function settleChats(db, staged, chat, keys, { ids, projects, works = [], paths, meta, there = () => false, back = false, me, rest = () => {} }) {
  const one = db.prepare("SELECT meta_json FROM chains WHERE id = ?");
  // Its first is there where this move put them there: a thread of it the person deleted since is not put back.
  const had = () => {
    const here = ids.map((id) => one.get(id)).filter((r) => r != null);
    if (!here.length) return false;
    if (here.every((r) => there(read(r.meta_json)))) return true;
    if (back) return false;
    throw refusal("THERE", "this machine has a chat of that id already");
  };
  if (had()) return false;
  db.prepare("ATTACH ? AS staged").run(staged);
  try {
    // A message kept cut here is made whole where the chat's own copy is.
    const put = db.prepare(`INSERT INTO main.messages (hash, role, kind, bytes, truncated, body, created_at)
      SELECT hash, role, kind, bytes, truncated, body, created_at FROM staged.messages WHERE rowid > ? AND rowid <= ?
      ON CONFLICT(hash) DO UPDATE SET truncated = 0, body = excluded.body WHERE messages.truncated = 1 AND excluded.truncated = 0`);
    const sizes = chat.prepare("SELECT rowid AS id, length(body) AS size FROM messages ORDER BY rowid");
    let from = 0, to = 0, size = 0;
    const slice = () => {
      if (to === from) return;
      const began = performance.now();
      put.run(from, to);
      rest(performance.now() - began);
      from = to;
      size = 0;
    };
    for (const r of sizes.iterate()) {
      to = Number(r.id);
      if ((size += Number(r.size)) >= SLICE_BYTES) slice();
    }
    slice();
  } finally {
    db.exec("DETACH staged");
  }
  const { chats, memories } = chatsOf(chat, ids, keys);
  const its = memories();
  const rows = [...chats.flatMap((c, i) => [...c.rows, ...its.refs[i]]), ...its.memories];
  for (const r of chat.prepare("SELECT anchor, entry, created_at FROM withheld ORDER BY anchor").all()) rows.push(["withheld", { ...r }]);
  // On the disk as it is committed, the messages before it with it: the source gives the chat up on this word.
  db.exec("PRAGMA synchronous=FULL");
  db.exec("BEGIN IMMEDIATE");
  try {
    if (had()) {
      db.exec("ROLLBACK");
      return false;
    }
    writeRows(db, rows, keys, { projects, works, paths, meta, back, me });
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw e;
  }
  return true;
}

/** An artifact's versions, as its record in a folder of them says. @param {string} dir @returns {any[]} */
const versionsIn = (dir) => {
  try {
    const { versions } = JSON.parse(readFileSync(join(dir, "artifact.json"), "utf8"));
    return Array.isArray(versions) ? versions : [];
  } catch {
    return [];
  }
};

/**
 * Staged chats' files put in this machine's stores: one there already stays, and an artifact there goes on from the
 * chats' own where that is the same one with more versions. Cut short, it is done again.
 * @param {string} staged @param {Store[]} stores @param {(path: string) => string} paths  where a folder of the chat's stands here
 * @param {{ back?: boolean }} [o]  `back`: its flows and notes are as they came to be there, whatever stands here of them
 * @returns {string[]}  the artifacts that stayed as they are here, though the
 *   chats' own went another way: another of that name, or the same one changed on both machines
 */
export function settleFiles(staged, stores, paths, { back = false } = {}) {
  /** @type {Map<string, boolean>} */
  const newer = new Map();
  /** @type {string[]} */
  const apart = [];
  // An artifact's record last: what it names is there by then.
  const files = filesOf(STORES.map((name) => ({ name, dir: join(staged, name) }))).sort((a, b) => Number(a.path.endsWith("/artifact.json")) - Number(b.path.endsWith("/artifact.json")));
  for (const f of files) {
    const store = stores.find((s) => s.name === f.store && (!s.under || f.path.startsWith(`${s.under}/`)) && (!s.file || s.file === f.path));
    if (!store) continue;
    const to = join(store.dir, ...f.path.slice(store.under ? store.under.length + 1 : 0).split("/"));
    if (f.store === "artifacts") {
      const name = f.path.split("/")[0];
      if (!newer.has(name)) {
        const mine = versionsIn(join(staged, "artifacts", name)), here = versionsIn(join(store.dir, name));
        const both = Math.min(mine.length, here.length);
        const same = isDeepStrictEqual(mine.slice(0, both), here.slice(0, both));
        newer.set(name, same && mine.length > here.length);
        if (!same) apart.push(name);
      }
      if (!newer.get(name)) continue;
    } else if (existsSync(to) && !(back && ["flows", "notes"].includes(f.store))) continue;
    mkdirSync(dirname(to), { recursive: true });
    // Its flows name the folders they work in. A file that does not read stays as it is: their store sets it aside.
    const flows = f.store === "flows" ? read(readFileSync(f.at, "utf8")) : null;
    if (flows) {
      const { atimeMs, mtimeMs } = statSync(f.at);
      writeWhole(to, Buffer.from(JSON.stringify(flowFolders(flows, paths))));
      utimesSync(to, atimeMs / 1000, mtimeMs / 1000);
    } else replaceFileSync(f.at, to);
  }
  return apart;
}

/**
 * A chat's turns put in the search index, one at a time, as the archive puts each as it is said (`#fts`): those not in
 * it yet, so one cut short goes on. A chat kept out of it stays out. @param {Db} db @param {string} id @param {Keys} keys @param {{ chars: number, rest?: (ms: number) => void }} o
 */
export function indexChat(db, id, { key }, { chars, rest = () => {} }) {
  if (db.prepare("SELECT json_extract(meta_json, '$.noIndex') AS off FROM chains WHERE id = ?").get(id)?.off) return;
  const message = db.prepare("SELECT body FROM messages WHERE hash = ?");
  const text = db.prepare("INSERT INTO fts_text (chain_id, turn_id, role, text) VALUES (?, ?, ?, ?)");
  const tri = db.prepare("INSERT INTO fts_tri (chain_id, turn_id, role, text) VALUES (?, ?, ?, ?)");
  const held = new Set(db.prepare("SELECT turn_id FROM fts_text WHERE chain_id = ?").all(id).map((r) => Number(r.turn_id)));
  for (const t of db.prepare("SELECT id, user_hash, final_hash FROM turns WHERE chain_id = ? ORDER BY n").all(id)) {
    if (held.has(Number(t.id))) continue;
    const said = [["user", t.user_hash], ["assistant", t.final_hash]].flatMap(([role, hash]) => {
      const r = hash ? message.get(hash) : null;
      let m = null;
      try {
        m = r && read(openText(/** @type {Uint8Array} */ (r.body), key));
      } catch {} // one this archive cannot open is not searched, as it is not read
      const words = m ? textOfMessage(withoutAskLine(m)).slice(0, chars) : "";
      return words ? [[id, t.id, role, words]] : [];
    });
    if (!said.length) continue;
    const began = performance.now();
    db.exec("BEGIN IMMEDIATE");
    for (const row of said) {
      text.run(.../** @type {any} */ (row));
      if (hasUnspaced(String(row[3]))) tri.run(.../** @type {any} */ (row));
    }
    db.exec("COMMIT");
    rest(performance.now() - began);
  }
}
