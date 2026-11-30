// @ts-check
// u3-updater: Filament's vetted updates of its agents' programs (app/agent-updates.js). A newer release — npm's latest
// below the catalogue's hold, never a pre-release or a deprecated one; Google's feed's for Antigravity —, known for two
// days, installed aside with no terminal and no install scripts (npm's stand-in on the PATH, a download from a fetch of
// the test's own), checked (a stand-in for the offline check, which test/agent-check.test.js holds to its steps), and
// moved to only once no turn runs on the agent and nobody has used it for an hour; a move that can't be made undone; a
// version that failed kept so — tried again where it may pass at another try —; the switch and FILAMENT_AGENT_UPDATES=0
// keeping the looks off while the card's Update still runs; an install from the card and an update never at once; an
// account on a program the person named left alone; what waits surviving a restart — checked again under another
// Filament —, its folder every sweep; Filament's stop; and the bridges saying when an agent was last used.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultConfig } from "../src/config.js";
import { KNOWN_AGENTS } from "../src/core/catalogues.js";
import { createInstalls } from "../src/adapters/agents/installs.js";
import { NPM_REGISTRY, newestRelease } from "../src/adapters/agents/npm-versions.js";
import { platformTarget } from "../src/adapters/agents/registry.js";
import { AcpBridge } from "../src/adapters/agents/acp/bridge.js";
import { CodexBridge } from "../src/adapters/agents/codex/bridge.js";
import { QUIET_MS, SETTLE_MS, TRIES, createAgentUpdates } from "../src/app/agent-updates.js";
import { createCodingAgents } from "../src/app/coding-agents.js";
import { npmOnPath } from "./helpers/npm-on-path.js";

const win = process.platform === "win32";
const CLAUDE_PKG = "@agentclientprotocol/claude-agent-acp";
const LATEST_URL = `${NPM_REGISTRY}/@agentclientprotocol%2Fclaude-agent-acp/latest`;
const DOC_URL = `${NPM_REGISTRY}/@agentclientprotocol%2Fclaude-agent-acp`;
const SHORT_DOC = "application/vnd.npm.install-v1+json";
/** Claude's adapter's releases as npm lists them: its latest past the catalogue's hold (0.101.0), previews among them. */
const VERSIONS = ["0.93.0", "0.99.0", "0.100.0", "0.100.1-preview.1", "0.101.0", "0.113.0", "0.113.1-preview.3"];
const AGY_ARGS = KNOWN_AGENTS.find((a) => a.id === "antigravity-acp")?.args || [];

/** @type {string} */
let root;
/** @type {() => void} */
let putBack = () => {};
before(() => {
  root = mkdtempSync(join(tmpdir(), "filament-agent-updates-"));
  putBack = npmOnPath(root);
});
after(() => {
  putBack();
  rmSync(root, { recursive: true, force: true });
});

/**
 * An updater over a folder of its own, with Settings › Coding agents' entry for one agent (its account running
 * `command`), npm's registry and Google's bucket stood in for by a fetch that keeps what it was asked (`gate`: npm's
 * answer waits for it), and a check that passes or fails as `verdict` says. `make` starts another Filament on the same
 * folder.
 * @param {{ id?: string, runs?: string, installed?: string | null, command?: string, latest?: string, feed?: any[],
 *   files?: Record<string, Buffer>, verdict?: (v: string) => any, auto?: boolean, env?: Record<string, string>,
 *   gate?: Promise<void> }} [o]
 */
function setup({ id = "claude-code", runs = "0.93.0", installed = null, command = "claude-agent-acp", latest = "0.113.0", feed = [], files = {}, verdict = () => ({ ok: true }), auto = true, env = {}, gate = Promise.resolve() } = {}) {
  const dir = mkdtempSync(join(root, "agents-"));
  /** @type {ReturnType<typeof createAgentUpdates>} */
  let updates;
  const cfg = { codingAgents: { autoUpdate: auto }, upstreams: [{ id, type: id === "codex" ? "codex" : "acp", acp: { command } }] };
  const state = { runs, installed, running: false, lastUsed: 0, installing: false, verdict, failMove: false };
  /** @type {{ id: string, version: string, command: string }[]} */
  const moves = [];
  /** @type {{ version: string, command: string, args: string[] }[]} */
  const checks = [];
  /** @type {{ url: string, accept: string | null }[]} */
  const asked = [];
  let clock = 1_800_000_000_000;
  /** @param {any} url @param {any} [init] */
  const get = async (url, init = {}) => {
    const u = String(url);
    asked.push({ url: u, accept: init.headers?.accept ?? null });
    if (u === LATEST_URL) {
      await gate;
      return new Response(JSON.stringify({ name: CLAUDE_PKG, version: latest }));
    }
    if (u === DOC_URL) return new Response(JSON.stringify({ name: CLAUDE_PKG, "dist-tags": { latest }, versions: Object.fromEntries(VERSIONS.map((v) => [v, {}])) }));
    const body = files[u];
    return body ? new Response(new Uint8Array(body)) : new Response("not found", { status: 404 });
  };
  const installs = createInstalls({ dir: join(dir, "installed"), fetch: /** @type {any} */ (get), kept: (x) => updates.kept(x) });
  const agents = {
    entry: (/** @type {string} */ x) =>
      x === id ? /** @type {any} */ ({ id, upstreams: [id], state: "connected", gone: false, runs: id === "antigravity-acp" ? null : state.runs, installed: state.installed ? { version: state.installed, at: 1 } : null, changed: null }) : null,
    installing: () => state.installing,
    moveTo: async (/** @type {string} */ x, /** @type {any} */ r) => {
      if (state.failMove) throw new Error("the change would leave an invalid configuration");
      moves.push({ id: x, version: r.version, command: r.command });
      cfg.upstreams[0].acp.command = r.command;
      if (id === "antigravity-acp") state.installed = r.version;
      else state.runs = r.version;
    },
  };
  const make = (filament = "0.9.86") =>
    (updates = createAgentUpdates({
      dir,
      config: /** @type {any} */ ({ get: () => cfg }),
      destinationFor: () => ({ agent: { running: () => state.running, lastUsedOf: () => state.lastUsed } }),
      installs,
      registry: { view: () => ({ agents: feed }), refresh: async () => {} },
      agents,
      check: /** @type {any} */ (async (/** @type {any} */ o) => {
        checks.push({ version: o.version, command: o.command, args: o.args });
        return { version: o.version, ms: 1, ...state.verdict(o.version) };
      }),
      fetch: /** @type {any} */ (get),
      filament,
      publish: () => {},
      log: () => {},
      env,
      now: () => clock,
    }));
  make();
  const t = {
    dir,
    installs,
    cfg,
    state,
    moves,
    checks,
    asked,
    make,
    get updates() {
      return updates;
    },
    now: () => clock,
    /** @param {number} ms */
    advance: (ms) => void (clock += ms),
    /** A look that first sees a release, and the one two days on that may install it. */
    async lookSettled() {
      await updates.lookAll();
      clock += SETTLE_MS;
      await updates.lookAll();
    },
  };
  return t;
}
/** Where npm's stand-in puts Claude's adapter's command in a version's folder. @param {string} dir @param {string} version */
const claudeAt = (dir, version) => join(dir, "installed", "claude-code", version, win ? "claude-agent-acp.cmd" : join("bin", "claude-agent-acp"));

describe("a newer release, installed aside, checked, moved to at a quiet hour", () => {
  test("Claude's adapter: the newest release below the hold, never a preview, known two days, moves once no turn runs and nobody used it for an hour", async () => {
    // (fails before: yes — no updater: an agent's program changed only at the person's Update, unchecked, for the whole computer)
    const t = setup();
    await t.updates.lookAll();
    assert.deepEqual(t.asked, [{ url: LATEST_URL, accept: null }, { url: DOC_URL, accept: SHORT_DOC }], "npm's short document read only as its latest is past the hold");
    assert.deepEqual(t.checks, [], "first seen now: not installed yet");
    t.advance(SETTLE_MS - 60_000);
    await t.updates.lookAll();
    assert.deepEqual(t.checks, [], "not two days yet");
    t.advance(60_000);
    t.state.lastUsed = t.now() - 10 * 60_000;
    await t.updates.lookAll();
    assert.deepEqual(t.checks, [{ version: "0.100.0", command: claudeAt(t.dir, "0.100.0"), args: [] }]);
    assert.deepEqual(t.updates.of("claude-code")?.waiting, { version: "0.100.0", asked: false });
    assert.equal(t.installs.receipt("claude-code"), null, "installed aside: nothing runs it yet");
    assert.deepEqual(t.moves, [], "used ten minutes ago: its chats' prompt caches still stand");
    t.advance(49 * 60_000);
    await t.updates.moveWaiting();
    assert.deepEqual(t.moves, [], "fifty-nine minutes");
    t.advance(2 * 60_000);
    t.state.running = true;
    await t.updates.moveWaiting();
    assert.deepEqual(t.moves, [], "never under a running turn");
    t.state.running = false;
    await t.updates.moveWaiting();
    assert.deepEqual(t.moves, [{ id: "claude-code", version: "0.100.0", command: claudeAt(t.dir, "0.100.0") }]);
    assert.equal(t.installs.receipt("claude-code")?.version, "0.100.0");
    const v = t.updates.of("claude-code");
    assert.deepEqual([v?.waiting, v?.moved, v?.previous], [null, { version: "0.100.0", from: "0.93.0", at: t.now() }, "0.93.0"]);
    // What its account ran is kept to put back: the program installed for the whole computer, by its name.
    const kept = JSON.parse(readFileSync(join(t.dir, "updates.json"), "utf8")).agents["claude-code"].previous;
    assert.deepEqual(kept, { version: "0.93.0", receipt: null, upstreams: { "claude-code": { command: "claude-agent-acp", args: null } } });
    await t.updates.lookAll();
    assert.equal(t.checks.length, 1, "nothing newer below the hold: nothing more installed");
  });

  test("a version that fails its check is said and left; tried again only by another Filament or the card's Update", async () => {
    // (fails before: yes — as above)
    const t = setup({ latest: "0.100.0", verdict: () => ({ ok: false, step: "mcp", why: "its model never heard the tool's answer", slow: false }) });
    await t.lookSettled();
    assert.ok(t.asked.every((a) => a.url === LATEST_URL), "a latest below the hold is the one: no short document read");
    assert.deepEqual(t.updates.of("claude-code")?.failed, { version: "0.100.0", step: "mcp", why: "its model never heard the tool's answer", at: t.now(), again: false });
    assert.equal(t.updates.of("claude-code")?.waiting, null);
    assert.equal(existsSync(join(t.dir, "installed", "claude-code", "0.100.0")), false, "its folder goes");
    await t.updates.lookAll();
    assert.equal(t.checks.length, 1, "not again under the same Filament");
    t.make("0.9.87");
    await t.updates.lookAll();
    assert.equal(t.checks.length, 2, "another Filament checks it again");
    // The card's Update checks it again whatever came before, and moves at once where no turn runs.
    t.state.verdict = () => ({ ok: true });
    await t.updates.update("claude-code");
    assert.equal(t.checks.length, 3);
    assert.deepEqual(t.moves.map((m) => m.version), ["0.100.0"]);
    assert.equal(t.updates.of("claude-code")?.failed, null);
  });

  test("an install that fails, and a check that runs out of time, are tried again at later looks, three times under one Filament", async () => {
    // (fails before: yes — as above)
    const t = setup({ latest: "0.100.0" });
    const npmLog = join(t.dir, "npm.jsonl");
    process.env.FAKE_NPM_LOG = npmLog;
    process.env.FAKE_NPM_FAIL = "1";
    try {
      await t.lookSettled();
      const failed = t.updates.of("claude-code")?.failed;
      assert.deepEqual([failed?.step, failed?.again], ["install", true]);
      assert.match(String(failed?.why), /couldn't install it: npm ERR! 404 Not Found/);
      for (let i = 0; i < TRIES; i++) await t.updates.lookAll();
    } finally {
      delete process.env.FAKE_NPM_FAIL;
      delete process.env.FAKE_NPM_LOG;
    }
    const runs = readFileSync(npmLog, "utf8").trim().split("\n").map((l) => JSON.parse(l).argv);
    assert.equal(runs.length, TRIES, "tried again at the next looks, then no more under this Filament");
    assert.ok(runs.every((argv) => argv.includes("--ignore-scripts")), "none of the packages' own install scripts runs");
    assert.equal(t.updates.of("claude-code")?.failed?.again, false);
    assert.deepEqual(t.checks, []);
    const slow = setup({ latest: "0.100.0", verdict: () => ({ ok: false, step: "session", why: "its session took longer than 120 s", slow: true }) });
    await slow.lookSettled();
    assert.equal(slow.updates.of("claude-code")?.failed?.again, true);
    await slow.updates.lookAll();
    await slow.updates.lookAll();
    await slow.updates.lookAll();
    assert.equal(slow.checks.length, TRIES);
  });

  test("a move the configuration refuses leaves the receipt and the accounts as they were, and is tried again", async () => {
    // (fails before: yes — as above)
    const t = setup({ latest: "0.100.0" });
    t.state.failMove = true;
    await t.lookSettled();
    assert.equal(t.installs.receipt("claude-code"), null, "no receipt names a version its accounts don't run");
    assert.deepEqual([t.updates.of("claude-code")?.failed?.step, t.updates.of("claude-code")?.failed?.again, t.updates.of("claude-code")?.waiting], ["move", true, null]);
    t.state.failMove = false;
    await t.updates.lookAll();
    assert.deepEqual(t.moves.map((m) => m.version), ["0.100.0"]);
    assert.equal(t.installs.receipt("claude-code")?.version, "0.100.0");
  });

  test("Filament's stop ends an install under way, and keeps a look that was still asking npm from starting one", async () => {
    // (fails before: yes — as above)
    const s = setup({ latest: "0.100.0" });
    process.env.FAKE_NPM_WAIT = "1";
    try {
      await s.updates.lookAll();
      s.advance(SETTLE_MS);
      const look = s.updates.lookAll();
      await new Promise((r) => setTimeout(r, 600));
      assert.equal(s.updates.of("claude-code")?.checking, "0.100.0");
      s.updates.stop();
      await look;
    } finally {
      delete process.env.FAKE_NPM_WAIT;
    }
    const v = s.updates.of("claude-code");
    assert.deepEqual([v?.checking, v?.failed, v?.waiting, s.checks.length], [null, null, null, 0]);
    /** @type {() => void} */
    let answer = () => {};
    const t = setup({ latest: "0.100.0", gate: new Promise((r) => (answer = () => r())) });
    const asked = t.updates.update("claude-code");
    await new Promise((r) => setTimeout(r, 50));
    t.updates.stop();
    answer();
    await asked;
    assert.deepEqual([t.updates.of("claude-code")?.checking, t.checks.length, existsSync(join(t.dir, "installed", "claude-code", "0.100.0"))], [null, 0, false]);
  });
});

describe("what keeps the looks off, and what Filament leaves alone", () => {
  test("the switch off, or FILAMENT_AGENT_UPDATES=0: nothing looked for and what waited forgotten; the card's Update runs and moves as soon as no turn runs", async () => {
    // (fails before: yes — as above)
    const off = setup({ auto: false });
    await off.updates.lookAll();
    const envOff = setup({ env: { FILAMENT_AGENT_UPDATES: "0" } });
    await envOff.updates.lookAll();
    assert.deepEqual([off.asked, envOff.asked], [[], []]);
    off.state.running = true;
    await off.updates.update("claude-code");
    assert.deepEqual(off.updates.of("claude-code")?.waiting, { version: "0.100.0", asked: true }, "asked: taken however new");
    assert.equal(off.moves.length, 0, "a turn runs");
    off.state.running = false;
    off.state.lastUsed = off.now();
    await off.updates.moveWaiting();
    assert.deepEqual(off.moves.map((m) => m.version), ["0.100.0"], "asked for: no quiet hour, whatever the switch");
    // A version that waits by the looks' own find is forgotten once the switch goes off, its folder with it.
    const t = setup({ latest: "0.100.0" });
    t.state.lastUsed = t.now() + SETTLE_MS;
    await t.lookSettled();
    assert.equal(t.updates.of("claude-code")?.waiting?.version, "0.100.0");
    t.cfg.codingAgents.autoUpdate = false;
    await t.updates.moveWaiting();
    assert.deepEqual([t.updates.of("claude-code")?.waiting, existsSync(join(t.dir, "installed", "claude-code", "0.100.0")), t.moves.length], [null, false, 0]);
  });

  test("an install from the agent's card and an update never run at once", async () => {
    // (fails before: yes — as above)
    const t = setup({ latest: "0.100.0" });
    t.state.installing = true;
    t.state.lastUsed = t.now() + SETTLE_MS;
    await t.lookSettled();
    assert.deepEqual([t.checks.length, t.updates.of("claude-code")?.checking], [0, null], "no update beside the card's install");
    t.state.installing = false;
    await t.updates.lookAll();
    assert.equal(t.updates.of("claude-code")?.waiting?.version, "0.100.0");
    t.state.installing = true;
    t.state.lastUsed = 0;
    await t.updates.moveWaiting();
    assert.equal(t.moves.length, 0, "nor a move");
    // And the card refuses its install while Filament checks a newer version.
    const dir = mkdtempSync(join(root, "card-"));
    const agents = cardAgents(createInstalls({ dir }), () => true);
    await assert.rejects(agents.install("claude-code"), /Filament is checking a newer version of Claude Code: install it once that ends/);
  });

  test("an account running a program the person named themselves is left as it is", async () => {
    // (fails before: yes — as above)
    const t = setup({ command: win ? "D:\\tools\\claude-agent-acp.cmd" : "/opt/tools/claude-agent-acp" });
    await t.lookSettled();
    await t.updates.update("claude-code");
    assert.deepEqual([t.asked, t.checks, t.moves], [[], [], []]);
  });

  test("a version waiting survives a restart — not past an hour from the start —, and its folder every sweep; under another Filament it is checked again", async () => {
    // (fails before: yes — as above)
    const t = setup();
    t.state.lastUsed = t.now() + SETTLE_MS;
    await t.lookSettled();
    t.state.lastUsed = 0;
    t.make();
    assert.deepEqual(t.updates.of("claude-code")?.waiting, { version: "0.100.0", asked: false });
    await t.installs.sweep();
    assert.ok(existsSync(claudeAt(t.dir, "0.100.0")));
    await t.updates.moveWaiting();
    assert.equal(t.moves.length, 0, "a chat used before the start may hold its cache still");
    t.make("0.9.87");
    assert.equal(t.updates.of("claude-code")?.waiting, null, "passed under another Filament: checked again by this one");
    await t.installs.sweep();
    assert.equal(existsSync(join(t.dir, "installed", "claude-code", "0.100.0")), false);
  });
});

describe("Antigravity, from Google's feed", () => {
  test("its newer release is downloaded aside, checked and moved to; the version it ran is kept to put back", async () => {
    // (fails before: yes — as above)
    const target = platformTarget(process.platform, process.arch);
    assert.ok(target);
    const cmd = win ? "agy.exe" : "antigravity";
    const bytes = Buffer.from("agy 1.5.18");
    const archive = `https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.18/${target}/${cmd}`;
    const program = { archive, cmd, args: [...AGY_ARGS], env: { AGY_CLI_DISABLE_AUTO_UPDATE: "1" }, sha256: null, sha512: createHash("sha512").update(bytes).digest("hex"), from: "Google's release feed" };
    const feed = [{ id: "antigravity-acp", name: "Google Antigravity", version: "1.5.18", description: "", authors: [], npx: null, uvx: null, binary: { [target]: program } }];
    const t = setup({ id: "antigravity-acp", runs: "", installed: "1.5.15", feed, files: { [archive]: bytes } });
    // What Filament installed of it before: 1.5.15, its account running it.
    const was = join(t.dir, "installed", "antigravity-acp", "1.5.15", "program", cmd);
    mkdirSync(join(was, ".."), { recursive: true });
    writeFileSync(was, "agy 1.5.15");
    writeFileSync(join(t.dir, "installed", "antigravity-acp", "install.json"), JSON.stringify({ id: "antigravity-acp", version: "1.5.15", way: "binary", package: "x", command: was, args: [...AGY_ARGS], env: {}, at: 1 }));
    t.cfg.upstreams[0].acp.command = was;
    await t.lookSettled();
    assert.equal(t.updates.of("antigravity-acp")?.failed, null);
    const now = join(t.dir, "installed", "antigravity-acp", "1.5.18", "program", cmd);
    assert.deepEqual(t.checks, [{ version: "1.5.18", command: now, args: [...AGY_ARGS] }]);
    assert.deepEqual(t.moves, [{ id: "antigravity-acp", version: "1.5.18", command: now }], "nobody used it since the start, two days ago");
    assert.equal(t.updates.of("antigravity-acp")?.previous, "1.5.15");
    // The version moved from stays, to put back; another goes.
    mkdirSync(join(t.dir, "installed", "antigravity-acp", "1.5.10"));
    await t.installs.dropOthers("antigravity-acp");
    assert.deepEqual(readdirSync(join(t.dir, "installed", "antigravity-acp")).sort(), ["1.5.15", "1.5.18", "install.json"]);
  });
});

describe("npm's newest release", () => {
  test("never a deprecated one: a deprecated latest gives way to the newest release under it", async () => {
    // (fails before: yes — no reader of npm's releases)
    /** @param {string} latest @param {Record<string, any>} versions */
    const npm = (latest, versions) => /** @type {any} */ (async (/** @type {any} */ url) =>
      String(url).endsWith("/latest") ? new Response(JSON.stringify({ version: latest, ...(versions[latest]?.deprecated ? { deprecated: versions[latest].deprecated } : {}) })) : new Response(JSON.stringify({ versions })));
    const versions = { "1.0.0": {}, "1.1.0": {}, "1.2.0": { deprecated: "broke sessions" }, "1.3.0-beta.1": {} };
    assert.equal(await newestRelease(npm("1.2.0", versions), "pkg"), "1.1.0");
    assert.equal(await newestRelease(npm("1.1.0", versions), "pkg"), "1.1.0");
    assert.equal(await newestRelease(npm("1.2.0", versions), "pkg", "1.1.0"), "1.0.0");
  });
});

describe("Settings › Coding agents beside Filament's own copy", () => {
  test("a new account of an agent Filament keeps a copy of runs that copy", async () => {
    // (fails before: yes — a new account ran the program installed for the whole computer, whatever its others ran)
    const dir = mkdtempSync(join(root, "card-"));
    const installs = createInstalls({ dir });
    const command = join(dir, "claude-code", "0.100.0", win ? "claude-agent-acp.cmd" : join("bin", "claude-agent-acp"));
    mkdirSync(join(command, ".."), { recursive: true });
    writeFileSync(command, "");
    writeFileSync(join(dir, "claude-code", "install.json"), JSON.stringify({ id: "claude-code", version: "0.100.0", way: "npx", package: CLAUDE_PKG, command, args: [], env: {}, at: 1 }));
    /** @type {any} */
    let cfg = defaultConfig();
    cfg.upstreams = [];
    const agents = cardAgents(installs, () => false, { get: () => cfg, set: (/** @type {any} */ c) => void (cfg = c), save: () => {} });
    await agents.connect("claude-code");
    assert.equal(cfg.upstreams.find((/** @type {any} */ u) => u.id === "claude-code")?.acp?.command, command);
  });
});

/**
 * Settings › Coding agents over `installs`, with nothing else of the computer's: `updating` says whether Filament
 * checks a newer version now.
 * @param {ReturnType<typeof createInstalls>} installs @param {(id: string) => boolean} updating @param {any} [config]
 */
function cardAgents(installs, updating, config = { get: () => ({ upstreams: [] }) }) {
  const noop = () => {};
  return createCodingAgents({
    config,
    destinationFor: () => ({ agent: { running: () => false } }),
    terminal: { create: () => ({ id: "t" }), kill: () => true },
    registry: /** @type {any} */ ({ view: () => ({ agents: [], at: 0, asking: false, error: null }), iconOf: () => null, stale: () => false, refresh: async () => {} }),
    installs,
    models: { askAgent: async () => {}, listed: () => null, discoveryOf: () => null },
    logins: { cancelSignIn: async () => false },
    profileOf: () => null,
    publish: noop,
    log: noop,
    updating,
  });
}

describe("when an agent was last used, as its bridge says it", () => {
  test("the newest of its chats' last use and its processes' last request; another account's never", () => {
    // (fails before: yes — no bridge said it)
    const acp = new AcpBridge({ log: () => {} });
    clearInterval(acp.timer);
    acp.procs.set("claude-code|a", /** @type {any} */ ({ lastUsed: 50 }));
    acp.procs.set("claude-code-2|b", /** @type {any} */ ({ lastUsed: 900 }));
    acp.convs.set("k1", { sessionId: "s1", upstreamId: "claude-code", lastUsed: 70 });
    assert.deepEqual([acp.lastUsedOf("claude-code"), acp.lastUsedOf("claude-code-2"), acp.lastUsedOf("cursor")], [70, 900, 0]);
    const codex = new CodexBridge({ log: () => {} });
    clearInterval(codex.timer);
    codex.procs.set("codex", /** @type {any} */ ({ lastUsed: 40 }));
    codex.convs.set("k2", /** @type {any} */ ({ upstreamId: "codex", lastUsed: 90 }));
    codex.convs.set("k3", /** @type {any} */ ({ upstreamId: "codex-2", lastUsed: 500 }));
    assert.deepEqual([codex.lastUsedOf("codex"), codex.lastUsedOf("codex-2")], [90, 500]);
  });
});
