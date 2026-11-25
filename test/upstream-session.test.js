// OpenCode Go routes and caches each conversation by its session, and refuses a request that names none (issue #2:
// "Request is missing x-opencode-session and cannot be routed efficiently", HTTP 400). (fails before: yes — Filament sent
// no session at all, so every model call to OpenCode Go failed.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultsOf, RULES } from "../src/core/schema.js";
import { dryRunWith } from "../src/app/plan.js";
import { sessionHeaderFor } from "../src/core/shaping.js";
import { CHAIN_HEADER, SESSION_HEADER, upstreamSessionOf } from "../src/core/conversation.js";
import { admitHeaders, houseAuth } from "../src/services/house.js";

/** OpenCode Go, as its docs give its address, and another OpenAI-compatible server, each routed by its prefix. */
const cfg = {
  rules: defaultsOf(RULES),
  upstreams: [
    { id: "go", type: "openai-compatible", enabled: true, baseUrl: "https://opencode.ai/inference/go" },
    { id: "other", type: "openai-compatible", enabled: true, baseUrl: "https://api.example.com/v1" },
  ],
  routes: [
    { match: "go/*", upstream: "go", upstreamModel: "{model}" },
    { match: "other/*", upstream: "other", upstreamModel: "{model}" },
  ],
};
/** A request as a client sends it. @param {string} model @param {Record<string, string>} [headers] @param {string} [first] */
const dry = (model, headers = {}, first = "fix the build") =>
  /** @type {any} */ (dryRunWith(() => cfg, () => null, { format: "anthropic", headers, body: { model, max_tokens: 100, messages: [{ role: "user", content: first }, { role: "assistant", content: "on it" }, { role: "user", content: "and the tests" }] } }, cfg));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("a request to OpenCode names its session on x-opencode-session, the same for every call of the chat, and says so", () => {
  const a = dry("go/glm-5.3", { [CHAIN_HEADER]: "s1234567" });
  assert.equal(a.ok, true, JSON.stringify(a).slice(0, 300));
  const id = a.headers["x-opencode-session"];
  assert.match(id, UUID);
  assert.equal(dry("go/glm-5.3", { [CHAIN_HEADER]: "s1234567" }, "another first message").headers["x-opencode-session"], id, "the chat names it, not its words");
  assert.notEqual(dry("go/glm-5.3", { [CHAIN_HEADER]: "s7654321" }).headers["x-opencode-session"], id, "another chat, another session");
  assert.ok(a.changes.includes(`x-opencode-session: ${id} (the chain)`), a.changes.join(" | "));
});

test("nowhere else: another server is sent no session of OpenCode's", () => {
  const p = dry("other/some-model", { [CHAIN_HEADER]: "s1234567" });
  assert.equal(p.headers["x-opencode-session"], undefined);
  assert.equal(p.changes.some((/** @type {string} */ c) => c.startsWith("x-opencode-session")), false);
  for (const url of ["https://opencode.ai/inference/go", "https://api.opencode.ai/v1", "http://opencode.ai:8080"]) assert.equal(sessionHeaderFor(url), "x-opencode-session", url);
  for (const url of ["https://opencode.ai.evil.example/v1", "https://notopencode.ai/v1", "https://api.z.ai/api/paas/v4", ""]) assert.equal(sessionHeaderFor(url), null, url);
});

test("a client's own OpenCode session goes on as it sent it; the person's own header for it wins", () => {
  assert.equal(dry("go/glm-5.3", { "x-opencode-session": "ses_abc" }).headers["x-opencode-session"], "ses_abc");
  const own = { ...cfg, upstreams: cfg.upstreams.map((u) => (u.id === "go" ? { ...u, headers: { "x-opencode-session": "mine" } } : u)) };
  const p = /** @type {any} */ (dryRunWith(() => own, () => null, { format: "anthropic", body: { model: "go/glm-5.3", max_tokens: 10, messages: [{ role: "user", content: "hi" }] } }, own));
  assert.equal(p.headers["x-opencode-session"], "mine");
});

test("a sub-agent's calls name its own session, not its chat's; a client's conversation and Claude Code's are each one", () => {
  const chat = upstreamSessionOf({ [CHAIN_HEADER]: "s1", [SESSION_HEADER]: "chain:s1" }, {});
  const sub = upstreamSessionOf({ [CHAIN_HEADER]: "s1", [SESSION_HEADER]: "subagent:sa_1" }, {});
  assert.notEqual(sub.id, chat.id, "a team's worker is a session of its own");
  assert.equal(sub.from, "Filament's session");
  assert.deepEqual(upstreamSessionOf({ [SESSION_HEADER]: "subagent:sa_1" }, {}), sub, "the same again, after a restart too");
  assert.equal(upstreamSessionOf({ "x-session-id": "zc-1" }, {}).from, "the client's conversation");
  assert.equal(upstreamSessionOf({ "x-claude-code-session-id": "0d2c" }, {}).from, "Claude Code's session");
  assert.equal(upstreamSessionOf({ session_id: "019a" }, {}).from, "Codex's session");
});

test("a request that names no session is known by its first message, a Responses body's too", () => {
  const one = upstreamSessionOf({}, { messages: [{ role: "system", content: "x" }, { role: "user", content: "fix it" }, { role: "user", content: "later" }] });
  assert.deepEqual([one.from, UUID.test(one.id)], ["its first message", true]);
  assert.equal(upstreamSessionOf({}, { messages: [{ role: "user", content: "fix it" }] }).id, one.id, "its later messages change nothing");
  assert.equal(upstreamSessionOf({}, { input: [{ role: "user", content: "fix it" }] }).id, one.id);
  assert.equal(upstreamSessionOf({}, { input: "fix it" }).id, one.id, "a Responses body's input as words");
  assert.notEqual(upstreamSessionOf({}, { messages: [{ role: "user", content: "another" }] }).id, one.id);
  // (fails before: yes — the review of 11-25: memory's blocks ride the first message on the first call alone, and a
  // client moves its cache mark, so the same chat's id changed from its first call to its second)
  const withMemory = { messages: [{ role: "user", content: [{ type: "text", text: "fix it" }, { type: "text", text: '<filament-memory kind="recall">\nold notes\n</filament-memory>', cache_control: { type: "ephemeral" } }] }] };
  assert.equal(upstreamSessionOf({}, withMemory).id, one.id, "memory's blocks and the cache mark are none of its words");
});

test("only the house names a loop's session: a client's x-filament-session is dropped", () => {
  const claimed = { [SESSION_HEADER]: "subagent:sa_1", "user-agent": "opencode/1.0" };
  assert.deepEqual(admitHeaders(claimed).setAside.dropped, [SESSION_HEADER]);
  assert.equal(admitHeaders({ ...claimed, ...houseAuth() }).headers[SESSION_HEADER], "subagent:sa_1", "the house's own call keeps it");
});
