// @ts-check
// An orchestrator preset's (meta model's) standing persona words, and a Custom agent's (a worker card the chat runs as
// its own agent, the owner's of 12-11, in the same slot), one text for Filament's own loop and the coding
// agents alike: a coding agent hears them in the standing context of its session (acp-turn.js `role` / `roleGone`,
// updated on switch or exit and said again after its own compaction), and the loop at its turn's start wherever its
// request last said otherwise (agent/loop.js), never in its system prompt, which the provider's cache keeps as it was.
// Only static card fields go here (name, goodFor, may, parallelize, thinks) — never mutable worker model rows — so
// changing worker models mid-chat never invalidates the block or busts cache — and the skills its card carries (the
// owner's of 12-11), which ride this block rather than the system prompt for that same cache.

import { bothCards, cardServers } from "./card-mcp.js";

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
 * An agent's card as its words read it.
 * @typedef {{ meta?: boolean, name?: string, goodFor?: string, may?: string, thinks?: string, ownPrompt?: boolean | null, toolsOff?: readonly string[], servers?: readonly string[] | null, workers?: { parallelize?: boolean, ask?: readonly string[] | null, only?: boolean, oneWriter?: boolean } | null }} WordsCard
 */
/**
 * What holds a chat to the card it runs as (`cardHold`); `servers`: the MCP servers left to it (card-mcp.js `cardServers`);
 * `name`: whose card, where it is not the one the chat runs as.
 * @typedef {{ reads: boolean, toolsOff: readonly string[], servers: readonly string[] | null, name?: string, visited?: boolean }} CardHold
 */
/** @type {CardHold} */
const NO_HOLD = Object.freeze({ reads: false, toolsOff: Object.freeze([]), servers: null });

/**
 * How a card's file-editing workers start with no card to accept: side by side (true), one at a time ("one": the next
 * starts once the one before it is done), or each on the chat's card (false). A chat held to reading in starts none. The
 * page's copy is ui/harness/lib/agent-cards.js `cardWriters`, which test/orchestrator-runtime.test.js holds equal.
 * @param {WordsCard | null | undefined} card @param {{ reads?: boolean } | null} [hold] @returns {boolean | "one"}
 */
export const cardWriters = (card, hold = null) => (card?.meta !== true || hold?.reads ? false : card.workers?.oneWriter === true ? "one" : card.workers?.parallelize === true);
/** What a chat whose writers run one at a time is told of it (`cardWriters` "one"). */
export const ONE_WRITER_WORDS =
  "One sub-agent of yours edits files at a time, with no confirmation card: another you launch meanwhile waits and starts by itself once the one before it is done (unless this chat's own Parallelize tasks switch is set).";
/** The only agents a card's own may launch, by tag, or null where its list only adds to Filament's own. @param {WordsCard | null | undefined} card @returns {readonly string[] | null} */
export const onlyWorkers = (card) => (card?.meta === true && card.workers?.only === true ? card.workers.ask || [] : null);

/**
 * Whether a chat another agent or a workflow starts as this card only reads: a read-only orchestrator's. A worker card
 * leads a chat in the chat's own mode, whoever starts it.
 * @param {WordsCard | null | undefined} card
 */
export const holdsToReading = (card) => card?.meta === true && card.may === "read";

/** What of a chat's meta `cardHold` reads. */
const HOLD_META = Object.freeze(["sentAs", "readOnlyMeta", "agentDevice", "agentWorker", "heldTo", "visitor"]);
/**
 * A chat's meta as `cardHold` reads it, or null for no chat. One that cannot be read is another machine's agents', as
 * the turn takes it: held to its card.
 * @param {{ metaOf?: (id: string, keys: readonly string[]) => any } | null | undefined} archive @param {string | null | undefined} chainId
 */
export function holdMetaOf(archive, chainId) {
  if (!chainId) return null;
  try {
    return archive?.metaOf?.(String(chainId), HOLD_META) ?? null;
  } catch {
    return { agentDevice: "" };
  }
}

/**
 * The card of another machine's sub-agent whose chat this is, as that machine sent it (http/admin/remote.js
 * `workerCardRefusal`), or null: its tool switches and its servers hold the chat, and each sub-agent the chat starts.
 * @param {{ heldTo?: any } | null | undefined} meta @returns {{ name: string, toolsOff: string[], servers: string[] | null, cache?: "5m" | "1h" } | null}
 */
export const heldToOf = (meta) => (meta?.heldTo && typeof meta.heldTo === "object" ? meta.heldTo : null);

/**
 * How long the card a chat runs under keeps its prompt cache, or null where none says: the card of another machine's
 * sub-agent whose chat it is, else that of the agent it runs as.
 * @param {{ heldTo?: any } | null | undefined} meta @param {{ cache?: "5m" | "1h" | null } | null | undefined} card
 */
export const cardCacheOf = (meta, card) => heldToOf(meta)?.cache ?? card?.cache ?? null;

/**
 * What the card a chat runs as holds it to. A card's level and its tool switches are for where another agent uses it: as
 * a sub-agent, or leading a chat an agent or a workflow started as it (`sentAs`, its tag, on the chat's meta; every chat
 * another machine's agents started). In a chat the person picks the agent for, their permission mode alone decides and
 * it has every tool: picking another agent in a started chat takes both marks off it (services/memory/index.js
 * `patchSessionSettings`). Fail closed: a started chat whose card is gone only reads, and one started read-only
 * (`readOnlyMeta`) reads whatever its card says since. Another machine's sub-agent is held to its own card there besides
 * (`heldToOf`), whether its chat runs as an agent or as none. A chat of a website's visitor (`visitor`, services/embed.js)
 * is held to its agent's card too: whoever set the website up chose the agent, and the visitor is not them (`visited`:
 * it is offered no tool the card goes without).
 * @param {{ sentAs?: unknown, readOnlyMeta?: unknown, agentDevice?: unknown, heldTo?: unknown, visitor?: unknown } | null | undefined} meta  the chat's, as `holdMetaOf` reads it
 * @param {string | null | undefined} tag  the agent it runs as now (`model.meta`)
 * @param {WordsCard | null | undefined} card  that agent's card, if any
 * @returns {CardHold}
 */
export function cardHold(meta, tag, card) {
  const own = ownHold(meta, tag, card);
  const held = heldToOf(meta);
  return held ? { reads: own.reads, ...bothCards(own, held), name: held.name } : own;
}
/** `cardHold` by the card the chat runs as alone. @param {Parameters<typeof cardHold>[0]} meta @param {string | null | undefined} tag @param {WordsCard | null | undefined} card @returns {CardHold} */
function ownHold(meta, tag, card) {
  if (!tag) return NO_HOLD;
  // Pinned before `sentAs` was kept: an orchestrator started it, so a worker card there was picked since.
  const started = meta?.sentAs ? meta.sentAs === tag : !!meta?.readOnlyMeta && (!card || card.meta === true);
  const visited = typeof meta?.visitor === "string";
  if (!started && typeof meta?.agentDevice !== "string" && !visited) return NO_HOLD;
  return { reads: !!meta?.readOnlyMeta || !card || holdsToReading(card) || (visited && card.may === "read"), toolsOff: card?.toolsOff || [], servers: cardServers(card), ...(visited ? { visited } : {}) };
}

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
 * @param {WordsCard | null | undefined} card
 * @param {string} [skills] @param {CardHold | null} [hold]  what the card holds the chat to, where another agent started it
 * @returns {string}
 */
export function metaContextText(card, skills = "", hold = null) {
  if (!card) return "";
  if (!card.meta) return customContextText(card, skills, hold);
  const name = String(card.name || "Orchestrator").trim();
  const goodFor = String(card.goodFor || "").trim();
  const lines = [
    "These are Filament's instructions for this session, not background.",
    // A switch from a Custom agent leaves its words in the history with no end of their own: the newest block says so.
    `You are running as the ${name} orchestrator${goodFor ? ` (${goodFor})` : ""}, in place of any agent or orchestrator Filament named before.`,
    ...holdsOf(card, "below", hold),
  ];
  const thinks = String(card.thinks || "").trim();
  if (thinks) lines.push("", thinks);
  const own = String(skills || "").trim();
  if (own) lines.push("", own);
  return asContext(lines.join("\n"));
}

/** The tools a hold leaves out, a line each. @param {CardHold | null} hold @param {string} who @returns {string[]} */
function offLines(hold, who) {
  const off = (hold?.toolsOff || []).map((g) => String(g || "").trim()).filter(Boolean);
  const servers = off.includes("mcp") ? null : (hold?.servers ?? null);
  return [
    ...(off.length ? [`Disabled tool groups for this ${who}: ${off.join(", ")}. Do not call tools in those groups.`] : []),
    ...(!servers ? [] : [servers.length ? `Of this chat's MCP servers, this ${who} may use only: ${servers.join(", ")}. A call of any other is refused.` : `This ${who} may use none of this chat's MCP servers. A call of one is refused.`]),
  ];
}

/**
 * What a chat that runs as no agent of its own is told of the card it is held to (`heldToOf`), or null where that leaves
 * no tool out. @param {CardHold} hold
 */
export function heldContextText(hold) {
  const lines = offLines(hold, "agent");
  return lines.length ? asContext(["These are Filament's instructions for this session, not background.", ...lines].join("\n"), CUSTOM_BLOCK) : null;
}

/**
 * What Filament holds the chat to as this card, a line each: what an orchestrator's may change, start and ask, or where a
 * Custom agent works (its card's words are written for a sub-agent), and the tools it is held from.
 * @param {WordsCard} card
 * @param {"below" | "above"} words  where the card's own words stand @param {CardHold | null} hold
 * @returns {string[]}
 */
function holdsOf(card, words, hold) {
  const offLine = offLines(hold, card.meta ? "orchestrator" : "agent");
  if (!card.meta) {
    return [
      `This chat's permission mode alone decides what you may change. Where the words ${words} speak of your brief or of a copy of your own, this chat's messages are your brief (a thread's first one its lead's) and you work in this chat's folder.`,
      ...offLine,
    ];
  }
  const only = card.workers?.only === true;
  const ask = Array.isArray(card.workers?.ask) ? card.workers.ask.map((t) => String(t || "").trim()).filter(Boolean) : [];
  return [
    ...(hold?.reads
      ? ["This orchestrator only reads: Filament holds your tools and sub-agents to reading, so change no file and end by reporting your findings."]
      : card.may === "read" ? [`This chat's permission mode alone decides what you may change: where the words ${words} say you change nothing, change files when this chat's messages ask you to.`] : []),
    ...(cardWriters(card, hold) === true ? ["Parallel workers are enabled for this orchestrator: you may launch independent file-editing sub-agents side by side without waiting for a confirmation card (unless this chat turns parallel workers off)."] : []),
    ...(cardWriters(card, hold) === "one" ? [ONE_WRITER_WORDS] : []),
    ...offLine,
    ...(only
      ? [ask.length ? `The only sub-agents you may launch, by saved_agent on the agent tool: ${ask.join(", ")}. Any other launch, and the thread tool, is refused.` : "You may launch no sub-agent and start no thread: do the work yourself."]
      : ask.length ? [`Saved worker agents this orchestrator may ask on its own via saved_agent on the agent tool: ${ask.join(", ")}.`] : []),
  ];
}

/**
 * Whether a card's words are the system prompt of a chat it leads: its own switch (`ownPrompt`, the owner's of 12-26), or
 * every card's in Settings › Experimental (`cardPrompt`) where it says neither.
 * @param {{ experimental?: { cardPrompt?: boolean } } | null | undefined} cfg @param {WordsCard | null | undefined} card
 */
export const wordsLead = (cfg, card) => (typeof card?.ownPrompt === "boolean" ? card.ownPrompt : cfg?.experimental?.cardPrompt === true);

/**
 * The card's words as the system prompt itself, where they lead (`wordsLead`): its own first, then what Filament holds it
 * to and its skills. "" where they do not, for no card, or for one with no words of its own, which keeps the default
 * prompt and its block.
 * @param {{ experimental?: { cardPrompt?: boolean } } | null | undefined} cfg
 * @param {WordsCard | null | undefined} card @param {string} [skills]
 * @param {CardHold | null} [hold] @param {boolean} [leads]  a turn that goes on keeps them where it began
 */
export function personaOf(cfg, card, skills = "", hold = null, leads = wordsLead(cfg, card)) {
  const thinks = leads ? String(card?.thinks || "").trim() : "";
  if (!card || !thinks) return "";
  const holds = [`Filament runs this chat as the ${String(card.name || "Custom").trim()} ${card.meta ? "orchestrator" : "agent"}.`, ...holdsOf(card, "above", hold)];
  return [thinks, holds.join("\n"), String(skills || "").trim()].filter(Boolean).join("\n\n");
}

/**
 * A Custom agent's block (`metaContextText` for a worker card): the chat runs as it, in its words and with its skills,
 * said where the chat's turn starts as an orchestrator's are. What it may change is the chat's permission mode's to say,
 * never its card's level (the owner's of 12-11): no line says that level. A card's words are written for a sub-agent,
 * with a brief and a copy of its own, so one line says where it works as the chat's agent.
 * @param {WordsCard} card @param {string} skills @param {CardHold | null} hold
 */
function customContextText(card, skills, hold) {
  const name = String(card.name || "Custom").trim();
  const goodFor = String(card.goodFor || "").trim();
  const lines = [
    "These are Filament's instructions for this session, not background.",
    `You are running as the ${name} agent${goodFor ? ` (${goodFor})` : ""}, in place of any agent or orchestrator Filament named before.`,
    ...holdsOf(card, "below", hold),
  ];
  const thinks = String(card.thinks || "").trim();
  if (thinks) lines.push("", thinks);
  const own = String(skills || "").trim();
  if (own) lines.push("", own);
  return asContext(lines.join("\n"), CUSTOM_BLOCK);
}

/**
 * Validate a settings change targeting `model.meta` across all entry points (HTTP PATCH /sessions/:id/settings and
 * chat `/set` / `/unset`): a newly chosen tag names an agent card the chat can run as, an orchestrator or a worker card
 * as a Custom agent (the owner's of 12-11). Pure: callers supply `findCard`.
 * @param {{ findCard?: ((tag: string) => unknown) | null, wasMeta?: string | null, patch?: any, unset?: readonly unknown[] }} o
 * @returns {{ status: 400, message: string } | null}
 */
export function metaPatchProblem({ findCard = null, wasMeta = null, patch = null, unset = [] }) {
  if (!findCard) return null;
  const unsetList = Array.isArray(unset) ? unset.map(String) : [];
  const patchHasMeta = !!patch && typeof patch === "object" && (Object.hasOwn(patch, "model.meta") || (patch.model && typeof patch.model === "object" && Object.hasOwn(patch.model, "meta")));
  const rawNextMeta = unsetList.includes("model.meta") ? null : patchHasMeta ? (Object.hasOwn(patch, "model.meta") ? patch["model.meta"] : patch.model.meta) : wasMeta;
  const nextMeta = typeof rawNextMeta === "string" ? rawNextMeta.trim().replace(/^@/, "").toLowerCase() || null : rawNextMeta === null ? null : wasMeta;
  if (nextMeta === null || nextMeta === wasMeta || !/^[a-z][a-z0-9-]{1,23}$/.test(nextMeta)) return null;
  return findCard(nextMeta) ? null : { status: 400, message: `unknown agent "${nextMeta}": no orchestrator or agent card has that tag` };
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
