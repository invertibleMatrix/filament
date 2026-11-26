// @ts-check
// A call the person refused, in the words its model reads — one text for Filament's own loop and a coding agent whose
// pre-tool hook carries them to its model (k2): their no to a call that asked, with what they said (agent/loop.js
// `answered`; acp/bridge.js `#preToolAnswer`), and their objection to the calls the model just proposed (loop.js
// `vetoRound`; app/acp-turn.js, at the agent's next call). An agent's own answer to a refusal carries no words of
// Filament's (the trait `refusal.metaReachesModel` of Claude's adapter 0.93.0), so a hook's are the only way theirs
// reach it as theirs.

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

/** The message that carries an objection's pictures, after the calls it refused (`objectedWords`). @param {number} pictures */
export const objectionPictures = (pictures) =>
  `${pictures === 1 ? "The picture" : `The ${pictures} pictures`} the developer sent with their objection to your calls above.`;
