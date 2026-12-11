// @ts-check
// Cursor's CLI became Grok Build / Cursor (the owner's of 12-10): Grok Build 2.0 signs in with a Cursor account, so the
// settings' connections to Cursor's CLI move onto Grok Build / Cursor once (app/cursor-moved.js), the names of its
// models with them — your defaults, fallbacks, the chats' and projects' own settings, Library › Agents' cards —, its
// `cursor/*` route kept off the model list so a name still sent resolves, and the left bar's card says what moved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CURSOR_SDK, KNOWN_AGENTS, RETIRED_SEEDS, agentRoute, agentUpstream, catalogueUpstream } from "../src/core/catalogues.js";
import { findRoute } from "../src/core/routing.js";
import { prefixRouteOf } from "../src/core/providers.js";
import { planVariant } from "../src/adapters/agents/acp/negotiate.js";
import { CURSOR_MOVED_FILE, cursorConfigMoved, cursorMovedOf, grokModelOf, layerChange, moveCursorCards, moveCursorChats, moveCursorConfig, movedName } from "../src/app/cursor-moved.js";
import { normalizeConfig, withCurrentNames, withoutRetiredAgents } from "../src/services/config/store.js";
import { startApp } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";

/** Cursor's CLI as the releases before its retirement seeded it. */
const CURSOR = RETIRED_SEEDS.cursor;
const GROK = /** @type {import("../src/core/catalogues.js").KnownAgent} */ (KNOWN_AGENTS.find((a) => a.id === "grok-build"));

/**
 * Settings with Cursor's CLI connected (on unless said), its models typed, hidden and priced, a default and a fallback
 * naming one, and Grok Build / Cursor's own connection where `grok` says so, its route named `grokPrefix/*`; `star`, a
 * catch-all last; `before`, routes ahead of Cursor's.
 * @param {{ on?: boolean, grok?: boolean, grokPrefix?: string, star?: boolean, before?: any[], newChatModel?: string }} [o]
 */
function settings({ on = true, grok = false, grokPrefix = "grok-build", star = false, before = [], newChatModel = "cursor/cursor-grok-4.6-medium" } = {}) {
  const cursor = /** @type {any} */ (agentUpstream(CURSOR, { enabled: on }));
  cursor.acp = { ...cursor.acp, env: { CURSOR_API_KEY: "ck", SHARED: "cursor's" } };
  cursor.models = ["cursor-grok-4.6-medium", "composer-2.5"];
  cursor.hiddenModels = ["cursor-grok-4.5-medium"];
  cursor.pricing = { "cursor-grok-4.6-medium": { input: 1 } };
  const upstreams = [{ id: "openai", type: "openai", baseUrl: "https://api.openai.com/v1", enabled: true }, cursor];
  const routes = [...before, { match: "gpt/*", upstream: "openai", fallbacks: [{ upstream: "cursor", upstreamModel: "cursor-grok-4.6-medium" }] }, agentRoute(CURSOR, { enabled: true })];
  if (grok) {
    const g = /** @type {any} */ (agentUpstream(GROK, { enabled: false }));
    g.acp = { ...g.acp, env: { SHARED: "grok's" } };
    g.models = ["grok-4.7"];
    upstreams.push(g);
    routes.push({ ...agentRoute(GROK, { enabled: false }), match: `${grokPrefix}/*` });
  }
  if (star) routes.push({ match: "*", upstream: "openai", upstreamModel: "{model}" });
  return normalizeConfig({ upstreams, routes, ui: { newChatModel } });
}

/** The settings' move, which there is one of. @param {any} cfg */
const moved = (cfg) => /** @type {NonNullable<ReturnType<typeof cursorConfigMoved>>} */ (cursorConfigMoved(cfg));

// (fails before: yes — Cursor's CLI stayed a card of its own, Grok Build signed in with no Cursor account)
test("Cursor's connection moves onto Grok Build / Cursor's: on, its variables, its models by Grok Build's names, its routes and names", () => {
  const r = moved(settings());
  assert.deepEqual([r.ids, r.prefixes, r.to, r.on], [["cursor"], ["cursor"], "grok-build", true]);
  const ups = r.cfg.upstreams;
  assert.deepEqual(ups.map((/** @type {any} */ u) => u.id), ["openai", "grok-build"], "Cursor's gone, Grok Build / Cursor's in its place");
  const g = ups[1];
  assert.deepEqual([g.enabled, g.acp.turnedOff ?? false, g.acp.env.CURSOR_API_KEY], [true, false, "ck"]);
  assert.deepEqual(g.models, ["grok-4.6-medium", "composer-2.5"]);
  assert.deepEqual(g.hiddenModels, ["grok-4.5-medium"]);
  assert.deepEqual(Object.keys(g.pricing), ["grok-4.6-medium"]);
  // Its `cursor/*` serves Grok Build / Cursor, off the list, after Grok Build / Cursor's own route.
  const at = (/** @type {string} */ m) => r.cfg.routes.findIndex((/** @type {any} */ x) => x.match === m);
  const wild = r.cfg.routes[at("cursor/*")];
  assert.deepEqual([wild.upstream, wild.listed], ["grok-build", false]);
  assert.ok(at("grok-build/*") >= 0 && at("grok-build/*") < at("cursor/*"), JSON.stringify(r.cfg.routes.map((/** @type {any} */ x) => x.match)));
  assert.equal(findRoute(r.cfg, "cursor/grok-4.6").upstream, "grok-build", "a name a client still sends resolves");
  // A fallback to it, and your default, by Grok Build / Cursor's.
  assert.equal(r.cfg.routes[at("gpt/*")].fallbacks[0].upstream, "grok-build");
  assert.equal(r.cfg.ui.newChatModel, "grok-build/grok-4.6-medium");
  assert.equal(cursorConfigMoved(r.cfg), null, "nothing left to move");
});

// (fails before: no — a guard for the ratchet's fix: the move told Cursor's SDK from its CLI by the upstream's kind, a
// branch app/** may not hold; it goes by the card each is of, core/catalogues.js `entryOf`)
test("Cursor's SDK is no connection of its CLI's and stays, with its route; an account added beside Cursor's CLI moves", () => {
  const base = settings();
  const beside = { ...agentUpstream(CURSOR, { enabled: true }), id: "cursor-work" };
  const sdk = catalogueUpstream(CURSOR_SDK, { enabled: true });
  const r = moved(normalizeConfig({ ...base, upstreams: [...base.upstreams, beside, sdk], routes: [...base.routes, { match: "cursor-sdk/*", upstream: "cursor-sdk", upstreamModel: "{model}" }] }));
  assert.deepEqual(r.ids, ["cursor", "cursor-work"]);
  assert.deepEqual(r.cfg.upstreams.map((/** @type {any} */ u) => u.id), ["openai", "grok-build", "cursor-sdk"], "Grok Build / Cursor's in the place of Cursor's CLI, its SDK kept");
  assert.equal(findRoute(r.cfg, "cursor-sdk/composer-2.5").upstream, "cursor-sdk");
});

// (fails before: yes — with Cursor's CLI gone from the known agents, `agent` and `cursor-agent` read as programs Filament
// doesn't know, so a connection of it found nothing to move)
test("with Cursor's CLI no known agent, its connections still move: its own by its id, whatever it runs, one made by hand by either of its programs", () => {
  const base = settings();
  const own = base.upstreams.find((/** @type {any} */ u) => u.id === "cursor");
  own.acp = { ...own.acp, command: "C:\\Tools\\grok.exe" };
  const byHand = { ...agentUpstream(CURSOR, { enabled: true }), id: "mine", acp: { ...agentUpstream(CURSOR).acp, command: "/home/ann/.local/bin/cursor-agent" } };
  const other = { ...agentUpstream(CURSOR, { enabled: true }), id: "other", acp: { ...agentUpstream(CURSOR).acp, command: "my-agent" } };
  const r = moved(normalizeConfig({ ...base, upstreams: [...base.upstreams, byHand, other] }));
  assert.deepEqual(r.ids, ["cursor", "mine"]);
  assert.ok(r.cfg.upstreams.some((/** @type {any} */ u) => u.id === "other"), "another agent's stays");
});

test("onto a Grok Build / Cursor connection there already: its own variables and models win, it turns on where Cursor's was, off stays off", () => {
  const r = moved(settings({ grok: true }));
  const g = r.cfg.upstreams.find((/** @type {any} */ u) => u.id === "grok-build");
  assert.deepEqual([g.enabled, g.acp.env.SHARED, g.acp.env.CURSOR_API_KEY], [true, "grok's", "ck"]);
  assert.deepEqual(g.models, ["grok-4.7", "grok-4.6-medium", "composer-2.5"]);
  assert.equal(r.cfg.routes.filter((/** @type {any} */ x) => x.match === "grok-build/*").length, 1, "its own route, turned on, not a second");
  assert.equal(r.cfg.routes.find((/** @type {any} */ x) => x.match === "grok-build/*").enabled, true);
  const off = moved(settings({ on: false, grok: true }));
  assert.equal(off.on, false);
  assert.equal(off.cfg.upstreams.find((/** @type {any} */ u) => u.id === "grok-build").enabled, false, "Cursor's off: Grok Build / Cursor stays as it was");
});

// (fails before: yes — the review of 12-10: its route went in after the catch-all, which then took every moved name)
test("Grok Build / Cursor's own route goes in before a catch-all, and the moved names reach it", () => {
  const r = moved(settings({ star: true }));
  assert.deepEqual(r.cfg.routes.map((/** @type {any} */ x) => x.match), ["gpt/*", "grok-build/*", "cursor/*", "*"]);
  assert.equal(findRoute(r.cfg, r.cfg.ui.newChatModel).upstream, "grok-build");
});

// (fails before: yes — the review of 12-10: the first route to it was the kept `cursor/*`, which an account added beside
// it copied, unlisted, and the pages read its prefix from)
test("the first route to Grok Build / Cursor is its own, which its prefix is read from; the kept one is no prefix route", () => {
  const r = moved(settings({ grok: true }));
  const first = r.cfg.routes.find((/** @type {any} */ x) => x.upstream === "grok-build");
  assert.equal(first.match, "grok-build/*");
  assert.equal(prefixRouteOf(r.cfg, "grok-build")?.match, "grok-build/*");
  assert.equal(prefixRouteOf({ routes: [{ match: "cursor/*", upstream: "grok-build", upstreamModel: "{1}", listed: false }] }, "grok-build"), null);
});

// (fails before: yes — the review of 12-10: the settings took Grok Build / Cursor's own prefix, the chats and cards
// `grok-build/`, which no route took)
test("names move to Grok Build / Cursor's own prefix, in the settings and in the chats and cards alike", () => {
  const dataDir = scratchDir("filament-cursor-prefix-");
  let cfg = settings({ grok: true, grokPrefix: "gb" });
  const store = { get: () => cfg, set: (/** @type {any} */ c) => void (cfg = c), save: () => {} };
  const r = moveCursorConfig({ dataDir, config: store });
  assert.equal(r.to, "gb");
  assert.equal(cfg.ui.newChatModel, "gb/grok-4.6-medium");
  /** @type {string[]} */
  const named = [];
  moveCursorChats({
    dataDir,
    cfg: () => cfg,
    archive: { chainLayers: () => [{ id: "c1", settings: { model: { name: "cursor/composer-2.5" } } }], projectLayers: () => [] },
    patch: (_id, change) => (named.push(change.patch.model.name), {}),
    patchProject: () => ({}),
  });
  moveCursorCards({ dataDir, cfg: () => cfg, cards: { list: () => [{ tag: "a", models: ["cursor/composer-2.5"] }], update: (_t, u) => void named.push(u.models[0]) } });
  assert.deepEqual(named, ["gb/composer-2.5", "gb/composer-2.5"]);
  assert.equal(findRoute(cfg, "gb/composer-2.5").upstream, "grok-build");
});

// (fails before: yes — the review of 12-10: every name under `cursor/` was renamed, one another route took too)
test("a name another route took before Cursor's stays, and so does that route's own match", () => {
  const claude = { match: "cursor/claude-*", upstream: "openai", upstreamModel: "{model}" };
  const r = moved(settings({ before: [claude], newChatModel: "cursor/claude-x" }));
  assert.equal(r.cfg.ui.newChatModel, "cursor/claude-x");
  assert.equal(r.cfg.routes[0].match, "cursor/claude-*");
  assert.equal(findRoute(r.cfg, "cursor/claude-x").upstream, "openai", "as before the move");
  // A chat on it stays as well: the kept route does not take its name.
  const dataDir = scratchDir("filament-cursor-other-");
  let cfg = settings({ before: [claude] });
  moveCursorConfig({ dataDir, config: { get: () => cfg, set: (c) => void (cfg = c), save: () => {} } });
  /** @type {string[]} */
  const named = [];
  moveCursorChats({
    dataDir,
    cfg: () => cfg,
    archive: { chainLayers: () => [{ id: "c1", settings: { model: { name: "cursor/claude-x" } } }, { id: "c2", settings: { model: { name: "cursor/composer-2.5" } } }], projectLayers: () => [] },
    patch: (id, change) => (named.push(`${id} ${change.patch.model.name}`), {}),
    patchProject: () => ({}),
  });
  assert.deepEqual(named, ["c2 grok-build/composer-2.5"]);
});

// (fails before: yes — aggregateModels listed every enabled route's names, the moved `cursor/*` twice over)
test("a route kept off the list resolves its names and offers none", async () => {
  const { aggregateModels } = await import("../src/core/routing.js");
  const names = (await aggregateModels(moved(settings()).cfg)).models.map((m) => m.id);
  assert.ok(names.some((n) => n.startsWith("grok-build/")), names.join(", "));
  assert.ok(!names.some((n) => n.startsWith("cursor/")), names.join(", "));
});

test("a model's Grok Build name: Cursor's without its cursor-, under Grok Build / Cursor's prefix", () => {
  assert.equal(grokModelOf("cursor-grok-4.6-medium"), "grok-4.6-medium");
  assert.equal(grokModelOf("composer-2.5"), "composer-2.5");
  assert.equal(movedName("cursor/cursor-grok-4.6-medium", ["cursor"], "grok-build"), "grok-build/grok-4.6-medium");
  assert.equal(movedName("Cursor/auto", ["cursor"], "grok-build"), "grok-build/auto");
  assert.equal(movedName("cursorx/a", ["cursor"], "grok-build"), null);
  assert.equal(movedName("cursor/", ["cursor"], "grok-build"), null);
  assert.equal(movedName("plain", ["cursor"], "grok-build"), null);
});

// (fails before: no — pins what Grok Build / Cursor's offer, a model option alone, does with Cursor's names)
test("on Grok Build / Cursor's offer a Cursor name finds its model, and an effort or -fast it has no setting for is left over to say", () => {
  const offer = /** @type {any} */ ({ models: ["grok-4.7", "grok-4.6", "composer-2.5", "grok-4.5"], params: [] });
  assert.deepEqual(planVariant("cursor-grok-4.6-medium", "medium", offer), { base: "grok-4.6", set: [], unknown: [], effortParam: null }, "effort-not-applied says the effort");
  assert.deepEqual(planVariant("grok-4.7-fast", null, offer), { base: "grok-4.7", set: [], unknown: ["fast"], effortParam: null }, "model-name-ignored says -fast");
  assert.deepEqual(planVariant("composer-2.5", null, offer)?.base, "composer-2.5");
});

test("a settings layer's write is what renaming changed alone: a renamed key's old one unset", () => {
  assert.equal(layerChange({ a: 1 }, { a: 1 }), null);
  const was = { model: { name: "cursor/x", effort: "high" }, slots: { "cursor/x": { on: true } } };
  const now = { model: { name: "grok-build/x", effort: "high" }, slots: { "grok-build/x": { on: true } } };
  const c = /** @type {{ patch: any, unset: string[] }} */ (layerChange(was, now));
  assert.equal(c.patch.model.name, "grok-build/x");
  assert.equal(c.patch.model.effort, undefined, "what did not change is not written back");
  assert.ok(c.unset.some((k) => k.includes("cursor/x")), JSON.stringify(c.unset));
});

// The owner's of 12-11: what moved is said in the log and kept in the record; no card at the left bar's foot says it.
test("the move runs once, its chats and projects and cards after it, and the record keeps what each said", () => {
  const dataDir = scratchDir("filament-cursor-moved-");
  let cfg = settings();
  const store = { get: () => cfg, set: (/** @type {any} */ c) => void (cfg = c), save: () => {} };
  const first = moveCursorConfig({ dataDir, config: store });
  assert.deepEqual([first.config, first.ids, first.prefixes], [true, ["cursor"], ["cursor"]]);
  assert.equal(cfg.upstreams.some((/** @type {any} */ u) => u.id === "cursor"), false);
  // The chats' and projects' own settings, each changed setting alone.
  /** @type {any[]} */
  const writes = [];
  const archive = {
    chainLayers: (/** @type {{ has: string }} */ { has }) => [
      { id: "c1", settings: { model: { name: "cursor/cursor-grok-4.6-medium" } } },
      { id: "c2", settings: { model: { name: `${has}composer-2.5` } } },
    ],
    projectLayers: () => [{ id: "p1", settings: { model: { name: "cursor/auto" } } }, { id: "p2", settings: { model: { name: "gpt/x" } } }],
  };
  moveCursorChats({
    dataDir,
    archive,
    cfg: () => cfg,
    patch: (id, change) => (writes.push(["chat", id, change.patch.model.name]), {}),
    patchProject: (id, change) => (writes.push(["project", id, change.patch.model.name]), {}),
  });
  assert.deepEqual(writes, [["chat", "c1", "grok-build/grok-4.6-medium"], ["chat", "c2", "grok-build/composer-2.5"], ["project", "p1", "grok-build/auto"]]);
  const early = cursorMovedOf(dataDir).said.length;
  assert.ok(early > 0, "the settings and the chats said what moved");
  // Library › Agents' cards at a later start, a refusal said: their lines follow the first.
  /** @type {any[]} */
  const updated = [];
  moveCursorCards({
    dataDir,
    cfg: () => cfg,
    cards: {
      list: () => [
        { tag: "a", name: "A", models: ["cursor/composer-2.5"] },
        { tag: "b", name: "B", models: ["gpt/x"] },
        { tag: "c", name: "C", efforts: { "cursor/composer-2.5": "high" } },
      ],
      update: (tag, u) => {
        if (tag === "c") throw Object.assign(new Error("no such effort."), { status: 400 });
        updated.push([tag, u]);
      },
    },
  });
  assert.deepEqual(updated, [["a", { models: ["grok-build/composer-2.5"] }]]);
  const said = cursorMovedOf(dataDir).said;
  assert.deepEqual(said.slice(early), ["An agent card's Cursor models are Grok Build / Cursor's now", "Not moved: C's models: no such effort"]);
  const all = said.join("\n");
  assert.match(all, /Cursor's CLI is Grok Build \/ Cursor now/);
  assert.match(all, /2 chats on Cursor run on Grok Build \/ Cursor now/);
  assert.match(all, /A project's model is Grok Build \/ Cursor's now/);
  // A connection to Cursor's CLI made by hand after the move stays as made.
  cfg = settings();
  moveCursorConfig({ dataDir, config: store });
  assert.equal(cfg.upstreams.some((/** @type {any} */ u) => u.id === "cursor"), true, "moved once");
});

// (fails before: yes — the review of 12-10: a save or a record that failed halfway left the next start a record of
// nothing moved, and a record that did not read was taken for none)
test("what moved is kept before the save: a start after a failed one still knows it; a record that does not read stops the move", () => {
  const dataDir = scratchDir("filament-cursor-halfway-");
  let cfg = settings();
  let fail = true;
  const store = {
    get: () => cfg,
    set: (/** @type {any} */ c) => void (cfg = c),
    save: () => {
      if (fail) throw new Error("disk full");
    },
  };
  assert.throws(() => moveCursorConfig({ dataDir, config: store }), /disk full/);
  const halfway = cursorMovedOf(dataDir);
  assert.deepEqual([halfway.config, halfway.ids, halfway.prefixes], [false, ["cursor"], ["cursor"]]);
  // The settings saved later in that run, the next start finds no Cursor connection: what moved is the record's.
  fail = false;
  const next = moveCursorConfig({ dataDir, config: store });
  assert.deepEqual([next.config, next.ids, next.prefixes, next.to], [true, ["cursor"], ["cursor"], "grok-build"]);
  writeFileSync(join(dataDir, CURSOR_MOVED_FILE), "{ not json");
  assert.throws(() => cursorMovedOf(dataDir), /does not read as JSON/);
});

// (fails before: yes — the review of 12-10: a key this secret.key could not open was moved as an empty value, and its
// sealed one lost with Cursor's connection)
test("a value of Cursor's connection this secret.key cannot open holds the move until it can", () => {
  const dataDir = scratchDir("filament-cursor-sealed-");
  let cfg = settings();
  const store = { get: () => cfg, set: (/** @type {any} */ c) => void (cfg = c), save: () => {}, unreadable: () => ["upstreams.cursor.acp.env.CURSOR_API_KEY"] };
  /** @type {string[]} */
  const said = [];
  const r = moveCursorConfig({ dataDir, config: store, log: (_l, m) => void said.push(m) });
  assert.equal(r.config, false);
  assert.equal(cfg.upstreams.some((/** @type {any} */ u) => u.id === "cursor"), true, "not moved");
  assert.equal(existsSync(join(dataDir, CURSOR_MOVED_FILE)), false);
  assert.match(said.join("\n"), /cannot be opened with this secret\.key/);
});

// (fails before: yes — the review of 12-10: the connection every install seeded, off and never used, was moved, and
// the card told the person their Cursor connection moved)
test("the Cursor connection an install seeded, off and holding nothing of yours, goes as the settings are read: nothing to move", () => {
  const seeded = normalizeConfig({ upstreams: [agentUpstream(CURSOR, { enabled: false })], routes: [agentRoute(CURSOR, { enabled: true })] });
  const read = withoutRetiredAgents(seeded);
  assert.deepEqual([read.upstreams.length, read.routes.length], [0, 0]);
  assert.equal(cursorConfigMoved(read), null);
  // One you used, on, or set something on, is moved.
  assert.notEqual(cursorConfigMoved(withoutRetiredAgents(settings({ on: false }))), null, "its models typed: yours");
});

// (fails before: yes — Grok Build's connection kept its old name beside the card's new one)
test("a connection still named Grok Build takes Grok Build / Cursor's name; an account's too; a name of your own stays", () => {
  const up = (/** @type {string} */ id, /** @type {string} */ name) => ({ ...agentUpstream(GROK), id, name });
  const cfg = { upstreams: [up("grok-build", "Grok Build (agent via ACP)"), up("grok-build-work", "Grok Build · Work"), up("grok-build-mine", "My Grok")] };
  const next = withCurrentNames(cfg);
  assert.deepEqual(next.upstreams.map((/** @type {any} */ u) => u.name), ["Grok Build / Cursor (agent via ACP)", "Grok Build / Cursor · Work", "My Grok"]);
  assert.equal(withCurrentNames(next), next, "nothing more to rename: the same settings");
});

// (fails before: yes — a start kept Cursor's CLI connected, and said nothing)
test("a start moves Cursor's connection onto Grok Build / Cursor and keeps what it said", async () => {
  const dataDir = scratchDir("filament-cursor-moved-start-");
  // Programs of the agents' names that are not there: nothing of either starts, the person's own least of all.
  const nowhere = join(dataDir, "nowhere");
  const first = await startApp({
    dataDir,
    keep: true,
    cursorMoved: false,
    configure: (cfg) => {
      const cursor = /** @type {any} */ (agentUpstream(CURSOR, { enabled: true }));
      cursor.acp = { ...cursor.acp, command: join(nowhere, "agent") };
      const grok = /** @type {any} */ (agentUpstream(GROK, { enabled: false }));
      grok.acp = { ...grok.acp, command: join(nowhere, "grok") };
      cfg.upstreams = [...(cfg.upstreams || []).filter((/** @type {any} */ u) => u.id !== "cursor" && u.id !== "grok-build"), cursor, grok];
      cfg.routes = [...(cfg.routes || []).filter((/** @type {any} */ r) => r.upstream !== "cursor" && r.upstream !== "grok-build"), agentRoute(CURSOR, { enabled: true }), agentRoute(GROK, { enabled: true })];
      cfg.ui = { ...cfg.ui, newChatModel: "cursor/composer-2.5" };
    },
  });
  try {
    const st = await (await first.api("/api/state")).json();
    const ups = st.config.upstreams.map((/** @type {any} */ u) => u.id);
    assert.ok(!ups.includes("cursor") && ups.includes("grok-build"), ups.join(", "));
    assert.equal(st.config.upstreams.find((/** @type {any} */ u) => u.id === "grok-build").enabled, true);
    assert.equal(st.config.ui.newChatModel, "grok-build/composer-2.5");
    const record = JSON.parse(readFileSync(join(dataDir, CURSOR_MOVED_FILE), "utf8"));
    assert.match(record.said.join("\n"), /Cursor's CLI is Grok Build \/ Cursor now/);
    // The owner's of 12-11: no card at the left bar's foot says it.
    assert.equal(st.config.ui.notices?.cursorMoved, undefined);
  } finally {
    await first.stop();
  }
});
