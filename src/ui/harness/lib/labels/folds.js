// @ts-check
// A turn's work folded: which parts stand open, what a fold's line counts, where a round's cards and pictures go.
import { formatWorkedFor } from "../labels.js";

/**
 * A reply's words — what Copy takes and the rail previews: its text blocks joined.
 * @param {any[] | null | undefined} blocks @param {string} [sep]
 */
export const replyTextOf = (blocks, sep = "\n") =>
  (blocks || [])
    .filter((b) => b?.type === "text")
    .map((b) => String(b.text ?? ""))
    .filter(Boolean)
    .join(sep);

/**
 * Where a turn's segments go. While the turn runs, everything stands in the order it happened, the way a native client
 * streams: the fold holds what came before the last reply text, the text follows the fold, and whatever came after the
 * text (the next round's thinking, its cards) follows the text — the newest work is always the bottom of the turn. Once
 * the turn has settled, the fold takes ALL the work, whatever followed the last text included (a stopped turn's
 * unfinished rounds, an archived reply's cards past its merged text), and only the answer and its post-answer rows (the
 * website cards) stay under it. A normal turn ends on its answer, so nothing moves when it settles. Words alone are no
 * work: a fold that would hold only texts holds none, and they stand above the last text (`lead`) — the words a turn
 * said before its question, a reply before Filament's note. Filament's note right under the reply's last words (`note`,
 * LD-D7: a question answered, a stop that quotes the developer) closes that reply: the words stand, whatever work the
 * fold holds, and the note stands under them. Settled, the note — the reply's last text, words before it or none — is
 * the turn's last word (`closing`): the page draws it under all the turn did, so an answered question sits right over
 * its answer (HarnessV3-Views V6-14). A visual the agent drew, or a page it published, stands in the work where it was
 * made, live or settled: as the agent goes on, the work and words after it follow it, and it never comes down to the
 * newest words (the owner's of 12-08: the card "snaps back at the bottom" each time the words over it folded). The page
 * takes it out of a fold that is closed (`picturesApart`), so no fold hides it (HarnessV4_Visuals_Plan VC-41, VC-42);
 * words and pictures alone are no work, and stand above the last text in the order made. One drawn after the last text
 * stays where it is, after it.
 * The answer is more than its last text where the fold holds work (`earlier`, answerBefore): the words right before it
 * with only thinking or the turn's own record-keeping between them (a plan ticked, the graph closed, a memory noted:
 * a box of `records`) stand with it, so a report an agent wrote before it ticked its plan and said its last line never
 * folds away as work (the owner's of 12-04).
 * @param {{ kind: string, block?: { type?: string, text?: string } }[]} segments
 * @param {{ live?: boolean, note?: { text?: string } | null }} [opts]
 * @returns {{ lastText: { kind: string, el?: any } | null, earlier: any[], lead: any[], fold: any[], after: any[], closing: { kind: string, el?: any } | null }}
 */
export function foldSplit(segments, { live = false, note = null } = {}) {
  const all = segments || [];
  const end = all.findLastIndex(isTextSegment);
  const own = end >= 0 && !!note?.text && all[end].block?.text === note.text ? all[end] : null;
  const words = !!own && end > 0 && isTextSegment(all[end - 1]);
  // Live, the note stands where it was said: under the words it closes, or as the answer. Settled, it closes the turn.
  const closing = live ? (words ? own : null) : own;
  const segs = closing ? all.filter((s) => s !== closing) : all;
  const at = closing ? (words ? end - 1 : -1) : end;
  const lastText = at >= 0 ? segs[at] : null;
  /** Words alone stand above the answer; else the answer's own words before its last text stand out of the fold. @param {any[]} fold @param {any[]} after */
  const stand = (fold, after) => {
    const split = wordsStand(lastText, fold, after);
    const earlier = split.fold.length ? answerBefore(segs, at) : [];
    return { ...split, earlier, fold: earlier.length ? split.fold.filter((s) => !earlier.includes(s)) : split.fold };
  };
  if (live) return { ...stand(at >= 0 ? segs.slice(0, at) : segs, [...(closing ? [closing] : []), ...(at >= 0 ? segs.slice(at + 1) : [])]), closing: null };
  const rest = segs.filter((s) => s !== lastText);
  const later = new Set(at >= 0 ? segs.slice(at + 1) : []);
  // The website cards and the turn's files-changed summary (BUG-16) stay under the answer, never folded with the work;
  // so does a visual drawn after the answer's words.
  const outside = (/** @type {{ kind: string }} */ s) => s.kind === "web" || s.kind === "files" || (isPicture(s) && later.has(s));
  return { ...stand(rest.filter((s) => !outside(s)), rest.filter(outside)), closing };
}

/**
 * A fold's segments as it stands (foldSplit, foldParts): open, all of them in the order they happened, each picture among
 * the work around it; closed, its work alone, and its pictures out of it (`out`), in the order made, for the page to
 * stand in view under the work: a visual the agent drew, or a page it published, never folds away (VC-41). Pure.
 * @template {{ kind: string }} S
 * @param {readonly S[]} segs @param {boolean} open
 * @returns {{ inside: S[], out: S[] }}
 */
export function picturesApart(segs, open) {
  return open ? { inside: [...segs], out: [] } : { inside: segs.filter((s) => !isPicture(s)), out: segs.filter(isPicture) };
}

/**
 * The answer's words before its last text (`segs[at]`), in order: each text reached walking back from it across only
 * thinking and boxes of calls that kept the turn's own record (a `cards` segment's `records`, recordsOnly). Anything
 * else ends them: a box of work, a picture, a compaction's line, a segment `parted` from the words before it (placeCards:
 * a round between them that asked an agent, or after which the agent was woken). None before no last text.
 * @param {readonly any[]} segs @param {number} at
 * @returns {any[]}
 */
function answerBefore(segs, at) {
  /** @type {any[]} */
  const out = [];
  for (let i = at - 1; i >= 0; i--) {
    if (segs[i + 1]?.parted) break;
    const s = segs[i];
    if (isTextSegment(s)) out.unshift(s);
    else if (!(s.kind === "cards" && s.records === true) && !(s.kind === "block" && s.block?.type === "thinking")) break;
  }
  return out;
}

/**
 * The task graph's calls that only keep its record, by their cards' titles (core/tool-vocab.js `TASK_TITLES`, pinned by
 * test/answer-stands.test.js): never a start, which sets work going, a note, which reaches a task's agent, or a merge,
 * which brings a task's changes in.
 */
const RECORD_TASK_TITLES = new Set(["Add a task", "Add tasks", "Pause a task", "Mark a task done", "Change a task", "Change tasks", "Drop a task", "Drop tasks", "Close the task graph", "Read the task graph", "Keep it with the graph", "Read what the graph keeps", "Find in the task graph"]);

/**
 * A call that keeps the turn's own record and does none of the work an answer reports on: its plan ticked (a checklist,
 * a coding agent's todo list), its task graph's record moved (`RECORD_TASK_TITLES`), a memory noted. Filament asks its
 * agents to tick and close once their work is done, so these follow a report often. A memory call is known by its name
 * or its card's title, which is the memory tool's bare name (core/tool-vocab.js `memoryCard`), so one a coding agent
 * made by its MCP name, or through Filament's mcp tool, is known too.
 * @param {any} t  a stub: its card and its name
 */
export function keepsRecord(t) {
  const kind = t?.card?.kind;
  if (kind === "todo") return true;
  if (kind === "tasks") return RECORD_TASK_TITLES.has(String(t.card.title || ""));
  return [t?.name, kind === "other" ? t?.card?.title : ""].some((n) => /^filament_memory_(remember|correct|confirm|close|forget)$/.test(String(n || "").replace(/^mcp__filament__/, "")));
}

/**
 * Whether a sub-agent mark is Filament's own word on work it did beside the turn: a task's check ended, a worker started.
 * It is none of the agent's work: it stands at the round it came in, and moves no words around it.
 * @param {{ event?: string } | null | undefined} m
 */
export const isReceipt = (m) => m?.event === "check" || m?.event === "worker";

/**
 * Whether a round only kept the turn's own record: it made calls, each `keepsRecord`, and drew nothing else — no
 * snapshot (it wrote nothing), no hook of the person's, no sub-agent's mark (`isReceipt` aside) or report, no envelope, no file it was told
 * of, no compaction, no message of the person's read. Its box is a `records` box (foldSplit). A switch of the chat's
 * model the turn took after it is the person's, none of the agent's work (the owner's of 12-05): its line folds with
 * the box, and the words before it stay the answer's, a round that made no call and drew that line alone too.
 * @param {any} c  a round's cell (alignEvents)
 */
export function recordsOnly(c) {
  if (!c || c.vetoed || !(c.order?.length || c.switches?.length)) return false;
  if ([c.snapshots, c.hooks, c.reports, c.marks?.filter((/** @type {any} */ m) => !isReceipt(m)), c.detaches, c.looks, c.envelopes, c.opens, c.envelopeNotes, c.told, c.compactions, c.rewrites].some((x) => x?.length)) return false;
  if ((c.steers || []).some((/** @type {any} */ s) => s.read)) return false;
  return (c.order || []).every((/** @type {string} */ id) => {
    const t = c.tools?.get(id);
    return !!t && keepsRecord(t);
  });
}

/**
 * A coding agent's own compaction that ended in the middle of a turn (a run's `compaction` event, `own`), not one that
 * failed: it stands where it happened, as a line of its own (the owner's words of 10-18: "it should sit where it
 * happened"). @param {any} k
 */
export const ownCompacted = (k) => !!k?.own && !k.result;

/**
 * A settled turn's fold, split where its coding agent compacted its own context (`compacted` segments, the owner's words
 * of 10-18) and where the agent's turn ended on a reply before Filament woke it within the turn (`replies`, wokeReplies:
 * a report written before a wait stood folded away with the work, the owner's of 11-05): the turn's fold holds the work
 * before the first line (`head`), and each line stands after it with the work that followed in a fold of its own
 * (`after`), so no line folds away with the work around it. A reply's line takes its round's box beside it (`with`) —
 * the message or the reports that woke the agent — and its round (`round`). A line before any work stands above the
 * turn's fold (`before`), a reply's box with it; one after the last work has no fold under it. The work folds apart
 * too after each box whose round read a message the person sent while it worked (`heard`): that part has no line of
 * its own (`line` null) — the page stands the message there, where the agent had it — and says its round and when
 * (`heard`). A turn of 1,125 rounds drew two messages read at rounds 50 and 100 right over its answer, after the work
 * of three hours and a report that came long after them (the owner's of 11-05). A picture a box's round made (its
 * `round`, right after the box, placeCards) stands with that box wherever the box goes — in the work before a message
 * it read, beside a reply, above the fold —, never alone in a fold of its own. Pure.
 * @template {{ kind: string }} S
 * @param {readonly S[] | null | undefined} segments  the fold's, in order (foldSplit)
 * @param {Map<S, number> | null} [replies]  each reply's text segment, with its round (wokeReplies)
 * @param {Map<number, number> | null} [heard]  each round that read a message, with when (heardRounds)
 * @returns {{ before: S[], head: S[], after: { line: S | null, round?: number, heard?: number, with?: S[], segs: S[] }[] }}
 */
export function foldParts(segments, replies = null, heard = null) {
  /** @type {S[]} */
  const before = [];
  /** @type {S[]} */
  const head = [];
  /** @type {{ line: S | null, round?: number, heard?: number, with?: S[], segs: S[] }[]} */
  const after = [];
  /** A reply just placed, whose round's own box joins it where it comes next. @type {{ round: number, into: S[] } | null} */
  let open = null;
  /** The box placed last, where it went and the round that ends it: the pictures that round made join it. @type {{ into: S[], round: number } | null} */
  let placed = null;
  /** The split after a box whose round read a message, made once the pictures that round made stand with it. @type {{ line: null, round: number, heard: number, segs: S[] } | null} */
  let read = null;
  for (const s of segments || []) {
    const box = /** @type {any} */ (s);
    if (placed && isPicture(s) && Number(box.round) === placed.round) {
      placed.into.push(s);
      continue;
    }
    placed = null;
    if (read) {
      after.push(read);
      read = null;
    }
    if (open && s.kind === "cards" && box.round === open.round && (box.last ?? box.round) === open.round) {
      open.into.push(s);
      placed = { into: open.into, round: open.round };
      open = null;
      continue;
    }
    open = null;
    const r = replies?.get(s);
    if (s.kind !== "compacted" && r == null) {
      const into = after.at(-1)?.segs || head;
      into.push(s);
      if (s.kind === "cards") {
        // A round that read a message ends its box (cardBoxes): the box's last.
        const round = Number(box.last ?? box.round);
        placed = { into, round };
        const at = heard?.get(round);
        if (at != null) read = { line: null, round, heard: at, segs: [] };
      }
    } else if (!head.length && !after.length) {
      before.push(s);
      if (r != null) open = { round: r, into: before };
    } else if (r == null) after.push({ line: s, segs: [] });
    else {
      /** @type {S[]} */
      const beside = [];
      after.push({ line: s, round: r, with: beside, segs: [] });
      open = { round: r, into: beside };
    }
  }
  if (read) after.push(read);
  return { before, head, after };
}

/**
 * The replies a settled turn's agent ended its turn on before Filament woke it within the turn — a `woke` round that
 * said words (alignEvents): each one's text segment, the last block before its round's cards (roundCardAnchor), with
 * its round; none whose words are not read yet. foldParts stands each outside the work. Pure.
 * @template {{ kind: string, block?: { type?: string } }} S
 * @param {readonly S[] | null | undefined} segments  the turn's, in order
 * @param {Map<number, any> | null | undefined} byRound
 * @returns {Map<S, number>}
 */
export function wokeReplies(segments, byRound) {
  const segs = segments || [];
  /** @type {Map<S, number>} */
  const out = new Map();
  /** @type {((round: number) => number) | null} */
  let anchorAt = null;
  const unread = unreadRounds(segs, byRound || new Map());
  for (const [r, c] of byRound || []) {
    if (!c?.woke || !c.said || unread.has(r)) continue;
    anchorAt ||= cardAnchors([...segs], byRound || new Map());
    const last = segs.slice(0, anchorAt(r)).findLast((s) => s.kind === "block");
    if (last && isTextSegment(last)) out.set(last, r);
  }
  return out;
}

/** Whether a bubble is the stop its turn took: once the turn is over its fold's header says so ("Stopped after 5s"). @param {{ kind?: string, read?: boolean }} s */
export const tookStop = (s) => s.kind === "stop" && !!s.read;

/**
 * The rounds of a settled turn that read a message the person sent into its work — typed, or their answer Filament
 * relayed; never Filament's own note, a lead's or an agent's, which stand in the work alone — each with when the agent
 * had it (0 where the run never said): foldParts folds the work apart after each. Pure.
 * @param {Map<number, any> | null | undefined} byRound  alignEvents'
 * @returns {Map<number, number>}
 */
export function heardRounds(byRound) {
  /** @type {Map<number, number>} */
  const out = new Map();
  for (const [r, c] of byRound || [])
    for (const s of c?.steers || []) if (s.read && !tookStop(s) && (!s.from || s.from === "developer")) out.set(r, Math.max(out.get(r) || 0, Number(s.readAt) || 0));
  return out;
}

/**
 * How long each fold of a settled turn's split work worked (foldParts), in ms, null where not known: the turn's own
 * fold from the turn's start (or the reply above it, `from`) to its first line, each later one from its line to the
 * next, the last to the turn's end. A reply's line stands from when the reply ended to when Filament woke the agent
 * (its round's `woke`), a compaction's from its start (`began`, else its `ms` before its end) to its end (`at`), a
 * message the agent had at once (`heard`). Pure.
 * @param {{ startedAt?: number, endedAt?: number }} turn
 * @param {{ line: any, round?: number, heard?: number }[]} after  foldParts' `after`
 * @param {Map<number, any> | null | undefined} byRound
 * @param {number | null} [from]  the round of a reply that stands above the turn's fold
 * @returns {(number | null)[]}  the turn's fold's, then each line's fold's
 */
export function partSpans(turn, after, byRound, from = null) {
  /** @param {{ line: any, round?: number, heard?: number }} p @returns {{ from: number, to: number } | null} */
  const stood = (p) => {
    if (p.heard != null) return p.heard > 0 ? { from: p.heard, to: p.heard } : null;
    const w = p.round != null ? byRound?.get(p.round)?.woke : null;
    if (w) return w.ended > 0 && w.at > 0 ? { from: w.ended, to: w.at } : null;
    const at = Number(p.line?.at);
    return p.round == null && at > 0 ? { from: Number(p.line.began) > 0 ? Number(p.line.began) : at - (Number(p.line.ms) || 0), to: at } : null;
  };
  const lines = after.map(stood);
  const start = from != null ? stood({ line: null, round: from })?.to ?? null : Number(turn.startedAt) || null;
  return [start, ...lines.map((l) => l?.to ?? null)].map((s, i) => {
    const end = i < lines.length ? lines[i]?.from ?? null : Number(turn.endedAt) || null;
    return s != null && end != null && end > s ? end - s : null;
  });
}

/**
 * A fold of a settled turn's split work in its header's words: "Worked for 3m 10s", or "Stopped after …" where the stop
 * ended it; its time left out where not known, or too short to say. @param {number | null} ms @param {boolean} [stopped]
 */
export function partWords(ms, stopped = false) {
  const span = ms != null && ms > 500 ? formatWorkedFor(ms) : "";
  return stopped ? (span ? `Stopped after ${span}` : "Stopped") : span ? `Worked for ${span}` : "Worked";
}

/** A visual the agent drew, or a page it published, among a turn's segments. @param {{ kind: string }} s */
export const isPicture = (s) => s.kind === "visual" || s.kind === "artifact";

/**
 * A settled turn's cards that stand apart (`apart` segments, tools/render.js `apartCall`) and the rest. They never fold
 * with the work: they stand between it and the answer. `foldSplit` lays out the rest.
 * @template {{ kind: string }} S
 * @param {readonly S[] | null | undefined} segments
 * @returns {{ apart: S[], rest: S[] }}
 */
export function cardsApart(segments) {
  const all = segments || [];
  return { apart: all.filter((s) => s.kind === "apart"), rest: all.filter((s) => s.kind !== "apart") };
}

/** A reply's text among a turn's segments. @param {{ kind: string, block?: { type?: string } }} s */
function isTextSegment(s) {
  return s.kind === "block" && s.block?.type === "text";
}

/**
 * The split as it stands: a fold of words alone, or words and pictures, becomes the lead, standing above the last text.
 * @param {any} lastText @param {any[]} fold @param {any[]} after
 */
function wordsStand(lastText, fold, after) {
  const words = fold.every((s) => isTextSegment(s) || isPicture(s));
  return { lastText, lead: words ? fold : [], fold: words ? [] : fold, after };
}

/**
 * The steers the box under a turn shows (BUG-13): while the turn runs, only the messages still waiting for the loop —
 * one it has read is drawn in the flow, at the round that carried it; once the turn has settled, every message but
 * the stop it took (`tookStop`), kept in view between the folded work and the reply.
 * @template {{ id?: string, kind?: string, read?: boolean }} S
 * @param {readonly S[]} steers @param {boolean} live
 * @param {{ ids: string[], status: string }} [move]  a receiving turn reports separately from the source run's log
 * @returns {S[]}
 */
export function boxSteers(steers, live, move) {
  const list = live ? (steers || []).filter((s) => !s.read) : (steers || []).filter((s) => !tookStop(s));
  if (!move?.ids?.length) return list;
  const moved = new Set(move.ids);
  return list.map((s) => s.id && moved.has(s.id) ? { ...s, sent: true, delivery: move.status } : s);
}

/**
 * Where a round's cards splice into the turn's segments: with the round-start's `blocksBefore` anchor, after that
 * round's OWN blocks — right before the next anchored round's first block (or after the last block, for the final
 * round). Without an anchor (a round whose start the log no longer holds), the counting rule: after text block r,
 * sharing the last anchor when an archived reply folds its texts into one — never past the first block of a later
 * round that has one: a resumed turn runs the calls of the reply that asked in that reply's round, whose start is in
 * the asking turn's run, before its own first round. Pure; `placeCards` skips cards already sitting at the answer.
 * @param {{ kind: string, block?: { type?: string } }[]} segments
 * @param {Map<number, { blocksBefore?: number, said?: boolean, thought?: boolean }>} byRound  `said`, `thought`: the round
 *   said words, or thought (`alignEvents`)
 * @param {number} round
 * @returns {number}
 */
export function roundCardAnchor(segments, byRound, round) {
  return cardAnchors(segments, byRound)(round);
}

/** The rounds that said words, in order. @param {Map<number, any>} byRound @returns {number[]} */
const saidRounds = (byRound) => [...byRound].filter(([, c]) => c?.said).map(([r]) => r).sort((a, b) => a - b);

/**
 * The rounds whose words are not read yet, among a turn's segments while part of its work is not (`gapAnchors`).
 * @param {readonly any[]} segments @param {Map<number, any>} byRound @returns {Set<number>}
 */
function unreadRounds(segments, byRound) {
  const texts = segments.filter(isTextSegment);
  const front = texts.findIndex((s) => s.block?.rear != null);
  return new Set(front < 0 ? [] : saidRounds(byRound).slice(front, -1 - Number(texts[front].block.rear)));
}

/**
 * `cardAnchors` while part of a turn's work is not read: its first blocks (`front`), then the end of it that came with
 * its last message (`rear`: how many messages that said words come after each, conversation/history.js). Counted from
 * the turn's start, a round past the gap would stand after its answer; the rear's words are its last rounds that said
 * any, so each later round stands by those, and every round of the gap before them.
 * @param {any[]} segments @param {any[]} front @param {any[]} rear @param {Map<number, any>} byRound
 * @returns {(round: number, segs?: any[]) => number}
 */
function gapAnchors(segments, front, rear, byRound) {
  const said = saidRounds(byRound);
  const placed = rear.map((s) => ({ s, round: said.at(-1 - Number(s.block.rear)) ?? 0 }));
  const inFront = front.length ? cardAnchors(front, byRound) : null;
  return (round, segs = segments) => {
    if (inFront && round < placed[0].round) return inFront(round, segs);
    const next = placed.find((p) => p.round > round);
    return segs.indexOf(next ? next.s : rear[rear.length - 1]) + (next ? 0 : 1);
  };
}

/**
 * `roundCardAnchor` for every round of a turn, from one reading of its segments and rounds: what it reads of them is
 * the same for each round, and read again per round it was the turn's cube (the owner's of 11-17: a long coding agent's
 * turn held the page 11 s placing its cards). → where round `round`'s cards splice into `segs` — the segments as they
 * stand now, which may hold cards, visuals and compactions spliced in since; never a block more or less than `segments`.
 * @param {{ kind: string, block?: { type?: string, rear?: number } }[]} segments
 * @param {Map<number, { blocksBefore?: number, said?: boolean, thought?: boolean }>} byRound
 * @returns {(round: number, segs?: { kind: string, block?: { type?: string } }[]) => number}
 */
export function cardAnchors(segments, byRound) {
  const blockSegs = (segments || []).filter((s) => s.kind === "block");
  const rear = blockSegs.findIndex((s) => s.block?.rear != null);
  if (rear >= 0) return gapAnchors(segments || [], blockSegs.slice(0, rear), blockSegs.slice(rear), byRound || new Map());
  const textBlocks = blockSegs.filter((s) => s.block?.type === "text");
  const cells = [...(byRound || new Map()).entries()];
  // The anchor counts the blocks the reply streamed, its thinking's included. A reply that holds none of the thinking
  // its run said — a coding agent's as the archive keeps it, its words alone, a block for each round that said any —
  // anchors a round at the rounds before it that said words; counted the live way, each anchor stood past its round,
  // further down the longer the turn ran (the owner's of 11-05: a message drawn rounds after it was read).
  const wordsAlone = cells.some(([, c]) => c?.thought) && !blockSegs.some((s) => s.block?.type === "thinking");
  // The rounds that said words, in order: how many came before a round is where it would stand among them.
  const said = wordsAlone ? cells.filter(([, c]) => c?.said).map(([r]) => r).sort((a, b) => a - b) : [];
  /** @param {number} r */
  const saidBefore = (r) => {
    let lo = 0;
    for (let hi = said.length; lo < hi; ) {
      const mid = (lo + hi) >> 1;
      if (said[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const starts = cells
    .filter(([, c]) => Number.isInteger(c?.blocksBefore))
    .map(([r, c]) => ({ r, at: wordsAlone ? saidBefore(r) : /** @type {number} */ (c.blocksBefore) }))
    .sort((x, y) => x.at - y.at || x.r - y.r);
  /** Each anchored round's place among `starts`. @type {Map<number, number>} */
  const placeOf = new Map(starts.map((s, i) => [s.r, i]));
  return (round, segs = segments || []) => {
    const mine = placeOf.get(round);
    if (mine !== undefined) {
      // The next round by ROUND, not by anchor: a round that streamed no blocks shares its anchor with the next
      // round, and splicing before a strictly-greater anchor would drop that round's cards past the next round's
      // text. An equal anchor IS the next round's first block — the right splice point. Every start before this
      // round's place has a lower anchor, or its anchor and an earlier round: the first after it to come later is it.
      let nextStart = null;
      for (let i = mine + 1; i < starts.length && !nextStart; i++) if (starts[i].r > round) nextStart = starts[i];
      if (nextStart && blockSegs[nextStart.at]) return segs.indexOf(blockSegs[nextStart.at]); // before the next round's first block
      const last = blockSegs[blockSegs.length - 1];
      return last ? segs.indexOf(last) + 1 : segs.length; // the final round: after the last block there is
    }
    const at = Math.min(round, textBlocks.length);
    const counted = at === 0 ? 0 : segs.indexOf(textBlocks[at - 1]) + 1;
    const later = starts.find((s) => s.r > round && blockSegs[s.at]);
    return later ? Math.min(counted, segs.indexOf(blockSegs[later.at])) : counted;
  };
}
