// @ts-check
// Every model choice is the composer's model picker (the owner's of 10-28: "anywhere in the harness where model picker
// is used, have it use our standard model picker we have and not just a list of all the models"). The flow box's Runs
// on (test/flow-page.test.js) and the message box's `/` list: no rows of `agent/<model>` ids any more, one row, Change
// the model…, that opens the box's picker on the words typed (the Designer's of 10-28).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";

const settle = () => new Promise((r) => setTimeout(r, 10));

// The page's API client keeps the `fetch` it finds when it is first imported: the stand-in goes first.
const g = /** @type {any} */ (globalThis);
const realFetch = g.fetch;
let previews = 0;
g.fetch = async (/** @type {string} */ url) => ({
  ok: true, status: 200,
  json: async () => {
    if (String(url).endsWith("/fallback-order")) return { order: { rows: ["home", "work", "codex", "claude-code"].map(upstream => ({ upstream, model: null })) } };
    if (String(url).endsWith("/models?all=1")) return { models: [{ id: "codex/gpt-test", upstream: "home" }] };
    if (String(url).endsWith("/fallback")) return null;
    if (String(url).endsWith("/account-priorities/codex/preview")) {
      previews++;
      return {
        active: true, current: "home", chosen: { upstream: "work" }, backup: "home",
        rows: [{ upstream: "work", billing: "plan" }, { upstream: "home", billing: "plan" }],
      };
    }
    if (String(url).startsWith("/api/commands")) return { groups: [{ title: "In any chat", commands: [{ command: "/status", summary: "The chat's state" }, { command: "/flow <words>" }] }] };
    if (String(url).endsWith("/agent-commands")) return { agent: "Example", commands: [{ name: "workflow" }, { name: "FLOW" }, { name: "workflow-status" }] };
    return {};
  },
});
const { createSlashPanel, modelRow } = await import("../src/ui/harness/composer/slash.js");
const { createModelSelect } = await import("../src/ui/harness/composer/model.js");
after(() => { g.fetch = realFetch; });

const MODELS = [{ id: "claude-opus-5-5", upstream: "anthropic" }, { id: "glm-5.3", upstream: "zai" }];

// (fails before: yes — the / list listed up to 8 rows of agent/<model> ids, a pick switching the model at once)
test("the / list's way to the model: one row, last, with nothing typed, with words of \"model\", or words the picker finds a model for", () => {
  const cb = { onOpenModel: () => {}, modelMatches: (/** @type {string} */ q) => ["opus", "glm"].includes(q), modelKey: () => "Ctrl+M" };
  assert.deepEqual(modelRow(cb, ""), [{ section: "Model", kind: "model", label: "Change the model…", insert: "", picker: "", detail: "Opens the model picker · Ctrl+M" }]);
  assert.equal(modelRow(cb, "mod")[0]?.picker, "", "words of \"model\": the picker opens unsearched");
  assert.deepEqual(modelRow(cb, "Opus").map((r) => [r.picker, r.detail]), [["Opus", "Opens the model picker on “Opus”"]]);
  assert.deepEqual(modelRow(cb, "status"), [], "words that find no model: no row");
  assert.deepEqual(modelRow({}, ""), [], "a panel with no picker to open: none");
});

describe("the / panel and the box's picker", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  before(() => { doc = stubDocument(); });
  after(() => { doc.restore(); });

  test("/opus: no list of models; Change the model… takes the typed word away and opens the picker on it", async () => {
    /** @type {any[][]} */
    const calls = [];
    const panel = createSlashPanel({
      onInsert: (text) => calls.push(["insert", text]),
      onOpenModel: (q) => calls.push(["picker", q]),
      modelMatches: (q) => q === "opus",
    });
    await panel.open("/", "opus");
    await settle();
    const rows = /** @type {any[]} */ (panel.el.querySelectorAll(".slash-row"));
    assert.deepEqual(rows.map((r) => r.querySelector(".slash-label")?.textContent), ["Change the model…"], "no agent/ ids, no model names");
    assert.equal(panel.el.querySelector(".slash-head-title")?.textContent, "opus");
    rows[0].dispatch("click");
    assert.deepEqual(calls, [["insert", ""], ["picker", "opus"]]);
    assert.equal(panel.isOpen(), false);
    await panel.open("/", "");
    await settle();
    const all = /** @type {any[]} */ (panel.el.querySelectorAll(".slash-row")).map((r) => r.querySelector(".slash-label")?.textContent);
    assert.deepEqual(all, ["/status", "/workflow <words>", "Change the model…"], "nothing typed: the commands, then the row, last");
    assert.equal(panel.el.querySelector(".slash-head-title")?.textContent, "Commands");
  });

  test("the two Workflow spellings share a single action even if the coding agent advertises both", async () => {
    /** @type {string[]} */
    const inserted = [];
    const panel = createSlashPanel({ onInsert: (text) => inserted.push(text), getAgentRun: () => "r1" });
    await panel.open("/", "flow");
    const rows = /** @type {any[]} */ (panel.el.querySelectorAll(".slash-row"));
    assert.deepEqual(rows.map((r) => r.querySelector(".slash-label")?.textContent), ["/workflow-status", "/workflow <words>"]);
    rows[1].dispatch("click");
    assert.deepEqual(inserted, ["/workflow "]);
  });

  test("an open model picker follows late chat settings and account updates", async () => {
    let ready = false;
    const picker = createModelSelect({ accountChoice: () => ready ? {
      session: "s1", model: "codex/gpt-test", upstream: "home", onOrder: true, automatic: "codex", save: async () => true,
    } : null });
    const rows = /** @type {any} */ (["work", "home"].map((upstream) => ({
      upstream, agent: "codex", label: upstream === "home" ? "Personal" : "Work",
      priority: { policy: { order: ["work", "home"] } },
    })));
    picker.setModels([{ id: "codex/gpt-test", upstream: "home" }]);
    picker.set("codex/gpt-test");
    picker.open();
    const button = () => doc.document.querySelector(".mp-account");
    assert.equal(button(), null);
    picker.setAccounts(rows);
    await settle();
    assert.equal(button(), null);
    ready = true;
    picker.set("codex/gpt-test");
    await settle();
    const first = button();
    assert.ok(first);
    assert.match(doc.document.querySelector(".mp-foot-note")?.textContent || "", /next turn on Work/);
    const count = previews;
    picker.setAccounts(rows.slice());
    await settle();
    assert.equal(button(), first);
    assert.equal(previews, count);
    picker.setAccounts(rows.map((/** @type {any} */ r) => ({ ...r, priority: { ...r.priority, payment: { billing: "extra" } } })));
    await settle();
    assert.equal(previews, count + 1);
    picker.setAccounts([]);
    await settle();
    assert.ok(button(), "API-only chats can manage the order too");
    picker.setAccounts(rows);
    await settle();
    assert.ok(button());
    doc.document.querySelector(".mp-row")?.dispatch("click");
  });

  test("reviewing a paused Codex turn after changing agents opens the shared order without changing the chat", async (t) => {
    const element = g.HTMLElement;
    g.HTMLElement = doc.document.body.constructor;
    t.after(() => { if (element) g.HTMLElement = element; else delete g.HTMLElement; });
    const picker = createModelSelect({ accountChoice: () => ({
      session: "s1", model: "claude/opus", automatic: "claude-code", save: async () => assert.fail("changed chat settings"),
    }) });
    picker.setAccounts(/** @type {any} */ ([["codex", "Codex"], ["claude-code", "Claude"]].map(([agent, label]) => ({
      agent, agentName: label, upstream: agent, label, priority: { policy: { order: [agent] } },
    }))));
    picker.setModels([{ id: "claude/opus", upstream: "claude-code" }]);
    picker.set("claude/opus");
    picker.openAccounts("codex");
    await settle();
    const sheet = doc.document.querySelector(".fb-sheet");
    assert.ok(sheet);
    assert.match(sheet.textContent, /Fallback order.*Codex.*Claude/);
    assert.equal(picker.name(), "claude/opus");
    sheet.querySelector(".zc-dialog-x")?.dispatch("click");
    await settle();
  });

  test("the picker says where the chat runs and goes next, and its menu sets the chat to one account alone", async (t) => {
    const element = g.HTMLElement;
    g.HTMLElement = doc.document.body.constructor;
    t.after(() => { if (element) g.HTMLElement = element; else delete g.HTMLElement; });
    const writes = /** @type {any[]} */ ([]);
    const picker = createModelSelect({ accountChoice: () => ({
      session: "s1", model: "codex/gpt-test", upstream: "home", onOrder: true, automatic: "codex",
      save: async (...args) => { writes.push(args); return true; },
    }) });
    const policy = { order: ["work", "home"] };
    picker.setAccounts(/** @type {any} */ (["home", "work"].map((upstream) => ({
      upstream, agent: "codex", agentName: "Codex", added: true, label: upstream === "home" ? "Personal" : "Work",
      priority: { policy, askHandoff: true },
    }))));
    picker.setModels([{ id: "codex/gpt-test", upstream: "home" }]);
    picker.set("codex/gpt-test");
    picker.open();
    await settle();
    const find = (/** @type {string} */ sel) => /** @type {any} */ (doc.document.querySelector(sel));
    assert.equal(find(".mp-foot-note")?.textContent, "Personal is out of room · next turn on Work");
    find(".mp-account").dispatch("click");
    await settle();
    const pins = () => /** @type {any[]} */ (doc.document.querySelectorAll(".fb-pin")).filter((b) => b.getAttribute("role") === "radio");
    assert.match(pins()[0].textContent, /^Fallback order.*On Personal$/, "the order, and where it runs now");
    assert.equal(pins()[0].getAttribute("aria-checked"), "true");
    assert.equal(writes.length, 0);
    const alone = pins().find((b) => b.textContent.startsWith("Only Codex · Personal"));
    assert.ok(alone);
    alone.dispatch("click");
    await settle();
    assert.deepEqual(writes, [[null, false, policy, { upstream: "home", model: "codex/gpt-test" }]]);
    assert.equal(find(".fb-pinmenu"), null);
  });

  const logins = (/** @type {string[]} */ order) => /** @type {any} */ ([["claude-code", ""], ["claude-code-team", "Team"]].map(([upstream, label]) => ({
    upstream, agent: "claude-code", agentName: "Claude Code", ...(label && { added: true, label }), priority: { policy: order.length ? { order } : null },
  })));
  const LOGIN_MODELS = ["claude-code", "claude-code-team"].flatMap((upstream) => ["opus", "sonnet"].map((m) =>
    ({ id: `${upstream}/${m}`, upstream, upstreamName: upstream === "claude-code" ? "Claude Code" : "Claude Code · Team", codingAgent: true })));
  /** A chat's picker over two logins of one agent, `order` its Fallback order. @param {string} name @param {{ order?: string[], onOrder?: boolean, onChange?: (name: string) => void }} [o] */
  const twoLogins = (name, { order = [], onOrder = false, onChange } = {}) => {
    const sel = createModelSelect({ onChange, accountChoice: () => ({ model: name, upstream: name.split("/")[0], onOrder, automatic: null, save: async () => true }) });
    sel.setAccounts(logins(order));
    sel.setModels(LOGIN_MODELS);
    sel.set(name);
    return sel;
  };
  const all = (/** @type {string} */ q) => /** @type {any[]} */ (doc.document.querySelectorAll(q));
  const keyOf = (/** @type {string} */ q) => all(q).map((e) => e.getAttribute("data-key"));

  // (fails before: yes — the owner's of 12-23: one "Claude Code" tab stood for both logins, each model listed once)
  test("each login of a coding agent has its own tab, and a model picked there is that login's", async () => {
    /** @type {string[]} */
    const picked = [];
    twoLogins("claude-code-team/opus", { onChange: (name) => picked.push(name) }).open();
    await settle();
    assert.deepEqual(all(".mp-source-name").map((e) => e.textContent), ["Claude Code", "Claude Code · Team"]);
    assert.deepEqual(keyOf(".mp-source.is-on"), ["claude-code-team"], "open on the login the chat runs on");
    assert.deepEqual(keyOf(".mp-row"), ["row:claude-code-team:claude-code-team/opus", "row:claude-code-team:claude-code-team/sonnet"]);
    all(".mp-source")[0].dispatch("click");
    assert.deepEqual(keyOf(".mp-row"), ["row:claude-code:claude-code/opus", "row:claude-code:claude-code/sonnet"]);
    assert.deepEqual(keyOf(".mp-row.is-current"), [], "the other login's is not the chat's");
    all(".mp-row")[1].dispatch("click");
    assert.deepEqual(picked, ["claude-code/sonnet"]);
  });

  test("on the Fallback order it opens on the login the order starts on, that one's model ticked", async () => {
    const sel = twoLogins("claude-code/opus", { order: ["claude-code-team", "claude-code"], onOrder: true });
    sel.open();
    await settle();
    assert.deepEqual([keyOf(".mp-source.is-on"), keyOf(".mp-row.is-current")], [["claude-code-team"], ["row:claude-code-team:claude-code-team/opus"]]);
    doc.document.body.replaceChildren();
    twoLogins("claude-code/opus", { order: ["claude-code-team", "claude-code"] }).open();
    await settle();
    assert.deepEqual(keyOf(".mp-row.is-current"), ["row:claude-code:claude-code/opus"], "off the order, its own login");
    doc.document.body.replaceChildren();
  });

  // (fails before: yes — with a tab per login, Enter on a searched name moved the chat to the first login)
  test("a search lists the chat's own login first, so Enter keeps the account", () => {
    /** @type {string[]} */
    const picked = [];
    twoLogins("claude-code-team/opus", { onChange: (name) => picked.push(name) }).open("sonnet");
    assert.deepEqual(all(".mp-group").map((e) => e.textContent), ["Claude Code · Team", "Claude Code"]);
    /** @type {any} */ (doc.document.querySelector(".mp-search-input")).dispatch("keydown", { key: "Enter", preventDefault() {} });
    assert.deepEqual(picked, ["claude-code-team/sonnet"]);
  });

  test("kept to an agent's models it lists those alone, and is shut where one is left", () => {
    /** @type {string[]} */
    const picked = [];
    const sel = createModelSelect({ onChange: (name) => picked.push(name) });
    sel.setModels(MODELS);
    sel.set("claude-opus-5-5");
    const chip = /** @type {any} */ (sel.el.querySelector(".model-chip") || sel.el);
    sel.setLocked("Kept on Lead", ["claude-opus-5-5"]);
    assert.deepEqual([chip.hasAttribute("disabled"), chip.title], [true, "Kept on Lead"]);
    sel.open();
    assert.equal(all(".mp-row").length, 0);
    sel.setLocked("Kept on Lead", ["claude-opus-5-5", "glm-5.3"]);
    assert.equal(chip.hasAttribute("disabled"), false);
    sel.open("5");
    assert.deepEqual(all(".mp-row").map((r) => r.getAttribute("data-key").split(":").pop()).sort(), ["claude-opus-5-5", "glm-5.3"]);
    all(".mp-row").find((r) => /glm/.test(r.getAttribute("data-key"))).dispatch("click");
    assert.deepEqual(picked, ["glm-5.3"]);
  });

  test("kept to an agent with any model it lists every model of every provider, and no agent", () => {
    /** @type {string[]} */
    const picked = [];
    const sel = createModelSelect({ onChange: (name) => picked.push(name), includeOrchestrators: true });
    sel.setModels(MODELS);
    sel.setOrchestrators([{ tag: "lead", name: "Lead", meta: true }]);
    sel.setCustom([{ tag: "maker", name: "Maker", meta: false }]);
    sel.setMeta("lead");
    sel.set("claude-opus-5-5");
    sel.setLocked("Kept on Lead", null);
    assert.equal(/** @type {any} */ (sel.el.querySelector(".model-chip") || sel.el).hasAttribute("disabled"), false);
    sel.open("5");
    assert.deepEqual(all(".mp-row").map((r) => r.getAttribute("data-key")), ["row:anthropic:claude-opus-5-5", "row:zai:glm-5.3"]);
    assert.equal(all(".mp-orch-banner").length, 0);
    const tabs = all(".mp-source").map((t) => t.textContent + (t.getAttribute("title") || "")).join(" ");
    assert.match(tabs, /anthropic/);
    assert.doesNotMatch(tabs, /Orchestrators|Custom/);
    all(".mp-row").find((r) => /glm/.test(r.getAttribute("data-key"))).dispatch("click");
    assert.deepEqual(picked, ["glm-5.3"]);
  });

  // (fails before: yes — the picker opened only on the model in force, and had no word for what its search finds)
  test("the picker says whether words find a model, and opens on them, their first match highlighted; closed, the focus goes back", () => {
    /** @type {string[]} */
    const picked = [];
    const sel = createModelSelect({ onChange: (name) => picked.push(name) });
    sel.setModels(MODELS);
    sel.set("claude-opus-5-5");
    assert.equal(sel.matches("glm"), true);
    assert.equal(sel.matches("OPUS"), true);
    assert.equal(sel.matches("nothing-like-it"), false);
    assert.equal(sel.matches(""), false);
    let closed = 0;
    sel.open("glm", { onClose: () => { closed++; } });
    const search = /** @type {any} */ (doc.document.querySelector(".mp-search-input"));
    assert.equal(search?.value, "glm", "its words already in the search");
    const hi = /** @type {any[]} */ (doc.document.querySelectorAll(".mp-row")).filter((r) => r.classList.contains("is-hi"));
    assert.equal(hi.length, 1);
    assert.match(String(hi[0].getAttribute("title")), /glm-5\.3/, "the first match, not the model in force");
    hi[0].dispatch("click");
    assert.deepEqual(picked, ["glm-5.3"]);
    assert.equal(closed, 1, "the box has the focus again");
  });
});
