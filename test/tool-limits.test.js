// @ts-check
// Each coding agent's tool limits (s6 g-probe): read from a probe's record in one shape (core/tool-limits.js
// `toolLimitsOf`), shipped as the table the records build (core/tool-limits-probed.js, scripts/tool-limits.mjs), and
// read at an agent's version (`toolLimitsAt`).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { confirmedOf } from "../src/core/catalogues.js";
import { limitsKey, limitsNamed, toolLimitsAt, toolLimitsOf } from "../src/core/tool-limits.js";
import { PROBED_TOOL_LIMITS } from "../src/core/tool-limits-probed.js";
import { probedTable, tableSource, TABLE_FILE } from "../scripts/tool-limits.mjs";

/** A record of the traits the probes keep, `more` of its own. @param {Record<string, unknown>} [more] */
const record = (more = {}) => ({
  agent: "some-agent",
  version: "1.2.0",
  model: "stand-in",
  probedAt: "2026-11-28",
  traits: Object.fromEntries(
    Object.entries({
      "tools.names": { max: 64, prefix: "mcp_<server>_", past: "left out", chars: { ".": "left out", "-": "kept" } },
      "tools.description": { cut: "tail cut", kept: 4096 },
      "tools.schema": { kept: ["type"], dropped: ["format", "pattern"] },
      "tools.searchWhole": { deferred: true, whole: false, kept: 16384, via: "its search" },
      "tools.budget": { bytes: 56150, overhead: [-26, -16], sharedWithSkills: true, prefixCounted: true },
      "skills.folders": { folders: ["<workspace>/.agents/skills", "<gemini-dir>/<app-data-dir>/builtin/skills"], line: "- <name> (<path>): <description>" },
      "skills.weighs": { perLine: [-16.2, 6.98], whole: true },
      "results.wholeUpTo": { chars: 10313, past: "saved to a file" },
      "results.binary": { text: true, parts: 2, reaches: { image: "inline", audio: "dropped" } },
      "calls.clocks": { silent: { ms: 330000, after: 180 }, progress: { ms: 330000, after: 300 }, asksProgress: true, progressHolds: false, over: "streamable HTTP" },
      "tools.schemaWholeUpTo": { bytes: 45691, cutFrom: 46090, past: "untyped" },
      "tools.schemaLifted": { server: true, config: false },
      "tools.descriptionLifted": { env: true },
      "results.limitLifted": { config: false, pragma: false, pragmaAndConfig: true },
      "calls.clockLifted": { server: true },
      ...more,
    }).map(([k, value]) => [k, { value, probe: "limits" }]),
  ),
});

describe("an agent's tool limits, read from its probe's record", () => {
  // (fails before: yes — there was no shape: Antigravity's budget alone was set by hand in the catalogue, and nothing
  // said what any agent does to a name, a description, a schema, a result or a call's clock)
  test("each limit in one shape: names, what it keeps of a description up front and loaded, schema, deferral, budget, results, binary, clocks, and what lifts each cut", () => {
    assert.deepEqual(toolLimitsOf(/** @type {any} */ (record())), {
      names: { max: 64, prefix: "mcp_<server>_", past: "left out", chars: { ".": "left out", "-": "kept" } },
      description: { max: 4096, deferredMax: 16384, past: "tail cut", liftedBy: ["env"] },
      schema: { drops: ["format", "pattern"], wholeUpTo: 45691, past: "untyped", liftedBy: ["server"] },
      deferral: { via: "its search", whole: false },
      budget: { bytes: 56150, overhead: -16, sharedWithSkills: true, prefixCounted: true, skills: { folders: ["<workspace>/.agents/skills", "<gemini-dir>/<app-data-dir>/builtin/skills"], line: "- <name> (<path>): <description>", perLine: 7 } },
      results: { wholeUpTo: 10313, past: "saved to a file", liftedBy: ["pragmaAndConfig"] },
      binary: { image: "inline", audio: "dropped" },
      calls: { silentMs: 180_000, progressMs: 300_000, asksProgress: true, progressHolds: false, over: "streamable HTTP", liftedBy: ["server"] },
    });
  });
  test("what it keeps whole, declares every tool of, or never ended reads as none; a cut no way was tried on, as not known", () => {
    const l = toolLimitsOf(
      /** @type {any} */ (
        record({
          "tools.description": { cut: "whole", kept: 30000 },
          "tools.searchWhole": { deferred: false, whole: true, kept: 30000 },
          "tools.budget": { bytes: null, past: "no budget" },
          "calls.clocks": { silent: { ms: 630000, after: null }, progress: null, asksProgress: false, progressHolds: false, over: "stdio" },
          "tools.schemaWholeUpTo": { bytes: null, upTo: 900000, past: null },
          "results.limitLifted": { config: false },
          "tools.descriptionLifted": { env: false },
        })
      ),
    );
    assert.deepEqual([l?.description, l?.deferral, l?.budget, l?.calls?.silentMs, l?.calls?.progressMs], [{ max: null, deferredMax: null, past: null, liftedBy: [] }, null, null, null, null]);
    assert.deepEqual([l?.schema.wholeUpTo, l?.results.liftedBy], [null, []], "tried, and nothing lifted it");
    const { "tools.schemaLifted": _s, "calls.clockLifted": _c, "tools.descriptionLifted": _d, ...rest } = record().traits;
    const untried = toolLimitsOf(/** @type {any} */ ({ ...record(), traits: rest }));
    assert.deepEqual([untried?.schema.liftedBy, untried?.calls?.liftedBy, untried?.description.liftedBy], [null, null, null]);
  });
  test("a record no limits probe ran on holds none, nor one that kept them in an older shape; a description whose tool was left out says so", () => {
    assert.equal(toolLimitsOf(/** @type {any} */ ({ agent: "a", version: "1", traits: { "prompt.system": { value: true, probe: "start" } } })), null);
    // (fails before: yes — the review of 11-28: Codex's record of 11-25, its names without what happens past their
    // cap, read as names kept whole)
    assert.equal(toolLimitsOf(/** @type {any} */ (record({ "tools.names": { lengths: { 200: 128 }, cut: { 200: "cut" } } }))), null);
    assert.deepEqual(toolLimitsOf(/** @type {any} */ (record({ "tools.description": { cut: "left out", kept: null } })))?.description, { max: null, deferredMax: 16384, past: "left out", liftedBy: ["env"] });
  });
});

describe("the table Filament ships", () => {
  // (fails before: yes — nothing held what ships to what was measured)
  test("is the one the probes' records build, never set by hand", () => {
    assert.equal(readFileSync(TABLE_FILE, "utf8").replace(/\r\n/g, "\n"), tableSource(probedTable()), "run node scripts/tool-limits.mjs --write");
    assert.deepEqual(PROBED_TOOL_LIMITS, probedTable());
  });
  // (fails before: yes — Grok Build's and Copilot CLI's limits were never probed: s6 g-probe-others)
  test("holds Claude Code, Codex, Antigravity, Grok Build and Copilot CLI, each as probed", () => {
    for (const agent of ["claude-code", "codex", "antigravity-acp", "grok-build", "github-copilot-cli"]) assert.ok(PROBED_TOOL_LIMITS[agent]?.length, `${agent} was probed`);
  });
});

describe("whose tool limits act", () => {
  // (fails before: yes — only an agent the catalogue knows had its probed limits read: Copilot CLI, a registry agent
  // probed, reached Filament as one no probe had measured)
  test("an agent the catalogue knows, by its command; a registry agent probed, by its program wherever Filament installed it; none for one never probed or not over ACP", () => {
    /** @param {string} command @param {string} [type] */
    const of = (command, type = "acp") => confirmedOf({ type, acp: { command } }).toolLimitsOf;
    assert.equal(of("grok"), "grok-build");
    assert.equal(of(["C:", "Users", "x", "AppData", "Roaming", "Filament", "agents", "installed", "github-copilot-cli", "1.0.114", "copilot.cmd"].join("\\")), "github-copilot-cli");
    assert.equal(of("/home/x/.config/filament/agents/installed/github-copilot-cli/1.0.114/copilot"), "github-copilot-cli");
    assert.ok(toolLimitsAt("github-copilot-cli", "1.0.114"), "and its record's limits are there to act on");
    assert.equal(of("some-agent"), null);
    assert.equal(of("copilot", "openai"), null);
  });
});

describe("an agent's tool limits at its version", () => {
  const table = {
    a: [
      { version: "1.2.0", limits: /** @type {any} */ ({ names: { max: 64 } }) },
      { version: "1.10.0", limits: /** @type {any} */ ({ names: { max: 128 } }) },
    ],
  };
  test("those probed on it, else on the newest below it; an older one held to the oldest; an agent never probed has none", () => {
    assert.deepEqual(toolLimitsAt("a", "1.10.0", table), { names: { max: 128 }, agent: "a", probedOn: "1.10.0" });
    assert.deepEqual(toolLimitsAt("a", "1.9.3", table), { names: { max: 64 }, agent: "a", probedOn: "1.2.0" }, "1.9 is below 1.10");
    assert.deepEqual(toolLimitsAt("a", "2.0.0", table), { names: { max: 128 }, agent: "a", probedOn: "1.10.0" });
    assert.deepEqual(toolLimitsAt("a", "0.9.0", table), { names: { max: 64 }, agent: "a", probedOn: "1.2.0" }, "unknown is no warrant that none hold");
    assert.deepEqual(toolLimitsAt("a", null, table), { names: { max: 128 }, agent: "a", probedOn: "1.10.0" }, "no version said: the newest");
    assert.equal(toolLimitsAt("b", "1.0.0", table), null);
  });
  // (fails before: yes — nothing named an agent's limits where they could not go whole: Filament's MCP door, which an
  // agent's session reaches by its address alone, had no way to know whose program it served: s6 g-shape)
  test("named by their agent and the version they were probed on, and found again by that name alone", () => {
    const at = /** @type {any} */ (toolLimitsAt("a", "1.9.3", table));
    assert.equal(limitsKey(at), "a@1.2.0");
    assert.deepEqual(limitsNamed("a@1.2.0", table), at);
    assert.equal(limitsNamed("a@1.9.3", table), null, "a version never probed names none: toolLimitsAt chose the one probed");
    assert.equal(limitsNamed("b@1.0.0", table), null);
    assert.equal(limitsNamed("constructor@1", table), null);
    assert.equal(limitsNamed("nonsense", table), null);
  });
});
