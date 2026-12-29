// What the lists stand on: the chats of every machine, what this phone has open of them, and what a press does.
import { createContext, use, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { GestureResponderEvent } from "react-native";
import { comeBackInShort, type ComeBack } from "../../../src/ui/harness/lib/come-back.js";
import { sessionAge } from "../../../src/ui/harness/lib/labels.js";
import type { About, ProjectAt } from "../acts/acts";
import { derive, useStore, type Reads, type Store } from "../store/store";
import { barLines, keepLines, type Line } from "./lines";
import type { Chat, Desk, View } from "./types";

/** What only the chat's own machine can do. Each says for itself how it went. */
export type Acts = {
  about: (chat: Pick<Chat, "machine" | "chain">) => About;
  pin: (chat: string, on: boolean) => void;
  archive: (chat: string) => void;
  unread: (chat: string) => void;
  clearDone: () => void;
  /** A project of the lists, as each machine shown that has it does. */
  projects: (project: string) => ProjectAt[];
  /** An item of its menu, on one of them. */
  inProject: (what: string, at: ProjectAt) => void;
  /** An item of a menu that asks for more first: a name, a machine, a yes. */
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
/** Holds the list's rows where they are while a finger is on them, or they fly from one. */
export function useHands() {
  const { lines } = useLists();
  const hands = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const until = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => lines.hold(false), ms);
    };
    return {
      on() {
        clearTimeout(timer);
        lines.hold(true);
      },
      flung() {
        lines.hold(true);
        until(FLING_MS);
      },
      off: () => until(LET_GO_MS),
      /** A finger went, and another may be on it still. */
      lifted: ({ nativeEvent }: GestureResponderEvent) => { if (!nativeEvent.touches.length) until(LET_GO_MS); },
      leave() {
        clearTimeout(timer);
        lines.hold(false);
      },
    };
  }, [lines]);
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
/** "now", "12m", "3d", or "in 18m" for one whose agent comes back by itself: as the desktop's left bar says it. */
export function useAge(at: number, due?: ComeBack) {
  const read = () => (due ? comeBackInShort(due, Date.now()) : at ? sessionAge(new Date(at).toISOString()) : "");
  return useSyncExternalStore(onTick, read, read);
}
