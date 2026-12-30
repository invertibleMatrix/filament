// @ts-check
// A saved agent's look, wherever its card, its row or its tile shows: its glyph and its tile's tone, by its tag, else by
// the one it was copied from; its tag as one written anywhere reads, and how its workers write. Pure, for the phone's app
// too.

/** A card's tag as the server reads one written anywhere (`@BugHunter` is `bughunter`). @param {unknown} t */
export const tagOf = (t) => String(t ?? "").trim().replace(/^@/, "").toLowerCase();

/**
 * How a card's file-editing workers start with no card to accept: side by side (true), one at a time ("one"), or each on
 * the chat's card (false). The page's copy of core/meta-words.js `cardWriters`, which test/orchestrator-runtime.test.js
 * holds equal.
 * @param {{ meta?: boolean, may?: string, workers?: { parallelize?: boolean, oneWriter?: boolean } | null } | null | undefined} card
 * @returns {boolean | "one"}
 */
export const cardWriters = (card) => (card?.meta !== true ? false : card.workers?.oneWriter === true ? "one" : card.workers?.parallelize === true);

/** Each shipped agent's glyph (lib/icons.js), by its tag (HarnessV4_Tasks U12-D4). @type {Readonly<Record<string, string>>} */
const CARD_ICONS = Object.freeze({
  builder: "hammer", reviewer: "eye",
  product: "goal", enduser: "user",
  orchestrator: "crown", bughunter: "bug",
  buildlead: "wrench",
});
/**
 * A saved agent's glyph: a shipped one's own, a copy's its source's, else a crown for an orchestrator or an agent's.
 * @param {{ tag?: string, from?: string | null, meta?: boolean } | null | undefined} c
 */
export const cardIcon = (c) => CARD_ICONS[String(c?.tag || "")] || CARD_ICONS[String(c?.from || "")] || (c?.meta ? "crown" : "bot");

/** Each shipped agent's tile tone in the Library, a system colour's name (proposal_ux mock-library). @type {Readonly<Record<string, string>>} */
const CARD_TONES = Object.freeze({
  builder: "orange", reviewer: "indigo",
  product: "pink", enduser: "green",
  orchestrator: "purple", bughunter: "teal",
  buildlead: "orange",
});
/**
 * A saved agent's tile tone: a shipped one's own, a copy's its source's, else purple for an orchestrator or blue.
 * @param {{ tag?: string, from?: string | null, meta?: boolean } | null | undefined} c
 */
export const cardTone = (c) => CARD_TONES[String(c?.tag || "")] || CARD_TONES[String(c?.from || "")] || (c?.meta ? "purple" : "blue");
