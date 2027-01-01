// @ts-check
// Threads over more than one machine (the owner's of 2027-01-01: any agent asks for a thread on another machine, a
// thread that runs on another machine than its lead too). Three real Filaments of one person (helpers/two-machines.js),
// each letting the others' agents in: a chat on the PC starts a thread on the Mac, whose agent starts one on the laptop
// and one beside itself.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pairMachines, startMachine } from "./helpers/two-machines.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { SEND_COPY } from "../src/app/agent/remote-agents.js";
import { readRemotes } from "../src/services/machines/remotes.js";
import { THREAD_LIMITS, depthThere } from "../src/core/threads.js";

/** @typedef {Awaited<ReturnType<typeof startMachine>>} Machine */

test("a thread of a chat on another machine stands as deep as that machine says, at the deepest where it does not", () => {
  const lead = (/** @type {unknown} */ depth) => ({ agentDevice: "d", agentLead: { chat: "c", depth } });
  assert.deepEqual([lead(1), lead(2), lead(undefined), lead(0), lead("x"), { agentDevice: "d" }, {}, null].map((m) => depthThere(m)), [1, 2, THREAD_LIMITS.depth, THREAD_LIMITS.depth, THREAD_LIMITS.depth, THREAD_LIMITS.depth, 0, 0]);
});

describe("a thread on another machine starts threads", () => {
  const base = mkdtempSync(join(tmpdir(), "filament-nested-"));
  const widgets = join(base, "widgets");
  const was = process.env.FILAMENT_COPIES_DIR;
  /** @type {any} */ let ai;
  /** @type {Machine} */ let pc;
  /** @type {Machine} */ let mac;
  /** @type {Machine} */ let laptop;
  /** What a turn that says CALL THREAD hands the thread tool. @type {Record<string, unknown>} */
  let next = {};
  let n = 0;
  const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
  const S = (/** @type {string} */ id) => `/api/sessions/${encodeURIComponent(id)}`;
  /** @param {Machine} on @param {string} path @param {any} [o] */
  const ask = async (on, path, o) => {
    const r = await on.api(path, o);
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  /** @param {Machine} on @param {string} id @param {string[]} keys */
  const meta = (on, id, ...keys) => /** @type {any} */ (on.app).memory.archive.metaOf(id, keys) || {};
  /** @param {Machine} on @param {string} id @returns {string[]} */
  const started = (on, id) => /** @type {any} */ (on.app).memory.archive.threadsOf(id).started.map(String);
  const textOf = (/** @type {any} */ m) => (typeof m?.content === "string" ? m.content : (m?.content || []).map((/** @type {any} */ b) => b.text || "").join("\n"));
  const resultsOf = (/** @type {any} */ m) => (Array.isArray(m?.content) ? m.content : []).filter((/** @type {any} */ b) => b.type === "tool_result").map((/** @type {any} */ b) => textOf(b));
  /** A turn of the person's in a chat, its agent calling the thread tool with `input`: what the call answered. @param {Machine} on @param {string} id @param {Record<string, unknown>} input */
  const callThread = async (on, id, input) => {
    next = input;
    const r = await ask(on, `${S(id)}/turns`, { method: "POST", body: { content: "CALL THREAD", stream: false, sendAsIs: true } });
    return textOf(r);
  };
  /** @param {Machine} on @param {string} id */
  const allowCopy = (on, id) =>
    until(async () => {
      const a = (await ask(on, `${S(id)}/asks`)).asks?.find((/** @type {any} */ x) => x.form?.judged?.tool === SEND_COPY);
      if (!a) return null;
      await ask(on, `${S(id)}/asks/${encodeURIComponent(a.id)}/answer`, { method: "POST", body: { allow: true } });
      return a;
    }, "the copy's card", { timeoutMs: 20_000 });
  /** A chat's first turn, ended. @param {Machine} on @param {string} id */
  const firstTurn = (on, id) => until(async () => ((await ask(on, `${S(id)}/transcript`)).turns?.[0]?.final ? true : null), "its first turn", { timeoutMs: 20_000 });
  /** A chat of the PC's, and a thread of it on the Mac in a copy: its stand-in here, its chat there. @param {string} title */
  const middle = async (title) => {
    const lead = String((await ask(pc, "/api/sessions", { method: "POST", body: { cwd: widgets, model: "m-1", title: "The plan", settings: { loop: { permissions: "auto" } } } })).id);
    const { started: t } = await ask(pc, `${S(lead)}/threads`, { method: "POST", body: { brief: "Lead the middle.", title, machine: "Mac", copy: true } });
    await firstTurn(mac, t.machine.chat);
    return { lead, standIn: String(t.id), chat: String(t.machine.chat), cwd: String(t.folder) };
  };

  before(async () => {
    process.env.FILAMENT_COPIES_DIR = join(base, "copies");
    mkdirSync(widgets, { recursive: true });
    git(widgets, "init", "-q", "-b", "main");
    writeFileSync(join(widgets, "readme.md"), "widgets\n");
    git(widgets, "add", ".");
    git(widgets, "commit", "-q", "-m", "first");
    ai = await fakeUpstream(async (call) => {
      if (call.kind !== "anthropic") return undefined;
      if (!call.body?.tools?.length) return anthropicReply("A title", { model: "m-1" });
      const last = call.body.messages?.at(-1);
      const heard = resultsOf(last);
      if (heard.length) return anthropicReply(`HEARD: ${heard.join(" ")}`, { model: "m-1" });
      if (textOf(last).includes("CALL THREAD")) return anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [{ type: "tool_use", id: `tu_${++n}`, name: "thread", input: next }] });
      return anthropicReply("HELLO FROM THE THREAD", { model: "m-1" });
    });
    const open = async (/** @type {string} */ name) => {
      const at = { ways: /** @type {any[]} */ ([]) };
      const m = await startMachine({
        name,
        memory: true,
        configure: (/** @type {any} */ cfg) => {
          cfg.upstreams = [{ id: "m", name: "Mock AI", type: "anthropic", baseUrl: ai.url, apiKey: "s", enabled: true, models: ["m-1"] }];
          cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
          cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [], readerModel: "" };
        },
        overrides: { groupWays: () => at.ways, groupMs: 60_000 },
      });
      at.ways = [{ url: m.far, fingerprint: m.lan.fingerprint }];
      m.app.groupKeeper.look();
      return m;
    };
    [pc, mac, laptop] = await Promise.all(["PC", "Mac", "Laptop"].map(open));
    const json = { "content-type": "application/json", "x-filament-ui": "1" };
    for (const other of [mac, laptop]) {
      const pairing = await pairMachines(pc, other);
      const who = await ask(pc, "/api/group/introduction", { method: "POST", body: {} });
      const r = await pairing.ask("/api/group/join", { method: "POST", headers: json, body: JSON.stringify({ who, as: "own" }) });
      await ask(pc, "/api/group/machines", { method: "POST", body: { who: (await r.json()).who, role: "own" } });
    }
    const keeps = (/** @type {Machine} */ from, /** @type {Machine} */ to) => readRemotes(from.dataDir).some((r) => r.machine.id === to.machine.id && r.device.scope === "agent");
    await until(() => keeps(pc, mac) && keeps(mac, laptop) && keeps(mac, pc), "each lets the others' agents in", { timeoutMs: 20_000 });
  });
  after(async () => {
    await Promise.all([pc, mac, laptop].map((m) => m?.stop()));
    await ai?.close();
    if (was === undefined) delete process.env.FILAMENT_COPIES_DIR;
    else process.env.FILAMENT_COPIES_DIR = was;
    await removeDirs(base);
  });

  // (fails before: yes — the thread tool was in no chat of another machine's agents, and each start from one was refused)
  test("on a third machine and beside itself, in the mode it runs in there; what the third changes comes back to it; archived and brought back with it from the first machine", async () => {
    const b = await middle("Middle");
    assert.equal(meta(mac, b.chat, "agentLead").agentLead.depth, 1);

    // Its agent, on the Mac: the tool takes machine, its commands do not.
    const going = callThread(mac, b.chat, { title: "Onward", brief: "Go on.", machine: "Laptop" });
    const card = await Promise.race([allowCopy(mac, b.chat), going.then((said) => assert.fail(said))]);
    assert.match(JSON.stringify(card.form), /Send a copy of widgets to Laptop for the thread “Onward”/, "its project by its name, not its copy's folder");
    const said = await going;
    assert.match(said, /^HEARD: Started the thread "Onward" .* on Laptop, in edit mode there/, "no further than it runs itself on the Mac, which the PC's Full access does not reach");
    const tools = ai.received.findLast((/** @type {any} */ c) => textOf(c.body?.messages?.at(-1)).includes("CALL THREAD")).body.tools;
    const takes = (/** @type {string} */ name) => "machine" in (tools.find((/** @type {any} */ t) => t.name === name)?.input_schema.properties || {});
    assert.deepEqual([takes("thread"), takes("bash_background")], [true, false]);
    const [standIn] = started(mac, b.chat);
    const rt = meta(mac, standIn, "remoteThread").remoteThread;
    await firstTurn(laptop, rt.chat);
    assert.equal(meta(laptop, rt.chat, "agentLead").agentLead.depth, 2);

    // What it changes on the laptop comes onto its branch in the copy on the Mac.
    writeFileSync(join(rt.cwd, "onward.txt"), "from the laptop\n");
    await ask(mac, `${S(standIn)}/bring-back`, { method: "POST", body: {} });
    assert.equal(git(b.cwd, "show", `${rt.branch}:onward.txt`), "from the laptop");

    // One beside itself, in a worktree of its copy's.
    assert.match(await callThread(mac, b.chat, { title: "Beside", brief: "Stay near." }), /^HEARD: Started the thread "Beside" /);
    const beside = started(mac, b.chat).find((id) => id !== standIn) || "";
    await firstTurn(mac, beside);
    const at = meta(mac, beside, "cwd").cwd;
    assert.equal(dirname(at).toLowerCase(), dirname(b.cwd).toLowerCase(), "beside the copy, not in a folder of the Mac's own");

    // Threads go two levels deep over machines as on one.
    for (const [on, id] of /** @type {const} */ ([[mac, beside], [laptop, rt.chat]])) {
      const r = await on.api(`${S(id)}/threads`, { method: "POST", body: { brief: "Deeper." } });
      assert.equal(r.status, 403, await r.clone().text());
    }

    // The PC's Archive of its thread archives all of it, wherever it runs; Unarchive brings it all back.
    const all = () => [meta(mac, b.chat, "archived").archived, meta(mac, beside, "archived").archived, meta(mac, standIn, "archived").archived, meta(laptop, rt.chat, "archived").archived].map((x) => !!x);
    await ask(pc, `${S(b.standIn)}/archive`, { method: "POST", body: {} });
    await until(() => all().every(Boolean), "archived everywhere", { timeoutMs: 20_000 });
    await until(() => !existsSync(at), "its worktree put away");
    await ask(pc, `${S(b.standIn)}/settings`, { method: "PATCH", body: { patch: { display: { archived: false } } } });
    await until(() => !all().some(Boolean) && existsSync(at), "back everywhere", { timeoutMs: 20_000 });
  });

  // (fails before: yes — the review of 2027-01-01: its turn was refused in a worktree beside the folder, which no chat of the person's holds)
  test("one whose lead works in a folder of the person's there, no copy, shares that folder", async () => {
    const there = join(base, "gadgets");
    mkdirSync(there);
    git(there, "init", "-q", "-b", "main");
    writeFileSync(join(there, "readme.md"), "gadgets\n");
    git(there, "add", ".");
    git(there, "commit", "-q", "-m", "first");
    await ask(mac, "/api/sessions", { method: "POST", body: { cwd: there, model: "m-1" } });
    const lead = String((await ask(pc, "/api/sessions", { method: "POST", body: { cwd: widgets, model: "m-1" } })).id);
    const { started: t } = await ask(pc, `${S(lead)}/threads`, { method: "POST", body: { brief: "Work there.", machine: "Mac", folder: there } });
    await firstTurn(mac, t.machine.chat);
    const { started: beside } = await ask(mac, `${S(t.machine.chat)}/threads`, { method: "POST", body: { brief: "Stay near." } });
    await firstTurn(mac, beside.id);
    assert.equal(meta(mac, beside.id, "cwd").cwd.toLowerCase(), there.toLowerCase());
    assert.equal(git(there, "worktree", "list").split("\n").length, 1);
  });

  // (fails before: yes — as above: a start on its way made its thread though its starter had been archived, and nobody was over it)
  test("a start whose starter is archived meanwhile, or let in no more, ends in no thread, here or on another machine", async () => {
    const b = await middle("Cut short");
    const archive = /** @type {any} */ (mac.app).memory.archive;
    const chats = (/** @type {Machine} */ on) => /** @type {any} */ (on.app).memory.archive.chainIds().length;
    const before = [chats(mac), chats(laptop)];
    archive.mergeMeta(b.chat, { archived: true });
    for (const more of [{}, { machine: "Laptop", copy: true }]) {
      const r = await mac.api(`${S(b.chat)}/threads`, { method: "POST", body: { brief: "Too late.", ...more } });
      assert.deepEqual([r.status, (await r.json()).error], [403, "the chat that starts this thread was archived meanwhile"]);
    }
    assert.deepEqual(started(mac, b.chat), []);
    assert.equal(chats(mac), before[0]);
    const left = /** @type {any} */ (laptop.app).memory.archive.chainIds().at(-1);
    await until(() => chats(laptop) === before[1] || meta(laptop, left, "archived").archived, "what it made on the laptop archived");
    assert.equal(git(b.cwd, "branch", "--list", "thread/too-late"), "");
  });

  // (fails before: yes — as above: a thread kept the depth it was started at, whatever its lead became)
  test("how deep it stands follows its lead's place, and a chat whose thread there has threads goes under no other", async () => {
    const [b, c] = [await middle("Deep"), await middle("Shallow")];
    await callThread(mac, b.chat, { brief: "Stay near." });
    await until(() => meta(pc, b.standIn, "remoteThread").remoteThread.under?.threads === 1, "its machine says what stands under it");
    const top = String((await ask(pc, "/api/sessions", { method: "POST", body: { cwd: widgets, model: "m-1" } })).id);
    const attach = (/** @type {string} */ id) => pc.api(`${S(id)}/attach`, { method: "POST", body: { lead: top } });
    const no = await attach(b.lead);
    assert.deepEqual([no.status, /it and its threads would go 3/.test((await no.json()).error)], [409, true]);
    assert.equal((await attach(c.lead)).status, 200);
    const depth = () => meta(mac, c.chat, "agentLead").agentLead.depth;
    await until(() => depth() === 2, "two levels deep");
    assert.equal((await mac.api(`${S(c.chat)}/threads`, { method: "POST", body: { brief: "Deeper." } })).status, 403);
    await ask(pc, `${S(c.lead)}/detach`, { method: "POST", body: {} });
    await until(() => depth() === 1, "one again");
    // The archive's question counts those on the Mac too.
    assert.deepEqual((await ask(pc, `${S(b.lead)}/archive`)).threads[0].there, { machine: "Mac", threads: 1 });
  });

  // (fails before: yes — as above: one sent on in Full access ran on there though its starter's machine let nothing run so any more; and a detached one's worktree went with a copy made over)
  test("sent on in Full access, it ends as Without asking goes; a copy is held for a detached thread's worktree, and takes it along once it is cleared", async () => {
    const b = await middle("Trusted");
    const archive = /** @type {any} */ (mac.app).memory.archive;
    const device = meta(mac, b.chat, "agentDevice").agentDevice;
    const grants = (/** @type {Record<string, boolean>} */ set) => ask(mac, `/api/remote/devices/${encodeURIComponent(device)}`, { method: "PATCH", body: { grants: set } });
    await grants({ unasked: true });
    const ids = [];
    for (const mode of ["auto", "edit"]) {
      const { started: t } = await ask(mac, `${S(b.chat)}/threads`, { method: "POST", body: { brief: "Go on.", machine: "Laptop", copy: true } });
      await firstTurn(laptop, t.machine.chat);
      archive.updateMeta(t.id, (/** @type {any} */ m) => void (m.remoteThread.mode = mode), ["remoteThread"]);
      ids.push({ here: String(t.id), there: String(t.machine.chat) });
    }
    await grants({ unasked: false });
    await until(() => meta(laptop, ids[0].there, "archived").archived, "the one in Full access archived on the laptop");
    assert.equal(!!meta(mac, ids[1].here, "archived").archived, false);

    const { started: beside } = await ask(mac, `${S(b.chat)}/threads`, { method: "POST", body: { brief: "Stay near." } });
    await firstTurn(mac, beside.id);
    const at = meta(mac, beside.id, "cwd").cwd;
    await ask(mac, `${S(beside.id)}/detach`, { method: "POST", body: {} });
    await ask(pc, `${S(b.standIn)}/archive`, { method: "POST", body: {} });
    await until(() => meta(mac, b.chat, "archived").archived, "archived on the Mac");
    assert.equal(!!meta(mac, beside.id, "archived").archived, false);
    assert.notEqual((await middle("After")).cwd, b.cwd);
    await ask(mac, `/api/remote/devices/${encodeURIComponent(device)}/copies/clear`, { method: "POST", body: {} });
    assert.deepEqual([existsSync(b.cwd), existsSync(at), archive.hasChain(beside.id)], [false, false, false]);
  });

  test("the person's yes for a project holds for each copy of it; refused in words: another person's machine's chat, a lead that does not say how deep it stands; a copy is its thread's while a thread of it stands", async () => {
    const b = await middle("Second");
    // Its copy is another than the first thread's, of the same project: no second question.
    const { started: on } = await ask(mac, `${S(b.chat)}/threads`, { method: "POST", body: { brief: "Go on.", title: "Again", machine: "Laptop" } });
    await firstTurn(laptop, on.machine.chat);

    const start = async () => {
      const r = await mac.api(`${S(b.chat)}/threads`, { method: "POST", body: { brief: "One more." } });
      return [r.status, (await r.json()).error];
    };
    const kept = meta(mac, b.chat, "agentDevice", "agentLead");
    const archive = /** @type {any} */ (mac.app).memory.archive;
    archive.mergeMeta(b.chat, { agentDevice: "another-persons" });
    assert.equal((await start())[0], 403);
    archive.mergeMeta(b.chat, { agentDevice: kept.agentDevice, agentLead: { ...kept.agentLead, depth: undefined } });
    assert.equal((await start())[0], 403);
    archive.mergeMeta(b.chat, { agentLead: kept.agentLead });

    // Archived alone on the Mac, its copy stays its own: a thread of it still stands on it.
    await ask(mac, `${S(b.chat)}/archive`, { method: "POST", body: {} });
    const other = await middle("Third");
    assert.notEqual(other.cwd, b.cwd);

    // The PC let in no more: what its thread started on the laptop ends there.
    await ask(mac, `/api/group/machines/${(await ask(mac, "/api/group")).machines.find((/** @type {any} */ m) => m.id === pc.machine.id).mark}`, { method: "DELETE", body: { lost: true } });
    await until(() => meta(laptop, on.machine.chat, "archived").archived, "archived on the laptop", { timeoutMs: 20_000 });
    assert.match(meta(mac, String(on.id), "remoteThread").remoteThread.ended.why, /revoked/);
  });
});
