// @ts-check
// Settings › Requests in words (the owner's of 12-26: what only the old console showed). Every model call this Filament
// carries: whose it is, how it stands, where it went and why, what it took. Pure: the page draws what this says.
import { fmt, upstreamWords } from "../../lib/format.js";
import { money, tookWords } from "./usage-view.js";
import { WORDS } from "./words.js";

/** What the list may be narrowed to. */
export const SHOWS = Object.freeze([
  { id: "all", label: "All" },
  { id: "running", label: "Running" },
  { id: "failed", label: "Failed" },
]);
/** Whose requests. */
export const WHOSE = Object.freeze([
  { id: "all", label: "Anywhere", title: "Every request that went through this Filament" },
  { id: "chats", label: WORDS.chats, title: "Your chats' turns, their model calls and their agents'" },
  { id: "programs", label: "Programs", title: "Any program that uses this Filament as its endpoint" },
  { id: "own", label: "Filament", title: "What Filament asks for by itself: memory's work, checks that a provider answers" },
]);

/** The calls Filament makes by itself, in no chat's name. */
const OWN_SOURCES = new Set(["memory", "ping", "housekeeping"]);
/** The kinds only a chat of Filament's makes: a turn, its calls, its agents', a compaction's. */
const CHAT_SOURCES = new Set(["agent-loop", "agent-tick", "subagent", "compaction"]);
/** The turns: a row that stands for the calls under it. */
const TURNS = new Set(["agent-loop", "subagent"]);
/** The programs people point at Filament, by the first word of what they call themselves. */
const PROGRAMS = /** @type {Record<string, string>} */ ({
  "claude-cli": "Claude Code", "claude-code": "Claude Code", codex_cli_rs: "Codex", codex_exec: "Codex", "codex-tui": "Codex", "codex_vscode": "Codex",
  opencode: "OpenCode", Cursor: "Cursor", cursor: "Cursor", GeminiCLI: "Gemini CLI", curl: "curl", OpenAI: "An OpenAI SDK", Anthropic: "An Anthropic SDK",
});
/** What each kind of call is, by its record's `source`. */
const KINDS = /** @type {Record<string, string>} */ ({
  memory: "Memory's own call", ping: "A check that a provider answers", housekeeping: "A title or summary another program asked for",
  "agent-tick": "A model call", subagent: "A sub-agent's turn", compaction: "A compaction's summary", replay: "A request sent again",
});

/** What memory's calls and a compaction's are for, by the name a call gives. */
const MEMORY_CALLS = /** @type {Record<string, string>} */ ({
  learn: "Learning from a chat", recall: "A memory search's words", compact: "A compaction's summary", engine: "Memory's engine", signal: "Reading a correction",
  estimate: "A goal's size", title: "A chat's name", curate: "Tidying memories",
});

/** What a call is, beside whose it is; "" for a program's own request. @param {any} r */
function kindOf(r) {
  const purpose = String(r.memoryFor?.purpose || "");
  if (purpose) return Object.hasOwn(MEMORY_CALLS, purpose) ? MEMORY_CALLS[purpose] : "Memory's own call";
  return Object.hasOwn(KINDS, r.source) ? KINDS[r.source] : "";
}

/** The turn a call belongs to; null for a request of its own, an agent the person launched from the side among them. @param {any} r @returns {string | null} */
export const parentOf = (r) => r.agentOf || (r.subagentOf && r.subagentOf !== "owner" ? r.subagentOf : null) || null;

/** The request that began this one, as far up as the list holds. @param {any} r @param {ReadonlyMap<string, any>} byId */
function topOf(r, byId) {
  let top = r;
  for (let hop = 0; hop < 32; hop++) {
    const up = byId.get(top.agentOf || top.subagentOf || top.parentRequest);
    if (!up || up === top) break;
    top = up;
  }
  return top;
}

/** The program a request came from, in words; "" for Filament's own. @param {any} r */
function programOf(r) {
  const name = String(r.ua || "").split(/[\s/]/)[0];
  if (name === "node") return "";
  return Object.hasOwn(PROGRAMS, name) ? PROGRAMS[name] : name || "A program that gave no name";
}

/**
 * Whose a request is: a chat of Filament's, another program, or Filament itself; `name`: the program's, `chain`: the
 * chat's, where the request says it.
 * @param {any} r @param {ReadonlyMap<string, any>} byId
 * @returns {{ whose: "chats" | "programs" | "own", name: string, chain: string }}
 */
export function whoseOf(r, byId) {
  const chain = String(r.memory?.chain || r.chainId || "");
  if (OWN_SOURCES.has(r.source) && r.source !== "housekeeping") return { whose: "own", name: "Filament", chain };
  const top = topOf(r, byId);
  const program = programOf(top);
  if (top.api === "session" || (!program && CHAT_SOURCES.has(r.source))) return { whose: "chats", name: "", chain: chain || String(top.memory?.chain || "") };
  return program ? { whose: "programs", name: program, chain: "" } : { whose: "own", name: "Filament", chain };
}

/** Where a request went: the provider by its name, a command Filament answered itself by that. @param {any} r @param {(id: string) => string} nameOf */
export function wentTo(r, nameOf) {
  if (r.local || r.memory?.command) return "Answered by Filament";
  if (!r.upstream) return "";
  return upstreamWords(r.upstream) || nameOf(r.upstream) || r.upstream;
}

/** Why a provider was passed over, in words: what it said, else what its status means. @param {any} t */
export function whyPassed(t) {
  if (t.text) return String(t.text);
  if (t.reason && !/^\d+$/.test(String(t.reason))) return String(t.reason);
  const s = Number(t.status);
  const word = { 400: "it refused the request", 401: "its key was refused", 403: "its key was refused", 404: "it does not know the model", 429: "its rate limit", 529: "it was overloaded" }[s];
  return word || (s >= 500 ? "it failed" : s ? `it answered ${s}` : "it could not be reached");
}

/**
 * The providers a request tried and who answered at last; null where the first one did.
 * @param {any} r @param {(id: string) => string} nameOf
 * @returns {{ steps: { name: string, why: string }[], by: string | null } | null}
 */
export function triedOf(r, nameOf) {
  const fo = r?.failover;
  if (fo && (fo.servedBy || fo.trail?.length)) {
    return {
      steps: (fo.trail || []).map((/** @type {any} */ t) => ({ name: nameOf(t.upstream) || t.upstream || "", why: whyPassed(t) + (t.status && t.reason && !/^\d+$/.test(String(t.reason)) ? ` (${t.status})` : "") })),
      by: fo.servedBy === null ? null : nameOf(fo.servedBy || r.upstream) || fo.servedBy || r.upstream || null,
    };
  }
  const notes = (r?.changes || []).filter((/** @type {string} */ c) => /^failover:/i.test(c));
  if (!notes.length && !(r?.attempt > 1)) return null;
  return { steps: notes.map((/** @type {string} */ n) => ({ name: "", why: n.replace(/^failover:\s*/i, "") })), by: r.upstream ? nameOf(r.upstream) || r.upstream : null };
}

/** What each kind of a coding agent's failure means. */
const FAILURES = /** @type {Record<string, { word: string, title: string }>} */ ({
  auth: { word: "not signed in", title: "The agent is not signed in, or its account cannot be used now. Sign in under Settings › Coding agents." },
  limit: { word: "limit reached", title: "A rate limit, an overloaded provider, or a plan's window spent. It is tried again later." },
  refusal: { word: "refused", title: "The agent refused the request as it was sent: the same one again fails the same way." },
  overflow: { word: "too long", title: "The conversation no longer fits the agent's window, or its answer ran past the model's limit." },
  timeout: { word: "timed out", title: "The provider behind the agent did not answer in time." },
  transport: { word: "agent stopped", title: "The agent's process ended, or its connection broke." },
});

/** Whether a request still runs. @param {any} r */
export const isRunning = (r) => r.status === "pending";
/** Whether it failed; one the person or its program stopped did not. @param {any} r */
export const isFailed = (r) => !isRunning(r) && r.status !== "ok" && r.status !== "aborted";

/**
 * How a request stands: a word, its tone (`run`, `wait`, `ok`, `bad`, `quiet`) and what more there is to say of it.
 * @param {any} r
 * @returns {{ word: string, tone: "run" | "wait" | "ok" | "bad" | "quiet", title: string }}
 */
export function standingOf(r) {
  if (isRunning(r)) {
    const doing = r.now?.what;
    if (doing === "tool") return { word: `runs ${r.now.name || "a tool"}`, tone: "run", title: "Between two model calls: the turn runs a tool" };
    if (doing === "waiting") return { word: "waits", tone: "wait", title: r.now.why || "The turn waits" };
    if (r.phase === "streaming" || r.ttftMs != null) return r.stalled ? { word: `quiet ${tookWords(r.sinceOutputMs)}`, tone: "wait", title: "No byte of the reply has come for this long: the model thinks, or its provider has stalled. Nothing ends the call by itself; Stop does." } : { word: "replying", tone: "run", title: "The reply is arriving" };
    return { word: "sent", tone: "run", title: "Sent on; no byte of the reply has arrived yet" };
  }
  if (r.status === "ok") return { word: "done", tone: "ok", title: "" };
  if (r.status === "aborted") return { word: "stopped", tone: "quiet", title: "Stopped by the person or by the program that asked" };
  const kind = Object.hasOwn(FAILURES, r.failure?.kind) ? FAILURES[r.failure.kind] : null;
  return { word: kind ? kind.word : `failed${r.httpStatus ? ` ${r.httpStatus}` : ""}`, tone: "bad", title: kind?.title || fmt.errorGist(r.error) };
}

/** A call's tokens: what it read (from the cache too) and what it wrote. @param {any} r */
const tokensOf = (r) => ({ read: (r.tokens?.input || 0) + (r.tokens?.cacheRead || 0) + (r.tokens?.cacheWrite || 0), wrote: r.tokens?.output || 0 });

/** What a request cost: what was paid, else its worth at list price (`list`); null where neither is known. @param {any} r @returns {{ usd: number, list: boolean } | null} */
function priceOf(r) {
  if (Number(r.cost) > 0) return { usd: Number(r.cost), list: false };
  if (Number(r.listCost) > 0) return { usd: Number(r.listCost), list: true };
  return typeof r.cost === "number" && r.billing === "metered" ? { usd: 0, list: false } : null;
}

/** A turn's price is its calls': its own record carries none. @param {any} r @param {any[]} calls */
function sumPrice(r, calls) {
  const own = priceOf(r);
  if (own || !calls.length) return own;
  const all = calls.map((c) => priceOf(c)).filter((p) => p !== null);
  return all.length ? { usd: all.reduce((n, p) => n + p.usd, 0), list: all.every((p) => p.list || !p.usd) } : null;
}

/** A price in words, "at list" said of a plan's. @param {{ usd: number, list: boolean } | null} p */
export const priceWords = (p) => (p ? `${money(p.usd)}${p.list ? " at list" : ""}` : "");

/** The letters a request is found by. @param {any} r @param {string} who @param {string} went */
const hayOf = (r, who, went) => [r.id, r.model, r.upstreamModel, r.upstream, went, who, r.ua, r.error, r.source, r.memoryFor?.purpose, r.httpStatus].filter(Boolean).join(" ").toLowerCase();

/**
 * @typedef {{ id: string, r: any, depth: number, at: number, who: string, chain: string, what: string, model: string, went: string, tried: boolean, standing: ReturnType<typeof standingOf>,
 *   read: string, wrote: string, took: string, price: string, calls: number, open: boolean }} Row
 */

/**
 * The list as the page draws it, the newest first: one row for a turn with its calls under it once opened, a request
 * of another program a row of its own. A turn stays in the list where one of its calls is what was asked for.
 * @param {any[]} records  the newest first
 * @param {{ show?: string, whose?: string, text?: string, open?: ReadonlySet<string>, nameOf?: (id: string) => string, titleOf?: (chain: string) => string }} [o]
 *   `open`: the turns whose calls show; `nameOf`: a provider's name; `titleOf`: a chat's title
 * @returns {{ rows: Row[], shown: number, running: number, failed: number }}  `shown`: the requests that match, a turn's
 *   calls not counted apart
 */
export function requestRows(records, o = {}) {
  const { show = "all", whose = "all", open = new Set(), nameOf = (id) => id, titleOf = () => "" } = o;
  const text = String(o.text || "").trim().toLowerCase();
  const byId = new Map(records.map((r) => [r.id, r]));
  /** @type {Map<string, any[]>} */
  const under = new Map();
  /** @type {any[]} */
  const tops = [];
  for (const r of records) {
    const p = parentOf(r);
    if (p && p !== r.id && byId.has(p)) under.set(p, [...(under.get(p) || []), r]);
    else tops.push(r);
  }
  /** @param {any} r @param {Set<string>} [seen] @returns {any[]} */
  const allUnder = (r, seen = new Set([r.id])) => (under.get(r.id) || []).flatMap((c) => (seen.has(c.id) ? [] : [c, ...allUnder(c, seen.add(c.id))]));
  /** @param {any} r @param {number} depth @returns {Row} */
  const rowOf = (r, depth) => {
    const own = whoseOf(r, byId);
    const calls = allUnder(r).filter((c) => !TURNS.has(c.source));
    const t = tokensOf(r);
    const live = isRunning(r) && r.liveOutTokens ? `~${fmt.k(r.liveOutTokens)}` : "";
    const who = own.whose === "chats" ? (own.chain && titleOf(own.chain)) || "A chat" : own.name;
    return {
      id: r.id, r, depth, at: Date.parse(r.ts) || 0, who, chain: own.whose === "chats" ? own.chain : "",
      what: kindOf(r),
      model: String(r.model || ""), went: wentTo(r, nameOf), tried: !!triedOf(r, nameOf), standing: standingOf(r),
      read: t.read ? fmt.k(t.read) : "", wrote: live || (t.wrote ? fmt.k(t.wrote) : ""),
      took: tookWords(isRunning(r) ? r.elapsedMs ?? null : r.totalMs ?? null), price: priceWords(sumPrice(r, calls)),
      calls: calls.length, open: open.has(r.id),
    };
  };
  /** @param {any} r */
  const matches = (r) => {
    if (show === "running" && !isRunning(r)) return false;
    if (show === "failed" && !isFailed(r)) return false;
    if (!text) return true;
    const own = whoseOf(r, byId);
    return hayOf(r, own.whose === "chats" ? titleOf(own.chain) : own.name, wentTo(r, nameOf)).includes(text);
  };
  /** @type {Row[]} */
  const rows = [];
  let shown = 0;
  /** @param {any} r @param {number} depth */
  const lay = (r, depth) => {
    rows.push(rowOf(r, depth));
    if (open.has(r.id)) for (const c of under.get(r.id) || []) lay(c, depth + 1);
  };
  for (const r of tops) {
    if (whose !== "all" && whoseOf(r, byId).whose !== whose) continue;
    if (!matches(r) && !allUnder(r).some(matches)) continue;
    shown++;
    lay(r, 0);
  }
  return { rows, shown, running: records.filter(isRunning).filter((r) => !parentOf(r) || !byId.has(String(parentOf(r)))).length, failed: records.filter(isFailed).length };
}

/** The day a list's rows stand under: "Today", "Yesterday", else its date. @param {number} at @param {number} now */
export function dayOf(at, now) {
  const day = (/** @type {number} */ t) => new Date(t).toDateString();
  if (day(at) === day(now)) return "Today";
  if (day(at) === day(now - 86_400_000)) return "Yesterday";
  return new Date(at).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}

/** The endpoint a program spoke to. @param {any} d */
function endpointOf(d) {
  if (d.api === "session") return "";
  if (d.api === "responses") return "OpenAI's, /v1/responses";
  return { anthropic: "Anthropic's, /v1/messages", openai: "OpenAI's, /v1/chat/completions", embeddings: "Embeddings, /v1/embeddings" }[String(d.format)] || "";
}

/** How a request was paid for. @param {any} d */
function paidWords(d) {
  const p = priceOf(d);
  if (!p) return "";
  if (p.list) return `${money(p.usd)} at list price; a plan covers it`;
  return `${money(p.usd)}${Number(d.listCost) > 0 && Math.abs(Number(d.listCost) - p.usd) > 1e-6 ? `, ${money(Number(d.listCost))} at list price` : ""}`;
}

/**
 * What the details say first: each fact with its words, those nothing says left out.
 * @param {any} d  `GET /requests/:id` @param {{ nameOf?: (id: string) => string, titleOf?: (chain: string) => string }} [o]
 * @returns {{ k: string, v: string, code?: boolean, title?: string }[]}
 */
export function factsOf(d, o = {}) {
  const nameOf = o.nameOf || ((/** @type {string} */ id) => id);
  const own = whoseOf(d, new Map());
  const t = d.tokens || {};
  const stats = d.acp?.toolStats;
  /** @type {{ k: string, v: string, code?: boolean, title?: string }[]} */
  const list = [
    { k: "Asked for", v: String(d.model || ""), code: true },
    { k: "Went to", v: [wentTo(d, nameOf), d.upstreamModel && d.upstreamModel !== d.model ? d.upstreamModel : ""].filter(Boolean).join(" · ") },
    { k: "From", v: own.whose === "chats" ? (own.chain && o.titleOf?.(own.chain)) || "A chat" : own.name, title: String(d.ua || "") },
    { k: "Speaking", v: endpointOf(d), title: "The endpoint the program talks to Filament through" },
    { k: "When", v: d.ts ? new Date(d.ts).toLocaleString() : "" },
    { k: "Took", v: isRunning(d) ? "" : [tookWords(d.totalMs ?? null), d.ttftMs != null && !d.ttftBuffered ? `first byte after ${tookWords(d.ttftMs)}` : "", d.tps != null ? `${d.tps} tokens a second` : ""].filter((x) => x && x !== "–").join(" · ") },
    { k: "Read", v: tokensOf(d).read ? [`${fmt.n(tokensOf(d).read)} tokens`, t.cacheRead ? `${fmt.n(t.cacheRead)} from the cache` : "", t.cacheWrite ? `${fmt.n(t.cacheWrite)} written to it` : ""].filter(Boolean).join(" · ") : "" },
    { k: "Wrote", v: t.output ? [`${fmt.n(t.output)} tokens`, t.thinking ? `${fmt.n(t.thinking)} of them thinking` : "", d.estimatedTokens ? "estimated" : ""].filter(Boolean).join(" · ") : keptWords(d) },
    { k: "Cost", v: paidWords(d) },
    { k: "Ended with", v: String(d.stopReason || ""), code: true },
    { k: "Window", v: d.contextUsed ? `${fmt.n(d.contextUsed)}${d.contextSize ? ` of ${fmt.n(d.contextSize)}` : ""} tokens` : "" },
    { k: "Tools", v: stats?.calls ? [`${fmt.n(stats.calls)} ${stats.calls === 1 ? "call" : "calls"}`, stats.failures ? `${fmt.n(stats.failures)} failed` : "", stats.routed ? `${fmt.n(stats.routed)} of them Filament's` : ""].filter(Boolean).join(" · ") : "" },
    { k: "Request", v: String(d.id || ""), code: true },
  ];
  return list.filter((f) => !!f.v);
}

/** What had come of a reply that never finished, from its letters. @param {any} r */
function keptWords(r) {
  if (isRunning(r) || r.status === "ok") return "";
  const think = fmt.tokens(r.thinkingChars), text = fmt.tokens(r.textChars);
  if (!think && !text) return "";
  return `about ${[text ? `${fmt.n(text)} tokens of text` : "", think ? `${fmt.n(think)} of thinking` : ""].filter(Boolean).join(" and ")} before it ended`;
}

const FIELDS = /** @type {[string, string][]} */ ([
  ["model", "Model"], ["stream", "Streamed"], ["max_tokens", "Longest answer"], ["thinking", "Thinking"], ["effort", "Effort"], ["messages", "Messages"], ["roles", "By role"],
  ["tools", "Tools"], ["systemChars", "System prompt, characters"], ["cacheMarkers", "Cache marks"], ["sampling", "Sampling"], ["bytes", "Bytes"],
]);

/**
 * What a program sent beside what went on to the provider, field by field; `moved` where the two differ.
 * @param {{ received?: any, sent?: any } | null | undefined} t
 */
export function comparedOf(t) {
  if (!t) return [];
  /** @param {any} v */
  const words = (v) => (v == null || (Array.isArray(v) && !v.length) ? "–" : typeof v === "boolean" ? (v ? "yes" : "no") : typeof v === "number" ? fmt.n(v) : typeof v === "object" ? Object.entries(v).map(([k, x]) => `${k} ${typeof x === "object" ? JSON.stringify(x) : x}`).join(", ") : String(v));
  return FIELDS.map(([k, label]) => ({ label, got: words(t.received?.[k]), sent: words(t.sent?.[k]) }))
    .filter((f) => f.got !== "–" || f.sent !== "–")
    .map((f) => ({ ...f, moved: f.got !== f.sent }));
}

/** A kept body, laid out to be read; as it is where it is no JSON (cut short when it was kept). @param {any} body */
export function bodyText(body) {
  if (typeof body !== "string") return JSON.stringify(body, null, 2);
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}
