// @ts-check
// s6 g-asks: what an MCP server asks of Filament in the middle of a native turn's call, answered through the chat — its
// question on the call's card, the person's answer sent back as a client of its own would send it; its roots, the
// chat's folder, said again where a turn works in another; that the chat's model write for it (g-sampling), on the
// call's card too, written only on the person's yes. Against the reference server
// (test/fixtures/mcp-reference-server.mjs), over stdio, streamable HTTP and the older HTTP+SSE.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectMcp } from "../src/adapters/tools/mcp-client.js";
import { callServes, rootsOf, samplingAsked, tellRoots, turnHandlers } from "../src/app/agent/mcp-asks.js";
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
  /** A server's ask on its call's card, once it shows: a question (`elicitation`), or that the model write (`mcp-sampling`). @param {string} runId @param {string} [from] */
  const cardOf = (runId, from = "elicitation") => until(async () => (await runEvents(runId)).find((e) => e.type === "ask" && e.form?.from === from) || null, `the server's ${from} on the call's card`, { timeoutMs: 20_000 });
  /** @param {string} runId @param {any} card @param {any} answer */
  const press = async (runId, card, answer) => {
    const pressed = await shim.api(`/api/runs/${encodeURIComponent(runId)}/answer`, { method: "POST", body: { ask: card.id, ...answer } });
    assert.equal(pressed.status, 200, await pressed.clone().text());
  };

  // (fails before: yes — the client answered a server's question "not supported", and the card mode-less MCP forms
  // could not draw: the person was never asked, and the server heard -32601; g-sampling: its sampling was answered
  // -32601, and initialize said none was served)
  for (const wire of /** @type {const} */ (["stdio", "http", "sse"])) {
    test(`over ${wire}: the question and the sampling show on the call's card, and the person's answers reach the server as a client's own would`, { timeout: 60_000 }, async (t) => {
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
      await press(runId, card, { outcome: "answered", answers: { branch: { chosen: [], words: "main" } } });
      const sampling = await cardOf(runId, "mcp-sampling");
      assert.deepEqual([sampling.call, sampling.form.agent, sampling.form.questions[0].prompt], ["a1", "ref", "Asked: Say hi"]);
      await press(runId, sampling, { outcome: "answered", answers: { sampling: { chosen: ["deny"], words: "not from a test" } } });
      await res.text();
      const tap = ref.tap();
      const [q] = theirs(tap, "elicitation/create");
      assert.deepEqual(q.answer, { jsonrpc: "2.0", id: q.asked.id, result: { action: "accept", content: { branch: "main" } } }, "what a client of its own sends");
      const [roots] = theirs(tap, "roots/list");
      assert.deepEqual(roots.answer.result, rootsOf(root), "its roots: the chat's folder");
      const [sampled] = theirs(tap, "sampling/createMessage");
      assert.deepEqual(sampled.answer.error, { code: -1, message: "The person refused this sampling request: not from a test" }, "refused in the person's words");
      const init = tap.find((e) => e.dir === "in" && e.msg?.method === "initialize").msg;
      assert.deepEqual(init.params.capabilities, { roots: { listChanged: true }, sampling: {}, elicitation: {} });
      const events = await runEvents(runId);
      assert.deepEqual(events.filter((e) => e.type === "ask-end" && (e.id === card.id || e.id === sampling.id)).map((e) => [e.call, e.outcome]), [["a1", "answered"], ["a1", "answered"]]);
      assert.equal(seen.length, 2, "no model wrote for the server: the person said no");
      assert.deepEqual(lastResults(seen[1].messages).map((/** @type {any} */ r) => r.content), ["asked"], "the call answered once the person did");
    });
  }

  // (fails before: yes — sampling was never served: the server heard -32601, and no model wrote for it)
  test("the person's yes on a sampling card has the chat's model write what the server asks, from its words alone, and the server gets what it wrote", { timeout: 60_000 }, async (t) => {
    const ref = await serve(t, "stdio");
    const id = await chat(ref.spec);
    const sampling = { systemPrompt: "You answer in three words.", messages: [{ role: "user", content: { type: "text", text: "Greet the team" } }], maxTokens: 20, modelPreferences: { hints: [{ name: "claude-haiku" }] }, includeContext: "thisServer" };
    /** @type {any[]} */
    const seen = [];
    /** @type {any[]} */
    const written = [];
    brain = (/** @type {any} */ call) => {
      // The chat's own requests carry its conversation; what the model writes for the server, the server's words alone.
      if (!JSON.stringify(call.body).includes("have the server sample")) return (written.push(call.body), reply([{ type: "text", text: "Hello there, team." }]));
      seen.push(call.body);
      return seen.length === 1 ? reply([toolUse("s1", "mcp__ref__ask", { sampling })], "tool_use") : reply([{ type: "text", text: "Sampled." }]);
    };
    up.reset();
    const { res, runId } = await start(id, "have the server sample");
    const card = await cardOf(runId, "mcp-sampling");
    assert.deepEqual(
      [card.form.kind, card.form.title, card.form.questions[0].prompt, card.form.questions[0].choices.map((/** @type {any} */ c) => c.id)],
      ["question", "May brain-model write what this MCP server asks?", "System: You answer in three words.\n\nAsked: Greet the team", ["allow", "deny"]],
    );
    assert.match(card.form.questions[0].choices[0].description, /^It reads about \d+ tokens and writes at most 20, /, "what it reads, and the most the server asked for");
    assert.equal(written.length, 0, "nothing written before the person's yes");
    await press(runId, card, { outcome: "answered", answers: { sampling: { chosen: ["allow"] } } });
    await res.text();
    assert.equal(written.length, 1);
    assert.equal(written[0].model, "brain-model", "the chat's model, whatever the server prefers");
    assert.equal(written[0].max_tokens, 20);
    assert.match(JSON.stringify(written[0].system), /You answer in three words\./);
    const words = (/** @type {any} */ c) => (typeof c === "string" ? [c] : c.map((/** @type {any} */ b) => b.text));
    assert.deepEqual(written[0].messages.map((/** @type {any} */ m) => [m.role, words(m.content)]), [["user", ["Greet the team"]]], "the server's messages alone, none of the chat's");
    assert.equal(written[0].tools, undefined, "no tools");
    const [sampled] = theirs(ref.tap(), "sampling/createMessage");
    assert.deepEqual(sampled.answer.result, { role: "assistant", content: { type: "text", text: "Hello there, team." }, model: "brain-model", stopReason: "endTurn" });
    assert.deepEqual(lastResults(seen[1].messages).map((/** @type {any} */ r) => r.content), ["sampled"]);
  });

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
  test("a worker's servers of its own are told only of roots; a chat's of questions and sampling too", () => {
    assert.deepEqual(Object.keys(turnHandlers("/w", () => {}, { asks: false }).requests || {}), ["roots/list"]);
    assert.deepEqual(Object.keys(turnHandlers("/w", () => {}).requests || {}), ["roots/list", "elicitation/create", "sampling/createMessage"]);
  });
});

describe("a server's sampling, read and refused", () => {
  const signal = new AbortController().signal;
  // (fails before: yes — g-sampling: no sampling was served at all)
  test("asked outside any call, where no card can take it, it is refused in words and said on the turn", async () => {
    /** @type {string[]} */
    const said = [];
    const outside = turnHandlers("/w", (l) => void said.push(l)).requests?.["sampling/createMessage"];
    await assert.rejects(/** @type {any} */ (outside)({ messages: [{ role: "user", content: { type: "text", text: "hi" } }], maxTokens: 5 }, { signal }), (/** @type {any} */ e) => e.code === -1 && /only in the middle of a call of its tools/.test(e.message));
    assert.deepEqual(said, ["agent: an MCP server asked the chat's model to write for it outside any call of its tools, where no card can take it: refused"]);
  });

  test("words and pictures are handed on; sound, tools, a role of its own and a most that is no number are refused, the card never put up", async () => {
    const pic = { type: "image", data: "aGk=", mimeType: "image/png" };
    assert.deepEqual(samplingAsked({ systemPrompt: "s", messages: [{ role: "user", content: [{ type: "text", text: "look" }, pic] }, { role: "assistant", content: { type: "text", text: "a" } }], maxTokens: 9, stopSequences: ["END", 3] }), {
      system: "s",
      messages: [
        { role: "user", content: [{ type: "text", text: "look" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "aGk=" } }] },
        { role: "assistant", content: [{ type: "text", text: "a" }] },
      ],
      most: 9,
      stops: ["END"],
    });
    const hi = [{ role: "user", content: { type: "text", text: "hi" } }];
    assert.equal(samplingAsked({ messages: [{ role: "user", content: { type: "audio", data: "x", mimeType: "audio/wav" } }], maxTokens: 5 }), "a message holds a part of the kind audio");
    assert.equal(samplingAsked({ messages: hi, maxTokens: 5, tools: [{ name: "t" }] }), "it gives the model tools to use");
    assert.equal(samplingAsked({ messages: [{ role: "system", content: { type: "text", text: "x" } }], maxTokens: 5 }), 'a message\'s role is "system"');
    // What a model's API refuses, refused before the person is asked to spend on it.
    assert.equal(samplingAsked({ messages: [{ role: "user", content: { type: "text", text: " " } }], maxTokens: 5 }), "a message holds empty words");
    assert.equal(samplingAsked({ messages: [...hi, { role: "assistant", content: pic }], maxTokens: 5 }), "the model's own message holds a picture");
    assert.equal(samplingAsked({ messages: hi }), "the most it asks for is no number of tokens (null)");
    assert.equal(samplingAsked({ messages: [] }), "it asks nothing to be written");
    let asked = 0;
    /** @type {number | null} */
    let room = 100;
    const serves = callServes("ref", async () => (asked++, null), () => {}, { model: "m", fit: () => ({ reads: 10, room }), write: async () => assert.fail("never written") });
    await assert.rejects(/** @type {any} */ (serves["sampling/createMessage"])({ messages: hi, maxTokens: 5, tools: [{ name: "t" }] }, { signal }), (/** @type {any} */ e) => e.code === -32602 && e.message === "Filament does not hand this sampling request to a model: it gives the model tools to use.");
    assert.equal(asked, 0, "no card for what cannot be handed on");
    // (fails before: yes — g-sampling's review: a request past the model's window was put on the card, and refused by
    // its provider only after the person's yes)
    room = null;
    await assert.rejects(/** @type {any} */ (serves["sampling/createMessage"])({ messages: hi, maxTokens: 5 }, { signal }), (/** @type {any} */ e) => e.code === -32602 && e.message === "m's window cannot hold this request (about 10 tokens) and an answer.");
    assert.equal(asked, 0, "no card for what its window cannot hold");
    room = 100;
    // Nobody to ask (a run nobody answers, or the call ended): refused, nothing written.
    await assert.rejects(/** @type {any} */ (serves["sampling/createMessage"])({ messages: hi, maxTokens: 5 }, { signal }), (/** @type {any} */ e) => e.code === -1 && /^Nobody said yes/.test(e.message));
    assert.equal(asked, 1);
    assert.equal("sampling/createMessage" in callServes("ref", async () => null, () => {}), false, "served only where the chat's model can write");
  });
});
