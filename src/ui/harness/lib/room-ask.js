// @ts-check
// The question a message was stopped with and the card that asks it (HarnessV4_Tasks C26, U11), in plain values, for the
// page (conversation/interaction.js) and for the phone's app: what the server asks (`askOf`), why, in one sentence, with
// the facts beside it (`askReason`, `askSentence`, `askFacts`), and what the card shows as the person picks and the
// weighing comes (`roomCard`). A switch's own is lib/switch-ask.js.
import { fmt } from "../../lib/format.js";
import { spanWords, tok } from "../../lib/figures.js";
import { askPick } from "../../lib/card-picks.js";
import { CARRY_WORDS } from "../../lib/context-words.js";
import { unsent } from "../conversation/history.js";
import { prettyModel } from "./families.js";
import { toNamed } from "./switch-ask.js";

/** @typedef {import("./switch-ask.js").SwitchAsk} SwitchAsk */
/** @typedef {import("./switch-ask.js").CarryChoice} CarryChoice */

/**
 * What a send was stopped to ask (HarnessV4_Tasks C26), as the server said it. `size`: what will read the session
 * cannot take it under the session's line. `cold`: the cache of what reads it has gone cold, so going on pays for all
 * of it again. `lost`: a coding agent keeps no session of the chat, so a new one starts from Filament's copy.
 * `refused`: the agent refused the copy a new session started from; nothing was compacted and nothing went on.
 * `switched`: the chat's last turn ran on another account or model, so this message starts a new session of it
 * (HarnessV4_Tasks A7; `switch` says from what to what). `summoned`: you brought the card up yourself (`/compaction`,
 * the owner's words of 10-18; the ring's Compact now…, proposal_ux D6), with the chat's figures as the ring shows them;
 * `sends`, a message waits to go once room is made; `midTurn`, a turn of Filament's loop runs, so room is made at its
 * next step.
 * `reads` is what will read the session and from where, `cache` its cache's clock, `tokens` what it would read of
 * `window`, against the session's line (`usable`); `why`, on `size`, is what does not fit, in the server's words, and
 * `carry` the form a switch's fresh session was weighed in — the answer sends it back —, and on `lost` the form the new
 * session carries the turns in (the owner's of 11-06), which the card lets you change; `moved`, on `lost`, the folder the
 * chat moved to (a worktree), where the agent starts its new session; `changes`, on `changed` and on a cold one, what
 * the chat sends ahead of its history that changed since it last sent it, in words; `from` and `to`, on `model`, the
 * model a coding agent's session ran on and the one it goes on with (the owner's of 12-19); `fresh` and `small`, on a
 * coding agent's `cold`, Start fresh after a cold cache on and the chat within the instant line whole (cache-clock.js
 * `ResumeQuestion`). `struck`: what Filament tried
 * first in the card's place where no card asks, and why each was not made (a summary failed, or one was paid already).
 * @typedef {{ kind: "size" | "cold" | "lost" | "changed" | "model" | "refused" | "switched" | "summoned", why?: string | null, sends?: boolean, midTurn?: boolean,
 *   reads?: { kind: "model" | "agent", name: string, from: "session" | "copy" } | null,
 *   cache?: { state: "warm" | "cold" | "none", idleMs: number, ttlMs: number, leftMs: number } | null,
 *   tokens?: number | null, estimated?: boolean, usable?: number | null, window?: number | null, switch?: SwitchAsk, maxInput?: number, forms?: Record<string, { tokens: number, whole: number, fixed: number }>,
 *   carry?: string, moved?: string, changes?: string[], ways?: string[], struck?: { by: string, why: string }[], range?: string, from?: string, to?: string,
 *   fresh?: boolean, small?: boolean }} Ask
 */

/**
 * The question a turn was stopped with: from its refusal's body (`switchQuestion`, `resumeQuestion`,
 * `needsCompaction`), or — a seed its agent refused while the session asks first — from its facts (`needsRoom`). Null:
 * the turn asks nothing.
 * @param {any} errorBody @param {any} facts
 * @returns {Ask | null}
 */
export function askOf(errorBody, facts) {
  const forms = errorBody?.forms ? { forms: errorBody.forms } : {};
  const struck = Array.isArray(errorBody?.struck) && errorBody.struck.length ? { struck: errorBody.struck.map((/** @type {any} */ x) => ({ by: String(x?.by || ""), why: String(x?.why || "") })) } : {};
  const s = errorBody?.switchQuestion;
  if (s) return { ...forms, ...struck, kind: "switched", switch: s, usable: s.usable ?? null, window: s.window ?? null };
  const q = errorBody?.resumeQuestion;
  if (q) return { ...forms, ...struck, ...(Array.isArray(q.ways) ? { ways: q.ways } : {}), ...(q.maxInput != null ? { maxInput: q.maxInput } : {}), kind: q.why === "lost" ? "lost" : q.why === "changed" ? "changed" : q.why === "model" ? "model" : "cold", ...(q.why === "model" && q.from && q.to ? { from: String(q.from), to: String(q.to) } : {}), ...(q.why === "cold" && q.fresh ? { fresh: true, ...(q.small ? { small: true } : {}) } : {}), reads: q.reads || null, cache: q.cache || null, tokens: q.held ?? null, estimated: !!q.estimated, usable: q.usable ?? null, window: q.window ?? null, ...(q.moved ? { moved: String(q.moved) } : {}), ...(q.why === "lost" && q.carry ? { carry: String(q.carry) } : {}), ...(Array.isArray(q.changes) && q.changes.length ? { changes: q.changes.map(String) } : {}), ...(q.range ? { range: String(q.range) } : {}) };
  if (errorBody?.needsCompaction)
    return { ...struck, kind: "size", why: errorBody.why || null, reads: errorBody.reads || null, cache: errorBody.cache || null, tokens: errorBody.sentTokens ?? null, estimated: errorBody.estimated !== false, usable: errorBody.usable ?? null, window: errorBody.window ?? null, ...(errorBody.carry ? { carry: String(errorBody.carry) } : {}) };
  return facts?.needsRoom ? { kind: "refused" } : null;
}

/**
 * The page's turns as a way on sends a turn's message again (the card's answers, Retry, a waiting row's own send): a
 * message stopped to ask is on no record, nor is one that waited for the chat, or was withdrawn while it waited
 * (history.js `unsent`, `stoppedToAsk`), so its row goes, and the turn sent now stands in its place — one message, with no card or
 * waiting row left behind, as a reload shows it. A turn on record (a seed its agent refused, a failure) stays. Null where nothing goes.
 * @param {any[]} turns @param {any} turn
 * @returns {any[] | null}
 */
export function withoutAsked(turns, turn) {
  return turn && unsent(turn) && turns.includes(turn) ? turns.filter((t) => t !== turn) : null;
}

/**
 * The card's facts, each a short line: what will read the session and from where, how much of which window against
 * the line, and its cache — warm with the time left, cold with how long it sat and how long the cache lasts, or none
 * where the model's replies cached nothing. A switch's (HarnessV4_Tasks A7): the new side's window and line, and what
 * its agent's own prompt and tools take. A fact the server did not say is left out.
 * @param {Ask} ask
 * @returns {string[]}
 */
export function askFacts(ask) {
  const out = [];
  // What Filament tried first in the card's place, and why it was not made (the lead's Q1).
  const tried = (ask.struck || []).map((x) => `Not made first: ${x.by} (${x.why})`);
  // Where the copy starts at a coding agent's own compaction (the lead's X12 D4).
  const range = ask.switch?.range || ask.range;
  const held = range ? [`The copy holds ${range}`] : [];
  const s = ask.switch;
  if (s) {
    if (ask.window) out.push(`${toNamed(s)}'s window: ${fmt.n(ask.window)} tokens${ask.usable ? ` · the line is at ${fmt.n(ask.usable)}` : ""}`);
    if (s.own && !s.resumes) out.push(`Its own prompt and tools take ≈${fmt.n(s.own)}`);
    return [...out, ...held, ...tried];
  }
  const r = ask.reads;
  if (r) out.push(r.kind !== "agent" ? `Read by ${r.name}` : r.from === "session" ? `Read by ${r.name}, in its own session` : `Read by ${r.name}, in a new session started from Filament's copy`);
  if (ask.tokens != null && ask.window) out.push(`${ask.estimated ? "≈" : ""}${fmt.n(ask.tokens)} of ${fmt.n(ask.window)} tokens${ask.usable ? ` · the line is at ${fmt.n(ask.usable)}` : ""}`);
  const c = ask.cache;
  if (c?.state === "warm") out.push(`Cache warm · ${spanWords(c.leftMs)} left`);
  else if (c?.state === "cold") out.push(`Cache cold · idle ${spanWords(c.idleMs)}, it lasts ${spanWords(c.ttlMs)}`);
  else if (c?.state === "none") out.push("No cache · its replies cached nothing");
  return [...out, ...held, ...tried];
}

/**
 * A way to make room as the card offers it (lib/room-ways.js `askChoices`).
 * @typedef {import("./room-ways.js").WayChoice} WayChoice
 */

/**
 * What the card lists: the ways; `writable` where a side model can be picked for this once (`writer`: the side model
 * that writes now, "" where none can); `same`: the chat's own model, which writes the same model's summary;
 * `agentName`: the coding agent the session runs on, where it runs on one — the card's sentence names it. `range`:
 * where the copy starts at a coding agent's own compaction, in the plan's words (the lead's X12 D4).
 * @typedef {{ ways: WayChoice[], writable?: boolean, writer?: string, same?: string, agentName?: string, range?: string, tokens?: number, usable?: number }} AskOptions
 */

/**
 * What the way to stop being asked (`roomCard`'s `never`) writes to the chat, says, and does with the message: which
 * question it switches off (`keeps`, of `context.compaction`) — a cold cache's, what the chat sends ahead changed, or a
 * message that does not fit, which then makes room by itself —, and whether the message goes as it is (`sends`).
 * @param {string} kind  the question's (`Ask.kind`)
 */
export function askNever(kind) {
  if (kind === "changed") return { keeps: { changeQuestion: false }, sends: true, said: "This chat no longer asks when what it sends ahead changed. Switch it back: How earlier turns are kept › After an update" };
  if (kind === "cold" || kind === "lost") return { keeps: { resumeQuestion: false }, sends: true, said: "This chat no longer asks when its cache is cold. Switch it back: How earlier turns are kept › Back after a break" };
  return { keeps: { mode: "auto" }, sends: false, said: "This chat makes room by itself from now on. Switch it back: How earlier turns are kept › Then" };
}

/**
 * A Compact and send under way, as the card keeps it (HarnessV4_Tasks U11): what it comes to — false, or the words of
 * why it could not go, gives the card back — and the card's sentence while it runs. The page keeps it with its turn,
 * so a card drawn again meanwhile (a chat switched away from and back) shows it running.
 * @typedef {{ done: Promise<unknown>, words: string }} AskWork
 */

/**
 * Who makes room by a way, and what it does, as the card says it (HarnessV4_Tasks U11): "Claude Code" · "compact the
 * chat" · "is compacting the chat". A summary Filament has written — the same model's or a side model's, the session's
 * own `summary` — is its writer's, by the model's name; in a coding agent's session the agent then starts a fresh
 * session from what Filament's way leaves. The instant fold, which calls no model, is Filament's.
 * @param {string | null | undefined} id
 * @param {{ agentName?: string, agent?: boolean, writer?: string }} [o]
 * @returns {{ who: string, does: string, doing: string }}
 */
export function wayDoes(id, { agentName = "The agent", agent = false, writer = "" } = {}) {
  const by = writer ? prettyModel(writer) : "Filament";
  const fresh = agent ? ` for a fresh ${agentName} session` : "";
  if (id === "way:own") return { who: agentName, does: "compact the chat", doing: "is compacting the chat" };
  if (id === "way:self") return { who: agentName, does: "write a summary and start fresh from it", doing: "is writing a summary of the chat" };
  if (id === "same" || id === "side" || id === "summary") return { who: by, does: `summarize everything${fresh}`, doing: `is summarizing everything${fresh}` };
  if (id === "fold") return { who: "Filament", does: `fold the tool calls away, one line each${fresh}`, doing: `is folding the tool calls away${fresh}` };
  return { who: "Filament", does: "make room", doing: "is making room" };
}

/** The form a lost session's fresh one carries the turns in, in its words; null where none was named. @param {Ask} ask */
const carriedForm = (ask) => (ask.kind === "lost" && ask.carry ? CARRY_WORDS.find((x) => x.id === ask.carry) || null : null);

/**
 * Why the card asks, in one plain clause, from the server's figures (HarnessV4_Tasks U11): the chat past the line and
 * by how much; a fresh agent session's copy past it; no room left for a reply; a cold cache and what going on reads
 * again; a session the agent no longer keeps. Null where the figures did not come, and for a seed its agent refused —
 * the server's own words say those.
 * @param {Ask} ask
 * @returns {string | null}
 */
export function askReason(ask) {
  const held = ask.tokens != null ? `${ask.estimated ? "≈" : ""}${tok(ask.tokens)}` : "";
  const name = ask.reads?.name || "";
  if (ask.kind === "size") {
    if (ask.tokens == null) return null;
    if (ask.usable && ask.tokens < ask.usable) return ask.window ? `This chat leaves no room for a reply in its ${tok(ask.window)} window` : null;
    const line = ask.usable ? `your ${tok(ask.usable)} line` : "your line";
    if (ask.reads?.kind === "agent" && ask.reads.from === "copy") return `${name || "The agent"} starts fresh from Filament's copy of the chat, and the copy is past ${line} (${held})`;
    return `This chat is past ${line} (${held})`;
  }
  const changed = ask.changes?.length ? ask.changes.join("; ") : "";
  if (ask.kind === "cold") {
    const idle = Number(ask.cache?.idleMs) > 0 ? ` ${spanWords(Number(ask.cache?.idleMs))}` : "";
    return `This chat sat idle${idle} and ${name || "the model"}'s cache has gone cold, so going on reads ${held ? `all ${held}` : "all of it"} again at full price${changed ? ` — and what it sends ahead of its history changed: ${changed}` : ""}`;
  }
  // What the chat sends ahead of its history changed (Filament updated, an MCP server, a tool switched): a coding
  // agent's session that goes on can keep what it already loaded in its old form; the loop writes the whole history to
  // its cache again.
  if (ask.kind === "changed") {
    const what = changed || "Filament's words or tools";
    return ask.reads?.kind === "agent"
      ? `What ${name || "the agent"} is given ahead of this chat changed — ${what} — and in the session it goes on in, what it already loaded can keep its old form`
      : `What this chat sends ahead of its history changed — ${what} — so going on writes ${held ? `all ${held}` : "all of it"} to ${name || "the model"}'s cache again`;
  }
  // The same coding agent's session goes on with another model, which reads nothing of the old one's cache.
  if (ask.kind === "model")
    return `You changed ${name || "the agent"}'s model${ask.from && ask.to ? ` from ${ask.from} to ${ask.to}` : ""}, and no model reads another's cache, so going on writes ${held ? `all ${held}` : "all of it"} to the new model's cache${changed ? ` — and what it sends ahead of its history changed: ${changed}` : ""}`;
  if (ask.kind === "lost") {
    const form = carriedForm(ask);
    const copy = `Filament's copy${form ? ` as ${form.name}` : ""}${held ? ` (${held})` : ""}, with nothing cached`;
    return ask.moved ? `This chat moved to ${ask.moved}, so ${name || "the agent"} starts a new session there from ${copy}` : `${name || "The agent"} no longer has a session of this chat, so it starts a new one from ${copy}`;
  }
  // Brought up by you (`/compaction`): what the chat holds, against its line.
  if (ask.kind === "summoned") {
    if (!held) return "This chat's size is not counted yet";
    return ask.usable ? `This chat holds ${held} of your ${tok(ask.usable)} line` : ask.window ? `This chat holds ${held} of its ${tok(ask.window)} window` : `This chat holds ${held}`;
  }
  return null;
}

/**
 * The card's one sentence (HarnessV4_Tasks U11): why it asks, then what its main answer does — "This chat is past
 * your 400K line (408K), so Claude Code will compact the chat before your message goes." A cold cache or a lost
 * session asks the server's question with the way in it. Before the ways come, room is made by the session's own way;
 * where the figures did not come, the server's words of what does not fit — and for a seed its agent refused, the
 * failure's — stand alone.
 * @param {Ask} ask @param {{ who: string, does: string } | null} way  what Compact and send does now
 * @param {string} message
 */
export function askSentence(ask, way, message) {
  const reason = ask.kind === "refused" ? null : askReason(ask);
  if (!reason) return ask.why || message;
  if (ask.kind === "lost" && ask.ways?.length === 0) return `${reason}. Choose how much of the chat to carry over.`;
  if (ask.kind === "cold" || ask.kind === "lost" || ask.kind === "changed" || ask.kind === "model") return `${reason}. Send it as it is, or ${way ? `let ${way.who} ${way.does} first` : "make room first"}?`;
  if (ask.kind === "summoned" && ask.midTurn) return `${reason}. The turn is running: at its next step its older rounds fold into one summary, the newest stay whole.`;
  if (ask.kind === "summoned") return `${reason}. ${way ? `${way.who} will ${way.does}` : "Room is made"}${ask.sends ? " before your message goes" : ""}.`;
  return `${reason}, so ${way ? `${way.who} will ${way.does}` : "room is made"} before your message goes.`;
}

/**
 * The flag under a turn stopped to ask (HarnessV4_Tasks U11; it said "not sent", in the warning's yellow): what its
 * message waits for — room, or the person's answer to the card above.
 * @param {Ask} ask
 */
export const askFlag = (ask) => (ask.kind === "size" || ask.kind === "refused" ? "waits for room" : "waits for your answer");

/**
 * The card's title, the question it asks (proposal_ux §4.12 step 3): before a message that waits, or — brought up by
 * you with none — now, or while a turn runs.
 * @param {Ask} ask
 */
export function askTitle(ask) {
  if (ask.kind === "lost" && ask.ways?.length === 0) return "What should the agent carry into its new session?";
  if (ask.kind === "changed") return "Update the session before this message?";
  if (ask.kind === "model") return "Make room before the new model reads the chat?";
  if (ask.kind !== "summoned" || ask.sends) return "Make room before this message?";
  return ask.midTurn ? "Make room while the turn runs?" : "Make room now?";
}

/**
 * The card's question in a line, as the left bar's Now says it while the card waits (the owner's of 11-01): a switch's
 * is its Switch and send, any other's its title. @param {Ask} ask
 */
export const askQuestion = (ask) => (ask.kind === "switched" ? "Switch and send?" : askTitle(ask));

/** Whether what the chat holds is at its line or past it, where both are counted. @param {Ask} ask */
const pastLine = (ask) => ask.tokens != null && ask.usable != null && ask.tokens >= ask.usable;

/**
 * What sending as it is does, on its row: a cold cache read again at full price, a lost session started from all of
 * Filament's copy, or — the message you held on a card you brought up — the message going now with nothing compacted,
 * the agent's or the loop's own making room left to the turn; past the line, the chat still makes room before it goes,
 * or asks again where it asks before making room (`context.compaction.mode`).
 * @param {Ask} ask @param {string} agentName  "" for Filament's loop
 */
export function asIsLine(ask, agentName) {
  if (ask.kind === "cold") return "Going on reads all of it again, at full price.";
  if (ask.kind === "lost") {
    // The form it carries, said — "all of Filament's copy" was said of a Words copy that left every tool's output out.
    const form = carriedForm(ask);
    return form ? `${agentName || "The agent"} starts its new session from Filament's copy as ${form.name}: ${form.line}.` : `${agentName || "The agent"} starts its new session from all of Filament's copy.`;
  }
  if (ask.kind === "changed") return agentName ? `${agentName} goes on in its session; what it already loaded there can keep its old form.` : "Going on writes all of it to the cache again, at a write's price.";
  if (ask.kind === "model") return `${agentName || "The agent"} goes on in its session with the new model, which writes all of it to its cache, at a write's price.`;
  if (pastLine(ask)) return "Past your line, the chat still makes room its own way before your message goes — or asks again, where it asks first.";
  return `Your message goes now, nothing compacted — ${agentName ? `${agentName} may compact by itself mid-turn` : "the turn makes room at your line by itself"}.`;
}

/** The id of Send it as it is among the ways. */
export const SEND = "send";

/**
 * What the card keeps of the person's between its draws: the way chosen and whether the person picked it, the side model
 * and the form picked, More ways open; `work`, its Compact and send running; `going`, another answer on its way.
 * @typedef {{ chosen?: string | null, picked?: boolean, model?: string | null, carry?: string | null, shown?: boolean,
 *   work?: AskWork, going?: Promise<unknown> }} AskKept
 */

/**
 * A choice as the card shows it: its name and `tag`, `line` what it does — or why it cannot run now (`off`) —, `sub` what
 * it costs and `figures` what it leaves and how long it takes; `title`, all of it in one line.
 * @typedef {{ id: string, label: string, tag: string, line: string, sub: string, figures: string[], title: string, on: boolean, off: boolean }} RoomRow
 */

/** Ways by name, quoted, as a sentence says them: “A”, “B” and “C”. @param {readonly { label: string }[]} list */
const quoted = (list) => {
  const q = list.map((o) => `“${o.label}”`);
  return q.length > 1 ? `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]}` : q[0] || "";
};

/**
 * The card that asks before a message is sent (HarnessV4_Tasks C26), apart from its drawing: it holds the question, what
 * the weighing brought (`took`, `tookForms`) and what the person chose (`pick`, `pickForm`, `pickWriter`, `toggle`;
 * `kept`, where it outlives the drawing), and says what the card shows now (`face`) and what its act sends (`compacts`,
 * `carries`). Laid out as proposal_ux §4.12 step 3 draws it.
 *
 * The ways: Send it as it is first where the cache has gone cold or the session is lost (the owner's rules of 10-31),
 * chosen first there and tagged Recommended, the ways after it untagged but Costly (the owner's of 12-07) — the answer
 * Filament gives where no card asks (lib/card-picks.js `askPick`), but where a cold session starts fresh —; then the main
 * ones in the order they came (`WayChoice.main`), Send it as it is after them where you held the message; the rest under
 * More ways with the way to stop being asked. After an update, a model change or a break that starts fresh with no way
 * recommended, Send it as it is is the card's Recommended. A lost session's card lists the forms its new session can
 * carry the turns in, the fullest that fits chosen first (the owner's of 11-06), and the one picked goes with the answer
 * while the sentence, the Send row and the facts weigh it.
 * @param {string} message @param {Ask} ask
 * @param {{ options?: boolean, sendAsIs?: boolean, neverAsk?: boolean, carryOptions?: boolean }} can  what the page answers
 * @param {AskKept} [kept]
 */
export function roomCard(message, ask, can, kept = {}) {
  const cold = ask.kind === "cold" || ask.kind === "lost";
  // What the chat sends ahead changed: a compaction is recommended, Send it as it is after the ways.
  const changed = ask.kind === "changed";
  // A coding agent's session goes on with another model: a handoff's order recommends (`modelPick`), and its switch is
  // Settings › Experimental › Ask before a handoff, as a switch's is.
  const model = ask.kind === "model";
  // A coding agent's cold session with Start fresh after a cold cache on, past the instant line: room made on Filament's
  // copy is recommended, from which a fresh session starts (`coldPick`).
  const fresh = ask.kind === "cold" && !!ask.fresh && !ask.small;
  // Brought up by you: its act sends only where a message waits, and it asks nothing to stop.
  const summoned = ask.kind === "summoned";
  const sends = !summoned || !!ask.sends;
  const midTurn = summoned && !!ask.midTurn;
  // Send it as it is: where the message could go so — a cold cache, a lost session, what it sends ahead changed, a
  // model change, a message you held.
  const canSend = !!can.sendAsIs && (cold || changed || model || (summoned && sends));
  // With the ways listed it is one of them; with none to list, a button beside the act.
  const listed = !!can.options && !midTurn;
  const sendsFirst = canSend && !fresh && (ask.kind === "cold" || ask.kind === "lost") && askPick(ask.kind, { plan: null, agent: false, now: 0, fresh: !!ask.fresh, small: !!ask.small }) === "send";
  /** @type {AskOptions | null} */
  let opts = null;
  /** Whether the person picked a way, so a reweigh never moves their pick. */
  let picked = !!kept.picked;
  /** The way chosen: an id of the ways, SEND, or null — the session's own way, before the ways come. @type {string | null} */
  let chosen = picked ? kept.chosen ?? null : sendsFirst ? SEND : null;
  /** The ways the card shows first, kept as they came so a pick never moves a row. @type {Set<string>} */
  const first = new Set();
  /** The side model chosen on the card. @type {string | null} */
  let writer = kept.model ?? null;
  /** The form the new session carries: the one picked, else the fullest that fits once the forms are weighed
   *  (`carryChoices`), the server's own until then. @type {string | null} */
  let carry = ask.kind === "lost" ? kept.carry || null : null;
  /** @type {CarryChoice[]} */
  let forms = [];

  /** The way chosen, kept where it is the person's. @param {string | null} id */
  const choose = (id) => {
    chosen = id;
    if (picked) kept.chosen = id;
  };
  /** The question as the form picked weighs it: the sentence, the Send row and the facts say that form's size. @returns {Ask} */
  const askNow = () => {
    if (ask.kind === "cold" && ask.tokens == null && opts?.tokens != null) return { ...ask, tokens: opts.tokens, usable: opts.usable ?? ask.usable };
    return !carry || carry === ask.carry ? ask : { ...ask, carry, tokens: forms.find((x) => x.id === carry)?.tokens ?? null };
  };
  /** What the act does now, in the card's words — a side model's reading that is the instant fold, the fold's; null
   *  before the ways come and for Send. */
  const wayNow = () => {
    if (!chosen || chosen === SEND) return null;
    const by = chosen === "same" ? opts?.same ?? "" : writer ?? opts?.writer ?? "";
    return wayDoes(opts?.ways.find((x) => x.id === chosen)?.folds ? "fold" : chosen, { agentName: opts?.agentName || "The agent", agent: !!opts?.agentName, writer: by });
  };
  /** The way Compact takes where none is picked: the recommended, else the first that can run, a fold past the instant
   *  line never (`over`: the person's to pick). */
  const compactWay = () => {
    const open = (opts?.ways || []).filter((o) => !o.disabled);
    return (open.find((o) => o.recommended) || open.find((o) => !o.over))?.id || null;
  };
  const sendsBest = () => (changed || model || fresh) && canSend && !!opts && !opts.ways.some((o) => o.recommended && !o.disabled);

  /** @param {WayChoice} o @returns {RoomRow} */
  const wayRow = (o) => ({
    id: o.id,
    label: o.label,
    tag: sendsFirst && o.tag === "Recommended" ? "" : o.tag,
    line: o.title && o.disabled ? `Can't run now. ${o.title.replace(/^./, (c) => c.toUpperCase())}` : o.title,
    sub: o.disabled ? "" : [o.note, o.cost].filter(Boolean).join(" · "),
    figures: o.disabled ? [] : [o.after, o.pace].filter(Boolean),
    title: o.sub,
    on: o.id === chosen,
    off: o.disabled,
  });
  /** Send it as it is, as a way: what it does, and what the chat holds — in the form picked, on a lost session's.
   *  @returns {RoomRow} */
  const sendRow = () => {
    const a = askNow();
    return {
      id: SEND,
      label: "Send it as it is",
      tag: sendsFirst || sendsBest() ? "Recommended" : "",
      line: asIsLine(a, opts?.agentName || ""),
      sub: "",
      figures: a.tokens != null ? [`${a.estimated ? "≈" : ""}${tok(a.tokens)}`] : [],
      title: "",
      on: chosen === SEND,
      off: false,
    };
  };

  /** The way to stop being asked, where the page has one: its name and what it does. */
  const never = summoned || model || !can.neverAsk
    ? null
    : changed
      ? { label: "Just send from now on", title: "From now on this chat sends as it is when what it sends ahead of its history changed, without asking — this message first. Switch it back: How earlier turns are kept › After an update" }
      : cold
        ? { label: "Just send from now on", title: "From now on this chat sends as it is when its cache has gone cold, without asking — this message first. Switch it back: How earlier turns are kept › Back after a break" }
        : { label: "Just do it from now on", title: "From now on this chat makes room by itself when it is full, and sends — this message first. Switch it back: How earlier turns are kept › Then" };

  return {
    title: askTitle(ask),
    listed,
    never,
    /** Send it as it is as a button of its own, with no ways listed. */
    asIs: canSend && !listed ? { label: "Send as it is", title: "Send your message now, the chat as it stands" } : null,
    // A message not sent goes back to the box with its files — one the card stopped (the owner's of 11-01: "it should
    // return back into composer with everything"), one you held; a turn on record (a seed its agent refused) stays, the
    // card closed.
    notNow: { label: "Not now", title: ask.kind !== "refused" && sends ? "Close the card: your message goes back to the box" : "Close the card" },
    /** Whether a side model can be picked for this once. */
    writes: !midTurn,
    /** Whether the new session's forms are weighed for it (`tookForms`). */
    weighsForms: ask.kind === "lost" && !!can.carryOptions,
    /** The ways weighed. @param {AskOptions} r */
    took(r) {
      opts = r;
      const open = r.ways.filter((o) => !o.disabled);
      // Chosen first: Send it as it is after a break or for a lost session (`sendsFirst`); else the recommended way; else
      // the first that can run; with none, Send it as it is where the card offers it. A pick of the person's stays.
      if (!picked || (chosen !== SEND && !open.some((o) => o.id === chosen)))
        choose(sendsFirst || sendsBest() ? SEND : compactWay() || (canSend ? SEND : null));
      // The card's first ways (§4.12): the main ones that can run and the one chosen; with none that can run, every
      // main one, each with why. Kept as they came.
      for (const o of r.ways) if ((o.main && !o.disabled) || o.recommended || o.id === chosen) first.add(o.id);
      if (!open.length) for (const o of r.ways) if (o.main) first.add(o.id);
    },
    /** The forms weighed. @param {{ ways: CarryChoice[] }} r */
    tookForms(r) {
      forms = r.ways;
      if (!carry) carry = (forms.find((o) => o.recommended) || forms[0])?.id || null;
    },
    /** A way picked, or Send it as it is. @param {string} id */
    pick(id) {
      picked = kept.picked = true;
      choose(id);
    },
    /** A form picked: one past the line has room made before the message goes, so Compact leads (the hunt of
     *  carry-card). @param {string} id */
    pickForm(id) {
      if (id === carry) return;
      carry = kept.carry = id;
      if (chosen === SEND && !forms.find((o) => o.id === id)?.fits) choose(compactWay() || SEND);
    },
    /** A side model picked for this once; whether the ways are to be weighed again. @param {string} name */
    pickWriter(name) {
      if (!name || name === (writer ?? opts?.writer ?? "")) return false;
      writer = kept.model = name;
      return true;
    },
    /** What the weighing is asked for: the side model picked, null with none. */
    once: () => (writer == null ? null : { model: writer }),
    /** Whether Send it as it is is the way chosen. */
    sends: () => chosen === SEND,
    /** What Compact and send carries: the way, the side model where a kind of Filament's takes one, and the form the card
     *  shows — the server's own too: once Filament has made room the session starts from its compaction, no longer a lost
     *  one, and would carry the chat's own form (the review of 8bcb358fc). */
    compacts: () => ({ way: chosen, once: chosen && !/^way:/.test(chosen) && writer != null ? { model: writer } : null, carry: carry || undefined }),
    /** The form Send it as it is carries, where it is not the server's own, which keeps its why. */
    carries: () => (carry && carry !== ask.carry ? carry : undefined),
    /** The sentence while the act runs, and once room is made. */
    working: () => {
      const way = wayNow();
      return `Making room${way ? `: ${way.who} ${way.doing}` : ""}.${sends ? " Your message goes when it's done." : ""}`;
    },
    made: sends ? "Room made. Your message is on its way." : "Room made.",
    /** What is weighed while the card waits for its ways, or for them again. */
    weighing: () => (opts ? `Weighing the ways again for ${writer || "the side model picked"}…`
      : ask.kind === "cold" && ask.tokens == null ? "Checking fold and summary sizes, cost and time…"
      : "Weighing the ways: what each leaves, costs and takes…"),
    /** Who writes a summary, as the picker names it: the one picked here, else the session's. */
    writer: () => writer ?? opts?.writer ?? "",
    /** What the card shows now. */
    face() {
      const a = askNow();
      const ways = opts?.ways || [];
      const send = listed && canSend ? [sendRow()] : [];
      const firstWays = ways.filter((o) => first.has(o.id)).map(wayRow);
      const rest = ways.filter((o) => !first.has(o.id)).map(wayRow);
      const written = ways.filter((o) => o.writes);
      return {
        sentence: chosen === SEND ? `${askReason(a) || message}. ${summoned && pastLine(a) ? asIsLine(a, "") : "Your message goes now, as it is."}` : askSentence(a, wayNow(), message),
        ways: sendsFirst ? [...send, ...firstWays] : [...firstWays, ...send],
        rest,
        /** The fold over the rest, and over the way to stop being asked; null with neither. */
        more: rest.length ? `More ways (${rest.length})` : never ? "More" : null,
        /** The ways the side model picked here writes; null where none does, or none can be picked. It stands whatever
         *  way is chosen: one picked can make a summary possible that no model could write. */
        writerFor: opts?.writable && written.length ? `for ${quoted(written)}` : null,
        /** The forms a lost session's new one can carry, the server's own tagged Default. */
        forms: forms.map((o) => ({ id: o.id, label: o.label, sub: o.sub, title: o.title, tag: o.recommended ? "Default" : "", on: o.id === carry })),
        facts: askFacts(opts?.range && !ask.range ? { ...a, range: opts.range } : a),
        act: chosen === SEND
          ? { label: "Send", title: "Send your message now, the chat as it stands", off: false }
          : {
              label: midTurn ? "Compact at its next step" : sends ? "Compact and send" : "Compact",
              title: midTurn ? "The turn folds its older rounds into one summary at its next step" : sends ? "Make room the way chosen, then send your message" : "Make room the way chosen",
              // With ways listed and none that can run now, there is nothing to compact by: each listed way says why.
              off: ways.length > 0 && !ways.some((o) => !o.disabled && o.id === chosen),
            },
      };
    },
  };
}
