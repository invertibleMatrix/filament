// @ts-check
// Former shipped saved-agent tags: cards Filament folded into another shipped card (`foldedCard`, `foldedWords`) or
// retired (`retiredWords`), so older configs, saved flows, or prompts that name them explain plainly what replaced
// them; and where the person's saved agents are (`AGENTS_PAGE`), which a tag no card has points to. Pure.

/** The page of the person's saved agents and orchestrators, as a sentence names it. */
export const AGENTS_PAGE = "Library › Agents";

/**
 * Tags no card Filament ships has that a saved flow, config or prompt may still name: for each, the name a person knows
 * it by and the name of the shipped card that does its work — words that tell a person which card to pick in its
 * place, never a tag read as another's.
 */
const FOLDED = Object.freeze({
  pm: ["PM", "Product"],
  designer: ["Designer", "Product"],
  helper: ["Helper", "Builder"],
  engineer: ["Engineer", "Builder"],
  tester: ["Tester", "Builder"],
  scout: ["Scout", "Reviewer"],
  hunter: ["Hunter", "Reviewer"],
  checker: ["Checker", "Reviewer"],
  skeptic: ["Skeptic", "Reviewer"],
});
/** Cards Filament shipped and let go of with the way they started: none does their work now (the owner's word of 11-05). */
const RETIRED = Object.freeze({ explainer: "Explainer", watcher: "Watcher" });

/** A tag of a card Filament let go of whole, in words — "Explainer ships no more" — or null. @param {unknown} tag */
export const retiredWords = (tag) => {
  const t = String(tag ?? "").trim().replace(/^@/, "").toLowerCase();
  return Object.hasOwn(RETIRED, t) ? `${RETIRED[/** @type {keyof typeof RETIRED} */ (t)]} ships no more` : null;
};

/**
 * A tag of a card Filament does not ship, as a person reads it — its name and the name of the card that does its work
 * ("Scout", "Reviewer") — or null for any other tag. @param {unknown} tag @returns {{ name: string, into: string } | null}
 */
export const foldedCard = (tag) => {
  const t = String(tag ?? "").trim().replace(/^@/, "").toLowerCase();
  return Object.hasOwn(FOLDED, t) ? { name: FOLDED[/** @type {keyof typeof FOLDED} */ (t)][0], into: FOLDED[/** @type {keyof typeof FOLDED} */ (t)][1] } : null;
};

/**
 * Where a person meets a tag `foldedCard` knows: "Scout is now part of Reviewer: pick Reviewer for this box" — `then`
 * says what to do with the card that does its work — or null for any other tag.
 * @param {unknown} tag @param {(into: string) => string} then
 */
export const foldedWords = (tag, then) => {
  const f = foldedCard(tag);
  return f ? `${f.name} is now part of ${f.into}: ${then(f.into)}` : null;
};
