// How a message can go while a turn runs, by what its run does with one: the desktop's ways (composer/composer.js
// `openMenu`), all of them at once where that has some behind "More ways…".
import { agentTakesWords } from "../../../src/ui/harness/lib/labels.js";
import type { Tone } from "../look/colors";
import type { IconName } from "../look/shapes";
import type { Row, Run } from "./outbox";

export type Way = { row: Row; icon: IconName; tone: Tone; title: string; about: string };
const WAYS = {
  "next-step": { icon: "arrowUp", tone: "blue", title: "At its next step", about: "It reads this while it works" },
  "when-done": { icon: "hourglass", tone: "orange", title: "When it's done", about: "Waits in the queue until this turn ends" },
  interrupt: { icon: "zap", tone: "indigo", title: "Interrupt and send", about: "Cuts short what it does and gives it this now, in the same turn" },
  "stop-and-send": { icon: "square", tone: "red", title: "Stop and send", about: "Ends the turn, then sends this as a new one" },
  aside: { icon: "gitFork", tone: "gray", title: "Weigh aside first", about: "A fork of the turn sorts it: a question is answered here, work is planned as tasks" },
} satisfies Partial<Record<Row, Omit<Way, "row">>>;
const way = (row: keyof typeof WAYS): Way => ({ row, ...WAYS[row] });

/** A run of a coding agent's that takes no words while it works. */
export const takesNone = (run: Run | null) => run?.kind === "coding-agent" && !agentTakesWords(run.steer);

/** Null for a turn whose run is not known yet. The first is what Send does by itself. */
export function waysOf(run: Run | null): readonly Way[] {
  if (takesNone(run)) return [{ ...way("when-done"), about: "Waits until this turn ends: its agent takes no message while it works" }, way("stop-and-send")];
  const agent = run?.kind === "coding-agent";
  return [
    way("next-step"), way("when-done"),
    ...(agent && run!.interrupts ? [way("interrupt")] : []),
    way("stop-and-send"),
    ...(!agent || run!.weighs ? [way("aside")] : []),
  ];
}
