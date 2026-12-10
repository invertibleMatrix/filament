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
//   own config — such a chat opens with none of this machine's but Filament's own (app/chat-servers.js `serversFor`);
// - its own timers where Filament's come_back stands in for them, or in a sub-agent, whose run ends with its report
//   (`CLAUDE_OWN_WAKES`);
// - in a chat whose person switched one of the loop's tools off (`loop.tools`), its own of that kind (`CLAUDE_HELD_FOR`,
//   SS-28), which its standing words name as not offered (acp/toolset.js `offNamed`);
// - in every session, its `use_tool` that reads what it calls, or the arguments it calls it with, from a file of its own
//   (`grokCallInFile`): the switch and Filament's own server would judge a call that is not the one that runs, and the
//   file is read past every fence. The same call with its tool and arguments in it is judged as any.
// Each refusal's words reach its model in the prompt that carries its turn on (refusal-words.js `refusedPrompt`).
import { agentKey } from "../../../core/catalogues.js";
import { handOffWords } from "../../../core/tools-off.js";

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
 * its pictures and videos, made on the person's account; and 2.0's list and read of its MCP servers' resources, the
 * servers of the person's own config as its `use_tool`'s are (probed offline on 2.0.15). Its timers' list only reads
 * its own.
 */
export const GROK_AGENTS_CHAT_OFF = Object.freeze(["web_search", "scheduler_create", "scheduler_delete", "send_feedback", "image_gen", "image_edit", "image_to_video", "reference_to_video", "ListMcpResources", "FetchMcpResource"]);
/** Grok Build's own timers (read on 1.0.96): their setting, taking away and list, as Claude Code's are held back whole. */
export const GROK_OWN_WAKES = Object.freeze(["scheduler_create", "scheduler_delete", "scheduler_list"]);
/** Grok Build's own tools that run a command (read on 1.0.96), which the switch reads by the shell that runs them. */
export const GROK_COMMANDS = Object.freeze(["run_terminal_command", "monitor"]);
/**
 * Grok Build's own tools by the loop's switch that stands for them (SS-28), as Claude Code's are (acp/toolset.js
 * `CLAUDE_HELD_FOR`); its commands go by their shell's (`grokSwitchesOf`). Its plan mode, its search of its tools'
 * catalogue and its timers' list are inner steps no switch stands for; its tools for a command's output and its end serve
 * its own sub-agents too, so no switch holds them, as none holds Claude Code's. It has no fetch of a page of its own. 2.0's
 * Delete is a change, as the switch reads it (turn-bridge.js `loopCalls`).
 */
export const GROK_HELD_FOR = Object.freeze({
  read: Object.freeze(["read_file"]),
  write: Object.freeze(["write"]),
  edit: Object.freeze(["search_replace", "Delete"]),
  grep: Object.freeze(["grep"]),
  glob: Object.freeze(["list_dir"]),
  ask: GROK_OWN_ASK,
  plan: Object.freeze(["todo_write"]),
  web_search: Object.freeze(["web_search"]),
});

/** The words a sub-agent's model reads for a call of its own sub-agent tool, as the loop's (agent/tools.js). */
const SUB_REFUSAL = "Not run: a sub-agent launches none of its own — do the work yourself.";
/** The words a sub-agent's model reads for its question to the person, as a fork's of the loop's (agent/tools.js). */
const SUB_ASK_REFUSAL = "Not run: you are a sub-agent, and nobody can answer a question mid-task. Decide what you can, and put the open question in your report.";
/** The words any other session's model reads for it. */
const OWN_REFUSAL = "Not run: your own sub-agent tools are off in this session. Filament's `agent` tool launches sub-agents here: call it directly, by its own name.";
/** The words an agents' chat's model reads for a call that reaches past its folder. */
const AGENTS_CHAT_REFUSAL =
  "Not run: this is another machine's agents' chat, which reaches nothing past its folder into what is the person's own here — the web, timers that start a turn later, feedback and pictures made on their account, the MCP servers of their own config.";
/** The words a chat's model reads for its own timer where Filament's come_back stands in for it. */
const WAKES_REFUSAL = "Not run: your own timers are off in this session. Filament's `come_back` brings you back to this chat later: call it directly, by its own name.";
/** The words a sub-agent's model reads for its own timer, as its standing words say (app/agent-context.js `workBlock`). */
const SUB_WAKES_REFUSAL = "Not run: set no timer of your own — your run ends with your report, and nothing of Filament's waits for it to fire.";
/** The words for a command in the background where the person switched background commands off alone, as `handOffWords`. */
const BACKGROUND_OFF_REFUSAL = "Not run: commands in the background are not offered in this session — the developer switched them off for this chat. Run the command in the foreground, or carry on without it.";
/** The words a model reads for a call of its `use_tool` that keeps what it calls, or its arguments, in a file (`grokCallInFile`). */
const CALL_IN_FILE_REFUSAL = "Not run: Filament judges each tool call by the tool and the arguments it names, and this use_tool keeps them in a file. Call use_tool again with tool_name and tool_input in the call itself.";

/**
 * Grok Build's `use_tool` input that names a file it reads the call from itself (read offline on 1.0.96): `file`, the
 * whole call, the tool and its arguments; `tool_input_file`, its arguments beside the tool it names.
 */
const GROK_CALL_FILES = Object.freeze(["file", "tool_input_file"]);

/**
 * Whether a call of Grok Build's own `tool` with `input` is its `use_tool` taking what it calls, or what it calls it
 * with, from a file it reads itself (`GROK_CALL_FILES`): the call any judgement of Filament's reads is not the one that
 * runs, and the file is read by no fence. @param {string} tool @param {any} input
 */
export const grokCallInFile = (tool, input) => tool === "use_tool" && !!input && typeof input === "object" && GROK_CALL_FILES.some((k) => input[k] != null);

/**
 * Whether the upstream's agent's own tools are refused at each call where they are off, its program taking no switch
 * that leaves them out: Grok Build's.
 * @param {any} upstream
 */
export const refusesAtCall = (upstream) => agentKey(upstream) === "grok-build";

/**
 * How a session stands for the calls refused in it: a sub-agent's (`sub`); with Filament's agent tool or its team's
 * (`launch`); another machine's agents' chat, fenced (`agentsChat`); one where come_back stands in for the agent's own
 * timers, or a sub-agent's (`wakes`); the loop's switches the person turned off (`off`, `loop.tools`); the shell Grok
 * Build runs its commands in (`shell`, acp/grok-shell.js `reads`: null where it may be any); and the names its model
 * reads its tools by, where its version's differ from its calls' (`names`, acp/profile.js `toolNames`: Grok Build 2.0's).
 * @typedef {{ sub: boolean, launch: boolean, agentsChat: boolean, wakes?: boolean, off?: readonly string[], shell?: string | null, names?: Readonly<Record<string, string>> | null }} HeldAt
 */

/**
 * Grok Build's own tool a call is of, by its own word on it (`_meta["x.ai/tool"]`), or 2.0's Delete, which says none:
 * its kind alone names it (probed offline on 2.0.15). Null for any other call. @param {any} tc
 */
export function grokToolOf(tc) {
  const said = tc?._meta?.["x.ai/tool"];
  if (said?.namespace === "grok_build") return String(said.name || "") || null;
  return !said && String(tc?.kind || "").toLowerCase() === "delete" ? "Delete" : null;
}

/**
 * A call Filament refuses at its agent's ask in the session as it stands (`refusesAtCall`), with the record's why and
 * the words its model reads; null for any other. `calls`: the call as the switch reads it (turn-bridge.js `loopCalls`),
 * whose Filament's own hand (`hand`) is never refused here.
 * @param {any} upstream @param {any} tc  the ACP tool call @param {unknown} calls @param {HeldAt} at
 * @returns {{ tool: string, why: string, text: string } | null}
 */
export function heldCall(upstream, tc, calls, at) {
  if (!refusesAtCall(upstream) || !Array.isArray(calls)) return null;
  const tool = grokToolOf(tc);
  return tool ? grokRefusal(tool, tc?.rawInput, at) : null;
}

/** Grok Build's own tools 2.0 has and 1.0.96 had none of (probed offline on both): no name of a model given no `names`. */
const GROK_TWO_ONLY = Object.freeze(["Delete", "ListMcpResources", "FetchMcpResource", "Execute", "CreateGoal", "UpdateGoal", "SwitchMode", "CreatePlan"]);
/**
 * A tool of Grok Build's by the name its model reads it by (`names`: 2.0's), or by its own where its model reads that
 * (1.0.96's); null for one its model has none of. @param {string} tool @param {Readonly<Record<string, string>> | null | undefined} names
 */
const modelsName = (tool, names) => (names ? (names[tool] ?? null) : GROK_TWO_ONLY.includes(tool) ? null : tool);

/**
 * The loop's switches that stand for a call of Grok Build's own `tool` with `input`: its tool's of GROK_HELD_FOR, and a
 * command's (GROK_COMMANDS) by the shell that runs it, as the switch reads it (turn-bridge.js `loopCalls`): `powershell`
 * where it is one, both where it may be any (null, which the switch reads as either), else `bash` — with
 * `bash_background` where it runs in the background: its monitor always, a command it asks `is_background` of (read on
 * 1.0.96).
 * @param {string} tool @param {any} input @param {string | null | undefined} shell
 * @returns {string[]}
 */
export function grokSwitchesOf(tool, input, shell) {
  const shells = shell === "powershell" ? ["powershell"] : shell == null ? ["bash", "powershell"] : ["bash"];
  if (GROK_COMMANDS.includes(tool)) return [...shells, ...(tool === "monitor" || input?.is_background === true ? ["bash_background"] : [])];
  return Object.entries(GROK_HELD_FOR)
    .filter(([, tools]) => tools.includes(tool))
    .map(([sw]) => sw);
}

/**
 * Why Filament refuses a call of Grok Build's own `tool` with `input` in a session that stands as `at` says, with the
 * words its model reads, which name the tool as it reads it (`names`); null where it goes to the switch.
 * @param {string} tool @param {any} input @param {HeldAt} at
 * @returns {{ tool: string, why: string, text: string } | null}
 */
export function grokRefusal(tool, input, { sub, launch, agentsChat, wakes = false, off = [], shell = null, names = null }) {
  if ((sub || launch) && GROK_OWN_AGENTS.includes(tool)) return { tool, why: "its own sub-agents are off in this session", text: sub ? SUB_REFUSAL : OWN_REFUSAL };
  if (sub && GROK_OWN_ASK.includes(tool)) return { tool, why: "a sub-agent's question has nobody to answer it mid-task", text: SUB_ASK_REFUSAL };
  if (agentsChat && (GROK_AGENTS_CHAT_OFF.includes(tool) || tool === "use_tool")) return { tool, why: "another machine's agents' chat reaches nothing of the person's past its folder", text: AGENTS_CHAT_REFUSAL };
  if (grokCallInFile(tool, input)) return { tool, why: "what it calls, or its arguments, are in a file it reads itself, which no judgement of Filament's reads", text: CALL_IN_FILE_REFUSAL };
  if (wakes && GROK_OWN_WAKES.includes(tool)) return { tool, why: sub ? "a sub-agent's run ends with its report" : "Filament's come_back stands in for its own timers", text: sub ? SUB_WAKES_REFUSAL : WAKES_REFUSAL };
  const switched = grokSwitchesOf(tool, input, shell).filter((sw) => off.includes(sw));
  // In the words a call of Filament's own hand switched off is answered (core/tools-off.js).
  if (switched.length) return { tool, why: `the person switched ${switched.join(" and ")} off for this chat`, text: switched.every((sw) => sw === "bash_background") ? BACKGROUND_OFF_REFUSAL : handOffWords(modelsName(tool, names) ?? tool) };
  return null;
}

/**
 * Grok Build's own tools Filament refuses at every call in a session that stands as `at` says (`grokRefusal`): a
 * command only where it is refused in the foreground too. By the names its model reads them by (`names`), each once,
 * those its model has none of left out.
 * @param {HeldAt} at @returns {string[]}
 */
export function grokRefused(at) {
  const tools = new Set([...GROK_OWN_AGENTS, ...GROK_OWN_ASK, ...GROK_AGENTS_CHAT_OFF, "use_tool", ...GROK_OWN_WAKES, ...Object.values(GROK_HELD_FOR).flat(), ...GROK_COMMANDS]);
  const named = [...tools].filter((t) => grokRefusal(t, {}, at)).map((t) => modelsName(t, at.names));
  return [...new Set(named.filter((n) => n !== null))];
}

/**
 * Grok Build's own tools the person's switches `off` refuse at their call, as its standing words name them beside
 * Filament's (SS-28, acp/toolset.js `offNamed`): each refused at every call, and its commands' background where only that
 * is refused — by the names its model reads them by (`names`, Grok Build 2.0's; acp/profile.js `toolNames`).
 * @param {readonly string[]} off @param {string | null | undefined} shell
 * @param {Readonly<Record<string, string>> | null} [names]
 * @returns {string[]}
 */
export function grokOffNamed(off, shell, names = null) {
  const at = { sub: false, launch: false, agentsChat: false, off, shell, names };
  const every = grokRefused(at);
  const command = modelsName("run_terminal_command", names);
  const background = command && !every.includes(command) && grokRefusal("run_terminal_command", { is_background: true }, at) ? [names ? `${command} in the background (its background commands)` : "run_terminal_command's is_background (its background commands)"] : [];
  return [...every, ...background];
}
