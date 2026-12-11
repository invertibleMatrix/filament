// @ts-check
// An orchestrator preset's (meta model's) standing persona words, one text for Filament's own loop and the coding
// agents alike: a coding agent hears them in the standing context of its session (acp-turn.js `role` / `roleGone`,
// updated on switch or exit and said again after its own compaction), and the loop at its turn's start wherever its
// request last said otherwise (agent/loop.js), never in its system prompt, which the provider's cache keeps as it was.
// Only static card fields go here (name, goodFor, may, parallelize, thinks) — never mutable worker model rows — so
// changing worker models mid-chat never invalidates the block or busts cache — and the skills its card carries (the
// owner's of 12-11), which ride this block rather than the system prompt for that same cache.

/** The block of Filament's context that carries an orchestrator's instructions. */
export const META_BLOCK = "orchestrator";

/** Words spoken when a chat leaves an orchestrator preset and returns to a plain model. */
export const META_GONE_WORDS = "This chat no longer runs as an orchestrator preset: carry on as a regular chat assistant.";

/**
 * Whether a card runs file-editing workers side by side with no card to accept: an orchestrator that may change files,
 * its parallel workers on. One that only reads runs none, whatever its `workers.parallelize` says (the review of 12-07):
 * the switch stays for when it may change files again, which then takes the person's press, as turning it on does
 * (http/admin/agents.js). The page's copy is ui/harness/lib/agent-cards.js `parallelWriters`, which
 * test/orchestrator-runtime.test.js holds equal.
 * @param {{ meta?: boolean, may?: string, workers?: { parallelize?: boolean } | null } | null | undefined} card
 */
export const parallelWriters = (card) => card?.meta === true && card.may !== "read" && card.workers?.parallelize === true;

/** @param {string} words */
const asContext = (words) => `<filament-context kind="${META_BLOCK}">\n${words}\n</filament-context>`;

/** The orchestrator-cleared block as the loop's turn-start writes it. */
export const META_GONE_TEXT = asContext(META_GONE_WORDS);

const OPEN_TAG = `<filament-context kind="${META_BLOCK}">\n`;
const CLOSE_TAG = "\n</filament-context>";

/**
 * The static context block for an orchestrator card (`card.meta === true`), or "" for a non-orchestrator / missing card.
 * Contains no em dashes or double hyphens so coding agents read clean instructions on every engine. `skills`: the skills
 * its card carries, in the words app/agent/card-skills.js says them, after its own words: read where the chat's turn
 * starts, so a change of one is said again as any change of the card is. With none, not a byte more.
 * @param {{ meta?: boolean, name?: string, goodFor?: string, may?: string, thinks?: string, toolsOff?: readonly string[], workers?: { parallelize?: boolean, ask?: readonly string[] | null } | null } | null | undefined} card
 * @param {string} [skills]
 * @returns {string}
 */
export function metaContextText(card, skills = "") {
  if (!card?.meta) return "";
  const name = String(card.name || "Orchestrator").trim();
  const goodFor = String(card.goodFor || "").trim();
  const lines = [
    "These are Filament's instructions for this session, not background.",
    goodFor ? `You are running as the ${name} orchestrator (${goodFor}).` : `You are running as the ${name} orchestrator.`,
  ];
  if (card.may === "read") {
    lines.push("This orchestrator only reads: Filament holds your tools and sub-agents to reading, so change no file and end by reporting your findings.");
  }
  if (parallelWriters(card)) {
    lines.push("Parallel workers are enabled for this orchestrator: you may launch independent file-editing sub-agents side by side without waiting for a confirmation card (unless this chat turns parallel workers off).");
  }
  const off = Array.isArray(card.toolsOff) ? card.toolsOff.map((g) => String(g || "").trim()).filter(Boolean) : [];
  if (off.length) {
    lines.push(`Disabled tool groups for this orchestrator: ${off.join(", ")}. Do not call tools in those groups.`);
  }
  const ask = Array.isArray(card.workers?.ask) ? card.workers.ask.map((t) => String(t || "").trim()).filter(Boolean) : [];
  if (ask.length) {
    lines.push(`Saved worker agents this orchestrator may ask on its own via saved_agent on the agent tool: ${ask.join(", ")}.`);
  }
  const thinks = String(card.thinks || "").trim();
  if (thinks) lines.push("", thinks);
  const own = String(skills || "").trim();
  if (own) lines.push("", own);
  return asContext(lines.join("\n"));
}

/**
 * Validate a settings change targeting `model.meta` across all entry points (HTTP PATCH /sessions/:id/settings and
 * chat `/set` / `/unset`). Checks that a newly chosen tag names an existing orchestrator (`card.meta === true`) and
 * refuses switching into a read-only orchestrator (`card.may === "read"`) while writing workers are still running.
 * Pure: callers supply `findCard` and `runningWriters`.
 * @param {{ findCard?: ((tag: string) => { tag: string, name: string, meta?: boolean, may?: string } | null | undefined) | null, runningWriters?: (() => readonly { id: string, name: string, tag: string }[]) | null, wasMeta?: string | null, patch?: any, unset?: readonly unknown[] }} o
 * @returns {{ status: 400 | 409, message: string, runningWriters?: readonly { id: string, name: string, tag: string }[] } | null}
 */
export function metaPatchProblem({ findCard = null, runningWriters = null, wasMeta = null, patch = null, unset = [] }) {
  if (!findCard) return null;
  const unsetList = Array.isArray(unset) ? unset.map(String) : [];
  const patchHasMeta = !!patch && typeof patch === "object" && (Object.hasOwn(patch, "model.meta") || (patch.model && typeof patch.model === "object" && Object.hasOwn(patch.model, "meta")));
  const rawNextMeta = unsetList.includes("model.meta") ? null : patchHasMeta ? (Object.hasOwn(patch, "model.meta") ? patch["model.meta"] : patch.model.meta) : wasMeta;
  const nextMeta = typeof rawNextMeta === "string" ? rawNextMeta.trim().replace(/^@/, "").toLowerCase() || null : rawNextMeta === null ? null : wasMeta;
  if (nextMeta === null || nextMeta === wasMeta || !/^[a-z][a-z0-9-]{1,23}$/.test(nextMeta)) return null;
  const card = findCard(nextMeta);
  if (!card) return { status: 400, message: `unknown orchestrator "${nextMeta}"` };
  if (!card.meta) return { status: 400, message: `"${card.name}" (${card.tag}) is a worker agent, not an orchestrator` };
  if (card.may === "read") {
    const writers = runningWriters?.() || [];
    if (writers.length) {
      const who = writers.length === 1 ? `writing worker ${writers[0].name} (${writers[0].id}) is` : `${writers.length} writing workers (${writers.map((w) => `${w.name} (${w.id})`).join(", ")}) are`;
      return {
        status: 409,
        message: `cannot switch to read-only orchestrator ${card.name} while ${who} running: wait for ${writers.length === 1 ? "it" : "them"} to finish or stop ${writers.length === 1 ? "it" : "them"} first`,
        runningWriters: writers,
      };
    }
  }
  return null;
}

/**
 * What Filament last said of the chat's orchestrator persona in `messages`: the exact block text where its newest
 * orchestrator block sets one, "gone" where it is its cleared block, or null where none is present. Only matches
 * whole text blocks authored by turn-start (`turn-said.js`), never quoted or summarised text, so after compaction
 * this returns null and the active orchestrator persona is automatically re-emitted.
 * @param {readonly any[]} messages  the request's messages before the one that begins the turn, Anthropic's shape
 * @returns {string | null}
 */
export function metaHeardIn(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user" || !Array.isArray(m.content)) continue;
    for (let j = m.content.length - 1; j >= 0; j--) {
      const b = m.content[j];
      if (b?.type !== "text" || typeof b.text !== "string") continue;
      if (b.text === META_GONE_TEXT) return "gone";
      if (b.text.startsWith(OPEN_TAG) && b.text.endsWith(CLOSE_TAG)) return b.text;
    }
  }
  return null;
}

/**
 * What a turn's start says of the chat's orchestrator persona against what its request last said (`metaHeardIn`):
 * - When an orchestrator is active (`activeText` non-empty): returns `activeText` unless `heard === activeText`,
 *   in which case "" (already active in context, zero cache churn).
 * - When no orchestrator is active (`activeText` empty): returns `META_GONE_TEXT` if an orchestrator was previously
 *   active (`heard && heard !== "gone"`), else "".
 * @param {string} activeText  `metaContextText(activeMeta)` or ""
 * @param {string | null} heard  `metaHeardIn(priorMessages)`
 * @returns {string}
 */
export function metaToSay(activeText, heard) {
  if (activeText) return heard === activeText ? "" : activeText;
  return heard && heard !== "gone" ? META_GONE_TEXT : "";
}
