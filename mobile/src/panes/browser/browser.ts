// A chat's browser on the phone: how its machine says it stands, its page live, and what the person does there. It holds
// no more than the one page that shows it needs, from its opening to its end. Who may use the page when is the desktop's
// rule (lib/browser-words.js), and its machine's.
import { CLICK_MS, drives, VIEW_ONLY_BROWSER_WORDS } from "../../../../src/ui/harness/lib/browser-words.js";
import { Refused, type Send } from "../../acts/send";
import type { Place } from "../../acts/changes";
import { createStore, type Reads } from "../../store/store";
import type { Line } from "../../wire/line";
import type { Input } from "./keys";
import type { Size } from "./look";

/** How often it is asked how the browser stands. The page itself comes live. */
const LOOK_MS = 1500;
/** The wheel turns this often, and no oftener. */
const WHEEL_MS = 33;
/** Presses this near one another count on, in the page's points: a finger is no mouse. */
const CLICK_NEAR = 24;
/** The machine draws the page as fine as its picture may be: the screen is finer still. */
const SHARP = 3;
/** What the phone decodes a video in: H.264 alone. */
const FILM = ["avc1.640033", "avc1.42e033"];
const LEFT = { button: "left" } as const;

export type Tab = { id: string; url: string; title?: string; shown: boolean; busy?: unknown; fit?: boolean; size?: Size; droveAt?: number; by?: string };
/** The browser as `GET /sessions/:id/browser` says it. */
export type Stands = { available: boolean; tabs: Tab[]; taken: boolean; takenAt?: number | null; hand?: boolean; sites: string[]; busy: { words: string; by?: string } | null };
export type Now = {
  st: Stands | null;
  /** Why there is no newer word of it. */
  why: string;
  /** The key its page comes by, "" while none is asked for, and why none comes. */
  cast: string; on: boolean; off: string;
  /** What is drawn: the tab, and its page's own size. */
  drawn: ({ tab: string } & Size) | null;
  /** The last picture, where the phone draws none by itself. */
  picture: string;
  /** The field that takes what is written, as the page said it after a press: "" for none. `n`: which press. */
  field: { kind: string; n: number };
  /** How often the person pressed a page that is not theirs to press now. */
  kept: number;
};
export type Browser = ReturnType<typeof createBrowser>;

export function createBrowser({ place: { machine, chain }, line, send, working, draws, now: clock = Date.now }: {
  place: Place; line: () => Pick<Line, "cast" | "machine"> | undefined; send: Send;
  /** Whether the chat's agents are at work. */
  working: () => boolean;
  /** Whether the phone draws the cast itself. */
  draws: boolean; now?: () => number;
}) {
  const path = `/sessions/${encodeURIComponent(chain)}/browser`;
  const viewOnly = line()?.machine().scope !== "full";
  const now = createStore<Now>({ st: null, why: viewOnly ? VIEW_ONLY_BROWSER_WORDS : "", cast: "", on: false, off: "", drawn: null, picture: "", field: { kind: "", n: 0 }, kept: 0 });
  const shownTab = () => now.get().st?.tabs.find(({ shown }) => shown) ?? null;
  /** When this phone took the browser, by its machine's clock: that hold it gives back as it leaves, and no other. */
  let mine: number | null = null;
  let cast: ReturnType<Line["cast"]> | null = null;
  let each: ReturnType<typeof setInterval> | undefined;
  let round = 0;
  let asks = false;

  /** What it says counts unless something was done meanwhile, whose own answer is newer. */
  async function look() {
    // One that is slow to answer is not asked again over it.
    if (asks) return;
    asks = true;
    const asked = round;
    await send(machine, path, { again: {} }).then(
      ({ said }) => { if (asked === round) now.set({ st: said, why: "" }); },
      (why: Error) => { if (asked === round) now.set({ why: why.message }); },
    );
    asks = false;
  }
  const giveBack = () => {
    if (mine === null) return;
    void act({ act: "give", at: mine });
    mine = null;
  };
  /** An act of the person's on the browser. → why it was not done, "" where it was */
  async function act(what: { act: string } & Record<string, unknown>): Promise<string> {
    const asked = ++round;
    const before = now.get().st?.taken;
    try {
      const { said } = await send(machine, path, { method: "POST", body: what });
      // A computer of before says nothing of whose hold it is.
      if (what.act === "take" && (said?.took ?? !before)) {
        mine = said.state?.takenAt ?? null;
        // Left before the answer came.
        if (!each) giveBack();
      } else if (what.act === "give") mine = null;
      if (asked === round && said?.state) now.set({ st: said.state, why: "" });
      return "";
    } catch (why) {
      void look();
      return why instanceof Refused ? why.message : String(why);
    }
  }

  /** Whether what the person does reaches the page: it is there, as it stands, and no agent works on it. */
  const yours = () => {
    const { st, on, drawn } = now.get();
    return !viewOnly && !!st && on && !!drawn && drawn.tab === shownTab()?.id && !drives(st, working(), clock());
  };
  /** → whether all of it left the phone */
  const say = (...inputs: Input[]) => inputs.map((one) => cast?.input(one) ?? false).every(Boolean);
  const mouse = (type: string, at: { x: number; y: number }, more: object = {}): Input => ({ kind: "mouse", type, ...at, modifiers: 0, ...more });
  /** A press on a page that is an agent's now says so. */
  const may = () => {
    if (yours()) return true;
    if (now.get().on) now.set(({ kept }) => ({ kept: kept + 1 }));
    return false;
  };

  let last = { at: -Infinity, x: 0, y: 0, count: 0 };
  let down: { x: number; y: number } | null = null;
  let turned: { x: number; y: number; at: { x: number; y: number } } | null = null;
  let wheel: ReturnType<typeof setTimeout> | undefined;
  let wheeled = -Infinity;
  function turn() {
    wheel = undefined;
    const by = turned;
    turned = null;
    if (!by || !yours()) return;
    wheeled = clock();
    say(mouse("mouseWheel", by.at, { deltaX: Math.round(by.x), deltaY: Math.round(by.y) }));
  }

  return {
    now: now as Reads<Now>,
    viewOnly,
    shownTab,
    act,
    /** From here on it is looked at, and its page comes live. */
    start() {
      if (viewOnly || each) return;
      void look();
      each = setInterval(() => void look(), LOOK_MS);
      cast = line()?.cast(chain, {
        state: ({ on, why = "" }) => now.set({ on, off: on ? "" : why }),
        frame: ({ tab, width, height, data }) => now.set({ drawn: { tab, width, height }, picture: `data:image/jpeg;base64,${data}` }),
        field: (kind) => now.set(({ field }) => ({ field: { kind, n: field.n + 1 } })),
        // It is an agent's again, which the phone has not heard yet.
        refused() {
          now.set(({ kept }) => ({ kept: kept + 1 }));
          void look();
        },
      }, { video: draws ? FILM : [], sharp: SHARP }) ?? null;
      now.set({ cast: cast?.key ?? "" });
    },
    /** It is out of sight. What this phone took for itself goes back to the agent. */
    stop() {
      clearInterval(each);
      clearTimeout(wheel);
      each = undefined;
      round++;
      if (down) say(mouse("mouseReleased", down, { ...LEFT, clickCount: 1 }));
      down = null;
      cast?.stop();
      cast = null;
      now.set({ cast: "", on: false, drawn: null, picture: "" });
      giveBack();
    },
    /** What the phone's own view of the cast says. */
    shown: (drawn: { tab: string } & Size) => now.set({ drawn }),
    seen: (seq: number) => cast?.seen(seq),
    lost: (why: "broke" | "cut") => cast?.again(why === "broke" ? [] : undefined),

    /** A finger pressed the page at its point. */
    tap(at: { x: number; y: number }) {
      if (!may()) return false;
      const t = clock();
      const again = t - last.at < CLICK_MS && Math.hypot(at.x - last.x, at.y - last.y) < CLICK_NEAR;
      last = { at: t, ...at, count: again ? Math.min(3, last.count + 1) : 1 };
      const how = { ...LEFT, clickCount: last.count };
      say(mouse("mouseMoved", at), mouse("mousePressed", at, { ...how, buttons: 1 }), mouse("mouseReleased", at, how));
      return true;
    },
    /** One held: the button goes down, and up where it leaves. */
    press(at: { x: number; y: number }) {
      if (!may()) return false;
      down = at;
      say(mouse("mouseMoved", at), mouse("mousePressed", at, { ...LEFT, buttons: 1, clickCount: 1 }));
      return true;
    },
    drag(at: { x: number; y: number }) {
      if (!down) return;
      down = at;
      say(mouse("mouseMoved", at, { ...LEFT, buttons: 1 }));
    },
    release() {
      if (down) say(mouse("mouseReleased", down, { ...LEFT, clickCount: 1 }));
      down = null;
    },
    /** The page scrolls by so much, in its points, where the finger is. */
    scroll(by: { x: number; y: number }, at: { x: number; y: number }) {
      if (!yours() || (!by.x && !by.y)) return;
      turned = { x: (turned?.x ?? 0) + by.x, y: (turned?.y ?? 0) + by.y, at };
      if (wheel) return;
      const wait = WHEEL_MS - (clock() - wheeled);
      if (wait <= 0) turn();
      else wheel = setTimeout(turn, wait);
    },
    /** What was written. → whether the page was told of it */
    write: (inputs: Input[]) => !inputs.length || (may() && say(...inputs)),
  };
}
