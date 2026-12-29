// What finished turns changed and made, for the rows that say it: each asked of its machine once, as it comes into view,
// and few at a time.
import { useEffect } from "react";
import type { Outcome } from "../acts/acts";
import type { Place } from "../acts/changes";
import { createStore, useStore } from "../store/store";

const AT_ONCE = 3;

export function createOutcomes(read: (chat: Place, turn: number) => Promise<Outcome>) {
  const known = createStore<{ by: Readonly<Record<string, Outcome>> }>({ by: {} });
  const asked = new Set<string>();
  const left: (() => Promise<void>)[] = [];
  let going = 0;
  function next() {
    while (going < AT_ONCE && left.length) {
      going++;
      void left.shift()!().finally(() => { going--; next(); });
    }
  }
  const keyOf = ({ machine, chain }: Place, turn: number) => `${machine}/${chain}/${turn}`;
  return {
    known,
    keyOf,
    want(chat: Place, turn: number) {
      const key = keyOf(chat, turn);
      if (asked.has(key)) return;
      asked.add(key);
      // One that found no machine is asked for again by the row that is shown next.
      left.push(() => read(chat, turn).then((outcome) => known.set(({ by }) => ({ by: { ...by, [key]: outcome } })), () => void asked.delete(key)));
      next();
    },
  };
}
export type Outcomes = ReturnType<typeof createOutcomes>;

/** `shown`: its row is before the person. */
export function useOutcome(outcomes: Outcomes, chat: Place, turn: number, shown: boolean): Outcome | undefined {
  useEffect(() => { if (shown && turn) outcomes.want(chat, turn); }, [outcomes, chat, turn, shown]);
  return useStore(outcomes.known, ({ by }) => by[outcomes.keyOf(chat, turn)]);
}
