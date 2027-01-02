// The turn that runs in a chat, as its run tells it: each step as it comes, and its words as they are written. An event is
// folded into what is known of the run and let go of, so hours of it weigh no more than the calls they made. Left, or cut
// off, it goes on from the event it stood at: none is missed and none comes twice, however long the turn.
import { newestOnRecord } from "../../../src/ui/harness/conversation/history.js";
import { alignLate, alignOnto, leaveCallsApart, roundCompactingWords, splitNote } from "../../../src/ui/harness/lib/labels.js";
import { createReplayHold } from "../../../src/ui/harness/lib/replay-hold.js";
import { applyWords, tailOpen } from "../../../src/ui/harness/lib/stream.js";
import { createStreamPace } from "../../../src/ui/harness/lib/stream-pace.js";
import { liveLineOf, tallyOf } from "../../../src/ui/harness/lib/turn-words.js";
import { createStore, type Reads } from "../store/store";
import type { Line } from "../wire/line";
import type { GaugeOf } from "./gauge";
import type { Turn } from "./reading";

/** The events one page of its log holds, at most and at least. */
const PAGE = 5000;
const LEAST = 100;
/** Behind its run by more than this, the phone reads the log a page at a time and not an event at a time. */
const FAR = 1000;
/** Behind by more than this, what was missed is shown once it is all here, not step after step. */
const SEVERAL = 100;
const LATER_MS = 2500;
/** Its steps are laid anew at most this seldom, as a part of the time that takes: words come between. */
const SHARE = 6;

/** What these say is of their own round alone. Any other event may move what stands in another round. */
const ALONE = new Set([
  "round-text", "round-thinking", "round-writing", "round-written", "round-cache", "input-check", "turn-state", "tool-start", "tool-output", "tool-end", "tool-errors", "visual", "visual-writing", "artifact", "routine", "hook", "snapshot", "look", "place",
  "subagent-start", "subagent-run", "subagent-tool-start", "subagent-tool-end", "subagent-tool-errors", "subagent-plan", "subagent-ask", "subagent-ask-end", "subagent-end",
]);
/** How often each round of a run moved, and how often all of them may have: what was laid of a round stands until then. */
export type Moves = { all: number; rounds: Map<number, number>; newest: number };
function counts(moves: Moves, { type, round }: { type: string; round?: unknown }) {
  const at = Number.isInteger(round) ? (round as number) : 0;
  const moved = (one: number) => moves.rounds.set(one, (moves.rounds.get(one) ?? 0) + 1);
  if (ALONE.has(type)) moved(at);
  else if (type === "round-start") {
    // A message its agent took in the round before is read as the next one starts, and stands in that one.
    moved(moves.newest);
    moved((moves.newest = at));
  } else moves.all++;
}

type Block = { type: string; text: string; startedAt?: number; endedAt?: number; rear?: number };
/** What is being written now: a text or a thought whose words still come. They stand apart from the turn, which stands still. */
export type Coming = { block: Block; now: Reads<{ words: string }> };
export type LiveLine = ReturnType<typeof liveLineOf>;
/** What the chat's machine says of a turn that runs there. */
export type Live = { window?: string; requestId?: string | null; startedAt?: number; phase?: unknown };
type Run = {
  turnId: number; id: string; turn: Turn; startedAt: number; phase: unknown;
  /** The newest event folded, and what they make. */
  at: number; cache: Record<string, any>; moves: Moves; reply: { blocks: Block[]; tailClosed?: boolean } | null;
  coming: (Coming & { say: () => void }) | null;
  /** Its machine told where it stands. */
  met: boolean;
  /** Its steps were all here once: until then it is its words alone. */
  shown: boolean;
  /** Every word it said is here. */
  whole: boolean;
  /** A part of its log is gone. */
  holed: boolean;
  /** It ended, by its own word. */
  over: boolean;
};

/** A block of a turn that was followed is named by where it stood as it came, and keeps its name once the turn has ended. */
const names = new WeakMap<object, string>();
export const nameOf = (block: object) => names.get(block);
/** The names of blocks that were read anew. Some that came apart may be one by then, which goes by the first of them. */
export function carryNames(from: readonly Block[], to: readonly Block[]) {
  let at = 0;
  for (const block of to) {
    while (from[at] && from[at]!.type !== block.type) at++;
    const name = from[at] && names.get(from[at]!);
    if (name) names.set(block, name);
    for (let left = bare(block.text).length; from[at]?.type === block.type && left > 0; at++) left -= bare(from[at]!.text).length;
  }
}

export function createRunning({ at, lives, ask, gauge, drawn, reread, began }: {
  at: () => Pick<Line, "follow"> | undefined; ask: (path: string) => Promise<any>;
  /** What its machine says runs in it now. */
  lives: () => Promise<{ live: Live | null }>;
  /** What its figures are is told to it. */
  gauge: Pick<GaugeOf, "begin" | "met" | "hears" | "wrote" | "over">;
  /** Its turn is laid anew. */
  drawn: (turn: Turn) => void;
  /** Its own word is over: the chat says how it ended. */
  reread: () => void;
  began: (turn: Turn) => void;
}) {
  let run: Run | null = null;
  /** The chat is before the person: it is followed then alone. */
  let seen = false;
  let unfollow: (() => void) | null = null;
  /** The reading of its log a page at a time that is under way. */
  let pages: object | null = null;
  /** How many events are asked for at once: fewer each time they did not get through. */
  let size = PAGE;
  let far = false;
  let behind = false;
  let wait: ReturnType<typeof setTimeout> | undefined;
  let moved = false;
  let laidAt = -Infinity;
  let cost = 0;
  const pace = createStreamPace(draw);
  let replay = held();
  function held() {
    return createReplayHold({ onHold: () => now(), onEnd: () => now() });
  }
  const loading = () => behind || replay.holding;

  function draw() {
    if (!run) return;
    if (moved) {
      const start = performance.now();
      if (start - laidAt < cost * SHARE) pace.ask();
      else {
        moved = false;
        dress(run.turn);
        drawn(run.turn);
        laidAt = performance.now();
        cost = laidAt - start;
      }
    }
    run.coming?.say();
  }
  /** Something began or ended: it is shown at once. */
  function now() {
    moved = true;
    laidAt = -Infinity;
    pace.drew();
    draw();
  }
  /** What is known of the run, on its turn as the chat's newest reading made it. */
  function dress(turn: Turn) {
    const { id, startedAt, phase, coming, reply, cache, moves } = run!;
    if (run!.met && !loading()) run!.shown = true;
    const al: any = run!.shown ? alignOnto(cache) : undefined;
    const held = triedBefore(turn) ? turn.held : null;
    held?.parts.forEach(({ block }: { block?: Block }, i: number) => { if (block && !names.has(block)) names.set(block, `before:${i}`); });
    Object.assign(turn, {
      status: "streaming", runId: id || null, startedAt: startedAt || turn.startedAt, phase, loading: loading(), held, coming, moves, aligned: al, waiting: al?.waiting ?? [],
      ...(reply ? { blocks: reply.blocks } : {}), ...(al?.note ? { note: al.note } : {}),
    });
  }

  function heard(data: any) {
    if (data.type === "hello") {
      run!.met = true;
      behind = false;
      if (data.gap) run!.holed = true;
      if (!data.run) return;
      gauge.met(data.run);
      const events = Number(data.run.events) || 0;
      far = events - run!.at > FAR;
      replay.begin(events, events - run!.at > SEVERAL ? 0 : run!.at);
    } else if (data.type === "words") {
      words(data);
      // Its words are here at once, however far its steps are.
      if (far) void catchUp();
    } else if (far) void catchUp();
    else fold([data]);
  }
  function words(frame: any) {
    const was = run!.reply?.blocks.length ?? 0;
    const { blocks, tailClosed } = (run!.reply = applyWords(run!.reply, frame));
    // A run that is over tells its words no more: fewer than were here, or none, are not all of them.
    if (frame.blocks) run!.whole = frame.blocks.length > 0 && frame.blocks.length >= was;
    else if (frame.piece && !was) run!.whole = true;
    gauge.wrote(blocks, !!frame.piece);
    const last = blocks.length - 1;
    // How long it thought is known of a thought whose beginning and end both came as it was followed.
    for (let i = frame.blocks ? 0 : Math.max(0, was - 1); i <= last; i++) {
      const block: Block = blocks[i];
      if (!names.has(block)) names.set(block, `${run!.id}:${i}`);
      if (frame.piece && i >= was) block.startedAt = Date.now();
      if (!block.startedAt || block.endedAt || (i === last && !tailClosed)) continue;
      if (frame.blocks) delete block.startedAt;
      else block.endedAt = Date.now();
    }
    replay.brought();
    if (tail() || frame.blocks) now();
    else pace.ask();
  }
  /** What is written now, by the reply's last block; whether it is another than it was. */
  function tail() {
    const block = tailOpen(run!.reply) ? run!.reply!.blocks.at(-1)! : null;
    if (block === (run!.coming?.block ?? null)) return false;
    const said = block && createStore({ words: block.text });
    run!.coming = said && { block: block!, now: said, say: () => said.set({ words: block!.text }) };
    return true;
  }
  function fold(events: readonly any[]) {
    for (const event of events) {
      if (!(Number(event?.n) > run!.at)) continue;
      run!.at = Number(event.n);
      try {
        alignLate(run!.cache, event);
      } catch {
        run!.holed = true;
      }
      moved = true;
      gauge.hears(event);
      counts(run!.moves, event);
      replay.heard(run!.at);
    }
    if (moved && !loading()) pace.ask();
  }

  function later(what: () => void, ms = LATER_MS) {
    clearTimeout(wait);
    wait = setTimeout(what, ms);
  }
  function stop() {
    unfollow?.();
    unfollow = null;
    pages = null;
    far = false;
    clearTimeout(wait);
  }
  /** Follows it from where it stands. */
  function go() {
    if (!run || run.over || !seen || unfollow || pages) return;
    if (!run.id) return later(look);
    clearTimeout(wait);
    unfollow = at()?.follow(run.id, { since: run.at, words: true }, { frame: heard, end: ended }) ?? null;
  }
  async function catchUp() {
    const { id } = run!;
    stop();
    behind = true;
    replay.end();
    const mine = (pages = {});
    try {
      for (let more = true; more; ) {
        const { at: since } = run!;
        const { events = [], gap } = await ask(`/api/runs/${encodeURIComponent(id)}/events?since=${since}&limit=${size}`);
        if (pages !== mine) return;
        if (gap) run!.holed = true;
        fold(events);
        more = events.length >= size && run!.at > since;
      }
    } catch {
      if (pages !== mine) return;
      pages = null;
      size = Math.max(LEAST, Math.ceil(size / 2));
      return later(go);
    }
    pages = null;
    go();
  }
  function ended(status: string | null) {
    unfollow = null;
    // Its machine holds no such run: not yet, or no more.
    if (status === null) return later(look);
    run!.over = true;
    if (run!.reply) run!.reply.tailClosed = true;
    tail();
    replay.end();
    now();
    closing();
  }
  /** Its record is read until it says how it ended: that is written a moment after it is said, and a reading can fail. */
  function closing() {
    if (!seen) return;
    reread();
    later(closing);
  }
  /** Asks its machine whether it runs still, and by what name. */
  async function look() {
    const mine = run;
    try {
      const { live } = await lives();
      if (!run || run !== mine || !seen) return;
      const id = String(live?.requestId ?? "");
      if (!live || (id && run.id && id !== run.id)) {
        reread();
        return later(look);
      }
      run.id ||= id;
      run.phase = live.phase;
      now();
    } catch {
      if (run !== mine || !seen) return;
    }
    if (run!.id) go();
    else later(look);
  }

  /** The turn as the chat's record has it now that it is over, with what was followed of it: nothing of it is read again, and nothing moves. */
  function settle({ cache, reply, over, holed, whole }: Run, turn: Turn) {
    const al: any = alignOnto(cache);
    if (al.byRound.size) turn.aligned = al;
    if (al.note) turn.note = al.note;
    if (over && !holed) {
      leaveCallsApart(al);
      turn.alignCache = Object.assign(cache, { list: null, last: null, whole: true });
    }
    const { held } = turn;
    const said = reply?.blocks ?? [];
    const answer: Block[] = held?.tail.blocks ?? turn.blocks;
    // What came while it was not followed, or was said before it was tried again, is in its record alone.
    const all = over && whole && !triedBefore(turn);
    const from = answerFrom(said, answer, all);
    if (from < 0) return;
    carryNames(said.slice(from), splitNote(answer, turn.note));
    if (!held || !all) return;
    const { calls, legs } = turn.toolCalls == null ? tallyOf(al) : { calls: turn.toolCalls - held.tail.toolCalls, legs: turn.toolLegs - held.tail.toolLegs };
    Object.assign(held, { parts: said.slice(0, from).map((block) => ({ block })), ended: 0, next: null, calls, legs });
    // Nothing of it is missing now: no word is placed by how far from its end it is.
    for (const block of answer) delete block.rear;
    Object.assign(turn, { blocks: [...said.slice(0, from), ...answer], toolCalls: calls + held.tail.toolCalls, toolLegs: legs + held.tail.toolLegs });
  }

  return {
    /** The chat's turns as they were just read, and what runs in it by its machine's word. */
    meet(turns: readonly Turn[], live: Live | null | undefined) {
      const last: Turn | null = newestOnRecord(turns as any[]);
      const id = String(live?.requestId ?? "");
      const runs = live && last?.status === "open" && !last.cutOff && (!live.window || live.window === "harness") ? last : null;
      if (run && !(runs?.turnId === run.turnId && (!id || !run.id || id === run.id))) {
        const was = run;
        const turn = turns.find((one) => one.turnId === was.turnId);
        stop();
        behind = false;
        run = null;
        replay.end();
        gauge.over();
        if (turn && turn.status !== "open") settle(was, turn);
      }
      if (!runs) return;
      const first = !run;
      run ??= { turnId: runs.turnId, id, turn: runs, startedAt: 0, phase: null, at: 0, cache: {}, moves: { all: 0, rounds: new Map(), newest: 0 }, reply: null, coming: null, met: false, shown: false, whole: false, holed: false, over: false };
      if (first) {
        gauge.begin(Number(live!.startedAt) || Date.now());
        alignOnto(run.cache, []);
        replay = held();
        size = PAGE;
        // What it did before it was tried again is read with its calls: their run is another one.
        if (triedBefore(runs)) Object.assign(runs.held, { parts: [], ended: 0, next: 0, calls: 0, legs: 0 });
      }
      run.id ||= id;
      run.turn = runs;
      run.startedAt = Number(live!.startedAt) || 0;
      run.phase = live!.phase;
      dress(runs);
      if (first) began(runs);
      if (run.over) later(closing, 1000);
      else go();
    },
    /** More was read of this turn: where it runs, what is known of its run stands over it. */
    dressed(turn: Turn) {
      if (run?.turn === turn) dress(turn);
    },
    /** What the line under it says while it runs. */
    line(): LiveLine | null {
      if (!run) return null;
      const line = liveLineOf(run.turn);
      // The desktop gives this a row of its own among the work, which a phone has folded: it takes minutes.
      const room: any = line.asks || run.turn.loading ? null : [...(run.turn.aligned?.byRound?.values() ?? [])].findLast((cell: any) => cell.compacting);
      return room ? { ...line, state: roundCompactingWords(room.compacting).replace(/^⌁ /, "") } : line;
    },
    back() {
      seen = true;
      go();
    },
    leave() {
      seen = false;
      stop();
      behind = false;
      replay.end();
    },
  };
}

/** A turn that failed and was tried again in its place holds what it did until then. */
const triedBefore = (turn: Turn) => turn.requestIds.length > 1 && !!turn.held;
const bare = (words: string) => words.replace(/\s+/g, "");
const textOf = (blocks: readonly Block[]) => bare(blocks.filter((block) => block.type === "text").map((block) => block.text).join(""));
const thoughts = (blocks: readonly Block[]) => blocks.filter((block) => block.type === "thinking").length;
/**
 * Where among all it said its answer begins: the last of it that says what the answer does. -1 where none does. `all`:
 * nothing it said is missing, so that what the answer says besides was never said, and stands after it.
 */
function answerFrom(said: readonly Block[], answer: readonly Block[], all: boolean): number {
  const words = textOf(answer);
  let from = said.length;
  while (from > 0 && textOf(said.slice(from)).length < words.length) from--;
  if (all) {
    for (let some = textOf(said.slice(from)); from < said.length && !(some && words.startsWith(some)); some = textOf(said.slice(from))) from++;
  } else if (textOf(said.slice(from)) !== words) return -1;
  while (from > 0 && said[from - 1]!.type === "thinking" && thoughts(said.slice(from)) < thoughts(answer)) from--;
  return from;
}
