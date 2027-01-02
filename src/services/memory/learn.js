// @ts-check
// Learning at boundaries (docs/memory-architecture.md §9): when a session compacts, goes idle, or is asked to, the
// cheap model reads the turns since the last boundary, in passes oldest first with each turn's calls, and returns a
// title, an end state (summary, done, and the open threads: open, next) and typed items (decision, rule, convention,
// preference, fact, procedure), each with the slot it gives a value of when it has one (a procedure's is its goal's),
// the turns whose person pushed back on the reply before (`corrected`), and its judgement of the claims memory showed the
// session (`contradicted`, `held`: the memory plan's d4). The session's cursor moves past each pass that lands, never past a turn no pass read (HarnessV3-Memory M7-D28).
// The brain files each against the record (HarnessV3-Memory M2-5): what is on file already is
// evidence for it, a new value in a slot replaces the old one, and the rest is a new claim, `inferred` until confirmed,
// mirrored to the engine with turn pointers, and capped per day. A run that filed something queues the curator's pass
// over the project (curator.js), which keeps it one claim a fact and writes the project's dossier. The engine is never
// asked to consolidate on its own: what it wrote that way is not Filament's to serve (HarnessV3-Memory MD-0). The cheap
// model is called through Filament's own front door, so its cost is visible in Usage and its requests are never captured
// (`x-filament-memory: off`).
import { clip, looksLikeCode } from "../../core/text.js";
import { slotOf, USER_SLOT } from "./slots.js";
import { asProcedure, procedureSlot } from "./procedures.js";
import { tokensForChars } from "../../core/tokens.js";
import { redactSecrets } from "../../core/redact.js";
import { unnoticed } from "../../core/notices.js";
import { callsRead, textOfMessage } from "../../core/messages.js";
import { byOfTurn } from "../../core/turn-by.js";
import { ALL_TURNS, MEMORY_CHARS, wordsOfMessage } from "./brain.js";
import { apartTurn, viewed } from "./archive.js";
const KINDS = new Set(["decision", "rule", "convention", "preference", "fact", "procedure", "thread"]);
// What a sub-agent's report may file (HarnessV3-Memory M7-D18): what it found by reading or running. Never a rule, a
// preference or a decision (the user's word, M2-6), never a thread (its session keeps its own open work).
const FINDING_KINDS = new Set(["fact", "convention", "procedure"]);
// The most a report files, its most important first (the memory plan's d5: a finding was used by a third as many of the
// sessions shown it as a learned claim or the agent's own note, and findings were most of memory), and how much of its
// exchange the model reads (M7-D18).
export const FINDINGS_MAX = 3;
/** The most a pass files beside the person's own rules, preferences and decisions, which are filed whatever their number. */
export const ITEMS_MAX = 4;
/** The most unfinished work one session lists (`state.open`), the list each pass writes anew. */
export const OPEN_MAX = 5;
/** Kinds that hold the person's word: never counted, nor held back by the day's cap. */
const PERSONS = new Set(["rule", "preference", "decision"]);
/** The most of a session's own open work its model is shown, the newest: an older list is let go of so many a pass. */
const OWN_SHOWN = 20;
/** Why a compaction teaches nothing in a chat another chat's agent started. */
export const WORKER_WAITS = "a worker chat is read once it is quiet";
const FINDINGS_TASK_CHARS = 4000;
const FINDINGS_REPORT_CHARS = 16000;
const FINDINGS_CALLS = 40;
// How a learning run reads a session (HarnessV3-Memory M7-D28, M7-D29): in passes, oldest first, each at most this many
// tokens and turns; a turn longer than a pass keeps both ends of this many characters, and the newest of its calls;
// the passes one run reads before it leaves the rest for the session's next boundary; the output a pass is priced at
// when a learning model is chosen (app/models.js) — a guess, never a cap (HarnessV3-FailurePoints §13).
export const PASS_TOKENS = 12_000;
export const PASS_TURNS = 16;
export const TURN_CHARS = 24_000;
const TURN_CALLS = 40;
export const MAX_PASSES = 12;
// A secret's shape: no learning run files one.
const SECRET = /\b(sk-[a-z0-9]{8,}|bearer [a-z0-9._-]{16,}|api[_ -]?key\s*[:=]\s*\S{8,}|password\s*[:=])/i;
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
/**
 * The project's open threads as the learner's model reads them, after the session's words (HarnessV3-Memory M5-5): by
 * id, so it can say which the session finished or worked on. "" for none.
 * @param {{ id: string, text: string }[]} shown
 */
/** A session's own list of open work as last read, as its next pass's model reads it. "" for none. @param {string[]} own */
const ownList = (own) => (own.length ? `\n\nThis session's own list of open work, as last read:\n${own.map((t) => `- ${t}`).join("\n")}` : "");
const threadList = (shown) =>
  shown.length ? `\n\nThe project's open threads, said in earlier sessions or earlier in this one (by id):\n${shown.map((t) => `- ${t.id}: ${clip(t.text, 200)}`).join("\n")}` : "";
/**
 * The goals of the project's procedures as the learner's model reads them (M5-6), so a session that did one again
 * files it under the same goal. "" for none.
 * @param {string[]} goals
 */
const goalList = (goals) => (goals.length ? `\n\nThe project's procedures, by goal: ${goals.map((g) => clip(g, 120)).join("; ")}.` : "");
/**
 * The claims memory showed the session, as the learner's model reads them (the memory plan's d4): by id, so it can say
 * which the session showed wrong and which it relied on and found true. "" for none.
 * @param {{ id: number, kind: string, text: string }[]} notes
 */
const noteList = (notes) =>
  notes.length ? `\n\nThe notes memory showed this session (by id):\n${notes.map((c) => `- i${c.id} (${c.kind}): ${clip(c.text, 200)}`).join("\n")}` : "";
/** How much of the reply before a pass's first turn its reading carries (d4): a correction answers the reply's end. */
export const REPLY_BEFORE_CHARS = 400;
// The importance of an open thread the learner files from the session's end state (M5-5).
const THREAD_IMPORTANCE = 0.6;
// ~4 characters per token. The learner never sees real usage — `callModel` returns text, not a token block — so this
// is an estimate of the size of what was handed to the model, and it is named `estTokens` everywhere so nobody reads
// it as a billed count. The billed numbers are on the child request records, correlated by chain since W9 Phase A.
const estTokens = tokensForChars;
// Truncate to a character cap keeping the beginning AND the end, with a marker for the middle. Cutting only the
// tail off would silently discard the newest material, which is what a learner most needs.
const bothEnds = (s, cap) => {
  const t = String(s ?? "");
  if (t.length <= cap) return t;
  const headLen = Math.floor(cap * 0.6),
    tailLen = cap - headLen;
  const dropped = t.length - headLen - tailLen;
  return `${t.slice(0, headLen)}\n[…${dropped.toLocaleString()} characters of the middle were left out to fit the model…]\n${t.slice(t.length - tailLen)}`;
};
/**
 * A learning run's reading in passes (HarnessV3-Memory M7-D28): the turns in order, each kept to TURN_CHARS (both ends),
 * grouped while a pass holds at most PASS_TOKENS and PASS_TURNS. A turn is never split, so a pass holds one at least.
 * @template {{ text: string }} T @param {T[]} turns @param {(turn: T) => unknown} [group] @returns {T[][]}
 */
export function passesOf(turns, group) {
  /** @type {T[][]} */
  const passes = [];
  /** @type {T[]} */
  let pass = [];
  let tokens = 0;
  for (const turn of turns) {
    const t = { ...turn, text: bothEnds(turn.text, TURN_CHARS) };
    const cost = estTokens(t.text.length);
    if (pass.length && (tokens + cost > PASS_TOKENS || pass.length >= PASS_TURNS || (group && group(pass[0]) !== group(t)))) {
      passes.push(pass);
      pass = [];
      tokens = 0;
    }
    pass.push(t);
    tokens += cost;
  }
  if (pass.length) passes.push(pass);
  return passes;
}

export const LEARN_PROMPT = `You extract durable knowledge from a coding session between a user and an AI assistant. Later sessions with this user start from what memory holds: keep there what they could not re-read from the code or git — the user's rules, corrections and decisions with their reason, and the pitfalls the session hit. Return ONLY a JSON object:
{"title": "3-8 word title of the session",
 "state": {"summary": "1-2 sentences: what the session was about and where it ended", "done": ["short completed items"], "open": ["this session's unfinished work or unanswered question as it stands now: one self-contained sentence, naming the file it concerns when there is one"], "next": ["what the user or assistant said would come next, in the same form"], "closed": [{"id": "the id of a listed open thread", "because": "what in this session finished it"}], "still": ["the id of a listed open thread this session worked on that is still unfinished"]},
 "turns": [{"n": <turn number>, "summary": "one line: what the user asked and what happened", "standing": ["each piece of that turn's User: line that says how something is to be from here on, copied exactly; [] when none"]}],
 "items": [{"kind": "decision|rule|convention|preference|fact|procedure", "text": "one or two sentences, self-contained, present tense (a procedure: How to <goal>: 1. <step> 2. <step>)", "importance": 0.0-1.0, "turn": <turn number>, "said": "for a rule, a preference or a decision: the user's own words that say it, copied exactly from a User: line", "slot": {"subject": "what it is about", "attribute": "what about it", "value": "its value as said", "multi": false}}],
 "corrected": [<turn number>],
 "contradicted": [{"id": "i12", "turn": <turn number>, "why": "one sentence: what in the session shows the note wrong"}],
 "held": ["i12"]}
Rules for items: an item is worth a place only where a new session next month would go wrong without it, and could not find it out in a minute from the code, git or the project's files. Most turns hold none: an empty list is the usual answer. First, every standing rule, correction, preference or decision the user gave, with its reason where they said one, each as its own item, however many there are: how work is always to be done and what was settled, from here on. A complaint or a question that says how a thing should have been ("why is this not …?") is one too: file what should be. Write turns first, its standing filled in turn by turn: every piece there has its item, pieces that say one thing sharing it. Then at most ${ITEMS_MAX} others: a convention, a pitfall that cost time and the way past it, a stable fact, a procedure. Never what this session did, changed, fixed, measured or shipped, nor where its work stands; never what holds for this task alone — a request to do something now, a limit for tonight, a choice between two drafts, an approval or a go-ahead; never a commit, a count, a version or a date of one run; no file contents, no secrets or tokens, no restating the code. Unfinished work goes in state.open, not in items. Corrections from the user are rules with importance 0.9.
Rules for whose words: a rule, a correction, a preference or a decision is the user's only when the user said it, in a line that starts "User:"; "said" holds those words as they stand there, in their language, never yours. What the tool the session ran in set for it is not theirs: its permission mode (a read-only session), a rule or a limit of the session, a tool that is switched off, an output style, the model or route it runs on. Never file one of those as an item of any kind — not from a notice said to be Filament's, not from a call marked failed, not from the assistant saying what it may not do here.
Rules for calls: a turn may list the calls the assistant made, oldest first, a failed one marked. A procedure's steps and a convention's command are calls that worked; a call marked failed proves only that it failed. The calls are the assistant's, never the user's words.
Rules for the end state: the session may come with what its earlier turns established ("The session so far"). Then the summary, done, open and next are the whole session's as it stands after the turns you read, not only theirs.
Rules for slots: give an item a slot only when it states the current value of one thing, so a later value can replace it. subject: "project" for the project itself, "user" for the user, else the component's name; attribute: a short noun phrase ("package manager", "deploy region", "test command"); value: the value alone ("bun", "eu-west-2", "npm test"). multi: true only when the thing holds several values at once (languages the user writes). Leave the slot out of anything else.
Rules for procedures: when the session carried out a multi-step task that worked and is likely to be done again in this project (a release, a deploy, a migration, a setup, a way to run or debug something), file it as one procedure: "How to <goal>: 1. <step> 2. <step>", the goal in the words a user would ask for it with, each step the exact command or action that worked (never one that failed), in order, at most 12 steps, no slot. Not for a one-off task or a single command (that is a convention). The session may come with the goals of the project's procedures: one it carried out again is filed under that same goal, with its steps as they were done this time.
Rules for threads: the session may come with the project's open threads, by id (i12). Put in state.closed only a listed thread this session finished or made moot, saying what did it; in state.still a listed thread it worked on that is not finished. Never repeat one of those in state.open. With no list, closed and still are empty. The session may also come with its own list of open work as last read: state.open is that whole list as it stands now, at most ${OPEN_MAX}, the most important first — what is still unfinished kept in the same words, what these turns finished or dropped left out, what they left unfinished added. What it lists replaces the old list; where nothing is unfinished it is empty.
Rules for corrected: the numbers of the turns whose User: line pushes back on the assistant's reply just before it, in any language: says it was wrong, undoes it, or asks for it done another way. An answer to a question that reply asked, a new request or thanks is no correction. How the reply before the first turn you read ended may be given.
Rules for shown notes: the session may come with the notes memory showed it, by id (i12). In contradicted, a listed note the session showed to be wrong (the user said otherwise, or a call that worked proved otherwise), with the turn that shows it and why; in held, a listed note the session relied on and found true. Leave out a note the session did not bear on. With no list, both are empty.`;

/**
 * What the model reads a worker chat with — one another chat's agent started (core/threads.js) —, once it is quiet: its
 * words are its agents', so what it established of the project is all it teaches, as a sub-agent's report
 * (`FINDINGS_PROMPT`), with a title and where it ended for the lists that name it. Its unfinished work is its starter's.
 */
const workerPrompt = () => `${FINDINGS_PROMPT.replace("do one task (a sub-agent it launched), and it has reported. You read its task, the calls it made and its report,", "do its work in a chat of its own, and it rests now. You read that chat, its lead's messages as User:,")}
Beside items, return "title": "3-8 word title of the chat" and "summary": "1-2 sentences: what it worked on and where it ended". An empty list of items is the usual answer: at most ${FINDINGS_MAX}, each only where a new session next month would go wrong without it; never the chat's own worktree, branch or folder.`;

/**
 * What the learner is told beside it where what it learns of the user holds in every project (`memory.aboutUser`).
 * @param {string} lookFor  what to look for first, in the owner's words
 */
export const aboutUserPrompt = (lookFor) => `
Rules for the user themselves: one person uses this memory, and what a session shows of them is kept for everything they do next. File, as items beside the others (up to 6 more), how they like to work with the assistant, what they had to correct, and their taste in style, each with a slot whose subject is "user" and whose attribute names the one thing ("humor", "drawing style", "how much to be asked"). The session may come with what memory holds of them already, as attribute = value: what still holds goes under the same attribute with the same value, what changed under the same attribute with the new one. multi: true where several values hold at once. What they said of how they like things is a preference or a rule. What only a choice, praise or a change they asked for shows is a fact that says what it rests on ("Picked the hand-drawn look over two realistic ones"), importance 0.5 at most: one choice is a hint. Never the kind of thing they make, its genre or its subject, however often: the next one may be another kind altogether. That, and what they want of this project alone, is the project's, with "project" as its subject. Nothing of their health, beliefs, politics, money, family or whereabouts, nothing of other people, and no guess at their character.${lookFor ? `\nLook first for: ${lookFor}` : ""}`;
/**
 * What memory holds of the user, and the things they had it forget, as the learner is shown them.
 * @param {{ slot: string, slot_value: string | null, text: string }[]} held @param {string[]} forgotten
 */
const userList = (held, forgotten) =>
  redactSecrets(
    (held.length ? `\n\nWhat memory holds of the user already:\n${held.map((c) => `- ${c.slot.slice(USER_SLOT.length)}${c.slot_value ? ` = ${c.slot_value}` : ""}: ${clip(c.text, 160)}`).join("\n")}` : "") +
      (forgotten.length ? `\n\nWhat the user had memory forget of themselves; file one again only where they say it outright: ${forgotten.join(", ")}` : ""),
  );

export const FINDINGS_PROMPT = `A coding session had an AI assistant working in the same project do one task (a sub-agent it launched), and it has reported. You read its task, the calls it made and its report, and file what it established about the project. Later sessions in this project start from what memory holds: keep there only what they could not re-read from the code or git in a moment — a command that fails here and the way that works, a place or a behaviour the assistant had to search for, how the project is built, run or tested as its calls showed. Return ONLY a JSON object:
{"items": [{"kind": "fact|convention|procedure", "text": "one or two sentences, self-contained, present tense (a procedure: How to <goal>: 1. <step> 2. <step>)", "importance": 0.0-1.0, "slot": {"subject": "what it is about", "attribute": "what about it", "value": "its value as said", "multi": false}}]}
Rules for items: only what the assistant found to be so in this project by reading its files or running its commands, and what will still hold in a later session: where a thing is, how it works, how the project is built, run or tested, a command that fails here and the way that works. A convention is how this project does a thing (a command, a layout, a style). A procedure is a multi-step task the assistant carried out that worked and is likely to be done again: "How to <goal>: 1. <step> 2. <step>", each step the exact command or action that worked, at most 12 steps. A fact is anything else that holds. Never what its task asserted, what it guessed, planned, recommended or left to do, its own progress, or what the user wants: the assistant cannot speak for the user, so no rules, preferences or decisions. A call marked failed proves only that it failed. No secrets or tokens, no file contents, no restating the code, nothing a file says plainly where its name tells a later session to look. At most 3 items, the ones a later session would miss most; an empty list is fine.
Rules for slots: give an item a slot only when it states the current value of one thing, so a later value can replace it. subject: "project" for the project itself, else the component's name; attribute: a short noun phrase ("package manager", "test command"); value: the value alone ("pnpm", "npm test"). multi: true only when the thing holds several values at once. Leave the slot out of anything else. The project's procedures may come by goal: one the assistant carried out again is filed under that same goal.`;

/**
 * What the learning model reads of a sub-agent's exchange (M7-D18): who it is, its task, the calls it made (the newest
 * `FINDINGS_CALLS`, a failed one marked) and its report (both ends), then the project's procedure goals. Secrets are
 * redacted before anything leaves. Its calls are its words, as its report is (the registry keeps it so): they open no
 * notice of Filament's (core/notices.js `unnoticed`).
 * @param {import("./observe.js").SubagentReport} e @param {string} project @param {string[]} goals
 */
const findingsText = (e, project, goals) => {
  const all = Array.isArray(e.calls) ? e.calls : [];
  const calls = callsRead(all, FINDINGS_CALLS);
  const text = [
    `Project: ${project}. Sub-agent ${e.id} (${e.agentType || "general"}, on ${e.model || "an unnamed model"}) of session ${e.chain}.`,
    "",
    "Its task:",
    clip(String(e.task ?? ""), FINDINGS_TASK_CHARS),
    "",
    all.length ? `The calls it made, oldest first (${calls.count}):` : "It made no calls.",
    ...calls.lines.map((l) => unnoticed(l)),
    "",
    "Its report:",
    bothEnds(String(e.report ?? ""), FINDINGS_REPORT_CHARS),
  ].join("\n");
  return redactSecrets(text) + goalList(goals);
};

/**
 * Why the learner may not read a chain, or null when it may: the session opted out (`meta.noLearn`, the mirror of
 * `memory.learn` / `privacy.learn`), memory is off for it (`meta.muted` — `@mem off`, or `memory.enabled` off; the
 * muted state promises nothing is learned), or Memory settings keep its turns its own alone (`leftOut`, in their
 * words: memory brain's `turnsAsideWhy` — the chat left out, or turn capture off in a chat Filament composes) — its
 * turns are kept as its own record, and read by nothing of memory's. One rule for every way in — the idle pass, a
 * compaction, a forced run, a sub-agent's report — and for the trace that says whether learning was queued at all.
 * @param {any} meta  the chain's meta @param {string | null} [leftOut]
 * @returns {string | null}
 */
export function learningOptOut(meta, leftOut = null) {
  if (meta?.noLearn) return "the session opted out of learning (memory.learn or privacy.learn is off)";
  if (meta?.muted) return "memory is off for this chat (@mem off, or memory.enabled off): nothing is learned from it";
  if (leftOut) return `${leftOut}: nothing is learned from this chat`;
  return null;
}
/**
 * The keys of a chain's meta `learningOptOut` reads: a caller with no meta in hand reads these alone (the archive's
 * `metaOf`), not the chain whole, whose meta grows with the chat.
 */
export const OPT_OUT_KEYS = Object.freeze(["noLearn", "muted"]);

/** A run's short reasons for leaving its session unread, as a person reads them. */
const UNREAD_WORDS = Object.freeze({
  "bad json": "the model did not answer in the form memory reads",
  "no model": "no model can read now",
  "no chain": "the session is gone",
  running: "memory was reading it already",
  "memory closed": "memory was closed",
});
/**
 * Why a learning run left its session unread, in words: a failure's own, a refusal's own, the short reasons put
 * plainly. Null when the run read it, or found nothing in it to read.
 * @param {any} r  what `learnChain` resolved with @returns {string | null}
 */
export function unreadWhy(r) {
  if (!r) return "the reader gave no answer";
  if (r.error) return String(r.error);
  if (!r.skipped || r.skipped === "nothing new") return null;
  return UNREAD_WORDS[/** @type {keyof typeof UNREAD_WORDS} */ (r.skipped)] || String(r.skipped);
}

const DAY_MS = 24 * 60 * 60_000;
/** How long after each failure an idle chat's reading waits for its next try. */
const RETRY_WAITS_MS = [10 * 60_000, 60 * 60_000, 6 * 60 * 60_000];

/** @typedef {ReturnType<import("./archive.js").Archive["learningSpans"]>[number]} LearningSpan */
class LearningPaused extends Error {}

export class MemoryLearner {
  /** The findings line (M7-D17): each sub-agent's report is read after the one before it. @type {Promise<any>} */
  #findingsLine = Promise.resolve();
  /** The idle chats whose reading failed or met the cap: when each is read again, and how often it failed. @type {Map<string, { at: number, tries: number }>} */
  #retries = new Map();
  /** The learning runs going now, for `settled`. @type {Set<Promise<any>>} */
  #going = new Set();
  /** A compaction's run that came while a run was going on its session, to run once that one ends (M7-D30). @type {Map<string, { reason: string, door: string | null, skipWriter?: (model: string) => boolean }>} */
  #again = new Map();
  /** Whether the learning model has answered JSON since this learner started: only then is a span it cannot answer the span's fault (M7-D28). */
  #answered = false;
  /** Whether memory closed this learner (M7-D70), and the stop its model calls hear. */
  #closed = false;
  /** @type {Map<string, LearningSpan[]>} */
  #waitingForModel = new Map();
  #life = new AbortController();
  // callModel: async ({ system, user }) => text. brain: files each learned item against the record and
  // queues its engine copy (HarnessV3-Memory M2-5). model: (chainId) => the model memory learns that chat with ("" for
  // none, the memory plan's m1), or null when the caller does not say (callModel then answers for itself). whyNoModel:
  // (chainId) => why `model` names none, in words.
  /**
   * @param {{ archive: import("./archive.js").Archive, brain: import("./brain.js").MemoryBrain, callModel: (a: any) => Promise<any>,
   *   model?: ((chainId: string | null | undefined, source?: LearningSpan) => string) | null, whyNoModel?: (chainId: string | null | undefined) => string,
   *   allowSource?: (project: string) => boolean,
   *   getConfig?: () => any, log?: (level: string, msg: string) => void, now?: () => number }} o
   */
  constructor({
    archive,
    brain,
    callModel,
    model = null,
    allowSource = () => true,
    whyNoModel = () => "no learning model",
    getConfig = () => ({}),
    log = () => {},
    now = () => Date.now(),
  }) {
    this.archive = archive;
    this.brain = brain;
    this.callModel = callModel;
    this.model = model;
    this.allowSource = allowSource;
    this.whyNoModel = whyNoModel;
    this.getConfig = getConfig;
    this.log = log;
    this.now = now;
    /** Runs as durable operations: the service's forwarder, set where it builds the learner. @type {((title: string, opts: any) => void) | null} */
    this.onOp = null;
    /** A run that landed, by its project: the service pokes the curator with it. @type {((projectId: string | null) => void) | null} */
    this.onLearned = null;
    this.pending = new Set();
    this.running = new Set();
    this.timer = null;
    /** @type {{ runs: number, items: number, skipped: number, errors: number, lastRun: string | null, lastError: string | null }} */
    this.stats = { runs: 0, items: 0, skipped: 0, errors: 0, lastRun: null, lastError: null };
    this.recent = []; // the last runs, for the app: { at, chain, reason, ms, modelCalls, items, dedupedItems, turns, title, state, skipped, error }
  }
  cfg() {
    const m = this.getConfig() || {};
    return {
      learn: m.capture?.learn !== false,
      idleMinutes: Number(m.capture?.idleMinutes) || 30,
      dailyCap: Number(m.capture?.dailyCap) || 200,
      aboutUser: m.aboutUser?.everywhere === true ? { lookFor: String(m.aboutUser.lookFor || "").trim() } : null,
    };
  }
  /**
   * How many notes were filed today against the day's cap, as the archive holds them: a restart forgets none. Two
   * readings at once may pass it by a note or two. The person's own words and a chat's list of open work count for none of it.
   */
  #filedToday() {
    return this.archive.items.learnedSince(Date.parse(dayKey(this.now())));
  }
  /** Whether the day's cap is met. */
  #full() {
    return this.#filedToday() >= this.cfg().dailyCap;
  }
  // Learning runs as durable operations, injected through MemoryService as `learner.onOp` — the same pattern as
  // `memory.onJobEvent` and `bridge.onOp`, so this module never imports the op log and keeps working with
  // observability off. `recent` is in-RAM and rolls over at 100 runs, so "what did the learner do last Tuesday, and
  // why did it write nothing" has no other answer anywhere.
  #op(title, opts) {
    try {
      this.onOp?.(title, opts);
    } catch {
      /* observability must never break a learning run */
    }
  }

  // One end operation per run, built from the SAME row the app's Activity list shows, so the durable log and the
  // in-RAM feed can never disagree about what happened. The detail is assembled field by field rather than spread from
  // the result, and that is load-bearing: a learning run's result still carries the session's end-state SUMMARY TEXT
  // and its title, and ops.jsonl is durable and shown in the UI. Spreading it would put conversation content into a file
  // that is kept for weeks. Counts and booleans only.
  // `from`: what the run read, when it is not the session's turns (a sub-agent's report, M7-D21).
  /** @param {Record<string, any> | null} [extra] @param {string | null} [from] */
  #opEnd(row, chainId, reason, extra = null, from = null) {
    const skipped = row?.skipped || null;
    const error = row?.error ? String(row.error).slice(0, 160) : null;
    const items = Number(row?.items) || 0;
    const sub = error ? "error" : skipped ? "skip" : "done";
    const what = from || `session ${chainId}`;
    const title = error
      ? `learning from ${what} failed: ${error}`
      : skipped
        ? `learning from ${what} skipped — ${skipped}`
        : `learned from ${from || `session ${chainId} (${reason})`}: ${items} note${items === 1 ? "" : "s"}`;
    this.#op(title, {
      sub,
      level: error ? "error" : "info",
      ms: typeof row?.ms === "number" ? row.ms : null,
      detail: {
        reason,
        chain: chainId,
        modelCalls: Number(row?.modelCalls) || 0,
        items,
        deduped: Number(row?.dedupedItems) || 0,
        turnSummaries: Number(row?.turns) || 0,
        titled: !!row?.title,
        state: !!row?.state,
        capped: !!row?.capped,
        // Whether the session's cursor moved. A capped run deliberately leaves the chain for the next pass, and a
        // skipped or failed one never had anything to advance — the difference between "learned nothing" and
        // "learned nothing and will not try again" is the whole diagnosis.
        advanced: !skipped && !error && !row?.capped,
        // BILLED tokens when the model reported them — the start op's estTokens is a prompt-size estimate; these are
        // what the run actually cost. Absent (not zero) when no usage came back, so the two can never be confused.
        ...(row?.tokensIn != null
          ? { tokensIn: Number(row.tokensIn), tokensOut: Number(row.tokensOut) || 0 }
          : {}),
        skipped,
        error,
        ...(extra || {}),
      },
      ref: { chainId },
    });
  }

  // A run filed what it learned: the curator hears of it (`onLearned`, set by the service), and queues its pass over the
  // project. A hook that throws must not fail the run that already wrote.
  #learned(projectId) {
    try {
      this.onLearned?.(projectId);
    } catch (/** @type {any} */ e) {
      this.log("warn", `memory: the curator could not be told of a learning run (${e.message})`);
    }
  }

  // ---- scheduling ----
  start(intervalMs = 60_000) {
    if (this.timer) clearInterval(this.timer);
    for (const id of this.archive.pendingLearning()) this.pending.add(id);
    this.timer = setInterval(
      () => this.tick().catch((e) => this.log("warn", `memory learning tick failed: ${e.message}`)),
      intervalMs,
    );
    this.timer.unref?.();
  }
  /**
   * Memory closes (M7-D70): the model calls going are stopped, and a run or a reading they belonged to ends "memory
   * closed", what landed before kept. A learner closed is never started again: memory builds a new one when it opens.
   */
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.#closed = true;
    this.#life.abort();
  }
  note(chainId) {
    this.#waitingForModel.delete(chainId);
    if (chainId) this.#retries.delete(chainId);
    if (!chainId || this.pending.has(chainId)) return;
    if (this.cfg().learn) this.archive.queueLearning(chainId, true);
    this.pending.add(chainId);
  } // a turn finished on this chain
  /** Whether a chat noted is read once it rests: a model can read it now, and it waits for no other try. @param {string} id */
  #due(id) {
    const waiting = this.#waitingForModel.get(id);
    return !this.running.has(id) && !this.archive.awayWhy(id) && !(waiting && !waiting.some((span) => this.model?.(id, span))) && (this.#retries.get(id)?.at ?? 0) <= this.now();
  }
  /**
   * The chats being read that a stop waits for: only where what one session shows of the user is to be known in the
   * next (`memory.aboutUser.everywhere`). Else a reading cut off is taken up at the next start. @returns {string[]}
   */
  get holding() {
    return this.cfg().aboutUser ? [...this.running] : [];
  }
  /** Read what waits now, without its rest: a machine is about to stop. How many chats are read or being read, 0 where a stop waits for none. */
  readNow() {
    if (!this.cfg().aboutUser) return 0;
    const due = this.cfg().learn && !this.#closed ? [...this.pending].filter((id) => this.#due(id)) : [];
    if (due.length) void this.tick(0).catch((e) => this.log("warn", `memory: reading before a stop failed: ${e.message}`));
    return new Set([...due, ...this.running]).size;
  }
  async tick(restMinutes = this.cfg().idleMinutes) {
    if (!this.cfg().learn || !this.archive) return;
    const cutoff = restMinutes ? this.now() - restMinutes * 60_000 : Infinity;
    for (const id of [...this.pending]) {
      if (this.#closed) return; // the sessions left wait for the learner memory builds when it opens
      // When it was last active is all the wait reads of a chat: not its row whole, every minute, for each one waiting.
      const lastAt = this.archive.lastAt(id);
      if (lastAt == null) {
        this.pending.delete(id);
        this.#waitingForModel.delete(id);
        continue;
      }
      // One that is another machine's is read there: it waits here, for a move that is cancelled.
      if (lastAt <= cutoff && this.#due(id)) {
        this.#waitingForModel.delete(id);
        this.pending.delete(id);
        const r = await this.learnChain(id, { reason: "idle" });
        if (this.#closed || this.pending.has(id)) continue;
        if (this.#againLater(id, r)) this.pending.add(id);
        else {
          this.#retries.delete(id);
          this.archive.queueLearning(id, false);
        }
      }
    }
  }

  /**
   * Whether an idle chat whose reading failed, or met the day's cap, is read again, and when: a failure after each of
   * `RETRY_WAITS_MS`, then no more until its next turn; the cap as the next day begins.
   * @param {string} chainId @param {any} r  what `learnChain` resolved with
   */
  #againLater(chainId, r) {
    const tries = this.#retries.get(chainId)?.tries ?? 0;
    if (r?.capped) {
      this.#retries.set(chainId, { tries, at: Date.parse(dayKey(this.now())) + DAY_MS });
      return true;
    }
    if (!(r?.error || r?.skipped === "bad json") || tries >= RETRY_WAITS_MS.length) return false;
    this.#retries.set(chainId, { tries: tries + 1, at: this.now() + RETRY_WAITS_MS[tries] });
    return true;
  }

  /** Why nothing is learned from a chat here: it is another machine's (archive.js `awayWhy`), or its turns are its own alone. @param {string} chainId */
  #leftOut(chainId) {
    return this.archive.awayWhy(chainId) ?? this.brain.turnsAsideWhy(chainId);
  }
  /** @param {string} chainId @param {LearningSpan} source */
  #canRead(chainId, source) {
    return !!source.project && !this.brain.turnsAsideWhy(chainId, source.cwd) && this.allowSource(source.project);
  }

  /** @param {any} ch @param {{ n: number, id: number }[]} turns @param {string} reason */
  #scope(ch, turns, reason) {
    const n = turns[0]?.n;
    const spans = this.archive.learningSpans(ch.id);
    const source = n == null ? undefined : spans.find((s) => n <= s.through);
    const project = source ? source.project : ch.project_id;
    const after = n == null ? 0 : spans.findLast((s) => s.through < n)?.through || 0;
    const model = this.model?.(ch.id, source);
    let version = "";
    const check = () => {
      if (this.#closed) throw new LearningPaused("memory closed");
      const meta = this.archive.metaOf(ch.id, ["noLearn", "muted", "projectChange"]);
      if (!meta) throw new LearningPaused("no chain");
      if (reason !== "manual" && !this.cfg().learn) throw new LearningPaused("learning is off (memory.capture.learn)");
      const why = learningOptOut(meta, this.#leftOut(ch.id));
      if (why) throw new LearningPaused(why);
      const ranges = !source && meta.projectChange === ch.meta?.projectChange ? spans : this.archive.learningSpans(ch.id);
      const past = n == null ? undefined : ranges.find((s) => n <= s.through);
      if ((n == null && ranges.length) || (past && (!this.#canRead(ch.id, past) || past.project !== project)))
        throw new LearningPaused("cannot confirm the turn's project or its learning settings");
      const latest = this.archive.turnsVersion();
      if (turns.length && version !== latest) {
        const rows = this.archive.getTurns(ch.id, { from: n, to: turns[turns.length - 1].n });
        const live = new Set(rows.filter((t) => viewed(t) && !apartTurn(t)).map((t) => t.id));
        if (!turns.every((t) => live.has(t.id))) throw new LearningPaused("the turns changed during learning");
        version = latest;
      }
      return past;
    };
    const beforeCall = () => {
      const past = check();
      if (this.model && (!model || this.model(ch.id, past) !== model)) throw new LearningPaused("no model");
    };
    return { project, model, after, check, beforeCall, moved: !!spans.length };
  }

  // ---- learning one chain ----
  /**
   * A session's turns read and filed (HarnessV3-Memory M7-D28): the turns after its cursor (from turn 1 when forced), up
   * to the newest finished one when the run starts, each with its calls (M7-D29), in passes oldest first. The cursor
   * moves past each pass that lands, and never back. A run reads at most MAX_PASSES: with more left, the session is
   * noted for its next boundary. A compaction's run that comes while one is going on the session runs once that one
   * ends (M7-D30). Resolves with what the run did: its totals, or why it skipped or failed.
   * @param {string} chainId
   * @param {{ reason?: string, force?: boolean, uncapped?: boolean, door?: string | null, skipWriter?: (model: string) => boolean }} [o]
   * @returns {Promise<any>}
   */
  learnChain(chainId, { reason = "manual", force = false, uncapped = false, door = null, skipWriter } = {}) {
    if (this.running.has(chainId)) {
      if (reason !== "compaction") return Promise.resolve({ skipped: "running" });
      this.#again.set(chainId, { reason, door, skipWriter });
      return Promise.resolve({ skipped: "running", queued: true });
    }
    this.running.add(chainId);
    const run = this.#learnChain(chainId, { reason, force, uncapped, door, skipWriter }).finally(() => {
      this.running.delete(chainId);
      this.#going.delete(run);
      const again = this.#again.get(chainId);
      if (again) {
        this.#again.delete(chainId);
        void this.learnChain(chainId, again);
      }
    });
    this.#going.add(run);
    return run;
  }
  /**
   * Whether a chat's words are its agents': one another chat's agent started, its first turn that one's brief
   * (core/threads.js), or another machine's agents' (archive `agentsChat`). One the person began and put under another
   * is theirs as before.
   * @param {string} chainId
   */
  agentsOwn(chainId) {
    return byOfTurn(this.archive.getTurns(chainId, { to: 1 })[0]) === "thread" || this.archive.agentsChat(chainId);
  }
  /** learnChain's run, once the session is its own. @param {string} chainId @param {{ reason: string, force: boolean, uncapped: boolean, door: string | null, skipWriter?: (model: string) => boolean }} o */
  async #learnChain(chainId, { reason, force, uncapped, door, skipWriter }) {
    const t0 = this.now();
    /** What the run did, pass by pass (#readSpan adds to it). */
    const run = {
      reason,
      uncapped,
      modelCalls: 0,
      billedIn: /** @type {number | null} */ (null),
      billedOut: /** @type {number | null} */ (null),
      passes: 0,
      items: 0,
      dedupedItems: 0,
      junk: 0,
      // Items refused for being longer than a memory holds.
      long: 0,
      turns: 0,
      title: /** @type {string | null} */ (null),
      state: /** @type {any} */ (null),
      threads: /** @type {any} */ (null),
      capped: false,
      noJson: false,
      // A worker chat's: its person's own turns file no unfinished work (`#readWorker`).
      worker: false,
      passedOver: /** @type {number[]} */ ([]),
      projects: new Set(),
      // The cursor when the run started, and where it stands now.
      cursor: 0,
      through: 0,
    };
    /** @param {any} a */
    const model = async (a) => {
      if (skipWriter?.(a.model)) throw new LearningPaused("the learning model declined the summary");
      run.modelCalls++;
      const r = await this.callModel({ ...a, purpose: "learn", chainId, includeUsage: true, signal: this.#life.signal });
      if (typeof r === "string") return r; // a callModel that answers with the text alone: no usage to add
      run.modelCalls += Math.max(1, Number(r?.calls) || 1) - 1; // asked again with more room (M7-D69)
      if (r?.usage && (r.usage.input != null || r.usage.output != null)) {
        run.billedIn = (run.billedIn || 0) + (r.usage.input || 0);
        run.billedOut = (run.billedOut || 0) + (r.usage.output || 0);
      }
      return r?.text ?? "";
    };
    /** The run's Activity row, its end operation and the session's `lastLearn`, from what it did (`r`). @param {any} r */
    const done = (r) => {
      for (const project of run.projects) this.#learned(project);
      const advanced = run.through > run.cursor;
      const row = {
        at: new Date(this.now()).toISOString(),
        chain: chainId,
        reason,
        ...(door ? { door } : {}),
        ms: this.now() - t0,
        modelCalls: run.modelCalls,
        ...(run.billedIn != null ? { tokensIn: run.billedIn, tokensOut: run.billedOut } : {}),
        ...(r || {}),
      };
      this.recent.unshift(row);
      if (this.recent.length > 100) this.recent.pop();
      this.#opEnd(row, chainId, reason, {
        advanced,
        ...(door ? { door } : {}),
        ...(run.passes ? { passes: run.passes } : {}),
        ...(run.passedOver.length ? { passedOver: run.passedOver } : {}),
        ...(row.left ? { left: row.left } : {}),
        ...(run.long ? { long: run.long } : {}),
      });
      try {
        if (this.archive.getChain(chainId) && !this.archive.awayWhy(chainId))
          this.archive.mergeMeta(chainId, {
            lastLearn: {
              at: row.at,
              reason,
              ms: row.ms,
              modelCalls: run.modelCalls,
              items: row.items ?? 0,
              ...(run.passes ? { passes: run.passes } : {}),
              ...(advanced ? { through: run.through } : {}),
              ...(run.passedOver.length ? { passedOver: run.passedOver } : {}),
              ...(row.left ? { left: row.left } : {}),
              skipped: row.skipped,
              error: row.error ? String(row.error).slice(0, 120) : undefined,
            },
          });
      } catch {}
      return r;
    };
    /** What the passes did, for the caller (the end state and title as written). */
    const totals = () => ({
      title: run.title,
      state: run.state,
      turns: run.turns,
      items: run.items,
      dedupedItems: run.dedupedItems,
      junk: run.junk,
      ...(run.long ? { long: run.long } : {}),
      reason,
      threads: run.threads,
      passes: run.passes,
      through: run.through,
      ...(run.passedOver.length ? { passedOver: run.passedOver } : {}),
      ...(run.capped ? { capped: true } : {}),
    });
    try {
      const ch = this.archive.getChain(chainId);
      if (!ch) return done({ skipped: "no chain" });
      // The session said no, memory is off for it, or Memory settings leave it out: not even a forced run reads it — the
      // flag is the developer's word, the force is the operator's.
      const optedOut = learningOptOut(ch.meta || {}, this.#leftOut(chainId));
      if (optedOut) return done({ skipped: optedOut });
      run.cursor = run.through = Number(ch.meta?.learnedThrough) || 0;
      const spans = this.archive.learningSpans(chainId);
      const available = new Set();
      const waiting = [];
      let fromTurn = force ? 1 : run.cursor + 1, previous = 0;
      for (const span of spans) {
        const start = force ? previous + 1 : Math.max(previous, span.learned) + 1;
        previous = span.through;
        if (start > span.through || !this.#canRead(chainId, span)) continue;
        if (this.model && !this.model(chainId, span)) {
          waiting.push(span);
          continue;
        }
        fromTurn = Math.min(fromTurn, start);
        available.add(span);
      }
      if (waiting.length && (reason === "idle" || reason === "backfill")) {
        this.note(chainId);
        this.#waitingForModel.set(chainId, waiting);
      }
      const group = (/** @type {number} */ n) => spans.find((s) => n <= s.through);
      const reading = await this.archive.turnsToRead(chainId, {
        fromTurn, calls: TURN_CALLS, words: wordsOfMessage,
        include: (n) => {
          const s = group(n);
          return s ? available.has(s) && (force || n > s.learned) : force || n > run.cursor;
        },
      });
      const turns = reading?.turns ?? [];
      if (!reading || !turns.length) {
        // Past the cursor, only turns no view carries (Filament's own answers, rewound ones): nothing to read in them.
        if (waiting.length) return done({ skipped: "no model" });
        if (reading && reading.through > run.cursor) run.through = this.#advance(chainId, reading.through, false);
        return done({ skipped: "nothing new" });
      }
      if (!this.callModel || (this.model && !this.model(chainId, group(turns[0].n)))) return done({ skipped: "no model" });
      // A chat another chat's agent started holds its agents' words: read as findings, its person's own turns alone as a
      // session's (the owner's of 2027-01-02: 102 such chats had filed three notes in four).
      const typed = new Set(this.archive.personTurns(chainId, { last: ALL_TURNS }).map((t) => t.id));
      const worker = this.agentsOwn(chainId);
      if (worker && this.archive.agentsChat(chainId)) typed.clear();
      if (worker && reason === "compaction") return done({ skipped: WORKER_WAITS });
      const theirs = worker ? turns.filter((t) => !typed.has(t.id)) : [];
      const passes = passesOf(worker ? turns.filter((t) => typed.has(t.id)) : turns, (t) => group(t.n));
      const now = passes.slice(0, MAX_PASSES);
      const left = passes.slice(MAX_PASSES).flat().length;
      const chars = [...theirs, ...now.flat()].reduce((n, t) => n + t.text.length, 0);
      const first = turns[0].n;
      const last = Math.max(now.at(-1)?.at(-1)?.n ?? first, theirs.at(-1)?.n ?? first);
      // Start is emitted only once the run is definitely going to call the model — after the "no chain", "nothing
      // new" and "no model" guards. A start op for a run that immediately skips would double every skip in the log and
      // bury the runs that actually did work.
      this.#op(`learning from session ${chainId} (${reason}): turns ${first}–${last}`, {
        sub: "start",
        detail: {
          reason,
          ...(door ? { door } : {}),
          chain: chainId,
          fromTurn: first,
          toTurn: last,
          passes: now.length,
          ...(left ? { left } : {}),
          chars,
          estTokens: estTokens(chars),
          dailyUsed: this.#filedToday(),
          dailyCap: this.cfg().dailyCap,
        },
        ref: { chainId },
      });
      run.worker = worker;
      // Past the day's cap a worker chat waits for another day, unless the person typed in it: then it is read whole now.
      let whole = true;
      if (theirs.length && !now.length && !run.uncapped && this.#full()) {
        run.capped = true;
        whole = false;
      }
      // A chat moved to another project holds a reading for each.
      for (const s of whole ? new Set(theirs.map((t) => group(t.n))) : []) {
        whole = await this.#readWorker(chainId, theirs.filter((t) => group(t.n) === s), run, model);
        if (!whole) break;
      }
      // Past the day's cap a run goes on only for what the person typed, which no cap holds back: what lies before it
      // is passed by, and the rest waits for another day.
      const theirsIn = (/** @type {typeof turns} */ pass) => pass.some((t) => typed.has(t.id));
      if (whole) for (const [i, pass] of now.entries()) {
        if (!run.uncapped && this.#full() && !theirsIn(pass)) {
          run.capped = true;
          if (now.slice(i + 1).some(theirsIn)) continue;
          whole = false;
          break;
        }
        if (!(await this.#readSpan(chainId, pass, run, model))) {
          whole = false;
          break;
        }
      }
      if (whole && !left && theirs.length) for (const s of spans) {
        const read = theirs.findLast((t) => group(t.n) === s);
        if (read) this.archive.advanceLearningSpan(chainId, read.n);
      }
      // Read whole, nothing waits for another day, whatever the cap left out of it.
      if (whole) run.capped = false;
      // A model that has never answered JSON may be at fault rather than these turns: they are read again next time.
      if (run.noJson) return done({ skipped: "bad json" });
      if (whole && !left) run.through = this.#advance(chainId, reading.through, false);
      // The passes past this run's: the session's next boundary reads them.
      if (whole && left) this.note(chainId);
      this.stats.runs++;
      this.stats.lastRun = new Date(this.now()).toISOString();
      this.log(
        "info",
        `memory: learned from session ${chainId} (${reason}): ${run.items} item${run.items === 1 ? "" : "s"} in ${run.passes} pass${run.passes === 1 ? "" : "es"}${run.title ? ", title set" : ""}${run.state ? ", end state" : ""}${left ? `; ${left} turn${left === 1 ? "" : "s"} left for the next run` : ""}`,
      );
      const out = { ...totals(), ...(left ? { left } : {}) };
      return done({ ...out, title: out.title ? true : undefined, state: out.state ? true : undefined }) && out;
    } catch (/** @type {any} */ e) {
      // What landed before the failure stays filed, the cursor past it; the rest is read next time.
      const out = totals();
      const said = { ...out, title: out.title ? true : undefined, state: out.state ? true : undefined };
      // Memory closed under the run, its call stopped (M7-D70): nothing went wrong.
      if (this.#closed || e instanceof LearningPaused) {
        const skipped = this.#closed ? "memory closed" : e.message;
        done({ ...said, skipped });
        return { ...out, skipped };
      }
      this.stats.errors++;
      this.stats.lastError = e.message.slice(0, 200);
      this.log("warn", `memory: learning from ${chainId} failed: ${e.message.slice(0, 160)}`);
      done({ ...said, error: e.message });
      return { ...out, error: e.message };
    }
  }
  /**
   * One span of a run's turns read and filed (M7-D28): the model's JSON (one firmer retry), filed by `ingest`, and the
   * cursor moved to the span's last turn. A span the model cannot answer in JSON is split in two and each half read in
   * turn; a single turn it still cannot answer is passed over (`run.passedOver`, said in a warning) and the cursor moves
   * past it, so a session never sticks on it. Only a model that has answered JSON before splits or passes over: one
   * that never has may be the fault, so the run stops (`run.noJson`) and the turns wait. False when the run stops
   * before this span: the daily cap cut it, or no JSON. A model error rejects.
   * @param {string} chainId @param {{ n: number, id: number, startedAt: number | null, text: string }[]} span
   * @param {any} run @param {(a: any) => Promise<string>} model
   * @returns {Promise<boolean>}
   */
  async #readSpan(chainId, span, run, model) {
    // Read again for every span: an earlier one may have titled the session or moved its end state.
    const ch = this.archive.getChain(chainId);
    const first = span[0].n;
    const last = span[span.length - 1].n;
    if (!ch) throw new LearningPaused("no chain");
    const scope = this.#scope(ch, span, run.reason);
    const { project, after, check, beforeCall, moved } = scope;
    const past = check();
    const listed = run.worker ? [] : this.brain.ownThreads(project, chainId);
    const own = listed.slice(-OWN_SHOWN);
    const mine = new Set(listed.map((t) => t.id));
    const shown = this.brain.openThreads(project).filter((t) => !mine.has(t.id));
    const goals = this.brain.procedureGoals(project);
    const notes = this.brain.shownClaims(chainId, { through: span[span.length - 1].id, projectId: project, afterN: moved ? after : null });
    const same = !past && (!moved || ch.state?.through > after);
    const sofar = same && first > 1 && ch.state?.summary ? ` The session so far, as learned from its earlier turns: ${clip(ch.state.summary, 400)}` : "";
    // By the numbers its messages show, which its answer names them by.
    const said = (/** @type {string} */ list, /** @type {string[]} */ ids) => this.archive.refs.said(chainId, list, ids);
    const { aboutUser } = this.cfg();
    const system = aboutUser ? LEARN_PROMPT + aboutUserPrompt(aboutUser.lookFor) : LEARN_PROMPT;
    const known = aboutUser ? userList(this.brain.ofUser(), this.brain.removedOfUser()) : "";
    const user = `Project: ${this.archive.getProject(project)?.name || "unknown"}.${sofar} Session turns ${first} to ${last}:\n\n${redactSecrets(this.#replyBefore(chainId, span[0], after) + span.map((t) => t.text).join("\n\n"))}${said(threadList(shown), shown.map((t) => t.id))}${ownList(own.map((t) => t.text))}${goalList(goals)}${said(noteList(notes), notes.map((c) => `i${c.id}`))}${known}`;
    beforeCall();
    let parsed = parseJson(await model({ system, user, model: scope.model }));
    let retried = false;
    if (!parsed) {
      // one retry with a firmer instruction; small models sometimes answer in prose first
      retried = true;
      beforeCall();
      parsed = parseJson(await model({ system, user: `Return ONLY the JSON object described, nothing else.\n\n${user}`, model: scope.model }));
    }
    const closed = check();
    if (!parsed) {
      this.stats.errors++;
      this.stats.lastError = "model returned no JSON";
      if (!this.#answered) {
        run.noJson = true;
        return false;
      }
      if (span.length > 1) {
        const half = Math.ceil(span.length / 2);
        return (await this.#readSpan(chainId, span.slice(0, half), run, model)) && this.#readSpan(chainId, span.slice(half), run, model);
      }
      run.passedOver.push(first);
      run.through = this.#advance(chainId, first);
      this.#op(`session ${chainId}: turn ${first} passed over — the model answered it twice with no JSON`, {
        sub: "milestone",
        level: "warn",
        detail: { reason: run.reason, chain: chainId, fromTurn: first, toTurn: first, passedOver: true, modelCalls: run.modelCalls },
        ref: { chainId },
      });
      return true;
    }
    this.#answered = true;
    // Milestone: the model answered and its JSON parsed, before anything is written. This is where a run that
    // produces nothing becomes diagnosable — "the model proposed 0 items" and "the model proposed 6 and dedupe ate
    // all 6" end in the same `items: 0` row but are completely different problems.
    this.#op(`session ${chainId}: turns ${first}–${last}: the model proposed ${Array.isArray(parsed.items) ? parsed.items.length : 0} note(s)`, {
      sub: "milestone",
      detail: {
        reason: run.reason,
        chain: chainId,
        fromTurn: first,
        toTurn: last,
        proposed: Array.isArray(parsed.items) ? parsed.items.length : 0,
        turnSummaries: Array.isArray(parsed.turns) ? parsed.turns.length : 0,
        titled: !!parsed.title,
        state: !!parsed.state,
        retried,
        modelCalls: run.modelCalls,
      },
      ref: { chainId },
    });
    const out = await this.ingest(parsed, { ...this.archive.getChain(chainId), project_id: project }, chainId, {
      reason: run.reason, uncapped: run.uncapped, through: last, shown: shown.map((t) => t.id),
      notes: notes.map((c) => c.id), span, check, after, historical: !!closed, again: last <= run.cursor, own: own.map((t) => Number(t.id.slice(1))), ofUser: !!aboutUser, worker: run.worker,
    });
    run.projects.add(project);
    run.passes++;
    run.items += out.items;
    run.dedupedItems += out.dedupedItems;
    run.junk += out.junk;
    run.long += out.long;
    run.turns += out.turns;
    if (out.title) run.title = out.title;
    if (out.state) run.state = out.state;
    if (out.threads) run.threads = out.threads;
    if (out.capped) run.capped = true;
    run.through = Math.max(run.through, out.through ?? 0);
    return true;
  }
  /**
   * How the assistant's reply before a pass's first turn ended (the memory plan's d4): its last `REPLY_BEFORE_CHARS`, so
   * a turn that pushes back on it reads as a correction at a pass's or a run's boundary too. "" for the session's first
   * turn, a reply with no words, or one kept apart (`apartTurn`: no summarizer is sent it).
   * @param {string} chainId @param {{ n: number, id: number }} turn
   */
  #replyBefore(chainId, turn, after = 0) {
    const before = turn.n > 1 ? this.archive.turnBefore(chainId, turn.id) : null;
    if (!before || before.n <= after || apartTurn(before)) return "";
    const said = before?.final_hash ? textOfMessage(this.archive.getMessage(before.final_hash)?.message).replace(/\s+/g, " ").trim() : "";
    return said ? `(How the assistant's reply before turn ${turn.n} ended: "${said.length > REPLY_BEFORE_CHARS ? "…" : ""}${said.slice(-REPLY_BEFORE_CHARS)}")\n\n` : "";
  }
  /** Move the session's cursor to turn `n`, never back (M7-D28); where it stands after. @param {string} chainId @param {number} n */
  #advance(chainId, n, pass = true) {
    return this.archive.transaction(() => {
      const at = Math.max(Number(this.archive.getChain(chainId)?.meta?.learnedThrough) || 0, n);
      if (pass) this.archive.advanceLearningSpan(chainId, n);
      this.archive.mergeMeta(chainId, { learnedThrough: at, learnedAt: this.now() });
      return at;
    });
  }

  /**
   * A sub-agent's report, read on the learner's findings line (HarnessV3-Memory M7-D17): one at a time, in the order
   * they came; the bus hands it over and never waits. Resolves with what the reading did.
   * @param {import("./observe.js").SubagentReport} e
   */
  findings(e) {
    const run = this.#findingsLine.then(() => this.#readFindings(e));
    this.#findingsLine = run;
    return run;
  }
  /**
   * Resolves once every report handed over so far has been read and every learning run going has ended, a compaction's
   * run queued behind one included (M7-D30).
   */
  async settled() {
    for (;;) {
      await this.#findingsLine;
      if (!this.#going.size) return;
      await Promise.allSettled([...this.#going]);
    }
  }
  /**
   * One report read (M7-D18..D21): its task, its calls and its report go to the learning model, and what it established
   * is filed as its finder's (`fileLearned`: inferred, origin `subagent`, the finder named) in the session and on the
   * turn that launched the sub-agent. Nothing is filed where the session does not learn, with no learning model, or from
   * an empty report; the run's operation and its Activity row say why. Never rejects.
   * @param {import("./observe.js").SubagentReport} e
   */
  async #readFindings(e) {
    const t0 = this.now();
    const chainId = String(e?.chain ?? "");
    const reason = "subagent";
    const agent = e?.id ? String(e.id) : null;
    const from = `sub-agent ${agent ?? "?"}'s report (session ${chainId || "?"})`;
    let modelCalls = 0;
    /** @type {{ in: number, out: number } | null} */
    let billed = null;
    const counts = { items: 0, dedupedItems: 0, junk: 0, refused: 0, secrets: 0, over: 0, long: 0 };
    /** @param {any} r */
    const end = (r) => {
      const row = { at: new Date(this.now()).toISOString(), chain: chainId, reason, agent, ms: this.now() - t0, modelCalls, ...(billed ? { tokensIn: billed.in, tokensOut: billed.out } : {}), ...r };
      this.recent.unshift(row);
      if (this.recent.length > 100) this.recent.pop();
      this.#opEnd(row, chainId, reason, { source: reason, agent, refused: row.refused || 0, junk: row.junk || 0, secrets: row.secrets || 0, ...(row.over ? { over: row.over } : {}), ...(row.long ? { long: row.long } : {}), advanced: false }, from);
      return r;
    };
    try {
      const ch = chainId ? this.archive?.getChain(chainId) : null;
      if (!ch) return end({ skipped: "no chain" });
      if (!this.cfg().learn) return end({ skipped: "learning is off (memory.capture.learn)" });
      const optedOut = learningOptOut(ch.meta, this.#leftOut(chainId));
      if (optedOut) return end({ skipped: optedOut });
      const turn = e.turn == null ? null : this.archive.getTurn(e.turn);
      if (e.turn != null && (!turn || turn.chain_id !== chainId || apartTurn(turn) || turn.meta?.rewound)) return end({ skipped: "no source turn" });
      const { project, model, check, beforeCall } = this.#scope(ch, turn ? [turn] : [], reason);
      check();
      if (!this.callModel || (this.model && !model)) return end({ skipped: this.whyNoModel(chainId) });
      if (!String(e.report ?? "").trim()) return end({ skipped: "the report is empty" });
      if (this.#full()) return end({ skipped: "the day's cap is met", capped: true });
      const goals = this.brain.procedureGoals(project);
      const user = findingsText(e, this.archive.getProject(project)?.name || "unknown", goals);
      this.#op(`learning from ${from}`, {
        sub: "start",
        detail: { reason, chain: chainId, agent, calls: Array.isArray(e.calls) ? e.calls.length : 0, chars: user.length, estTokens: estTokens(user.length) },
        ref: { chainId },
      });
      /** @param {string} text */
      const ask = async (text) => {
        beforeCall();
        modelCalls++;
        const r = await this.callModel({ system: FINDINGS_PROMPT, user: text, model, purpose: "learn", chainId, includeUsage: true, signal: this.#life.signal });
        check();
        if (typeof r === "string") return r; // a callModel that answers with the text alone: no usage to add
        if (r?.usage && (r.usage.input != null || r.usage.output != null)) billed = { in: (billed?.in || 0) + (r.usage.input || 0), out: (billed?.out || 0) + (r.usage.output || 0) };
        return r?.text ?? "";
      };
      const parsed = parseJson(await ask(user)) || parseJson(await ask(`Return ONLY the JSON object described, nothing else.\n\n${user}`));
      if (!parsed) {
        this.stats.errors++;
        this.stats.lastError = "model returned no JSON";
        return end({ skipped: "bad json" });
      }
      this.#answered = true;
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      this.#op(`${from}: the model proposed ${items.length} note(s)`, {
        sub: "milestone",
        detail: { reason, chain: chainId, agent, proposed: items.length, modelCalls },
        ref: { chainId },
      });
      const finder = { agent: String(agent), type: e.agentType || null, model: e.model || null };
      const capped = await this.#fileFindings(items, { project, chainId, turnId: e.turn ?? null }, { via: `filament-${reason}`, origin: reason, finder, check }, counts);
      if (counts.items) this.#learned(project);
      this.stats.runs++;
      this.stats.lastRun = new Date(this.now()).toISOString();
      this.log("info", `memory: learned from ${from}: ${counts.items} item${counts.items === 1 ? "" : "s"}`);
      return end({ ...counts, ...(capped ? { capped: true } : {}) });
    } catch (/** @type {any} */ err) {
      if (this.#closed) return end({ ...counts, skipped: "memory closed" }); // its call stopped (M7-D70): no fault
      if (err instanceof LearningPaused) return end({ ...counts, skipped: err.message });
      const why = String(err?.message || err);
      this.stats.errors++;
      this.stats.lastError = why.slice(0, 200);
      this.log("warn", `memory: learning from ${from} failed: ${why.slice(0, 160)}`);
      return end({ ...counts, error: why });
    }
  }

  /**
   * What a reading of agents' own words found, filed: the most important first as the model weighed them, and past
   * `FINDINGS_MAX` filed the rest are over (d5). Whether the day's cap cut it.
   * @param {any[]} items @param {{ project: string | null, chainId: string, turnId: number | null, uncapped?: boolean }} at
   * @param {any} how  `fileLearned`'s @param {{ items: number, dedupedItems: number, junk: number, refused: number, secrets: number, over: number, long: number }} counts
   */
  async #fileFindings(items, { project, chainId, turnId, uncapped = false }, how, counts) {
    const weight = (/** @type {any} */ it) => Number(it?.importance) || 0.6;
    for (const it of items.map((it, i) => ({ it, i })).sort((a, b) => weight(b.it) - weight(a.it) || a.i - b.i).map((x) => x.it)) {
      if (counts.items >= FINDINGS_MAX) {
        counts.over++;
        continue;
      }
      if (!it || !it.text || String(it.text).length < 8) {
        counts.junk++;
        continue;
      }
      if (!FINDING_KINDS.has(it.kind)) {
        counts.refused++;
        continue;
      }
      // A fragment of code is no finding, and a procedure must read as one, of two steps or more (M5-6).
      const p = it.kind === "procedure" ? asProcedure(String(it.text), { least: 2 }) : null;
      if (it.kind === "procedure" ? !p : looksLikeCode(it.text)) {
        counts.junk++;
        continue;
      }
      if (SECRET.test(it.text)) {
        counts.secrets++;
        continue;
      }
      // A finding is filed whole or not at all: one longer than a memory holds is refused and counted, never cut.
      const said = String(it.text).trim();
      if (said.length > MEMORY_CHARS) {
        counts.long++;
        continue;
      }
      if (!uncapped && this.#full()) return true;
      const filed = await this.brain.fileLearned(
        { projectId: project, chainId, turnId, kind: it.kind, text: p ? p.text : said, importance: Math.max(0.3, Math.min(1, Number(it.importance) || 0.6)), slot: p ? procedureSlot(p) : slotOf(it.slot) },
        how,
      );
      if (filed.filed !== "added") {
        counts.dedupedItems++;
        continue;
      }
      counts.items++;
      this.stats.items++;
    }
    return false;
  }

  /**
   * A worker chat's new turns read once it is quiet, in one reading (`workerPrompt`): the newest that one pass holds,
   * where its work ended, and what it established filed as findings, what the day's cap has no room for left out. False
   * when its model gave no JSON. The cursor is the caller's to move.
   * @param {string} chainId @param {{ n: number, id: number, startedAt: number | null, text: string }[]} turns
   * @param {any} run @param {(a: any) => Promise<string>} model
   */
  async #readWorker(chainId, turns, run, model) {
    /** @type {typeof turns} */
    const span = [];
    let tokens = 0;
    for (const t of turns.toReversed()) {
      const text = bothEnds(t.text, TURN_CHARS);
      tokens += estTokens(text.length);
      if (span.length && tokens > PASS_TOKENS) break;
      span.unshift({ ...t, text });
    }
    const { project, check, beforeCall, ...scope } = this.#scope(this.archive.getChain(chainId), span, run.reason);
    check();
    const user = `Project: ${this.archive.getProject(project)?.name || "unknown"}. The chat's turns ${span[0].n} to ${span[span.length - 1].n}:\n\n${redactSecrets(span.map((t) => t.text).join("\n\n"))}${goalList(this.brain.procedureGoals(project))}`;
    const system = workerPrompt();
    const ask = async (/** @type {string} */ text) => (beforeCall(), parseJson(await model({ system, user: text, model: scope.model })));
    const parsed = (await ask(user)) || (await ask(`Return ONLY the JSON object described, nothing else.\n\n${user}`));
    check();
    if (!parsed) {
      this.stats.errors++;
      this.stats.lastError = "model returned no JSON";
      // As a turn's own pass: a model that has answered JSON before passes over what it cannot read.
      if (this.#answered) run.passedOver.push(span[span.length - 1].n);
      else run.noJson = true;
      return this.#answered;
    }
    this.#answered = true;
    if (parsed.title && !this.archive.getChain(chainId)?.title) this.archive.setTitle(chainId, (run.title = clip(parsed.title, 80)));
    if (parsed.summary) this.archive.setState(chainId, (run.state = { status: "done", summary: clip(parsed.summary, 400), done: [], open: [], next: [], learnedAt: this.now(), reason: run.reason }));
    const counts = { items: 0, dedupedItems: 0, junk: 0, refused: 0, secrets: 0, over: 0, long: 0 };
    await this.#fileFindings(Array.isArray(parsed.items) ? parsed.items : [], { project, chainId, turnId: span[span.length - 1].id, uncapped: run.uncapped }, { via: `filament-${run.reason}`, check }, counts);
    run.projects.add(project);
    run.passes++;
    for (const k of /** @type {const} */ (["items", "dedupedItems", "junk", "long"])) run[k] += counts[k];
    return true;
  }

  // The parsed-JSON → archive/engine half of a learning pass. `shown`: the ids of the open threads the model was shown,
  // the only ones it may close or say it worked on (M5-5). `span`: the turns the pass read; its last is the turn the
  // session's end state settles threads on, a thread it leaves open is filed on, and an item with no turn of its own is
  // said at (M7-D28), the session's newest without one. `through`: the turn the cursor moves to once everything is
  // filed, never back (`out.through`, where it stands); null leaves it. `notes`: the ids of the claims the session was
  // shown that the model was given (d4), the only ones it may say were contradicted or held.
  /**
   * @param {any} parsed @param {any} ch @param {string} chainId
   * @param {{ reason?: string, uncapped?: boolean, through?: number | null, shown?: string[], notes?: number[],
   *   check?: () => void, after?: number, historical?: boolean, again?: boolean, own?: readonly number[], ofUser?: boolean, worker?: boolean,
   *   span?: readonly { n: number, id: number, startedAt: number | null, text: string }[] | null }} [o]
   */
  async ingest(parsed, ch, chainId, { reason = "manual", uncapped = false, through = null, shown = [], notes = [], span = null, check, after = 0, historical = false, again = false, own = [], ofUser = false, worker = false } = {}) {
    /**
     * @type {{ title: string | null, state: Record<string, any> | null, turns: number, items: number, dedupedItems: number, junk: number, long: number, reason: string,
     *   threads: { closed: number, asked: number, still: number } | null, corrected: number, contradicted: number, held: number, capped?: boolean, through?: any }}
     */
    const out = { title: null, state: null, turns: 0, items: 0, dedupedItems: 0, junk: 0, long: 0, reason, threads: null, corrected: 0, contradicted: 0, held: 0 };
    const turns = this.archive.getTurns(chainId);
    const tail = (span?.length && turns.find((t) => t.n === span[span.length - 1].n)) || turns.at(-1);
    if (!historical && parsed.title && !ch.title) {
      this.archive.setTitle(chainId, clip(parsed.title, 80));
      out.title = clip(parsed.title, 80);
    }
    // A worker chat's end state and open work are its agents' (`#readWorker`), not what its person's turns say alone.
    if (!worker && parsed.state && typeof parsed.state === "object") {
      const st = {
        status: (parsed.state.open || []).length ? "open" : "done",
        summary: clip(parsed.state.summary, 400),
        done: arr(parsed.state.done, 60, 8),
        open: arr(parsed.state.open, 60, 8),
        next: arr(parsed.state.next, 60, 8),
        learnedAt: this.now(),
        ...(after && through ? { through } : {}),
        reason,
      };
      if (!historical) {
        this.archive.setState(chainId, st);
        out.state = st;
      }
      // The open threads the session finished close, and the ones it worked on are said again (M5-5).
      out.threads = await this.brain.settleThreads({ projectId: ch.project_id, chainId, turnId: tail?.id ?? null, shown, closed: parsed.state.closed, still: parsed.state.still });
      check?.();
    }
    const byN = new Map(turns.map((t) => [t.n, t]));
    const read = new Set((span ?? turns).map((t) => t.n));
    const readIds = turns.flatMap((t) => (read.has(t.n) ? [t.id] : []));
    for (const t of Array.isArray(parsed.turns) ? parsed.turns : []) {
      const row = byN.get(Number(t?.n));
      if (row && read.has(row.n) && t.summary && !row.summary) {
        this.archive.setTurnSummary(row.id, clip(t.summary, 300));
        out.turns++;
      }
    }
    // The turns whose person pushed back on the reply before (d4): that reply's outcome counts as corrected by the user
    // (M7-D50) — a turn this pass read, never one Filament began, nor one answering a reply kept apart, which the model
    // never read, nor any of another machine's agents' chat, whose pushing back is theirs (archive `agentsChat`, the
    // remote-agents plan's fc-word; one whose chat cannot be read is taken as theirs); the archive marks the reply the
    // turn answers, once.
    let theirs = true;
    try {
      theirs = this.archive.agentsChat?.(chainId) === true;
    } catch {}
    for (const n of theirs ? [] : new Set(Array.isArray(parsed.corrected) ? parsed.corrected.map(Number) : [])) {
      const row = read.has(n) ? byN.get(n) : null;
      const before = row && !row.meta?.own ? this.archive.turnBefore(chainId, row.id) : null;
      if (before && before.n > after && !apartTurn(before)) out.corrected += this.archive.outcomes.correctTurn(chainId, row.id);
    }
    // What the session showed of the claims it was shown (d4): a suspicion for the curator to judge, or said again.
    const judged = this.brain.judgeShown({ chainId, projectId: ch.project_id, notes, contradicted: parsed.contradicted, held: parsed.held, turnOf: (/** @type {number} */ n) => (read.has(n) ? byN.get(n) : null) ?? tail ?? null });
    Object.assign(out, { contradicted: judged.suspected, held: judged.held });
    // Unfinished work is open threads (M5-5): claims a later session picks up, closes, or meets again on the file they
    // name, filed whole as an item's words are. One list a session, which each pass writes anew: what it no longer says
    // leaves it (`keepThreads`). What was only said to come next is the end state's alone. Turns read `again` say what
    // was open then, not now.
    const listed = !worker && !again && Array.isArray(parsed.state?.open);
    const unfinished = listed ? wholeArr(parsed.state.open, OPEN_MAX) : [];
    /** The threads the list holds now, by id. @type {number[]} */
    const open = [];
    /** Whether a line of the list was left out as no memory: then which old one it says is not known, and none leaves. */
    let cut = false;
    const last = tail?.n ?? null;
    const items = [...(Array.isArray(parsed.items) ? parsed.items : []), ...unfinished.map((text) => ({ kind: "thread", text, importance: THREAD_IMPORTANCE, turn: last }))];
    const most = ITEMS_MAX + (ofUser ? 6 : 0);
    let others = 0;
    for (const it of items) {
      if (!it || !KINDS.has(it.kind) || !it.text || String(it.text).length < 8) continue;
      // A fragment of code or markup is not a fact about the project (HarnessV2 F11: canon once held `a2.fw.res; }`
      // and entity-escaped text promoted from such items); it is counted and left out. A procedure's commands are its
      // steps (M5-6): it is kept as it reads, under its goal, and one that does not read as one, or has one step (a
      // convention says that), is left out as junk.
      const p = it.kind === "procedure" ? asProcedure(String(it.text), { least: 2 }) : null;
      if (it.kind === "procedure" ? !p : looksLikeCode(it.text)) {
        out.junk++;
        if (it.kind === "thread") cut = true;
        continue;
      }
      if (SECRET.test(it.text)) {
        if (it.kind === "thread") cut = true;
        continue; // never learn a secret
      }
      // An item is filed whole or not at all: one longer than a memory holds is refused and counted, never cut.
      const said = String(it.text).trim();
      if (said.length > MEMORY_CHARS) {
        out.long++;
        if (it.kind === "thread") cut = true;
        continue;
      }
      // The person's own say has no most; what is filed as another kind, the learner's word for it or not, has.
      const full = others >= most, capped = !uncapped && it.kind !== "thread" && this.#full();
      const theirSay = PERSONS.has(it.kind);
      if (it.kind !== "thread" && !theirSay && (full || capped)) {
        if (!full) out.capped = true;
        continue;
      }
      const turn = read.has(Number(it.turn)) ? byN.get(Number(it.turn)) : tail;
      const importance = Math.max(
        0.3,
        Math.min(
          1,
          Number(it.importance) || (it.kind === "rule" ? 0.9 : it.kind === "decision" ? 0.75 : 0.6),
        ),
      );
      const filed = await this.brain.fileLearned(
        {
          projectId: ch.project_id,
          chainId,
          turnId: turn?.id || null,
          // When the session said it, so a session learned late does not overrule a newer one in a slot.
          saidAt: turn?.started_at ?? tail?.started_at ?? null,
          kind: it.kind,
          text: p ? p.text : said,
          importance,
          slot: p ? procedureSlot(p) : slotOf(it.slot),
          quote: theirSay && typeof it.said === "string" ? it.said : "",
          read: readIds,
        },
        { via: `filament-${reason}`, ofUser, check, theirsAlone: theirSay && (full || capped) },
      );
      if (filed.filed === "left") continue;
      if (it.kind === "thread") open.push(filed.id);
      if (filed.filed !== "added") {
        out.dedupedItems++;
        continue;
      }
      if (it.kind !== "thread" && !PERSONS.has(filed.kind ?? it.kind)) others++;
      out.items++;
      this.stats.items++;
    }
    if (listed && !historical) await this.brain.keepThreads({ chainId, open, shown: cut ? [] : own });
    // What the day's cap left out of a pass is left: the pass is read, and paid for, once.
    if (through != null) out.through = this.#advance(chainId, through);
    return out;
  }

}

/** The JSON object a model answered with, fences and prose around it set aside, or null. @param {string} text */
export function parseJson(text) {
  if (!text) return null;
  const s = String(text).trim();
  const m = /\{[\s\S]*\}/.exec(s.replace(/^```(?:json)?/i, "").replace(/```$/, ""));
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}
/** A list the model answered with, each entry whole and trimmed: what is filed from it is refused when too long, never cut. */
function wholeArr(v, max) {
  return (Array.isArray(v) ? v : [])
    .map((x) => String((typeof x === "string" ? x : JSON.stringify(x)) ?? "").trim())
    .filter(Boolean)
    .slice(0, max);
}
function arr(v, n, max) {
  return (Array.isArray(v) ? v : [])
    .map((x) => clip(typeof x === "string" ? x : JSON.stringify(x), n))
    .filter(Boolean)
    .slice(0, max);
}
