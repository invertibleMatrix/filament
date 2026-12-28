// @ts-check
/**
 * Pure: the list of what is still open as a session holds it. A hand-over says the list as it stands to the side a chat
 * moves to; a side that comes back and heard the same list before the move holds it still, and is not told it again
 * (test/window-gate.test.js). How long a line has waited moves with the clock and tells no list from another.
 */

/** How long something ran or waited (app/agent/commands.js `tookWords`). */
const TOOK = /\b\d+ (?:s|min|h|days?)\b(?: \d+ (?:s|min)\b)?/g;
const OPENS = "<open>\n", ENDS = "\n</open>";

/** A list's words, less how long each line has waited. @param {string} text */
export const openKey = (text) => text.replace(TOOK, "");

/** The newest list of what is open that `text` says, by its key; "" where it says none. @param {string | null | undefined} text */
export function openIn(text) {
  const s = String(text ?? "");
  const at = s.lastIndexOf(OPENS), end = at < 0 ? -1 : s.indexOf(ENDS, at + OPENS.length - 1);
  return end < 0 ? "" : openKey(s.slice(at, end + ENDS.length));
}

/**
 * The newest list a request of the loop's holds, by its key, as Filament put it there: a block of its own on a person's
 * message, or the head a summary left. "" where it holds none. @param {readonly any[]} messages  Anthropic's shape
 */
export function openHeardIn(messages) {
  let held = "";
  for (const m of messages)
    for (const b of m?.role !== "user" ? [] : Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }])
      if (b?.type === "text" && typeof b.text === "string" && b.text.startsWith("[Filament")) held = openIn(b.text) || held;
  return held;
}
