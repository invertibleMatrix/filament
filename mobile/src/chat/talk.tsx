// What the open chat's next message runs on, and what a press in the composer's sheets changes of it.
import { createContext, use, useMemo, type ReactNode } from "react";
import type { Done } from "../acts/acts";
import type { Place } from "../acts/changes";
import type { How } from "../acts/room";
import type { Change } from "../acts/settings";
import type { Book, Card, Family, Mode, Picks, RuleRow, Setup, Tuning } from "../composer/setup";
import type { Facts } from "../composer/types";
import { useStore, type Reads } from "../store/store";
import type { OpenChat } from "./open";
import type { State } from "./state";

export type Talk = {
  setup: Setup;
  /** What it could run on instead; null until its machine said. */
  picks: Picks | null;
  /** The same as its machine lists it. */
  book: Book;
  /** Why that, or its settings, is not known, "" while it is asked for. */
  why: string;
};
/** What only the chat's own machine can do. Each says for itself how it went. */
export type TalkActs = {
  /** Asks its machine anew for what the sheets show. */
  look: () => void;
  tune: (want: Tuning, changed: keyof Tuning) => void;
  /** Its own tuning given back. */
  untune: () => void;
  /** Null gives it back to what stands without the chat's own: so do the two after it. */
  mode: (mode: Mode | null) => void;
  model: (family: Family | null) => void;
  card: (card: Card | null) => void;
  forget: (rule: RuleRow) => void;
  /** Something done to it by its machine: what came of it is said, and what it changed read again. Whether it was done. */
  run: (done: Promise<Done>) => Promise<boolean>;
  /** Any other of its settings. */
  set: (change: Change) => void;
  /** Room in what it holds: at the next step of a turn of Filament's own agent, once the turn that runs was stopped, or now. */
  compact: (how?: How) => void;
  /** As its running turn's next step begins; at once, and how, where that turn is over by now. */
  compactAtStep: (how: How) => void;
  stopAndCompact: () => void;
  uncompact: (compaction: number) => void;
  /** Its coding agent starts a new session. */
  afresh: () => void;
  /** How many tokens its model's window takes, null to take that back. */
  window: (tokens: number | null) => void;
  /** One of the composer's buttons that opens nothing here yet. */
  ask: (what: "add" | "changes" | "place") => void;
};
type Open = { place: Place; /** What is read of it, null while none is open. */ chat: OpenChat | null; talk: Reads<Talk>; state: Reads<State>; facts: Reads<Facts>; acts: TalkActs };
const Current = createContext<Open | null>(null);

export function TalkProvider({ place, chat, talk, state, facts, acts, children }: Open & { children: ReactNode }) {
  const open = useMemo(() => ({ place, chat, talk, state, facts, acts }), [place, chat, talk, state, facts, acts]);
  return <Current value={open}>{children}</Current>;
}

export function useTalk() {
  const open = use(Current);
  if (!open) throw new Error("No open chat around this");
  return open;
}
export const useTalks = <P,>(pick: (now: Talk) => P) => useStore(useTalk().talk, pick);
export const useStands = <P,>(pick: (now: State) => P) => useStore(useTalk().state, pick);
export const useFacts = <P,>(pick: (now: Facts) => P) => useStore(useTalk().facts, pick);
