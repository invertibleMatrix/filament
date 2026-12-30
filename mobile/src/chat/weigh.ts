// What a chat that rests goes on from, as its machine weighs it: what a compaction left, a session begun afresh, or the
// other reader that a change of its model moves it to (lib/context-figures.js). Weighed once for each state it is in.
import { factsAfterCompaction, factsOfFreshStart } from "../../../src/ui/harness/lib/context-figures.js";
import { createStore, type Reads } from "../store/store";
import type { Turn } from "./reading";

/** Which state that was, and at how many turns. `after`: what it holds since its newest turn, null where that turn's own count stands. `move`: null for none. */
export type Weighed = { state: string; turns: number; after: any; move: any };

/** The state a chat is in: its settings, its turns with the newest's last request, which another try of it moves, and what was compacted of them. */
export const stateOf = (settings: any, turns: readonly Turn[]) =>
  [settings?.hash ?? "", turns.at(-1)?.n ?? 0, turns.at(-1)?.requestIds.at(-1) ?? "", Math.max(0, ...turns.flatMap((turn) => [...turn.boundaries, ...turn.boundariesAfter]).map((row) => Number(row.id) || 0))].join(" ");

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
        // Where it moves, that is what its next reader starts with: the figure stays the one's that answered last.
        now.set({ state, turns, after: moving ? null : factsAfterCompaction(current) ?? factsOfFreshStart(current), move: moving ? { ...known, fromAgent: !!moving.fromAgent } : null });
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
