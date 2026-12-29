// @ts-check
// Which of a coding agent's models each of its accounts shows (core/shown-models.js, app/models.js, app/providers.js),
// the owner's of 12-25: a list they chose from stays what they chose, so a model that comes out later waits, marked New
// in Settings › Coding agents, until they tick it; and one model an agent lists under two names is one row.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { knownWithout, leaveOut, leftOutOf } from "../src/core/shown-models.js";
import { aggregateModels, agentRowOf, isLeftOut } from "../src/core/routing.js";
import { createModelCache } from "../src/app/models.js";
import { createProviders } from "../src/app/providers.js";
import { withAgentWords } from "../src/app/model-book.js";
import { modelRoutesView } from "../src/app/model-routes.js";
import { defaultConfig, normalizeConfig } from "../src/services/config/store.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { freePort } from "../desktop/lib/ssh-route.js";
import { startApp } from "./helpers/app.js";

describe("what the pickers leave out", () => {
  const says = (/** @type {any} */ up, /** @type {string[]} */ names) => Object.fromEntries(names.map((n) => [n, leftOutOf(up)(n)]));
  const agent = { id: "cx", type: "codex", hiddenModels: ["GPT-6-Luna", "gpt-6-luna-low"], knownModels: ["gpt-6-sol", "gpt-6-sol-low", "gpt-6-luna", "gpt-6-luna-low", "qwen3"], models: ["my-typed"] };

  test("a model that came since the person last changed the list is new; one they took out is hidden; the rest show", () => {
    assert.deepEqual(says(agent, ["gpt-6-luna", "gpt-6-sol", "GPT-6-SOL", "gpt-7-sol", "my-typed"]), { "gpt-6-luna": "hidden", "gpt-6-sol": null, "GPT-6-SOL": null, "gpt-7-sol": "new", "my-typed": null });
  });

  // (fails before: yes — the name taken off counted as one that came since, and left the picker)
  test("a typed name the agent lists by now is no new model once it is taken off the names typed", () => {
    const up = { ...agent, hiddenModels: ["sonnet"], knownModels: ["opus", "sonnet"], models: ["claude-nova-6", "mine"] };
    const known = knownWithout(up, ["mine"], ["opus", "sonnet", "Claude-Nova-6", "haiku"]);
    assert.deepEqual(known, ["opus", "sonnet", "Claude-Nova-6"]);
    assert.deepEqual(says({ ...up, models: ["mine"], knownModels: known }, ["claude-nova-6", "haiku"]), { "claude-nova-6": null, haiku: "new" });
    assert.deepEqual([knownWithout(up, ["mine"], null), knownWithout({ ...up, knownModels: [] }, [], ["claude-nova-6"])], [["opus", "sonnet"], []]);
  });

  test("a new level of a model the list held goes as that model does; a new model whose name ends like a level is a model", () => {
    assert.deepEqual(says(agent, ["gpt-6-sol-max", "gpt-6-sol-fast", "gpt-6-luna-max", "qwen3-max"]), { "gpt-6-sol-max": null, "gpt-6-sol-fast": null, "gpt-6-luna-max": "hidden", "qwen3-max": "new" });
  });

  test("a list nobody changed, one with nothing out, and an API provider's show what comes", () => {
    for (const up of [{ ...agent, hiddenModels: [], knownModels: [] }, { ...agent, hiddenModels: [] }, { ...agent, knownModels: [] }, { ...agent, type: "openai-compatible" }, null])
      assert.equal(leftOutOf(up)("gpt-7-sol"), null, JSON.stringify(up));
  });

  test("a change remembers what the list holds by now, with what it held; all of them ticked follows the agent again", () => {
    assert.deepEqual(leaveOut({ knownModels: ["gone"] }, ["b"], ["a", "b"]), { hiddenModels: ["b"], knownModels: ["gone", "a", "b"] });
    assert.deepEqual(leaveOut({ knownModels: ["gone"] }, ["b"], null), { hiddenModels: ["b"], knownModels: ["gone"] }, "an agent never asked says nothing of what it lists");
    assert.deepEqual(leaveOut({ knownModels: ["a", "b"] }, [], ["a", "b", "c"]), { hiddenModels: [], knownModels: [] });
  });
});

// (fails before: yes — the list was kept while the server was still being made, and memory, told of the change, opened no more:
// the chats' list was refused until Filament was started again; on a person's Mac, 12-29)
test("a start that keeps what a list held opens memory, and keeps it", async () => {
  const names = ["opus", "fable", "claude-opus-5"];
  const filament = await startApp({
    memory: true,
    summarizer: "mine/opus",
    // A port of its own from the start: settings with none are refused, and nothing of a list is kept.
    overrides: { port: await freePort() },
    configure: (cfg, { dataDir }) => {
      cfg.upstreams.push({ id: "mine", name: "mine", type: "acp", enabled: true, discoverModels: false, acp: { command: "claude-agent-acp" }, hiddenModels: ["claude-opus-5"] });
      writeFileSync(join(dataDir, "models-cache.json"), JSON.stringify({ local: { mine: { at: 1, names } } }));
    },
  });
  try {
    const chats = await filament.api("/api/memory/sessions");
    assert.equal(chats.status, 200, await chats.text());
    const saved = JSON.parse(readFileSync(join(filament.dataDir, "config.json"), "utf8"));
    assert.deepEqual(saved.upstreams.find((/** @type {any} */ u) => u.id === "mine").knownModels, names);
  } finally {
    await filament.stop();
  }
});

describe("a coding agent's accounts, each with its own list", () => {
  /** @type {string} */ let dir;
  /** @type {any} */ let answer;
  /** @type {any} */ let config;
  /** @type {ReturnType<typeof createModelCache>} */ let cache;
  /** @type {ReturnType<typeof createProviders>} */ let providers;
  const claude = (/** @type {string} */ id, /** @type {any} */ more = {}) => ({ id, name: id, type: "acp", enabled: true, acp: { command: "claude-agent-acp" }, ...more });
  const FIRST = ["opus", "fable", "claude-opus-5"];
  /** A start of Filament on `upstreams`, its accounts' lists as `kept` had them. */
  const start = (/** @type {any[]} */ upstreams, /** @type {Record<string, any>} */ kept = {}) => {
    let cfg = normalizeConfig({ ...defaultConfig(), upstreams, routes: upstreams.map((u) => ({ match: `${u.id}/*`, upstream: u.id, upstreamModel: "{1}", enabled: true })) });
    let version = 1;
    config = { get: () => cfg, set: (/** @type {any} */ c) => { cfg = c; }, save: () => { version += 1; }, version: () => version, at: () => null, unreadable: () => [] };
    writeFileSync(join(dir, "models-cache.json"), JSON.stringify({ local: Object.fromEntries(Object.entries(kept).map(([id, v]) => [id, { at: 1, ...v }])), agentWindows: kept.windows || {} }));
    cache = createModelCache({ dataDir: dir, config, log: () => {}, destinationFor: () => ({ listModels: async () => answer }) });
    cache.keepKnownModels();
    providers = createProviders({ config, listedNames: cache.listedNames, newModels: cache.newModels, heldModels: cache.heldModels, modelCounts: cache.modelCounts });
    return version;
  };
  /** What the pickers offer of an account, by the agent's names. */
  const offered = async (/** @type {string} */ id) => (await aggregateModels(await cache.cfgForModels(false))).models.filter((m) => m.upstream === id).map((m) => m.upstreamModel);
  const entry = (/** @type {string} */ id) => config.get().upstreams.find((/** @type {any} */ u) => u.id === id);
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "filament-shown-models-")); });
  afterEach(() => { cache?.close(); removeTreeSync(dir); });

  // (fails before: yes — every model that came out landed in the picker of a list cut down to three)
  test("a model that comes out waits, marked new, in a list the person changed, and shows in one they never touched", async () => {
    const lists = { mine: { names: FIRST }, untouched: { names: FIRST } };
    start([claude("mine", { hiddenModels: ["claude-opus-5"] }), claude("untouched")], lists);
    assert.deepEqual(entry("mine").knownModels, FIRST, "a list changed before Filament kept this: what it held as Filament starts");
    assert.deepEqual(entry("untouched").knownModels, []);
    answer = { names: [...FIRST, "claude-nova-6"] };
    await cache.askAgent("mine");
    await cache.askAgent("untouched");
    assert.deepEqual([await offered("mine"), cache.newModels("mine")], [["opus", "fable"], ["claude-nova-6"]]);
    assert.deepEqual([await offered("untouched"), cache.newModels("untouched")], [[...FIRST, "claude-nova-6"], []]);
    assert.equal(isLeftOut(entry("mine"), "claude-nova-6"), true, "asked for by name, it is one the pickers leave out");
    assert.equal(isLeftOut(entry("mine"), "claude-nova-7"), false, "a name nothing lists is not");
    const view = providers.list().upstreams.find((/** @type {any} */ u) => u.id === "mine");
    assert.deepEqual([view.hiddenModels, view.newModels], [["claude-opus-5", "claude-nova-6"], ["claude-nova-6"]], "its page draws it unticked, and new");
    assert.deepEqual(view.modelCounts, { shown: 2, total: 4 });
  });

  test("ticked, it shows; left out at the next change, it is new no more; every one ticked, the list follows the agent again", async () => {
    start([claude("mine", { hiddenModels: ["claude-opus-5"], knownModels: FIRST })], { mine: { names: [...FIRST, "claude-nova-6", "claude-nova-6-mini"] } });
    providers.change("mine", { hiddenModels: ["claude-opus-5", "claude-nova-6-mini"] });
    assert.deepEqual([await offered("mine"), cache.newModels("mine")], [["opus", "fable", "claude-nova-6"], []]);
    assert.deepEqual(entry("mine").hiddenModels, ["claude-opus-5", "claude-nova-6-mini"]);
    answer = { names: [...FIRST, "claude-nova-6", "claude-nova-6-mini", "claude-nova-7"] };
    await cache.askAgent("mine");
    assert.deepEqual(cache.newModels("mine"), ["claude-nova-7"], "and the one after that waits in its turn");
    providers.change("mine", { hiddenModels: [] });
    answer = { names: [...answer.names, "claude-nova-8"] };
    await cache.askAgent("mine");
    assert.equal((await offered("mine")).length, 7);
  });

  // (fails before: yes — the page's list said the new level's model was in the picker, and its next change put it there)
  test("a new level of a model that is out is out too, and stays so when its page changes the list", async () => {
    const gpt = ["gpt-6-sol", "gpt-6-luna-low", "gpt-6-luna-high"];
    start([{ id: "cx", name: "cx", type: "codex", enabled: true, hiddenModels: ["gpt-6-luna-low", "gpt-6-luna-high"], knownModels: gpt }], { cx: { names: [...gpt, "gpt-6-luna-max", "gpt-6-terra"] } });
    const view = providers.list().upstreams[0];
    assert.deepEqual([view.hiddenModels, view.newModels], [["gpt-6-luna-low", "gpt-6-luna-high", "gpt-6-luna-max", "gpt-6-terra"], ["gpt-6-terra"]]);
    providers.change("cx", { hiddenModels: view.hiddenModels.filter((/** @type {string} */ n) => n !== "gpt-6-terra") });
    assert.deepEqual([await offered("cx"), cache.heldModels("cx")], [["gpt-6-sol", "gpt-6-terra"], []]);
  });

  test("a model that goes from its agent's list and comes back is as the person left it", async () => {
    start([claude("mine", { hiddenModels: ["claude-opus-5"], knownModels: FIRST })], { mine: { names: ["opus", "claude-opus-5"] } });
    providers.change("mine", { hiddenModels: ["claude-opus-5"] });
    answer = { names: FIRST };
    await cache.askAgent("mine");
    assert.deepEqual(await offered("mine"), ["opus", "fable"]);
  });

  test("a model listed under an id per level is counted once; an agent never asked is not counted", () => {
    start([{ id: "cx", name: "cx", type: "codex", enabled: true, hiddenModels: ["gpt-6-luna-low", "gpt-6-luna-high"] }, claude("cc")], { cx: { names: ["gpt-6-sol", "gpt-6-sol-low", "gpt-6-sol-high", "gpt-6-luna-low", "gpt-6-luna-high"] } });
    assert.deepEqual([cache.modelCounts("cx"), cache.modelCounts("cc")], [{ shown: 1, total: 2 }, null]);
  });

  test("an API provider's list is as it was: its new models show", async () => {
    start([{ id: "api", type: "openai-compatible", baseUrl: "http://127.0.0.1:9/v1", apiKey: "k", enabled: true, discoverModels: false, models: ["a", "b"] }]);
    providers.change("api", { hiddenModels: ["a"] });
    assert.deepEqual([entry("api").hiddenModels, entry("api").knownModels], [["a"], []]);
    providers.change("api", { models: ["a", "b", "c"] });
    assert.deepEqual(await offered("api"), ["b", "c"]);
  });

  test("the pages that list every model say which are out of the picker, the new ones too", async () => {
    start([claude("mine", { hiddenModels: ["claude-opus-5"], knownModels: FIRST })], { mine: { names: [...FIRST, "claude-nova-6"] } });
    const read = await cache.cfgForModels(false);
    const base = { ...read, upstreams: read.upstreams.map((/** @type {any} */ u) => ({ ...u, hiddenModels: [] })) };
    const rows = modelRoutesView(config.get(), base, await aggregateModels(base)).models.flatMap((/** @type {any} */ m) => m.members);
    assert.deepEqual(rows.filter((/** @type {any} */ x) => x.hidden).map((/** @type {any} */ x) => x.name), ["claude-opus-5", "claude-nova-6"]);
  });

  describe("one model under two names", () => {
    const LABELS = { opus: { label: "Opus 5.6" }, fable: { label: "Fable 5.2 (fable)", note: "For your toughest challenges" }, "claude-fable-5-2[1m]": { label: "Fable 5.2 (claude-fable-5-2[1m])" }, "claude-fable-5-1": { label: "Fable 5.1" } };
    const list = { names: ["opus", "fable", "claude-fable-5-1", "claude-fable-5-2[1m]"], labels: LABELS };
    const labelled = async (/** @type {string} */ id) => withAgentWords(config.get(), (await aggregateModels(await cache.cfgForModels(false))).models, cache.labelsFor).filter((m) => m.upstream === id).map((m) => [m.upstreamModel, m.label]);

    // (fails before: yes — the owner's: "Fable 5.2 (fable)" and "Fable 5.2 (claude-fable-5-2[1m])", a row each)
    test("Claude Code's fable and the model its settings name are one row, by the model's name alone", async () => {
      start([claude("cc")], { cc: list, windows: { cc: { fable: 1_000_000 } } });
      assert.deepEqual(await labelled("cc"), [["opus", "Opus 5.6"], ["fable", "Fable 5.2"], ["claude-fable-5-1", "Fable 5.1"]]);
      assert.deepEqual(cache.sameAs("cc"), { "claude-fable-5-2[1m]": "fable" });
      assert.deepEqual(cache.typedAs("cc"), {}, "nobody typed it");
      assert.equal(agentRowOf("cc", "claude-fable-5-2[1m]"), "fable", "a chat on the other name runs the same model");
      assert.deepEqual(cache.modelCounts("cc"), { shown: 3, total: 3 });
    });

    test("in a window of its own it is a row of its own, and so while the window is not known", async () => {
      for (const windows of [{ cc: { fable: 200_000 } }, {}]) {
        start([claude("cc")], { cc: list, windows });
        assert.deepEqual((await labelled("cc")).map(([, label]) => label), ["Opus 5.6", "Fable 5.2 (fable)", "Fable 5.1", "Fable 5.2 (claude-fable-5-2[1m])"]);
        cache.close();
      }
    });

    test("the agent's row out of the picker, the other name keeps the model there; both out, it is gone", async () => {
      const windows = { cc: { fable: 1_000_000 } };
      start([claude("cc", { hiddenModels: ["fable"] })], { cc: list, windows });
      assert.deepEqual((await labelled("cc")).map(([name]) => name), ["opus", "claude-fable-5-1", "claude-fable-5-2[1m]"]);
      assert.deepEqual(cache.modelCounts("cc"), { shown: 3, total: 3 });
      cache.close();
      start([claude("cc", { hiddenModels: ["fable", "claude-fable-5-2[1m]"] })], { cc: list, windows });
      assert.deepEqual((await labelled("cc")).map(([name]) => name), ["opus", "claude-fable-5-1"]);
    });

    test("a name typed by its id, in any spelling, is that row too", async () => {
      start([claude("cc", { models: ["claude-fable-5.2[1m]"] })], { cc: list, windows: { cc: { fable: 1_000_000 } } });
      assert.deepEqual(cache.typedAs("cc"), { "claude-fable-5.2[1m]": "fable" });
      assert.equal((await offered("cc")).length, 3);
    });
  });
});
