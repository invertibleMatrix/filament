// @ts-check
// The hook door (k1): a coding agent's hooks, each event POSTed under its session's own MCP door —
// `/mcp/<token>/hooks/<Event>` (adapters/agents/turn-bridge.js `hookAddress`), which Filament hands Claude Code in its
// session's settings (acp/toolset.js `claudeHooks`). The token opens the hooks as it opens the session's tools, and finds
// the session's running turn (each bridge's `contextForMcpToken`) — or, where its agent runs one session's hooks before
// another's calls, the turn on the session the hook names (`hookFor`) —, whose own handle answers (`hookAnswer`, put on
// the turn by app/acp-turn.js). Under `/mcp/<token>/` the front door's guards already hold: this machine alone, a Host that
// names it, no page of another site, the drain's 503, the log's path without its token. Generic by design: the door
// reads the event from its address and the payload as it came, never the agent, so any agent whose hooks POST their
// event's payload takes it. Codex's hooks come as calls of a tool of Filament's MCP server instead (codex/hooks.js),
// answered the same way (`answer`), in Codex's words (http/mcp.js).
//
// A hook never holds the agent past what Filament has to say. Claude Code reads a refused connection, an answer otherwise
// than 2xx and its own timeout as an error it carries on past; Filament answers `{}` (carry on) wherever it has nothing
// to say — no turn running, a turn that takes no hooks — and on any fault of its own: a handle that throws, answers no
// object, or takes past HOOK_ANSWER_MS, shorter than the hook's own time (HOOK_TIMEOUT_S), so the agent never waits it
// out. A fault is said once on the turn's record (`hookFault`). One wait alone is longer: the person's answer to a call
// the session's switch asks about, put to them from the hook before that call (k2) — the handle says it holds the hook
// for it (`holding`), and the door then waits up to the event's own time less the same margin (turn-bridge.js
// `hookTimeoutS`), never past it. Should the agent hang the hook up meanwhile — its turn cancelled, or its HTTP client
// giving up —, the handle hears it (`signal`), and hands its question to the agent's own ask. Whether the handle's own
// answer reached the agent, it hears too (`sent`): what it marks done for that answer waits for it.
//
// Carrying on says one thing more before a compaction (k7): what Filament asks of every summary (`PRE_COMPACT_ANSWER`),
// whoever answers — the turn, or the door where no turn runs (an agent that compacts while idle) or Filament faulted.
// And after a call, the call's result with the text the chat hides from its model taken out (k15, TL-16:
// `resultRedacted`), whoever answers too — the turn, or the door where none runs (a cycle the agent began by itself) or
// the turn's answer came late or failed —, read from the chat's settings as they stand, as its MCP tools' answers are.
//
// An agent whose own rules run a call its hook leaves undecided, unasked — Grok Build's auto-approvals (acp/grok-ask.js)
// — is answered otherwise where Filament has nothing to say (`fallback`): its own ask, the chat's switch, for a hook of
// its at a door of its own (`/mcp/ask/<token>`, a conversation's token there), a token that names no conversation among
// them — never carrying on, which would run the call judged by nobody.
import { sendJson } from "../app/pipeline/respond.js";
import { SUMMARY_KEEPS, SUMMARY_KEEPS_CHAT } from "../app/sessions/compaction.js";
import { HOOK_EVENTS, HOOK_TIMEOUT_S, hookTimeoutS } from "../adapters/agents/turn-bridge.js";
import { redactedValue } from "../core/redact.js";
import { readBody } from "./guards.js";

/**
 * Filament's answer to a PreCompact hook. Claude Code takes the body of an HTTP hook's answer to PreCompact, whole, as
 * added instructions for the summary it writes (`newCustomInstructions`, read from its program in claude-agent-sdk
 * 0.3.300), after the words its own `/compact` was given: so the body is the asks every summary of Filament's carries
 * (compaction.js `SUMMARY_KEEPS`), under `reason`, a key of its answer it acts on only beside a decision, which this
 * gives none of. An answer of `{}` would reach the summary as the words "{}".
 */
export const PRE_COMPACT_ANSWER = Object.freeze({ reason: SUMMARY_KEEPS });
/** The same where Filament holds the chat's rules and hands them back after it (core/kept-rules.js). */
export const PRE_COMPACT_CHAT = Object.freeze({ reason: SUMMARY_KEEPS_CHAT });

/** What carrying on answers an event: nothing to say, but the summary's asks before a compaction. @param {string} event @param {boolean} [holdsRules] */
export const carryOn = (event, holdsRules = false) => (event !== "PreCompact" ? {} : holdsRules ? PRE_COMPACT_CHAT : PRE_COMPACT_ANSWER);

/**
 * A call's result with the text a chat hides from its model taken out, as Claude Code takes it from the hook after the
 * call (`hookSpecificOutput.updatedToolOutput`, which replaces the result before its model reads it: claude.exe
 * 0.3.300): every string of the payload's `tool_response`, at any depth, through the redaction — its shape kept, which
 * Claude Code checks against its tool's own, keeping the original where it does not fit. Null where nothing matched: a
 * rewrite that only repeats the result would race another hook's real one, the last write winning (Claude Code's own
 * words on the field).
 * @param {unknown} payload @param {((text: string) => string) | null} redact
 * @returns {{ hookEventName: "PostToolUse", updatedToolOutput: unknown } | null}
 */
export function resultRedacted(payload, redact) {
  const response = /** @type {any} */ (payload)?.tool_response;
  if (!redact || response === undefined) return null;
  const out = redactedValue(response, redact);
  return out == null ? null : { hookEventName: "PostToolUse", updatedToolOutput: out };
}

/** The margin the door keeps under a hook's own time for the way there and back, in seconds. */
const MARGIN_S = 5;
/** How long the turn's handle has to answer a hook, in ms: the hook's own time less a margin for the way there and back. */
export const HOOK_ANSWER_MS = (HOOK_TIMEOUT_S - MARGIN_S) * 1000;
/**
 * How long the door waits for a handle that holds a hook for the person's answer (`holding`), in ms: the event's own
 * time less the same margin.
 * @param {string} event
 */
export const heldAnswerMs = (event) => (hookTimeoutS(event) - MARGIN_S) * 1000;
/**
 * The most a hook's body may hold: an event's payload, a tool's input and its whole output among them (PostToolUse's
 * `tool_response`). One past it is answered 413, and the agent carries on; `server.maxBodyBytes` caps it too.
 */
export const HOOK_BODY_BYTES = 16 * 1024 * 1024;

/**
 * One hook's answer, whichever way it came (`answer`): its session's token, its event, its payload; `signal`, the agent
 * hung it up; `sent`, the answer was written to the agent, which its caller says once it wrote it or could not.
 * → `body`, Filament's answer in Claude Code's words; `own`, whether it is the turn's own (else carrying on).
 * @typedef {(token: string, event: string, payload: unknown, o: { signal: AbortSignal, sent: Promise<boolean> }) => Promise<{ body: object, own: boolean }>} HookAnswer
 */
/**
 * The door. `contextFor`: the session behind an MCP token, as Filament's MCP server finds it (http/mcp.js
 * `contextFor`), read at each call; `server`: the config's server section, now. `redactOf`: the redaction of the chat
 * a session's calls are for (`privacy.redact`), as its settings stand — null for none; it throws where they cannot be
 * read (sessions/service.js `redactorFor`). `answerMs` and `heldMs`: the door's waits (tests shorten them).
 * The door's own answer goes the same way for a hook that comes other than by HTTP (`answer`): Codex's call Filament's
 * MCP server's hook tool (codex/hooks.js), which answers them in Codex's words.
 * `fallback`: what a door of an agent whose own rules run a call its hook leaves undecided answers where Filament has
 * nothing to say — no turn running, a fault of its own, a token that names no session (answered so, never 404) —, and
 * its words on the record (Grok Build's ask: acp/grok-ask.js `GROK_ASK_ANSWER`); none: carrying on (`carryOn`).
 * @param {{ contextFor: (token: string) => import("../core/ports.js").McpContext | null, server: () => any,
 *   redactOf?: ((chainId: string) => ((text: string) => string) | null) | null,
 *   log?: (level: string, msg: string) => void, answerMs?: number, heldMs?: (event: string) => number,
 *   fallback?: { answer: object, said: string } | null }} o
 * @returns {((req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, token: string, event: string) => Promise<void>) & { answer: HookAnswer }}
 */
export function createAgentHookDoor({ contextFor, server, redactOf = null, log = () => {}, answerMs = HOOK_ANSWER_MS, heldMs = heldAnswerMs, fallback = null }) {
  /**
   * A fault of Filament's own in answering a hook: said once on the turn's record, and in the log by its event alone
   * (its address holds the session's token).
   * @param {import("../core/ports.js").McpContext | null} ctx @param {string} event @param {string} why
   * @param {string} [answered]  what the agent was answered in words, where it was not carrying on (`carryOn`)
   */
  const fault = (ctx, event, why, answered = fallback ? fallback.said : event === "PreCompact" ? "with the summary's asks alone" : "{}") => {
    const words = `the agent's ${event} hook was answered ${answered}${fallback ? "" : " (carry on)"}: ${why}`;
    log("warn", `[hooks] ${words}`);
    ctx?.hookFault?.(words);
  };
  /**
   * The rewrite a call's result is owed under its chat's redaction (`resultRedacted`), null for none: the chat its turn
   * names, else the one its conversation was last given (`privacyChain`), as its settings stand — where they cannot be
   * read, or no chat is known, as the running turn read them (`redact`, none where its chat redacts nothing; a fork that
   * weighs the person's note has the turn's it was forked from). With neither, none, said in the log: a hook cannot keep
   * back a result its agent's tool already made.
   * @param {import("../core/ports.js").McpContext | null} ctx @param {unknown} payload
   */
  const owedRewrite = (ctx, payload) => {
    if (!redactOf || !ctx || /** @type {any} */ (payload)?.tool_response === undefined) return null;
    const chat = ctx.chain ?? ctx.privacyChain ?? null;
    /** @type {((text: string) => string) | null} */
    let redact = null;
    try {
      if (!chat) throw new Error("no chat");
      redact = redactOf(chat);
    } catch {
      if (!ctx.redact && (!ctx.turn || ctx.turn.done)) {
        fault(ctx, "PostToolUse", chat ? "the chat's settings could not be read, so the text it hides was not taken out" : "no chat of Filament's is known for this session, so nothing its settings hide was taken out", "with its call's result as it was");
        return null;
      }
      redact = ctx.redact ?? null;
    }
    return resultRedacted(payload, redact);
  };
  /**
   * What a hook is answered: the session its token names looked up as its payload is in — the turn may have ended
   * meanwhile, or the next one taken the session —, or the session the payload names where its agent runs this
   * address's hooks before other sessions' calls too (`hookFor`), carrying on with what the turn said over it, and the
   * call's result rewritten beside its words where the chat's redaction owes one, known before the turn is asked, so it
   * never waits on the turn's answer, and said whatever that answer is.
   * @type {HookAnswer}
   */
  const answer = async (token, event, payload, { signal, sent }) => {
    const at = contextFor(token);
    const ctx = at?.hookFor?.(payload) ?? at;
    const rewrite = event === "PostToolUse" ? owedRewrite(ctx, payload) : null;
    const { answer: said, own } = await answerOf(ctx, event, payload, signal, sent, !!rewrite);
    const s = /** @type {any} */ (said);
    if (event === "PreCompact" && ctx?.holdsRules === true && ctx.conv) ctx.conv.sizeAsked = true;
    return { body: { ...carryOn(event, ctx?.holdsRules === true), ...s, ...(rewrite ? { hookSpecificOutput: { ...s.hookSpecificOutput, ...rewrite } } : {}) }, own };
  };
  return Object.assign(agentHookDoor, { answer });

  /** @param {import("node:http").IncomingMessage} req @param {import("node:http").ServerResponse} res @param {string} token @param {string} event */
  async function agentHookDoor(req, res, token, event) {
    if (req.method !== "POST") {
      res.setHeader("allow", "POST");
      return void sendJson(res, 405, { error: "a hook takes a POST" });
    }
    if (!HOOK_EVENTS.includes(event)) return void sendJson(res, 404, { error: `Filament takes no hook at "${event.slice(0, 60)}": its hooks are ${HOOK_EVENTS.join(", ")}` });
    // A token that names no session is answered before its body is read, as the MCP door answers one — or, at a door with
    // a fallback, by it: an error would leave the call to its agent's own rules.
    if (!contextFor(token)) {
      if (!fallback) return void sendJson(res, 404, { error: "unknown Filament MCP token (the conversation is gone)" });
      req.resume();
      return void sendJson(res, 200, { ...carryOn(event), ...fallback.answer });
    }
    /** @type {string} */
    let text;
    const most = Math.min(HOOK_BODY_BYTES, Number(server().maxBodyBytes) || HOOK_BODY_BYTES);
    // A body that never reaches the turn is an error — or, at a door with a fallback, its answer, said on the record: an
    // error would leave the call to its agent's own rules.
    /** @param {number} status @param {string} error @param {string} why @param {string} said */
    const unread = (status, error, why, said) => {
      fault(contextFor(token), event, why, fallback ? undefined : said);
      return void (fallback ? sendJson(res, 200, { ...carryOn(event), ...fallback.answer }) : sendJson(res, status, { error }));
    };
    try {
      text = await readBody(req, most);
    } catch (/** @type {any} */ e) {
      if (e?.status !== 413) return fallback ? unread(400, "", "its body could not be read", "") : void sendJson(res, 400, { error: "the body could not be read" });
      const cap = most >= 1024 * 1024 ? `${Math.round(most / (1024 * 1024))} MB` : `${Math.round(most / 1024)} KB`;
      return unread(413, "request body too large", `its payload was past ${cap}, so it never reached the turn`, "413");
    }
    /** @type {unknown} */
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return fallback ? unread(400, "", "its body was no JSON", "") : void sendJson(res, 400, { error: "a hook's body is its event's payload, as JSON" });
    }
    // The agent hanging the hook up before its answer: its turn was cancelled, or it gave up on it.
    const gone = new AbortController();
    const hungUp = () => {
      if (!res.writableFinished) gone.abort();
    };
    res.once("close", hungUp);
    /** @type {(own: boolean) => void} */
    let wrote = () => {};
    /** Whether the handle's own answer was written to the agent: false for a hang-up, and for `{}` said in its place. */
    const sent = new Promise((r) => (wrote = r));
    try {
      const { body, own } = await answer(token, event, payload, { signal: gone.signal, sent: /** @type {Promise<boolean>} */ (sent) });
      if (!gone.signal.aborted) sendJson(res, 200, body);
      wrote(own && !gone.signal.aborted);
    } finally {
      res.off("close", hungUp);
      wrote(false);
    }
  }

  /**
   * What the running turn answers the hook, `{}` where none runs or it has nothing to say, and on any fault of Filament's
   * — each said over carrying on (`carryOn`), and beside the result's rewrite where one is owed (`rewritten`, which a
   * fault on the record says it was answered with); the door's `fallback` in place of `{}` where it has one.
   * Its handle has `answerMs`, or, once it says it holds the hook for the person (`holding`), the event's own time less
   * the margin, from then. `own`: the answer is the handle's.
   * @param {import("../core/ports.js").McpContext | null} ctx @param {string} event @param {unknown} payload
   * @param {AbortSignal} signal  the agent hung the hook up @param {Promise<boolean>} sent  the handle's answer was written
   * @param {boolean} rewritten  the call's result goes back rewritten whatever the handle says
   * @returns {Promise<{ answer: object, own: boolean }>}
   */
  async function answerOf(ctx, event, payload, signal, sent, rewritten) {
    const none = { answer: fallback ? fallback.answer : {}, own: false };
    /** A fault, said with what the agent was answered in its place. @param {string} why */
    const faulted = (why) => fault(ctx, event, why, rewritten ? "with its call's result redacted alone" : undefined);
    // A fork that only reads binds no turn — one that weighs the person's note beside the running turn (k16), one that
    // writes Filament's summary (AC5-4) —: its own handle answers it.
    if (!ctx?.ownHooks && (!ctx?.turn || ctx.turn.done)) return none;
    const handle = ctx.hookAnswer;
    if (typeof handle !== "function") {
      faulted("its turn takes no hooks");
      return none;
    }
    /** @type {NodeJS.Timeout | undefined} */
    let timer;
    const late = Symbol("late");
    /** How long the handle has now: `answerMs`, or the held wait once it holds the hook for the person. */
    let within = answerMs;
    /** @type {(v: typeof late) => void} */
    let lateNow = () => {};
    const deadline = new Promise((r) => {
      lateNow = r;
      timer = setTimeout(() => r(late), within);
    });
    /** The handle holds the hook for the person's answer: the door waits the held time from now, which it is told. */
    const holding = () => {
      clearTimeout(timer);
      within = heldMs(event);
      timer = setTimeout(() => lateNow(late), within);
      return within;
    };
    // Answered in the handle's place, its time run out: the handle hears it as a hang-up, so no card goes up for an answer
    // nobody will send (acp/bridge.js `#hookJudged`).
    const over = new AbortController();
    try {
      const answer = await Promise.race([handle(event, payload, { signal: AbortSignal.any([signal, over.signal]), holding, sent }), deadline]);
      if (answer === late) {
        over.abort();
        faulted(`Filament's answer took past ${within / 1000} s`);
        return none;
      }
      if (!answer || typeof answer !== "object" || Array.isArray(answer)) {
        faulted("Filament's answer was no object");
        return none;
      }
      return { answer, own: true };
    } catch (/** @type {any} */ e) {
      faulted(`Filament's answer failed (${String(e?.message ?? e).slice(0, 160)})`);
      return none;
    } finally {
      clearTimeout(timer);
    }
  }
}
