// @ts-check
// The instant fold of a chat (the owner's of 12-27: "we want 20K latest tokens in the instant fold"): room made with no
// model call, of one size whatever the chat holds. It counts back from the chat's newest turn: each turn's words, a line
// for each tool call and no result, up to `context.compaction.instantTokens`, on past the last summary where that leaves
// room. Each older turn since that summary is a line, and the summary stands as it was written, but for one an agent's
// session gives way for (`outgrown`), which is cut. It is kept as a summary is, a row with its text, so whatever reads a
// chat's head reads it: a fresh agent session, the next summary, an undo.
import { textOfMessage, withoutAskLine } from "../../core/messages.js";
import { clip } from "../../core/text.js";
import { estimateTokens, tailWithinTokens } from "../../core/tokens.js";
import { rulesOnly, withoutRules } from "../../core/kept-rules.js";
import { LONG_SUMMARIES, LONG_SUMMARY_TOKENS } from "../../core/summary.js";
import { lazyOver } from "../../core/lazy.js";
import { ASSUMED_WINDOW, compactionHead, copyWindow, earlierWords, isInstantFold, isPointer, leadOf, madeIn, pendingRow, spanWords, usableWindow, windowFrom, workNote } from "./compaction.js";
import { renderTurn, sharedTurn } from "./shapes.js";

/** The most the lines of the older turns take, in tokens. */
export const FOLD_LINES_TOKENS = 2_000;
/** How far back past the last summary a fold looks for turns, at most. */
export const FOLD_BACK_TURNS = 40;
/** The part of the compaction line the newest turns' words may take, one in this many: a line of 80,000 tokens or more leaves all the setting says. */
const FOLD_SHARE = 4;
/** The least room worth a part of a turn: under it the turn is a line. */
const PART_TOKENS = 1_000;
/** The most a fold keeps of a summary its agent's session gives way for (`outgrown`), in tokens. */
const SUMMARY_PART_TOKENS = 10_000;
/** The sections a summary has (core/summary.js): a longer numbered list in it is no more of them. */
const SUMMARY_SECTIONS = 9;
/** What stands where part of such a summary is left out. */
const SUMMARY_CUT = "[Filament: a part of this summary is left out here, as it had grown too long.]";
/** What stands where the middle of a turn's words is left out. */
const LEFT_OUT = "[Filament: a part of this turn is left out here, to keep the fold small.]";
/** The line a folded turn opens with (core/fold.js `foldGroup`): the fold's own first line says it once for them all. */
const FOLDED_LINE = /^\[Filament folded this turn: [^\n]*\]\n?/;

/**
 * The most the newest turns' words may weigh in a fold: the chat's setting, less where the compaction line is low (a small
 * window, or a line set low). The agent's prompt, its tools and what comes back go under that line too: a fold that left
 * the chat past it would be made again at every message, the cache started over each time.
 * @param {number} tokens  `context.compaction.instantTokens` @param {number | null | undefined} window
 * @param {any} compaction  the chat's `context.compaction`, whose line it is @param {number | null} [maxInput]
 */
export const foldBudget = (tokens, window, compaction, maxInput = null) => Math.min(tokens, Math.floor(usableWindow(Number(window) || ASSUMED_WINDOW, compaction, maxInput) / FOLD_SHARE));

/** Whether a fold left words of its turns out: whoever reads it has not read them all. @param {any} head */
const isShortFold = (head) => isInstantFold(head) && head.detail?.whole !== true;
/** Whether a copy's head says less than was said: such a fold, or the summary an agent wrote on one (`standsShort`). @param {any} head */
export const isShortHead = (head) => isShortFold(head) || head?.detail?.short === true;

/**
 * Whether a summary written now by the session a coding agent goes on in stands on a fold that left words out: the
 * copy's head is one, or that session began from one (`began`, the chat's `foldShort`; the copy itself was folded by
 * nobody). Its row says so (`detail.short`), and the next summary reads past it. One row of a session's alone does, so
 * a chat whose agent goes on compacting its own way is not read from further back each time.
 * @param {any} head  the copy's @param {{ upstream?: string, session?: string } | null | undefined} began
 * @param {string | null | undefined} upstream @param {string | null | undefined} session  the agent's, now
 */
export const standsShort = (head, began, upstream, session) =>
  isShortFold(head) || (!!session && began?.session === session && began.upstream === upstream && !(head?.method === "own" && madeIn(head, upstream, session)));

/**
 * What a summary is written from: the copy past its head (`copyWindow`), as if no instant fold had been made. A fold
 * holds a line of an older turn or none, and a summary of the fold would lose for good what was asked and ruled there: it
 * is written from the turns themselves, since the newest head a model or an agent wrote knowing all of them. So past a
 * summary an agent wrote on a fold (`detail.short`), but never past a pointer, behind which an agent's own session kept
 * the turns: the fold over one is then what the summary has of them. Where nothing came after the fold there is nothing
 * to write from, unless a summary is asked for all the same (`again`; `refolds`: it stands for the turns the fold holds
 * alone). `short`: the copy's head says less than was said, so the warm cache holds less than the summary must read.
 * @template {{ n: number, meta?: any }} T
 * @template {{ id?: any, to_turn?: any, text?: string | null, attached?: string | null, detail?: any, method?: string | null }} C
 * @param {readonly T[]} turns @param {readonly C[]} compactions @param {boolean} [again]
 */
export function summaryWindow(turns, compactions, again = false) {
  const at = copyWindow(turns, compactions), refolds = !at.inWindow.length, short = isShortHead(at.head);
  if ((!isInstantFold(at.head) && !short) || (refolds && !again)) return { ...at, refolds: false, short: false };
  const from = copyWindow(turns, compactions.filter((c) => !isInstantFold(c) && c.detail?.short !== true));
  // A session taken in from elsewhere stands as its line over the summary before it (compaction.js `compactionsInForce`).
  const taken = at.head?.detail?.takenIn === true && { ...at.head, to_turn: from.head?.to_turn ?? 0, text: from.head ? leadOf(from.head) : "", attached: from.head?.attached ?? null };
  return { ...from, ...(taken ? { head: taken } : isPointer(from.head) ? { head: at.head } : {}), refolds, short };
}

/** Whether a model or an agent wrote it: no instant fold, nor a pointer, which holds no words. @param {any} c */
const isWritten = (c) => !isInstantFold(c) && !isPointer(c);
/**
 * The summary a fold stands on: the newest head a model or an agent wrote, never an earlier fold, whose turns are folded
 * again from their own words, nor a pointer, which holds none.
 * @template {{ id?: any, to_turn?: any, text?: string | null, detail?: any, method?: string | null }} C
 * @param {readonly C[]} compactions @returns {C | null}
 */
export const writtenHead = (compactions) => compactionHead(compactions.filter(isWritten));

/** A message of a turn's work with Filament's own words in it as a summary's writer reads them (`workNote`), anyone else's whole. @param {any} m */
function withNotes(m) {
  if (m?.role !== "user" || !Array.isArray(m.content) || !m.content.some((/** @type {any} */ b) => b?.type === "text")) return m;
  return {
    ...m,
    content: m.content.flatMap((/** @type {any} */ b) => {
      if (b?.type !== "text") return [b];
      const said = String(b.text ?? "").trim(), note = said.startsWith("[Filament") ? workNote(said) : said && `Note: ${said}`;
      return note ? [{ type: "text", text: note }] : [];
    }),
  };
}

/** A turn as the fold says it: what was asked, what was said, and each tool call in a line. @param {any} t */
function turnWords(t) {
  const shared = sharedTurn(t);
  const { messages } = renderTurn(lazyOver(shared, { work: (shared.work || []).map(withNotes) }), "fold", { foldImages: true });
  const said = messages.map((m) => (m.role === "user" ? `User: ${textOfMessage(withoutAskLine(m))}` : `Assistant: ${textOfMessage(m).replace(FOLDED_LINE, "")}`));
  return [`## Turn ${t.n}`, ...said].join("\n");
}

/** A text cut to `room` tokens, its middle left out: how it opens, and more of how it ends. @param {string} text @param {number} room @param {string} [leftOut] */
function cutMiddle(text, room, leftOut = LEFT_OUT) {
  const left = Math.max(0, room - estimateTokens(leftOut) - 2), opens = Math.floor(left / 4);
  let head = text.slice(0, opens * 4);
  while (head && estimateTokens(head) > opens) head = head.slice(0, Math.floor(head.length * 0.9));
  // Whole lines on both sides where a line ends near the cut, so no call or sentence is read in half.
  const headEnd = head.lastIndexOf("\n");
  const tail = tailWithinTokens(text.slice(head.length), left - opens), tailStart = tail.indexOf("\n");
  return [headEnd > head.length / 2 ? head.slice(0, headEnd) : head, leftOut, tailStart >= 0 && tailStart < tail.length / 2 ? tail.slice(tailStart + 1) : tail].join("\n");
}

/**
 * How many of an agent's summaries in a row ran too long, the one being written last: counted on in its row
 * (`detail.long`) while its session goes on. Counted from one it was asked a size for (`asked`): an agent never told
 * of it is held to none.
 * @param {{ rows: readonly any[], upstream: string | null, session: string | null, summaries: readonly string[], asked?: boolean }} o
 *   `rows`: the chat's compactions in force, oldest first; `summaries`: those written since, oldest first
 */
export function longInARow({ rows, upstream, session, summaries, asked = false }) {
  const last = session ? rows.findLast((c) => c.method === "own" && c.detail?.upstream === upstream && c.detail?.session === session && !c.detail.pointer) : null;
  const before = Number(last?.detail?.long) || 0;
  if (!asked && !before) return 0;
  const fits = summaries.findLastIndex((s) => estimateTokens(s) <= LONG_SUMMARY_TOKENS);
  return fits >= 0 ? summaries.length - 1 - fits : before + summaries.length;
}

/**
 * Whether the agent's session gives way to a fresh one, its summaries too long however often it was asked (the owner's of
 * 01-02): each is read again in every request, so the chat costs more the longer it runs. A fresh session starts from the
 * fold, which keeps a part of that summary. @param {any} head  the copy's
 */
export const outgrown = (head) => head?.method === "own" && Number(head.detail?.long) >= LONG_SUMMARIES;

/** A summary within `SUMMARY_PART_TOKENS`: its short sections whole, its long ones cut in their middle to an even share of the room left. @param {string} text */
function summaryPart(text) {
  const starts = [0];
  for (const m of text.matchAll(/^(?:#+ |\*\*)?(\d+)\. [^\n:]{2,60}:/gm)) if (Number(m[1]) === starts.length && m.index && starts.length <= SUMMARY_SECTIONS) starts.push(m.index);
  const parts = starts.map((at, i) => text.slice(at, starts[i + 1]).trimEnd());
  const weights = parts.map((p) => estimateTokens(p));
  let room = SUMMARY_PART_TOKENS, left = parts.length;
  for (const i of weights.map((_, n) => n).sort((a, b) => weights[a] - weights[b])) {
    const share = Math.floor(room / left--);
    if (weights[i] > share) parts[i] = cutMiddle(parts[i], share, SUMMARY_CUT);
    room -= Math.min(weights[i], share);
  }
  return parts.join("\n\n");
}

/** An older turn in a line: how what was asked begins, and how the answer does. @param {any} t */
function turnLine(t) {
  const asked = clip(t.user ? textOfMessage(withoutAskLine(t.user)) : "", 200), said = clip(t.final ? textOfMessage(t.final) : "", 160);
  return `- Turn ${t.n}: ${asked || "(no words)"}${said ? ` → ${said}` : ""}`;
}

/**
 * @typedef {{ text: string, fromTurn: number, toTurn: number, turns: number, tokens: number, whole: boolean, kept: { from: number, to: number },
 *   lines: { from: number, to: number } | null, unlisted: { from: number, to: number } | null }} InstantFold
 *   `turns`: how many it folds, those since the summary it stands on; `tokens`: what it leaves of the chat's turns, that
 *   summary aside; `whole`: each of them is there in full, and that summary knew all of its own, so it may stand in for a
 *   summary of them; `kept`: the turns
 *   whose words it holds; `lines`: those it holds a line of; `unlisted`: the oldest, past the room the lines have
 */

/**
 * The fold of a chat's finished turns. Null where there is none since the summary the chat stands on.
 * @param {{ turns: readonly any[], compactions: readonly any[], budget: number, held?: number, ruled?: boolean }} o
 *   `turns`: the chat's finished turns, oldest first; `budget`: the most the newest turns' words may weigh; `held`: what
 *   the turns past the copy's head weigh now — turns from before that summary come back into at most half of what the
 *   fold frees, or as much as the fold before it held;
 *   `ruled`: the block after the fold hands every rule of the person's back, so that summary's lists of them go
 * @returns {InstantFold | null}
 */
export function instantFold({ turns, compactions, budget, held = Infinity, ruled = true }) {
  const base = writtenHead(compactions), first = windowFrom(turns, base);
  const since = turns.filter((t) => t.n >= first);
  const last = since.at(-1);
  if (!last) return null;
  /** @type {string[]} */
  const newest = [];
  let tokens = 0, whole = true, from = last.n + 1;
  /** Take the turns of `list` from its end while they fit `room`. @param {readonly any[]} list @param {number} room @param {boolean} [part] */
  const take = (list, room, part = false) => {
    for (const t of list.toReversed()) {
      const words = turnWords(t), left = room - tokens;
      let weight = estimateTokens(words);
      const fits = weight <= left;
      if (!fits && !(part && (left >= PART_TOKENS || !newest.length))) return false;
      const said = fits ? words : cutMiddle(words, left);
      if (!fits) weight = estimateTokens(said);
      newest.unshift(said);
      tokens += weight;
      from = t.n;
      if (!fits) return false;
    }
    return true;
  };
  whole = take(since, budget, true);
  if (whole && base) {
    const back = turns.filter((t) => t.n < first && t.n >= first - FOLD_BACK_TURNS && (t.user || t.final));
    const before = compactionHead(compactions), folded = isInstantFold(before) ? Math.max(0, estimateTokens(String(before?.text ?? "")) - estimateTokens(earlierWords(base))) : 0;
    take(back, Math.min(budget, Math.max(folded, tokens + Math.max(0, Math.floor((held + folded - tokens) / 2)))));
  }
  const tooLong = outgrown(base);
  const words = base && earlierWords(base);
  // Cut, it says the rules it alone holds after what is left of it.
  const lead = words && (tooLong ? [summaryPart(withoutRules(words)), ruled ? "" : rulesOnly(words)].filter(Boolean).join("\n\n") : ruled ? withoutRules(words) : words);
  /** @type {string[]} */
  const lines = [];
  const older = since.filter((t) => t.n < from);
  let room = FOLD_LINES_TOKENS, listed = from;
  for (const t of older.toReversed()) {
    const line = turnLine(t), weight = estimateTokens(line);
    if (weight > room) break;
    lines.unshift(line);
    room -= weight;
    listed = t.n;
  }
  const unlisted = rangeOf(older.filter((t) => t.n < listed));
  if (unlisted) lines.unshift(`- ${spanWords(unlisted.from, unlisted.to).replace(/^t/, "T")}: not listed here.`);
  const under = base && from < first ? ` ${spanWords(from, first - 1).replace(/^t/, "T")} ${from === first - 1 ? "is" : "are"} in the summary above too.` : "";
  const parts = [
    ...(lead ? [lead] : []),
    ...(lines.length ? [`[The older turns, a line each: how the message began, and how its answer did]\n${lines.join("\n")}`] : []),
    `[The newest turns, as they were said, each tool call in a line without its result.${under}]\n${newest.join("\n\n")}`,
  ];
  return {
    text: parts.join("\n\n"),
    fromTurn: base ? Number(base.from_turn) || 1 : first,
    toTurn: last.n,
    turns: since.length,
    tokens: tokens + FOLD_LINES_TOKENS - room,
    whole: whole && !isShortHead(base) && !tooLong,
    kept: { from, to: last.n },
    lines: rangeOf(older.filter((t) => t.n >= listed)),
    unlisted,
  };
}
/** The first and the last of these turns; null for none. @param {readonly { n: number }[]} list */
const rangeOf = (list) => (list.length ? { from: list[0].n, to: list[list.length - 1].n } : null);

/**
 * The head a coding agent's fresh session starts from where it carries the chat Folded (a switch into the agent, a move
 * to another machine): the instant fold of the copy, one size whatever the chat holds. The copy itself stays as it is.
 * After it, the block a compaction made now would hand back (`block`, by the fold's newest turn and the summary it
 * stands on); without one, where a hand-over beside the message says what stands, the block of the copy's head. Null
 * where an instant fold is off (`budget` 0) or nothing is left to fold.
 * @param {readonly any[]} turns @param {readonly any[]} compactions @param {number} budget
 * @param {((toTurn: number, base: any) => string | null) | null} [block]
 * @returns {{ fold: InstantFold, row: ReturnType<typeof pendingRow> } | null}
 */
export function foldedStart(turns, compactions, budget, block = null) {
  const { head, inWindow } = copyWindow(turns, compactions);
  if (!(budget > 0) || !inWindow.length) return null;
  const base = writtenHead(compactions);
  // The head of a session taken in from elsewhere carries the block of the summary before it, which says none of that
  // summary's own rules.
  const fold = instantFold({ turns, compactions, budget, ruled: !!block || (!!head?.attached && head !== base && !head.detail?.takenIn) });
  return fold && { fold, row: pendingRow({ fromTurn: fold.fromTurn, pointed: null }, fold.toTurn, fold.text, block ? block(fold.toTurn, base) : head?.attached ?? base?.attached) };
}
