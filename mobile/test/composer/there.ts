// A chat on a machine that takes its messages as Filament does (src/http/admin/sessions.js, runs.js): one name is one
// message, whichever way it comes; a turn holds the chat; a note goes into the run that reads it, or is left unread.
import { movedBy } from "../../src/chat/open";
import { pieces } from "./pieces";
import { Refused, type Send } from "../../src/acts/send";
import { createOutbox } from "../../src/composer/outbox";
import type { Feed } from "../../src/store/feeds";
import { createStore } from "../../src/store/store";
import { createWritten } from "../../src/store/written";
import type { Words } from "../../src/store/disk";
import { feedOf } from "../chats/given";

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
export const C = { machine: "pc", chain: "c" };
type Turn = { n: number; said: string; sends: string[]; by: "open" | "done" | "stopped" | "error"; endedAt?: number; headers?: any; body?: any; carries?: any };
type Note = { id: string; text: string; read: boolean; body: any };

export const phone = pieces();
export function there({ run = {} }: { run?: Record<string, unknown> } = {}) {
  const turns: Turn[] = [];
  const runs = new Map<string, { notes: Note[]; dropped: string[]; over: boolean }>();
  const names = new Map<string, object>();
  const has = {
    away: false, /** The next answer to this is lost, though it was heard. */ lose: "",
    /** What stops the next turn before it goes. */ refuse: null as null | { status: number; body: any },
    /** What it says as it is asked for room, one after another: a refusal, or null for room that is made. */ room: [] as ({ status: number; body: any } | null)[],
    /** Whose turn runs. */ window: "harness", paused: null as unknown,
    /** What runs as it is asked to stop goes on. */ deaf: false,
    /** How long an answer takes: it is that of the machine the chat was on then. */ slow: 0,
    /** Called as a note is about to be taken. */ before: null as null | (() => void),
  };
  const asked: string[] = [];
  /** What was asked of the machine it is not on. */
  const went: string[] = [];
  /** The machine the chat is on now, since when, what each last said of it, and whether that is all the phone hears. */
  const stands = { on: "pc", at: 0, said: { mac: feedOf([]) } as Record<string, Feed>, quiet: false };
  const disk = new Map<string, Words>();
  let moves = 0;
  const feeds = createStore<{ by: Record<string, Feed> }>({ by: {} });
  const say = () => {
    if (stands.quiet) return;
    stands.said[stands.on] = { ...feedOf([{ id: "chat:c", chain: "c", when: ++moves }, ...(live() ? [{ id: "now:chat:c", chain: "c", group: "working" }] : [])]), current: !has.away };
    feeds.set({ by: { ...stands.said } });
  };
  const live = () => { const last = turns.at(-1); return last?.by === "open" ? last : null; };
  const no = (status: number, body: any) => { throw new Refused(body.error ?? "No.", status, body); };

  function begin(said: string, more: Partial<Turn> = {}) {
    const n = more.n ?? turns.length + 1;
    turns[n - 1] = { n, said, sends: [], by: "open", ...more };
    runs.set(`r${n}`, { notes: [], dropped: [], over: false });
    say();
    return n;
  }
  function end(by: Turn["by"] = "done") {
    const last = live()!;
    runs.get(`r${last.n}`)!.over = true;
    last.by = by;
    last.endedAt = Date.now();
    say();
  }
  function answer(path: string, method: string, { body = {}, headers, carries }: any): unknown {
    const [, id = ""] = /^\/runs\/([^/?]+)/.exec(path) ?? [];
    const at = runs.get(id);
    if (path.endsWith("/live-state")) return { live: live() && { window: has.window, ...(has.window === "harness" ? {} : { own: true }), requestId: `r${live()!.n}` } };
    if (path.includes("/transcript")) return { paused: has.paused, turns: turns.slice(-1).map(({ n, by, endedAt = 0 }) => ({ n, turnId: n, open: by === "open" || by === "error", facts: by === "error" ? { error: "It broke" } : {}, ...(by === "stopped" ? { stopped: { by: "you" } } : {}), user: { role: "user", content: "" }, final: by === "open" ? null : { role: "assistant", content: "" }, requestIds: [`r${n}`], endedAt })) };
    if (path.endsWith("/compact/stop")) return {};
    if (method === "DELETE") {
      const note = at!.notes.findIndex((one) => path.endsWith(`/${one.id}`));
      if (note < 0 || at!.notes[note]!.read) no(409, { error: "that message no longer waits: the agent has it, or it was taken back" });
      at!.dropped.push(at!.notes.splice(note, 1)[0]!.id);
      return {};
    }
    if (path.endsWith("/compact")) {
      const said = has.room.shift();
      if (said) no(said.status, said.body);
      return {};
    }
    if (path.endsWith("/stop")) return !live() || (has.deaf && !body.force) ? {} : (setTimeout(end, 100, "stopped"), {});
    if (path.endsWith("/turns")) {
      if (names.has(body.sendId)) no(409, { sent: true, ...names.get(body.sendId) });
      if (live()) no(409, { holder: { window: has.window }, error: "A turn runs in this chat" });
      const { refuse } = has;
      has.refuse = null;
      if (refuse) no(refuse.status, refuse.body);
      const n = begin(body.content[0]?.text ?? body.content, { sends: [body.sendId], headers, body, carries });
      names.set(body.sendId, { turn: n });
      return { turn: n, run: `r${n}` };
    }
    if (path.endsWith("/steer") && method === "POST") {
      has.before?.();
      if (names.has(body.sendId)) return { again: true, ...names.get(body.sendId) };
      if (!at || at.over) no(409, { error: "no loop is running for this run" });
      const note = { id: `s${at!.notes.length + 1}`, text: body.text, read: false, body };
      at!.notes.push(note);
      names.set(body.sendId, { run: id, message: { id: note.id } });
      return { message: { id: note.id } };
    }
    if (path.includes("/events")) return { events: [...at!.dropped.map((id) => ({ type: "steer-drop", ids: [id] })), ...(at!.over ? [{ type: "steer-unread", ids: at!.notes.filter(({ read }) => !read).map((note) => note.id) }] : [])] };
    if (at) return { run: { kind: "harness", endedAt: at.over ? 1 : null, events: 1, meta: run } };
    return no(404, { error: "no such run" });
  }
  const send: Send = async (machine, path, ask = {}) => {
    const { method = "GET" } = ask;
    if (method !== "GET") asked.push(`${method} ${path}`);
    if (machine !== stands.on) went.push(`${method} ${path}`);
    const { on } = stands;
    if (has.slow) await wait(has.slow);
    await null;
    if (has.away) throw new Refused("PC does not answer.", 0, null, "unreachable");
    const said = answer(path, method, ask);
    if (has.lose && path.endsWith(has.lose)) {
      has.lose = "";
      throw new Refused("PC was lost before it answered.", 0, null, "cut");
    }
    return { at: has.slow ? on : stands.on, said };
  };
  /** The app from its start, with what it wrote down before. */
  const app = () => createOutbox({
    written: createWritten({ whole: true, words: [...disk.values()], write: async (all) => { for (const one of all) { const key = `${one.machine} ${one.chat} ${one.kind}`; if (one.value === undefined) disk.delete(key); else disk.set(key, structuredClone(one)); } } } as any),
    send, feeds, moved: movedBy, pieces: phone.here,
  });
  say();
  return {
    has, asked, went, turns, begin, end, app, say, disk,
    /**
     * The chat goes on on that machine. The phone hears it of both; of neither (`unheard`); or of one of them, where the one
     * it left is off (`silent`) or the one it goes to is (`behind`): that one's word is what it was.
     */
    move(to: string, heard: "" | "unheard" | "silent" | "behind" = "") {
      const from = stands.on;
      stands.on = to;
      // Its turns go with it, and the names of what was sent; the runs' logs stay where they ran.
      runs.clear();
      if (heard === "unheard") return void (stands.quiet = true);
      if (heard === "silent") stands.said[from] = { ...stands.said[from]!, current: false };
      else stands.said[from] = feedOf([{ id: "chat:c", chain: "c", away: { standing: "given", to: { id: to.toUpperCase() }, at: ++stands.at } }]);
      if (heard !== "behind") return say();
      stands.said[to] = { ...stands.said[to]!, current: false };
      feeds.set({ by: { ...stands.said } });
    },
    /** A row beside its chat's comes or goes, on the machine it is on. */
    row: (id: string, stood: boolean) => feeds.set(({ by }) => ({ by: { ...by, [stands.on]: { ...by[stands.on]!, rows: { ...by[stands.on]!.rows, [id]: stood ? { id, chain: "c" } : undefined } as any } } })),
    notes: (n = turns.length) => runs.get(`r${n}`)!.notes,
    /** The agent reads what it was sent. */
    read: () => { for (const note of runs.get(`r${turns.length}`)!.notes) note.read = true; },
    away(is: boolean) { has.away = is; say(); },
  };
}
