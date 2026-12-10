// @ts-check
// A plugin's connectors in your Connectors (the Designer's of 10-26, approved by the owner): a place's list shows the MCP
// servers its plugins on bring, after yours, each marked with its plugin and shown as its plugin writes it; one waiting
// for a value says so, and one of yours that takes its name says which plugin's it keeps out. Test, sign-in, Always
// loaded and a switch work on its row as on an inherited one of yours, and a turn takes the place's picks for it
// (app/sessions/mcp-servers.js, app/plugins.js `serversAt`, `into`).
// (fails before: yes — a plugin's servers were in no list, could not be signed in to, and always loaded on demand)
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPlugins } from "../src/app/plugins.js";
import { createPluginPlaces } from "../src/app/plugin-places.js";
import { createMcpServers } from "../src/app/sessions/mcp-servers.js";
import { removeDirs } from "./helpers/wait.js";

const FIXTURE = fileURLToPath(new URL("./fixtures/mcp-server.mjs", import.meta.url));
/** @type {string[]} */
const made = [];
after(() => removeDirs(...made));
/** @param {string} tag */
const fresh = (tag) => {
  const d = mkdtempSync(join(tmpdir(), `filament-plugin-connectors-${tag}-`));
  made.push(d);
  return d;
};
/** @param {string} path @param {unknown} body */
const put = (path, body) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, typeof body === "string" ? body : JSON.stringify(body, null, 2));
};

/**
 * A plugin, "fixture": a server started from its own folder, given a value it asks for (a token, required and secret),
 * and a remote one that signs in; with `skill`, a skill beside them, so it brings more than connectors.
 * @param {string} dir @param {{ skill?: boolean }} [o]
 */
function pluginAt(dir, { skill = false } = {}) {
  put(join(dir, ".claude-plugin", "plugin.json"), { name: "fixture", version: "1.0.0", description: "A plugin for tests", userConfig: { token: { type: "string", title: "Token", required: true, sensitive: true } } });
  copyFileSync(FIXTURE, join(dir, "server.mjs"));
  put(join(dir, ".mcp.json"), {
    mcpServers: {
      notes: { command: process.execPath, args: ["${CLAUDE_PLUGIN_ROOT}/server.mjs", "--token", "${user_config.token}"] },
      remote: { type: "http", url: "https://mcp.example.test/mcp" },
    },
  });
  if (skill) put(join(dir, "skills", "triage", "SKILL.md"), "---\nname: triage\ndescription: Triage a bug report\n---\nRead it, then sort it.\n");
}

/**
 * Your defaults, a project "Work" and a chat in it, each layer written as its writer writes; the plugin installed, and
 * the list wired as server.js wires it. @param {{ skill?: boolean }} [o]
 */
async function setup(o = {}) {
  /** @type {{ defaults: any, projects: Record<string, any>, chats: Record<string, any> }} */
  const st = { defaults: {}, projects: { p1: {} }, chats: { c1: {} } };
  /** @param {any} layer @param {any} change */
  const apply = (layer, change) => {
    for (const k of change.unset || []) delete layer[k];
    Object.assign(layer, change.patch || {});
  };
  const sessions = {
    patchDefaults: (/** @type {any} */ c) => apply(st.defaults, c),
    patchProjectSettings: (/** @type {string} */ id, /** @type {any} */ c) => apply(st.projects[id], c),
    patchSettings: (/** @type {string} */ id, /** @type {any} */ c) => apply(st.chats[id], c),
    launchInfo: (/** @type {string} */ id) => (st.chats[id] ? { projectId: "p1", cwd: "/w/work" } : null),
  };
  const archive = {
    getProject: (/** @type {string} */ id) => (st.projects[id] ? { id, name: "work-folder", cwd: "/w/work" } : null),
    projectSettings: (/** @type {string} */ id) => st.projects[id],
    chainSettings: (/** @type {string} */ id) => st.chats[id],
    projects: () => Object.keys(st.projects).map((id) => ({ id, name: "work-folder" })),
    projectLayers: () => Object.keys(st.projects).map((id) => ({ id, cwd: "/w/work", name: "work-folder", archived: false, settings: st.projects[id] })),
  };
  const memory = { archive };
  const config = { get: () => ({ sessions: { defaults: st.defaults } }) };
  const folder = fresh("src");
  pluginAt(folder, o);
  const sources = { entry: (/** @type {string} */ _id, /** @type {string} */ name) => ({ market: { id: "claude/acme", name: "acme", title: "Acme" }, entry: { name, title: name, description: "", version: "", category: "", author: "", homepage: "", source: { kind: /** @type {const} */ ("path"), path: folder } } }) };
  /** @type {any} */
  let servers = null;
  const plugins = createPlugins({ dataDir: fresh("data"), sources, mcpLayers: (w) => servers.layersAt(w) });
  const v = await plugins.install({ from: "claude/acme", name: "fixture" });
  const places = createPluginPlaces({ sessions, memory, config });
  /** @type {any[]} */
  const connects = [];
  /** @type {any[]} */
  const started = [];
  const signIns = /** @type {any} */ ({
    stateOf: () => null,
    start: (/** @type {any} */ o) => { started.push(o); return { id: "s1", page: "https://login.example.test" }; },
    backAt: () => "http://127.0.0.1:20300/api/mcp-servers/sign-in/back",
  });
  servers = createMcpServers({
    sessions, memory, config, home: "/home/me", signIns,
    connect: /** @type {any} */ (async (/** @type {any} */ spec, /** @type {any} */ o) => { connects.push({ spec, cwd: o?.cwd }); return { tools: [{ tool: "read_note", readOnly: true }], close: async () => {} }; }),
    pluginServers: (p) => plugins.serversAt(places.onAt(p.scope), { project: p.projectId, chat: p.chainId, cwd: p.cwd }),
    pluginsOff: (p) => plugins.serversOff(places.onAt(p.scope), { project: p.projectId, chat: p.chainId, cwd: p.cwd }).map((s) => ({ ...s, offHere: places.at(s.plugin, p.scope).here })),
  });
  return { st, plugins, places, servers, v, connects, started };
}

/** The effective document a turn of the chat reads, as resolveSettings leaves it: the plugin on, your servers. @param {any[]} mcp */
const docWith = (mcp = []) => ({ plugins: { on: [{ id: "fixture@acme", hooks: false }], mcp } });

describe("a plugin's connectors in your Connectors", () => {
  // (changed with the owner's of 12-10: a plugin that brings connectors alone stands for them under Connectors, so it is
  // listed where it is off, off, as an installed plugin is under Plugins)
  test("listed after yours where the plugin is on, as its plugin writes them; waiting for a value until it is set", async () => {
    const { st, plugins, places, servers } = await setup();
    st.defaults["plugins.mcp"] = [{ name: "github", url: "https://api.example.test/mcp" }];
    const named = (/** @type {string} */ scope) => servers.list(scope).servers.map((/** @type {any} */ r) => [r.name, r.on]);
    assert.deepEqual(named("all"), [["github", true], ["fixture-notes", false], ["fixture-remote", false]], "off everywhere: its servers stand for it, off");
    places.turn("fixture@acme", { place: "project:p1", on: true });
    assert.deepEqual(named("all"), [["github", true], ["fixture-notes", false], ["fixture-remote", false]], "on for Work only: off in the list for all chats");
    // On for Work, its token not set: its rows wait for it.
    let rows = servers.list("project:p1").servers;
    assert.deepEqual(rows.map((/** @type {any} */ r) => [r.name, r.plugin || null, r.waits || null, r.on]), [["github", null, null, true], ["fixture-notes", "fixture@acme", ["Token"], false], ["fixture-remote", "fixture@acme", ["Token"], false]]);
    // Set: its rows are on, shown as the plugin writes them — the token never in them —, nothing of yours to edit.
    plugins.setValues("fixture@acme", "project:p1", { token: "s3cret-token" });
    rows = servers.list("project:p1").servers;
    const notes = rows.find((/** @type {any} */ r) => r.name === "fixture-notes");
    assert.deepEqual([notes.plugin, notes.pluginTitle, notes.from, notes.on, notes.own, notes.load, notes.waits], ["fixture@acme", "fixture", "plugin", true, false, "on-demand", undefined]);
    assert.deepEqual(notes.spec.args, ["${CLAUDE_PLUGIN_ROOT}/server.mjs", "--token", "${user_config.token}"]);
    assert.ok(!JSON.stringify(rows).includes("s3cret-token"), "no value of the plugin's reaches the page");
    assert.equal(rows.find((/** @type {any} */ r) => r.name === "fixture-remote").kind, "http");
  });

  // (fails before: yes — the owner's of 12-10: a plugin that brings connectors alone, switched off for a project, left
  // that project's list, where its row had been its only way back on)
  test("a plugin that brings connectors alone, off at a place, stays in its list off, saying whether the place turned it off; one that brings more is under Plugins", async () => {
    const { plugins, places, servers } = await setup();
    places.turn("fixture@acme", { place: "all", on: true });
    plugins.setValues("fixture@acme", "all", { token: "t" });
    /** @param {string} scope */
    const rows = (scope) => servers.list(scope).servers.map((/** @type {any} */ r) => [r.name, r.on, !!r.pluginOff, r.offHere ?? null, r.plugin, r.pluginOnly]);
    assert.deepEqual(rows("project:p1"), [["fixture-notes", true, false, null, "fixture@acme", true], ["fixture-remote", true, false, null, "fixture@acme", true]]);
    // Its switch for Work, set while it was on, then the plugin off for Work: the rows stand, off, Work's own word.
    servers.put("project:p1", "fixture-remote", { enabled: false });
    places.turn("fixture@acme", { place: "project:p1", on: false });
    assert.deepEqual(rows("project:p1"), [["fixture-notes", false, true, true, "fixture@acme", true], ["fixture-remote", false, true, true, "fixture@acme", true]], "off, said here, the switch no row of its own");
    const off = servers.list("project:p1").servers[0];
    assert.deepEqual([off.from, off.own, off.waits, off.spec.args, off.kind], ["plugin", false, [], ["${CLAUDE_PLUGIN_ROOT}/server.mjs", "--token", "${user_config.token}"], "stdio"], "shown as its plugin writes it, nothing waits");
    assert.deepEqual(rows("chat:c1").map((r) => r.slice(0, 4)), [["fixture-notes", false, true, false], ["fixture-remote", false, true, false]], "a chat in Work: off, as Work has it");
    assert.deepEqual(rows("all").map((r) => r.slice(0, 2)), [["fixture-notes", true], ["fixture-remote", true]], "all chats keep it");
    // On for Work alone, then off there: nothing beneath turns it on, so Work's word goes; its rows still stand, off.
    places.turn("fixture@acme", { place: "all", on: null });
    places.turn("fixture@acme", { place: "project:p1", on: true });
    places.turn("fixture@acme", { place: "project:p1", on: false });
    assert.deepEqual(rows("project:p1").map((r) => r.slice(0, 4)), [["fixture-notes", false, true, false], ["fixture-remote", false, true, false]]);
    // A plugin that brings a skill as well is under Plugins: off, it is in no list of connectors.
    const more = await setup({ skill: true });
    assert.deepEqual(more.servers.list("project:p1").servers, [], "off: under Plugins alone");
    more.places.turn("fixture@acme", { place: "project:p1", on: true });
    assert.deepEqual(more.servers.list("project:p1").servers.map((/** @type {any} */ r) => [r.name, r.pluginOnly]), [["fixture-notes", false], ["fixture-remote", false]], "on: its connectors listed");
  });

  test("one of yours of its name keeps the name, and its row says which plugin's it keeps out", async () => {
    const { st, plugins, places, servers } = await setup();
    places.turn("fixture@acme", { place: "all", on: true });
    plugins.setValues("fixture@acme", "all", { token: "t" });
    st.defaults["plugins.mcp"] = [{ name: "fixture-notes", command: "mine" }];
    const rows = servers.list("all").servers;
    assert.deepEqual(rows.map((/** @type {any} */ r) => [r.name, r.from, r.plugin || null]), [["fixture-notes", "global", null], ["fixture-remote", "plugin", "fixture@acme"]]);
    assert.deepEqual([rows[0].hides, rows[0].own, rows[0].spec.command], [{ plugin: "fixture@acme", title: "fixture" }, true, "mine"]);
    const got = plugins.into(docWith([{ name: "fixture-notes", command: "mine" }]), {});
    assert.deepEqual(got.plugins.mcp.map((/** @type {any} */ m) => [m.name, m.command || m.url]), [["fixture-notes", "mine"], ["fixture-remote", "https://mcp.example.test/mcp"]]);
    assert.ok(got.plugins.notes.includes("fixture's connector notes is left out: one of yours is named fixture-notes"), got.plugins.notes.join("\n"));
  });

  test("Always loaded and a switch on its row are the place's picks, and a turn there takes them", async () => {
    const { st, plugins, places, servers } = await setup();
    places.turn("fixture@acme", { place: "all", on: true });
    plugins.setValues("fixture@acme", "all", { token: "t" });
    // Always loaded for all chats: a pick beside your servers, its row says so.
    const row = servers.put("all", "fixture-notes", { load: "core" }).servers.find((/** @type {any} */ r) => r.name === "fixture-notes");
    assert.deepEqual(st.defaults["plugins.mcp"], [{ name: "fixture-notes", load: "core" }]);
    assert.deepEqual([row.load, row.loadHere, row.plugin], ["core", true, "fixture@acme"]);
    let got = plugins.into(docWith(), { project: "p1", chat: "c1" });
    assert.deepEqual(got.plugins.mcp.map((/** @type {any} */ m) => [m.name, m.load, m.plugin]), [["fixture-notes", "core", "fixture@acme"], ["fixture-remote", "on-demand", "fixture@acme"]]);
    // Switched off for Work: its chats leave it out, said; others still have it.
    servers.put("project:p1", "fixture-remote", { enabled: false });
    assert.deepEqual(st.projects.p1["plugins.mcp"], [{ name: "fixture-remote", enabled: false }]);
    got = plugins.into(docWith(), { project: "p1", chat: "c1" });
    assert.deepEqual(got.plugins.mcp.map((/** @type {any} */ m) => m.name), ["fixture-notes"]);
    assert.ok(got.plugins.notes.includes("fixture's connector remote is switched off here (Library › Plugins & Connectors)"), got.plugins.notes.join("\n"));
    assert.deepEqual(plugins.into(docWith(), {}).plugins.mcp.map((/** @type {any} */ m) => m.name), ["fixture-notes", "fixture-remote"]);
    // Its spec stays the plugin's: Remove refuses where the place holds nothing of it, in words; where it holds a pick,
    // the pick goes and the row is the plugin's as written again.
    // (changed with the bug hunt of 12-10: a project is said by its name alone)
    assert.throws(() => servers.remove("project:p1", "fixture-notes"), /^Error: work-folder holds no server named fixture-notes/);
    const back = servers.remove("all", "fixture-notes").servers.find((/** @type {any} */ r) => r.name === "fixture-notes");
    assert.deepEqual([back.load, back.plugin, "plugins.mcp" in st.defaults], ["on-demand", "fixture@acme", false]);
  });

  // (fails before: yes — the owner's of 12-10: a plugin's connector stood nowhere in the read of every place, so its
  // Details could not say which project signs in as which account)
  test("every place's read of one of its connectors: on where the plugin is, with the account each place picks for it", async () => {
    const { plugins, places, servers } = await setup();
    places.turn("fixture@acme", { place: "all", on: true });
    plugins.setValues("fixture@acme", "all", { token: "t" });
    servers.put("project:p1", "fixture-remote", { account: "work" });
    const w = servers.where("fixture-remote");
    const at = (/** @type {string} */ place) => (({ on, set, from, pickedHere, account }) => ({ on, set, from, pickedHere, account }))(w.at[place]);
    assert.deepEqual(at("all"), { on: true, set: null, from: null, pickedHere: false, account: "main" });
    assert.deepEqual(at("project:p1"), { on: true, set: null, from: null, pickedHere: true, account: "work" }, "Work signs in as work");
    // Off for Work with its plugin: it stands there no more.
    places.turn("fixture@acme", { place: "project:p1", on: false });
    assert.equal(servers.where("fixture-remote").at["project:p1"].on, false);
    // A server of yours reads as it did: no plugin's beneath it.
    assert.deepEqual(servers.whereAll().states["fixture-remote"], undefined, "the list's read of every server leaves the plugins' to their plugin");
  });

  test("Test starts it as the place would, by its name; Sign in reaches its remote one", async () => {
    const { plugins, places, servers, v, connects, started } = await setup();
    places.turn("fixture@acme", { place: "project:p1", on: true });
    plugins.setValues("fixture@acme", "project:p1", { token: "s3cret-token" });
    const r = await servers.test("project:p1", { name: "fixture-notes", plugin: true });
    assert.deepEqual([r.ok, r.words], [true, "1 tool: 1 only read"]);
    assert.deepEqual([connects[0].spec.args, connects[0].cwd], [[`${v.root}/server.mjs`, "--token", "s3cret-token"], "/w/work"]);
    assert.equal(connects[0].spec.env.CLAUDE_PLUGIN_ROOT, v.root);
    // Its row shows that test's dot.
    assert.equal(servers.list("project:p1").servers.find((/** @type {any} */ x) => x.name === "fixture-notes").test.ok, true);
    await assert.rejects(servers.test("all", { name: "fixture-notes", plugin: true }), { status: 404, message: "no plugin's connector named fixture-notes reaches all chats" });
    await servers.signIn("project:p1", "fixture-remote");
    assert.deepEqual([started[0].name, started[0].url, started[0].from], ["fixture-remote", "https://mcp.example.test/mcp", "project:p1"]);
  });
});

// (fails before: yes — the review of 12-10: a place whose plugins could not be read lost their connectors from its list
// with no word anywhere)
test("a place whose plugins cannot be read: its list goes on with yours, and the log says why, once however often it is read", () => {
  const st = { defaults: { "plugins.mcp": [{ name: "linear", url: "https://l.example/mcp" }] }, projects: /** @type {Record<string, any>} */ ({ p1: {} }) };
  const archive = {
    getProject: (/** @type {string} */ id) => (st.projects[id] ? { id, name: "work-folder", cwd: "/w/work" } : null),
    projectSettings: (/** @type {string} */ id) => st.projects[id],
    chainSettings: () => ({}),
    projects: () => Object.keys(st.projects).map((id) => ({ id, name: "work-folder" })),
    projectLayers: () => Object.keys(st.projects).map((id) => ({ id, cwd: "/w/work", name: "work-folder", archived: false, settings: st.projects[id] })),
  };
  /** @type {[string, string][]} */
  const logs = [];
  const unreadable = () => { throw new Error("plugins/places.json is not JSON"); };
  const servers = createMcpServers({
    sessions: { patchDefaults() {}, patchProjectSettings() {}, patchSettings() {}, launchInfo: () => null }, memory: { archive },
    config: { get: () => ({ sessions: { defaults: st.defaults } }) }, home: "/home/me",
    pluginServers: unreadable, pluginsOff: unreadable, log: (level, msg) => void logs.push([level, msg]),
  });
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(servers.list("project:p1").servers.map((/** @type {any} */ r) => r.name), ["linear"]);
    assert.equal(servers.where("linear").at["project:p1"].on, true);
  }
  assert.deepEqual(logs, [
    ["warn", "mcp-servers: the plugins on at project:p1 could not be read (plugins/places.json is not JSON); its list goes on without them"],
    ["warn", "mcp-servers: the plugins off at project:p1 could not be read (plugins/places.json is not JSON); its list goes on without them"],
    ["warn", "mcp-servers: the plugins on at all could not be read (plugins/places.json is not JSON); its list goes on without them"],
  ]);
});
