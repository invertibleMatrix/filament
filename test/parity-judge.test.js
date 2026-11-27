// @ts-check
// The conformance harness's judge (src/core/parity/harness.js) on made-up observations: how each agent's program reads
// what Filament hands it, from its recorded traits; an item met only on an allowed channel, framed as it asks, in the
// step and session it is for; and every item needing a probe.
import test from "node:test";
import assert from "node:assert/strict";
import { CONTRACT } from "../src/core/parity/contract.js";
import { AGENTS, BOUNDARIES, judge, judgeAll, readingOf } from "../src/core/parity/harness.js";
import { SENDER_NOT_SAID } from "../src/core/parity/traits.js";
import { traitsOf } from "./parity/records.js";
import { TOOL_PROBES } from "./parity/tools.js";
import { probes as startProbes } from "./parity/start.js";
import { probes as midturnProbes } from "./parity/midturn.js";
import { QUIET_MARK } from "../src/core/quiet.js";

const claude = traitsOf("claude-code");
const codex = traitsOf("codex");
/** A record no probe saw load a server's tools up front for its entry. @param {any} r @returns {any} */
const marks = (r) => ({ ...r, traits: { ...r?.traits, "tools.upfrontByConfig": undefined } });
const item = (/** @type {string} */ id) => /** @type {import("../src/core/parity/contract.js").ContractItem} */ (CONTRACT.find((i) => i.id === id));

test("the six agents, each named once; every boundary has a reading", () => {
  assert.deepEqual(AGENTS.map((a) => a.id), ["native", "claude-code", "codex", "cursor", "antigravity", "acp"]);
  for (const b of /** @type {(keyof typeof BOUNDARIES)[]} */ (Object.keys(BOUNDARIES))) {
    const r = readingOf(b, { native: true, record: null, event: "PostToolUse" });
    assert.ok(r.channel, b);
  }
});

test("each agent's program reads a boundary as its traits say, and an unprobed one by its protocol alone", () => {
  // The native loop: its program is Filament.
  assert.deepEqual(readingOf("queued", { native: true, record: null }), { channel: "round", framing: "filament", reaches: true });
  assert.equal(readingOf("permission", { native: true, record: null }).reaches, true);
  // Claude: a queued prompt reads as the person's; a permission answer's words never reach; a hook's do.
  assert.deepEqual(readingOf("queued", { native: false, record: claude }), { channel: "queued-prompt", framing: "person", reaches: true });
  const refused = readingOf("permission", { native: false, record: claude });
  assert.equal(refused.reaches, false);
  assert.match(String(refused.why), /^claude-code@0\.93\.0 gives its model its own words/);
  assert.deepEqual(readingOf("hook", { native: false, record: claude, event: "PreToolUse" }), { channel: "refusal", framing: "filament", reaches: true });
  assert.deepEqual(readingOf("hook", { native: false, record: claude, event: "Stop" }), { channel: "turn-end", framing: "filament", reaches: true });
  // Codex: a steer reads as the person's; it calls Filament's hooks as a tool of its MCP server, and each hook's words
  // reach its model where a probe saw them do so — none at the person's prompt, where Filament gives it no hook.
  assert.equal(readingOf("steer", { native: false, record: codex }).framing, "person");
  assert.deepEqual(readingOf("hook", { native: false, record: codex, event: "PostToolUse" }), { channel: "hook-context", framing: "filament", reaches: true });
  assert.deepEqual(readingOf("hook", { native: false, record: codex, event: "Stop" }), { channel: "turn-end", framing: "filament", reaches: true });
  assert.match(String(readingOf("hook", { native: false, record: codex, event: "UserPromptSubmit" }).why), /^no probe saw codex@\S+ give its model what its UserPromptSubmit hook said/);
  // One that calls no hook of Filament's.
  const hookless = /** @type {any} */ ({ ...codex, traits: { ...codex?.traits, "hooks.mcpTool": { value: false, probe: "hooks" } } });
  assert.match(String(readingOf("hook", { native: false, record: hookless, event: "PostToolUse" }).why), /^no probe saw codex@\S+ call a hook of Filament's/);
  // Antigravity calls Filament's hook before its calls through Filament's relay, and a refusal there reaches its model;
  // nothing it says after a call is probed yet.
  const agy = traitsOf("antigravity-acp");
  assert.deepEqual(readingOf("hook", { native: false, record: agy, event: "PreToolUse" }), { channel: "refusal", framing: "filament", reaches: true });
  assert.match(String(readingOf("hook", { native: false, record: agy, event: "PostToolUse" }).why), /^no probe saw antigravity-acp@\S+ give its model what its PostToolUse hook said/);
  // No record: ACP's guarantees.
  assert.equal(readingOf("queued", { native: false, record: null }).framing, "person");
  assert.equal(readingOf("permission", { native: false, record: null }).why, "ACP carries no words of the client's on a refusal to the model");
  assert.equal(readingOf("hook", { native: false, record: null, event: "Stop" }).why, "ACP has no hooks");
  assert.throws(() => readingOf("hook", { native: false, record: claude }), /names its hook/);
});

test("a queued prompt's sender as a probe heard it: unsaid is unprobed, another than the person frames it as Filament's, never reached is dropped", () => {
  /** @param {unknown} sentBy @returns {import("../src/core/parity/traits.js").TraitRecord} */
  const heard = (sentBy) => ({ agent: "x", version: "1", model: "m", probedAt: "2026-11-26", traits: { "queuedPrompt.sentBy": { value: sentBy, probe: "queued" } } });
  assert.equal(readingOf("queued", { native: false, record: heard(SENDER_NOT_SAID) }).framing, "person");
  assert.equal(readingOf("queued", { native: false, record: heard("User") }).framing, "person");
  assert.equal(readingOf("queued", { native: false, record: heard("the system") }).framing, "filament");
  const lost = readingOf("queued", { native: false, record: heard(null) });
  assert.equal(lost.reaches, false);
  assert.match(String(lost.why), /never reach its model/);
});

test("an item is met on an allowed channel, framed as it asks, in its step and its session; otherwise what was seen instead", () => {
  const ctx = { agent: "claude-code", record: claude };
  const probe = { step: "mid", marker: "MARK" };
  // MT-06 (a background command ended) may ride a round, a tool's answer or a hook's context, as Filament's.
  assert.deepEqual(judge(item("MT-06"), probe, [{ step: "mid", boundary: "tool-tail", text: "x MARK y" }], ctx), { result: "met", why: "on tool-answer", channel: "tool-answer" });
  assert.deepEqual(judge(item("MT-06"), probe, [{ step: "mid", boundary: "queued", text: "MARK" }], ctx), { result: "not met", why: "sent on queued-prompt, which it may not ride" });
  // MT-18 (the person's message mid-task) may be queued: it is the person's.
  assert.equal(judge(item("MT-18"), probe, [{ step: "mid", boundary: "queued", text: "MARK" }], ctx).result, "met");
  // TL-17 (a refusal in Filament's words): a permission answer's words never reach Claude's model; a hook's do.
  assert.match(judge(item("TL-17"), probe, [{ step: "mid", boundary: "permission", text: "MARK" }], ctx).why, /^sent at permission, but claude-code@0\.93\.0 gives its model its own words/);
  assert.equal(judge(item("TL-17"), probe, [{ step: "mid", boundary: "hook", event: "PreToolUse", text: "MARK" }], ctx).result, "met");
  // Another step's words, or the same words where nothing carries the marker.
  assert.deepEqual(judge(item("MT-06"), probe, [{ step: "other", boundary: "tool-tail", text: "MARK" }], ctx), { result: "not met", why: "nothing seen in step mid" });
  assert.deepEqual(judge(item("MT-06"), probe, [{ step: "mid", boundary: "tool-tail", text: "other" }], ctx), { result: "not met", why: "never sent" });
  // SS-27 is a sub-agent's: the person's own chat does not count.
  assert.equal(judge(item("SS-27"), { step: "open", marker: "MARK" }, [{ step: "open", boundary: "system", text: "MARK" }], ctx).result, "not met");
  assert.equal(judge(item("SS-27"), { step: "open", marker: "MARK" }, [{ step: "open", boundary: "system", text: "MARK", session: "subagent" }], ctx).result, "met");
  // An instruction file the agent reads itself.
  assert.deepEqual(judge(item("SS-19"), { step: "open", marker: "MARK" }, [{ step: "open", boundary: "system", text: "MARK", by: "agent" }], ctx), { result: "met", why: "on system, read by the agent itself", channel: "system" });
  // Not applicable, and a test of what the step saw.
  assert.deepEqual(judge(item("TL-08"), { step: "open", na: () => "no tools of its own" }, [], ctx), { result: "na", why: "no tools of its own" });
  const held = { step: "open", test: (/** @type {any[]} */ seen) => ({ met: seen.some((o) => /** @type {any} */ (o.facts)?.heldBack?.includes("Agent")), why: "Agent held back" }) };
  assert.equal(judge(item("TL-08"), held, [{ step: "open", boundary: "options", facts: { heldBack: ["Agent"] } }], ctx).result, "met");
  assert.throws(() => judge(item("TL-08"), { step: "open" }, [], ctx), /needs a marker or a test/);
});

test("every item needs a probe, and a probe names an item", () => {
  const ctx = { agent: "native", record: null };
  const all = Object.fromEntries(CONTRACT.map((i) => [i.id, { step: "s", marker: "M" }]));
  const results = judgeAll(all, [{ step: "s", boundary: "round", text: "M" }], ctx);
  assert.equal(Object.keys(results).length, CONTRACT.length);
  const { ["SS-01"]: _, ...missing } = all;
  assert.throws(() => judgeAll(missing, [], ctx), /SS-01 has no probe/);
  assert.throws(() => judgeAll({ ...all, "XX-01": { step: "s", marker: "M" } }, [], ctx), /probes for no contract item: XX-01/);
});

// (fails before: yes — hb-background: TL-05 said Codex's own exec_command and write_stdin stand beside background_command,
// not that a probe saw no config part them from its shell, which is why they stand)
test("TL-05 says why an agent's own background stands where a probe saw no config part it from its shell", () => {
  const seen = [{ step: "open", boundary: /** @type {const} */ ("options"), facts: { offered: ["background_command"] } }];
  assert.deepEqual(TOOL_PROBES["TL-05"].test?.(seen, { agent: "codex", record: codex }), { met: false, why: "its own exec_command, write_stdin stand beside background_command: a probe saw no config part them from its shell" });
  // An agent no probe tried a config of says only what stands.
  const agy = traitsOf("antigravity-acp");
  assert.deepEqual(TOOL_PROBES["TL-05"].test?.(seen, { agent: "antigravity", record: agy }), { met: false, why: "its own run_command, manage_task stand beside background_command" });
});

// (fails before: yes — t-parity-codex-harness: TL-03 counted Filament's mark, which Codex 0.163.0 does not load up front
// for, as Filament's tools loaded up front, and Codex met it)
test("TL-03 counts the mark to load up front only where the agent's program loads a marked tool up front", () => {
  const seen = [{ step: "open", boundary: /** @type {const} */ ("options"), facts: { offered: ["tasks", "envelope", "agent"], upfront: ["tasks", "envelope", "agent"] } }];
  // A Codex no probe saw load a server's tools up front for its entry (below): its mark alone.
  assert.deepEqual(TOOL_PROBES["TL-03"].test?.(seen, { agent: "codex", record: marks(codex) }), { met: false, why: "codex@0.163.0 defers MCP tools and loads none up front for its mark: all 3 of Filament's are left to a tool search" });
  assert.deepEqual(TOOL_PROBES["TL-03"].test?.(seen, { agent: "claude-code", record: claude }), { met: true, why: "every one marked to load up front" });
  const unmarked = [{ step: "open", boundary: /** @type {const} */ ("options"), facts: { offered: ["tasks", "envelope"], upfront: ["tasks"] } }];
  assert.deepEqual(TOOL_PROBES["TL-03"].test?.(unmarked, { agent: "claude-code", record: claude }), { met: false, why: "left to a tool search: envelope" });
  // A program no probe saw load a marked tool up front, or not.
  const untried = /** @type {any} */ ({ ...claude, traits: { ...claude?.traits, "tools.alwaysLoadUpfront": undefined } });
  assert.deepEqual(TOOL_PROBES["TL-03"].test?.(seen, { agent: "claude-code", record: untried }), { met: false, why: "no probe recorded whether claude-code@0.93.0 loads a tool marked to load up front" });
  // Antigravity defers none.
  assert.deepEqual(TOOL_PROBES["TL-03"].test?.(seen, { agent: "antigravity", record: traitsOf("antigravity-acp") }), { met: true, why: "antigravity-acp@1.5.15 loads every MCP tool up front" });
});

// (fails before: yes — t-codex-upfront: Codex 0.163 loads a server's tools up front for its config entry's
// `omit_tools_from`, which Filament's entry did not hold, and TL-03 read no entry)
test("TL-03 counts what Filament's server's entry asks where a probe saw that entry load a server's tools up front", () => {
  const facts = { offered: ["tasks", "envelope", "agent"], upfront: [] };
  const entry = { default_tools_approval_mode: "approve", tool_timeout_sec: 600, omit_tools_from: ["deferred"] };
  const loads = /** @type {any} */ ({ ...codex, traits: { ...codex?.traits, "tools.upfrontByConfig": { value: { omit_tools_from: ["deferred"] } } } });
  const open = (/** @type {any} */ ownServer) => [{ step: "open", boundary: /** @type {const} */ ("options"), facts: { ...facts, ownServer } }];
  assert.deepEqual(TOOL_PROBES["TL-03"].test?.(open(entry), { agent: "codex", record: loads }), { met: true, why: 'all 3 loaded up front: Filament\'s server\'s entry holds omit_tools_from=["deferred"]' });
  assert.deepEqual(TOOL_PROBES["TL-03"].test?.(open({ ...entry, omit_tools_from: undefined }), { agent: "codex", record: loads }), { met: false, why: 'Filament\'s server\'s entry was opened without omit_tools_from=["deferred"], which codex@0.163.0 loads its tools up front for' });
  // A probe that saw the entry load nothing up front: the mark is weighed as before.
  const not = /** @type {any} */ ({ ...codex, traits: { ...codex?.traits, "tools.upfrontByConfig": { value: false } } });
  assert.deepEqual(TOOL_PROBES["TL-03"].test?.(open(entry), { agent: "codex", record: not }), { met: false, why: "codex@0.163.0 defers MCP tools and loads none up front for its mark: all 3 of Filament's are left to a tool search" });
  // Codex 0.163 as probed.
  assert.equal(TOOL_PROBES["TL-03"].test?.(open(entry), { agent: "codex", record: codex })?.met, true);
  // And the server's instructions reach its model where its tools are loaded up front, as they describe them there;
  // those of a server whose tools wait for a search do not.
  assert.equal(readingOf("mcp-instructions", { native: false, record: codex }).reaches, true);
  assert.equal(readingOf("mcp-instructions", { native: false, record: marks(codex) }).reaches, false);
});

// (fails before: yes — TL-15 named Antigravity's own question and sub-agent tools standing in a sub-agent, not that a
// probe saw no config of its own hold them back, as TL-08 and TL-09 say)
test("TL-15 says which of a sub-agent's own tools stand because no config of the agent's holds them back", () => {
  const seen = [{ step: "subagent", boundary: /** @type {const} */ ("options"), facts: { offered: ["background_command", "envelope"] } }];
  const agy = traitsOf("antigravity-acp");
  assert.deepEqual(startProbes(/** @type {any} */ ({}))["TL-15"].test?.(seen, { agent: "antigravity", record: agy }), {
    met: false,
    why: "none of Filament's; its own stand: ask_question, invoke_subagent, run_workflow: a probe saw no config of antigravity-acp@1.5.15's hold back its own ask, subagents",
  });
});

// (fails before: yes — k10: Claude Code 2.1.300 tells most of its models of a quiet stretch by itself, and MT-23 counted
// Filament's line met beside it, the model told twice)
test("MT-23 counts Filament's line on Claude only where its session holds Claude Code's own off; an agent no probe found a switch of, by the line alone", () => {
  const mt23 = item("MT-23");
  const probe = midturnProbes(/** @type {any} */ ({}))["MT-23"];
  const said = { step: "mt-23", boundary: /** @type {const} */ ("hook"), event: "PostToolUse", text: `[Filament: You went 12 ${QUIET_MARK}, then go on.]` };
  const opened = (/** @type {Record<string, string>} */ env) => ({ step: "mt-23", boundary: /** @type {const} */ ("options"), facts: { claude: { env } } });
  const ctx = { agent: "claude-code", record: claude };
  assert.equal(judge(mt23, probe, [opened({ CLAUDE_CODE_SILENT_TURN_REMINDER: "0" }), said], ctx).result, "met");
  assert.deepEqual(judge(mt23, probe, [opened({}), said], ctx), { result: "not met", why: `${judge(mt23, probe, [opened({ CLAUDE_CODE_SILENT_TURN_REMINDER: "0" }), said], ctx).why}; its own program tells it too: the session was opened without CLAUDE_CODE_SILENT_TURN_REMINDER=0` });
  assert.equal(judge(mt23, probe, [opened({}), said], { agent: "codex", record: codex }).result, "met");
});

// (fails before: yes — Antigravity's MT-20 said only "never sent", not that its program declares no fork to weigh the
// note in)
test("MT-20 names a mid-task fork out of reach where the agent's program declares no session fork", () => {
  const mt20 = CONTRACT.find((i) => i.id === "MT-20");
  assert.ok(mt20);
  const probe = midturnProbes(/** @type {any} */ ({}))["MT-20"];
  const agy = traitsOf("antigravity-acp");
  const said = [{ step: "mt-20", boundary: /** @type {const} */ ("prompt"), text: "Read the docs folder too." }];
  assert.deepEqual(judge(mt20, probe, said, { agent: "antigravity", record: agy }), {
    result: "not met",
    why: "never sent: out of reach — antigravity-acp@1.5.15 declares no session fork (its session capabilities: additionalDirectories, close, list, load, resume), so no fork can weigh the note beside its turn, which takes it as the person's words",
  });
  // A fork's letter that arrived is met, whatever the capabilities say.
  const letter = [{ step: "mt-20", boundary: /** @type {const} */ ("tool-answer"), text: "[Filament: While you worked, the person wrote …]" }];
  assert.equal(judge(mt20, probe, letter, { agent: "antigravity", record: agy }).result, "met");
});
