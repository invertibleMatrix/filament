// @ts-check
// The tools the person switched off for a chat (`loop.tools`), in one line for Filament's own loop and the coding agents
// alike (the parity contract's SS-28, k13): the loop's system prompt names its hands that are not offered; a coding
// agent's standing context names its own tools its session was opened without, and Filament's own kept from it.

/** The words ahead of them. */
export const TOOLS_OFF_WORDS = "Not offered in this session (the developer switched them off):";
/** The block of a coding agent's standing context that names them. */
export const TOOLS_OFF_BLOCK = "tools-off";
/** What the agent is told once none of them is switched off any more. */
export const TOOLS_OFF_GONE = "The tools the developer had switched off for this session are offered again.";

/**
 * Filament's own file and shell tools, which a coding agent's session is given where its built-in tools go off for them
 * or stand beside them (native, steering: http/mcp.js `MCP_TOOLS`), by the loop's switch each stands for (k18): one
 * switched off is kept from its list, refused when called, and named in its standing context.
 */
export const FILAMENT_HANDS = Object.freeze({ read: "Read", write: "Write", edit: "Edit", bash: "Bash", glob: "Glob", grep: "Grep" });
/** Filament's hands switched off, by their names, in the list's order. @param {Iterable<string>} off  the loop's switches off @returns {string[]} */
export const handsOffOf = (off) => {
  const set = new Set(off);
  return Object.entries(FILAMENT_HANDS)
    .filter(([sw]) => set.has(sw))
    .map(([, name]) => name);
};
/**
 * The tools a card in force goes without (its `toolsOff`, agent-cards.js `CARD_TOOLS`), as a coding agent's turn
 * reads them at each call (`toolsAt.cardOff`): the loop's names of them (agent/tools.js `cardOffTools`), and the words a
 * call of one is answered, named by the card. Its session keeps its tools as they are, and with them its cache: a call
 * is refused as it comes (the owner's of 12-07), at the agent's own ask before it (acp-turn.js `preCallOwn`), at
 * Filament's hands (http/mcp.js, the Cursor SDK's) and its tools (agent-tools.js).
 * @typedef {{ tools: string[], words: string }} CardOff
 */
/**
 * Whether a call of a coding agent's own, as the loop's calls it does the work of (plugin-hooks.js `filamentCalls`), is
 * one a card in force goes without. A patch its agent applies through its shell (Codex's `shellPatches`) is its edits,
 * which the card's level judges, never its shell switch: such a command is judged by its patch's calls alone.
 * @param {CardOff | null | undefined} off @param {readonly { tool: string, patch?: unknown }[]} calls
 */
export const callsCardOff = (off, calls) => {
  if (!off?.tools.length) return false;
  const judged = calls.some((c) => c.patch) ? calls.filter((c) => c.patch) : calls;
  return judged.some((c) => off.tools.includes(c.tool));
};
/** Filament's own tools a coding agent is handed under a name the loop's tool of the same work has not, by that name. */
const LOOP_NAMED = Object.freeze(/** @type {Record<string, string>} */ ({ background_command: "bash_background" }));
/**
 * Whether Filament's own tool `name` (one agent-tools.js serves a coding agent) is one a card in force goes without.
 * @param {CardOff | null | undefined} off @param {string} name
 */
export const toolCardOff = (off, name) => !!off?.tools.includes(LOOP_NAMED[name] ?? name);
/** The words a call of a tool a card goes without is answered. @param {string} card  its name */
export const cardOffWords = (card) => `Not run: ${card || "this agent"} goes without this tool; the developer switched it off on its card. Carry on without it.`;
/**
 * Whether Filament's own hand `name` (`FILAMENT_HANDS`'s) is one a card in force goes without.
 * @param {CardOff | null | undefined} off @param {string} name
 */
export const handCardOff = (off, name) => !!off?.tools.length && handsOffOf(off.tools).includes(name);
/** What a call of one of them switched off is answered. @param {string} name */
export const handOffWords = (name) => `Not run: ${name} is not offered in this session — the developer switched it off for this chat. Carry on without it.`;

/**
 * The block that names them for a coding agent, none where its session was opened without none of them.
 * @param {readonly string[]} named  the tools as the agent knows them
 * @returns {{ id: string, text: string, gone: string }[]}
 */
export const toolsOffBlocks = (named) => (named.length ? [{ id: TOOLS_OFF_BLOCK, text: `<filament-context kind="tools-off">\n${TOOLS_OFF_WORDS} ${named.join(", ")}.\n</filament-context>`, gone: TOOLS_OFF_GONE }] : []);
