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
 * The block that names them for a coding agent, none where its session was opened without none of them.
 * @param {readonly string[]} named  the tools as the agent knows them
 * @returns {{ id: string, text: string, gone: string }[]}
 */
export const toolsOffBlocks = (named) => (named.length ? [{ id: TOOLS_OFF_BLOCK, text: `<filament-context kind="tools-off">\n${TOOLS_OFF_WORDS} ${named.join(", ")}.\n</filament-context>`, gone: TOOLS_OFF_GONE }] : []);
