// What the person wrote to a chat that its machine has not taken yet: the messages on their way, and those that wait for the
// turn that runs, by the desktop's rules for them (lib/queue-rules.js). Each is on the disk before it goes, and goes by a
// name of its own, by which its machine takes it once: as the next message or into the turn that runs, whichever was tried
// before, however often the answer was lost. They go in the order they were written. They are written down for the chat's
// machine, and go along where the chat goes on on another.
import { transcriptTurns } from "../../../src/ui/harness/conversation/history.js";
import { FLOW_USAGE, flowWordsOf } from "../../../src/ui/harness/lib/flow-words.js";
import { steerForkOf, steerForkRefusal, STEER_FORK_USAGE } from "../../../src/ui/harness/lib/labels.js";
import { planWordsOf } from "../../../src/ui/harness/lib/plan-ask.js";
import { noteSendId, queueState, queueUnheard, turnEnded, viaHeader, type QueueState } from "../../../src/ui/harness/lib/queue-rules.js";
import { awayOf } from "../../../src/ui/rules/family.js";
import { rowIn, type Place } from "../acts/changes";
import { MAYBE, Refused, type Ask, type Begun, type Send } from "../acts/send";
import type { Feed } from "../store/feeds";
import { createStore, type Reads } from "../store/store";
import type { Kind, Written } from "../store/written";
import { contentOf as carrying, Gone, picturesOf, type Piece, type Pieces } from "./attach";
import { takesNone } from "./ways";

/** How a message goes while a turn runs, by the names its machine keeps them by. */
export type Row = "next-step" | "interrupt" | "aside" | "when-done" | "stop-and-send" | "queue-next-step" | "unread-note";
/** The compaction that makes room before a message goes, as its machine is asked for it. `words`: what is said while it runs. */
export type Room = { method?: "summary" | "fold"; way?: "own" | "self"; once?: { writer: "session" | "model"; model?: string }; by?: "last"; words: string };
/**
 * What the person chose where a card stopped it. `answers`: the question they saw waiting in the chat, by its feed's row: these
 * words are its answer. `continues`: the failed turn it is sent again for, with `overrules` as that had them.
 */
export type With = { sendAsIs?: true; carry?: string; fallback?: unknown; room?: Room; answers?: string; continues?: number; overrules?: unknown };
/** What answered one card answers no other. */
const ANEW = { sendAsIs: undefined, carry: undefined, fallback: undefined, room: undefined, answers: undefined };
/** What goes with its words. `use`: the saved agents it names for its agent to use, by their tags. */
export type Beside = { files?: readonly Piece[]; use?: readonly string[] };
/** `id`: its own name, on this phone and there. */
export type Message = With & Beside & { id: string; text: string; at: number; via?: { row: Row; by: "click" | "auto" } };
/**
 * `waits`: for its turn, or for its machine. `goes`: it is asked now. `in`: the turn that runs has it, and reads it in its own
 * time. `taken`: it began a turn. `stopped`: it did not go, and the person says how it goes on.
 */
export type Going = Message & {
  state: "waits" | "goes" | "in" | "taken" | "stopped"; run?: string; note?: string; turn?: number;
  why?: string;
  /** It was asked, and the answer was lost: its machine may have it. */
  maybe?: boolean;
  /** What its machine asks before it goes, as it said it. */
  asks?: any;
  /** The turn it began runs no more. */
  over?: true;
};
/** `heard`: the turn whose end it went by last. `on`: when the person let it go on, whatever the last turn came to. */
export type Queue = Omit<QueueState, "items"> & { items: Message[]; heard?: string; on?: number };
/** A run as its machine knows it, of what a message into it goes by. `pictures`: it reads those too. */
export type Run = { kind: string; steer: string; interrupts: boolean; weighs: boolean; pictures: boolean; over: boolean; events: number };
/** A stop that is on its way. `late`: the turn runs on all the same, and may be ended now. */
export type Stopping = { late: boolean; forced: boolean };

/** A message that did not go for this long waits for the person's word, and so does one whose turn ended this long ago. */
const LATE_MS = 60 * 60_000;
/** How often a turn that has no run yet is looked at, and how often in a row its chat may say another thing. */
const LOOK_MS = 500;
const LOOKS = 20;
/** A machine that starts again, or whose line was cut, is asked again after this. */
const AGAIN_MS = 3_000;
/** The person's word to go on is for the end they saw: it holds no longer than this. */
const WORD_MS = 60_000;
/** Room that is being made already is asked after this often. */
const ROOM_MS = 5_000;
/** What waits for a turn's end is looked at this often, whatever the feed says. */
const TICK_MS = 15_000;
/** How long a stop may take. */
const STOP_MS = 5_000;
/** The newest events of a run, among which is what it says of the messages it did not read. */
const TAIL = 200;

/** These wait for the end of a turn, and go into none. */
const AFTER: ReadonlySet<string> = new Set<Row>(["when-done", "stop-and-send", "unread-note"]);
const rowOf = ({ via }: Message) => via?.row ?? "";
const WRITTEN: readonly Kind[] = ["draft", "files", "queue", "sending"];
const NO_FILES: readonly Piece[] = [];
const NONE: readonly Going[] = [];
const EMPTY: Queue = { ...queueState(), items: [] };
export const newSend = () => `phone-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** A command that is a message of its own: it goes into no turn. */
const alone = (text: string) => flowWordsOf(text) != null || planWordsOf(text) != null || /^\/(goal|btw)(\s|$)/i.test(text.trim());

/** What became of a message, by its machine's word of it: one tried before may have gone the other way. */
const wentAs = ({ turn, run, message }: any): Partial<Going> => (message ? { state: "in", run: String(run), note: String(message.id) } : { state: "taken", turn: Number(turn) || 0 });

/** Whether its machine stopped it for the person's word: on the room it needs, a new session, or the account it goes on with. */
export const asksOf = (body: any) => !!(body?.switchQuestion || body?.resumeQuestion || body?.needsCompaction || body?.fallbackQuestion || body?.accountUnavailable);
const UNSAID = "The turn it went into is over, and nobody can say whether its agent read it";
const UNMADE = "Stopped: nothing was compacted";
/** Its machine sent it back for the person: the phone had not shown them a question it asks. */
export const GUARD = "Something in this chat waits for your answer";
/** Why it did not go, and what its machine asks where it asks something. */
class Stops extends Error {
  constructor(words: string, readonly asks?: any) { super(words); }
}

export function createOutbox({ written, send, feeds, moved, pieces, now = Date.now }: {
  written: Pick<Written, "now" | "get" | "put" | "chats" | "whole">; send: Send; pieces: Pieces; feeds: Reads<{ by: Readonly<Record<string, Feed>> }>;
  /** What a feed says of a chat that moves as a turn of it does. */
  moved: (rows: Feed["rows"], chain: string) => string;
  now?: () => number;
}) {
  const nameOf = ({ machine, chain }: Place) => `${machine}/${chain}`;
  /** Where a chat went on, by where it was. */
  const went = new Map<string, Place>();
  function nowAt(at: Place): Place {
    for (let to; (to = went.get(nameOf(at))); ) at = to;
    return at;
  }
  const keyOf = (at: Place) => nameOf(nowAt(at));
  function read<T>(at: Place, kind: Kind) {
    const { machine, chain } = nowAt(at);
    return written.get<T>(machine, chain, kind);
  }
  function put(at: Place, kind: Kind, value: unknown) {
    const { machine, chain } = nowAt(at);
    return written.put(machine, chain, kind, value);
  }
  const sending = (at: Place) => read<readonly Going[]>(at, "sending") ?? NONE;
  const files = (at: Place) => read<readonly Piece[]>(at, "files") ?? NO_FILES;
  const attach = (at: Place, all: readonly Piece[]) => void put(at, "files", all.length ? all : undefined);
  const queue = (at: Place) => read<Queue>(at, "queue") ?? EMPTY;
  const putSending = (at: Place, all: readonly Going[]) => put(at, "sending", all.length ? all : undefined);
  const change = (at: Place, id: string, to: Partial<Going> | null) => putSending(at, sending(at).flatMap((one) => (one.id !== id ? [one] : to ? [{ ...one, ...to }] : [])));
  function inQueue<T>(at: Place, work: (queue: Queue) => T): T {
    const next = { ...queue(at), items: [...queue(at).items] };
    const out = work(next);
    void put(at, "queue", next.items.length ? next : undefined);
    return out;
  }
  /** The chat goes on on that machine: what is written for it goes along, ahead of what was written there. */
  function follow(at: Place, machine: string) {
    const from = nowAt(at), to = { machine, chain: at.chain };
    if (from.machine === machine) return;
    const [left, waits, draft, attached] = [sending(from), queue(from), read<string>(from, "draft"), files(from)];
    for (const kind of WRITTEN) if (read(from, kind) !== undefined) void put(from, kind, undefined);
    went.delete(nameOf(to));
    went.set(nameOf(from), to);
    if (left.length) void putSending(to, [...left, ...sending(to)]);
    if (waits.items.length) void put(to, "queue", { ...waits, heard: undefined, items: [...waits.items, ...queue(to).items] });
    if (draft) void put(to, "draft", [draft, read<string>(to, "draft")].filter(Boolean).join("\n\n"));
    if (attached.length) attach(to, [...attached, ...files(to)]);
  }
  /** The machine a chat is on by what each says of it: the last that gave it away names the next, and one that is not there now knows less than one that is. */
  function standsOn({ machine, chain }: Place) {
    const { by } = feeds.get();
    const rowOn = (id: string) => rowIn(by[id]?.rows ?? {}, chain);
    for (let last = 0; ; ) {
      const away = awayOf(rowOn(machine)?.away);
      if (away?.standing !== "given" || away.at <= last || !by[away.to.id]) break;
      [machine, last] = [away.to.id, away.at];
    }
    if (by[machine]?.current) return machine;
    return Object.keys(by).find((id) => by[id]!.current && rowOn(id) && !awayOf(rowOn(id)!.away)) ?? machine;
  }
  const feedOf = (at: Place) => feeds.get().by[nowAt(at).machine];
  async function tell(at: Place, path: string, ask: Ask) {
    const { machine } = nowAt(at);
    const answer = await send(machine, path, ask);
    if (answer.at !== machine) follow(at, answer.at);
    return answer.said;
  }
  const ask = (at: Place, path: string) => tell(at, path, { again: {} });
  const root = ({ chain }: Place) => `/sessions/${encodeURIComponent(chain)}`;
  /** The turn that runs in the chat now, as its machine says. */
  const liveIn = async (at: Place): Promise<{ window: string; own?: unknown; requestId: string | null } | null> => (await ask(at, `${root(at)}/live-state`)).live ?? null;
  /** Whether a turn runs there by what the phone heard last. */
  function busy(at: Place) {
    const row = feedOf(at)?.rows[`now:chat:${at.chain}`];
    return !!row && row.group !== "done" && row.tone !== "error";
  }
  const known = new Map<string, Run>();
  /** Null where its machine knows no such run, or none yet. */
  async function runOf(at: Place, id: string, anew = false): Promise<Run | null> {
    const was = known.get(id);
    if (was && !anew) return was;
    try {
      const { run } = await ask(at, `/runs/${encodeURIComponent(id)}`);
      const { steer, interrupts, weighs, steerImages } = run.meta ?? {};
      const read = { kind: String(run.kind), steer: String(steer ?? ""), interrupts: interrupts === true, weighs: weighs === true, pictures: steerImages === true, over: run.endedAt != null, events: Number(run.events) || 0 };
      known.set(id, read);
      return read;
    } catch (why) {
      if (why instanceof Refused && why.status === 404) return null;
      throw why;
    }
  }

  // ---- one message on its way

  const contentOf = (m: Message) => carrying(flowWordsOf(m.text) ?? m.text, m.files ?? NO_FILES, pieces);
  /** Makes the room a message goes in. One whose answer was lost goes on there: it is waited for, and what it made is found. */
  async function makeRoom(at: Place, m: Going, { words: _words, ...how }: Room) {
    for (;;) {
      try {
        const { content, carries } = await contentOf(m);
        await tell(at, `${root(at)}/compact`, { method: "POST", again: {}, carries, body: { ...how, sending: true, message: content } });
        return;
      } catch (why) {
        if (!(why instanceof Refused) || !why.status) throw why;
        if (why.body?.covered) return;
        if (!/already being written/.test(why.message)) throw new Stops(why.body?.stopped ? UNMADE : `Room was not made: ${why.message}`, m.asks);
      }
      await wait(ROOM_MS);
      if (!sending(at).find(({ id }) => id === m.id)?.room) throw new Stops(UNMADE, m.asks);
    }
  }
  async function asTurn(at: Place, m: Going) {
    const flow = flowWordsOf(m.text);
    if (flow === "") throw new Stops(FLOW_USAGE);
    const { content, carries } = await contentOf(m);
    const { turn, run }: Begun = await tell(at, `${root(at)}/turns`, {
      method: "POST", begins: true, again: {}, carries,
      // What the person did not see is not answered by words they meant for something else.
      headers: { "x-filament-sent-at": String(now()), ...(m.answers && feedOf(at)?.rows[m.answers] ? {} : { "x-filament-asks": "none" }), ...viaHeader(m.via) },
      body: {
        content, stream: true, sendId: m.id,
        ...(flow ? { flow: true } : m.use?.length ? { use: m.use } : {}), ...(planWordsOf(m.text) != null ? { plan: true } : {}),
        ...(m.sendAsIs ? { sendAsIs: true } : {}), ...(m.carry ? { carry: m.carry } : {}), ...(m.fallback ? { fallback: m.fallback } : {}),
        ...(m.continues ? { continues: m.continues } : {}), ...(m.overrules ? { overrules: m.overrules } : {}),
      },
    });
    await change(at, m.id, { state: "taken", turn, run });
  }
  /** Whether the run has it. `false`: it runs no more, or is not there yet. */
  async function asNote(at: Place, m: Going, id: string): Promise<boolean> {
    const run = await runOf(at, id);
    if (!run) return false;
    const agent = run.kind === "coding-agent";
    if (takesNone(run)) {
      toQueue(at, m);
      return true;
    }
    // What it cannot read while it runs goes as the message after it.
    const attached = m.files ?? NO_FILES;
    if (attached.length && !(run.pictures && attached.every(({ kind }) => kind === "image"))) {
      toQueue(at, m);
      return true;
    }
    const { images, carries } = picturesOf(attached, pieces);
    const fork = steerForkOf(m.text);
    if (fork === "") throw new Stops(STEER_FORK_USAGE);
    const weigh = m.via?.row === "aside" || fork != null;
    if (weigh && agent && !run.weighs) throw new Stops(steerForkRefusal("agent"));
    try {
      const said = await tell(at, `/runs/${encodeURIComponent(id)}/steer`, {
        method: "POST", again: {}, ...(images.length ? { carries } : {}),
        body: { kind: "note", from: "harness", text: fork ?? m.text, sendId: m.id, ...(images.length ? { images } : {}), ...(m.use?.length ? { use: m.use } : {}), ...(m.via?.row === "interrupt" && agent && run.interrupts ? { interrupt: true } : {}), ...(weigh ? { weigh: true } : {}), via: m.via ?? { row: "next-step", by: "click" } },
      });
      await change(at, m.id, wentAs({ run: id, ...said }));
      return true;
    } catch (why) {
      if (why instanceof Refused && why.status === 409 && /no loop is running|has ended/.test(why.message)) return false;
      throw why;
    }
  }
  /** The first that its machine has not got. */
  const first = (at: Place) => sending(at).find(({ state }) => state !== "in" && state !== "taken");
  /** It waits for the end of a turn: one that did already goes back to where it stood, and one for the next step is ahead of those for the end. */
  function toQueue(at: Place, { state: _, run: _run, note: _note, turn: _turn, why: _why, maybe: _maybe, asks: _asks, ...m }: Going, row: Row = "when-done") {
    void change(at, m.id, null);
    inQueue(at, ({ items }) => {
      const ends = items.findIndex((one) => rowOf(one) === "when-done");
      if (AFTER.has(rowOf(m))) items.unshift(m);
      else if (rowOf(m) || row !== "when-done") items.splice(ends < 0 ? items.length : ends, 0, { ...m, via: m.via ?? { row, by: "click" } });
      else items.push({ ...m, via: { row, by: "click" } });
    });
  }
  /** Takes it as far as it goes. False where it is to be tried again later. */
  async function goes(at: Place, m: Going): Promise<boolean> {
    if (now() - m.at > LATE_MS) {
      await change(at, m.id, { state: "stopped", why: m.maybe ? "Its answer was lost over an hour ago: it may be there" : "It did not go for over an hour", room: undefined });
      return true;
    }
    // Room is made before it goes, and may come to nothing: its question stands until then.
    await change(at, m.id, { state: "goes", why: undefined, ...(m.room ? {} : { asks: undefined }) });
    let none = 0;
    for (let looks = 0; ; looks++) {
      try {
        // None is asked after where nothing says that one may run.
        const live = looks || busy(at) || sending(at).some(({ state }) => state === "taken" || state === "in") ? await liveIn(at) : null;
        if (!live) {
          // What the turn before it had and did not read goes ahead of it.
          if (!(await unread(at)) && looks < LOOKS) {
            await wait(LOOK_MS);
            continue;
          }
          if (first(at)?.id !== m.id) {
            await change(at, m.id, { state: "waits" });
            return true;
          }
          if (!AFTER.has(rowOf(m)) && queue(at).items.some((one) => rowOf(one) === "unread-note")) {
            toQueue(at, m, "next-step");
            return true;
          }
          if (steerForkOf(m.text) != null) throw new Stops(steerForkOf(m.text) ? steerForkRefusal("idle") : STEER_FORK_USAGE);
          if (m.room) {
            await makeRoom(at, m, m.room);
            m = { ...m, room: undefined, asks: undefined, sendAsIs: true };
            await change(at, m.id, { room: undefined, asks: undefined, sendAsIs: true });
          }
          await asTurn(at, m);
        } else if (live.window !== "harness" || live.own || AFTER.has(rowOf(m)) || alone(m.text)) toQueue(at, m);
        else if (!live.requestId || !(await asNote(at, m, live.requestId))) {
          // A turn whose model runs no loop has no run at all.
          if (live.requestId && ++none > LOOKS / 2) toQueue(at, m);
          else {
            await wait(LOOK_MS);
            continue;
          }
        }
        return true;
      } catch (why) {
        if (!(why instanceof Refused)) {
          await change(at, m.id, { state: "stopped", why: why instanceof Stops || why instanceof Gone ? why.message : "The app could not send it", room: undefined, asks: why instanceof Stops ? why.asks : undefined });
          return true;
        }
        const { status, body, lost, message } = why;
        if (body?.sent) {
          await change(at, m.id, wentAs(body));
          return true;
        }
        const maybe = lost === "cancelled" || MAYBE.has(lost);
        if (maybe || lost === "unreachable" || body?.restarting || body?.away?.standing === "held") {
          await change(at, m.id, { state: "waits", ...(maybe ? { maybe } : {}) });
          return false;
        }
        // A turn began meanwhile, whoever's: it goes into that one, or waits for it.
        if (status === 409 && body?.holder && looks < LOOKS) {
          if (looks) await wait(LOOK_MS);
          continue;
        }
        await change(at, m.id, { state: "stopped", why: body?.guard === "asks" ? GUARD : message, asks: status === 409 && asksOf(body) ? body : undefined });
        return true;
      }
    }
  }
  const pumping = new Set<string>();
  /** Sends what waits, one after another. One that stopped holds up those after it: they were written with it in mind. */
  async function pump(at: Place) {
    const key = keyOf(at);
    if (pumping.has(key)) return;
    pumping.add(key);
    try {
      for (let next; (next = first(at)) && next.state !== "stopped"; )
        if (!(await goes(at, next))) return later(at);
    } finally {
      pumping.delete(key);
    }
    void drain(at);
  }
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Not while its machine is away: it is tried as that is there again. */
  function later(at: Place, ms = AGAIN_MS) {
    const key = keyOf(at);
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => { timers.delete(key); if (feedOf(at)?.current) void pump(at); }, ms));
  }

  // ---- what waits for the end of a turn

  /** How the chat's newest turn ended, null where it waits for the person. */
  async function endOf(at: Place): Promise<{ turn: string; by: "done" | "stopped" | "error"; at: number } | null> {
    const read = await ask(at, `${root(at)}/transcript?work=0&limit=1`);
    if (read.paused) return null;
    const last: any = transcriptTurns(read).at(-1);
    if (!last) return { turn: "", by: "done", at: now() };
    return { turn: String(last.turnId), by: last.stopped ? "stopped" : last.status === "done" ? "done" : "error", at: Number(last.endedAt) || now() };
  }
  const draining = new Set<string>();
  const clear = (at: Place) => sending(at).every(({ state }) => state === "in" || state === "taken");
  /** Sends the next of those that wait, where the turn they wait for is over and ended well: one for each. */
  async function drain(at: Place) {
    const key = keyOf(at);
    if (draining.has(key) || !queue(at).items.length || queue(at).paused || !clear(at)) return;
    draining.add(key);
    try {
      // Its feed can say that the turn is over a moment before the chat is let go of.
      if (await liveIn(at)) {
        // It goes on as that ends, where it ends well: by the end of that same turn too, which is tried again.
        if (queue(at).on) inQueue(at, (all) => { delete all.on; delete all.heard; });
        return busy(at) ? undefined : later(at, LOOK_MS);
      }
      if (!(await unread(at))) return later(at, LOOK_MS);
      const end = await endOf(at);
      if (!end || !clear(at)) return;
      const next = inQueue(at, (all) => {
        const { on = 0 } = all;
        delete all.on;
        if (now() - on < WORD_MS) Object.assign(all, { heard: end.turn, now: false });
        else if ((!all.paused || all.now) && now() - Math.max(end.at, all.items[0]!.at, on) > LATE_MS) Object.assign(all, { heard: end.turn, now: false, paused: true, why: "away" });
        else if (all.heard !== end.turn || all.now) {
          all.heard = end.turn;
          if (!turnEnded(all as unknown as QueueState, end.by)) return null;
        }
        return all.paused ? null : all.items.shift() ?? null;
      });
      if (!next) return;
      void putSending(at, [...sending(at), { ...next, at: now(), state: "waits" }]);
    } catch (why) {
      // It is looked at again as its machine says more, and by the clock.
      if (!(why instanceof Refused)) throw why;
      return;
    } finally {
      draining.delete(key);
    }
    void pump(at);
  }
  const eventsOf = async (at: Place, id: string, { events }: Run): Promise<any[]> => (await ask(at, `/runs/${encodeURIComponent(id)}/events?since=${Math.max(0, events - TAIL)}&limit=${TAIL}`)).events ?? [];
  async function dropped(at: Place, id: string, note: string) {
    const run = await runOf(at, id, true);
    return !!run && (await eventsOf(at, id, run)).some(({ type, ids }) => type === "steer-drop" && ids?.includes(note));
  }
  /** The messages a run ended without having read are its chat's next ones, ahead of those that wait. False where one runs still, or could not be asked. */
  async function unread(at: Place): Promise<boolean> {
    let all = true;
    for (const id of new Set(sending(at).filter(({ state }) => state === "in").map(({ run }) => run!))) {
      try {
        const run = await runOf(at, id, true);
        if (run && !run.over) {
          all = false;
          continue;
        }
        if (!run) {
          // The chat went on on another machine, and the run's log stayed where it ran. Sent again, it is another message.
          void putSending(at, sending(at).map((one) => (one.state === "in" && one.run === id ? { ...one, id: noteSendId(id, one.note!), state: "stopped", why: UNSAID, run: undefined, note: undefined, maybe: undefined } : one)));
          continue;
        }
        const events = await eventsOf(at, id, run);
        const left = new Set(events.filter(({ type }) => type === "steer-unread").flatMap(({ ids }) => ids ?? []).map(String));
        const back = sending(at).filter((one) => one.run === id && left.has(one.note!));
        void putSending(at, sending(at).filter((one) => one.state !== "in" || one.run !== id));
        if (back.length) inQueue(at, (all) => void queueUnheard(all as unknown as QueueState, back.map(({ note, text, files = [], use, at }) => ({ id: noteSendId(id, note!), text, files: [...files], ...(use ? { use } : {}), at, via: { row: "unread-note", by: "auto" as const } })), false));
      } catch (why) {
        if (!(why instanceof Refused)) throw why;
        all = false;
      }
    }
    return all;
  }
  /** A turn that a message began is over once its chat runs none, or another. */
  async function ended(at: Place) {
    const taken = sending(at).filter(({ state, over }) => state === "taken" && !over);
    if (!taken.length) return;
    const live = await liveIn(at).catch(() => undefined);
    if (live === undefined) return;
    for (const { id, run } of taken) if (!live || (run && live.requestId && live.requestId !== run)) void change(at, id, { over: true });
  }
  async function settle(at: Place) {
    await unread(at);
    await ended(at);
    await pump(at);
  }

  // ---- what moves them: a chat's machine is there again, or says that a turn of it moved

  const said = new Map<string, string>();
  function look() {
    // One that nothing is written for now is followed all the same: it may be back where it was.
    for (const at of [...written.chats(WRITTEN).map(({ machine, chat }) => ({ machine, chain: chat })), ...went.values()]) follow(at, standsOn(at));
    for (const { machine, chat } of written.chats(["queue", "sending"])) {
      const at = { machine, chain: chat };
      const feed = feedOf(at);
      const next = feed?.current ? moved(feed.rows, chat) : null;
      const key = keyOf(at);
      if (next === null) said.delete(key);
      else if (said.get(key) !== next) {
        said.set(key, next);
        void settle(at);
      }
    }
  }
  // What was under way as the app was closed was heard or was not: it goes again by its name. What began a turn is in its chat.
  for (const { machine, chat } of written.chats(["sending"])) {
    const at = { machine, chain: chat };
    void putSending(at, sending(at).filter(({ state }) => state !== "taken").map((one) => (one.state === "goes" ? { ...one, state: "waits", maybe: true } : one)));
  }
  // No message and no draft has these any more, where the disk said what each has.
  if (written.whole) pieces.only(written.chats(WRITTEN).flatMap(({ machine, chat }) => {
    const at = { machine, chain: chat };
    return [...files(at), ...[...sending(at), ...queue(at).items].flatMap((m) => m.files ?? NO_FILES)].map(({ file }) => file);
  }));
  const stop = feeds.subscribe(look);
  const tick = setInterval(() => { for (const { machine, chat } of written.chats(["queue", "sending"])) if (feeds.get().by[machine]?.current) void settle({ machine, chain: chat }); }, TICK_MS);
  look();

  const reads = createStore<Readonly<Record<string, number>>>({});
  const stops = createStore<Readonly<Record<string, Stopping | undefined>>>({});
  /** Asks the turn that runs to stop, or ends it now, and watches it until it has. */
  async function stopTurn(at: Place, force = false) {
    const key = keyOf(at);
    let mine: Stopping = { late: false, forced: force };
    stops.set({ [key]: mine });
    try {
      await tell(at, `${root(at)}/stop`, { method: "POST", body: { force }, again: {} });
      const since = now();
      const look = () => liveIn(at).catch(() => null);
      const first = (await look())?.requestId;
      for (let live = await look(); live && live.requestId === first && stops.get()[key] === mine; live = await look()) {
        if (!force && !mine.late && now() - since >= STOP_MS) stops.set({ [key]: (mine = { ...mine, late: true }) });
        await wait(LOOK_MS);
      }
    } finally {
      if (stops.get()[key] === mine) stops.set({ [key]: undefined });
    }
    void settle(at);
  }

  return {
    /** What `sending`, `queue`, `draft` and `files` read of. */
    words: written.now,
    sending, queue, liveIn,
    /** What the turn that runs there does with a message, null where none runs, or none is known yet. */
    async running(at: Place) {
      const id = (await liveIn(at))?.requestId;
      return id ? runOf(at, id) : null;
    },
    stops: stops as Reads<Readonly<Record<string, Stopping | undefined>>>,
    stopping: (at: Place) => stops.get()[keyOf(at)],
    draft: (at: Place) => read<string>(at, "draft") ?? "",
    write: (at: Place, words: string) => void put(at, "draft", words || undefined),
    /** What goes with the draft. */
    files, attach,
    /** How many lots are being read for the draft, which goes with none of them missing. */
    reads: reads as Reads<Readonly<Record<string, number>>>,
    reading: (at: Place) => (reads.get()[keyOf(at)] ?? 0) > 0,
    async read(at: Place, work: () => Promise<void>) {
      const key = keyOf(at);
      const more = (by: number) => reads.set((now) => ({ [key]: (now[key] ?? 0) + by }));
      more(1);
      try {
        await work();
      } finally {
        more(-1);
      }
    },
    /** Sends it, by `row` where a turn runs. */
    post(at: Place, text: string, row?: Row, more: With & Beside = {}) {
      const m: Message = { id: newSend(), text, at: now(), ...(row ? { via: { row, by: "click" } } : {}), ...more };
      if (row === "when-done" || row === "stop-and-send") {
        inQueue(at, (all) => { if (row === "when-done") all.items.push(m); else { all.items.unshift(m); all.now = true; } });
        if (row === "stop-and-send") return stopTurn(at);
        void drain(at);
      } else {
        void putSending(at, [...sending(at), { ...m, state: "waits" }]);
        void pump(at);
      }
    },
    stop: stopTurn,
    /** One that was asked outside the box, and its machine stopped with a question. */
    hold: (at: Place, text: string, { message, body }: Refused, more: With = {}) => void putSending(at, [...sending(at), { id: newSend(), text, at: now(), ...more, state: "stopped", why: message, asks: body }]),
    /** Ends the making of the room a message waits for: it is stopped then, with its question. */
    async stopRoom(at: Place) {
      const m = sending(at).find(({ room }) => room);
      if (m) void change(at, m.id, { room: undefined });
      await tell(at, `${root(at)}/compact/stop`, { method: "POST", again: {} });
    },
    /** One that stopped goes again, by what the person chose. */
    again(at: Place, id: string, more: With = {}) {
      void change(at, id, { ...ANEW, ...more, at: now(), state: "waits" });
      void pump(at);
    },
    /** Takes one back that did not go. Null for one that did, or may have. */
    take(at: Place, id: string): Message | null {
      const one = sending(at).find((m) => m.id === id && (m.state === "stopped" || (m.state === "waits" && !m.maybe))) ?? queue(at).items.find((m) => m.id === id);
      if (!one) return null;
      if ("state" in one) void change(at, id, null).then(() => pump(at));
      else inQueue(at, (all) => { all.items = all.items.filter((m) => m.id !== id); });
      return one;
    },
    /** Takes one back that the turn has and did not read yet. */
    async back(at: Place, run: string, note: string) {
      try {
        await tell(at, `/runs/${encodeURIComponent(run)}/steer/${encodeURIComponent(note)}`, { method: "DELETE", again: {} });
      } catch (why) {
        // It was taken back already, by a try whose answer was lost.
        if (!(why instanceof Refused) || why.status !== 409 || !(await dropped(at, run, note).catch(() => false))) throw why;
      }
      void putSending(at, sending(at).filter((m) => m.run !== run || m.note !== note));
    },
    /** Puts one of those that wait in another's place. */
    move: (at: Place, id: string, to: number) => inQueue(at, ({ items }) => {
      const from = items.findIndex((m) => m.id === id);
      if (from >= 0) items.splice(to, 0, ...items.splice(from, 1));
    }),
    /** The next of those that wait goes, whatever held them. */
    goOn(at: Place) {
      inQueue(at, (all) => void Object.assign(all, { paused: false, why: null, said: "", on: now() }));
      void drain(at);
    },
    /** One of those that wait goes now: into the turn that runs, where one does. */
    goNow(at: Place, id: string) {
      const m = queue(at).items.find((one) => one.id === id);
      if (!m) return;
      inQueue(at, (all) => { all.items = all.items.filter((one) => one.id !== id); });
      void putSending(at, [...sending(at), { ...m, at: now(), via: { row: "queue-next-step", by: "click" }, state: "waits" }]);
      void pump(at);
    },
    /** Its chat shows these by itself now. */
    shown(at: Place, ids: ReadonlySet<string>) {
      const left = sending(at).filter(({ id }) => !ids.has(id));
      if (left.length < sending(at).length) void putSending(at, left);
    },
    close() {
      stop();
      clearInterval(tick);
      for (const timer of timers.values()) clearTimeout(timer);
    },
  };
}
export type Outbox = ReturnType<typeof createOutbox>;
