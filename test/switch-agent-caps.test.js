// @ts-check
// What of a change of a chat's model or effort a coding agent's running turn follows (the owner's of 12-05: "i should be
// able to switch models and efforts in a running turn"), read against what its program declared at its last start
// (core/catalogues.js `agentFollowsInTurn`): the switch's card (sessions/service.js `takesOf`), the ACP bridge's step and
// `filament agents` (app/coding-agents.js `inTurn`) read the one word. An adapter older than the first probed (Claude
// Code's 0.93.0) follows none, and the card says why from the change (`agentFollowsNoneWhy`); an agent that never started
// here reads as the catalogue says of the program Filament installs.
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentFollowsInTurn, agentFollowsNoneWhy, confirmedOf } from "../src/core/catalogues.js";
import { readProfile } from "../src/adapters/agents/acp/profile.js";
import { createCodingAgents } from "../src/app/coding-agents.js";
import { createInstalls } from "../src/adapters/agents/installs.js";
import { removeDirs } from "./helpers/wait.js";

const CLAUDE = { id: "claude-code", name: "Claude Code", type: "acp", acp: { command: "claude-agent-acp", args: [] } };
const CURSOR = { id: "cursor", name: "Cursor", type: "acp", acp: { command: "agent", args: ["acp"] } };
const GROK = { id: "grok-build", name: "Grok Build", type: "acp", acp: { command: "grok", args: ["agent", "stdio"] } };
const CODEX = { id: "codex", name: "Codex", type: "codex" };
const MODEL_AND_EFFORT = ["model", "effort"];

/**
 * What an agent's program declares at its start, as the bridge reads it (acp/profile.js `readProfile`, with the
 * catalogue's word for it): its adapter at `version`. @param {any} u @param {string} version
 */
const declaredAt = (u, version) => readProfile({ protocolVersion: 1, agentInfo: { name: u.id, version }, agentCapabilities: { _meta: { claudeCode: {} } } }, confirmedOf(u));

describe("what a coding agent's running turn follows, read against the program it declared", () => {
  // (fails before: yes — the catalogue read no version, so every Claude Code adapter was said to follow a change inside
  // its turn, and the card offered the step to one that keeps no cancelled turn's work)
  test("Claude Code from its adapter 0.93.0 follows a model or a level inside its turn; an older one none, with why", () => {
    for (const v of ["0.93.0", "0.114.0"]) {
      assert.deepEqual(agentFollowsInTurn(CLAUDE, declaredAt(CLAUDE, v)), MODEL_AND_EFFORT, v);
      assert.equal(agentFollowsNoneWhy(CLAUDE, declaredAt(CLAUDE, v)), null, v);
    }
    assert.deepEqual(agentFollowsInTurn(CLAUDE, declaredAt(CLAUDE, "0.92.0")), []);
    assert.equal(agentFollowsNoneWhy(CLAUDE, declaredAt(CLAUDE, "0.92.0")), "its adapter 0.92.0 is older than 0.93.0, the first seen to keep a turn's work when paused at a step");
    assert.deepEqual(agentFollowsInTurn(CLAUDE), MODEL_AND_EFFORT, "never started here: the catalogue's word for the adapter Filament installs");
  });

  // (fails before: yes — an agent that follows none was given no reason: the card said it waits for its next turn, not why)
  test("Cursor's CLI and Codex follow whatever they declared; an agent no drive saw keep a paused turn's work follows none, said so", () => {
    assert.deepEqual(agentFollowsInTurn(CURSOR, declaredAt(CURSOR, "2026.09.10-fd3934a")), MODEL_AND_EFFORT, "its cancel keeps the work whatever its version");
    assert.deepEqual(agentFollowsInTurn(CODEX, { cancelKeepsWork: false }), MODEL_AND_EFFORT, "Codex names its model and level at each turn/start on its thread");
    const unseen = "Filament has not seen it keep a turn's work when paused at a step";
    for (const u of [{ id: "cursor-sdk", type: "cursor-sdk" }, { id: "other", type: "acp", acp: { command: "some-acp-agent" } }]) {
      assert.deepEqual(agentFollowsInTurn(u, declaredAt(u, "9.9.9")), [], u.id);
      assert.deepEqual(agentFollowsInTurn(u), [], `${u.id}, never started`);
      assert.equal(agentFollowsNoneWhy(u, declaredAt(u, "9.9.9")), unseen, u.id);
    }
    assert.ok(![agentFollowsNoneWhy(GROK, declaredAt(GROK, "1.0.96")), agentFollowsNoneWhy(CLAUDE, declaredAt(CLAUDE, "0.92.0"))].some((w) => String(w).includes("—")), "the card's words: no em dash");
  });

  // (fails before: yes — Grok Build / Cursor followed none: 2.0's cancel keeps its turn's work, as Cursor's CLI's did)
  test("Grok Build / Cursor from 2.0 follows a model or a level inside its turn; a 1.x none, said by its program's version", () => {
    for (const v of ["2.0.0", "2.0.15"]) assert.deepEqual(agentFollowsInTurn(GROK, declaredAt(GROK, v)), MODEL_AND_EFFORT, v);
    assert.deepEqual(agentFollowsInTurn(GROK), MODEL_AND_EFFORT, "never started here: the unified build Filament installs");
    assert.deepEqual(agentFollowsInTurn(GROK, declaredAt(GROK, "1.0.96")), []);
    assert.equal(agentFollowsNoneWhy(GROK, declaredAt(GROK, "1.0.96")), "its program 1.0.96 is older than 2.0.0, the first seen to keep a turn's work when paused at a step");
  });
});

describe("filament agents: what each agent's running turn follows", () => {
  const root = mkdtempSync(join(tmpdir(), "filament-agent-caps-"));
  after(() => removeDirs(root));

  // (fails before: yes — the entries said nothing of what a change of a chat's model or effort reaches inside a turn)
  test("each entry says it as its profile declares, the catalogue's word before it ever started", () => {
    /** @type {Record<string, any>} */
    const profiles = {};
    const noop = () => {};
    const agents = createCodingAgents({
      config: /** @type {any} */ ({ get: () => ({ upstreams: [CLAUDE, CODEX, GROK] }) }),
      destinationFor: () => ({ agent: { running: () => false } }),
      terminal: { create: () => ({ id: "t" }), kill: () => true },
      registry: /** @type {any} */ ({ view: () => ({ agents: [], at: 0, asking: false, error: null }), iconOf: () => null, stale: () => false, refresh: async () => {} }),
      installs: createInstalls({ dir: root }),
      models: { askAgent: async () => {}, listed: () => null, discoveryOf: () => null },
      logins: { cancelSignIn: async () => false },
      profileOf: (id) => profiles[id] ?? null,
      publish: noop,
      log: noop,
    });
    const inTurn = () => Object.fromEntries(agents.list().entries.filter((e) => ["claude-code", "codex", "grok-build"].includes(e.id)).map((e) => [e.id, e.inTurn]));
    assert.deepEqual(inTurn(), { "claude-code": MODEL_AND_EFFORT, codex: MODEL_AND_EFFORT, "grok-build": MODEL_AND_EFFORT });
    profiles["claude-code"] = declaredAt(CLAUDE, "0.92.0");
    assert.deepEqual(inTurn()["claude-code"], [], "an adapter older than the first probed, as it declared at its last start");
    profiles["claude-code"] = declaredAt(CLAUDE, "0.114.0");
    assert.deepEqual(inTurn()["claude-code"], MODEL_AND_EFFORT);
    profiles["grok-build"] = declaredAt(GROK, "1.0.96");
    assert.deepEqual(inTurn()["grok-build"], [], "a Grok Build 1.x, as its program said at its last start");
  });

  // (fails before: yes — a Grok Build 1.x, which signs in with no Cursor account, was shown as current, with no Update)
  test("a Grok Build 1.x's card says it is older than 2.0 and why, its Update the unified installer; 2.0 says nothing of it", () => {
    /** @type {Record<string, any>} */
    const profiles = {};
    const noop = () => {};
    const agents = createCodingAgents({
      config: /** @type {any} */ ({ get: () => ({ upstreams: [GROK] }) }),
      destinationFor: () => ({ agent: { running: () => false } }),
      terminal: { create: () => ({ id: "t" }), kill: () => true },
      registry: /** @type {any} */ ({ view: () => ({ agents: [], at: 0, asking: false, error: null }), iconOf: () => null, stale: () => false, refresh: async () => {} }),
      installs: createInstalls({ dir: root }),
      models: { askAgent: async () => {}, listed: () => null, discoveryOf: () => null },
      logins: { cancelSignIn: async () => false },
      profileOf: (id) => profiles[id] ?? null,
      publish: noop,
      log: noop,
      platform: "win32",
    });
    const grok = () => /** @type {any} */ (agents.list().entries.find((e) => e.id === "grok-build"));
    assert.deepEqual([grok().runs, grok().outdated, grok().update], [null, undefined, null], "never started: nothing said of its version");
    profiles["grok-build"] = declaredAt(GROK, "1.0.96");
    assert.deepEqual(
      [grok().runs, grok().outdated, grok().update, grok().install?.line],
      ["1.0.96", "Grok Build / Cursor 1.0.96 is older than 2.0.0: Cursor accounts sign in from Grok Build 2.0, its unified build", "2.0.0", "irm https://x.ai/cli/unified/install.ps1 | iex"],
    );
    profiles["grok-build"] = declaredAt(GROK, "2.0.15");
    assert.deepEqual([grok().runs, grok().outdated, grok().update], ["2.0.15", undefined, null]);
  });
});
