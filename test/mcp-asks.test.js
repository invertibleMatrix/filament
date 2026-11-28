// @ts-check
// s6 g-asks: what an MCP server asks of Filament in the middle of a native turn's call, answered through the chat — its
// question on the call's card, the person's answer sent back as a client of its own would send it; its roots, the
// chat's folder, said again where a turn works in another; its sampling refused, as Filament does not serve it
// (g-sampling). Against the reference server (test/fixtures/mcp-reference-server.mjs), over stdio, streamable HTTP and
// the older HTTP+SSE.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectMcp } from "../src/adapters/tools/mcp-client.js";
import { rootsOf, tellRoots, turnHandlers } from "../src/app/agent/mcp-asks.js";
import { serve, theirs } from "./helpers/mcp-ref.js";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const toolUse = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input) => ({ type: "tool_use", id, name, input });
const reply = (/** @type {any[]} */ blocks, stop = "end_turn") => anthropicReply("", { model: "brain-model", stop, blocks, usage: { input_tokens: 30, output_tokens: 7 } });
/** The tool results a request carries last. @param {any[]} msgs */
const lastResults = (msgs) => {
  const m = msgs.at(-1);
  return Array.isArray(m?.content) ? m.content.filter((/** @type {any} */ c) => c?.type === "tool_result") : [];
};

describe("a server's questions in a native turn", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {string} */
  let root;
  /** @type {(call: any) => any} */
  let brain = () => undefined;
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-mcp-asks-"));
    up = await fakeUpstream(async (/** @type {any} */ call) => brain(call));
    shim = await startApp({
      memory: true,
      keep: true,
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "brain-model": { input: 1, output: 1, contextTokens: 200000 } } }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.autopilot = { enabled: false };
        cfg.memory.capture = { turns: true, learn: false };
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(shim.dataDir, root);
  });
  /** A chat with the server, its tools in every request. @param {any} spec */
  const chat = async (spec) => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain", settings: { plugins: { mcp: [{ ...spec, load: "core" }] } } } });
    if (r.status !== 200) assert.fail(`HTTP ${r.status}: ${await r.text()}`);
    return String((await r.json()).id);
  };
  /** @param {string} id @param {string} content */
  const start = async (id, content) => {
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: true, runEvents: true } });
    assert.equal(res.status, 200);
    return { res, runId: String(res.headers.get("x-filament-request-id")) };
  };
  /** @param {string} runId @returns {Promise<any[]>} */
  const runEvents = async (runId) => (await (await shim.api(`/api/runs/${encodeURIComponent(runId)}/events?since=0&limit=5000`)).json()).events || [];
  /** The server's question on its call's card, once it shows. @param {string} runId */
  const cardOf = (runId) => until(async () => (await runEvents(runId)).find((e) => e.type === "ask" && e.form?.from === "elicitation") || null, "the server's question on the call's card", { timeoutMs: 20_000 });

  // (fails before: yes — the client answered a server's question "not supported", and the card mode-less MCP forms
  // could not draw: the person was never asked, and the server heard -32601)
  for (const wire of /** @type {const} */ (["stdio", "http", "sse"])) {
    test(`over ${wire}: the question shows on the call's card, and the person's answer reaches the server as a client's own would`, { timeout: 60_000 }, async (t) => {
      const ref = await serve(t, wire);
      const id = await chat(ref.spec);
      /** @type {any[]} */
      const seen = [];
      brain = (/** @type {any} */ call) => {
        seen.push(call.body);
        return seen.length === 1 ? reply([toolUse("a1", "mcp__ref__ask", {})], "tool_use") : reply([{ type: "text", text: "Asked." }]);
      };
      up.reset();
      const { res, runId } = await start(id, "ask the server");
      const card = await cardOf(runId);
      assert.deepEqual(
        [card.call, card.waits, card.form.kind, card.form.agent, card.form.title, card.form.questions.map((/** @type {any} */ q) => [q.id, q.words, q.required])],
        ["a1", true, "question", "ref", "Which branch?", [["branch", "text", true]]],
      );
      const pressed = await shim.api(`/api/runs/${encodeURIComponent(runId)}/answer`, { method: "POST", body: { ask: card.id, outcome: "answered", answers: { branch: { chosen: [], words: "main" } } } });
      assert.equal(pressed.status, 200, await pressed.clone().text());
      await res.text();
      const tap = ref.tap();
      const [q] = theirs(tap, "elicitation/create");
      assert.deepEqual(q.answer, { jsonrpc: "2.0", id: q.asked.id, result: { action: "accept", content: { branch: "main" } } }, "what a client of its own sends");
      const [roots] = theirs(tap, "roots/list");
      assert.deepEqual(roots.answer.result, rootsOf(root), "its roots: the chat's folder");
      const [sampled] = theirs(tap, "sampling/createMessage");
      assert.equal(sampled.answer.error.code, -32601, "sampling is not served");
      const init = tap.find((e) => e.dir === "in" && e.msg?.method === "initialize").msg;
      assert.deepEqual(init.params.capabilities, { roots: { listChanged: true }, elicitation: {} });
      const events = await runEvents(runId);
      assert.deepEqual(events.filter((e) => e.type === "ask-end" && e.id === card.id).map((e) => [e.call, e.outcome]), [["a1", "answered"]]);
      assert.deepEqual(lastResults(seen[1].messages).map((/** @type {any} */ r) => r.content), ["asked"], "the call answered once the person did");
    });
  }

  // (fails before: yes — nothing let a server's question go when the turn that asked it stopped)
  test("a turn stopped while the question waits ends it on the card, and its call at the server", { timeout: 60_000 }, async (t) => {
    const ref = await serve(t, "stdio");
    const id = await chat(ref.spec);
    let n = 0;
    brain = () => (++n === 1 ? reply([toolUse("s1", "mcp__ref__ask", {})], "tool_use") : reply([{ type: "text", text: "Stopped." }]));
    up.reset();
    const { res, runId } = await start(id, "ask the server");
    const card = await cardOf(runId);
    const stopped = await shim.api(`/api/sessions/${encodeURIComponent(id)}/stop`, { method: "POST", body: {} });
    assert.ok(stopped.status < 300, `stop: HTTP ${stopped.status} ${await stopped.clone().text()}`);
    await res.text();
    const events = await runEvents(runId);
    assert.deepEqual(events.filter((e) => e.type === "ask-end" && e.id === card.id).map((e) => e.outcome), ["cancelled"]);
    const call = ref.tap().find((e) => e.dir === "in" && e.msg?.method === "tools/call").msg;
    await until(() => ref.tap().some((e) => e.dir === "in" && e.msg?.method === "notifications/cancelled" && e.msg.params.requestId === call.id), "the server told its call stopped");
  });
});

describe("a server's roots", () => {
  // (fails before: yes — roots were said once, as the folder the first turn gave, and never said to have changed)
  test("a turn in another folder tells the server its roots changed, and they answer that folder", { timeout: 30_000 }, async (t) => {
    const ref = await serve(t, "stdio");
    const one = mkdtempSync(join(tmpdir(), "filament-roots-"));
    const two = join(one, "moved");
    mkdirSync(two);
    t.after(() => removeDirs(one));
    let folder = one;
    const conn = await connectMcp(/** @type {any} */ (ref.spec), { timeoutMs: 20_000, handlers: { requests: { "roots/list": async (p, o) => turnHandlers(folder, () => {}).requests?.["roots/list"]?.(p, o) } } });
    t.after(() => conn.close());
    /** @type {WeakMap<object, string>} */
    const told = new WeakMap();
    const changes = () => ref.tap().filter((e) => e.dir === "in" && e.msg?.method === "notifications/roots/list_changed").length;
    tellRoots(told, [{ conn, fresh: true }], one);
    tellRoots(told, [{ conn, fresh: false }], one);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(changes(), 0, "made by this turn, then the same folder again: nothing to tell");
    folder = two;
    tellRoots(told, [{ conn, fresh: false }], two);
    await until(() => changes() === 1, "the server told its roots changed");
    const r = await conn.call("ask", {}, { raw: true });
    assert.deepEqual(r.structuredContent.roots, { result: rootsOf(two) });
    // (fails before: yes — the review of g-asks: a connection made behind an earlier turn, from that turn's folder, was
    // only noted by the next, which may work in another)
    tellRoots(new WeakMap(), [{ conn, fresh: false }], two);
    await until(() => changes() === 2, "a connection this turn did not make is told");
  });

  // (fails before: yes — the review of g-asks: a worker's servers of its own were told Filament answers their questions,
  // which nobody there answers, so a server that would carry on without asking asked and was cancelled)
  test("a worker's servers of its own are told only of roots; a chat's of questions too", () => {
    assert.deepEqual(Object.keys(turnHandlers("/w", () => {}, { asks: false }).requests || {}), ["roots/list"]);
    assert.deepEqual(Object.keys(turnHandlers("/w", () => {}).requests || {}), ["roots/list", "elicitation/create"]);
  });
});
