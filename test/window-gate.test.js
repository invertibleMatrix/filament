// @ts-check
// What Filament adds to an agent's window, acted out over a chat's whole day (the owner's of 12-27: "i had spent past two
// weeks fixing filament's biggest issue and that was about context bloats, post compaction window shooting up", "you need
// to work out all the failure cases as well that might end up causing any bloats without breaking any cache"): turns
// refused, a long message its provider refuses until its wall lifts, compactions in a turn, under a turn that then fails, mid-turn and by the person's word, a stopped turn, a
// restart, plain turns after, and a change of model between turns and inside one ("i could confidently change the model at
// runtime"). On each agent, whatever the day brings: nothing stands twice in a window, memory and a failed thread among
// what is said; its scratch pad is said whole once a window; what Filament says in a window stays under a fixed weight; a
// plain turn whose work has not moved carries the person's words alone; and what the provider caches — the standing words,
// the tools, the requests before — is left as it was.
// What it covers, by name, so that a change of any of them runs it (scripts/covering-tests.mjs):
// src/adapters/agents/acp/bridge.js, src/adapters/agents/acp/prompt.js, src/adapters/agents/acp/updates.js,
// src/adapters/agents/codex/bridge.js, src/adapters/agents/cursor-sdk.js, src/adapters/agents/compactions.js,
// src/adapters/agents/turn-bridge.js, src/app/acp-turn.js, src/app/agent-context.js, src/app/agent/turn.js,
// src/app/agent/loop.js, src/app/agent/still-open.js, src/app/agent/checkpoint.js, src/app/agent/graph-runner.js,
// src/app/agent/envelopes.js, src/app/agent/instructions.js, src/app/sessions/service.js, src/app/sessions/agent-line.js,
// src/app/sessions/compaction.js, src/app/sessions/compactor.js, src/app/sessions/compose.js, src/app/sessions/reattach.js,
// src/core/task-graph.js, src/core/kept-rules.js, src/services/memory/brain.js.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { PROMPT_HEAD } from "../src/adapters/agents/context.js";
import { LEFT_HEAD, PAD_CHANGED, PAD_HEAD, PAD_OVER, padAfter, padText } from "../src/core/task-pad.js";
import { estimateTokens } from "../src/core/tokens.js";
import { projectOf } from "../src/services/memory/brain.js";
import { FAKE_ACP_AGENT, FIXTURES, anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { callsIn } from "./helpers/fake-calls.js";
import { pathToFileURL } from "node:url";
import { NODE } from "./helpers/runtime.js";
import { removeDirs, until } from "./helpers/wait.js";
import { saidTwice, weightOf, windowsIn } from "./helpers/windows.js";

/** What the person's memory holds of the project: facts and rules, as a briefing says them. */
const MEMORIES = Array.from({ length: 12 }, (_, i) => `The project's part number ${i} is built with its own tool, named after the ${["lexer", "parser", "printer"][i % 3]} it serves.`);
/** What asks something of a turn that starts, said at each while it holds: it is no part of what a window holds once. */
const NUDGE = /\s*\[Filament: your task graph "Ship the lexer", as this turn starts:\n- t\d+ has run \d+ turns [^\n]*\]/g;
/** What stands for a long message tried again: the try's own prompt, it is no repeat. */
const AGAIN = /\[Filament: the person's message above that begins "Take this report in: [^\n]*" ended on an error before it was done\. It stands there whole: read it there and go on with it\.\]/g;
/** What Filament said in a text but those, nor the line Codex reads it under where they were all. @param {string} text */
const bare = (text) => [text.replace(NUDGE, "").replace(AGAIN, "")].map((t) => (t.trim() === PROMPT_HEAD ? "" : t))[0];
/** How often `part` stands in `text`. @param {string} text @param {string} part */
const times = (text, part) => text.split(part).length - 1;

const RULES = Array.from({ length: 40 }, (_, i) => `- "rule of the person's number ${i}: never do the thing they named, whatever a task says of it"`).join("\n");
const AGENTS_MD = Array.from({ length: 12 }, (_, i) => `## Part ${i}\n${Array.from({ length: 5 }, (_, j) => `Rule ${i}.${j} of the project says how a thing is done here, in enough words to be a line of its own.`).join("\n")}`).join("\n\n");

/** A long message of the person's: a report pasted in. */
const REPORT = `Take this report in:\n${Array.from({ length: 30 }, (_, i) => `Finding ${i} of the report: what was seen, where it was seen and what it costs, in words of its own.`).join("\n")}`;

/**
 * A Filament with one chat on `model`, its graph of 60 tasks under way: 20 done, 3 paused with long checkpoints, 1 running.
 * @param {string} model @param {Record<string, string>} [cxEnv] what the fake Codex is started with beside its logs
 */
async function dayOn(model, cxEnv = {}) {
  const root = mkdtempSync(join(tmpdir(), "filament-window-gate-"));
  const at = (/** @type {string} */ name) => join(root, name);
  const projDir = at("project");
  for (const d of ["project", "data", "cxhist"]) mkdirSync(at(d));
  writeFileSync(join(projDir, "AGENTS.md"), AGENTS_MD);
  // Filament's summary writes the person's rules; an agent's own, after it, the one given since.
  writeFileSync(at("summary"), `The work so far, kept.\n\n<new_rules>\n${RULES}\n</new_rules>`);
  writeFileSync(at("own-summary"), `The work so far, kept.\n\n<new_rules>\n- "one more rule, given since the summary before it: say what was measured"\n</new_rules>`);
  let answers = 0;
  const up = await fakeUpstream(async (call) => {
    const usage = { input_tokens: 10, output_tokens: 5 };
    if (call.body?.model === "thread-model") return { status: 400, json: { type: "error", error: { type: "invalid_request_error", message: "this part cannot be done as it is asked" } } };
    if (JSON.stringify(call.body || {}).includes("compaction summaries")) return anthropicReply(readFileSync(at("summary"), "utf8"), { model: "m-1", usage });
    const last = JSON.stringify(call.body?.messages?.at(-1) || "");
    if (!last.includes("~looptool") || last.includes('"tool_result"')) return anthropicReply(`Answer ${++answers}: ${"it says what was done. ".repeat(300)}`, { model: "m-1", usage });
    // A turn of the loop's that takes a step: held until the test lets it go.
    await until(() => existsSync(at("step")), "the loop's step let go");
    return anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [{ type: "tool_use", id: "look_1", name: "tasks", input: { action: "find", words: "zebra" } }], usage });
  });
  /** An agent over ACP, logging what it is handed. @param {string} id @param {Record<string, string>} env */
  const acp = (id, env) => ({ id, name: id, type: "acp", acp: { command: NODE, args: [FAKE_ACP_AGENT], env: { FAKE_ACP_CALLS: at(`${id}.jsonl`), FAKE_ACP_SEEN: at(`${id}-seen.jsonl`), FAKE_ACP_OWN_COMPACT: "1", FAKE_ACP_SUMMARY: at("own-summary"), ...env }, cwdDefault: projDir, permissions: "allow-all", hints: false } });
  // Cursor's SDK runs in this process: its fake reads where to log from the environment.
  Object.assign(process.env, { FAKE_SDK_LOG: at("cur-seen.jsonl"), FAKE_SDK_WALL: at("wall") });
  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [
      { id: "cur", name: "Cursor", type: "cursor-sdk", apiKey: "ck-test", acp: { cwdDefault: projDir, permissions: "allow-all", hints: false } },
      acp("own", { FAKE_ACP_CLAUDE: "1", FAKE_ACP_SESSION_CAPS: "resume,close,fork,delete", FAKE_ACP_CLAUDE_VERSION: "0.114.0", FAKE_ACP_STEP_GATE: at("step"), FAKE_ACP_WALL: at("wall"), FAKE_ACP_RESUME_FAIL_GATE: at("lost") }),
      { id: "cx", name: "Codex", type: "codex", acp: { command: NODE, args: [join(FIXTURES, "fake-codex-app-server.mjs")], env: { FAKE_CODEX_CALLS: at("cx.jsonl"), FAKE_CODEX_SEEN: at("cx-seen.jsonl"), FAKE_CODEX_HISTORY: at("cxhist"), FAKE_CODEX_WALL: at("wall"), ...cxEnv }, cwdDefault: projDir, permissions: "allow-all" } },
      { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "m-1": { input: 1, output: 1, contextTokens: 200000 } } },
    ];
    cfg.routes = [
      { match: "cur/*", upstream: "cur", upstreamModel: "{1}", enabled: true },
      { match: "thread-model", upstream: "m", upstreamModel: "thread-model", enabled: true },
      { match: "own/*", upstream: "own", upstreamModel: "{1}", enabled: true },
      { match: "cx/*", upstream: "cx", upstreamModel: "{1}", enabled: true },
      { match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true },
    ];
    // A change of model hands the chat over by itself, as Filament ships.
    cfg.experimental = { ...cfg.experimental, askHandoff: false, askCompaction: false };
    cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
  };
  const start = () => startApp({ configure, dataDir: at("data"), keep: true, memory: true, overrides: { cursorSdkLoader: () => import(pathToFileURL(join(FIXTURES, "fake-cursor-sdk.mjs")).href) } });
  let shim = await start();
  const memory = /** @type {any} */ (shim.app).memory;
  for (const [i, text] of MEMORIES.entries()) await memory.scope({ role: "owner", project: projectOf({ cwdHint: projDir }).id }).remember(text, { kind: i % 4 ? "fact" : "rule" });
  await memory.brain.outbox.drain();
  const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model, preset: "plain", settings: { context: { compaction: { model: "m-1", mode: "auto" } } } } });
  const id = String((await made.json()).id);
  const chat = `/api/sessions/${encodeURIComponent(id)}`;
  /** @param {any} input */
  const plan = (input) => {
    const r = /** @type {any} */ (shim.app).graphs.apply(id, input, { crew: "agent" });
    assert.ok(r.ok, r.error);
  };
  plan({ action: "add", goal: "Ship the lexer", tasks: Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, name: `Write part ${i} of the lexer with all of its cases and tests`, goal: `Goal ${i}: ${"words ".repeat(30)}` })) });
  for (let i = 0; i < 20; i++) for (const c of [{ action: "start", ids: [`t${i}`] }, { action: "done", id: `t${i}`, summary: `Part ${i} is written and its tests pass. ${"more words ".repeat(20)}` }]) plan(c);
  for (let i = 20; i < 23; i++) for (const c of [{ action: "start", ids: [`t${i}`] }, { action: "pause", id: `t${i}`, checkpoint: `Checkpoint of ${i}: ${`what was found in ${i} and what is next. `.repeat(130)}` }]) plan(c);
  plan({ action: "start", ids: ["t23"] });
  return {
    plan,
    id,
    up,
    at,
    /** What the agent was handed, by window. @param {string} [who] */
    windows: (who = model.split("/")[0]) => windowsIn(at(`${who}-seen.jsonl`)),
    /** A turn, answered with `status`. @param {string} content @param {number} [status] @param {any} [more] */
    say: async (content, status = 200, more = {}) => {
      const r = await shim.api(`${chat}/turns`, { method: "POST", body: { content, stream: false, ...more } });
      const text = await r.text();
      assert.equal(r.status, status, `${content}: ${text.slice(0, 400)}`);
    },
    /** A thread of the chat's whose turn fails. */
    threadFails: async () => {
      const { sessions } = /** @type {any} */ (shim.app);
      const thread = sessions.create({ cwd: projDir, model: "agent/thread-model", title: "The docs of the lexer", preset: "plain", thread: id }).id;
      await (await shim.api(`/api/sessions/${thread}/turns`, { method: "POST", body: { content: "Write them.", stream: false } })).text();
      await until(() => sessions.threadsOpen(id)[0]?.failed || null, "the thread's failure");
      return thread;
    },
    /** The scratch pad as it stands now. */
    pad: () => String(/** @type {any} */ (shim.app).graphs.where(id)),
    /** How many of the chat's turns are finished. */
    finished: () => /** @type {any} */ (shim.app).memory.archive.turnBodies(id).filter((/** @type {any} */ t) => t.finished).length,
    /** The change of the chat's model, picked and taken at the running turn's next step. @param {string} name @param {string} [carry] */
    moveNow: async (name, carry) => {
      const set = await shim.api(`${chat}/settings`, { method: "PATCH", body: { patch: { model: { name } } } });
      assert.equal(set.status, 200, await set.clone().text());
      const pending = (await (await shim.api(`${chat}/switch`)).json()).switch?.pending;
      assert.equal(pending?.kind, "engine", JSON.stringify(pending));
      const r = await shim.api(`${chat}/switch`, { method: "POST", body: { when: "step", id: pending.id, ...(carry ? { carry } : {}) } });
      assert.equal(r.status, 200, await r.clone().text());
    },
    /** @param {string} path @param {any} body */
    post: async (path, body) => {
      const r = await shim.api(`${chat}${path}`, { method: "POST", body });
      assert.equal(r.status, 200, `${path}: ${(await r.clone().text()).slice(0, 400)}`);
      return r.json();
    },
    restart: async () => {
      await shim.stop();
      shim = await start();
    },
    end: async () => {
      await shim.stop();
      await up.close();
      delete process.env.FAKE_SDK_LOG;
      delete process.env.FAKE_SDK_WALL;
      await removeDirs(root);
    },
  };
}

/** What each window of the day must be, and hold of Filament's in tokens at most. @param {import("./helpers/windows.js").Window[]} windows @param {number} most */
function holds(windows, most) {
  for (const [i, w] of windows.entries()) {
    const said = { ...w, parts: w.parts.map((p) => ({ ...p, text: bare(p.text) })) };
    const where = `window ${i + 1}, ${w.after === "open" ? "as the session opened" : "after a compaction"}`;
    const twice = saidTwice(said);
    assert.deepEqual(twice, [], `${where}: ${twice.reduce((n, x) => n + x.tokens, 0)} tokens stand twice`);
    assert.equal(times(said.parts.map((p) => p.text).join("\n"), PAD_HEAD), 1, `${where}: its scratch pad whole, once`);
    const weight = weightOf(said.parts.map((p) => ({ ...p, text: p.text.replace(REPORT, "") })));
    assert.ok(weight <= most, `${where}: ${weight} tokens`);
  }
}

describe("a day on a coding agent", () => {
  /** How each agent is made to do what the day brings. */
  const WAYS = /** @type {const} */ ({
    own: { model: "own/fake-a", most: 3_600, refused: "~refused", failsCompacted: "~compact ~refused", midTurn: `~rawmcp ~compactthen ~mcpcall tasks ${JSON.stringify({ action: "find", words: "zebra" })}`, runs: "~waitfor never", opened: /^session\/(new|resume|load)$/ },
    cx: { model: "cx/gpt-6-astra", most: 3_600, refused: "~fail", failsCompacted: "~fail-compact", midTurn: "~compact ~aftercall", runs: "~slow", opened: /^thread\/(start|resume)$/ },
    // It has no way to compact by the person's word but Filament's, and no standing words of its own: each window opens with them.
    cur: { model: "cur/composer-2.5", most: 9_400, refused: "~fail", failsCompacted: "~compact ~fail", midTurn: `~compact ~ctool tasks ${JSON.stringify({ action: "find", words: "zebra" })}`, runs: "~hang", opened: null },
  });
  for (const [who, way] of Object.entries(WAYS))
    test(`${who}: nothing stands twice in any window, each compaction is followed by one hand-back of a fixed weight, and a plain turn carries the person's words alone`, async () => {
      const day = await dayOn(way.model);
      try {
        await day.say("one");
        await day.say("two");
        for (let i = 0; i < 2; i++) await day.say(way.refused, 502);
        // A long message its provider refuses, tried again until the wall lifts.
        writeFileSync(day.at("wall"), "");
        for (let i = 0; i < 4; i++) await day.say(REPORT, 502);
        rmSync(day.at("wall"));
        await day.say(REPORT);
        // Filament's own summary of the chat, with the person's rules: the agent goes on from it in a new session.
        await day.say("three ~holds 150000");
        await day.post("/compact", { way: "ours", method: "summary" });
        await day.say("on from the summary");
        await day.say("~compact go");
        await day.say("four");
        const failed = await day.threadFails();
        await day.say(way.failsCompacted, 502);
        await day.say("five");
        await day.say(way.midTurn);
        await day.say("six");
        if (way.opened) await day.post("/compact", { way: "own" });
        await day.say("seven");
        const stopped = day.say(way.runs);
        await until(() => callsIn(day.at(`${who}-seen.jsonl`)).some((/** @type {any} */ l) => (l.what === "prompt" || l.event === "send") && String(l.text).includes(way.runs)), "the turn to stop running");
        await day.post("/stop", {});
        await stopped;
        await day.say("eight");
        await day.restart();
        await day.say("nine");
        await day.say(way.refused, 502);
        await day.say("ten");
        for (let i = 0; i < 6; i++) await day.say(`plain ${i}`);

        const windows = day.windows();
        assert.equal(windows.length, way.opened ? 6 : 5, "one as each of the two sessions opened, one after each compaction, and none for the restart");
        for (const [i, w] of windows.entries()) if (i) assert.equal(times(w.parts.map((p) => p.text).join("\n"), "rule of the person's number 7:"), 1, `window ${i + 1}: the person's rules once`);
        holds(windows, way.most);
        assert.ok(windows.slice(1).some((w) => w.parts.some((p) => p.text.includes(`[thread:${failed}:failed:1]`))), "the thread that failed is told");
        assert.equal(times(windows[0].parts.map((p) => p.text).join("\n").replace(AGAIN, "<again>"), "<again>"), 4, "each try after the first points at the message");
        // A turn whose work has not moved: the person's words, and nothing Filament said before.
        const last = windows.at(-1)?.parts.map((p) => bare(p.text).trim()).filter(Boolean) || [];
        assert.deepEqual(last.slice(-6), Array.from({ length: 6 }, (_, i) => `plain ${i}`));
        // The work moves: the parts of the pad that changed, and no more of it.
        day.plan({ action: "done", id: "t23", summary: "In." });
        await day.say("moved");
        const news = day.windows().at(-1)?.parts.slice(-2).map((p) => p.text).join("\n") || "";
        assert.ok(times(news, PAD_CHANGED) === 1 && !news.includes(PAD_HEAD) && news.includes("\nDone: 21 of 60 tasks. "), news);
        assert.ok(estimateTokens(news) < 350, `${estimateTokens(news)} tokens for a task done`);
        // What the provider caches ahead of the conversation went the same as the session opened and as the restart took it up.
        const { opened } = way;
        if (opened) {
          const heads = callsIn(day.at(`${who}.jsonl`)).filter((/** @type {any} */ c) => opened.test(c.method)).map((/** @type {any} */ c) => String(c.system ?? c.params?.developerInstructions ?? ""));
          assert.ok(heads.length >= 2 && heads[0].length > 1000, `${heads.length} openings`);
          assert.equal(new Set(heads).size, 1, "the instructions its session opens with, byte for byte");
        }
        // Its tools stand ahead of them all, with what Filament's server says of itself.
        const tools = callsIn(day.at(`${who}-seen.jsonl`)).filter((/** @type {any} */ l) => l.what === "open" || l.event === "create" || l.event === "resume").map((/** @type {any} */ l) => JSON.stringify([l.tools, l.customTools, l.disallowedTools, l.claude?.tools, l.claude?.disallowedTools, l.servers, l.mcpInstructions]));
        assert.ok(tools.length >= 2, `${tools.length} openings`);
        assert.equal(new Set(tools).size, 1, "the tools its session opens with, byte for byte");
      } finally {
        await day.end();
      }
    });
});

describe("a day on Filament's own loop", () => {
  test("each request holds its scratch pad once, nothing twice, and begins with the request before it byte for byte, a compaction aside", async () => {
    const day = await dayOn("m-1");
    try {
      /** The loop's requests so far, what the cache reads of them: the tools and the standing words, then the messages. */
      const bodies = () => day.up.received.map((/** @type {any} */ x) => x.body).filter((/** @type {any} */ b) => (b?.tools || []).length).map((/** @type {any} */ b) => JSON.parse(JSON.stringify({ tools: b.tools, system: b.system, messages: b.messages }, (k, v) => (k === "cache_control" ? undefined : v))));
      const requests = () => bodies().map((b) => b.messages);
      /** What of a request Filament or the person said, a part a block. @param {any[]} messages */
      const saidIn = (messages) => messages.filter((m) => m.role === "user").flatMap((m) => (Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }])).filter((b) => b.type === "text").map((b) => ({ what: "prompt", text: bare(String(b.text)) }));
      /** @param {string} at */
      const check = (at) => {
        const messages = requests().at(-1);
        const parts = saidIn(messages);
        assert.deepEqual(saidTwice({ session: "", after: "open", parts }), [], at);
        assert.equal(times(parts.map((p) => p.text).join("\n"), PAD_HEAD), 1, `${at}: its scratch pad whole, once`);
        // Right after a summary the chat's own last reply comes back too, once: about 1,700 tokens in this day.
        assert.ok(weightOf(parts) <= 5_000, `${at}: ${weightOf(parts)} tokens of Filament's`);
        return messages;
      };
      let before = null;
      for (const words of ["one", "two", "three", "four"]) {
        await day.say(words);
        const now = check(words);
        if (before) assert.deepEqual(now.slice(0, before.length), before, `${words}: the request before it, byte for byte`);
        before = now;
      }
      assert.deepEqual(saidIn([before.at(-1)]).map((p) => p.text).filter(Boolean), ["four"], "a turn whose work has not moved: the person's words alone");
      day.plan({ action: "done", id: "t23", summary: "In." });
      await day.say("five");
      const five = check("five");
      assert.deepEqual(five.slice(0, before.length), before);
      const news = saidIn([five.at(-1)]).map((p) => p.text).join("\n");
      assert.ok(times(news, PAD_CHANGED) === 1 && estimateTokens(news) < 350, news);
      await day.post("/compact", {});
      await day.say("six");
      const six = check("six");
      assert.ok(six.length < five.length, "the turns before it went into a summary");
      assert.equal(times(saidIn(six).map((p) => p.text).join("\n"), "rule of the person's number 7:"), 1, "the person's rules, once");
      await day.restart();
      await day.say("seven");
      assert.deepEqual(check("seven").slice(0, six.length), six, "a restart changes nothing of what was sent");
      const ahead = bodies().map((b) => JSON.stringify([b.tools, b.system]));
      assert.ok(ahead.length >= 7 && new Set(ahead).size === 1, `the tools and the standing words ahead of them all, byte for byte: ${new Set(ahead).size}`);
    } finally {
      await day.end();
    }
  });
});

/** What heads each handover, each stretch of turns a side missed and each change of the pad: said with each, it is no repeat. */
const heads = (/** @type {string} */ line) => /^(?:\[Filament handed these over as this chat moved to you from |Meanwhile, this conversation continued with another assistant )/.test(line) || line === PAD_CHANGED;

describe("a change of the chat's model", () => {
  /** The most a side that still holds the chat is told on its return, the turns it missed aside. */
  const RETURN = 450;
  /** The most any side holds, the conversation's own short turns, the summary and the person's rules in it. */
  const MOST = 5_500;
  /**
   * A chat with a summary behind it, moved about: what each side holds is checked as each move ends.
   * @param {Awaited<ReturnType<typeof dayOn>>} day
   */
  const rig = (day) => {
    /** The parts a side holds now: its newest window's, the loop's its newest request's. @param {string} who @returns {{ what: string, text: string }[]} */
    const partsOf = (who) => {
      if (who !== "m-1") return day.windows(who).at(-1)?.parts || [];
      const body = day.up.received.map((/** @type {any} */ x) => x.body).filter((/** @type {any} */ b) => (b?.tools || []).length).at(-1);
      return body.messages.filter((/** @type {any} */ m) => m.role === "user").flatMap((/** @type {any} */ m) => (Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }])).filter((/** @type {any} */ b) => b.type === "text").map((/** @type {any} */ b) => ({ what: "prompt", text: String(b.text) }));
    };
    /** Whether a part's print is of its being told empty, which a pad shows by leaving it out. @param {string} label @param {unknown} print */
    const empty = (label, print) => padAfter(null, padText([`${label} nothing now`]))?.[label] === print;
    /** What a model that read `texts` in order holds of the pad, its checkpoints aside. @param {string[]} texts */
    const heldOf = (texts) => Object.fromEntries(Object.entries(texts.reduce((/** @type {any} */ held, t) => padAfter(held, t), null) || {}).filter(([label, print]) => !label.startsWith("- ") && !empty(label, print)));
    /** @param {string} who @param {string} at */
    const knows = (who, at) => {
      const parts = partsOf(who).map((p) => ({ ...p, text: bare(p.text) }));
      const all = parts.map((p) => p.text).join("\n");
      const now = heldOf([day.pad()]);
      const held = heldOf(parts.map((p) => p.text));
      for (const label of new Set([...Object.keys(now), ...Object.keys(held)])) assert.equal(held[label], now[label], `${at}: ${who} holds "${label}" as it stands`);
      assert.equal(times(all, PAD_HEAD), 1, `${at}: ${who} holds its scratch pad whole, once`);
      assert.equal(times(all, "rule of the person's number 7:"), 1, `${at}: ${who} holds the person's rules, once`);
      assert.ok(all.includes("what was found in 22 and what is next."), `${at}: ${who} holds the newest checkpoint`);
      assert.deepEqual(saidTwice({ session: "", after: "open", parts }).filter((x) => !heads(x.line)), [], `${at}: ${who}, nothing twice`);
      // The fake model's answers are one sentence over and over, none of Filament's.
      const weight = weightOf(parts.map((p) => ({ ...p, text: p.text.replace(/(?:it says what was done\. ?)+/g, "") })));
      assert.ok(weight <= MOST, `${at}: ${who} holds ${weight} tokens`);
    };
    return { partsOf, knows };
  };
  /** @param {Awaited<ReturnType<typeof dayOn>>} day */
  const summed = async (day) => {
    await day.say("one");
    await day.say("two ~holds 150000");
    await day.post("/compact", { way: "ours", method: "summary" });
    await day.say("three");
  };
  /** @param {string} model */
  const to = (model) => ({ settingsPatch: { model: { name: model } } });

  test("between turns, from each side to each and back, the work moving meanwhile: every model knows the pad as it stands, the person's rules and the newest checkpoint, each said to it once; a return costs next to nothing", async () => {
    const day = await dayOn("own/fake-a");
    try {
      const { partsOf, knows } = rig(day);
      await summed(day);
      knows("own", "before the first move");
      const sides = { own: "own/fake-a", cx: "cx/gpt-6-astra", "m-1": "m-1" };
      const said = ["three"];
      /** Each turn since the compaction, its own among them, in the model's window once. @param {"own" | "cx" | "m-1"} who @param {string} words */
      const heard = (who, words) => {
        said.push(words);
        const lines = partsOf(who).flatMap((p) => bare(p.text).split("\n"));
        assert.deepEqual(said.map((w) => [w, lines.filter((l) => l === w).length]), said.map((w) => [w, 1]), `${words}: each turn of the chat told to ${who} once`);
      };
      let task = 23;
      for (const [i, who] of /** @type {const} */ (["cx", "m-1", "own", "cx", "own", "m-1", "cx"]).entries()) {
        const back = i > 1;
        const n = who === "m-1" ? 0 : partsOf(who).length;
        await day.say(`move ${i}`, 200, to(sides[who]));
        knows(who, `move ${i}`);
        heard(who, `move ${i}`);
        if (back && who !== "m-1") {
          // What the turns it missed said is the conversation (Codex takes it as history); the rest is Filament's.
          const handed = partsOf(who).slice(n).filter((p) => p.what !== "history").map((p) => bare(p.text)).join("\n").replace(/Meanwhile, this conversation continued with another assistant [^]*?\n---\nLatest user message:\n/, "");
          assert.ok(handed.includes("[Filament handed these over "), handed);
          assert.ok(estimateTokens(handed) <= RETURN, `move ${i}: ${estimateTokens(handed)} tokens handed to a side that held the chat: ${handed}`);
        }
        // The work moves while this side has it: the next one is told what changed.
        day.plan({ action: "done", id: `t${task}`, summary: "In." });
        day.plan({ action: "start", ids: [`t${++task}`] });
        await day.say(`stay ${i}`);
        knows(who, `the turn after move ${i}`);
        heard(who, `stay ${i}`);
      }
    } finally {
      await day.end();
    }
  });

  // (fails before: yes — the review of 12-27: a turn that failed here and was answered elsewhere was never told; each
  // checkpoint its own agent wrote was handed back to it; a graph closed elsewhere left its pad standing)
  test("what its own agent wrote is not told it again; a turn that failed here and was answered elsewhere is told whole; a graph closed meanwhile takes its pad back, once", async () => {
    const day = await dayOn("own/fake-a");
    try {
      const { partsOf, knows } = rig(day);
      await summed(day);
      const mark = "where the escapes stand and what comes next";
      await day.say(`~rawmcp ~mcpcall tasks ${JSON.stringify({ action: "pause", id: "t23", checkpoint: `Notes on the escapes: ${`${mark}. `.repeat(40)}` })}`);
      assert.match(day.pad(), /Set aside, to come back to:\n- Write part 23 /, "its call paused the task");
      await day.say("over to you", 200, to("cx/gpt-6-astra"));
      const theirs = partsOf("cx").map((p) => p.text).join("\n");
      assert.ok(times(theirs, LEFT_HEAD) >= 1 && theirs.includes(mark), "the model that goes on is told the checkpoint");
      let n = partsOf("own").length;
      await day.say("and back", 200, to("own/fake-a"));
      const handed = () => partsOf("own").slice(n).map((p) => bare(p.text)).join("\n");
      assert.ok(times(handed(), mark) < 5 && !handed().includes(LEFT_HEAD), handed());
      knows("own", "back, its own checkpoint written");
      // The same message again on another model, after its turn failed here: one turn of the chat.
      await day.say("~failsecond");
      await day.say("do it", 502);
      await day.say("do it", 200, to("m-1"));
      n = partsOf("own").length;
      await day.say("what did it say", 200, to("own/fake-a"));
      assert.match(handed(), /### User\ndo it\n[^]*Answer \d+: it says what was done/, handed());
      // The person closes the graph while another model has the chat.
      await day.say("yours again", 200, to("cx/gpt-6-astra"));
      day.plan({ action: "close", reason: "The rest is not needed." });
      n = partsOf("own").length;
      await day.say("last", 200, to("own/fake-a"));
      assert.equal(times(handed(), PAD_OVER), 1, handed());
      n = partsOf("own").length;
      await day.say("done");
      assert.equal(handed(), "done");
    } finally {
      await day.end();
    }
  });

  // (fails before: yes — the second review of 12-27: a turn that did work here and failed, sent again elsewhere, was handed
  // back whole, its own calls and words among it)
  test("a turn that did work and failed, sent again on another model that refuses it at once, or goes on with it: back on the first, none of its own work is handed back, and all of the other's is", async () => {
    const day = await dayOn("own/fake-a");
    try {
      const { partsOf, knows } = rig(day);
      await summed(day);
      let n = 0;
      const handed = () => partsOf("own").slice(n).map((p) => bare(p.text)).join("\n");
      const works = (/** @type {string} */ words) => `~rawmcp ~mcpcall tasks ${JSON.stringify({ action: "find", words })} ~apierror`;
      // Codex refuses it at once.
      const first = `~fail ${works("quagga")} part one`;
      await day.say(first, 502);
      await day.say(first, 502, to("cx/gpt-6-astra"));
      n = partsOf("own").length;
      await day.say("what now", 200, to("own/fake-a"));
      assert.equal(handed(), "what now");
      // The loop goes on with it, a step and an answer.
      const second = `${works("okapi")} ~looptool part two`;
      writeFileSync(day.at("step"), "");
      await day.say(second, 502);
      await day.say(second, 200, to("m-1"));
      n = partsOf("own").length;
      await day.say("and now", 200, to("own/fake-a"));
      assert.match(handed(), /^Meanwhile, this conversation continued with another assistant [^]*zebra[^]*Answer \d+: it says what was done[^]*\nand now\n/, handed());
      assert.deepEqual(["part two", "okapi", "Looking at it", "zebra"].map((x) => times(handed(), x)), [0, 0, 0, 2], `the loop's call and its result; none of its own message, call or words: ${handed()}`);
      knows("own", "back after both");
      n = partsOf("own").length;
      await day.say("plain");
      assert.equal(handed(), "plain");
    } finally {
      await day.end();
    }
  });

  // The pad as it stands again is word for word one the session was told before the change: left out as said, the model
  // would go on with a change that no longer holds.
  for (const model of ["own/fake-a", "cx/gpt-6-astra", "cur/composer-9"])
    test(`${model}: a change on the graph that is taken back is told both times`, async () => {
      const day = await dayOn(model);
      try {
        const { partsOf } = rig(day);
        const who = model.split("/")[0];
        const name = "Write part 23 of the lexer with all of its cases and tests";
        /** What the agent is handed with a message. @param {string} words */
        const handed = async (words) => {
          const n = partsOf(who).length;
          await day.say(words);
          return partsOf(who).slice(n).map((p) => bare(p.text)).join("\n").trim();
        };
        await day.say("one");
        for (const [words, now] of [["two", "Write part 23 another way"], ["three", name]]) {
          day.plan({ action: "change", tasks: [{ id: "t23", name: now }] });
          const said = await handed(words);
          assert.ok(times(said, PAD_CHANGED) === 1 && said.includes(`- ${now} (t23)`), said);
        }
        assert.equal(await handed("four"), "four");
      } finally {
        await day.end();
      }
    });

  // (fails before: yes — the same review: the prompt's own words were marked read after the calls its turn made)
  test("a graph its agent closes in a turn whose prompt said what changed on it: nothing is said of it again", async () => {
    const day = await dayOn("own/fake-a");
    try {
      const { partsOf } = rig(day);
      await day.say("one");
      day.plan({ action: "done", id: "t23", summary: "In." });
      let n = partsOf("own").length;
      const handed = () => partsOf("own").slice(n).map((p) => bare(p.text)).join("\n");
      await day.say(`~rawmcp ~mcpcall tasks ${JSON.stringify({ action: "close", reason: "The rest is not needed." })}`);
      assert.equal(times(handed(), PAD_CHANGED), 1, handed());
      n = partsOf("own").length;
      await day.say("after");
      assert.equal(handed(), "after");
    } finally {
      await day.end();
    }
  });

  for (const [from, who, carry] of /** @type {const} */ ([["own", "cx", undefined], ["own", "m-1", undefined], ["m-1", "cx", undefined], ["own", "cx", "handoff"], ["own", "cx", "words"], ["own", "cx", "plain"]]))
    test(`while a turn of ${from} runs, to ${who}${carry ? `, carrying ${carry}` : ""}: the turn ends at its next step, and the model that goes on knows what the one before it knew, once`, async () => {
      const day = await dayOn("own/fake-a");
      try {
        const { knows } = rig(day);
        await summed(day);
        if (from !== "own") await day.say("to the loop", 200, to(from));
        const before = day.finished();
        const words = from === "own" ? "~steps go" : "~looptool go";
        const going = day.say(words);
        await until(() => (from === "own" ? callsIn(day.at("own-seen.jsonl")).some((/** @type {any} */ l) => l.what === "prompt" && String(l.text).includes(words)) : day.up.received.some((/** @type {any} */ x) => (x.body?.tools || []).length && JSON.stringify(x.body.messages.at(-1)).includes(words))), "the turn to move running");
        await day.moveNow(who === "cx" ? "cx/gpt-6-astra" : who, carry);
        writeFileSync(day.at("step"), "");
        await going;
        await until(() => day.finished() >= before + 2, "the turn that goes on, on the new model");
        knows(who, "as it goes on");
        await day.say("after");
        knows(who, "the turn after");
      } finally {
        await day.end();
      }
    });

  /** What a hand-over carries beside the scratch pad, by the tag each opens with. */
  const CARRIED = ["<file ", "<work>", "<open>"];
  /** How often each stands in these parts. @param {{ text: string }[]} parts */
  const carried = (parts) => CARRIED.map((tag) => times(parts.map((p) => p.text).join("\n"), tag));
  /**
   * A day with a file read, places in it, and a thread that failed, all before a compaction.
   * @param {string} model @param {Record<string, string>} [cxEnv]
   */
  const workedOn = async (model, cxEnv) => {
    const day = await dayOn(model, cxEnv);
    writeFileSync(join(day.at("project"), "part.js"), Array.from({ length: 8 }, (_, i) => `/** What part ${i} of the lexer reads. */\nexport function part${i}(source) {\n  const tokens = source.split("${i}");\n  const found = tokens.filter((t) => t.length > ${i});\n  return found.concat("${i}, the end");\n}\n`).join("\n"));
    await day.say("one");
    for (const [name, text] of [["notes.txt", "hello\nworld\n"], ["README.md", "The lexer.\n"]]) writeFileSync(join(day.at("project"), name), text);
    await day.say(model.startsWith("own/") ? "~ownread part.js" : "~work");
    await day.say("two ~holds 150000");
    await day.threadFails();
    await day.post("/compact", { way: "ours", method: "summary" });
    await day.say("three");
    return day;
  };

  test("the files, the places in them and what is open cross with the chat, once on each side; a side that comes back and holds them still is told none of them again", async () => {
    const day = await workedOn("own/fake-a");
    try {
      const { partsOf, knows } = rig(day);
      assert.deepEqual(carried(partsOf("own")), [1, 1, 1], "after the compaction");
      const been = new Set(["own"]);
      for (const who of /** @type {const} */ (["cx", "m-1", "own", "cx", "m-1", "own"])) {
        const n = partsOf(who).length;
        await day.say(`to ${who}`, 200, to({ own: "own/fake-a", cx: "cx/gpt-6-astra", "m-1": "m-1" }[who]));
        knows(who, `to ${who}`);
        assert.deepEqual(carried(partsOf(who)), [1, 1, 1], `to ${who}`);
        if (been.has(who) && who !== "m-1") assert.deepEqual(carried(partsOf(who).slice(n)), [0, 0, 0], `back on ${who}`);
        been.add(who);
      }
      // Another thread fails while the chat is elsewhere: the side it comes back to is told what is open now.
      await day.threadFails();
      const n = partsOf("cx").length;
      await day.say("back again", 200, to("cx/gpt-6-astra"));
      assert.deepEqual(carried(partsOf("cx").slice(n)), [0, 0, 1]);
    } finally {
      await day.end();
    }
  });

  for (const [from, who] of /** @type {const} */ ([["own", "cx"], ["cx", "own"], ["own", "cur"]]))
    test(`a move from ${from} to ${who} its provider refuses, tried again until it goes: each part of the hand-over is in the window once, whatever the clock added to it`, async () => {
      const day = await workedOn({ own: "own/fake-a", cx: "cx/gpt-6-astra" }[from]);
      try {
        const { partsOf, knows } = rig(day);
        writeFileSync(day.at("wall"), "");
        for (let i = 0; i < 3; i++) {
          await day.say("go on there", 502, to({ own: "own/fake-a", cx: "cx/gpt-6-astra", cur: "cur/composer-9" }[who]));
          // What is open is said with how long it has waited, which a later try says otherwise.
          await new Promise((r) => setTimeout(r, 1_100));
        }
        rmSync(day.at("wall"));
        await day.say("go on there");
        assert.deepEqual(carried(partsOf(who)), [1, 1, 1]);
        if (who !== "cur") knows(who, "after the tries");
      } finally {
        await day.end();
      }
    });

  test("a move whose first session is refused for its size: the session made in its place holds each part once", async () => {
    const day = await workedOn("own/fake-a", { FAKE_CODEX_OVERFLOW_SEEDED: "once" });
    try {
      const { partsOf, knows } = rig(day);
      await day.say("go on there", 200, to("cx/gpt-6-astra"));
      assert.equal(day.windows("cx").length, 2, "the refused one, and the one in its place");
      assert.deepEqual(carried(partsOf("cx")), [1, 0, 1], "the places went with the turns summarised to make room");
      knows("cx", "in the session made in its place");
    } finally {
      await day.end();
    }
  });

  // The second fails before: yes — the review of 12-27: after a restart the places came back by nothing, and were left
  // out of what was said again.
  for (const restarted of [false, true]) test(`Codex compacts its context as it takes the chat over${restarted ? ", after a restart of Filament" : ""}: what it holds after is said once`, async () => {
    const day = await workedOn("own/fake-a");
    try {
      const { partsOf } = rig(day);
      if (restarted) await day.restart();
      await day.say("~compact go on there", 200, to("cx/gpt-6-astra"));
      assert.equal(partsOf("cx").filter((p) => p.what === "history").length, 0, "its own summary stands for what it was seeded with");
      await day.say("after");
      await day.say("and after");
      assert.deepEqual(carried(partsOf("cx")), [1, 1, 1]);
    } finally {
      await day.end();
    }
  });

  // (fails before: yes — the review of 12-27: that session was told the chat's files, its scratch pad and what was open as
  // they stood at the summary, turns ago, and that the message answers a reply long gone)
  test("a chat that carries its turns folded, its session reset: the fresh one reads what stands now, once", async () => {
    const day = await workedOn("own/fake-a");
    try {
      const { partsOf, knows } = rig(day);
      await day.say("four", 200, { settingsPatch: { context: { carry: "fold" } } });
      day.plan({ action: "done", id: "t23", summary: "In." });
      day.plan({ action: "start", ids: ["t24"] });
      await day.threadFails();
      const n = day.windows("own").length;
      await day.post("/reset", {});
      await day.say("five", 200, { carry: "fold" });
      assert.equal(day.windows("own").length, n + 1, "a fresh session");
      knows("own", "in the fresh session");
      const all = partsOf("own").map((p) => p.text).join("\n");
      assert.ok(all.includes("(t24)") && !all.includes("<last-reply") && !all.includes("<file "), all);
      assert.deepEqual([times(all, ":failed:1]"), times(all, "User: four\n"), times(all, "## Turn ")], [2, 1, 5], all);
    } finally {
      await day.end();
    }
  });

  test("a session its agent refuses to open again after a restart: the one made in its place holds what stands now, once", async () => {
    const day = await workedOn("own/fake-a");
    try {
      const { knows } = rig(day);
      await day.say("four");
      day.plan({ action: "done", id: "t23", summary: "In." });
      day.plan({ action: "start", ids: ["t24"] });
      await day.threadFails();
      const n = day.windows("own").length;
      writeFileSync(day.at("lost"), "");
      await day.restart();
      await day.say("five");
      assert.equal(day.windows("own").length, n + 1, "a fresh session");
      knows("own", "in the fresh session");
      await day.say("six");
      knows("own", "a message on");
    } finally {
      await day.end();
    }
  });

  test("a side the chat comes back to with its turns folded holds its own turns already: it is told the ones it missed alone", async () => {
    const day = await workedOn("own/fake-a");
    try {
      const { partsOf, knows } = rig(day);
      await day.say("away", 200, to("cx/gpt-6-astra"));
      const n = partsOf("own").length;
      await day.say("back", 200, { settingsPatch: { model: { name: "own/fake-a" }, context: { carry: "fold" } } });
      const handed = partsOf("own").slice(n).map((p) => bare(p.text)).join("\n");
      assert.ok(estimateTokens(handed) <= RETURN && handed.includes("away") && !handed.includes("three"), handed);
      knows("own", "back, folded");
    } finally {
      await day.end();
    }
  });

  test("a side the chat comes back to with little room left under its line: the files read meanwhile are handed over within half of it", async () => {
    const day = await workedOn("own/fake-a");
    try {
      const { partsOf } = rig(day);
      await day.say("~holds 162000");
      writeFileSync(join(day.at("project"), "notes.txt"), Array.from({ length: 330 }, (_, i) => `Line ${i} of the notes, one of many in a file that is long.`).join("\n"));
      await day.say("~work", 200, to("cx/gpt-6-astra"));
      const n = partsOf("own").length;
      // Folded, as Whole shows the calls that read them.
      await day.say("back", 200, { settingsPatch: { model: { name: "own/fake-a" }, context: { carry: "fold" } } });
      const handed = partsOf("own").slice(n).map((p) => bare(p.text)).join("\n");
      assert.ok(handed.includes("notes.txt\" shown=\"no\""), handed);
      assert.ok(estimateTokens(handed) <= 4_500, `${estimateTokens(handed)} tokens: ${handed.slice(0, 2_000)}`);
    } finally {
      await day.end();
    }
  });
});

describe("a long chat, folded again and again with no model call", () => {
  /** The most a window opens with after a fold: 20,000 tokens of the newest turns, 2,000 of lines, the summary, and what a compaction hands back. */
  const FOLDED = 27_000;
  /** Cursor's own takes Filament's standing words in its prompt too, having no other place for them. */
  const STANDING = 6_000;
  /** A long message of the person's, no line of it like another's. @param {number} n */
  const long = (n) => `Message ${n} of the person's:\n${Array.from({ length: 70 }, (_, i) => `Line ${i} of message ${n}: what they saw there, what they want of it and why, said in words of their own.`).join("\n")}`;
  /** What a side was handed in its newest window, or in the loop's newest request. @param {Awaited<ReturnType<typeof dayOn>>} day @param {string} who */
  const now = (day, who) => {
    if (who !== "m-1") return day.windows(who).at(-1)?.parts || [];
    const body = day.up.received.map((/** @type {any} */ x) => x.body).filter((/** @type {any} */ b) => (b?.tools || []).length).at(-1);
    return body.messages.filter((/** @type {any} */ m) => m.role === "user").flatMap((/** @type {any} */ m) => (Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }])).filter((/** @type {any} */ b) => b.type === "text").map((/** @type {any} */ b) => ({ what: "prompt", text: String(b.text) }));
  };
  for (const [who, model] of Object.entries({ own: "own/fake-a", cx: "cx/gpt-6-astra", cur: "cur/composer-2.5", "m-1": "m-1" }))
    test(`${who}: each fold leaves one size, the same after ten as after one, and it crosses to another model so`, async (t) => {
      const day = await dayOn(model);
      try {
        let n = 0;
        const turns = async (/** @type {number} */ count, adds = 3_500) => {
          // A fake agent says what its session holds as it is told to: Cursor's, what each run adds to it.
          for (let i = 0; i < count; i++) await day.say(`${long(n++)}\n${who === "cur" ? `~adds ${adds}` : "~holds 150000"}`);
        };
        await turns(4);
        await day.post("/compact", { ...(who === "m-1" ? {} : { way: "ours" }), method: "summary" });
        await turns(22);
        /** @type {number[]} */
        const weights = [];
        /** @param {string} side @param {string} at */
        const check = (side, at) => {
          // A fake agent's answer is what it was asked, said back.
          const parts = now(day, side).map((p) => ({ ...p, text: bare(p.text).replace(/^(?:Assistant: )?echo(?:\(\d+\))?: [^]*?(?=\n\n|$(?![^]))/gim, "") }));
          const all = parts.map((p) => p.text).join("\n");
          assert.deepEqual(saidTwice({ session: "", after: "compacted", parts }), [], `${at}: nothing twice`);
          for (const [what, words] of /** @type {const} */ ([["the scratch pad", PAD_HEAD], ["the person's rules", "rule of the person's number 7:"], ["the summary", "The work so far, kept."], [`message ${n - 1}`, `Line 7 of message ${n - 1}:`]])) assert.equal(times(all, words), 1, `${at}: ${what}, once`);
          weights.push(weightOf(parts));
          assert.ok(weights[weights.length - 1] <= FOLDED + (side === "cur" ? STANDING : 0), `${at}: ${weights[weights.length - 1]} tokens`);
        };
        for (let i = 0; i < 10; i++) {
          await day.post("/compact", { method: "fold" });
          await day.say(`on ${i}`);
          check(who, `after fold ${i + 1}`);
          // What came since the fold is added to it, and nothing before that moves.
          const before = now(day, who);
          await turns(1, 35_000);
          assert.deepEqual(now(day, who).slice(0, before.length), before, `the turn after fold ${i + 1}`);
        }
        const sizes = `its windows after each fold: ${weights.join(", ")} tokens`;
        t.diagnostic(sizes);
        assert.ok(Math.max(...weights) - Math.min(...weights) < 1_500, `one size, however often: ${sizes}`);
        const other = who === "cx" ? "own" : "cx";
        await day.post("/compact", { method: "fold" });
        await day.say("over there", 200, { settingsPatch: { model: { name: { own: "own/fake-a", cx: "cx/gpt-6-astra" }[other] } } });
        check(other, `on ${other}`);
      } finally {
        await day.end();
      }
    });
});

test("the gate sees what it is for: a line said twice, a second pad, a hand-back too heavy", () => {
  const line = "This line of Filament's is long enough that no agent needs to read it a second time.";
  const pad = `${PAD_HEAD}\nThe aim: x`;
  /** @param {string[]} texts @returns {import("./helpers/windows.js").Window[]} */
  const windowOf = (...texts) => [{ session: "s", after: "open", parts: texts.map((text) => ({ what: "prompt", text })) }];
  const see = (/** @type {import("./helpers/windows.js").Window[]} */ w) => holds(w, 3_600);
  see(windowOf(pad, line));
  assert.throws(() => see(windowOf(pad, line, `more\n${line}`)), /tokens stand twice/);
  assert.throws(() => see([{ ...windowOf(pad, line)[0], system: `The project's rules:\n${line}` }]), /tokens stand twice/, "in its standing words and in a prompt");
  const short = "- write the lexer, half done\n- write the parser, waiting\n- write the printer, waiting";
  assert.throws(() => see(windowOf(pad, short, `again\n${short}`)), /tokens stand twice/, "short lines, a block of them");
  assert.throws(() => see(windowOf(pad, pad)), /stand twice|whole, once/);
  assert.throws(() => see(windowOf(line)), /whole, once/);
  const third = (/** @type {number} */ n) => Array.from({ length: 60 }, (_, i) => `Word ${n}.${i} of what was handed back, one line after another, none of them twice.`).join("\n");
  see(windowOf(pad, third(1)));
  assert.throws(() => see(windowOf(pad, third(1), third(2), third(3), third(4))), /window 1, as the session opened: \d+ tokens/, "four parts, none of them heavy");
});
