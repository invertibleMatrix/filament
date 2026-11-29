// @ts-check
// Antigravity's account stays the person's own (the owner's of 11-29: "make sure that our antigravity implementation
// doesn't cause any account ban"). Google permits Antigravity for a person's own interactive work, through its own
// program, and suspends accounts it finds used otherwise: a sign-in read or used outside agy, agy told it runs where it
// doesn't, a second account kept by working around agy's one sign-in, Antigravity made a model behind other software,
// or run with nobody at it. So Filament runs agy as its ACP agent alone, reads nothing of its sign-in and calls none of
// Google's services with it (no quota read: agy's own words say when an allowance runs out, the catalogue's groups which
// models stop with it), keeps one account, turns off and never starts an account an older Filament added beside it,
// and answers a person at work in Filament and what their work brings back alone: no turn nobody is at — what Filament
// runs by itself, a program's message, another chat's letter, what such a turn launches —, no call of Filament's own,
// no other program's request through its API. Through the app, the fake plays agy as a program named agy, and the test
// calls as the app's window does.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { KNOWN_AGENTS, agentAttendedOnly, agentLaunchEnv, agentMeteredGroup, agentOneAccount, launchRefused, lineVars } from "../src/core/catalogues.js";
import { attendedOnlyRefusal } from "../src/app/acp-turn.js";
import { driveShort, driveWords } from "../src/core/goal-drive.js";
import { THREAD_LINK } from "../src/core/threads.js";
import { TURN_BY, chatNobodyAt, programRefused } from "../src/core/turn-by.js";
import { programCaller, programKind } from "../src/http/guards.js";
import { createAgentAccounts } from "../src/services/agent-accounts.js";
import { normalizeConfig, withRefusedAccountsOff } from "../src/services/config/store.js";
import { OWN_TURN_HEADER, ownTurnAuth, ownTurnPosted } from "../src/services/house.js";
import { FIXTURES, copyFakeAcp, parseSse, startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FAKE_ACP = join(FIXTURES, "fake-acp-agent.mjs");
const AGY = /** @type {any} */ (KNOWN_AGENTS.find((a) => a.id === "antigravity-acp"));
/** Antigravity's Default account, and one an older Filament added beside it in a folder of its own. */
const DEFAULT = { id: "antigravity-acp", name: "Antigravity (agent via ACP)", type: "acp", enabled: true, acp: { command: "agy", args: ["acp", "--app-data-dir", "antigravity-acp"] } };
const ADDED = { id: "antigravity-acp-work", name: "Antigravity · work", type: "acp", enabled: true, acp: { command: "agy", args: ["acp", "--app-data-dir", "antigravity-acp", "--gemini-dir", "C:\\f\\work"], home: "C:\\f\\work", account: "work" } };
/** A chat's model on Antigravity, through the app. */
const ON_AGY = "agy/gemini-3.8-flash-high";
/** The words that open why Antigravity takes no turn nobody is at (server.js `unattendedProblem`). */
const ALONE = "Antigravity answers only in a chat a person works in, never what runs by itself";

/** Every file under a folder of the repository's, by its path from the repository. @param {string} dir @returns {string[]} */
const filesUnder = (dir) =>
  readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = join(ROOT, dir, n);
    return statSync(p).isDirectory() ? filesUnder(relative(ROOT, p)) : /\.(m?js)$/.test(n) ? [relative(ROOT, p).replaceAll("\\", "/")] : [];
  });

// (fails before: yes — 0.9.85 read agy's Google sign-in from its folder or the system's keyring (CredReadW) and asked
// Google's Code Assist service (cloudcode-pa.googleapis.com, v1internal:retrieveUserQuotaSummary) for its quota, and
// started an added account's agy telling it it ran over SSH)
test("ratchet: nothing of Filament's reads Antigravity's sign-in, calls Google's internal services, or tells agy it runs where it doesn't", () => {
  const NEVER = [/cloudcode-pa/i, /v1internal/i, /retrieveUserQuota/i, /fetchAvailableModels/i, /loadCodeAssist/i, /oauth2\.googleapis\.com/i, /antigravity-oauth-token/i, /acp_token\.json/i, /CredReadW?\b/, /CredEnumerate/];
  const found = [...filesUnder("src"), ...filesUnder("scripts")].flatMap((f) => {
    const text = readFileSync(join(ROOT, f), "utf8");
    return NEVER.filter((re) => re.test(text)).map((re) => `${f}: ${re}`);
  });
  assert.deepEqual(found, []);
  // An agent is told it runs over SSH nowhere in the product (the checks' stand-in, which runs agy with no Google
  // account and nothing leaving the machine, is scripts/agy-stand-in.mjs alone).
  const told = filesUnder("src").filter((f) => /SSH_CONNECTION["']?\s*[:=](?!=)/.test(readFileSync(join(ROOT, f), "utf8")));
  assert.deepEqual(told, []);
  // agy is started as its ACP agent alone: never a one-shot prompt (`agy -p`, `--print`) nor outside `acp`.
  for (const cmd of [AGY.args, AGY.signIn, AGY.status?.args].filter(Boolean)) {
    assert.ok(!cmd.some((/** @type {string} */ a) => a === "-p" || a === "--print" || a === "--prompt"), JSON.stringify(cmd));
    if (cmd[0] === "agy" || cmd === AGY.args) assert.ok(cmd.includes("acp"), JSON.stringify(cmd));
  }
});

// (fails before: yes — the catalogue kept added accounts' SSH variable and their own terminal sign-in, and knew no groups)
test("the catalogue: one account, chats alone, its plan's groups; an added account is refused and nothing tells it it runs over SSH", () => {
  assert.match(String(agentOneAccount(DEFAULT)), /Antigravity keeps one Google sign-in on a computer/);
  assert.match(String(agentAttendedOnly(DEFAULT)), /Google permits Antigravity for a person's own interactive work/);
  assert.equal(launchRefused(DEFAULT), null, "its Default account runs");
  assert.match(String(launchRefused(ADDED)), /^Filament no longer runs Antigravity's account work added beside its Default one\. .* Remove this account in Settings › Coding agents\.$/);
  for (const u of [DEFAULT, ADDED]) assert.equal(JSON.stringify([agentLaunchEnv(u), lineVars(u)]).includes("SSH"), false, u.id);
  // No other agent keeps one account or answers chats alone.
  for (const command of ["claude-agent-acp", "codex", "agent"]) {
    const u = { type: "acp", acp: { command } };
    assert.deepEqual([agentOneAccount(u), agentAttendedOnly(u), agentMeteredGroup(u, "gemini-3.8-flash")], [null, null, null], command);
  }
  // Antigravity's two groups, by the model's id under any route's prefix; a model of neither, none.
  assert.deepEqual(
    ["gemini-3.8-flash-high", "antigravity/gemini-3-pro", "claude-sonnet-4-6", "GPT-OSS-120b", "o9"].map((m) => agentMeteredGroup(DEFAULT, m)),
    [["gemini-*"], ["gemini-*"], ["claude-*", "gpt-*"], ["claude-*", "gpt-*"], null],
  );
});

// (fails before: yes — an older Filament's added account ran as the settings were read, on a sign-in it kept by telling
// agy it ran over SSH)
test("settings read: an added Antigravity account is turned off as its own Turn off does, kept; the Default and other agents' accounts stay", () => {
  const claudeAdded = { id: "claude-code-work", name: "Claude · work", type: "acp", enabled: true, acp: { command: "claude-agent-acp", args: [], home: "C:\\f\\claude-work", account: "work" } };
  const cfg = normalizeConfig({ upstreams: [DEFAULT, ADDED, claudeAdded], routes: [] });
  const read = withRefusedAccountsOff(cfg);
  const of = (/** @type {string} */ id) => read.upstreams.find((/** @type {any} */ u) => u.id === id);
  assert.deepEqual([of(ADDED.id).enabled, of(ADDED.id).acp.accountOff, of(ADDED.id).acp.home], [false, true, ADDED.acp.home], "off, its folder kept for the person to remove");
  assert.deepEqual([of(DEFAULT.id).enabled, of(claudeAdded.id).enabled], [true, true]);
  assert.equal(withRefusedAccountsOff(read), read, "nothing more to turn off: the same settings");
});

// (fails before: yes — agy's own word never stood alone: the quota read from Google with agy's sign-in stood beside it)
test("the agents' accounts: what 0.9.85 read from agy's Google sign-in and Google's quota service is dropped as the file is read", () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-agy-accounts-"));
  try {
    const file = join(dir, "agent-accounts.json");
    const w = (/** @type {string} */ id, /** @type {string} */ source) => ({ id, kind: "weekly", label: id, usedPercent: 40, resetsAt: Date.now() + 3_600_000, windowMins: 10080, status: null, source, readings: [] });
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        accounts: {
          "antigravity-acp": { identity: { kind: "account", email: "a@example.test" }, identityAt: 1, identitySource: "agy's Google sign-in", windows: [w("gemini", "Google's quota service"), w("claude-gpt", "Google's quota service")], at: 1 },
          "claude-code": { identity: { kind: "account", email: "c@example.test" }, identityAt: 1, identitySource: "Claude's account", windows: [w("five-hour", "Claude's usage")], at: 1 },
        },
      }),
    );
    const s = createAgentAccounts({ file });
    const agy = /** @type {any} */ (s.view("antigravity-acp"));
    assert.deepEqual([agy.identity, agy.windows], [null, []], "nothing of what Google's services said");
    const claude = /** @type {any} */ (s.view("claude-code"));
    assert.deepEqual([claude.identity?.email, claude.windows.map((/** @type {any} */ x) => x.id)], ["c@example.test", ["five-hour"]], "another agent's own word stands");
  } finally {
    void removeDirs(dir);
  }
});

// (fails before: yes — nothing asked who a turn was for: a routine's run, memory's call and another program's request
// all ran agy)
test("who Antigravity answers: a chat's turn somebody is at alone, never one nobody is at, a call of Filament's own or another program's request", () => {
  assert.equal(attendedOnlyRefusal({ chat: true, ownCall: false }), null);
  assert.equal(attendedOnlyRefusal({ chat: true, ownCall: false, nobodyAt: "a routine's run" })?.words, "doesn't answer a routine's run, which nobody is at: choose another model for it.");
  assert.match(String(attendedOnlyRefusal({ chat: false, ownCall: true })?.words), /Filament's own calls \(memory's\)/);
  assert.match(String(attendedOnlyRefusal({ chat: false, ownCall: false })?.words), /never a request another program sends through Filament's API/);
  assert.match(String(attendedOnlyRefusal({ chat: true, ownCall: false, theirs: true })?.words), /another machine's agents, whose software would drive it on this machine's sign-in/);
  // Who begins a turn: a person, or what their chat's work brings back, stands behind it; what Filament runs by itself does not.
  const attended = Object.entries(TURN_BY).filter(([, k]) => k.attended).map(([by]) => by);
  assert.deepEqual(attended, ["person", "wake", "sync", "beside", "flow", "thread", "team", "agent"]);
  // A goal's drive on such an agent halts, saying why and how it goes on.
  const drive = { on: true, round: 2, cap: 20, halted: { kind: /** @type {const} */ ("attended"), why: "Antigravity answers only in a chat a person works in", at: 1 } };
  assert.equal(driveWords(drive), "no round goes on by itself here: Antigravity answers only in a chat a person works in — your messages carry the goal on, or another model and /goal go drive it");
  assert.equal(driveShort(drive), "Halted: its agent answers only you");
});

// (fails before: yes — nothing told a program from a page: the command line's message ran agy as the person's)
test("a program, never a page: the app's window and a device the person paired are pages; a key's holder, a login, a keyless caller and a device a program paired are programs", () => {
  const req = /** @type {any} */ ({ headers: {} });
  /** @param {boolean} pressless */
  const device = (pressless) => /** @type {any} */ ({ kind: "device", scope: "full", device: { id: "d1", scope: "full", ...(pressless ? { pressless: true } : {}) } });
  assert.equal(programCaller(req, { kind: "local", owner: true }), false, "the app's window, by its session");
  assert.equal(programCaller(req, device(false)), false, "the person's phone, a page of their other machine");
  assert.equal(programCaller(req, device(true)), true, "a device a program paired");
  for (const who of [{ kind: "local" }, { kind: "admin" }, { kind: "tailnet", login: "me@example.test" }, null]) assert.equal(programCaller(req, /** @type {any} */ (who)), true, JSON.stringify(who));
  // What each is told: a login or a device no pairing of the app's made is told to pair it; a key's holder, where to go.
  const kinds = [device(true), { kind: "tailnet", login: "me@example.test" }, { kind: "local" }, { kind: "admin" }, null].map((who) => programKind(req, /** @type {any} */ (who)));
  assert.deepEqual(kinds, ["unpaired", "unpaired", "script", "script", "script"]);
  assert.match(programRefused("unpaired", "send this chat a message"), /^This browser or app isn't paired by the Filament app, so it can't send this chat a message, .*: pair it once from the app's Settings › Remote access, then try again$/);
  assert.equal(programRefused("script", "compact this chat"), "A program (the command line, a script) can't compact this chat — do it in Filament's window, or the browser `filament open` opens");
});

// (fails before: yes — a routine's chat stayed nobody's whoever wrote in it, and nothing read a mark a chat was made with)
test("a chat made for work nobody was at, by its meta: a routine's, an app's ask's, the mark it was made with — none once the person took it", () => {
  const metas = [null, {}, { routine: { id: "r1" } }, { ask: { id: "a1" } }, { routine: { id: "r1" }, nobodyAt: "a thread started from a routine's run" }, { routine: { id: "r1" }, adopted: true }, { nobodyAt: "" }];
  assert.deepEqual(metas.map(chatNobodyAt), [null, null, "a routine's run", "an app's ask", "a thread started from a routine's run", null, null]);
});

// (fails before: yes — Filament's own turns carried the owner key, as the command line's do: nothing told them apart)
test("Filament's own turns are said so by the house key, which no program holds; its header is taken out of the request", () => {
  const own = /** @type {any} */ ({ headers: { ...ownTurnAuth() } });
  assert.equal(ownTurnPosted(own), true);
  assert.equal(own.headers[OWN_TURN_HEADER], undefined, "taken out");
  assert.equal(ownTurnPosted(own), true, "read once: asked again, the same");
  assert.equal(ownTurnPosted(/** @type {any} */ ({ headers: { [OWN_TURN_HEADER]: "fot_a-guess" } })), false);
  assert.equal(ownTurnPosted(/** @type {any} */ ({ headers: {} })), false);
});

/** The fake beside a program named agy in `root`, as the catalogue knows Antigravity by it (an npm shim on Windows). @param {string} root */
const agyProgram = (root) => {
  const dir = join(root, "agy");
  mkdirSync(dir);
  if (process.platform === "win32") {
    copyFakeAcp(dir);
    writeFileSync(join(dir, "agy.cmd"), `@"%~dp0\\node.exe" "%dp0%\\fake-acp-agent.mjs" %*\r\n`);
    return join(dir, "agy.cmd");
  }
  writeFileSync(join(dir, "agy"), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_ACP}" "$@"\n`);
  chmodSync(join(dir, "agy"), 0o755);
  return join(dir, "agy");
};
const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const git = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV, windowsHide: true }).trim();
/** How many prompts a fake that logs to `file` was asked so far. @param {string} file */
const askedIn = (file) => {
  try {
    return readFileSync(file, "utf8").trim().split("\n").filter(Boolean).length;
  } catch {
    return 0;
  }
};
/**
 * The calls a test makes of a running app: a chat on a model, its turn and the reply's words, and a turn posted as
 * `call` sends it — the window's by default; `own` as Filament sends its own (server.js `postOwnTurn`): the owner key
 * and the house's word that it is its own.
 * @param {Awaited<ReturnType<typeof startApp>>} shim @param {string} cwd
 */
const callsOf = (shim, cwd) => {
  /** @param {string} model @param {typeof shim.api} [call] */
  const chat = async (model, call = shim.api) => {
    const r = await call("/api/sessions", { method: "POST", body: { cwd, model, preset: "plain" } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /** @param {string} id @param {any} body @param {typeof shim.api} [call] @param {Record<string, string>} [headers] */
  const post = async (id, body, call = shim.api, headers = {}) => {
    const r = await call(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { stream: true, ...body }, headers });
    const record = r.headers.get("x-filament-request-id");
    const text = await r.text();
    /** @type {any} */
    let json = {};
    try {
      json = JSON.parse(text);
    } catch {}
    const words = parseSse(text)
      .filter(({ data }) => data?.type === "content_block_delta")
      .map(({ data }) => data.delta?.text ?? "")
      .join("");
    return { status: r.status, text, json, words, record };
  };
  return {
    chat,
    post,
    /** @param {string} id @param {string} content @param {typeof shim.api} [call] */
    turn: (id, content, call = shim.api) => post(id, { content }, call),
    /** @param {string} id @param {any} body */
    own: (id, body) => post(id, body, shim.scriptApi, ownTurnAuth()),
  };
};

describe("Antigravity through the app (the fake as a program named agy)", () => {
  const root = mkdtempSync(join(tmpdir(), "filament-agy-safety-"));
  const projDir = join(root, "project");
  const prompts = join(root, "agy-prompts.jsonl");
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {ReturnType<typeof callsOf>} */
  let c;
  /** What agy was asked so far. */
  const asked = () => askedIn(prompts);
  /** Every chat the archive holds, by its id. */
  const chats = () => (shim.app.memory.archive?.listChains({ archived: "all", limit: 1000 }) || []).map((/** @type {any} */ x) => String(x.id));
  before(async () => {
    mkdirSync(projDir);
    const agy = agyProgram(root);
    const env = { FAKE_ACP_AGY: "1", FAKE_ACP_AGY_STEER: "1", FAKE_ACP_LOG: prompts };
    shim = await startApp({
      memory: true,
      window: true,
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "agy", name: "Antigravity", type: "acp", acp: { command: agy, args: [], env, cwdDefault: projDir, permissions: "allow-all", hints: false } },
          // An account an older Filament added beside it, on when Filament starts.
          { id: "agy-work", name: "Antigravity · work", type: "acp", enabled: true, acp: { command: agy, args: [], env, cwdDefault: projDir, permissions: "allow-all", hints: false, home: join(root, "work"), account: "work" } },
          // Another agent, playing agy's words for a spent allowance: no groups of its plan's are known.
          { id: "plain", name: "Coder", type: "acp", acp: { command: process.execPath, args: [FAKE_ACP], env: { FAKE_ACP_AGY_STEER: "1" }, cwdDefault: projDir, permissions: "allow-all", hints: false } },
          // An agent that fails before its first word, whose route's backup is Antigravity.
          { id: "dead", name: "Dead", type: "acp", enabled: true, acp: { command: process.execPath, args: ["-e", "process.exit(2)"], cwdDefault: projDir, permissions: "allow-all", hints: false } },
        ];
        cfg.routes = [
          ...["agy", "agy-work", "plain"].map((id) => ({ match: `${id}/*`, upstream: id, upstreamModel: "{1}", enabled: true })),
          { match: "mix/*", upstream: "dead", upstreamModel: "{1}", format: "auto", enabled: true, fallbacks: [{ upstream: "agy", upstreamModel: "gemini-3.8-flash-high" }] },
        ];
        cfg.rules.resilience.failover = true;
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
        cfg.memory.engine = { ...(cfg.memory.engine || {}), autoInstall: false };
      },
    });
    c = callsOf(shim, projDir);
  });
  after(async () => {
    await shim?.stop();
    await removeDirs(root);
  });

  // (fails before: yes — it ran, on a sign-in kept by telling agy it ran over SSH)
  test("an account an older Filament added is off as Filament starts, says why, takes no Turn on, and nothing starts it", async () => {
    const u = shim.app.config.upstreams.find((/** @type {any} */ x) => x.id === "agy-work");
    assert.deepEqual([u?.enabled, u?.acp?.accountOff], [false, true]);
    const row = (await (await shim.api("/api/agent-accounts")).json()).agents.find((/** @type {any} */ r) => r.upstream === "agy-work");
    assert.match(String(row?.refused), /Filament no longer runs Antigravity's account work added beside its Default one/);
    const on = await shim.api("/api/agent-accounts/agy-work/on", { method: "POST" });
    assert.equal(on.status, 409, await on.clone().text());
    assert.match((await on.json()).error, /Remove this account in Settings › Coding agents/);
    assert.equal(shim.app.config.upstreams.find((/** @type {any} */ x) => x.id === "agy-work")?.enabled, false, "still off");
    const add = await shim.api("/api/agent-accounts", { method: "POST", body: { from: "agy", name: "second" } });
    assert.equal(add.status, 400, await add.clone().text());
    assert.match((await add.json()).error, /Antigravity keeps one Google sign-in on a computer/);
  });

  // (fails before: no — a guard: a person's chat is what Antigravity is for)
  test("a person's chat on Antigravity runs it", async () => {
    const from = asked();
    const t = await c.turn(await c.chat(ON_AGY), "hello");
    assert.equal(t.status, 200, t.text);
    assert.ok(asked() > from, "agy was asked");
  });

  // (fails before: yes — the command line's message ran agy, and so did a script's, which sends one as a person would)
  test("a program's message never reaches Antigravity — the command line's, a script's with the owner key or none, whatever kind it names —, and a program's chat on it is refused and let go", async () => {
    const id = await c.chat(ON_AGY);
    assert.equal((await c.turn(id, "hello")).status, 200);
    const from = asked();
    for (const call of [shim.scriptApi, shim.keyless]) {
      const r = await c.turn(id, "hello", call);
      assert.deepEqual([r.status, r.json.alone], [403, true], r.text);
      assert.ok(String(r.json.error).startsWith(`A program (the command line, a script) can't send this chat a message — do it in Filament's window, or the browser \`filament open\` opens: ${ALONE}`), r.json.error);
    }
    const named = await c.post(id, { by: "wake" }, shim.scriptApi);
    assert.deepEqual([named.status, named.json.alone], [403, true], `a program's "wake" is no wake of Filament's: ${named.text}`);
    const had = chats().length;
    const made = await shim.scriptApi("/api/sessions", { method: "POST", body: { cwd: projDir, model: ON_AGY, preset: "plain" } });
    const refused = await made.json();
    assert.deepEqual([made.status, refused.alone], [403, true], JSON.stringify(refused));
    assert.ok(String(refused.error).startsWith(`A program (the command line, a script) can't start a chat on this model — do it in Filament's window, or the browser \`filament open\` opens: ${ALONE}`), refused.error);
    assert.equal(chats().length, had, "the chat it made is let go");
    // Another agent's chat a program starts and writes in as ever.
    const theirs = await c.chat("plain/fake-a", shim.scriptApi);
    assert.equal((await c.turn(theirs, "hello", shim.scriptApi)).status, 200);
    assert.equal(asked(), from, "agy was asked nothing");
  });

  // (fails before: yes — the chat was refused after its worktree was made, which stayed, its branch with it)
  test("a program's chat on Antigravity in a new worktree is refused, and the worktree made for it is taken back", async () => {
    const repo = join(root, "repo");
    mkdirSync(repo);
    git(repo, ["init", "-q", "-b", "main"]);
    git(repo, ["commit", "-q", "--allow-empty", "-m", "first"]);
    const had = chats().length;
    const made = await shim.scriptApi("/api/sessions", { method: "POST", body: { cwd: repo, model: ON_AGY, preset: "plain", worktree: { name: "agy-try", made: false } } });
    const refused = await made.json();
    assert.deepEqual([made.status, refused.alone], [403, true], JSON.stringify(refused));
    assert.ok(String(refused.error).startsWith(`A program (the command line, a script) can't start a chat on this model — do it in Filament's window`), refused.error);
    assert.equal(chats().length, had, "the chat it made is let go");
    assert.equal(existsSync(join(root, "repo-agy-try")), false, "the worktree's folder is gone");
    assert.equal(git(repo, ["worktree", "list", "--porcelain"]).split(/\r?\n/).filter((l) => l.startsWith("worktree ")).length, 1, "git lists the main folder alone");
  });

  // (fails before: yes — a program's compaction, note or answer drove Antigravity with nobody at it)
  test("a program compacts no Antigravity chat, nor steers or answers its turn", async () => {
    const id = await c.chat(ON_AGY);
    assert.equal((await c.turn(id, "hello")).status, 200);
    const from = asked();
    const compact = await shim.scriptApi(`/api/sessions/${encodeURIComponent(id)}/compact`, { method: "POST", body: {} });
    const cj = await compact.json();
    assert.deepEqual([compact.status, cj.alone], [403, true], JSON.stringify(cj));
    assert.ok(String(cj.error).startsWith(`A program (the command line, a script) can't compact this chat — do it in Filament's window, or the browser \`filament open\` opens: ${ALONE}`), cj.error);
    const run = shim.app.runs.listRuns({ kind: "coding-agent", limit: 1000 }).find((/** @type {any} */ m) => m.meta?.chain === id);
    assert.ok(run, "the turn's run");
    for (const [path, body, what] of /** @type {const} */ ([["steer", { kind: "note", text: "also this" }, "steer this turn"], ["answer", { ask: "q1", outcome: "answered" }, "answer this turn's question"]])) {
      const r = await shim.scriptApi(`/api/runs/${encodeURIComponent(String(run.id))}/${path}`, { method: "POST", body });
      const j = await r.json();
      assert.deepEqual([r.status, j.alone], [403, true], JSON.stringify(j));
      assert.ok(String(j.error).startsWith(`A program (the command line, a script) can't ${what} — do it in Filament's window`), j.error);
    }
    // Nor change the words of a message that waits for it; taking one back is anyone's.
    const edit = await shim.scriptApi(`/api/runs/${encodeURIComponent(String(run.id))}/steer/s1`, { method: "PATCH", body: { text: "my words instead" } });
    const ej = await edit.json();
    assert.deepEqual([edit.status, ej.alone], [403, true], JSON.stringify(ej));
    assert.ok(String(ej.error).startsWith("A program (the command line, a script) can't change a message waiting for this turn"), ej.error);
    const drop = await shim.scriptApi(`/api/runs/${encodeURIComponent(String(run.id))}/steer/s1`, { method: "DELETE" });
    assert.notEqual(drop.status, 403, await drop.clone().text());
    assert.equal(asked(), from, "agy was asked nothing");
  });

  // (fails before: yes — a compaction a program asked for was written by the model that answered last, or one it named,
  // on Antigravity, though the chat's model had moved off it)
  test("a program's compaction is refused where Antigravity would write it: the last turn's agent, or one named for it", async () => {
    const id = await c.chat(ON_AGY);
    assert.equal((await c.turn(id, "hello")).status, 200);
    const moved = await shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { patch: { model: { name: "plain/fake-a" } } } });
    assert.equal(moved.status, 200, await moved.clone().text());
    const from = asked();
    const last = await shim.scriptApi(`/api/sessions/${encodeURIComponent(id)}/compact`, { method: "POST", body: { by: "last" } });
    const lj = await last.json();
    assert.deepEqual([last.status, lj.alone], [403, true], JSON.stringify(lj));
    assert.ok(String(lj.error).startsWith(`A program (the command line, a script) can't compact this chat — do it in Filament's window, or the browser \`filament open\` opens: ${ALONE}`), lj.error);
    // A summary a model named for it writes is a call of Filament's own, which Antigravity answers for nobody.
    const named = await shim.scriptApi(`/api/sessions/${encodeURIComponent(id)}/compact`, { method: "POST", body: { method: "summary", once: { model: ON_AGY } } });
    const nj = await named.json();
    assert.notEqual(named.status, 200, JSON.stringify(nj));
    assert.match(String(nj.error), /Antigravity doesn't answer Filament's own calls \(memory's\)/);
    assert.equal(asked(), from, "agy was asked nothing");
  });

  // (fails before: yes — a program's answer to Antigravity's question went into its turn as the person's)
  test("a program answers no question of Antigravity's, by the run's route or the chat's", async () => {
    const id = await c.chat(ON_AGY);
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content: "~elicit", stream: true, runEvents: true } });
    assert.equal(res.status, 200);
    const runId = String(res.headers.get("x-filament-request-id"));
    const ask = await until(async () => (await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/asks`)).json()).asks.find((/** @type {any} */ x) => x.form) || null, "agy's question");
    const answers = { question_0: { chosen: [], words: "DuckDB" } };
    const tries = [
      await shim.scriptApi(`/api/runs/${encodeURIComponent(runId)}/answer`, { method: "POST", body: { ask: "q1", outcome: "answered", answers } }),
      await shim.scriptApi(`/api/sessions/${encodeURIComponent(id)}/asks/${encodeURIComponent(String(ask.id))}/answer`, { method: "POST", body: { words: "DuckDB" } }),
    ];
    for (const r of tries) {
      const j = await r.json();
      assert.deepEqual([r.status, j.alone], [403, true], JSON.stringify(j));
      assert.ok(String(j.error).startsWith("A program (the command line, a script) can't answer this"), j.error);
    }
    // The window's answer goes.
    const mine = await shim.api(`/api/sessions/${encodeURIComponent(id)}/asks/${encodeURIComponent(String(ask.id))}/answer`, { method: "POST", body: { words: "DuckDB" } });
    assert.equal(mine.status, 200, await mine.clone().text());
    assert.match(await res.text(), /DuckDB/);
  });

  // (fails before: yes — a sub-agent a program launched, its report sent on, woke the Antigravity chat with nobody at it)
  test("what a sub-agent a program launched brings back wakes no Antigravity chat; the person's next message carries it", async () => {
    const id = await c.chat(ON_AGY);
    assert.equal((await c.turn(id, "hello")).status, 200);
    const from = asked();
    const spawn = await shim.scriptApi(`/api/sessions/${encodeURIComponent(id)}/subagents`, { method: "POST", body: { prompt: "look around", description: "Look", model: "plain/fake-a", deliver: true } });
    assert.equal(spawn.status, 200, await spawn.clone().text());
    await until(() => shim.app.subagents.markedDue(id) === "a program's launch", "its report, marked");
    // Filament's own wake for it is refused; one sent again says why (a wake still in flight holds the chat a moment).
    const wake = /** @type {Awaited<ReturnType<typeof c.own>>} */ (
      await until(async () => {
        const w = await c.own(id, { by: "wake" });
        return w.json.wake === "held" ? null : w;
      }, "the wake's answer")
    );
    assert.deepEqual([wake.status, wake.json.wake], [409, "told"], wake.text);
    assert.ok(String(wake.json.error).startsWith(`A wake for what a program's launch began has nobody at it: ${ALONE}`), wake.json.error);
    assert.equal(asked(), from, "agy was asked nothing");
    assert.equal((await c.turn(id, "what came?")).status, 200);
    assert.ok(asked() > from, "the person's message runs it");
  });

  // (fails before: yes — a program's words to an Antigravity sub-agent went into its run as the person's)
  test("a program writes to no Antigravity sub-agent through the person's own route", async () => {
    const id = await c.chat("plain/fake-a");
    assert.equal((await c.turn(id, "hello")).status, 200);
    const spawn = await shim.api(`/api/sessions/${encodeURIComponent(id)}/subagents`, { method: "POST", body: { prompt: "look around", description: "Look", model: ON_AGY, deliver: false } });
    assert.equal(spawn.status, 200, await spawn.clone().text());
    const sa = (await spawn.json()).subagent;
    await until(async () => (await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/subagents`)).json()).subagents.find((/** @type {any} */ s) => s.id === sa.id && s.upstream === "agy") || null, "its run on agy");
    const r = await shim.scriptApi(`/api/sessions/${encodeURIComponent(id)}/subagents/${encodeURIComponent(sa.id)}/message`, { method: "POST", body: { text: "my words" } });
    const j = await r.json();
    assert.deepEqual([r.status, j.alone], [403, true], JSON.stringify(j));
    assert.ok(String(j.error).startsWith(`A program (the command line, a script) can't write to this sub-agent — do it in Filament's window`), j.error);
  });

  // (fails before: yes — a routine's run, which nobody is at, ran agy, and the person's own message there was refused)
  test("a routine's run on Antigravity is refused, saying why; the person's message in its chat makes the chat theirs", async () => {
    const id = await c.chat(ON_AGY);
    shim.app.memory.archive?.mergeMeta(id, { routine: { project: "p", id: "r1", title: "Nightly", at: Date.now(), by: "schedule" } });
    const from = asked();
    const run = await c.own(id, { by: "routine", content: "run the nightly check" });
    assert.deepEqual([run.status, run.json.alone], [403, true], run.text);
    assert.ok(String(run.json.error).startsWith(`A routine's run has nobody at it: ${ALONE}`), run.json.error);
    // A program's message there has nobody at it either.
    const prog = await c.turn(id, "run it now", shim.scriptApi);
    assert.deepEqual([prog.status, prog.json.alone], [403, true], prog.text);
    assert.equal(asked(), from, "agy was asked nothing");
    assert.equal((await c.turn(id, "I'll look at this one myself")).status, 200);
    assert.ok(asked() > from, "the person's message runs it");
    assert.equal(shim.app.memory.archive?.getChain(id)?.meta?.adopted, true, "the chat is theirs");
  });

  // (fails before: yes — Filament's own turns with nobody at the chat ran agy: a goal's twenty rounds, a restart's
  // resume, a watcher's wake)
  test("Filament's own turns with nobody at the chat never reach Antigravity; a wake for what its work brings back still may", async () => {
    const id = await c.chat(ON_AGY);
    assert.equal((await c.turn(id, "hello")).status, 200);
    const from = asked();
    for (const [by, what] of [["goal", "The goal's round"], ["resume", "The resume"], ["watch", "The watcher's turn"]]) {
      const r = await c.own(id, { by, ...(by === "watch" ? { content: [{ type: "text", text: "a watcher's wake" }] } : {}) });
      assert.deepEqual([r.status, r.json.alone], [403, true], by);
      assert.ok(String(r.json.error).startsWith(`${what} has nobody at it: ${ALONE}`), r.json.error);
    }
    // A wake is what the chat's own work brings back: none is refused for its agent, only for nothing having come.
    const wake = await c.own(id, { by: "wake" });
    assert.deepEqual([wake.status, wake.json.alone, wake.json.wake], [409, undefined, "told"], wake.text);
    assert.equal(asked(), from, "agy was asked nothing");
  });

  // (fails before: yes — another chat's letter woke the chat by itself, its agent run with nobody at it)
  test("another chat's letter wakes no Antigravity chat: it waits for the person's next message", async () => {
    const id = await c.chat(ON_AGY);
    assert.equal((await c.turn(id, "hello")).status, 200);
    const from = asked();
    const sent = shim.app.subagents.letter(id, { text: "Is 7 prime?", from: "c-elsewhere", description: "Another chat", sender: "Another chat", subject: "A question" });
    assert.equal(sent.ok, true, JSON.stringify(sent));
    const wake = await c.own(id, { by: "wake" });
    assert.deepEqual([wake.status, wake.json.wake], [409, "told"], wake.text);
    assert.ok(String(wake.json.error).startsWith(`A letter's wake has nobody at it: ${ALONE}`), wake.json.error);
    assert.equal(asked(), from, "agy was asked nothing");
    assert.equal((await c.turn(id, "what came?")).status, 200);
    assert.ok(asked() > from, "the person's message runs it");
  });

  // (fails before: yes — a wake for what a program's message began ran Antigravity once the person moved the chat to
  // it, and a letter of the chat's own sub-agent's was refused as another chat's)
  test("a wake goes on as its chat's newest turn went: what a program's message began wakes no Antigravity chat; what the person's work began does", async () => {
    const id = await c.chat("plain/fake-a");
    assert.equal((await c.turn(id, "hello", shim.scriptApi)).status, 200);
    const meta = () => shim.app.memory.archive?.getChain(id)?.meta;
    assert.equal(meta()?.nobodyAtLast, "a program's message");
    const moved = await shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { patch: { model: { name: ON_AGY } } } });
    assert.equal(moved.status, 200, await moved.clone().text());
    const from = asked();
    const sub = { text: "Found it.", from: "sa_agy2", description: "Look", sender: 'sub-agent sa_agy2 ("Look")', subject: "What I found", via: /** @type {const} */ ("agent") };
    assert.equal(shim.app.subagents.letter(id, sub).ok, true);
    const wake = await c.own(id, { by: "wake" });
    assert.deepEqual([wake.status, wake.json.wake], [409, "told"], wake.text);
    assert.ok(String(wake.json.error).startsWith(`A wake for what a program's message began has nobody at it: ${ALONE}`), wake.json.error);
    assert.equal(asked(), from, "agy was asked nothing");
    // The person's message, sent as it is past the switch's question: somebody is at the chat's newest turn, and what
    // its work brings back wakes it.
    const went = await c.post(id, { content: "go on", sendAsIs: true });
    assert.equal(went.status, 200, went.text);
    assert.equal(meta()?.nobodyAtLast, undefined);
    const now = asked();
    assert.equal(shim.app.subagents.letter(id, { ...sub, text: "And this." }).ok, true);
    const woke = await c.own(id, { by: "wake" });
    assert.equal(woke.status, 200, JSON.stringify([woke.text, woke.json]));
    assert.ok(asked() > now, "the sub-agent's letter woke agy");
  });

  // (fails before: yes — a thread's reply to the chat that started it was refused as any other chat's letter)
  test("a thread's letter wakes the Antigravity chat that started it where somebody was at the thread's newest turn", async () => {
    const starter = await c.chat(ON_AGY);
    assert.equal((await c.turn(starter, "hello")).status, 200);
    const thread = await c.chat("plain/fake-a");
    assert.equal((await c.turn(thread, "its brief")).status, 200);
    shim.app.memory.archive?.link(thread, starter, THREAD_LINK, 1);
    const reply = { text: "7 is prime.", from: thread, description: "The thread", sender: "The thread", subject: "Its answer" };
    const from = asked();
    assert.equal(shim.app.subagents.letter(starter, reply).ok, true);
    const woke = await c.own(starter, { by: "wake" });
    assert.equal(woke.status, 200, woke.text);
    assert.ok(asked() > from, "the thread's reply woke agy");
    // The thread's newest turn a program's message: its letter has nobody at it.
    assert.equal((await c.turn(thread, "and 9?", shim.scriptApi)).status, 200);
    const now = asked();
    assert.equal(shim.app.subagents.letter(starter, { ...reply, text: "9 is not." }).ok, true);
    const held = await c.own(starter, { by: "wake" });
    assert.deepEqual([held.status, held.json.wake], [409, "told"], held.text);
    assert.ok(String(held.json.error).startsWith(`A letter's wake has nobody at it: ${ALONE}`), held.json.error);
    assert.equal(asked(), now, "agy was asked nothing");
  });

  // (fails before: yes — a thread or a team a routine's run started ran its chat's agent with nobody at it)
  test("a chat made for work nobody was at takes no Antigravity turn until the person writes in it from Filament; nor does one whose sender says nobody is at it", async () => {
    const id = await c.chat(ON_AGY);
    shim.app.memory.archive?.mergeMeta(id, { nobodyAt: "a thread started from a routine's run" });
    const from = asked();
    for (const body of [{ by: "wake" }, { by: "thread", content: "its brief" }]) {
      const r = await c.own(id, body);
      assert.deepEqual([r.status, r.json.alone], [403, true], r.text);
      assert.ok(String(r.json.error).startsWith(`A thread started from a routine's run has nobody at it: ${ALONE}`), r.json.error);
    }
    assert.equal(asked(), from, "agy was asked nothing");
    // The person's message from Filament makes the chat theirs.
    assert.equal((await c.turn(id, "I'll take it from here")).status, 200);
    assert.ok(asked() > from, "the person's message runs it");
    assert.equal(shim.app.memory.archive?.getChain(id)?.meta?.nobodyAt, undefined, "the mark is gone");
    const wake = await c.own(id, { by: "wake" });
    assert.deepEqual([wake.status, wake.json.alone], [409, undefined], `what its work brings back may wake it now: ${wake.text}`);
    const pressed = await c.own(id, { by: "beside", content: "the team's result", nobodyAt: "the result of a team a program sent" });
    assert.deepEqual([pressed.status, pressed.json.alone], [403, true], pressed.text);
    assert.ok(String(pressed.json.error).startsWith(`The result of a team a program sent has nobody at it: ${ALONE}`), pressed.json.error);
  });

  // (fails before: yes — a program's launch of a sub-agent ran Antigravity with nobody at its run)
  test("a sub-agent a program launches never runs on Antigravity", async () => {
    const id = await c.chat("plain/fake-a");
    assert.equal((await c.turn(id, "hello")).status, 200);
    const from = asked();
    const spawn = await shim.scriptApi(`/api/sessions/${encodeURIComponent(id)}/subagents`, { method: "POST", body: { prompt: "look around", description: "Look", model: ON_AGY, deliver: false } });
    assert.equal(spawn.status, 200, await spawn.clone().text());
    const sa = (await spawn.json()).subagent;
    const row = await until(async () => {
      const x = (await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/subagents`)).json()).subagents.find((/** @type {any} */ s) => s.id === sa.id);
      return x && x.status !== "running" ? x : null;
    }, "the sub-agent's end");
    assert.match(JSON.stringify(row), /Antigravity doesn't answer a program's launch, which nobody is at: choose another model for it/);
    assert.equal(asked(), from, "agy was asked nothing");
  });

  // (fails before: yes — a turn nobody was at went on to its route's backup, Antigravity, as any turn does)
  test("Antigravity as a route's backup takes over a turn the person is at, never one nobody is at", async () => {
    const id = await c.chat("mix/m");
    const from = asked();
    const prog = await c.post(id, { content: "hello", stream: false }, shim.scriptApi);
    assert.notEqual(prog.status, 200, prog.text);
    // The reply says what the first agent failed on; the request's trail says why its backup took nothing.
    const trail = (await shim.record(String(prog.record))).failover?.trail || [];
    assert.deepEqual(trail.map((/** @type {any} */ t) => t.upstream), ["dead", "agy"], JSON.stringify(trail));
    assert.match(String(trail[1]?.reason), /^Antigravity doesn't answer a program's message, which nobody is at/);
    assert.equal(asked(), from, "agy was asked nothing");
    const page = await c.post(id, { content: "hello", stream: false });
    assert.equal(page.status, 200, page.text);
    assert.ok(asked() > from, "the backup answered the person");
  });

  // (fails before: yes — the sheets that pick a model for what runs by itself, and memory's, took Antigravity's)
  test("a model for what runs by itself, or memory's, is refused on Antigravity as it is picked; a chat's model is not", async () => {
    const problem = async (/** @type {string} */ q) => (await (await shim.api(`/api/subagents/model-problem?model=${q}`)).json()).problem;
    assert.match(String(await problem("agy%2Fgemini-3.8-flash-high&alone=1")), /^Antigravity answers only in a chat a person works in, never what runs by itself: choose another model for it\. Google permits/);
    assert.equal(await problem("agy%2Fgemini-3.8-flash-high"), null, "a chat's, a sub-agent's: it runs");
    assert.equal(await problem("plain%2Ffake-a&alone=1"), null, "another agent runs by itself");
    const mem = await shim.api("/api/memory/models", { method: "POST", body: { summarizer: "agy/gemini-3.8-flash-high" } });
    assert.equal(mem.status, 400, await mem.clone().text());
    assert.match((await mem.json()).error, /^summarizer: Antigravity answers only in a chat a person works in/);
  });

  // (fails before: yes — 0.9.85 knew the groups only from the quota it read from Google; without it, an allowance spent
  // on Gemini walled the whole agent, its Claude and GPT models with it)
  test("an allowance spent on a Gemini model is that group's: Antigravity is not held, while an agent of no known groups is", async () => {
    const t = await c.turn(await c.chat(ON_AGY), "~agyquota");
    assert.match(t.text, /Individual quota reached\. Resets in 2h10m40s/);
    const p = await c.turn(await c.chat("plain/fake-a"), "~agyquota");
    assert.match(p.text, /Individual quota reached/);
    // Held where its turn failed: by then Antigravity's, which failed first, was judged too.
    assert.ok(await until(() => shim.app.health.wallOf("plain"), "the other agent held"), "an agent of no known groups is held whole");
    assert.equal(shim.app.health.wallOf("agy"), null, "Antigravity is not held as a whole");
  });
});

describe("Antigravity across a restart (the fake as a program named agy)", () => {
  // (fails before: yes — a report that came before the restart woke the chat as Filament started, nobody at it)
  test("what came for an Antigravity chat before Filament started wakes nothing: it waits for the person's next message", async () => {
    const root = mkdtempSync(join(tmpdir(), "filament-agy-restart-"));
    const projDir = join(root, "project");
    const prompts = join(root, "agy-prompts.jsonl");
    mkdirSync(projDir);
    const agy = agyProgram(root);
    /** @param {any} cfg */
    const configure = (cfg) => {
      cfg.upstreams = [{ id: "agy", name: "Antigravity", type: "acp", acp: { command: agy, args: [], env: { FAKE_ACP_AGY: "1", FAKE_ACP_LOG: prompts }, cwdDefault: projDir, permissions: "allow-all", hints: false } }];
      cfg.routes = [{ match: "agy/*", upstream: "agy", upstreamModel: "{1}", enabled: true }];
      cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      cfg.memory.engine = { ...(cfg.memory.engine || {}), autoInstall: false };
    };
    let shim = await startApp({ memory: true, window: true, keep: true, configure });
    const dataDir = shim.dataDir;
    try {
      let c = callsOf(shim, projDir);
      const id = await c.chat(ON_AGY);
      assert.equal((await c.turn(id, "hello")).status, 200);
      const from = askedIn(prompts);
      shim.app.sessions.saveSubagentQueue(id, [/** @type {any} */ ({ text: "The audit is done.", from: "sa_agy1", description: "Audit", kind: "report", wakes: true })]);
      await shim.stop();
      shim = await startApp({ memory: true, window: true, keep: true, dataDir, configure });
      c = callsOf(shim, projDir);
      // The start holds the chat (server.js `startSkip`): its sweep wakes it not, nor does a check-in armed again later.
      const swept = (await shim.app.owedWokenAtStart).filter((x) => x.chainId === id);
      assert.deepEqual(swept.map((x) => x.woke), [false], JSON.stringify(swept));
      assert.ok(String(swept[0]?.why).startsWith(ALONE), String(swept[0]?.why));
      assert.equal(askedIn(prompts), from, "agy was asked nothing");
      // The person's message carries what came.
      assert.equal((await c.turn(id, "what came?")).status, 200);
      assert.ok(askedIn(prompts) > from, "the person's message runs it");
    } finally {
      await shim.stop();
      await removeDirs(root, dataDir);
    }
  });
});
