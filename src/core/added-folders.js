// @ts-check
// The folders a chat adds to its working folder for reading (`loop.addedFolders`, HarnessV4_Overnight_Plan OV-D22), for a
// coding agent whose session takes none of its own (the parity contract's SS-02): the loop's system prompt names them
// after its working folder, and Claude Code and Antigravity open their sessions with them (ACP's
// `additionalDirectories`, OV-D23); an agent that takes none — Codex, Cursor's CLI — hears them in its standing context.
// Filament's file tools and its judge of a command that only reads let it reach them as the loop's do.

/** The words ahead of them. */
export const ADDED_WORDS = "The developer added these folders to this chat for reading, beside the working folder — read there as you read in it; a change there is as anywhere outside it:";
/** The block of a coding agent's standing context that names them. */
export const ADDED_BLOCK = "added-folders";
/** What the agent is told once none is added any more. */
export const ADDED_GONE = "No folder is added to this chat for reading any more: read outside the working folder only as anywhere else.";

/**
 * The block that names them for a coding agent, none where the chat adds none or its session was opened with them.
 * @param {readonly string[]} folders  the folders as they passed (agent/turn.js `addedFoldersOf`)
 * @returns {{ id: string, text: string, gone: string }[]}
 */
export const addedBlocks = (folders) => (folders.length ? [{ id: ADDED_BLOCK, text: `<filament-context kind="folders">\n${ADDED_WORDS} ${folders.join(", ")}.\n</filament-context>`, gone: ADDED_GONE }] : []);
