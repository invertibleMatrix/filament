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
// A hook never holds the agent. Claude Code reads a refused connection, an answer otherwise than 2xx and its own timeout
// as an error it carries on past; Filament answers `{}` (carry on) wherever it has nothing to say — no turn running, a
// turn that takes no hooks — and on any fault of its own: a handle that throws, answers no object, or takes past
// HOOK_ANSWER_MS, shorter than the hook's own time (HOOK_TIMEOUT_S), so the agent never waits it out. A fault is said once
// on the turn's record (`hookFault`).
import { sendJson } from "../app/pipeline/respond.js";
import { HOOK_EVENTS, HOOK_TIMEOUT_S } from "../adapters/agents/turn-bridge.js";
import { readBody } from "./guards.js";

/** How long the turn's handle has to answer a hook, in ms: the hook's own time less a margin for the way there and back. */
export const HOOK_ANSWER_MS = (HOOK_TIMEOUT_S - 5) * 1000;
/**
 * The most a hook's body may hold: an event's payload, a tool's input and its whole output among them (PostToolUse's
 * `tool_response`). One past it is answered 413, and the agent carries on; `server.maxBodyBytes` caps it too.
 */
export const HOOK_BODY_BYTES = 16 * 1024 * 1024;

/**
 * The door. `contextFor`: the session behind an MCP token, as Filament's MCP server finds it (http/mcp.js
 * `contextFor`), read at each call; `server`: the config's server section, now.
 * @param {{ contextFor: (token: string) => import("../core/ports.js").McpContext | null, server: () => any,
 *   log?: (level: string, msg: string) => void, answerMs?: number }} o
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, token: string, event: string) => Promise<void>}
 */
export function createAgentHookDoor({ contextFor, server, log = () => {}, answerMs = HOOK_ANSWER_MS }) {
  /**
   * A fault of Filament's own in answering a hook: said once on the turn's record, and in the log by its event alone
   * (its address holds the session's token).
   * @param {import("../core/ports.js").McpContext | null} ctx @param {string} event @param {string} why
   */
  const fault = (ctx, event, why) => {
    const words = `the agent's ${event} hook was answered {} (carry on): ${why}`;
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
      fault(contextFor(token), event, `its payload was past ${cap}, so it never reached the turn`);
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
    sendJson(res, 200, await answerOf(ctx, event, payload));
  };

  /**
   * What the running turn answers the hook, `{}` where none runs or it has nothing to say, and on any fault of Filament's.
   * @param {import("../core/ports.js").McpContext | null} ctx @param {string} event @param {unknown} payload
   * @returns {Promise<object>}
   */
  async function answerOf(ctx, event, payload) {
    if (!ctx?.turn || ctx.turn.done) return {};
    const handle = ctx.hookAnswer;
    if (typeof handle !== "function") {
      fault(ctx, event, "its turn takes no hooks");
      return {};
    }
    /** @type {NodeJS.Timeout | undefined} */
    let timer;
    const late = Symbol("late");
    try {
      const answer = await Promise.race([handle(event, payload), new Promise((r) => (timer = setTimeout(() => r(late), answerMs)))]);
      if (answer === late) {
        fault(ctx, event, `Filament's answer took past ${answerMs / 1000} s`);
        return {};
      }
      if (!answer || typeof answer !== "object" || Array.isArray(answer)) {
        fault(ctx, event, "Filament's answer was no object");
        return {};
      }
      return answer;
    } catch (/** @type {any} */ e) {
      fault(ctx, event, `Filament's answer failed (${String(e?.message ?? e).slice(0, 160)})`);
      return {};
    } finally {
      clearTimeout(timer);
    }
  }
}
