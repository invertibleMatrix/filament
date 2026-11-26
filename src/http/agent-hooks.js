// @ts-check
// The hook door (k1): a coding agent's hooks, each event POSTed under its session's own MCP door —
// `/mcp/<token>/hooks/<Event>` (adapters/agents/turn-bridge.js `hookAddress`), which Filament hands Claude Code in its
// session's settings (acp/toolset.js `claudeHooks`). The token opens the hooks as it opens the session's tools, and finds
// the session's running turn (each bridge's `contextForMcpToken`), whose own handle answers (`hookAnswer`, put on the
// turn by app/acp-turn.js). Under `/mcp/<token>/` the front door's guards already hold: this machine alone, a Host that
// names it, no page of another site, the drain's 503, the log's path without its token. Generic by design: the door
// reads the event from its address and the payload as it came, never the agent, so any agent whose hooks POST their
// event's payload takes it.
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
import { sendJson } from "../app/pipeline/respond.js";
import { SUMMARY_KEEPS } from "../app/sessions/compaction.js";
import { HOOK_EVENTS, HOOK_TIMEOUT_S, hookTimeoutS } from "../adapters/agents/turn-bridge.js";
import { readBody } from "./guards.js";

/**
 * Filament's answer to a PreCompact hook. Claude Code takes the body of an HTTP hook's answer to PreCompact, whole, as
 * added instructions for the summary it writes (`newCustomInstructions`, read from its program in claude-agent-sdk
 * 0.3.300), after the words its own `/compact` was given: so the body is the asks every summary of Filament's carries
 * (compaction.js `SUMMARY_KEEPS`), under `reason`, a key of its answer it acts on only beside a decision, which this
 * gives none of. An answer of `{}` would reach the summary as the words "{}".
 */
export const PRE_COMPACT_ANSWER = Object.freeze({ reason: SUMMARY_KEEPS });

/** What carrying on answers an event: nothing to say, but the summary's asks before a compaction. @param {string} event */
export const carryOn = (event) => (event === "PreCompact" ? PRE_COMPACT_ANSWER : {});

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
 * The door. `contextFor`: the session behind an MCP token, as Filament's MCP server finds it (http/mcp.js
 * `contextFor`), read at each call; `server`: the config's server section, now. `answerMs` and `heldMs`: the door's
 * waits (tests shorten them).
 * @param {{ contextFor: (token: string) => import("../core/ports.js").McpContext | null, server: () => any,
 *   log?: (level: string, msg: string) => void, answerMs?: number, heldMs?: (event: string) => number }} o
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, token: string, event: string) => Promise<void>}
 */
export function createAgentHookDoor({ contextFor, server, log = () => {}, answerMs = HOOK_ANSWER_MS, heldMs = heldAnswerMs }) {
  /**
   * A fault of Filament's own in answering a hook: said once on the turn's record, and in the log by its event alone
   * (its address holds the session's token).
   * @param {import("../core/ports.js").McpContext | null} ctx @param {string} event @param {string} why
   * @param {string} [answered]  what the agent was answered in words, where it was not carrying on (`carryOn`)
   */
  const fault = (ctx, event, why, answered = event === "PreCompact" ? "with the summary's asks alone" : "{}") => {
    const words = `the agent's ${event} hook was answered ${answered} (carry on): ${why}`;
    log("warn", `[hooks] ${words}`);
    ctx?.hookFault?.(words);
  };
  return async function agentHookDoor(req, res, token, event) {
    if (req.method !== "POST") {
      res.setHeader("allow", "POST");
      return void sendJson(res, 405, { error: "a hook takes a POST" });
    }
    if (!HOOK_EVENTS.includes(event)) return void sendJson(res, 404, { error: `Filament takes no hook at "${event.slice(0, 60)}": its hooks are ${HOOK_EVENTS.join(", ")}` });
    // A token that names no session is answered before its body is read, as the MCP door answers one.
    if (!contextFor(token)) return void sendJson(res, 404, { error: "unknown Filament MCP token (the conversation is gone)" });
    /** @type {string} */
    let text;
    const most = Math.min(HOOK_BODY_BYTES, Number(server().maxBodyBytes) || HOOK_BODY_BYTES);
    try {
      text = await readBody(req, most);
    } catch (/** @type {any} */ e) {
      if (e?.status !== 413) return void sendJson(res, 400, { error: "the body could not be read" });
      const cap = most >= 1024 * 1024 ? `${Math.round(most / (1024 * 1024))} MB` : `${Math.round(most / 1024)} KB`;
      fault(contextFor(token), event, `its payload was past ${cap}, so it never reached the turn`, "413");
      return void sendJson(res, 413, { error: "request body too large" });
    }
    /** @type {unknown} */
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return void sendJson(res, 400, { error: "a hook's body is its event's payload, as JSON" });
    }
    // Looked at again once its body is in: the turn may have ended meanwhile, or the next one taken the session.
    const ctx = contextFor(token);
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
      const { answer, own } = await answerOf(ctx, event, payload, gone.signal, /** @type {Promise<boolean>} */ (sent));
      // Carrying on, with what the turn said over it.
      if (!gone.signal.aborted) sendJson(res, 200, { ...carryOn(event), ...answer });
      wrote(own && !gone.signal.aborted);
    } finally {
      res.off("close", hungUp);
      wrote(false);
    }
  };

  /**
   * What the running turn answers the hook, `{}` where none runs or it has nothing to say, and on any fault of Filament's
   * — each said over carrying on (`carryOn`).
   * Its handle has `answerMs`, or, once it says it holds the hook for the person (`holding`), the event's own time less
   * the margin, from then. `own`: the answer is the handle's.
   * @param {import("../core/ports.js").McpContext | null} ctx @param {string} event @param {unknown} payload
   * @param {AbortSignal} signal  the agent hung the hook up @param {Promise<boolean>} sent  the handle's answer was written
   * @returns {Promise<{ answer: object, own: boolean }>}
   */
  async function answerOf(ctx, event, payload, signal, sent) {
    const none = { answer: {}, own: false };
    if (!ctx?.turn || ctx.turn.done) return none;
    const handle = ctx.hookAnswer;
    if (typeof handle !== "function") {
      fault(ctx, event, "its turn takes no hooks");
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
    try {
      const answer = await Promise.race([handle(event, payload, { signal, holding, sent }), deadline]);
      if (answer === late) {
        fault(ctx, event, `Filament's answer took past ${within / 1000} s`);
        return none;
      }
      if (!answer || typeof answer !== "object" || Array.isArray(answer)) {
        fault(ctx, event, "Filament's answer was no object");
        return none;
      }
      return { answer, own: true };
    } catch (/** @type {any} */ e) {
      fault(ctx, event, `Filament's answer failed (${String(e?.message ?? e).slice(0, 160)})`);
      return none;
    } finally {
      clearTimeout(timer);
    }
  }
}
