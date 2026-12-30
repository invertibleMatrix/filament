// What the open chat's next message runs on, and what a press on one of the composer's buttons picks of it.
import { createContext, use, useMemo, type ReactNode } from "react";
import type { Choice, Facts, Opens, Setup, Source } from "../composer/types";
import { useStore, type Reads } from "../store/store";

export type Talk = {
  setup: Setup;
  facts: Facts;
  /** What it could run on instead. Empty while the phone cannot say: nothing is picked then. */
  sources: readonly Source[];
  /** What takes over where its plan runs out. */
  fallback?: string;
};
/** What only the chat's own machine can do. Each says for itself how it went. */
export type TalkActs = {
  tune: (change: Partial<Pick<Setup, "mode" | "level" | "fast" | "window">>) => void;
  pick: (choice: Choice) => void;
  /** One of the composer's buttons whose sheet is not the composer's own. */
  ask: (what: Opens | "fallback" | "panes") => void;
};
type Open = { talk: Reads<Talk>; acts: TalkActs };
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
