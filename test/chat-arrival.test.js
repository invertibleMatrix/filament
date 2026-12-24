// @ts-check
// A chat that comes from another machine arrives whole and at rest (Continue on another machine): its task graph, what
// is kept behind it, its goal and its flows read there as they read here, and nothing it is owed — a report, a come-back
// that came on the way, a goal's round — starts a turn, not as it arrives nor after a restart there. The person's first
// message in it, or in a chat that came with it, sets it going again, and carries what waited; those that came with it are
// woken for what they are owed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { CAME_HERE } from "../src/app/sessions/service.js";
import { newGoal } from "../src/services/memory/goal.js";

const REPORT = "[Filament: sub-agent sa_owed1 (\"Audit\") reported:]\n\nSUB REPORT: the folder is clean.";
const sleepMs = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

test("a chat that came from another machine is whole there and at rest, through a restart, until the person goes on with it", async () => {
  /** Every request the model had, but the names' own. @type {string[]} */
  const asked = [];
  const up = await fakeUpstream(async (call) => {
    if (call.kind !== "anthropic") return undefined;
    const last = JSON.stringify((call.body?.messages || []).at(-1)?.content ?? "");
    asked.push(last);
    if (!call.body?.tools?.length) return anthropicReply("A title", { model: "m-1" });
    const round = /goal round (\d+) of \d+/.exec(last);
    if (round) return anthropicReply(`Round ${round[1]}: the parser ships.\n\n[goal: done]`, { model: "m-1" });
    return anthropicReply("OK.", { model: "m-1" });
  });
  const root = mkdtempSync(join(tmpdir(), "filament-arrival-"));
  const [was, now] = [join(root, "here", "game"), join(root, "there", "game")];
  for (const dir of [was, now]) mkdirSync(dir, { recursive: true });
  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "auto", roots: [root], readerModel: "" };
    cfg.memory.autopilot = { enabled: false };
  };
  const overrides = { owedStaggerMs: 20 };
  const seal = randomBytes(32);
  const at = (/** @type {string} */ name) => join(root, name);
  let shim = await startApp({ memory: true, keep: true, configure, overrides });
  const send = async (/** @type {string} */ id, /** @type {string} */ content) => {
    const r = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
  };
  const turns = async (/** @type {string} */ id) => /** @type {any} */ (await (await shim.api(`/api/sessions/${id}/transcript`)).json()).turns;
  const shown = (/** @type {string} */ id) => /** @type {any} */ (shim.app.graphs.apply(id, { action: "show" })).text;
  const archive = () => /** @type {import("../src/services/memory/archive.js").Archive} */ (shim.app.memory.archive);
  const graphOf = (/** @type {string} */ id) => archive().metaOf(id, ["graph"])?.graph;
  const dirs = [root];
  try {
    dirs.push(shim.dataDir);
    const lead = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: was, model: "m-1", preset: "plain" } })).json()).id);
    await send(lead, "hello");
    const thread = async (/** @type {string} */ title) => {
      const { started } = /** @type {any} */ (await (await shim.api(`/api/sessions/${lead}/threads`, { method: "POST", body: { title, brief: "hello" } })).json());
      await until(() => archive().getTurns(started.id).at(-1)?.ended_at && !archive().metaOf(started.id, ["threadStart"])?.threadStart, `${title}'s first turn`);
      return String(started.id);
    };
    const [other, driver] = [await thread("Audit it"), await thread("Drive it")];
    const family = [lead, other, driver];
    // The lead: a graph with a card that would have answered itself, a goal whose round is owed, a come-back that comes
    // while it is on its way, a report that would wake it, and a flow that worked in its folder.
    const graphs = shim.app.graphs;
    assert.ok(graphs.apply(lead, { action: "add", goal: "Ship the lexer", tasks: [{ id: "t1", name: "Write the lexer" }, { id: "t2", name: "Test it", needs: ["t1"] }] }).ok);
    assert.ok(graphs.apply(lead, { action: "start", ids: ["t1"] }).ok);
    const offer = { ids: ["t1"], at: Date.now(), turn: 1, model: null, until: Date.now() + 60_000, onTimeout: "accept" };
    archive().mergeMeta(lead, { graph: { ...graphOf(lead), offer } });
    /** @type {any} */ (shim.app).memory.setGoal(lead, { ...newGoal("the parser ships", { now: Date.now() }), status: "active", slice: "Test the parser", acceptedAt: Date.now(), drive: { on: true, round: 1, cap: 20, halted: null } });
    const queue = [/** @type {any} */ ({ text: REPORT, from: "sa_owed1", description: "Audit", kind: "report", wakes: true })];
    for (const id of [lead, other]) shim.app.sessions.saveSubagentQueue(id, queue);
    const note = archive().putMessage("user", { role: "user", content: [{ type: "text", text: "check the deploy" }] }).hash;
    archive().mergeMeta(lead, { goalOwed: true, owedWakes: { comeBack: { id: "cb-1", at: Date.now() - 5 * 60_000, setAt: Date.now() - 6 * 60_000, noteHash: note } } });
    // A thread whose first reply its lead asked for, its work not over: its come-back is an hour away, so its words so far
    // are no reply yet. And one whose agent drove a workflow that no agent works on where it arrives.
    archive().mergeMeta(other, { threadStart: { starter: lead, title: "Audit it", notify: true }, owedWakes: { comeBack: { id: "cb-2", at: Date.now() + 3_600_000, setAt: Date.now(), noteHash: note } } });
    mkdirSync(join(shim.dataDir, "flows"), { recursive: true });
    writeFileSync(join(shim.dataDir, "flows", `${driver}.json`), JSON.stringify({ flows: [{ id: "fl-1", chainId: driver, title: "A parser", goal: "g", state: "running", drives: true, hold: null, startedAt: Date.now(), steps: [{ why: "", boxes: [{ id: "plan", name: "Plan", kind: "agent", agent: "planner", words: "Plan it", state: "working", needs: [], gate: false, readOnly: true, startedAt: Date.now() }] }] }] }));
    const before = shown(lead);
    assert.match(before, /Write the lexer/);
    await shim.app.chatPackages.pack(family, { out: at("pack"), seal });
    await shim.stop();

    // Another machine, which never had them.
    shim = await startApp({ memory: true, keep: true, configure, overrides });
    dirs.push(shim.dataDir);
    asked.length = 0;
    await shim.app.chatPackages.stage({ from: at("pack"), seal, at: at("staged") });
    assert.equal((await shim.app.chatPackages.settle({ at: at("staged"), ids: family, transfer: "t1", projects: [archive().ensureProject(now).id], homes: [{ was, now }] })).put, true);
    // Asked again, nothing is put there, and what a chat at work by then knows is not read anew.
    const { chainArrived } = archive();
    archive().chainArrived = () => assert.fail("read anew");
    assert.equal((await shim.app.chatPackages.settle({ at: at("staged"), ids: family, transfer: "t1", projects: [archive().ensureProject(now).id], homes: [{ was, now }] })).put, false);
    archive().chainArrived = chainArrived;
    assert.equal(shown(lead), before, "its task graph reads as it did");
    const { until: _until, onTimeout: _onTimeout, ...stands } = offer;
    assert.deepEqual(graphOf(lead).offer, stands, "a card that would have answered itself waits for the person");
    const rests = () => family.map((id) => shim.app.sessions.notByItself(id));
    assert.deepEqual(rests(), [CAME_HERE, CAME_HERE, CAME_HERE]);
    const owesReply = () => archive().metaOf(other, ["threadStart"])?.threadStart;
    const waitsFor = (/** @type {string} */ id) => shim.app.sessions.loadSubagentQueue(id).map((/** @type {any} */ x) => x.kind);
    assert.deepEqual([owesReply()?.notify, waitsFor(lead)], [true, ["report"]], "its words so far are not sent as its first reply");
    assert.deepEqual(JSON.parse(readFileSync(join(shim.dataDir, "flows", `${driver}.json`), "utf8")).flows.map((/** @type {any} */ f) => f.state), ["cut"], "a workflow no agent works on here says so");
    // What watches a chat that rests waits as well, and a message that is refused sets nothing going.
    const { guideWords } = await import("../src/core/routines.js");
    const guided = await shim.api(`/api/sessions/${other}/turns`, { method: "POST", body: { by: "guide", content: [{ type: "text", text: guideWords(/** @type {any} */ ({ id: "r1", title: "Watch it" }), { project: "game", byName: "a chat", text: "look again" }) }], stream: false } });
    assert.deepEqual([guided.status, /** @type {any} */ (await guided.json()).guide], [409, "came"]);
    archive().mergeMeta(lead, { flowBox: { flow: "fl-0", box: "plan" } });
    const refused = await shim.api(`/api/sessions/${lead}/turns`, { method: "POST", body: { content: "build a parser", flow: true, stream: false } });
    archive().mergeMeta(lead, { flowBox: undefined });
    assert.equal(refused.status, 400, await refused.text());
    assert.deepEqual(rests(), [CAME_HERE, CAME_HERE, CAME_HERE], "a message that was refused began no turn");

    // Filament starts again there: it owes both a wake, and sends neither.
    const { dataDir } = shim;
    await shim.stop();
    shim = await startApp({ memory: true, keep: true, dataDir, configure, overrides });
    const swept = await shim.app.owedWokenAtStart;
    assert.deepEqual(swept.map((x) => [x.chainId, x.woke, x.why]).sort(), [lead, other].sort().map((id) => [id, false, CAME_HERE]));
    await sleepMs(300);
    const counts = async () => Promise.all(family.map(async (id) => (await turns(id)).length));
    assert.deepEqual([await counts(), asked.length, owesReply()?.notify, waitsFor(lead)], [[1, 1, 1], 0, true, ["report"]], "nothing ran, and nothing was sent");
    assert.equal(shown(lead), before);

    // The person goes on with it: that message carries what waited, the goal drives on, and the others rest no more:
    // the one owed a report is woken for it, once.
    await send(lead, "go on here.");
    const [, first] = await turns(lead);
    const said = JSON.stringify(first.user);
    assert.match(said, /SUB REPORT/);
    assert.match(said, /It was due \d+ min ago, while this chat was on its way to another machine, so it comes late\. Your note: check the deploy/);
    assert.deepEqual(rests(), [null, null, null]);
    const over = (/** @type {string} */ id, /** @type {number} */ n) => until(() => archive().getTurns(id).length === n && archive().getTurns(id).at(-1)?.ended_at, `turn ${n} of ${id}`, { timeoutMs: 15_000 });
    await over(other, 2);
    assert.match(JSON.stringify((await turns(other))[1].user), /SUB REPORT/);
    assert.equal(owesReply()?.notify, true, "its first reply waits for the end of its work, as it did");
    // The one that drove a workflow is told it was cut with its next message, and that turn ends.
    await send(driver, "where are we?");
    await over(driver, 2);
    assert.match(JSON.stringify((await turns(driver))[1].user), /A parser/);
    // A message of theirs holds a goal's drive, as ever; their word sends it on from the round it was at.
    await send(lead, "/goal go");
    await until(() => asked.some((x) => /goal round 2 of \d+/.test(x)), "the goal's round", { timeoutMs: 15_000 });
    assert.equal((await turns(other)).length, 2, "woken once");
  } finally {
    await shim.stop();
    await up.close();
    await removeDirs(...dirs);
  }
});
