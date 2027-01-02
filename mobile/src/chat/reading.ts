// An open chat's words as its machine keeps them: the newest turns first, older ones a page at a time, and once it holds
// some, only what moved since. A turn is an object of the desktop's own making (conversation/history.js) that stays the
// same one while what was read of it holds; `rev` moves as anything in it does, by which the page knows what to lay anew.
import { BETWEEN, takeWork, transcriptTurns, withReadWork } from "../../../src/ui/harness/conversation/history.js";
import { alignOnto, letGoOfLog, splitNote } from "../../../src/ui/harness/lib/labels.js";
import { TREE_ROWS } from "../../../src/ui/harness/lib/turn-foot.js";
import { withReadRuns } from "../../../src/ui/harness/lib/turn-reads.js";
import { transcriptWhole, writtenSince } from "../../../src/ui/rules/transcript-since.js";
import { createStore, steady, type Reads } from "../store/store";
import { Lost, type Line } from "../wire/line";
import { createGauge } from "./gauge";
import { carryNames, createRunning, type Live, type LiveLine } from "./running";

/** The turns read as a chat opens, and with each page before them. */
const FIRST = 12;
const OLDER = 20;
/** The most one page holds (the machine's own limit), and the events of one of a run's. */
const MOST = 200;
const EVENTS = 5000;
/** How many turns' work is read at a time. */
const AT_ONCE = 2;
/** What moves again and again is read this long after the last reading of it. */
const GAP_MS = 700;

export type Turn = {
  n: number; turnId: number; status: string; history: boolean; runId: string | null; requestIds: string[];
  blocks: any[]; boundaries: any[]; boundariesAfter: any[]; held: any; aligned?: any; tree?: any;
  [more: string]: any;
};
/** What a machine says of a chat beside its turns: the question it waits on, its threads, who writes it. */
export type Rest = Record<string, any>;
/** The turns held, as they were sent: oldest first, with how many stand before them. */
type Held = { version: string; turns: any[]; bounds: any[]; rest: Rest; earlier: number };
type Ask = (path: string) => Promise<any>;
/** Where the words of something that is no chat of its own come from: of one of a chat's agents (panes/agents/source.ts). All of them come at once. */
export type Source = {
  read: (ask: Ask) => Promise<Held>;
  /** What runs in it now. */
  live: (ask: Ask) => Promise<{ live: Live | null }>;
  /** What is said of a turn before it and after it. */
  around: (turn: Turn) => void;
  /** The log of a turn's run, which is all that is kept of its work: what it said goes onto the turn. With the log as the turn's words stand to it. */
  work: (turn: Turn, events: any[]) => any[];
};

export type Read = {
  /** `reading`: nothing of it is known yet. `gone`: its machine has no such chat. */
  state: "reading" | "there" | "gone";
  turns: readonly Turn[];
  rest: Rest;
  earlier: number;
  older: "" | "reading" | "failed";
  /** Why the last reading came to nothing, "" where it did not. */
  why: string;
  /** What the turn that runs does now, where it is followed here. */
  live: LiveLine | null;
  /** Moves with every turn that does. */
  moved: number;
};

/** The machine answered, and not with what was asked for. */
class Answered extends Error {
  constructor(readonly status: number, words: string) { super(words); }
}
const revs = new WeakMap<Turn, number>();
export const revOf = (turn: Turn) => revs.get(turn) ?? 0;
const over = (turn: Turn) => turn.status !== "streaming" && (turn.status !== "open" || !!turn.cutOff);
const answerOf = (turn: Turn) => splitNote(turn.held?.tail.blocks ?? turn.blocks, turn.note);
/** What a machine says goes on in a chat beside its turns, or comes later. */
const GOES_ON = new Set(["live", "compacting", "agentTasks", "commands", "comeBack", "idleWake", "wakeAgain"]);
const isHeld = (page: any): page is Held => typeof page?.version === "string" && Array.isArray(page.turns) && Array.isArray(page.bounds);

export function createReading({ at, chain, page, began, source }: {
  at: () => Pick<Line, "request" | "standing" | "follow"> | undefined; chain: string;
  /** The newest page as the phone kept it, and where it is kept. */
  page: { read: () => Promise<unknown>; keep: (page: unknown) => void };
  /** A turn runs in it that did not as it was last read. */
  began: (turn: Turn) => void;
  source?: Source;
}) {
  const now = createStore<Read>({ state: "reading", turns: [], rest: {}, earlier: 0, older: "", why: "", live: null, moved: 0 });
  const root = `/api/sessions/${encodeURIComponent(chain)}`;
  let held: Held | null = null;
  let shut = false;
  const live = () => at()?.standing.get().state === "live";

  async function ask(path: string): Promise<any> {
    const line = at();
    if (!line) throw new Lost("unreachable");
    const { status, body } = await line.request(path);
    if (shut) throw new Lost("cancelled");
    if (status !== 200) throw new Answered(status, wordsOf(body) || `It answered ${status}`);
    return JSON.parse(body);
  }
  /** Something in these turns is another thing now. */
  function bump(...turns: Turn[]) {
    for (const turn of turns) revs.set(turn, revOf(turn) + 1);
    now.set(({ moved, live }) => ({ moved: moved + 1, live: steady(live, running.line()) }));
  }
  const gauge = createGauge();
  const lives = () => (source ? source.live(ask) : ask(`${root}/live-state`));
  const running = createRunning({ at, lives, ask, gauge, drawn: bump, reread: () => again(), began });

  /**
   * What the desktop reads anew and a phone need not: the log of a turn that was cut off, which is made anew at each
   * reading, that a turn changed no file, and the names of an answer's parts.
   */
  function carry(turns: readonly Turn[], was: readonly Turn[]) {
    const had = new Map(was.map((turn) => [turn.turnId, turn]));
    for (const turn of turns) {
      const old = had.get(turn.turnId);
      if (!old || old === turn || !over(turn) || old.runId !== turn.runId) continue;
      if (turn.cutOff && old.cutOff && old.alignCache?.whole) {
        turn.alignCache = { ...old.alignCache };
        turn.aligned = old.aligned;
        if (old.note) turn.note = old.note;
      }
      if (turn.tree === undefined && old.tree !== undefined) turn.tree = old.tree;
      if (over(old)) carryNames(answerOf(old), answerOf(turn));
    }
  }
  /** The boundary rows a turn had as it was laid last: they are placed anew at each reading. */
  const placed = new WeakMap<Turn, string>();
  function take(next: Held) {
    held = next;
    const was = now.get().turns as Turn[];
    const turns = withReadRuns(withReadWork(transcriptTurns({ ...next.rest, turns: next.turns, boundaries: next.bounds }, was), was), was) as Turn[];
    carry(turns, was);
    // Rows of a newer Filament's, which the desktop's own placing leaves out: said after the turn they came in.
    for (const b of next.bounds) if (!BETWEEN.has(b.type)) (turns.findLast((turn) => turn.n <= Number(b.afterTurn ?? b.beforeTurn - 1)) ?? turns[0])?.boundariesAfter.push(b);
    if (source) for (const turn of turns) source.around(turn);
    running.meet(turns, next.rest.live);
    for (const turn of turns) {
      const rows = JSON.stringify([turn.boundaries, turn.boundariesAfter]);
      if (placed.has(turn) && placed.get(turn) !== rows) revs.set(turn, revOf(turn) + 1);
      placed.set(turn, rows);
    }
    now.set(({ moved, live }) => ({ state: "there", turns, rest: next.rest, earlier: next.earlier, why: "", live: steady(live, running.line()), moved: moved + 1 }));
    look();
  }
  const heldOf = ({ turns, boundaries, earlier, version, ...rest }: any): Held => ({ version: String(version), turns, bounds: boundaries ?? [], rest, earlier: Number(earlier) || 0 });
  const joined = (before: Held, after: Held): Held => ({ ...after, turns: [...before.turns, ...after.turns], bounds: [...before.bounds, ...after.bounds], earlier: before.earlier });
  const before = async (first: number, size: number) => heldOf(await ask(`${root}/transcript?work=held&page=${size}&before=${first}`));

  async function newest() {
    if (source) return take(await source.read(ask));
    const first = held?.turns[0]?.n;
    const served = held && { chainId: chain, version: held.version, byId: new Map(held.turns.map((t) => [Number(t.turnId), t])) };
    const size = Math.min(MOST, Math.max(FIRST, held?.turns.length ?? 0));
    const since = served && first != null ? `&from=${first}${writtenSince(served, chain)}` : "";
    const said = await ask(`${root}/transcript?work=held&page=${size}${since}`);
    let next = transcriptWhole(said, served, chain)?.tr;
    // It could not be put together with what is held: read as for the first time.
    if (!next) next = await ask(`${root}/transcript?work=held&page=${size}`);
    let whole = heldOf(next);
    // It said the newest page alone, and the reader may stand before it: what they had is read again under it first, so
    // that nothing they look at goes.
    while (first != null && whole.earlier > 0 && whole.turns.length && whole.turns[0].n > first) whole = joined(await before(whole.turns[0].n, Math.min(MOST, whole.turns[0].n - first)), whole);
    take(whole);
    page.keep(kept(whole));
  }
  /** What the phone keeps: the newest turns alone, with what stands among them. What ran then, or was to come, is no word of what does. */
  const kept = (read: Held): Held => {
    const all = { ...read, rest: Object.fromEntries(Object.entries(read.rest).filter(([name]) => !GOES_ON.has(name))) };
    if (all.turns.length <= FIRST) return all;
    const turns = all.turns.slice(-FIRST);
    const first = turns[0].n;
    const bounds = all.bounds.filter((b) => !(Number(b.type === "settings" ? b.beforeTurn - 1 : b.afterTurn) < first));
    return { ...all, turns, bounds, earlier: all.earlier + all.turns.length - FIRST };
  };

  /** One reading of the turns at a time, what the phone kept first: an older page is put before what the newest left. */
  let last: Promise<unknown> = page.read().then((was) => { if (!shut && isHeld(was) && was.turns.length) take(was); }).catch(() => {});
  const inTurn = <T>(work: () => Promise<T>) => {
    const mine = last.then(work);
    last = mine.catch(() => {});
    return mine;
  };
  let due: ReturnType<typeof setTimeout> | undefined;
  let readAt = 0;
  let waits = false;
  /** Reads what moved since, soon: more that moves meanwhile is of the same reading. */
  function again() {
    if (shut || waits || !live()) return;
    waits = true;
    due = setTimeout(() => {
      void inTurn(async () => {
        waits = false;
        try {
          await newest();
        } catch (fault) {
          failed(fault);
        }
        readAt = Date.now();
      });
    }, Math.max(0, readAt + GAP_MS - Date.now()));
  }
  function failed(fault: unknown) {
    if (shut) return;
    if (fault instanceof Answered && fault.status === 404) return now.set({ state: "gone", why: "" });
    now.set({ why: fault instanceof Answered ? fault.message : fault instanceof Lost ? "The connection was lost" : "What it answered could not be read" });
  }

  function older() {
    if (!held || !held.earlier || now.get().older === "reading" || shut) return;
    now.set({ older: "reading" });
    void inTurn(async () => {
      const first = held!.turns[0].n;
      // The version held stays the older one: a turn of either that moved since is said by it.
      take(joined(await before(first, OLDER), held!));
    }).then(() => now.set({ older: "" }), () => { if (!shut) now.set({ older: "failed" }); });
  }

  // ---- what stands behind a turn: its run's log and what it changed, read once as it nears the screen, the newest asked
  // for first; and its work's words, as it is unfolded
  let nearNow: ReadonlySet<number> = new Set();
  /** The chat is before the person. */
  let seen = false;
  const asked = new WeakSet<Turn>();
  /** The runs their machine keeps no more. */
  const swept = new Set<string>();
  const jobs: { turn: Turn; work: () => Promise<void> }[] = [];
  let busy = 0;
  function next() {
    while (busy < AT_ONCE && jobs.length && live()) {
      const { turn, work } = jobs.pop()!;
      if (!now.get().turns.includes(turn)) continue;
      // Gone by before it was its turn: it is asked for as it comes back.
      if (!seen || !nearNow.has(turn.turnId)) {
        asked.delete(turn);
        continue;
      }
      busy++;
      void work().finally(() => {
        busy--;
        if (!shut) next();
      });
    }
  }
  /** These turns are on screen, or nearly, whichever objects they are by now. */
  function near(turns: readonly Turn[]) {
    nearNow = new Set(turns.map((turn) => turn.turnId));
    seen = true;
    look();
  }
  function look() {
    if (!seen) return;
    for (const turn of now.get().turns) {
      if (!nearNow.has(turn.turnId) || asked.has(turn) || !over(turn)) continue;
      asked.add(turn);
      const reads = [...(wantsLog(turn) ? [log] : []), ...(wantsChanges(turn) ? [changes] : [])];
      if (!reads.length) continue;
      jobs.push({
        turn,
        work: async () => {
          const ends = await Promise.allSettled(reads.map((read) => read(turn)));
          if (ends.some((end) => end.status === "rejected" && end.reason instanceof Lost)) asked.delete(turn);
          else if (source && turn.held && ends[0]?.status === "rejected") {
            turn.held.failed = wordsWhy(ends[0].reason);
            bump(turn);
          }
        },
      });
    }
    next();
  }
  const wantsLog = (turn: Turn) => !!turn.runId && !turn.alignCache?.whole && !swept.has(turn.runId);
  /** Its log is gone, or none this app can read: its work's words say what was done. */
  function withoutLog(turn: Turn) {
    swept.add(turn.runId!);
    if (source) {
      if (turn.held) turn.held.next = null;
      bump(turn);
    } else if (turn.held) words(turn);
  }
  async function log(turn: Turn) {
    const events: any[] = [];
    let holed = false;
    try {
      for (let since = 0; ;) {
        const said = await ask(`/api/runs/${encodeURIComponent(turn.runId!)}/events?since=${since}&limit=${EVENTS}&graphs=last&calls=apart`);
        if (said.gap) holed = true;
        events.push(...(said.events ?? []));
        const at = Number(said.events?.at(-1)?.n) || 0;
        if ((said.events?.length ?? 0) < EVENTS || at <= since) break;
        since = at;
      }
    } catch (fault) {
      if (!(fault instanceof Answered) || fault.status !== 404) throw fault;
      return withoutLog(turn);
    }
    turn.alignCache ??= {};
    try {
      turn.aligned = alignOnto(turn.alignCache, source ? source.work(turn, events) : events);
    } catch {
      turn.alignCache = turn.aligned = undefined;
      return withoutLog(turn);
    }
    if (turn.aligned.note) turn.note = turn.aligned.note;
    if (!holed) letGoOfLog(turn.alignCache, events);
    if (repliesWithin(turn)) words(turn);
    bump(turn);
  }
  /** Its agent ended on a reply and was sent back to work: what it said then is in its work's words alone. */
  const repliesWithin = (turn: Turn) => !source && [...(turn.aligned?.byRound.values() ?? [])].some((cell: any) => cell.woke);
  /** Its files' changes, for one that called tools: another can have made none. */
  const wantsChanges = (turn: Turn) => !source && turn.tree === undefined && turn.status !== "error" && (Number(turn.toolCalls) > 0 || Number(turn.toolLegs) > 0);
  async function changes(turn: Turn) {
    const said = await ask(`/api/memory/sessions/${encodeURIComponent(chain)}/changes?turn=${turn.n}&first=${TREE_ROWS}&locale=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().locale)}`);
    turn.tree = Number(said?.totals?.files) || said?.outside?.length || said?.during?.length ? said : null;
    bump(turn);
  }
  /** The next stretch of what it said and did while it worked. */
  function words(turn: Turn) {
    const { held: work } = turn;
    if (!work || work.next == null || work.reading || shut) return;
    if (source) {
      if (!work.failed) return;
      work.failed = "";
      asked.delete(turn);
      bump(turn);
      return look();
    }
    work.failed = "";
    work.reading = ask(`${root}/turns/${turn.n}/work?from=${work.next}`)
      .then((said) => void takeWork(turn, said))
      .catch((fault) => { work.failed = wordsWhy(fault); })
      .then(() => {
        work.reading = null;
        // A reading of the chat meanwhile may have made the turn anew: what was read goes onto the one that stands.
        const stands = now.get().turns.find((t) => t.turnId === turn.turnId);
        if (stands && stands !== turn) withReadWork([stands], [turn]);
        if (!stands) return;
        running.dressed(stands);
        bump(stands);
        if (!stands.held?.failed && repliesWithin(stands)) words(stands);
      });
    bump(turn);
  }

  return {
    now: now as Reads<Read>,
    gauge: gauge.now,
    /** What its machine answers, by the whole path. */
    ask,
    /** The chat is looked at, something in it moved, or its machine is there again. */
    again() {
      seen = true;
      again();
      look();
      running.back();
    },
    older,
    near,
    /** The person left it: what waits to be read of it waits until they are back. */
    left() {
      seen = false;
      running.leave();
    },
    words,
    close() {
      shut = true;
      clearTimeout(due);
      jobs.length = 0;
      running.leave();
      gauge.close();
    },
  };
}
export type Reading = ReturnType<typeof createReading>;

const wordsWhy = (fault: unknown) => (fault instanceof Answered ? fault.message : fault instanceof Lost ? "the connection was lost" : "it is not as this app knows it");
function wordsOf(body: string) {
  try {
    const { error } = JSON.parse(body);
    return typeof error === "string" ? error : "";
  } catch {
    return "";
  }
}
