// @ts-check
// What a chat made and what its agent looked at, over all of its turns (app/sessions/made-list.js), through the app: the
// person's agent reads pictures, publishes an artifact and draws; the person closes things, puts them back and looks.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { createArtifactStore } from "../src/services/artifacts.js";

const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const png = (/** @type {number} */ fill) => Buffer.concat([PNG_START, Buffer.alloc(900, fill)]);
const usage = { input_tokens: 30, output_tokens: 7 };
let calls = 0;
/** @param {string} name @param {any} input */
const use = (name, input) => ({ type: "tool_use", id: `toolu_${++calls}`, name, input });
/** @param {any[]} blocks */
const does = (...blocks) => anthropicReply("", { model: "brain-model", stop: "tool_use", blocks, usage });
const says = (/** @type {string} */ text) => anthropicReply("", { model: "brain-model", stop: "end_turn", blocks: [{ type: "text", text }], usage });

describe("a chat's list of what was made and looked at", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {string} */
  let root;
  /** What the model answers next. @type {any[]} */
  let script = [];
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-made-list-"));
    for (const [i, name] of ["one", "two", "three"].entries()) writeFileSync(join(root, `${name}.png`), png(i + 1));
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? (script.shift() ?? says("done")) : undefined));
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root] };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(root);
  });

  const chat = async () => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model" } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /** @param {string} id @param {string} content @param {any[]} replies */
  const turn = async (id, content, ...replies) => {
    script = replies;
    const r = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    await r.text();
  };
  /** @param {string} id @returns {Promise<any>} */
  const list = async (id) => {
    const r = await shim.api(`/api/sessions/${id}/made`);
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  /** @param {string} id @param {any} body @returns {Promise<any>} */
  const mark = async (id, body) => {
    const r = await shim.api(`/api/sessions/${id}/made`, { method: "POST", body });
    return { status: r.status, ...(await r.json()) };
  };
  const files = (/** @type {any} */ g) => g.pictures.map((/** @type {any} */ p) => p.name);
  const titles = (/** @type {any[]} */ xs) => xs.map((x) => `${x.title}${x.closed ? " closed" : ""}${x.fresh ? " new" : ""}`);

  test("over all of its turns: what it made, newest first, and what it looked at under each message; closed, put back, changed since", async () => {
    const id = await chat();
    assert.deepEqual(await list(id), { made: [], looked: [] });
    await turn(id, "Look at the first two and draw it",
      does(use("read", { path: "one.png" })), does(use("read", { path: "two.png" })),
      does(use("show_visual", { title: "difficulty_curve", code: '<svg viewBox="0 0 10 10" width="100%"></svg>' })),
      says("drawn"));
    await turn(id, "Now the plan",
      does(use("read", { path: "two.png" })), does(use("read", { path: "three.png" })), does(use("read", { path: "two.png" })),
      does(use("artifact", { action: "publish", title: "Patch notes", html: "<h1>One</h1>" })),
      says("published"));

    const both = await list(id);
    assert.deepEqual(both.made.map((/** @type {any} */ x) => [x.kind, x.title, x.turn, x.fresh ?? false]), [["artifact", "Patch notes", 2, true], ["picture", "difficulty_curve", 1, false]], "never looked at: what the newest message made is new");
    assert.deepEqual([both.made[0].v, both.made[0].type, both.made[0].helper, both.made[0].visual], [1, "page", null, null]);
    assert.deepEqual(both.looked.map((/** @type {any} */ g) => [g.turn, files(g), g.gone]), [[2, ["three.png", "two.png"], 0], [1, ["one.png", "two.png"], 0]], "each picture once, where it was looked at last");
    const served = await shim.api(`/api/runs/images/${both.looked[1].pictures[0].ref}`);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), png(1));

    // Looked at: nothing is new, until something is made again.
    const [notes, curve] = both.made;
    assert.deepEqual(titles((await mark(id, { seen: notes.at })).made), ["Patch notes", "difficulty_curve"]);
    // Closed: said so, still there.
    const shut = await mark(id, { close: [{ key: notes.key, at: notes.at }, { key: curve.key, at: curve.at }, { key: both.looked[1].key, at: both.looked[1].at }] });
    assert.deepEqual(titles(shut.made), ["Patch notes closed", "difficulty_curve closed"]);
    assert.deepEqual(shut.looked.map((/** @type {any} */ g) => g.closed ?? false), [false, true]);
    assert.equal((await shim.api(`/api/artifacts/${notes.name}`)).status, 200, "closing deletes nothing");
    assert.deepEqual(titles((await mark(id, { open: [curve.key] })).made), ["Patch notes closed", "difficulty_curve"]);
    // The closed one published again: news, so it is back.
    await turn(id, "Again, longer", does(use("artifact", { action: "publish", id: notes.name, html: "<h1>Two</h1>" })), says("published"));
    const again = await list(id);
    assert.deepEqual(titles(again.made), ["Patch notes new", "difficulty_curve"]);
    assert.deepEqual([again.made[0].v, again.made[0].turn], [2, 3]);
    // A page that closes what it saw of it, meanwhile changed, does not close the change.
    assert.deepEqual(titles((await mark(id, { close: [{ key: notes.key, at: notes.at }] })).made), ["Patch notes new", "difficulty_curve"]);

    // Its marks are the chat's: another chat's list has none of it, and one that made nothing marks nothing.
    const other = await chat();
    assert.deepEqual(await mark(other, { close: [{ key: notes.key, at: notes.at }] }), { status: 200, made: [], looked: [] });
  });

  test("the turn a thing was made in: a helper's, the one that launched it, however late it publishes; a drawing kept as an artifact, the drawing's", async () => {
    const id = await chat();
    await turn(id, "Draw it", does(use("show_visual", { title: "curve", code: '<svg viewBox="0 0 10 10" width="100%"></svg>' })), says("drawn"));
    await turn(id, "And a plan", does(use("artifact", { action: "publish", title: "Plan", html: "<p>1</p>" })), says("published"));
    const store = createArtifactStore({ dataDir: shim.dataDir });
    const [plan, curve] = (await list(id)).made;
    assert.equal(store.get(plan.name)?.versions[0].by.turn, 2, "a version says its turn");
    /** @param {any} by */
    const late = (by) => {
      const r = store.publish({ title: "Late", files: [{ path: "index.html", data: Buffer.from("<p>late</p>") }], by: { chain: id, model: "m", folder: root, helper: "sa_1", exchange: 1, call: "c9", ...by }, who: null });
      assert.ok(r.ok);
      return r.artifact.name;
    };
    // The person keeps the drawing now, two turns on: it is no news to them.
    const kept = await (await shim.api("/api/artifacts", { method: "POST", body: { visual: { chain: id, turn: 1, id: curve.id } } })).json();
    const [launched, before] = [late({ turn: 1 }), late({})];
    const made = new Map((await list(id)).made.map((/** @type {any} */ x) => [x.name ?? x.id, x]));
    assert.deepEqual([made.get(launched).turn, made.get(launched).helper, made.get(launched).exchange, made.get(launched).fresh], [1, "sa_1", 1, true]);
    assert.equal(made.get(before).turn, 2, "one kept before versions said their turn: by its time");
    assert.deepEqual([made.get(kept.name).turn, made.get(kept.name).visual, made.get(kept.name).fresh ?? false, made.has(curve.id)], [1, curve.id, false, false], "one thing, where it was drawn");
  });

  test("what the person closed stays closed while it is out of the lists: its turn rewound, its pictures' log on another machine", async () => {
    const id = await chat();
    await turn(id, "Look", does(use("read", { path: "one.png" })), says("seen"));
    await turn(id, "Draw", does(use("show_visual", { title: "curve", code: '<svg viewBox="0 0 10 10" width="100%"></svg>' })), says("drawn"));
    const { made: [curve], looked: [first] } = await list(id);
    await mark(id, { close: [curve, first].map(({ key, at }) => ({ key, at })) });
    const runs = join(shim.dataDir, "runs");
    const logs = readdirSync(runs).filter((f) => f.endsWith(".jsonl") && readFileSync(join(runs, f), "utf8").includes('"images":[{"ref"'));
    for (const f of logs) renameSync(join(runs, f), join(runs, `${f}.away`));
    /** @type {any} */ (shim.app.memory).markRewound(id, { from: 2, by: "harness", what: "conversation" });
    assert.deepEqual(await list(id), { made: [], looked: [] });
    await mark(id, { seen: 1 });
    for (const f of logs) renameSync(join(runs, `${f}.away`), join(runs, f));
    // The turn is on the chat's line again, as a rewind an older version took back left it.
    for (const t of /** @type {any} */ (shim.app.memory).archive.getTurns(id)) /** @type {any} */ (shim.app.memory).archive.mergeTurnMeta(t.id, { rewound: undefined });
    const back = await list(id);
    assert.deepEqual([titles(back.made).map((t) => t.replace(" new", "")), back.looked.map((/** @type {any} */ g) => g.closed)], [["curve closed"], [true]]);
    // One whose artifact is deleted leaves no mark behind.
    await turn(id, "publish", does(use("artifact", { action: "publish", title: "Plan", html: "<p>1</p>" })), says("published"));
    const [plan] = (await list(id)).made;
    await mark(id, { close: [{ key: plan.key, at: plan.at }] });
    const closed = () => Object.keys(/** @type {any} */ (shim.app.memory).archive.metaOf(id, ["madeList"]).madeList.closed).sort();
    assert.ok(closed().includes(plan.key));
    assert.equal((await shim.api(`/api/artifacts/${plan.name}`, { method: "DELETE" })).status, 200);
    await mark(id, { seen: 2 });
    assert.deepEqual(closed(), [curve.key, first.key].sort());
  });

  test("what Filament no longer keeps is counted, not shown; a group with none left goes", async () => {
    const id = await chat();
    await turn(id, "one", does(use("read", { path: "one.png" })), says("seen"));
    await turn(id, "two and three", does(use("read", { path: "two.png" })), does(use("read", { path: "three.png" })), says("seen"));
    const [last, first] = (await list(id)).looked;
    const dir = join(shim.dataDir, "runs", "images");
    for (const p of [first.pictures[0], last.pictures[0]]) rmSync(join(dir, p.ref));
    assert.equal(readdirSync(dir).length, 1);
    // Swept, as the pictures past the cap are: the store reads its folder anew.
    await shim.app.runs.sweep();
    const left = (await list(id)).looked;
    assert.deepEqual(left.map((/** @type {any} */ g) => [g.turn, files(g), g.gone]), [[2, ["three.png"], 1]]);
  });

  test("refused in words: a chat that is not there, marks that are not marks", async () => {
    assert.equal((await shim.api("/api/sessions/nope/made")).status, 404);
    const id = await chat();
    for (const body of [{ close: ["artifact:x"] }, { open: "artifact:x" }, { seen: "now" }]) assert.equal((await mark(id, body)).status, 400, JSON.stringify(body));
  });

  test("a chat's other windows hear of its marks, and of an artifact by the chat that made it", async () => {
    const id = await chat();
    /** @type {any[]} */
    const heard = [];
    const off = shim.app.events.subscribe("*", (/** @type {any} */ e) => heard.push(e.payload ?? e));
    await turn(id, "publish", does(use("artifact", { action: "publish", title: "Plan", html: "<p>1</p>" })), says("published"));
    const [plan] = (await list(id)).made;
    await mark(id, { close: [{ key: plan.key, at: plan.at }] });
    await until(() => heard.some((e) => e.type === "made" && e.chainId === id), "the marks told");
    const told = heard.filter((e) => e.type === "made").length;
    await mark(id, { close: [{ key: plan.key, at: plan.at }] });
    assert.equal(heard.filter((e) => e.type === "made").length, told, "nothing changed: nothing told");
    assert.ok(heard.some((e) => e.type === "artifact" && e.name === plan.name && e.chainId === id));
    off?.();
  });
});
