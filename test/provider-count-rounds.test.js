// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp, anthropicReply } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { guardInput, providerCounts } from "../src/app/provider-count.js";
import { createInputCounter } from "../src/adapters/providers/input-count.js";
import { THINKING_MIN, estimateBodyTokens } from "../src/core/tokens.js";

const model = "claude-sonnet-4-6";
const origin = "https://api.anthropic.com";
const words = "sample ".repeat(6000);

/** @param {import("node:test").TestContext} t @param {{ fallback?: boolean, worker?: boolean, failed?: boolean, tokens?: number, weighed?: boolean }} options */
async function session(t, { fallback = false, worker = false, failed = false, tokens = 18000, weighed = false }) {
  const root = mkdtempSync(join(tmpdir(), "filament-claude-count-"));
  const original = globalThis.fetch;
  /** @type {any[]} */
  const counts = [], sends = [], ignored = [];
  t.mock.method(globalThis, "fetch", async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
    if (!String(url).startsWith(origin)) {
      if (String(url).startsWith("http://127.0.0.1:") || String(url).startsWith("data:")) return original(url, init);
      ignored.push(url);
      return new Response("", { status: 400 });
    }
    const body = JSON.parse(String(init.body));
    if (String(url).includes("/count_tokens")) {
      counts.push(body);
      if (failed) return new Response("", { status: 429 });
      return Response.json({ input_tokens: tokens });
    }
    const round = body.tools?.length && sends.push(body);
    const blocks = worker && round === 1 ? [{ type: "tool_use", name: "agent", id: "fork1", input: {
      description: "Read the sample", prompt: "WORKER SAMPLE " + words, context: "fork", run_in_background: false,
    } }] : null;
    return Response.json(anthropicReply("OK", { model, stop: blocks ? "tool_use" : "end_turn", blocks, usage: { input_tokens: weighed ? Math.ceil(JSON.stringify(body).length / 4) : 15000, output_tokens: 20 } }).json);
  });
  const app = await startApp({
    memory: true,
    configure(cfg) {
      const upstream = { id: "direct", name: "direct", type: "anthropic", apiKey: "stub", baseUrl: origin, enabled: true, pricing: { [model]: { input: 3, output: 15, contextTokens: 258000, maxOutputTokens: 4096 } } };
      cfg.upstreams = [upstream, { ...upstream, id: "backup", name: "backup", baseUrl: "https://backup.invalid" }];
      cfg.routes = [{ match: model, upstream: "direct", upstreamModel: model, enabled: true, ...(fallback && { fallbacks: [{ upstream: "backup" }] }) }];
      cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      cfg.memory.autopilot = { enabled: true, mode: "conservative", tools: true };
    },
  });
  t.after(async () => {
    await app.stop();
    await removeDirs(root);
    assert.deepEqual(ignored, []);
  });
  const { id } = await (await app.post("/api/sessions", { cwd: root, model: "agent/" + model, preset: "plain", settings: { loop: { permissions: "auto" } } })).json();
  const at = "/api/sessions/" + id;
  const send = (/** @type {string} */ content) => app.post(at + "/turns", { content, stream: false });
  return { app, at, counts, sends, send };
}

test("previews and local count_tokens stay offline, Claude counts only the selected final input", async t => {
  const { app, at, counts, sends, send } = await session(t, { fallback: true });
  const preview = await app.api(at + "/compose?dry=1&prompt=1&text=hello");
  assert.equal(preview.status, 200);
  const local = await app.house("/v1/messages/count_tokens", { model, messages: [{ role: "user", content: words }] });
  assert.equal(local.status, 200);
  assert.equal(counts.length, 0);
  const res = await send(words);
  assert.equal(res.status, 200, (await res.text()).slice(0, 240));
  assert.equal(sends.length, 1);
  assert.equal(counts.length, 1);
  for (const field of ["messages", "tools", "system", "thinking", "output_config"]) assert.deepEqual(counts[0][field], sends[0][field]);
  assert.ok(!("max_tokens" in counts[0]));
});

test("a final Claude count over the input ceiling never opens a generation attempt or a backup", async t => {
  const { send, counts, sends } = await session(t, { fallback: true, tokens: 260000 });
  await send(words);
  assert.equal(counts.length, 1);
  assert.equal(sends.length, 0);
});

test("a failed free count allows a clear local fit without retrying or switching", async t => {
  const { send, counts, sends } = await session(t, { failed: true });
  await send(words);
  assert.equal(counts.length, 1);
  assert.equal(sends.length, 1);
});

test("a missing count at the compaction line still allows a safe hold but guards the reply floor", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 429 }));
  const scope = providerCounts(createInputCounter().ticket, () => {}, () => null)();
  const p = {
    upstream: { id: "a", type: "anthropic", enabled: true, apiKey: "dummy" }, upstreamFormat: "anthropic", url: origin + "/v1/messages",
    headers: { "x-api-key": "dummy", "anthropic-version": "2023-06-01" },
    shaped: { body: { model, max_tokens: 1024, messages: [{ role: "user", content: "continue" }] } },
  };
  const projection = { whole: 36270, window: 39000, usable: 36270, added: 40 };
  assert.equal(await guardInput(scope, p, projection, null, () => {}), null);
  assert.match(String(await guardInput(scope, p, { ...projection, window: 37000 }, null, () => {})), /unavailable/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("worker fork counts its own prepared prompt without replacing the parent prefix", async t => {
  const { send, counts, sends } = await session(t, { worker: true });
  const res = await send("Delegate the sample to a helper");
  assert.equal(res.status, 200, (await res.text()).slice(0, 240));
  const child = sends.find(s => JSON.stringify(s.messages).includes("from here on you are a sub-agent"));
  assert.ok(child);
  const counted = counts.find(c => JSON.stringify(c.messages) === JSON.stringify(child.messages));
  assert.ok(counted);
  assert.deepEqual(counted.tools, child.tools);
  assert.deepEqual(sends.at(-1).system, sends[0].system);
});

test("a changed retry, a narrower limit and cancellation use the selected wire", async t => {
  let n = 0;
  t.mock.method(globalThis, "fetch", async () => Response.json({ input_tokens: ++n === 1 ? 16000 : 36500 }));
  const scope = providerCounts(createInputCounter().ticket, () => {}, () => null)();
  const p = {
    upstream: { id: "a", type: "anthropic", enabled: true, apiKey: "dummy" }, upstreamFormat: "anthropic", url: origin + "/v1/messages",
    headers: { "x-api-key": "dummy", "anthropic-version": "2023-06-01" },
    shaped: { body: { model, max_tokens: 30000, messages: [{ role: "user", content: words }] } },
  };
  const projection = { whole: 17000, window: 39000, usable: 36270, added: 6000 };
  const guard = (/** @type {number} */ maxInput, signal = /** @type {AbortSignal | null} */ (null)) => guardInput(scope, p, { ...projection, maxInput }, signal, () => {});
  assert.equal(await guard(20000), null);
  assert.equal(p.shaped.body.max_tokens, 22840);
  assert.ok(await guard(16000));
  Object.assign(p.upstream, { pricing: { "claude-sonnet": { maxInputTokens: 15500 } } });
  assert.ok(await guard(38000), "an upstream's input ceiling can be below its window");
  Object.assign(p.upstream, { pricing: {} });
  assert.equal(n, 1);
  p.shaped.body.messages[0].content += "edited";
  // The loop can hold at the compaction line when there is nothing more to fold.
  assert.equal(await guard(38000), null);
  assert.equal(p.shaped.body.max_tokens, 2135);
  assert.ok(await guard(36864), "36,500 plus Claude's margin exceeds this hard input limit");
  assert.equal(n, 2);
  assert.ok(await guard(38000, AbortSignal.abort()));
  assert.equal(n, 2);
});

test("a missing count near the window makes room by itself instead of refusing the message", async t => {
  const { app, at, counts, sends, send } = await session(t, { failed: true, weighed: true });
  const set = await app.api(at + "/settings", { method: "PATCH", body: { patch: { context: { compaction: { mode: "auto", method: "summary", instantTokens: 0 } } } } });
  assert.equal(set.status, 200, await set.text());
  const weight = async () => (await (await app.api(at + "/compose?dry=1&text=on")).json()).current.whole;
  assert.equal((await send("one " + words)).status, 200);
  const one = await weight();
  assert.equal((await send("two " + words)).status, 200);
  const two = await weight();
  const smaller = await app.api(at + "/window", { method: "PUT", body: { tokens: two + 2 * (two - one) } });
  assert.equal(smaller.status, 200, await smaller.text());
  assert.equal((await send("three " + words)).status, 200);
  const before = sends.length;
  const res = await send("four " + words);
  assert.equal(res.status, 200, (await res.text()).slice(0, 700));
  assert.ok(counts.length, "the provider was asked, and refused");
  assert.equal(sends.length, before + 1);
  assert.ok(JSON.stringify(sends.at(-1).messages).length < JSON.stringify(sends.at(-2).messages).length, "room was made first");
});

// (fails before: yes — a 409 asked for room no compaction could make)
test("a missing count with nothing left to compact: a message that fits by the estimate goes out", async t => {
  const { app, at, counts, sends, send } = await session(t, { failed: true, weighed: true });
  const set = await app.api(at + "/settings", { method: "PATCH", body: { patch: { context: { compaction: { mode: "auto", method: "fold", instantTokens: 0 } } } } });
  assert.equal(set.status, 200, await set.text());
  assert.equal((await send(words)).status, 200);
  const made = await app.api(at + "/compact", { method: "POST", body: { method: "summary" } });
  assert.equal(made.status, 200, await made.text());
  assert.equal((await send("hi")).status, 200);
  const { whole } = (await (await app.api(at + "/compose?dry=1&text=on")).json()).current;
  const large = words.repeat(3), added = estimateBodyTokens({ messages: [{ role: "user", content: [{ type: "text", text: large }] }] });
  const smaller = await app.api(at + "/window", { method: "PUT", body: { tokens: whole + Math.ceil(added * 1.125) + THINKING_MIN } });
  assert.equal(smaller.status, 200, await smaller.text());
  const res = await send(large);
  assert.equal(res.status, 200, (await res.text()).slice(0, 700));
  assert.ok(counts.length, "the provider was asked, and refused");
  assert.ok(JSON.stringify(sends.at(-1).messages.at(-1)).includes(large.trim()), "the message went whole");
});
