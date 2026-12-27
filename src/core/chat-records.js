// @ts-check
// A main chat as a chat beside it reads it at its start (team_v2_plan §5.3, TV2-D4; HarnessV4_Flow_Plan F2): the
// record block a flow box's first message opens with — the chat's finished turns, its running turn, the question it
// waits on, its task graph — and the words that tell such a block, and a team's result an older chat holds, from the
// person's own. Teams sent beside a chat are gone (the plan's p8); their chats stay readable, so what reads their
// records, their results and their `team` tool calls stays here. Pure.

/** What the record block of a chat's first message begins with: the page folds it under what the chat read. */
export const RECORD_HEAD = "<main-chat";
/** The main chat's task graph inside the record (g3b, the owner's of 11-09): the main agent's plan, never the reader's. */
export const GRAPH_HEAD = "<task-graph>";
/** What a team's result began with as it reached the main agent: an older chat draws that turn as Filament's. */
export const RESULT_HEAD = "[Filament: a team beside this chat finished";

/** @param {unknown} s */
const clean = (s) => String(s ?? "").replace(/\r\n?/g, "\n").trim();

/**
 * The record of a main chat a flow's box starts from: what the chat is, in Filament's words — its finished turns as its
 * agent reads them now, compactions as they stand, then its running turn as far as the run log has it and a question
 * it waits on — and what the box's agent is to make of it.
 * @param {{ box: string, title: string, turns: number, text: string, form: string, cut: boolean,
 *   running: { rounds: number, tools: number, text: string } | null, waiting: { question: string, said: string } | null,
 *   graph?: string | null }} r
 *   `box`: the box's name; `text`: the finished turns rendered; `form`: the composer's form that rendered them; `cut`:
 *   its oldest part was left out to fit; `running`: the turn running now, as the run log has it; `waiting`: the question
 *   it stopped on; `graph`: the chat's task graph whole, while it has open tasks (core/task-graph.js `wholeGraphText`)
 */
export function recordBlock(r) {
  const how = r.form === "plain" ? "as its agent reads them now" : "condensed the way the chat's own compaction condenses them, so they fit";
  const head = [
    `${RECORD_HEAD} title="${clean(r.title).replace(/"/g, "'")}" turns="${r.turns}">`,
    `You work on ${clean(r.box)}, a box of the person's flow beside their main chat: the chat goes on while you work, and nothing of yours reaches it but your result, which the flow hands on. Below is that chat as Filament keeps it: its ${r.turns} finished turn${r.turns === 1 ? "" : "s"} ${how}${r.cut ? ", the oldest part left out" : ""}${r.running ? ", then the turn running now" : ""}. Background: the words after it are your task. Your result is your final reply, so write it whole. Start it with one line, "Subject: " and what you found or did in under 20 words: whoever reads it next may read that line before the rest.`,
  ];
  const running = r.running?.text
    ? [
        "",
        `<running-turn rounds="${r.running.rounds}" calls="${r.running.tools}">`,
        "The turn the main agent is working on now, as Filament's log of it stands: its message, then each round's words and calls (the earlier rounds with a line for each result, the newest whole). A call is shown by its target and a result by its first lines: read a file yourself where you need it. The turn goes on while you work.",
        "",
        r.running.text,
        "</running-turn>",
      ]
    : [];
  const waiting = r.waiting
    ? ["", "<waiting>", "The main chat's turn stopped to ask the person, and waits for the answer.", ...(r.waiting.said ? ["In the round that asked, it said:", r.waiting.said] : []), "It asks:", r.waiting.question, "</waiting>"]
    : [];
  const graph = r.graph
    ? ["", GRAPH_HEAD, 'The main chat\'s task graph as it stands now: the main agent\'s plan, where "you" is the main agent and its tasks calls are its own. Your tasks tool keeps your own graph, never this one: plan your work around it where the two meet.', "", r.graph, "</task-graph>"]
    : [];
  return [...head, "", r.text || "(no finished turn yet)", ...running, ...waiting, ...graph, "</main-chat>"].join("\n");
}

/** Whether a content block is a main chat's record. @param {any} b */
export const isRecordBlock = (b) => b?.type === "text" && String(b.text || "").startsWith(RECORD_HEAD);

/** Whether a message is a team's result (its last text block), as an older chat holds one. @param {any} message */
export function isTeamResult(message) {
  const c = message?.content;
  if (typeof c === "string") return c.startsWith(RESULT_HEAD);
  if (!Array.isArray(c)) return false;
  const last = c.filter((b) => b?.type === "text").at(-1);
  return !!last && String(last.text).startsWith(RESULT_HEAD);
}

/**
 * The `team` tool's action as an older chat's call gives it, read one way: any case, spaces aside, and `fire` as `send`
 * (its act was `fire` until version 123). Its card and its summary read a kept call through this (core/tool-vocab.js
 * `cardOf`, app/agent/tools.js `argSummary`).
 * @param {unknown} v
 */
export const besideAction = (v) => {
  const a = String(v ?? "").trim().toLowerCase();
  return a === "fire" ? "send" : a;
};
