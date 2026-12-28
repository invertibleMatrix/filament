// @ts-check
// One Codex (the owner's of 12-27: "It should only be One called Codex and i would move that to Codex Workers so that
// filament threads don't show up in codex app", with a move for everyone "so their running threads don't break"): the
// private workers' account and the one it worked for become one, once, at start (app/codex-moved.js) — its folder and
// sign-in, the names in the settings, the chats, projects and cards —, and the bridge is told where its threads were.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { KNOWN_AGENTS, agentRoute, agentUpstream } from "../src/core/catalogues.js";
import { findRoute } from "../src/core/routing.js";
import { CODEX_MOVED_FILE, codexConfigMoved, codexMovedOf, moveCodexCards, moveCodexChats, moveCodexConfig, ranBeforeOf } from "../src/app/codex-moved.js";
import { normalizeConfig } from "../src/services/config/store.js";
import { Archive } from "../src/services/memory/archive.js";
import { FIXTURES, startApp } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

const CODEX = /** @type {import("../src/core/catalogues.js").KnownAgent} */ (KNOWN_AGENTS.find((a) => a.id === "codex"));
/** Who an account runs as. @param {string} email */
const account = (email) => /** @type {any} */ ({ kind: "account", email });
const NOBODY = /** @type {any} */ ({ kind: "none" });

/**
 * Settings with Codex's own account and those added beside it, each `{ account, home, workerFor }` by its id.
 * @param {Record<string, any>} added @param {any} [more]  what else the settings hold @param {any} [own]  the own account's `acp`
 */
function settings(added, more = {}, own = {}) {
  const base = /** @type {any} */ (agentUpstream(CODEX, { enabled: true }));
  base.acp = { ...base.acp, ...own };
  const upstreams = [{ id: "openai", type: "openai", baseUrl: "https://api.openai.com/v1", enabled: true }, base];
  const routes = [...(more.before || []), agentRoute(CODEX, { enabled: true })];
  for (const [id, acp] of Object.entries(added)) {
    upstreams.push({ ...base, id, name: `Codex · ${acp.account}`, acp: { ...base.acp, ...acp } });
    routes.push({ match: `${id}/*`, upstream: id, upstreamModel: "{1}" });
  }
  const { before: _before, ...rest } = more;
  return normalizeConfig({ upstreams, routes, ...rest });
}
const WORKERS = { account: "Workers", home: "/data/accounts/codex-workers", workerFor: "codex" };
/** @param {any} cfg @param {Record<string, any>} who @param {string[]} [threads] */
const move = (cfg, who, threads = [], again = false) => codexConfigMoved(cfg, { identityOf: (id) => who[id] ?? null, hasThreads: (id) => threads.includes(id), again });
/** @param {any} cfg @param {string} id */
const up = (cfg, id) => cfg.upstreams.find((/** @type {any} */ u) => u.id === id);
const same = { codex: account("me@x.dev"), "codex-workers": account("me@x.dev") };

test("the workers' account signed in as the same person: Codex takes its folder, the second row goes, its names go on", () => {
  const cfg = settings({ "codex-workers": WORKERS }, { ui: { newChatModel: "codex-workers/gpt-5.5" }, before: [{ match: "gpt/*", upstream: "openai", fallbacks: [{ upstream: "codex-workers", upstreamModel: "gpt-5.5" }] }] }, { shareWorkerHistory: true });
  const r = /** @type {NonNullable<ReturnType<typeof move>>} */ (move(cfg, same));
  assert.deepEqual(r.cfg.upstreams.map((/** @type {any} */ u) => u.id), ["openai", "codex"]);
  assert.deepEqual([up(r.cfg, "codex").acp.home, up(r.cfg, "codex").acp.shareWorkerHistory], [WORKERS.home, undefined], "its folder, where sharing has no use");
  assert.deepEqual([r.to, r.took, r.went, r.apart], [{ codex: { ids: ["codex-workers"], homes: [WORKERS.home] } }, ["codex"], ["Codex · Workers"], []]);
  assert.equal(r.cfg.ui.newChatModel, "codex/gpt-5.5");
  assert.equal(r.cfg.routes.find((/** @type {any} */ x) => x.match === "gpt/*").fallbacks[0].upstream, "codex");
  const kept = r.cfg.routes.find((/** @type {any} */ x) => x.match === "codex-workers/*");
  assert.deepEqual([kept.upstream, kept.listed], ["codex", false], "a name still sent resolves, and is not offered twice");
  assert.equal(findRoute(r.cfg, "codex-workers/gpt-5.5")?.upstream, "codex");
  assert.equal(up(cfg, "codex").acp.home, "", "the settings handed in stand");
  assert.equal(move(r.cfg, same), null, "nothing left to move");
});

test("a workers' account nobody is signed in to goes, and Codex stays where it is signed in; its threads' folder is kept in mind", () => {
  const r = move(settings({ "codex-workers": WORKERS }, {}, { shareWorkerHistory: true }), { codex: account("me@x.dev"), "codex-workers": NOBODY });
  assert.deepEqual(r?.cfg.upstreams.map((/** @type {any} */ u) => u.id), ["openai", "codex"]);
  assert.deepEqual([up(r?.cfg, "codex").acp.home, up(r?.cfg, "codex").acp.shareWorkerHistory], ["", true], "as it was: signing in moves it");
  assert.deepEqual([r?.took, r?.to.codex.homes], [[], [WORKERS.home]]);
});

test("Codex itself signed out: the workers' sign-in is the one it goes on with", () => {
  const r = move(settings({ "codex-workers": WORKERS }), { codex: NOBODY, "codex-workers": account("me@x.dev") });
  assert.deepEqual([up(r?.cfg, "codex").acp.home, r?.took], [WORKERS.home, ["codex"]]);
});

test("a workers' account signed in as someone else is an account like any other from then on, and nothing of Codex's changes", () => {
  const cfg = settings({ "codex-workers": WORKERS }, { ui: { newChatModel: "codex-workers/gpt-5.5" } });
  const r = move(cfg, { codex: account("me@x.dev"), "codex-workers": account("team@x.dev") });
  assert.deepEqual(r?.cfg.upstreams.map((/** @type {any} */ u) => u.id), ["openai", "codex", "codex-workers"]);
  assert.deepEqual([r?.apart, r?.took, r?.went, r?.to], [["codex-workers"], [], [], {}]);
  assert.deepEqual([up(r?.cfg, "codex-workers").acp.workerFor, up(r?.cfg, "codex-workers").acp.home], [undefined, WORKERS.home]);
  assert.deepEqual([up(r?.cfg, "codex").acp.home, r?.cfg.ui.newChatModel], ["", "codex-workers/gpt-5.5"]);
});

test("a Codex account given a folder by hand keeps it, and goes on with the workers' names and threads", () => {
  const r = move(settings({ "codex-workers": WORKERS }, {}, { home: "/my/codex" }), same);
  assert.deepEqual([up(r?.cfg, "codex").acp.home, r?.took, r?.to.codex], ["/my/codex", [], { ids: ["codex-workers"], homes: [WORKERS.home] }]);
});

// (fails before: yes — the second read of 12-27: its threads were looked for in ~/.codex, and that one's settings came)
test("Codex whose variables name its folder goes to Filament's own with the threads and settings of that one", () => {
  const r = move(settings({ "codex-workers": WORKERS }, {}, { env: { CODEX_HOME: "/my/codex" } }), same);
  assert.equal(up(r?.cfg, "codex").acp.home, WORKERS.home);
  assert.deepEqual(ranBeforeOf("/data", r?.to || {}, up(r?.cfg, "codex")), { home: WORKERS.home, ids: ["codex-workers"], homes: ["/my/codex", WORKERS.home], carries: "/my/codex" });
});

// (fails before: yes — the second read of 12-27: the account went, and its chats started afresh, all of them sent again)
test("a signed-out workers' account whose folder holds chats' threads waits, till Codex has a folder of its own or it is signed in", () => {
  const who = { codex: account("me@x.dev"), "codex-workers": NOBODY }, held = ["codex-workers"];
  assert.equal(move(settings({ "codex-workers": WORKERS }), who, held), null);
  const own = move(settings({ "codex-workers": WORKERS }, {}, { home: "/data/accounts/codex" }), who, held, true);
  assert.deepEqual([up(own?.cfg, "codex").acp.home, own?.to.codex.homes, own?.went], ["/data/accounts/codex", [WORKERS.home], ["Codex · Workers"]]);
  assert.deepEqual(move(settings({ "codex-workers": WORKERS }), same, held, true)?.took, ["codex"]);
  // The one sign-in there is stays reachable.
  assert.equal(move(settings({ "codex-workers": WORKERS }, {}, { home: "/data/accounts/codex" }), { codex: NOBODY, "codex-workers": account("me@x.dev") }), null);
});

// (fails before: yes — the second read of 12-27)
test("Codex turned off, its workers' account on: the one Codex is on, as the chats of that one were", () => {
  const cfg = settings({ "codex-workers": WORKERS }, {}, { accountOff: true, turnedOff: true });
  up(cfg, "codex").enabled = false;
  const r = move(cfg, same);
  assert.deepEqual([up(r?.cfg, "codex").enabled, up(r?.cfg, "codex").acp.accountOff, up(r?.cfg, "codex").acp.turnedOff], [true, undefined, undefined]);
  up(cfg, "codex-workers").enabled = false;
  assert.equal(up(move(cfg, same)?.cfg, "codex").enabled, false, "both off: it stays so");
});

// (fails before: yes — the second read of 12-27: every route to the workers' account left the model list)
test("a name the person gave one of the workers' models stays on the list, on the one Codex", () => {
  const r = move(settings({ "codex-workers": WORKERS }, { before: [{ match: "quick", upstream: "codex-workers", upstreamModel: "gpt-5.5" }] }), same);
  const quick = r?.cfg.routes.find((/** @type {any} */ x) => x.match === "quick");
  assert.deepEqual([quick.upstream, quick.upstreamModel, quick.listed !== false], ["codex", "gpt-5.5", true]);
  // Nor does one of a prefix of the person's own become the name the one Codex's models go by.
  const w = move(settings({ "codex-workers": WORKERS }, { before: [{ match: "w/*", upstream: "codex-workers", upstreamModel: "{1}" }], ui: { newChatModel: "codex-workers/gpt-5.5" } }), same);
  assert.equal(w?.cfg.ui.newChatModel, "codex/gpt-5.5");
});

test("an added account nobody is signed in to and no chat has a thread on goes; one not known, signed in or with a thread stays", () => {
  const extra = (/** @type {string} */ name) => ({ account: name, home: `/data/accounts/codex-${name}` });
  const cfg = settings({ "codex-empty": extra("empty"), "codex-old": extra("old"), "codex-new": extra("new"), "codex-work": extra("work") });
  const r = move(cfg, { codex: account("me@x.dev"), "codex-empty": NOBODY, "codex-old": NOBODY, "codex-work": account("work@x.dev") }, ["codex-old"]);
  assert.deepEqual(r?.cfg.upstreams.map((/** @type {any} */ u) => u.id), ["openai", "codex", "codex-old", "codex-new", "codex-work"]);
  assert.deepEqual([r?.went, r?.to], [["Codex · empty"], {}]);
  assert.ok(!r?.cfg.routes.some((/** @type {any} */ x) => x.upstream === "codex-empty"));
  assert.equal(move(settings({ "codex-work": extra("work") }), { "codex-work": account("work@x.dev") }), null, "a second account in use is the person's");
  assert.equal(move(settings({}), { codex: account("me@x.dev") }), null, "one Codex already");
});

test("the fallback order names the one Codex once, its own word on paid use first", () => {
  const row = (/** @type {string} */ upstream) => ({ upstream });
  const cfg = settings({ "codex-workers": WORKERS }, { sessions: { fallbackOrder: { rows: [row("codex-workers"), row("openai"), row("codex")] } } });
  const order = move(cfg, same)?.cfg.sessions.fallbackOrder;
  assert.deepEqual(order.rows.map((/** @type {any} */ r) => r.upstream), ["codex", "openai"]);
});

test("the move runs once, the chats, projects and cards after it; the settings' next save finds nothing to do", () => {
  const dataDir = scratchDir("filament-codex-moved-");
  writeFileSync(join(dataDir, "agent-accounts.json"), JSON.stringify({ accounts: Object.fromEntries(Object.entries(same).map(([id, identity]) => [id, { identity }])) }));
  writeFileSync(join(dataDir, "codex-sessions.json"), JSON.stringify({ conversations: { c1: { upstreamId: "codex-workers" } } }));
  let cfg = settings({ "codex-workers": WORKERS });
  let saves = 0;
  const store = { get: () => cfg, set: (/** @type {any} */ c) => void (cfg = c), save: () => void saves++ };
  const first = moveCodexConfig({ dataDir, config: store });
  assert.deepEqual([first.config, first.to.codex.ids, saves], [true, ["codex-workers"], 1]);
  assert.match(first.said.join("\n"), /none of Filament's threads show in the Codex app/);
  assert.match(first.said.join("\n"), /Codex · Workers went from the list, their folders kept/);
  /** @type {any[]} */
  const writes = [];
  const chats = () => moveCodexChats({
    dataDir,
    cfg: () => cfg,
    archive: { renameUpstreams: (/** @type {any} */ o) => (writes.push(["turns", o.ids, o.to, o.named("codex-workers/gpt-5.5"), o.named("gpt-5.5")]), 1), chainLayers: () => [{ id: "c1", settings: { model: { name: "codex-workers/gpt-5.5" } } }], projectLayers: () => [{ id: "p1", settings: { model: { name: "codex-workers/auto" } } }, { id: "p2", settings: { model: { name: "codex/auto" } } }] },
    patch: (id, c) => (writes.push(["chat", id, c.patch.model.name]), {}),
    patchProject: (id, c) => (writes.push(["project", id, c.patch.model.name]), {}),
  });
  const cards = () => moveCodexCards({ dataDir, cfg: () => cfg, cards: { list: () => [{ tag: "a", name: "A", models: ["codex-workers/gpt-5.5", "gpt/x"] }, { tag: "b", name: "B", models: ["codex/gpt-5.5"] }], update: (tag, u) => void writes.push(["card", tag, u.models]) } });
  chats();
  cards();
  assert.deepEqual(writes, [["turns", ["codex-workers"], "codex", "codex/gpt-5.5", null], ["chat", "c1", "codex/gpt-5.5"], ["project", "p1", "codex/auto"], ["card", "a", ["codex/gpt-5.5", "gpt/x"]]]);
  // Again at the next start: nothing. Settings put back from before the move go the same way.
  moveCodexConfig({ dataDir, config: store });
  chats();
  cards();
  assert.deepEqual([writes.length, saves], [4, 1]);
  cfg = settings({ "codex-workers": WORKERS });
  moveCodexConfig({ dataDir, config: store });
  assert.deepEqual([saves, cfg.upstreams.length], [2, 2]);
  assert.deepEqual(codexMovedOf(dataDir).to, { codex: { ids: ["codex-workers"], homes: [WORKERS.home] } });
});

test("one that waited moves at a later start, its chats after it; an account added since stays", () => {
  const dataDir = scratchDir("filament-codex-later-");
  const say = (/** @type {any} */ workers) => writeFileSync(join(dataDir, "agent-accounts.json"), JSON.stringify({ accounts: { codex: { identity: same.codex }, "codex-workers": { identity: workers }, "codex-new": { identity: NOBODY } } }));
  writeFileSync(join(dataDir, "codex-sessions.json"), JSON.stringify({ conversations: { a: { upstreamId: "codex-workers" } } }));
  let cfg = settings({ "codex-workers": WORKERS });
  const config = { get: () => cfg, set: (/** @type {any} */ c) => void (cfg = c), save: () => {} };
  const none = { chainLayers: () => [], projectLayers: () => [] };
  /** @type {string[][]} */
  const named = [];
  const chats = () => moveCodexChats({ dataDir, archive: { ...none, renameUpstreams: (/** @type {any} */ o) => (named.push(o.ids), 0) }, cfg: () => cfg, patch: () => ({}), patchProject: () => ({}) });
  say(NOBODY);
  assert.deepEqual([moveCodexConfig({ dataDir, config }).to, chats().chats, named], [{}, true, []]);
  cfg = settings({ "codex-workers": WORKERS, "codex-new": { account: "new", home: "/data/accounts/codex-new" } });
  say(same["codex-workers"]);
  const r = moveCodexConfig({ dataDir, config });
  assert.deepEqual([Object.keys(r.to), r.chats, r.cards], [["codex"], false, false]);
  assert.deepEqual(cfg.upstreams.map((/** @type {any} */ u) => u.id), ["openai", "codex", "codex-new"]);
  assert.deepEqual([chats().chats, named], [true, [["codex-workers"]]]);
});

test("an install with one Codex account keeps its settings, unsaved", () => {
  const dataDir = scratchDir("filament-codex-one-");
  const cfg = settings({});
  const r = moveCodexConfig({ dataDir, config: { get: () => cfg, set: () => assert.fail("set"), save: () => assert.fail("saved") } });
  assert.deepEqual([r.config, r.to, r.said], [true, {}, []]);
});

test("a save that fails leaves the next start the threads' folders; a record that does not read stops the move", () => {
  const dataDir = scratchDir("filament-codex-halfway-");
  writeFileSync(join(dataDir, "agent-accounts.json"), JSON.stringify({ accounts: { codex: { identity: same.codex }, "codex-workers": { identity: same["codex-workers"] } } }));
  let cfg = settings({ "codex-workers": WORKERS }), fail = true;
  const store = { get: () => cfg, set: (/** @type {any} */ c) => void (cfg = c), save: () => { if (fail) throw new Error("disk full"); } };
  assert.throws(() => moveCodexConfig({ dataDir, config: store }), /disk full/);
  assert.deepEqual([codexMovedOf(dataDir).config, codexMovedOf(dataDir).to.codex.homes], [false, [WORKERS.home]]);
  fail = false;
  const next = moveCodexConfig({ dataDir, config: store });
  assert.deepEqual([next.config, next.to.codex.ids], [true, ["codex-workers"]]);
  writeFileSync(join(dataDir, CODEX_MOVED_FILE), "{ not json");
  assert.throws(() => moveCodexConfig({ dataDir, config: store }), /does not read as JSON/);
});

test("the bridge looks for a thread in the person's folder and in those of the accounts that went, and carries their settings where the folder is Filament's own", () => {
  const dataDir = scratchDir("filament-codex-ran-");
  const theirs = join(dataDir, "theirs"), own = join(dataDir, "accounts", "codex-workers");
  mkdirSync(theirs);
  const had = process.env.CODEX_HOME;
  process.env.CODEX_HOME = theirs;
  try {
    const to = { codex: { ids: ["codex-workers"], homes: [own] } };
    const u = (/** @type {any} */ acp, id = "codex") => ({ id, type: "codex", acp });
    assert.deepEqual(ranBeforeOf(dataDir, to, u({ home: own })), { home: own, ids: ["codex-workers"], homes: [theirs, own], carries: theirs });
    assert.deepEqual(ranBeforeOf(dataDir, {}, u({ home: join(dataDir, "accounts", "codex") })), { home: join(dataDir, "accounts", "codex"), ids: [], homes: [theirs], carries: theirs });
    // In the app's own folder still, in one the person set, and an account added beside it: nothing of theirs goes along.
    assert.deepEqual(ranBeforeOf(dataDir, to, u({})), { home: "", ids: ["codex-workers"], homes: [own], carries: null });
    assert.deepEqual(ranBeforeOf(dataDir, {}, u({ home: "/my/codex" })), { home: "/my/codex", ids: [], homes: [], carries: null });
    const work = join(dataDir, "accounts", "codex-work");
    assert.deepEqual(ranBeforeOf(dataDir, {}, u({ home: work, account: "Work" }, "codex-work")), { home: work, ids: [], homes: [], carries: null });
    assert.ok(!existsSync(own), "told, never made");
  } finally {
    if (had === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = had;
  }
});

// (fails before: yes — the second read of 12-27: a sub-agent's efforts by model, its main model and a chat's open plan
// kept the old names, so its next model ran at no effort of its own and the plan was no longer the agent's)
test("a chat's records name the one Codex wherever they name a model or its connection; words, inputs and other names stand", () => {
  const archive = new Archive({ file: join(scratchDir("filament-codex-archive-"), "archive.db") });
  try {
    const id = "hs-1", old = "codex-workers/gpt-5.5", one = "codex/gpt-5.5";
    archive.db.prepare("INSERT INTO chains (id, project_id, title, started_at, last_at) VALUES (?, ?, 'Claws', 1, 1)").run(id, archive.ensureProject("C:\\proj\\crab").id);
    const plan = { agent: "codex-workers", session: "t1", turn: 4 };
    archive.mergeMeta(id, { checklistOpen: plan });
    const sa = { id: "sa_1", prompt: `Compare ${old}`, args: { agent: "codex-workers/x", note: old }, models: { main: old, list: [old, "claude/x"], efforts: { [old]: "high", "claude/x": "low" } } };
    archive.db.prepare("INSERT INTO chain_bulk (chain_id, key, value) VALUES (?, 'subagentThreads', ?)").run(id, JSON.stringify([sa]));
    archive.renameUpstreams({ ids: ["codex-workers"], to: "codex", named: (n) => (n.startsWith("codex-workers/") ? n.replace("codex-workers/", "codex/") : null) });
    assert.deepEqual(archive.metaOf(id, ["checklistOpen"])?.checklistOpen, { ...plan, agent: "codex" });
    const [now] = JSON.parse(/** @type {any} */ (archive.db.prepare("SELECT value FROM chain_bulk WHERE chain_id = ?").get(id)).value);
    assert.deepEqual(now, { ...sa, models: { main: one, list: [one, "claude/x"], efforts: { [one]: "high", "claude/x": "low" } } });
  } finally {
    archive.close();
  }
});

/**
 * A sub-agent's kept thread as the version before left one its private setup sent to the workers' account: launched on
 * Codex's own model, pinned to theirs. @param {string} dataDir @param {string} id
 */
function asBefore(dataDir, id) {
  const db = new DatabaseSync(join(dataDir, "mem", "archive.db"));
  try {
    const row = /** @type {any} */ (db.prepare("SELECT chain_id, value FROM chain_bulk WHERE key = 'subagentThreads'").get());
    const threads = JSON.parse(row.value);
    const sa = threads.find((/** @type {any} */ t) => t.id === id);
    Object.assign(sa, { model: "codex/gpt-6-astra", workerPin: { upstream: "codex-workers", model: "gpt-6-astra", profile: "a folder of theirs", inherited: false, privateModel: "codex-workers/gpt-6-astra" } });
    delete sa.wire;
    db.prepare("UPDATE chain_bulk SET value = ? WHERE chain_id = ? AND key = 'subagentThreads'").run(JSON.stringify(threads), row.chain_id);
  } finally {
    db.close();
  }
}

// (fails before: yes — the owner's of 12-27: "so their running threads don't break after updating to newer version")
test("an update: each chat goes on in the thread it had, on the one Codex, whichever account and folder it was in; the app's own copy stays", async () => {
  const dataDir = scratchDir("filament-codex-update-"), root = scratchDir("filament-codex-update-work-");
  const theirs = join(root, "app-home"), workers = join(dataDir, "accounts", "codex-workers"), projDir = join(root, "project");
  const calls = join(root, "calls.jsonl");
  for (const d of [theirs, workers, projDir]) mkdirSync(d, { recursive: true });
  writeFileSync(join(theirs, "AGENTS.md"), "Be brief.");
  const had = process.env.CODEX_HOME;
  process.env.CODEX_HOME = theirs;
  /** Filament with the two accounts, `workerFor` where the older version had set it. @param {boolean} linked */
  const start = (linked) => startApp({
    dataDir, memory: true, keep: true,
    configure: (cfg) => {
      const acp = { command: NODE, args: [join(FIXTURES, "fake-codex-app-server.mjs")], env: { FAKE_CODEX_HISTORY: "home", FAKE_CODEX_CALLS: calls }, cwdDefault: projDir };
      cfg.upstreams = [
        { id: "codex", name: "Codex", type: "codex", enabled: true, acp },
        { id: "codex-workers", name: "Codex · Workers", type: "codex", enabled: true, acp: { ...acp, account: "Workers", home: workers, ...(linked ? { workerFor: "codex" } : {}) } },
      ];
      cfg.routes = ["codex", "codex-workers"].map((id) => ({ match: `${id}/*`, upstream: id, upstreamModel: "{1}", enabled: true }));
      cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      cfg.memory.engine = { ...cfg.memory.engine, autoInstall: false };
    },
  });
  /** What Codex was asked, by a method: its params. @param {string} method */
  const sent = (method) => readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((m) => m.method === method).map((m) => m.params);
  /** The rollouts of a CODEX_HOME, by their threads. @param {string} home */
  const rollouts = (home) => (existsSync(join(home, "sessions")) ? readdirSync(join(home, "sessions"), { recursive: true }).map(String).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(-42, -6)) : []);
  let shim = await start(false);
  /** @param {string} id @param {string} content @param {any} [more] */
  const turn = async (id, content, more = {}) => {
    const r = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, ...more } });
    assert.equal(r.status, 200, await r.clone().text());
    await r.text();
  };
  /** @type {string[]} */
  const chats = [];
  /** A sub-agent of the first chat's, once its exchange `n` ended. @param {string} id @param {number} n */
  const over = async (id, n) => {
    const sa = await until(async () => (await (await shim.api(`/api/sessions/${chats[0]}/subagents`)).json()).subagents.find((/** @type {any} */ r) => r.id === id && r.exchanges.length === n && r.status !== "running"), "a sub-agent's report");
    assert.equal(sa.status, "done", sa.exchanges.at(-1).error);
    return sa;
  };
  try {
    for (const model of ["codex/gpt-6-astra", "codex-workers/gpt-6-astra"]) {
      const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model, preset: "plain" } });
      chats.push(String((await made.json()).id));
      await turn(chats.at(-1) || "", "one");
    }
    const [main] = rollouts(theirs), [worker] = rollouts(workers);
    assert.ok(main && worker && main !== worker, "each in its own folder");
    // Two sub-agents: one launched on the workers' account by its name, one the private setup sent there.
    const agents = `/api/sessions/${chats[0]}/subagents`;
    const launched = async (/** @type {string} */ prompt) => {
      const r = await shim.api(agents, { method: "POST", body: { worker: "reviewer", prompt, model: "codex-workers/gpt-6-astra", deliver: false } });
      assert.equal(r.status, 200, await r.clone().text());
      const { id } = (await r.json()).subagent;
      await over(id, 1);
      return id;
    };
    const named = await launched("Read the build file"), sentThere = await launched("Read the test file");
    const theirThreads = sent("turn/start").slice(-2).map((p) => p.threadId);
    // A chat that ran on both, the workers' account last: a thread on each, the newer holding what the older never read.
    const both = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "codex/gpt-6-astra", preset: "plain" } })).json()).id);
    await turn(both, "one");
    await turn(both, "one more", { carry: "plain", settingsPatch: { model: { name: "codex-workers/gpt-6-astra" } } });
    const [older, newer] = sent("turn/start").slice(-2).map((p) => p.threadId);
    assert.ok(rollouts(theirs).includes(older) && rollouts(workers).includes(newer));
    const before = sent("thread/start").length, injected = sent("thread/inject_items").length;
    await until(() => JSON.parse(readFileSync(join(dataDir, "agent-accounts.json"), "utf8")).accounts["codex-workers"]?.identity, "who the accounts run as");
    await shim.stop();
    const appsOwn = readFileSync(join(theirs, "sessions/2026/12/20", `rollout-2026-12-20T10-00-00-${main}.jsonl`), "utf8");

    // The update: its first start finds the accounts as the version before left them.
    rmSync(join(dataDir, CODEX_MOVED_FILE));
    asBefore(dataDir, sentThere);
    shim = await start(true);
    const accounts = (await (await shim.api("/api/agent-accounts")).json()).agents.filter((/** @type {any} */ a) => a.agent === "codex");
    assert.deepEqual(accounts.map((/** @type {any} */ a) => [a.upstream, a.home, a.workerHistory]), [["codex", workers, "separate"]]);
    // (fails before: yes — the second read of 12-27: the chat went on in the older thread, everything since sent to it)
    await turn(both, "two");
    assert.deepEqual([sent("thread/resume").at(-1).threadId, sent("turn/start").at(-1).input.map((/** @type {any} */ i) => i.text), sent("thread/inject_items").length], [newer, ["two"], injected]);
    // (fails before: yes — the same read: a thread that could not be copied was lost, the whole chat sent to a new one)
    const wall = join(workers, "sessions/2026/12/20", `rollout-2026-12-20T10-00-00-${main}.jsonl`);
    mkdirSync(wall);
    const held = await shim.api(`/api/sessions/${chats[0]}/turns`, { method: "POST", body: { content: "two" } });
    assert.match(await held.text(), /could not be copied into Filament's own Codex folder.*Nothing was sent, and the thread is kept/);
    assert.equal(sent("thread/start").length, before);
    rmdirSync(wall);
    for (const id of chats) await turn(id, "two");
    assert.deepEqual(sent("thread/resume").slice(-2).map((p) => p.threadId), [main, worker], "each goes on in its own thread");
    assert.deepEqual(sent("turn/start").slice(-2).map((p) => p.input.map((/** @type {any} */ i) => i.text)), [["two"], ["two"]], "sent the new words alone: no switch, nothing handed over");
    assert.equal(sent("thread/inject_items").length, injected, "and nothing beside them");
    for (const id of [named, sentThere]) {
      const r = await shim.api(`${agents}/${id}/follow-up`, { method: "POST", body: { prompt: "And again" } });
      assert.equal(r.status, 200, await r.clone().text());
      assert.equal((await over(id, 2)).model, "codex/gpt-6-astra");
    }
    assert.deepEqual(sent("thread/resume").slice(-2).map((p) => p.threadId), theirThreads, "so do their sub-agents");
    assert.equal(sent("thread/start").length, before, "none starts afresh");
    assert.deepEqual(rollouts(workers).toSorted(), [main, worker, newer, ...theirThreads].toSorted());
    assert.equal(readFileSync(join(theirs, "sessions/2026/12/20", `rollout-2026-12-20T10-00-00-${main}.jsonl`), "utf8"), appsOwn, "the app's copy is as it was");
    assert.equal(readFileSync(join(workers, "AGENTS.md"), "utf8"), "Be brief.");
    const model = async (/** @type {string} */ id) => (await (await shim.api(`/api/sessions/${id}/settings`)).json()).effective.model.name;
    assert.deepEqual([await model(chats[0]), await model(chats[1])], ["codex/gpt-6-astra", "codex/gpt-6-astra"]);
    // (fails before: yes — the same read: an account named as the one that went took its folder, Codex's now, and its
    // removal deleted it)
    const again = await (await shim.api("/api/agent-accounts", { method: "POST", body: { from: "codex", name: "Workers" } })).json();
    assert.deepEqual([again.agent.upstream, again.agent.home], ["codex-workers-2", join(dataDir, "accounts", "codex-workers-2")]);
    assert.equal((await (await shim.api("/api/agent-accounts/codex-workers-2", { method: "DELETE" })).json()).folder, again.agent.home);
    assert.ok(rollouts(workers).includes(worker));
    // A thread of the Codex app is offered still, and goes on here in a copy.
    const appThread = "0a0a0a0a-1111-4222-8333-444444444444";
    writeFileSync(join(theirs, "sessions/2026/12/20", `rollout-2026-12-20T11-00-00-${appThread}.jsonl`), `${JSON.stringify({ timestamp: "2026-12-20T11:00:00Z", type: "session_meta", payload: { id: appThread, cwd: projDir } })}\n${JSON.stringify({ timestamp: "2026-12-20T11:00:01Z", type: "event_msg", payload: { type: "user_message", message: "From the app" } })}\n`);
    await shim.stop();
    // The next start changes nothing more, and the threads go on once more.
    shim = await start(false);
    await turn(chats[1], "three");
    assert.equal(sent("thread/resume").at(-1).threadId, worker);
  } finally {
    await shim.stop();
    if (had === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = had;
  }
});
