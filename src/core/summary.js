// @ts-check
/** What every summary keeps of the person's own words on how to work: each, word for word (CP-02). */
const RULES_KEPT = "every rule, constraint, preference and correction the user gave on how to work, word for word: a later model keeps to them.";
/** How every summary names the next step: with the person's newest request quoted (CP-03). */
const REQUEST_KEPT = "with that request quoted word for word so the work does not drift from it";

/** Claude Code supplies its own format. Its PreCompact hook adds only these requests. */
export const SUMMARY_KEEPS = `Whatever else the summary holds, it keeps ${RULES_KEPT} Where the user's newest request calls for a next step, the summary names it ${REQUEST_KEPT}.`;

/**
 * What a chat's summary leaves to Filament, which gives it back word for word after it (kept-rules.js, and the block of
 * app/sessions/reattach.js): said wherever the chat has a record of Filament's, never to a side agent, whose summary is
 * all it goes on from.
 */
export const CHAT_KEEPS = [
  'Write those rules between the lines <new_rules> and </new_rules>, each on a line that starts with "- ", and nowhere else in the summary.',
  "Filament holds the rules listed under <rules>, and those an earlier summary lists under <new_rules>, and gives them back word for word after this summary: leave them out.",
  "Of one the user took back or changed since, write its number under <rules>, or all its words where it has none, on such a line between the lines <old_rules> and </old_rules>.",
  "Filament keeps every message the user wrote too: list only those after the earlier summary, if there is one.",
  "The task graph, what is still open and where the work was in its files come back after the summary by themselves: name them where you need to, and do not list them.",
].join(" ");
/**
 * What a summary adds to the rules, so that a chat's record of them holds no spent request. Of new ones alone: asked to
 * clear the old ones out too, a model dropped standing rules with them (tried on a real list of 177 on 01-02).
 */
const RULES_NEW = "A new rule is the user's word on how to work from then on. A request for one piece of work, an approval of it, a question, news or praise is none, so leave it out. Where you are not sure, write it.";
/**
 * How long a coding agent's own summary of a chat runs (the owner's of 01-02: "not exceed the summary over 15K tokens",
 * "preferably around 10K"). Each summary is written from the one before it, and with no size named they grew to 60,000
 * tokens, paid for again in every request after them.
 */
const SUMMARY_SIZE = [
  "Write a summary of about 10,000 tokens in a long chat, and never more than 15,000, however long it has run.",
  "An earlier summary is a source, not a text to copy: carry on what still holds and the work ahead may need — decisions with their reasons, limits that bind, figures measured, what took effort to find out — each said once and briefly, and let go of what finished work no longer needs, past its outcome.",
  "Where the files or their history hold the detail, keep the point in a line and name where the rest is.",
  "Use the room up to that size: a fact the next steps would have to find out again is worth more than a shorter summary.",
].join(" ");
/** Claude Code's added requests in a chat of Filament's. */
export const SUMMARY_KEEPS_CHAT = `${SUMMARY_KEEPS} ${CHAT_KEEPS} ${RULES_NEW} ${SUMMARY_SIZE}`;
/** A summary past this many tokens is too long, whatever it was asked: `SUMMARY_SIZE`, and room for a count that is an estimate. */
export const LONG_SUMMARY_TOKENS = 20_000;
/** So many too long in a row, and the agent's session gives way to a fresh one (app/sessions/instant-fold.js `outgrown`). */
export const LONG_SUMMARIES = 3;

/** Filament's full summaries return just the record a later model needs. */
const sections = [
  "Review the conversation in order. Check the user's requests, decisions, changes, errors and remaining work against the record.",
  "Return only one <summary> block with these nine numbered headings in order.",
  "1. Request and intent: everything the user asked for and what they meant by it, in detail.",
  "2. Key concepts: the technologies, frameworks, conventions and ideas the work rests on.",
  "3. Files and code: each file read, written or changed, why it matters and what changed in it, with the code a later model will need quoted.",
  "4. Errors and fixes: each error met, how it was fixed, and what the user said about it.",
  "5. Problem solving: what was worked out, and what is still being worked out.",
  `6. The user's messages: every message the user wrote, tool results aside, each in a line or two and in order. They show how the request moved. Then ${RULES_KEPT}`,
  "7. Pending tasks: what the user asked for that is not done yet.",
];
const ending = 'Write plainly. A heading with nothing under it says "None."';
export const SUMMARY_SHAPE = [
  ...sections,
  "8. Current work: exactly what was being done just before this point: the files, the code, the last step taken.",
  `9. Next step: the step that follows directly from the current work, if the user's newest request calls for one, ${REQUEST_KEPT}. With nothing left to do, say so.`,
  ending,
].join("\n");
/** The same for a chat's own summary, whose rules Filament holds. */
export const CHAT_SHAPE = `${SUMMARY_SHAPE}\n${CHAT_KEEPS}`;

/** A chat's summary while its newest message is still being worked on. */
export const HISTORY_SHAPE = [
  ...sections,
  "8. Current work: where the completed turns stopped, including the last files and changes.",
  "9. Next step: only what those completed turns left to do. Exclude the request in progress.",
  ending,
  CHAT_KEEPS,
].join("\n");

/**
 * The summary in a writer's reply (AH-D9 a): the `<summary>` block's text, with the `<analysis>` notes before it
 * dropped. A reply without the tags is the summary as it stands. Notes that never end (the reply ran out of room)
 * leave nothing, so the caller falls back as it does for an empty reply. A block opens only at the start of a line;
 * the notes end at the `</analysis>` the summary follows, and the summary at its last `</summary>`. So a summary that
 * quotes the tags (a session working on this code, say) is neither cut short nor emptied.
 * @param {string | null | undefined} text
 */
export function summaryOfReply(text) {
  let s = String(text || "");
  const first = /(?:^|\n)[ \t]*<(analysis|summary)>/i.exec(s);
  if (first?.[1].toLowerCase() === "analysis") {
    const rest = s.slice(first.index);
    const end = /<\/analysis>\s*(?=<summary>)/i.exec(rest) || /<\/analysis>/i.exec(rest);
    s = `${s.slice(0, first.index)}\n${end ? rest.slice(end.index + end[0].length) : ""}`;
  }
  const open = /(?:^|\n)[ \t]*<summary>/i.exec(s);
  if (!open) return s.trim();
  const body = s.slice(open.index + open[0].length);
  const close = body.toLowerCase().lastIndexOf("</summary>");
  return (close >= 0 ? body.slice(0, close) : body).trim();
}
