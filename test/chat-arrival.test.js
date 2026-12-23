// @ts-check
// A chat that comes from another machine arrives whole and at rest (Continue on another machine): its task graph, what
// is kept behind it, its goal and its flows read there as they read here, and nothing it is owed — a report, a come-back
// that came on the way, a goal's round — starts a turn, not as it arrives nor after a restart there. The person's first
// message in it, or in a chat that came with it, sets it going again, and carries what waited.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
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
  const at = (/** @type {string} */ name, /** @type {string} */ id) => join(root, `${name}-${id}`);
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
    const chat = async () => String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: was, model: "m-1", preset: "plain" } })).json()).id);
    const [lead, other] = [await chat(), await chat()];
    for (const id of [lead, other]) await send(id, "hello");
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
    const before = shown(lead);
    assert.match(before, /Write the lexer/);
    for (const id of [lead, other]) await shim.app.chatPackages.pack(id, { out: at("pack", id), seal });
    await shim.stop();

    // Another machine, which never had them.
    shim = await startApp({ memory: true, keep: true, configure, overrides });
    dirs.push(shim.dataDir);
    asked.length = 0;
    const settle = async (/** @type {string} */ id) => {
      await shim.app.chatPackages.stage({ from: at("pack", id), seal, at: at("staged", id) });
      return shim.app.chatPackages.settle({ at: at("staged", id), id, transfer: "t1", project: archive().ensureProject(now).id, homes: [{ was, now }] });
    };
    for (const id of [lead, other]) assert.equal((await settle(id)).put, true);
    assert.equal(shown(lead), before, "its task graph reads as it did");
    const { until: _until, onTimeout: _onTimeout, ...stands } = offer;
    assert.deepEqual(graphOf(lead).offer, stands, "a card that would have answered itself waits for the person");
    const rests = () => [lead, other].map((id) => shim.app.sessions.notByItself(id));
    assert.deepEqual(rests(), [CAME_HERE, CAME_HERE]);

    // Filament starts again there: it owes both a wake, and sends neither.
    const { dataDir } = shim;
    await shim.stop();
    shim = await startApp({ memory: true, keep: true, dataDir, configure, overrides });
    const swept = await shim.app.owedWokenAtStart;
    assert.deepEqual(swept.map((x) => [x.chainId, x.woke, x.why]).sort(), [lead, other].sort().map((id) => [id, false, CAME_HERE]));
    await sleepMs(300);
    assert.deepEqual([(await turns(lead)).length, (await turns(other)).length, asked.length], [1, 1, 0], "nothing ran");
    assert.equal(shown(lead), before);

    // The person goes on with it: that message carries what waited, the goal drives on, and the other rests no more.
    await send(lead, "go on here.");
    const [, first] = await turns(lead);
    const said = JSON.stringify(first.user);
    assert.match(said, /SUB REPORT/);
    assert.match(said, /It was due \d+ min ago, while this chat was on its way to another machine, so it comes late\. Your note: check the deploy/);
    assert.deepEqual(rests(), [null, null]);
    // A message of theirs holds a goal's drive, as ever; their word sends it on from the round it was at.
    await send(lead, "/goal go");
    await until(() => asked.some((x) => /goal round 2 of \d+/.test(x)), "the goal's round", { timeoutMs: 15_000 });
  } finally {
    await shim.stop();
    await up.close();
    await removeDirs(...dirs);
  }
});
