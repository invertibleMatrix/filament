// @ts-check
// What fills a coding agent's window now, and what each of its compactions left: for the Context popover and its page.
// Where the agent keeps each request in a session file of its own (Claude Code, Codex; files.js) that file is read, word
// for word as it was sent. For any other agent it is put together from what Filament knows: its own log of what it put in
// (services/memory/given-log.js), the chat's messages since the agent last compacted, and what the agent's own part was
// measured at — and what is left of the agent's count is said as not itemised. Sizes are estimates, brought to the
// agent's own count where it gave one.
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { agentHomeVar, agentKey, agentLaunchEnv } from "../../core/catalogues.js";
import { textOfMessage } from "../../core/messages.js";
import { estimateTokens } from "../../core/tokens.js";
import { rolloutOf } from "../../files/codex-home.js";
import { readsWindow, sessionFile } from "./files.js";
import { rowLabel } from "./log.js";
import { firstWords } from "./pieces.js";
/** @typedef {import("./pieces.js").Piece} Piece */
/** @typedef {import("./pieces.js").Part} Part */
/** @typedef {import("../../services/memory/given-log.js").GivenRow} GivenRow */

/**
 * @typedef {{ at: number, turn: number | null, trigger: string, before: number, after: number, first: Piece[], filament: Piece[] }} Cut
 *   one compaction of the agent's: when, in which turn, what it held before and after, what its first request after it
 *   held, and what Filament put in since
 * @typedef {{
 *   agent: string, source: "file" | "log", at: number, held: number, parts: { part: Part | "rest", tokens: number, n: number }[],
 *   cuts: number, more: boolean, last: { at: number, turn: number | null, trigger: string, before: number, after: number, back: number, summary: number } | null,
 *   pieces?: (Piece & { turn?: number | null })[], stretches?: Cut[] }} WindowNow
 */

/** The parts in the order they are drawn. @type {readonly Part[]} */
export const PART_ORDER = Object.freeze(["own", "tools", "files", "filament", "mcp", "summary", "person", "agent", "thinking", "work"]);
/** Session files read at a time: the chats a person has open. */
const FILES = 6;
/** The compactions told whole unless every one is asked for: a page beside the chat reads again as its agent works. */
const NEWEST = 2;
/** How far an estimate may stand from the agent's own count and still be brought to it: past it the rest is said apart. */
const NEAR = Object.freeze([0.55, 1.8]);

/** Claude Code's session file: in one of its projects' folders, by its id. @param {string} home @param {string} session */
async function claudeFile(home, session) {
  const root = join(home, "projects");
  for (const dir of await readdir(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    if ((await readdir(join(root, dir.name))).includes(`${session}.jsonl`)) return join(root, dir.name, `${session}.jsonl`);
  }
  return null;
}

/** The pieces' sizes brought to what the agent counted, where they stand near it. @template {Piece} P @param {P[]} pieces @param {number} held @returns {{ pieces: P[], by: number }} */
function broughtTo(pieces, held) {
  const sum = pieces.reduce((n, p) => n + p.tokens, 0);
  const by = sum && held ? held / sum : 1;
  if (by < NEAR[0] || by > NEAR[1]) return { pieces, by: 1 };
  return { pieces: pieces.map((p) => ({ ...p, tokens: Math.round(p.tokens * by) })), by };
}

/** @param {readonly Piece[]} pieces @param {number} held */
function partsOf(pieces, held) {
  const out = PART_ORDER.map((part) => {
    const of = pieces.filter((p) => p.part === part);
    return { part: /** @type {Part | "rest"} */ (part), tokens: of.reduce((n, p) => n + p.tokens, 0), n: of.length };
  }).filter((p) => p.tokens > 0);
  const rest = held - out.reduce((n, p) => n + p.tokens, 0);
  // What rounding leaves is no part of its own.
  if (rest > held * 0.02) out.push({ part: "rest", tokens: rest, n: 0 });
  return out;
}

/**
 * @param {{
 *   archive: () => any,
 *   upstream: (id: string) => any,
 *   records: (chainId: string) => any[],
 *   former?: (up: any) => readonly string[],
 *   env?: NodeJS.ProcessEnv,
 * }} o  `upstream`: an upstream as the settings hold it; `records`: a chat's requests the log still holds, the oldest first;
 *   `former`: the folders a Codex account ran in before the one it has now, where a thread stands until it is next opened
 */
export function createAgentWindows({ archive, upstream, records, former = () => [], env = process.env }) {
  /** @type {Map<string, { file: ReturnType<typeof sessionFile>, chain: string }>} */
  const files = new Map();
  /** What the log says was put in, for the reader to tell Filament's words by. @type {Map<string, { head: number, mine: import("./pieces.js").Mine }>} */
  const known = new Map();

  /** The agent's session the chat last ran in: by the log, else by the newest request that names one. @param {string} chain */
  const sessionOf = (chain) => {
    const row = archive().given.newest(chain);
    if (row?.session && row.upstream) return { session: row.session, upstream: row.upstream };
    const rec = records(chain).findLast((r) => r?.acp?.sessionId);
    return rec ? { session: String(rec.acp.sessionId), upstream: String(rec.upstream || rec.upstreamId || "") } : null;
  };
  /** @param {string} chain @returns {import("./pieces.js").Mine} */
  const mineOf = (chain) => {
    /** @type {import("./pieces.js").Mine} */
    const mine = (text) => {
      const log = archive().given;
      const head = log.head(chain);
      let k = known.get(chain);
      if (!k || k.head !== head) {
        /** @type {Map<string, { text: string, label: string, back?: boolean }>} */
        const words = new Map();
        const rows = /** @type {GivenRow[]} */ (log.of(chain));
        for (const r of rows.slice(-1500)) if (r.hash && !words.has(r.hash)) words.set(r.hash, { text: log.text(r.hash) || "", label: rowLabel(r), ...(r.what === "back" ? { back: true } : {}) });
        // One in a tag of Filament's says itself whose it is.
        const list = [...words.values()].filter((w) => w.text.length > 20 && !w.text.startsWith("<filament-"));
        k = { head, mine: (t) => list.flatMap((w) => { const from = t.indexOf(w.text); return from < 0 ? [] : [{ from, to: from + w.text.length, label: w.label, ...(w.back ? { back: true } : {}) }]; }) };
        known.set(chain, k);
        if (known.size > FILES) known.delete(/** @type {string} */ (known.keys().next().value));
        mine.since = rows[0]?.at;
      }
      return k.mine(text);
    };
    return mine;
  };

  /** The chat's agent's session file, opened once and kept for as long as few others are asked for. @param {string} chain */
  async function fileOf(chain) {
    const at = sessionOf(chain);
    const up = at ? upstream(at.upstream) : null;
    const agent = up ? agentKey(up) : null;
    if (!at || !readsWindow(agent)) return null;
    const homeVar = agentHomeVar(up);
    const home = (homeVar && String(agentLaunchEnv(up)[homeVar] || env[homeVar] || "").trim()) || join(homedir(), agent === "codex" ? ".codex" : ".claude");
    for (const dir of [home, ...(agent === "codex" ? former(up) : [])]) {
      const key = `${dir}\n${at.session}`;
      const had = files.get(key);
      if (had) {
        files.delete(key);
        files.set(key, had);
        return { ...had, agent, up };
      }
      const path = await (agent === "codex" ? rolloutOf(join(dir, "sessions"), at.session) : claudeFile(dir, at.session)).catch(() => null);
      if (!path) continue;
      const it = { chain, file: sessionFile(path, { agent, whose: `${titleOf(up)}'s`, mine: mineOf(chain) }) };
      files.set(key, it);
      if (files.size > FILES) files.delete(/** @type {string} */ (files.keys().next().value));
      return { ...it, agent, up };
    }
    return null;
  }

  /** @param {string} chain @param {readonly { n: number, at: number }[]} turns @returns {(at: number | undefined) => number | null} */
  const turnAt = (chain, turns) => (at) => (at ? (turns.findLast((t) => t.at <= at + 1000)?.n ?? null) : null);

  /** From the agent's own file. @param {string} chain @param {{ full: boolean, all: boolean }} o @returns {Promise<WindowNow | null>} */
  async function fromFile(chain, { full, all }) {
    const it = await fileOf(chain);
    if (!it) return null;
    await it.file.refresh();
    const now = it.file.window();
    if (!now?.pieces.length) return null;
    const held = now.held || 0;
    const brought = broughtTo(now.pieces, held);
    const stretches = await it.file.stretches({ all: full && all });
    const turn = turnAt(chain, archive().given.turnTimes(chain));
    const cuts = stretches.filter((s) => s.before > 0);
    const told = all ? cuts : cuts.slice(-NEWEST);
    /** @param {(typeof stretches)[number]} s @returns {Cut} */
    const cutOf = (s) => {
      const size = s.counted || s.after;
      const { pieces: first, by } = broughtTo(s.first, size);
      const inFirst = new Set(s.first);
      const near = (/** @type {Piece[]} */ list) => list.map((p) => ({ ...p, tokens: Math.round(p.tokens * (by === 1 ? brought.by : by)), turn: turn(p.at) }));
      return { at: s.at, turn: turn(s.at), trigger: s.trigger, before: s.before, after: size, first, filament: near(s.filament.filter((p) => !inFirst.has(p))) };
    };
    const last = cuts.at(-1);
    const lastCut = last ? cutOf(last) : null;
    return {
      agent: titleOf(it.up), source: "file", at: now.at, held: held || brought.pieces.reduce((n, p) => n + p.tokens, 0), parts: partsOf(brought.pieces, held),
      cuts: cuts.length, more: it.file.more() || told.length < cuts.length,
      last: lastCut ? lastOf(lastCut) : null,
      ...(full ? { pieces: brought.pieces.map((p) => (p.part === "filament" ? { ...p, turn: turn(p.at) } : p)), stretches: told.map(cutOf) } : {}),
    };
  }

  /** From Filament's own log, for an agent whose session file is not read. @param {string} chain @param {{ full: boolean, all: boolean }} o @returns {Promise<WindowNow | null>} */
  async function fromLog(chain, { full, all }) {
    const at = sessionOf(chain);
    const log = archive().given;
    const rows = /** @type {GivenRow[]} */ (log.of(chain)).filter((r) => !at || r.session === at.session || r.way === "tail");
    const facts = archive().getTurns(chain, { last: 20 }).findLast((/** @type {any} */ t) => Number(t.meta?.facts?.context?.held) > 0)?.meta.facts.context || null;
    if (!at || (!rows.length && !facts)) return null;
    const turns = log.turnTimes(chain);
    const turn = turnAt(chain, turns);
    const marks = rows.filter((r) => r.way === "compaction");
    const since = marks.at(-1);
    /** @param {GivenRow} r @returns {Piece & { turn?: number | null }} */
    const pieceOf = (r) => ({ part: "filament", label: rowLabel(r), tokens: r.tokens, at: r.at, turn: r.turn ?? turn(r.at), ...(r.hash ? { ref: `g${r.id}`, says: firstWords(log.text(r.hash) || "") } : {}), ...(r.what === "back" ? { back: true } : {}) });
    // What its system channel took stands through its compactions; the newest of each block is what it holds.
    const standing = new Map(rows.filter((r) => r.way === "system").map((r) => [r.what, r]));
    const said = rows.filter((r) => r.way !== "system" && r.way !== "compaction" && r.way !== "copy" && (!since || r.id > since.id));
    const copy = since ? null : rows.findLast((r) => r.way === "copy") || null;
    /** @type {Piece[]} */
    const pieces = [];
    const own = Number(facts?.own) || 0;
    if (own) pieces.push({ part: "own", label: `${titleOf(upstream(at.upstream))}'s own instructions, tools and files`, tokens: own });
    pieces.push(...[...standing.values()].map(pieceOf));
    const summary = since ? archive().getCompactions(chain).findLast((/** @type {any} */ c) => c.method === "own" && c.text) : null;
    if (summary) pieces.push({ part: "summary", label: "Its summary of the earlier turns", tokens: estimateTokens(summary.text), says: firstWords(summary.text), at: since?.at });
    if (copy) pieces.push({ part: "summary", label: rowLabel(copy), tokens: copy.tokens, at: copy.at });
    pieces.push(...said.map(pieceOf));
    const from = (since || copy)?.turn ?? turn((since || copy)?.at) ?? 1;
    pieces.push(...messagesSince(archive(), chain, from));
    const held = Number(facts?.held) || 0;
    const sum = pieces.reduce((n, p) => n + p.tokens, 0);
    const brought = sum > held && held ? broughtTo(pieces, held).pieces : pieces;
    /** @param {GivenRow} m @param {number} i @returns {Cut} */
    const cutOf = (m, i) => ({
      at: m.at, turn: m.turn ?? turn(m.at), trigger: m.detail?.manual ? "manual" : "auto", before: Number(m.detail?.before) || 0, after: Number(m.detail?.after) || 0, first: [],
      filament: rows.filter((r) => r.id > m.id && r.id < (marks[i + 1]?.id ?? Infinity) && r.way !== "compaction").map(pieceOf),
    });
    const cuts = marks.map(cutOf);
    return {
      agent: titleOf(upstream(at.upstream)), source: "log", at: rows.at(-1)?.at || 0, held: held || sum, parts: partsOf(brought, held), cuts: cuts.length, more: !all && cuts.length > NEWEST,
      last: cuts.length ? lastOf(/** @type {Cut} */ (cuts.at(-1))) : null,
      ...(full ? { pieces: brought, stretches: all ? cuts : cuts.slice(-NEWEST) } : {}),
    };
  }

  return {
    /** The window now; null for a chat no coding agent ran, or one nothing is known of. @param {string} chain @param {{ full?: boolean, all?: boolean }} [o] */
    async now(chain, { full = false, all = false } = {}) {
      return (await fromFile(chain, { full, all }).catch(() => null)) || fromLog(chain, { full, all });
    },
    /** A piece's words. @param {string} chain @param {string} ref @returns {Promise<string | null>} */
    async words(chain, ref) {
      if (/^g\d+$/.test(ref)) return archive().given.words(chain, Number(ref.slice(1)));
      return (await fileOf(chain))?.file.words(ref) ?? null;
    },
  };
}

/** @param {any} up */
const titleOf = (up) => String(up?.name || up?.id || "The agent").replace(/ \(agent via ACP\)$/, "").replace(/ \(.*\)$/, "");
/** @param {Cut} c */
const lastOf = (c) => ({
  at: c.at, turn: c.turn, trigger: c.trigger, before: c.before, after: c.after,
  back: [...c.first, ...c.filament].filter((p) => p.back).reduce((n, p) => n + p.tokens, 0),
  summary: c.first.filter((p) => p.part === "summary").reduce((n, p) => n + p.tokens, 0),
});

/** The chat's messages from a turn on, weighed by whose they are. @param {any} archive @param {string} chain @param {number} from @returns {Piece[]} */
function messagesSince(archive, chain, from) {
  const by = { person: 0, agent: 0, thinking: 0, work: 0 };
  for (const t of archive.turnBodies(chain, { from, open: "all" })) {
    if (t.user) by.person += estimateTokens(textOfMessage(t.user));
    for (const m of [...(t.work || []), ...(t.final ? [t.final] : [])])
      for (const b of Array.isArray(m?.content) ? m.content : [{ type: "text", text: String(m?.content || "") }]) {
        // What stands among its work as text of the person's side is Filament's, which the log counts, or the person's
        // word as it worked.
        if (b?.type === "text" && m.role === "assistant") by.agent += estimateTokens(String(b.text || ""));
        else if (b?.type === "thinking") by.thinking += estimateTokens(String(b.thinking || ""));
        else if (b?.type === "tool_use") by.work += estimateTokens(JSON.stringify(b.input ?? {}));
        else if (b?.type === "tool_result") by.work += estimateTokens(typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? ""));
      }
  }
  /** @type {[Part, string][]} */
  const labels = [["person", "Your messages"], ["agent", "Its answers"], ["thinking", "Its thinking"], ["work", "Tool calls and results"]];
  return labels.flatMap(([part, label]) => (by[/** @type {keyof typeof by} */ (part)] ? [{ part, label, tokens: by[/** @type {keyof typeof by} */ (part)] }] : []));
}
