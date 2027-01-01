// @ts-check
// The transcript's vocabulary for tool activity, steering and the follow-scroll: pure helpers, tested in
// test/harness-page.test.js. The verb grammar is tense-per-status: a running call is present
// tense, a finished one past, and a failure or refusal says so in words.
import { hourMinute, monthDay, presetWords } from "../../lib/format.js";
import { beforeTurnsWords } from "./coding-agents.js";
import {
  SUBAGENT_VIEW_WORDS, nameIn, methodOf, wayName, CARRY_WORDS, FORK_TRANSCRIPT_WORDS,
} from "../../lib/context-words.js";
import { codexSpeedName, prettyModel } from "./families.js";
import { ART_DOMAIN } from "./artifacts.js";
import { sizeWords, placeName } from "./labels/places.js";
import { DEVELOPERS_WAIT, turnStateWords } from "./labels/facts.js";

export * from "./labels/places.js";
export * from "./labels/align.js";
export * from "./labels/compaction.js";
export * from "./labels/wakes.js";
export * from "./labels/threads.js";
export * from "./labels/facts.js";
export * from "./labels/folds.js";
export * from "./labels/envelopes.js";

/**
 * Whose a message in a run is, where it is not the developer's own from the page: a worker's lead, the chat's agent
 * that launched it — a graph task's planner, or its letters (app/letters.js) — Filament (why a call of its was
 * refused), or the developer's answer to its call relayed (HarnessV3-TaskGraph-v2 TG2-D38, TG2-D41), or a watcher the
 * person let guide the chat (app/watchers/guidance.js). Its bubble says so.
 */
export const STEER_FROM = new Set(["lead", "agent", "filament", "developer", "watcher"]);
/** What a message's bubble says of whose it is (`STEER_FROM`), as the run's own heading names it (loop.js `AGENT_HEAD`). */
export const STEER_FROM_WORDS = Object.freeze({ lead: "From its lead", agent: "From the main agent", filament: "From Filament", developer: "Your answer, relayed by Filament", watcher: "Guidance from a watcher" });
/**
 * What became of a message into its run, as its receipt in the agent's thread says (the run's `steer-sent`, `steer-read`,
 * `steer-unread` and `steer-drop`): waiting, handed to its coding agent, read, never read, taken back.
 */
export const STEER_RECEIPT_WORDS = Object.freeze({ queued: "Waits for its next step", sent: "With its agent: it goes in at its next step", read: "Read at its next step", unread: "Never read: its run ended first", dropped: "Taken back: it never went" });
/**
 * …and with the sender's name where the message carries one: a watcher's guidance names its watcher.
 * @param {{ from?: string, title?: string }} s
 */
export const steerFromWords = (s) => (s.from === "watcher" && s.title ? `Guidance from “${s.title}”` : /** @type {Record<string, string>} */ (STEER_FROM_WORDS)[String(s.from)] || "");
/**
 * A sign on a worker's trail (HarnessV3-TaskGraph-v2 TG2-D15), as a look's row names it in a word or two: the look
 * itself said it whole.
 */
export const SIGN_WORDS = Object.freeze({ plan: "its plan", change: "first change", outside: "outside its files", failure: "failing again", asks: "asks", "one-way": "cannot be undone", compacted: "compacted" });

/**
 * A look's row on the lead's timeline (TG2-D22), in words: who looked at whom, each one's rounds and its signs, and the
 * look's size. `roleOf`: a worker's role or what it is, where the page knows it.
 * @param {{ workers: { id: string, fromRound: number, toRound: number, signs: string[] }[], tokens: number }} k
 * @param {{ lead: boolean, roleOf?: (id: string) => string }} o
 * @returns {{ head: string, workers: { id: string, text: string }[], size: string }}
 */
export function lookWords(k, { lead, roleOf = () => "" }) {
  const n = k.workers.length;
  const head = lead ? `The lead looked at its ${n === 1 ? "worker" : `${n} workers`}` : `The agent looked at ${n === 1 ? "the agent on its task" : `the ${n} agents on its tasks`}`;
  const workers = k.workers.map((w) => {
    const rounds = !w.toRound ? "starting" : w.fromRound && w.fromRound < w.toRound ? `rounds ${w.fromRound}–${w.toRound}` : `round ${w.toRound}`;
    const signs = w.signs.map((s) => /** @type {Record<string, string>} */ (SIGN_WORDS)[s] || s);
    const role = roleOf(w.id);
    return { id: w.id, text: [`${role ? `${role} ` : ""}${w.id}`, rounds, ...signs].join(" · ") };
  });
  return { head, workers, size: k.tokens ? `≈${k.tokens.toLocaleString("en-US")} tokens` : "" };
}

/** [present, done] per hand; what the loop's tools and the client's MCP-shaped tools are called. */
const VERBS = {
  read: ["Reading", "Read"],
  write: ["Writing", "Wrote"],
  edit: ["Editing", "Edited"],
  bash: ["Running", "Ran"],
  powershell: ["Running", "Ran"],
  grep: ["Searching", "Searched"],
  glob: ["Listing", "Listed"],
  plan: ["Todo", "Todo"],
  ask: ["Asking questions", "Asked"],
  delegate_read: ["Reading for you", "Read for you"],
  task: ["Working on", "Worked on"],
  web_search: ["Searching the web for", "Searched the web for"],
  web_fetch: ["Fetching", "Fetched"],
};

/** The target a collapsed stub names: the path, the pattern, or the command's head. Never file content. */
function targetOf(name, args) {
  const a = args || {};
  const t = a.path || a.file_path || a.pattern || a.command || a.question || a.brief || "";
  const one = String(t).split("\n")[0].trim();
  return one.length > 80 ? one.slice(0, 79) + "…" : one;
}

/**
 * The one line a collapsed tool stub reads, by status: present tense while running, past when finished, the truth
 * for a failure, a decline, a veto.
 * @param {string} name @param {any} args @param {"running"|"done"|"failed"|"declined"|"vetoed"|"refused"|"stopped"} [state]
 */
export function toolLabel(name, args, state = "done") {
  const [ing, ed] = VERBS[String(name || "").toLowerCase()] || ["Using", "Used"];
  const target = targetOf(name, args);
  const base = name === "plan" || name === "ask" ? "" : ` ${target}`;
  if (state === "running") return `${ing}${base}`.trim();
  // A call that never ran is not "Ran": the stub says what happened to it, in one word.
  if (state === "declined") return `Declined${base}`.trim();
  if (state === "vetoed") return `Vetoed${base}`.trim();
  if (state === "refused") return `Refused${base}`.trim();
  if (state === "stopped") return `Stopped${base}`.trim();
  return `${ed}${base}`.trim();
}

/** How near the bottom is at the latest turn. */
export const AT_END_PX = 40;

/**
 * The follow-scroll rule (its re-arm band): following breaks on any upward scroll and re-arms only inside a
 * strict band above the bottom — never halfway up the transcript. A scroll that did not move up (the page's own
 * catch-up while content grows) leaves the state as it was.
 * @param {number} distFromBottom  px
 * @param {boolean} wasFollowing
 * @param {boolean} [movedUp]  whether this scroll went up; unknown counts as up
 */
export function shouldFollow(distFromBottom, wasFollowing, movedUp = true) {
  if (distFromBottom <= AT_END_PX) return true; // inside the re-arm band: follow again
  return movedUp ? false : !!wasFollowing;
}

/**
 * A notice the agent told the person (HarnessV4_Tasks C21), in words: its title, then what it says — "Model fallback —
 * claude-opus-5-5 was overloaded, …"; an agent on the side's says so. Its tone is its severity's: a warning's or an error's
 * stands out, the rest are quiet.
 * @param {{ severity: string, title: string, description?: string, subagent?: boolean }} n
 * @returns {{ tone: "warn" | "err" | "info", words: string }}
 */
export function agentNoticeWords(n) {
  const tone = n.severity === "error" ? "err" : n.severity === "warning" ? "warn" : "info";
  return { tone, words: `${n.subagent ? "A sub-agent: " : ""}${n.title}${n.description ? ` — ${n.description}` : ""}` };
}

/**
 * The always-allow a call's question carries (HarnessV3-Views V3), from the first ask of its shape (HarnessV4_Tasks
 * E3): the shape, and the memory item waiting for it where a yes brought one to the threshold (`itemId`), else null —
 * Always allow then makes the rule.
 * @typedef {{ itemId: number | string | null, tool: string, shape: string }} Offer
 */

/**
 * What an always-allow covers (HarnessV3-Views V3), for its choice's words: the offer an ask carries names its call's
 * shape — a command's head word (and its subcommand), or the kind of file a write or an edit touches.
 * @param {{ tool: string, shape: string }} offer
 */
export function offerWords(offer) {
  if (offer.tool === "bash") return `don't ask again to run ${offer.shape}`;
  const files = offer.shape === "(no extension)" ? "files without an extension" : `${offer.shape} files`;
  return `don't ask again to ${offer.tool === "write" ? "write" : "edit"} ${files}`;
}

/**
 * What "Always allow in this chat" keeps (d-allow), as an ask carries it where the project offers no always-allow for
 * its command: the commands a press keeps — each part of the command that neither only reads nor is a `cd` into its own
 * folder —, the hand's family they were asked through (`bash`, `powershell`) and the folder. The server makes it, and
 * reads each command again when the press sends it back.
 * @typedef {{ hand: string, folder: string, commands: string[] }} Keeps
 */

/** How many characters of kept commands a choice names in its own words; past it, it says "this command". */
const KEEPS_NAMED = 80;
/** Names as a sentence lists them: "a, b and c". @param {readonly string[]} names */
export const andList = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join(""));

/**
 * What Always allow in this chat keeps (d-allow), for its choice's words: the commands themselves, in backticks its
 * row draws as code — or "this command" where that is the command the card shows above it, or they are too long for
 * a row: the kept text is the row's title then.
 * @param {Keeps} keeps @param {string | null} [shown]  the command the card shows
 * @returns {{ words: string, title: string }}
 */
export function keepsWords(keeps, shown = "") {
  const kept = keeps.commands;
  const whole = kept.length === 1 && kept[0] === String(shown || "").trim();
  if (whole || kept.join("").length > KEEPS_NAMED) return { words: `don't ask again to run exactly ${kept.length > 1 ? "these commands" : "this command"}`, title: kept.join("\n") };
  return { words: `don't ask again to run exactly ${andList(kept.map((c) => `\`${c}\``))}`, title: "" };
}

/**
 * What the page says once a press of Always allow in this chat is kept (d-allow), as the project's says its own: the
 * commands the server kept, and where they are taken back.
 * @param {readonly string[]} kept
 */
export function keptToast(kept) {
  return `Always allowed in this chat: ${andList(kept)}. The permission switch lists ${kept.length > 1 ? "them" : "it"}, with Forget`;
}

/** What a stop or a compact bubble says in each state (BUG-09): a stop cuts what is running at once and a compact
 *  runs at the loop's next step, so "waiting for the run's next step" read wrong for both. */
const ACTION_WORDS = Object.freeze({
  stop: { label: "■ Stop", pending: "Stopping…", read: "Stopped", unread: "Nothing to stop — the turn had already finished", undelivered: "Not delivered: no run was listening" },
  compact: { label: "Compact", pending: "Compacting at the loop's next step…", read: "Taken up by the loop", unread: "The turn ended before it compacted", undelivered: "Not delivered: no run was listening" },
});

/**
 * What a steering bubble says (§5.5.3): its tone (pending → read, or honestly unread / undelivered), its text and its
 * state line. A stop and a compact are actions, not words (BUG-09): a fixed chip — the event log carries no text for
 * them, so the bubble used to read "stop" live and nothing after a reload — and states in their own words; a stop that
 * found the turn already over is no failure (the page draws that tone muted). A note or a veto shows what was typed.
 * Once the turn has settled nothing is pending any more: a message still neither read nor marked unread was never
 * read (the page missed the run's last events, or the turn ended as it landed) — it reads unread, never "Stopping…"
 * or "Waiting for the run's next step…" for the life of the page (the UI/UX review, 2026-09-30). A message a stop
 * overtook says the turn stopped (`stopped`): the owner stopped it, nothing broke. A message typed before the turn's
 * run was known (`held`, HarnessV3-CodebasePass decision 2) waits for the run to start, and says so. A note a coding
 * agent took into its input (`taken`, alignEvents) is delivered, and says so until its model reads it.
 * A note to an agent that queues what is typed, as Claude Code does (`queuedAt`: the agent, HarnessV3-FailurePoints
 * §7.2; HarnessV4_Tasks U1), says where it is: queued at the agent for its next step; taken, once the agent has it in
 * its turn; or — its turn ended first (`after`) — runs next. One sent to interrupt it (`interrupt`, FP-D8) says so.
 * A note to an agent that takes the person's words only with Filament's next tool answer to it (`tailAt`: the agent)
 * says it waits for that answer, and goes as the next message where its turn ends first.
 * A `/word` note its run does not hand over at once says why (`waits`, the run's `steer-weighed`): it is the agent's
 * own command (`command`), which waits for the turn's end and goes as the next message; or it may be one and the agent
 * (`agent`) has not said its commands yet (`commands`) — it waits for them, and reads as any note once it is weighed.
 * What the developer typed into a run that holds it (`holds`, HarnessV4_Tasks C34) waits in Filament for the agent's
 * next tool call, and says so until it is handed over (`sent`): then as any note to that agent.
 * A note a fork weighs aside (`aside`, the owner's forked steer of 11-04) says so while it does (`weighing`); one it
 * found a correction waits for the agent's next step, and says so (`correction`); one it answered (`question`) or
 * planned as tasks (`work`, `tasks`) is done with, and says what came of it — and that the agent was written to
 * (`letter`); one that went in unweighed (`straight`) reads as any note, and says why where its run said (`why`):
 * the fork failed, gave no verdict, or none could start as its turn in line came.
 * @param {{ kind?: string, text?: string, read?: boolean, unread?: boolean, undelivered?: boolean, held?: boolean, next?: boolean, rides?: boolean, taken?: boolean, queuedAt?: string | null, tailAt?: string | null, interrupt?: boolean, after?: boolean, waits?: "command" | "commands" | null, word?: string, agent?: string, files?: string[], refused?: string, holds?: boolean, sent?: boolean, aside?: string, why?: string, tasks?: string, letter?: boolean, from?: string, destination?: { name?: string, blocked?: boolean }, delivery?: string }} s
 * @param {{ settled?: boolean, stopped?: boolean }} [o]
 * @returns {{ tone: "pending" | "read" | "unread" | "undelivered", action: boolean, text: string, state: string }}
 */
export function steerWords(s, { settled = false, stopped = false } = {}) {
  const tone = s.undelivered ? "undelivered" : s.unread ? "unread" : s.read ? "read" : settled ? "unread" : "pending";
  const act = s.kind === "stop" || s.kind === "compact" ? ACTION_WORDS[s.kind] : null;
  if (act) return { tone, action: true, text: act.label, state: act[tone] };
  if (s.destination || s.delivery) {
    const name = s.destination?.name || "the selected model";
    const note = { action: false, text: String(s.text || "") };
    if (s.delivery === "received" || s.read) return { ...note, tone: "read", state: `Received by ${name}` };
    if (s.delivery === "pending") return { ...note, tone: "pending", state: `Sending to ${name}…` };
    if (s.delivery === "uncertain" || (!s.delivery && s.sent && settled))
      return { ...note, tone: "unread", state: `Delivery to ${name} unconfirmed. Check before resending.` };
    if (s.delivery === "returned" || settled || s.unread)
      return { ...note, tone: "unread", state: `Not sent to ${name}` };
    const state = s.destination?.blocked ? `Held for ${name}. Choose a new switch or edit the message.`
      : s.sent ? `Sending to ${name}…` : `Waiting for ${name} at the next step`;
    return { ...note, tone: "pending", state };
  }
  // A turn that ended before its agent took the note — a coding agent's (HarnessV3-ACP AC3-1), Filament's loop's (the
  // owner's of 11-09) — queues it as the next message: words true while it waits and once it has gone.
  const own = s.waits === "command" ? `${s.word || "This"} is ${s.agent || "the agent"}'s own command` : "";
  // A watcher's guidance the turn ended before is no message of the person's to send again: Filament sends it on.
  const unread = s.from === "watcher" ? "The turn ended before the agent read this — Filament sends it on as a turn of its own"
    : s.rides ? "Filament stopped before the agent read this — it goes with this chat's next turn"
    : s.next ? (own ? `${own} — queued as your next message` : "The turn ended before the agent took this — queued as your next message") : stopped ? "The turn stopped before reading this" : "The run ended before reading this";
  const who = s.queuedAt || "";
  const tail = s.tailAt || "";
  // Where a coding agent takes the note in its own way, its own words say where it waits (the review of 11-05), and a
  // note the person asked a fork for that none weighed says why after them.
  const agentWaits = !!(who || tail || own || s.waits || s.holds);
  const unweighed = s.aside === "straight" && s.why ? ` — not weighed aside: ${s.why}` : "";
  // What the fork that weighed it made of it, once it is done with it.
  if (s.read && s.aside === "question") return { tone, action: false, text: String(s.text || ""), state: `Answered aside — the agent worked on${s.letter ? ", and was told what it changes for its work" : ""}` };
  if (s.read && s.aside === "work")
    return { tone, action: false, text: String(s.text || ""), state: `Planned aside for the agent${s.tasks ? `: ${s.tasks}` : ""} — none started; it reads the fork's letter when it chooses` };
  const pending = s.aside === "weighing"
    ? "Weighing this aside — the agent works on…"
    : s.aside === "correction"
      ? "A correction — it reaches the agent at its next step…"
      : s.aside === "straight" && s.why && !s.taken && !agentWaits
      ? `Not weighed aside — ${s.why}: it reaches the agent at its next step…`
      : s.taken
    ? s.after ? `Runs next — ${who || "the agent"}'s turn had ended first` : who ? `Taken — ${who} has it in its turn` : "Delivered — the agent reads it at its next step"
    : own ? `${own} — it waits for the turn's end and goes as your next message`
      : s.waits === "commands" ? `Waiting for ${s.agent || "the agent"} to say its commands — ${s.word || "this"} may be one of them`
        : s.held ? "Waiting for the run to start…"
          : s.holds && !s.sent ? `Waits for ${s.agent || "the agent"}'s next tool call`
            : who ? (s.interrupt ? `Interrupting ${who}…` : `Queued at ${who} — goes in at its next step`)
              : tail ? `Goes to ${tail} with Filament's next answer to it — or as your next message, if its turn ends first`
              : "Waiting for the run's next step…";
  // Its words reached the model and its pictures did not (the run's `steer-pictures`): said beside the state.
  const lost = s.refused && s.files?.length ? ` — ${s.files.length === 1 ? "its picture was not sent: the model's provider refused it" : "its pictures were not sent: the model's provider refused them"}` : "";
  const state = { undelivered: "Not delivered: no run was listening", unread, read: `${s.after ? "Ran as its next prompt" : "Conversation steered"}${unweighed}${lost}`, pending: agentWaits && !s.taken ? `${pending}${unweighed}` : pending }[tone];
  return { tone, action: false, text: String(s.text || ""), state: s.kind === "veto" ? `veto — ${state}` : state };
}

/**
 * Whether a steering bubble offers Edit and Delete (HarnessV4_Tasks C34): what the developer typed, still waiting for
 * the run to take it — the loop's next step, or a coding agent's next tool call where its run holds it — and known to
 * the run by its id. Edit takes it back into the box, to change and send again; Delete takes it back.
 * @param {{ id?: string, kind?: string, canTakeBack?: boolean, destination?: object | null, from?: string, sent?: boolean, read?: boolean, taken?: boolean, unread?: boolean, undelivered?: boolean, next?: boolean, held?: boolean }} s
 * @param {boolean} settled  the turn is over
 */
export const canTakeBack = (s, settled) =>
  !settled && (!!s.canTakeBack || (!!s.destination && !s.from && s.kind === "note")) &&
  (s.kind === "note" || s.kind === "veto") && !!s.id && !String(s.id).startsWith("local-") && !(s.sent || s.read || s.taken || s.unread || s.undelivered || s.next || s.held);

/**
 * How a turn that just ended reads (BUG-07), from what the page saw and the turn's record. A run a developer stopped
 * — from this page or any other surface — reads stopped although the page's read of the reply ended normally (a stop
 * steer never aborts the read); a stop the run never read (the turn finished first) reads done. The page's own
 * abort, a pause, an error and a turn with no run stand as they are. The run is the loop's (`agent`), or a coding
 * agent's (`acp.run`, HarnessV3-ACP AC1-5).
 * @param {string} status  what the page decided when the reply ended
 * @param {{ agent?: RunRecord, acp?: { run?: RunRecord } } | null | undefined} rec  the turn's record
 * @param {{ aborted?: boolean }} [o]  whether the page itself aborted its read
 * @returns {string}
 * @typedef {{ status?: string, stoppedBy?: string }} RunRecord
 */
export function endedStatus(status, rec, { aborted = false } = {}) {
  const run = rec?.agent || rec?.acp?.run;
  if ((status !== "done" && status !== "stopped") || !run?.status) return status;
  if (run.stoppedBy) return "stopped";
  if (status === "stopped" && !aborted && run.status === "done") return "done";
  return status;
}

/**
 * A request's record as a turn keeps it: what its footer, the meter and its end read. The bodies, the translation, the
 * shaped headers and the memory trace are the inspector's, which reads the record again as it opens (panes/prompt.js,
 * panes/devtools.js): kept on every turn a page sent, a chat open for days held them all.
 * @param {any} rec
 */
export function turnRecord(rec) {
  if (!rec || typeof rec !== "object") return rec ?? null;
  const { inboundBody, shapedBody, translation, shapedHeaders, memoryTrace, ...kept } = rec;
  return kept;
}

/**
 * A reply cut at its ceiling that the turn went on from (the run's `output-cut`, HarnessV3-TaskGraph-v2 TG2-D62), in
 * words: what it was cut at, where, and that Filament went on. @param {any} e
 */
export function outputCutWords(e) {
  const n = (/** @type {any} */ x) => Number(x || 0).toLocaleString();
  const at = e.by === "window" ? `the room its window had left (${n(e.at)} tokens)` : `the output ceiling (${n(e.at)} tokens)`;
  const where = e.part === "thinking" ? " while thinking" : e.part === "call" ? ` while writing its call to ${e.tool || "a tool"}` : e.part === "text" ? " in its text" : "";
  return `Cut at ${at}${where} — Filament went on.`;
}

/** The stop reason in words, honestly (the ✂ flag for a cut, never dressed as success). @param {string | null} r */
export function stopReasonText(r) {
  switch (r) {
    case "end_turn":
    case "stop":
      return "finished";
    case "max_tokens":
    case "length":
      return "cut at the output ceiling — the reply may be incomplete";
    case "tool_use":
    case "tool_calls":
      return "paused on tools";
    case "stop_sequence":
      return "stopped at a stop sequence";
    case null:
    case undefined:
      return "";
    default:
      return String(r);
  }
}

/** A team on the side's state, in the sidebar's word. */
const SIDE_ROW_WORDS = Object.freeze({ works: "working", asks: "asks you", stopped: "stopped", done: "done" });
/** How many teams on the side stand under one chat's row at most. */
export const SIDE_ROWS_MOST = 3;

/**
 * The teams on the side of each chat, as the sidebar draws them under its row (HarnessV4_Tasks U13-D5): "↳ Bug
 * Hunter", a "side" tag and its state in a word — those at work or asking you first, then the newest; one that ended
 * stays the day it last ran, and the chat's Agents tab keeps them all.
 * @param {readonly any[]} rows  the team chats, as the sessions list answers `kind=team`
 * @param {{ running: ReadonlySet<string>, paused: ReadonlySet<string>, errored: ReadonlySet<string>, stopped?: ReadonlySet<string> }} marks  the runs'
 *   marks: `stopped`, the chats whose newest run was stopped or cut off by a restart — a team's lead that never got to
 *   its end is stopped, not done
 * @returns {Map<string, { s: any, name: string, state: keyof typeof SIDE_ROW_WORDS, words: string }[]>}  by the chat they work for
 */
export function sideChatsUnder(rows, marks) {
  /** @type {Map<string, { s: any, name: string, state: keyof typeof SIDE_ROW_WORDS, words: string }[]>} */
  const out = new Map();
  for (const s of rows) {
    const main = s?.beside?.main;
    if (!main) continue;
    /** @type {keyof typeof SIDE_ROW_WORDS} */
    const st = marks.paused.has(s.id) ? "asks" : marks.running.has(s.id) ? "works" : marks.errored.has(s.id) || marks.stopped?.has(s.id) ? "stopped" : "done";
    if ((st === "done" || st === "stopped") && timelineBucket(s.when) !== "Today") continue;
    let bucket = out.get(main);
    if (!bucket) out.set(main, (bucket = []));
    bucket.push({ s, name: String(s.beside.name || s.title || "A team"), state: st, words: SIDE_ROW_WORDS[st] });
  }
  const live = (/** @type {{ state: string }} */ x) => (x.state === "asks" || x.state === "works" ? 1 : 0);
  for (const [main, list] of out) out.set(main, list.sort((a, b) => live(b) - live(a) || String(b.s.when || "").localeCompare(String(a.s.when || ""))).slice(0, SIDE_ROWS_MOST));
  return out;
}

/**
 * A project's count in words, for its tooltip (the Designer's of 10-27, on the Hunter's find): its number is the chats
 * it opens to; the rest of its chats stand in Now or under Pinned. "7 chats", or "4 chats here · 2 in Now · 1 pinned",
 * a part that is none left out.
 * @param {number} here  the chats under it @param {number} inNow  those in Now @param {number} pinned  those under Pinned
 */
export function projectCountWords(here, inNow, pinned) {
  const chats = (/** @type {number} */ n) => `${n} chat${n === 1 ? "" : "s"}`;
  if (!inNow && !pinned) return chats(here);
  return [here ? `${chats(here)} here` : "No chats here", inNow ? `${inNow} in Now` : "", pinned ? `${pinned} pinned` : ""].filter(Boolean).join(" · ");
}

/** Timeline section for a session stamp. @param {string | null | undefined} when */
export function timelineBucket(when) {
  if (!when) return "Older";
  const s = String(when).trim();
  const then = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)))
    : new Date(s.includes("T") ? s : s.replace(" ", "T"));
  if (!Number.isFinite(then.getTime())) return "Older";
  const now = new Date();
  const start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((start(now).getTime() - start(then).getTime()) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "This week";
  if (days < 14) return "Last week";
  if (now.getMonth() === then.getMonth() && now.getFullYear() === then.getFullYear()) return "This month";
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  if (then.getMonth() === last.getMonth() && then.getFullYear() === last.getFullYear()) return "Last month";
  return "Older";
}

/** The timeline's sections, newest first. */
const TIME_SECTIONS = ["Today", "Yesterday", "This week", "Last week", "This month", "Last month", "Older"];
/**
 * A list's rows under the timeline's sections (`timelineBucket`), each in the list's order; one with none left out.
 * @template T @param {readonly T[]} rows @param {(row: T) => string | null | undefined} when @returns {{ name: string, rows: T[] }[]}
 */
export function byTimeSections(rows, when) {
  const by = new Map(TIME_SECTIONS.map((name) => [name, /** @type {T[]} */ ([])]));
  for (const r of rows) by.get(timelineBucket(when(r)))?.push(r);
  return [...by].map(([name, rows]) => ({ name, rows })).filter((s) => s.rows.length);
}

/** The hour boundaries the greeting changes at. */
export const GREETING_BOUNDARIES = [5, 9, 12, 14, 18, 23];

/** Milliseconds until the next greeting boundary, so the empty state re-evaluates itself. @param {Date} [now] */
export function msUntilNextGreetingBoundary(now = new Date()) {
  const t = now.getTime();
  for (const hour of GREETING_BOUNDARIES) {
    const boundary = new Date(now);
    boundary.setHours(hour, 0, 0, 0);
    if (boundary.getTime() > t) return boundary.getTime() - t;
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(GREETING_BOUNDARIES[0], 0, 0, 0);
  return tomorrow.getTime() - t;
}

/**
 * Empty-state greeting by local hour; the evening praises the day's work only when there was some (HarnessV3-Launch
 * LD-D4). @param {number} hour @param {boolean} [worked]  one of the developer's tasks had a turn today
 */
export function greetingAt(hour, worked = false) {
  const h = Number(hour);
  if (h >= 5 && h < 9) return "Morning, ready when you are";
  if (h >= 9 && h < 12) return "Morning, how can I help?";
  if (h >= 12 && h < 14) return "Noon break?";
  if (h >= 14 && h < 18) return "Good afternoon! Leave the rest to me.";
  if (h >= 18 && h < 23) return worked ? "Evening, nice work today" : "Good evening";
  return "It's late—remember to take care of yourself.";
}

/**
 * Whether one of the developer's tasks had a turn today, by the local day (LD-D4): a task or a fork from the sidebar's
 * rows, never Filament's own calls (a tick's, a sub-agent's transcript).
 * @param {readonly any[]} sessions  the sidebar's rows @param {Date} now
 */
export function workedToday(sessions, now) {
  const day = now.toDateString();
  return (sessions || []).some(
    (s) => (s?.kind === "interactive" || s?.kind === "fork") && Number(s.turns) > 0 && !!s.when && new Date(s.when).toDateString() === day,
  );
}

/** Last non-empty line of a thinking stream — the collapsed trigger's masked tail. @param {string} text */
export function lastThinkingLine(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = (lines[i] || "").trim();
    if (t) return t;
  }
  return "";
}

/**
 * First non-empty line of a finished thought, without a heading's marks or the emphasis wrapped round it whole ("**Mapping
 * the parser**" reads "Mapping the parser"): the line an agent's thread leads a thought with (reasoning.js `lead`).
 * @param {string} text
 */
export function firstThinkingLine(text) {
  const t = String(text || "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).find(Boolean) || "";
  const bare = t.replace(/^#{1,6}\s+/, "");
  const wrapped = /^(\*\*|__)((?:(?!\1).)+)\1$/.exec(bare);
  return (wrapped ? wrapped[2] : bare).trim();
}

/**
 * A note's first sentence, the line an agent's thread leads Filament's note with (subagent-viewer.js), its full stop left
 * out, and whether its words hold more than it: the rest fold under What it was told. A sentence ends at a stop before a
 * space, or at its line's end (".." in a path, "a.js" in a name, a stop in code between backticks end none).
 * @param {string} text @returns {{ line: string, more: boolean }}
 */
export function noteLine(text) {
  const all = String(text || "").replace(/\r\n?/g, "\n").trim();
  const first = all.split("\n")[0].trim();
  const stop = [...first.matchAll(/`[^`]*`|[.!?](?=\s|$)/g)].find((m) => m[0][0] !== "`");
  const sentence = stop?.index != null ? first.slice(0, stop.index + 1) : first;
  return { line: sentence.replace(/\.$/, ""), more: sentence.length < all.length };
}

/**
 * A chat's name from its messages: the first one `which` picks that reached the model. A command Filament answered
 * (`/set …`, `/goal …`; the turn's `command` mark) names nothing (backlog 18), nor a message the person did not send —
 * one Filament or a coding agent began (the turn's `by`, core/turn-by.js as the transcript says it).
 * @param {any[] | undefined} turns @param {(t: any) => boolean} which @returns {string}
 */
export function firstMessageName(turns, which) {
  return (turns || []).find((t) => which(t) && t.userText && !t.command && !t.by)?.userText || "";
}

/** `Worked for 4m 19s` / `Working for …` duration (two units, d h m s). @param {number} ms */
export function formatWorkedFor(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const total = Math.max(1, Math.round(ms / 1000));
  const parts = [];
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (seconds || !parts.length) parts.push(`${seconds}s`);
  return parts.slice(0, 2).join(" ");
}

/** How long a call took, on its row: "2.1s", from a minute "10m 1s"; "" for one under a second. @param {any} ms */
export const callTook = (ms) => (!(ms >= 1000) ? "" : ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : formatWorkedFor(ms));

/**
 * The work fold's header once the turn has ended (while it runs, the fold draws its timer). A stopped turn reads the
 * same live and after a reload — "Stopped after 9s" — and its title says who stopped it. It used to read "Stopped"
 * live, and "Worked for 9s" beside a "Stopped from the harness" flag after a reload (HarnessV3-FixRound item 11).
 * A live turn knows it was stopped by its status; an archived one by its `stopped { by, at, forced? }` mark (a
 * follower's live turn by `stopped: true`). A Force stop reads the same, and its title says it was forced.
 * @param {{ status?: string, startedAt?: number, endedAt?: number, stopped?: { by?: string, forced?: boolean } | boolean | null }} turn
 * @returns {{ text: string, title: string }}
 */
export function foldWords(turn) {
  const s = Number(turn?.startedAt),
    e = Number(turn?.endedAt);
  const span = Number.isFinite(s) && Number.isFinite(e) && e > s + 500 ? formatWorkedFor(e - s) : "";
  if (foldSaysStopped(turn)) {
    const mark = typeof turn?.stopped === "object" ? turn.stopped : null;
    const by = mark?.by;
    // A sub-agent's turn its lead, the chat's agent or Filament stopped says so in the page's words; another client by its name.
    const who = !turn?.stopped ? "stopped by you" : !by || by === "harness" ? "stopped from the harness" : `stopped by ${by === "lead" ? "its lead" : by === "agent" ? "your agent" : by === "filament" ? "Filament" : by}`;
    return { text: span ? `Stopped after ${span}` : "Stopped", title: mark?.forced ? `force-${who}` : who };
  }
  return { text: span ? `Worked for ${span}` : "Worked", title: "" };
}

/**
 * Whether a turn's fold reads "Stopped": its status, or its archived mark. Such a fold is drawn even over no work
 * (LD-D7): it is where the page says the stop.
 * @param {{ status?: string, stopped?: unknown } | null | undefined} turn
 */
export const foldSaysStopped = (turn) => turn?.status === "stopped" || !!turn?.stopped;

/**
 * How the work fold's header stands once the turn is laid out. Over no work a finished turn draws none — a "Worked"
 * over an empty box says nothing. While the turn runs it stays bare: its words are the turn's live line, with nothing
 * to open until work moves in under a newer text (the work after the last text stands below it). A stopped turn's
 * stays bare, its words with nothing to open: "Stopped after 3s" is where the page says the stop, so the reply leaves
 * Filament's stop note out (LD-D7).
 * @param {{ status?: string, stopped?: unknown }} turn @param {number} folded  how many segments the fold holds
 * @returns {{ hidden: boolean, bare: boolean }}
 */
export function foldHeader(turn, folded) {
  if (folded > 0) return { hidden: false, bare: false };
  const live = turn?.status === "streaming" || turn?.status === "paused";
  return live || foldSaysStopped(turn) ? { hidden: false, bare: true } : { hidden: true, bare: false };
}

/**
 * A turn's pause as the dock draws it, made one way from the run's live `ask` and from the transcript's `paused` after
 * a reload: its kind and words, the tool that asks, a question's choices (TL-D11), the always-allow waiting for a
 * call's shape (HarnessV3-Views V3) or what the chat's own would keep (d-allow), a command whole with the reason it asks (V6-9), the
 * files a change makes, each as its diff (HarnessV3-ACP, AC3's drive D5), and the call a permission waits on, which a press on its card names; and whether it is
 * a coding agent's question a stop left open (`cut`), which any engine's next turn answers — nothing else of either.
 * @param {any} p
 */
export function pauseOf(p) {
  return {
    kind: p.kind || "question",
    question: p.question || "",
    tool: p.tool || null,
    ...(p.kind === "permission" && p.call ? { call: String(p.call) } : {}),
    ...(p.options?.length ? { options: p.options } : {}),
    ...(p.offer ? { offer: p.offer } : {}),
    ...(p.keeps ? { keeps: p.keeps } : {}),
    ...(p.command ? { command: p.command } : {}),
    ...(p.reason ? { reason: p.reason } : {}),
    ...(Array.isArray(p.changes) && p.changes.length ? { changes: p.changes } : {}),
    ...(p.changesLeft ? { changesLeft: p.changesLeft } : {}),
    ...(p.cut ? { cut: true } : {}),
  };
}

/**
 * The line a turn keeps while a coding agent's questions wait in the dock (HarnessV3-ACP AC2-4): what the first asks
 * of the developer, and how many more wait.
 * @param {any[]} asks  the run's `ask` events still waiting
 */
export function askWaitWords(asks) {
  const a = asks[0];
  const what = a?.kind === "permission" ? "Waiting for your permission" : a?.kind === "proposal" ? "A plan waits for your decision" : a?.kind === "link" ? "A link waits for you" : "Waiting for your answer";
  return `${what}${asks.length > 1 ? ` and ${asks.length - 1} more` : ""}, below`;
}

/**
 * A plan an agent proposes, its text as the page draws it (HarnessV3-ACP AC2-4): without its first heading where that
 * heading only says the plan's name, which the card already shows above it.
 * @param {{ name?: string, text?: string } | null | undefined} plan
 */
export function planBody(plan) {
  const text = String(plan?.text ?? "");
  const name = String(plan?.name ?? "").trim().toLowerCase();
  const first = /^\s*#{1,6}[ \t]+(.*?)[ \t#]*(?:\r?\n|$)/.exec(text);
  if (!name || !first || first[1].trim().toLowerCase() !== name) return text;
  return text.slice(first[0].length).replace(/^(?:[ \t]*\r?\n)+/, "");
}

/**
 * Whether the page says a turn's closing note itself, so the note's copy — the reply's last words, written for
 * clients that draw no card — is left out of the reply (HarnessV3-Launch LD-D7): a question or a permission while it
 * waits in the dock (HarnessV3-Views V3), and a stop the fold says ("Stopped after 9s"; a turn still
 * streaming its stop note ends stopped) unless the stop came with the developer's words, which nothing else on the page
 * says. Every other note — a deadline, the
 * output ceiling, the window, a question already answered — is the page's one drawing of it.
 * @param {{ note?: { kind?: string, text?: string, quoted?: boolean } | null, paused?: unknown, status?: string, stopped?: unknown } | null | undefined} turn
 */
export function noteSaidElsewhere(turn) {
  const note = turn?.note;
  if (!note?.text) return false;
  if (note.kind === "ask" || note.kind === "permission") return !!turn?.paused;
  if (note.kind === "stop") return !note.quoted && (turn?.status === "streaming" || foldSaysStopped(turn));
  return false;
}

/**
 * A reply's blocks with its closing note a text block of its own (LD-D7): an agent turn's note is one already, live;
 * the archive's final holds it after the reply's words in one text — that one is split into two fresh text blocks,
 * so the page can leave the note out without the words before it. Nothing else changes; the blocks come back as they
 * were when there is nothing to split.
 * @param {any[] | null | undefined} blocks @param {{ text?: string } | null | undefined} note
 * @returns {any[]}
 */
export function splitNote(blocks, note) {
  const words = String(note?.text || "");
  const list = blocks || [];
  let i = list.length - 1;
  while (i >= 0 && list[i]?.type !== "text") i--;
  if (!words || i < 0) return list;
  const text = String(list[i].text ?? "");
  if (text === words || !text.endsWith(words)) return list;
  // The same two blocks for the same block and note: the timeline keeps a block's drawing by the block (`drawTurn`).
  const had = notesSplit.get(list[i]);
  if (had?.text === text && had.words === words) return [...list.slice(0, i), ...had.made, ...list.slice(i + 1)];
  const head = text.slice(0, text.length - words.length).replace(/\s+$/, "");
  const made = [...(head ? [{ type: "text", text: head }] : []), { type: "text", text: words }];
  notesSplit.set(list[i], { text, words, made });
  return [...list.slice(0, i), ...made, ...list.slice(i + 1)];
}
/** Each block `splitNote` split, with the words it split it at and the blocks it made. @type {WeakMap<object, { text: string, words: string, made: any[] }>} */
const notesSplit = new WeakMap();

/**
 * Whether a live drawing starts over: its block handles were drawn into a view a render has since rebuilt (Load
 * earlier, a switch back), so their nodes feed nothing on the page. Keyed on the view itself, never on a node's place:
 * the layout leaves a block out on purpose — the closing note's copy while the page says it (LD-D7) — and a drawing
 * that took that for a rebuilt view drew every block again on each redraw, the note once more each time.
 * @param {{ blockHandles?: unknown[], handlesView?: unknown }} live @param {unknown} v  the turn's view now
 */
export const drawingStartsOver = (live, v) => !!live.blockHandles?.length && live.handlesView !== v;

/**
 * A turn's segments as the page lays them out (LD-D7): while the page says the closing note itself
 * (`noteSaidElsewhere`), the note's block — the reply's last text — is left out, so the words before it are the answer
 * under the fold. The turn keeps the segment: an answered question draws its copy again.
 * @template {{ kind: string, block?: { type?: string, text?: string } }} S
 * @param {{ segments?: S[], note?: { kind?: string, text?: string, quoted?: boolean } | null, paused?: unknown, status?: string, stopped?: unknown }} turn
 * @returns {S[]}
 */
export function segmentsShown(turn) {
  const segs = turn?.segments || [];
  if (!noteSaidElsewhere(turn)) return segs;
  const at = segs.findLastIndex((s) => s.kind === "block" && s.block?.type === "text");
  return at >= 0 && segs[at].block?.text === turn?.note?.text ? [...segs.slice(0, at), ...segs.slice(at + 1)] : segs;
}

/**
 * The time label under a finished reply: `HH:mm` today, `Yesterday HH:mm`, else the date.
 * @param {number | null | undefined} at  epoch ms
 * @param {Date} [now]
 */
export function messageTimeLabel(at, now = new Date()) {
  if (!at) return "";
  const then = new Date(at);
  if (!Number.isFinite(then.getTime())) return "";
  const hhmm = hourMinute(then);
  const day = (/** @type {Date} */ d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(then)) / 86400000);
  if (days <= 0) return hhmm;
  if (days === 1) return `Yesterday ${hhmm}`;
  return monthDay(then);
}

/**
 * What a fork's files are, on the fork card: the snapshot in force at the fork turn — its turn, round and time, its
 * name — and, where that turn or a later one wrote in the folder what no snapshot holds (its snapshot failed, or ran
 * past its time), that the files miss it: the files named, and what commands wrote. `missing` is empty where none did.
 * @param {{ ref: string, turn?: number | null, round?: number | null, at?: number | null, unheld?: { turn: number, files?: string[], command?: boolean }[] }} tree
 * @param {number} n  the fork turn @param {Date} [now]
 * @returns {{ held: string, missing: string }}
 */
export function forkTreeWords(tree, n, now = new Date()) {
  const when = [`turn ${tree.turn ?? n}`, ...(tree.round != null ? [`round ${tree.round}`] : []), ...(tree.at ? [messageTimeLabel(tree.at, now)] : [])].join(", ");
  const held = `Files as of ${when} (${String(tree.ref).replace(/^refs\/filament\/snapshots\//, "")})`;
  const notes = tree.unheld || [];
  if (!notes.length) return { held, missing: "" };
  const files = [...new Set(notes.flatMap((u) => u.files || []))];
  const turns = [...new Set(notes.map((u) => u.turn))].sort((a, b) => a - b);
  const named = files.length ? `${files.slice(0, 5).join(", ")}${files.length > 5 ? ` and ${files.length - 5} more` : ""}` : "";
  const ran = notes.some((u) => u.command) ? "what commands wrote" : "";
  const whose = turns.length === 1 ? `turn ${turns[0]}` : `turns ${turns.slice(0, -1).join(", ")} and ${turns.at(-1)}`;
  return { held, missing: `Not in them: what ${whose} wrote after — ${[named, ran].filter(Boolean).join(", and ")}; the folder's snapshot failed then` };
}

/** The selection limits: at most 8 quoted selections, 8,000 characters each. */
export const SELECTION_LIMITS = { max: 8, chars: 8000 };

/**
 * A name's possessive, as a sentence says it: "Methodical's", and an apostrophe alone after a name that ends in s —
 * "BugHunters'", "Builders'". The server's copy is core/text.js's, pinned equal by test/bughunters.test.js.
 * @param {string} name
 */
export const possessive = (name) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

/**
 * A past chat tagged in a message (the owner's word of 10-26, the Designer's): `[its title](chat:<id>)`, written where
 * it was typed. The model reads it as it is — its memory tool loads the chat by that id where the request needs it —
 * and the bubble draws it as the chat's chip; nothing is pasted in at Send. Its title's brackets are escaped. The
 * server's copy is services/agent-cards.js's `CHAT_LINK`, pinned equal by test/chat-tag.test.js.
 */
export const CHAT_LINK = /\[((?:\\.|[^\]\\\n]){1,200})\]\(chat:([A-Za-z0-9_-]{1,64})\)/g;
/**
 * A project file's path as a tag holds it bare: letters, digits and `_ . -` in parts between `/`, a letter in it, its
 * last part with a `.` inside it (`loop.js`, `.gitignore`) — or a folder's, ending with its `/`. So an npm scope
 * (`@types/node`), an agent's tag and a number are no file, and a `.` that ends a sentence is the sentence's.
 */
const FILE_PATH = String.raw`(?=[\w./-]*[A-Za-z])(?:[\w.-]+\/)*(?:[\w.-]*\.[\w-]+|(?<=\/))`;
/**
 * A project file tagged in a message with `@` (the owner's of 11-04: "press @ and tag the files from a project"): its
 * path bare (`FILE_PATH`) or, where it is not one, in quotes (`@"docs/My Notes.md"`, `fileTag`), its lines after it
 * (`#L10-40`), where the path ends — no part of a longer word (`@types/node` is no folder `types/`). It holds no
 * group of its own.
 */
const FILE_WORD = String.raw`@(?:"[^"\n]{1,300}"|${FILE_PATH})(?:#L\d+(?:-\d+)?)?(?![\w/-]|\.[\w-])`;
/**
 * A file's tag typed out whole, as the message box draws it as a chip (composer/rich-box.js): after a space, a `(` or
 * the text's start, and a space after it — a sentence's stop or comma between. It holds no group of its own.
 */
export const FILE_MENTION = new RegExp(String.raw`(?<=^|[\s(])${FILE_WORD}(?=[.,;:!?)]*\s)`, "g");
/** A path as a tag can hold it bare. */
const BARE_PATH = new RegExp(String.raw`^${FILE_PATH}$`);
/** Code in a text: a fenced block, to its end where it is not closed, and inline code. */
const CODE = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g;
/**
 * Whether a place in a text is in code, as the message box and the bubble read it: a file's tag there — a decorator
 * (`@pytest.fixture`) in pasted code — stays its words. @param {string} text @returns {(at: number) => boolean}
 */
export const inCode = (text) => {
  const spans = [...text.matchAll(CODE)].map((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length]);
  return (at) => spans.some(([a, b]) => at >= a && at < b);
};
/**
 * The tag of a project file or folder, as the `@` list writes it: `@src/app/loop.js`, or in quotes where the path is no
 * bare one (`@"docs/My Notes.md"`, `@"Makefile"`) — so it reads back whole, as the chip and the bubble read it. A path
 * that holds a quote or a line's end, which no tag holds, goes bare: its words, never a chip.
 * @param {string} path
 */
export const fileTag = (path) => (BARE_PATH.test(path) || /["\n]/.test(path) ? `@${path}` : `@"${path}"`);
/**
 * What a file's tag names: its path, unquoted, and its lines (`#L10-40`, "" for none). @param {string} tag  with its `@`
 * @returns {{ path: string, range: string }}
 */
export const fileOfTag = (tag) => {
  const range = /#L\d+(?:-\d+)?$/.exec(tag)?.[0] || "";
  const word = tag.slice(1, tag.length - range.length);
  return { path: word.startsWith('"') && word.endsWith('"') && word.length > 1 ? word.slice(1, -1) : word, range };
};

/**
 * A chat's tag, as the `@` and `#` panels write it: its title — or its first words, or its id — on one line, cut near
 * 60 characters, its brackets escaped.
 * @param {string} title @param {string} id
 */
export function chatTag(title, id) {
  const words = String(title || "").replace(/\s+/g, " ").trim() || String(id);
  const cut = words.length > 60 ? `${words.slice(0, 59).trimEnd()}…` : words;
  return `[${cut.replace(/[\\[\]]/g, (c) => `\\${c}`)}](chat:${id})`;
}

/** A text with each chat tagged in it by its title alone, for a place that shows words and no links. @param {string} text */
export const chatTagWords = (text) => String(text || "").replace(CHAT_LINK, (_, title) => title.replace(/\\(.)/g, "$1"));

/** A text's first line, as plain words: the markdown's marks dropped. @param {string} text */
export function firstLine(text) {
  const line = String(text || "").split("\n").map((l) => l.trim()).find((l) => l && !/^(```|---+$|\*\*\*+$)/.test(l)) || "";
  return line.replace(/^(#{1,6}|>|[-*+]|\d+[.)])\s+/, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/`([^`]+)`/g, "$1");
}

/** The skills' names the page has read (the `$` list's reads, `noteSkillNames`): what a sent `$<name>` chips by. */
const skillNames = new Set();
let skillsRead = false;
/**
 * The skills a list or a picker offers: all but Filament's own that its index, filament-skill, leads to (`guide`), which
 * an agent loads by name as it needs one (the owner's of 12-26). One turned on somewhere shows there, to turn off.
 * @template {{ guide?: boolean, on?: { on?: boolean } }} S @param {readonly S[] | null | undefined} skills @returns {S[]}
 */
export const listedSkills = (skills) => (skills || []).filter((s) => !s?.guide || s.on?.on === true);

/** The page read the skills: their names, as each is called — yours, and the plugins' `<plugin>:<name>`. @param {Iterable<string>} names */
export function noteSkillNames(names) {
  for (const n of names) if (n) skillNames.add(String(n));
  skillsRead = true;
}

/**
 * Whether a `$<word>` of a sent message names a skill, as the server calls one — by its name as written (the Hunter's of
 * 10-28: a name may hold capitals, a leading digit or a dot). Once the page has read the skills, a name it knows; before
 * that, a word in lower case: `$HOME`, `$Path` and `$5` are a variable and a price. @param {string} word
 */
const namesSkill = (word) => (skillsRead ? skillNames.has(word) : /^[a-z][a-z0-9._:-]*$/.test(word));

/**
 * `@file` / `/command` / `#session` / `$skill` references inside plain text, and the chats it tags (`CHAT_LINK`),
 * for the user bubble's chips. A project file's tag (`FILE_WORD`) is read first: its path (`file`, a folder's ending
 * with `/`) and its lines (`@src/a.js#L10-40`, `range`), unquoted. A chat's title holds no reference of its own. A
 * skill's `$<name>` is a skill's name (`namesSkill`), a `.` or `:` after it the sentence's.
 * @param {string} text
 * @returns {Array<{ kind: "text", text: string } | { kind: "ref", mark: string, name: string, file?: string, range?: string } | { kind: "chat", title: string, id: string }>}
 */
export function referenceChips(text) {
  const s = String(text || "");
  /** @type {{ at: number, end: number, part: { kind: "ref", mark: string, name: string, file?: string, range?: string } | { kind: "chat", title: string, id: string } }[]} */
  const found = [...s.matchAll(CHAT_LINK)].map((m) => {
    const at = m.index ?? 0;
    return { at, end: at + m[0].length, part: { kind: /** @type {const} */ ("chat"), title: m[1].replace(/\\(.)/g, "$1"), id: m[2] } };
  });
  const inChat = (/** @type {number} */ at) => found.some((c) => at >= c.at && at < c.end);
  const code = inCode(s);
  const re = new RegExp(String.raw`(?:^|[\s(])(${FILE_WORD})|(?:^|[\s(])([@/#])([A-Za-z0-9_./\\:-]{1,80})|(?:^|[\s(])(\$)([A-Za-z0-9][A-Za-z0-9._:-]{0,79})(?![A-Za-z0-9_])`, "g");
  let m;
  while ((m = re.exec(s))) {
    if (m[1]) {
      const at = m.index + m[0].length - m[1].length;
      const { path, range } = fileOfTag(m[1]);
      // A file's tag in code is its words, as the message box leaves it.
      if (!inChat(at) && !code(at)) found.push({ at, end: at + m[1].length, part: { kind: "ref", mark: "@", name: `${path}${range}`, file: path, ...(range ? { range } : {}) } });
      continue;
    }
    const mark = m[2] || m[4];
    const typed = m[3] || m[5];
    const at = m.index + m[0].length - mark.length - typed.length;
    const name = mark === "$" ? typed.replace(/[.:]+$/, "") : typed;
    if (mark === "$" && !namesSkill(name)) continue;
    if (!inChat(at)) found.push({ at, end: at + mark.length + name.length, part: { kind: "ref", mark, name } });
  }
  found.sort((a, b) => a.at - b.at);
  /** @type {ReturnType<typeof referenceChips>} */
  const out = [];
  let cursor = 0;
  for (const f of found) {
    if (f.at > cursor) out.push({ kind: "text", text: s.slice(cursor, f.at) });
    out.push(f.part);
    cursor = f.end;
  }
  if (cursor < s.length) out.push({ kind: "text", text: s.slice(cursor) });
  return out;
}

/**
 * The source in the page's words (D6): a layer name, or `preset` — a card kept from before presets went names the
 * one a value came from (`preset max`), "the applied preset" otherwise. The layer words are pinned equal to the server's
 * `sourceWord` by a test.
 * @param {string | null | undefined} source @param {string | null | undefined} [preset]
 */
export function sourceWords(source, preset) {
  return source === "session" ? "this session"
    : source === "orchestrator" ? "the agent the chat runs as"
      : source === "project" ? "this project"
        : source === "global" ? "your global settings"
          : source === "preset" ? (preset ? `preset ${presetWords(preset)}` : "the applied preset")
            : source === "default" ? "the built-in default"
              : "another layer";
}

const PERMISSION_WORDS = { "read-only": "Read-only", edit: "Edit automatically", ask: "Ask before changes", auto: "Full access" };
/** A permission mode's name. @param {string} mode */
export const permissionWords = (mode) => PERMISSION_WORDS[/** @type {keyof typeof PERMISSION_WORDS} */ (mode)] || mode;
const EFFORT_WORDS = { none: "None", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };

/**
 * A turn's files written outside any repository, in its files card (HarnessV4_Four_Plan FO-D27): the card's head where
 * the turn wrote nowhere else ("2 files written outside git"), else a line at its foot ("1 more written outside git").
 * @param {number} n @param {boolean} alone
 */
export const outsideGitWords = (n, alone) => (alone ? `${n} file${n === 1 ? "" : "s"} written outside git` : `${n} more written outside git`);

/**
 * What a turn does before its request reaches the model, beside the live fold's timer (HarnessV3-CodebasePass
 * decision 1): a compaction at the line runs first, and a summary can take minutes; memory recalls; a coding agent
 * starts, opens its session, switches its mode (HarnessV3-FailurePoints §5.1 item 2); a new worktree's template is
 * copied in (HarnessV4_Four_Plan FO-D36); at this Filament's first start, the coding agent moves to its new program
 * (app/agent-updates.js `beforeTurns`). Empty when there is no phase.
 * @param {{ kind?: string, method?: string | null, step?: string, agent?: string, to?: string,
 *   copy?: { done: number, total: number, entry?: string } | null } | null | undefined} phase
 */
export function turnPhaseWords(phase) {
  if (phase?.kind === "updating") return `updating ${phase.agent || "the agent"} first — ${beforeTurnsWords({ version: phase.to || "its new version", step: phase.step })}; your message goes to it once it's in`;
  if (phase?.kind === "agent") {
    const who = phase.agent || "the agent";
    const to = phase.to || "";
    switch (phase.step) {
      case "starting": return `starting ${who}`;
      case "resuming": return `resuming ${who}'s session`;
      case "opening": return `opening ${who}'s session`;
      case "commands": return `waiting for ${who} to say its commands`;
      case "mode": return `switching ${who} to ${to ? `${to} mode` : "another mode"}`;
      case "model": return `switching ${who} to ${to || "another model"}`;
      case "effort": return `setting ${who}'s effort${to ? ` to ${to}` : ""}`;
    }
    return "";
  }
  if (phase?.kind === "recalling") return "recalling memory first — your message goes to the model once it's done";
  if (phase?.kind === "copying") {
    // The worktree template's copy (HarnessV4_Four_Plan FO-D36): the entry it is on, and how far it got.
    const c = phase.copy;
    const at = c && c.total ? ` — ${c.entry ? `${c.entry}, ` : ""}${sizeWords(c.done)} of ${sizeWords(c.total)}` : "";
    return `copying into the worktree first${at}; your message goes to the model once it's done`;
  }
  if (phase?.kind !== "compacting") return "";
  if (phase.method === "own") return "compacting first — the agent is compacting its own context; your message goes to it once that's done";
  const how = phase.method === "fold" ? "folding the older turns" : "summarizing the history";
  return `compacting first — ${how}; the model is asked once it's done`;
}

/**
 * What a sub-agent was handed of the session, as a fact beside its model (the transcript's dispatch row, the viewer's
 * title): the view by its name (U3, UX-4) — "sees Folded" — or "a live copy of the main agent"; "" for the task alone.
 * @param {unknown} view
 */
export function subagentViewFact(view) {
  const id = String(view ?? "");
  if (id === "fork") return "a live copy of the main agent";
  return id !== "none" && SUBAGENT_VIEW_WORDS.some((v) => v.id === id) ? `sees ${nameIn(SUBAGENT_VIEW_WORDS, id)}` : "";
}

/** How many a list holds, in words: "none", "1 folder", "3 folders". @param {unknown} list @param {string} one */
const countWords = (list, one) => {
  const n = Array.isArray(list) ? list.length : 0;
  return n === 0 ? "none" : `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;
};

/**
 * One settings change in plain words — the timeline's boundary row and the change card say what moved without a
 * dotted path or a JSON dump: "Effort: Max", "Memory off". A knob with no words of its own reads as its short name and
 * value. `to` undefined means the knob inherits again; `from` (when the change carries it) lets a list say what it
 * gained or lost — the connectors, the language servers.
 * @param {string} path @param {any} [to] @param {any} [from]
 */
export function settingChangeWords(path, to, from) {
  const reset = to === undefined || to === null;
  const short = (/** @type {any} */ v) => (typeof v === "string" ? v : typeof v === "boolean" ? (v ? "on" : "off") : typeof v === "number" ? v.toLocaleString() : JSON.stringify(v));
  switch (path) {
    case "model.name": return reset ? "Model: the default" : `Model: ${String(to).replace(/^agent\//, "")}`;
    case "model.effort": return reset ? "Effort: the model's default" : `Effort: ${EFFORT_WORDS[/** @type {keyof typeof EFFORT_WORDS} */ (String(to))] || to}`;
    case "model.codexSpeed": return reset ? "Codex speed follows your settings" : `Codex speed set to ${codexSpeedName(to)} from the next turn`;
    case "model.fast": return reset ? "Speed: the default" : to ? "Fast mode on" : "Fast mode off";
    // How long the provider keeps the chat's prompt cache, as the Cache widget says it (the owner's of 10-29).
    case "model.cacheTtl":
    case "model.defaultCacheTtl": {
      const name = path === "model.cacheTtl" ? "Cache lifetime" : "Default cache lifetime";
      const value = reset ? "the default" : to === "1h-after" ? "1 hour at next rewrite" : to === "1h" ? "1 hour" : "5 min";
      return `${name}: ${value}`;
    }
    case "model.window": return reset ? "Context window: the model's standard" : `Context window: ${Number(to) >= 1e6 ? `${Math.round(Number(to) / 1e5) / 10}M` : `${Math.round(Number(to) / 1000)}K`}`;
    case "loop.permissions": return reset ? "Permissions: the default" : `Permissions: ${permissionWords(String(to))}`;
    case "context.compaction.thresholdPercent": return reset ? "Compaction line: the default" : `Compaction line: ${to}%`;
    case "context.compaction.most": return reset ? "The compaction line's ceiling: the default" : Number(to) > 0 ? `The compaction line reaches ${Math.round(Number(to) / 1000)}K tokens at most` : "The compaction line has no ceiling";
    case "context.compaction.mode": return reset ? "When the chat is full: the default" : to === "ask" ? "When the chat is full: Ask me" : "When the chat is full: Just do it";
    case "context.compaction.resumeQuestion": return reset ? "When the cache is cold: the default" : to === false ? "When the cache is cold: Just send" : "When the cache is cold: Ask me";
    case "context.compaction.changeQuestion": return reset ? "After an update: the default" : to === false ? "After an update: Just send" : "After an update: Ask me";
    case "context.compaction.method": return reset ? "Makes room by: the default" : `Makes room by: ${methodOf(String(to)).name}`;
    // Who writes a summary (the owner's rules of 10-31), and the most an instant fold may leave of the earlier turns.
    case "context.compaction.writer": return reset ? "Summaries written by: the default" : to === "session" ? "Summaries written by: the same model" : "Summaries written by: a side model";
    case "context.compaction.instantTokens": return reset ? "Instant fold up to: the default" : Number(to) > 0 ? `Instant fold up to ${Number(to) >= 1000 ? `${Math.round(Number(to) / 1000)}K` : Number(to).toLocaleString()} of the earlier turns` : "Instant fold: off";
    case "context.compaction.agent": return reset ? "Makes room by: the suggested way" : `Makes room by: ${wayName(String(to))}`;
    case "context.compaction.follow": return "Background copy summaries (retired)";
    // Whom the chat's main agent may ask by itself (HarnessV4_Tasks E15 step 3), by the tags you type.
    case "subagents.ask": return reset ? "Your agent may use: as in Library" : `Your agent may use: ${Array.isArray(to) && to.length ? to.map((t) => `@${t}`).join(", ") : "nobody"}`;
    // The teams it may send on the side by itself (U13-D9), by their keys.
    case "subagents.teams": return reset ? "Your agent may send: the default" : `Your agent may send: ${Array.isArray(to) && to.length ? to.join(", ") : "no team"}`;
    // How another agent's result reaches the agent while it works (HarnessV4_Envelopes_Plan EN5), as its row says it.
    case "subagents.envelopes": return reset ? "Other agents' results: the default" : to === "whole" ? "Other agents' results reach your agent whole" : "Other agents' results reach your agent sealed while it works";
    // The chat's own Parallelize tasks (the owner's of 11-16: its card's Always accept in this chat), by its row's words.
    case "subagents.stopWithTurn": return reset ? "Sub-agents at a Stop: the default" : to ? "A Stop ends this chat's sub-agents too" : "A Stop leaves this chat's background sub-agents at work";
    case "subagents.parallelize": return reset ? "Sub-agents that change files: as Settings › Experimental says" : to ? "Sub-agents that change files start without asking in this chat" : "Sub-agents that change files ask first in this chat";
    case "context.carry": return reset ? "A fresh agent session carries: the default" : `A fresh agent session carries: ${nameIn(CARRY_WORDS, String(to))}`;
    case "fork.transcript": return reset ? "Forks carry: the default" : `Forks carry: ${nameIn(FORK_TRANSCRIPT_WORDS, String(to))}`;
    case "memory.enabled": return reset ? "Memory: the default" : to ? "Memory on" : "Memory off";
    // Memory's In new chats (HarnessV4_Settings_Plan HS-3), by its rows' names.
    case "memory.briefing": return reset ? "The briefing: the default" : to ? "The briefing on" : "The briefing off";
    case "memory.turnBlock": return reset ? "Memory on each message: the default" : to ? "Memory on each message" : "No memory on each message";
    case "memory.tools": return reset ? "Memory's tools: the default" : to ? "Memory's tools on" : "Memory's tools off";
    case "memory.learn": return reset ? "Learning from chats: the default" : to ? "Learns from chats" : "Learns nothing from chats";
    // Settings › Memory under a project (the owner's of 11-09), by its rows' names.
    case "privacy.learn": return reset ? "Memory reads its chats: inherits again" : to ? "Memory reads its chats" : "Memory reads none of its chats";
    case "privacy.index": return reset ? "Searchable: inherits again" : to ? "Its chats are searchable" : "Its chats are kept out of search";
    // Teams' settings, on a chat's changes kept from before Teams became orchestrators.
    case "engine.mode": return reset ? "Engine: the model" : to === "team" ? "Engine: a team" : "Engine: the model";
    case "engine.team": return reset ? "Team: none" : `Team: ${to}`;
    case "engine.supervise": return reset ? "The lead reads along: the default" : to ? "The lead reads along with its workers" : "The lead looks at its workers only when it waits";
    case "engine.lookSeconds": return reset ? "The lead's looks: the default pace" : Number(to) === 0 ? "The lead looks whenever a worker moves" : Number(to) >= 60 && Number(to) % 60 === 0 ? `The lead looks every ${Number(to) / 60} min` : `The lead looks every ${Number(to).toLocaleString()} s`;
    case "display.title": return reset ? "Title cleared" : `Renamed "${to}"`;
    case "plugins.mcp": return reset ? "Connectors inherit again" : mcpChangeWords(Array.isArray(from) ? from : [], Array.isArray(to) ? to : []);
    // Settings › Permissions and Instructions (HarnessV4_Settings_Plan HS-3), by their rows' names.
    case "loop.addedFolders": return reset ? "Folders it may also read: inherits again" : `Folders it may also read: ${countWords(to, "folder")}`;
    case "loop.rules": return reset ? "Rules: inherits again" : `Rules: ${countWords(to, "rule")}`;
    case "privacy.bashDeny": return reset ? "Commands it never runs: inherits again" : `Commands it never runs: ${countWords(to, "pattern")}`;
    case "privacy.redact": return reset ? "Text hidden from the model: inherits again" : `Text hidden from the model: ${countWords(to, "pattern")}`;
    case "loop.verify.afterEdits": return reset ? "Check after each edit: none" : `Check after each edit: ${to}`;
    case "loop.learnedPermissions.enabled": return reset ? "Learning from approvals: the default" : to ? "Learns from approvals" : "Asks every time";
    // The forked steer's switch (the owner's of 11-04), by its row's name.
    case "loop.steerFork": return reset ? "Sends your messages straight to the agent: the default" : to ? "Weighs your messages aside" : "Sends your messages straight to the agent";
    case "loop.learnedPermissions.afterApprovals": return reset ? "Offered in Memory after: the default" : `Memory offers a rule after ${Number(to).toLocaleString()} approvals`;
    case "instructions.session": return reset || !to ? "What every chat is also told: nothing" : "What every chat is also told: changed";
    case "instructions.userFiles": return reset || !Array.isArray(to) || !to.length ? "Your files read in every chat: none" : `Your files read in every chat: ${to.join(", ")}`;
    case "instructions.files": return reset ? "Project instruction files: the default" : `Project instruction files: ${countWords(to, "file")}`;
    case "instructions.load": return reset ? "Instruction files: the default" : to ? "Reads instruction files" : "Reads no instruction files";
    case "skills.on": {
      // Library › Skills' switches and the Start board's (HarnessV4_Skills_Plan S1-6): the skills a place turns on, and off.
      const list = Array.isArray(to) ? to : [];
      const named = (/** @type {boolean} */ on) => list.filter((e) => (e?.enabled !== false) === on).map((e) => String(e?.name));
      const [on, off] = [named(true), named(false)];
      return reset || !list.length ? "Skills: inherits again" : [on.length ? `Skills on: ${on.join(", ")}` : "", off.length ? `Skills off: ${off.join(", ")}` : ""].filter(Boolean).join(" · ");
    }
    case "lsp.servers": {
      // Settings › Language servers (the owner's LSP of 11-04): what moved, by each server's name, where the value before
      // is known (a chat's card); else the list as it stands: yours, then the ones switched on and off.
      if (reset) return "Language servers: inherits again";
      if (Array.isArray(from)) return lspChangeWords(from, Array.isArray(to) ? to : []);
      const list = (Array.isArray(to) ? to : []).filter((e) => typeof e?.name === "string");
      const switched = (/** @type {boolean} */ on) => list.filter((e) => e.command == null && (e.enabled !== false) === on).map((e) => e.name);
      const yours = list.filter((e) => e.command != null).map((e) => `${e.name}${e.enabled === false ? " (off)" : ""}`);
      const [on, off] = [switched(true), switched(false)];
      return [yours.length ? `Your language servers: ${yours.join(", ")}` : "", on.length ? `Language servers on: ${on.join(", ")}` : "", off.length ? `Language servers off: ${off.join(", ")}` : ""].filter(Boolean).join(" · ") || "Language servers: none of your own, none switched off";
    }
    case "hooks": return reset ? "Hooks: inherits again" : `Hooks: ${countWords(to, "hook")}`;
    case "plugins.web.fetch": return reset ? "Reading web pages: the default" : to ? "Reads web pages" : "Reads no web pages";
    case "plugins.web.search": return reset ? "Web search: the default" : to ? "Searches the web" : "Searches no web";
    case "plugins.accounts": return reset ? "Agent account access: the default" : to ? "Brings what your agents' own accounts add" : "Leaves out what your agents' own accounts add";
    case "plugins.browser": return reset ? "The browser: the default" : to ? "Drives a browser" : "Drives no browser";
    default: {
      const name = path.slice(path.indexOf(".") + 1) || path;
      return reset ? `${name}: inherits again` : `${name}: ${short(to)}`;
    }
  }
}

/** The knobs a divider says where the conversation's engine changes (VW-D8): which engine answers, and which team. */
const DIVIDER_SAYS = new Set(["engine.mode", "engine.team"]);

/**
 * Show only changes the history can name. A divider already describes the engine and team.
 * @param {{ changes?: { path: string, to?: any, from?: any }[] }} b @param {boolean} divider
 * @returns {string[] | null}
 */
export function settingsRowWords(b, divider) {
  const moved = (Array.isArray(b.changes) ? b.changes : []).filter((c) => !(divider && DIVIDER_SAYS.has(String(c.path))));
  if (!moved.length) return null;
  return moved.map(c => {
    const words = settingChangeWords(String(c.path), c.to, c.from);
    return ["model.effort", "model.name", "model.window", "loop.permissions"].includes(c.path)
      ? words.replace(": ", " → ") : words;
  });
}

/** An artifact's address: its own card says it, never a website's (AFC-77). @param {string} url */
const isArtifactAddress = (url) => {
  try {
    return new URL(url).hostname.endsWith(`.${ART_DOMAIN}`);
  } catch {
    return false;
  }
};

/** Unique http(s) URLs in assistant text, for the website preview card. @param {string} text */
export function websiteCardsFrom(text) {
  const urls = [];
  const re = /\bhttps?:\/\/[^\s)<\]"'`]+/g;
  const s = String(text || "");
  let m;
  while ((m = re.exec(s))) {
    const u = m[0].replace(/[.,;:!?)]+$/, "");
    if (u && !urls.includes(u) && !isArtifactAddress(u)) urls.push(u);
    if (urls.length >= 3) break;
  }
  return urls.map((url) => {
    try {
      const p = new URL(url);
      return { url, title: p.hostname.replace(/^www\./, ""), kind: "Website" };
    } catch {
      return { url, title: url, kind: "Website" };
    }
  });
}

/**
 * Paths a finished write/edit this round touched — the file-change card's list.
 * We do not invent +N/−N without a diff; the card shows the count of files.
 * @param {Iterable<any>} tools
 */
export function fileChangePaths(tools) {
  const files = [];
  for (const t of tools || []) {
    const name = String(t?.name || "").toLowerCase();
    if (name !== "write" && name !== "edit") continue;
    if (t.state && t.state !== "done") continue;
    const raw = t.args?.path || t.args?.file_path || (typeof t.args === "string" ? t.args : "");
    const path = String(raw || "").split("\n")[0].trim();
    if (path && !files.includes(path)) files.push(path);
  }
  return files;
}

/**
 * The machine a chat that is none of this one's lives on, as a link to it is drawn (lib/chat-open.js `chatThereEl`):
 * its Filament's id as a desktop app keeps it, in lower case ("" where it is not known), and its name.
 * @typedef {{ id: string, name: string }} ThereMachine
 */

/**
 * The words a way on sends again for a turn — Retry, Compact and send, Continue on (HarnessV3-ACP AC3-6): what the
 * developer typed, "" for attachments alone; "continue" for a turn its coding agent began by itself (AC3-9), whose
 * words were Filament's. A thread's brief (`brief`) has none: its words are its starter's agent's, and go again only as
 * the brief they were (`againOf`), never as the person's message. Nor has a watcher's wake (`watched`), whose words
 * are what the watcher heard, nor the first message of a chat Filament made for it (`opening`): none is the person's
 * to send (r-doors, 11-12: a Retry sent each as their message, in the chat's own mode).
 * @param {{ userText?: string, own?: unknown, brief?: { text?: string } | null, watched?: unknown, opening?: unknown }} turn
 */
export function wordsAgain(turn) {
  if (turn.own) return "continue";
  if (turn.brief || turn.watched || turn.opening) return "";
  return turn.userText && turn.userText !== "(attachments)" ? turn.userText : "";
}

/**
 * The watcher's run a failed wake's Retry asks Filament for again (`againOf`'s `wake`): which watcher woke the chat,
 * as its turn keeps it (`watch`, history.js), and the turn's number on record — the page sends no word of the wake,
 * which Filament reads from the chat's own record. Null where the turn keeps none of who woke it.
 * @param {{ watched?: unknown, watch?: { id?: unknown, project?: unknown } | null, n?: unknown }} turn
 * @returns {{ project: string, id: string, turn: number } | null}
 */
const wakeOf = (turn) =>
  turn.watched && typeof turn.watch?.id === "string" && typeof turn.watch.project === "string" && Number.isInteger(turn.n) && Number(turn.n) > 0
    ? { project: turn.watch.project, id: turn.watch.id, turn: Number(turn.n) }
    : null;

/**
 * Whether a turn's message is never sent again from the page (r-doors, 11-12), so its failure offers no Retry: the
 * first message of a chat Filament made for it — a routine's run, a Space ask's, a team's opening (`opening`) —,
 * which that chat takes once, as its run's; and a watcher's wake that keeps nothing of who woke it, which no watcher
 * can be asked to run again. Either sent again would be the person's message.
 * @param {{ accountRecovery?: unknown, accountRecoveryOf?: unknown, opening?: unknown, watched?: unknown, watch?: { id?: unknown, project?: unknown } | null, n?: unknown }} turn
 */
export const sentOnce = (turn) => !!turn.accountRecovery || !!turn.accountRecoveryOf || !!turn.opening || (!!turn.watched && !wakeOf(turn));

/** @param {any} turn */
export const canResumeLimit = (turn) => !sentOnce(turn) || (turn.accountRecovery?.manual === true &&
  turn.accountRecovery.state === "paused" && !turn.accountRecoveryOf && !turn.opening && !turn.watched);

/**
 * The whole message a way on sends again for a turn — Retry, Compact and send, Send as it is, Don't ask again, Switch
 * and send, Continue on: its words (`wordsAgain`) and what went with them. A turn this page sent keeps the composer's
 * own list (`sent`: pictures and files); a turn drawn from the record gives back its pictures, named as its
 * attachments name them, and its PDFs under their own names. A turn its agent began by itself had nothing with it. A
 * thread's brief goes again as the brief it was (`brief`: Filament's one block, as history.js `briefOf` read it from the
 * turn's message), with no words and nothing beside it — nothing at all where the block could not be read. A watcher's
 * wake goes again as the watcher's run (`wake`, `wakeOf`): no words and nothing beside it, Filament asked by the
 * turn's number. A message that is never sent again from the page (`sentOnce`) gives nothing, and says so (`once`).
 * @param {{ accountRecovery?: unknown, accountRecoveryOf?: unknown, userText?: string, own?: unknown, brief?: { from?: string | null, title?: string, text?: string } | null, briefBlock?: string, watched?: unknown, watch?: any, opening?: unknown, n?: unknown, sent?: any[], attachments?: any[], userContent?: any[] }} turn
 * @returns {{ text: string, attachments: any[], brief?: string, wake?: { project: string, id: string, turn: number }, once?: true }}
 */
export function againOf(turn) {
  if (sentOnce(turn)) return { text: "", attachments: [], once: true };
  const text = wordsAgain(turn);
  if (turn.own) return { text, attachments: [] };
  if (turn.brief) return { text, attachments: [], ...(turn.briefBlock ? { brief: String(turn.briefBlock) } : {}) };
  if (turn.watched) return { text, attachments: [], wake: /** @type {NonNullable<ReturnType<typeof wakeOf>>} */ (wakeOf(turn)) };
  if (Array.isArray(turn.sent)) return { text, attachments: turn.sent };
  const names = (turn.attachments || []).filter((a) => a?.kind === "image").map((a) => String(a.name || ""));
  /** @type {any[]} */
  const attachments = [];
  let i = 0;
  for (const b of Array.isArray(turn.userContent) ? turn.userContent : []) {
    const s = b?.source;
    if (b?.type === "document" && s?.type === "base64" && s.media_type === "application/pdf" && s.data) {
      const data = String(s.data);
      attachments.push({ kind: "pdf", name: String(b.title || "document.pdf"), size: Math.floor((data.length * 3) / 4), type: "application/pdf", data });
      continue;
    }
    if (b?.type !== "image") continue;
    const name = names[i++] || "picture";
    if (s?.type !== "base64" || !s.data) continue;
    const data = String(s.data);
    attachments.push({ kind: "image", name, size: Math.floor((data.length * 3) / 4), type: String(s.media_type || "image/png"), data });
  }
  return { text, attachments };
}

/**
 * Whether a coding agent's run takes what is typed while it works, as the run says: queued at the agent, which takes
 * it at its next step (`queued`, HarnessV3-FailurePoints §7.2), into its running turn (`live`, HarnessV3-ACP AC3-1), at
 * its next step (`next`, AC-D6), or with Filament's next tool answer to it, relayed as the person's (`tail`); else it
 * waits for the turn's end.
 * @param {string | null | undefined} steer
 */
export const agentTakesWords = (steer) => steer === "queued" || steer === "live" || steer === "next" || steer === "tail";

/**
 * What is said when what is typed waits for a coding agent's running turn (HarnessV3-ACP AC3-1): it goes out when the
 * turn ends — a turn the agent began by itself (AC3-9) named as its own.
 * @param {string | null} [own]  the agent, for a turn of its own
 */
export function agentQueuesWords(own) {
  return own
    ? `Queued — ${own} is working on its own; your message goes out when it's done`
    : "Queued — this agent can't take a message mid-turn; it goes out when this turn ends";
}

/**
 * What a turn waits for, in its run's words, where the line under it says them (the owner's of 11-04: "it should be
 * mentioned somewhere above composer or maybe at the end of your transcript why the turn is currently blocked"): "waiting
 * for Reviewer “Map the code” to report". "" where it waits for nothing it named, or for a model call's retry or
 * slot, which their own row says; the developer's own launch, as the fold says it.
 * @param {{ to?: string, why?: string, retry?: any, queue?: any } | null | undefined} e
 */
export function waitingWords(e) {
  if (e?.to !== "waiting" || e.retry || e.queue) return "";
  const why = String(e.why || "");
  return DEVELOPERS_WAIT.test(why) ? "waiting for your agent" : why;
}

/**
 * A tool's own name in words, and its MCP server's: `mcp__github__issue_read` is "Issue read" of "github", and
 * `ReportFindings` is "Report findings" of none.
 * @param {string} name @returns {{ tool: string, server: string }}
 */
export function toolWords(name) {
  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  const words = (m ? m[2] : name).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().replace(/\b[A-Z](?=[a-z])/g, (c) => c.toLowerCase());
  return { tool: words.charAt(0).toUpperCase() + words.slice(1), server: m ? m[1].replace(/^claude_ai_/, "").replace(/_/g, " ") : "" };
}

/** Filament's own tools in words, as the live fold names them. */
const OWN_CALL_WORDS = { wait: "waiting for agents", tasks: "updating the tasks", report: "reporting back" };

/**
 * A running call in a few words, as the live fold names it (HarnessV3-ACP AC1-6): "running npm test", "reading
 * README.md", "editing src/app.js". The card decides — any vocabulary speaks it; a call that carries none is named by
 * its tool. A command whose agent said what it is for reads as those words.
 * @param {any} t  a stub: its card and its name
 * @returns {string}
 */
export function callWords(t) {
  const c = t?.card || null;
  const short = (/** @type {string} */ s) => (s.length > 60 ? `${s.slice(0, 59)}…` : s);
  if (c?.said) return short(String(c.said));
  const subject = short(String(c?.subject ?? ""));
  const name = String(t?.name || "");
  const on = (/** @type {string} */ verb) => (subject ? `${verb} ${subject}` : verb);
  switch (c?.kind) {
    case "read": return on("reading");
    case "search": return on("searching");
    case "list": return on("listing");
    case "write": return on("writing");
    case "edit": return on("editing");
    case "shell":
      return on(c.title === "Run in background" ? "starting" : c.title === "Read output" ? "reading the output of" : c.title === "Stop" ? "stopping" : "running");
    case "background": return on("starting");
    case "web": return on(c.title === "Search the web" ? "searching the web for" : "fetching");
    case "ask": return "waiting for your answer";
    case "proposal": return "proposing a plan";
    case "todo": return "planning";
    // The agent tool's stop of a sub-agent (core/tool-vocab.js `SUBAGENT_STOP`) starts no agent's work.
    case "subagent": return c.title === "Stop sub-agent" ? on("stopping sub-agent") : subject ? `an agent works on “${subject}”` : "an agent works";
    case "image": return "generating an image";
    // Claude Code's ToolSearch loading the tools it holds back, or looking for them, as Filament's mcp tool does.
    case "other":
      if (c.title === "Load tools") return on("loading");
      if (c.title === "Look for tools") return on("looking for tools:");
      break;
    case "mcp": {
      const m = /^mcp__(.+?)__(.+)$/.exec(name);
      // Filament's mcp tool looking for a server's tools, or loading them (E49): its call of one cards as that tool.
      if (!m && name === "mcp" && c.title) return on(c.title === "Load tools" ? "loading" : c.title === "Look for tools" ? "looking for tools:" : "calling");
      if (!m) return `running ${name}`;
      const { tool, server } = toolWords(name);
      return `using ${server}: ${tool.toLowerCase()}`;
    }
  }
  const own = /** @type {Record<string, string>} */ (OWN_CALL_WORDS)[name.toLowerCase()];
  if (own) return own;
  if (/^filament_memory/i.test(name)) return /search|load/i.test(name) ? "recalling" : "remembering";
  return `running ${c?.title || name || "a tool"}`;
}

/**
 * What the live fold says the turn is doing (AC1-6): where the agent works, once it has worked outside the chat's
 * folder ("in filament-wt", HarnessV4_Git_Plan GW-D65); then the call running now, named; how many run at once; with
 * none running, the loop's own state (`turnStateWords`). Every engine's turn reads the same.
 * @param {any} al  the aligned run (alignEvents)
 * @returns {string}
 */
export function liveWords(al) {
  const where = al?.place ? `in ${placeName(al.place.place)}` : "";
  return [where, doingWords(al)].filter(Boolean).join(" · ");
}

/** What the turn does now, without where. @param {any} al @returns {string} */
function doingWords(al) {
  // An agent's question waits for the person (HarnessV3-ACP AC2-4): that's the turn's state, whichever call asked.
  if (al?.waiting?.length) return "waiting for your answer";
  const running = [...(al?.byRound?.values() || [])]
    .flatMap((c) => c.order.map((/** @type {string} */ id) => c.tools.get(id)))
    .filter((t) => t?.state === "running");
  if (running.length === 1) return callWords(running[0]);
  if (running.length > 1) return `running ${running.length} tool calls`;
  return turnStateWords(al?.turnState);
}

/**
 * A place's own MCP list's change in words, from the list before and after (HarnessV4_Settings_Plan HS-1; "Connector"
 * since the owner's word of 10-26): "Connector fx off", "Connector fx on", "Connector fx added", "Connector fx removed",
 * "Connector fx changed", an account picked, "Connector fx signs in as work" (HarnessV4_Space_Plan S4b), how its tools
 * load, "Connector fx always loaded" or "on demand", and a switch or a pick taken back, "Connector fx: inherits again";
 * several at once, joined. A credential is its placeholder in both lists (maskAnswer), so a new key reads as
 * "changed", never as its value.
 * @param {any[]} from @param {any[]} to
 */
export function mcpChangeWords(from, to) {
  const named = (/** @type {any[]} */ list) => new Map(list.filter((e) => typeof e?.name === "string").map((e) => [e.name, e]));
  const was = named(from);
  const now = named(to);
  const isSwitch = (/** @type {any} */ e) => !e.command && !e.url;
  const off = (/** @type {any} */ e) => e.enabled === false;
  const rest = (/** @type {any} */ e) => JSON.stringify({ ...e, enabled: undefined, account: undefined, load: undefined });
  const as = (/** @type {any} */ e) => (typeof e?.account === "string" && e.account.trim() ? e.account.trim() : "main");
  // How an entry's tools load, in the MCP list's words (lib/mcp-list.js LOAD_WORDS): a server that names none loads on
  // demand; a pick that names none, "", loads as the layers beneath it say.
  const loads = (/** @type {any} */ e) => (e.load === "core" ? "always loaded" : e.load === "on-demand" || !isSwitch(e) ? "on demand" : "");
  const words = [];
  for (const [name, e] of now) {
    const b = was.get(name);
    if (!b) {
      if (!isSwitch(e)) words.push(`Connector ${name} added${off(e) ? ", off" : ""}${e.load === "core" ? ", always loaded" : ""}`);
      else {
        // A pick says what it picks; one that names nothing switches its server on.
        const parts = [
          ...(typeof e.enabled === "boolean" || (typeof e.account !== "string" && !loads(e)) ? [off(e) ? "off" : "on"] : []),
          ...(typeof e.account === "string" ? [`signs in as ${as(e)}`] : []),
          ...(loads(e) ? [loads(e)] : []),
        ];
        words.push(`Connector ${name} ${parts.join(", ")}`);
      }
    } else if (rest(b) !== rest(e)) words.push(`Connector ${name} changed`);
    else {
      const parts = [];
      if (off(b) !== off(e)) parts.push(off(e) ? "off" : "on");
      if (as(b) !== as(e) || typeof b.account !== typeof e.account) parts.push(`signs in as ${as(e)}`);
      if (loads(b) !== loads(e)) parts.push(loads(e) || "loads as it inherits");
      if (parts.length) words.push(`Connector ${name} ${parts.join(", ")}`);
    }
  }
  for (const [name, b] of was) if (!now.has(name)) words.push(isSwitch(b) ? `Connector ${name}: inherits again` : `Connector ${name} removed`);
  return words.join(" · ") || "Connectors changed";
}

/**
 * A place's language servers' change in words, from the list before and after (the owner's LSP of 11-04), as a
 * connector's is said: "Language server pyright off", "Language server pyright on", "Language server zls added", "Language
 * server zls removed", "Language server zls changed", and a switch taken back, "Language server pyright: inherits again";
 * several at once, joined. A server of yours is one with a command; a switch, `{ name, enabled }`, has none.
 * @param {any[]} from @param {any[]} to
 */
export function lspChangeWords(from, to) {
  const named = (/** @type {any[]} */ list) => new Map(list.filter((e) => typeof e?.name === "string").map((e) => [e.name, e]));
  const was = named(from);
  const now = named(to);
  const isSwitch = (/** @type {any} */ e) => e.command == null;
  const onOff = (/** @type {any} */ e) => (e.enabled === false ? "off" : "on");
  const rest = (/** @type {any} */ e) => JSON.stringify({ ...e, enabled: undefined });
  const words = [];
  for (const [name, e] of now) {
    const b = was.get(name);
    // One of yours added where a switch stood, or taken away where a broader layer's switch stands: added, removed.
    if (!b || isSwitch(b) !== isSwitch(e)) words.push(!isSwitch(e) ? `Language server ${name} added${e.enabled === false ? ", off" : ""}` : b ? `Language server ${name} removed` : `Language server ${name} ${onOff(e)}`);
    else if (rest(b) !== rest(e)) words.push(`Language server ${name} changed${onOff(b) !== onOff(e) ? `, ${onOff(e)}` : ""}`);
    else if (onOff(b) !== onOff(e)) words.push(`Language server ${name} ${onOff(e)}`);
  }
  for (const [name, b] of was) if (!now.has(name)) words.push(isSwitch(b) ? `Language server ${name}: inherits again` : `Language server ${name} removed`);
  return words.join(" · ") || "Language servers changed";
}

/**
 * The line a folder's instruction file told stands under: "Told the agent src/ui/AGENTS.md, as it read src/ui/app.js".
 * @param {{ file: string, as: string, how: string }} t
 */
export const toldWords = (t) => `Told the agent ${t.file}, as it ${t.how === "edit" ? "edited" : t.how === "write" ? "wrote" : "read"} ${t.as}`;

/**
 * The line a change of the chat's model or effort taken between two rounds stands under (the owner's of 12-05): another
 * model by the name the page gives it, which carries its level ("Switched to Claude Sonnet 5.5"); any other change in
 * the words the agent read with its results ("Switched the effort from high to low").
 * @param {{ changed: string[], model: string, words: string }} s  a round's `switches` entry (alignEvents)
 */
export const switchedWords = (s) => (s.changed.includes("model") || !s.words ? `Switched to ${prettyModel(s.model) || s.model}` : `Switched ${s.words}`);
/**
 * Whether a round draws a note under its calls: a plan, a hook, a report, a mark, a compaction, a veto, a steer the
 * loop read there — settled too, where it stands in the work (a box that took the next round in kept only that round's
 * notes, and the message left the work; the owner's of 11-05) —, a switch the turn took after it, which the next
 * round's work went to, or (live) a compaction under way.
 * @param {any} cell @param {boolean} live
 */
export function roundNotes(cell, live) {
  return !!(cell?.plan?.length || cell?.hooks?.length || cell?.marks?.length || cell?.detaches?.length || cell?.looks?.length || cell?.reports?.length
    || cell?.envelopes?.length || cell?.opens?.length || cell?.envelopeNotes?.length || cell?.told?.length || cell?.switches?.length
    || cell?.compactions?.length || cell?.rewrites?.length || cell?.vetoed || (cell?.steers || []).some((/** @type {any} */ s) => s.read) || (live && cell?.compacting));
}
