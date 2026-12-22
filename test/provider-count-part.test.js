// @ts-check
// A provider that counts only part of a request (the input its cache did not hold) never sizes the conversation.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { contextRatio, countsWhole, estimateBodyTokens, NO_MEDIA } from "../src/core/tokens.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

test("a count far under the plain estimate is of part of the request; a density, or a count over it, is of the whole", () => {
  for (const [count, estimate, factor, whole] of /** @type {[number, number, number | null, boolean][]} */ ([
    [10, 20000, null, false], [6799, 20000, null, false], [6801, 20000, null, true], [20000, 20000, null, true], [90000, 20000, null, true],
    // 0.31 at a learned ×2.27 is 0.7 of the plain estimate.
    [6200, 20000, 2.27, true], [6200, 20000, null, false], [2000, 20000, 2.27, false], [10, 0, null, true],
  ])) assert.equal(countsWhole(count, estimate, factor), whole, `${count} of ${estimate} at ${factor}`);
  assert.equal(contextRatio(0.2), 1);
  assert.equal(contextRatio(0.5), 0.5);
});

// (fails before: yes — a scan's guessed 100,000 tokens stood in the count's place, and the next one made room for nothing)
test("a count is judged on the words alone: a scanned PDF's weight is a guess by its bytes", () => {
  const messages = [{ role: "user", content: [
    { type: "text", text: "sample ".repeat(12_000) },
    { type: "document", source: { type: "base64", media_type: "application/pdf", data: "A".repeat(700_000) } },
    { type: "tool_result", tool_use_id: "a", content: [{ type: "text", text: "page 1" }, { type: "image", source: { type: "base64", data: "AAAA" } }] },
  ] }];
  const all = estimateBodyTokens({ messages }), bare = estimateBodyTokens({ messages }, "conversation", null, { media: NO_MEDIA });
  assert.ok(bare < 30_000 && all - bare > 100_000, `${bare} of ${all}`);
  assert.equal(countsWhole(27_000, all), false);
  assert.equal(countsWhole(27_000, bare), true);
});

// (fails before: yes — a chat moved from Gemini to another model weighed every signature it no longer sends)
test("the signature Google puts on a call weighs nothing", () => {
  const call = { type: "tool_use", id: "a", name: "read", input: { path: "a.txt" } };
  const signed = { ...call, extra_content: { google: { thought_signature: "Qk".repeat(1000) } } };
  const of = (/** @type {any} */ b) => estimateBodyTokens({ messages: [{ role: "assistant", content: [b] }] });
  assert.equal(of(signed), of(call));
  const wired = (/** @type {any} */ more) => estimateBodyTokens({ messages: [{ role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: "read", arguments: "{}" }, ...more }] }] });
  assert.equal(wired({ extra_content: signed.extra_content }), wired({}));
});

const words = "sample ".repeat(6000);

/** @param {import("node:test").TestContext} t @param {(whole: number) => number} count what the provider says of a request that weighs `whole` */
async function session(t, count, model = "m-1") {
  const root = mkdtempSync(join(tmpdir(), "filament-part-count-"));
  /** @type {any[]} */
  const sends = [];
  const up = await fakeUpstream(({ body }) => {
    if (body.tools?.length) sends.push(body);
    return anthropicReply("OK", { model: "m", usage: { input_tokens: count(estimateBodyTokens(body, "request")), output_tokens: 5 } });
  });
  const app = await startApp({
    memory: true,
    configure(cfg) {
      cfg.upstreams = [{ id: "fake", name: "fake", type: "anthropic", apiKey: "stub", baseUrl: up.url, enabled: true, pricing: { [model]: { input: 1, output: 1, contextTokens: 200000, maxOutputTokens: 4096 } } }];
      cfg.routes = [{ match: model, upstream: "fake", upstreamModel: model, enabled: true }];
      cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
    },
  });
  t.after(async () => {
    await app.stop();
    await up.close();
    await removeDirs(root);
  });
  const { id } = await (await app.post("/api/sessions", { cwd: root, model: "agent/" + model, preset: "plain", settings: { loop: { permissions: "auto" }, context: { compaction: { mode: "auto", method: "fold", instantTokens: 0 } } } })).json();
  const at = "/api/sessions/" + id;
  const send = async (/** @type {any} */ content) => {
    const r = await app.post(at + "/turns", { content, stream: false });
    assert.equal(r.status, 200, (await r.text()).slice(0, 400));
  };
  const context = async () => (await (await app.api(at + "/transcript?work=0")).json()).turns.at(-1).facts.context;
  return { app, at, sends, send, context };
}

// (fails before: yes — the chat reads as 10 tokens and grows past its line)
test("a chat whose provider counts part of its input is weighed by the estimate, and makes room at its line", async t => {
  const { app, at, sends, send, context } = await session(t, () => 10);
  await send("one " + words);
  await send("two " + words);
  const held = await context();
  assert.ok(held.held > 12000, `held ${held.held}`);
  assert.equal(held.receipt, undefined);
  const { whole } = (await (await app.api(at + "/compose?dry=1&text=on")).json()).current;
  assert.ok(whole > 12000, `composed ${whole}`);
  const smaller = await app.api(at + "/window", { method: "PUT", body: { tokens: Math.round(whole * 1.3) } });
  assert.equal(smaller.status, 200, await smaller.text());
  await send("three " + words);
  assert.ok(estimateBodyTokens(sends.at(-1), "request") < whole * 1.3, "room was made first");
});

// (fails before: yes — no receipt was written, and the chat was held at the guess)
test("a chat that holds a scanned PDF is weighed by its provider's count", async t => {
  const { send, context } = await session(t, () => 20000, "claude-sonnet-5-6");
  await send([{ type: "text", text: words }, { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from("%PDF-1.4\n" + "x".repeat(500_000)).toString("base64") } }]);
  const held = await context();
  assert.equal(held.held, 20000);
  assert.equal(held.receipt.input, 20000);
});

test("a chat whose provider counts the whole of it is weighed by that count", async t => {
  const { sends, send, context } = await session(t, whole => Math.round(whole * 0.8));
  await send("one " + words);
  const held = await context();
  assert.equal(held.held, Math.round(estimateBodyTokens(sends.at(-1), "request") * 0.8));
  assert.equal(held.receipt.input, held.held);
});
