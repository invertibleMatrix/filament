// What a card is called: over it in its chat, and beside its chat's name in the Inbox.
import { heldTitle } from "../../../src/ui/harness/lib/held-words.js";
import type { Tone } from "../look/colors";
import type { IconName } from "../look/shapes";
import type { Change } from "./ask";
import type { Waits } from "./waiting";

/** `title`: a question for the person. `says`: what its chat does. */
export type Head = { icon: IconName; tone: Tone; title: string; says: string };

/** Longer than this it is no title: its card says it whole. */
const TITLE = 110;
const titled = (words: string, else_: string) => (words && words.length <= TITLE && !words.includes("\n") ? words : else_);

const DOES = (change: Change) => (change.tag === "New file" ? "make" : change.tag === "Deleted" ? "delete" : "change");
const up = (words: string) => words.slice(0, 1).toUpperCase() + words.slice(1);

export function headOf(one: Waits): Head {
  switch (one.kind) {
    case "permission": {
      const [first, ...rest] = one.changes;
      if (first) {
        const does = one.more ? "change several files" : rest.length ? `change ${one.changes.length} files` : `${DOES(first)} ${first.name}`;
        return { icon: "pencil", tone: "orange", title: `${up(does)}?`, says: `asks to ${does}` };
      }
      return one.command ? { icon: "lock", tone: "orange", title: "Run a command?", says: "asks to run a command" } : { icon: "lock", tone: "orange", title: "Allow this?", says: "asks for your yes" };
    }
    case "question": {
      const n = one.questions.length;
      const title = n === 1 ? titled(one.questions[0]!.asIs ? "" : one.questions[0]!.says, titled(one.says, "A question for you")) : titled(one.says, `${n} questions for you`);
      return { icon: "messageCircleQuestion", tone: "blue", title, says: n === 1 ? "has a question" : `has ${n} questions` };
    }
    case "plan": return { icon: "listTodo", tone: "indigo", title: titled(one.name, "Go on with this plan?"), says: "has a plan for you" };
    case "link": return { icon: "globe", tone: "blue", title: `Open ${one.host}?`, says: "asks you to open a link" };
    case "secret": return { icon: "lock", tone: "purple", title: titled(one.label, "A secret"), says: "asks for a secret" };
    case "other": return { icon: "circleHelp", tone: "gray", title: "It waits for you", says: "waits for you" };
    case "held": return { icon: "layers", tone: "blue", title: heldTitle(one.held), says: one.held.launches.length > 1 ? `asks to start ${one.held.launches.length} sub-agents` : "asks to start a sub-agent" };
    case "side": return { icon: "layers", tone: "blue", title: `Your agent suggests running ${one.side.tasks.length === 2 ? "two" : one.side.tasks.length} tasks in parallel`, says: `suggests ${one.side.tasks.length} tasks in parallel` };
    case "worker": return { icon: "bot", tone: "orange", title: `${one.worker.role} needs a Codex answer to start`, says: "a sub-agent waits to start" };
  }
}

/** Longer than this, why it asks stands under what it asks for. */
const LINE = 90;
/** The line under a title, in the chat it waits in: why it is asked, or who asks. `agent`: the sub-agent that does, by its name. */
export function subOf(one: Waits, agent: string): string {
  if (one.kind === "held" || one.kind === "side") return "";
  if (one.kind === "worker") return one.worker.task;
  const who = agent || one.who || "Your agent";
  if (one.kind === "permission" && !agent && one.says && one.says.length <= LINE && (one.command || one.changes.length)) return one.says;
  return one.kind === "question" || one.kind === "permission" || one.kind === "other" ? `${who} waits for your answer` : `${who} ${one.kind === "plan" ? "proposes a plan" : headOf(one).says}`;
}
