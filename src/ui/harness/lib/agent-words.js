// @ts-check
// Shared UI wording and state helpers for sub-agents, permission asks, task-graph nodes, compactions and live turns,
// and the words an older chat's team rows still read (Teams became orchestrators, the plan's p8). Pure.
import { fmt } from "../../lib/format.js";
import { unsent } from "../conversation/history.js";

/** A team by its name in a line, as an older chat's rows name one: "BugHunters team"; a name that says "team" stays. @param {string} name */
export const teamWords = (name) => (/\bteam\b/i.test(name) ? name : `${name} team`);

/** The glyph and tone the shipped teams wore, by key; any other team's is the group's. */
const TEAM_LOOKS = Object.freeze(/** @type {Record<string, { icon: string, tone: string }>} */ ({ builders: { icon: "wrench", tone: "orange" }, bughunters: { icon: "bug", tone: "pink" } }));
/**
 * How a team looks where an older chat or flow still names one (a flow's box kept as a team's, an older chat's team row):
 * its glyph and tone. @param {string} key
 */
export const leadLook = (key) => (Object.hasOwn(TEAM_LOOKS, key) ? TEAM_LOOKS[key] : { icon: "users", tone: "purple" });

/** The glyph of each worker that ships, on the team's purple tile (VW-D9): a member wears its place's. */
export const PLACE_ICONS = Object.freeze({ builder: "hammer", reviewer: "eye" });

/**
 * @typedef {{ tag: string, name: string, may?: string, place?: string | null }} MemberShape
 *   a member as the settings answer names it (HarnessV4_Tasks E15 step 6): its card's tag and name, what the card may
 *   do, and its place — the shipped worker it is, or was copied from
 */

/**
 * A member's glyph: its place's — a copy of Reviewer wears the eye — else by what it may do: the glass for one that
 * only reads, the hammer for one that changes files.
 * @param {{ may?: string, place?: string | null } | null | undefined} m
 */
export const memberIcon = (m) =>
  m?.place && Object.hasOwn(PLACE_ICONS, m.place) ? PLACE_ICONS[/** @type {keyof typeof PLACE_ICONS} */ (m.place)] : m?.may === "read" ? "search" : "hammer";

/** The words a task graph keeps for an agent's own tasks: no member's tag. */
const OWN_BY = Object.freeze(["you", "sub-agent", "explorer"]);

/**
 * Who does a graph task by its `by` (HarnessV3-TaskGraph G3-1): the agent's explorer, which reads and searches, or its
 * sub-agent, which does the work it was given. A past team's graph named its members by tag: a shipped worker's says
 * who it is under its glyph, and any other stands as written.
 * @param {unknown} by @returns {{ word: string, icon: string, worker: boolean }}
 */
export function whoOfTask(by) {
  if (typeof by === "string" && Object.hasOwn(PLACE_ICONS, by)) return { word: `${by[0].toUpperCase()}${by.slice(1)}`, icon: memberIcon({ place: by }), worker: true };
  if (typeof by === "string" && by && !OWN_BY.includes(by)) return { word: by, icon: "bot", worker: true };
  return by === "explorer" ? { word: "Explorer", icon: "search", worker: false } : { word: "Agent", icon: "bot", worker: false };
}

/**
 * What a sub-agent is called wherever it shows: a team's worker by the name its team gives its seat, where it gives
 * one, else by its card's name — a member's id is a word for its lead, no name. "" where neither is known.
 * @param {any} row @returns {string}
 */
export const workerCalled = (row) => String(row?.team?.seat || row?.card?.name || "");

/**
 * Who a sub-agent's card says it is: a team's worker under its seat's name (`workerCalled`) and its card's glyph, else
 * the card it runs as (HarnessV4_Tasks E15 step 4) — one that only reads under the glass, any other under the bot.
 * @param {any} row @returns {{ word: string, icon: string, worker: boolean }}
 */
export const whoOf = (row) => {
  if (row?.team?.role) {
    // A past team's worker: under its seat's name, its glyph by the card it ran as, a member the team named running as
    // a card of another tag.
    const card = String(row.card?.tag || row.team.role);
    const place = row.team.place ?? (Object.hasOwn(PLACE_ICONS, card) ? card : null);
    return { word: workerCalled(row) || whoOfTask(row.team.role).word, icon: memberIcon({ may: row.may, place }), worker: true };
  }
  const kind = whoOfTask(row?.may === "read" ? "explorer" : "sub-agent");
  return row?.card?.name ? { ...kind, word: String(row.card.name) } : kind;
};

/**
 * What the page says once your words reached a working worker past its lead (HarnessV4_Tasks decision 10): when it
 * reads them — at its next step, or after the question it waits on is answered — and when its lead hears of them:
 * its running turn at its next step, else its next turn; nobody else, for an agent you launched or asked yourself
 * (`told` null, the transcript audit of 2026-10-23).
 * @param {any} row @param {{ told: "turn" | "queue" | null, asking?: string | null }} out
 */
export function toldWords(row, out) {
  const lead = row?.team ? "its lead" : "the main agent";
  const heard = out.told == null ? "" : `, and ${lead} ${out.told === "turn" ? "at its next step too" : "when its next turn starts"}`;
  return `Sent to ${whoOf(row).word} ${row?.id || ""}: it reads it ${out.asking ? "once its question is answered" : "at its next step"}${heard}`;
}

/** @typedef {"asking" | "running" | "review" | "done" | "stopped" | "failed"} CardState */

/**
 * What a running sub-agent waits on that is the developer's to answer — a call of its that needs their answer — or
 * null.
 * @param {any} progress  its progress, as the page's list carries it
 */
export const yourAsk = (progress) => progress?.asking || null;
/** What a sub-agent launched but not at work yet waits for, in a line: its turn to edit files, or a free slot; "" for any other. @param {any} row */
export const waitLine = (row) => (row?.status === "running" && row.waiting?.words ? `Waits for ${row.waiting.words}` : "");

/**
 * How a sub-agent's exchange ended, for the card of the call that launched it, where that call's run stopped hearing of
 * it (HarnessV4_Tasks U1; the bug report's L10): a sub-agent's events ride the turn that launched it only while that
 * turn runs — a turn that paused, or a background launch whose turn ended, left its card at "running" for good. Where
 * the session's list knows the exchange and it has ended, the end is the list's, in the fields the run's own
 * `subagent-end` gives. Null while the events' word stands: they told its end, it still runs, or the list knows no more.
 *
 * One the list holds no longer (the S5 gap): Filament keeps a session's newest sub-agents, and none across a restart,
 * so a card whose run ended and left it running (`left`, lib/labels.js alignEvents) read "running" for good. Where
 * the list was answered (`known`) and has no row of it, it runs no longer, and its own run's log is asked how it
 * ended (`logged`: the run its turn's log named, `sub.run`): that end is drawn as the list's would be, marked
 * `gone` — there is no conversation left to open. Where that log says nothing either it is `forgotten`, with what
 * the events had told of it left as it stands.
 * @param {{ state?: string, exchange?: number, left?: boolean, run?: string, agentId?: string } | null | undefined} sub  the call's sub-agent, from its run's events
 * @param {import("./subagents.js").SubagentRow | null | undefined} row  the session's row of it
 * @param {boolean} [known]  the session's list was answered: a sub-agent with no row is one it holds no longer
 * @param {((sub: any) => import("./subagents.js").LoggedEnd | null | undefined) | null} [logged]  what its own run's log says (the store's
 *   `logged`): undefined while it is read, null where the turn named no run of it
 * @returns {{ state: "done" | "stopped" | "failed", status: string, asking: null, ms?: number, rounds?: number, tokens?: number, report?: string, error?: string | null, failure?: { head?: string, more?: string } | null, gone?: boolean, unread?: string } | null}
 */
export function endFromList(sub, row, known = false, logged = null) {
  if (!sub || sub.state !== "running") return null;
  if (!row) {
    if (!known || !sub.left) return null;
    const read = logged ? logged(sub) : null;
    if (read === undefined) return null;
    return read?.end ? { ...endOf(read.end), gone: true } : { state: "stopped", status: "forgotten", asking: null, gone: true, ...(read?.unread ? { unread: read.unread } : {}) };
  }
  if (!Number.isInteger(sub.exchange)) return null;
  const x = row.exchanges[/** @type {number} */ (sub.exchange)];
  // Its status says it ended, whether or not its time is known: a restart that cut it left none.
  return !x || x.status === "running" ? null : endOf(x);
}

/**
 * What a call's running sub-agent waits for before it begins, as the session's list says it (`waitLine`); "" once the
 * events told its end, or where the list's row is at another exchange of it.
 * @param {{ state?: string, exchange?: number } | null | undefined} sub  the call's sub-agent, from its run's events
 * @param {import("./subagents.js").SubagentRow | null | undefined} row  the session's row of it
 */
export const waitsFor = (sub, row) => (sub?.state === "running" && row && (sub.exchange ?? 0) === row.exchanges.length - 1 ? waitLine(row) : "");

/** An ended exchange in the fields a card takes (`endFromList`). @param {any} x */
const endOf = (x) => ({
  state: /** @type {"done" | "stopped" | "failed"} */ (x.status === "done" ? "done" : x.status === "stopped" ? "stopped" : "failed"),
  status: String(x.status),
  ms: x.ms ?? (x.endedAt != null ? Math.max(0, x.endedAt - x.startedAt) : 0),
  rounds: x.rounds,
  tokens: (Number(x.tokensIn) || 0) + (Number(x.tokensOut) || 0),
  report: x.report,
  error: x.error,
  failure: x.failure || null,
  asking: null,
});

/**
 * Where a sub-agent's card stands: asking (its call waits for you), running, or how its newest exchange ended — a budget's stop reads as a stop, a cut-off as a failure. A graph task's worker, once
 * it ended, wears its task's state while a reviewer reads its change and once the task failed (HarnessV3-TaskGraph
 * G3-7): its card bears the task's name, so it says what the Plan view says of it.
 * @param {any} row @param {any} [task]  the graph task it works, as the Plan view draws it @returns {CardState}
 */
export function cardState(row, task = null) {
  if (row.status === "running") return yourAsk(row.progress) ? "asking" : "running";
  if (task?.agent === row.id && (task.state === "review" || task.state === "failed")) return task.state;
  if (row.status === "done") return "done";
  return row.status === "failed" || row.status === "aborted" ? "failed" : "stopped";
}

/** The tone an agent's status draws in: running, fine, or a stop worth a look. @param {string} status @returns {"running" | "ok" | "warn" | "error"} */
export const statusTone = (status) => (status === "running" ? "running" : status === "done" ? "ok" : status === "failed" || status === "aborted" ? "error" : "warn");

/**
 * The change an agent was handed as a patch, as its launch named it (`running`, `turn`, `uncommitted`, `since:<ref>`),
 * in the words a card and a row say after the question; with `files`, how many files that was. "" for none.
 * @param {unknown} source @param {number | null} [files]
 */
export function handedWords(source, files = null) {
  const s = String(source || "");
  if (!s) return "";
  const what = s === "running" ? "with what this turn changed so far" : s === "turn" ? "with the last turn's change" : s === "uncommitted" ? "with the uncommitted change" : s.startsWith("since:") ? `with the changes since ${s.slice(6)}` : "";
  if (!what) return "";
  return typeof files === "number" ? `${what} · ${files} file${files === 1 ? "" : "s"}` : what;
}

/**
 * What the main agent attached to its message (`attach`), in words: "with 2 files and a picture"; "" for none. With
 * pictures alone, the words a card says of the person's ("with a picture", "with 3 pictures").
 * @param {{ files?: readonly string[], pictures?: readonly string[] } | null | undefined} attached
 */
export function attachedWords(attached) {
  const f = attached?.files?.length || 0;
  const p = attached?.pictures?.length || 0;
  const files = f === 0 ? "" : f === 1 ? "a file" : `${f} files`;
  const pictures = p === 0 ? "" : p === 1 ? "a picture" : `${p} pictures`;
  return files || pictures ? `with ${[files, pictures].filter(Boolean).join(" and ")}` : "";
}

/** What a card's badge says of its state. */
export const STATE_WORDS = Object.freeze({ asking: "asks you", running: "running", review: "in review", done: "done", stopped: "stopped", failed: "failed" });

/** How many ended cards show before the older ones fold under Earlier (VW-D5). */
export const DONE_SHOWN = 4;

/**
 * A failure that repeats, called out (HarnessV3-FailurePoints §8 item 3) — "t6 failed the same way 3 times in a row"
 * — so nobody sends it back a fourth time unread; "" for a first failure.
 * @param {any} task  a graph task
 */
export const repeatWords = (task) => (task?.state === "failed" && Number(task.failures?.times) > 1 ? `${task.id} failed the same way ${task.failures.times} times in a row` : "");

/**
 * The two ways to send a failed task back, as its buttons say them (HarnessV3-FailurePoints §6): Send back — its last
 * worker goes on in the conversation it has — and Start fresh, a new one from the folder as it stands. `stopped`: the
 * same two for a task the developer stopped (HarnessV4_Tasks B4, B11), whose first reads Start again.
 * @param {string} id @param {boolean} [stopped] @returns {{ back: string, fresh: string }}
 */
export function sendBackTitles(id, stopped = false) {
  const told = "The agent is told; with no turn running, a message to it starts one.";
  return {
    back: stopped
      ? `Its agent goes on with ${id} where it was stopped, in its own conversation — what it did is there. ${told}`
      : `Its agent goes on with ${id} where it stopped, in its own conversation — what it did is there, and it reads what failed. ${told}`,
    fresh: `A new agent takes ${id} from the folder as it stands, with the ${stopped ? "stopped" : "earlier"} try in its brief. ${told}`,
  };
}

/**
 * What the developer's send-back did, in a line (the door's answer: `waits`, `resumes`): who has the task now, and
 * when it starts where it has not.
 * @param {string} id @param {{ fresh: boolean, waits: string | null, resumes: string | null }} o
 */
export function sentBackWords(id, { fresh, waits, resumes }) {
  const who = resumes ? `${resumes} goes on with ${id}` : fresh ? `a new agent takes ${id}` : `its last agent can't go on with ${id}, so a new one takes it`;
  const when =
    waits === "held" ? " — once the agent's next tasks call lets the graph go: it is held"
    : waits === "turn" ? " — with the session's next turn"
    : waits === "slot" ? " — once its needs are done and a slot is free"
    : "";
  return `${who[0].toUpperCase()}${who.slice(1)}${when}`;
}

/**
 * The developer's message that starts the planner's turn after a send-back made while none ran: the graph's work
 * starts under a turn alone, and the planner reads there what the developer did. `again`: it was a task they had
 * stopped, started again (HarnessV4_Tasks B4).
 * @param {string} id @param {{ resumes: string | null, again?: boolean }} o
 */
export const carryOnWords = (id, { resumes, again = false }) => {
  const who = resumes || "a new agent";
  return again ? `I started ${id} again with ${who} — carry on.` : `I sent ${id} back to ${who} — carry on.`;
};

/**
 * The conversation's newest turn: Filament's answer to a command typed after it is none of its own, so a question it
 * stopped on still waits (found by the Bug Hunter, 10-19: a command typed under the lead's question let a switch through)
 * — nor is a message on no record (history.js `unsent`), which comes after them all.
 * @param {any[] | undefined} turns  oldest first
 */
export const ownLast = (turns) => (turns || []).findLast((/** @type {any} */ t) => t && !t.command && !unsent(t)) || null;

/** Whether a turn waits for the developer: its pause, or a question waiting on its run. @param {any} turn */
export const asksYou = (turn) => !!turn?.paused || (Array.isArray(turn?.waiting) && turn.waiting.length > 0);

/**
 * A worker's waiting call in words (VW-D10): what it wants to do — run a command, write or edit a file, or use another
 * tool — and with what, on one line: a command as it runs (HarnessV3-Views V6-9), a file by its path in the worker's
 * folder (HarnessV3-ACP, AC3's drive D5). `whole` is all of it. A question a sub-agent's chat on another machine asks
 * there (`kind` question, the s-asks hunt's) is its own words, which name the machine: it asks for no tool. An ask of
 * Filament's own, for no tool's call, says what it wants (`verb`: a project's copy sent to another machine, "wants to send").
 * @param {{ tool: string, args: string, command?: string, runs?: string, changes?: { file: string }[], kind?: string, question?: string, verb?: string }} asking
 * @returns {{ verb: string, what: string, whole: string }}
 */
export function askWords(asking) {
  if (asking.kind === "question") return { verb: String(asking.question || "asks you a question"), what: "", whole: "" };
  const tool = String(asking.tool || "");
  const verb = asking.verb ? String(asking.verb) : tool === "bash" || tool === "powershell" || tool === "bash_background" ? "wants to run" : tool === "write" ? "wants to write" : tool === "edit" ? "wants to edit" : `wants to use ${tool}`;
  // A change names its file inside the worker's folder (HarnessV3-ACP, AC3's drive D5), not the path its call gave.
  const file = Array.isArray(asking.changes) ? String(asking.changes[0]?.file || "") : "";
  return { verb, what: String(asking.runs || asking.command || file || asking.args || ""), whole: String(asking.command || file || asking.args || "") };
}

/**
 * What makes a worker's waiting call the same one from pulse to pulse: its tool, its arguments, its question and the
 * offer standing for it. The card and the dock keep their answers while it holds — a Deny's half-typed why survives.
 * @param {{ tool: string, args: string, question?: string, offer?: { itemId: number } | null }} asking
 */
export const askKey = (asking) => [asking.tool, asking.args, asking.question || "", asking.offer?.itemId ?? ""].join("\u0000");

/**
 * The line a turn keeps where its decision waits in the dock, below the conversation (VW-D6, V3): a permission, or a
 * question.
 * @param {any} paused  the turn's pause
 */
export const waitWords = (paused) => (paused?.kind === "permission" ? "Waiting for your permission, below" : "Waiting for your answer, below");

/** What a turn of the loop paused on, by its park's kind, in words. @type {Record<string, string>} */
const PAUSE_NOUNS = { ask: "question", question: "question", permission: "permission" };

/**
 * The loop's pause while a coding agent is the chat's model: it waits for Filament's agent, which alone answers it — the
 * head of the dock's note, and the turn's pointer to it.
 * @param {any} paused  the turn's pause
 */
export const loopWaitWords = (paused) => `Its ${PAUSE_NOUNS[String(paused?.kind)] || "question"} waits for Filament's agent`;

/** How often a run compacted, in words: once, twice, 3 times. @param {number} n */
export const timesWords = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** A stretch of time in the watch's words: seconds under two minutes, then minutes. @param {number} ms */
const stretch = (ms) => (ms < 120_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);
/**
 * Filament's check of a worker's report while it runs, else that Filament sent the worker back, its check having failed
 * (HarnessV3-TaskGraph-v2 TG2-D45), in the words the watch reads — "Filament runs its check `npm test` · 40 s so far" — or null.
 * @param {any} p  the worker's progress @param {number} now @returns {string | null}
 */
export function checkLine(p, now) {
  if (p?.check && Number.isFinite(Number(p.check.began))) return `Filament runs its check \`${p.check.command}\` · ${stretch(Math.max(0, now - p.check.began))} so far`;
  const nth = p?.bounce?.n === 1 ? "first" : "second";
  if (p?.bounce) return `sent back by Filament: its check \`${p.bounce.command}\` failed (${nth} time)`;
  return null;
}

/** Names in a list, in words: "a", "a and b", "a, b and c". @param {string[]} names */
export const listWords = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join(""));

/**
 * A graph task's row in the conversation (HarnessV3-TaskGraph G2-11, G3-7), in the words of whoever plans — a team's
 * lead (`lead`), else the agent: the tasks Filament started, which they heard there; or a task's end — done; failed,
 * which they heard there with its choices; or stopped by the developer, its work or its review, waiting for their next
 * tasks call. `who` names the task; `tone` is the row's.
 * @param {{ task?: string, state?: string }} r @param {string} who @param {boolean} lead
 * @returns {{ tone: "ok" | "error" | "", ic: string, text: string }}
 */
export function taskNote(r, who, lead) {
  const planner = lead ? "the lead" : "the agent";
  if (!r.task) return { tone: "", ic: "→", text: `Filament started the graph's ready tasks — ${planner} heard which here` };
  if (r.state === "done") return { tone: "ok", ic: "✓", text: `Task ${who} is done` };
  if (r.state === "failed") return { tone: "error", ic: "✕", text: `Task ${who} failed — ${planner} heard it here, with its choices` };
  return { tone: "", ic: "↺", text: `${r.state === "review" ? `The review of task ${who}` : `Task ${who}`} was stopped — it waits for ${planner}'s next tasks call` };
}

/**
 * Whose stop set a task aside, in a line's words, on the Plan page: the developer's, a past team lead's, or the agent's
 * with its agent tool (core/task-graph.js `StoppedBy`: "the agent" there is "your agent" to the person). @param {unknown} by
 */
export const stoppedWords = (by) => `stopped by ${by === "lead" ? "its lead" : by === "agent" ? "your agent" : "the developer"}`;

/** A token count in a line's words: "≈84k", "≈1.2M", "≈900". @param {number} n */
export function tokWords(n) {
  const v = Math.max(0, Number(n) || 0);
  // Just under a million rounds to a thousand thousands: it says ≈1M, as a million does (found by the Bug Hunter, 10-19).
  if (v >= 999_500) return `≈${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (v >= 1e3) return `≈${Math.round(v / 1e3)}k`;
  return `≈${Math.round(v)}`;
}

/**
 * Where one launched on another machine works, as its rows and its head say it (the remote-agents plan's s-ui): "on
 * Workstation"; nothing for one of this machine's.
 * @param {{ machine?: { name?: string } | null } | null | undefined} sa
 */
export const machineWords = (sa) => (sa?.machine?.name ? `on ${sa.machine.name}` : "");

/** How an exchange ended, in the words every surface uses. @type {Readonly<Record<string, string>>} */
const STATUS_WORDS = Object.freeze({
  running: "Running",
  done: "Finished",
  "budget-stopped": "Budget stop",
  stopped: "Stopped",
  aborted: "Cut off",
  failed: "Failed",
});
/** @param {string} status */
export const statusWord = (status) => STATUS_WORDS[status] || status;

/**
 * A sub-agent's row in words (HarnessV3-Launch RD-D5): named by its newest exchange, so a follow-up's own task shows
 * (the launch's line hid it), with "follow-up" beside its status and, in the title, the task it began with. Every row
 * says first which card it runs as (HarnessV4_Tasks E15): "Product: should this queue or fail?", "Reviewer: find the retry" —
 * but a team's worker, whose card on every surface says its role already.
 * @param {import("./subagents.js").SubagentRow} r @returns {{ name: string, followUp: boolean, title: string }}
 */
export function rowWords(r) {
  const followUp = r.exchanges.length > 1;
  const said = followUp ? r.exchanges[r.exchanges.length - 1].description : r.description;
  return {
    name: r.card && !r.team ? `${r.card.name}: ${said}` : said,
    followUp,
    title: followUp ? `Open its conversation — it began as “${r.description}”` : "Open its conversation",
  };
}

/**
 * What a running agent is doing, in a line. @param {import("./subagents.js").SubagentProgress | null | undefined} p
 */
export function liveLine(p) {
  if (p?.asking) return `Waits for your answer: ${p.asking.question || p.asking.tool}`;
  if (p?.tool) return `${p.tool.name}${p.tool.args ? ` ${p.tool.args}` : ""}`;
  const said = String(p?.words || "").trim().split("\n").filter(Boolean).at(-1);
  return said || "Thinking…";
}

/**
 * What a running agent's context holds, as its gauge says it (the owner's of 11-12: "it's token count as well and also
 * at what percentage the compaction will start out of it's context window"): its count — a coding agent's own, or
 * Filament's estimate ("≈") where the agent says none — the share of its window where one is known (`fill`), and where
 * room is made in the middle of its work (`line`: the tokens its progress says, as a share of the window), with the
 * tone the chat's own Context gauge takes: `warn` from 85% of the way to the line, `error` past it. Its words, part
 * by part: `share` ("14%"), `count` ("136k of 1M"; "41k tokens" with no window known), `at` ("compacts at 40%",
 * "past its line at 40%") and `folds` ("compacted twice"); `held`, the count and the share in a tile's few words;
 * `title`, the whole of it. A line is said only inside the window: one made for a larger window than its agent runs
 * in is none, and with none its agent makes room at a point of its own. Null where nothing is counted yet.
 * @param {import("./subagents.js").SubagentProgress | null | undefined} p
 * @returns {{ tokens: number, window: number | null, fill: number | null, line: { tokens: number, f: number, percent: number } | null,
 *   tone: "" | "warn" | "error", share: string, count: string, at: string, folds: string, held: string, title: string } | null}
 */
export function contextGauge(p) {
  const c = p?.context;
  const tokens = Number(c?.tokens) || 0;
  if (!c || !(tokens > 0)) return null;
  const window = Number(c.window) > 0 ? Number(c.window) : null;
  const usable = Number(c.usable) > 0 ? Number(c.usable) : null;
  const line = window && usable && usable < window ? { tokens: usable, f: usable / window, percent: Math.round((usable / window) * 100) } : null;
  const fill = window ? Math.min(1, tokens / window) : null;
  /** @type {"" | "warn" | "error"} */
  const tone = fill != null && line ? (fill >= line.f ? "error" : fill >= line.f * 0.85 ? "warn" : "") : "";
  const approx = c.estimated ? "≈" : "";
  const share = fill == null ? "" : fill < 0.01 ? "<1%" : `${Math.round(fill * 100)}%`;
  const n = (/** @type {number} */ v) => Math.round(v).toLocaleString("en-US");
  const times = Array.isArray(p?.compactions) ? p.compactions.length : 0;
  const count = window ? `${approx}${fmt.k(tokens)} of ${fmt.k(window)}` : `${approx}${fmt.k(tokens)} tokens`;
  const at = line ? (tone === "error" ? `past its line at ${line.percent}%` : `compacts at ${line.percent}%`) : "";
  const folds = times ? `compacted ${timesWords(times)}` : "";
  const title = [
    `Its context holds ${approx}${n(tokens)} tokens${window ? ` of its ${n(window)}-token window (${share})` : ""}${c.estimated ? ", as Filament estimates it: its agent says no count" : ""}.`,
    !window
      ? "Its window is not known yet."
      : !line
        ? "Nothing says where it compacts: its agent makes room at a point of its own."
        : tone === "error"
          ? `It is past its compaction line, ${n(line.tokens)} tokens (${line.percent}% of the window): room is made at its next step.`
          : `It compacts at ${n(line.tokens)} tokens, ${line.percent}% of the window: ${approx}${n(line.tokens - tokens)} to go.`,
    times ? `Compacted ${timesWords(times)} so far.` : "",
  ].filter(Boolean).join(" ");
  return { tokens, window, fill, line, tone, share, count, at, folds, held: [count, share].filter(Boolean).join(" · "), title };
}
