// @ts-check
// What started a turn no person sent, and what holds one: a wake, a letter, a watcher, a flow, a message held, a chat that
// goes on after a restart; each as its row says it.
import { prettyModel } from "../families.js";

/**
 * Why Filament starts no turn by itself in a chat, as a cut turn's mark keeps it (sessions/service.js `ARCHIVED_CHAT`,
 * `ARCHIVED_PROJECT`: the rule's own words, the log's, which name the person in the third person), each as its person
 * reads it (r-itself, 11-12: the line said "the person archived it" to the person). Any other reason is said as kept.
 */
const HELD_YOURS = new Map([
  ["the person archived it", "you archived this chat"],
  ["its project is archived", "this chat's project is archived"],
  ["it came from another machine, and the person has not gone on with it here yet", "this chat came from another machine, and waits for your first message here"],
]);

/** The mark of a cut turn whose coding agent waited on its question (sessions/resume-cut.js `ASK_WAITS`), and what the page says there. */
const ASK_HELD = "its question still waits for the person's answer";
const ASK_HELD_WORDS = "Filament stopped while this turn waited for your answer";

/** Why a team's own chat of an older Filament went on with no cut turn, whatever its mark says: it is kept to read. */
const KEPT_WORDS = "this chat is kept to read: Teams became orchestrators, which lead in the chat they work for";

/**
 * What an open turn of the history says where its reply would stand (HarnessV4_Tasks U1). One a restart cut off says
 * so, and what the next start kept of it from its run's log (`cut`: its rounds and calls, HarnessV4_Tasks A2) — the
 * cards above the line are that work, and the agent has it with the next message. A reply joins the log once it is
 * whole: a turn cut while its first one arrived shows a round and has nothing rebuilt (`logged`), and the line says
 * nothing is kept. One Filament cannot account for keeps its plain words.
 * What became of it, where Filament's start chose (`cut.resume`, HarnessV3-TaskGraph-v2 TG2-D83): it went on with it in
 * the next turn, or did not, and why — the chat archived, or its project, said to the person as theirs (`HELD_YOURS`).
 * `kept`: the chat is a team's own of an older Filament, kept to read (its transcript's `pastTeam`): no message goes on
 * there, whatever words an older Filament's mark holds.
 * @param {{ cutOff?: boolean, cut?: { rounds?: number, tools?: number, logged?: number, resume?: "going" | { held?: string, refused?: string } } | null }} turn
 * @param {{ kept?: boolean }} [o]
 */
export function openTurnWords(turn, { kept = false } = {}) {
  if (!turn.cutOff) return "no reply was recorded for this turn";
  const head = "cut off before its reply — Filament stopped while it ran";
  if (!turn.cut) return head;
  const r = turn.cut.resume;
  const went = r === "going" ? ", and Filament went on with it below" : "";
  const said = r && typeof r === "object" ? String(r.refused || r.held || "") : "";
  if (said === ASK_HELD) return ASK_HELD_WORDS;
  const why = kept ? KEPT_WORDS : HELD_YOURS.get(said) || said;
  const not = why ? `. Filament did not go on by itself: ${why}${kept ? "" : ". Send a message to go on"}` : "";
  const rounds = Number(turn.cut.rounds) || 0, tools = Number(turn.cut.tools) || 0;
  if (!rounds && !tools) return `${head}. Its run's log shows no work before that${went || not}`;
  if (!(Number(turn.cut.logged) > 0)) return `${head}. Nothing of it is kept: it was cut before a reply was whole, and a reply joins its run's log only then${went || not}`;
  const work = [rounds ? `${rounds} round${rounds === 1 ? "" : "s"}` : "", tools ? `${tools} tool call${tools === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");
  return `${head}. What it had done is kept from its run's log (${work})${went || (kept ? not : `: the agent has it with your next message${not}`)}`;
}

/** The turn Filament sent to go on with one a restart cut off (TG2-D83), in its message's place. */
export const RESUMED_WORDS = "Filament went on by itself — a restart cut off the turn above";
/** A Retry that went on in its failed turn's row (the session's `goingOn`), in its message's place: the work above goes on. */
export const GONE_ON_WORDS = "Retried: the turn above goes on from its last finished round";
/** …and why its message is not shown again, on hover. */
export const GONE_ON_TIP = "Retry went on with the turn above where it stopped: its message was not sent again, and the work it had done stays";
/**
 * What began the turn Filament sent where nobody answered the permission card the turn above paused on in its wait
 * (core/card-wait.js, core/turn-by.js `unanswered`): Filament said no for the person, and the agent went on without it.
 */
export const UNANSWERED_WORDS = "Nobody answered the card above in time — Filament said no for you, and the agent went on without it";
/** Filament's line that begins the turn it starts where the chat moved (sessions/switch-question.js `movedOnLine`). */
const MOVED_ON = /^\[Filament: the person moved this chat to you \((.+?)\) from (.+?) while \2's turn ran\./;
/** A side of a move as the page says it: a coding agent by its login's title, a model by the page's name for it. @param {string} n */
const sideNamed = (n) => (/\s/.test(n) ? n : prettyModel(n) || n);
/**
 * Who took a message over where the person moved the chat while the turn above ran, from its first step on, with the
 * messages held for it. Without the names, on a turn from before the record kept them.
 * @param {number} from  the turn whose message it is @param {{ from: string, to: string } | null | undefined} sides @param {string} [held]
 */
export function tookOverWords(from, sides, held = "") {
  const what = `your message from turn ${from}${held ? ` and ${held}` : ""}`;
  if (!sides?.to) return `Continued ${what} after the model switch`;
  const [was, now] = [sideNamed(sides.from), sideNamed(sides.to)];
  return was && was !== now ? `${now} took over from ${was}, on ${what}` : `${now} went on after the switch, on ${what}`;
}
/**
 * What began the turn Filament starts where the person moved the chat to another engine, provider or account while the
 * turn above ran (core/turn-by.js `switch`; the owner's of 12-05), in its message's place: where it went on and where it
 * came from, as Filament's line names them (a coding agent by its name, a model by the page's name for it), and on hover
 * that line, which the agent read. A line in other words is said without names.
 * @param {string} said  the turn's message: Filament's line
 * @returns {{ words: string, title: string }}
 */
export function movedOnWords(said) {
  const text = String(said || "");
  const m = MOVED_ON.exec(text);
  const read = text.replace(/^\[Filament: /, "").replace(/\]$/, "");
  // The same agent went on, on what the person switched to (`SWITCHED_ON_LINE`).
  const here = /^\[Filament: the person changed what this chat runs on while /.test(text);
  return {
    words: here ? "Filament went on by itself on what you switched to while the turn above ran" : m ? `Filament went on by itself on ${sideNamed(m[1])} — you moved this chat there from ${sideNamed(m[2])} while the turn above ran` : "Filament went on by itself where you moved this chat while the turn above ran",
    title: `No message of yours began this turn.${read ? ` What the agent read: ${read.charAt(0).toUpperCase()}${read.slice(1)}` : ""}`,
  };
}
/** The capsule of the turn Filament sends as a driving goal's next round (core/goal-drive.js). @param {number} round @param {number} cap */
export const goalRoundWords = (round, cap) => `Filament went on by itself — the goal's round ${round} of ${cap}`;
/** The capsule of the turn Filament sends as a background command ends (E21, FO-D14, FO-D49). */
export const WOKE_WORDS = "Filament went on by itself — a background command ended";
/**
 * The capsule's words by what came, read from the lines the agent was told (hands.js): a command's end, the lines a
 * watch caught, the time the agent set to come back (the owner's word of 10-27), Filament's check-in on a command that
 * ran on while the agent sat idle (sessions/idle-wake.js, the owner's of 11-08), sub-agents' reports (`reports`, how
 * many rode ahead of Filament's line), letters (`letters`, how many: another chat's, a sub-agent's, a steering fork's;
 * the owner's of 11-04), or several. Word
 * of the person's Cancel of a come-back may ride along, and is not what came (the Designer's of 10-27). Where nothing
 * says what came — a turn that runs still, whose lines come at its end —, no command's end is said.
 * @param {readonly string[]} told @param {number} [reports] @param {number} [letters]
 */
export const wokeWords = (told, reports = 0, letters = 0) => {
  /** @type {Set<"exit" | "lines" | "time" | "idle" | "limit" | "reports" | "letter">} */
  const kinds = new Set(
    told
      .filter((x) => !/^\[Filament: the person cancelled the come-back /.test(x))
      .map((x) => (/ exited with code /.test(x) ? "exit" : /you watch for|its watch looks for|stopped watching/.test(x) ? "lines" : /the time you set/.test(x) ? "time" : LIMIT_TOLD.test(x) ? "limit" : IDLE_TOLD.test(x) ? "idle" : "exit")),
  );
  if (reports > 0) kinds.add("reports");
  if (letters > 0) kinds.add("letter");
  if (kinds.size !== 1) return "Filament went on by itself — what the agent waited on came";
  if (kinds.has("letter")) return `Filament went on by itself — ${letters === 1 ? "a letter came" : `${letters} letters came`}`;
  if (kinds.has("reports")) return `Filament went on by itself — ${reports === 1 ? "a sub-agent's report came" : `${reports} reports from sub-agents came`}`;
  if (kinds.has("idle")) return IDLE_WOKE_WORDS;
  if (kinds.has("limit")) return "Filament went on by itself — a plan limit cut the turn above short";
  return kinds.has("lines") ? "Filament went on by itself — a command it watches printed what it watches for" : kinds.has("time") ? "Filament went on by itself — the time the agent set came" : WOKE_WORDS;
};
/** The capsule of the turn Filament sends to check in on an agent idle while its command runs (sessions/idle-wake.js). */
export const IDLE_WOKE_WORDS = "Filament went on by itself — a command ran on while the agent sat idle";
/**
 * Filament's check-in as the agent reads it (sessions/idle-wake.js `idleText`): how long it sat idle, the commands that
 * still run, and when the next check-in comes — and, in a chat's record from before version 123, that nothing else came.
 */
export const IDLE_TOLD = /^\[Filament: (\d+) min since your turn ended, your (?:\d+ )?background commands? still runs? with no end: ([\s\S]*?)\.(?: Nothing else came meanwhile\.)? If it keeps running, Filament checks in again in (\d+) min\.\]$/;
/** What the agent reads of a turn a plan limit cut short, as the Fallback order goes on (sessions/account-recovery.js `cutNote`). */
export const LIMIT_TOLD = /^\[Filament: turn \d+ ended at the plan limit of its account/;
/** The capsule of a sync's message from the project's Space, which the person ran (proposal_ux §4.14). */
export const SYNCED_WORDS = "A sync from the project's Space — you ran it there";
/** What begins a turn with a team beside's result (team_v2_plan §5.4), in the message's place. */
export const TEAM_RESULT_WORDS = "A team beside this chat finished — its result went to the agent";
/** What begins a watcher's turn in the chat that proposed it (app/routines.js `wakeChat`), in the message's place. */
export const WATCHED_WORDS = "A watcher woke this chat — Filament sent what it heard";
/** What begins a turn with a watcher's guidance to this chat (app/watchers/guidance.js), in the message's place. */
export const GUIDED_WORDS = "A watcher that reviews this chat sent guidance — Filament passed it on";
/** What a guidance card says after its watcher's title: whose watcher it is, and how its words weigh. */
export const GUIDE_SUB_WORDS = "a watcher you switched on · advice: your word comes first";
/**
 * Where a watcher's guidance note stands in a running turn, at its card's right: a word or two, with the note's own
 * line of it (`steerWords`) on hover. @param {{ tone: string, state: string }} w  the note's words
 * @returns {{ text: string, tip: string }}
 */
export const guideNoteWords = (w) => ({ text: w.tone === "read" ? "read" : w.tone === "pending" ? "waits to be read" : w.tone === "unread" ? "not read" : "not delivered", tip: w.state });
/**
 * A turn's Reviewed chip, from the reviews Filament says of it (core/watchers.js `reviewsByTurn`): how many watchers
 * read it where several did, and that one of them wrote the chat guidance; on hover, each review's own sentence.
 * @param {readonly { guided: boolean, words: string }[]} reviews
 * @returns {{ text: string, tip: string, guided: boolean }}
 */
export function reviewedWords(reviews) {
  const guided = reviews.some((v) => v.guided);
  return { text: `Reviewed${reviews.length > 1 ? ` ×${reviews.length}` : ""}${guided ? " · guided" : ""}`, tip: reviews.map((v) => v.words).join("\n"), guided };
}
/** A thread's first message (core/threads.js): its starter's agent's brief, before the chat it came from. */
export const BRIEF_WORDS = "Brief from";
/** What the brief's card says on its hover. */
export const BRIEF_TIP = "Another chat's agent started this chat as its thread and wrote this brief for it: its words, not yours. The two chats write each other letters, and you can write here too: your word comes first.";
/** A flow's end, where it reached the agent (HarnessV4_Flow_Plan FL-D11). */
export const FLOW_END_WORDS = "A workflow beside this chat finished — its end went to the agent";
/** What began the turn a flow started In place opened to drive it (HarnessV4_OneAgent_Plan OA4). */
export const FLOW_DRIVE_WORDS = "You started a workflow in place — the agent drives it in this turn";
/** What begins a team box's turn the person's Go on or Retry on its flow's card sent (HarnessV4_Flow_Plan F5). */
export const FLOW_ON_WORDS = "Your workflow asked it to go on — you pressed Go on";
/** What begins a team box's turn its flow sent back from the gate (HarnessV4_Flow_Plan F5). */
export const FLOW_BACK_WORDS = "Your workflow sent its part back from the gate";
