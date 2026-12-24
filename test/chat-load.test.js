// @ts-check
// What each chat takes of this machine (services/chat-load.js): the programs run for it, found in the system's own table
// by who started them and when; one a coding agent runs for several chats told apart by whose turn started it, else said
// as shared and laid to none; the chat that takes the most first; and nothing but ids and numbers said. Then on this
// machine, by its real table and a running Filament (GET /api/machine/chats).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { cpus, totalmem } from "node:os";
import { listProcesses, readPsRows } from "../src/adapters/agents/left-running.js";
import { SHELL, commandsAtWork, startCommand } from "../src/adapters/tools/shell.js";
import { threadLead } from "../src/core/threads.js";
import { AGENT_ROUTES, VIEW_ROUTES } from "../src/http/admin/remote.js";
import { SINCE_MS, WATCH_MS, createChatLoad, whose } from "../src/services/chat-load.js";
import { FAKE_ACP_AGENT, startApp } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { scratchDir } from "./helpers/scratch.js";
import { gate, removeDirs, until } from "./helpers/wait.js";

const MB = 1024 ** 2;
/** @param {number} pid @param {number} ppid @param {number} startedAt @param {number} [cpuMs] @param {number} [mb] */
const proc = (pid, ppid, startedAt, cpuMs = 0, mb = 10) => ({ pid, ppid, startedAt, cpuMs, memoryBytes: mb * MB });

describe("whose a process is", () => {
  const of = (/** @type {any[]} */ procs, /** @type {any[]} */ programs) => Object.fromEntries([...whose(procs, programs)].map(([pid, chats]) => [pid, chats.join("+")]));

  test("a command's processes are its chat's, however deep; what Filament did not start is nobody's", () => {
    const procs = [proc(1, 0, 0), proc(10, 1, 100), proc(20, 10, 200), proc(21, 20, 210), proc(22, 21, 220), proc(30, 10, 300), proc(40, 1, 50)];
    assert.deepEqual(of(procs, [{ pid: 20, at: 201, chat: "a" }, { pid: 30, at: 300, chat: "b" }]), { 20: "a", 21: "a", 22: "a", 30: "b" });
  });

  test("an id given anew is never taken for the one that had it: neither a program's own, nor a parent's", () => {
    // 20 ended, and another program has its id since; 25's parent was the 20 before.
    const procs = [proc(20, 1, 90_000), proc(21, 20, 90_100), proc(25, 20, 400)];
    assert.deepEqual(of(procs, [{ pid: 20, at: 300, chat: "a" }]), {});
    assert.deepEqual(of(procs, [{ pid: 20, at: 90_000, chat: "b" }]), { 20: "b", 21: "b" }, "the one that has it now has its own");
  });

  test("a coding agent's program for several chats: what one started in its own turn is its, with all under it; the rest is shared", () => {
    const turns = [{ chat: "a", from: 1000, to: 5000 }, { chat: "b", from: 9000, to: 20_000 }, { chat: "c", from: 15_000 }];
    const procs = [
      proc(50, 1, 900),
      proc(60, 50, 1200), // a's own session
      proc(61, 60, 16_000), // …and a build it started long after, while the others' turns ran
      proc(70, 50, 9500), // b's
      proc(80, 50, 17_000), // b's or c's
      proc(81, 80, 30_000), // c's: only its turn ran by then
      proc(90, 50, 7000), // made while no turn ran
    ];
    assert.deepEqual(of(procs, [{ pid: 50, at: 901, turns }]), { 50: "a+b+c", 60: "a", 61: "a", 70: "b", 80: "b+c", 81: "c", 90: "a+b+c" });
    assert.deepEqual(of(procs, [{ pid: 50, at: 901, turns: turns.slice(0, 1) }])[50], "a", "one chat alone on it has all of it");
  });
});

describe("what each takes", () => {
  test("the memory and the CPUs' share, since the last look, the most first; what a program of nobody's takes is left out", async () => {
    let at = 10_000;
    let table = [proc(1, 0, 0, 9e6, 4000), proc(20, 1, 0, 1000, 50), proc(21, 20, 8000, 1500, 100), proc(30, 1, 0, 0, 900), proc(50, 1, 0, 0, 200), proc(60, 1, 0, 5000, 300)];
    const programs = [{ pid: 20, at: 0, chat: "build" }, { pid: 30, at: 0, chat: "big" }, { pid: 50, at: 0, turns: [{ chat: "a", from: 1, to: 2 }, { chat: "", from: 3, to: 4 }] }, { pid: 60, at: 0, turns: [{ chat: "", from: 1 }] }];
    // Watched for a moment at the first look: 400 ms of one CPU in it, and all of another by a child begun half way.
    const wait = async (/** @type {number} */ ms) => {
      at += ms;
      table = [proc(1, 0, 0, 9e6, 4000), proc(20, 1, 0, 1400, 50), proc(21, 20, at - WATCH_MS / 2, WATCH_MS, 100), proc(30, 1, 0, 0, 900), proc(50, 1, 0, 0, 200), proc(60, 1, 0, 5000, 300)];
    };
    const load = createChatLoad({ table: async () => table, programs: () => programs, cpus: () => 4, total: () => 16_000 * MB, now: () => at, wait });
    assert.deepEqual(await load.read(), {
      at: 10_000 + WATCH_MS,
      chats: [{ chat: "build", memoryBytes: 150 * MB, cpuPercent: 35, programs: 2 }, { chat: "big", memoryBytes: 900 * MB, cpuPercent: 0, programs: 1 }],
      shared: [{ chats: ["a"], memoryBytes: 200 * MB, cpuPercent: 0, programs: 1 }],
    });
    const since = table;
    at += 5000;
    table = [...since.slice(1, 3), proc(30, 1, 0, 10_000, 900)];
    assert.deepEqual((await load.read())?.chats.map((c) => [c.chat, c.cpuPercent]), [["big", 50], ["build", 0]], "as it is now, not over their lives");
    // Hours on, what one took meanwhile is not what it takes: watched anew.
    at += SINCE_MS + 1;
    table = [proc(20, 1, 0, 9e6, 50)];
    assert.deepEqual((await load.read())?.chats, [{ chat: "build", memoryBytes: 150 * MB, cpuPercent: 25, programs: 2 }, { chat: "big", memoryBytes: 900 * MB, cpuPercent: 0, programs: 1 }]);
  });

  // (fails before: yes — it was another process at each reading, its share that of its whole life; and none of Filament's)
  test("a table that knows ages to the second alone, and takes its time: the same process at each reading, and its program's still", async () => {
    // Ten hours up and idle, then all of a CPU.
    let at = 36_000_400;
    let took = 0;
    let cpu = 60;
    const table = async () => {
      const age = Math.floor(at / 1000);
      at += took;
      return readPsRows(` 50 1 ${Math.floor(age / 3600)}:${String(Math.floor(age / 60) % 60).padStart(2, "0")}:${String(age % 60).padStart(2, "0")} ${Math.floor(cpu / 60)}:${String(cpu % 60).padStart(2, "0")},25 1024 node\n`, at);
    };
    const load = createChatLoad({ table, programs: () => [{ pid: 50, at: 0, chat: "a" }], cpus: () => 1, total: () => 1000 * MB, now: () => at, wait: async (ms) => void (at += ms) });
    assert.equal((await load.read())?.chats[0].cpuPercent, 0);
    for (const more of [30_250, 29_900, 30_650]) {
      at += more;
      cpu += 30;
      const percent = (await load.read())?.chats[0].cpuPercent ?? 0;
      assert.ok(percent > 95, String(percent));
    }
    at += 5000;
    took = 4000;
    assert.equal((await load.read())?.chats.length, 1, "read for four seconds, it is said to have begun as much later");
  });

  test("a thread's share is its lead's, which it goes nowhere without; a program the two share is no one else's", async () => {
    const table = [proc(20, 1, 0, 0, 50), proc(30, 1, 0, 0, 70), proc(40, 1, 0, 0, 10), proc(50, 1, 0, 0, 100)];
    const from = /** @type {Record<string, string>} */ ({ thread: "lead", under: "thread" });
    const programs = [{ pid: 20, at: 0, chat: "lead" }, { pid: 30, at: 0, chat: "under" }, { pid: 40, at: 0, chat: "other" }, { pid: 50, at: 0, turns: [{ chat: "lead", from: 1, to: 2 }, { chat: "thread", from: 3, to: 4 }] }];
    const load = createChatLoad({ table: async () => table, programs: () => programs, cpus: () => 1, total: () => 1000 * MB, leadOf: (chat) => threadLead((id) => from[id] ?? null, chat), now: () => 5000, wait: async () => {} });
    const said = await load.read();
    assert.deepEqual([said?.chats.map((c) => [c.chat, c.memoryBytes / MB, c.programs]), said?.shared], [[["lead", 220, 3], ["other", 10, 1]], []]);
  });

  test("nothing run for a chat asks the system nothing; a look under way is shared; a table with no figures says none", async () => {
    let reads = 0;
    let at = 0;
    const held = gate();
    /** @type {any[]} */
    let programs = [];
    let table = [proc(20, 1, 0)];
    const load = createChatLoad({ table: async () => (reads++, await held.promise, table), programs: () => programs, cpus: () => 1, total: () => 1, now: () => at, wait: async () => {} });
    assert.deepEqual([(await load.read())?.chats, reads], [[], 0]);
    programs = [{ pid: 20, at: 0, chat: "a" }];
    at += 5000;
    const both = Promise.all([load.read(), load.read()]);
    held.open();
    await both;
    assert.equal(reads, 2, "the table twice, a moment apart, for both");
    at += 5000;
    table = /** @type {any} */ ([{ pid: 20, ppid: 1, startedAt: 0, name: "x" }]);
    assert.equal(await load.read(), null);
  });
});

describe("on this machine", () => {
  // (fails before: yes — the table said no memory and no time of the CPUs)
  test("a heavy command stands first among the chats', by its real figures, read in a moment", async () => {
    const dir = scratchDir("chat-load");
    const node = NODE.replaceAll("\\", "/");
    const run = (/** @type {string} */ chat, /** @type {string} */ js) => startCommand(SHELL, `"${node}" -e "${js}"`, { cwd: dir, env: process.env, chat });
    const idle = run("quiet", "setTimeout(() => {}, 60000)");
    const heavy = run("heavy", "const b = Buffer.alloc(300 * 1024 * 1024, 1); for (;;) b[0]++;");
    try {
      const load = createChatLoad({ table: () => listProcesses(), programs: commandsAtWork, cpus: () => cpus().length, total: totalmem });
      const said = /** @type {import("../src/services/chat-load.js").ChatLoad} */ (await until(async () => {
        const l = await load.read();
        const h = l?.chats.find((c) => c.chat === "heavy");
        return h && h.memoryBytes > 250 * MB && l?.chats.some((c) => c.chat === "quiet") && l;
      }, "both to run", { timeoutMs: 30_000 }));
      assert.equal(said.chats[0].chat, "heavy");
      assert.ok(said.chats[0].cpuPercent > 0 && said.chats[0].cpuPercent <= 100, String(said.chats[0].cpuPercent));
      assert.ok((said.chats.find((c) => c.chat === "quiet")?.memoryBytes ?? 0) < 200 * MB);
    } finally {
      await Promise.all([idle.stop(), heavy.stop()]);
    }
    assert.deepEqual(commandsAtWork(), [], "one that ended is no chat's any more");
  });

  describe("a running Filament", () => {
    /** @type {Awaited<ReturnType<typeof startApp>>} */
    let shim;
    const dir = scratchDir("chat-load-app");
    before(async () => {
      shim = await startApp({
        memory: true,
        configure: (/** @type {any} */ cfg) => {
          cfg.upstreams = [{ id: "coder", name: "coder", type: "acp", acp: { command: NODE, args: [FAKE_ACP_AGENT], env: {}, cwdDefault: dir }, enabled: true }];
          cfg.routes = [{ match: "coder/*", upstream: "coder", upstreamModel: "{1}", enabled: true }];
          cfg.memory.autopilot = { enabled: false };
          cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "full", roots: [dir], readerModel: "" };
        },
      });
    });
    after(async () => {
      await shim?.stop();
      await removeDirs(dir);
    });

    test("a chat's coding agent is that chat's while it alone has a turn on it, and shared once another has, but what it started in one's turn; ids and numbers alone leave", async () => {
      const chat = async () => String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: dir, model: "coder/fake-a", preset: "plain" } })).json()).id);
      const says = async (/** @type {string} */ id) => assert.equal((await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "hello", stream: false } })).status, 200);
      const now = async () => (await (await shim.api("/api/machine/chats")).json()).load;
      const [a, b] = [await chat(), await chat()];
      assert.deepEqual((await now()).chats, []);
      await says(a);
      const one = await until(async () => { const l = await now(); return l.chats.length && l; }, "the agent's program");
      assert.deepEqual([Object.keys(one.chats[0]).sort(), one.chats[0].chat, one.shared], [["chat", "cpuPercent", "memoryBytes", "programs"], a, []]);
      assert.ok(one.chats[0].memoryBytes > 5 * MB, String(one.chats[0].memoryBytes));
      await says(b);
      const two = await until(async () => { const l = await now(); return l.shared.length && l; }, "both on it");
      // What the agent's program started in a's turn stays a's.
      assert.deepEqual([two.shared.map((/** @type {any} */ s) => [...s.chats].sort()), two.chats.map((/** @type {any} */ c) => c.chat).filter((/** @type {string} */ c) => c !== a)], [[[a, b].sort()], []]);
    });

    test("a view-only device reads it; another machine's agents do not", () => {
      assert.ok(VIEW_ROUTES.includes("/machine/chats"));
      assert.ok(!AGENT_ROUTES.some((r) => r.endsWith("/machine/chats")));
    });
  });
});
