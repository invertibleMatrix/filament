// @ts-check
// What a chat's window holds and where its line stands, in figures and words, for the page (the ring and its popover,
// widgets/context.js; the overview; How earlier turns are kept) and for the phone's app: the window in force and what
// holds it (`windowFacts`, `heldFigure`, `windowFace`), its parts (`contextSources`, `windowParts`), the line
// (`compactionLine`, `lineFromWords`, `lineSentence`), and what a move to another side does to it (`moveSentence`).
import { CARRY_WORDS, nameIn, roomWords } from "../../lib/context-words.js";
import { tok } from "../../lib/figures.js";
import { fmt } from "../../lib/format.js";
import { LINE_MAX, LINE_MIN, percentUnder, WAYS } from "./room-ways.js";

/** The line's own stops in its menu (proposal_ux §4.12 step 2): a percent of the window. */
export const LINE_STOPS = Object.freeze([50, 70, 85, 95]);

/**
 * A line typed in words: a percent ("40", "40%") — a bare number up to 100 is one —, or tokens ("400k", "1m",
 * "400000") as a share of the window. On the line's band (LINE_MIN to LINE_MAX), whole; null where the words name no
 * line, or tokens with no window to measure them against.
 * @param {string} text @param {number} window
 */
export function lineFromWords(text, window) {
  const s = String(text || "").trim().toLowerCase().replace(/,/g, "");
  if (!s) return null;
  const pctMatch = /^(\d+(?:\.\d+)?)\s*%$/.exec(s) || (/^\d+(?:\.\d+)?$/.test(s) && Number(s) <= 100 ? [s, s] : null);
  const tokens = pctMatch ? null : windowTokensOf(s);
  const v = pctMatch ? Number(pctMatch[1]) : tokens != null && window > 0 ? (tokens / window) * 100 : NaN;
  return Number.isFinite(v) && v > 0 ? onBand(v) : null;
}

/** The three kinds as the popover's Makes room by writes them (the owner's rules of 10-31). @type {Record<string, Record<string, string>>} */
const KIND_PATCH = { same: { method: "summary", writer: "session" }, side: { method: "summary", writer: "model" }, fold: { method: "fold" } };

/**
 * What the Context popover's Makes room by offers (the design pass of 10-24), in the card's names: a coding agent's
 * ways, or the three kinds — the same model, a side model, the instant fold — each with its one line and the patch it
 * writes.
 * @param {{ wayName: (id: string) => string }} cp @param {boolean} agent
 * @returns {{ id: string, label: string, desc: string, patch: Record<string, string> }[]}
 */
export const roomChoices = (cp, agent) => (agent
  ? WAYS.map((x) => ({ id: x.id, label: cp.wayName(x.id), desc: x.line, patch: { agent: x.id } }))
  : Object.keys(KIND_PATCH).map((id) => ({ id, label: roomWords(id)?.name || id, desc: roomWords(id)?.line || "", patch: KIND_PATCH[id] })));

/** The conversation's classes in a composition (core/fold.js), sub-agents' share among them. */
const MESSAGE_CLASSES = Object.freeze(["userText", "assistantText", "toolUse", "toolResult", "thinking", "subagents"]);

/**
 * The agent turn's end state (agent/turn.js stamps its newest round as `context.last`): that round's prompt as the
 * provider counted it and what it was made of. The record's own token columns are round one's — where the turn began.
 * @param {any} rec
 */
const endStateOf = (rec) => {
  const last = rec?.context?.last;
  return last && Number(last.held) > 0 && last.composition && typeof last.composition === "object" ? last : null;
};

/**
 * The §9 B8 arithmetic: estimated tokens per segment, zero segments dropped. On an agent turn the loop restamps
 * `view.composition` with the system text and tool set it actually sends (agent/turn.js), so System and Tools are
 * measured from the wire body, not the composer's dry run (which carries neither). An agent turn's rows describe
 * its end — its newest round — when the record carries it, so the work the turn did (sub-agents' calls, results and
 * reports among it) is in them. Sub-agents is carved out of the conversation by its share of the characters. Where the
 * record keeps the composer's figure for the prompt and tools (`view.fixedTokens`, LD-D17), System & tools is that.
 * A coding agent's turn has no rows (HarnessV3-ACP AC3-5).
 * @param {any} rec
 * @param {number | null} [heldReal]  the provider's count of the prompt; defaults to the record's own token columns
 * @returns {{ rows: [string, number][], measured: boolean, reconciled: boolean, sysItemised: boolean, mismatch: { estimate: number, real: number } | null }}
 */
export function contextSources(rec, heldReal = null) {
  // A coding agent keeps its own context — its prompt, its tools, its conversation — and reports it whole: what
  // Filament composed for the turn is not what the agent holds, so there are no parts to name.
  if (rec?.acp) return { rows: [], measured: false, reconciled: false, sysItemised: false, mismatch: null };
  const view = rec?.view;
  const mem = rec?.memory?.composition || {};
  const last = endStateOf(rec);
  const comp = last ? last.composition : view?.composition || {};
  const standing = (mem.briefing || 0) + (mem.goalPin ?? mem.goal ?? 0);
  /** @type {[string, number][]} */
  const memRows = [
    ["Briefing", mem.briefing || 0],
    ["Goal", mem.goal || 0],
    // memory.tokens is the per-turn material with the briefing inside on the turn it was built; the briefing has its row.
    ["Memory blocks", Math.max(0, (rec?.memory?.tokens || 0) - (mem.briefing || 0))],
  ];
  const histTok = Number(view?.historyTokens) || 0;
  // shapedTokens is the composer's history-scoped count; a client's own request states sentTokens alone, over the
  // same messages as its historyTokens.
  const shapedTok = Number(view?.shapedTokens ?? view?.sentTokens) || 0;
  const heldBack = view ? Math.max(0, histTok - shapedTok) : 0;
  // The composer's body carries no system text and no tools on an agent turn (the loop adds both on the way out),
  // so its composition says system = `""` and tools = `[]` — 2 characters each. A char count that small is "not in
  // this body", not a measurement.
  const sysEst = (Number(comp.system) || 0) > 2 || (Number(comp.tools) || 0) > 2
    ? Math.max(0, fmt.tokens(comp.system) + fmt.tokens(comp.tools) - standing)
    : null;
  // The composer's figure for the prompt and tools where it weighed them, the one the Map and /autofit say
  // (HarnessV3-Launch LD-D17). A record without it — a client's session, which sends its own — keeps the rule below:
  // they are what the count leaves.
  const fixed = Number(view?.fixedTokens) > 0 ? Number(view.fixedTokens) : null;
  // The provider's own count of the prompt (input + cache read + cache write) — the header's held number.
  const t = rec?.tokens || {};
  const real = last ? Number(last.held) : heldReal != null ? Number(heldReal) || 0 : (Number(t.input) || 0) + (Number(t.cacheRead) || 0) + (Number(t.cacheWrite) || 0);
  const memTotal = memRows.reduce((n, [, v]) => n + v, 0);
  // The composer weighs history before memory is attached. The last round and an outside client's
  // view include the Goal notes, already itemised above. Deduct their characters on the same scale.
  const msgChars = Math.max(0, MESSAGE_CLASSES.reduce((n, k) => n + (Number(comp[k]) || 0), 0) - (last ? mem.goalNoteChars || 0 : 0));
  const subShare = msgChars ? Math.min(1, (Number(comp.subagents) || 0) / msgChars) : 0;
  const measured = !!view || !!last;
  // The end state's conversation is its characters on the composer's calibrated scale — the composer's own count
  // is the turn's first request.
  let conversation = last ? Math.round(fmt.tokens(msgChars) * (Number(view?.factor) > 0 ? Number(view.factor) : 1)) : view ? shapedTok : 0;
  if (!last && !view?.composed && view?.historyChars && mem.goalHistoryChars)
    conversation = fmt.tokens(Math.max(0, view.historyChars - mem.goalHistoryChars));
  let sysTools = fixed ?? sysEst ?? 0;
  /** @type {{ estimate: number, real: number } | null} */
  let mismatch = null;
  if (measured && real > 0 && fixed != null) {
    // One figure: the conversation is what the count leaves after memory and the prompt and tools; a count smaller than
    // those leaves none, and the rows drop it (and its sub-agents' share) below. The parts as estimated are memory, the
    // figure and the history; a gap past 15% says they don't describe the wire.
    const estimate = memTotal + fixed + conversation;
    if (estimate > real * 1.15) mismatch = { estimate, real };
    conversation = real - memTotal - fixed;
  } else if (measured && real > 0) {
    // Reconciled to the provider's count, so the rows add up to the header instead of contradicting it. System and
    // tools are what the provider counted beyond the history and the memory blocks.
    const rest = real - memTotal - conversation;
    if (rest >= 0) sysTools = rest;
    else {
      // The history estimate is LARGER than the whole prompt the provider counted. A few percent is the estimator's
      // usual overshoot (measured ~5% even calibrated), and it swallows the system/tools share — which an agent turn
      // cannot itemise client-side. The rows are scaled to the real count; only a gap past 15% is called out, since
      // then the estimate is not describing what reached the wire.
      const estimate = memTotal + conversation;
      if (estimate > real * 1.15) mismatch = { estimate, real };
      const s = real / estimate;
      for (const r of memRows) r[1] = Math.round(r[1] * s);
      conversation = Math.max(0, real - memRows.reduce((n, [, v]) => n + v, 0));
      sysTools = 0;
    }
  }
  const subagents = Math.round(conversation * subShare);
  /** @type {[string, number][]} */
  const rows = [["System & tools", sysTools], ...memRows, ["Sub-agents", subagents], ["Conversation", conversation - subagents], ["Held back", heldBack]];
  return { rows: rows.filter(([, n]) => n > 0), measured, reconciled: measured && real > 0, sysItemised: sysTools > 0, mismatch };
}

/** The fixed seat of each source's color, keyed to the label, not the row position (the inspector's breakdown). */
const SEATS = Object.freeze({ "System & tools": 1, Briefing: 2, Goal: 3, "Memory blocks": 5, Conversation: 6, "Sub-agents": 8 });
/** Held back has no seat: it is the hatch. @param {string} label @returns {number | null} the breakdown color index (1..8) */
export const sourceTint = (label) => (Object.hasOwn(SEATS, label) ? SEATS[/** @type {keyof typeof SEATS} */ (label)] : null);

/**
 * The window's contents as the donut draws them: the sources above, memory as one part, the conversation split by
 * its characters into messages, tool work and thinking (sub-agents already carved out). Each part keeps its fixed
 * color, so a missing middle part never re-seats the rest.
 * @param {any} rec @param {number | null} [heldReal]
 * @returns {{ parts: { key: string, label: string, tokens: number, color: string }[], heldBack: number, measured: boolean, mismatch: { estimate: number, real: number } | null }}
 */
export function windowParts(rec, heldReal = null) {
  const src = contextSources(rec, heldReal);
  const of = (/** @type {string} */ label) => src.rows.find(([l]) => l === label)?.[1] || 0;
  const comp = endStateOf(rec)?.composition || rec?.view?.composition || {};
  const c = (/** @type {string} */ k) => Number(comp[k]) || 0;
  const conversation = of("Conversation");
  const shares = { messages: c("userText") + c("assistantText"), tools: c("toolUse") + c("toolResult"), thinking: c("thinking") };
  const all = shares.messages + shares.tools + shares.thinking;
  const split = (/** @type {number} */ chars) => (all ? Math.round((conversation * chars) / all) : 0);
  const tools = split(shares.tools);
  const thinking = split(shares.thinking);
  // What rounding leaves goes to the messages, so the parts still add up to the conversation.
  const messages = all ? Math.max(0, conversation - tools - thinking) : conversation;
  const parts = [
    { key: "system", label: "System & tools", tokens: of("System & tools"), color: "var(--color-sys-gray)" },
    { key: "memory", label: "Memory", tokens: of("Briefing") + of("Goal") + of("Memory blocks"), color: "var(--color-sys-pink)" },
    { key: "messages", label: "Messages", tokens: messages, color: "var(--color-sys-blue)" },
    { key: "tools", label: "Tool work", tokens: tools, color: "var(--color-sys-cyan)" },
    { key: "thinking", label: "Thinking", tokens: thinking, color: "var(--color-sys-purple)" },
    { key: "subagents", label: "Sub-agents", tokens: of("Sub-agents"), color: "var(--color-sys-green)" },
  ].filter((p) => p.tokens > 0);
  return { parts, heldBack: of("Held back"), measured: src.measured, mismatch: src.mismatch };
}

/** What the last request carried, from the reply's usage (input plus the cache tokens — the prompt's real size). @param {any} usage */
export const heldFromUsage = (usage) =>
  usage ? (Number(usage.input_tokens) || 0) + (Number(usage.cache_read_input_tokens) || 0) + (Number(usage.cache_creation_input_tokens) || 0) : 0;

/**
 * What a record measured of the prompt: what the session held at the turn's end, where the record says it — an agent
 * turn's newest round (its reply's usage and its record's columns are round one's), or a coding agent's own count of
 * its context (HarnessV3-ACP AC3-5: its record's columns add up every model call it made) — else the reply's usage,
 * else the record's own token columns (input alone would drop the cached share). 0 when it measured nothing: a call
 * stopped before the provider counted it.
 * @param {any} rec @param {any} [usage]
 */
export function recordHeld(rec, usage = null) {
  const t = rec?.tokens;
  return Number(rec?.context?.last?.held) || heldFromUsage(usage) || (t ? (Number(t.input) || 0) + (Number(t.cacheRead) || 0) + (Number(t.cacheWrite) || 0) : 0);
}

/** What a turn's facts (Facade D2) say it held: its newest round's count, else its newest request's; 0 for nothing. @param {any} facts */
export const factsHeld = (facts) => (Number(facts?.context?.held) > 0 ? Number(facts.context.held) : Number(facts?.held) || 0);

/**
 * What the meter reads once a compaction was written since the session's newest model turn — Compact now, or
 * `/autofit` (an Undo takes it back): the server's measure of the next request, the compose preview's `current`, as
 * facts. Exact, not an estimate; no verdict until it is sent. Null when nothing was compacted since (LD-D6, F20). In a
 * coding agent's session (HarnessV3-ACP AC5-8): after its own compaction, what its row says it holds, in its window —
 * about that (`estimated`) until a request after it counted it (the lead's X14b) — or, where it named nothing after it,
 * no figure (`unsaid`) until its next turn counts; after one of Filament's, the composition its next turn starts a
 * fresh agent session from — an estimate, the agent adding its own prompt and tools.
 * @param {any} current  the compose preview's `current`
 */
export function factsAfterCompaction(current) {
  if (!current?.compactedSince) return null;
  const own = current.agentHeld;
  if (Number(own?.held) > 0) return { held: Number(own.held), context: { window: Number(own.window) || null, usable: null, verdict: null, source: "agent", ...(own.estimated ? { estimated: true } : {}) }, afterCompaction: true };
  if (own) return { held: 0, context: { window: Number(own.window) || null, usable: null, verdict: null, source: "agent" }, afterCompaction: true, unsaid: true };
  if (!(Number(current.whole) > 0)) return null;
  const fresh = "agentHeld" in current || current.estimated;
  return { held: Number(current.whole), context: { window: Number(current.window) || null, usable: Number(current.usable) || null, verdict: null, source: null, ...(fresh ? { estimated: true } : {}) }, afterCompaction: true };
}

/** @param {any} row @param {any} view */
export function factsAfterBoundary(row, view) {
  if (!row) return null;
  const { window, usable } = windowFacts(view, null);
  const held = Number(row.detail?.after) || null;
  return factsAfterCompaction({
    compactedSince: true, window, usable: compactionLine(view, window, usable)?.tokens ?? usable, whole: held,
    estimated: row.detail?.exact === false,
    ...(row.method === "own" ? { agentHeld: { held, window, ...(row.detail?.exact === false ? { estimated: true } : {}) } } : {}),
  });
}

/**
 * What the meter reads after a turn that filled the agent's context (`full`, the owner's of 12-03): the composition its
 * next turn starts a fresh session of the same agent from — the compose preview's `current`, marked `freshStart` by the
 * server — an estimate, in the agent's window. The newest turn's count is what the session the chat lets go held. Null
 * where none filled it. A switch to another reader is no such start: the meter keeps the side that answered last, and
 * says the move beside it (`moveSentence`).
 * @param {any} current  the compose preview's `current`
 */
export function factsOfFreshStart(current) {
  if (!current?.freshStart || !(Number(current.whole) > 0)) return null;
  return { held: Number(current.whole), context: { window: Number(current.window) || null, usable: Number(current.usable) || null, verdict: null, source: null, estimated: true }, freshStart: String(current.freshStart.why || "full") };
}

/**
 * The figure the meter shows, whether a real count stands behind it, and whether that count is an estimate: the
 * record's (recordHeld) with the streamed output folded in; else the newest turn's facts, which outlive the record
 * ring; else the typed estimate. A record or facts that measured nothing — a call stopped before the provider counted
 * it — is no figure (HarnessV3-Launch LD-D6). While a turn runs, the loop's own measure wins (BUG-20): `liveHeld` is
 * what the running round sent (its round-start's `context`), and only the output streamed since that round began
 * (`liveOut - liveOutBase`) is added — the previous turn plus everything streamed in a long turn (every round's
 * thinking) passed the window while the real conversation was far under it. In a coding agent's session
 * (HarnessV3-ACP AC3-5) `liveHeld` is the agent's own count as it works (`liveExact` false: Filament's estimate stands
 * in for it), a record's or facts' figure may be an estimate too, and a draft is no measure at all — the agent adds its
 * own prompt and tools — so nothing is said until the agent has counted.
 * @param {{ rec?: any, usage?: any, facts?: any, liveOut?: number, estimate?: number, liveHeld?: number, liveOutBase?: number,
 *   liveExact?: boolean, agent?: boolean }} s
 * @returns {{ tokens: number, known: boolean, estimated?: boolean }}
 */
export function heldFigure({ rec = null, usage = null, facts = null, liveOut = 0, estimate = 0, liveHeld = 0, liveOutBase = 0, liveExact = true, agent = false }) {
  if (Number(liveHeld) > 0) return { tokens: Number(liveHeld) + Math.max(0, (Number(liveOut) || 0) - (Number(liveOutBase) || 0)), known: true, ...(liveExact === false ? { estimated: true } : {}) };
  const fromRec = rec ? recordHeld(rec, usage) : 0;
  const held = fromRec || factsHeld(facts);
  if (held > 0) return { tokens: held + liveOut, known: true, ...((fromRec ? rec.context?.last?.estimated : facts?.context?.estimated) ? { estimated: true } : {}) };
  return { tokens: agent ? 0 : estimate, known: false };
}

/**
 * The window facts the widget shows, all the server's: the window of the model in force (the session's settings),
 * else the last request's; the compaction line, the verdict and the estimate from what the meter reads (its record
 * while the page has it, else its facts — after a compaction, the server's measure of the next request, which has no
 * verdict yet), else the newest turn's facts. A coding agent runs against its own window (HarnessV3-ACP AC3-5): the
 * one it names — as it works, else at its newest turn's end — wins over the one Filament reads from the model's name;
 * while a turn runs, the window its run says it runs against wins over the settings' (`runWindow`), and a run that says
 * it knows none shows none: no line the turn does not hold. Between turns where
 * the next one switches to another reader (`move`, the lead's X12 D3), the window the side that answered last ran in:
 * its count is never weighed in the window of a reader that holds none of it yet.
 * @param {any} view  the session view @param {any} live  the composer's live figures
 * @returns {{ window: number | null, source: string | null, usable: number | null, verdict: string | null }}
 */
export function windowFacts(view, live) {
  const inForce = live?.move && !live.streaming ? null : view?.settings?.window || null;
  const last = live?.rec?.context || live?.facts?.context || view?.facts?.context || null;
  const named = !live?.agent ? 0 : Number(live.liveWindow) > 0 ? Number(live.liveWindow) : last?.source === "agent" && Number(last.window) > 0 ? Number(last.window) : 0;
  if (named) return { window: named, source: "agent", usable: null, verdict: null };
  // While a turn runs, the window it runs against as its run says it (the owner's of 12-05): a change of the chat's
  // model or window made meanwhile moves the settings at once, and the turn only at its next step or its end.
  const run = live?.streaming && live.runWindow ? live.runWindow : null;
  if (run && Number(run.window) > 0) return { window: Number(run.window), source: run.source ?? null, usable: Number(run.usable) > 0 ? Number(run.usable) : Number(last?.usable) > 0 ? Number(last.usable) : null, verdict: last?.verdict ?? null };
  if (run) return { window: null, source: run.source ?? null, usable: null, verdict: null };
  const window = Number(inForce?.tokens) > 0 ? Number(inForce.tokens) : Number(last?.window) > 0 ? Number(last.window) : null;
  const source = Number(inForce?.tokens) > 0 ? inForce.source ?? null : last?.source ?? null;
  return { window, source, usable: Number(last?.usable) > 0 ? Number(last.usable) : null, verdict: last?.verdict ?? null };
}

/**
 * The window your line acts in next, and whether that is another reader's than the meter's figure (`next`). Between
 * turns where the next message moves the chat to another reader (`move`, the lead's X12 D3), that reader's: the window
 * the server weighs its line in (`move.window`; as last weighed while a change of the settings is weighed again), else,
 * once the chat is known to move and nothing is weighed yet, the window of the model in force — while the figure stays
 * the side that answered last's, in its own window (`windowFacts`). Otherwise the meter's window, the last request's
 * `usable` with it. The owner's of 12-22: switched from a 258K model to a 1M one, the line read in the old window till a
 * message went, so a line meant for the new model could not be set.
 * @param {any} view  the session view @param {any} live  the composer's live figures
 * @returns {{ window: number | null, usable: number | null, next: boolean }}
 */
export function lineWindowOf(view, live) {
  const mv = live?.move && !live.streaming ? live.move : null;
  const said = Number(mv?.window) > 0 ? Number(mv.window) : null;
  if (mv && (said || !mv.pending)) {
    const inForce = Number(view?.settings?.window?.tokens) > 0 ? Number(view.settings.window.tokens) : null;
    return { window: said ?? inForce, usable: said && Number(mv.usable) > 0 ? Number(mv.usable) : null, next: true };
  }
  const wf = windowFacts(view, live);
  return { window: wf.window, usable: wf.usable, next: false };
}

/**
 * Where the next request compacts, as a fraction of the window and in tokens: the session's own percentage (the line
 * the next request is judged by — the last request's `usable` is one reply stale), else that stale edge, else none.
 * @param {any} view @param {number | null} window @param {number | null} usable
 * @returns {{ f: number, tokens: number, percent: number } | null}
 */
export function compactionLine(view, window, usable) {
  if (!window) return null;
  const knob = Number(view?.settings?.flat?.["context.compaction.thresholdPercent"] ?? view?.settings?.effective?.context?.compaction?.thresholdPercent);
  const most = view?.settings?.flat?.["context.compaction.most"] ?? view?.settings?.effective?.context?.compaction?.most;
  const percent = knob > 0 && knob <= 100 ? percentUnder(knob, most, window) : usable ? (usable / window) * 100 : 0;
  if (!(percent > 0)) return null;
  return { f: Math.min(1, percent / 100), tokens: Math.floor((window * percent) / 100), percent: Math.round(percent) };
}

/**
 * The tokens a person's words name for a window — `200k`, `1m`, `200,000`, `200000` — or null (HarnessV4_Tasks C33).
 * @param {string} text @returns {number | null}
 */
export function windowTokensOf(text) {
  const t = String(text || "").trim().toLowerCase().replace(/[,_\s]/g, "").replace(/tokens?$/, "");
  const x = /^(\d+(?:\.\d+)?)(k|m)?$/.exec(t);
  if (!x) return null;
  const n = Math.round(Number(x[1]) * (x[2] === "m" ? 1_000_000 : x[2] === "k" ? 1_000 : 1));
  return n >= 1000 ? n : null;
}

/**
 * What the Context popover says where the session's model has no window anyone knows, or has the one the person
 * said (HarnessV4_Tasks C33): null where another said it (the agent, the provider's listing, Filament's table, a wider
 * row of its own upstream) — the header names that one.
 * @param {{ tokens?: number | null, source?: string | null, model?: string | null, settable?: boolean, own?: boolean } | null | undefined} w
 *   the session view's `settings.window`
 * @param {{ agent: boolean, named: boolean, modelName: string }} o  `named`: the agent has named its window itself
 * @returns {{ state: "unknown" | "yours", words: string } | null}
 */
export function windowAsk(w, { agent, named, modelName }) {
  if (!w?.settable || named) return null;
  if (!w.tokens)
    return {
      state: "unknown",
      words: agent
        ? `Nobody knows ${modelName}'s window: the agent names none, and Filament has no figure for it. So this session has no line: nothing asks before a message, and Filament makes no room. Say it once and every chat on this model has a line.`
        : `Nobody knows ${modelName}'s window, so Filament weighs its requests against an assumed 200,000 tokens and makes no room in the middle of a turn. Say it once and every chat on this model has a true line.`,
    };
  return w.own ? { state: "yours", words: `You said ${modelName}'s window: ${Number(w.tokens).toLocaleString()} tokens. It holds for every chat on this model.` } : null;
}

/** The composer's figures before it has any. */
export const NO_LIVE = Object.freeze({ rec: null, usage: null, facts: null, liveOut: 0, estimate: 0, streaming: false });

/** A percent on the band the line may take (the slider's bounds, LINE_MIN to LINE_MAX). @param {number} v */
export const onBand = (v) => Math.min(LINE_MAX, Math.max(LINE_MIN, Math.round(Number(v) || 0)));

/**
 * What the context ring shows of the session — the figure and whether a count stands behind it, the window, the
 * compaction line, the share held, its tone and colour, and the face's words — for the Context widget and the Team
 * view's leader card alike (HarnessV3-Views V3), so the two never read differently. `line` is the line in the figure's
 * window; `next`, while the next message moves the chat to another reader, the window your line acts in then and the
 * line there (`lineWindowOf`) — the figure is judged by no line meanwhile, and what that reader's session starts with,
 * where the move says it, is.
 * @param {any} view  the session view @param {any} live  the composer's live figures
 * @returns {{ tokens: number, known: boolean, estimated: boolean, window: number | null, line: { f: number, tokens: number, percent: number } | null,
 *   next: { window: number | null, line: { f: number, tokens: number, percent: number } | null } | null,
 *   fill: number | null, tone: "" | "warn" | "error", color: string, text: string }}
 */
export function windowFace(view, live) {
  const l = live || NO_LIVE;
  const agent = !!l.agent;
  const wf = windowFacts(view, l);
  const fig = heldFigure({ rec: l.rec, usage: l.usage, facts: l.facts || view?.facts || null, liveOut: l.liveOut, estimate: l.estimate, liveHeld: l.liveHeld, liveOutBase: l.liveOutBase, liveExact: l.liveExact, agent });
  // A coding agent's session has its line too: the same share of the agent's window (HarnessV3-ACP AC5-3).
  const line = compactionLine(view, wf.window, wf.usable);
  const ahead = lineWindowOf(view, l);
  const next = ahead.next ? { window: ahead.window, line: compactionLine(view, ahead.window, ahead.usable) } : null;
  // The share of the window held, 0..1, or null with no window known — or, in an agent's session, nothing counted yet.
  const fill = wf.window && (fig.known || !agent) ? Math.max(0, Math.min(1, fig.tokens / wf.window)) : null;
  // What the line judges, as a share of its window: the figure; while a move waits, what the next reader's session
  // starts with, where the move says it.
  const starts = Number(l.move?.starts) || 0;
  const judged = !next ? (fill != null && line ? { f: fill, line } : null)
    : next.line && next.window && starts > 0 ? { f: starts / next.window, line: next.line } : null;
  // "" · warn (nearing the line) · error (past the line).
  /** @type {"" | "warn" | "error"} */
  const tone = wf.verdict === "over" || (judged && judged.f >= judged.line.f) ? "error"
    : wf.verdict === "edge" || (judged && judged.f >= judged.line.f * 0.85) ? "warn"
    : "";
  const color = tone === "error" ? "var(--color-sys-red)" : tone === "warn" ? "var(--color-sys-orange)" : "var(--color-sys-blue)";
  // While a turn streams the figure is the loop's own measure or the agent's count as it works, not the final count;
  // an estimate stays one after: "≈" on the ring's face too, as on the popover (the UI/UX review, 2026-09-30).
  const approx = l.streaming || fig.estimated ? "≈" : "";
  const p = fill == null ? 0 : fill * 100;
  // An empty draft before any reply has nothing to count: the hollow ring alone says so. "<1%" is a bound already, so
  // no "≈" before it (HarnessV4_Tasks U3, V4-D212).
  const text = fill == null
    ? (fig.tokens > 0 || fig.known ? `${approx}${tok(fig.tokens)}${fig.known ? "" : " est"}` : "")
    : p > 0 && p < 1 ? "<1%" : `${approx}${Math.round(p)}%`;
  return { tokens: fig.tokens, known: fig.known, estimated: !!fig.estimated, window: wf.window, line, next, fill, tone, color, text };
}

/**
 * Where a coding agent makes room by itself, as its newest turn says (HarnessV4_Tasks U3-2): `at`, its point, and
 * `line`, the line its session was handed (A3) — Claude Code's point is that line, or 67,000 under it and 967,000
 * over it. Null where none was handed (an older adapter, `CLAUDE_MODEL_CONFIG`, a first turn with no window
 * known, an agent that takes no line): it compacts at a point of its own, drawn once one is known. After a compaction
 * the newest turn's facts still say it. `step`: Filament has it make room at the line as it stands, at its next step,
 * where that line is under its point (acp/room-step.js), or where it has none known (`at` null). A line moved since its
 * session took one leaves that point as it is until it takes the new line once its cache is gone (X14d, F1).
 * @param {any} view  the session view @param {any} live  the composer's live figures
 * @returns {{ at: number | null, line: number | null, step?: boolean } | null}
 */
export function agentPointOf(view, live) {
  const p = live?.rec?.context?.point || live?.facts?.context?.point || view?.facts?.context?.point || null;
  if (Number(p?.at) > 0) return { at: Number(p.at), line: Number(p.line) > 0 ? Number(p.line) : null, ...(p.step === true ? { step: true } : {}) };
  return p?.step === true ? { at: null, line: null, step: true } : null;
}

/** Until a session that took another line takes yours, as the sentences say it (acp/bridge.js, X14d). */
export const TAKES_LATER = "till its session takes your line: once its prompt cache runs out or it opens again";

/**
 * The popover's one sentence (HarnessV4_Tasks U3.3, C26): the room before the line, who makes room, and where. A turn
 * that is running makes room by itself: Filament's loop at the line by its method, carrying on; a coding agent handed
 * the line (A3) there too, even mid-turn — at 67,000 at the earliest under it, at 967,000 before it over it — and a
 * moved line leaves its session's point where it was till it takes the line (X14d); with no line handed it compacts at
 * a point of its own and the line acts between turns. Where Filament makes room at the line as it stands
 * (`point.step`), a line under the agent's point, or any where it has none known, acts mid-turn too: its turn is paused
 * once a call ends, compacts, and goes on. A message you send past the line asks first (`ask`), or makes room first by
 * itself. `point` is the agent's (agentPointOf). It is "your line" in every session, the person's to drag; the loop's
 * method is Compact now's to name, below it (V4-D214).
 * @param {{ held: number, line: { tokens: number }, ask: boolean, agent: boolean, who: string,
 *   point: { at: number | null, line: number | null, step?: boolean } | null, running: boolean }} s
 *   `who`: the agent's name ("Claude Code", "The agent")
 */
export function lineSentence(s) {
  const at = tok(s.line.tokens);
  const room = s.line.tokens - s.held;
  const who = s.who;
  const whoIn = who.replace(/^The /, "the ");
  if (!s.agent) {
    if (room > 0) return `${tok(room)} of room before your line (${at}). A running turn makes room there and carries on; ${s.ask ? "a message you send past it asks first" : "so does a message you send past it"}.`;
    if (s.running) return `Past your line (${at}) — the turn makes room at its next step.`;
    return s.ask ? `Past your line (${at}) — your next message asks how to make room first.` : `Past your line (${at}) — your next message makes room first.`;
  }
  const p = s.point;
  /** Where its session compacts by itself: the window it took, which a moved line leaves as it is (X14d). */
  const own = p?.at ?? null;
  /** What a message sent past the line does, where the session asks first. */
  const asks = s.ask ? " A message you send past it asks first." : "";
  /** Filament has the agent make room at this line mid-turn, at its next step: under its own point, or with none known. */
  const stepped = !!p?.step && (own == null || s.line.tokens < own);
  if (room <= 0) {
    if (!s.running) return s.ask ? `Past your line (${at}) — your next message asks how to make room first.` : `Past your line (${at}) — your next message makes room first.`;
    if (own != null && s.held >= own) return `Past your line (${at}) — ${whoIn} compacts by itself at its next step.`;
    if (stepped) return `Past your line (${at}) — Filament has ${whoIn} compact at its next step, once a call ends.`;
    if (own != null) return `Past your line (${at}) mid-turn. ${who} compacts by itself at ${tok(own)} at the earliest; Filament checks your line between turns.`;
    return `Past your line (${at}) mid-turn. It acts between turns; ${whoIn} compacts by itself at its own point.`;
  }
  const before = `${tok(room)} before your line (${at}).`;
  if (own === s.line.tokens) return `${before} ${who} compacts there by itself, even mid-turn.${asks}`;
  if (stepped) return `${before} ${who} compacts there, even mid-turn${own == null ? ", or at its own point first" : ""}: Filament pauses its turn once a call ends, has it compact, and it goes on.${asks}`;
  if (own != null && own > s.line.tokens) return `Your line is ${at}. ${who} compacts by itself at ${tok(own)} at the earliest, even mid-turn; Filament checks your line between turns.${asks}`;
  if (own != null) return `${who} compacts by itself at ${tok(own)}, before your line (${at})${p?.line === s.line.tokens ? "" : `, ${TAKES_LATER}`}.${asks}`;
  return `${before} Your line acts between turns. ${who} compacts by itself at its own point.${asks}`;
}

/**
 * What the chat's next message does where it switches to another reader, said beside the meter's figure, which stays
 * the side that answered last, its count in its window (the lead's X12 D2, D3): where to, the way the switch's one
 * order takes now, and what the new session starts with, an estimate, in its window. Until the move is weighed (no
 * `way`), where to alone. `to` and `from`: each side as the page names it, `from` null where the move does not say it yet.
 * @param {import("../widgets/registry.js").MeterMove} move @param {{ to: string, from: string | null }} named
 */
export function moveSentence(move, { to, from: named }) {
  const from = named || "the side that answered last";
  const way = move.way || "";
  const starts = Number(move.starts) > 0 ? ` Its session starts with ≈${tok(Number(move.starts))}${Number(move.window) > 0 ? ` of its ${tok(Number(move.window))} window` : ""}.` : "";
  const how = !way ? "."
    : way === "resume" ? ", which goes on in its own session of this chat, handed the turns it missed."
    : way === "send" ? `, which reads Filament's copy as it stands.${starts}`
    : way === "fold" && move.loop ? `: Filament folds its copy first, with no model call.${starts}`
    : way === "handoff" ? `: ${move.by || from} writes a summary first, from its cache, and ${to} starts from it.`
    : way === "side" ? `: ${move.by ? `${move.by}, the side model,` : "the side model"} writes a summary first, and ${to} starts from it.`
    : `: its new session carries the chat as ${nameIn(CARRY_WORDS, way)}.${starts}`;
  return `Your next message moves the chat to ${to}${how} The figure is what ${from} holds now.`;
}

/**
 * Whether Stop and compact is offered (HarnessV4_Tasks U2, CW-D5): a coding agent's turn running past a line it can't
 * act on by itself — with no line handed or a moved one, or short of the point it took (a line under 67,000).
 * Filament's loop makes room at its line mid-turn by itself; so does a coding agent Filament pauses at its next step
 * to compact at a line under its point, or with none known (`point.step`), and one past its own point, which its
 * session keeps whatever line it took (X14d). A client decides for itself.
 * @param {{ held: number, line: { tokens: number } | null, agent: boolean, running: boolean,
 *   point: { at: number | null, line: number | null, step?: boolean } | null }} s
 */
export function stopOffered(s) {
  if (!s.agent || !s.running || !s.line || s.held < s.line.tokens) return false;
  const own = s.point?.at ?? null;
  if (s.point?.step && (own == null || s.line.tokens < own)) return false;
  return !(own != null && s.held >= own);
}

/**
 * The room before the line, in the words a person would use, where no line is drawn (no window known, no line, nothing
 * counted yet) — or, where the next message moves the chat to another reader, that move (X12 D2).
 * @param {any} view  the session view @param {any} live  the composer's live figures
 * @param {{ ask: boolean, moving: string }} o  `ask`: a message past the line asks first; `moving`: the move that waits, in words (`moveSentence`)
 */
export function roomSaid(view, live, { ask, moving }) {
  if (moving) return moving;
  const f = windowFace(view, live);
  const agent = !!live?.agent;
  // A move weighed again: the figure is the side that answered last's, and no line of its judges it.
  if (f.next) return "";
  // An agent that has counted nothing yet has no room to speak of.
  if (agent && !f.known) return "";
  // No window: a draft needs no sentence (the legend says what the count is); a session's model without one does.
  if (!f.window) return !f.known ? "" : agent ? `${tok(f.tokens)} tokens held — the agent hasn't named its window.` : `${tok(f.tokens)} tokens held — this model's window isn't known, so there's no line to measure against.`;
  const l = f.line;
  if (!l) return `${tok(Math.max(0, f.window - f.tokens))} left in the window.`;
  const room = l.tokens - f.tokens;
  if (room <= 0) return ask
    ? `Past the compaction line (${l.percent}%) — your next message asks how to make room first.`
    : `Past the compaction line (${l.percent}%) — your next message makes room first.`;
  return `${tok(room)} of room before compaction at ${l.percent}%.`;
}

/**
 * What the figure is in an agent's session (HarnessV3-ACP AC3-5; after a compaction, AC5-8): `note`, where it changes
 * what a person would do — nothing counted, a compaction that named nothing, Filament's copy after a switch — in the
 * popover's body; `how`, how an ordinary count is counted, the figure's title (HarnessV4_Tasks U3, V4-D212: a paragraph
 * on every open said what the number already showed).
 * @param {any} l  the live figures @param {{ known: boolean, estimated?: boolean }} f
 * @param {{ who: string, carry: string }} o  the agent's name, and the form its next session carries the earlier turns in
 * @returns {{ note: string, how: string }}
 */
export function agentCountNote(l, f, { who, carry: form }) {
  if (!l.rec && l.facts?.unsaid) return { note: "The agent compacted its context and didn't say what it holds now — it counts again at its next turn.", how: "" };
  if (!f.known) return { note: "The agent counts its context after its first model call.", how: "" };
  // After a turn that filled the agent's context (the owner's of 12-03): the figure is Filament's copy, which the
  // agent's fresh session starts from.
  if (!l.rec && l.facts?.freshStart) {
    const carry = nameIn(CARRY_WORDS, form);
    return { note: `An estimate: ${who}'s context filled up, so that session can go on no further. Its next turn starts a fresh session from Filament's copy, earlier turns carried as ${carry}; it adds its own prompt and tools.`, how: "" };
  }
  if (!l.rec && l.facts?.afterCompaction)
    return {
      note: l.facts.context?.source === "agent"
        ? l.facts.context.estimated
          ? "About what the agent holds after its compaction: its own figure and what its prompt and tools took last time. Its next request counts it."
          : "What the agent holds after its compaction."
        : "An estimate after the compaction: the agent's next turn starts afresh from it, as Filament composes it — the agent adds its own prompt and tools.",
      how: "",
    };
  if (f.estimated) return { note: "", how: "An estimate — this agent doesn't report its context, so Filament counts it from what it saw go in." };
  if (l.streaming && Number(l.liveHeld) > 0) return { note: "", how: "The agent's own count as of its newest model call, and what it has written since. Its count at the turn's end replaces it." };
  if (l.streaming) return { note: "", how: "Where the agent's last turn ended, and what it has written since — its count for this turn arrives as it works." };
  return { note: "", how: "The agent's own count, as its last turn ended." };
}
