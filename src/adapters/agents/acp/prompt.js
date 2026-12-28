// @ts-check
// The prompt text one turn sends, for the ACP agents and Cursor's SDK alike: the newest user message with the recall
// memory gave it after its words, preceded — when the session needs it — by the turns it missed (another model
// handled them), the earlier conversation it is seeded with (a harness chat's: the harness's composition of it,
// compacted or not, HarnessV3-ACP AC5-1 and AC-R1; an outside client's: the archive, or the client's own history), the
// client's system prompt, what changed in Filament's context for the session (HarnessV3-ACP AC4-1). An agent's own command goes as typed, and what the session is owed waits for
// the next prompt (the bug report's L20); the session has what a prompt carries once it goes out (`told`, L21).
import { estimateTokens } from "../../../core/tokens.js";
import { isUserTurn } from "../../../core/wire/flatten.js";
import { ahead, askedAgain, isAgentCommand, notHeldIn, padsFor, withPromptBlocks } from "../context.js";
import { COMPACTED_WORDS, EARLIER_WORDS } from "../compactions.js";
import { MODE_BLOCK, READ_ONLY_LIFTED_WORDS, READ_ONLY_POLICY_WORDS, READ_ONLY_TEXT, READ_ONLY_WORDS } from "../../../core/mode-words.js";

// The chat's mode in words, one text for the coding agents and Filament's own loop (core/mode-words.js, n1).
export { MODE_BLOCK, READ_ONLY_LIFTED_WORDS, READ_ONLY_POLICY_WORDS, READ_ONLY_WORDS };

/**
 * The chat's Read-only mode as a block of Filament's context for the session, beside the rest that stands: in the
 * agent's system channel where the session opens in it, else ahead of the prompt once, again right after its agent
 * compacted (`steers`, context.js `steeringAgain`), and its end said once the mode is lifted (context.js). None in any
 * other mode.
 * @param {string | null | undefined} mode  the session's switch, or the policy
 * @returns {import("../context.js").ContextBlock[]}
 */
export const modeBlocks = (mode) => (mode === "read-only" ? [{ id: MODE_BLOCK, text: READ_ONLY_TEXT, gone: READ_ONLY_LIFTED_WORDS, steers: true }] : []);

/** The block of Filament's context that names what its door to the session's MCP servers reaches (s6 g-door). */
export const DOOR_BLOCK = "mcp";
/** What the session is told once it no longer has the door. */
export const DOOR_GONE = "Filament's mcp tool no longer reaches MCP servers of this chat: it has none at Filament's door now.";

/**
 * What Filament's door reaches of the session's MCP servers (http/mcp.js `doorWords`, core/mcp-door.js `doorContext`) —
 * Filament's own its budget left there among them (s6 g-agy) —, as a block of the context that stands for the session:
 * in the agent's system channel where the session opens with it, else ahead of the prompt once, and again after its
 * agent compacted. None where the door reaches nothing its list does not hold.
 * @param {string | null | undefined} words
 * @returns {import("../context.js").ContextBlock[]}
 */
export const doorBlocks = (words) => (words ? [{ id: DOOR_BLOCK, text: `<filament-context kind="mcp">\n${words}\n</filament-context>`, gone: DOOR_GONE }] : []);

/**
 * For a session Filament gives no context (an outside client's): what a prompt says of its mode ahead of the person's
 * words, and what the session has heard once it goes out (`modeSaid`): Read-only once its session runs in it, and its
 * end once it no longer does — again after its agent
 * compacted, whose summary may have dropped it (context.js `agentCompacted`). Null where it has heard as much.
 * @param {{ modeSaid?: string | null }} conv @param {string | null | undefined} mode  the session's switch, or the policy
 * @returns {{ words: string, said: string | null } | null}
 */
export function modeAhead(conv, mode) {
  const told = conv.modeSaid ?? null;
  if (mode === "read-only") return told === "read-only" ? null : { words: READ_ONLY_POLICY_WORDS, said: "read-only" };
  return told === "read-only" ? { words: READ_ONLY_LIFTED_WORDS, said: null } : null;
}

// The messages of the client's history `keep` takes by the person's turn each is in, counted up to it. A turn is the
// person's: tool results answering the agent's own calls are none (`isUserTurn`).
function byTurn(history, keep) {
  let turn = 0;
  return history.filter((m) => {
    if (isUserTurn(m)) turn++;
    return keep(turn);
  });
}

// The part of the client's history a session missed: everything from the first user turn it did not see, but the
// turns it heard as typed (`heard`: its own commands, sent while it was owed the turns before them, L20) and what
// answered them, and of a turn it did a part of, that part (`conv`, `ownIn`). Empty when it saw them all.
/** @param {readonly any[]} history @param {number} seenUserTurns @param {readonly number[]} [heard] @param {Place | null} [conv] */
export function missedTurns(history, seenUserTurns, heard = [], conv = null) {
  const own = conv ? new Set(ownIn(conv, history).flatMap((x, i) => (x.own ? [history[i]] : []))) : null;
  return byTurn(history, (turn) => turn > seenUserTurns && !heard.includes(turn)).filter((m) => !own?.has(m));
}

// What a fresh session's seed carries of the client's history: all of it but the turns the session heard as typed —
// its own commands, sent while its seed waited (L20) — and what answered them.
export function unheard(history, heard = []) {
  return byTurn(history, (turn) => !heard.includes(turn));
}

/**
 * The person's words the agent took into its running turn (HarnessV3-ACP AC3-1), the turn whose prompt was the
 * history's `at`-th user turn, in the order it took them. The archive keeps them inside that turn, so from then on the
 * chat's history holds them as user turns the session saw: the next prompt counts them so (`seenWithin`).
 * @param {{ seenUserTurns?: number | null, within?: { after: number, texts: string[] } }} conv @param {number} at
 * @param {string} text @param {boolean} [pictures]  pictures came with the words (HarnessV4_Tasks C22)
 */
export function tookWithin(conv, at, text, pictures = false) {
  const words = String(text || "").trim();
  // Pictures with no words are a turn of the history's too, its text empty.
  if (!words && !pictures) return;
  if (conv.within?.after !== at) conv.within = { after: at, texts: [] };
  conv.within.texts.push(words);
}

// How many of the history's user turns right after the `after`-th are the person's words the agent took into that
// turn (`texts`, in order): the archive keeps them last in a message of the turn — after the results it answers, or as
// one of its own — so each such turn ends with them. The count stops at the first that does not, someone else's turn.
// A history without them has none: an outside client's never held them, and a fold puts them in the turn's answer.
function turnsWithin(history, after, texts) {
  let turn = 0;
  let next = 0;
  let n = 0;
  for (const m of history) {
    if (!isUserTurn(m)) continue;
    turn++;
    if (turn <= after) continue;
    const text = String(m.text || "");
    let j = next;
    while (j < texts.length && !text.endsWith(texts[j])) j++;
    if (j === texts.length) break;
    next = j + 1;
    n++;
    if (next === texts.length) break;
  }
  return n;
}

/**
 * Filament's copy of the chat starts from a summary its sessions went on under — a coding agent's own, or the one
 * Filament wrote for the copy alone (`seenOf`, ../compactions.js) — and this session last counted the person's turns
 * on another start: the harness's count takes the place of its own, once for that start. What the session kept by the earlier form's places goes with it — the words taken within its last turn
 * (`within`, which the harness's count holds as they stand now) and the turns it heard as typed (`heard`: a session
 * that owed turns compacts into no summary of the chat's, `owes`, so only another agent's summary reaches one here,
 * and that summary stands for them). A session that has counted none yet is seeded, and counts on this start.
 * @param {{ seenUserTurns?: number | null, countedOn?: number, within?: any, heard?: number[] }} conv
 * @param {{ head: number, seen: number } | null} said
 * @returns {boolean} whether the harness's count was taken
 */
export function recounted(conv, said) {
  if (!said || conv.countedOn === said.head) return false;
  conv.countedOn = said.head;
  if (conv.seenUserTurns == null) return false;
  conv.seenUserTurns = said.seen;
  delete conv.within;
  delete conv.heard;
  return true;
}

/**
 * What a session keeps of its place in the chat, by the chat's own turns: the newest it was told everything to
 * (`through`), those it was prompted for or began itself past it (`heardTurns`), and, of the newest of these, how much of
 * its work stood as it was told it (`heardTo`), where the message had been tried before.
 * @typedef {{ upstreamId?: string, through?: number | null, heardTurns?: number[], heardTo?: number }} Place
 */

/**
 * Each message of a history by the turn of the chat it is from, whose it is and how much of the turn's work stands up to
 * it (flatten.js `TURN`): one that says none is of the one before it — the turn so far, ahead of its next prompt.
 * @param {readonly any[]} history
 */
function marksOf(history) {
  let at = 0, by = /** @type {string | null} */ (null), to = /** @type {number | null} */ (null);
  return history.map((m) => {
    if (m.turn != null) [at, by, to] = [m.turn, m.turnBy ?? null, m.turnTo ?? null];
    return { at, by, to };
  });
}

/**
 * The turn each message is from, and whether it is the session's own: of a turn it was prompted for, what no other did,
 * and what stood of it as it was told it. A turn that failed here and was answered on another model is the others' where
 * the session left nothing in it — it is owed whole, its message with it —, and the others' part of it alone where the
 * session did a part: handed back, that part would be its own work a second time.
 * @param {Place} conv @param {readonly any[]} history @returns {{ at: number, own: boolean }[]}
 */
function ownIn(conv, history) {
  const marks = marksOf(history), turns = conv.heardTurns || [], newest = turns.at(-1);
  const mine = (/** @type {string | null} */ by) => by == null || by === conv.upstreamId;
  const did = new Set(marks.flatMap(({ at, by }) => (turns.includes(at) && mine(by) ? [at] : [])));
  if (newest != null && conv.heardTo != null) did.add(newest);
  return marks.map(({ at, by, to }) => ({ at, own: did.has(at) && (mine(by) || (to != null && to <= ((at === newest && conv.heardTo) || 0))) }));
}

/** How much of a turn's work a history that holds an earlier try of it stands at; null where it holds none. @param {readonly any[]} history @param {number | null | undefined} turn */
export function toldTo(history, turn) {
  return marksOf(history).reduce((most, m) => (turn != null && m.at === turn && m.to != null ? Math.max(most ?? 0, m.to) : most), /** @type {number | null} */ (null));
}

/**
 * Where the session stands in this history, read by the turns of the chat its messages are from: the user turns up to
 * the newest one it was told everything to are seen, and so are those that are its own (`ownIn`) where it is owed none
 * before them — heard, past turns it is owed: its own command, its own cycle. One history of a chat holds
 * more user turns than the next — what Filament put into a turn's work and what the person said while it ran are there
 * where the turn goes whole, and gone where it is folded —, so a count made on one is read of no other: a session came
 * back to was handed its own last turns as another assistant's. An earlier try of the message (`earlierTriesOf`) counts
 * as any other. False where the history says no turns (an outside client's), or the session kept none yet: the count it
 * kept stands.
 * @param {Place & { seenUserTurns?: number | null, within?: any, heard?: number[] }} conv @param {readonly any[]} history
 */
export function placed(conv, history) {
  if (conv.through == null || conv.seenUserTurns == null || history.find(isUserTurn)?.turn == null) return false;
  const through = conv.through, own = ownIn(conv, history);
  let seen = 0;
  /** @type {number[]} */
  const heard = [];
  // Each of the person's turns with what answers it: seen where all of it is.
  const starts = history.flatMap((m, i) => (isUserTurn(m) ? [i] : []));
  for (const [i, from] of starts.entries()) {
    const its = own.slice(from, starts[i + 1]);
    if (its[0].at <= through || (seen === i && its.every((x) => x.own))) seen = i + 1;
    else if (its.every((x) => x.own)) heard.push(i + 1);
  }
  conv.seenUserTurns = seen;
  if (heard.length) conv.heard = heard;
  else delete conv.heard;
  delete conv.within;
  return true;
}

/**
 * The session's place in this history before a prompt of it: by the turns its messages are from (`placed`), else by the
 * count it kept, which a new start of the copy under the session moves to the harness's (`recounted`). `moved`: whether
 * the copy took such a start since the session's last prompt; `byTurns`: whether its turns said the place.
 * @param {Parameters<typeof placed>[0] & Parameters<typeof recounted>[0]} conv @param {readonly any[]} history
 * @param {{ head: number, seen: number } | null} said
 */
export function placeIn(conv, history, said) {
  const moved = !!said && conv.countedOn !== said.head && conv.seenUserTurns != null;
  const byTurns = placed(conv, history);
  if (!byTurns) recounted(conv, said);
  else if (said) conv.countedOn = said.head;
  return { byTurns, moved };
}

/**
 * The user turns the agent's last turn holds in this history — the person's words it took while it ran — counted as
 * seen (`seenUserTurns`), once: else the next prompt hands the agent its own turn back as one another assistant
 * handled, from the first of them on. Where that turn stands past turns the session never saw — its agent's own cycle
 * after turns the chat had with another model, its own command while it was owed turns (L20) — they are heard as that
 * turn was (`heard`), and the turns before it stay owed. Returns how many.
 * @param {{ seenUserTurns?: number | null, within?: { after: number, texts: string[] }, heard?: number[] }} conv @param {any[]} history
 */
export function seenWithin(conv, history) {
  const w = conv.within;
  delete conv.within;
  if (!w || conv.seenUserTurns == null) return 0;
  const n = turnsWithin(history, w.after, w.texts);
  if (w.after > conv.seenUserTurns) conv.heard = [...(conv.heard || []), ...Array.from({ length: n }, (_, i) => w.after + 1 + i)];
  else conv.seenUserTurns += n;
  return n;
}

/**
 * A later prompt of the request's own turn, in the session that ran its earlier ones (app/agent-followon.js
 * `ownTurnsOf`): the `own` user turns its history holds of that turn so far, right before its words — what the session
 * took into the turn, the words Filament woke it with before — are the session's, whatever the count of the words it
 * took read of them (`seenWithin`): none is ever handed back as missed. Where the session was owed turns from before
 * the turn (its first prompt its agent's own command, the bug report's L20), those stay owed, and the turn's own are
 * heard (`heard`). Returns how many of them the count had not read as the session's.
 * @param {{ seenUserTurns?: number | null, heard?: number[] }} conv @param {number} userTurns @param {number} own
 */
export function ownTurnsSeen(conv, userTurns, own) {
  if (!(own > 0) || conv.seenUserTurns == null || conv.seenUserTurns >= userTurns - 1) return 0;
  const before = userTurns - 1 - own;
  if (conv.seenUserTurns >= before) {
    const unread = userTurns - 1 - conv.seenUserTurns;
    conv.seenUserTurns = userTurns - 1;
    return unread;
  }
  const heard = new Set(conv.heard || []);
  const turns = Array.from({ length: own }, (_, i) => before + 1 + i).filter((n) => !heard.has(n));
  conv.heard = [...heard, ...turns];
  return turns.length;
}

/**
 * The history as a session that did not hold it reads it: each message's words as every reader but the agent's session
 * they were said to reads them (flatten.js `shared`) — a message with none left after them goes out.
 * @param {readonly { role: string, text: string, shared?: string }[]} history
 */
export function transcript(history) {
  return history
    .filter((m) => m.role !== "system" && m.shared !== "")
    .map((m) => `### ${m.role === "assistant" ? "Assistant" : "User"}\n${m.shared ?? m.text}`)
    .join("\n\n");
}

/**
 * The prompt text, the number of user turns the client has sent (`told` records them on the session as the prompt
 * goes out), whether the words are the agent's own command. `context`: Filament's update said ahead of the prompt, and the recall after
 * the person's words. An agent's own command (`/compact`) goes as typed: what the session is owed — the update, the
 * recall, the turns it missed, its seed — waits for the next prompt, which leaves the command's exchange
 * out (the bug report's L20).
 * `who` heads the notes: the bridge's name. `composed`: a harness chat's fresh session is seeded from the request's own
 * history, the harness's composition of the chat, and this is the compaction it stands on — 0 before any (AC5-1,
 * AC-R1); null for an outside client's, seeded from the archive or the client's own history.
 * `commands`: the agent's commands the words are read against — the session's own, or the ones that stand in for them
 * while a session opened just now hasn't said its own (the bridge's `#commandsFor`).
 * `tried`: how many of the history's user turns are an earlier try of this message, which the chat keeps as one turn
 * with it (`earlierTriesOf`, HarnessV4_Tasks B8): the count leaves them out.
 * `seen`: what the harness says of the copy's start and the session's place in it (`recounted`).
 * `skipped` in the answer: turns of the chat were left untold for good — another engine's, with `acp.catchUp` off, or
 * those before a new session that went on without them —, so the session holds less than the chat from here on (`told`).
 * `to` in the answer: how much of an earlier try of this message its history holds (`toldTo`), for `told`.
 * `whole`: a harness chat's history as its seed and its catch-up read it — the same messages as `history`, each call
 * with its whole input and each result whole (flatten.js `whole`, HarnessV4_Tasks A7), read only where one of them
 * needs it: what the harness composed whole reaches the agent whole. Null for an outside client's.
 * `ownTurns`: a later prompt of the request's own turn — how many of the history's user turns right before its words
 * are that turn's so far, the session's own (`ownTurnsSeen`).
 * `files`: the text of the files the message carries. `again` in the answer: the session holds the message, and them
 * with it, from a try that failed (`askedAgain`), so the prompt points at it; `asked`: what the session holds should this
 * prompt fail too.
 * @param {{ acp: any, flat: any[], history: any[], last: { text?: string, turn?: number }, conv: any, reused: boolean,
 *   resumed: boolean, seeded: boolean, archSeed: any, notes: string[], who?: string, composed?: number | null,
 *   context?: { update: { text: string } | null, prompt: import("../context.js").ContextBlock[], padOver?: boolean } | null,
 *   commands?: readonly (string | { name?: string })[] | null, tried?: number, seen?: { head: number, seen: number } | null,
 *   whole?: (() => any[]) | null, ownTurns?: number, files?: string }} o
 */
export function composePrompt({ acp, flat, history, last, conv, reused, resumed, seeded, archSeed, notes, who = "acp", composed = null, context = null, commands = conv.commands, tried = 0, seen = null, whole = null, ownTurns = 0, files = "" }) {
  /** @type {any[] | null} */
  let read = null;
  const wholeHistory = () => (whole ? (read ??= whole()) : null);
  const sysText =
    acp.forwardSystemPrompt === true
      ? history
          .filter((m) => m.role === "system")
          .map((m) => m.text)
          .join("\n\n")
      : "";
  const words = last.text || "Continue.";
  const at = toldTo(history, last.turn), stood = at == null ? {} : { to: at };
  const command = isAgentCommand(words, commands);
  // Turns the client had with another model or agent while this session sat idle (A -> B -> back to A): the
  // session only ever saw its own turns, so hand it the part it missed before the new message.
  const userTurns = flat.filter(isUserTurn).length - tried;
  // The copy took a new start under this session since it last counted: the harness's count is the one.
  const { byTurns, moved } = placeIn(conv, history, seen);
  if (moved) notes.push(`${who}: Filament's copy of the chat starts from a compaction made since this session's last prompt, while the session went on: its place in the copy is the harness's count`);
  // What the person said while the agent's last turn ran is in that turn, and the session heard it there.
  const within = seenWithin(conv, history);
  if (within) notes.push(`${who}: ${within} message(s) sent while the agent's last turn ran are in that turn: the session heard them there, so they are not handed back`);
  // A later prompt of the request's own turn hands back nothing of that turn.
  const unread = ownTurnsSeen(conv, userTurns, ownTurns);
  if (unread) notes.push(`${who}: ${unread} message(s) of this turn's own before Filament's words were not counted as the session's: they are its own, so they are not handed back`);
  // `acp.catchUp` (default on) decides whether the agent is told about the turns it missed while this chat was
  // talking to a different model. `conv.seenUserTurns` advances either way (`told`), so switching the knob off and
  // back on later does not dump the whole backlog at once — off means "deliberately not told", not "not yet counted".
  const behind = reused && !resumed && !seeded && conv.seenUserTurns != null && userTurns - 1 + (byTurns ? tried : 0) > conv.seenUserTurns;
  const missed = acp.catchUp !== false && behind ? missedTurns(wholeHistory() || history, conv.seenUserTurns, conv.heard, byTurns ? conv : null) : [];
  // A new session that goes on without the chat before it — its seed off (`acp.seedHistory`), or that chat too long for
  // the agent to take in (the bridge's `bare`) — is left those turns untold for good, as one whose catch-up is off.
  const unseeded = !!conv.fresh && !seeded && unheard(history, conv.heard).some((m) => m.role !== "system");
  const skipped = (behind && acp.catchUp === false) || unseeded;
  // Of a turn it did a part of, the others' part alone may be missed, without the person's message.
  const caughtUp = missed.length && Math.max(1, missed.filter(isUserTurn).length);
  // The agent's own command goes as typed, and what the session is owed waits for the next prompt (the bug report's
  // L20): wrapped in it, the command would reach the agent as words.
  if (command) {
    const name = words.trim().split(/\s/)[0];
    if (seeded) notes.push(`${who}: ${name} is the agent's own command, sent as typed: the session's seed waits for the next message`);
    else if (caughtUp)
      notes.push(`${who}: ${name} is the agent's own command, sent as typed: the ${caughtUp} turn(s) handled elsewhere since this session's last turn wait for the next message`);
    return { promptText: words, userTurns, ...stood, command, steered: false, skipped, carried: false, again: false, asked: null, held: /** @type {string[]} */ ([]), said: /** @type {import("../context.js").ContextBlock[]} */ ([]) };
  }
  // The seed leaves out what the session heard as typed (L20).
  const owed = unheard(history, conv.heard);
  const all = seeded && composed != null ? wholeHistory() : null;
  const seed = !seeded ? "" : composed != null ? transcript(all ? unheard(all, conv.heard) : owed) : archSeed ? archSeed.text : transcript(owed);
  const caught = missed.length ? transcript(missed) : "";
  // What the seed or the catch-up says already goes with the prompt once: there (`notHeldIn`).
  const told = [seed, caught].filter(Boolean).join("\n\n");
  const kept = notHeldIn(context?.prompt || [], told);
  // And the scratch pad once, whichever of its seed, its catch-up or an earlier prompt told it (`padsFor`).
  const pads = padsFor(kept.blocks, conv.given, told, context?.padOver);
  // Nor what a try of it that failed left in the session (`askedAgain`).
  const tries = askedAgain(conv.given, words + files, pads.said);
  const said = tries.blocks;
  if (tries.words || tries.gone.length) notes.push(`${who}: the session holds ${[tries.words ? "this message" : "", ...tries.gone].filter(Boolean).join(", ")} from a try that failed: not said again`);
  for (const id of [...kept.held, ...pads.came]) notes.push(`${who}: what the ${id} block says came with the session's ${seed ? "seed" : "catch-up"} — not said again with its prompt`);
  let promptText = withPromptBlocks(tries.words ?? words, said);
  if (missed.length) {
    promptText = `Meanwhile, this conversation continued with another assistant (you did not see these turns; continue from them, do not repeat them):\n\n${caught}\n\n---\nLatest user message:\n\n${promptText}`;
    notes.push(
      `${who}: ${caughtUp} turn(s) handled elsewhere since this session's last turn were included so the agent catches up`,
    );
  }
  if (seeded && composed != null) {
    const prior = owed.filter((m) => m.role !== "system");
    promptText = `${sysText ? "Instructions from the client application:\n" + sysText + "\n\n" : ""}${composed ? COMPACTED_WORDS : EARLIER_WORDS}:\n\n${seed}\n\n---\nLatest user message:\n\n${promptText}`;
    const what = `the harness's composition, ${prior.length} message${prior.length === 1 ? "" : "s"}, ~${estimateTokens(seed)} tokens`;
    notes.push(composed ? `${who}: seeded from the chat as its compaction ${composed} left it: ${what}` : `${who}: seeded from the whole chat: ${what}`);
  } else if (seeded) {
    // P7: prefer the archive over the client's history, and SAY which one was used — "the agent knows the
    // conversation" means something different depending on the source, and the request record is the only place a
    // user can check. `archSeed` was computed at session creation, where it also decides whether there is anything
    // to seed at all, so it is not looked up twice.
    const arch = archSeed;
    promptText = `${sysText ? "Instructions from the client application:\n" + sysText + "\n\n" : ""}${EARLIER_WORDS}:\n\n${seed}\n\n---\nLatest user message:\n\n${promptText}`;
    // All three cases say which source was used. "Seeded from the client's history" is not one fact but two — the
    // knob is off, or there was nothing archived — and they have different remedies, so they get different words.
    if (arch) {
      notes.push(
        `${who}: seeded from Filament's archive (${arch.view} view) — ${arch.turns} turn(s), ~${arch.tokens} tokens${arch.dropped ? `, ${arch.dropped} older turn(s) dropped to fit the ${arch.budget}-token budget` : ""}${arch.excludedInFlight ? ", this turn excluded" : ""}; the client's own history was not used`,
      );
      // The archive can hold FEWER turns than the client just resent — the early part of a chat that ran with memory
      // off, or before this folder was un-excluded. Preferring the archive then silently shortens what the agent is
      // told it already knows, so say so rather than let the record imply the archive was complete.
      const bodyTurns = history.filter(isUserTurn).length;
      if (bodyTurns > arch.turns)
        notes.push(
          `${who}: the archive holds ${arch.turns} turn(s) but the client resent ${bodyTurns} — the earlier ones were never archived (memory was off, or this folder was excluded), so the seed is shorter than the client's own history`,
        );
    } else if (acp.seedFromArchive === false)
      notes.push(`${who}: seeded from the client's history (acp.seedFromArchive is off)`);
    else
      notes.push(
        `${who}: seeded from the client's history — this chat has no archived turns to seed from (memory off, or it has only ever talked to agents)`,
      );
  } else if (sysText && conv.seenUserTurns == null)
    promptText = `Instructions from the client application:\n${sysText}\n\n---\n${promptText}`;
  if (context?.update) promptText = ahead(context.update.text, promptText);
  return { promptText, userTurns, ...stood, command, skipped, carried: !!seed || !!caughtUp, held: [...kept.held, ...pads.gone, ...tries.gone], said, again: !!tries.words, asked: tries.asked };
}

/**
 * A turn of the chat the session heard whatever it is owed before it (`heardTurns`): its own command, its own cycle.
 * One whose number nobody knows leaves the session's place to its count, until the next prompt says it (`told`).
 * @param {Place} conv @param {number | null | undefined} turn
 */
export function heardAt(conv, turn) {
  if (turn != null && conv.heardTurns?.includes(turn)) return;
  delete conv.heardTo;
  if (turn == null) {
    delete conv.through;
    delete conv.heardTurns;
  } else conv.heardTurns = [...(conv.heardTurns || []), turn];
}

/**
 * The session was told everything ahead of its prompt for `turn` of the chat, and of that turn, where the message was
 * tried before, what stood of it (`to`, `toldTo`): another may yet go on with it.
 * @param {Place} conv @param {number} turn @param {number | null} to
 */
export function toldBefore(conv, turn, to) {
  conv.through = turn - 1;
  conv.heardTurns = [turn];
  if (to != null) conv.heardTo = to;
  else delete conv.heardTo;
}

/**
 * What the session has of the chat once a prompt goes out (the bridge says so as it sends one; a turn stopped before
 * then told it nothing, the bug report's L21): the person's turns up to this one, its seed with them. The agent's own
 * command tells it none of what it is owed (L20) — its seed, or the turns it missed: the command's own turn is heard,
 * which the seed or the catch-up that comes later leaves out with what answered it. A session no prompt of the
 * person's has reached is owed what came before it, as far as the bridge knows: an outside client's seed comes from
 * the archive, whatever the request holds. `skipped`: turns of the chat were left untold, for good (`composePrompt`):
 * the session holds less than the chat (`partial`; `owes`, ../compactions.js). `turn`: the chat's turn the prompt is
 * of, where it is known (flatten.js `TURN`): the session was told everything before it (`toldBefore`, `to`), and heard
 * its message (`placed`).
 * @param {Place & { seenUserTurns?: number | null, heard?: number[], fresh?: boolean, partial?: boolean }} conv
 * @param {{ userTurns: number, command: boolean, skipped?: boolean, turn?: number | null, to?: number | null }} prompt
 */
export function told(conv, { userTurns, command, skipped = false, turn = null, to = null }) {
  if (skipped) conv.partial = true;
  if (command && (conv.seenUserTurns == null || userTurns - 1 > conv.seenUserTurns)) {
    conv.heard = [...(conv.heard || []), userTurns];
    heardAt(conv, turn);
    return;
  }
  conv.seenUserTurns = userTurns;
  delete conv.heard;
  if (turn != null) toldBefore(conv, turn, to);
  else heardAt(conv, null);
  delete conv.fresh;
}

/**
 * A steer's send (HarnessV3-ACP AC3-1) that counts what the agent takes: words that went into its running turn — the
 * turn whose prompt was the history's `at`-th user turn — are the session's (`tookWithin`), as the archive keeps them
 * (`words`: the person's own, where the agent hears them wrapped, a sub-agent's), and the next prompt counts the user
 * turns the history holds of them as seen (`seenWithin`): two taken at one step are one turn there, and a turn folded
 * into its answer holds none. Words handed back go as the next message, told then. `by`: whose they are, which a turn
 * cancelled at its next step says (next-step.js).
 * @template {boolean | "after"} T  how the agent took them: `"after"`, after its turn's answer (HarnessV3-FailurePoints
 *   §7.2)
 * @param {{ seenUserTurns?: number | null, within?: { after: number, texts: string[] } }} conv @param {number} at
 * @param {(text: string, images: SteerImage[], by: "person" | "filament" | undefined, words: string, frames: string[], framesSent?: () => void) => Promise<T>} send
 * @returns {(text: string, words?: string, images?: SteerImage[], by?: "person" | "filament", frames?: string[], framesSent?: () => void) => Promise<T>}
 */
export const countTaken = (conv, at, send) => async (text, words = text, images = [], by = undefined, frames = [], framesSent) => {
  const took = await send(text, images, by, words, frames, framesSent);
  if (took) tookWithin(conv, at, words, images.length > 0);
  return took;
};

/** @typedef {import("../../../core/media.js").SteerImage} SteerImage  a picture the person's words carry */

/**
 * The person's words and the pictures they carry as one prompt's blocks, as ACP takes them (HarnessV4_Tasks C22):
 * the words first, then each picture.
 * @param {string} text @param {SteerImage[]} [images]
 */
export const steerPrompt = (text, images = []) => [...(text ? [{ type: "text", text }] : []), ...images.map((p) => ({ type: "image", data: p.data, mimeType: p.mediaType }))];
