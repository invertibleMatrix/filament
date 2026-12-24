// @ts-check
// What Filament is at, in one answer, for whoever runs its machine (http/embed-door.js `GET /embed/v1/state`): running
// while anything works, waiting where all that is left waits for the person, else idle.

/**
 * What works now: a chat's turn, or one about to begin (`start`); a model request outside one, a compaction, a sub-agent,
 * a coding agent's own background task; a command that runs with no turn on it, a person's shell among them; a workflow,
 * an app's button; a job of Filament's own: a copy, an import, an install, a merge; and a chat memory reads to learn from. `since`: when it began, null
 * where nobody says.
 * @typedef {{ kind: "turn" | "start" | "request" | "compaction" | "sub-agent" | "agent-task" | "command" | "workflow" | "app" | "job" | "learning", chat: string | null, since: number | null }} Hold
 */
/** What waits for the person: a question, a permission, a step of a workflow theirs to review, a sign-in's page. @typedef {{ kind: "question" | "permission" | "review" | "sign-in", chat: string | null, since: number | null }} Wait */
/**
 * What Filament does by itself at a time: a come-back its agent set, its look at an idle chat's command, a failed wake
 * tried again, a routine's run, the answer it gives a card nobody answered.
 * @typedef {{ kind: "come-back" | "idle-check" | "try-again" | "routine" | "card", chat: string | null, at: number }} Timer
 */
/**
 * `since`: when the oldest of what works began; where nothing works, when the last work ended. `next`: the timer due first.
 * @typedef {{ state: "running" | "waiting" | "idle", since: number | null, holds: Hold[], waits: Wait[], next: Timer | null }} RunningState
 */

/** @param {number | null} a @param {number | null} b */
const older = (a, b) => (a === null ? b : b === null ? a : Math.min(a, b));

/**
 * @param {{ holds: readonly Hold[], waits: readonly Wait[], timers: readonly Timer[], lastWork: number | null }} now
 * @returns {RunningState}
 */
export function runningState({ holds, waits, timers, lastWork }) {
  const state = holds.length ? "running" : waits.length ? "waiting" : "idle";
  return {
    state,
    since: holds.length ? holds.reduce((/** @type {number | null} */ s, h) => older(s, h.since), null) : lastWork,
    holds: [...holds],
    waits: [...waits],
    next: timers.reduce((/** @type {Timer | null} */ n, t) => (!n || t.at < n.at ? t : n), null),
  };
}

const WORDS = Object.freeze({
  turn: ["turn", "turns"], start: ["turn about to begin", "turns about to begin"], request: ["request", "requests"], compaction: ["compaction", "compactions"], "sub-agent": ["sub-agent", "sub-agents"],
  "agent-task": ["coding agent's task", "coding agents' tasks"], command: ["background command", "background commands"], workflow: ["workflow", "workflows"], app: ["app's button", "apps' buttons"], job: ["job of Filament's", "jobs of Filament's"], learning: ["memory reading", "memory readings"],
  question: ["question", "questions"], permission: ["permission", "permissions"], review: ["workflow's review", "workflows' reviews"], "sign-in": ["sign-in", "sign-ins"],
});
/** @param {readonly { kind: keyof typeof WORDS }[]} list */
const counted = (list) => {
  /** @type {Map<keyof typeof WORDS, number>} */
  const n = new Map();
  for (const { kind } of list) n.set(kind, (n.get(kind) || 0) + 1);
  return [...n].map(([kind, k]) => `${k} ${WORDS[kind][k === 1 ? 0 : 1]}`).join(", ");
};
/**
 * What of it a stop would end that its caller does not let go: a question waits on through a stop, and a command of the
 * background may serve for ever, so each is let go on the caller's word.
 * @param {{ holds: readonly Hold[], waits: readonly Wait[] }} now @param {{ waiting?: boolean, commands?: boolean }} lets
 */
export const leftAtStop = ({ holds, waits }, { waiting = false, commands = false }) => ({ holds: commands ? holds.filter((h) => h.kind !== "command") : holds, waits: waiting ? [] : waits });
/** What keeps Filament from being idle, in words: "1 turn, 2 background commands at work; 1 question waits for the person". @param {{ holds: readonly Hold[], waits: readonly Wait[] }} s */
export const stateWords = ({ holds, waits }) =>
  [holds.length ? `${counted(holds)} at work` : "", waits.length ? `${counted(waits)} ${waits.length === 1 ? "waits" : "wait"} for the person` : ""].filter(Boolean).join("; ");
