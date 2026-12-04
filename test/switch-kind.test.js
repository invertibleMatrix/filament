// @ts-check
// What a change of a chat's model or effort is to the turn that runs (the owner's of 12-05: "i should be able to switch
// models and efforts in a running turn"): the same model at another level, another model on the same engine, or
// another engine, which a run cannot cross.
// (fails before: yes — nothing weighed a change while a turn ran: it waited, unsaid, for the next turn)
import { test } from "node:test";
import assert from "node:assert/strict";
import { switchKind } from "../src/core/switch-kind.js";

/** @param {Partial<import("../src/core/switch-kind.js").RunsOn>} [over] @returns {import("../src/core/switch-kind.js").RunsOn} */
const loop = (over = {}) => ({ upstream: "anthropic", agent: false, base: "claude-opus-5-5", effort: "high", fast: false, flex: false, window: null, ...over });
/** @param {Partial<import("../src/core/switch-kind.js").RunsOn>} [over] @returns {import("../src/core/switch-kind.js").RunsOn} */
const coder = (over = {}) => ({ upstream: "claude-code", agent: true, agentKey: "claude-code", base: "opus", effort: "high", fast: false, flex: false, window: null, ...over });

test("nothing moved, or a change back: none, the cache kept", () => {
  assert.deepEqual(switchKind(loop(), loop()), { kind: "none", changed: [], account: false, cache: "keeps" });
  assert.equal(switchKind(loop({ base: "Claude-Opus-5-5", effort: "HIGH" }), loop()).kind, "none", "a name's case is no change");
  assert.equal(switchKind(coder(), coder()).kind, "none");
});

test("another level on the same model is effort: its cache written once more, or kept where the model takes a level mid-conversation", () => {
  assert.deepEqual(switchKind(loop(), loop({ effort: "max" })), { kind: "effort", changed: ["effort"], account: false, cache: "rewrites" });
  assert.equal(switchKind(loop(), loop({ effort: "max" }), { effortKeepsCache: true }).cache, "keeps");
  assert.equal(switchKind(loop({ effort: null }), loop({ effort: "low" }), { effortKeepsCache: true }).cache, "keeps", "the model's own level to a set one");
  assert.deepEqual(switchKind(loop(), loop({ fast: true }), { effortKeepsCache: true }), { kind: "effort", changed: ["fast"], account: false, cache: "rewrites" }, "fast mode: the same model, never said to keep the cache");
  assert.deepEqual(switchKind(loop(), loop({ flex: true, effort: "low" })).changed, ["effort", "flex"]);
  assert.deepEqual(switchKind(coder(), coder({ effort: "low" })), { kind: "effort", changed: ["effort"], account: false, cache: "rewrites" }, "a coding agent sets it in its session");
});

test("another model, or the same one through another provider or key, on Filament's loop is model: a cold start, the turn going on", () => {
  assert.deepEqual(switchKind(loop(), loop({ base: "claude-sonnet-5-5" })), { kind: "model", changed: ["model"], account: false, cache: "cold" });
  assert.deepEqual(switchKind(loop(), loop({ upstream: "anthropic-2" })), { kind: "model", changed: ["upstream"], account: false, cache: "cold" }, "another key: the loop takes any upstream at its next round");
  assert.deepEqual(switchKind(loop(), loop({ upstream: "openai", base: "gpt-6", effort: "medium" })), { kind: "model", changed: ["upstream", "model", "effort"], account: false, cache: "cold" });
  assert.deepEqual(switchKind(loop(), loop({ window: 1_000_000 })), { kind: "model", changed: ["window"], account: false, cache: "cold" });
  assert.equal(switchKind(loop(), loop({ base: "claude-sonnet-5-5", effort: "low" }), { effortKeepsCache: true }).cache, "cold", "an effort that rides another model moves the model");
});

test("another model on the same coding agent's login is model: its session takes it", () => {
  assert.deepEqual(switchKind(coder(), coder({ base: "sonnet" })), { kind: "model", changed: ["model"], account: false, cache: "cold" });
});

test("what a run cannot cross is engine: the loop to a coding agent and back, another agent, another login of one, a window only a new session opens", () => {
  assert.deepEqual(switchKind(loop(), coder()), { kind: "engine", changed: ["upstream", "agent", "model"], account: false, cache: "cold" });
  assert.deepEqual(switchKind(coder(), loop({ effort: "high" })).kind, "engine");
  assert.deepEqual(switchKind(coder(), coder({ upstream: "codex", agentKey: "codex", base: "gpt-6" })), { kind: "engine", changed: ["upstream", "agent", "model"], account: false, cache: "cold" });
  assert.deepEqual(switchKind(coder(), coder({ upstream: "claude-code-work" })), { kind: "engine", changed: ["upstream"], account: true, cache: "cold" }, "another account of the same agent");
  assert.deepEqual(switchKind(coder(), coder({ window: 1_000_000 })), { kind: "engine", changed: ["window"], account: false, cache: "cold" });
  assert.equal(switchKind(coder({ agentKey: null }), coder({ agentKey: null, upstream: "x" })).account, false, "no agent named: no account said");
});
