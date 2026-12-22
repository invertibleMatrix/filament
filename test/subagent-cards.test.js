// @ts-check
// HarnessV3-Views V3, the page: who works on a session, in the words the Agents tab, the dock and the conversation share
// (lib/agent-words.js) — who a card says it is, its state, a waiting call in words, a task's send-back — and the
// sub-agent store taking each running one's progress off the events feed. Its tests stood in team-view.test.js while a
// team had a view of its own (Teams became orchestrators, the plan's p8); those of the team's own words went with it.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  memberIcon, whoOf, whoOfTask, cardState, STATE_WORDS, askWords, askKey, waitWords, timesWords, checkLine, repeatWords, sendBackTitles,
  sentBackWords, carryOnWords, listWords, stoppedWords,
} from "../src/ui/harness/lib/agent-words.js";
import { alignEvents, turnStateWords } from "../src/ui/harness/lib/labels.js";
import { endFromList, listEndsKey, mergeProgress, roundWords } from "../src/ui/harness/lib/subagents.js";
import { archivedRows, roundRows } from "../src/ui/harness/conversation/tools/render.js";
import { chipActions, statusOf } from "../src/ui/harness/conversation/tools/layout.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { readFileSync } from "node:fs";

/** A sub-agent row as the list route answers it. @param {Record<string, any>} o */
const row = (o) => ({ id: "sa_1", status: "running", startedAt: 1000, team: null, progress: null, exchanges: [{ startedAt: 1000, endedAt: null }], ...o });

describe("who a card is, and the glyphs", () => {
  // (fails before: yes — step 6: a glyph was a role's, one of four words; a member of a team of yours had none)
  test("a glyph: its place's — a copy of Reviewer wears the eye — else by what it may do", () => {
    assert.deepEqual(
      [{ may: "read", place: "reviewer" }, { may: "edit", place: "builder" }, { may: "copy", place: null }, { may: "read", place: null }].map(memberIcon),
      ["eye", "hammer", "hammer", "search"],
      "a copy changes files of its own: the hammer; one that only reads: the glass",
    );
    assert.deepEqual([memberIcon(null), memberIcon({ place: "constructor", may: "read" })], ["hammer", "search"], "a place that is no shipped worker's, an inherited name too, gives no glyph");
  });

  // (fails before: yes — step 6: a task's "who" was a role's word)
  test("who does a graph task: a shipped worker's tag under its glyph; any other tag as written; else the agent's own", () => {
    assert.deepEqual(["builder", "reviewer"].map(whoOfTask), [{ word: "Builder", icon: "hammer", worker: true }, { word: "Reviewer", icon: "eye", worker: true }]);
    assert.deepEqual(whoOfTask("scout"), { word: "scout", icon: "bot", worker: true }, "a past team's seat stands as written");
    assert.deepEqual([whoOfTask("explorer"), whoOfTask("sub-agent"), whoOfTask("you"), whoOfTask(undefined), whoOfTask("constructor")], [
      { word: "Explorer", icon: "search", worker: false }, { word: "Agent", icon: "bot", worker: false }, { word: "Agent", icon: "bot", worker: false },
      { word: "Agent", icon: "bot", worker: false }, { word: "constructor", icon: "bot", worker: true },
    ]);
  });

  // (fails before: yes — a card had no one to say it was: a team's worker read as any sub-agent)
  test("who a card says it is: an older chat's team worker by its member's card; else the card it runs as, one that only reads under the glass", () => {
    assert.deepEqual(whoOf({ team: { team: "architect", role: "tester", place: "builder", seat: "Tester" }, card: { tag: "builder", name: "Builder" }, may: "edit" }), { word: "Tester", icon: "hammer", worker: true });
    // (fails before: yes — step 6: a member that is no shipped worker read as any sub-agent, under the bot)
    assert.deepEqual(whoOf({ team: { role: "translator", place: null }, card: { tag: "translator", name: "Translator" }, may: "copy" }), { word: "Translator", icon: "hammer", worker: true });
    assert.deepEqual(whoOf({ team: { role: "proofreader", place: "reviewer" }, card: { tag: "proofreader", name: "Proofreader" }, may: "read" }), { word: "Proofreader", icon: "eye", worker: true }, "a copy of Reviewer wears the eye");
    assert.deepEqual(whoOf({ team: { role: "builder" }, may: "edit" }), { word: "Builder", icon: "hammer", worker: true }, "a row read before its card, with no place stamped: its shipped tag says who it is");
    assert.deepEqual(whoOf({ team: { role: "reader" }, may: "read" }), { word: "reader", icon: "search", worker: true }, "and a tag that is no shipped worker's stands as written");
    // (fails before: yes — step 4: any sub-agent outside a team read "Explorer" or "Sub-agent", whatever card it ran as)
    assert.deepEqual(whoOf({ card: { tag: "reviewer", name: "Reviewer" }, may: "read" }), { word: "Reviewer", icon: "search", worker: false });
    assert.deepEqual(whoOf({ may: "read" }), { word: "Explorer", icon: "search", worker: false }, "a row read before its card");
    assert.deepEqual(whoOf(null), { word: "Agent", icon: "bot", worker: false });
  });
});

describe("the cards", () => {
  // (fails before: yes — a card's state had no word: the list knew running and ended, never asking)
  test("a card's state: asking while its call waits, running, done, a failure or a cut-off failed, any other end stopped", () => {
    assert.equal(cardState(row({ progress: { asking: { tool: "bash", args: "npm test", question: "?" } } })), "asking");
    assert.equal(cardState(row({ progress: { asking: null } })), "running");
    assert.equal(cardState(row({ status: "done" })), "done");
    assert.equal(cardState(row({ status: "failed" })), "failed");
    assert.equal(cardState(row({ status: "aborted" })), "failed");
    assert.equal(cardState(row({ status: "stopped" })), "stopped");
    assert.equal(cardState(row({ status: "budget-stopped" })), "stopped");
  });

  // (fails before: yes — the G3f drive: a task's builder, ended while a reviewer read its change, said done on its
  // card, and running again for the fix, while the Plan view said in review)
  test("a graph task's worker, once it ended, wears its task's state while the task is in review or failed; its own otherwise", () => {
    const ended = row({ id: "w2", status: "done", task: "t2" });
    /** @param {string} state @param {string} [agent] */
    const t2 = (state, agent = "w2") => ({ id: "t2", agent, state });
    assert.deepEqual(
      [cardState(ended, t2("review")), cardState(ended, t2("failed")), cardState(ended, t2("done")), cardState(ended, t2("review", "w9")), cardState(row({ id: "w2", task: "t2" }), t2("review")), cardState(ended)],
      ["review", "failed", "done", "done", "running", "done"],
    );
    assert.equal(STATE_WORDS.review, "in review");
  });

  // (fails before: yes — a worker's waiting call had no words in the page)
  test("a waiting call in words: a command is run, a file written or edited, any other tool used", () => {
    assert.deepEqual(askWords({ tool: "bash", args: "npm test -- parse" }), { verb: "wants to run", what: "npm test -- parse", whole: "npm test -- parse" });
    assert.deepEqual(askWords({ tool: "powershell", args: "Get-ChildItem" }).verb, "wants to run");
    assert.deepEqual(askWords({ tool: "write", args: "src/a.js" }).verb, "wants to write");
    assert.deepEqual(askWords({ tool: "edit", args: "src/a.js" }).verb, "wants to edit");
    assert.deepEqual(askWords({ tool: "web_fetch", args: "https://x" }), { verb: "wants to use web_fetch", what: "https://x", whole: "https://x" });
    // (fails before: yes — cp-place: a project's copy asked by Filament read "wants to use send a copy")
    assert.deepEqual(askWords({ tool: "send a copy", verb: "wants to send", args: "a copy of widgets to Studio: 3 files, 2 KB" }), { verb: "wants to send", what: "a copy of widgets to Studio: 3 files, 2 KB", whole: "a copy of widgets to Studio: 3 files, 2 KB" });
    assert.deepEqual([1, 2, 3].map(timesWords), ["once", "twice", "3 times"]);
  });

  // (fails before: yes — HarnessV3-Views V6-9: a command's words were its arguments, cut at 160 characters, and a
  // worker's cd into its own worktree took most of them)
  test("a waiting command in words: as it runs on the line, whole on hover", () => {
    const command = 'cd "/w/sa_1" && node --test test/a.test.js';
    assert.deepEqual(askWords({ tool: "bash", args: command, command, runs: "node --test test/a.test.js" }), { verb: "wants to run", what: "node --test test/a.test.js", whole: command });
    assert.deepEqual(askWords({ tool: "bash", args: "npm test", command: "npm test" }), { verb: "wants to run", what: "npm test", whole: "npm test" });
  });

  // (fails before: yes — nothing told one waiting call from the next, so a card's answers could not outlive a pulse)
  test("a waiting call is the same one while its tool, arguments, question and offer hold", () => {
    const a = { tool: "bash", args: "npm test", question: "Run it?", offer: { itemId: 3 } };
    assert.equal(askKey(a), askKey({ ...a, offer: { itemId: 3 } }));
    for (const other of [{ ...a, args: "npm ci" }, { ...a, question: "" }, { ...a, offer: null }, { ...a, tool: "powershell" }, { ...a, offer: { itemId: 4 } }])
      assert.notEqual(askKey(other), askKey(a), JSON.stringify(other));
    assert.notEqual(askKey({ tool: "a", args: "b c" }), askKey({ tool: "a b", args: "c" }), "the parts never run into each other");
  });

  // (fails before: yes — the decision waited under its turn: there was no line pointing at it)
  test("the line a turn keeps where its decision waited: a permission or an answer", () => {
    assert.equal(waitWords({ kind: "permission" }), "Waiting for your permission, below");
    assert.equal(waitWords({ kind: "ask" }), "Waiting for your answer, below");
  });
});

describe("HarnessV4_Tasks U1: Filament's check on a worker's card", () => {
  const at = 1_800_000_000_000;
  // (fails before: yes — the card said nothing of Filament's check: a worker whose check ran for minutes stood still on
  // its last tool, and one Filament sent back looked like any; HarnessV3-TaskGraph-v2 TG2-D45)
  test("Filament's check on a worker's card, as the lead's watch says it: while it runs, and once it sent the worker back", () => {
    assert.equal(checkLine({ check: { command: "npm test", began: at - 40_000 } }, at), "Filament runs its check `npm test` · 40 s so far");
    assert.equal(checkLine({ check: { command: "npm test", began: at - 300_000 }, bounce: { command: "npm test", n: 1 } }, at), "Filament runs its check `npm test` · 5 min so far", "the check that runs comes first");
    assert.equal(checkLine({ bounce: { command: "npm test", n: 1 } }, at), "sent back by Filament: its check `npm test` failed (first time)");
    assert.equal(checkLine({ bounce: { command: "npm run build", n: 2 } }, at), "sent back by Filament: its check `npm run build` failed (second time)");
    assert.equal(checkLine({ round: 2, check: null, bounce: null }, at), null);
    assert.equal(checkLine(null, at), null);
  });
});

describe("HarnessV4_Tasks U1: a task's failures and its send-back", () => {
  // (fails before: yes — a task that failed the same way again looked like any failure: the count the graph keeps
  // reached the lead alone)
  test("a failure that repeats is called out; a first one is not", () => {
    assert.equal(repeatWords({ id: "t6", state: "failed", failures: { cause: "provider-error # overloaded", times: 3 } }), "t6 failed the same way 3 times in a row");
    assert.equal(repeatWords({ id: "t6", state: "failed", failures: { cause: "x", times: 1 } }), "");
    assert.equal(repeatWords({ id: "t6", state: "waiting", failures: { cause: "x", times: 3 } }), "", "sent back, it is no failure now");
    assert.equal(repeatWords({ id: "t6", state: "failed", failures: null }), "");
    assert.equal(repeatWords(null), "");
  });

  // (fails before: yes — there were no such words: only the planner sent a task back)
  test("the send-back's words: what each button does, what the door answered, and the message that starts the planner's turn", () => {
    assert.deepEqual(sendBackTitles("t6"), {
      back: "Its agent goes on with t6 where it stopped, in its own conversation — what it did is there, and it reads what failed. The agent is told; with no turn running, a message to it starts one.",
      fresh: "A new agent takes t6 from the folder as it stands, with the earlier try in its brief. The agent is told; with no turn running, a message to it starts one.",
    });
    assert.equal(sentBackWords("t6", { fresh: false, waits: null, resumes: "w2" }), "W2 goes on with t6");
    assert.equal(sentBackWords("t6", { fresh: true, waits: null, resumes: null }), "A new agent takes t6");
    assert.equal(sentBackWords("t6", { fresh: false, waits: null, resumes: null }), "Its last agent can't go on with t6, so a new one takes it");
    assert.equal(sentBackWords("t6", { fresh: false, waits: "turn", resumes: "w2" }), "W2 goes on with t6 — with the session's next turn");
    assert.equal(sentBackWords("t6", { fresh: true, waits: "held", resumes: null }), "A new agent takes t6 — once the agent's next tasks call lets the graph go: it is held");
    assert.equal(sentBackWords("t6", { fresh: false, waits: "slot", resumes: "w2" }), "W2 goes on with t6 — once its needs are done and a slot is free");
    assert.equal(carryOnWords("t6", { resumes: "w2" }), "I sent t6 back to w2 — carry on.");
    assert.equal(carryOnWords("t6", { resumes: null }), "I sent t6 back to a new agent — carry on.");
    // (fails before: yes — B4: a task the developer stopped had no start of their own, so no words for one)
    assert.equal(carryOnWords("t6", { resumes: "w2", again: true }), "I started t6 again with w2 — carry on.");
    assert.equal(carryOnWords("t6", { resumes: null, again: true }), "I started t6 again with a new agent — carry on.");
    assert.deepEqual(sendBackTitles("t6", true), {
      back: "Its agent goes on with t6 where it was stopped, in its own conversation — what it did is there. The agent is told; with no turn running, a message to it starts one.",
      fresh: "A new agent takes t6 from the folder as it stands, with the stopped try in its brief. The agent is told; with no turn running, a message to it starts one.",
    });
  });

  // (fails before: yes — the page had no send-back of its own)
  test("the page's wiring (source contract): the door, the graph it answers, and the turn that starts the work where none runs", () => {
    const app = readFileSync("src/ui/harness/app.js", "utf8");
    assert.match(app, /\/graph\/tasks\/\$\{encodeURIComponent\(id\)\}\/start`, \{ method: "POST", body: fresh \? \{ fresh: true \} : \{\} \}\)/);
    assert.match(app, /if \(out\.graph\) takeGraph\(chat, out\.graph\);/, "the click's own change draws, feed or no feed");
    assert.match(app, /const carries = out\.waits === "turn" && chatOf\(state\.currentId\) === chat && !composer\.live\(\)\.streaming && !asksYou\(newestOnRecord\(chat\.turns\)\);/, "only where no turn runs and nothing waits for an answer; a held graph is left to the developer");
    // Through `sendOrQueue` since the review of c2ee8d232: where a message waits on the chat's row, it waits in the queue.
    assert.match(app, /if \(carries\) void sendOrQueue\(carryOnWords\(id, \{ resumes: out\.resumes \|\| null, again: out\.again === true \}\), \{ ours: true \}\);/);
    assert.match(app, /if \(!chainId \|\| sendingBack\.has\(key\)\) return;/, "a second click waits for the first's answer");
    assert.match(app, /sendBack: \(id, fresh\) => \{ sendTaskBack\(id, fresh\); \},/);
    assert.match(readFileSync("src/ui/harness/views/host.js", "utf8"), /sendBack: o\.parts\.sendBack,/, "the Plan view's detail sends back through the same hand");
  });
});

describe("HarnessV4_Tasks U1: a sub-agent's card keeps its true state once its turn stopped hearing of it", () => {
  const at = 1_800_000_000_000;
  /** The session's row of a sub-agent with these exchanges. @param {Record<string, any>[]} xs */
  const rowOf = (xs) => /** @type {any} */ ({ id: "sa_1", status: xs.at(-1)?.status, exchanges: xs.map((x, i) => ({ startedAt: at + i * 1000, endedAt: x.status === "running" ? null : at + i * 1000 + 42_000, ...x })) });
  /** An agent call's row: Filament's own agent's stands with the line of what it drew under it (HarnessV4_Visuals_Plan VS-D50). @param {any} el */
  const rowIn = (el) => (el.classList.contains("sub-drew") ? el.children[0] : el);
  /** A turn's events: an agent call launched in the background, its sub-agent started — and no word of its end. */
  const LEFT = [
    { type: "tool-start", round: 1, id: "a1", name: "agent", args: "Map the parser" },
    { type: "subagent-start", round: 1, parent: "a1", agentId: "sa_1", description: "Map the parser", agent: "scout", card: { tag: "scout", name: "Scout" }, model: "glm-5.3", background: true, exchange: 0 },
    { type: "tool-end", round: 1, id: "a1", ok: true },
  ];

  // (fails before: yes — the bug report's L10: a sub-agent's events ride the turn that launched it only while that turn
  // runs, so a turn that paused, or ended before its background sub-agent, left the card "running" for good)
  test("the end the list knows, for the exchange the call launched; the events' own word stands where they told it", () => {
    const running = { state: "running", exchange: 0 };
    assert.deepEqual(endFromList(running, rowOf([{ status: "done", report: "Found 3 callers.", rounds: 4, tokensIn: 900, tokensOut: 100, ms: 41_500 }])), { state: "done", status: "done", ms: 41_500, rounds: 4, tokens: 1000, report: "Found 3 callers.", error: undefined, failure: null, asking: null });
    assert.deepEqual(endFromList(running, rowOf([{ status: "failed", error: "round 2's model call failed: 500" }])), { state: "failed", status: "failed", ms: 42_000, rounds: undefined, tokens: 0, report: undefined, error: "round 2's model call failed: 500", failure: null, asking: null });
    const parts = { head: "round 2's model call to glm-5.3 failed: Overloaded (HTTP 529).", more: "1 finished round is kept." };
    assert.deepEqual(endFromList(running, rowOf([{ status: "failed", error: `${parts.head} ${parts.more}`, failure: parts }]))?.failure, parts, "its failure's two parts, for the card");
    assert.equal(endFromList(running, rowOf([{ status: "stopped" }]))?.state, "stopped");
    assert.equal(endFromList(running, rowOf([{ status: "budget-stopped" }]))?.state, "failed", "as the run's own end reads it");
    assert.equal(endFromList(running, rowOf([{ status: "aborted" }]))?.status, "aborted");
    // (fails before: yes — the owner's report of 10-18: its card stood running for good)
    assert.deepEqual(endFromList(running, rowOf([{ status: "aborted", endedAt: null, error: "Filament restarted before it finished" }])),
      { state: "failed", status: "aborted", ms: 0, rounds: undefined, tokens: 0, report: undefined, error: "Filament restarted before it finished", failure: null, asking: null }, "a restart cut it before it ended: no end time, and ended all the same");
    assert.equal(endFromList(running, rowOf([{ status: "running" }])), null, "it still runs");
    assert.equal(endFromList({ state: "running", exchange: 1 }, rowOf([{ status: "done" }, { status: "running" }])), null, "a follow-up's card is its own exchange's");
    assert.equal(endFromList({ state: "running", exchange: 0 }, rowOf([{ status: "done" }, { status: "running" }]))?.state, "done", "and the launch's card its own");
    assert.equal(endFromList({ state: "done", exchange: 0 }, rowOf([{ status: "failed" }])), null, "the events told its end");
    assert.equal(endFromList(running, null), null, "the list knows no such sub-agent");
    assert.equal(endFromList({ state: "running" }, rowOf([{ status: "done" }])), null, "a call that names no exchange: a coding agent's own sub-agent, an older run");
    assert.equal(endFromList(null, rowOf([{ status: "done" }])), null);
  });

  // (fails before: yes — the run's start event named no exchange, so a card could not find its own in the list)
  test("the start event's exchange reaches the card's record; the key of a turn's list-told ends moves only when one does", () => {
    const al = alignEvents(LEFT);
    assert.deepEqual([al.byRound.get(1)?.tools.get("a1").sub.exchange, al.byRound.get(1)?.tools.get("a1").sub.state], [0, "running"]);
    assert.equal(alignEvents(LEFT.map(({ exchange, ...e }) => e)).byRound.get(1)?.tools.get("a1").sub.exchange, undefined);
    assert.equal(listEndsKey(al, () => rowOf([{ status: "running" }])), "");
    assert.equal(listEndsKey(al, () => null), "");
    assert.equal(listEndsKey(al, (id) => (id === "sa_1" ? rowOf([{ status: "done" }]) : null)), "sa_1:0:done");
    assert.equal(listEndsKey(null, () => null), "");
    assert.match(readFileSync("src/app/agent/subagents.js", "utf8"), /toParent\(sa, \{ type: "subagent-start", agentId: sa\.id,[^\n]*exchange: sa\.exchanges\.length - 1 \}\);/, "the server names the exchange it starts");
  });

  test("the row drawn: running while the list says so, then its end — and the page draws the turn's cards again", () => {
    const doc = stubDocument();
    try {
      /** @type {any} */
      let row = rowOf([{ status: "running" }]);
      chipActions.subagentRow = (id) => (id === "sa_1" ? row : null);
      const draw = () => rowIn(roundRows(alignEvents(LEFT).byRound.get(1))[0]);
      /** @param {any} el */
      const seen = (el) => [el.classList.contains("running"), el.querySelector(".tool-secondary")?.textContent ?? null, el.querySelector(".tool-status")?.textContent ?? null];
      assert.deepEqual(seen(draw()), [true, "Starting · in the background", null]);
      row = rowOf([{ status: "done", report: "Found 3 callers.", tokensIn: 900, tokensOut: 100, ms: 41_500 }]);
      assert.deepEqual(seen(draw()), [false, "1,000 tokens · 41.5s", null]);
      row = rowOf([{ status: "failed", error: "round 2's model call failed: 500" }]);
      assert.deepEqual(seen(draw()), [false, "42.0s", "Failed"]);
      chipActions.subagentRow = null;
      assert.deepEqual(seen(draw())[0], true, "a card drawn outside the harness reads its run's events alone");
    } finally {
      chipActions.subagentRow = null;
      doc.restore();
    }
    const app = readFileSync("src/ui/harness/app.js", "utf8");
    assert.match(app, /chipActions\.subagentRow = \(id\) => \(holdsShown\(subagentStore\) \? subagentStore\.row\(id\) : null\);/);
    assert.match(app, /transcript\.paintOrders\(\);\n\s*transcript\.paintAgentEnds\(\);/, "each change of the session's list");
    const timeline = readFileSync("src/ui/harness/conversation/timeline.js", "utf8");
    assert.match(timeline, /const key = listEndsKey\(turn\.aligned, \(id\) => byId\.get\(id\) \|\| null, known, cb\.agentLogged \|\| null, cb\.agentCard \|\| null\);\n\s*if \(key === \(v\.agentEnds \|\| ""\)\) continue;\n\s*v\.agentEnds = key;\n\s*this\.placeCards\(turn\);/, "only a turn whose cards would change is drawn again");
  });

  test("an answer the list carries as a head is read whole for a saved agent's card alone: a sub-agent's row shows none", () => {
    const row = rowOf([{ status: "done", report: "Found the callers…", reportHead: true }]);
    /** @type {any[]} */
    const asked = [];
    const form = (/** @type {string} */ id, /** @type {number} */ exchange) => (asked.push([id, exchange]), { status: "done", report: "Found the callers. All of them." });
    const sub = { state: "running", exchange: 0, agentId: "sa_1" };
    const plain = endFromList(sub, row, true, null, /** @type {any} */ (form));
    assert.deepEqual([plain?.state, plain?.report, asked], ["done", "Found the callers…", []]);
    assert.equal(endFromList({ ...sub, asked: true }, row, true, null, /** @type {any} */ (form))?.report, "Found the callers. All of them.");
    assert.deepEqual(asked, [["sa_1", 0]]);
    const app = readFileSync("src/ui/harness/app.js", "utf8");
    assert.match(app, /chipActions\.subagentCard = \(id, exchange\) => subagentStore\.card\(id, exchange\);/);
    assert.match(app, /agentCard: \(id, exchange\) => subagentStore\.card\(id, exchange\),/);
    assert.match(readFileSync("src/ui/harness/conversation/tools/render.js", "utf8"), /chipActions\.subagentLogged, chipActions\.subagentCard\);/);
  });

  // (fails before: yes — the S5 gap: Filament keeps a session's newest sub-agents and none across a restart, so a card
  // whose sub-agent it holds no longer had no row to take its end from, and read "running" for good)
  test("a sub-agent Filament holds no longer: once its run has ended and the session's list is known, its card says its end is unknown — never while the run goes on, never before the list answered", () => {
    const END = { type: "run-end", status: "done" };
    const subOf = (/** @type {any[]} */ evs) => alignEvents(evs).byRound.get(1)?.tools.get("a1").sub;
    const left = subOf([...LEFT, END]);
    assert.deepEqual([left.state, left.left, subOf(LEFT).left], ["running", true, undefined], "the run's end leaves it running: its events ride that run no longer");
    assert.equal(subOf([...LEFT, { type: "run-end", status: "paused" }]).left, true, "a paused run's too");
    assert.deepEqual(endFromList(left, null, true), { state: "stopped", status: "forgotten", asking: null, gone: true }, "what the events had told of it stands");
    assert.equal(endFromList(left, null), null, "the list not answered yet: no row says nothing");
    assert.equal(endFromList(subOf(LEFT), null, true), null, "its run still goes: the list may not have heard of it yet");
    assert.equal(endFromList(left, rowOf([{ status: "running" }]), true), null, "the list holds it, and it runs");
    assert.equal(endFromList(left, rowOf([{ status: "done" }]), true)?.state, "done", "its end, where the list has one");
    const al = alignEvents([...LEFT.slice(0, 2), { type: "subagent-tool-start", round: 1, parent: "a1", id: "y1", name: "grep", args: "parse", card: { kind: "search", title: "Search", subject: "parse" } }, LEFT[2], END]);
    assert.deepEqual([listEndsKey(al, () => null), listEndsKey(al, () => null, true)], ["", "sa_1:0:forgotten"], "the turn's cards are drawn again once the list is known");
    assert.equal(al.byRound.get(1)?.tools.get("a1").sub.tools.get("y1").state, "unfollowed", "the call it was making when its turn ended: it worked on, and this run heard no more");
    const doc = stubDocument();
    try {
      chipActions.subagentRow = () => null;
      chipActions.openSubagent = () => {};
      const draw = () => rowIn(roundRows(al.byRound.get(1))[0]);
      /** @param {any} el */
      const seen = (el) => [el.classList.contains("running"), [...el.querySelectorAll(".tool-status")].map((s) => s.textContent)];
      assert.deepEqual(seen(draw()), [true, []], "before the list answers, as its run left it");
      chipActions.subagentsKnown = () => true;
      const gone = draw();
      assert.deepEqual(seen(gone), [false, ["End unknown"]]);
      assert.equal(gone.querySelector(".tool-status")?.getAttribute("title"), "This turn never heard how it ended. Filament holds this agent no longer (a session keeps its newest threads and those whose work waits for your Apply, and a task graph's other agents only while Filament runs), and no log of its own run was found to say");
      assert.equal(gone.querySelector(".tool-status")?.classList.contains("soft"), true, "no failure of anything");
    } finally {
      chipActions.subagentRow = null;
      chipActions.openSubagent = null;
      chipActions.subagentsKnown = null;
      doc.restore();
    }
    const app = readFileSync("src/ui/harness/app.js", "utf8");
    assert.match(app, /chipActions\.subagentsKnown = \(\) => holdsShown\(subagentStore\) && subagentStore\.known\(\);/);
    assert.match(app, /agentRows: \(\) => subagentStore\.rows\(\),\n\s*agentRowsKnown: \(\) => subagentStore\.known\(\),/);
    const store = readFileSync("src/ui/harness/lib/subagents.js", "utf8");
    assert.match(store, /rows = Array\.isArray\(r\?\.subagents\) \? r\.subagents : \[\];\n\s*own = Array\.isArray\(r\?\.own\) \? r\.own : \[\];\n\s*known = true;/, "known once the list was answered");
    assert.match(store, /chainId = next;\n\s*rows = \[\];\n\s*own = \[\];\n\s*known = false;/, "and not of another session");
    assert.match(store, /known: \(\) => known,/);
    assert.match(readFileSync("src/ui/harness/conversation/timeline.js", "utf8"), /const known = !!cb\.agentRowsKnown\?\.\(\);/);
  });

  // (fails before: yes — V4-D82: a sub-agent the registry holds no longer read "End unknown" though its own run's
  // log says how it ended; the turn's log named no run of it, and nothing asked that log)
  test("a sub-agent Filament holds no longer takes its end from its own run's log: the run its turn named, asked only once the list is known to hold no row of it; drawn as a held one's", () => {
    const END = { type: "run-end", status: "aborted" };
    const RUN = { type: "subagent-run", round: 1, parent: "a1", agentId: "sa_1", exchange: 0, run: "req-sub-1" };
    const subOf = (/** @type {any[]} */ evs) => /** @type {any} */ (alignEvents(evs).byRound.get(1)).tools.get("a1").sub;
    assert.deepEqual([subOf([...LEFT, RUN]).run, subOf(LEFT).run], ["req-sub-1", undefined], "the card keeps the run its turn's log named");
    const left = subOf([...LEFT, RUN, END]);
    const CUT = { status: "aborted", startedAt: at, endedAt: at + 8000, ms: 8000, rounds: 2, toolCalls: 1, tokensIn: 700, tokensOut: 50, report: "Reading the parser.", error: "Filament stopped before it finished (found open at the next start)", failure: null };
    /** @type {any[]} */
    const asked = [];
    const says = (/** @type {any} */ said) => (/** @type {any} */ s) => { asked.push(s.run); return said; };
    assert.deepEqual(endFromList(left, null, true, says({ end: CUT })), { state: "failed", status: "aborted", ms: 8000, rounds: 2, tokens: 750, report: "Reading the parser.", error: CUT.error, failure: null, asking: null, gone: true });
    assert.equal(endFromList(left, null, true, says({ end: { ...CUT, status: "done", error: null } }))?.state, "done");
    assert.equal(endFromList(left, null, true, says(undefined)), null, "while its log is read, the card stays as its run left it");
    assert.deepEqual(endFromList(left, null, true, says({ end: null })), { state: "stopped", status: "forgotten", asking: null, gone: true }, "a log that is gone, or shows no end");
    assert.deepEqual(endFromList(left, null, true, says({ end: null, unread: "HTTP 500" })), { state: "stopped", status: "forgotten", asking: null, gone: true, unread: "HTTP 500" });
    assert.deepEqual(endFromList(left, null, true, says(null)), { state: "stopped", status: "forgotten", asking: null, gone: true }, "its turn named no run of it");
    assert.equal(asked.length, 6);
    asked.length = 0;
    endFromList(left, null, false, says({ end: CUT }));
    endFromList(left, rowOf([{ status: "running" }]), true, says({ end: CUT }));
    endFromList(subOf([...LEFT, RUN]), null, true, says({ end: CUT }));
    assert.deepEqual(asked, [], "never asked before the list answered, while the list holds it, or while its turn's run goes on");
    assert.equal(endFromList(left, rowOf([{ status: "done" }]), true, says({ end: CUT }))?.gone, undefined, "the list's own end is not a gone one");
    const al = alignEvents([...LEFT, RUN, END]);
    assert.deepEqual([listEndsKey(al, () => null, true, () => undefined), listEndsKey(al, () => null, true, () => ({ end: CUT }))], ["", "sa_1:0:aborted"], "the turn's cards are drawn again when the log has answered");
    const doc = stubDocument();
    try {
      chipActions.subagentRow = () => null;
      chipActions.subagentsKnown = () => true;
      chipActions.openSubagent = () => {};
      /** @type {any} */
      let said;
      chipActions.subagentLogged = () => said;
      const draw = () => rowIn(roundRows(al.byRound.get(1))[0]);
      /** @param {any} el */
      const seen = (el) => [el.classList.contains("running"), el.querySelector(".tool-status")?.textContent ?? null];
      assert.deepEqual(seen(draw())[0], true, "being read");
      said = { end: CUT };
      const cut = draw();
      assert.deepEqual(seen(cut), [false, "Cut off"], "the word a held one's cut end takes");
      assert.equal(cut.querySelector(".tool-status")?.getAttribute("title"), CUT.error, "the cause, from its run's own end");
      assert.equal(cut.querySelector(".tool-secondary")?.textContent, "750 tokens · 8.0s");
      said = { end: { ...CUT, status: "done", error: null, report: "Found 3 callers." } };
      assert.deepEqual(seen(draw()), [false, null], "one that had finished: no status word, as a held one's");
      said = { end: null, unread: "HTTP 500" };
      const unread = /** @type {any} */ (roundRows(alignEvents([...LEFT, RUN, { type: "run-end", status: "done" }]).byRound.get(1))[0]);
      assert.equal(unread.querySelector(".tool-status")?.textContent, "End unknown");
      assert.match(String(unread.querySelector(".tool-status")?.getAttribute("title")), /no log of its own run was found to say: reading it failed \(HTTP 500\)$/, "a log that could not be read names why");
    } finally {
      chipActions.subagentRow = null;
      chipActions.subagentsKnown = null;
      chipActions.openSubagent = null;
      chipActions.subagentLogged = null;
      doc.restore();
    }
    const app = readFileSync("src/ui/harness/app.js", "utf8");
    assert.match(app, /chipActions\.subagentLogged = \(sub\) => subagentStore\.logged\(sub\);/);
    assert.match(app, /agentRowsKnown: \(\) => subagentStore\.known\(\),\n\s*agentLogged: \(sub\) => subagentStore\.logged\(sub\),/);
    // The store asks each run once, tells its listeners when the answer is in, and drops another session's answer.
    const store = readFileSync("src/ui/harness/lib/subagents.js", "utf8");
    const logged = store.slice(store.indexOf("    logged(sub) {"), store.indexOf("    refresh: load,"));
    assert.match(logged, /if \(!run \|\| !id \|\| !chainId\) return null;\n\s*const have = loggedEnds\.get\(run\);\n\s*if \(have\) return have;\n\s*if \(reading\.has\(run\)\) return undefined;\n\s*reading\.add\(run\);/);
    assert.match(logged, /\(e\) => \/\*\* @type \{LoggedEnd\} \*\/ \(e\?\.status === 404 \? \{ end: null \} : \{ end: null, unread: String\(e\?\.message \|\| e\) \}\),/, "a log that is gone is no failure; one that could not be read says why");
    assert.match(logged, /reading\.delete\(run\);\n\s*if \(chain !== chainId\) return;\n\s*loggedEnds\.set\(run, said\);\n\s*emit\(\);/);
    assert.match(store, /known = false;\n\s*loggedEnds\.clear\(\);/, "another session starts with none");
    assert.match(store, /end: \(id, run\) => api\(`\$\{base\}\/\$\{encodeURIComponent\(id\)\}\/end\?run=\$\{encodeURIComponent\(run\)\}`\),/);
  });

  // (fails before: yes — a call its run's log shows no end of read "running", with its spinner, on a turn a restart
  // had cut off: the next start writes that run's end, and the page settled nothing at it)
  test("a cut turn's cards: a call its run never ended reads cut off and stands alone, a coding agent's sub-agent with it; a paused run's open call still asks", () => {
    const CUT = [
      { type: "tool-start", round: 1, id: "c1", name: "Read", args: "src/a.js", card: { kind: "read", title: "Read", subject: "src/a.js" } },
      { type: "tool-end", round: 1, id: "c1", ok: true },
      { type: "tool-start", round: 1, id: "c2", name: "Bash", args: "npm run build", card: { kind: "shell", title: "Run", subject: "npm run build" } },
      { type: "tool-start", round: 1, id: "c3", name: "Task", args: "Map it", card: { kind: "subagent", title: "Task", subject: "Map it" } },
      { type: "subagent-start", round: 1, parent: "c3", description: "Map it" },
      { type: "subagent-tool-start", round: 1, parent: "c3", id: "x1", name: "Grep", args: "lexer", card: { kind: "search", title: "Search", subject: "lexer" } },
    ];
    const ENDED = [...CUT, { type: "run-end", status: "aborted", summary: { error: "Filament stopped before it finished (found open at the next start)" } }];
    /** @param {any[]} evs */
    const states = (evs) => { const ts = /** @type {any} */ (alignEvents(evs).byRound.get(1)).tools; return [ts.get("c1").state, ts.get("c2").state, ts.get("c3").state, ts.get("c3").sub.state, ts.get("c3").sub.status ?? null, ts.get("c3").sub.tools.get("x1").state]; };
    assert.deepEqual(states(CUT), ["done", "running", "running", "running", null, "running"], "while its run goes");
    assert.deepEqual(states(ENDED), ["done", "cut", "cut", "stopped", "cut", "cut"], "a coding agent's sub-agent has no life past its run");
    assert.deepEqual(states([...CUT, { type: "run-end", status: "paused" }]), ["done", "running", "running", "running", null, "running"], "a paused run's calls run on: the reply that continues it ends them");
    // Filament's own sub-agent, waited for when the run was cut: the call is cut, and its end is the list's to say.
    const own = /** @type {any} */ (alignEvents([LEFT[0], LEFT[1], { type: "subagent-tool-start", round: 1, parent: "a1", id: "y1", name: "grep", args: "parse" }, { type: "run-end", status: "aborted" }]).byRound.get(1)).tools.get("a1");
    assert.deepEqual([own.state, own.sub.state, own.sub.left, own.sub.tools.get("y1").state], ["cut", "running", true, "cut"]);
    assert.deepEqual([statusOf({ state: "cut" }), statusOf({ state: "unfollowed" })].map((s) => [s?.word, s?.soft]), [["Cut off", true], ["Not followed", true]], "neither is a failure");
    const doc = stubDocument();
    try {
      /** @param {any} el */
      const seen = (el) => {
        // The line it shows: a running group's, once its call is named, is that call's own (harness.css `.tool-line`).
        const line = el.classList.contains("is-naming") && !el.open ? el.querySelector(".tool-line.is-call") : el;
        return [el.classList.contains("running"), line.querySelector(".tool-kind")?.textContent ?? null, line.querySelector(".tool-status")?.textContent ?? null];
      };
      /** @param {any[]} evs */
      const rows = (evs) => roundRows(alignEvents(evs).byRound.get(1));
      // (changed with the owner's of 12-08: a running call joins the group it will stand in, the group reading as it,
      // with how many more calls it holds, its start's time unknown here, so it is named at once — test/live-rows-steady.test.js)
      assert.deepEqual(rows(CUT).map(seen), [[true, "Run", "+1"], [true, "Agent", null]]);
      const cut = rows(ENDED);
      assert.deepEqual(cut.map(seen), [[false, "Read", null], [false, "Run", "Cut off"], [false, "Agent", "Cut off"]], "nothing runs in a turn that ended, and the call it broke at is not folded into a group");
      assert.equal(cut[1].querySelector(".tool-status")?.getAttribute("title"), "Filament stopped while this call ran: its run ended without it, and its result was never recorded");
      assert.equal(cut[2].querySelector(".tool-status")?.getAttribute("title"), "Filament stopped while this agent worked: its turn's run ended without it, and no report was recorded");
      // The same two finished calls group; with the second cut, each stands alone.
      const two = (/** @type {boolean} */ ended) => [
        { type: "tool-start", round: 1, id: "r1", name: "read_file", card: { kind: "read", title: "Read", subject: "a.js" } }, { type: "tool-end", round: 1, id: "r1", ok: true },
        { type: "tool-start", round: 1, id: "r2", name: "read_file", card: { kind: "read", title: "Read", subject: "b.js" } }, ...(ended ? [{ type: "tool-end", round: 1, id: "r2", ok: true }] : []),
        { type: "run-end", status: "aborted" },
      ];
      assert.deepEqual([rows(two(true)).length, rows(two(false)).length], [1, 2]);
      // Filament's own sub-agent the cut run waited for: cut with it, once the list is known to hold it no longer.
      chipActions.subagentRow = () => null;
      chipActions.subagentsKnown = () => true;
      const waited = rows([LEFT[0], LEFT[1], { type: "run-end", status: "aborted" }])[0];
      assert.deepEqual(seen(waited), [false, "Scout", "Cut off"], "its launching call was cut: so was it — no 'End unknown'");
      // (fails before: yes — step 4: the row's kind was "Agent" or "Explore agent", never the card)
      assert.ok(!waited.querySelector(".tool-meta")?.textContent.includes("scout"), "the card's name is the row's kind, said once");
      // A coding agent's own helper has no card.
      const theirs = rows([{ type: "tool-start", round: 1, id: "c9", name: "Task", args: "Look", card: { kind: "subagent", title: "Task", subject: "Look" } }, { type: "subagent-start", round: 1, parent: "c9", description: "Look", agent: "explore", model: "composer-2.5" }])[0];
      assert.equal(theirs.querySelector(".tool-kind")?.textContent, "Agent");
    } finally {
      chipActions.subagentRow = null;
      chipActions.subagentsKnown = null;
      doc.restore();
    }
  });
});

describe("a sub-agent's row is a button that opens its thread on the right", () => {
  const LAUNCH = [
    { type: "tool-start", round: 1, id: "a1", name: "agent", args: "Map the parser", card: { kind: "subagent", title: "Agent", subject: "Map the parser" } },
    { type: "subagent-start", round: 1, parent: "a1", agentId: "sa_1", description: "Map the parser", agent: "scout", card: { tag: "scout", name: "Scout" }, prompt: "Read lex.js whole.", exchange: 0 },
    { type: "subagent-tool-start", round: 1, parent: "a1", id: "y1", name: "grep", args: "parse", card: { kind: "search", title: "Search", subject: "parse" } },
    { type: "subagent-tool-end", round: 1, parent: "a1", id: "y1", name: "grep", ok: true, preview: "12 matches" },
    { type: "subagent-end", round: 1, parent: "a1", agentId: "sa_1", ok: true, status: "done", ms: 9000, report: "It reads ahead." },
    { type: "tool-end", round: 1, id: "a1", ok: true, preview: "It reads ahead." },
  ];

  // (fails before: yes — the row was a fold that drew the agent's prompt, calls and report a second time)
  test("a press, Enter or Space opens it; its prompt, calls and report are drawn nowhere in the chat", () => {
    const doc = stubDocument();
    /** @type {string[]} */
    const opened = [];
    chipActions.openSubagent = (id) => void opened.push(id);
    try {
      const row = /** @type {any} */ (roundRows(alignEvents(LAUNCH).byRound.get(1), { runId: "req_1" })[0]);
      const press = row.querySelector("summary");
      assert.deepEqual([row.querySelector("details"), press.getAttribute("role"), press.getAttribute("tabindex"), !!press.querySelector(".tool-opens")], [null, "button", "0", true]);
      assert.match(row.textContent, /^ScoutMap the parser1 tool use · 9\.0s/);
      assert.doesNotMatch(row.textContent, /Read lex\.js|reads ahead|12 matches/);
      let kept = 0;
      const key = (/** @type {string} */ k, /** @type {any} */ target = press) => press.dispatch("keydown", { key: k, target, currentTarget: press, preventDefault: () => void kept++ });
      press.dispatch("click");
      key("Enter");
      key(" ");
      key("a");
      key("Enter", {});
      assert.deepEqual([opened, kept], [["sa_1", "sa_1", "sa_1"], 2], "a key on a button inside the row is that button's");
    } finally {
      chipActions.openSubagent = null;
      doc.restore();
    }
  });

  test("a call whose turn's log is gone is no button: it names no agent", () => {
    const doc = stubDocument();
    chipActions.openSubagent = () => {};
    try {
      const row = /** @type {any} */ (archivedRows([{ id: "a1", name: "agent", input: { description: "Map the parser" }, card: { kind: "subagent", title: "Agent", subject: "Map the parser" }, result: "It reads ahead." }])[0]);
      assert.deepEqual([row.querySelector("summary").getAttribute("role"), row.querySelector(".tool-opens")], [null, null]);
    } finally {
      chipActions.openSubagent = null;
      doc.restore();
    }
  });

  // The page's own opener, run from its source with stand-ins for what it reaches.
  test("on the page: beside the chat while Filament holds it; one cleaned up says so and opens nothing", async () => {
    const app = readFileSync("src/ui/harness/app.js", "utf8");
    const at = app.indexOf("chipActions.openSubagent = async (id) => {");
    const src = app.slice(at, app.indexOf("\n};\n", at) + 4);
    assert.ok(at > 0, "found the opener");
    /** @type {any[]} */
    const did = [];
    let chain = "c1";
    /** @type {(id: string) => any} */
    let answer = () => ({});
    const actions = /** @type {any} */ ({});
    new Function("chipActions", "subagentStore", "subagentRoutes", "guestOf", "openBeside", "toast", "errText", src)(
      actions,
      { chainId: () => chain, row: (/** @type {string} */ id) => (id === "held" ? {} : null) },
      () => ({ card: async (/** @type {string} */ id) => (did.push(["asked", id]), answer(id)) }),
      (/** @type {string} */ id) => id.includes("~"),
      (/** @type {string} */ id) => did.push(["opened", id]),
      (/** @type {string} */ words, /** @type {string} */ kind) => did.push(["said", words, kind]),
      (/** @type {any} */ e) => e.message,
    );
    const press = async (/** @type {string} */ id) => (await actions.openSubagent(id), did.splice(0));
    assert.deepEqual([await press("held"), await press("req_1~a1")], [[["opened", "held"]], [["opened", "req_1~a1"]]], "nothing asked");
    assert.deepEqual(await press("new"), [["asked", "new"], ["opened", "new"]], "launched a moment ago, the list not read since");
    answer = () => { throw Object.assign(new Error("no such sub-agent in this session"), { status: 404 }); };
    assert.deepEqual(await press("old"), [["asked", "old"], ["said", "This agent has been cleaned up: Filament keeps only a chat's newest agents", ""]]);
    answer = () => { throw new Error("Failed to fetch"); };
    assert.deepEqual(await press("old"), [["asked", "old"], ["said", "Failed to fetch", "err"]]);
    answer = () => { chain = "c2"; return {}; };
    assert.deepEqual(await press("new"), [["asked", "new"]], "another chat opened meanwhile");
  });
});

describe("HarnessV4_Tasks U1: the sub-agent view streams a round's thinking and words", () => {
  // (fails before: yes — the view followed the run's log alone, which keeps a round's thinking and words only at the
  // round's end: a long model call showed the one word Thinking until it was over)
  test("a round's own words are the run's blocks from its start on; the view follows the run with its words", () => {
    const blocks = [
      { type: "thinking", text: "first round's thought" },
      { type: "text", text: "first round's words" },
      { type: "thinking", text: "weighing the lexer" },
      { type: "text", text: "I'll read " },
    ];
    assert.deepEqual(roundWords(blocks, 2), { thinking: "weighing the lexer", text: "I'll read " }, "the second round's, not the first's");
    assert.deepEqual(roundWords(blocks, 0), { thinking: "first round's thought\n\nweighing the lexer", text: "first round's wordsI'll read " });
    assert.deepEqual(roundWords(blocks, 4), { thinking: "", text: "" }, "a round that has streamed nothing yet");
    assert.deepEqual(roundWords([], 0), { thinking: "", text: "" });
    const viewer = readFileSync("src/ui/harness/subagent-viewer.js", "utf8");
    assert.match(viewer, /const run = runOf\(next\);/, "its run, or one on another machine's run here");
    assert.match(viewer, /follow = o\.follow \? o\.follow\(hears\) : followRun\(run, \{ words: true, \.\.\.hears \}\);/, "the run's words are asked for");
    assert.match(viewer, /words = applyWords\(\/\*\* @type \{any\} \*\/ \(words\), w\);/, "and kept as they come");
    assert.match(viewer, /roundView\(r\)\.from = Number\.isInteger\(e\.blocksBefore\) \? e\.blocksBefore : null;/, "each round knows where its own begin");
    assert.match(viewer, /if \(own\.thinking && !v\.thought\) \{/, "its thinking streams until the log brings it whole");
    assert.match(viewer, /if \(said && !v\.said\) \{/, "and its words");
  });
});

describe("the store takes the feed's progress", () => {
  // (fails before: yes — a running sub-agent's progress reached the page only for a graph task's line)
  test("a running row takes its progress as it comes; another session's, an unlisted row's or an ended one's changes nothing", () => {
    const rows = /** @type {any[]} */ ([row({ id: "sa_1" }), row({ id: "sa_2", status: "done" })]);
    const progress = { round: 3, tool: { name: "read", args: "a.js" }, context: null, compactions: [], words: "Reading.", spent: 0.01, asking: null };
    assert.equal(mergeProgress(rows, "c1", { type: "subagent-progress", chainId: "c1", id: "sa_1", progress }), true);
    assert.deepEqual(rows[0].progress, progress);
    assert.equal(mergeProgress(rows, "c1", { type: "subagent-progress", chainId: "c2", id: "sa_1", progress: {} }), false);
    assert.equal(mergeProgress(rows, "c1", { type: "subagent-progress", chainId: "c1", id: "sa_9", progress: {} }), false);
    assert.equal(mergeProgress(rows, "c1", { type: "subagent-progress", chainId: "c1", id: "sa_2", progress: {} }), false);
    assert.equal(mergeProgress(rows, "c1", { type: "subagent", chainId: "c1", id: "sa_1" }), false);
    assert.equal(mergeProgress(rows, "", { type: "subagent-progress", chainId: "", id: "sa_1", progress: {} }), false);
    assert.deepEqual(rows[0].progress, progress);
  });
});

describe("the words of a stop, a list and a wait", () => {
  // (fails before: yes — every stop read "stopped by the developer", the agent's own with its agent tool included,
  // ag-stop; a past team's lead stopped its own)
  test("whose stop it was; names in a list", () => {
    assert.deepEqual(["developer", "lead", "agent", true].map(stoppedWords), ["stopped by the developer", "stopped by its lead", "stopped by your agent", "stopped by the developer"]);
    assert.deepEqual([listWords(["a"]), listWords(["a", "b"]), listWords(["a", "b", "c"])], ["a", "a and b", "a, b and c"]);
  });

  test("a turn waits for its agents, in those words", () => {
    const wait = { to: "waiting", why: "waiting for sub-agents to report" };
    assert.deepEqual([turnStateWords(wait), turnStateWords({ to: "waiting", why: "the developer's paused launch" })], ["waiting for its agents", "waiting for your agent"]);
  });
});
