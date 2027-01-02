// What the lists stand on: the chats of every machine, what this phone has open of them, and what a press does.
import { createContext, use, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { GestureResponderEvent } from "react-native";
import { comeBackInShort, type ComeBack } from "../../../src/ui/harness/lib/come-back.js";
import { sessionAge } from "../../../src/ui/harness/lib/labels.js";
import type { About, ProjectAt } from "../acts/acts";
import type { Place } from "../acts/changes";
import type { Asked } from "../composer/agents";
import type { Piece } from "../composer/attach";
import type { Answer, Ask, Permission, Secret } from "../asks/ask";
import type { WorkerPreview } from "../../../src/ui/harness/lib/worker-ways.js";
import type { Offer, OfferAnswer } from "../asks/offer";
import type { Where } from "../panes/artifact/made";
import { derive, useStore, type Reads, type Store } from "../store/store";
import { barLines, keepLines, type Line } from "./lines";
import type { Desk, View } from "./types";

/** What only the chat's own machine can do. Each says for itself how it went. */
export type Acts = {
  about: (chat: Place) => About;
  pin: (chat: string, on: boolean) => void;
  archive: (chat: string) => void;
  unread: (chat: string) => void;
  /** Those given, or every one Now has. */
  clearDone: (chats?: readonly Place[]) => void;
  /** Something that failed, a chat or an agent of one, waits for nobody any more. */
  seen: (chat: Place, agent: string | null) => void;
  /** One of a chat's agents, on a page of its own. */
  agent: (chat: Place, agent: string) => void;
  /** All of its agents, those that are done too. */
  agents: (chat: Place) => void;
  /** Asks saved agents, each by itself, and shows them. What they were not asked is put back in the chat's box. */
  askSaved: (chat: Place, asked: Asked, files: readonly Piece[]) => Promise<void>;
  /** An artifact of a machine's, whole; `made`: where in which chat. */
  artifact: (machine: string, name: string, made?: Where) => void;
  /** A chat's browser, live. */
  browser: (chat: Place) => void;
  /** What is uncommitted where its agents write. */
  changes: (chat: Place) => void;
  /** Puts words into a chat's box, under what stands there, and goes to them: the person sends. */
  write: (chat: Place, words: string, between?: string) => void;
  /** Its plan, as it moves. */
  plan: (chat: Place) => void;
  /** The chats its agents started. */
  threads: (chat: Place) => void;
  /** The terminals of its machine, a new one in its folder. */
  terminal: (chat: Place) => void;
  /** The files of its folder, and what its agents wrote outside git. */
  files: (chat: Place) => void;
  /** A drawing of a chat's, whole. */
  drawing: (made: Where, title: string) => void;
  /** `lifts`: its chat, which only read, may change files from here on. */
  answer: (ask: Ask, answer: Answer, lifts?: boolean) => void;
  /** A yes, and one to every call like it. */
  always: (ask: Permission) => void;
  /** Fails with why where it was not kept. */
  keep: (ask: Secret, value: string) => Promise<void>;
  /** Why that came to nothing, null where it did not. */
  offer: (offer: Offer, how: OfferAnswer) => Promise<Error | null>;
  /** How long it waits yet, in ms: null for one that waits for the person alone. */
  left: (offer: Offer) => Promise<number | null>;
  /** What its machine says of a held sub-agent on that model, before it starts there. */
  worker: (offer: Offer, model: string) => Promise<WorkerPreview>;
  /** The message whose turn failed, sent again: over once that is done, or came to nothing. */
  again: (chat: Place, turn: number) => Promise<void>;
  /** …on another account of its machine's, which the chat is on from here. `went`: what that is called once it did. */
  goOn: (chat: Place, turn: number, to: { upstream: string; name: string; went: string }) => Promise<void>;
  /** Spends a credit of an account's on its plan. Whether the plan has room again. */
  reset: (machine: string, upstream: string) => Promise<boolean>;
  /** A second chat from the end of one of its turns: asks how, first. */
  forkAt: (chat: string, turn: number) => void;
  /** Puts words on the phone's clipboard, and says what they were. */
  copy: (words: string, what: string) => void;
  /** A project of the lists, as each machine shown that has it does. */
  projects: (project: string) => ProjectAt[];
  /** An item of its menu, on one of them. */
  inProject: (what: string, at: ProjectAt) => void;
  /** An item of a menu that asks for more first: a name, a machine, a yes. Or a page: `chat`, by its key, `search`, `settings`, `library`. */
  ask: (what: string, about: string) => void;
};
type Lists = { desk: Reads<Desk>; view: Store<View>; lines: ReturnType<typeof derive<Line[]>>; acts: Acts };
const Current = createContext<Lists | null>(null);

export function ListsProvider({ desk, view, acts, children }: { desk: Reads<Desk>; view: Store<View>; acts: Acts; children: ReactNode }) {
  const lists = useMemo(() => ({ desk, view, acts, lines: derive<Line[]>([desk, view], (was) => keepLines(was, barLines(desk.get(), view.get()))) }), [desk, view, acts]);
  return <Current value={lists}>{children}</Current>;
}

export function useLists() {
  const lists = use(Current);
  if (!lists) throw new Error("No lists around this");
  return lists;
}
export const useDesk = <P,>(pick: (now: Desk) => P) => useStore(useLists().desk, pick);
export const useView = <P,>(pick: (now: View) => P) => useStore(useLists().view, pick);

/** From one touch to the fling it began: the list is let go of between them only once none came. */
const LET_GO_MS = 90;
/** The longest a fling goes on. */
const FLING_MS = 5_000;
/**
 * Holds a list's rows where they are while a finger is on them, or they fly from one. `touch` is for what the list
 * stands in, `scroll` for what scrolls it.
 */
export function useHands(rows: { hold: (on: boolean) => void }) {
  const hands = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const until = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => rows.hold(false), ms);
    };
    const on = () => {
      clearTimeout(timer);
      rows.hold(true);
    };
    const off = () => until(LET_GO_MS);
    const flung = () => {
      rows.hold(true);
      until(FLING_MS);
    };
    return {
      touch: {
        onTouchStart: on,
        /** A finger went, and another may be on it still. */
        onTouchEnd: ({ nativeEvent }: GestureResponderEvent) => { if (!nativeEvent.touches.length) off(); },
        onTouchCancel: off,
      },
      // On Android the touch is said to be over as the drag begins.
      scroll: { onScrollBeginDrag: on, onScrollEndDrag: off, onMomentumScrollBegin: flung, onMomentumScrollEnd: off },
      leave() {
        clearTimeout(timer);
        rows.hold(false);
      },
    };
  }, [rows]);
  useEffect(() => hands.leave, [hands]);
  return hands;
}

const turned = (list: readonly string[], key: string) => (list.includes(key) ? list.filter((x) => x !== key) : [...list, key]);
export const foldThreads = (view: Store<View>, chat: string) => view.set((v) => ({ open: turned(v.open, chat) }));
export const foldFinished = (view: Store<View>, chat: string) => view.set((v) => ({ finished: turned(v.finished, chat) }));
export const foldProject = (view: Store<View>, project: string, open: boolean) => view.set((v) => ({ projects: { ...v.projects, [project]: open } }));
export const showOlder = (view: Store<View>, project: string, rows: number) => view.set((v) => ({ older: { ...v.older, [project]: rows } }));
export const foldNow = (view: Store<View>) => view.set((v) => ({ nowOpen: !v.nowOpen }));

// One clock for every age, once a quarter of a minute. A row is drawn again when its own word changes.
const EVERY = 15_000;
const ticks = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
function onTick(tick: () => void) {
  ticks.add(tick);
  timer ??= setInterval(() => { for (const each of [...ticks]) each(); }, EVERY);
  return () => {
    ticks.delete(tick);
    if (ticks.size) return;
    clearInterval(timer);
    timer = undefined;
  };
}
const time = () => Math.floor(Date.now() / EVERY) * EVERY;
/** The time by that clock. */
export const clock: Reads<number> = { get: time, subscribe: onTick };
export const useNow = () => useSyncExternalStore(onTick, time, time);
/** "now", "12m", "3d", or "in 18m" for one whose agent comes back by itself: as the desktop's left bar says it. */
export function useAge(at: number, due?: ComeBack) {
  const read = () => (due ? comeBackInShort(due, Date.now()) : at ? sessionAge(new Date(at).toISOString()) : "");
  return useSyncExternalStore(onTick, read, read);
}
