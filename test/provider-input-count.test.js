// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { countRequest, createInputCounter } from "../src/adapters/providers/input-count.js";

const oa = {
  upstream: { id: "o", type: "openai", apiKey: "dummy", enabled: true },
  url: "https://api.openai.com/v1/responses", wireApi: "responses", upstreamFormat: "openai",
  headers: { authorization: "Bearer dummy", "openai-project": "project", cookie: "never", "x-filament-request-id": "never" },
  shaped: { body: { model: "m", input: "input", stream: true } },
};
const claude = {
  upstream: { id: "a", type: "anthropic", apiKey: "test", enabled: true },
  url: "https://api.anthropic.com/v1/messages?beta=true", upstreamFormat: "anthropic",
  headers: { "x-api-key": "test", "anthropic-version": "2023-06-01", "anthropic-beta": "a,b", cookie: "never" },
  shaped: { body: { model: "m", messages: [{ role: "user", content: "one" }] } },
};

test("only direct generation endpoints with the selected provider's key can be counted", () => {
  for (const p of [oa, claude]) {
    assert.ok(countRequest({ ...p, upstream: { ...p.upstream, enabled: undefined } }));
    for (const url of [p.url.replace("https:", "http:"), p.url.replace(".com", ".com.evil"), p.url + "/proxy", p.url + "#user", p.url.replace("api.", "user@api.")])
      assert.equal(countRequest({ ...p, url }), null);
    for (const upstream of [{ type: p.upstream.type + "-compatible" }, { enabled: false }, { apiKey: "" }, { apiKey: "other" }])
      assert.equal(countRequest({ ...p, upstream: { ...p.upstream, ...upstream } }), null);
    assert.equal(countRequest({ ...p, headers: {} }), null);
    assert.equal(countRequest({ ...p, passthrough: true }), null);
  }
  assert.equal(countRequest({ ...oa, wireApi: "chat-completions" }), null);
  assert.equal(countRequest({ ...claude, url: oa.url }), null);
});

test("direct counts send only required headers and never follow a redirect", async t => {
  const calls = /** @type {any[]} */ ([]);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, ...init });
    return Response.json({ input_tokens: 134 });
  });
  const client = createInputCounter();
  for (const p of [oa, claude]) {
    const r = client.request(p);
    assert.ok(r);
    assert.equal(await client.send(r, null), 134);
  }
  assert.deepEqual(calls.map(c => c.url), [oa.url + "/input_tokens", "https://api.anthropic.com/v1/messages/count_tokens?beta=true"]);
  assert.deepEqual(calls.map(c => c.headers), [
    { "content-type": "application/json", authorization: "Bearer dummy", "openai-project": "project" },
    { "content-type": "application/json", "x-api-key": "test", "anthropic-version": "2023-06-01", "anthropic-beta": "a,b" },
  ]);
  assert.ok(calls.every(c => c.redirect === "manual" && c.method === "POST"));
});

test("a count gets one try and malformed replies, 3xx and rate limits give no count", async t => {
  let now = 0;
  const client = createInputCounter({ now: () => now });
  const r = countRequest(oa);
  assert.ok(r);
  const replies = [null, 0, -1, 1.2, "12", 1e20].map(input_tokens => Response.json({ input_tokens }));
  replies.push(Response.redirect("https://example.invalid"), new Response("", { status: 429 }));
  const fetch = t.mock.method(globalThis, "fetch", async () => replies.shift() || Response.json({ input_tokens: 7 }));
  for (let i = 0; i < 9; i++) assert.equal(await client.send(r, null), null);
  assert.equal(fetch.mock.callCount(), 8);
  now = 31000;
  assert.equal(await client.send(r, null), 7);
  replies.push(new Response("", { status: 401 }));
  assert.equal(await client.send(r, null), null);
  assert.equal(await client.send(r, null), null);
  assert.equal(fetch.mock.callCount(), 10);
});

test("bounded concurrency, Stop and timeout end checks without retry", async t => {
  const hold = setTimeout(() => {}, 2000);
  t.after(() => clearTimeout(hold));
  const fetch = t.mock.method(globalThis, "fetch", async (_, { signal }) =>
    new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })));
  const client = createInputCounter({ timeoutMs: 50 });
  const r = countRequest(oa);
  assert.ok(r);
  const stop = new AbortController();
  const active = Array.from({ length: 6 }, () => client.send(r, stop.signal));
  assert.equal(fetch.mock.callCount(), 4);
  stop.abort();
  for (const call of fetch.mock.calls) {
    const { signal } = /** @type {{ signal: AbortSignal }} */ (call.arguments[1]);
    assert.equal(signal.aborted, true);
    assert.equal(signal.reason, stop.signal.reason, "Stop itself cancelled this request");
  }
  assert.deepEqual(await Promise.all(active), Array(6).fill(null));
  assert.equal(await client.send(r, null), null);
  assert.equal(fetch.mock.callCount(), 5);
});
