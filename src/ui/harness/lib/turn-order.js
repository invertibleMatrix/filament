// @ts-check
// The order a turn's parts stand in (HarnessV5_Mobile, `sharechat`): which of its run's rounds draw, the box their
// calls share, where that box, its pictures, its compactions, its answered cards and its threads' cards go among the
// words, and what stands under the work. The conversation (conversation/timeline.js) and the phone's app lay a turn
// out by these: each hands in what it draws, and neither decides a place. Pure.
import { cardAnchors, cardsApart, foldParts, foldSplit, heardRounds, isReceipt, keepsRecord, ownCompacted, recordsOnly, wokeReplies } from "./labels/folds.js";
import { cardBoxes, mergedCell, roundDrew } from "./labels/envelopes.js";
import { fileChangePaths, roundNotes, segmentsShown } from "./labels.js";
import { cardsInWork } from "./thread-letters.js";
import { workEnds } from "./work-window.js";

/**
 * A part of a turn, in the order it stands: its kind, the round it came in where it came in one, and what was drawn of it.
 * @typedef {{ kind: string, round?: number, block?: { type?: string, text?: string }, parted?: boolean, [k: string]: any }} Segment
 */
/** A turn's run as `alignEvents` (labels.js) reads it. @typedef {{ byRound: Map<number, any>, endedAt?: number | null, [k: string]: any }} Aligned */

/** What is placed among a turn's words each time its work is, and so taken out first. */
const PLACED = new Set(["cards", "files", "apart", "visual", "artifact", "compacted", "hold", "thread"]);
/** What stands right after a round's box: a later box of the same place goes past it. */
const AFTER_BOX = new Set(["cards", "visual", "artifact", "compacted"]);
/** What a card of the turn placed by its round goes past, after that round's box. */
const PAST_BOX = new Set(["visual", "artifact", "compacted", "hold", "thread"]);

/** A turn's segments without what is placed among them. @param {readonly Segment[] | null | undefined} segments @returns {Segment[]} */
export const unplaced = (segments) => (segments || []).filter((s) => !PLACED.has(s.kind));

/**
 * The round a card was asked in: the newest of the run's rounds with a call begun by the card's `at` — the call that
 * asked, or the one running when a graph's task waited on it. Null where no call carries a time.
 * @param {ReadonlyMap<number, { tools?: Map<string, { at?: number }> }>} byRound  the aligned run's rounds @param {number} at
 * @returns {number | null}
 */
export function heldRound(byRound, at) {
  /** @type {number | null} */
  let found = null;
  for (const [r, c] of byRound) {
    if (found != null && r <= found) continue;
    for (const t of c.tools?.values() || []) if (Number(t.at) > 0 && Number(t.at) <= at) { found = r; break; }
  }
  return found;
}

/**
 * The rounds the answered cards for sub-agents that change files a turn's agent asked were asked in (`heldRound`), by
 * card: each ends its box (cardBoxes), so its line stands right after the round that ran when it asked. One whose
 * run's calls carry no time has none, and stays after the turn.
 * @param {any} turn @param {Aligned} al @param {(b: any) => boolean} answered @returns {Map<string, number | null>}
 */
export function heldRounds(turn, al, answered) {
  /** @type {Map<string, number | null>} */
  const at = new Map();
  for (const b of turn.boundariesAfter || []) if (b?.type === "held" && answered(b)) at.set(String(b.id), heldRound(al.byRound, Number(b.at) || 0));
  return at;
}

/** When a turn's run ended, by its log's clock, else the turn's own end; 0 while it runs. @param {any} turn @param {Aligned} al */
export function runEndOf(turn, al) {
  return Number(al.endedAt) || (turn.status === "streaming" || turn.status === "paused" || turn.status === "open" ? 0 : Number(turn.endedAt) || 0);
}

/**
 * The cards of the chat's threads a turn holds that stand in its work (lib/thread-letters.js `cardsInWork`), each at
 * the round its moment falls in: the newest whose calls began by then (`heldRound`), before the first call where none
 * had. None past the end of the turn's run, by its log's clock, else the turn's own end: such a card came once the
 * turn was over, and stands after it. None where its run's log holds nothing to place them by.
 * @param {any} turn @param {Aligned} al @returns {import("./thread-letters.js").CardInWork[]}
 */
export function threadCardsOf(turn, al) {
  const rows = (turn.boundariesAfter || []).filter((/** @type {any} */ b) => b?.type === "letter" || b?.type === "threads");
  if (!rows.length || !al.byRound.size) return [];
  const end = runEndOf(turn, al);
  return cardsInWork(rows, (at) => (end && at > end ? null : (heldRound(al.byRound, at) ?? -1)));
}

/** One of Filament's own lines on a turn (labels.js `isReceipt`), by what it is about. @param {any} b */
export const receiptKey = (b) => `${b.event}:${b.agentId}`;

/**
 * The turn's rounds with Filament's own lines that came while it ran (labels.js `isReceipt`) among the marks of the
 * round each came in (`heldRound`; the first with a call where it came before any), and which those are. One past the
 * end of the turn's run, or of a run whose calls carry no time, stays after the turn.
 * @param {any} turn @param {Aligned} al @returns {{ byRound: Map<number, any>, here: Set<string> }}
 */
export function receiptsIn(turn, al) {
  const here = /** @type {Set<string>} */ (new Set());
  const rows = (turn.boundariesAfter || []).filter((/** @type {any} */ b) => b?.type === "subagent" && isReceipt(b));
  const timed = rows.length ? [...al.byRound].filter(([, c]) => [...(c.tools?.values() || [])].some((/** @type {any} */ t) => Number(t.at) > 0)).map(([r]) => r) : [];
  if (!timed.length) return { byRound: al.byRound, here };
  const first = Math.min(...timed);
  const end = runEndOf(turn, al);
  const byRound = new Map(al.byRound);
  for (const b of rows) {
    const at = Number(b.at) || 0;
    if (!at || (end && at > end)) continue;
    const r = heldRound(al.byRound, at) ?? first;
    const cell = byRound.get(r);
    byRound.set(r, { ...cell, marks: [...(cell.marks || []), b] });
    here.add(receiptKey(b));
  }
  return { byRound, here };
}

/** The rounds that draw a box, in order: with a call, a snapshot, a note (`roundNotes`) or a picture. @param {Map<number, any>} byRound @param {boolean} live */
export const roundsToDraw = (byRound, live) =>
  [...byRound].sort((x, y) => x[0] - y[0]).filter(([, c]) => c.order.length || c.snapshots.length || roundNotes(c, live) || roundDrew(c)).map(([r]) => r);

/**
 * Those rounds by the box each shares (labels.js `cardBoxes`): a round one of the turn's cards goes after ends its box,
 * and so does each of a long turn's stretches (lib/work-window.js).
 * @param {readonly Segment[]} segments @param {Map<number, any>} byRound @param {number[]} drawn  `roundsToDraw` @param {boolean} live
 * @param {{ held?: Map<string, number | null>, threads?: readonly { round: number }[] }} [cards]  `heldRounds`, `threadCardsOf`
 */
export function boxesOf(segments, byRound, drawn, live, { held = new Map(), threads = [] } = {}) {
  const ends = [...[...held.values()].filter((r) => r != null), ...threads.map((c) => c.round).filter((r) => r >= 0), ...workEnds(drawn)];
  return cardBoxes([...segments], byRound, drawn, live, ends);
}

/**
 * What a box draws: its rounds as one (labels.js `mergedCell`), and a coding agent's own compactions in them, which
 * stand after the box, a line each, and are no note in it. `away`: the box's rows are let go, and its last round's
 * notes alone are read. @param {number[]} rounds @param {Map<number, any>} byRound @param {boolean} [away]
 * @returns {{ cell: any, own: any[] }}
 */
export function boxCell(rounds, byRound, away = false) {
  const merged = away ? byRound.get(rounds[rounds.length - 1]) : mergedCell(rounds.map((r) => byRound.get(r)));
  const own = (merged.compactions || []).filter(ownCompacted);
  return { cell: own.length ? { ...merged, compactions: merged.compactions.filter((/** @type {any} */ k) => !ownCompacted(k)) } : merged, own };
}

/**
 * A box among a turn's segments: its rounds and how many calls they made (`byRound`, the run's), and whether they only
 * kept the turn's own record (`recordsOnly`, of the rounds as drawn): the words before it are still the answer's
 * (foldSplit), never folded as work. @param {number[]} rounds @param {Map<number, any>} byRound @param {Map<number, any>} [asDrawn]
 */
export const boxSegment = (rounds, byRound, asDrawn = byRound) => ({
  kind: "cards", round: rounds[0], last: rounds.at(-1), rounds: rounds.length,
  calls: rounds.reduce((n, r) => n + (byRound.get(r)?.tools?.size || 0), 0),
  ...(rounds.every((r) => recordsOnly(asDrawn.get(r))) ? { records: true } : {}),
});

/** An agent's own compaction among a turn's segments: when it ran, for the folds' times (`partSpans`). @param {any} k @param {number} round */
export const compactedSegment = (k, round) => ({ kind: "compacted", round, at: Number(k.ts) || 0, began: Number(k.began) || 0, ms: Number(k.ms) || 0 });

/**
 * Each box put among the turn's words, after its first round's own blocks and before the next round's first
 * (labels.js `cardAnchors`): the order the wire spoke them in, past what stands there already. What `draw` makes of a
 * box's rounds goes in as it is — the box, then its pictures, then its compactions —; null: they drew nothing here (the
 * calls whose cards stand apart), so there is no empty box for the fold to count. The words on either side of such a
 * round are not one answer (labels.js `answerBefore`), nor on either side of a round whose agent ended its turn and was
 * woken after it (its reply stands apart, wokeReplies): what stands right after each is `parted`.
 * @param {Segment[]} segments  the turn's, changed in place @param {Map<number, any>} byRound
 * @param {number[][]} boxes  `boxesOf` @param {(rounds: number[]) => Segment[] | null} draw
 */
export function placeBoxes(segments, byRound, boxes, draw) {
  // Read once for every box: what each splices in below is no block, so where a round lands is read off the segments
  // as they stand at its box.
  const anchorAt = cardAnchors(segments, byRound);
  /** @type {number[]} */
  const apart = [];
  for (const rounds of boxes) {
    const made = draw(rounds);
    if (!made) {
      apart.push(...rounds);
      continue;
    }
    let at = anchorAt(rounds[0], segments);
    while (AFTER_BOX.has(segments[at]?.kind)) at++;
    segments.splice(at, 0, ...made);
  }
  const anchorNow = cardAnchors(segments, byRound);
  for (const s of segments) if (s.parted) delete s.parted;
  for (const r of [...apart, ...[...byRound].filter(([, c]) => c?.woke).map(([r]) => r)]) {
    const s = segments[anchorNow(r, segments)];
    if (s) s.parted = true;
  }
}

/**
 * Where a card placed by its round goes: right after that round's box, past what stands after the box — its pictures,
 * its lines, and the cards placed there before it. Where no box stands so early, -1, and an answered card stays after
 * the turn; with `heads`, the head of the turn's work, where a card of its threads goes.
 * @param {readonly Segment[]} segments @param {number} round @param {boolean} [heads]
 */
export function afterRound(segments, round, heads = false) {
  const box = segments.findLastIndex((s) => s.kind === "cards" && Number(s.round) <= round);
  if (box < 0 && !heads) return -1;
  let at = box + 1;
  while (PAST_BOX.has(segments[at]?.kind)) at++;
  return at;
}

/**
 * The files a settled turn changed, for its one card (every round's: a card for each round repeated under every edit);
 * empty where only a snapshot says it changed any. Null while it runs, and for a turn that changed none.
 * @param {any} turn @param {Aligned} al @param {boolean} live
 */
export function turnFiles(turn, al, live) {
  if (live) return null;
  const files = fileChangePaths([...al.byRound.values()].flatMap((c) => [...(c.tools?.values() || [])]));
  return files.length || (turn.runId && [...al.byRound.values()].some((c) => c.snapshots?.length)) ? files : null;
}

/**
 * A turn's segments where no run of its own draws them (D8): each box of its archived calls after the words that led to
 * it, in the order the work happened (`takeWork`'s parts); after it the visuals its calls drew, then the pages they
 * published. A visual whose call is not read yet stands before the answer's words. Null where there is nothing to add.
 * @param {readonly Segment[]} segments @param {readonly any[]} parts  `{ block }` or `{ tools }`
 * @param {{ drew?: readonly any[], published?: readonly any[], box: (part: any, i: number) => Segment, visual: (x: any) => Segment, page: (x: any) => Segment }} o
 * @returns {Segment[] | null}
 */
export function archivedSegments(segments, parts, { drew = [], published = [], box, visual, page }) {
  /** @type {Set<string>} */
  const placed = new Set();
  /** @type {Map<any, Segment[]>} the boxes that follow each block; under null, the ones ahead of every block */
  const after = new Map();
  let said = null;
  for (const [i, p] of parts.entries()) {
    if (p.block) {
      said = p.block;
      continue;
    }
    // Record-keeping alone ends no answer (labels.js `answerBefore`), as where the turn's own run draws it (`recordsOnly`).
    const own = { ...box(p, i), records: p.tools.every(keepsRecord) };
    const calls = new Set(p.tools.map((/** @type {any} */ t) => String(t.id)));
    const pics = drew.filter((x) => !placed.has(x.id) && calls.has(x.id));
    for (const x of pics) placed.add(x.id);
    after.set(said, [...(after.get(said) || []), own, ...pics.map(visual), ...published.filter((x) => calls.has(x.call)).map(page)]);
  }
  const loose = drew.filter((x) => !placed.has(x.id));
  if (!after.size && !loose.length) return null;
  const rest = segments.filter((s) => s.kind !== "cards" && s.kind !== "visual" && s.kind !== "artifact");
  const segs = [...(after.get(null) || []), ...rest.flatMap((s) => [s, ...((s.kind === "block" && after.get(s.block)) || [])])];
  const answer = segs.findLastIndex((s) => s.kind === "block" && s.block?.type === "text");
  segs.splice(answer < 0 ? segs.length : answer, 0, ...loose.map(visual));
  return segs;
}

/**
 * A turn's segments as they are laid out: the cards that stand apart, the answer and the words that lead to it, what
 * comes after, and the work, with the parts it folds in (labels.js `foldParts`). The closing note's copy is left out
 * while the page says it (LD-D7: the question's card, the fold's "Stopped"); the reply's own last words are then its
 * answer. Its segment stays, so an answered question draws the copy again. Settled, the work folds on either side of
 * each line where its coding agent compacted its own context (the owner's words of 10-18), of each reply it ended its
 * turn on before Filament woke it, and of each message the person sent that it read while it worked (the owner's of
 * 11-05); while the turn runs, every line stands in the work in the order it happened. `folds`: false for a turn drawn
 * whole, with no fold of its work.
 * @param {any} turn @param {{ live: boolean, folds?: boolean }} o
 */
export function laidOut(turn, { live, folds = true }) {
  const { apart, rest } = cardsApart(segmentsShown(turn));
  const { fold, ...stands } = foldSplit(rest, { live, note: turn.note });
  const byRound = !live && folds ? turn.aligned?.byRound : null;
  const replies = byRound ? wokeReplies(turn.segments, byRound) : null;
  const parts = live || !folds ? { before: [], head: fold, after: [] } : foldParts(fold, replies, byRound ? heardRounds(byRound) : null);
  return { ...stands, apart, parts, replies };
}

/**
 * What stands under a turn's folded work, by name, top to bottom. The memory note comes first (§7: the recall rows,
 * above the reply). The messages the person sent it (`steers`) stand over the answer once it has settled, and under its
 * newest work while it runs; `after` is the work past the last words.
 * @param {boolean} live
 */
export const underWork = (live) => /** @type {const} */ ([
  "memory", ...(live ? [] : ["steers"]), "lead", "pictures", "apart", "earlier", "answer", "after", "notices", "orders",
  ...(live ? ["steers", "lost"] : []), "waits", "tree", "shim", "unused", "offer", "closing", "foot",
]);
