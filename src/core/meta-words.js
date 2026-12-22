// @ts-check
// An orchestrator preset's (meta model's) standing persona words, and a Custom agent's (a worker card the chat runs as
// its own agent, the owner's of 12-11, in the same slot), one text for Filament's own loop and the coding
// agents alike: a coding agent hears them in the standing context of its session (acp-turn.js `role` / `roleGone`,
// updated on switch or exit and said again after its own compaction), and the loop at its turn's start wherever its
// request last said otherwise (agent/loop.js), never in its system prompt, which the provider's cache keeps as it was.
// Only static card fields go here (name, goodFor, may, parallelize, thinks) — never mutable worker model rows — so
// changing worker models mid-chat never invalidates the block or busts cache — and the skills its card carries (the
// owner's of 12-11), which ride this block rather than the system prompt for that same cache.

/** The block of Filament's context that carries an orchestrator's instructions. */
export const META_BLOCK = "orchestrator";
/**
 * The block that carries a Custom agent's: a worker card the chat runs as its own agent, from the model picker's Custom
 * tab (the owner's of 12-11) — the same slot as an orchestrator's (`model.meta`), one at a time, in words of its own.
 */
export const CUSTOM_BLOCK = "custom-agent";

/** Words spoken when a chat leaves an orchestrator preset and returns to a plain model. */
export const META_GONE_WORDS = "This chat no longer runs as an orchestrator preset: carry on as a regular chat assistant.";
/** Words spoken when a chat leaves a Custom agent and returns to a plain model. */
export const CUSTOM_GONE_WORDS = "This chat no longer runs as a Custom agent: carry on as a regular chat assistant.";

/**
 * Whether a card runs file-editing workers side by side with no card to accept: an orchestrator that may change files,
 * its parallel workers on. One that only reads runs none, whatever its `workers.parallelize` says (the review of 12-07):
 * the switch stays for when it may change files again, which then takes the person's press, as turning it on does
 * (http/admin/agents.js). The page's copy is ui/harness/lib/agent-cards.js `parallelWriters`, which
 * test/orchestrator-runtime.test.js holds equal.
 * @param {{ meta?: boolean, may?: string, workers?: { parallelize?: boolean } | null } | null | undefined} card
 */
export const parallelWriters = (card) => card?.meta === true && card.may !== "read" && card.workers?.parallelize === true;

/**
 * Whether a chat or a thread that runs as this card is held to reading: a read-only orchestrator's (agent/turn.js
 * `metaReadOnly`). A worker card run as a Custom agent holds nothing: the chat's permission mode decides (the owner's
 * of 12-11). @param {{ meta?: boolean, may?: string } | null | undefined} card
 */
export const holdsToReading = (card) => card?.meta === true && card.may === "read";

/** @param {string} words @param {string} [kind] */
const asContext = (words, kind = META_BLOCK) => `<filament-context kind="${kind}">\n${words}\n</filament-context>`;

/** The orchestrator-cleared block as the loop's turn-start writes it. */
export const META_GONE_TEXT = asContext(META_GONE_WORDS);
/** What ends a block said earlier in the chat once the persona's words are its system prompt (`personaOf`). */
export const META_MOVED_TEXT = asContext("What Filament said here before about which agent or orchestrator you run as no longer stands: your system prompt says who you are and how you work.");
/** The Custom agent's, the same. */
export const CUSTOM_GONE_TEXT = asContext(CUSTOM_GONE_WORDS, CUSTOM_BLOCK);

const OPEN_TAG = `<filament-context kind="${META_BLOCK}">\n`;
const CUSTOM_OPEN_TAG = `<filament-context kind="${CUSTOM_BLOCK}">\n`;
const CLOSE_TAG = "\n</filament-context>";

/** Whether a block said is a persona's end, an orchestrator's or a Custom agent's. @param {string | null | undefined} text */
export const metaGone = (text) => text === META_GONE_TEXT || text === CUSTOM_GONE_TEXT || text === META_MOVED_TEXT;
/** The block that ends the persona a block says. @param {string} text */
const goneAfter = (text) => (text.startsWith(CUSTOM_OPEN_TAG) ? CUSTOM_GONE_TEXT : META_GONE_TEXT);
/**
 * The words a coding agent is told as its chat leaves the persona a card leads it as (acp-turn.js `roleGone`).
 * @param {{ meta?: boolean } | null | undefined} card
 */
export const metaGoneWords = (card) => (card?.meta ? META_GONE_WORDS : CUSTOM_GONE_WORDS);

/**
 * The static context block for the card a chat runs as: an orchestrator's (`card.meta === true`), a worker card's as a
 * Custom agent (`customContextText`), or "" for no card.
 * Contains no em dashes or double hyphens so coding agents read clean instructions on every engine. `skills`: the skills
 * its card carries, in the words app/agent/card-skills.js says them, after its own words: read where the chat's turn
 * starts, so a change of one is said again as any change of the card is. With none, not a byte more.
 * @param {{ meta?: boolean, name?: string, goodFor?: string, may?: string, thinks?: string, toolsOff?: readonly string[], workers?: { parallelize?: boolean, ask?: readonly string[] | null } | null } | null | undefined} card
 * @param {string} [skills]
 * @returns {string}
 */
export function metaContextText(card, skills = "") {
  if (!card) return "";
  if (!card.meta) return customContextText(card, skills);
  const name = String(card.name || "Orchestrator").trim();
  const goodFor = String(card.goodFor || "").trim();
  const lines = [
    "These are Filament's instructions for this session, not background.",
    // A switch from a Custom agent leaves its words in the history with no end of their own: the newest block says so.
    `You are running as the ${name} orchestrator${goodFor ? ` (${goodFor})` : ""}, in place of any agent or orchestrator Filament named before.`,
    ...holdsOf(card),
  ];
  const thinks = String(card.thinks || "").trim();
  if (thinks) lines.push("", thinks);
  const own = String(skills || "").trim();
  if (own) lines.push("", own);
  return asContext(lines.join("\n"));
}

/**
 * What Filament holds the chat to as this card, a line each: what an orchestrator's may change, start and ask, or where a
 * Custom agent works (its card's words are written for a sub-agent), and the tools its card has off.
 * @param {{ meta?: boolean, may?: string, toolsOff?: readonly string[], workers?: { parallelize?: boolean, ask?: readonly string[] | null } | null }} card
 * @param {"below" | "above"} [words]  where the card's own words stand
 * @returns {string[]}
 */
function holdsOf(card, words = "below") {
  const off = Array.isArray(card.toolsOff) ? card.toolsOff.map((g) => String(g || "").trim()).filter(Boolean) : [];
  const offLine = off.length ? [`Disabled tool groups for this ${card.meta ? "orchestrator" : "agent"}: ${off.join(", ")}. Do not call tools in those groups.`] : [];
  if (!card.meta) {
    return [
      `This chat's permission mode alone decides what you may change. Where the words ${words} speak of your brief or of a copy of your own, this chat's messages are your brief (a thread's first one its lead's) and you work in this chat's folder.`,
      ...offLine,
    ];
  }
  const ask = Array.isArray(card.workers?.ask) ? card.workers.ask.map((t) => String(t || "").trim()).filter(Boolean) : [];
  return [
    ...(card.may === "read" ? ["This orchestrator only reads: Filament holds your tools and sub-agents to reading, so change no file and end by reporting your findings."] : []),
    ...(parallelWriters(card) ? ["Parallel workers are enabled for this orchestrator: you may launch independent file-editing sub-agents side by side without waiting for a confirmation card (unless this chat turns parallel workers off)."] : []),
    ...offLine,
    ...(ask.length ? [`Saved worker agents this orchestrator may ask on its own via saved_agent on the agent tool: ${ask.join(", ")}.`] : []),
  ];
}

/**
 * The card's words as the system prompt itself, where Settings › Experimental says so (`cardPrompt`): its own first, then
 * what Filament holds it to and its skills. "" with the switch off, for no card, or for one with no words of its own, which
 * keeps the default prompt and its block.
 * @param {{ experimental?: { cardPrompt?: boolean } } | null | undefined} cfg
 * @param {Parameters<typeof holdsOf>[0] & { name?: string, thinks?: string } | null | undefined} card @param {string} [skills]
 */
export function personaOf(cfg, card, skills = "") {
  const thinks = cfg?.experimental?.cardPrompt === true ? String(card?.thinks || "").trim() : "";
  if (!card || !thinks) return "";
  const holds = [`Filament runs this chat as the ${String(card.name || "Custom").trim()} ${card.meta ? "orchestrator" : "agent"}.`, ...holdsOf(card, "above")];
  return [thinks, holds.join("\n"), String(skills || "").trim()].filter(Boolean).join("\n\n");
}

/**
 * A Custom agent's block (`metaContextText` for a worker card): the chat runs as it, in its words and with its skills,
 * said where the chat's turn starts as an orchestrator's are. What it may change is the chat's permission mode's to say,
 * never its card's level (the owner's of 12-11): no line says that level. A card's words are written for a sub-agent,
 * with a brief and a copy of its own, so one line says where it works as the chat's agent. Its card's tools switched off
 * stay off, Filament refusing them at each call.
 * @param {{ name?: string, goodFor?: string, thinks?: string, toolsOff?: readonly string[] }} card @param {string} skills
 */
function customContextText(card, skills) {
  const name = String(card.name || "Custom").trim();
  const goodFor = String(card.goodFor || "").trim();
  const lines = [
    "These are Filament's instructions for this session, not background.",
    `You are running as the ${name} agent${goodFor ? ` (${goodFor})` : ""}, in place of any agent or orchestrator Filament named before.`,
    ...holdsOf(card),
  ];
  const thinks = String(card.thinks || "").trim();
  if (thinks) lines.push("", thinks);
  const own = String(skills || "").trim();
  if (own) lines.push("", own);
  return asContext(lines.join("\n"), CUSTOM_BLOCK);
}

/**
 * Validate a settings change targeting `model.meta` across all entry points (HTTP PATCH /sessions/:id/settings and
 * chat `/set` / `/unset`). Checks that a newly chosen tag names an agent card the chat can run as — an orchestrator, or
 * a worker card as a Custom agent (the owner's of 12-11) — and refuses switching into a read-only orchestrator
 * (`card.meta && card.may === "read"`) while writing workers are still running; a Custom agent's level is no limit of
 * the chat's, whose permission mode decides. Pure: callers supply `findCard` and `runningWriters`.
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
  if (!card) return { status: 400, message: `unknown agent "${nextMeta}": no orchestrator or agent card has that tag` };
  if (card.meta && card.may === "read") {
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
 * What Filament last said of the chat's persona in `messages` — an orchestrator's or a Custom agent's —: the exact
 * block text of its newest block, its words or their end, or null where none is present. Only matches whole text
 * blocks authored by turn-start (`turn-said.js`) or said again after a compaction (agent/loop.js `standAgain`), never
 * quoted or summarised text, so after compaction this returns null and the persona in force is said again.
 * @param {readonly any[]} messages  Anthropic's shape
 * @returns {string | null}
 */
export function metaSaidIn(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user" || !Array.isArray(m.content)) continue;
    for (let j = m.content.length - 1; j >= 0; j--) {
      const b = m.content[j];
      if (b?.type !== "text" || typeof b.text !== "string") continue;
      if (metaGone(b.text)) return b.text;
      if ((b.text.startsWith(OPEN_TAG) || b.text.startsWith(CUSTOM_OPEN_TAG)) && b.text.endsWith(CLOSE_TAG)) return b.text;
    }
  }
  return null;
}

/**
 * What a turn's start weighs of the chat's persona in `messages` (`metaSaidIn`): the block text where its newest block
 * sets one, "gone" where it is an end, or null where none is present.
 * @param {readonly any[]} messages  the request's messages before the one that begins the turn, Anthropic's shape
 * @returns {string | null}
 */
export function metaHeardIn(messages) {
  const said = metaSaidIn(messages);
  return metaGone(said) ? "gone" : said;
}

/**
 * What a turn's start says of the chat's persona against what its request last said (`metaHeardIn`):
 * - When a persona is in force (`activeText` non-empty): returns `activeText` unless `heard === activeText`,
 *   in which case "" (already active in context, zero cache churn).
 * - When none is (`activeText` empty): the end of the one the request last said was in force — an orchestrator's
 *   (`META_GONE_TEXT`) or a Custom agent's (`CUSTOM_GONE_TEXT`) —, else "".
 * - Where the persona's words are the system prompt (`inPrompt`): that a block said earlier no longer stands, else "".
 * @param {string} activeText  `metaContextText(activeMeta)` or ""
 * @param {string | null} heard  `metaHeardIn(priorMessages)`
 * @param {boolean} [inPrompt]
 * @returns {string}
 */
export function metaToSay(activeText, heard, inPrompt = false) {
  if (inPrompt) return heard && heard !== "gone" ? META_MOVED_TEXT : "";
  if (activeText) return heard === activeText ? "" : activeText;
  return heard && heard !== "gone" ? goneAfter(heard) : "";
}
