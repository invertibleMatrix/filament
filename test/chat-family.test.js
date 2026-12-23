// @ts-check
// A chat goes on on another machine with every thread under it, as one (Continue on another machine): the left bar's
// tree stands there as it stood here — the same order, titles and states, a thread of a thread and an archived one among
// them, those of another project in theirs —, and the lead and its threads write to each other as before. A thread that
// was detached stays, and is known there by its name and its machine. What of the family keeps it here is said in words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { gunzipSync } from "node:zlib";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { chatFamily } from "../src/app/sessions/chat-family.js";
import { outermost, worksIn } from "../src/core/chat-rows.js";
import { callAgentMemoryTool } from "../src/app/memory-tools.js";
import { computerName } from "../src/services/machine.js";
import { openBytes } from "../src/services/memory/archive-body.js";

test("a lead goes with its threads and theirs, and they stand there as they stood here, writing to each other", async () => {
  const up = await fakeUpstream(async (call) => (call.kind === "anthropic" ? anthropicReply("OK.", { model: "m-1" }) : undefined));
  const root = mkdtempSync(join(tmpdir(), "filament-family-"));
  const folder = (/** @type {string} */ side, /** @type {string} */ name) => join(root, side, name);
  for (const side of ["here", "there"]) for (const name of ["game", "tools"]) mkdirSync(folder(side, name), { recursive: true });
  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "full", roots: [root], readerModel: "" };
    cfg.memory.autopilot = { enabled: false };
  };
  const dirs = [root];
  let shim = await startApp({ memory: true, keep: true, configure });
  const archive = () => /** @type {import("../src/services/memory/archive.js").Archive} */ (shim.app.memory.archive);
  const post = async (/** @type {string} */ path, /** @type {any} */ body = {}) => {
    const r = await shim.api(path, { method: "POST", body });
    assert.ok(r.status < 300, `${path}: ${await r.clone().text()}`);
    return /** @type {any} */ (await r.json());
  };
  /** The left bar's rows of these chats, in its order, whole but for where their projects stand. @param {string} side @param {readonly string[]} ids */
  const bar = async (side, ids) => {
    const { sessions } = /** @type {any} */ (await (await shim.api("/api/memory/sessions?limit=200&archived=all")).json());
    return sessions.filter((/** @type {any} */ s) => ids.includes(s.id)).map((/** @type {any} */ s) => ({ ...s, project: undefined, cwd: relative(join(root, side), s.cwd) }));
  };
  const letter = (/** @type {string} */ from, /** @type {any} */ l) => /** @type {any} */ (shim.app).letters.send(from, l);
  try {
    dirs.push(shim.dataDir);
    const lead = String((await post("/api/sessions", { cwd: folder("here", "game"), model: "m-1", preset: "plain", title: "ShaderBall" })).id);
    await post(`/api/sessions/${lead}/turns`, { content: "hello", stream: false });
    const thread = async (/** @type {string} */ of, /** @type {string} */ title, /** @type {any} */ o = {}) => {
      const { started } = await post(`/api/sessions/${of}/threads`, { title, brief: "Look at it.", ...o });
      await until(() => archive().getTurns(started.id).at(-1)?.ended_at && !archive().metaOf(started.id, ["threadStart"])?.threadStart, `${title}'s first turn`);
      return String(started.id);
    };
    /** @type {string[]} */
    const threads = [];
    for (let n = 1; n <= 8; n++) threads.push(await thread(lead, `Thread ${n}`));
    threads.push(await thread(lead, "The tools", { folder: folder("here", "tools"), yes: true }));
    const under = await thread(threads[1], "Under thread 2");
    const left = await thread(lead, "On its own now");
    const apart = await thread(lead, "A matter kept apart");
    archive().mergeMeta(apart, { namedApart: true });
    assert.ok(letter(lead, { to: left, subject: "Before", text: "Goodbye." }).ok);
    assert.ok(letter(threads[0], { to: lead, subject: "Found", text: "The leak is in the pool." }).ok);
    assert.ok(letter(lead, { to: apart, subject: "Before", text: "Goodbye." }).ok);
    // Each of the letters wakes the one it went to.
    for (const id of [lead, left, apart]) await until(() => archive().getTurns(id).length === 2 && archive().getTurns(id).at(-1)?.ended_at, "woken by its letter");
    for (const id of [left, apart]) await post(`/api/sessions/${id}/detach`);
    await post(`/api/sessions/${threads[3]}/archive`, { archived: true });
    const pin = await shim.api(`/api/sessions/${lead}/settings`, { method: "PATCH", body: { patch: { display: { pinned: true } } } });
    assert.equal(pin.status, 200, await pin.text());
    await until(() => [lead, left, ...threads, under].every((id) => archive().getTurns(id).at(-1)?.ended_at && !shim.app.sessions.besideFacts(id).busy), "each at rest");

    const family = /** @type {NonNullable<ReturnType<typeof chatFamily>>} */ (chatFamily(archive(), lead));
    assert.deepEqual(family.ids, [lead, threads[0], threads[1], under, ...threads.slice(2)]);
    assert.deepEqual([family.projects.map((p) => p.cwd), family.folders, family.blockers], [["game", "tools"].map((n) => folder("here", n)), ["game", "tools"].map((n) => folder("here", n)), []]);
    const [stood, letters] = [await bar("here", family.ids), archive().db.prepare("SELECT COUNT(*) AS n FROM letters").get()?.n];
    assert.deepEqual([stood.length, stood.filter((/** @type {any} */ s) => s.pinned).length, stood.filter((/** @type {any} */ s) => s.archived).length], [11, 1, 1]);
    assert.deepEqual(stood.map((/** @type {any} */ s) => s.threadOf ?? null).sort(), [null, ...Array(9).fill(lead), threads[1]].sort());
    const seal = randomBytes(32);
    const [pack, at] = [join(root, "pack"), join(root, "staged")];
    const packed = await shim.app.chatPackages.pack(family.ids, { out: pack, seal });
    await shim.stop();

    // What two of them share is in the package once: a message each of the ten threads was briefed with, a letter of two.
    const lines = (/** @type {string[]} */ parts) => parts.flatMap((p) => gunzipSync(openBytes(readFileSync(join(pack, "parts", p)), seal)).toString("utf8").split("\n").filter(Boolean));
    const rows = lines(packed.parts.rows).map((l) => JSON.parse(l));
    const ids = rows.filter((/** @type {any} */ r) => r[0] === "letter").map((/** @type {any} */ r) => r[1].id);
    assert.deepEqual([ids.length, new Set(ids).size], [letters, letters]);
    const messages = lines(packed.parts.turns);
    assert.equal(new Set(messages).size, messages.length);

    shim = await startApp({ memory: true, keep: true, configure });
    dirs.push(shim.dataDir);
    const other = String((await post("/api/sessions", { cwd: folder("there", "game"), model: "m-1", title: "There already" })).id);
    await shim.app.chatPackages.stage({ from: pack, seal, at });
    const homes = ["game", "tools"].map((n) => ({ was: folder("here", n), now: folder("there", n) }));
    await shim.app.chatPackages.settle({ at, ids: family.ids, transfer: "t1", projects: homes.map((h) => archive().ensureProject(h.now).id), homes });
    assert.deepEqual(await bar("there", family.ids), stood, "the left bar's rows are the same, in the same order");
    assert.deepEqual(chatFamily(archive(), lead)?.ids, family.ids);
    assert.deepEqual(chatFamily(archive(), lead)?.folders, homes.map((h) => h.now));
    assert.equal(archive().getChain(left), null, "the one that was detached stayed");
    assert.deepEqual(chatFamily(archive(), other)?.ids, [other]);

    // They write to each other there, and a chat that stayed is named with its machine.
    await post(`/api/sessions/${lead}/turns`, { content: "Go on.", stream: false });
    const asked = letter(lead, { to: threads[1], subject: "The pool", text: "Is it fixed?", reply: true });
    assert.ok(asked.ok, asked.text);
    await until(() => archive().getTurns(threads[1]).length > stood.find((/** @type {any} */ s) => s.id === threads[1]).turns && archive().getTurns(threads[1]).at(-1)?.ended_at, "the thread woken by its letter");
    const answered = letter(threads[1], { answer: asked.sent.id, text: "It is." });
    assert.ok(answered.ok, answered.text);
    const gone = `the chat “On its own now” (${left}) is on ${computerName()}, where this chat was before it went on here`;
    assert.deepEqual(letter(lead, { to: left, subject: "Hello", text: "Still there?" }), { ok: false, text: `Not sent: ${gone}, and no letter goes there.` });
    const loaded = await callAgentMemoryTool(shim.app.memory, "filament_memory_load", { session: left }, { cwd: folder("there", "game"), upstream: "m", chain: lead, turn: null });
    assert.ok(loaded.includes(JSON.stringify(gone).slice(1, -1)), loaded);
    assert.deepEqual(archive().stayedThere(lead, apart), { title: "", on: computerName() }, "one whose name is its own alone is not named there");
  } finally {
    await shim.stop();
    await up.close();
    await removeDirs(...dirs);
  }
});

test("a thread goes with its lead, and one that runs on another machine keeps its family here, each in words", () => {
  /** @type {Record<string, any>} */
  const metas = { lead: { native: true, cwd: "H:\\game" }, one: { native: true, cwd: "H:\\game\\src", remoteThread: { machine: { id: "x", name: "Studio Mac" }, chat: "c9" } }, two: { native: true, cwd: "h:/trees/two", threadTree: { main: "H:\\game", folder: "H:\\trees\\two" } } };
  const started = /** @type {Record<string, string[]>} */ ({ lead: ["two", "one"] });
  const archive = /** @type {any} */ ({
    chainHead: (/** @type {string} */ id) => (metas[id] ? { id, title: { lead: "ShaderBall", one: "Lighting" }[id] ?? null, preview: "Fix the\nleak", project_id: "p1" } : null),
    getProject: () => ({ id: "p1", cwd: "H:\\game", name: "game" }),
    metaOf: (/** @type {string} */ id) => metas[id],
    threadsOf: (/** @type {string} */ id) => ({ from: id === "lead" ? null : "lead", started: started[id] ?? [] }),
  });
  const flowsOf = (/** @type {string} */ id) => (id === "two" ? [{ state: "holds", place: { kind: "worktree", folder: "H:\\trees\\ship", cwd: "H:\\trees\\ship\\src" }, steps: [] }, { state: "done", place: { folder: "H:\\trees\\old" }, steps: [] }] : []);
  const family = chatFamily(archive, "lead", { flowsOf });
  assert.deepEqual(family?.ids, ["lead", "one", "two"]);
  assert.deepEqual(family?.folders, ["H:\\game", "h:/trees/two", "H:\\trees\\ship"]);
  assert.deepEqual(family?.blockers, [{ code: "ELSEWHERE", chat: "one", text: "“Lighting” runs on Studio Mac: bring it back, or detach it, first." }]);
  assert.deepEqual(chatFamily(archive, "two")?.blockers, [{ code: "THREAD", chat: "lead", text: "“Fix the leak” is a thread of “ShaderBall” and goes with it: continue “ShaderBall” there, or detach this thread first." }]);
  assert.equal(chatFamily(archive, "none"), null);
});

test("a chat that is another program's, another machine's or a visitor's stays, and one its folder's copy would not be whole for, in words", () => {
  /** @type {Record<string, any>} */
  const meta = {};
  const archive = /** @type {any} */ ({
    chainHead: () => ({ id: "c1", title: "Lighting", client: "claude-code", project_id: "p1" }),
    getProject: () => ({ id: "p1", cwd: "H:\\game", name: "game" }),
    metaOf: () => meta,
    threadsOf: () => ({ from: null, started: [] }),
  });
  const said = (/** @type {any} */ m) => {
    for (const k of Object.keys(meta)) delete meta[k];
    Object.assign(meta, { cwd: "H:\\game" }, m);
    return chatFamily(archive, "c1")?.blockers.map((b) => [b.code, b.text]);
  };
  assert.deepEqual(said({ native: true }), []);
  assert.deepEqual(said({}), [["CLIENT", "“Lighting” is a chat of Claude Code, which Filament only keeps a record of: fork it, and continue the fork there."]]);
  assert.deepEqual(said({ native: true, agentDevice: "d1", agentFrom: "Studio Mac", copy: "k1" }), [["THEIRS", "“Lighting” was started from Studio Mac, which looks for it here."]]);
  assert.deepEqual(said({ native: true, visitor: "v1" }), [["VISITOR", "“Lighting” is a visitor's chat on your website, which this machine answers."]]);
  assert.deepEqual(said({ native: true, copy: "k1" }), [["COPY", "“Lighting” works in a copy another machine had made here, and brings its changes back from."]]);
  assert.deepEqual(said({ native: true, worktreeSet: "s1" }), [["WORKTREES", "“Lighting” works in worktrees of several repositories at once, which cannot be continued on another machine yet."]]);
  assert.deepEqual(said({ native: true, pendingProjectMove: { name: "Shaders" } }), [["MOVING", "“Lighting” waits to move to the project Shaders: let it, or cancel that, first."]]);
});

test("of the folders chats work in, those inside another go with it", () => {
  assert.deepEqual(worksIn({ cwd: "/a", places: ["/b", ""], tree: { worktree: "/c", main: "/z" }, flowBox: { place: { folder: "/d" } } }), ["/a", "/b", "/c", "/d"]);
  assert.deepEqual(outermost(["/a/b", "/a", "/ab", "/a/c"]), ["/a", "/ab"]);
  assert.deepEqual(outermost(["H:\\Game\\src", "h:/game", "H:\\Game"]), ["h:/game"]);
  assert.deepEqual(outermost(["/x", "/"]), ["/"]);
});
