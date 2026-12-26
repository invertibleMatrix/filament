// @ts-check
// A coding agent's chat goes on on another machine by a switch's handoff, never by moving the agent's own session
// (Continue on another machine): a short chat goes whole; a long one takes along the one summary its agent writes from
// its warm cache before it leaves, which only the chat that leads its threads pays for; a cold one, and a thread, go
// folded with no model called. Every turn from before is read there, a summary that fails keeps no chat here, and one
// that comes back starts from what ran elsewhere, never from its agent's old session.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_ACP_AGENT, anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { removeDirs, until } from "./helpers/wait.js";
import { modelAway } from "../src/app/engine.js";
import { callAgentMemoryTool } from "../src/app/memory-tools.js";

const SUMMARY_ASK = "[Filament: this conversation has reached its compaction line.";
const HOUR = 3_600_000;
/** A turn whose agent reads some 50,000 tokens: past the instant line whole, a line of it folded. @param {string} name */
const long = (name) => `Read the ${name} log. ~reads 200000 ~holds 60000`;

describe("a coding agent's chat on another machine", () => {
  const root = mkdtempSync(join(tmpdir(), "filament-move-handoff-"));
  const dirs = [root];
  const seal = randomBytes(32);
  /** @type {any} */
  let shim;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  let side = "", packs = 0;
  const folder = (/** @type {string} */ of) => join(root, of, "game");
  /** The prompts the agent of this machine had, in order. @returns {string[]} */
  const prompts = (of = side) => (existsSync(join(root, `${of}.jsonl`)) ? readFileSync(join(root, `${of}.jsonl`), "utf8").trim().split("\n").filter(Boolean).map((l) => String(JSON.parse(l).prompt)) : []);
  const summaries = (of = side) => prompts(of).filter((p) => p.startsWith(SUMMARY_ASK)).length;
  const archive = () => /** @type {import("../src/services/memory/archive.js").Archive} */ (shim.app.memory.archive);
  /** This computer as the machine \`name\`, its agent's sessions and prompts its own. @param {string} name @param {{ dataDir?: string, env?: Record<string, string> }} [o] */
  const begin = async (name, { dataDir, env = {} } = {}) => {
    await shim?.stop();
    side = name;
    mkdirSync(folder(name), { recursive: true });
    shim = await startApp({
      memory: true, keep: true, ...(dataDir && { dataDir }),
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true },
          { id: "ag", name: "Agent", type: "acp", acp: { command: NODE, args: [FAKE_ACP_AGENT], env: { FAKE_ACP_LOG: join(root, `${name}.jsonl`), FAKE_ACP_SAVED_DIR: join(root, `${name}-saved`), ...env }, cwdDefault: folder(name), permissions: "allow-all", hints: false } },
        ];
        cfg.routes = [{ match: "ag/*", upstream: "ag", upstreamModel: "{1}", enabled: true }, { match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.autopilot = { enabled: false };
      },
    });
    if (!dataDir) dirs.push(shim.dataDir);
    return shim.dataDir;
  };
  const post = async (/** @type {string} */ path, /** @type {any} */ body) => {
    const r = await shim.api(path, { method: "POST", body });
    const text = await r.text();
    assert.ok(r.status < 300, `${path}: ${text}`);
    return text.startsWith("{") ? JSON.parse(text) : text;
  };
  const send = (/** @type {string} */ id, /** @type {string} */ content, o = {}) => post(`/api/sessions/${id}/turns`, { content, stream: false, ...o });
  const chat = async (/** @type {string[]} */ ...said) => {
    const { id } = await post("/api/sessions", { cwd: folder(side), model: "ag/fake-big", preset: "plain" });
    for (const s of said) await send(id, s);
    return String(id);
  };
  /** The chats go on on the machine \`to\`. @param {string[]} ids @param {string} to @param {Parameters<typeof begin>[1]} [o] */
  const carry = async (ids, to, o) => {
    const from = side, at = join(root, `staged-${++packs}`), out = join(root, `pack-${packs}`);
    await shim.app.chatPackages.pack(ids, { out, seal });
    await begin(to, o);
    await shim.app.chatPackages.stage({ from: out, seal, at });
    await shim.app.chatPackages.settle({ at, ids, transfer: `t${packs}`, projects: [archive().ensureProject(folder(to)).id], homes: [{ was: folder(from), now: folder(to) }],
      went: { at: 1, from: { name: `The ${from}`, system: "" }, to: { name: `The ${to}`, system: "" }, left: [] } });
  };
  /** The chat's newest turn: the form it carried, and why its session was fresh. @param {string} id */
  const newest = async (id) => {
    const turn = archive().turnBodies(id).at(-1);
    const notes = (await shim.record(String(turn?.requestIds?.at(-1) || "")))?.changes || [];
    return { form: turn?.meta?.composed?.form, why: notes.find((/** @type {string} */ n) => n.includes("starts a fresh agent session")) ?? JSON.stringify(notes) };
  };
  const cold = (/** @type {string} */ id) => {
    archive().db.prepare("UPDATE turns SET started_at = started_at - ?, ended_at = ended_at - ? WHERE chain_id = ?").run(3 * HOUR, 3 * HOUR, id);
    archive().updateMeta(id, (meta) => (meta.spend?.last ? Object.assign(meta, { spend: { ...meta.spend, last: { ...meta.spend.last, at: Number(meta.spend.last.at) - 3 * HOUR } } }) : meta), ["spend"]);
  };

  before(async () => {
    up = await fakeUpstream(async (call) => (call.kind === "anthropic" ? anthropicReply("A title", { model: "m-1" }) : undefined));
  });
  after(async () => {
    await shim?.stop();
    await up.close();
    await removeDirs(...dirs);
  });

  test("a short chat goes whole, with no model called for it", async () => {
    await begin("pc1");
    const id = await chat("one: the boss is a crab", "two: it leaks");
    assert.deepEqual(await shim.app.sessions.leavingOf(id), { summary: null, form: "plain", switches: false });
    assert.deepEqual(await shim.app.sessions.summaryToLeave(id), { made: false, words: null });
    await carry([id], "mac1");
    await send(id, "three: go on");
    const [first, ...more] = prompts();
    assert.deepEqual([more, summaries("pc1")], [[], 0]);
    assert.ok(first.includes("one: the boss is a crab") && first.includes("echo(2): two: it leaks") && first.includes("three: go on"), first);
    assert.match(first, /continued this chat on another machine\. It ran on The pc1 and runs on The mac1 now/);
    const { form, why } = await newest(id);
    assert.equal(form, "plain");
    assert.match(why, /the chat came from The pc1, and Agent has no session of it here, so this turn starts a fresh agent session .* \(a chat within the instant line goes whole to another machine\)/);
    // It goes on in the session it has there now, told nothing twice.
    await send(id, "four");
    assert.equal(prompts().length, 2);
    assert.ok(!prompts()[1].includes("another machine") && !prompts()[1].includes("one: the boss"));
  });

  test("a long chat with a warm cache takes one summary along, its threads none, and every turn is read there", async () => {
    await begin("pc2");
    const lead = await chat(long("alpha"), "What leaks? ~holds 61000");
    const threads = [];
    for (const title of ["First", "Second"]) {
      const { started } = await post(`/api/sessions/${lead}/threads`, { title, brief: "Wait for the log." });
      await until(() => archive().getTurns(started.id).at(-1)?.ended_at && !archive().metaOf(started.id, ["threadStart"])?.threadStart, `${title}'s first turn`);
      await send(started.id, long(title));
      threads.push(String(started.id));
    }
    const { summary, form } = await shim.app.sessions.leavingOf(lead);
    assert.deepEqual([summary?.by, summary?.cache?.state, form], ["Agent", "warm", null], "said before anything is paid for");
    assert.equal(summaries(), 0);
    assert.deepEqual(await shim.app.sessions.summaryToLeave(lead), { made: true, words: "Agent wrote a summary of the chat for it to go on from" });
    assert.equal(summaries(), 1);
    await carry([lead, ...threads], "mac2");
    await send(lead, "Go on.");
    const [first] = prompts();
    assert.match(first, /The session heard: /);
    assert.ok(!first.includes("### User\nRead the alpha log.") && !first.includes("lorem ipsum"), "the turns under it are not sent again");
    const read = await callAgentMemoryTool(shim.app.memory, "filament_recall", { turn: 1 }, { cwd: folder("mac2"), upstream: "ag", chain: lead, turn: null });
    assert.match(read, /Read the alpha log\.[^]*lorem ipsum/);
    await send(threads[0], "Go on.");
    assert.equal((await newest(threads[0])).form, "fold");
    assert.deepEqual([summaries("pc2"), summaries("mac2")], [1, 0], "one summary for the family");
  });

  test("a long chat whose cache went cold goes folded, with no model called here or there", async () => {
    await begin("pc3");
    const id = await chat(long("beta"), "What leaks? ~holds 61000");
    cold(id);
    assert.deepEqual(await shim.app.sessions.leavingOf(id), { summary: null, form: "fold", switches: false });
    assert.deepEqual(await shim.app.sessions.summaryToLeave(id), { made: false, words: null });
    await carry([id], "mac3");
    await send(id, "Go on.");
    const { form, why } = await newest(id);
    assert.equal(form, "fold");
    assert.match(why, /a longer chat starts from Folded on another machine/);
    assert.deepEqual([summaries("pc3"), summaries("mac3"), prompts().length], [0, 0, 1]);
  });

  test("a move that is stopped stops its summary, whatever it is at", async () => {
    // The agent would write it only once the gate is there: it never is.
    await begin("pc9", { env: { FAKE_ACP_SUMMARY_GATE: join(folder("pc9"), "never") } });
    const id = await chat(long("delta"), "What leaks? ~holds 61000");
    const was = archive().getCompactions(id).length;
    const begun = () => shim.app.sessions.compactionsNow().some((/** @type {any} */ c) => c.chainId === id);
    for (const by of [null, () => true, begun]) {
      const stop = new AbortController();
      const made = shim.app.sessions.summaryToLeave(id, stop.signal);
      if (by) await until(by, "the summary at that point");
      stop.abort();
      assert.equal((await made).made, false);
    }
    assert.equal(archive().getCompactions(id).length, was);
  });

  test("a summary that fails never keeps the chat here", async () => {
    await begin("pc4", { env: { FAKE_ACP_SUMMARY_FAIL: "1" } });
    const id = await chat(long("gamma"), "What leaks? ~holds 61000");
    const { made, words } = await shim.app.sessions.summaryToLeave(id);
    assert.equal(made, false);
    assert.match(String(words), /^no summary was written \(.+\): the chat goes without it$/);
    await carry([id], "mac4");
    await send(id, "Go on.");
    assert.equal((await newest(id)).form, "fold");
  });

  test("a chat on a session its agent had here goes on on the model alone", async () => {
    await begin("pc7");
    const id = await chat("one: the boss is a crab");
    archive().setChainSettings(id, { ...archive().chainSettings(id), model: { name: "ag/fake-big#3716601d" } });
    await carry([id], "mac7");
    assert.equal(archive().chainSettings(id).model?.name, "ag/fake-big");
    assert.doesNotMatch(JSON.stringify(await send(id, "two: it leaks")), /No ag session matches/);
  });

  test("a provider's own name with a # in it stays whole", () => {
    const cfg = { upstreams: [{ id: "fw", type: "openai", enabled: true }, { id: "ag", type: "acp", enabled: true, acp: { command: NODE } }],
      routes: [{ match: "fw/*", upstream: "fw", upstreamModel: "{1}", enabled: true }, { match: "ag/*", upstream: "ag", upstreamModel: "{1}", enabled: true }] };
    const own = "fw/accounts/a/models/llama#accounts/a/deployments/d1";
    assert.deepEqual([own, "ag/big#3716601d@plan", "ag/big", "none"].map((n) => modelAway(cfg, n)), [own, "ag/big@plan", "ag/big", "none"]);
  });

  test("a switch not made yet is made there: no form of it is promised here", async () => {
    await begin("pc8");
    const { id } = await post("/api/sessions", { cwd: folder("pc8"), model: "m-1", preset: "plain" });
    await send(id, "one: the boss is a crab");
    archive().setChainSettings(id, { ...archive().chainSettings(id), model: { name: "ag/fake-big" } });
    assert.deepEqual(await shim.app.sessions.leavingOf(id), { summary: null, form: null, switches: true });
  });

  test("a chat told to go whole goes in the fullest form that fits, as its sheet says", async () => {
    await begin("pc14");
    const id = await chat(long("zeta"), "What leaks? ~holds 61000");
    cold(id);
    const own = archive().chainSettings(id);
    archive().setChainSettings(id, { ...own, context: { ...own.context, carry: "plain", compaction: { thresholdPercent: 20 } } });
    const { form } = await shim.app.sessions.leavingOf(id);
    await carry([id], "mac14");
    await send(id, "Go on.");
    assert.deepEqual([form, (await newest(id)).form, summaries("mac14")], ["fold", "fold", 0]);
  });

  test("a turn that failed here and is sent again there leaves a session the next one goes on in", async () => {
    await begin("pc9");
    const id = await chat("one: the boss is a crab");
    const failing = async () => assert.equal((await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "~failonce b9", stream: false } })).status >= 400, true);
    await failing();
    await carry([id], "mac9");
    await failing(); // the agent's process there fails it once too
    await send(id, "~failonce b9");
    assert.equal(archive().turnBodies(id).length, 2, "each try went on in the turn's row");
    const before = prompts().length;
    await send(id, "three: go on");
    assert.deepEqual(prompts().slice(before).map((p) => p.includes("one: the boss")), [false]);
  });

  test("a first turn stopped before its agent's session is up leaves the next one to start as the chat came", async () => {
    await begin("pc10");
    const id = await chat(long("delta"), "What leaks? ~holds 61000");
    cold(id);
    await carry([id], "mac10", { env: { FAKE_ACP_SLOW_NEW_MS: "1500" } });
    const going = shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "Go on.", stream: false } });
    await until(() => archive().turnBodies(id).length === 3, "the turn begun");
    await post(`/api/sessions/${id}/stop`, {});
    await going;
    await until(() => archive().turnBodies(id).at(-1)?.endedAt != null, "the turn stopped");
    await send(id, "Now go on.");
    assert.equal((await newest(id)).form, "fold");
  });

  test("its first turn there rewound, it starts as it came", async () => {
    await begin("pc11");
    const id = await chat(long("epsilon"), "What leaks? ~holds 61000");
    cold(id);
    await carry([id], "mac11");
    await send(id, "Go on.");
    shim.app.memory.markRewound(id, { from: 3, by: "harness", what: "conversation" });
    await send(id, "Go on another way.");
    assert.equal((await newest(id)).form, "fold");
    assert.ok(!prompts().at(-1)?.includes("Go on.\n"));
  });

  test("a turn a crash cut off here is still read there, whatever the clocks say", async () => {
    await begin("pc12");
    const id = await chat("one: the boss is a crab");
    const { turnId } = archive().beginTurn(id, { requestId: "cut", model: "ag/fake-big", upstream: "ag", userMessage: { role: "user", content: [{ type: "text", text: "two: it leaks" }] }, running: true, startedAt: Date.now() + HOUR });
    assert.ok(turnId);
    await carry([id], "mac12");
    await send(id, "three: go on");
    const [first] = prompts();
    assert.ok(first.includes("one: the boss is a crab") && first.includes("two: it leaks") && first.includes("turn cut off before its reply"), first);
  });

  test("a chat whose only turn failed goes on there from what it did", async () => {
    await begin("pc13");
    const { id } = await post("/api/sessions", { cwd: folder("pc13"), model: "ag/fake-big", preset: "plain" });
    await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "~failonce b13 read the log", stream: false } });
    await carry([id], "mac13");
    // The agent's process there fails those words once too, in another chat.
    const { id: beside } = await post("/api/sessions", { cwd: folder("mac13"), model: "ag/fake-big", preset: "plain" });
    await shim.api(`/api/sessions/${beside}/turns`, { method: "POST", body: { content: "~failonce b13", stream: false } });
    await send(id, "Go on.");
    assert.match((await newest(id)).why, /the chat came from The pc13, and Agent has no session of it here.*\(a chat within the instant line goes whole to another machine\)/);
    const last = String(prompts().at(-1));
    assert.ok(last.includes("~failonce b13 read the log") && last.includes("half done"), last);
  });

  test("a chat that comes back starts from what ran elsewhere, not from its agent's old session", async () => {
    const env = { FAKE_ACP_SESSION_CAPS: "resume" };
    const dataDir = await begin("pc5", { env });
    const id = await chat("one: the boss is a crab");
    await carry([id], "mac5");
    await send(id, "two: it is a lobster now");
    // The machine it left has let go of the chat, its agent's session of it still kept.
    const out = join(root, "back"), at = join(root, "back-staged");
    await shim.app.chatPackages.pack([id], { out, seal });
    await begin("pc5", { dataDir, env });
    archive().deleteChain(id);
    await shim.app.chatPackages.stage({ from: out, seal, at });
    await shim.app.chatPackages.settle({ at, ids: [id], transfer: "back", projects: [archive().ensureProject(folder("pc5")).id], homes: [{ was: folder("mac5"), now: folder("pc5") }],
      went: { at: 2, from: { name: "The mac5", system: "" }, to: { name: "The pc5", system: "" }, left: [] } });
    await send(id, "three: which is it?");
    const last = prompts().at(-1);
    assert.ok(last?.includes("two: it is a lobster now") && last.includes("one: the boss is a crab"), last);
    assert.match(String(last), /It ran on The mac5 and runs on The pc5 now/);
  });

  test("once it has gone, its agent's session here is let go of", async () => {
    await begin("pc6");
    const id = await chat("one: the boss is a crab");
    await send(id, "two");
    assert.ok(!prompts().at(-1)?.includes("one: the boss"), "it went on in its session");
    shim.app.sessions.forgetAgentsOf(id);
    await send(id, "three", { sendAsIs: true });
    assert.ok(prompts().at(-1)?.includes("one: the boss is a crab"), "a fresh one starts from the chat's copy");
  });
});
