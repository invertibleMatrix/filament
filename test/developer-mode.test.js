// @ts-check
// Developer mode (the owner's of 12-26), off by default: Settings lists Requests, All settings and the Feature board
// only while it is on, and its search finds them only then; an address that names one opens a page that says so with
// the switch; a chat's calls offer the prompt behind them only then. And both logs are kept in brief while it is off:
// a request without what only its details show, no line for a routine operation.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stubDocument } from "./helpers/dom-stub.js";
import { removeDirs } from "./helpers/wait.js";
import { configMoved, state } from "../src/ui/harness/state.js";
import { alertsSection, developerGate, developerOn, developerRow, DEVELOPER_ROW, DEVELOPER_SECTIONS, followDeveloper, setDeveloper } from "../src/ui/harness/settings/developer.js";
import { renderSettings, SECTIONS } from "../src/ui/harness/settings/page.js";
import { SEARCH_ROWS as GENERAL_ROWS } from "../src/ui/harness/settings/general.js";
import { CONFIG_SCHEMA, defaultsOf } from "../src/core/schema.js";
import { OpLog } from "../src/services/oplog.js";
import { UsageStore } from "../src/services/records.js";

/** @type {ReturnType<typeof stubDocument>} */
let dom;
beforeEach(() => {
  dom = stubDocument();
  state.config = {};
});
afterEach(() => {
  state.config = {};
  dom.restore();
});
const turn = (/** @type {boolean} */ on) => {
  state.config = { ui: { developerMode: on } };
  configMoved();
};

test("off by default; the sections it holds are Settings' own, and General's row says it by the words people look for", () => {
  assert.equal(/** @type {any} */ (defaultsOf(CONFIG_SCHEMA)).ui.developerMode, false);
  assert.equal(developerOn(), false);
  for (const id of DEVELOPER_SECTIONS) assert.ok(SECTIONS.some((s) => s.id === id), id);
  assert.ok(GENERAL_ROWS.includes(/** @type {any} */ (DEVELOPER_ROW)));
  for (const w of ["requests", "all settings", "feature board"]) assert.ok(DEVELOPER_ROW.words.includes(w), w);
});

test("Settings lists the three only while it is on, and follows the switch in place; an alert's place moves with it", () => {
  const host = /** @type {any} */ (document.createElement("div"));
  document.body.append(host);
  const listed = () => host.querySelectorAll(".settings-item").map((/** @type {any} */ a) => a.getAttribute("href").split("/").at(-1));
  renderSettings(host, "shortcuts", /** @type {any} */ ({ onClose() {} }));
  const off = listed();
  assert.deepEqual(DEVELOPER_SECTIONS.filter((id) => off.includes(id)), []);
  assert.equal(off.length, SECTIONS.length - DEVELOPER_SECTIONS.length);
  assert.equal(alertsSection(), "usage");
  turn(true);
  assert.deepEqual(listed(), SECTIONS.map((s) => s.id));
  assert.equal(alertsSection(), "requests");
  turn(false);
  assert.deepEqual(listed(), off);
});

test("a section opened by its address while it is off says so, and its button turns it on", async () => {
  /** @type {any[]} */
  const sent = [];
  const body = /** @type {any} */ (document.createElement("div"));
  developerGate(body, "Requests", {}, { api: /** @type {any} */ (async (/** @type {string} */ path, /** @type {any} */ o) => void sent.push([path, o.method, o.body])) });
  assert.match(body.textContent, /^Requests shows in developer mode, which is off\./);
  body.querySelectorAll("button")[0].dispatchEvent({ type: "click" });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(sent, [["/config/fields", "PATCH", { set: { "ui.developerMode": true } }]]);
  assert.equal(developerOn(), true);
});

test("a write refused leaves the switch as it stood, and says why", async () => {
  /** @type {string[]} */
  const said = [];
  const io = { api: /** @type {any} */ (async () => { throw new Error("this device only looks on"); }) };
  assert.equal(await setDeveloper(true, { onToast: (m) => void said.push(m) }, io), false);
  assert.deepEqual([developerOn(), said], [false, ["Not kept: this device only looks on"]]);
  const row = /** @type {any} */ (developerRow({}, io));
  const sw = row.querySelectorAll(".set-switch")[0];
  sw.dispatchEvent({ type: "click" });
  await new Promise((r) => setImmediate(r));
  assert.equal(sw.getAttribute("aria-checked"), "false");
});

test("the page's root says whether it is on, which a call's way to its prompt goes by", () => {
  /** @type {Record<string, boolean>} */
  const marks = {};
  const root = /** @type {any} */ (document).documentElement;
  const real = root.toggleAttribute;
  root.toggleAttribute = (/** @type {string} */ k, /** @type {boolean} */ on) => (marks[k] = on);
  const stop = followDeveloper();
  try {
    assert.deepEqual(marks, { "data-developer": false });
    turn(true);
    assert.deepEqual(marks, { "data-developer": true });
  } finally {
    stop();
    if (real) root.toggleAttribute = real;
    else delete root.toggleAttribute;
  }
  assert.match(readFileSync(new URL("../src/ui/harness/css/conversation.css", import.meta.url), "utf8"), /:root:not\(\[data-developer\]\) \.tool-prompt \{ display: none; \}/);
});

test("the request log keeps a request in brief while it is off, whole while it is on, its changes said once either way", async () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-developer-"));
  let on = false;
  const store = /** @type {any} */ (new UsageStore({ dataDir: dir, options: { logFile: "requests.jsonl", broadcast: false }, detailed: () => on }));
  const one = async (/** @type {string} */ model) => {
    const rec = store.start({ format: "anthropic", model, upstream: "u", ua: "test" });
    Object.assign(rec, { priorChanges: ["routed"], changes: ["routed", "trimmed"], memoryTrace: { steps: [{ name: "recall" }] }, translation: { model }, shapedHeaders: { a: "b" }, acp: { toolStats: { read: 2 }, tools: ["read a", "read b"] } });
    store.finish(rec, { status: "ok", tokens: { input: 5, output: 3 } });
    await store.flush();
    return rec;
  };
  const lines = () => readFileSync(join(dir, "requests.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  try {
    const brief = await one("m-1");
    on = true;
    await one("m-2");
    const [a, b] = lines();
    for (const k of ["changes", "priorChanges", "memoryTrace", "translation", "shapedHeaders"]) assert.equal(a[k], undefined, k);
    assert.deepEqual([a.brief, a.model, a.tokens.input, a.acp], [true, "m-1", 5, { toolStats: { read: 2 } }]);
    assert.deepEqual([b.brief, b.changes, b.priorChanges, b.memoryTrace.steps.length, b.acp.tools.length], [undefined, ["routed", "trimmed"], undefined, 1, 2]);
    // What ran since the start still says what was done on its way; one read from the log says it was not kept.
    assert.deepEqual(store.detail(brief.id).changes, ["routed", "trimmed"]);
    const again = /** @type {any} */ (new UsageStore({ dataDir: dir, options: { logFile: "requests.jsonl", broadcast: false } }));
    assert.deepEqual([again.detail(brief.id).brief, again.detail(brief.id).changes], [true, undefined]);
  } finally {
    await removeDirs(dir);
  }
});

test("a routine operation reaches the file only while it is on; one refused or failed always does", async () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-developer-"));
  let on = false;
  const ops = new OpLog({ dataDir: dir, options: {}, detailed: () => on });
  const say = () => {
    ops.record("agent", "allowed", { sub: "permission", detail: { decision: "allow_once" } });
    ops.record("agent", "refused", { sub: "permission", detail: { decision: "reject_once" } });
    ops.record("tool", "read ok", { sub: "tool" });
    ops.record("tool", "read failed", { sub: "tool", level: "warn" });
    ops.record("config", "saved");
  };
  const kept = () => readFileSync(join(dir, "ops.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).title);
  try {
    say();
    await ops.flush();
    assert.deepEqual(kept(), ["refused", "read failed", "saved"]);
    assert.equal(ops.list({}).length, 5, "at hand, all of them");
    on = true;
    say();
    await ops.flush();
    assert.equal(kept().length, 8);
  } finally {
    await ops.close?.();
    await removeDirs(dir);
  }
});
