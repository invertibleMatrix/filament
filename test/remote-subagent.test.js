// @ts-check
// A sub-agent runs on this machine alone (the owner's of 2027-01-01; a thread goes to another one, remote-thread.test.js).
// A call or a follow-up that names a machine is refused in words that say so. One an earlier Filament ran on another
// machine (until 0.9.99) stays: read in its chat with where it ran, its change that came back applied here, and one the
// update cut in its turn there says that turn may go on.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NO_MACHINE } from "../src/app/agent/subagents.js";
import { startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

/** git in a folder, its commits by a test's name. @param {string} cwd @param {string[]} args */
const gitIn = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();

describe("a sub-agent and another machine", () => {
  const folder = mkdtempSync(join(tmpdir(), "filament-remote-subagent-"));
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {any} */
  let app;
  /** The chat here. */
  let chat = "";
  let n = 0;
  /** @param {any} cfg */
  const configure = (cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: "http://127.0.0.1:9", apiKey: "s", enabled: true, models: ["m-1"] }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [folder], readerModel: "" };
  };
  /** Base and tip of the change one made in its copy there, as it came back: two files, one of them new. */
  let base = "", tip = "";
  const AGO = Date.now() - 60_000;
  /** A sub-agent as an earlier Filament kept one it ran on Studio. @param {string} id @param {Record<string, any>} [over] */
  const ranThere = (id, over = {}) => ({
    id, origin: "agent", may: "edit", asked: false, card: { tag: "builder", name: "Builder", kind: "worker", may: "edit", thinks: "" },
    team: null, model: "m-1", description: "Fix the parser", cwd: folder, mode: null, view: "none", running: false, changes: null, start: null, seen: null,
    memory: false, deliver: true, aside: false, status: "done", startedAt: AGO, shares: null, cut: false, thinking: null, opening: [], work: null,
    remote: { machine: { id: "id-studio", name: "Studio" }, cwd: "/Users/kai/copies/app", chat: "c_there", run: "run_there", copy: { id: "copy-1", project: "app", commit: base } },
    exchanges: [{ prompt: "Fix it there.", description: "Fix the parser", by: "agent", runId: null, status: "done", startedAt: AGO, endedAt: AGO + 5000, delivery: "told", outcome: { report: "The parser reads alpha again.", error: null, ms: 5000, rounds: 2, toolCalls: 3, tokensIn: 1, tokensOut: 1, spentUsd: 0, wrote: true } }],
    ...over,
  });
  /** The agent tool's call in a turn of the chat, as a turn's loop makes it. @param {any} input */
  const call = async (input) => {
    const door = app.subagents.openTurn({ chainId: chat, runId: `turn-${++n}`, cwd: folder, mode: "edit", model: "m-1", thinking: null, fork: null });
    try {
      return await door.subagents.run({ id: `toolu_${n}`, input, emit: () => {}, signal: null });
    } finally {
      door.close();
    }
  };
  const at = (/** @type {string} */ rest) => `/api/sessions/${encodeURIComponent(chat)}/subagents${rest}`;

  before(async () => {
    gitIn(folder, "init", "-q", "-b", "main");
    writeFileSync(join(folder, "parser.js"), "alpha\n");
    gitIn(folder, "add", ".");
    gitIn(folder, "commit", "-q", "-m", "first");
    base = gitIn(folder, "rev-parse", "HEAD");
    writeFileSync(join(folder, "parser.js"), "alpha\nfixed there\n");
    writeFileSync(join(folder, "parser.test.js"), "reads alpha\n");
    gitIn(folder, "add", ".");
    gitIn(folder, "commit", "-q", "-m", "there");
    tip = gitIn(folder, "rev-parse", "HEAD");
    gitIn(folder, "update-ref", "refs/heads/kept-there", tip);
    gitIn(folder, "reset", "-q", "--hard", base);
    // The Filament that kept them, stopped; the one started on its data folder is this version's first start.
    const first = await startApp({ memory: true, keep: true, configure });
    const made = await first.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1" } });
    assert.equal(made.status, 200, await made.clone().text());
    chat = String((await made.json()).id);
    const sessions = /** @type {any} */ (first.app).sessions;
    const files = [{ path: "parser.js", added: 1, removed: 0 }, { path: "parser.test.js", added: 1, removed: 0 }];
    sessions.saveSubagentThread(chat, ranThere("sa_0000cafe", { work: { repo: folder, base, head: tip, files, applied: [], there: true } }), 30);
    sessions.saveSubagentThread(chat, ranThere("sa_0000beef", { status: "running", exchanges: [{ prompt: "Fix it there.", by: "agent", status: "running", startedAt: AGO, outcome: null }] }), 30);
    await first.stop();
    shim = await startApp({ memory: true, keep: true, dataDir: first.dataDir, configure });
    app = shim.app;
  });
  after(async () => {
    await shim?.stop();
    await removeDirs(folder, ...(shim ? [shim.dataDir] : []));
  });

  // (fails before: yes — a launch that named a machine ran there, and its machines were listed by this tool)
  test("a call that names a machine, a folder there, or asks for the machines is refused in words that name the thread tool's", async () => {
    const before = app.subagents.list(chat).length;
    for (const input of [{ machine: "Studio", prompt: "Look." }, { cwd: "/w", prompt: "Look." }, { list_machines: true }, { list_models: true, machine: "Studio" }, { agent_id: "sa_0000cafe", prompt: "More.", machine: "Studio" }])
      await assert.rejects(call(input), (/** @type {any} */ e) => e?.message === NO_MACHINE, JSON.stringify(input));
    assert.match(NO_MACHINE, /start a thread there with the thread tool's machine \(its action machines says which answer and what each can run\)/);
    assert.equal(app.subagents.list(chat).length, before, "nothing started");
  });

  test("one that ran there is read here as it was: where it ran, its report, its change; its conversation takes no follow-up, from the agent or the person", async () => {
    const r = await shim.api(at("/sa_0000cafe"));
    assert.equal(r.status, 200, await r.clone().text());
    const { subagent } = await r.json();
    assert.deepEqual([subagent.machine, subagent.remote.cwd, subagent.remote.chat], [{ id: "id-studio", name: "Studio" }, "/Users/kai/copies/app", "c_there"]);
    assert.equal(subagent.exchanges[0].report, "The parser reads alpha again.");
    assert.equal(subagent.work.there, true);
    assert.deepEqual(subagent.work.files.map((/** @type {any} */ f) => f.path), ["parser.js", "parser.test.js"]);
    const refused = `sub-agent sa_0000cafe ran on Studio, and ${NO_MACHINE}, or launch a new one here`;
    await assert.rejects(call({ agent_id: "sa_0000cafe", prompt: "Go on." }), (/** @type {any} */ e) => e?.message.includes(refused), "the agent's");
    const asked = await shim.api(at("/sa_0000cafe/follow-up"), { method: "POST", body: { prompt: "Go on." } });
    assert.ok(asked.status >= 400, String(asked.status));
    assert.ok((await asked.json()).error.includes(refused), "the person's");
  });

  test("one the update cut in its turn there ended, its words saying that turn may go on in its chat there", async () => {
    const { subagent } = await (await shim.api(at("/sa_0000beef"))).json();
    assert.notEqual(subagent.status, "running");
    assert.match(subagent.exchanges[0].error, /Filament runs sub-agents on this machine alone now: its turn on Studio may go on to its end there, in its chat$/);
  });

  test("its change that came back applies here", async () => {
    const res = await call({ agent_id: "sa_0000cafe", apply_changes: true });
    assert.equal(res.ok, true, res.text);
    assert.equal(readFileSync(join(folder, "parser.js"), "utf8").replace(/\r/g, ""), "alpha\nfixed there\n");
    assert.equal(readFileSync(join(folder, "parser.test.js"), "utf8").replace(/\r/g, ""), "reads alpha\n");
    rmSync(join(folder, "parser.test.js"));
  });

  test("the run here that showed a turn there, left open as the last stop came, is ended at the next start", () => {
    const server = readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
    assert.match(server, /for \(const o of await runs\.openOnDisk\("remote-subagent"\)\) await runs\.closeOnDisk\(o\.id, \{ status: "aborted", summary: \{ error: LEFT_OPEN \} \}\);/);
  });
});
