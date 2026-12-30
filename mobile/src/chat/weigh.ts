// What a chat that rests goes on from, as its machine weighs it: what a compaction left, a session begun afresh, or the
// other reader that a change of its model moves it to (lib/context-figures.js). Weighed once for each state it is in.
import { factsAfterCompaction, factsOfFreshStart } from "../../../src/ui/harness/lib/context-figures.js";
import { createStore, type Reads } from "../store/store";
import type { Turn } from "./reading";

/** Which state that was, and at how many turns. `after`: what it holds since its newest turn, null where that turn's own count stands. `move`: null for none. */
export type Weighed = { state: string; turns: number; after: any; move: any };

/** The state a chat is in: its settings, its turns and what was compacted of them. */
export const stateOf = (settings: any, turns: readonly Turn[]) =>
  [settings?.hash ?? "", turns.at(-1)?.n ?? 0, Math.max(0, ...turns.flatMap((turn) => [...turn.boundaries, ...turn.boundariesAfter]).map((row) => Number(row.id) || 0))].join(" ");

/** What the last weighing knew of a move that a change of its settings leaves as it was: who answered last, and the window its next reader weighs it in. */
export function moveKnown({ turns, move }: Weighed, now: number) {
  if (turns !== now || !move) return {};
  const { from, fromAgent, window } = move;
  return { ...(from ? { from } : {}), ...(typeof fromAgent === "boolean" ? { fromAgent } : {}), ...(Number(window) > 0 ? { window: Number(window) } : {}) };
}

export function createWeighing(ask: (path: string) => Promise<any>) {
  const now = createStore<Weighed>({ state: "", turns: 0, after: null, move: null });
  let asked = "";
  return {
    now: now as Reads<Weighed>,
    async look(state: string, turns: number) {
      if (state === asked) return;
      asked = state;
      try {
        const { moving, current } = (await ask("/compose?dry=1")) ?? {};
        if (asked !== state) return;
        const known = moveKnown(now.get(), turns);
        now.set({ state, turns, after: factsAfterCompaction(current) ?? factsOfFreshStart(current), move: moving ? { ...known, fromAgent: !!moving.fromAgent } : null });
        if (!moving) return;
        const { move } = (await ask("/switch/next")) ?? {};
        if (asked === state && move) now.set({ move });
      } catch {
        // Asked again as the chat is looked at again.
        if (asked === state) asked = "";
      }
    },
  };
}
