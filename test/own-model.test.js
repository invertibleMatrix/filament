// @ts-check
// A model's name that is a coding agent's own row spelled another way (core/own-model.js, its page copy
// ui/lib/own-model.js). The owner's of 12-22: a chat kept `claude-code/claude-opus-5-6`, typed before Claude Code listed
// the model as its `opus`; the name taken off the card, the chat opened with the picker on the first provider's tab, the
// Anthropic key's, as if the chat ran there.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as core from "../src/core/own-model.js";
import * as page from "../src/ui/lib/own-model.js";
import { familyName, locate, offeredId } from "../src/ui/harness/lib/families.js";
import { lift } from "./helpers/app-lift.js";
import { stubDocument } from "./helpers/dom-stub.js";

/** Claude Code 2.1.354's own list, with its words. */
const ROWS = ["default", "opus", "claude-opus-5-5", "fable", "sonnet", "haiku", "claude-haiku-4-5-20251001", "claude-opus-5", "opus[1m]"];
const LABELS = {
  default: { label: "Default (recommended)", note: "Opus 5.6 · Most capable for complex work" },
  opus: { label: "Opus 5.6", note: "For complex work and everyday tasks" },
  "claude-opus-5-5": { label: "Opus 5.5" },
  fable: { label: "Fable 5.2 (fable)", note: "For your toughest challenges" },
  sonnet: { label: "Sonnet", note: "Sonnet 5.6 · Best for everyday tasks" },
  haiku: { label: "Haiku 5.5" },
  "claude-haiku-4-5-20251001": { label: "Haiku 4.5" },
  "claude-opus-5": { label: "Opus 5" },
  "opus[1m]": { label: "Opus 5.6 (1M context)" },
};

describe("the agent's own row a name is", () => {
  for (const [where, { ownModelOf, versionOf }] of /** @type {const} */ ([["the server's", core], ["the page's copy", page]])) {
    test(`${where}: the same model at the same version, dots or dashes, an alias by the agent's words; never the closest`, () => {
      /** @type {[string, string | null][]} */
      const table = [
        ["claude-opus-5-6", "opus"],
        ["claude-opus-5.6", "opus"],
        ["Claude-Opus-5-6", "opus"],
        ["opus-5.6", "opus"],
        ["claude-fable-5.2", "fable"],
        ["claude-sonnet-5-6", "sonnet"], // the version in its description, where its name says none
        ["claude-opus-5.5", "claude-opus-5-5"],
        ["claude-haiku-4.5", "claude-haiku-4-5-20251001"],
        ["claude-opus-5-6[1m]", "opus[1m]"],
        ["OPUS", "opus"], // the row itself, case aside
        // another version, another model, or a name that says neither
        ["claude-opus-5-7", null],
        ["claude-opus-6", null],
        ["claude-fable-5-1", null],
        ["claude-fable-5-2[1m]", null],
        ["claude-haiku-4-5-20260301", null],
        ["claude-opus-5-6-preview", null],
        ["opusplan", null],
        ["claude", null],
        ["", null],
      ];
      for (const [name, row] of table) assert.equal(ownModelOf(name, ROWS, LABELS), row, name || "(empty)");
      assert.equal(ownModelOf("claude-opus-5-6", ROWS), null, "with no words of the agent's, an alias names no version");
      assert.equal(ownModelOf("gpt-5.5-codex", ["gpt-5-5", "gpt-5-5-codex"]), "gpt-5-5-codex", "another agent's, by its ids");
      assert.equal(ownModelOf("claude-opus-5-6", null, LABELS), null);
      assert.deepEqual(["claude-opus-5-5", "grok-4.6", "Opus 5 with 1M context", "opus[1m]"].map(versionOf), ["5.5", "4.6", "5", null]);
    });
  }
});

/** @param {string} id @param {string} upstream @param {Record<string, any>} [more] @returns {any} */
const fam = (id, upstream, more = {}) => ({ id, upstream, kind: "model", members: [{ id, effort: null, speed: null, thinking: null, window: null }], effort: null, speed: null, thinking: null, window: null, ...more });
/** The catalogue the owner's page had: the API key's models first, then Claude Code's. */
const FAMILIES = [
  fam("claude-opus-5-6", "anthropic"),
  fam("claude-code/opus", "claude-code", { label: "Opus 5.6", codingAgent: true }),
  fam("claude-code/fable", "claude-code", { label: "Fable 5.2", codingAgent: true }),
  fam("router/anthropic/claude-opus-5-5", "router"),
];

// (fails before: yes — null: the chip read "Claude Opus 5.6", the API model's name, with no provider's row behind it)
test("a chat's name the agent lists under its own is found on the agent's row, never another provider's", () => {
  const at = locate(FAMILIES, "claude-code/claude-opus-5-6");
  assert.equal(at?.family.upstream, "claude-code");
  assert.equal(at?.member.id, "claude-code/opus");
  assert.equal(familyName(/** @type {any} */ (at).family), "Opus 5.6");
  const high = locate(FAMILIES, "claude-code/claude-opus-5.6-high");
  assert.deepEqual([high?.member.id, high?.fromName], ["claude-code/opus", { effort: "high" }], "the effort on its end read as ever");
  assert.equal(locate(FAMILIES, "claude-opus-5-6")?.family.upstream, "anthropic", "the API's own name is the API's");
  assert.equal(locate(FAMILIES, "claude-code/claude-opus-5-7"), null, "a version it does not list is no row of its");
  assert.equal(locate(FAMILIES, "router/claude-opus-5.5"), null, "a provider's names are its ids: only an agent has names of its own for them");
});

// (fails before: yes — such a name was looked for letter by letter: a saved pick was "not offered any more")
test("a saved name is offered as itself, as the agent's row it is, or not at all", () => {
  const models = [{ id: "glm-5.3" }, { id: "claude-code/opus", label: "Opus 5.6", codingAgent: true }, { id: "anthropic/opus", label: "Opus 5.6" }];
  assert.equal(offeredId(models, "glm-5.3"), "glm-5.3");
  assert.equal(offeredId(models, "claude-code/claude-opus-5-6"), "claude-code/opus");
  for (const gone of ["claude-code/claude-opus-5-5", "anthropic/claude-opus-5-6", "glm-5.2", ""]) assert.equal(offeredId(models, gone), null, gone);
});

describe("the picker on a chat whose model its list lacks", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  beforeEach(() => { doc = stubDocument(); });
  afterEach(() => { doc.restore(); });
  const NAMES = { anthropic: "Anthropic key", "claude-code": "Claude Code", router: "Router" };
  const picker = async (/** @type {string} */ name) => {
    const { createModelSelect } = await import("../src/ui/harness/composer/model.js");
    const sel = createModelSelect({ onUseDefault: () => {} });
    sel.setModels(FAMILIES.map((f) => ({ id: f.id, upstream: f.upstream, upstreamName: NAMES[/** @type {keyof typeof NAMES} */ (f.upstream)] })));
    sel.setFamilies(FAMILIES);
    sel.set(name);
    return sel;
  };
  const all = (/** @type {string} */ q) => /** @type {any[]} */ (doc.document.querySelectorAll(q));
  const tabOn = () => all(".mp-source").find((x) => x.classList.contains("is-on"))?.getAttribute("data-key");
  const current = () => all(".mp-row").filter((r) => r.classList.contains("is-current")).map((r) => r.getAttribute("data-key"));

  // (fails before: yes — the chip read "Claude Opus 5.6" and the picker opened on the Anthropic key's tab, no row ticked)
  test("a typed name Claude Code now lists as its own: the chip says its row, the picker opens on Claude Code with that row ticked", async () => {
    const sel = await picker("claude-code/claude-opus-5-6");
    assert.equal(sel.el.querySelector(".model-name")?.textContent, "Opus 5.6");
    sel.open();
    assert.equal(tabOn(), "claude-code");
    assert.deepEqual(current(), ["row:claude-code:claude-code/opus"]);
    assert.equal(sel.name(), "claude-code/claude-opus-5-6", "looking changes nothing the chat holds");
  });

  // (fails before: yes — it opened on the first provider's tab, and nothing said whose the model was)
  test("a name no list holds opens on its own provider's tab, and the foot says that provider does not list it", async () => {
    const sel = await picker("claude-code/claude-opus-6");
    sel.open();
    assert.equal(tabOn(), "claude-code");
    assert.deepEqual(current(), []);
    assert.equal(all(".mp-foot-note").at(-1)?.textContent, "Claude Opus 6 · not in Claude Code's list");
  });

  // (fails before: no — this guards the picker of a name that says no provider)
  test("a name that says no provider opens on the first tab, as ever, its foot claiming nothing", async () => {
    const sel = await picker("nobody-knows-me");
    sel.open();
    assert.equal(tabOn(), "anthropic");
    assert.equal(all(".mp-foot-note").at(-1)?.textContent, "Nobody Knows Me");
  });
});

// (fails before: yes — null and the loop's: a new chat starting on such a name had no agent, so no account and no plan)
test("a new chat on such a name is the agent's: its account, and the message box's count of it", async () => {
  const state = { models: FAMILIES.map((f) => ({ id: f.id, upstream: f.upstream, codingAgent: f.codingAgent })), families: FAMILIES, accounts: [{ upstream: "claude-code", agent: "claude-code" }], currentId: "new" };
  const { agentOf } = lift(["agentOf"], { state, locate, chatOf: () => ({}) });
  assert.equal(agentOf("claude-code/claude-opus-5-6")?.agent, "claude-code");
  assert.equal(agentOf("claude-opus-5-6"), null, "the API's own model is no agent's");
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  try {
    const { createComposer } = await import("../src/ui/harness/composer/composer.js");
    const c = createComposer(/** @type {any} */ (doc.document.createElement("div")), { onSend: () => true, onStop: () => {}, getChat: () => ({ turns: [] }) });
    c.setModels(state.models);
    c.setFamilies(FAMILIES);
    c.setModel("claude-code/claude-opus-5-6");
    assert.equal(c.live().agent, true);
    assert.equal(c.modelWords(), "Opus 5.6");
    c.setModel("claude-opus-5-6");
    assert.equal(c.live().agent, false);
  } finally {
    delete g.localStorage;
    doc.restore();
  }
});
