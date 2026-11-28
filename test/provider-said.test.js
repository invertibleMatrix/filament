// Unit: what a provider's own stream says of an error inside a reply it answered 200, read in its format — the words,
// the type and the status a numeric code stands for (http.js `errorOfEvent`, `createErrorWatch`, the first-event gate)
// — and what that says of the provider (verdict.js `endOfRound`): its cause, never Filament's own words for its end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createErrorWatch, errorOfEvent, gateSseFirstEvent, ReplyReadError } from "../src/adapters/providers/http.js";
import { endOfRound } from "../src/app/pipeline/dispatch/verdict.js";

const sse = (/** @type {any[]} */ ...events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");

// (fails before: yes — the review of t-stream-cause: a nested Responses error and a numeric code were read as none)
test("an event's error is read in its format: its words, its type, and the status a numeric code stands for", () => {
  assert.deepEqual(errorOfEvent("anthropic", { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }), { message: "Overloaded", type: "overloaded_error", status: null });
  assert.equal(errorOfEvent("anthropic", { type: "message_start", message: {} }), null);
  assert.deepEqual(errorOfEvent("responses", { type: "error", code: "rate_limit_exceeded", message: "slow down" }), { message: "slow down", type: "rate_limit_exceeded", status: null });
  assert.deepEqual(
    errorOfEvent("responses", { type: "error", error: { type: "server_error", code: null, message: "nested" } }),
    { message: "nested", type: "server_error", status: null },
    "an error event that nests its error",
  );
  assert.deepEqual(
    errorOfEvent("responses", { type: "response.failed", response: { error: { code: "insufficient_quota", message: "out" } } }),
    { message: "out", type: "insufficient_quota", status: null },
  );
  assert.equal(errorOfEvent("responses", { type: "response.created", response: { error: null } }), null);
  assert.deepEqual(errorOfEvent("openai", { error: { message: "Provider returned error", code: 429 } }), { message: "Provider returned error", type: null, status: 429 }, "OpenRouter's error chunk");
  assert.deepEqual(errorOfEvent("openai", { error: { message: "busy", type: "server_error", code: "e1" } }), { message: "busy", type: "server_error", status: null });
  assert.equal(errorOfEvent("openai", { error: { message: "odd", code: 7 } })?.status, null, "a code that is no HTTP status stands for none");
  assert.deepEqual(errorOfEvent("openai", { error: { message: "Insufficient balance", code: "1113" } }), { message: "Insufficient balance", type: null, status: null }, "zai's code is no word: it names no type");
  assert.equal(errorOfEvent("openai", { choices: [{ delta: { content: "hi" } }] }), null);
  // (fails before: yes — the review of t-stream-cause: a gateway's Chat Completions error chunk on a Responses stream
  // was read as no error)
  assert.deepEqual(errorOfEvent("responses", { error: { message: "Provider returned error", code: 429 } }), { message: "Provider returned error", type: null, status: 429 }, "an untyped error chunk on a Responses stream");
  assert.equal(errorOfEvent("responses", { type: "response.output_item.added", error: { message: "not this one" } }), null, "a Responses event of another type says none");
});

// (fails before: yes — t-stream-cause: nothing read a provider's own errors off its stream where the readers after it
// read Filament's words too)
test("the watch reads a stream's newest error off its text as it comes, a line at a time, whatever its chunks", () => {
  const responses = createErrorWatch("responses");
  const text = sse(
    { type: "response.created", response: { id: "r1", error: null } },
    { type: "response.output_text.delta", delta: "the word \"error\": is only words" },
    { type: "response.failed", response: { error: { code: "server_error", message: "it broke" } } },
  );
  for (let i = 0; i < text.length; i += 7) responses.feed(text.slice(i, i + 7));
  responses.end();
  assert.deepEqual(responses.said, { message: "it broke", type: "server_error", status: null });
  const quiet = createErrorWatch("responses");
  quiet.feed(sse({ type: "response.created", response: { error: null } }, { type: "response.completed", response: { error: null, output: [] } }));
  quiet.end();
  assert.equal(quiet.said, null, "a Responses stream that says `\"error\":null` says no error");
  const gateway = createErrorWatch("responses");
  gateway.feed(sse({ type: "response.created", response: { error: null } }, { error: { message: "Provider returned error", code: 503 } }));
  gateway.end();
  assert.deepEqual(gateway.said, { message: "Provider returned error", type: null, status: 503 }, "a gateway's error chunk on a Responses stream");
  const openai = createErrorWatch("openai");
  openai.feed(sse({ choices: [{ delta: { content: "an \"error\": in words" } }] }, { error: null }));
  openai.end();
  assert.equal(openai.said, null);
  const anthropic = createErrorWatch("anthropic");
  anthropic.feed(sse({ type: "message_start", message: {} }) + 'data: {"type":"error","error":{"type":"overloaded_error","message":"Over');
  assert.equal(anthropic.said, null, "a line not yet whole is not read");
  anthropic.feed('loaded"}}\n\n');
  anthropic.end();
  assert.deepEqual(anthropic.said, { message: "Overloaded", type: "overloaded_error", status: null });
});

// (fails before: yes — the review of t-stream-cause: the gate kept an error's words alone, its type and status lost)
test("the first-event gate says an error a stream opens with in its words, type and status; a read that broke, what broke it", async () => {
  const opens = await gateSseFirstEvent(new Response(sse({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } })).body, "anthropic");
  assert.deepEqual([opens.verdict, opens.error, opens.errorType, opens.errorStatus], ["error", "Overloaded", "overloaded_error", null]);
  const routed = await gateSseFirstEvent(new Response(sse({ error: { message: "Provider returned error", code: 503 } })).body, "openai");
  assert.deepEqual([routed.verdict, routed.errorStatus], ["error", 503]);
  const reset = Object.assign(new Error("terminated"), { cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }) });
  const body = new ReadableStream({ pull: (c) => c.error(reset) });
  const broke = await gateSseFirstEvent(body, "openai");
  assert.equal(broke.verdict, "error");
  assert.equal(broke.broke, reset);
});

// (fails before: yes — the review of t-stream-cause: a read that broke said nothing of its provider)
test("a round's end says its provider's cause: an error its bytes said, else a read that broke, is the provider's", () => {
  const reset = new ReplyReadError(Object.assign(new Error("terminated"), { cause: Object.assign(new Error("closed"), { code: "ECONNRESET" }) }));
  assert.deepEqual(endOfRound(reset, null), { cause: { kind: "busy", resets: null } }, "a connection reset mid-reply");
  assert.equal(endOfRound(reset, { message: "You exceeded your current quota", type: "insufficient_quota", status: null })?.cause?.kind, "out", "what the provider said stands, the read that broke after it changing nothing");
  const silent = new ReplyReadError(Object.assign(new Error("it sent nothing for 10 min mid-reply"), { code: "FILAMENT_SILENT_REPLY" }));
  assert.equal(endOfRound(silent, null)?.cause?.kind, "busy", "a provider silent mid-reply");
  assert.equal(endOfRound(null, { message: "Overloaded", type: "overloaded_error", status: null })?.cause?.kind, "busy");
  assert.equal(endOfRound(null, { message: "Provider returned error", type: null, status: 401 })?.cause?.kind, "account");
  assert.deepEqual(endOfRound(null, { message: "the request was malformed", type: "invalid_request_error", status: null }), { cause: null }, "the request's own fault is no provider's cause");
  assert.equal(endOfRound(null, null), null);
});
