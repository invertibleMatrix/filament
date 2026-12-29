// @ts-check
// Moving a chat to another project, in words and choices alone: which projects it may go to, what its menu offers, what
// a move changes, as the preview's plan says it (app/sessions/project-move.js), and what is said once it has gone. The
// left bar's sheet (move-project.js) and the phone's say it by these. No DOM.
import { MODES } from "./modes.js";

export const MOVE_CHANGED = "This chat or project changed. Open the move again.";

/**
 * A stretch of a line: plain words, a name (`strong`; `warn`: a mode that asks less), or a path (`code`). "\n" breaks the line.
 * @typedef {string | { strong: string, warn?: boolean } | { code: string }} Piece
 */
/**
 * What a move does to one thing: what is said of it, `notes` under that, and `more`, folded behind its head.
 * @typedef {{ of: string, said: Piece[], notes?: Piece[][], more?: { head: string, lines: Piece[][] } }} MoveEffect
 */

const count = (/** @type {number} */ n) => n === 1 ? "1 memory" : n + " memories";

/**
 * The projects a chat may go to, by name, and No Project last.
 * @param {{ project?: string | null }} s @param {{ projects: readonly any[], outside: any, spaces: ReadonlySet<string> }} o
 *   `outside`: the project of the chats of none, null where there is none yet; `spaces`: the Spaces of the person's own
 * @returns {{ id: string, name: string, cwd: string, outside: boolean }[]}
 */
export function moveTargets(s, { projects, outside, spaces }) {
  const choices = projects
    .filter((p) => p.id && p.id !== "none" && p.cwd && !p.archived && !p.outside && p.id !== outside?.id && p.id !== s.project && !spaces.has(p.id))
    .map((p) => ({ id: String(p.id), name: String(p.name || p.cwd), cwd: String(p.cwd), outside: false }));
  choices.sort((a, b) => a.name.localeCompare(b.name) || a.cwd.localeCompare(b.cwd));
  if (!outside?.archived && s.project !== outside?.id)
    choices.push({ id: outside?.id || "", name: "No Project", cwd: outside?.cwd || "", outside: true });
  return choices;
}

/** Whether a move may take a chat, its links aside: one of this machine's own, in a project. @param {any} s  its row */
export const movable = (s) => !!(s?.native && s.project && s.project !== "none" && s.cwd && !s.archived && !s.fromAgents && !s.remoteThread &&
  !s.there && !s.beside && (!s.kind || s.kind === "interactive" || s.kind === "fork"));

/**
 * A chat's menu items of a move: one that waits cancelled, a new one, the last undone — or, where it cannot be any more,
 * why, and the way back as a move of its own.
 * @param {any} s  its row @param {{ back: () => { id: string, name: string } | undefined, cancel: () => void, open: (o?: { target?: string, undo?: string }) => void }} a
 *   `back`: the project it came from, where it may go there
 * @returns {any[]}
 */
export function moveItems(s, a) {
  const queued = s.moveWaits, off = s.moveOff;
  const where = (/** @type {{ name: string | null }} */ m) => (m.name ? ` to ${m.name}` : "");
  const list = /** @type {any[]} */ ([
    ...(queued ? [{ label: `Cancel move${where(queued)}`, icon: "undo", desc: queued.why ? `Waiting: ${queued.why}` : "It moves when this turn finishes.", onClick: a.cancel }] : []),
    { label: "Move to project…", icon: "folder", ...(off ? { desc: `The move${where(off)} was called off. ${off.why || ""}`.trim() } : {}), onClick: () => a.open() },
  ]);
  if (s.projectMove) list.push({ label: "Undo move…", icon: "undo", onClick: () => a.open({ undo: s.projectMove }) });
  else if (s.previousProject) {
    list.push({ label: "Undo move", icon: "undo", disabled: true, desc: s.undoChanged ? "The chat, settings or memories changed." : "This chat has a new turn." });
    const back = a.back();
    if (back) list.push({ label: "Move back to " + back.name + "…", icon: "folder", onClick: () => a.open({ target: back.id }) });
  }
  return list;
}

/** What a move would do, top to bottom. @param {any} plan @returns {MoveEffect[]} */
export function moveEffects(plan) {
  const from = MODES.find((m) => m.id === plan.fromPermissions);
  const mode = MODES.find((m) => m.id === plan.permissions);
  const changes = from && mode && from !== mode;
  return [
    ...(plan.lead ? [{ of: "Becomes", said: ["A thread of ", { strong: plan.lead.title || "untitled" }, `${plan.leaves ? ", no more of the chat it was a thread of" : ""}. No Undo: a thread moves with its lead.`] }] : []),
    ...(plan.waiting ? [{ of: "When", said: ["This turn finishes here. The chat moves once nothing in it is still running, and you can cancel until then."] }] : []),
    ...(plan.detach?.length ? [{ of: "Links", said: ["This chat moves on its own. Its lead and child threads stay behind and are detached. This move can’t be undone."] }] : []),
    ...(plan.worktree ? [{ of: "Worktree", said: ["The old branch and its working folder stay in place. Archiving this chat won’t remove them."] }] : []),
    ...(plan.handoff ? [{ of: "Agent", said: ["A fresh coding-agent session takes over the conversation in the new folder."] }] : []),
    plan.items
      ? { of: "Moves", said: [], more: { head: "This chat and " + count(plan.items), lines: plan.memories.map((/** @type {any} */ m) => [{ strong: m.kind + " " }, m.text]) } }
      : { of: "Moves", said: ["Just this chat. No memories move."] },
    {
      of: "Stays", said: ["Files and changes stay in ", { code: plan.fromCwd }, plan.undo ? ". Undo doesn’t restore approvals or cleared settings." : ". Approvals don’t transfer."],
      notes: plan.originalReset?.length ? [["Settings affected by the original move", "\n", { code: plan.originalReset.join(", ") }]] : [],
    },
    {
      of: "Works in", said: [{ code: plan.cwd }],
      notes: [
        ...(plan.resolvedCwd !== plan.cwd ? [["Resolves to ", { code: plan.resolvedCwd }]] : []),
        ...(plan.make ? [[plan.folder ? "A project for this folder will be added when you move." : "Filament will set up the No Project folder."]] : []),
      ],
    },
    {
      of: "Changes", said: ["The instructions and permissions for ", { strong: plan.name }, " apply."],
      notes: mode ? [[changes ? "Permission mode changes from " + from.label + " to " : "Permission mode stays ", { strong: mode.label, warn: !!(changes && mode.warn) }, "."]] : [],
      ...(plan.reset.length ? { more: { head: "Settings that change", lines: [[{ code: plan.reset.join(", ") }], ...(plan.undo ? [] : [["Undo won’t restore cleared settings."]])] } } : {}),
    },
  ];
}

/** Whether an undo's plan takes all of a move back and changes nothing else: it goes with no sheet to read. @param {any} plan @param {any} back */
export function exactReturn(plan, back) {
  return back.id === plan.id && back.to === plan.from && back.from === plan.to &&
    back.cwd === plan.fromCwd && back.resolvedCwd === plan.fromResolvedCwd && back.fromCwd === plan.cwd &&
    back.fromResolvedCwd === plan.resolvedCwd && back.permissions === plan.fromPermissions &&
    !back.make && !plan.reset.length && !back.originalReset?.length && !back.reset.length &&
    back.items === plan.items && back.memories.length === plan.items &&
    back.memories.every((/** @type {any} */ m, /** @type {number} */ i) => {
      const prev = plan.memories[i];
      return prev?.id === m.id && prev.kind === m.kind && prev.text === m.text;
    });
}

/** What is said once a move is done, or waits for its turn. @param {any} result  the server's answer @param {any} plan  the one it was read by */
export function movedWords(result, plan) {
  if (result.queued) return `Moving to ${result.name} when this turn finishes. Queued messages stay with the chat.`;
  const what = result.items ? count(result.items) + " went with it." : "No memories moved.";
  const how = result.relinked ? `Moved to ${result.name} and made a thread of ${plan.lead?.title || "its lead"}` : `${plan.undo ? "Moved back" : "Moved"} to ${result.name}`;
  return `${how}. ${what} Files stayed in ${plan.fromCwd}.`;
}
/** …and once one that waited, or its called-off word, is taken away. @param {any} r  the server's answer */
export const moveCancelledWords = (r) => `The chat stays here. Its move${r.name ? ` to ${r.name}` : ""} is cancelled.`;
