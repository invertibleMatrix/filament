// @ts-check
// What a website's visitor may ask of the admin API (guards.js `whoIs` kind `guest`; services/embed.js): one table of
// rows, each with whose chat it is about, the query names and body fields it takes, and what of its answer is theirs.
// A row the table does not name is answered as an address that is not there, so a row added to the API is no visitor's
// until it is named here. An answer is read whole and its named fields sent on (`answerGuest`): one that gains a field
// hands a visitor nothing new.
import { StringDecoder } from "node:string_decoder";
import { modelUnsaid } from "../../adapters/agents/asks.js";
import { sendJson } from "../../app/pipeline/respond.js";
import { UNREAD_VISITOR, visitOpens, visitorOf } from "../../services/embed.js";
import { isFilamentText } from "../../services/memory/brain.js";
import { READ_ONLY_WORDS, placeOf, tabOf } from "../../services/session-writers.js";
import { plainBlock, protoKeyIn } from "./remote.js";

/** @typedef {import("../../services/embed.js").Visit} Visit */
/** The largest body a visitor's request carries: a message with its pictures and documents. */
export const GUEST_BODY_BYTES = 32 * 1024 * 1024;

/**
 * What a row's answer is shaped with. `opens`: whether the visit opens a chat; `full`: a ticket may open this Filament whole.
 * @typedef {{ visit: Visit, version: string, full: () => boolean, opens: (chat: unknown) => boolean }} GuestAt
 */
/**
 * @typedef {object} GuestRow
 * @property {(o: GuestAt) => unknown} [instead]  the answer, the row itself never run
 * @property {(answer: any, o: GuestAt) => unknown} [answer]  what of the row's JSON is the visitor's
 * @property {"events" | "stream" | "picture"} [sends]  the row writes by itself: the feed (`guestFeed`), a turn's stream, a picture's bytes
 * @property {readonly string[]} [query]  the query names it takes
 * @property {Readonly<Record<string, (v: any, o: GuestAt) => boolean>>} [body]  the fields a write takes, each with what holds of it
 * @property {(b: any, o: GuestAt) => any} [as]  the body the row is handed
 * @property {(q: URLSearchParams, o: GuestAt) => URLSearchParams} [asks]  the query the row is handed
 */

/** @param {any} v @param {readonly string[]} keys */
const pick = (v, keys) => {
  /** @type {Record<string, unknown>} */
  const out = {};
  if (v && typeof v === "object") for (const k of keys) if (Object.hasOwn(v, k)) out[k] = v[k];
  return out;
};
/** What no visitor is told beside their chat: which model answers, on whose account, and what it takes and costs. */
const OURS = new Set([
  "model", "models", "effort", "provider", "upstream", "upstreamModel", "seat", "context", "tokensIn", "tokensOut", "inputTokens", "outputTokens",
  "spentUsd", "costUsd", "childCostUsd", "spent", "learnedRuns",
]);
/** What a visitor is told of a turn, a call or a sub-agent that failed: what failed, where and why is the owner's, on the Requests page and in the log. */
export const GUEST_FAILED = "The agent could not finish this. Try again in a moment.";
const BUSY = "the model is busy: Filament tries again";
/** @param {any} v */
const lessOurs = (v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !OURS.has(k))) : v);
const text = (/** @type {unknown} */ v) => typeof v === "string";
const short = (/** @type {unknown} */ v) => typeof v === "string" && v.length <= 200;
const flag = (/** @type {unknown} */ v) => typeof v === "boolean";
const any = () => true;
/** A press on a permission's card: a visit whose ticket lets it answer one. @param {any} v @param {GuestAt} at */
const approves = (v, { visit }) => flag(v) && visit.approve;
/** A message's words, or its blocks: words, and a picture or a document carried whole. */
export const plainContent = (/** @type {unknown} */ v) => (typeof v === "string" ? !!v.trim() : Array.isArray(v) && v.length > 0 && v.length <= 100 && v.every(plainBlock));

/** Filament's own words to the model beside a person's, which open with its mark or stand in its tags. @param {any} b */
const filaments = (b) => b?.type === "text" && (isFilamentText(b.text) || /^\s*<filament-context\b/.test(String(b.text ?? "")));
/** A message of the chat's as its visitor wrote it. @param {any} m */
const said = (m) => (Array.isArray(m?.content) ? { role: m.role, content: m.content.filter((/** @type {any} */ b) => !filaments(b)) } : pick(m, ["role", "content"]));
/** A turn's work, Filament's own words among its results left out. @param {any} work */
const worked = (work) => (Array.isArray(work) ? work.map((m) => (m?.role === "user" ? said(m) : m)) : work);

const TURN = Object.freeze([
  "n", "turnId", "startedAt", "endedAt", "requestIds", "sends", "run", "workCount", "tally", "tools", "opens", "final", "open", "visuals", "by", "resumed",
  "woke", "cutOff", "failed", "stopped", "notice", "resumes", "command", "client", "window", "engine",
]);
/** @param {any} t */
const turnOf = (t) => ({
  ...pick(t, TURN),
  user: said(t?.user),
  ...(Object.hasOwn(t || {}, "work") ? { work: worked(t.work) } : {}),
  ...(t?.failed ? { failed: { ...pick(t.failed, ["text"]), cause: GUEST_FAILED, failure: { head: GUEST_FAILED, more: "" } } } : {}),
  facts: { ...pick(t?.facts, ["v", "startedAt", "endedAt", "stopReason"]), ...(t?.facts?.error ? { error: GUEST_FAILED } : {}) },
});
/** An ask as a visitor reads it. @param {any} ask */
const askOf = (ask) => {
  if (!ask?.form) return ask;
  const form = modelUnsaid(ask.form);
  return { ...ask, form, ...(form !== ask.form && ask.options?.length ? { options: form.questions?.[0]?.choices || [] } : {}) };
};
const TRANSCRIPT = Object.freeze([
  "chainId", "title", "kind", "total", "version", "written", "ids", "runs", "subagentSent", "subagentHeld", "visuals", "paused", "live", "commands", "comeBack", "compacting",
]);
const CHAT_ROW = Object.freeze(["id", "kind", "title", "preview", "when", "lastAt", "created", "turns", "archived", "unread", "pinned", "state"]);

/** What of a run's log a visitor's page is sent: what its chat shows, never what Filament told the model or weighed. */
export const GUEST_RUN_EVENTS = Object.freeze([
  "run-start", "run-end", "turn-state", "round-start", "round-text", "round-thinking", "round-writing", "round-written", "thinking", "thought", "text", "step",
  "tool-start", "tool-end", "tool-output", "tool-errors", "note", "steer", "steer-read", "steer-unread", "steer-return", "steer-sent", "steer-edit", "steer-drop",
  "ask", "ask-end", "ask-handed", "question-over", "plan", "graph", "visual", "visual-writing", "image", "waiting", "notice", "compacting", "compaction", "shell-exit", "commands",
  "subagent", "subagent-start", "subagent-end", "subagent-run", "subagent-words", "subagent-tool-start", "subagent-tool-end", "subagent-tool-errors", "subagent-report",
  "subagent-ask", "subagent-ask-end", "subagent-plan", "force-stop",
]);
const runEvents = new Set(GUEST_RUN_EVENTS);
const RUN = Object.freeze(["id", "kind", "parentId", "startedAt", "endedAt", "status", "events", "firstAvailable", "persisted"]);
const RUN_META = Object.freeze(["chain", "session", "steerImages", "subagent"]);
/** A run as its visitor reads it. @param {any} run */
export const guestRun = (run) => (run ? { ...pick(run, RUN), meta: pick(run.meta, RUN_META) } : run);
const EVENT = Object.freeze(["type", "n", "ts", "round"]);
/** The events whose words may name a model, a provider or a folder of ours, by the fields of each that are the visitor's. @type {Readonly<Record<string, readonly string[]>>} */
const EVENT_FIELDS = Object.freeze({
  "run-end": ["status"],
  "turn-state": ["from", "to", "why", "woke"],
  compacting: ["own", "earlier", "together", "exchanges", "chars"],
  compaction: ["own", "earlier", "manual", "instant", "fromRound", "toRound", "fromTurn", "toTurn", "method", "result", "together", "ms"],
  "subagent-end": ["parent", "agentId", "status", "ok", "ms", "rounds", "toolCalls", "report", "reportCut"],
});
/** An event of a run as its visitor reads it, null for one that is not theirs. @param {any} e */
export function guestEvent(e) {
  if (!runEvents.has(e?.type)) return null;
  const fields = Object.hasOwn(EVENT_FIELDS, e.type) ? EVENT_FIELDS[e.type] : null;
  /** @type {any} */
  const out = fields ? pick(e, [...EVENT, ...fields]) : lessOurs(e);
  if (e.type === "run-start") {
    delete out.title;
    out.meta = pick(e.meta, RUN_META);
  } else if (e.type === "run-end") out.summary = { ...pick(e.summary, ["rounds", "toolCalls", "textBlocks", "forced", "stopReason", "notesRide", "unanswered", "unreadSteer"]), ...(e.summary?.error ? { error: GUEST_FAILED } : {}) };
  else if (e.type === "turn-state") {
    if (e.retry || e.queue) out.why = BUSY;
    else if (e.to === "failed") out.why = GUEST_FAILED;
    else if (e.to === "sent") out.why = "the agent is working";
    if (e.retry) out.retry = pick(e.retry, ["waitMs", "next", "of"]);
  } else if (e.type === "ask") Object.assign(out, askOf(out));
  else if (e.type === "subagent-end" && e.error) out.error = GUEST_FAILED;
  return out;
}

const SUBAGENT = Object.freeze([
  "id", "chainId", "origin", "may", "asked", "engine", "team", "card", "task", "review", "list", "waiting", "description", "view", "running", "changes", "start", "background", "pause", "aside",
  "restored", "detached", "work", "status", "questions", "checked", "startedAt", "endedAt", "runId", "opening",
]);
const EXCHANGE = Object.freeze([
  "unread", "prompt", "promptHead", "reportHead", "description", "by", "runId", "status", "startedAt", "endedAt", "delivery", "pictures", "files", "handed", "caughtUp", "bounce", "drew",
  "made", "sentIn", "report", "rounds", "toolCalls", "ms",
]);
/** How one goes now: a wait for its model says no provider's name. @param {any} p */
const progressOf = (p) => (p ? { ...lessOurs(p), ...(p.wait ? { wait: BUSY } : {}) } : p);
/** One of its exchanges, or an agent of a coding agent's own. @param {any} x @param {readonly string[]} [fields] */
const endedOf = (x, fields) => ({ ...(fields ? pick(x, fields) : lessOurs(x)), ...(x?.error ? { error: GUEST_FAILED } : {}) });
/** A sub-agent of a chat's as its visitor reads it. @param {any} sa */
const subagentOf = (sa) =>
  sa && {
    ...pick(sa, SUBAGENT),
    ...(sa.team ? { team: pick(sa.team, ["key", "name", "role", "place"]) } : {}),
    ...(sa.work ? { work: Object.fromEntries(Object.entries(sa.work).filter(([k]) => k !== "folder" && k !== "error" && k !== "members")) } : {}),
    progress: progressOf(sa.progress),
    exchanges: (sa.exchanges || []).map((/** @type {any} */ x) => endedOf(x, EXCHANGE)),
  };

/** How many chats a list of theirs holds at most: as many as its row reads by their ids. */
const LIST_MOST = 100;

/** The feed's messages a visitor hears of a chat of theirs, each with the fields left out of it. @type {Readonly<Record<string, readonly string[]>>} */
const FEED = Object.freeze({
  turn: [], ask: [], "run-moved": [], subagent: [], "subagent-progress": [], "subagent-read": [], "subagent-envelopes": [], "subagent-carried": [], graph: [],
  "compaction-progress": [], commands: [], "come-back": [], "wake-again": [], writer: ["where"], "sessions-moved": [],
});
/**
 * A message of the events feed as a visitor hears it, null for one that is none of theirs: of the kinds FEED names, about
 * a chat their visit opens.
 * @param {any} m @param {(chat: unknown) => boolean} opens
 */
export function guestFeed(m, opens) {
  const less = Object.hasOwn(FEED, String(m?.type)) ? FEED[m.type] : null;
  if (!less) return null;
  if (Array.isArray(m.chainIds)) {
    const chainIds = m.chainIds.filter(opens);
    return chainIds.length ? { type: m.type, chainIds } : null;
  }
  if (!opens(m.chainId ?? m.chain)) return null;
  if (m.type === "subagent-progress") return { ...m, progress: progressOf(m.progress) };
  return less.length ? Object.fromEntries(Object.entries(m).filter(([k]) => !less.includes(k))) : m;
}

/** The answer to a question, never a press. */
const ANSWER = Object.freeze({ choice: short, words: text, outcome: short, answers: any, reason: text, stream: flag });

/** Each row of the admin API a visitor may ask, by its method and pattern. @type {Readonly<Record<string, GuestRow>>} */
export const GUEST_ROUTES = Object.freeze({
  // Who they are here, and what the page may offer them.
  "GET /state": {
    instead: ({ visit, version, full }) => ({
      version, viewer: "guest", device: null,
      guest: { name: visit.name, site: visit.site, view: visit.view, chats: visit.chats, starts: visit.folder !== null, approves: visit.approve, full: full(), until: visit.until },
    }),
  },
  // `visit`, `who`: whose page it is, which the door read.
  "GET /events": { sends: "events", query: ["tab", "only", "visit", "who"] },
  // Their chats alone, whatever is asked.
  "GET /memory/sessions": {
    query: ["limit", "offset", "archived", "kind", "ids"],
    answer: (a, { opens }) => ({ sessions: (a?.sessions || []).filter((/** @type {any} */ s) => opens(s?.id)).map((/** @type {any} */ s) => pick(s, CHAT_ROW)) }),
  },
  // A chat of theirs begun: where, and as what, the ticket and this Filament say.
  "POST /sessions": { body: {}, as: (_b, { visit }) => ({ cwd: visit.folder, autoTitle: true }), answer: (a) => pick(a, ["id", "kind", "title"]) },
  "GET /sessions/:id": {
    query: ["open"],
    answer: (a) => ({ identity: pick(a?.identity, ["chainId", "title", "startedAt", "lastAt", "live", "turns", "openTurn"]), inForce: pick(a?.inForce, ["archived", "unread"]) }),
  },
  "GET /sessions/:id/live-state": { query: ["after"], answer: (a) => pick(a, ["live", "next", "archived"]) },
  "GET /sessions/:id/transcript": {
    query: ["since", "limit", "work", "written"],
    answer: (a) => ({ ...pick(a, TRANSCRIPT), turns: (a?.turns || []).map(turnOf), boundaries: (a?.boundaries || []).map((/** @type {any} */ b) => pick(b, ["n", "at", "turn", "kind", "id"])) }),
  },
  "GET /sessions/:id/turns/:n/work": { query: ["from"], answer: (a) => ({ ...pick(a, ["n", "total", "from", "next"]), work: worked(a?.work) }) },
  "GET /sessions/:id/turns/:n/calls/:call/result": { answer: (a) => a },
  "GET /sessions/:id/turns/:n/calls/:call/change": { answer: (a) => a },
  "GET /sessions/:id/turns/:n/visuals/:vid": { answer: (a) => a },
  "GET /sessions/:id/visuals/:vid": { answer: (a) => a },
  "GET /sessions/:id/subagents": { query: ["heads", "since"], answer: (a) => ({ ...pick(a, ["chainId", "version", "since", "ids", "queued", "envelopes", "limit"]), own: (a?.own || []).map((/** @type {any} */ x) => endedOf(x)), subagents: (a?.subagents || []).map(subagentOf) }) },
  "GET /sessions/:id/subagents/:sid": { query: ["card"], answer: (a) => ({ subagent: subagentOf(a?.subagent) }) },
  "GET /sessions/:id/subagents/:sid/calls/:call/change": { answer: (a) => a },
  "GET /sessions/:id/asks": { answer: (a) => ({ ...pick(a, ["chainId"]), asks: (a?.asks || []).map(askOf) }) },
  "GET /runs/:id": { answer: (a) => ({ run: guestRun(a?.run) }) },
  "GET /runs/:id/events": {
    query: ["since", "limit", "graphs", "calls"],
    answer: (a) => ({ run: guestRun(a?.run), events: (a?.events || []).map(guestEvent).filter(Boolean), ...pick(a, ["firstAvailable", "gap"]) }),
  },
  // Named by its own content: whoever names one had it.
  "GET /runs/images/:ref": { sends: "picture" },
  // Their message, and what they say while a turn runs. Never a setting, a chat command, nor a turn of Filament's, and a
  // press only where the visit may answer one. Their run's events reach them apart from the reply (`guestEvent`).
  "POST /sessions/:id/turns": {
    sends: "stream",
    body: { content: plainContent, stream: flag, sendId: short, sendAsIs: flag, runEvents: flag, allow: approves, card: short },
    as: ({ runEvents: _runEvents, ...b }) => b,
  },
  "POST /sessions/:id/stop": { body: {}, as: () => ({}), answer: (a) => pick(a, ["ok", "stopped"]) },
  "POST /sessions/:id/asks/:ask/answer": {
    sends: "stream",
    body: { ...ANSWER, allow: approves },
    answer: (a) => pick(a, ["ok", "id"]),
  },
  "POST /runs/:id/steer": {
    body: { kind: (v) => v === "note" || v === "stop", text, images: any, interrupt: flag },
    as: (b) => pick(b, ["kind", "text", "images", "interrupt"]),
    answer: (a) => pick(a, ["ok", "message", "queued"]),
  },
  "PATCH /runs/:id/steer/:sid": { body: { text }, answer: (a) => pick(a, ["ok", "message"]) },
  "DELETE /runs/:id/steer/:sid": { body: {}, answer: (a) => pick(a, ["ok", "message"]) },
  // Which of their windows writes the chat.
  "PUT /tabs/open": {
    body: { chainId: (v, { opens }) => v === null || opens(v), take: flag, peek: flag, hidden: flag, awayMs: any, leftMs: any },
    answer: (a) => pick(a, ["chainId", "writer", "you"]),
  },
});

/** What of a refusal's body a visitor is told, whichever row refused. */
const REFUSED = Object.freeze(["error", "readOnly", "busy", "sent", "asking", "restarting", "gone"]);

/** An address that is not there, in the words any unknown one is answered with. @param {string} method @param {string} path */
const notThere = (method, path) => ({ status: 404, error: `unknown admin endpoint ${method} ${path}` });

/** The feed as a visitor's page hears it. @param {Visit} visit @param {any} archive */
export const guestHears = (visit, archive) => {
  const opens = opener(visit, archive);
  return (/** @type {any} */ m) => guestFeed(m, opens);
};

/**
 * How a visitor's request goes on: refused, answered here, or handed to its row with the body and the query that row
 * may see.
 * @param {{ req: import("node:http").IncomingMessage, method: string, path: string, m: { pattern: string, params: Record<string, string> } | null, url: URL, json: () => Promise<any> }} r
 * @param {{ visit: Visit, version: string, full?: () => boolean, archive: any, runs: any, mayStart?: () => boolean, writers?: import("../../services/session-writers.js").SessionWriters | null }} o
 * @returns {Promise<{ status: number, error: string } | { row: GuestRow, at: GuestAt, done: unknown } | { row: GuestRow, at: GuestAt, url: URL, json: () => Promise<any> }>}
 */
export async function guestRequest({ req, method, path, m, url, json }, { visit, version, full = () => false, archive, runs, mayStart = () => true, writers = null }) {
  const key = m ? `${method} ${m.pattern}` : "";
  const row = m && Object.hasOwn(GUEST_ROUTES, key) ? GUEST_ROUTES[key] : null;
  if (!m || !row) return notThere(method, path);
  const opens = opener(visit, archive);
  const at = { visit, version, full, opens };
  let chat = null;
  try {
    if (m.pattern.startsWith("/sessions/:id")) chat = decodeURIComponent(m.params.id);
    else if (m.pattern.startsWith("/runs/:id")) chat = String(runs?.getRun(decodeURIComponent(m.params.id))?.meta?.chain ?? "");
  } catch {
    return notThere(method, path);
  }
  if (chat !== null && !opens(chat)) return { status: 404, error: m.pattern.startsWith("/runs/") ? "no such run" : "no such session" };
  if (key === "POST /sessions" && !visit.folder) return { status: 403, error: "this visit starts no chat: its website does" };
  const more = [...url.searchParams.keys()].find((k) => !(row.query || []).includes(k));
  if (more !== undefined) return { status: 400, error: `${key} takes no ${more.slice(0, 40)} from a visitor` };
  // A window is named by its own word: another's, open now, is not theirs to speak for.
  for (const tab of [tabOf(req), url.searchParams.get("tab")?.slice(0, 80)])
    if (tab && writers?.live(tab) && writers.placeOf(tab)?.key !== placeOf({ kind: "guest", visit })?.key) return { status: 403, error: "that window is not this visitor's" };
  if (row.instead) return { row, at, done: row.instead(at) };
  const to = new URL(url);
  if (key === "GET /memory/sessions") {
    // Their page of their own chats is cut here: a list of named chats is answered whole, whatever its limit.
    const q = to.searchParams;
    const named = q.has("ids") ? new Set(String(q.get("ids")).split(",")) : null;
    const asks = q.get("archived");
    const mine = guestChats(visit, archive).filter((c) => (named ? named.has(c.id) : true) && (asks === "all" || c.archived === (asks === "only")));
    const from = named ? 0 : Math.max(0, Math.floor(Number(q.get("offset")) || 0));
    const ids = mine.slice(from, from + Math.min(LIST_MOST, named ? LIST_MOST : Math.max(1, Math.floor(Number(q.get("limit")) || 20)))).map((c) => c.id);
    if (!ids.length) return { row, at, done: { sessions: [] } };
    q.delete("offset");
    q.set("ids", ids.join(","));
  }
  if (method === "GET") return { row, at, url: to, json };
  const b = (await json()) ?? {};
  if (typeof b !== "object" || Array.isArray(b)) return { status: 400, error: "a JSON object is required" };
  if (protoKeyIn(b)) return { status: 400, error: "a visitor sends fields by their names" };
  const wrong = Object.keys(b).find((k) => !(row.body && Object.hasOwn(row.body, k) && row.body[k](b[k], at)));
  if (wrong !== undefined) return { status: 400, error: `${key} takes no such ${wrong.slice(0, 40)} from a visitor` };
  if (key === "POST /sessions" && !mayStart()) return { status: 429, error: "that is many new chats in one hour: go on in one of them, or begin another later" };
  const body = row.as ? row.as(b, at) : b;
  return { row, at, url: to, json: async () => body };
}

/** Whether the visit opens a chat, asked of the chat once it said yes. @param {Visit} visit @param {any} archive @returns {(chat: unknown) => boolean} */
export function opener(visit, archive) {
  /** @type {Set<string>} */
  const yes = new Set();
  return (chat) => {
    if (typeof chat !== "string" || !chat) return false;
    if (yes.has(chat)) return true;
    if (!visitOpens(visit, chat, visitorOf(archive, chat))) return false;
    yes.add(chat);
    return true;
  };
}

/** The visit's chats, newest first. @param {Visit} visit @param {any} archive @returns {{ id: string, archived: boolean }[]} */
export function guestChats(visit, archive) {
  const mine = archive?.visitorChats?.(visit.chats ? { ids: [...visit.chats, ...visit.started] } : { visitor: visit.visitor }) || [];
  return mine.filter((/** @type {{ id: string, visitor: string }} */ c) => c.visitor !== UNREAD_VISITOR && visitOpens(visit, c.id, c.visitor));
}

/**
 * A turn's stream as it comes, its frames without the model that answers and what it took. → what goes on for each
 * piece, and what is left at its end
 */
function streamCut() {
  const decoder = new StringDecoder("utf8");
  let rest = "";
  /** @param {string} line */
  const lessOf = (line) => {
    if (!line.startsWith("data:") || !/"(?:model|usage|error)"/.test(line)) return line;
    try {
      const { usage: _usage, ...frame } = JSON.parse(line.slice(5));
      if (frame.error) return `data: ${JSON.stringify({ type: "error", error: { type: "api_error", message: GUEST_FAILED } })}`;
      if (frame.message) frame.message = pick(frame.message, ["id", "type", "role", "content", "stop_reason", "stop_sequence"]);
      return `data: ${JSON.stringify(frame)}`;
    } catch {
      return line;
    }
  };
  return {
    /** @param {any} chunk @param {any} encoding */
    more(chunk, encoding) {
      rest += typeof chunk === "string" ? decoder.write(Buffer.from(chunk, typeof encoding === "string" ? /** @type {BufferEncoding} */ (encoding) : "utf8")) : decoder.write(Buffer.from(chunk));
      const lines = rest.split("\n");
      rest = /** @type {string} */ (lines.pop());
      return lines.map((l) => `${lessOf(l)}\n`).join("");
    },
    left: () => lessOf(rest + decoder.end()),
  };
}

/** An address on this machine: a drive's, a share's, or a path of two names or more. */
const PLACE = /(?:^|[\s"'`(])(?:[A-Za-z]:[\\/]|\\\\|\/[^\s/]+\/)/;
/**
 * A refusal as its visitor reads it: Filament's own words, and none that a model's provider said or that name a folder.
 * @param {number} status @param {any} j
 */
const refusalOf = (status, j) => {
  const error = typeof j?.error === "string" && (status < 500 || j.restarting) && !PLACE.test(j.error) ? j.error : GUEST_FAILED;
  return { ...pick(j, REFUSED), error: j?.readOnly ? READ_ONLY_WORDS : error };
};

/**
 * Holds a row's answer to what `row` says is the visitor's: JSON is read whole and its named fields sent on, a stream
 * goes as it comes where the row streams, a picture's bytes where it sends one, and anything else is no answer.
 * @param {import("node:http").ServerResponse} res @param {GuestRow} row @param {GuestAt} at
 */
export function answerGuest(res, row, at) {
  if (row.sends === "events") return;
  const own = { writeHead: res.writeHead, write: res.write, end: res.end };
  // The row answers in plain JSON, read here; what goes on is packed as the browser takes it (`sendJson`).
  const asked = res.req.headers;
  if (!row.sends) asked.accept = "application/json";
  const packed = asked["accept-encoding"];
  delete asked["accept-encoding"];
  /** @type {Buffer[]} */
  const parts = [];
  let status = 200;
  /** @type {Record<string, any>} */
  let headers = {};
  const back = () => Object.assign(res, own);
  /** @param {any} chunk @param {any} [encoding] */
  const keep = (chunk, encoding) => {
    if (chunk != null && typeof chunk !== "function") parts.push(typeof chunk === "string" ? Buffer.from(chunk, typeof encoding === "string" ? /** @type {BufferEncoding} */ (encoding) : "utf8") : Buffer.from(chunk));
  };
  const set = /** @type {any} */ (res);
  set.writeHead = (/** @type {number} */ code, /** @type {any[]} */ ...rest) => {
    status = code;
    headers = Object.fromEntries(Object.entries(rest.find((x) => x && typeof x === "object") || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const type = String(headers["content-type"] || res.getHeader("content-type") || "");
    if (row.sends === "stream" && type.startsWith("text/event-stream")) {
      const cut = streamCut();
      back();
      set.write = (/** @type {any} */ chunk, /** @type {any} */ encoding, /** @type {any} */ done) => {
        const now = cut.more(chunk, encoding);
        const then = typeof encoding === "function" ? encoding : done;
        return now ? own.write.call(res, now, "utf8", then) : (then?.(), !res.writableNeedDrain);
      };
      set.end = (/** @type {any} */ chunk, /** @type {any} */ encoding) => own.end.call(res, `${chunk == null || typeof chunk === "function" ? "" : cut.more(chunk, encoding)}${cut.left()}`, "utf8");
      return own.writeHead.call(res, code, ...rest);
    }
    if (row.sends === "picture" && code === 200 && type.startsWith("image/")) {
      back();
      return own.writeHead.call(res, code, ...rest);
    }
    return res;
  };
  set.write = (/** @type {any} */ chunk, /** @type {any} */ encoding) => {
    keep(chunk, encoding);
    return true;
  };
  set.end = (/** @type {any} */ chunk, /** @type {any} */ encoding) => {
    keep(chunk, encoding);
    back();
    if (packed) asked["accept-encoding"] = packed;
    /** @type {any} */
    let j = null;
    try {
      j = JSON.parse(Buffer.concat(parts).toString("utf8"));
    } catch {}
    /** @type {Record<string, string>} */
    const extra = headers["retry-after"] ? { "retry-after": String(headers["retry-after"]) } : {};
    if (status >= 200 && status < 300 && j && row.answer) sendJson(res, status, row.answer(j, at), extra);
    else if (status >= 200 && status < 300 && j && row.sends === "stream") sendJson(res, status, pick(j, ["id", "type", "role", "content", "stop_reason"]), extra);
    else if (status >= 400) sendJson(res, status, refusalOf(status, j), extra);
    else sendJson(res, 502, { error: "this answer is none a visitor is sent" });
    return res;
  };
}
