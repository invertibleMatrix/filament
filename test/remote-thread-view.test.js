// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createThreadViews } from "../src/app/sessions/thread-views.js";
import { runCli } from "../src/cli/main.js";
import { createApi } from "../src/ui/lib/api.js";
import { threadView } from "../src/ui/harness/lib/thread-view.js";
import { ownerHeaders } from "../src/services/owner.js";
import { PRESS_HEADER, setPressKey } from "../src/http/guards.js";
import { createMachines } from "../src/services/machines/index.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { keptForAgents, pairMachines, startTwoMachines } from "./helpers/two-machines.js";
import { removeDirs, until } from "./helpers/wait.js";
import { answerText } from "../src/core/turn-answer.js";

/** @param {any} call @param {number} [status] */
async function read(call, status = 200) {
  const response = await call;
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}
const ask = { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };
const requests = "/api/thread-views";

test("a laptop on a desktop sees one build thread only while the build server lets that device read it", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "filament-view-"));
  t.after(() => removeDirs(cwd));
  const finish = Promise.withResolvers();
  let compiling = false;
  const up = await fakeUpstream(async (call) => {
    if (call.kind !== "anthropic") return undefined;
    const last = call.body?.messages?.at(-1);
    if (call.body?.tools?.length && JSON.stringify(last)?.includes("Hold this build")) {
      compiling = true;
      await finish.promise;
      return anthropicReply("Compiled again", { model: "m-1" });
    }
    if (call.body?.tools?.length && JSON.stringify(last)?.includes("Check the build") &&
        !last?.content?.some?.((/** @type {any} */ b) => b.type === "tool_result")) {
      return anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [
        { type: "text", text: "I can run a check." },
        { type: "tool_use", id: "check1", name: "bash", input: { command: "node -e \"console.log('host-only')\"" } },
      ] });
    }
    return anthropicReply("Build finished", { model: "m-1" });
  });
  t.after(() => up.close());
  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, models: ["m-1"] }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [], readerModel: "" };
  };
  const laptop = await startTwoMachines({ scope: "view", there: { name: "Desktop", configure, memory: true } });
  const desk = laptop.there;
  const host = await keptForAgents(desk, { there: { name: "Build server", configure, memory: true } }).catch(async (e) => {
    await laptop.stop();
    throw e;
  });
  t.after(async () => {
    await host.stop();
    await laptop.stop();
  });
  const local = { method: "POST", body: { cwd, model: "m-1", preset: "plain" } };
  await read(host.api("/api/sessions", local));
  const lead = (await read(desk.api("/api/sessions", local))).id;
  const start = async (/** @type {string} */ brief) => {
    const body = { machine: host.machine.name, folder: cwd, model: "m-1", brief, yes: true };
    const { started } = await read(desk.api(`/api/sessions/${lead}/threads`, { method: "POST", body }));
    const chat = /** @type {any} */ (desk.app).memory.archive.metaOf(started.id, ["remoteThread"]).remoteThread.chat;
    await until(() => /** @type {any} */ (host.app).memory.archive.getTurns(chat)[0]?.final_hash, "the build answered", { timeoutMs: 20000 });
    return { chat, path: `/api/sessions/${started.id}/thread-view` };
  };
  const { path, chat } = await start("Build the game.");
  const standIn = path.split("/")[3];
  /** @param {string} dataDir @param {string[]} args */
  async function cli(dataDir, args) {
    /** @type {string[]} */
    const out = [], err = [];
    const code = await runCli(["threads", ...args, "--json"], {
      dataDir, out: (line) => out.push(line), err: (line) => err.push(line), write: () => {},
    });
    assert.equal(code, 0, err.join("\n"));
    return JSON.parse(out.join("\n"));
  }
  const direct = pinnedFetch(host.lan.fingerprint);
  assert.equal((await direct(`${host.far}/api/sessions/${chat}/transcript`)).status, 403);
  assert.equal((await read(laptop.ask(path), 403)).state, "lost");
  const headers = ownerHeaders(host.dataDir, host.url);
  await read(host.api(requests), 403);
  const list = async () => (await read(host.api(requests, { headers }))).views;
  assert.deepEqual(await list(), []);
  const onDesk = ["--machine", desk.machine.name];
  assert.equal((await cli(laptop.here.dataDir, ["request-view", standIn, ...onDesk])).state, "pending");
  const grant = (await cli(host.dataDir, ["views"])).views[0];
  assert.equal(grant.viewer, laptop.remote.device.id);
  await cli(host.dataDir, ["allow-view", grant.id]);
  const firstPage = await cli(laptop.here.dataDir, ["view", standIn, ...onDesk]);
  assert.equal(firstPage.turns[0].answer, "Build finished");
  await cli(host.dataDir, ["end-view", grant.id]);
  assert.equal((await read(laptop.ask(path), 403)).state, "lost");
  assert.equal((await read(laptop.ask(path, ask), 202)).state, "pending");
  await read(laptop.ask(path, ask), 202);
  const pending = await list();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].chat, chat);
  assert.equal(pending[0].viewer, laptop.remote.device.id);
  assert.equal(pending[0].state, "pending");
  const request = requests + "/" + pending[0].id;
  const allow = { method: "POST", headers, body: {} };
  assert.equal((await laptop.ask(request, ask)).status, 403);
  assert.equal((await read(laptop.ask(path), 202)).state, "pending");
  const full = await createMachines({ dataDir: desk.dataDir }).clientOf(host.machine.id);
  assert.equal(full.remote?.device.scope, "full");
  await assert.rejects(full.get("/thread-views"), { status: 403 });
  await assert.rejects(full.post("/thread-views/" + pending[0].id, {}), { status: 403 });
  await assert.rejects(full.post("/sessions/" + chat + "/thread-view-read", {}), { status: 403 });
  const press = randomBytes(32).toString("base64url");
  setPressKey(press);
  try {
    const denied = await read(host.api(request, allow), 403);
    assert.equal(denied.press, true);
    assert.equal((await list())[0].state, "pending");
    await read(host.api(request, { ...allow, headers: { ...headers, [PRESS_HEADER]: press } }));
  } finally {
    setPressKey("");
  }
  await read(host.api(request, allow), 409);
  const view = await read(laptop.ask(path));
  assert.equal(view.state, "watching");
  assert.deepEqual(view.turns, [{ n: 1, user: "Build the game.", answer: "Build finished" }]);
  assert.equal(JSON.stringify(view).includes(cwd), false);
  assert.equal((await laptop.ask(path + "?file=build.txt")).status, 400);
  for (const field of ["chat", "viewer", "hop", "file", "approve", "turn", "url"]) {
    assert.equal((await laptop.ask(path, { ...ask, body: JSON.stringify({ [field]: chat }) })).status, 400, field);
  }
  assert.equal((await laptop.ask(path + "-read", ask)).status, 403);
  assert.equal((await laptop.ask(path.replace("/thread-view", "/turns"), ask)).status, 403);
  const other = await start("A separate build.");
  assert.equal((await read(laptop.ask(other.path), 403)).state, "lost");
  await read(host.api(request, { method: "DELETE", headers }));
  assert.equal((await read(laptop.ask(path), 403)).state, "lost");
  assert.deepEqual(await list(), []);
  await read(laptop.ask(path, ask), 202);
  await read(host.api(requests + "/" + (await list())[0].id, allow));
  const dataDir = mkdtempSync(join(tmpdir(), "filament-other-"));
  t.after(() => removeDirs(dataDir));
  const twin = await pairMachines({ dataDir }, desk, { scope: "view", name: laptop.remote.device.name });
  assert.equal((await read(twin.ask(path), 403)).state, "lost");
  await read(laptop.ask(path));
  const hostApp = /** @type {any} */ (host.app);
  const id = "watch-ask";
  hostApp.runs.startRun({ id, kind: "coding-agent", meta: { chain: chat } });
  hostApp.events.publish("run:" + id, { type: "ask", waits: true, id: "card1", round: 1, form: { words: "host-only" } });
  const decision = await read(laptop.ask(path));
  assert.equal(decision.asking, true);
  assert.ok(!JSON.stringify(decision).includes("host-only"));
  hostApp.events.publish("run:" + id, { type: "ask-end", id: "card1", round: 1 });
  assert.equal((await read(laptop.ask(path))).asking, false);
  hostApp.runs.endRun(id);
  const thread = "/api/sessions/" + chat;
  const { subagent } = await read(host.api(thread + "/subagents", {
    method: "POST", body: { prompt: "Check the build", description: "Check", model: "m-1", deliver: false },
  }));
  const permission = await until(async () => (await read(host.api(thread + "/asks"))).asks.find((/** @type {any} */ q) => q.from === subagent.id),
    "the helper's permission", { timeoutMs: 20000 });
  assert.equal(permission.kind, "permission");
  assert.match(permission.command, /host-only/);
  assert.match(permission.question, /host-only/);
  const helper = await read(laptop.ask(path));
  await read(host.api(thread + "/asks/" + permission.id + "/answer", { method: "POST", body: { choice: "deny" } }));
  assert.equal(helper.asking, true);
  assert.ok(!JSON.stringify(helper).includes("host-only"));
  assert.ok(!JSON.stringify(helper).includes(subagent.id));
  assert.equal((await read(laptop.ask(path))).asking, false);
  await read(host.api(thread + "/turns", { method: "POST", body: { content: "Try another build", stream: false, sendAsIs: true } }));
  assert.ok((await read(laptop.ask(path))).turns.some((/** @type {any} */ turn) => turn.user === "Try another build"));
  /** @type {any} */ (host.app).memory.markRewound(decodeURIComponent(String(thread.split("/").at(-1))), { from: 2, by: "harness", what: "conversation" });
  assert.deepEqual((await read(laptop.ask(path))).turns, view.turns);
  const say = (/** @type {string} */ content) => read(host.api(thread + "/turns", { method: "POST", body: { content, stream: false } }));
  await say("Check the build");
  const waiting = await read(laptop.ask(path));
  assert.equal(waiting.asking, true);
  assert.equal(waiting.turns.at(-1).answer, "I can run a check.");
  assert.ok(!JSON.stringify(waiting).includes("host-only"));
  const question = waiting.turns.at(-1).n;
  await say("/status");
  await say("no");
  const resumed = await read(laptop.ask(path));
  assert.equal(resumed.asking, false);
  assert.equal(resumed.turns.at(-1).n, question + 2, "the command has its own archived turn");
  const previous = await read(laptop.ask(path + "?before=" + (question + 1)));
  assert.equal(previous.turns.at(-1).answer, "I can run a check.");
  assert.equal(resumed.turns.at(-2).answer, "I can run a check.");
  assert.equal(resumed.turns.at(-1).user, "");
  assert.equal(resumed.turns.at(-1).answer, "Build finished");
  assert.ok(!JSON.stringify(resumed).includes("host-only"));
  const memory = /** @type {any} */ (host.app).memory;
  for (const archived of [true, false]) {
    memory.patchSessionSettings(chat, { patch: { display: { archived } } }, { via: "test" });
    assert.equal(!!memory.archive.metaOf(chat, ["archived"]).archived, archived);
  }
  assert.equal((await read(laptop.ask(path), 403)).state, "lost");
  assert.deepEqual(await list(), []);
  await read(laptop.ask(path, ask), 202);
  await read(host.api(requests + "/" + (await list())[0].id, allow));
  let online = true;
  /** @type {import("../src/ui/harness/lib/thread-view.js").ThreadPage} */
  let page = { state: "opening" };
  const api = createApi({ fetchImpl: (url, opts) => {
    assert.equal(url, path);
    assert.equal(opts?.method || "GET", "GET");
    if (!online) throw new Error("disconnected");
    return laptop.ask(url, opts);
  } });
  const viewer = threadView({ api, id: standIn, show: (p) => { page = p; } });
  t.after(() => viewer.close());
  const refresh = async () => { await viewer.refresh(); return page; };
  const watching = async () => {
    const current = await refresh();
    assert.equal(current.state, "watching");
    return current;
  };
  assert.deepEqual((await watching()).turns, resumed.turns);
  const running = say("Hold this build");
  try {
    await until(() => compiling, "host started another build", { timeoutMs: 20000 });
    assert.equal((await watching()).busy, true);
    online = false;
    assert.deepEqual(await refresh(), { state: "offline" });
    online = true;
    assert.equal((await watching()).busy, true);
  } finally {
    finish.resolve(undefined);
    await running;
  }
  await watching();
  const compiled = await watching();
  assert.equal(compiled.turns.at(-1)?.answer, "Compiled again");
  assert.equal(compiled.turns.filter((t) => t.user === "Hold this build").length, 1);
  assert.equal(JSON.stringify(compiled).includes("host-only"), false);
  const paired = await pairMachines(laptop.here, host, { scope: "full" });
  const transcript = await read(paired.ask(thread + "/transcript"));
  assert.ok(JSON.stringify(transcript).includes("Compiled again"));
  for (const agents of [false, true]) {
    await read(host.api("/api/remote/devices/" + host.agents, { method: "PATCH", body: { grants: { agents } } }));
  }
  assert.deepEqual(await list(), []);
  assert.equal((await read(laptop.ask(path), 403)).state, "lost");
  assert.deepEqual(await refresh(), { state: "lost" });
  await read(laptop.ask(path, ask), 202);
  await read(host.api(requests + "/" + (await list())[0].id, allow));
  await watching();
  await read(desk.api("/api/remote/devices/" + laptop.remote.device.id, { method: "DELETE" }));
  assert.deepEqual(await refresh(), { state: "disconnected" });
  await read(paired.ask(thread + "/turns", { ...ask, body: JSON.stringify({ content: "Now connected directly", stream: false }) }));
  assert.ok(JSON.stringify(await read(paired.ask(thread + "/transcript"))).includes("Now connected directly"));
});

test("the host checks the route, the exact start and the owner's time limit on every page", () => {
  const chat = "build123", leadId = "desk1234", standIn = "desk5678";
  const host = randomUUID(), via = randomUUID(), device = randomUUID(), viewer = randomUUID(), start = randomUUID();
  const route = { via, leadId, standIn, start, viewer, visit: randomUUID(), name: "Laptop", machine: randomUUID(), before: null, request: true };
  let now = 1000, quiet = false;
  const turns = Array.from({ length: 17 }, (_, i) => ({
    n: i + 1, turnId: i + 1, user: { content: "Build" }, final: { content: "Done" }, meta: /** @type {any} */ ({ composed: {} }),
    requestIds: [String(i)], finished: true,
  }));
  turns[5].meta.apart = true;
  turns[6].meta.rewound = { line: "earlier" };
  turns[7].meta.by = "wake";
  turns[8].meta.command = "status";
  turns[9].meta.deliveries = 1;
  const privateWords = { type: "text", text: "private" };
  const said = { type: "text", text: "Build again" };
  Object.assign(turns[9], {
    user: { content: [privateWords, said, { type: "image", source: "private" }] },
    final: { content: [{ type: "tool_result", content: "private" }, { type: "thinking", text: "private" }, said] },
  });
  turns[10].final.content = "x".repeat(8200);
  turns[11].meta.notice = { kind: "ask" };
  turns[11].final.content = "private question";
  turns[12].meta.answers = turns[12].meta.resumes = "ask";
  turns[12].user.content = "private answer";
  turns[15].meta.notice = { kind: "permission" };
  turns[15].final.content = "private command";
  // A delivery is present before the service stamps the number of leading blocks.
  Object.assign(turns[16], { meta: {}, user: { content: [privateWords, said] }, final: null, finished: false });
  const meta = { agentDevice: device, agentLead: { chat: leadId, machine: via, start }, archived: false,
    paused: { requestId: "15", dangling: { content: [said, { type: "tool_use", input: "private" }] } } };
  const archive = {
    metaOf: (/** @type {string} */ id) => id === chat ? meta : null,
    chainHead: () => ({ title: "Build" }),
    turnAfter: (/** @type {string} */ id, /** @type {number} */ turn) => turns[turn] ? { id: turn + 1, meta: turns[turn].meta } : null,
    turnWork: () => ({ messages: [{ content: [{ type: "text", text: "Checking" }, { type: "tool_use", input: "private" }] }] }),
    turnBodies: (/** @type {string} */ id, /** @type {any} */ o) => turns.filter((t) => o.to === null || t.n <= o.to).slice(-o.last),
  };
  const views = createThreadViews(/** @type {any} */ ({
    memory: { archive }, self: () => host, now: () => now, quiet: () => quiet,
    devices: { onRevoke() {}, onGrant() {}, get: () => ({ scope: "agent", grants: { agents: true } }) },
    sessions: { threadState: () => ({ busy: true, asking: false, goesOn: true }), answerOf: (/** @type {any} */ t) => answerText([], t.final) },
    runs: { getRun: () => ({ meta: { chain: chat } }) },
    liveWords: { blocks: () => [{ type: "thinking", text: "private" }, { type: "text", text: "Running" }] },
  }));
  for (const change of [{ machine: host }, { machine: via }, { via: host }, { start: randomUUID() }, { leadId: standIn }])
    assert.equal(views.read(chat, device, { ...route, ...change }).state, "lost");
  assert.equal(views.read(chat, randomUUID(), route).state, "lost");
  assert.deepEqual(views.list(), []);
  assert.equal(views.read(chat, device, route).state, "pending");
  const old = views.list()[0];
  now = old.expiresAt;
  assert.equal(views.approve(old.id), false);
  views.read(chat, device, route);
  const { id } = views.list()[0];
  assert.notEqual(old.id, id);
  assert.equal(views.approve(id), true);
  const get = { ...route, request: false };
  const page = views.read(chat, device, get);
  assert.ok("turns" in page);
  assert.equal(page.older, 6);
  assert.equal(page.before, 18);
  assert.deepEqual(page.turns.map((item) => item.n), [10, 11, 12, 13, 14, 15, 16, 17]);
  assert.deepEqual(page.turns[0], { n: 10, user: "Build again", answer: "Build again" });
  assert.equal(page.turns[1].truncated, true);
  assert.equal(page.turns[1].answer.length, 8192);
  assert.equal(page.turns[2].answer, "Checking");
  assert.equal(page.turns[3].user, "");
  assert.equal(page.turns[6].answer, "Build again");
  assert.equal(page.turns.at(-1)?.answer, "Running");
  assert.equal(page.turns.at(-1)?.user, "");
  assert.equal(JSON.stringify(page).includes("private"), false);
  turns[16].meta = { composed: {}, deliveries: 1 };
  const finished = views.read(chat, device, get);
  assert.ok("turns" in finished);
  assert.equal(finished.turns.at(-1)?.user, "Build again");
  const earlier = views.read(chat, device, { ...get, before: page.older });
  assert.ok("turns" in earlier);
  assert.deepEqual(earlier.turns.map((item) => item.n), [1, 2, 3, 4, 5]);
  assert.equal(earlier.older, null);
  assert.equal(views.read(chat, device, { ...get, standIn: "desk1235" }).state, "lost");
  now += 15 * 60000;
  assert.equal(views.read(chat, device, get).state, "lost");
  assert.deepEqual(views.list(), []);
  views.read(chat, device, route);
  assert.ok(views.approve(views.list()[0].id));
  quiet = true;
  assert.equal(views.read(chat, device, get).state, "lost");
  quiet = false;
  assert.equal(views.read(chat, device, get).state, "lost");
  views.read(chat, device, route);
  assert.ok(views.approve(views.list()[0].id));
  const restored = { ...get, visit: randomUUID() };
  assert.equal(views.read(chat, device, restored).state, "lost");
  assert.equal(views.read(chat, device, { ...restored, request: true }).state, "pending");
  assert.equal(views.read(chat, device, get).state, "lost");
});

test("the desktop withholds an in-flight answer on sign-out, detachment or a change of device", async () => {
  const chat = "host1234", lead = "desk1234", id = "desk5678", viewer = randomUUID(), via = randomUUID();
  const device = { id: randomUUID() }, machine = { id: randomUUID() };
  const rt = { machine, chat, start: randomUUID(), briefed: true };
  let signedOut = false, detached = false, supported = true;
  let answer = () => {};
  const views = createThreadViews(/** @type {any} */ ({
    self: () => via, quiet: () => false,
    memory: { archive: {
      metaOf: (/** @type {string} */ key) => key === id ? { remoteThread: rt } : {},
      threadsOf: () => ({ from: detached ? null : lead }),
      chainHead: () => ({ native: true }),
    } },
    devices: {
      onRevoke() {}, onGrant() {},
      get: () => ({ id: viewer, scope: "view", name: "Viewer", revokedAt: signedOut ? 1 : null }),
    },
    machines: {
      find: () => ({ machine, device: { ...device } }),
      clientOf: async () => ({
        remote: { machine, device: { ...device } },
        state: { takes: supported ? ["thread-views"] : [] },
        post: async () => {
          answer();
          return { state: "watching", leftMs: 10000, turns: [], older: null, work: "private" };
        },
      }),
    },
  }));
  const watch = (request = false) => views.watch(id, viewer, request, null, new AbortController().signal);
  const first = await watch(true);
  assert.equal(first.state, "watching");
  assert.ok(!("work" in first));
  views.archived(id);
  assert.equal((await watch()).state, "lost");
  assert.equal((await watch(true)).state, "watching");
  views.archived(lead);
  assert.equal((await watch()).state, "lost");
  assert.equal((await watch(true)).state, "watching");
  answer = () => { signedOut = true; };
  assert.equal((await watch()).state, "lost");
  assert.equal(signedOut, true);
  signedOut = false;
  answer = () => { detached = true; };
  assert.equal((await watch()).state, "lost");
  assert.equal(detached, true);
  detached = false;
  answer = () => { device.id = randomUUID(); };
  assert.equal((await watch()).state, "lost");
  supported = false;
  assert.equal((await watch()).state, "unsupported");
});
