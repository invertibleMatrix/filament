// What the open chat's next message runs on, and what a press in the composer's sheets changes of it.
import { createContext, use, useMemo, type ReactNode } from "react";
import type { Place } from "../acts/changes";
import type { Book, Card, Family, Mode, Picks, RuleRow, Setup, Tuning } from "../composer/setup";
import type { Facts } from "../composer/types";
import { useStore, type Reads } from "../store/store";

export type Talk = {
  setup: Setup;
  facts: Facts;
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
  /** One of the composer's buttons that opens nothing here yet. */
  ask: (what: "add" | "changes" | "place") => void;
};
type Open = { place: Place; talk: Reads<Talk>; acts: TalkActs };
const Current = createContext<Open | null>(null);

export function TalkProvider({ place, talk, acts, children }: Open & { children: ReactNode }) {
  const open = useMemo(() => ({ place, talk, acts }), [place, talk, acts]);
  return <Current value={open}>{children}</Current>;
}

export function useTalk() {
  const open = use(Current);
  if (!open) throw new Error("No open chat around this");
  return open;
}
export const useTalks = <P,>(pick: (now: Talk) => P) => useStore(useTalk().talk, pick);
