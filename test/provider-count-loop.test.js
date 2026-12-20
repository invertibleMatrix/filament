// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp } from "./helpers/app.js";
import { answer, isRound, resultsIn } from "./helpers/response-rounds.js";
import { removeDirs } from "./helpers/wait.js";

const model = "gpt-6.3-astra";
const assets = Array.from({ length: 2500 }, (_, i) => `Sprite ${i} hue ${i % 21} forest tile phase ${i % 7} seed ${(i * 37) % 101}`).join("\n");

/** @param {import("node:test").TestContext} t @param {boolean} [changeWindow] @param {boolean} [cold] */
async function session(t, changeWindow = true, cold = false) {
  const root = mkdtempSync(join(tmpdir(), "filament-preflight-"));
  writeFileSync(join(root, "palette.txt"), "tile 01 38 58 11\n".repeat(1000));
  /** @type {any[]} */
  const counts = [], sent = [];
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
    if (!String(url).startsWith("https://api.openai.com/")) {
      assert.match(String(url), /^http:\/\/127\.0\.0\.1:|^data:/);
      return original(url, init);
    }
    const body = JSON.parse(String(init.body));
    const input = JSON.stringify(body.input);
    const tokens = resultsIn(body) || input.includes("Sprite 2499") ? 54495 : input.includes("compressible") ? 29000 : 15478;
    if (String(url).endsWith("/input_tokens")) {
      counts.push(body);
      return Response.json({ input_tokens: tokens });
    }
    if (isRound(body)) sent.push(body);
    const read = isRound(body) && !resultsIn(body) && input.includes("Read palette.txt") ? "palette.txt" : null;
    const reply = answer(body, { density: 1, read, text: "OK" }).json;
    reply.usage.input_tokens = tokens;
    return Response.json(reply);
  });
  const app = await startApp({
    memory: true,
    configure(cfg) {
      cfg.upstreams = [{ id: "oa", name: "oa", type: "openai", baseUrl: "https://api.openai.com", apiKey: "stub", enabled: true, wireApi: "responses", pricing: { [model]: { input: 8, output: 40, contextTokens: 258000, maxOutputTokens: 4096 } } }];
      cfg.routes = [{ match: model, upstream: "oa", upstreamModel: model, enabled: true }];
      cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      cfg.memory.autopilot = { enabled: true, mode: "conservative", briefingTokens: 1200, turnTokens: 300, minScore: 0.2, tools: true };
    },
  });
  t.after(async () => {
    await app.stop();
    await removeDirs(root);
  });
  const { id } = await (await app.post("/api/sessions", { cwd: root, model: "agent/" + model, preset: "plain", settings: { loop: { permissions: "edit" }, context: { compaction: { instantTokens: 0, thresholdPercent: 93, method: "summary", writer: "session" } } } })).json();
  const at = "/api/sessions/" + id;
  const send = (/** @type {string} */ content) => app.post(at + "/turns", { content, stream: false });
  const narrow = async () => {
    const smaller = await app.api(at + "/window", { method: "PUT", body: { tokens: 39000 } });
    assert.equal(smaller.status, 200, await smaller.text());
  };
  if (!changeWindow) await narrow();
  if (cold) return { send, sent, counts };
  const first = await send("Reply only with OK. No tools.");
  assert.equal(first.status, 200, (await first.text()).slice(0, 300));
  assert.equal(sent.length, 1);
  if (changeWindow) await narrow();
  counts.length = 0;
  sent.length = 0;
  return { send, sent, counts };
}

// (fails before: yes — the first message was refused on the local estimate without a count)
for (const fits of [true, false]) test(`a large first message is counted with its opening and tools (fits: ${fits})`, async t => {
  const { send, sent, counts } = await session(t, false, true);
  const r = await send(fits ? "compressible " + "abc ".repeat(50000) : assets);
  assert.equal(counts.length, 1);
  assert.ok(counts[0].tools.length);
  assert.equal(sent.length, fits ? 1 : 0);
  if (fits) {
    assert.equal(r.status, 200);
    assert.deepEqual(counts[0].input, sent[0].input);
    assert.deepEqual(counts[0].tools, sent[0].tools);
  }
});

// (fails before: yes — the live 34,805 projection let 54,495 tokens go past a 36,270 line)
test("Astra counts a dense follow-up before committing it and leaves the warm history usable", async (t) => {
  const { send, sent, counts } = await session(t);
  const r = await send("No tools, just say OK.\n" + assets);
  const blocked = await r.json();
  assert.equal(r.status, 409);
  assert.deepEqual([blocked.sentTokens, blocked.usable, blocked.estimated], [54495, 36270, false]);
  assert.equal(sent.length, 0);
  assert.equal(counts.length, 1);
  const small = await send("OK again");
  assert.equal(small.status, 200, (await small.text()).slice(0, 300));
  assert.equal(sent.length, 1);
  assert.doesNotMatch(JSON.stringify(sent[0].input), /Sprite 2499/);
  assert.equal(counts.length, 1);
});

// (fails before: yes — the local projection alone brings up the compaction card)
for (const changed of [false, true]) test(`a fitting follow-up goes once, without a summary (changed window: ${changed})`, async (t) => {
  const { send, sent, counts } = await session(t, changed);
  const r = await send("compressible " + "abcdef ".repeat(30000));
  assert.equal(r.status, 200, (await r.text()).slice(0, 300));
  assert.equal(sent.length, 1);
  // Changing the window adds a notice on this message. Reuse only when the prepared input is identical.
  assert.equal(counts.length, changed ? 2 : 1);
  if (changed) assert.notDeepEqual(counts[0].input, counts[1].input);
  assert.deepEqual(counts.at(-1).input, sent[0].input);
  assert.deepEqual(counts.at(-1).tools, sent[0].tools);
});

// (fails before: yes — the second round goes out with the large tool result)
test("a large read is checked before the next round", async (t) => {
  const { send, sent, counts } = await session(t);
  await send("Read palette.txt");
  assert.equal(sent.filter(resultsIn).length, 0);
  assert.equal(counts.filter(resultsIn).length, 1);
});
