// One machine's live line. A single socket carries all the app follows there: the feed of its chats, the runs on screen,
// a chat's browser, and the calls that answer over time. The line finds the way that reaches the machine, notices when it
// is gone, and comes back by itself with each part asked again from where it stood. Nobody above it knows of sockets.
// What the socket says and takes is written at the head of ../../../src/http/admin/run-socket.js.
import type { Ask, Fault, Machine, Reply, SocketEvent, Transport } from "../../modules/filament-transport";
import { NAME_SLOT } from "../../../src/ui/harness/lib/artifacts.js";
import { createStore, type Reads } from "../store/store";

const SOCKET = "/api/runs/socket";
/** The machine says a word every 15 s. After two missed it is asked whether it is there. */
const QUIET_MS = 31_000;
/** Heard this lately, it is there. */
const HEARD_MS = 20_000;
/** How long it may take to say so. */
const ANSWER_MS = 2_500;
/** A way that has not answered yet is given this start on the next. */
const NEXT_WAY_MS = 400;
/** The waits between tries, in seconds, each spread so that many phones do not come at once. */
const WAITS = [1, 2, 4, 8, 15, 30];
/** A line that held this long was good: once lost, it is opened again at once. */
const HELD_MS = 5_000;
/** How long a call waits for a line that is being opened. */
const JOIN_MS = 10_000;
/** Out of sight, the line is kept this long: a glance at another app does not cost it. */
const REST_MS = 10_000;
/** A phone left untouched for this long as the app goes out of sight locked itself: nobody was reading. */
const LOCKED_MS = 25_000;
/** The most one message carries: a larger call goes as a request of its own. */
const CARRIED = 8 * 1024 * 1024;
/** How long a turn that goes so may take to be taken: what it carries is on its way first. */
const HEAD_MS = 10 * 60_000;
/** Said by a machine that does not let the phone in any more, and by nothing else. */
const STRANGER = "x-filament-stranger";
export const saysOut = (reply: Pick<Reply, "status" | "headers">) => reply.status === 403 && reply.headers[STRANGER] === "1";
/** Of these, nothing had reached the machine. */
const UNSENT: ReadonlySet<string> = new Set(["unreachable", "trust"]);
/** The phone has no token to come in with: trying again changes nothing. */
const KEYLESS: ReadonlySet<string> = new Set(["locked", "unknown"]);

export type Standing = {
  state: "live" | "joining" | "off";
  /** When it came to be so. */
  since: number;
  /** Why it is not live, where one knows. */
  why: Fault | "refused" | "closed" | null;
  /** The address it goes by. */
  way: string | null;
  /** The machine said that it lets this phone in no more. */
  out: boolean;
};
/** Why a call came to nothing, with the connection's own word for it as `code`. */
export class Lost extends Error {
  constructor(readonly code: Fault) {
    super(code);
  }
}
/** `end` is the last word: the run's own status, or null where the machine holds no such run. */
export type RunEars = { frame: (data: any) => void; end: (status: string | null) => void };
export type News = { version: string; whole: boolean; rows: ({ id: string } & Record<string, any>)[]; gone: string[] };
/** `none`: this machine keeps no feed for the phone. */
export type FeedEars = { news: (news: News) => void; none: () => void };
export type CastEars = {
  state: (at: { on: boolean; tab: string | null; why?: string }) => void;
  /** Told where the phone draws none by itself (`CastView`). */
  frame: (frame: { tab: string; seq: number; data: string; width: number; height: number; way?: string }) => void;
  /** After a press of this phone's: the kind of field that takes what is written now, "" for none. */
  field: (kind: string) => void;
  refused: (why: string) => void;
};
/** A socket of one's own (`stream`). `end` comes once, however it ends; `status`: the machine's, where it opened none. */
export type StreamEars = { open: () => void; said: (text: string) => void; end: (why: Standing["why"] & string, status: number) => void };
/** `carries`: files whose bytes the body carries (`Ask`). `head`: a good answer is over with its head. */
export type Call = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal } & Pick<Ask, "carries" | "head">;
export type Answer = { status: number; headers: Record<string, string>; body: string };
/** The answer as it comes. With `text` its body is handed over piece by piece, and not kept. */
export type CallEars = { head?: (status: number, headers: Record<string, string>) => void; text?: (piece: string) => void };
/** Who writes a chat: this phone, or the window named. */
export type Writing = { chainId: string | null; you: boolean; writer: string | null; where: { name?: string } | null };

/** What the socket carries, by key: how it is asked for, and what hears of it. A call has `cut`, and is not asked twice. */
type Part = { ask: () => object; hear: (said: any) => void; cut?: (why: Fault) => void };

let names = 0;
const run = Math.random().toString(36).slice(2, 8);
/** A name of its own for each socket, request and part, also over a reload of the app's script. */
const name = () => `${run}-${++names}`;

/**
 * @param tab the phone's name among the machine's open windows
 * @param touchedAt when the person last touched the app
 */
export function createLine(transport: Transport, first: Machine, tab: string, touchedAt: () => number) {
  const standing = createStore<Standing>({ state: "off", since: Date.now(), why: null, way: null, out: false });
  const parts = new Map<string, Part>();
  const waiting = new Set<(live: boolean) => void>();
  let machine = first;
  /** The way that last reached it, tried first. */
  let best: string | undefined = first.origins[0];
  let live: string | null = null;
  let liveAt = 0;
  let heardAt = 0;
  let carries = true;
  /** The sockets being opened, each with its way. */
  const tries = new Map<string, string>();
  let ways: string[] = [];
  let triedAt = 0;
  let fails = 0;
  let resting = false;
  let shut = false;
  let nextWay: Timer;
  let again: Timer;
  let quiet: Timer;
  let rest: Timer;

  const stand = (now: Partial<Standing>) => standing.set((was) => ({ ...now, ...(now.state && now.state !== was.state ? { since: Date.now() } : {}) }));
  const settled = (up: boolean) => {
    for (const tell of [...waiting]) tell(up);
  };
  /** `unsaid`: the socket did not take it, so the machine never heard it. */
  /** → whether there was a socket to say it on */
  const say = (message: object, unsaid?: () => void) => {
    const id = live;
    if (!id) return false;
    transport.send(id, JSON.stringify(message)).catch(() => {
      unsaid?.();
      if (id === live) lose("cut");
    });
    return true;
  };

  function open() {
    clearTimeout(again);
    if (live || tries.size || resting || shut || machine.locked || standing.get().out) return;
    triedAt = Date.now();
    ways = [...new Set([best, ...machine.origins])].filter((way) => way !== undefined);
    stand({ state: "joining" });
    tryNext();
  }
  function tryNext() {
    clearTimeout(nextWay);
    const origin = ways.shift();
    if (!origin) return;
    const id = name();
    tries.set(id, origin);
    if (ways.length) nextWay = setTimeout(tryNext, NEXT_WAY_MS);
    transport.connect(id, machine.id, origin, SOCKET).catch((e) => ended(id, codeOf(e), 0));
  }
  function stopTrying() {
    clearTimeout(nextWay);
    clearTimeout(again);
    const left = [...tries.keys()];
    tries.clear();
    ways = [];
    for (const id of left) void transport.cancel(id).catch(() => {});
  }
  function opened(id: string) {
    const way = tries.get(id);
    if (!way) return;
    tries.delete(id);
    stopTrying();
    [live, best, liveAt] = [id, way, Date.now()];
    heard();
    stand({ state: "live", why: null, way });
    say({ op: "here", key: "here" });
    if (machine.scope === "full") say({ op: "tab", key: "tab", tab });
    for (const part of parts.values()) say(part.ask());
    settled(true);
  }
  function ended(id: string, why: Standing["why"] & string, status: number) {
    if (id === live) return lose(why, true);
    if (!tries.delete(id)) return;
    if (status === 403) void askWhetherOut();
    if (ways.length) return tryNext();
    if (tries.size) return;
    stand({ state: "off", why, way: null });
    settled(false);
    if (!KEYLESS.has(why)) later();
  }
  function later() {
    if (resting || shut || standing.get().out) return;
    const wait = WAITS[Math.min(fails++, WAITS.length - 1)]! * 1000;
    again = setTimeout(open, wait * (0.7 + 0.6 * Math.random()));
  }
  /** The line is gone, and the calls under way on it with it. What was followed waits for the next. */
  function lose(why: Standing["why"] & string, over = false) {
    const id = live;
    if (!id) return;
    live = null;
    clearTimeout(quiet);
    if (!over) void transport.cancel(id).catch(() => {});
    if (Date.now() - liveAt >= HELD_MS) fails = 0;
    stand({ state: "off", why, way: null });
    for (const [key, part] of [...parts]) if (part.cut && parts.delete(key)) part.cut("cut");
    if (!fails) {
      fails = 1;
      // What waits to be asked waits on for this one.
      return open();
    }
    settled(false);
    later();
  }
  function heard() {
    heardAt = Date.now();
    clearTimeout(quiet);
    quiet = setTimeout(ask, QUIET_MS);
  }
  /** Asks the machine whether it is there: any word of its is a yes, and none in time ends the line. */
  function ask() {
    const id = live;
    if (!id) return;
    clearTimeout(quiet);
    quiet = setTimeout(() => { if (id === live) lose("late"); }, ANSWER_MS);
    say({ op: "here", key: "here" });
  }

  /** The sockets beside the line's own, by their ids. */
  const streams = new Map<string, StreamEars>();
  const streamed = (id: string, why: Standing["why"] & string, status: number) => {
    const ears = streams.get(id);
    if (streams.delete(id)) ears!.end(why, status);
  };

  const events = transport.addListener("socket", (event: SocketEvent) => {
    const stream = streams.get(event.id);
    if (stream) return "end" in event ? streamed(event.id, event.end, event.status) : "open" in event ? stream.open() : "text" in event ? stream.said(event.text) : undefined;
    if ("end" in event) return ended(event.id, event.end, event.status);
    if ("open" in event) return opened(event.id);
    if (event.id !== live) return;
    heard();
    settled(true);
    if ("frames" in event) return;
    let said: any;
    try {
      said = JSON.parse(event.text);
    } catch {
      return;
    }
    if (said.over) return lose("closed");
    if (said.key === "here") carries = said.here === true;
    else if (said.key === "tab") { if (said.tab) sight(false); }
    else parts.get(said.key)?.hear(said);
  });

  /** Whether the machine can be asked something now: at once where it was heard lately, else once it says so. */
  function ready(): Promise<boolean> {
    if (live && Date.now() - heardAt < HEARD_MS) return Promise.resolve(true);
    if (live) ask();
    else open();
    if (standing.get().state === "off") return Promise.resolve(false);
    return new Promise((done) => {
      const tell = (up: boolean) => {
        clearTimeout(limit);
        waiting.delete(tell);
        done(up);
      };
      const limit = setTimeout(tell, JOIN_MS, false);
      waiting.add(tell);
    });
  }
  function begin(key: string, part: Part) {
    parts.set(key, part);
    say(part.ask(), () => { if (part.cut && parts.delete(key)) part.cut("unreachable"); });
    return () => { if (parts.delete(key)) say({ op: "stop", key }); };
  }
  /** Asks again for what the machine could not read just now, later each time. */
  function retry(key: string, times: number) {
    setTimeout(() => {
      const part = parts.get(key);
      if (part && live) say(part.ask());
    }, Math.min(15_000, 1000 * 2 ** times));
  }

  /**
   * The machine alone can say that the phone is let in no more: by this answer, asked or not. One to a call made as the
   * `device` of a pairing that another has replaced since says nothing of this one. Answered after all, it is let in.
   */
  function readOut(reply: Pick<Reply, "status" | "headers">, device: string) {
    if (device !== machine.device) return;
    if (reply.status === 200 && standing.get().out) {
      stand({ out: false, why: null });
      return open();
    }
    if (!saysOut(reply)) return;
    stopTrying();
    stand({ state: "off", why: "refused", way: null, out: true });
    lose("refused");
    settled(false);
  }
  const askWhetherOut = () => request("/api/remote/me").catch(() => {});

  /** Asks by the way the line has, then by the others where nothing had left the phone. */
  async function byWay<T>(ask: (origin: string, id: string) => Promise<T>, signal?: AbortSignal): Promise<T> {
    let fault = new Lost("unreachable");
    for (const origin of new Set([standing.get().way ?? best, ...machine.origins])) {
      if (!origin) continue;
      if (signal?.aborted) throw new Lost("cancelled");
      const id = name();
      const stop = () => void transport.cancel(id).catch(() => {});
      signal?.addEventListener("abort", stop);
      try {
        return await ask(origin, id);
      } catch (e) {
        fault = new Lost(codeOf(e));
        if (!UNSENT.has(fault.code)) break;
      } finally {
        signal?.removeEventListener("abort", stop);
      }
    }
    throw fault;
  }
  /** A short question. */
  const request = (path: string, { signal, ...ask }: Call & Pick<Ask, "limit" | "file"> = {}): Promise<Reply> => byWay(async (origin, id) => {
    const { device } = machine;
    const reply = await transport.request(id, machine.id, { ...ask, origin, path, headers: { "x-filament-tab": tab, ...ask.headers } });
    if (!live) best = origin;
    readOut(reply, device);
    return reply;
  }, signal);

  /** Where it shows its artifacts, as it says it on each way, with `NAME_SLOT` for one's name. */
  const shows = new Map<string, string>();
  /** Where an artifact is shown from now, with its pass; `v`: an old version of it. `url` null: it is not, and `status`, 0 where it shows none on that way. */
  const page = (artifact: string, v?: number) => byWay(async (origin, id) => {
    if (!shows.has(origin)) {
      const { body } = await transport.request(id, machine.id, { origin, path: "/api/state", headers: { "x-filament-tab": tab } });
      const at: unknown = JSON.parse(body)?.artifacts?.page;
      if (typeof at !== "string" || !at.startsWith("https://")) return { url: null, status: 0 };
      shows.set(origin, at);
    }
    try {
      return await transport.page(id, machine.id, origin, `${shows.get(origin)!.replace(NAME_SLOT, artifact)}${v ? `_filament/v/${v}/` : ""}`);
    } catch (e) {
      // It may show them elsewhere by now.
      shows.delete(origin);
      throw e;
    }
  });

  /**
   * A call that answers over time: a turn, a compaction. Lost with `cut` it may have been done, and is never sent twice
   * here. Lost with `unreachable` nothing left the phone.
   */
  async function call(path: string, { method = "POST", headers = {}, body, signal, carries: files, head }: Call = {}, ears: CallEars = {}): Promise<Answer> {
    if (signal?.aborted) throw new Lost("cancelled");
    const up = await ready();
    if (signal?.aborted) throw new Lost("cancelled");
    if (!up) throw new Lost("unreachable");
    if (!carries || files || (body?.length ?? 0) > CARRIED) {
      const reply = await request(path, { method, headers, body, signal, ...(files ? { carries: files } : {}), ...(head ? { head, limit: HEAD_MS } : { limit: 0 }) });
      ears.head?.(reply.status, reply.headers);
      ears.text?.(reply.body);
      return { ...reply, body: ears.text ? "" : reply.body };
    }
    const { device } = machine;
    return new Promise((done, fail) => {
      const key = name();
      const answer: Answer = { status: 0, headers: {}, body: "" };
      const over = () => {
        signal?.removeEventListener("abort", stop);
        if (resting) restSoon();
      };
      const end = begin(key, {
        ask: () => ({ op: "ask", key, method, path, headers: { "x-filament-tab": tab, ...headers }, body: body ?? null }),
        hear(said) {
          if (said.head) {
            Object.assign(answer, { status: said.head.status, headers: said.head.headers });
            ears.head?.(answer.status, answer.headers);
          } else if (typeof said.text === "string") {
            if (ears.text) ears.text(said.text);
            else answer.body += said.text;
          } else if (said.end || said.cut) {
            parts.delete(key);
            over();
            if (said.cut) return fail(new Lost("cut"));
            readOut(answer, device);
            done(answer);
          }
        },
        cut(why) {
          over();
          fail(new Lost(why));
        },
      });
      const stop = () => {
        end();
        over();
        fail(new Lost("cancelled"));
      };
      signal?.addEventListener("abort", stop);
    });
  }

  let chat: string | null | undefined;
  /** When the chat the machine was last told of was left for another, 0 while it is the one shown. */
  let leftAt = 0;
  let restedFor = 0;
  let saying: Promise<unknown> = Promise.resolve();
  /**
   * Tells the machine which chat the person has before them, whether it is in sight and how long ago they were last at
   * it (`awayMs`), so that one which ends its work unseen is marked so. `leftMs`: how long ago they left the one before.
   */
  function sight(peek: boolean, take = false): Promise<Writing | null> {
    const said = saying.then(async () => {
      if (!live || chat === undefined || machine.scope !== "full") return null;
      const id = chat;
      const at = resting ? { hidden: true, awayMs: restedFor } : { awayMs: Date.now() - touchedAt() };
      const body = JSON.stringify({ chainId: id, ...(take ? { take } : peek ? { peek } : {}), ...at, ...(leftAt ? { leftMs: Date.now() - leftAt } : {}) });
      const answer = await call("/api/tabs/open", { method: "PUT", headers: { "content-type": "application/json" }, body });
      if (id === chat) leftAt = 0;
      return answer.status === 200 ? (JSON.parse(answer.body) as Writing) : null;
    }).catch(() => null);
    saying = said;
    return said;
  }

  /** Out of sight the line ends, once no call is under way on it. */
  function restSoon() {
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (!resting || [...parts.values()].some((part) => part.cut)) return;
      stopTrying();
      lose("cancelled");
      stand({ state: "off", why: null, way: null });
      settled(false);
    }, REST_MS);
  }

  const line = {
    id: machine.id,
    machine: () => machine,
    standing: standing as Reads<Standing>,
    /** The machine as it is known now, its ways among it. */
    known(now: Machine) {
      const paired = now.device !== machine.device || now.locked !== machine.locked;
      machine = now;
      if (best && !now.origins.includes(best)) best = now.origins[0];
      if (paired) {
        fails = 0;
        stand({ out: false, why: null });
      }
      open();
    },
    /** The phone woke, or its network changed: what is kept open may lead nowhere. */
    wake() {
      if (live) return ask();
      if (tries.size && Date.now() - triedAt < 1000) return;
      stopTrying();
      fails = 0;
      open();
    },
    /** The app went out of sight, or came back. */
    rest(on: boolean) {
      if (on === resting) return;
      resting = on;
      const idle = Date.now() - touchedAt();
      restedFor = idle < LOCKED_MS ? 0 : idle;
      if (live) void sight(true);
      clearTimeout(rest);
      if (on) restSoon();
      else line.wake();
    },
    /** The chat on screen, or none. `take`: the person writes in it here, whichever window did before. */
    show(id: string | null, take = false) {
      if (chat === undefined && id === null) return Promise.resolve(null);
      if (chat && chat !== id) leftAt ||= Date.now();
      chat = id;
      return sight(false, take);
    },
    /** Every row of the machine's chats, or those that moved since `version`; then each that moves. */
    feed(version: string | null, ears: FeedEars) {
      const key = name();
      let at = version;
      let times = 0;
      return begin(key, {
        ask: () => ({ op: "feed", key, since: at }),
        hear(said) {
          if (said.feed) {
            times = 0;
            at = said.feed.version;
            ears.news(said.feed);
          } else if (said.missing) {
            parts.delete(key);
            ears.none();
          } else if (said.failed) retry(key, times++);
        },
      });
    },
    /** A run's events after `since`, each once; with its words as they are written, whole again after each break. */
    follow(run: string, { since = 0, words = false }, ears: RunEars) {
      const key = name();
      let at = since;
      let times = 0;
      const end = (status: string | null) => {
        parts.delete(key);
        ears.end(status);
      };
      return begin(key, {
        ask: () => ({ op: "follow", key, run, since: at, words }),
        hear(said) {
          if (said.data) {
            times = 0;
            if (said.data.type === "ended") return end(String(said.data.status));
            if (said.data.n > at) at = said.data.n;
            ears.frame(said.data);
          } else if (said.missing || said.end) end(null);
          else if (said.failed) retry(key, times++);
        },
      });
    },
    /** A chat's browser as it is painted there. `input` is the person's click or key: one that finds no line is dropped. */
    /** A chat's browser, live. `video`: what it may come as a video in; `sharp`: how many times finer than the page's points. */
    cast(chain: string, ears: CastEars, { video, sharp }: { video: readonly string[]; sharp: number }) {
      // What shows its frames goes by this alone: another machine cannot guess it.
      const key = `${name()}-${Math.random().toString(36).slice(2)}`;
      let times = 0;
      let takes = video;
      const ask = () => ({ op: "cast", key, chain, video: takes, sharp, fields: true });
      const stop = begin(key, {
        ask,
        hear(said) {
          if (said.frame) ears.frame(said.frame);
          else if (said.cast) ears.state(said.cast);
          else if (typeof said.field === "string") ears.field(said.field);
          else if (said.refused) ears.refused(String(said.refused));
          else if (said.failed) retry(key, times++);
        },
      });
      return {
        key, stop,
        input: (input: Record<string, unknown>) => say({ op: "input", key, input }),
        /** The piece of a video that was drawn last. */
        seen: (seq: number) => say({ op: "seen", key, seq }),
        /** From its beginning, and as `video` from here on where it is given. */
        again(video = takes) {
          takes = video;
          say(ask());
        },
      };
    },
    /** A socket of its own at that path, for what never stops: a terminal. It goes by the line's way, and comes back by nothing but a new one. */
    stream(path: string, ears: StreamEars) {
      const id = name();
      streams.set(id, ears);
      void ready().then((up) => {
        const { way } = standing.get();
        if (!streams.has(id)) return;
        if (!up || !way) return streamed(id, "unreachable", 0);
        transport.connect(id, machine.id, way, path).catch((e) => streamed(id, codeOf(e), 0));
      });
      return {
        say(message: object) { transport.send(id, JSON.stringify(message)).catch(() => streamed(id, "cut", 0)); },
        close() { if (streams.delete(id)) void transport.cancel(id).catch(() => {}); },
      };
    },
    request,
    page,
    call,
    close() {
      shut = true;
      stopTrying();
      lose("cancelled");
      settled(false);
      clearTimeout(rest);
      events.remove();
    },
  };
  return line;
}

export type Line = ReturnType<typeof createLine>;
type Timer = ReturnType<typeof setTimeout> | undefined;
const codeOf = (e: any): Fault => (typeof e?.code === "string" ? e.code : "unreachable") as Fault;
