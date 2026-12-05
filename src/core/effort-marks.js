// @ts-check
// Where a chat's effort changed, kept in its conversation (the owner's of 12-05: "i should be able to switch models and
// efforts in a running turn", and no switch rewriting a cache it need not). A change of level is a mark on the user
// message after which it holds: its level (`effort`, null for the model's own) and the level the conversation's requests
// go at whatever their marks say (`top`), the one the provider's cache was written at. Every mark of a conversation
// carries the same `top`, so a fold that takes some of them keeps it. The mark is the last block of its message, never
// the first (core/turns.js `isToolLeg` reads the first). Where the model takes a level in the middle of a conversation,
// the wire sends each mark as its own entry there and the request's level stays at `top`, so the cache holds
// (core/shaping.js); every other wire leaves the marks out and sends the level of the request itself. Pure.

export const EFFORT_MARK = "filament_effort";

/** @typedef {{ type: typeof EFFORT_MARK, effort: string | null, top: string | null }} EffortMark */

/** @param {any} b @returns {b is EffortMark} */
export const isEffortMark = (b) => !!b && typeof b === "object" && b.type === EFFORT_MARK;

/** A level as marks compare it: none is the model's own. @param {unknown} level */
const levelOf = (level) => (typeof level === "string" && level.trim() ? level.trim().toLowerCase() : null);

/** @param {string | null | undefined} effort @param {string | null | undefined} top @returns {EffortMark} */
export const effortMark = (effort, top) => ({ type: EFFORT_MARK, effort: levelOf(effort), top: levelOf(top) });

/**
 * A conversation's marks, oldest first, each with the index of the message it rides.
 * @param {readonly any[]} messages
 * @returns {{ at: number, effort: string | null, top: string | null }[]}
 */
export function marksOf(messages) {
  /** @type {{ at: number, effort: string | null, top: string | null }[]} */
  const out = [];
  for (let at = 0; at < messages.length; at++) {
    const m = messages[at];
    if (m?.role !== "user" || !Array.isArray(m.content)) continue;
    for (const b of m.content) if (isEffortMark(b)) out.push({ at, effort: levelOf(b.effort), top: levelOf(b.top) });
  }
  return out;
}

/** Whether any message of a conversation carries a mark. @param {readonly any[]} messages */
export const hasMarks = (messages) => messages.some((m) => m?.role === "user" && Array.isArray(m.content) && m.content.some(isEffortMark));

/** A message without its marks: the message itself where it has none. @param {any} m */
export function withoutMarks(m) {
  if (!Array.isArray(m?.content) || !m.content.some(isEffortMark)) return m;
  return { ...m, content: m.content.filter((/** @type {any} */ b) => !isEffortMark(b)) };
}

/**
 * The level a conversation's requests go at (`top`) where its marks say one, else the level asked.
 * @param {readonly any[]} messages @param {string | null} asked
 */
export const topOf = (messages, asked) => {
  const first = marksOf(messages)[0];
  return first ? first.top : levelOf(asked);
};

/**
 * The newest message as the next request sends it: at `want`, the level the request asks. That message has not gone
 * out yet, so a mark it carries is taken off and set again. The level the conversation holds before it is its newest
 * earlier mark's, else `base`'s: the level its previous request went at, on the same model through the same provider
 * (undefined where none did: nothing holds a level then, and the request's own is the one). Where that is not `want`,
 * the message is marked, at the `top` its earlier marks carry, else at `base`. A message whose words are a string
 * becomes one text block before its mark, as the turn's start lines make it (agent/turn-said.js `withSaid`).
 * @param {readonly any[]} messages
 * @param {string | null} want
 * @param {string | null | undefined} base
 * @returns {{ newest: any, mark: EffortMark | null }}
 */
export function markNewest(messages, want, base) {
  const newest = messages.at(-1);
  if (newest?.role !== "user") return { newest, mark: null };
  const bare = withoutMarks(newest);
  const earlier = marksOf(messages.slice(0, -1));
  const asked = levelOf(want);
  const holds = earlier.length ? earlier[earlier.length - 1].effort : base === undefined ? asked : levelOf(base);
  if (holds === asked) return { newest: bare, mark: null };
  const mark = effortMark(asked, earlier.length ? earlier[0].top : levelOf(base));
  const content = typeof bare.content === "string" ? [{ type: "text", text: bare.content }] : Array.isArray(bare.content) ? bare.content : [];
  return { newest: { ...bare, content: [...content, mark] }, mark };
}
