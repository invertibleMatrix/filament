// @ts-check
// What an agent's own program puts before its model of the tools it was served (core/model-tools.js, s6 g-contract),
// played by each agent's limits as its probes measured them (core/tool-limits.js toolLimitsAt).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { modelReads, modelTools } from "../src/core/model-tools.js";
import { toolLimitsAt } from "../src/core/tool-limits.js";

const claude = toolLimitsAt("claude-code", "0.93.0");
const codex = toolLimitsAt("codex", "0.163.0");
const agy = toolLimitsAt("antigravity-acp", "1.5.15");

/** A tool of `chars` characters of words, its schema `props` properties. @param {string} name @param {number} [chars] @param {number} [props] @param {boolean} [upfront] */
const tool = (name, chars = 100, props = 1, upfront = false) => ({
  name,
  description: "Does a thing. ".padEnd(chars, "More words. "),
  inputSchema: { type: "object", properties: Object.fromEntries([...Array(props).keys()].map((k) => [`field_${k}`, { type: "string", description: `Field ${k}.` }])) },
  upfront,
});
/** The one tool of `t` on a server named "bulk", as the agent's model has it. @param {any} limits @param {any} t */
const one = (limits, t) => modelTools(limits, [{ name: "bulk", tools: [t] }])?.[0];

describe("a server's tools as each agent's program puts them before its model", () => {
  // (fails before: yes — nothing said what an agent's program does to the tools Filament serves it, so the parity
  // harness could only compare what Filament sent, never what reached the model)
  test("Claude Code: a dot written as _, a name past 128 left out, words cut at 4,096 up front and 16,384 once loaded", () => {
    const dotted = one(claude, tool("acme.search", 100, 1, true));
    assert.deepEqual([dotted?.reach, dotted?.name, dotted?.renamed], ["declared", "mcp__bulk__acme_search", true]);
    const long = one(claude, tool(`t${"x".repeat(130)}`));
    assert.equal(long?.reach, "dropped");
    assert.match(String(long?.why), /passes the 128/);
    const up = one(claude, tool("words", 20_000, 1, true));
    assert.deepEqual([up?.reach, up?.description?.length], ["declared", 4096]);
    assert.match(String(up?.cut), /its description, 20000 characters, to 4096/);
    const late = one(claude, tool("words", 20_000));
    assert.deepEqual([late?.reach, late?.description?.length], ["deferred", 16384]);
    assert.deepEqual(one(claude, tool("plain", 100, 1, true))?.cut, [], "a plain tool whole");
  });
  test("Codex: a name past 128 cut and marked, the keywords its model never reads dropped, a schema past its cap untyped", () => {
    const long = one(codex, tool(`t${"x".repeat(130)}`, 100, 1, true));
    assert.deepEqual([long?.reach, long?.name?.length, long?.renamed], ["declared", 128, true]);
    const formats = one(codex, { name: "dated", description: "Dated.", inputSchema: { type: "object", properties: { at: { type: "string", format: "date-time", pattern: "^\\d" } } }, upfront: true });
    assert.deepEqual(formats?.schema, { type: "object", properties: { at: { type: "string" } } });
    assert.match(String(formats?.cut), /format, pattern/);
    const big = one(codex, tool("big", 100, 1000, true));
    assert.equal(big?.schema, null);
    assert.match(String(big?.cut), /past the 45691 .*untyped/);
    const late = one(codex, tool("words", 20_000));
    assert.deepEqual([late?.reach, late?.description?.length, late?.cut], ["deferred", 20_000, []], "ALL_TOOLS hands its words whole");
  });
  // (fails before: yes — a keyword its model never reads was cut whatever the words beside it said, so no shaping of
  // Filament's could show it reached the model: s6 g-shape)
  test("Codex: a keyword its words say, its name and its value, is read; a title its words hold, and the root's, too", () => {
    const said = one(codex, { name: "dated", description: "Dated.", inputSchema: { type: "object", title: "datedArguments", properties: { at: { type: "string", format: "date-time", description: 'When. (format "date-time")' }, code: { type: "string", title: "Code", description: "The code." } } }, upfront: true });
    assert.deepEqual(said?.cut, []);
    const half = one(codex, { name: "dated", description: "Dated.", inputSchema: { type: "object", properties: { at: { type: "string", format: "date-time", pattern: "^x", description: 'When. (format "date-time")' } } }, upfront: true });
    assert.match(String(half?.cut), /its schema's pattern$/, "the one its words leave out");
    const root = one(codex, { name: "r", description: 'Its input: minItems 1.', inputSchema: { type: "array", minItems: 1 }, upfront: true });
    assert.deepEqual(root?.cut, [], "the root's said in the tool's own words");
    // (fails before: yes — the review of 11-28: words that held the keyword's name and its value apart passed as saying it)
    const apart = one(codex, { name: "w", description: "W.", inputSchema: { type: "object", properties: { n: { type: "integer", maximum: 5, description: "Retries; 5 by default, the maximum wait is 10 s" } } }, upfront: true });
    assert.match(String(apart?.cut), /its schema's maximum$/, "said apart, not said");
    const data = one(codex, { name: "d", description: "D.", inputSchema: { type: "object", properties: { f: { type: "object", enum: [{ format: "x" }] } } }, upfront: true });
    assert.deepEqual(data?.cut, [], "a value that is data holds no keyword");
  });
  test("Antigravity: a dot leaves the tool out; its servers' tools share one budget, the lightest kept first", () => {
    assert.equal(one(agy, tool("acme.search"))?.reach, "dropped");
    const tools = [...Array(300).keys()].map((i) => tool(`bulk_${i}`, 500 + i));
    const seen = /** @type {import("../src/core/model-tools.js").ModelTool[]} */ (modelTools(agy, [{ name: "bulk", tools }]));
    const kept = seen.filter((t) => t.reach === "declared");
    assert.ok(kept.length > 50 && kept.length < 300, `${kept.length} kept`);
    assert.deepEqual(kept.map((t) => t.tool), tools.slice(0, kept.length).map((t) => t.name), "the lightest first");
    assert.match(String(seen.find((t) => t.reach === "dropped")?.why), /past its 59552-byte budget/);
  });
  // (fails before: yes — the play counted Antigravity's servers' tools alone, though its own skills fill the same
  // budget: a split that left a skill out passed as whole)
  test("Antigravity: the session's own skills fill the budget with its tools, the lightest first — a tool past it left out, a skill listed by its name alone", () => {
    const kept = /** @type {NonNullable<NonNullable<typeof agy>["budget"]>} */ (agy?.budget);
    const tools = [...Array(60).keys()].map((i) => tool(`bulk_${i}`, 1000));
    const alone = /** @type {import("../src/core/model-tools.js").ModelTool[]} */ (modelTools(agy, [{ name: "bulk", tools }]));
    const room = alone.filter((t) => t.reach === "declared").length;
    assert.ok(room > 40 && room < 60, `${room} of 60 within the budget alone`);
    // Lighter than each tool, so they are kept first: as many tools fewer as their lines take.
    const skill = { name: "notes", path: "C:/w/.agents/skills/notes/SKILL.md", description: "Keeps notes." };
    const many = Array.from({ length: 40 }, (_, i) => ({ ...skill, name: `notes-${i}` }));
    const beside = /** @type {import("../src/core/model-tools.js").ModelTool[]} */ (modelTools(agy, [{ name: "bulk", tools }], { skills: many }));
    const lines = many.reduce((n, s) => n + Buffer.byteLength(`- ${s.name} (${s.path}): ${s.description}\n`) + Number(kept.skills?.perLine), 0);
    assert.ok(lines > 1200, `their lines take ${lines} bytes`);
    // A tool weighs its own name, words and schema's JSON, and the overhead: as many fewer as their lines take of that.
    const w = Buffer.byteLength(`${tools[10].name}${tools[10].description}${JSON.stringify(tools[10].inputSchema)}`) + kept.overhead;
    const n = beside.filter((t) => t.reach === "declared").length;
    assert.ok(n <= room - Math.floor(lines / (w + 1)) && n >= room - Math.ceil(lines / (w - 1)), `${n} of ${room} beside their ${lines} bytes, a tool ${w}`);
    assert.match(String(beside.find((t) => t.reach === "dropped")?.why), /past its 59552-byte budget for its servers' tools and its 40 skills/);
    // Heavier than every tool, it is past the budget: listed by its name alone, which takes no tool's room.
    const heavy = { ...skill, description: "x".repeat(60_000) };
    assert.equal(/** @type {any[]} */ (modelTools(agy, [{ name: "bulk", tools }], { skills: [heavy] })).filter((t) => t.reach === "declared").length, room);
    // An agent whose skills share no budget weighs none.
    assert.deepEqual(modelTools(claude, [{ name: "bulk", tools }], { skills: many }), modelTools(claude, [{ name: "bulk", tools }]));
  });
  test("an agent no probe measured: not known, not taken to be whole", () => {
    assert.equal(modelTools(null, [{ name: "bulk", tools: [tool("a")] }]), null);
    assert.equal(modelReads(null, "x"), null);
  });
});

describe("a tool's answer as each agent's program hands it to its model", () => {
  const answer = "PROBE ".repeat(40_000);
  test("whole within its cap; past it, saved to a file (Claude Code, Antigravity) or cut in the middle (Codex)", () => {
    assert.deepEqual(modelReads(claude, "short"), { whole: true, past: null, read: "short" });
    assert.deepEqual([modelReads(claude, answer)?.whole, modelReads(claude, answer)?.past], [false, "saved to a file"]);
    assert.deepEqual([modelReads(agy, answer)?.whole, modelReads(agy, answer)?.past], [false, "saved to a file"]);
    const c = modelReads(codex, answer);
    assert.deepEqual([c?.whole, c?.past], [false, "middle cut"]);
    assert.ok((c?.read.length || 0) <= 40_010);
  });
});
