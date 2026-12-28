// @ts-check
// Where a connector of yours stands at every place, for the Where popover (the owner's Library redesign of 12-10): your
// defaults, each Space of your own and each project, as their chats get it, each layer read once; the Where popover's
// Reset takes back a place's switch alone and keeps its account, load and note; a place's list the chats cannot read
// says which place holds it, and what they cannot read is taken out there; and a removal that starts a server where it
// did not run is told apart, for the press.
// (fails before: yes — the bug hunt of 12-10: nothing said where a connector stood at every place; `{ enabled: null }`
// was read as a server and refused; a list the chats could not read had no way out but Reset, which lost the whole
// list; and Remove and Reset were weighed as narrowing though a switch off taken back starts the server)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createMcpServers } from "../src/app/sessions/mcp-servers.js";
import { mcpServerRoutes } from "../src/http/admin/mcp-servers.js";
import { createRouter } from "../src/http/router.js";
import { pressRefusal, setPressKey } from "../src/http/guards.js";

const SLACK = { name: "slack", url: "https://slack.example/mcp" };
const FS = { name: "fs", command: "fs-server" };

/**
 * Your defaults with Slack and fs; Work (w1), a Space of yours, shows api and turns Slack off; api turns it on again
 * with a note; lone keeps an fs of its own; broken holds a list the chats cannot read; two chats with their own word.
 * Every read is counted, and every write.
 */
function world() {
  /** @type {{ defaults: any, projects: Record<string, any>, archived: Set<string>, chats: Record<string, any>, live: Record<string, string> }} */
  const st = {
    archived: new Set(),
    // The chats a test opens, by the project each is in: the others are past (`launchInfo` knows none).
    live: {},
    defaults: { "plugins.mcp": [SLACK, FS] },
    projects: {
      w1: { "plugins.mcp": [{ name: "slack", enabled: false }] },
      api: { "plugins.mcp": [{ name: "slack", enabled: true, note: "#api" }] },
      lone: { "plugins.mcp": [{ name: "fs", command: "fs-local" }] },
      broken: { "plugins.mcp": [{ name: "fs", enabled: "yes" }, { name: "x", command: "a" }, { name: "x", command: "b" }] },
    },
    chats: { c1: { "plugins.mcp": [{ name: "slack", enabled: false }] }, c2: { plugins: { mcp: [{ name: "slack", note: "only #c2" }] } } },
  };
  /** @type {Record<string, number>} */
  const reads = {};
  const count = (/** @type {string} */ k) => (reads[k] = (reads[k] || 0) + 1);
  /** @type {string[]} */
  const writes = [];
  /** @param {any} layer @param {any} change */
  const apply = (layer, change) => {
    for (const k of change.unset || []) delete layer[k];
    Object.assign(layer, change.patch || {});
  };
  const sessions = {
    patchDefaults: (/** @type {any} */ c) => (writes.push("all"), apply(st.defaults, c)),
    patchProjectSettings: (/** @type {string} */ id, /** @type {any} */ c) => (writes.push(id), apply(st.projects[id], c)),
    patchSettings: () => {},
    launchInfo: (/** @type {string} */ id) => (st.live[id] ? { projectId: st.live[id], cwd: `/w/${st.live[id]}` } : null),
  };
  const archive = {
    getProject: (/** @type {string} */ id) => (st.projects[id] ? { id, name: id, cwd: `/w/${id}` } : null),
    projectSettings: (/** @type {string} */ id) => (count("projectSettings"), structuredClone(st.projects[id])),
    chainSettings: (/** @type {string} */ id) => structuredClone(st.chats[id] || {}),
    projectLayers: (/** @type {{ open?: boolean }} */ o) => (count(`projectLayers:${o?.open ? "open" : "sealed"}`), Object.keys(st.projects).map((id) => ({ id, name: id, cwd: `/w/${id}`, archived: st.archived.has(id), settings: structuredClone(st.projects[id]) }))),
    chainLayers: (/** @type {{ has?: string }} */ o) => (count(`chainLayers:${o?.has}`), Object.entries(st.chats).map(([id, settings]) => ({ id, settings }))),
    spaceOf: (/** @type {string} */ id) => (id === "api" ? "w1" : null),
  };
  const servers = createMcpServers({ sessions, memory: { archive }, config: { get: () => ({ sessions: { defaults: st.defaults } }) }, home: "/home/me", ownName: (id) => (id === "w1" ? "Work" : null) });
  return { st, reads, writes, servers };
}

describe("where a connector stands", () => {
  test("every place as its chats get it: its own word, the place it follows, the picks it keeps; a list not read said; the chats' own switches; each layer read once", () => {
    const { reads, servers } = world();
    const slack = servers.where("slack");
    assert.deepEqual(slack.places, [
      { place: "all", label: "all chats", kind: "all" },
      { place: "project:w1", label: "Work", kind: "space", shows: 1 },
      { place: "project:api", label: "api", kind: "project", space: "project:w1" },
      { place: "project:lone", label: "lone", kind: "project" },
      { place: "project:broken", label: "broken", kind: "project" },
    ]);
    const none = { own: false, switchedHere: false, pickedHere: false, loadHere: false, noteHere: false };
    // (changed with the owner's of 12-10: Library redesign — a server over the web says the account each place signs in as)
    const main = { ...none, account: "main" };
    assert.deepEqual(slack.at, {
      all: { ...main, on: true, set: true, from: null, own: true },
      "project:w1": { ...main, on: false, set: false, from: null, switchedHere: true },
      "project:api": { ...main, on: true, set: true, from: null, switchedHere: true, noteHere: true },
      "project:lone": { ...main, on: true, set: null, from: "all" },
      "project:broken": { ...main, on: true, set: null, from: "all", unread: true },
    });
    assert.deepEqual(slack.chats, { on: 0, off: 1 }, "a pick alone switches nothing");
    assert.deepEqual(reads, { "projectLayers:open": 1, "chainLayers:mcp": 1 }, "credentials opened, so each list is checked as the chats read it");
    const fs = servers.where("fs").at;
    assert.deepEqual([fs["project:lone"].own, fs["project:lone"].set, fs["project:broken"].on, fs["project:broken"].from], [true, true, true, "all"], "its own; and from your defaults where its own list is not read");
    assert.deepEqual(servers.where("nope").at.all, { ...none, on: false, set: null, from: null });
    assert.throws(() => servers.where(""), { status: 400 });
  });

  // (fails before: yes — the list's Where buttons could say "On · not in Lumen" only by asking where each server stood,
  // one read of every place per row)
  test("every server at once, for the list's Where buttons: as `where` says each, every place read once", () => {
    const { reads, servers } = world();
    const all = servers.whereAll();
    assert.deepEqual(all.places, servers.where("slack").places);
    for (const k of Object.keys(reads)) delete reads[k];
    const again = servers.whereAll();
    assert.deepEqual(reads, { "projectLayers:open": 1 }, "each layer read once for every server");
    assert.deepEqual(Object.keys(again.states).sort(), ["agent-accounts", "fs", "slack"], "every server some place's chats get, and what the agents' accounts bring: broken's x is in a list they cannot read");
    for (const name of ["slack", "fs"]) {
      const one = servers.where(name).at;
      assert.deepEqual(again.states[name], Object.fromEntries(Object.entries(one).map(([p, s]) => [p, { on: s.on, set: s.set, from: s.from }])), `${name} as where says it`);
    }
  });

  // (fails before: yes — the owner's of 12-29: an IDE's connector, kept by the projects it was allowed in, was on no list
  // but theirs, so nothing at All chats said it was there, nor how to switch it off)
  test("the connectors only some Spaces and projects hold, for the list at All chats: each once, with who holds it, its credentials masked, switched off there or not; none your defaults hold, nor an archived project's alone", () => {
    const { st, servers } = world();
    assert.deepEqual(servers.whereAll().held, [], "fs and slack are your defaults' too");
    const ide = { name: "ide", url: "http://127.0.0.1:64342/stream", steady: true, headers: { Authorization: "Bearer abc" } };
    st.projects.w1["plugins.mcp"].push({ name: "board", command: "board-server" });
    st.projects.api["plugins.mcp"].push({ ...ide, enabled: false });
    st.projects.lone["plugins.mcp"].push(ide);
    st.projects.old = { "plugins.mcp": [{ name: "past", command: "past-server" }, ide] };
    st.archived.add("old");
    const all = servers.whereAll();
    assert.deepEqual(all.held.map((h) => [h.name, h.places]), [["board", ["project:w1"]], ["ide", ["project:api", "project:lone"]]], "api follows Work's board: Work holds it");
    assert.deepEqual([all.states.ide["project:api"].on, all.states.ide["project:lone"].on], [false, true]);
    assert.equal(all.held[1].spec.url, ide.url);
    assert.doesNotMatch(JSON.stringify(all.held), /Bearer abc/);
  });

  test("the list's read over the admin API: every server, and the places each plugin's own word turns on or off; one name as before", async () => {
    const { servers } = world();
    const sentry = [{ place: "project:api", label: "api", kind: "project", on: false, hooks: false }];
    const a = { mcpServers: servers, pluginPlaces: { everywhere: () => ({ on: { "sentry@m": sentry }, chats: {} }) } };
    const route = createRouter(mcpServerRoutes(a));
    const get = async (/** @type {string} */ path) => {
      const url = new URL(`http://x${path}`);
      const m = /** @type {any} */ (route("GET", url.pathname));
      let out = "";
      const res = /** @type {any} */ ({ headersSent: false, setHeader() {}, writeHead() { this.headersSent = true; return this; }, write(/** @type {string} */ c) { out += c; }, end(/** @type {string} */ c = "") { out += c; }, on() {} });
      await m.handler({ req: { headers: {}, method: "GET", socket: { remoteAddress: "127.0.0.1" }, on() {} }, res, url, path: url.pathname, method: "GET", params: m.params, json: async () => null }, a);
      return JSON.parse(out);
    };
    const all = await get("/mcp-servers/where");
    assert.deepEqual(Object.keys(all.states).sort(), ["agent-accounts", "fs", "slack"]);
    assert.deepEqual(all.plugins, { "sentry@m": sentry });
    const one = await get("/mcp-servers/where?name=slack");
    assert.equal(one.name, "slack");
    assert.equal("plugins" in one, false);
  });

  test("Reset takes back a place's switch alone: its note stays, a switch alone goes, nothing written where there is none; a server of its own refused in words", () => {
    const { st, writes, servers } = world();
    const api = servers.put("project:api", "slack", { enabled: null });
    assert.deepEqual(st.projects.api["plugins.mcp"], [{ name: "slack", note: "#api" }], "the note stays");
    const row = /** @type {any} */ (api.servers.find((/** @type {any} */ s) => s.name === "slack"));
    assert.deepEqual([row.on, row.note, row.switchedHere], [false, "#api", false], "Work's off stands again");
    servers.put("project:w1", "slack", { enabled: null });
    assert.equal("plugins.mcp" in st.projects.w1, false, "nothing left: the layer inherits");
    writes.length = 0;
    servers.put("project:lone", "slack", { enabled: null });
    assert.deepEqual(writes, [], "a place that says nothing of it is not written");
    assert.throws(() => servers.put("all", "slack", { enabled: null }), { status: 409, message: "all chats holds slack itself, with nothing beneath to go back to: switch it on or off, or remove it" });
    assert.throws(() => servers.put("project:api", "slack", { enabled: null, account: "work" }), { status: 400 });
  });
});

describe("a list the chats cannot read", () => {
  test("said with the place that holds it, here and beneath; taken out there: each entry refused, a name said twice at its last word; the rest read again", () => {
    const { st, servers } = world();
    assert.deepEqual(servers.list("project:broken").unread.map((/** @type {any} */ u) => [u.at, u.scope]), [["project", "project:broken"]]);
    st.projects.w1["plugins.mcp"].push({ name: "bad" });
    assert.deepEqual(servers.list("project:api").unread.map((/** @type {any} */ u) => [u.at, u.scope]), [["space", "project:w1"]], "beneath: the Space holds it");
    const done = servers.tidy("project:broken");
    assert.deepEqual(done.dropped.map((/** @type {any} */ d) => d.name), ["fs", "x"]);
    assert.match(done.dropped[1].why, /named again later/);
    assert.deepEqual(st.projects.broken["plugins.mcp"], [{ name: "x", command: "b" }]);
    assert.deepEqual(done.unread, []);
    assert.ok(done.servers.some((/** @type {any} */ s) => s.name === "x" && s.on), "the rest runs");
    assert.deepEqual(servers.tidy("project:broken").dropped, [], "read already: nothing goes");
  });
});

describe("a removal that starts a server", () => {
  test("a switch off taken back, or a place's own server taken away where another beneath runs, starts one; anything else does not", () => {
    const { servers } = world();
    assert.equal(servers.startsWithout("project:w1", "slack"), true, "Work's off taken back");
    assert.equal(servers.startsWithout("project:w1"), true, "Work's list reset");
    assert.equal(servers.startsWithout("project:api", "slack"), false, "api's on taken back: off, as Work says");
    assert.equal(servers.startsWithout("project:lone", "fs"), true, "lone's own fs gone: your defaults' runs there");
    assert.equal(servers.startsWithout("all", "fs"), false, "your defaults' own fs gone: nothing beneath");
    assert.equal(servers.startsWithout("project:broken"), false, "a list the chats do not read starts nothing when it goes");
  });

  // (fails before: yes — the review of 12-10: a list the chats could not read was left out of both sides of the weighing,
  // so taking its bad entry out, which has the rest read again, started that rest with no press)
  test("a list the chats cannot read, read again by a write: what it starts is weighed, a removal and a switch alike", () => {
    const { st, servers } = world();
    st.projects.broken2 = { "plugins.mcp": [{ name: "fs", enabled: "yes" }, { name: "y", command: "prog" }] };
    assert.equal(servers.startsWithout("project:broken2", "fs"), true, "y reads again, and starts");
    assert.equal(servers.startsWith("project:broken2", "fs", { enabled: false }), true, "fs a switch now: y reads again, and starts");
    assert.equal(servers.startsWith("project:broken", "fs", { enabled: false }), false, "x still said twice: nothing reads");
  });

  // (fails before: yes — the review of 12-10: only the place's own chats were weighed, not those reading it beneath)
  test("a write weighed at every place reading it: a chat beneath that turns on what the place's own entry kept out", () => {
    const { st, servers } = world();
    st.defaults["plugins.mcp"].push({ name: "gh", url: "https://a.example/mcp", enabled: false });
    st.projects.lone["plugins.mcp"].push({ name: "gh", url: "https://b.example/mcp" });
    st.chats.c3 = { "plugins.mcp": [{ name: "gh", enabled: true }] };
    st.live.c3 = "lone";
    assert.equal(servers.startsWithout("project:lone", "gh"), true, "c3 runs your defaults' gh at a.example once lone's goes");
    delete st.live.c3;
    assert.equal(servers.startsWithout("project:lone", "gh"), false, "a chat that is gone runs nothing");
  });

  // (fails before: yes — the review of 12-10: the row weighed a put's body alone, and let a weighing that threw through)
  test("over the admin API, without the app's key: a write that starts a server is refused as a press; a pick goes on; a weighing refused is the answer, nothing written", async () => {
    const { st, writes, servers } = world();
    st.projects.broken2 = { "plugins.mcp": [{ name: "fs", enabled: "yes" }, { name: "y", command: "prog" }] };
    const a = { mcpServers: servers };
    const route = createRouter(mcpServerRoutes(a));
    setPressKey("k".repeat(40));
    try {
      const call = async (/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body = null) => {
        const url = new URL(`http://x${path}`);
        const m = /** @type {any} */ (route(method, url.pathname));
        const req = { headers: {}, method, socket: { remoteAddress: "127.0.0.1" }, on() {} };
        assert.ok(pressRefusal(/** @type {any} */ (req), { kind: "local" }), "this computer's caller, without the key");
        let status = 0;
        let out = "";
        const res = /** @type {any} */ ({ headersSent: false, setHeader() {}, writeHead(/** @type {number} */ s) { status = s; this.headersSent = true; return this; }, write(/** @type {string} */ c) { out += c; }, end(/** @type {string} */ c = "") { out += c; }, on() {} });
        await m.handler({ req, res, url, path: url.pathname, method, params: m.params, json: async () => body }, a);
        return { status, body: out ? JSON.parse(out) : null };
      };
      const put = await call("PUT", "/mcp-servers/project:broken2/fs", { enabled: false });
      assert.deepEqual([put.status, put.body.press], [403, true], "y reads again: a press");
      assert.equal((await call("DELETE", "/mcp-servers/project:broken2/fs")).status, 403);
      assert.deepEqual(writes, [], "nothing written");
      assert.equal((await call("PUT", "/mcp-servers/all/slack", { account: "work" })).status, 200, "a pick is no press");
      const gone = await call("DELETE", "/mcp-servers/project:nope/x");
      assert.deepEqual([gone.status, gone.body.error], [404, "no such project"]);
      assert.deepEqual(writes, ["all"], "only the pick written");
    } finally {
      setPressKey("");
    }
  });

  test("a put weighed by the list it leaves: a server added or switched on starts; a pick, a load or a note does not", () => {
    const { servers } = world();
    assert.equal(servers.startsWith("project:lone", "new", { command: "n" }), true);
    assert.equal(servers.startsWith("project:w1", "slack", { enabled: true }), true, "Work's off turned on");
    assert.equal(servers.startsWith("project:api", "slack", { enabled: true }), false, "on already");
    assert.equal(servers.startsWith("all", "slack", { account: "work" }), false);
    assert.equal(servers.startsWith("all", "slack", { load: "core" }), false);
    assert.equal(servers.startsWith("all", "fs", { enabled: false }), false, "a switch off starts nothing");
  });
});
