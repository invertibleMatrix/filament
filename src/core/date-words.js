// @ts-check
// The date as Filament's own loop is told it once it changed (n3, the parity contract's TS-13): a session's Environment
// section is captured at its start and never moves (agent/environment.js, SP-D2), so a session that runs past midnight
// is told the new day in a short note on its newest message — at a turn's start, or on a step's results —, never in its
// system prompt, which the provider's cache keeps as it was. Claude Code tells its own model the same ("The date has
// changed. Today's date is now …", read in claude.exe of claude-agent-sdk 0.3.300); the words are Filament's.

/** Words every such note holds, whatever its day: what a reader looks for. */
export const DATE_MARK = "the date has changed since this session began";

/**
 * The note for a day, as the environment's clock states it (environment.js `clockOf`).
 * @param {{ weekday: string, date: string }} day
 */
export const dateWords = (day) => `[Filament: ${DATE_MARK}. Today is ${day.weekday} ${day.date}. No need to announce it: the person's own clock shows it.]`;

/** A note whole, its day read back. */
const NOTE = /^\[Filament: the date has changed since this session began\. Today is [A-Za-z]+ (\d{4}-\d{2}-\d{2})\. No need to announce it: the person's own clock shows it\.\]$/;

/**
 * The day Filament's newest note in `messages` told, "" where none did. Only the note as the loop puts it — a text block of
 * a user message that is the note whole, as a turn's start keeps it (agent/turn-said.js) or a step's results carry it —,
 * never the words quoted, pasted or summarised: a summary's head holds none, so the day is told again after a compaction.
 * @param {readonly any[]} messages  Anthropic's shape
 */
export function dateHeardIn(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user" || !Array.isArray(m.content)) continue;
    for (let j = m.content.length - 1; j >= 0; j--) {
      const b = m.content[j];
      if (b?.type !== "text" || typeof b.text !== "string" || !b.text.startsWith("[Filament: the date has changed")) continue;
      const hit = NOTE.exec(b.text);
      if (hit) return hit[1];
    }
  }
  return "";
}

/**
 * The note owed now: today, where it is another day than the one the agent was last told — the later of the newest note
 * in `messages` (`dateHeardIn`) and the day its system prompt's Environment section states (`startedOn`): a capture
 * taken again since a note (a new folder, a new shape of it) states its own day. "" where none is owed, and where the
 * prompt states no day.
 * @param {readonly any[]} messages @param {string} startedOn @param {{ weekday: string, date: string }} today
 */
export function dateToSay(messages, startedOn, today) {
  if (!startedOn || !today?.date) return "";
  const heard = dateHeardIn(messages);
  return today.date === (heard > startedOn ? heard : startedOn) ? "" : dateWords(today);
}
