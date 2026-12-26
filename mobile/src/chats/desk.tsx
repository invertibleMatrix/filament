// What the lists stand on: the chats of every machine, what this phone has open of them, and what a press does.
import { createContext, use, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { sessionAge } from "../../../src/ui/harness/lib/labels/threads.js";
import { derive, useStore, type Store } from "../store/store";
import { barLines, keepLines, type Line } from "./lines";
import type { Desk, View } from "./types";

/** What only the chat's own machine can do. Each says for itself how it went. */
export type Acts = {
  pin: (chat: string, on: boolean) => void;
  archive: (chat: string) => void;
  unread: (chat: string) => void;
  clearDone: () => void;
  /** An item of a menu that asks for more first: a name, a machine, a yes. */
  ask: (what: string, about: string) => void;
};
type Lists = { desk: Store<Desk>; view: Store<View>; lines: ReturnType<typeof derive<Line[]>>; acts: Acts };
const Current = createContext<Lists | null>(null);

export function ListsProvider({ desk, view, acts, children }: { desk: Store<Desk>; view: Store<View>; acts: Acts; children: ReactNode }) {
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

const without = (list: readonly string[], key: string) => list.filter((x) => x !== key);
const turned = (list: readonly string[], key: string) => (list.includes(key) ? without(list, key) : [...list, key]);
export const foldThreads = (view: Store<View>, chat: string) => view.set((v) => ({ open: turned(v.open, chat) }));
export const foldProject = (view: Store<View>, project: string) => view.set((v) => ({ projects: turned(v.projects, project) }));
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
/** "now", "12m", "3d": as the desktop's left bar says it. */
export function useAge(at: number) {
  const read = () => (at ? sessionAge(new Date(at).toISOString()) : "");
  return useSyncExternalStore(onTick, read, read);
}
