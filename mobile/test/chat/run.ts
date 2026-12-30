// A run that goes on, as its machine tells it to whoever follows (src/http/admin/run-socket.js, services/live-words.js), on
// the phone's own line, which can be cut after any word. And a turn that is made up: the same one for the same seed.
import { createLiveWords, wordsFrames } from "../../../src/services/live-words.js";
import { createLine } from "../../src/wire/line";
import { PC, played } from "../wire/machine";
import { call, there, turn, type Event } from "./there";

export const RUN = "r9";
/** One thing a run does: an event of its log, a piece of what it writes, or the end of a model's call. */
export type Did = Event | { word: "text" | "thinking"; text: string } | "stop";

export function runs({ before = 3 } = {}) {
  const wire = played();
  const words = createLiveWords();
  /** The run under way, and the tries of its turn before it. */
  let id = RUN;
  let tried: { log: Event[]; said: any[] }[] = [];
  let told: any[] = [];
  const log: Event[] = [];
  const follows = new Map<string, () => void>();
  /** How many frames come through before the line is cut. */
  let left = Infinity;
  let status: string | null = null;
  const say = (said: object) => {
    wire.play.say(said);
    if (--left > 0) return;
    left = Infinity;
    follows.clear();
    wire.play.cut();
  };
  const asked: any[] = [];
  function follow({ key, run, since }: { key: string; run: string; since: number }) {
    asked.push({ run, since });
    if (run !== id || !started) return say({ key, missing: true });
    const data = (frame: object) => say({ key, data: frame });
    let last = since;
    data({ type: "hello", run: { id, events: log.length }, gap: null });
    const frames = wordsFrames({ blocks: () => words.blocks(run), open: () => words.open(run), write: data });
    frames.start();
    const event = (one: any) => { if (one.n > last) data({ ...one, n: (last = one.n) }); };
    log.forEach(event);
    if (status) return data({ type: "ended", status });
    const leave = [words.follow(run, frames.piece)];
    heard.add(event);
    follows.set(key, () => { leave[0]!(); heard.delete(event); });
    ends.set(key, () => data({ type: "ended", status }));
  }
  const heard = new Set<(event: any) => void>();
  const ends = new Map<string, () => void>();
  let started = true;
  wire.play.hear = (message) => void Promise.resolve().then(() => {
    const { op, key } = message;
    if (op === "here") say({ key, here: true });
    if (op === "tab") say({ key, tab: true });
    if (op === "follow") follow(message);
    if (op === "stop") {
      follows.get(key)?.();
      follows.delete(key);
      ends.delete(key);
    }
  });
  const line = createLine(wire.transport, PC, "phone", () => Date.now());
  line.known(PC);
  const past = Array.from({ length: before }, (_, i) => turn(i + 1, { workCount: 0, tally: null }));
  let open = { n: before + 1, turnId: before + 1, user: { role: "user", content: [{ type: "text", text: "Go on" }] }, open: true, requestIds: [RUN], startedAt: Date.now() };
  const live = () => ({ live: { window: "harness", requestId: id, startedAt: open.startedAt } });
  const made = there({ turns: [...past, open], rest: live(), line });
  function begins() {
    words.start(id);
    made.answers[`/api/runs/${id}/events`] = (path: string) => {
      const at = new URL(path, "https://c").searchParams;
      return { events: log.filter((one: any) => one.n > Number(at.get("since"))).slice(0, Number(at.get("limit"))) };
    };
  }
  begins();
  /** What its messages said and called, one for each round. */
  const messagesOf = ({ log, said }: (typeof tried)[number]) => {
    const rounds = log.filter((one) => one.type === "round-start") as any[];
    return rounds.map(({ round, blocksBefore }, i) => {
      const calls = log.filter((one: any) => one.type === "tool-start" && one.round === round) as any[];
      return {
        role: "assistant",
        content: [
          ...said.slice(blocksBefore, rounds[i + 1]?.blocksBefore).map(({ type, text }) => (type === "text" ? { type, text } : { type, thinking: text })),
          ...calls.map((one) => ({ type: "tool_use", id: one.id, name: one.name, input: {} })),
        ],
        ...(calls.length ? { tools: calls.map((one) => ({ id: one.id, name: one.name, card: one.card, result: "kept", resultChars: 4 })) } : {}),
      };
    });
  };
  made.answers["/api/sessions/c/live-state"] = () => ({ live: status ? null : made.has.rest.live });
  return {
    ...made, wire, line, log, asked, words,
    /** Its machine holds no such run until it is told to. */
    holds: (on: boolean) => { started = on; },
    cutAfter: (frames: number) => { left = frames; },
    cut: () => { left = 1; say({ key: "here", here: true }); },
    does(did: Did) {
      if (did === "stop") return words.endBlock(id);
      if ("word" in did) return words.piece(id, did.word as "text", (did as { text: string }).text);
      const event = { ts: Date.now(), ...did, n: log.length + 1 };
      if (event.type === "round-start") Object.assign(event, { blocksBefore: words.blocks(id).length });
      log.push(event);
      for (const tell of [...heard]) tell(event);
    },
    /** It ends, and its chat says how: its work a message for each of its rounds, and its answer, which may be another than it said last. */
    ends(as = "done", answer?: string) {
      status = as;
      const failed = as === "error";
      told = words.blocks(id);
      const tries = [...tried, { log, said: told }];
      const messages = tries.flatMap(messagesOf);
      const own = failed || answer !== undefined ? null : messages.pop();
      const final = failed ? null : own ?? { role: "assistant", content: [{ type: "text", text: answer }] };
      const calls = tries.flatMap((one) => one.log.filter((one) => one.type === "tool-start")) as any[];
      const { n } = open;
      made.has.turns = [...past, {
        ...open, open: failed || undefined, final, run: true, endedAt: Date.now(), workCount: messages.length, tally: { calls: calls.length, legs: new Set(calls.map((one) => one.round)).size },
        facts: { model: "claude-opus-5-6", upstream: "anthropic", ...(failed ? { error: "The provider said no" } : {}) },
      }];
      made.has.rest = {};
      made.has.version++;
      made.answers[`/api/sessions/c/turns/${n}/work`] = { n, from: 0, next: null, total: messages.length, work: messages };
      words.end(id);
      for (const [key, tell] of [...ends]) if (follows.has(key)) tell();
      follows.clear();
      ends.clear();
    },
    /** Another run begins: of the turn that failed, tried again in its place, or of the chat's next one. */
    begins(name: string, again = false) {
      const last = made.has.turns.at(-1);
      if (again) {
        tried = [...tried, { log: [...log], said: told }];
      } else {
        past.push(last);
        tried = [];
      }
      log.length = 0;
      status = null;
      id = name;
      open = again ? { ...last, final: undefined, facts: undefined, requestIds: [...last.requestIds, name] } : { ...open, n: open.n + 1, turnId: open.n + 1, requestIds: [name], startedAt: Date.now() };
      made.has.turns = [...past, open];
      made.has.rest = live();
      begins();
      made.moved(Date.now());
    },
    over() {
      made.chats.close();
      line.close();
    },
  };
}

/** Numbers that are the same ones for the same seed. */
export function random(seed: number) {
  let at = seed >>> 0;
  return () => {
    at = (at + 0x6d2b79f5) | 0;
    let t = Math.imul(at ^ (at >>> 15), 1 | at);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = "the ship steers from one place so a thumb can feed it the same two numbers **as keys do** and\n\nnothing else has to know".split(" ");
/** What a turn of so many rounds does, in order, to its answer. */
export function turnOf(rounds: number, seed = 1): Did[] {
  const roll = random(seed);
  const chance = (part: number) => roll() < part;
  const did: Did[] = [{ type: "run-start", kind: "agent" }];
  const write = (word: "text" | "thinking", lead: string) => {
    const many = 2 + Math.floor(roll() * 8);
    did.push({ word, text: lead });
    for (let i = 0; i < many; i++) did.push({ word, text: ` ${WORDS[Math.floor(roll() * WORDS.length)]}` });
  };
  for (let round = 1; round <= rounds; round++) {
    const tell = (...events: Event[]) => did.push(...events.map((event) => ({ round, ...event })));
    tell({ type: "turn-state", to: "planning" }, { type: "round-start" });
    if (chance(0.5)) write("thinking", `Thought ${round}`);
    if (chance(0.6)) write("text", `Round ${round}`);
    did.push("stop");
    tell({ type: "turn-state", to: "acting", why: "2 tool calls" });
    for (let i = 0; i < 1 + Math.floor(roll() * 3); i++) {
      const id = `c${round}.${i}`;
      const [start, end] = call(id, ["Bash", "Read", "Edit"][Math.floor(roll() * 3)]!, { subject: `thing ${id}` }, { preview: `done ${id}` });
      tell(start!, ...Array.from({ length: Math.floor(roll() * 4) }, (_, k) => ({ type: "tool-output", id, text: `line ${k}\n` })), end!);
    }
    if (chance(0.15)) tell({ type: "compaction", trigger: "auto", before: 100_000, after: 20_000 });
    if (chance(0.2)) tell({ type: "steer", id: `s${round}`, kind: "note", text: `And ${round}`, at: round }, { type: "steer-read", ids: [`s${round}`] });
  }
  did.push({ type: "round-start", round: rounds + 1 });
  write("text", "It is done:");
  did.push("stop", { type: "run-end", status: "done" });
  return did;
}
