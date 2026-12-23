// @ts-check
// The checkpoints an agent hears, composed once for every reader (the owner's of 11-10: every nudge reaches Filament's
// loop and the coding agents alike — an agent that drifts in a long context hears only its tools' answers, so what keeps
// it on course has to reach it whichever agent it is). A moment of the turn — its start, a move to another model or
// agent, a compaction, a call's end, a tick of its plan, a note of the person's — and what stands then (the facts,
// gathered by the caller) make the blocks the agent hears, in one order, the same for both kinds of agent but where
// DIVERGENCE says why not; how they reach it follows from what its reader can take mid-turn (`steer`), never from its
// brand. A turn Filament starts itself is composed as any turn's start is, and what a turn's end says each caller says
// itself (loop.js; acp-turn.js `owed`): neither is a moment here. The composer reads nothing and keeps nothing: the
// caller records what it said once it reached the agent — a prompt that never reached it says nothing.

/** @typedef {"turn-start" | "switch" | "after-compact" | "action" | "tick" | "note"} Moment */
/**
 * What an agent can take, which decides how a block reaches it: `kind` — Filament's own loop, or a coding agent run as
 * a chat's turn; `steer` — how words reach its running turn: queued at it (Claude Code's queue), into it live (Codex's
 * turn/steer, Cursor's SDK, an ACP agent's steering), only once a step ended (`next`, Grok Build), or not at all
 * while it runs (`none`, an ACP agent with no way in); null before its session is up. `envelopes`: it has Filament's
 * envelope tool. `worker`: it is a sub-agent.
 * `hooks`: its session runs Filament's hook after each of its calls and as its turn would end, whose answers its model
 * reads as a hook's words (Claude Code's PostToolUse and Stop, k3) — known as its session is up. `prompts`: what goes
 * into its running turn goes as a prompt of its own that takes the turn over (Antigravity's), which its model reads as
 * the person's next message, whoever's words they are — known as its session is up.
 * @typedef {{ kind: "loop" | "coding", steer: "queued" | "live" | "next" | "none" | null, envelopes: boolean, worker: boolean, hooks?: boolean, prompts?: boolean }} Reader
 */
/**
 * How the blocks reach the agent: `message` — on the model's copy of the message the moment rides (the loop's turn
 * start, its fold, its round's tool results; a coding agent's prompt); `steer` — into its running turn as Filament's
 * words; `tool-answer` — at the tail of Filament's next tool answer to it; `hook` — with the answer of its next hook
 * after a call, or of the one as its turn would end, which keeps it going with them.
 * @typedef {"message" | "steer" | "tool-answer" | "hook"} Via
 */
/**
 * The parts of the block that comes back after a compaction (sessions/reattach.js `reattachBlock` renders them).
 * @typedef {{ files: readonly string[], theirRules?: readonly string[] | null, worked?: readonly import("./work-map.js").Worked[] | null, plan: any, graph: string | null, open: readonly string[] | null, letters: readonly any[] | null, ended: readonly string[] | null, skills: readonly any[] | null }} BackParts
 */
/**
 * What stands at the moment, gathered by the caller — each a block's text, or what a block is made of; one left out is
 * a block not said. `fileNews`: the files the agent read that changed since, `text` with what changed in them and
 * `names` with their names and how many lines changed. `whereHeld`: the summary at the head of the request holds where
 * it stands already (its compaction's own message, never another that holds the same words); `nudges`: what of where it
 * stands asks something of the turn (task-graph.js `whereNudges`), said alone where `whereHeld` leaves the rest out —
 * the summary said them as they stood at its compaction. `back`: what comes back after a compaction — at a turn's
 * start, the one a coding agent's compaction owed and its turn never heard (`owed`).
 * A tick's (task-graph.js `TickParts`): `answer`, what moved; `atOnce`; `next`; `now`, how the work stands or, all done,
 * the words that weigh it; then `started`, what Filament started of it, and `alsoOpen`, what else is open beside it.
 * `drift`: at a call, a sign that the agent drifts from its work (core/drift.js). `mode`: the chat's mode, where the
 * loop's request last said otherwise (core/mode-words.js `modeToSay`). `date`: today, where it is another day than the
 * one the loop's request last told (core/date-words.js `dateToSay`). `quiet`: a stretch of steps with no words to the
 * person (core/quiet.js) — the loop's at a step's end, on its results; a coding agent's with Filament's words at its
 * next call once it fell due. After a compaction, `mode` and `meta` are the loop's blocks the fold took, said again as
 * its request held them; `standing`, a coding agent's blocks of its standing context that steer it which its own
 * compaction took (adapters/agents/context.js `steeringAgain`).
 * @typedef {{ exits?: string, mode?: string, meta?: string, date?: string, fileNews?: { text: string, names: string } | null, open?: string, sealed?: string,
 *   where?: string, whereHeld?: boolean, nudges?: string, back?: BackParts | null, owed?: boolean, handover?: string,
 *   unplanned?: string, drift?: string, quiet?: string, memory?: string, answer?: string, next?: string, atOnce?: string, now?: string,
 *   alsoOpen?: string, started?: string, onTask?: string, standing?: string }} Facts
 */
/** @typedef {{ id: string, text?: string, back?: BackParts }} Block */

/** Every moment, in the order a turn meets them. */
export const MOMENTS = /** @type {readonly Moment[]} */ (Object.freeze(["turn-start", "switch", "after-compact", "action", "tick", "note"]));

/** The readers a chat has, by what they can take: the matrix's rows. @type {Readonly<Record<"loop" | "loopWorker" | "claude" | "codex" | "cursorSdk" | "cursorCli" | "antigravity" | "acp" | "codingWorker", Reader>>} */
export const READERS = Object.freeze({
  loop: { kind: "loop", steer: "live", envelopes: true, worker: false },
  loopWorker: { kind: "loop", steer: "live", envelopes: false, worker: true },
  claude: { kind: "coding", steer: "queued", envelopes: true, worker: false },
  codex: { kind: "coding", steer: "live", envelopes: true, worker: false },
  cursorSdk: { kind: "coding", steer: "live", envelopes: true, worker: false },
  cursorCli: { kind: "coding", steer: "next", envelopes: true, worker: false },
  antigravity: { kind: "coding", steer: "live", envelopes: true, worker: false, prompts: true },
  acp: { kind: "coding", steer: "none", envelopes: true, worker: false },
  codingWorker: { kind: "coding", steer: "queued", envelopes: false, worker: true },
});

/**
 * Where the two kinds of agent hear differently, and why — each a block one kind hears and the other does not (`only`),
 * a part of a block one kind alone gets (`part`), a block both hear in other forms (`only` null), or a way a reader
 * is reached that others are not (`via`). Kept as data: the matrix test reads the facts each caller gives the composer
 * from its source, and holds every difference between what a loop and a coding agent hear to an entry here.
 */
export const DIVERGENCE = Object.freeze([
  { id: "recent-files", moments: ["after-compact"], block: "back", part: "files", only: "loop", via: null, why: "the files the folded rounds used come back whole to the loop; a coding agent's own compaction keeps what it needs, and it hears where it was working in them, as the loop does, to read the rest again there" },
  { id: "live-plan", moments: ["after-compact"], block: "back", part: "plan", only: "loop", via: null, why: "the loop's checklist comes back while it is live, unless a kept round shows it; a coding agent's own to-do list is its client's to keep, and Filament's checklist for it is on its task graph, which comes back" },
  { id: "folded-letters", moments: ["after-compact"], block: "back", part: "letters", only: "loop", via: null, why: "the loop knows which letters the rounds it folded opened, and names them; a coding agent's own compaction says nothing of what it folded — the envelopes still sealed are listed after it all the same" },
  { id: "shell-exits-start", moments: ["turn-start", "switch"], block: "shell-exits", part: null, only: "loop", via: null, why: "a harness chat's background commands that ended while no turn ran are told with the message that begins the next, before either kind of agent runs (sessions/service.js), and a coding agent's that end while its turn runs go into it (agent/commands.js) — a sub-agent's into its own run; the loop's start takes what is left unseen: an outside client's shells, a sub-agent's own" },
  { id: "mode-start", moments: ["turn-start", "switch", "after-compact"], block: "mode", part: null, only: "loop", via: null, why: "the loop hears the chat's mode at its turn's start wherever its request last said otherwise — Read-only, or its end — and again once a compaction took the words, never in its system prompt, which the provider's cache keeps as it was; a coding agent hears the same words in the context that stands for its session (acp/prompt.js `modeBlocks`), said again after its own compaction (context.js `agentCompacted`); and in the turn a fold or the earlier turns giving way took the block from, the loop hears it again on its newest message as its request held it, where a coding agent hears it among the blocks that steer it (standing-again)" },
  { id: "meta-start", moments: ["turn-start", "switch", "after-compact"], block: "meta", part: null, only: "loop", via: null, why: "the loop hears an orchestrator preset's instructions at its turn's start wherever its request last said otherwise — on entry, persona switch, exit, and again once a compaction took the block — never in its system prompt, which the provider's cache keeps as it was; a coding agent hears the same words in the context that stands for its session (acp-turn.js `role` / `roleGone`), updated on switch or exit and said again after its own compaction (context.js `agentCompacted`); and in the turn a fold or the earlier turns giving way took the block from, the loop hears it again on its newest message as its request held it, where a coding agent hears it among the blocks that steer it (standing-again)" },
  { id: "standing-again", moments: ["after-compact"], block: "standing", part: null, only: "coding", via: null, why: "a coding agent's own compaction takes what Filament said ahead of its prompts, and the blocks of it that steer the agent (its role, an orchestrator's or a Custom agent's words, the chat's Read-only mode, and the going of one its system channel still carries) come back right after it, with what comes back, in the turn that compacted (adapters/agents/context.js `steeringAgain`), the rest with its next prompt; the loop's fold never takes its turn's own message, and the blocks a fold took it hears again as mode and meta" },
  { id: "date-change", moments: ["turn-start", "switch", "action"], block: "date", part: null, only: "loop", via: null, why: "the loop's Environment section states the day its session began and never moves, so the loop is told a later day at its turn's start, or on a step's results where its start could not keep the note, once each day and again after a compaction took it; Claude Code, Codex and Antigravity tell their own models the new day themselves, and any other coding agent hears it in the context that stands for its session (agent-context.js `dateBlock`, after the environment its capture states), said once each day and again after its own compaction" },
  { id: "file-news-names", moments: ["turn-start", "switch"], block: "file-news", part: null, only: null, via: null, why: "the loop hears what changed in each file; a coding agent hears the files' names and how many lines changed, and reads them again with its own tools (Claude Code also notes a file it read that changed)" },
  { id: "owed-back", moments: ["turn-start"], block: "back", part: null, only: "coding", via: null, why: "a coding agent that compacted its own context with nothing said after — it took no step Filament could send words in at, or it compacted outside a turn — is owed what comes back with its next turn's first prompt, in place of what is open and, where the block carries its task graph, of where it stands; the loop's fold says what comes back in the request it folds in, so its turn's start owes none" },
  { id: "where-held", moments: ["turn-start"], block: "where", part: "held", only: "loop", via: null, why: "the loop's turn start is told where the summary at the head of the same request holds where it stands (`whereHeld`), and leaves the block out, saying alone what of it asks something of the turn (`nudges`); a coding agent's start composes it all the same, and its bridge leaves it out where the seed or the catch-up that goes with its prompt holds it (context.js `notHeldIn`): the same rule, kept where each one's history is read" },
  { id: "next-hook", moments: ["after-compact", "action", "note"], block: null, part: null, only: null, via: "hook", why: "an agent whose session runs Filament's hook after each call (Claude Code's PostToolUse) hears what comes at its calls with that hook's answer, which its model reads as a hook's words beside the call's result, as the loop's follow its round's results — but what only a call's end shows (a file it changed, a command that failed) with the next call's hook: Claude Code runs the hook before it says the call ended. One whose hook after a call reaches no model but whose hook before each model call does (Antigravity's PreInvocation, its folder's hooks Filament's) hears it with that one, which comes after the calls before it ended, its model reading the words after their results. What no call's hook took goes with the hook as its turn would end (Stop), which keeps the turn going with them, as the loop's next request would carry them; the person's words as it wrote its last reply go into its turn as their own while that hook runs (Antigravity's as a prompt, which it takes once the hook lets the turn end). A note's blocks (which task of its own the person's words came during) go with its next hook once those words went in, never ahead of them. Queued as a prompt, Filament's words would read as the person's (the probe's queuedPrompt.readsAsPerson): the person's own words alone go that way" },
  { id: "next-tool-answer", moments: ["after-compact", "action", "note"], block: null, part: null, only: null, via: "tool-answer", why: "an agent that takes words only once a step ended (Grok Build / Cursor from 2.0) hears what comes at its calls at the tail of Filament's next tool answer to it (tool-tail.js), under Filament's head line: a steer would cancel its step, and its model reads the prompt that carries its turn on as the person's. So does one that takes words only as a prompt of their own, which takes its turn over (Antigravity's, where its prompt went without Filament's hooks folder: an agy before 1.5.15, a session opened before it was given one, a folder that could not be written): its model would read Filament's words as the person's. And so does an ACP agent with no way into its running turn: no word goes in but there. The person's words alone go the agent's own way in — at Grok Build / Cursor's next step, as Antigravity's prompt, as an ACP agent's next message —, and a note's blocks follow them at the tail of its next tool answer once they went in. Filament's notes, reports and news that wait through a call of its own for that answer go at its next step instead, said as Filament's. Where it calls none of Filament's tools before its turn ends, an action's blocks go with the turn — an unplanned line would be stale by then, memory's was for a call long past, and a long wait is weighed again in the turn that follows — while a compaction's block is owed to its next turn's start" },
]);

/** The blocks of each moment, in the order the agent hears them. */
const ORDER = Object.freeze({
  // What of where it stands asks something of the turn goes in its place where a summary's head holds it (`whereHeld`).
  // The chat's mode first after the message, as it stands over all the turn does, then any active orchestrator persona, then the day.
  "turn-start": ["shell-exits", "mode", "meta", "date", "file-news", "back", "still-open", "sealed", "where", "nudges"],
  // A move to the loop tells its own commands that ended, as any start of its turn does (sw-loop).
  switch: ["shell-exits", "mode", "meta", "date", "file-news", "handover", "sealed"],
  // The loop's fold tells its commands that exited after the summary, as any round's boundary does (loop.js
  // `tellShells`); a coding agent's come into its turn as they end (agent/commands.js): no block of the compaction's.
  // What steers the loop first, as at its start: the chat's mode, then its persona; a coding agent's after what comes
  // back, whose words say the compaction.
  "after-compact": ["mode", "meta", "back", "standing", "sealed"],
  // What is still open, where a change waited long in the turn with nothing said of it, and the envelopes still sealed,
  // where one waited sealed so, to an agent that opens them (still-open.js `waited`): what
  // stands first, then what the call met, then what the steps up to it left the person without. The loop says the day and
  // a stretch's line at a step's end, after its results, the day first; the rest at the call, a block of their own after
  // the round's results, in its calls' order (loop.js `runOne`, `saidAfter`).
  action: ["date", "still-open", "sealed", "memory", "unplanned", "drift", "quiet"],
  tick: ["answer", "at-once", "next", "now", "started", "also-open"],
  // What the developer's words overrule is a delivery of its own (subagents.js `overruleFrames`), heard whole beside them.
  note: ["on-task"],
});

/** The fact each block is made of. @type {Readonly<Record<string, keyof Facts>>} */
const FACT = Object.freeze({
  "shell-exits": "exits",
  mode: "mode",
  meta: "meta",
  date: "date",
  "file-news": "fileNews",
  back: "back",
  "still-open": "open",
  sealed: "sealed",
  where: "where",
  nudges: "nudges",
  handover: "handover",
  unplanned: "unplanned",
  drift: "drift",
  quiet: "quiet",
  memory: "memory",
  answer: "answer",
  next: "next",
  "at-once": "atOnce",
  now: "now",
  "also-open": "alsoOpen",
  started: "started",
  "on-task": "onTask",
  standing: "standing",
});

/**
 * Whether `reader` hears block `id` at `moment` at all: a block one kind alone hears (DIVERGENCE) is that kind's, the
 * envelopes' words are for an agent with the envelope tool. A checklist's tick is composed for every reader alike.
 * @param {Moment} moment @param {Reader} reader @param {string} id @param {Facts} facts
 */
const hears = (moment, reader, id, facts) => {
  if (DIVERGENCE.some((d) => d.only && !d.part && d.only !== reader.kind && d.block === id && d.moments.includes(moment))) return false;
  if (id === "sealed" && !reader.envelopes) return false;
  // What comes back after a compaction a coding agent never heard rides its next turn's start in place of what it says
  // anew there (FabeleHelper's of 11-10: nothing twice): what is open, and where it stands where the block carries its
  // graph. The envelopes still sealed are no part of it, and are said after it.
  if (facts.back && facts.owed && (id === "still-open" || (id === "where" && facts.back.graph))) return false;
  if (id === "back" && moment === "turn-start" && !facts.owed) return false;
  // Where a summary's head holds where it stands, it is not said again — but what of it asks something of the turn is
  // (the summary said it as it stood at its compaction); said whole, the block carries it itself.
  if (id === "where" && facts.whereHeld) return false;
  if (id === "nudges" && !facts.whereHeld) return false;
  return true;
};

/**
 * How the blocks of `moment` reach `reader`. A turn's start and a move ride the message that begins the turn; a tick,
 * the tool's answer. Mid-turn — a compaction, a call's end, a note — the loop's ride its next request, and a coding
 * agent's with its next hook where its session runs Filament's (DIVERGENCE next-hook), else into its running turn where
 * it takes words while it works, a note's riding the person's words, else at the tail of Filament's next tool answer to
 * it (a steer to a `next` agent would cancel its step, and its model reads the prompt that carries the turn on as the
 * person's; one that goes as a prompt of its own would read as theirs too; one with no way in takes none: DIVERGENCE
 * next-tool-answer) — a note's following the person's words there once they went in.
 * @param {Moment} moment @param {Reader} reader @returns {Via}
 */
export const viaOf = (moment, reader) => {
  if (moment === "turn-start" || moment === "switch") return "message";
  if (moment === "tick") return "tool-answer";
  if (reader.kind === "loop") return "message";
  // Its hooks after its calls carry Filament's own words, a note's blocks among them once the person's words went in.
  if (reader.hooks) return "hook";
  // Where what goes into its turn goes as a prompt of its own, read as the person's, the person's words alone go that
  // way: Filament's ride its next tool answer, a note's blocks among them once those words went in.
  if (reader.prompts) return "tool-answer";
  // Where it takes words while it works, Filament's go in as Filament's, and a note's blocks ride the person's words.
  return reader.steer === "queued" || reader.steer === "live" ? "steer" : "tool-answer";
};

/**
 * The blocks `reader` hears at `moment`, in order, from what stands (`facts`); how they reach it (`via`); and the blocks'
 * ids (`marks`) but a tick's answer, which is the tool's own — a caller that says them on the record by id reads them
 * here (acp-turn.js, a note's). What comes back after a coding agent's compaction that its turn never heard rides its
 * next turn's start (`owed`), composed again from what stands then; the rest stood for their moment alone.
 * @param {Moment} moment @param {Reader} reader @param {Facts} facts
 * @returns {{ blocks: Block[], via: Via, marks: string[] }}
 */
export function compose(moment, reader, facts) {
  /** @type {Block[]} */
  const blocks = [];
  for (const id of ORDER[moment]) {
    const fact = facts[FACT[id]];
    if (fact == null || fact === "" || !hears(moment, reader, id, facts)) continue;
    if (id === "back") blocks.push({ id, back: backFor(reader, /** @type {BackParts} */ (fact)) });
    else if (id === "file-news") blocks.push({ id, text: reader.kind === "loop" ? /** @type {any} */ (fact).text : /** @type {any} */ (fact).names });
    else blocks.push({ id, text: String(fact) });
  }
  return { blocks, via: viaOf(moment, reader), marks: blocks.filter((b) => b.id !== "answer").map((b) => b.id) };
}

/** What comes back for `reader`: the files the folded rounds used are the loop's alone (DIVERGENCE recent-files). @param {Reader} reader @param {BackParts} parts @returns {BackParts} */
const backFor = (reader, parts) => (reader.kind === "loop" ? parts : { ...parts, files: [] });

/** The text of the blocks that have one, in order. @param {readonly Block[]} blocks @param {string} [sep] */
export const textOf = (blocks, sep = "\n\n") =>
  blocks
    .map((b) => b.text || "")
    .filter(Boolean)
    .join(sep);

/** The blocks of a tick that follow the answer as lists, each on a line of its own; the rest run on in its line. */
const TICK_LINES = new Set(["started", "also-open"]);
/** A tick's blocks as one answer: the answer's own words, at-once, next and now in a line; what follows on lines. @param {readonly Block[]} blocks */
export const tickText = (blocks) => blocks.reduce((s, b) => (!b.text ? s : !s ? b.text : `${s}${TICK_LINES.has(b.id) ? "\n" : " "}${b.text}`), "");
