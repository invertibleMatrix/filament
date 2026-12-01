// @ts-check
// Calls of an agent's own tools that Filament refuses at its ask (t-grok-subagents), for an agent whose program takes no
// switch over ACP that leaves them out of its list while every call it makes comes to the chat's switch: Grok Build's
// (own-agents.js says what was tried; acp/grok-ask.js its hook). Refused so, as Claude Code's session is opened without
// their like (acp/toolset.js):
// - its own sub-agent tools in a sub-agent's session, and where Filament's agent tool or its team's stands in for them
//   (`CLAUDE_OWN_AGENTS`): their helpers would be no sub-agent of Filament's — its page and its wait know nothing of
//   them, and no apply holds their work;
// - its own question to the person in a sub-agent's session (`CLAUDE_OWN_ASK`), as the loop's sub-agent goes without
//   its ask: nobody answers it mid-task, and it puts what is open in its report;
// - in another machine's agents' chat, those that reach past its folder into what is the person's here
//   (`CLAUDE_AGENTS_CHAT_OFF`, and Filament's own agent's agent/turn.js `AGENTS_CHAT_OFF`): the web on their account, a
//   timer that starts a turn later by itself, feedback and pictures made on their account, and the MCP servers of their
//   own config — such a chat opens with none of this machine's but Filament's own (app/chat-servers.js `serversFor`).
// Each refusal's words reach its model in the prompt that carries its turn on (refusal-words.js `refusedPrompt`).
import { agentKey } from "../../../core/catalogues.js";

/**
 * Grok Build's own sub-agent tools, by its own word on a call (`_meta["x.ai/tool"]`): `spawn_subagent`, and `workflow`,
 * a script that runs many sub-agents as one background job (its own description, read on 1.0.96).
 */
export const GROK_OWN_AGENTS = Object.freeze(["spawn_subagent", "workflow"]);
/** Grok Build's own question to the person (read on 1.0.96), which Filament puts on the page as its ask (acp/bridge.js). */
export const GROK_OWN_ASK = Object.freeze(["ask_user_question"]);
/**
 * Grok Build's own tools that reach past its folder into what is the person's here (read on 1.0.96): its web search,
 * the timers it sets and takes away (`durable` ones outlive the session by up to seven days), its feedback to xAI, and
 * its pictures and videos, made on the person's account. Its timers' list only reads its own.
 */
export const GROK_AGENTS_CHAT_OFF = Object.freeze(["web_search", "scheduler_create", "scheduler_delete", "send_feedback", "image_gen", "image_edit", "image_to_video", "reference_to_video"]);

/** The words a sub-agent's model reads for a call of its own sub-agent tool, as the loop's (agent/tools.js). */
const SUB_REFUSAL = "Not run: a sub-agent launches none of its own — do the work yourself.";
/** The words a sub-agent's model reads for its question to the person, as a fork's of the loop's (agent/tools.js). */
const SUB_ASK_REFUSAL = "Not run: you are a sub-agent, and nobody can answer a question mid-task. Decide what you can, and put the open question in your report.";
/** The words any other session's model reads for it. */
const OWN_REFUSAL = "Not run: your own sub-agent tools are off in this session. Filament's `agent` tool launches sub-agents here: call it directly, by its own name.";
/** The words an agents' chat's model reads for a call that reaches past its folder. */
const AGENTS_CHAT_REFUSAL =
  "Not run: this is another machine's agents' chat, which reaches nothing past its folder into what is the person's own here — the web, timers that start a turn later, feedback and pictures made on their account, the MCP servers of their own config.";

/**
 * Whether the upstream's agent's own tools are refused at each call where they are off, its program taking no switch
 * that leaves them out: Grok Build's.
 * @param {any} upstream
 */
export const refusesAtCall = (upstream) => agentKey(upstream) === "grok-build";

/**
 * A call Filament refuses at its agent's ask in the session as it stands (`refusesAtCall`), with the record's why and
 * the words its model reads; null for any other. `calls`: the call as the switch reads it (turn-bridge.js `loopCalls`),
 * whose Filament's own hand (`hand`) is never refused here.
 * @param {any} upstream @param {any} tc  the ACP tool call @param {unknown} calls
 * @param {{ sub: boolean, launch: boolean, agentsChat: boolean }} at  the session is a sub-agent's; it has Filament's
 *   agent tool or its team's; it is another machine's agents' chat, fenced
 * @returns {{ tool: string, why: string, text: string } | null}
 */
export function heldCall(upstream, tc, calls, { sub, launch, agentsChat }) {
  if (!refusesAtCall(upstream) || !Array.isArray(calls)) return null;
  const said = tc?._meta?.["x.ai/tool"];
  if (said?.namespace !== "grok_build") return null;
  const tool = String(said.name || "");
  if ((sub || launch) && GROK_OWN_AGENTS.includes(tool)) return { tool, why: "its own sub-agents are off in this session", text: sub ? SUB_REFUSAL : OWN_REFUSAL };
  if (sub && GROK_OWN_ASK.includes(tool)) return { tool, why: "a sub-agent's question has nobody to answer it mid-task", text: SUB_ASK_REFUSAL };
  if (agentsChat && (GROK_AGENTS_CHAT_OFF.includes(tool) || tool === "use_tool")) return { tool, why: "another machine's agents' chat reaches nothing of the person's past its folder", text: AGENTS_CHAT_REFUSAL };
  return null;
}
