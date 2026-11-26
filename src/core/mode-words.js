// @ts-check
// The chat's Read-only mode as an agent is told it — one text for Filament's own loop and the coding agents alike (n1,
// the owner's of 11-26): a coding agent hears it in the context that stands for its session (acp/prompt.js
// `modeBlocks`), the loop at its turn's start wherever its request last said otherwise (agent/loop.js), never in its
// system prompt, which the provider's cache keeps as it was.

/**
 * The chat's Read-only mode, as its agent is told it. ACP's answer to a permission request carries no words, and an
 * agent may hand its model a refusal as the person's no ("rejected by user"): GLM's model, told so, ended its turn at
 * each (the owner's of 11-25).
 */
export const READ_ONLY_WORDS =
  "This chat runs in Read-only mode: Filament refuses every edit, and every command that could change anything, and such a refusal reaches you as a rejected or failed call. It is the chat's setting, not the person's answer: don't stop for it. Carry on with what reads, and end by saying what you would change.";
/**
 * The same for an outside client's session, which runs under the upstream's read-only permission policy: that refuses
 * every command, one that only reads too (turn-bridge.js `choosePermission`).
 */
export const READ_ONLY_POLICY_WORDS =
  "This session runs under Filament's read-only permission policy: Filament refuses every edit and every command, one that only reads too, and such a refusal reaches you as a rejected or failed call. It is the policy, not the person's answer: don't stop for it. Carry on with your own tools that read files, and end by saying what you would change.";
/** The same chat no longer Read-only, for an agent told it was. */
export const READ_ONLY_LIFTED_WORDS = "This chat no longer runs in Read-only mode: edits and commands run as its mode now allows.";
/** The block of Filament's context that says it. */
export const MODE_BLOCK = "mode";

/** Words of Filament's context, as its mode block. @param {string} words */
const asContext = (words) => `<filament-context kind="${MODE_BLOCK}">\n${words}\n</filament-context>`;

/** The chat's Read-only mode as a block of Filament's context. */
export const READ_ONLY_TEXT = asContext(READ_ONLY_WORDS);
/** Its end, as the same block. */
export const READ_ONLY_LIFTED_TEXT = asContext(READ_ONLY_LIFTED_WORDS);

/**
 * What Filament last said of the chat's mode in `messages`: "read-only" where its newest mode block is Read-only's,
 * "lifted" where it is its end, null where none is. Only the block as a turn's start puts it — a text block of the
 * person's message that is the block whole, as the turn keeps it (agent/turn-said.js) —, never the words quoted, pasted
 * or summarised: a summary's head holds none, so the mode is said again after every compaction.
 * @param {readonly any[]} messages  the request's messages before the one that begins the turn, Anthropic's shape
 * @returns {"read-only" | "lifted" | null}
 */
export function modeHeardIn(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user" || !Array.isArray(m.content)) continue;
    for (let j = m.content.length - 1; j >= 0; j--) {
      const b = m.content[j];
      if (b?.type !== "text") continue;
      if (b.text === READ_ONLY_TEXT) return "read-only";
      if (b.text === READ_ONLY_LIFTED_TEXT) return "lifted";
    }
  }
  return null;
}

/**
 * What a turn's start says of the chat's mode, against what its request last said (`modeHeardIn`): Read-only where the
 * chat runs in it and the request does not say so, its end where it no longer does and the request said it did; "" where
 * the request says the mode as it stands.
 * @param {string} mode  the chat's permission mode (agent/prompt.js `PermissionMode`)
 * @param {"read-only" | "lifted" | null} heard
 */
export const modeToSay = (mode, heard) => (mode === "read-only" ? (heard === "read-only" ? "" : READ_ONLY_TEXT) : heard === "read-only" ? READ_ONLY_LIFTED_TEXT : "");
