// @ts-check
/**
 * A coding agent's own tools that Filament's stand in for, off in the processes Filament starts for it where the agent
 * takes that switch only as it starts (`ownOffAtStart`): a turn whose session wants them off runs in a process of its
 * own started so (acp/bridge.js `getProcess`, its key's `|held:` part), and a chat's session moves to it — opened again
 * there, as on a change of model. Claude Code takes them per session (toolset.js `CLAUDE_OWN_AGENTS`), Codex and
 * Cursor's SDK per session too (codex/bridge.js, cursor-sdk.js).
 *
 * What a turn wants held (`heldWanted`): its own sub-agent tools where the turn hands it Filament's agent tool or its
 * team (the owner's of 11-10: "have other agents stop from spawning their sub agents"), or runs a sub-agent, which
 * launches none, as the loop's own never do (the owner's of 11-25) — the helpers an agent's own tool starts are no
 * sub-agent of Filament's: its page shows nothing of them, its wait knows nothing of them, and no apply holds their
 * work; its own checklist where the task graph brings Filament's, or the turn is a sub-agent's, which keeps none, as
 * the loop's goes without its plan; its own memory wherever Filament's works in the chat (the owner's of 11-09: two
 * memories never write), or the chat is another machine's agents'; and its own tools a switch of the loop's that the
 * person turned off stands for (k13, SS-28), as the loop goes without its own hand.
 *
 * Qoder (read in qodercli 1.1.50): `--disallowed-tools`, repeated, takes a tool out of what the model sees — its `Agent`,
 * and `Workflow`, which runs sub-agents from a script where its server switches it on.
 *
 * Copilot CLI (probed offline on 1.0.114: scripts/parity-probe.mjs `copilotHeld`): `--excluded-tools`, one list, takes
 * each tool it names out of what its model is sent, with its words for it (its <task> and <sql> sections), in a session
 * opened in that process or opened again there, whichever process made it. A name its program knows no tool by it says
 * into the session ("Info: Unknown tool name in the tool excludedlist"), so only its program's own names are given — its
 * web search is no tool it knows offline, so none stands for web_search's switch —, and a later version's word of one
 * it no longer knows goes to the record, not the chat (`heldUnknownSaid`). Its background shells stay: its
 * PowerShell runs a command async or detached itself, so its readers held back would strand what it started. Its
 * session workspace (files/) is words of its own, no tool, and its tool search (`toolSearch`) a setting of its settings
 * files alone, the person's: neither is Filament's to hold.
 *
 * Others take no such switch at start. Cursor's CLI and Antigravity none Filament takes, so they are asked in words.
 * Antigravity 1.5.15 (scripts/parity-probe.mjs `heldBack`, offline): its `invoke_subagent`, `run_workflow` and `swarm`
 * stay offered under session/new's `disableBuiltInTools` (its program's own words: "not supported by the default agent
 * yet") and under deny rules in its settings; of the switches tried, only a custom main agent's `tools` list leaves them
 * out, and that agent stands in for Antigravity's own — its identity and five more sections of its system prompt go,
 * and it is a process's (`--agent`, which its program says it ignores for a conversation it resumes) — so Filament
 * gives none. Grok Build (probed offline on 1.0.96) takes none over ACP either: its `--disallowed-tools` is refused after
 * `agent`, and before it, as its CLI_DISALLOWED_TOOLS, leaves out nothing (its model was sent all 26 of its tools under
 * each). But every call it makes comes to the chat's switch, by Filament's hook (grok-ask.js), so each call of its own
 * that a turn wants held is refused there, in words its model reads (held-calls.js).
 */
import { agentKey } from "../../../core/catalogues.js";

/** Qoder's own sub-agent tools, by the names its `--disallowed-tools` takes. */
export const QODER_OWN_AGENTS = Object.freeze(["Agent", "Workflow"]);

/**
 * Copilot CLI's own tools by the kind Filament's stand in for, by the names its `--excluded-tools` takes (1.0.114): its
 * task, the tools that read, write to and list what it launched, and its dynamic workflows; its session database, whose
 * `todos` are its checklist; its search of its past sessions, and its memory, which it declares where its own memory is
 * on and signed in (a name its program knows offline, so it says nothing of it there).
 */
export const COPILOT_HELD = Object.freeze({
  subagents: Object.freeze(["task", "read_agent", "write_agent", "list_agents", "run_dynamic_workflow", "dynamic_workflows_manage"]),
  checklist: Object.freeze(["sql"]),
  memory: Object.freeze(["session_store_sql", "store_memory"]),
});

/**
 * Copilot CLI's own tools by the loop's switch that stands for them (k13), by the names its program knows (1.0.114):
 * its view; its apply_patch, which writes and edits, and the create and edit it declares to models that take those
 * instead; each shell with the tools that read, stop and list what it runs — on Windows its PowerShell, elsewhere its
 * bash; its rg, whose name its program also knows it by (grep); its session database, its checklist; and its web fetch.
 */
export const COPILOT_HELD_FOR = Object.freeze({
  read: Object.freeze(["view"]),
  write: Object.freeze(["apply_patch", "create"]),
  edit: Object.freeze(["apply_patch", "edit"]),
  bash: Object.freeze(["bash", "read_bash", "stop_bash", "list_bash"]),
  powershell: Object.freeze(["powershell", "read_powershell", "stop_powershell", "list_powershell"]),
  grep: Object.freeze(["rg"]),
  glob: Object.freeze(["glob"]),
  plan: Object.freeze(["sql"]),
  web_fetch: Object.freeze(["web_fetch"]),
});

/**
 * What Copilot CLI says into a session, as a message of its own, of each name its `--excluded-tools` gave that its
 * program knows no tool by (1.0.114), the name its group: a regular expression's source.
 */
export const COPILOT_UNKNOWN = 'Info: Unknown tool name in the tool excludedlist: "([^"]+)"';

/**
 * The agents that take the switch only as they start, by `agentKey`: their own tools by kind and by the loop's switch,
 * the arguments that hold the names given, their own words for what goes, and what their program says of a name it
 * knows no tool by (`unknown`), where it says it.
 * @type {Readonly<Record<string, { title: string, kinds: Readonly<Partial<Record<HeldKind, readonly string[]>>>, switches: Readonly<Record<string, readonly string[]>>, args: (names: string[]) => string[], unknown?: RegExp }>>}
 */
const AT_START = Object.freeze({
  qoder: { title: "Qoder", kinds: { subagents: QODER_OWN_AGENTS }, switches: {}, args: (names) => names.flatMap((t) => ["--disallowed-tools", t]) },
  copilot: { title: "Copilot CLI", kinds: COPILOT_HELD, switches: COPILOT_HELD_FOR, args: (names) => [`--excluded-tools=${names.join(",")}`], unknown: new RegExp(`^${COPILOT_UNKNOWN}\\s*$`) },
});

/** @typedef {"subagents" | "checklist" | "memory"} HeldKind */
/**
 * What a turn wants held back of its agent's own (`heldWanted`): each kind Filament's stand in for, and the loop's
 * switches the person turned off.
 * @typedef {{ subagents?: boolean, checklist?: boolean, memory?: boolean, off?: readonly string[] }} HeldWants
 */
/**
 * What a process of an agent starts with so that its own tools a turn wants held are off (`heldAtStart`). `held`: its
 * own sub-agent tools among them; `kinds` the kinds held; `names` every tool held, `switched` those held for the
 * person's switches; `args` after its own, `env` over its environment; `words` the record's line; `key` its process's
 * part of its key, "" where nothing is held.
 * @typedef {{ held: boolean, kinds: HeldKind[], names: string[], switched: string[], args: string[], env: Record<string, string>, words: string, key: string }} HeldAtStart
 */

/** The kinds in the order they are said. @type {readonly HeldKind[]} */
const KINDS = Object.freeze(["subagents", "checklist", "memory"]);
/** What each kind is called in the record's line, and what of Filament's stands in for it. @type {Readonly<Record<HeldKind, string>>} */
const KIND_WORDS = Object.freeze({ subagents: "sub-agent tools", checklist: "checklist", memory: "memory" });
/** @type {Readonly<Record<HeldKind, string>>} */
const STANDS_IN = Object.freeze({ subagents: "agent tool", checklist: "checklist", memory: "memory" });
/** Words in a list: "a", "a and b", "a, b and c". @param {string[]} words */
const listed = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] || "");

/**
 * Whether the upstream's agent takes the switch only as its process starts: Qoder's and Copilot CLI's.
 * @param {any} upstream
 */
export const ownOffAtStart = (upstream) => Object.hasOwn(AT_START, agentKey(upstream));

/**
 * The loop's switches whose flip moves what the upstream's agent starts with, so its session opens again in another
 * process: those that stand for a tool of its own. None for an agent that takes no switch at start.
 * @param {any} upstream @returns {string[]}
 */
export const switchesAtStart = (upstream) => Object.keys(AT_START[agentKey(upstream)]?.switches || {});

/**
 * What a turn wants held back of its agent's own, from what the turn hands its session (app/acp-turn.js `toolsAt`): its
 * sub-agent tools where Filament's agent tool or its team is handed, or the turn is a sub-agent's run (`by`); its
 * checklist where the task graph brings Filament's, or the turn is a sub-agent's run; its memory where Filament's works
 * in the chat — a call of Filament's own aside (`none`) — or the chat is another machine's agents'; and the loop's
 * switches the person turned off.
 * @param {any} at @returns {HeldWants}
 */
export function heldWanted(at) {
  const sub = !!at?.by;
  return {
    subagents: !!at?.team || !!at?.launch || sub,
    checklist: !!at?.graph || sub,
    memory: (!at?.none && at?.memoryWorks === true) || at?.agentsChat === true,
    off: Array.isArray(at?.off) ? at.off.map(String) : [],
  };
}

/**
 * What a session was last opened wanting held (`opened.held`), as its record keeps it; a record from before kept only
 * whether its agent's own sub-agent tool was off (`opened.own`). @param {any} opened @returns {HeldWants | null}
 */
export const heldOpened = (opened) => (opened?.held && typeof opened.held === "object" ? opened.held : opened?.own === true ? { subagents: true } : null);

/**
 * What a process of the upstream's agent starts with so that its own tools `wants` names are off (`HeldAtStart`):
 * nothing for an agent that takes no switch at start, or a turn that wants none of what it has held.
 * @param {any} upstream @param {HeldWants | null | undefined} wants @returns {HeldAtStart}
 */
export function heldAtStart(upstream, wants) {
  const none = { held: false, kinds: [], names: [], switched: [], args: [], env: {}, words: "", key: "" };
  const agent = AT_START[agentKey(upstream)];
  if (!agent || !wants) return none;
  const kinds = KINDS.filter((k) => wants[k] === true && !!agent.kinds[k]?.length);
  const off = new Set(wants.off || []);
  const switched = [...new Set(Object.entries(agent.switches).flatMap(([sw, tools]) => (off.has(sw) ? tools : [])))];
  const names = [...new Set([...kinds.flatMap((k) => agent.kinds[k] || []), ...switched])];
  if (!names.length) return none;
  const parts = kinds.map((k) => `${KIND_WORDS[k]} (${(agent.kinds[k] || []).join(", ")})`);
  const many = parts.length > 1 || kinds[0] === "subagents";
  const own = parts.length ? `${agent.title}'s own ${listed(parts)} ${many ? "are" : "is"} off in this process: Filament's ${listed(kinds.map((k) => STANDS_IN[k]))} ${kinds.length > 1 ? "stand" : "stands"} in for ${many ? "them" : "it"} where the chat offers ${kinds.length > 1 ? "them" : "it"}` : "";
  const flipped = !switched.length ? "" : own ? `; and its ${listed(switched)}, for the switches the person turned off` : `${agent.title}'s own ${listed(switched)} ${switched.length > 1 ? "are" : "is"} off in this process, for the switches the person turned off`;
  return { held: kinds.includes("subagents"), kinds, names, switched, args: agent.args(names), env: {}, words: `acp: ${own}${flipped}`, key: `|held:${[...names].sort().join(",")}` };
}

/**
 * The record's line where a `session/update` is the upstream's program saying it knows no tool by a name its process
 * was started without (`names`, `heldAtStart`'s) — a text chunk of that word alone (`unknown`) —, else "". The word is
 * the program's on Filament's arguments, not its model's, so the chat leaves it out (acp/bridge.js): a version that
 * renamed or dropped a tool named here says it, and what it has instead is not held.
 * @param {any} upstream @param {any} params  a `session/update`'s @param {readonly string[] | undefined} names
 */
export function heldUnknownSaid(upstream, params, names) {
  const unknown = AT_START[agentKey(upstream)]?.unknown;
  const u = params?.update;
  if (!unknown || !names?.length || u?.sessionUpdate !== "agent_message_chunk" || u.content?.type !== "text") return "";
  const name = unknown.exec(String(u.content.text || ""))?.[1];
  return name && names.includes(name) ? `acp: ${AT_START[agentKey(upstream)].title} knows no tool "${name}" of those its process was started without: its version names its own otherwise than own-agents.js, and holds back none by that name` : "";
}
