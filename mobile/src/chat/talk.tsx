// The open chat as its page draws it: what was said, what its next message runs on, and what a press does.
import { createContext, use, useMemo, type ReactNode } from "react";
import type { Choice, Facts, Opens, Setup, Source } from "../composer/types";
import { useStore, type Store } from "../store/store";
import type { Live } from "../words/live";
import type { Place } from "../words/places";

/** `live`: an answer that is written now; its words are there until it ends. */
export type Said = { id: string; mine?: boolean; words: string; note?: string; live?: Live };
export type Talk = {
  said: readonly Said[];
  draft: string;
  setup: Setup;
  facts: Facts;
  sources: readonly Source[];
  /** What takes over where its plan runs out. */
  fallback?: string;
};
/** What only the chat's own machine can do. Each says for itself how it went. */
export type TalkActs = {
  tune: (change: Partial<Pick<Setup, "mode" | "level" | "fast" | "window">>) => void;
  pick: (choice: Choice) => void;
  send: (words: string) => void;
  stop: () => void;
  /** A link in an answer was pressed. */
  open: (place: Place) => void;
  /** One of the composer's buttons whose sheet is not the composer's own. */
  ask: (what: Opens | "fallback" | "panes") => void;
};
type Open = { talk: Store<Talk>; acts: TalkActs };
const Current = createContext<Open | null>(null);

export function TalkProvider({ talk, acts, children }: Open & { children: ReactNode }) {
  const open = useMemo(() => ({ talk, acts }), [talk, acts]);
  return <Current value={open}>{children}</Current>;
}

export function useTalk() {
  const open = use(Current);
  if (!open) throw new Error("No open chat around this");
  return open;
}
export const useTalks = <P,>(pick: (now: Talk) => P) => useStore(useTalk().talk, pick);
