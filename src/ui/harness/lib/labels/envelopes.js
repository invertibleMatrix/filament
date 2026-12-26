// @ts-check
// The letters and reports that reach a chat's agent, and what was rewritten in a request, as the conversation says them.
import { fmt } from "../../../lib/format.js";
import { cardAnchors } from "./folds.js";
import { roundNotes } from "../labels.js";
import { moved } from "./align.js";

/**
 * Who an envelope is from, in the page's words (HarnessV4_Envelopes_Plan EN5): a team's or a flow's by its name, another
 * chat's letter by that chat's title (app/letters.js), the letter of the fork that weighed your message (the owner's
 * forked steer of 11-04), a sub-agent's letter or report by its description.
 * @param {{ description: string, via?: "team" | "flow" | "chat" | "steer" | "agent" }} e
 */
export const envelopeFrom = (e) =>
  e.via === "chat"
    ? `the chat “${e.description || "untitled"}”`
    : e.via === "steer"
      ? "the fork that weighed your message"
      : e.via === "agent" || !e.via
        ? e.description
          ? `“${e.description}”`
          : "another agent"
        : e.description || (e.via === "team" ? "a team beside this chat" : "a workflow");

/** Whether an envelope is a letter: another chat's, the fork's that weighed your message, or a sub-agent's. @param {{ via?: string }} e */
const isLetter = (e) => e.via === "chat" || e.via === "steer" || e.via === "agent";

/**
 * Whose envelope an event says it is, where not a sub-agent's report: a team's, a flow's, or a letter — another chat's,
 * the fork's that weighed your message, or a sub-agent's.
 * @param {any} e @returns {{ via?: "team" | "flow" | "chat" | "steer" | "agent" }}
 */
export const viaOf = (e) => (e?.via === "team" || e?.via === "flow" || isLetter(e ?? {}) ? { via: e.via } : {});

/** "envelope 3" or "envelopes 1, 2 and 4". @param {number[]} list */
const envelopesNamed = (list) => (list.length === 1 ? `envelope ${list[0]}` : `envelopes ${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

/**
 * An envelope's card in words (EN5): its head — its number and who sent it — its subject, and how it stands: opened at
 * a step of its own run, by the agent's envelope tool or as it waited; else as the chat knows it now — opened in a later
 * turn, opened since (`sealed` false), or still sealed (`sealed` true, or not known yet). A card of a run drawn outside
 * the open chat — an agent's thread, whose envelopes are numbered in a session of its own — knows only its run
 * (`alone`). Pure.
 * @param {{ n: number, description: string, via?: "team" | "flow" | "chat" | "steer" | "agent", subject: string, opened: { round: number, by: "tool" | "wait" | "wake" } | null }} e
 * @param {{ sealed?: boolean | null, later?: { turn: number, round: number, by: "tool" | "wait" | "wake" } | null, alone?: boolean }} [now]
 * @returns {{ head: string, subject: string, state: string, opened: boolean }}
 */
export function envelopeWords(e, now = {}) {
  const head = `Envelope ${e.n} from ${envelopeFrom(e)}`;
  const how = (/** @type {string} */ by) => (by === "wait" ? ", as it waited" : "");
  const say = (/** @type {string} */ state, /** @type {boolean} */ opened) => ({ head, subject: e.subject || "", state, opened });
  if (e.opened?.by === "wake") return say("Opened when the chat woke", true);
  if (e.opened) return say(`Opened at step ${e.opened.round + 1}${how(e.opened.by)}`, true);
  if (now.alone) return say("Not opened in this run", false);
  if (now.later) return say(`Opened in turn ${now.later.turn}, at step ${now.later.round + 1}${how(now.later.by)}`, true);
  if (now.sealed === false) return say("Opened later", true);
  return say("Sealed", false);
}

/**
 * The row where an envelope sealed in an earlier turn was opened (EN5). Pure.
 * @param {{ n: number, description: string, via?: "team" | "flow" | "chat" | "steer" | "agent", by: "tool" | "wait" | "wake" }} o
 */
export const envelopeOpenedWords = (o) => `The agent opened envelope ${o.n}, from ${envelopeFrom(o)}${o.by === "wait" ? ", as it waited" : ""}: its ${isLetter(o) ? "letter" : "report"} joined the conversation here`;

/**
 * Filament's word on the envelopes still sealed (EN-D5, EN-D6): once as the turn would end, and the list said again with
 * the developer's message or after a coding agent compacted. Pure.
 * @param {{ kind: "reminder" | "list", at?: "start" | "compaction", envelopes: number[] }} k
 */
export function envelopeNoteWords(k) {
  const named = envelopesNamed(k.envelopes);
  if (k.kind === "reminder") return `Filament told the agent once that ${named} ${k.envelopes.length === 1 ? "is" : "are"} still sealed, as its turn would end`;
  return `Filament listed ${named} still sealed for the agent, ${k.at === "compaction" ? "after it compacted" : "with your message"}`;
}

/**
 * Which rounds share a cards box (HarnessV3-ACP AC1-6): a round whose cards land where the previous round's do —
 * nothing said or thought between them — joins its box, so calls fold across rounds as one round's do (an agent makes
 * one call per model call). A round that drew a note ends its box, and so does one that drew a visual, which stands
 * right after its box (HarnessV4_Visuals_Plan VC-41): everything keeps the order it happened in. So does a round a
 * card for sub-agents that change files was asked in, or a card of the chat's threads happened in (`ends`): the card
 * stands right after it. Pure.
 * @param {{ kind: string, block?: { type?: string } }[]} segments  the turn's segments, no cards among them
 * @param {Map<number, any>} byRound
 * @param {number[]} rounds  the rounds that draw a box, in order
 * @param {boolean} live
 * @param {readonly number[]} [ends]  rounds that end their box, drawn or not: no box spans one and a later round
 * @returns {number[][]}
 */
export function cardBoxes(segments, byRound, rounds, live, ends = []) {
  /** @type {number[][]} */
  const boxes = [];
  /** @type {{ round: number, at: number } | null} */
  let last = null;
  const anchorAt = cardAnchors(segments, byRound);
  for (const round of rounds) {
    const at = anchorAt(round);
    const box = boxes.at(-1);
    const prev = last;
    const ended = !!prev && ends.some((r) => r >= prev.round && r < round);
    if (box && last && last.at === at && !ended && !roundNotes(byRound.get(last.round), live) && !roundDrew(byRound.get(last.round))) box.push(round);
    else boxes.push([round]);
    last = { round, at };
  }
  return boxes;
}

/**
 * Whether a round drew a visual, or its model is writing one (HarnessV4_Visuals_Plan E16), or it published a page
 * (HarnessV4_Artifacts_Plan E18): its cards stand after its box. @param {any} cell
 */
export const roundDrew = (cell) => !!(cell?.visuals?.length || cell?.writing?.size || cell?.artifacts?.length);

/**
 * Rounds' cells as one box's (cardBoxes): their calls in order, each keeping its own round (an edit's diff is its
 * round's), and the last round's notes — the only round in a box that may have any — with that round (`notesRound`),
 * which keys their rows apart from another box's.
 * @param {any[]} cells
 */
export function mergedCell(cells) {
  if (cells.length === 1) return cells[0];
  /** @type {Map<string, any>} */
  const tools = new Map();
  /** @type {string[]} */
  const order = [];
  for (const c of cells)
    for (const id of c.order) {
      const t = c.tools.get(id);
      if (!t) continue;
      const copy = { ...t, round: c.round };
      // The copy counts its call's moves as the call does (`callRev`): its row stands while nothing of the call changed,
      // and is not read whole again at every frame of a live turn.
      const m = moved.get(t);
      if (m) moved.set(copy, m);
      tools.set(id, copy);
      order.push(id);
    }
  return { ...cells.at(-1), round: null, notesRound: cells.at(-1).round, order, tools, planLater: cells.some((c) => c.planLater) };
}

export function rewriteReasons(part = "") {
  return {
    settings: "Your settings changed the tools or instructions", destination: "The model or connection changed", machine: "The chat continued on another machine",
    "remote access": "Full control changed on the paired machine", agent: "The agent this chat runs as, or its words, changed",
    results: "Earlier tool results were reformatted for this request", view: "Your settings changed how folded turns appear",
    upgrade: "The earlier version kept no record of this chat’s tools and instructions, so Filament wrote them again once",
    update: "Filament updated the tools and instructions", "prefix missing": "Filament couldn’t restore the previous tools or instructions",
    "archive gap": "Filament couldn’t restore " + (part || "part of the conversation"),
    "archive restored": "Filament restored " + (part || "part of the conversation"),
    "history missing": "Filament couldn’t verify which reasoning blocks the previous request kept",
    rules: "The operator’s rules changed reasoning or tool choice",
    "fork settings": "The fork reset Parallelize tasks to its inherited setting",
    worker: "This worker’s tools or instructions changed",
    media: "An attachment changed" + (part ? " in " + part : ""), "project move": "The chat moved to another project",
    compaction: "The conversation was compacted", "undo compaction": "The previous conversation was restored",
    fork: "This fork includes earlier messages outside the original chat’s last request",
    cleared: "Older tool results were cleared", rounds: "Older rounds were compacted",
    rewind: "The conversation was rewound", "undo rewind": "The conversation before the rewind was restored",
    declined: "The previous reply was declined", effort: "The reasoning effort or its budget changed",
    "thinking off": "This chat’s settings exclude earlier reasoning",
    window: "The window had no room left for this round’s reasoning",
    unexplained: "Filament couldn’t explain a change" + (part ? " in " + part : "") + ". Please report this change",
  };
}

/** One row in the affected round, with only what the provider reported. @param {any} e */
export function rewriteWords(e) {
  const where = at => {
    const m = /^(?:messages|input)\.(\d+)/.exec(at);
    if (m) return "message " + (Number(m[1]) + 1);
    if (/^tools\b/.test(at)) return "the tool list";
    if (/^system\b/.test(at)) return "the instructions";
    if (at === "tool_choice") return "the tool choice";
    if (at === "thinking") return "the reasoning settings";
    if (at === "output_config.effort") return "the reasoning effort";
    return "";
  };
  const blocks = e.removed + " reasoning block" + (e.removed === 1 ? "" : "s");
  const part = where(e.changed);
  let line;
  if (e.type === "thinking-refusal") {
    const at = e.verified && where(e.at);
    line = "The provider rejected a reasoning signature" + (at ? " in " + at : "") + (part ? " after " + part + " changed" : "") + ".";
    if (!e.retry) return line + (e.removed ? " The retry failed." : " No retry.");
    line += " Retried without " + blocks + ".";
    if (e.retryStatus === "failed") line += " The retry failed.";
    if (e.retryStatus === "declined") line += " The provider declined the retry.";
  } else {
    const reasons = rewriteReasons(part);
    const reason = Object.hasOwn(reasons, e.event) && reasons[e.event];
    line = (reason || "The request changed") + "." + (e.removed ? " Left out " + blocks + "." : "");
  }
  if (Number.isFinite(e.cacheRead)) line += " · " + e.cacheRead.toLocaleString() + " cache tokens read";
  if (Number.isFinite(e.cacheWrite)) line += " · " + e.cacheWrite.toLocaleString() + " written";
  if (Number.isFinite(e.writeCost)) line += " (" + fmt.usd(e.writeCost) + " at list price)";
  if (Number.isFinite(e.cost)) line += " · " + fmt.usd(e.cost) + " for the " + (e.retry ? "retry" : "request");
  return line;
}
