// @ts-check
// What a chat that came from another machine is owed is taken up there once (Continue on another machine): no turn
// begins in one that is not whole there yet, a command as the first message leaves none of it lying, and a start in
// between that would hold a chat back holds none the person went on with.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { createChatPackages } from "../src/app/sessions/chat-package.js";

const DAY = 24 * 3_600_000;
const seal = randomBytes(32);

describe("what a chat that came is owed", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {any} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-arrival-wakes-"));
  const dirs = [root];
  const [was, now] = [join(root, "here", "game"), join(root, "there", "game")];
  const archive = () => /** @type {import("../src/services/memory/archive.js").Archive} */ (shim.app.memory.archive);
  const begin = async (/** @type {string} */ dataDir = "") => {
    shim = await startApp({
      memory: true, keep: true, ...(dataDir && { dataDir }), overrides: { owedStaggerMs: 20 },
      configure: (/** @type {any} */ cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "auto", roots: [root], readerModel: "" };
        cfg.memory.autopilot = { enabled: false };
      },
    });
    if (!dataDir) dirs.push(shim.dataDir);
  };
  const post = (/** @type {string} */ path, /** @type {any} */ body) => shim.api(path, { method: "POST", body });
  const send = async (/** @type {string} */ id, /** @type {string} */ content) => {
    const r = await post(`/api/sessions/${id}/turns`, { content, stream: false });
    assert.equal(r.status, 200, await r.clone().text());
  };
  /** The turns of a chat whose message carries a report. @param {string} id */
  const reported = async (id) => /** @type {any} */ (await (await shim.api(`/api/sessions/${id}/transcript`)).json()).turns.filter((/** @type {any} */ t) => JSON.stringify(t.user).includes("SUB REPORT")).length;
  const over = (/** @type {string} */ id, /** @type {number} */ n) => until(() => archive().getTurns(id).length === n && archive().getTurns(id).at(-1)?.ended_at, `turn ${n} of ${id}`, { timeoutMs: 15_000 });
  const flowFile = (/** @type {string} */ id) => join(shim.dataDir, "flows", `${id}.json`);
  /** A workflow the chat's agent has a box at work in. @param {string} id */
  const flowRuns = (id) => {
    mkdirSync(join(shim.dataDir, "flows"), { recursive: true });
    const box = { id: "plan", name: "Plan", kind: "agent", agent: "planner", words: "Plan it", state: "working", needs: [], gate: false, readOnly: true, startedAt: Date.now() };
    writeFileSync(flowFile(id), JSON.stringify({ flows: [{ id: "fl-1", chainId: id, title: "A parser", goal: "g", state: "running", drives: true, hold: null, startedAt: Date.now(), steps: [{ why: "", boxes: [box] }] }] }));
  };
  const flowState = (/** @type {string} */ id) => JSON.parse(readFileSync(flowFile(id), "utf8")).flows[0].state;
  const report = (/** @type {string} */ id) => shim.app.sessions.saveSubagentQueue(id, [/** @type {any} */ ({ text: `[Filament: sub-agent sa_owed1 ("Audit") reported:]\n\nSUB REPORT: the folder is clean.`, from: "sa_owed1", description: "Audit", kind: "report", wakes: true })]);

  /**
   * A lead and two threads packed on one machine and staged on another, which runs since. @param {string} name
   * @param {(ids: string[]) => void} owe  what they are owed as they go
   */
  const carried = async (name, owe) => {
    await begin();
    const lead = String((await (await post("/api/sessions", { cwd: was, model: "m-1", preset: "plain" })).json()).id);
    await send(lead, "hello");
    const ids = [lead];
    for (const title of ["Audit it", "Test it"]) {
      const { started } = /** @type {any} */ (await (await post(`/api/sessions/${lead}/threads`, { title, brief: "hello" })).json());
      await until(() => archive().getTurns(started.id).at(-1)?.ended_at && !archive().metaOf(started.id, ["threadStart"])?.threadStart, `${title}'s first turn`);
      ids.push(String(started.id));
    }
    owe(ids);
    const at = join(root, `${name}-staged`);
    await shim.app.chatPackages.pack(ids, { out: join(root, name), seal });
    await shim.stop();
    await begin();
    await shim.app.chatPackages.stage({ from: join(root, name), seal, at });
    return { ids, settle: { at, ids, transfer: name, projects: [archive().ensureProject(now).id], homes: [{ was, now }] } };
  };

  before(async () => {
    for (const dir of [was, now]) mkdirSync(dir, { recursive: true });
    up = await fakeUpstream(async (call) => (call.kind === "anthropic" ? anthropicReply("OK.", { model: "m-1" }) : undefined));
  });
  after(async () => {
    await shim?.stop();
    await up.close();
    await removeDirs(...dirs);
  });

  test("put there but not taken up, it begins no turn; its settling asked again takes everything up, once", async () => {
    const { ids: [lead, one, two], settle } = await carried("cut", ([lead, one, two]) => {
      report(lead);
      archive().mergeMeta(one, { owedWakes: { comeBack: { id: "cb-1", at: Date.now() + 3_600_000, setAt: Date.now(), noteHash: archive().putMessage("user", { role: "user", content: [{ type: "text", text: "check the deploy" }] }).hash } } });
      archive().mergeMeta(two, { threadStart: { starter: lead, title: "Test it", notify: true } });
      flowRuns(lead);
    });
    // Filament ended there between the rows and the rest: nothing was told that they came.
    await createChatPackages({ archive, results: null, notes: null, artifacts: null }).settle(settle);
    const owed = () => archive().metaOf(one, ["owedWakes"])?.owedWakes?.comeBack?.id;
    for (const id of [lead, one, two]) {
      const r = await post(`/api/sessions/${id}/turns`, { content: "go on", stream: false });
      assert.equal(r.status, 409);
      assert.match(await r.text(), /still being put here from the other machine/);
      assert.equal(archive().getTurns(id).length, 1);
    }
    assert.deepEqual([owed(), archive().metaOf(two, ["threadStart"])?.threadStart?.notify], ["cb-1", true]);

    assert.equal((await shim.app.chatPackages.settle(settle)).put, false, "the rows were there");
    await shim.app.chatPackages.settle(settle);
    assert.ok([lead, one, two].every((id) => !archive().metaOf(id, ["arrived"])?.arrived?.due));
    assert.equal(flowState(lead), "cut");
    await send(lead, "go on");
    await over(lead, 2);
    const [, first] = /** @type {any} */ (await (await shim.api(`/api/sessions/${lead}/transcript`)).json()).turns;
    assert.match(JSON.stringify(first.user), /SUB REPORT[^]*A parser|A parser[^]*SUB REPORT/, "the report and the flow that was cut");
    assert.equal(await reported(lead), 1);
    // The first reply that one owed is sent, once; its lead hears it, by a turn of its own.
    await until(() => !archive().metaOf(two, ["threadStart"])?.threadStart, "the reply it owed");
    await over(lead, 3);
    assert.deepEqual([owed(), archive().lettersOf(lead).length], ["cb-1", 1]);
    // Asked again once the chat went on, it leaves alone what runs there now.
    flowRuns(lead);
    await shim.app.chatPackages.settle(settle);
    assert.equal(flowState(lead), "running");
    await shim.stop();
  });

  test("a command as the first message wakes its own chat, and each that came with it, for what they are owed", async () => {
    const { ids, settle } = await carried("command", (ids) => ids.slice(0, 2).forEach(report));
    await shim.app.chatPackages.settle(settle);
    await send(ids[0], "/status");
    for (const id of ids.slice(0, 2)) await until(async () => (await reported(id)) === 1 && archive().getTurns(id).at(-1)?.ended_at, `${id} woken for its report`, { timeoutMs: 15_000 });
    await send(ids[0], "and now?");
    assert.deepEqual(await Promise.all(ids.map(reported)), [1, 1, 0]);
    await shim.stop();
  });

  test("a command there sets a chat the person had stopped going no more than it does in any chat", async () => {
    const { ids: [lead, one], settle } = await carried("stopped", ([lead, one]) => {
      report(lead);
      report(one);
      archive().mergeMeta(lead, { lastStop: { turn: archive().newestTurnN(lead), at: Date.now() } });
    });
    await shim.app.chatPackages.settle(settle);
    await send(lead, "/status");
    await over(one, 2);
    assert.deepEqual([await reported(one), await reported(lead)], [1, 0]);
    await send(lead, "go on");
    assert.equal(await reported(lead), 1, "its next message carries it");
    await shim.stop();
  });

  test("one a start there held back for its age is woken as the person goes on with the chat it came with", async () => {
    const { ids: [lead, one], settle } = await carried("aged", ([, one]) => {
      report(one);
      archive().db.prepare("UPDATE turns SET started_at = started_at - ?, ended_at = ended_at - ? WHERE chain_id = ?").run(2 * DAY, 2 * DAY, one);
      archive().db.prepare("UPDATE chains SET started_at = started_at - ? WHERE id = ?").run(2 * DAY, one);
    });
    await shim.app.chatPackages.settle(settle);
    const { dataDir } = shim;
    await shim.stop();
    await begin(dataDir);
    assert.deepEqual((await shim.app.owedWokenAtStart).map((/** @type {any} */ x) => [x.chainId, x.woke]), [[one, false]]);
    await send(lead, "go on");
    await over(one, 2);
    assert.equal(await reported(one), 1);
    await shim.stop();
  });
});
