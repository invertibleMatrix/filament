// The open chat around its rows: what a press on one reads, unfolds and leads to.
import { createContext, use, useEffect, useReducer } from "react";
import type { Asked, Behind } from "./behind";
import type { OpenChat } from "./open";
import type { Turn } from "./reading";
import type { Goes } from "./rows";
import type { Message } from "../composer/outbox";
import { useStore } from "../store/store";

export type Here = {
  chat: OpenChat;
  /** Its name among the lists' chats. */
  key: string;
  /** The chat's agent that is read here, and not the chat (panes/agents). */
  agent?: string;
  /** The machine it is on, by its name. */
  on: string;
  /** The phone may only look at that machine. */
  viewOnly: boolean;
  go: (goes: Goes) => void;
  copy: (text: string) => void;
  /** Puts words in the box, before what is there with `between` them, and the person at them. */
  write: (words: string, between?: string) => void;
  /** A message taken back is in the box again, with what went with it. */
  back: (one: Message) => void;
  /** A second chat from the end of that turn. */
  fork: (turn: Turn) => void;
};
const Current = createContext<Here | null>(null);
export const HereProvider = Current.Provider;

export function useHere() {
  const here = use(Current);
  if (!here) throw new Error("No open chat around this");
  return here;
}

/** Whether a part of a row stands unfolded, by a name of its own, and what unfolds it. It stays so as the row leaves the screen. */
export function useUnfolded(name: string): [boolean, () => void] {
  const { chat } = useHere();
  return [useStore(chat.unfolded, ({ keys }) => keys.has(name)), () => chat.turn(name)];
}

/**
 * What the chat's machine says of something, asked for as this is drawn; undefined until it has, and again where it could
 * not be read. A row of a list is drawn for one thing after another, so what is known stands by its name, not in the row.
 */
export const useAsked = <T,>(asked: Asked<T> | null) => useAskedOf(useHere().chat.behind, asked);
export function useAskedOf<T>(behind: Behind, asked: Asked<T> | null): { said: T | undefined; asks: boolean; failed: boolean; again: () => void } {
  const key = asked?.key ?? "";
  // Which reading this row has seen end, by what it was of.
  const [ended, tell] = useReducer((was: { key: string; n: number }, now: string) => ({ key: now, n: was.n + 1 }), { key: "", n: 0 });
  const read = () => {
    let gone = false;
    if (asked) void behind.want(asked).then(() => { if (!gone) tell(key); });
    return () => {
      gone = true;
      if (asked) behind.leave(key);
    };
  };
  // By its name alone: the reading is made anew at each drawing.
  useEffect(read, [behind, key]);
  const said = asked ? behind.get(asked) : undefined;
  return { said, asks: !!asked, failed: !!asked && ended.key === key && said === undefined, again: read };
}
