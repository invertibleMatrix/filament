// One terminal of a machine's on the phone: its stream, what the page that draws it is told of it, and what the person
// writes. It is looked at in the size its shell has, and takes the phone's own once the person writes in it, as a
// window of the desktop's does (src/ui/harness/lib/xterm.js). Its program runs on whoever looks.
import { createStore, type Reads } from "../../store/store";
import type { Line } from "../../wire/line";
import type { Modes } from "./keys";
import { saidIn, type PageSaid, type Told } from "./page";

/** A terminal as its machine lists it. */
export type Row = { id: string; cwd: string; title: string; createdAt: number; exited: boolean; exitCode: number | null };
export type Now = Modes & {
  /** `away`: its machine is not reached now, and it comes back by itself. `over`: its program ended, or it was closed. */
  stands: "joining" | "live" | "away" | "over";
  /** Its size is this phone's. */
  mine: boolean;
};
export type Ears = { tap: () => void; hold: (at: { x: number; y: number }) => void; read: (text: string) => void };
export type Terminal = ReturnType<typeof createTerminal>;

/** What waits to be drawn goes over this only where a program prints faster than the phone draws: the newest of it is kept. */
const MOST = 1_000_000;
const KEPT = 256_000;
const newest = (out: string) => (out.length > MOST ? `\x1b[0m${out.slice(out.indexOf("\n", out.length - KEPT) + 1)}` : out);
const LATEST_MS = 15_000;
/** As the desktop's view says it. */
const ENDED = "\r\n\x1b[90m[Process exited]\x1b[0m\r\n";

/** `tell`: says words to the page. `mine`: this phone opened it. */
export function createTerminal({ id, line, tell, ears, mine }: { id: string; line: () => Pick<Line, "stream" | "standing"> | undefined; tell: (words: string) => void; ears: Ears; mine: boolean }) {
  const now = createStore<Now>({ stands: "joining", mine, app: false, whole: false });
  let stream: ReturnType<Line["stream"]> | null = null;
  let begun = false;
  let up = false;
  /** The page draws what it was told last. */
  let draws = false;
  let waits: Told[] = [];
  let fails = 0;
  let again: ReturnType<typeof setTimeout> | undefined;
  let unhear = () => {};
  /** The sizes this phone gave it, whose echoes are on their way. */
  let gave: string[] = [];

  function flush() {
    if (!up || draws || !waits.length) return;
    draws = true;
    const all = waits;
    waits = [];
    tell(JSON.stringify({ all }));
  }
  function put(one: Told) {
    const last = waits.at(-1);
    if ("out" in one && last && "out" in last) waits[waits.length - 1] = { out: newest(last.out + one.out) };
    else waits.push(one);
    flush();
  }
  function take() {
    now.set({ mine: true });
    put({ mine: true });
  }
  function over() {
    now.set({ stands: "over" });
    stream?.close();
    stream = null;
  }
  function hear(said: any, first: boolean) {
    // A computer of before this says no size: it is given the phone's, as a window of the desktop's gives its own.
    if (first && said.t !== "s" && !now.get().mine) take();
    if (said.t === "s") {
      const size = `${said.c}x${said.r}`;
      const echo = gave.indexOf(size);
      if (echo >= 0) return void gave.splice(0, echo + 1);
      // The first is what it had: one that is this phone's is given its size again by the page.
      if (first && now.get().mine) return;
      now.set({ mine: false });
      put({ size: [said.c, said.r] });
    } else if (said.t === "w") put({ windows: { backend: said.backend, buildNumber: said.buildNumber } });
    else if (said.t === "b") put({ back: said.d });
    else if (said.t === "o") put({ out: said.d });
    else if (said.t === "x") {
      put({ out: ENDED });
      over();
    }
  }
  function open() {
    clearTimeout(again);
    const there = line();
    if (stream || !up || !begun || !there || now.get().stands === "over") return;
    let first = true;
    gave = [];
    stream = there.stream(`/api/terminal/${encodeURIComponent(id)}/stream`, {
      open() {
        fails = 0;
        now.set({ stands: "live" });
        put({ fresh: true });
        if (now.get().mine) put({ mine: true });
      },
      said(text) {
        let said: any;
        try {
          said = JSON.parse(text);
        } catch {
          return;
        }
        hear(said, first);
        first = false;
      },
      end(_why, status) {
        stream = null;
        // Its machine has no such terminal: it was closed there.
        if (status === 404) return over();
        now.set({ stands: "away" });
        again = setTimeout(open, Math.min(LATEST_MS, 1000 * 2 ** fails++));
      },
    });
  }

  return {
    now: now as Reads<Now>,
    start() {
      begun = true;
      const { standing } = line() ?? {};
      let was = standing?.get().state;
      unhear = standing?.subscribe(() => {
        const { state } = standing.get();
        if (state === was) return;
        was = state;
        if (state === "live") return open();
        // What it goes by is gone, and it with that: it may take long to say so.
        if (state !== "off" || !stream) return;
        stream.close();
        stream = null;
        now.set({ stands: "away" });
      }) ?? unhear;
      open();
    },
    stop() {
      begun = false;
      clearTimeout(again);
      unhear();
      stream?.close();
      stream = null;
    },
    /** What the page says. */
    heard(words: string) {
      const said: PageSaid = saidIn(words);
      if (said.up) {
        up = true;
        draws = false;
        waits = [];
        // Another page: what was drawn went with the one before.
        stream?.close();
        stream = null;
        if (now.get().stands !== "over") open();
      }
      if (said.did) {
        draws = false;
        flush();
      }
      if (said.in) stream?.say({ t: "i", d: said.in });
      if (said.size && now.get().mine) {
        const [c, r] = said.size;
        gave.push(`${c}x${r}`);
        stream?.say({ t: "r", c, r });
      }
      if (typeof said.app === "boolean") now.set({ app: said.app, whole: !!said.whole });
      if (said.tap) ears.tap();
      if (said.hold) ears.hold({ x: said.hold[0], y: said.hold[1] });
      if (typeof said.read === "string") ears.read(said.read);
    },
    /** What the person writes. → whether it left the phone */
    write(bytes: string): boolean {
      if (!stream || now.get().stands !== "live") return false;
      if (!now.get().mine) take();
      if (bytes) {
        stream.say({ t: "i", d: bytes });
        put({ end: true });
      }
      return true;
    },
    put,
  };
}
