// @ts-check
// A thread on another machine, as the machine of the chat that starts it makes it (the remote threads plan's rt2a): the
// thread tool's `machine` reads that machine first (that it takes threads, the models that answer there, how a chat of
// this Filament's agents runs there), sends a copy of the chat's project there on the person's yes for its first, starts
// the thread's chat there with its lead and what that chat keeps it to, keeps a stand-in here linked as any thread is,
// and posts the brief there as its first turn. Unit tests on a machine kept in the test (`machineSide`), then two real
// Filaments (helpers/two-machines.js): `here`'s full device mints the agents' device on `there`, whose own computer
// switches its grant on, and `here` keeps it as the desktop app does; the native loop's agent and a coding agent's
// (FAKE_ACP_AGENT) call the tool.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTwoMachines } from "./helpers/two-machines.js";
import { FAKE_ACP_AGENT, anthropicReply, fakeUpstream } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { createMachines } from "../src/services/machines/index.js";
import { createRemoteAgents, SEND_COPY } from "../src/app/agent/remote-agents.js";
import { createRemoteThreads } from "../src/app/remote-threads.js";
import { briefBlock } from "../src/core/threads.js";
import { LEAD_KEEPS_MAX, keepsProblem, threadKeepsOf } from "../src/services/session-settings.js";

const JSON_TYPE = { "content-type": "application/json" };

/** A message's words, its text blocks alone. @param {any} m */
const textOf = (m) => (typeof m?.content === "string" ? m.content : (Array.isArray(m?.content) ? m.content : []).map((/** @type {any} */ b) => (b?.type === "text" ? b.text : "")).join(""));
/** The tool results a message hands back. @param {any} m */
const resultsOf = (m) =>
  (Array.isArray(m?.content) ? m.content : [])
    .filter((/** @type {any} */ b) => b?.type === "tool_result")
    .map((/** @type {any} */ b) => (typeof b.content === "string" ? b.content : (b.content || []).map((/** @type {any} */ x) => x?.text ?? "").join("")));
/** git in a folder, its commits by a test's name. @param {string} cwd @param {string[]} args */
const gitIn = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();
/** The opens (new, load, resume) a fake coding agent was sent, in order. @param {string} file */
const opensIn = (file) =>
  (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((c) => ["session/new", "session/load", "session/resume"].includes(c.method));
/** The tools Filament's MCP server lists at an address a coding agent's session was given, by name. @param {string} url */
const toolsAt = async (url) => {
  const r = await fetch(url, { method: "POST", headers: { ...JSON_TYPE, accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) });
  const j = await r.json();
  return Object.fromEntries(/** @type {any[]} */ (j.result?.tools || []).map((t) => [String(t.name), t]));
};

// (fails before: yes — the remote threads plan's rt2a: nothing read what a chat keeps a thread on another machine to)
test("what a chat keeps its thread on another machine to: its rules that refuse or ask, its refused commands, its second look, its tools off, memory's learn and index off; what widens stays here, counted; that machine's gate takes it", () => {
  const effective = {
    loop: {
      rules: [{ tool: "bash", pattern: "rm *", verdict: "deny" }, { tool: "bash", pattern: "ls *", verdict: "allow" }, { tool: "bash", pattern: "git push*", verdict: "ask" }, { tool: 7 }],
      tools: { grep: false, thread: true, nonsense: false },
      secondLook: true,
      addedFolders: ["/a", "/b"],
      permissions: "edit",
    },
    privacy: { bashDeny: ["curl *", "", 3], learn: false, index: true },
  };
  const kept = threadKeepsOf(effective);
  assert.deepEqual(kept, {
    keeps: {
      loop: { rules: [{ tool: "bash", pattern: "rm *", verdict: "deny" }, { tool: "bash", pattern: "git push*", verdict: "ask" }], secondLook: true, tools: { grep: false } },
      privacy: { bashDeny: ["curl *"], learn: false },
    },
    stays: { allows: 1, folders: 2 },
    over: null,
  });
  assert.equal(keepsProblem(kept.keeps), null, "the thread's machine takes it as it is");
  assert.deepEqual(threadKeepsOf({}), { keeps: null, stays: { allows: 0, folders: 0 }, over: null });
  const many = Array.from({ length: LEAD_KEEPS_MAX + 1 }, (_, i) => ({ tool: "bash", pattern: `x${i} *`, verdict: "deny" }));
  assert.equal(threadKeepsOf({ loop: { rules: many } }).over, `this chat holds ${LEAD_KEEPS_MAX + 1} rules, and a thread on another machine is kept to ${LEAD_KEEPS_MAX} at most`);
});

// (fails before: yes — rt2a: no machine was asked whether it takes threads)
test("a machine whose Filament takes no thread yet is refused in words, before anything is asked of it", async () => {
  /** @type {string[]} */
  const asked = [];
  const client = { state: { takes: ["agents", "transfer", "copy"] }, get: async (/** @type {string} */ path) => (asked.push(path), {}) };
  const m = { machine: { id: "m1" }, name: "Box", device: { scope: "agent" } };
  const remote = createRemoteAgents({ machines: /** @type {any} */ ({ list: () => [m], find: () => m, clientOf: async () => client }) });
  await assert.rejects(remote.threadAt("Box"), /^Error: Box takes no thread yet: update Filament on Box$/);
  assert.deepEqual(asked, []);
});

/**
 * The machine a thread starts on, kept in the test as the runner reaches it (agent/remote-agents.js): what it says it
 * takes and runs, the copy it is sent, the chat started there, the brief posted, and archives, each call kept; and this
 * machine's side: the stand-ins made, their meta, removed, and the letters sent. `outrun` ends the runner's wait for a
 * brief's answer.
 * @param {{ at?: any, brief?: () => Promise<any>, noStandIn?: boolean }} [o]
 */
function machineSide(o = {}) {
  /** @type {any[][]} */
  const calls = [];
  const remote = {
    threadAt: async (/** @type {string} */ which) => {
      calls.push(["at", which]);
      if (o.at instanceof Error) throw o.at;
      return o.at ?? { machine: { id: "m1", name: "Box" }, models: ["m-1", "m-2"], modes: { "read-only": "read-only", edit: "edit", ask: "ask", auto: "edit" } };
    },
    copyFor: async (/** @type {string} */ which, /** @type {string} */ folder) => (calls.push(["copy-for", which, folder]), { machine: { id: "m1", name: "Box" }, pending: { from: folder } }),
    copyPlace: async (/** @type {any} */ p, /** @type {any} */ { ask, sent }) => {
      calls.push(["copy-place", p.pending.from, sent]);
      if (!(await ask({ machine: "Box", project: "widgets", files: 3, bytes: 2048, untracked: [], left: [] }))) throw Object.assign(new Error("no copy of widgets went to Box: the person said no"), { said: true });
      return { cwd: "/copies/widgets", copy: { id: "cp1" } };
    },
    threadChat: async (/** @type {string} */ which, /** @type {any} */ body) => (calls.push(["chat", which, body]), "c9"),
    threadBrief: (/** @type {string} */ which, /** @type {string} */ chat, /** @type {unknown[]} */ content) => (calls.push(["brief", which, chat, content]), o.brief ? o.brief() : Promise.resolve(null)),
    threadArchive: async (/** @type {string} */ which, /** @type {string} */ chat, /** @type {boolean} */ archived) => (calls.push(["archive", which, chat, archived]), { ok: true, body: {} }),
  };
  /** @type {Map<string, any>} */
  const meta = new Map();
  /** @type {any[]} */
  const made = [];
  /** @type {string[]} */
  const removed = [];
  /** @type {any[]} */
  const letters = [];
  let outrun = () => {};
  const runner = createRemoteThreads({
    remote: /** @type {any} */ (remote),
    sent: /** @type {any} */ ({ tag: "sends" }),
    sessions: {
      create: (args) => {
        if (o.noStandIn) throw new Error("no archive");
        made.push(args);
        const id = `st${made.length}`;
        meta.set(id, {});
        return { id };
      },
    },
    archive: () => ({ mergeMeta: (/** @type {string} */ id, /** @type {any} */ patch) => meta.set(id, { ...meta.get(id), ...patch }) }),
    letters: { send: (from, input) => (letters.push({ from, input }), { ok: true, text: "sent" }) },
    remove: async (id) => {
      removed.push(id);
      meta.delete(id);
    },
    wait: () => new Promise((r) => (outrun = () => r(undefined))),
  });
  return { runner, calls, made, meta, removed, letters, outrun: () => outrun() };
}
/** A start as app/threads.js hands it, its fields changed by `more`. @param {Record<string, unknown>} [more] @returns {any} */
const startOf = (more = {}) => ({
  starter: { id: "s1", title: "Lead chat" },
  brief: "Say hello.",
  title: "Hello",
  machine: "Box",
  model: null,
  models: ["claude-code/sonnet", "m-2"],
  effort: null,
  folder: "",
  cwd: "/repo",
  notify: false,
  mode: "auto",
  effective: { loop: { rules: [{ tool: "bash", pattern: "rm *", verdict: "deny" }, { tool: "bash", pattern: "ls *", verdict: "allow" }], addedFolders: ["/x"] } },
  ctx: { send: async () => true },
  ...more,
});

// (fails before: yes — rt2a: a thread could start on this machine alone)
test("a thread on another machine: on the first of this chat's models that answers there, in the mode that machine runs this chat's in, kept to what narrows, in a copy sent on the person's yes; its stand-in linked here, its brief posted there as its first turn", async () => {
  const m = machineSide();
  /** @type {any[]} */
  const asked = [];
  const t = await m.runner.start(startOf({ ctx: { send: async (/** @type {any} */ s) => (asked.push(s), true) } }));
  assert.deepEqual(t, { id: "st1", title: "Hello", model: "m-2", effort: null, folder: "/copies/widgets", branch: null, shares: null, made: false, asked: true, notify: false, machine: { name: "Box", chat: "c9", mode: "edit", sent: "auto", copy: true, stays: { allows: 1, folders: 1 } } });
  assert.equal(asked.length, 1, "the person asked once, on the turn's card");
  assert.deepEqual(m.calls.map((c) => c[0]), ["at", "copy-for", "copy-place", "chat", "brief"]);
  assert.deepEqual(m.calls[2], ["copy-place", "/repo", { tag: "sends" }], "the sub-agents' record of the person's yeses");
  assert.deepEqual(m.calls[3], ["chat", "m1", { cwd: "/copies/widgets", title: "Hello", model: "m-2", settings: { loop: { permissions: "auto" } }, lead: { chat: "s1", title: "Lead chat", notify: false, keeps: { loop: { rules: [{ tool: "bash", pattern: "rm *", verdict: "deny" }] } } } }]);
  assert.deepEqual(m.calls[4], ["brief", "m1", "c9", [briefBlock({ from: "s1", title: "Lead chat", brief: "Say hello." })]]);
  assert.deepEqual(m.made, [{ cwd: "/repo", model: "m-2", title: "Hello", thread: "s1" }], "its stand-in in the lead's folder, linked to the lead");
  assert.deepEqual(m.meta.get("st1").remoteThread, { machine: { id: "m1", name: "Box" }, chat: "c9", cwd: "/copies/widgets", model: "m-2", mode: "edit", copy: "cp1", cursor: 0, briefed: true });
  // A model named, an effort, a folder there: no copy, nobody asked.
  const named = machineSide();
  const t2 = await named.runner.start(startOf({ model: "m-1", effort: "high", folder: "/srv/widgets", mode: "edit", effective: {}, ctx: {} }));
  assert.deepEqual([t2.model, t2.folder, t2.asked, t2.machine?.copy, t2.machine?.mode], ["m-1", "/srv/widgets", false, false, "edit"]);
  assert.deepEqual(named.calls.map((c) => c[0]), ["at", "chat", "brief"]);
  assert.deepEqual(named.calls[1][2], { cwd: "/srv/widgets", title: "Hello", model: "m-1", settings: { model: { effort: "high" }, loop: { permissions: "edit" } }, lead: { chat: "s1", title: "Lead chat", notify: false } });
});

// (fails before: yes — rt2a)
test("refused in words before anything is made: a model that does not answer there, a machine that takes no thread, more rules than a thread is kept to, a copy the person did not allow, or no turn to ask in", async () => {
  /** @param {number} status @param {string | RegExp} words */
  const as = (status, words) => (/** @type {any} */ e) => e.status === status && (typeof words === "string" ? e.message === words : words.test(e.message));
  const lacks = machineSide();
  await assert.rejects(lacks.runner.start(startOf({ model: "m-9" })), as(400, "m-9 does not answer on Box: name a model that does (m-1, m-2)"));
  await assert.rejects(lacks.runner.start(startOf({ models: ["claude-code/sonnet"] })), as(400, "this chat's model (claude-code/sonnet) does not answer on Box: name a model that does (m-1, m-2)"));
  const many = machineSide({ at: { machine: { id: "m1", name: "Box" }, models: Array.from({ length: 10 }, (_, i) => `x-${i}`), modes: null } });
  await assert.rejects(many.runner.start(startOf({ model: "m-9" })), as(400, /: name a model that does \(x-0, x-1, x-2, x-3, x-4, x-5, x-6, x-7, and 2 more\)$/));
  const none = machineSide({ at: { machine: { id: "m1", name: "Box" }, models: [], modes: null } });
  await assert.rejects(none.runner.start(startOf()), as(400, /does not answer on Box, and no model answers there now$/));
  const old = machineSide({ at: new Error("Box takes no thread yet: update Filament on Box") });
  await assert.rejects(old.runner.start(startOf()), as(502, "Box takes no thread yet: update Filament on Box"));
  const rules = machineSide();
  const most = Array.from({ length: LEAD_KEEPS_MAX + 1 }, (_, i) => ({ tool: "bash", pattern: `x${i} *`, verdict: "deny" }));
  await assert.rejects(rules.runner.start(startOf({ effective: { loop: { rules: most } } })), as(400, /a thread on another machine is kept to \d+ at most$/));
  const no = machineSide();
  await assert.rejects(no.runner.start(startOf({ ctx: { send: async () => false } })), as(403, "no copy of widgets went to Box: the person said no"));
  const nobody = machineSide();
  await assert.rejects(nobody.runner.start(startOf({ ctx: {} })), as(403, "a project's first copy to Box needs the person's yes, and no turn of this chat runs now to ask it"));
  for (const m of [lacks, many, none, old, rules, no, nobody]) {
    assert.ok(!m.calls.some((c) => c[0] === "chat"), "no chat started there");
    assert.deepEqual(m.made, [], "no stand-in here");
  }
});

// (fails before: yes — rt2a)
test("a brief that machine refuses at once takes the start back, its chat there archived; one refused past the wait tells the lead by letter and takes it back; one taken past it is briefed; a stand-in that cannot be made archives its chat there", async () => {
  const early = machineSide({ brief: async () => ({ status: 400, why: "Box said m-1 cannot run now" }) });
  await assert.rejects(early.runner.start(startOf({ folder: "/w" })), (/** @type {any} */ e) => e.status === 400 && e.message === "the thread could not start on Box: Box said m-1 cannot run now");
  assert.deepEqual(early.removed, ["st1"]);
  assert.deepEqual(early.calls.at(-1), ["archive", "m1", "c9", true]);
  // No answer within its wait: started. Refused after it: its lead told by letter, and it is taken back.
  /** @type {(r: any) => void} */
  let answer = () => {};
  const late = machineSide({ brief: () => new Promise((r) => (answer = r)) });
  const going = late.runner.start(startOf({ folder: "/w" }));
  await until(() => late.calls.some((c) => c[0] === "brief"), "its brief posted");
  late.outrun();
  assert.equal((await going).id, "st1");
  assert.equal(late.meta.get("st1").remoteThread.briefed, false, "not taken yet");
  answer({ status: 409, why: "Box said the chat is busy" });
  await until(() => late.calls.at(-1)?.[0] === "archive", "its chat there archived");
  assert.deepEqual(late.removed, ["st1"]);
  assert.deepEqual(late.letters, [
    {
      from: "st1",
      input: { to: "s1", subject: "Hello: it did not start", text: `The thread "Hello" (st1) did not start on Box after all: its first turn was refused there (Box said the chat is busy). Filament took it back. Start it again, on another model or machine if that was why.` },
    },
  ]);
  // Taken past its wait: briefed then.
  const slow = machineSide({ brief: () => new Promise((r) => (answer = r)) });
  const going2 = slow.runner.start(startOf({ folder: "/w" }));
  await until(() => slow.calls.some((c) => c[0] === "brief"), "its brief posted");
  slow.outrun();
  await going2;
  answer(null);
  await until(() => slow.meta.get("st1")?.remoteThread?.briefed === true, "briefed once taken");
  assert.deepEqual([slow.removed, slow.letters], [[], []]);
  const lost = machineSide({ noStandIn: true });
  await assert.rejects(lost.runner.start(startOf({ folder: "/w" })), /no archive/);
  assert.deepEqual(lost.calls.at(-1), ["archive", "m1", "c9", true]);
  assert.ok(!lost.calls.some((c) => c[0] === "brief"), "no brief for a thread with no stand-in");
});

describe("a thread on another machine, from the machine of the chat that starts it", () => {
  const base = mkdtempSync(join(tmpdir(), "filament-remote-thread-"));
  /** The loop's chat's project, and a coding agent's chat's: one repository each, an origin each. */
  const widgets = join(base, "here", "widgets");
  const gadgets = join(base, "here", "gadgets");
  /** The copies folder there, a test's: a thread that names no folder works in a copy of its lead's project in it. */
  const copies = join(base, "copies");
  const copiesWas = process.env.FILAMENT_COPIES_DIR;
  /** The session methods the fake coding agent here is sent. */
  const sentTo = join(base, "acp-calls.jsonl");
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startTwoMachines>>} */
  let two;
  let deviceId = "";
  /** What the loop's agent here hands the thread tool at its next CALL THREAD. @type {Record<string, unknown>} */
  let next = {};
  let n = 0;
  const S = (/** @type {string} */ id) => `/api/sessions/${encodeURIComponent(id)}`;

  /**
   * The model behind both machines' chats: a message that says CALL THREAD has it call the thread tool with `next`, and
   * a call's result is said back (HEARD); anything else, a thread's brief there among it, is answered in words.
   * @param {any} call
   */
  const brain = async (call) => {
    if (call.kind !== "anthropic") return undefined;
    if (!call.body?.tools?.length) return anthropicReply("A title", { model: "m-1" });
    const last = call.body.messages?.at(-1);
    const results = resultsOf(last);
    if (results.length) return anthropicReply(`HEARD: ${results.join(" ")}`, { model: "m-1" });
    if (textOf(last).includes("CALL THREAD")) return anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [{ type: "tool_use", id: `tu_${++n}`, name: "thread", input: next }] });
    return anthropicReply("HELLO FROM THE THREAD", { model: "m-1" });
  };
  /** A chat of the person's here. @param {string} cwd @param {string} model */
  const chat = async (cwd, model) => {
    const r = await two.here.api("/api/sessions", { method: "POST", body: { cwd, model, preset: "plain" } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /** A turn of the person's here, as it is sent. @param {string} id @param {string} content */
  const send = (id, content) => two.here.api(`${S(id)}/turns`, { method: "POST", body: { content, stream: false, sendAsIs: true } });
  /** A turn of the person's here, ended: its reply. @param {string} id @param {string} content */
  const turn = async (id, content) => {
    const r = await send(id, content);
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  /** The person's press of Allow on the card of a project's first copy, in the chat, once it is up. @param {string} id */
  const allowCopy = (id) =>
    until(
      async () => {
        const asks = /** @type {any[]} */ ((await (await two.here.api(`${S(id)}/asks`)).json()).asks || []);
        const ask = asks.find((a) => a.form?.judged?.tool === SEND_COPY);
        if (!ask) return null;
        const r = await two.here.api(`${S(id)}/asks/${encodeURIComponent(ask.id)}/answer`, { method: "POST", body: { allow: true } });
        assert.equal(r.status, 200, await r.clone().text());
        return ask;
      },
      "the copy's card",
      { timeoutMs: 20_000 },
    );
  /** Here's archive. */
  const archiveHere = () => /** @type {any} */ (two.here.app).memory.archive;
  /** The threads a chat here started. @param {string} id @returns {string[]} */
  const threadsOf = (id) => archiveHere().threadsOf(id).started.map(String);
  /** The chats there, as its archive lists them. */
  const theirChats = async () => ((await (await two.there.api("/api/memory/sessions?limit=50")).json()).sessions || []).length;
  /** The first turn of a chat there, once it ended: its brief's. @param {string} id */
  const firstThere = (id) =>
    until(
      async () => {
        const t = /** @type {any} */ (await (await two.there.api(`${S(id)}/transcript`)).json()).turns?.[0];
        return t?.final ? t : null;
      },
      "the thread's first turn there",
      { timeoutMs: 20_000 },
    );
  /** Switch the agents' grant there, as its own computer does. @param {boolean} on */
  const grant = async (on) => {
    const r = await two.there.api(`/api/remote/devices/${encodeURIComponent(deviceId)}`, { method: "PATCH", body: { grants: { agents: on } } });
    assert.equal(r.status, 200, await r.clone().text());
  };

  before(async () => {
    process.env.FILAMENT_COPIES_DIR = copies;
    for (const [d, origin] of [
      [widgets, "https://github.com/acme/widgets.git"],
      [gadgets, "https://github.com/acme/gadgets.git"],
    ]) {
      mkdirSync(d, { recursive: true });
      gitIn(d, "init", "-q", "-b", "main");
      writeFileSync(join(d, "readme.md"), `${d}\n`);
      gitIn(d, "add", ".");
      gitIn(d, "commit", "-q", "-m", "first");
      gitIn(d, "remote", "add", "origin", origin);
    }
    up = await fakeUpstream(brain);
    const models = (/** @type {any} */ cfg) => {
      cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, models: ["m-1"] }];
      cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
      cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [], readerModel: "" };
    };
    two = await startTwoMachines({
      here: {
        memory: true,
        configure: (cfg) => {
          models(cfg);
          cfg.upstreams.push({ id: "coder", name: "coder", type: "acp", acp: { command: process.execPath, args: [FAKE_ACP_AGENT], env: { FAKE_ACP_CALLS: sentTo, FAKE_ACP_MCP_CAPS: "http" }, cwdDefault: gadgets, permissions: "allow-all", hints: false } });
          cfg.routes.push({ match: "coder/*", upstream: "coder", upstreamModel: "{1}", enabled: true });
        },
      },
      there: { configure: models },
    });
    // The agents' device, minted by here's full device and switched on by there's own computer; kept here as the
    // desktop app keeps it, sealed in remotes.json.
    const minted = await (await two.ask("/api/remote/agent-device", { method: "POST", headers: JSON_TYPE, body: "{}" })).json();
    deviceId = String(minted.device.id);
    createMachines({ dataDir: two.here.dataDir }).keep({ url: two.remote.url, fingerprint: two.remote.fingerprint, machine: two.remote.machine, device: minted.device, token: minted.token });
    await grant(true);
  });

  after(async () => {
    await two?.stop();
    await up?.close();
    if (copiesWas === undefined) delete process.env.FILAMENT_COPIES_DIR;
    else process.env.FILAMENT_COPIES_DIR = copiesWas;
    await removeDirs(base);
  });

  // (fails before: yes — the thread tool took no machine: the thread started here, in this chat's folder)
  test("the loop's agent starts a thread on Workstation: on this chat's model, in the mode that machine runs it in, in a copy sent on the person's yes; its chat there takes the brief as its first turn; its stand-in here is linked and counted, and runs no turn here", async () => {
    const lead = await chat(widgets, "m-1");
    next = { title: "Hello", brief: "Say hello to your lead.", machine: "workstation" };
    const going = turn(lead, "CALL THREAD");
    const ask = await allowCopy(lead);
    assert.match(String(ask.form.title), /^Send a copy of widgets to Workstation for the thread “Hello” to work in\? \d+ files?, /);
    const said = textOf(await going);
    const m = /^HEARD: Started the thread "Hello" \(([\w-]+)\) on (\S+) on Workstation, in edit mode there, in a copy of this chat's folder there \((.+)\), which the person allowed: it reads your brief now\. Write it with Filament's envelope tool, to: "([\w-]+)"\./.exec(said);
    assert.ok(m, said);
    const [, standIn, model, cwd, to] = m;
    assert.equal(to, standIn);
    assert.match(model, /m-1$/, "this chat's model, as that machine names it");
    // The tool the model here was offered took machine.
    const offered = up.received.find((c) => c.kind === "anthropic" && textOf(c.body?.messages?.at(-1)).includes("CALL THREAD"))?.body?.tools?.find((/** @type {any} */ t) => t.name === "thread");
    assert.equal(offered?.input_schema?.properties?.machine?.type, "string");
    // Its stand-in here: linked to the lead, counted on its limit, its chat there kept.
    assert.deepEqual(threadsOf(lead), [standIn]);
    assert.equal(Number(archiveHere().metaOf(lead, ["letters"])?.letters?.threads), 1, "counted as any thread");
    const rt = archiveHere().metaOf(standIn, ["remoteThread"])?.remoteThread;
    assert.deepEqual({ ...rt, chat: null, copy: null }, { machine: { id: two.there.machine.id, name: "Workstation" }, chat: null, cwd, model, mode: "edit", copy: null, cursor: 0, briefed: true });
    assert.ok(rt.copy, "the copy made there for it");
    // Its chat there: their agents', in the copy, its lead this chat; its first turn the brief, answered there.
    const there = /** @type {any} */ (two.there.app).memory.archive;
    const theirs = there.metaOf(rt.chat, ["agentDevice", "agentLead", "cwd"]);
    assert.deepEqual([theirs.agentDevice, theirs.agentLead?.chat, theirs.agentLead?.title, theirs.cwd], [deviceId, lead, archiveHere().getChain(lead)?.title ?? theirs.agentLead?.title, cwd]);
    assert.ok(cwd.toLowerCase().startsWith(copies.toLowerCase()), `a copy in its copies folder: ${cwd}`);
    const first = await firstThere(rt.chat);
    assert.deepEqual(first.brief, { from: lead }, "its first turn there is this chat's brief");
    assert.equal(textOf(first.final), "HELLO FROM THE THREAD");
    // The stand-in runs no turn here: its turns are its chat's, there.
    const r = await send(standIn, "hello");
    assert.equal(r.status, 409, await r.clone().text());
    assert.match(String((await r.json()).error), /^this thread runs on Workstation: write in it there, or send it a letter with the envelope tool$/);
  });

  // (fails before: yes — the thread tool took no machine)
  test("refused in words, nothing started there: a model that does not answer there, a machine not kept, the agents' grant off there", async () => {
    const lead = await chat(widgets, "m-1");
    const chats = await theirChats();
    next = { brief: "x", machine: "Workstation", model: "no-such-model" };
    assert.match(textOf(await turn(lead, "CALL THREAD")), /Not started: no-such-model does not answer on Workstation: name a model that does \(.*m-1/);
    next = { brief: "x", machine: "Nowhere" };
    assert.match(textOf(await turn(lead, "CALL THREAD")), /Not started: no machine "Nowhere" for this Filament's agents/);
    await grant(false);
    try {
      next = { brief: "x", machine: "Workstation" };
      assert.match(textOf(await turn(lead, "CALL THREAD")), /Not started: Workstation lets this Filament's agents work there no more/);
    } finally {
      await grant(true);
    }
    assert.equal(await theirChats(), chats);
    assert.deepEqual(threadsOf(lead), []);
  });

  // (fails before: yes — a coding agent's thread tool took no machine either)
  test("a coding agent's call starts one too: its tool takes machine, and its project's first copy to that machine is asked on its turn's card", async () => {
    const lead = await chat(gadgets, "coder/fake-a");
    const going = send(lead, `~mcpcall thread ${JSON.stringify({ title: "Coder hello", brief: "Say hello to your lead.", machine: "Workstation", model: "m-1" })}`);
    const ask = await allowCopy(lead);
    assert.match(String(ask.form.title), /^Send a copy of gadgets to Workstation for the thread “Coder hello” to work in\?/);
    const r = await going;
    assert.equal(r.status, 200, await r.clone().text());
    const said = textOf(await r.json());
    assert.match(said, /mcp:Started the thread "Coder hello" \([\w-]+\) on \S*m-1 on Workstation, in edit mode there, in a copy of this chat's folder there \(.+\), which the person allowed: it reads your brief now\./);
    const [standIn] = threadsOf(lead);
    assert.ok(standIn, "linked to its lead");
    const first = await firstThere(String(archiveHere().metaOf(standIn, ["remoteThread"])?.remoteThread?.chat));
    assert.equal(textOf(first.final), "HELLO FROM THE THREAD");
    const opened = opensIn(sentTo).at(-1);
    const listed = await toolsAt(String(opened?.mcpUrl));
    assert.equal(listed.thread?.inputSchema?.properties?.machine?.type, "string", "its session's thread tool takes machine");
  });
});
