// @ts-check
// Retry of a turn of Filament's own loop that failed in the middle of its work goes on from its last finished round (the
// owner's of 11-26: "when a turn of Filament's own loop fails mid-work (a provider limit such as the 5-hour cap, or any
// failure) and the person presses Retry, Filament sends the last user message again instead of continuing from where
// the turn left off"). The page names the failed turn (`continues`); the turn goes on in its row, its message and work
// as the requests sent them, the request that failed asked again.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { anthropicReply, fakeUpstream, firstId, startApp } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";
import { removeDirs, until } from "./helpers/wait.js";
import { world } from "./fixtures/memory-world.mjs";
import { MemoryTrace, withTrace } from "../src/services/memory/trace.js";
import { projectIdOf } from "../src/core/project-id.js";
import { appSource } from "./helpers/page-source.js";

/** @param {any} m */
const textOf = (m) => (typeof m?.content === "string" ? m.content : (m?.content || []).filter((/** @type {any} */ b) => b?.type === "text").map((/** @type {any} */ b) => b.text).join("\n"));
/** Messages without their cache breakpoints, which each request places on its own newest messages. @param {any[]} messages */
const unmarked = (messages) => JSON.parse(JSON.stringify(messages, (k, v) => (k === "cache_control" ? undefined : v)));
/** @param {any} m */
const resultsOf = (m) => (Array.isArray(m?.content) ? m.content.filter((/** @type {any} */ b) => b?.type === "tool_result").map((/** @type {any} */ b) => firstId(b.tool_use_id)) : []);

// (fails before: yes — the page's Retry posted the words alone, naming no turn)
test("the page's Retry and Continue on name the failed turn whose message they send again", () => {
  const app = appSource();
  const again = app.slice(app.indexOf("function sendAgain(chat, turn, o = {}) {"), app.indexOf("\n}\n", app.indexOf("function sendAgain(chat, turn, o = {}) {")));
  // A failed turn names itself; a row a card stopped names the failed turn it went on from, never its own guessed number.
  assert.match(again, /const n = Number\.isInteger\(turn\.continues\) \? turn\.continues : turn\.status === "error" && !turn\.askedAt \? Number\(turn\.n\) : NaN;/);
  assert.match(again, /const continues = Number\.isInteger\(n\) && n > 0 \? \{ continues: n \} : \{\};/);
  assert.match(again, /\{ \.\.\.o, \.\.\.overrules, \.\.\.continues, replaces: turn, \.\.\.sendsIn\(chat\) \}/);
  assert.match(app, /\.\.\.\(Number\.isInteger\(continues\) \? \{ continues \} : \{\}\),\n/, "the drawn row keeps the turn it names");
  assert.match(app, /const opts = \{[^\n]*\.\.\.\(Number\.isInteger\(continues\) \? \{ continues \} : \{\}\) \};/, "and so does a send that waits");
  assert.match(app, /onRetry: \(chat, turn\) => \{[\s\S]*?return sendAsked\(chat, turn\);/, "Retry sends through sendAsked, which sends through sendAgain");
  assert.match(app, /const sending = sendAgain\(chat, turn, \{ why \}\);/, "and Continue on");
  assert.match(app, /thread: !!brief,\s+continues,/, "sendMessage hands it to postTurn");
  const api = readFileSync("src/ui/harness/lib/api.js", "utf8");
  assert.match(api, /\.\.\.\(Number\.isInteger\(continues\) \? \{ continues \} : \{\}\),/, "postTurn puts it in the turn's body");
});

describe("Retry of a failed loop turn", () => {
  /** @type {string} */ let folder;
  /** @type {any} */ let up;
  /** @type {any} */ let shim;
  /** The limits each chat (its first message) has met: each wall once. @type {Set<string>} */
  const walls = new Set();
  const LIMIT = () => ({ status: 429, json: { type: "error", error: { type: "rate_limit_error", message: `Claude AI usage limit reached|${Math.floor(Date.now() / 1000) + 3600}` } } });
  before(async () => {
    folder = scratchDir("filament-retry-");
    writeFileSync(join(folder, "a.txt"), "alpha\n");
    writeFileSync(join(folder, "b.txt"), "beta\n");
    up = await fakeUpstream(async (/** @type {any} */ call) => {
      const messages = call.body?.messages || [];
      const blocks = (/** @type {any[]} */ b, stop = "end_turn") => anthropicReply("", { model: call.body?.model || "m-1", stop, blocks: b, usage: { input_tokens: 5, output_tokens: 3 } });
      const say = (/** @type {string} */ text) => blocks([{ type: "text", text }]);
      const use = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input) => blocks([{ type: "tool_use", id, name, input }], "tool_use");
      const read = (/** @type {string} */ id, /** @type {string} */ file) => use(id, "read", { path: join(folder, file) });
      if (!call.body?.tools?.length) return say("A title");
      const asked = textOf(messages.find((/** @type {any} */ m) => m?.role === "user"));
      /** The limit, where this chat has not met this wall yet. @param {string} wall */
      const meets = (wall) => !walls.has(`${asked}|${wall}`) && !!walls.add(`${asked}|${wall}`);
      const done = resultsOf(messages.at(-1));
      const said = textOf(messages.at(-1));
      // Read both: a.txt, b.txt, the limit once, the answer.
      if (done.includes("toolu_b")) return meets("b") ? LIMIT() : say("READ BOTH");
      if (done.includes("toolu_a")) return read("toolu_b", "b.txt");
      // Read three: a.txt, b.txt, the limit once, a.txt again, the limit again, the answer.
      if (done.includes("toolu_3c")) return meets("3c") ? LIMIT() : say("READ ALL");
      if (done.includes("toolu_3b")) return meets("3b") ? LIMIT() : read("toolu_3c", "a.txt");
      if (done.includes("toolu_3a")) return read("toolu_3b", "b.txt");
      // Write c.txt, read a.txt, the limit once, the answer — and the read-back the turn's end asks for.
      if (done.includes("toolu_r")) return meets("r") ? LIMIT() : say("WROTE IT");
      if (done.includes("toolu_w")) return read("toolu_r", "a.txt");
      if (/Read these files back/.test(said)) return say("CHECKED");
      // Think, then read both: each round's reply opens with signed thinking.
      if (done.includes("toolu_tb")) return meets("tb") ? LIMIT() : say("THOUGHT BOTH");
      if (done.includes("toolu_ta")) return blocks([{ type: "thinking", thinking: "Then b.", signature: "sig-b" }, { type: "tool_use", id: "toolu_tb", name: "read", input: { path: join(folder, "b.txt") } }], "tool_use");
      if (/^think, then read both/m.test(said)) return blocks([{ type: "thinking", thinking: "First a.", signature: "sig-a" }, { type: "tool_use", id: "toolu_ta", name: "read", input: { path: join(folder, "a.txt") } }], "tool_use");
      // Write d.txt, read a.txt, the limit once, the answer.
      if (done.includes("toolu_rd")) return meets("rd") ? LIMIT() : say("WROTE D");
      if (done.includes("toolu_wd")) return read("toolu_rd", "a.txt");
      if (/^write d\.txt/m.test(said)) return use("toolu_wd", "write", { path: "d.txt", content: "delta\n" });
      // Build it: a command the chat's mode asks for, then the limit once, the answer.
      if (done.includes("toolu_bash")) return meets("bash") ? LIMIT() : say("BUILT");
      if (/^build it/m.test(said)) return use("toolu_bash", "bash", { command: `node -e "console.log('built')"` });
      // Read a, then a reply its provider declines.
      if (done.includes("toolu_ref")) return { status: 200, json: { ...say("Not this").json, stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber", explanation: "This request touches on exploit development." } } };
      if (/^read a, then refuse/m.test(said)) return read("toolu_ref", "a.txt");
      // Read a alone, the answer.
      if (done.includes("toolu_one")) return say("READ A");
      if (/^read both files/m.test(said)) return read("toolu_a", "a.txt");
      if (/^read three files/m.test(said)) return read("toolu_3a", "a.txt");
      if (/^write c\.txt/m.test(said)) return use("toolu_w", "write", { path: "c.txt", content: "gamma\n" });
      if (/^read a alone/m.test(said)) return read("toolu_one", "a.txt");
      return say("NOTHING MORE");
    });
    shim = await startApp({
      memory: true,
      configure: (/** @type {any} */ cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [folder], readerModel: "" };
        cfg.memory.autopilot = { enabled: false };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(folder);
  });
  /** @param {string} id */
  const at = (id) => `/api/sessions/${encodeURIComponent(id)}`;
  /** The loop's own requests (those that offer tools) since `mark`. @param {number} mark */
  const loopCalls = (mark) => up.received.slice(mark).filter((/** @type {any} */ c) => c.body?.tools?.length);
  /** A send the chat takes once the failed turn's request has let go of it. @param {string} id @param {any} body */
  const send = (id, body) =>
    until(async () => {
      const r = await shim.api(`${at(id)}/turns`, { method: "POST", body: { stream: false, ...body } });
      return r.status === 409 ? null : r;
    }, "the chat to take the message", { timeoutMs: 30_000 });
  /** A new chat in `cwd` (the folder, else), under `settings`. @param {any} [settings] @param {string} [cwd] */
  const newChat = async (settings = null, cwd = folder) => String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd, model: "m-1", ...(settings ? { settings } : {}) } })).json()).id);
  /** The transcript's newest turn. @param {string} id */
  const newestRow = async (id) => (await (await shim.api(`${at(id)}/transcript`)).json()).turns.at(-1);
  /**
   * A turn that did two rounds of work and failed on the account's limit asking for its third: in a new chat, or in
   * `id`'s, under `settings`.
   * @param {string} words @param {{ id?: string | null, settings?: any, cwd?: string }} [o]
   */
  const failedAfterWork = async (words, { id = null, settings = null, cwd = folder } = {}) => {
    id ||= await newChat(settings, cwd);
    const mark = up.received.length;
    const r = await shim.api(`${at(id)}/turns`, { method: "POST", body: { content: words, stream: false } });
    assert.equal(r.status, 502, await r.clone().text());
    const calls = loopCalls(mark);
    assert.equal(calls.length, 3, "two rounds of work, then the request that failed");
    const tr = await (await shim.api(`${at(id)}/transcript`)).json();
    const row = tr.turns.at(-1);
    assert.ok(row?.failed, "the turn failed");
    assert.equal(row.work.length, 4, "its two rounds are kept");
    return { id, n: Number(row.n), failedRequest: calls.at(-1).body };
  };

  // (fails before: yes — the owner's of 11-26: the Retry's request held the message, both reads, Filament's line on the
  // failure and the message again, so the model read it twice and started over)
  test("Retry goes on from the failed try's last finished round: no round redone, the message sent once, the failed request asked again", async () => {
    const words = "read both files, then say so";
    const { id, n, failedRequest } = await failedAfterWork(words);
    const mark = up.received.length;
    const r = await send(id, { content: words, continues: n });
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(r.headers.get("x-filament-goes-on"), String(n), "its head says it went on in the failed turn's row");
    const calls = loopCalls(mark);
    assert.equal(calls.length, 1, "one request: the one that failed, asked again — no read done twice");
    const asked = calls[0].body;
    assert.equal(asked.messages.filter((/** @type {any} */ m) => m.role === "user" && textOf(m).includes(words)).length, 1, "the message is sent once");
    assert.ok(!JSON.stringify(asked.messages).includes("[this turn failed"), "no line on the failure: the turn goes on");
    assert.deepEqual(resultsOf(asked.messages.at(-1)), ["toolu_b"], "it ends with the second read's result");
    assert.deepEqual(asked.messages, failedRequest.messages, "the request that failed, byte for byte: what the provider cached of the try still holds");
    const rec = await shim.record(String(r.headers.get("x-filament-request-id")));
    assert.ok(JSON.stringify(rec).includes("past round 2"), "its rounds are numbered after the try's two");
    const tr = await (await shim.api(`${at(id)}/transcript`)).json();
    assert.equal(tr.turns.length, 1, "one turn: the try's row went on");
    const row = tr.turns[0];
    assert.equal(row.failed ?? null, null, "the turn no longer stands failed");
    assert.equal(row.work.length, 4, "its work is the try's two rounds");
    assert.equal(textOf(row.final), "READ BOTH");
    // The next message's history is the turn as its requests sent it, its reply after it.
    const next = up.received.length;
    const r2 = await send(id, { content: "anything else?" });
    assert.equal(r2.status, 200, await r2.clone().text());
    const then = loopCalls(next)[0].body.messages;
    assert.deepEqual(unmarked(then.slice(0, asked.messages.length)), unmarked(asked.messages), "the next turn's history opens with the bytes the continued turn sent");
    assert.equal(textOf(then[asked.messages.length]), "READ BOTH");
  });

  // (fails before: yes — the harness article audit of 12-10: a reply its provider declined ended the turn done with no
  // word of why, and a Retry of such a turn would go on into the same refusal)
  test("a reply its provider declines fails the turn in its words; a Retry sends the message again, the try left out", async () => {
    const words = "read a, then refuse";
    const id = await newChat();
    const r = await shim.api(`${at(id)}/turns`, { method: "POST", body: { content: words, stream: false } });
    await r.text();
    const row = await newestRow(id);
    assert.ok(row?.failed, `the turn failed: ${JSON.stringify(row)}`);
    assert.match(JSON.stringify(row.failed), /declined to answer \(cyber\): This request touches on exploit development\./);
    const mark = up.received.length;
    const again = await send(id, { content: words, continues: Number(row.n) });
    // The message meets the same refusal: its turn fails again, as the first did.
    assert.equal(again.status, 502, await again.clone().text());
    assert.equal(again.headers.get("x-filament-goes-on"), null, "it goes on in no row");
    const asked = loopCalls(mark)[0].body.messages;
    assert.ok(!JSON.stringify(asked).includes("toolu_ref"), "the refused try's work is left out");
    assert.equal(textOf(asked.at(-1)).includes(words), true, "the message is sent again");
  });

  test("a send that names another turn than the failed one goes as a message again after it", async () => {
    const words = "read both files, then report";
    const { id, n } = await failedAfterWork(words);
    const mark = up.received.length;
    const r = await send(id, { content: words, continues: n + 1 });
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(r.headers.get("x-filament-goes-on"), null, "its head names no row it went on in");
    const asked = loopCalls(mark)[0].body;
    assert.ok(JSON.stringify(asked.messages).includes("[this turn failed"), "the try, with Filament's line on its failure");
    assert.equal(textOf(asked.messages.at(-1)).includes(words), true, "the message again, after it");
  });

  // (fails before: yes — the try's message went again without what its start said on it, the files it had read that
  // changed since: other bytes than the provider cached, and the news unsaid)
  test("the try's message goes on with what its start said on it, as the try sent it", async () => {
    const id = await newChat();
    const first = await send(id, { content: "read a alone, then say so" });
    assert.equal(first.status, 200, await first.clone().text());
    writeFileSync(join(folder, "a.txt"), "alpha, changed since\n");
    const words = "read both files, then tell me";
    const { n, failedRequest } = await failedAfterWork(words, { id });
    assert.equal(n, 2);
    const tried = failedRequest.messages.findLast((/** @type {any} */ m) => m.role === "user" && textOf(m).includes(words));
    assert.match(textOf(tried), /a\.txt/, "the try's start said a.txt changed since it was read");
    const mark = up.received.length;
    const r = await send(id, { content: words, continues: n });
    assert.equal(r.status, 200, await r.clone().text());
    const calls = loopCalls(mark);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.messages, failedRequest.messages, "the request that failed, its message as the try's start left it");
    assert.equal(textOf((await newestRow(id)).final), "READ BOTH");
  });

  // (fails before: yes — the turn that went on started with nothing it had written, so its end asked for no read-back)
  test("what the try did goes on with the turn: a file it wrote and never read back is asked for at its end", async () => {
    const words = "write c.txt, then read a.txt";
    const { id, n } = await failedAfterWork(words, { settings: { loop: { verify: { readBackBeforeDone: true } } } });
    const mark = up.received.length;
    const r = await send(id, { content: words, continues: n });
    assert.equal(r.status, 200, await r.clone().text());
    const calls = loopCalls(mark);
    assert.equal(calls.length, 2, "the request that failed, then the turn's end sent back for the read-back");
    assert.match(textOf(calls[1].body.messages.at(-1)), /Read these files back before you finish and confirm they are as intended: c\.txt/);
  });

  // (fails before: yes — the try was taken from the composition, which leaves earlier turns' thinking out: the request
  // asked again lost the replies' signed thinking, which the provider wants back on a call it answers)
  test("the try's work goes on as its requests sent it: its replies' signed thinking kept", async () => {
    const words = "think, then read both";
    const { id, n, failedRequest } = await failedAfterWork(words);
    const thought = failedRequest.messages.filter((/** @type {any} */ m) => m.role === "assistant" && Array.isArray(m.content) && m.content.some((/** @type {any} */ b) => b?.type === "thinking"));
    assert.equal(thought.length, 2, "the failed request carried both replies' thinking");
    const mark = up.received.length;
    const r = await send(id, { content: words, continues: n });
    assert.equal(r.status, 200, await r.clone().text());
    const calls = loopCalls(mark);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.messages, failedRequest.messages, "the request that failed, its thinking with it");
  });

  // (fails before: yes — the turn went on as if its write stood, and heard that its files were put back only at the
  // next turn)
  test("a try whose files were undone is sent again as its message, with the word that they were", async () => {
    // Files are put back in a git checkout.
    const repo = join(folder, "repo");
    mkdirSync(repo);
    const git = (/** @type {string[]} */ args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" }, windowsHide: true });
    git(["init", "-q", "-b", "main"]);
    git(["config", "core.autocrlf", "false"]);
    writeFileSync(join(repo, "notes.txt"), "hello\n");
    git(["add", "."]);
    git(["commit", "-q", "-m", "init"]);
    const words = "write d.txt, then read a.txt";
    const { id, n } = await failedAfterWork(words, { cwd: repo });
    assert.equal(readFileSync(join(repo, "d.txt"), "utf8"), "delta\n", "the try wrote d.txt");
    const back = await shim.api(`${at(id)}/rewind`, { method: "POST", body: { turn: n, what: "files" } });
    assert.equal(back.status, 200, await back.clone().text());
    assert.equal(existsSync(join(repo, "d.txt")), false, "its write is put back");
    const mark = up.received.length;
    const r = await send(id, { content: words, continues: n });
    assert.equal(r.status, 200, await r.clone().text());
    const asked = loopCalls(mark)[0].body;
    assert.ok(JSON.stringify(asked.messages).includes("[this turn failed"), "the try, with Filament's line on its failure");
    const last = textOf(asked.messages.at(-1));
    assert.ok(last.includes(words), "the message again, after it");
    assert.ok(last.length > words.length, "the rewind's word with it");
  });

  // (fails before: yes — the row held both tries' work, and the turn went on with it as if it were one try's)
  test("a row that holds two tries is sent again as its message: the second try's request held the first", async () => {
    const words = "read three files, then tell me";
    const { id, n } = await failedAfterWork(words);
    // The same words again, as a message: the chat holds the try, Filament's line, the words; the row is the try's.
    const typed = await send(id, { content: words });
    assert.equal(typed.status, 502, await typed.clone().text());
    const row = await newestRow(id);
    assert.equal(Number(row.n), n, "the second try went on in the first's row");
    assert.equal(row.failed?.alone ?? null, null, "its work is no one try's");
    const mark = up.received.length;
    const r = await send(id, { content: words, continues: n });
    assert.equal(r.status, 200, await r.clone().text());
    const asked = loopCalls(mark)[0].body;
    assert.ok(JSON.stringify(asked.messages).includes("[this turn failed"), "the tries, with Filament's line on the failure");
    assert.ok(textOf(asked.messages.at(-1)).includes(words), "the message again, after them");
  });

  // (fails before: yes — the try that answered a pause went on after the asking turn drawn alone, its note and the
  // answer in a shape no request of it sent)
  test("a try that answered a pause is sent again as its message", async () => {
    const id = await newChat();
    const asked = await send(id, { content: "build it, then say so" });
    assert.equal(asked.status, 200, await asked.clone().text());
    assert.match(JSON.stringify(await asked.json()), /May I run this command\?/, "the command waits for the person's yes");
    const answered = await send(id, { content: "yes", allow: true });
    assert.equal(answered.status, 502, await answered.clone().text());
    const row = await newestRow(id);
    assert.ok(row.failed, "the turn that answered failed after running the command");
    const mark = up.received.length;
    const r = await send(id, { content: "yes", continues: Number(row.n) });
    assert.equal(r.status, 200, await r.clone().text());
    const again = loopCalls(mark)[0].body;
    assert.ok(JSON.stringify(again.messages).includes("[this turn failed"), "the try, with Filament's line on its failure");
  });

  test("a turn that goes on and fails again keeps each round once, and its Retry goes on from the newest", async () => {
    const words = "read three files, then say so";
    const { id, n } = await failedAfterWork(words);
    let mark = up.received.length;
    const again = await send(id, { content: words, continues: n });
    assert.equal(again.status, 502, await again.clone().text());
    let calls = loopCalls(mark);
    assert.equal(calls.length, 2, "the request that failed, asked again, then the next round's, which met the limit");
    const failedRequest = calls.at(-1).body;
    let row = await newestRow(id);
    assert.equal(Number(row.n), n, "the same turn");
    assert.equal(row.work.length, 6, "the try's two rounds and the third, each once");
    assert.equal(row.failed?.round, 3, "it failed asking for its fourth");
    mark = up.received.length;
    const last = await send(id, { content: words, continues: n });
    assert.equal(last.status, 200, await last.clone().text());
    calls = loopCalls(mark);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.messages, failedRequest.messages, "the request that failed the second time, asked again");
    const rec = await shim.record(String(last.headers.get("x-filament-request-id")));
    assert.ok(JSON.stringify(rec).includes("past round 3"));
    const tr = await (await shim.api(`${at(id)}/transcript`)).json();
    assert.equal(tr.turns.length, 1);
    row = tr.turns[0];
    assert.deepEqual([row.failed ?? null, row.work.length, textOf(row.final)], [null, 6, "READ ALL"]);
  });

  // (fails before: yes — the refusal was archived as the try's final, its row closed and marked Filament's own words, so
  // no Retry could go on from it)
  test("a Retry refused before it goes on leaves the try as it was, and the next Retry goes on from it", async () => {
    const words = "read both files, then answer";
    const place = join(folder, "gone");
    mkdirSync(place, { recursive: true });
    const { id, n, failedRequest } = await failedAfterWork(words, { cwd: place });
    await removeDirs(place);
    const refused = await send(id, { content: words, continues: n });
    assert.equal(refused.status, 200, await refused.clone().text());
    assert.match(textOf(await refused.json()), /The working folder does not exist on this machine/);
    let row = await newestRow(id);
    assert.equal(Number(row.n), n, "the same turn");
    assert.ok(row.failed, "the try still stands failed");
    assert.equal(row.work.length, 4, "its work as it was");
    assert.equal(row.final ?? null, null, "no refusal kept as its answer");
    mkdirSync(place, { recursive: true });
    const mark = up.received.length;
    const r = await send(id, { content: words, continues: n });
    assert.equal(r.status, 200, await r.clone().text());
    const calls = loopCalls(mark);
    assert.equal(calls.length, 1, "the request that failed, asked again");
    assert.deepEqual(calls[0].body.messages, failedRequest.messages);
    row = await newestRow(id);
    assert.deepEqual([row.failed ?? null, row.work.length, textOf(row.final)], [null, 4, "READ BOTH"]);
  });
});

// Memory knows a turn that goes on after its failed try: the try's message goes as its request sent it, memory's blocks
// on it placed again and nothing new, and what the try was shown is the turn's, judged by its reply.
const PORT = "The api server listens on port 8080 in development.";
const ASK = "which port does the api server listen on in development?";
/** A Claude Code request of chat `id` whose only message is `text`. @param {string} id @param {string} text */
const askOf = (id, text) => ({
  format: "anthropic",
  body: { model: "claude-x", max_tokens: 100, system: "You are Claude Code.\n<env>\nWorking directory: C:\\evals\nIs a git repo: yes\n</env>", messages: [{ role: "user", content: text }] },
  headers: { "user-agent": "claude-cli/2.1.258 (external, cli)", "x-session-id": id },
  model: "claude-x",
});

// (fails before: yes — the request that went on recorded nothing it was shown, and what the try was shown stayed unjudged)
test("a turn that goes on keeps its try's message as the try sent it, and its reply judges what the try was shown", () =>
  world({}, async (w) => {
    const other = await w.session("before").send("hello");
    const port = (await w.svc.brain.fileLearned({ projectId: other.prep.project, chainId: other.prep.chain, kind: "fact", text: PORT, importance: 0.7 })).id;
    const host = (await w.svc.brain.fileLearned({ projectId: other.prep.project, chainId: other.prep.chain, kind: "fact", text: "The api server binds to host 0.0.0.0 in development.", importance: 0.7 })).id;
    await w.settle();
    // The try: its request is shown both claims, its agent's memory search credits one, and it fails; no reply judges
    // it, and its texts are gone, as another request's showing clears them once the try's record ended.
    const tryReq = askOf("s1", ASK);
    const tried = await w.svc.prepare(w.svc.situate(tryReq), { requestId: "try-1", upstream: "anthropic" });
    assert.ok(tried.ids.includes(`i${port}`) && tried.ids.includes(`i${host}`), JSON.stringify(tried.ids));
    w.svc.archive.injections.creditShownIn(tried.chain, [`i${host}`]);
    w.svc.turnStopped({ id: "try-1", memory: { turnId: tried.turn } });
    w.svc.brain.lastTexts.delete("try-1");
    await w.svc.brain.fileLearned({ projectId: tried.project, chainId: other.prep.chain, kind: "fact", text: "The api server's development port is set in API_PORT.", importance: 0.7 });
    await w.settle();
    // The Retry that goes on with it.
    const goReq = askOf("s1", ASK);
    const sit = w.svc.situate(goReq);
    sit.goesOn = true;
    const trace = new MemoryTrace();
    const went = await withTrace(trace, () => w.svc.prepare(sit, { requestId: "goes-1", upstream: "anthropic" }));
    assert.equal(went.turn, tried.turn, "the try's row");
    assert.deepEqual([goReq.body.system, goReq.body.messages], [tryReq.body.system, tryReq.body.messages], "the try's request as it went");
    const steps = trace.steps.map((/** @type {any} */ s) => s.name);
    assert.ok(!steps.includes("related memory looked up") && !steps.includes("briefing built"), steps.join(", "));
    assert.ok(steps.includes("the turn goes on"), steps.join(", "));
    assert.deepEqual(went.ids, [...new Set(tried.ids)], "what the try was shown");
    assert.deepEqual(w.svc.archive.injections.forRequest("goes-1"), [], "nothing new shown");
    w.svc.afterReply({ chainId: went.chain, turnId: went.turn, requestId: "goes-1", finalMessage: { role: "assistant", content: [{ type: "text", text: PORT }] }, replyText: PORT, injectedIds: went.ids, outputChars: PORT.length });
    const shown = w.svc.archive.injections.forRequest("try-1");
    assert.ok(shown.length > 0 && shown.every((/** @type {any} */ r) => r.used !== null), JSON.stringify(shown));
    const verdicts = new Map(w.svc.archive.injections.ofTurn(tried.chain, tried.turn).flatMap((/** @type {any} */ s) => s.ids.map((/** @type {any} */ x) => [x.ref, x.used])));
    assert.equal(verdicts.get(`i${port}`), true, "the claim the reply bore out is used");
    assert.equal(verdicts.get(`i${host}`), true, "the use credited while the try ran stands");
  }));

describe("Retry of a failed loop turn, memory on", () => {
  /** @type {string} */ let folder;
  /** @type {any} */ let up;
  /** @type {any} */ let shim;
  let walled = false;
  before(async () => {
    folder = scratchDir("filament-retry-mem-");
    writeFileSync(join(folder, "a.txt"), "alpha\n");
    writeFileSync(join(folder, "b.txt"), "beta\n");
    up = await fakeUpstream(async (/** @type {any} */ call) => {
      const messages = call.body?.messages || [];
      const blocks = (/** @type {any[]} */ b, stop = "end_turn") => anthropicReply("", { model: call.body?.model || "m-1", stop, blocks: b, usage: { input_tokens: 5, output_tokens: 3 } });
      const read = (/** @type {string} */ id, /** @type {string} */ file) => blocks([{ type: "tool_use", id, name: "read", input: { path: join(folder, file) } }], "tool_use");
      if (!call.body?.tools?.length) return blocks([{ type: "text", text: "A title" }]);
      const done = resultsOf(messages.at(-1));
      // Read both: a.txt, b.txt, the limit once, the answer.
      if (done.includes("toolu_mb")) {
        if (walled) return blocks([{ type: "text", text: "READ BOTH" }]);
        walled = true;
        return { status: 429, json: { type: "error", error: { type: "rate_limit_error", message: `Claude AI usage limit reached|${Math.floor(Date.now() / 1000) + 3600}` } } };
      }
      if (done.includes("toolu_ma")) return read("toolu_mb", "b.txt");
      if (/^read both files/m.test(textOf(messages.at(-1)))) return read("toolu_ma", "a.txt");
      return blocks([{ type: "text", text: "NOTHING MORE" }]);
    });
    shim = await startApp({
      memory: true,
      configure: (/** @type {any} */ cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [folder], readerModel: "" };
        cfg.memory.autopilot = { enabled: true };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(folder);
  });

  // (fails before: yes — the Retry looked the try's message up again: the claim filed since rode it, and the request that
  // failed was not asked again as it went)
  test("a Retry that goes on looks nothing up for the try's message: a claim filed since rides the chat's next message", async () => {
    const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1" } })).json()).id);
    const at = `/api/sessions/${encodeURIComponent(id)}`;
    const words = "read both files on the api server's development port, then say so";
    let mark = up.received.length;
    const r = await shim.api(`${at}/turns`, { method: "POST", body: { content: words, stream: false } });
    assert.equal(r.status, 502, await r.clone().text());
    const failedRequest = up.received.slice(mark).filter((/** @type {any} */ c) => c.body?.tools?.length).at(-1).body;
    assert.ok(!JSON.stringify(failedRequest).includes("8080"), "memory knew nothing of the port as the try went");
    const n = Number((await (await shim.api(`${at}/transcript`)).json()).turns.at(-1).n);
    const said = await shim.api("/api/memory/remember", { method: "POST", body: { text: PORT, kind: "fact", project: projectIdOf(folder) } });
    assert.equal(said.status, 200, await said.clone().text());
    mark = up.received.length;
    const again = await until(async () => {
      const x = await shim.api(`${at}/turns`, { method: "POST", body: { content: words, continues: n, stream: false } });
      return x.status === 409 ? null : x;
    }, "the chat to take the Retry", { timeoutMs: 30_000 });
    assert.equal(again.status, 200, await again.clone().text());
    const calls = up.received.slice(mark).filter((/** @type {any} */ c) => c.body?.tools?.length);
    assert.equal(calls.length, 1, "the request that failed, asked again");
    assert.deepEqual(calls[0].body.messages, failedRequest.messages, "byte for byte");
    assert.deepEqual(unmarked([calls[0].body.system]), unmarked([failedRequest.system]), "its system prompt too");
    const rec = JSON.stringify(await shim.record(String(again.headers.get("x-filament-request-id"))));
    assert.ok(!rec.includes("related memory looked up"), "no lookup");
    assert.ok(rec.includes("the turn goes on after its failed try"), "memory says why");
    // The chat's next message is looked up as any is: the claim rides it.
    mark = up.received.length;
    const next = await shim.api(`${at}/turns`, { method: "POST", body: { content: ASK, stream: false } });
    assert.equal(next.status, 200, await next.clone().text());
    const asked = up.received.slice(mark).filter((/** @type {any} */ c) => c.body?.tools?.length)[0].body;
    assert.ok(JSON.stringify(asked).includes("8080"), "the claim rides the next message");
  });
});
