// @ts-check
// This machine's models as another machine's agents read them (app/their-models.js): which are listed with who serves
// them, and which one a thread of theirs would run on, its name, provider and effort as a person says them — asked
// before anything of theirs comes here. A machine that is not the person's own is told no provider's name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentsModels, theirChoice } from "../src/app/their-models.js";
import { buildFamilies } from "../src/core/model-families.js";
import { defaultsOf, RULES } from "../src/core/schema.js";

/** Two providers that serve one model, a coding agent, and a third machine's models lent to this one. @returns {any} */
const cfg = () => ({
  rules: defaultsOf(RULES),
  upstreams: [
    { id: "openrouter", name: "OpenRouter", type: "openai-compatible", enabled: true, baseUrl: "https://openrouter.ai/api/v1" },
    { id: "kimi", name: "Kimi (Moonshot)", type: "openai-compatible", enabled: true, baseUrl: "https://api.moonshot.ai/v1", pricing: { "kimi-k3": { input: 0.6, output: 2.5, efforts: ["low", "medium", "high"] } } },
    { id: "cc", name: "Claude Code", type: "acp", enabled: true, acp: { command: "claude-agent-acp" } },
    { id: "cur", name: "Cursor", type: "acp", enabled: true, acp: { command: "agent" } },
    { id: "far", name: "Studio", type: "filament", enabled: true, machine: { id: "x", name: "Studio" } },
  ],
  routes: [
    { match: "openrouter/*", upstream: "openrouter", upstreamModel: "{1}" },
    { match: "kimi/*", upstream: "kimi", upstreamModel: "{1}" },
    { match: "claude-code/*", upstream: "cc", upstreamModel: "{1}" },
    { match: "cursor/*", upstream: "cur", upstreamModel: "{1}" },
    { match: "far/*", upstream: "far", upstreamModel: "{1}" },
  ],
});
const rows = () => [
  { id: "openrouter/moonshotai/kimi-k3", upstream: "openrouter", answers: true },
  { id: "kimi/kimi-k3", upstream: "kimi", answers: true },
  { id: "claude-code/opus", upstream: "cc", codingAgent: true, label: "Opus", answers: true },
  ...["", "-low", "-high"].map((s) => ({ id: `cursor/grok-4.7${s}`, upstream: "cur", codingAgent: true, answers: true })),
  { id: "far/studio-only", upstream: "far", answers: true },
];
/** @param {Record<string, string>} [problems] @returns {any} */
const bookOf = (problems = {}) => ({ cfg: cfg(), families: buildFamilies(cfg(), rows()), problem: (/** @type {string} */ m) => problems[m] || null, account: () => null, agents: () => [{ id: "codex", name: "Codex", state: "off" }] });
const device = (/** @type {any} */ grants = { codingAgents: true }) => ({ revokedAt: null, grants: { agents: true, ...grants } });

// (fails before: yes — a machine listed its models by name alone, so no agent elsewhere could name a provider or an effort)
test("the models a machine of the person's own is listed say who serves each and the efforts it takes; any other machine's, their names alone", () => {
  const own = agentsModels(rows(), cfg(), device(), buildFamilies(cfg(), rows()));
  assert.deepEqual(own.map((m) => [m.id, m.provider]), [
    ["openrouter/moonshotai/kimi-k3", "OpenRouter"], ["kimi/kimi-k3", "Kimi (Moonshot)"], ["claude-code/opus", "Claude Code"],
    ["cursor/grok-4.7", "Cursor"], ["cursor/grok-4.7-low", "Cursor"], ["cursor/grok-4.7-high", "Cursor"],
  ]);
  assert.deepEqual(own[1], { id: "kimi/kimi-k3", provider: "Kimi (Moonshot)", efforts: ["low", "medium", "high"], answers: true });
  assert.deepEqual(agentsModels(rows(), cfg(), device({}))[1], { id: "kimi/kimi-k3", answers: true });
});

// (fails before: yes — a thread there ran on a model named alone, as that machine lists it)
test("a model named as a person says it, at the provider and effort asked: its name there, what its chat is set to and the level it thinks at", () => {
  const ask = (/** @type {any} */ a, tells = true, d = device()) => theirChoice(a, bookOf(), d, tells);
  assert.deepEqual(ask({ model: "Kimi K3", provider: "Moonshot", effort: "max" }), { ok: true, model: "kimi/kimi-k3", effort: "high", level: "high", provider: "Kimi (Moonshot)" }, "the nearest level it takes");
  assert.deepEqual(ask({ model: "grok 4.7", effort: "low" }), { ok: true, model: "cursor/grok-4.7-low", effort: null, level: "low", provider: "Cursor" }, "a level its name spells is in its name");
  assert.deepEqual(ask({ model: "cursor/grok-4.7-high", effort: "low", asked: false }), { ok: true, model: "cursor/grok-4.7-high", effort: null, level: "high", provider: "Cursor" }, "an effort only handed on leaves the level the name spells");
  assert.deepEqual(ask({ model: "opus", provider: "Claude Code" }), { ok: true, model: "claude-code/opus", effort: null, level: null, provider: "Claude Code" });
  const both = ask({ model: "Kimi K3" });
  assert.deepEqual([both.ok && both.model, both.ok && both.note], ["openrouter/moonshotai/kimi-k3", "Kimi (Moonshot) serves it too: name its provider to choose."]);
});

test("why none can, in words a person acts on: no such model, not at that provider, one that cannot run now; never a coding agent's without its grant, nor a third machine's", () => {
  const why = (/** @type {any} */ a, d = device(), tells = true, problems = {}) => {
    const r = theirChoice(a, bookOf(problems), d, tells);
    return r.ok ? assert.fail(`chose ${r.model}`) : r.why;
  };
  assert.equal(why({ model: "Kimy" }), 'no model like "Kimy" in its list of models. The nearest: openrouter/moonshotai/kimi-k3 (OpenRouter), kimi/kimi-k3 (Kimi (Moonshot)). Coding agents whose models aren\'t in it: Codex is turned off: turn it on in Settings › Coding agents.');
  assert.equal(why({ model: "Kimi K3", provider: "Claude Code" }), '"Kimi K3" isn\'t at Claude Code: openrouter/moonshotai/kimi-k3 (OpenRouter), kimi/kimi-k3 (Kimi (Moonshot)) serve it');
  assert.equal(why({ model: "kimi/kimi-k3" }, device(), true, { "kimi/kimi-k3": "Kimi has no key" }), "kimi/kimi-k3 can't run now: Kimi has no key");
  assert.match(why({ model: "opus" }, device({})), /^no model like "opus"/, "no grant for the coding agents here");
  assert.equal(why({ model: "claude-code/opus" }, device({})), "claude-code/opus runs on a coding agent, and your agents may use none here: Use my coding agents, switched on for your machine in Settings › Machines there, lets them");
  assert.equal(why({ model: "far/studio-only" }), "far/studio-only is another machine's, which lends it to this one alone");
  assert.match(why({ model: "opus", provider: "Nobody" }), /^no provider or coding agent is called "Nobody"\. Its own: OpenRouter, Kimi \(Moonshot\)/);
  assert.match(why({ model: "studio-only" }), /^no model like "studio-only"/, "lent to this machine alone");
});

test("a machine that is not the person's own names a model whole, and is told no provider's name", () => {
  const ask = (/** @type {any} */ a) => theirChoice(a, bookOf(), device(), false);
  assert.deepEqual(ask({ model: "kimi/kimi-k3", effort: "medium" }), { ok: true, model: "kimi/kimi-k3", effort: "medium", level: "medium" });
  assert.deepEqual(ask({ model: "Kimi K3" }), { ok: false, why: 'no model is called "Kimi K3" here' });
  assert.deepEqual(ask({ model: "Kimi K3", provider: "Moonshot" }), { ok: false, why: "this Filament tells your agents no provider's name: name the model alone, as it lists it" });
});
