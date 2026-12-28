// @ts-check
// What a phone sends goes once, however often it is asked again: its connection drops before the answer, so it asks
// again by the same `sendId` — a message, a new chat, a word into a running turn — and hears what the first one did,
// that minute or weeks later, after a restart too.
// (fails before: yes — a message asked again once its turn had ended ran again, one asked again while it ran heard only
// that the chat was busy, and a new chat and a note had no name to be asked again by)
import { describe, test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { removeDirs, upstreamControls } from "./helpers/wait.js";

describe("a message, a new chat and a note asked again by their own name", () => {
  const root = mkdtempSync(join(tmpdir(), "filament-send-once-"));
  const repo = join(root, "project");
  const controls = upstreamControls();
  /** The next reply, where a test holds one back. @type {((call: any) => any) | null} */
  let next = null;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */ let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */ let shim;
  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [root], readerModel: "" };
  };
  before(async () => {
    mkdirSync(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
    git("init", "-q");
    git("add", ".");
    git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "init");
    up = await fakeUpstream((call) => {
      const last = JSON.stringify((call.body?.messages || []).at(-1)?.content || "");
      if (last.includes("ask me") && !last.includes("tool_result"))
        return anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [{ type: "tool_use", id: "q1", name: "ask", input: { question: "Which name?" } }] });
      return next?.(call) ?? anthropicReply("ok", { model: "m-1" });
    });
    shim = await startApp({ memory: true, configure, keep: true });
  });
  afterEach(() => {
    next = null;
    controls.letGo();
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(root);
  });

  const post = async (/** @type {string} */ path, /** @type {any} */ body, /** @type {any} */ headers = {}) => {
    const r = await shim.api(`/api/${path}`, { method: "POST", body, headers });
    return { status: r.status, body: await r.json() };
  };
  const chat = async () => String((await post("sessions", { cwd: repo, model: "m-1" })).body.id);
  const say = (/** @type {string} */ id, /** @type {string} */ content, /** @type {string} */ sendId, /** @type {any} */ headers = {}) =>
    post(`sessions/${id}/turns`, { content, stream: false, sendId }, headers);
  /** What the person said in each turn of the chat. @param {string} id @returns {Promise<string[]>} */
  const said = async (id) => (await (await shim.api(`/api/sessions/${id}/transcript`)).json()).turns.map((/** @type {any} */ t) => (typeof t.user.content === "string" ? t.user.content : t.user.content.map((/** @type {any} */ b) => b.text).join("")));
  const chats = async () => (await (await shim.api("/api/memory/sessions?limit=500")).json()).sessions.length;

  test("a message whose turn ended runs no second time: its repeat is told which turn it became, twenty turns later and after a restart too", async () => {
    const id = await chat();
    assert.equal((await say(id, "first", "phone-first")).status, 200);
    const again = await say(id, "first", "phone-first");
    assert.deepEqual([again.status, again.body.sent, again.body.turn], [409, true, 1]);
    assert.ok(again.body.requestId, "and by which request, to read its run by");
    for (let i = 0; i < 21; i++) assert.equal((await say(id, `more ${i}`, `phone-more-${i}`)).status, 200);
    const late = await say(id, "first", "phone-first");
    assert.deepEqual([late.status, late.body.sent, late.body.turn], [409, true, 1]);
    assert.equal((await said(id)).length, 22);

    const dataDir = shim.dataDir;
    await shim.stop();
    shim = await startApp({ memory: true, configure, dataDir });
    const restarted = await say(id, "first", "phone-first");
    assert.deepEqual([restarted.status, restarted.body.sent, restarted.body.turn], [409, true, 1]);
    assert.equal((await said(id)).length, 22);
    // Another chat's own message may carry the same name: it is that chat's.
    assert.equal((await say(await chat(), "elsewhere", "phone-first")).status, 200);
  });

  test("a message asked again while its turn runs, or before it began, is the first one's still", async () => {
    const id = await chat();
    const held = controls.hold(anthropicReply("done", { model: "m-1" }));
    next = held.script;
    const both = [say(id, "slowly", "phone-slow"), say(id, "slowly", "phone-slow")];
    await held.arrived;
    const third = say(id, "slowly", "phone-slow");
    held.release();
    const got = await Promise.all([...both, third]);
    assert.deepEqual(got.map((r) => r.status).sort(), [200, 409, 409]);
    for (const r of got) if (r.status === 409) assert.deepEqual([r.body.sent, r.body.turn], [true, 1], JSON.stringify(r.body));
    assert.deepEqual(await said(id), ["slowly"]);
  });

  test("a message refused before its turn began is not taken for sent: asked again, it goes", async () => {
    const id = await chat();
    assert.equal((await say(id, "ask me", "phone-asks")).status, 200);
    const refused = await say(id, "not an answer", "phone-later", { "x-filament-asks": "none" });
    assert.deepEqual([refused.status, refused.body.guard], [409, "asks"]);
    assert.equal((await say(id, "a.txt", "phone-answer")).status, 200, "the question is answered");
    const again = await say(id, "a.txt", "phone-answer");
    assert.deepEqual([again.status, again.body.sent], [409, true], "and an answer asked again starts no turn of its own");
    assert.equal((await say(id, "not an answer", "phone-later", { "x-filament-asks": "none" })).status, 200);
    assert.equal((await say(id, "not an answer", "phone-later", { "x-filament-asks": "none" })).body.sent, true);
    assert.deepEqual(await said(id), ["ask me", "a.txt", "not an answer"]);
  });

  test("a new chat asked for twice is one chat, its repeat answered with it: at the same moment, later, and once it was deleted", async () => {
    const before = await chats();
    const ask = { cwd: repo, model: "m-1", title: "From the phone", sendId: "phone-chat-1", worktree: { name: "from-phone" } };
    const [a, b] = await Promise.all([post("sessions", ask), post("sessions", ask)]);
    assert.deepEqual([a.status, b.status], [200, 200], JSON.stringify([a.body, b.body]));
    const later = await post("sessions", ask);
    assert.deepEqual([b.body.id, later.body.id], [a.body.id, a.body.id]);
    assert.deepEqual([a.body.again, b.body.again, later.body.again], [undefined, true, true]);
    assert.deepEqual(later.body.worktree, a.body.worktree, "with where it works");
    assert.equal(await chats(), before + 1);

    assert.equal((await shim.api(`/api/memory/sessions/${a.body.id}/delete`, { method: "POST" })).status, 200);
    const gone = await post("sessions", ask);
    assert.deepEqual([gone.status, gone.body.id], [410, a.body.id], JSON.stringify(gone.body));
    assert.equal(await chats(), before);

    const wrong = { cwd: join(root, "nowhere"), model: "m-1", sendId: "phone-chat-2" };
    assert.notEqual((await post("sessions", wrong)).status, 200);
    const right = await post("sessions", { ...wrong, cwd: repo });
    assert.deepEqual([right.status, right.body.again], [200, undefined], "one that made nothing is asked for anew");
    const odd = await post("sessions", { cwd: repo, model: "m-1", sendId: "no" });
    assert.equal(odd.status, 400, "a name nobody could ask again by is refused, not left out");
  });

  test("a note asked again goes into the turn once, and once that turn ended its repeat still hears that it went", async () => {
    const id = await chat();
    const held = controls.hold(anthropicReply("done", { model: "m-1" }));
    next = held.script;
    const turn = say(id, "work", "phone-work");
    await held.arrived;
    const { runs } = await (await shim.api("/api/runs?kind=agent-turn")).json();
    const run = String(runs.find((/** @type {any} */ x) => x.status === "running").id);
    const note = { kind: "note", from: "harness", text: "mind the tests", sendId: "phone-note-1" };
    const first = await post(`runs/${run}/steer`, note);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const again = await post(`runs/${run}/steer`, note);
    assert.deepEqual([again.status, again.body.again, again.body.message.id], [200, true, first.body.message.id]);
    held.release();
    assert.equal((await turn).status, 200);
    const late = await post(`runs/${run}/steer`, note);
    assert.deepEqual([late.status, late.body.again, late.body.message.id], [200, true, first.body.message.id]);
    const other = await post(`runs/${run}/steer`, { ...note, sendId: "phone-note-2" });
    assert.equal(other.status, 409, "one that never went is told the run has ended");
    const { events } = await (await shim.api(`/api/runs/${run}/events?since=0&limit=5000`)).json();
    assert.deepEqual(events.filter((/** @type {any} */ e) => e.type === "steer").map((/** @type {any} */ e) => e.sendId), ["phone-note-1"], "the run names it as its sender did");
    // The phone that never heard of the note sends its words as the next message, by the same name.
    const asTurn = await say(id, "mind the tests", "phone-note-1");
    assert.deepEqual([asTurn.status, asTurn.body.sent, asTurn.body.message?.id], [409, true, first.body.message.id]);
    assert.equal((await say(id, "mind the tests", "phone-note-2")).status, 200);
  });
});
