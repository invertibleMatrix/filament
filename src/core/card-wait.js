// @ts-check
// How long a permission card waits for the person (the owner's of 11-30: a link guard's card held an overnight turn six
// hours for a yes nobody was there to give, in Full access). Past the chat's `loop.cardWait` minutes nobody answered,
// so Filament says no for them: the call is not run, its agent hears why and goes on with the rest of its work, the card
// says it went unanswered, and Now keeps a line saying so. 0 waits until the person answers. A question the agent asks
// them waits until they answer, whatever the setting says: only they can answer it.

/** The minutes a card waits where no layer of the chat's settings says otherwise. */
export const CARD_WAIT_MINUTES = 10;
/**
 * The longest a card waits, in minutes: six hours, as long as the loop keeps a paused card (agent/turn.js
 * `PAUSE_TTL_MS`). Longer is "until I answer" (0).
 */
export const CARD_WAIT_MAX_MINUTES = 360;

/**
 * How long a chat's permission card waits for the person, in ms, by its settings document as it stands
 * (`loop.cardWait`, in minutes, held to `CARD_WAIT_MAX_MINUTES`); null: until they answer.
 * @param {any} doc  the chat's effective settings document, or null where it can't be read
 * @returns {number | null}
 */
export function cardWaitMs(doc) {
  const v = doc?.loop?.cardWait;
  const minutes = v == null ? CARD_WAIT_MINUTES : Number(v);
  return Number.isFinite(minutes) && minutes > 0 ? Math.round(Math.min(minutes, CARD_WAIT_MAX_MINUTES) * 60_000) : null;
}

/** A card's wait in words: "10 min", "2 h", "1 h 30 min"; one under a minute in seconds. @param {number} ms */
export function waitedWords(ms) {
  if (ms < 59_500) return `${Math.max(1, Math.round(ms / 1000))} s`;
  const m = Math.round(ms / 60_000);
  const h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
}

/** Why a card's call was not run, as a record's note and the card say it. @param {number} ms */
export const unansweredWhy = (ms) => `nobody answered its card in ${waitedWords(ms)}`;

/**
 * The message of Filament's turn that answers a card the loop's turn paused on, nobody answered in its wait
 * (core/turn-by.js `unanswered`): the record's and the page's, never the model's — the paused call's result carries
 * Filament's no (`unansweredText`).
 * @param {number} ms
 */
export const unansweredLine = (ms) =>
  `[Filament: nobody answered the permission card in ${waitedWords(ms)}, so Filament said no for you: the call was not run, and the agent went on without it.]`;

/**
 * What the agent's model reads of a call whose card nobody answered in time: not run, and why; to go on with the rest
 * of its work and say what it would have run — never to reach the same end another way, which would step around
 * what asked.
 * @param {number} ms
 */
export const unansweredText = (ms) =>
  `Not run: it needs the developer's yes, and nobody answered its card in ${waitedWords(ms)}, so Filament said no for them. Don't do the same thing another way. Go on with the rest of your work, and say in your answer exactly what you would have run and why, for the developer to do when they are back.`;
