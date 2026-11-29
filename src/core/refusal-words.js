// @ts-check
// A call the person refused, in the words its model reads — one text for Filament's own loop and a coding agent whose
// pre-tool hook carries them to its model (k2): their no to a call that asked, with what they said (agent/loop.js
// `answered`; acp/bridge.js `#preToolAnswer`), and their objection to the calls the model just proposed (loop.js
// `vetoRound`; app/acp-turn.js, at the agent's next call). An agent's own answer to a refusal carries no words of
// Filament's (the trait `refusal.metaReachesModel` of Claude's adapter 0.93.0), so a hook's are the only way theirs
// reach it as theirs; an agent whose refused call ends its turn hears Filament's words in the prompt that carries the
// turn on (`refusedPrompt`).

/** The most of the person's words a refusal carries, in characters. */
const WORDS_KEPT = 1500;

/**
 * The person's no to a call that asked, with their words — or a worker's lead's (`by`), which answers as they do.
 * @param {string | null | undefined} words @param {"lead"} [by]
 */
export const declinedWords = (words, by) =>
  `Not run: ${by === "lead" ? "your lead" : "the developer"} declined — "${String(words ?? "").slice(0, WORDS_KEPT)}". Weigh that before proposing it again.`;

/**
 * The person's objection to the calls the model just proposed, before any of them ran: each is refused with it. A
 * refusal carries words alone: the pictures sent with it follow in a message of their own (`objectionPictures`), which
 * the words say.
 * @param {string | null | undefined} text @param {number} [pictures]  how many came with it
 */
export const objectedWords = (text, pictures = 0) => {
  const said = String(text ?? "").slice(0, WORDS_KEPT);
  const shown = pictures > 0 ? `${said ? "," : " —"} with ${pictures === 1 ? "a picture, which follows" : `${pictures} pictures, which follow`} in a message of their own` : "";
  return `Not run: the developer objected before it ran${said ? ` — "${said}"` : ""}${shown}. Weigh that before proposing it again.`;
};

/**
 * The person's objection that came while the agent wrote its last reply, as the loop's late boundary marks one
 * (agent/loop.js, TE-02): a coding agent hears it as its turn would end (app/acp-turn.js `stopSaid`).
 */
export const LATE_OBJECTION = "(objection, arrived after your reply)";

/**
 * The prompt that carries a coding agent's turn on past calls kept from running at its ask — Filament's refusals, and
 * the person's no with their words —, where its model reads the outcome only in its program's own words, as the
 * user's denial with no reason (agy 1.5.15: "user denied permission to run command … Proceed without performing this
 * action.", the trait `refusal.keptWords`): Filament's words for each call — those its own loop's model reads in the
 * call's result, which say whose no it was and why — under what the call was. `ended`: its own program ended its
 * turn there; else the turn went on past them, and this comes as it would end.
 * @param {readonly { what: string, text: string }[]} refused @param {{ ended?: boolean }} [o]
 */
export const refusedPrompt = (refused, { ended = true } = {}) => {
  const one = refused.length === 1;
  const words = refused.map((r) => `- ${r.what}: ${String(r.text).slice(0, WORDS_KEPT)}`).join("\n");
  const at = ended ? `, and your turn ended at ${one ? "it" : "them"}` : "";
  return `[Filament: ${one ? "a call of yours was" : `${refused.length} calls of yours were`} not run${at}. Your tool said only that the user denied ${one ? "it" : "them"}; Filament's words for ${one ? "it" : "each"}:\n${words}\nGo on with your task from where you left off, as ${one ? "they say" : "each says"}.]`;
};

/** The message that carries an objection's pictures, after the calls it refused (`objectedWords`). @param {number} pictures */
export const objectionPictures = (pictures) =>
  `${pictures === 1 ? "The picture" : `The ${pictures} pictures`} the developer sent with their objection to your calls above.`;
