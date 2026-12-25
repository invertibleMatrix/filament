// @ts-check
// Git accounts (Settings › Git accounts): which account a repository uses, what git and gh are given, and a login asked
// for by the real git, through the real helper and door, against hosts that stand in for GitHub and GitLab.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accountFor, configText, dropLaid, ghHosts, hostOf, isToken, loginSettings, repoAt, repoOf, settingsEnv, wholeAddress } from "../src/core/git-logins.js";
import { createGitAccountStore, GIT_ACCOUNTS_FILE } from "../src/services/git-accounts.js";
import { createGitHosts, HostError } from "../src/adapters/git/git-hosts.js";
import { createLoginDoor } from "../src/adapters/git/login-door.js";
import { createLoginFiles } from "../src/adapters/git/login-files.js";
import { folderSaid, ghAccounts, systemSettings, tokenHere } from "../src/adapters/git/logins-here.js";
import { gitLoginsFrom, ownGitEnv, withGitLogins } from "../src/adapters/tools/git-login-env.js";
import { runHand } from "../src/adapters/tools/hands.js";
import { git } from "../src/adapters/git/snapshot.js";
import { connectMcp } from "../src/adapters/tools/mcp-client.js";
import { createLoopHooks } from "../src/app/agent/hooks.js";
import { RpcProcess } from "../src/adapters/agents/agent-process.js";
import { gitSettings } from "../src/adapters/agents/codex/bridge.js";
import { ownAgents } from "../src/services/devices.js";
import { createGitLogins } from "../src/app/git-logins.js";
import { reply, text, use, wireChat } from "./helpers/loop-wire.js";
import { NODE } from "./helpers/runtime.js";
import { removeDirs } from "./helpers/wait.js";

/** @param {Partial<import("../src/core/git-logins.js").GitAccount> & { login: string }} a @returns {any} */
const account = (a) => ({ kind: "github", host: "github.com", name: a.login, email: `${a.login}@x`, owners: [], ...a, id: a.id ?? `${a.host ?? "github.com"}/${a.login}` });
const MAK = account({ login: "mak", first: true });
const STUDIO = account({ login: "mak-studio", owners: ["studio", "studio-games"] });
const LAB = account({ login: "mak", host: "gitlab.com", kind: "gitlab", first: true });

/** A folder of the test's own, gone after it. @param {import("node:test").TestContext} t */
const folderOf = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "filament-gitlogin-"));
  t.after(() => removeDirs(dir));
  return dir;
};

/** GitHub and GitLab as they answer: whose each token is, by its token. @param {Record<string, any>} people @param {any[]} [asked] */
const standIn = (people, asked = []) => /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o) => {
  const token = String(o.headers.authorization || "").replace("Bearer ", "");
  const form = o.body ? Object.fromEntries(new URLSearchParams(o.body)) : null;
  asked.push({ url, token, form, redirect: o.redirect });
  const say = (/** @type {number} */ status, /** @type {any} */ body, headers = {}) => new Response(JSON.stringify(body), { status, headers });
  const path = new URL(url).pathname;
  if (form) return say(200, people[path]?.(form) ?? { error: "unknown" });
  const who = people[token];
  if (!who) return say(401, { message: "Bad credentials" });
  if (path.endsWith("/user")) return say(200, who.user, who.scopes == null ? {} : { "x-oauth-scopes": who.scopes });
  return who.orgs ? say(200, who.orgs) : say(403, { message: "Resource not accessible" });
});
const PEOPLE = {
  "ghp_mak_token_1": { user: { id: 7, login: "mak", name: "MAK", email: null }, scopes: "repo, workflow", orgs: [{ login: "Tools" }] },
  "ghp_studio_token": { user: { id: 8, login: "mak-studio", name: null, email: "studio@example.com" }, scopes: "gist", orgs: [{ login: "Studio" }] },
  "glpat-lab-token": { user: { id: 9, username: "mak", name: "MAK" }, orgs: [{ path: "Lab" }] },
};

/** Git accounts whole, in `dir`, against `people`. @param {import("node:test").TestContext} t @param {string} dir @param {any} [o] */
function logins(t, dir, { people = PEOPLE, asked = [], ...o } = {}) {
  const store = createGitAccountStore({ dataDir: dir });
  const files = createLoginFiles({ dir: join(dir, "git-logins"), env: { GH_CONFIG_DIR: join(dir, "own-gh") } });
  const l = createGitLogins({
    store,
    files,
    hosts: createGitHosts({ fetchImpl: standIn(people, asked), ...(o.now ? { now: o.now } : {}) }),
    door: (answer) => createLoginDoor({ dir: join(dir, "git-door"), answer }),
    here: { found: async () => [], token: async () => "" },
    folder: folderSaid,
    ...o,
  });
  t.after(() => l.close());
  return { l, store, files };
}

describe("which account a repository uses", () => {
  const all = [MAK, STUDIO, LAB];
  const of = (/** @type {any} */ o) => accountFor(all, { host: "github.com", ...o })?.id;
  test("the one picked for it, then its owner's, then one whose organisations hold the owner, then the host's first", () => {
    assert.equal(of({ path: "Mak/tool.git" }), "github.com/mak");
    assert.equal(of({ path: "studio/crab-game.git" }), "github.com/mak-studio");
    assert.equal(of({ path: "someone/else" }), "github.com/mak");
    assert.equal(of({}), "github.com/mak");
    assert.equal(of({ path: "studio/crab-game.git", picks: { "github.com/studio/crab-game": "github.com/mak" } }), "github.com/mak");
    assert.equal(of({ path: "studio/crab-game", picks: { "github.com/studio/crab-game": "github.com/gone" } }), undefined, "one picked that is gone is replaced by no other");
    assert.equal(of({ path: "studio/crab-game", user: "mak-studio", picks: { "github.com/studio/crab-game": "github.com/mak" } }), "github.com/mak", "picked, whoever its address names");
    assert.equal(accountFor(all, { host: "gitlab.com", path: "lab/x" })?.id, "gitlab.com/mak");
    assert.equal(accountFor(all, { host: "example.com", path: "a/b" }), null);
  });
  test("a user in the address is that account or none; a stand-in's name says nobody", () => {
    assert.equal(of({ path: "studio/x", user: "mak" }), "github.com/mak");
    assert.equal(of({ path: "studio/x", user: "stranger" }), undefined);
    assert.equal(of({ path: "studio/x", user: "x-access-token" }), "github.com/mak-studio");
  });
  test("a repository's path is read as git and git-lfs ask for it", () => {
    for (const p of ["Studio/Crab-Game.git", "/studio/crab-game/", "studio/crab-game.git/info/lfs", "studio/crab-game.git/info/lfs/objects/batch"]) assert.equal(repoOf(p), "studio/crab-game", p);
  });
  test("a repository's address: https with its user and port, ssh, and git's short form; a folder's path is none", () => {
    const at = (/** @type {string} */ a) => { const r = repoAt(a); return r && [r.host, r.path, r.user, r.ssh]; };
    assert.deepEqual(at("https://mak:pw@Git.example.com:8443/Studio/Crab.git/"), ["git.example.com:8443", "Studio/Crab", "mak", false]);
    assert.deepEqual(at("ssh://git@git.example.com:2222/studio/crab.git"), ["git.example.com", "studio/crab", "", true]);
    assert.deepEqual(at("git@github.com:Studio/Crab.git"), ["github.com", "Studio/Crab", "", true]);
    assert.deepEqual(["C:/work/crab", "../crab", "/srv/crab.git", "file:///srv/crab.git", ""].map(at), [null, null, null, null, null]);
    assert.deepEqual(["git@github.com:a/b.git", "git@github.com:a/b", "https://u:pw@github.com/a/b.git"].map(wholeAddress), [true, false, false]);
  });
  test("a host is a name and a port; a token holds nothing that would end its line", () => {
    assert.deepEqual(["GitHub.com", "https://git.example.com:8443/", "a b", "", "x/y", "-x"].map(hostOf), ["github.com", "git.example.com:8443", "", "", "", ""]);
    assert.deepEqual(["ghp_0123456789", "short", "has space in it", 'quote"quote"', "line\nline2345"].map(isToken), [true, false, false, false, false]);
  });
});

describe("what git and gh are given", () => {
  test("settings after those the environment holds; git reads the file and the environment alike", (t) => {
    const dir = folderOf(t);
    const settings = loginSettings({ hosts: ["github.com"], helper: `!'C:/a b/node' "x\\y"`, https: [{ host: "github.com", path: "studio/crab", from: ["git@github.com:studio/crab.git", "ssh://git@github.com/fork/crab.git"] }, { host: "gone.example", path: "a/b", from: ["git@gone.example:a/b.git"] }] });
    const file = join(dir, "logins.gitconfig");
    writeFileSync(file, configText(settings));
    const read = (/** @type {string[]} */ args, env = {}) => execFileSync("git", args, { env: { ...process.env, ...env }, encoding: "utf8" });
    const listed = read(["config", "--file", file, "--list", "-z"]).split("\0").filter(Boolean).map((l) => l.split("\n"));
    assert.deepEqual(listed.map(([k, v]) => [k, v]), settings.map(([k, v]) => [k.replace("useHttpPath", "usehttppath").replace("insteadOf", "insteadof").replace("pushInsteadOf", "pushinsteadof"), v]));
    const env = settingsEnv({ GIT_CONFIG_COUNT: "1" }, [["include.path", file.replaceAll("\\", "/")]]);
    assert.deepEqual(Object.keys(env), ["GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_1", "GIT_CONFIG_VALUE_1"]);
    const goes = (/** @type {string} */ a) => read(["ls-remote", "--get-url", a], { GIT_CONFIG_KEY_0: "x.y", GIT_CONFIG_VALUE_0: "z", ...env }).trim();
    assert.equal(goes("git@github.com:studio/crab.git"), "https://github.com/studio/crab.git", "an include by environment is read");
    assert.equal(goes("ssh://git@github.com/fork/crab.git"), "https://github.com/fork/crab.git", "each address by its own path");
    assert.equal(goes("git@github.com:studio/crab-two.git"), "git@github.com:studio/crab-two.git", "a repository whose name begins the same stays by SSH");
  });
  test("gh's file: an account a host, and the person's own word for every other host", () => {
    const own = '# mine\ngithub.com:\n    user: old\n    oauth_token: gho_old\n"git.corp":\n    user: m\n    oauth_token: gho_corp\n';
    assert.equal(
      ghHosts([{ host: "github.com", login: "mak", token: "t1" }], own),
      '"github.com":\n    git_protocol: https\n    users:\n        "mak":\n            oauth_token: "t1"\n    user: "mak"\n    oauth_token: "t1"\n"git.corp":\n    user: m\n    oauth_token: gho_corp\n',
    );
  });
  test("Filament's own git has them where it may reach a host, and nowhere else", (t) => {
    t.after(gitLoginsFrom({ given: () => ({ settings: [["include.path", "/f"]], vars: {} }), ready: async () => {} }));
    const has = (/** @type {string} */ line) => "GIT_CONFIG_COUNT" in ownGitEnv(/** @type {Record<string, string>} */ ({}), line.split(" "));
    assert.deepEqual(["fetch origin", "-c a.b=c -C /x push", "worktree add x", "stash pop", "read-tree -u HEAD", "--no-pager clone u"].map(has), Array(6).fill(true));
    assert.deepEqual(["status", "config --list", "credential fill", "-c a.b=fetch log", "commit -m push"].map(has), Array(5).fill(false));
  });
  test("what another Filament laid in is taken out, and nothing else of the environment's", () => {
    const env = { PATH: "/bin", GH_CONFIG_DIR: "C:\\other\\git-logins\\gh\\a", GIT_CONFIG_SYSTEM: "/other/git-logins/names/a", ...settingsEnv({}, [["core.pager", "less"], ["include.path", "/other/git-logins/logins.gitconfig"], ["credential.https://github.com.helper", ""], ["credential.https://github.com.helper", "!node login-helper.js x"], ["safe.directory", "*"]]) };
    dropLaid(env);
    assert.deepEqual(env, { PATH: "/bin", ...settingsEnv({}, [["core.pager", "less"], ["safe.directory", "*"]]) });
    const own = { GH_CONFIG_DIR: "/home/me/gh", GIT_CONFIG_SYSTEM: "/etc/mine", ...settingsEnv({}, [["credential.https://github.com.helper", "store"]]) };
    const was = { ...own };
    dropLaid(own);
    assert.deepEqual(own, was);
  });
  test("a program's environment gets them where an account stands, and another person's agents' goes as it was", (t) => {
    const env = { PATH: "/bin" };
    assert.equal(withGitLogins(env), env, "none stands");
    t.after(gitLoginsFrom({ given: (cwd) => ({ settings: [["include.path", "/f"], ...(cwd ? /** @type {[string, string][]} */ ([["user.name", "M"]]) : [])], vars: { GH_CONFIG_DIR: "/gh" } }), ready: async () => {} }));
    assert.deepEqual(withGitLogins(env), { PATH: "/bin", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "include.path", GIT_CONFIG_VALUE_0: "/f", GH_CONFIG_DIR: "/gh" });
    assert.equal(withGitLogins(env, { cwd: "/x" }).GIT_CONFIG_COUNT, "2");
    assert.equal(withGitLogins(env, { own: false }), env);
  });
  test("gh's own words name its accounts, old and new", () => {
    assert.deepEqual(ghAccounts("github.com\n  ✓ Logged in to github.com account mak (keyring)\n  ✓ Logged in to github.com as old (oauth_token)\n"), [{ how: "gh", host: "github.com", login: "mak" }, { how: "gh", host: "github.com", login: "old" }]);
  });
});

describe("the store", () => {
  test("a token lies sealed, opens again, and one another key sealed says so", (t) => {
    const dir = folderOf(t);
    const s = createGitAccountStore({ dataDir: dir });
    s.set({ accounts: [{ ...MAK, token: "ghp_mak_token_1", how: "token", at: 1 }], picks: { "github.com/a/b": MAK.id }, lend: false });
    assert.doesNotMatch(readFileSync(join(dir, GIT_ACCOUNTS_FILE), "utf8"), /ghp_mak/);
    const again = createGitAccountStore({ dataDir: dir }).get();
    assert.deepEqual([again.accounts[0].token, again.picks, again.lend], ["ghp_mak_token_1", { "github.com/a/b": MAK.id }, false]);
    rmSync(join(dir, "secret.key"));
    const lost = createGitAccountStore({ dataDir: dir }).get().accounts[0];
    assert.equal(lost.token, undefined);
    assert.match(String(lost.ended?.why), /another secret\.key/);
  });
});

describe("git asks", () => {
  /** @param {any} env @param {string} input */
  const fill = (env, input) =>
    new Promise((resolve) => {
      const p = execFile("git", ["credential", "fill"], { env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", SSH_ASKPASS: "", GCM_INTERACTIVE: "never", ...env }, timeout: 30_000 }, (e, out, err) => resolve({ code: e ? e.code : 0, out, err }));
      p.stdin?.end(input);
    });
  const ask = (/** @type {string} */ path, host = "github.com", user = "") => `protocol=https\nhost=${host}\n${path ? `path=${path}\n` : ""}${user ? `username=${user}\n` : ""}\n`;

  test("the real git is answered with the repository's account through the helper and the door; refused, it is told to stop and why", async (t) => {
    const dir = folderOf(t);
    const { l } = logins(t, dir);
    await l.add({ host: "github.com", token: "ghp_mak_token_1" });
    await l.add({ host: "github.com", token: " ghp_studio_token\n" });
    const env = withGitLogins({}, {});
    assert.deepEqual(env, {}, "nothing reads the accounts but the root");
    t.after(gitLoginsFrom(l.env));
    const given = withGitLogins(/** @type {Record<string, string>} */ ({}));
    assert.equal(given.GIT_CONFIG_KEY_0, "include.path");
    const mine = await fill(given, ask("mak/tool.git"));
    assert.match(mine.out, /^username=mak$/m);
    assert.match(mine.out, /^password=ghp_mak_token_1$/m);
    assert.match((await fill(given, ask("studio/crab.git"))).out, /^password=ghp_studio_token$/m, "its organisation's");
    const no = await fill(given, ask("a/b", "github.com", "stranger"));
    assert.notEqual(no.code, 0);
    assert.match(no.err, /Filament: stranger at github\.com, whom the repository.s address names, is none of your git accounts/);
    assert.doesNotMatch(no.err, /ghp_/);
    // gh's: the person's own settings beside every account of theirs.
    const hosts = readFileSync(join(given.GH_CONFIG_DIR, "hosts.yml"), "utf8");
    assert.match(hosts, /user: "mak"\n/);
    assert.match(readFileSync(join(given.GH_CONFIG_DIR, "config.yml"), "utf8"), /^version: "1"$/m);
    await l.close();
    assert.equal(existsSync(join(dir, "git-logins")), false, "nothing is left as Filament stops");
  });

  test("a login turned down is asked of its host: one it no longer takes ends, with no other in its place, and one it still takes stands", async (t) => {
    const dir = folderOf(t);
    const people = { ...PEOPLE };
    const { l, store } = logins(t, dir, { people });
    await l.add({ host: "github.com", token: "ghp_mak_token_1" });
    await l.add({ host: "github.com", token: "ghp_studio_token" });
    t.after(gitLoginsFrom(l.env));
    const given = withGitLogins(/** @type {Record<string, string>} */ ({}));
    const reject = (/** @type {string} */ token) =>
      new Promise((resolve) => {
        execFile("git", ["credential", "reject"], { env: { ...process.env, ...given } }, () => resolve(0)).stdin?.end(`protocol=https\nhost=github.com\nusername=mak\npassword=${token}\n\n`);
      });
    await reject("ghp_mak_token_1");
    assert.equal(store.get().accounts[0].ended, null, "a repository it may not write to is no end of it");
    delete (/** @type {any} */ (people).ghp_mak_token_1);
    await reject("ghp_mak_token_1");
    assert.ok(store.get().accounts[0].ended);
    const no = await fill(given, ask("mak/tool"));
    assert.match(no.err, /github\.com no longer takes mak's login .*sign in again in Settings › Git accounts/);
    assert.doesNotMatch(no.out, /password/);
  });

  test("one picked that is gone: git and gh work as nobody there, and say why; at a host with no account gh is the person's own", async (t) => {
    const dir = folderOf(t);
    let says = { host: "github.com", path: "studio/crab", user: "", ssh: false, addresses: [], named: true };
    const { l, store } = logins(t, dir, { folder: async () => says });
    await l.add({ host: "github.com", token: "ghp_mak_token_1" });
    store.set({ picks: { "github.com/studio/crab": "github.com/gone" } });
    t.after(gitLoginsFrom(l.env));
    await l.env.ready("/x");
    const given = withGitLogins(/** @type {Record<string, string>} */ ({}), { cwd: "/x" });
    assert.match((await fill(given, ask("studio/crab.git"))).err, /the account picked for github\.com\/studio\/crab is not here any more/);
    const hosts = readFileSync(join(given.GH_CONFIG_DIR, "hosts.yml"), "utf8");
    assert.match(hosts, /user: "nobody"/);
    assert.doesNotMatch(hosts, /ghp_/);
    assert.match(String((await l.state("/x")).project?.why), /not here any more/);
    says = { ...says, host: "git.corp" };
    await l.env.ready("/y");
    assert.equal("GH_CONFIG_DIR" in withGitLogins({}, { cwd: "/y" }), false);
  });

  test("git's own login is found beside an account Filament has", async (t) => {
    const dir = folderOf(t);
    const { l } = logins(t, dir);
    await l.add({ host: "github.com", token: "ghp_mak_token_1" });
    t.after(gitLoginsFrom(l.env));
    writeFileSync(join(dir, "own.gitconfig"), '[credential]\n\thelper =\n\thelper = "!f() { echo username=own; echo password=gits-own-token; }; f"\n');
    const was = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = join(dir, "own.gitconfig");
    t.after(() => { if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = was; });
    assert.equal(await tokenHere({ how: "git", host: "github.com", login: "own" }), "gits-own-token");
  });

  test("an account added while a program runs reaches it, and the last one removed leaves git as it was", async (t) => {
    const dir = folderOf(t);
    const { l } = logins(t, dir);
    t.after(gitLoginsFrom(l.env));
    await l.add({ host: "github.com", token: "ghp_mak_token_1" });
    const given = withGitLogins(/** @type {Record<string, string>} */ ({}));
    await l.add({ host: "gitlab.com", token: "glpat-lab-token" });
    assert.match((await fill(given, ask("lab/x.git", "gitlab.com"))).out, /^password=glpat-lab-token$/m);
    await l.remove("github.com/mak");
    await l.remove("gitlab.com/mak");
    assert.deepEqual(withGitLogins({}), {});
    assert.equal(existsSync(join(dir, "git-logins")), false);
    const own = { ...process.env, ...given, HOME: dir, USERPROFILE: dir, GIT_CONFIG_NOSYSTEM: "1" };
    assert.throws(() => execFileSync("git", ["config", "--get-all", "credential.https://github.com.helper"], { env: own, stdio: "ignore" }), { status: 1 }, "a program that runs on asks git's own logins again");
  });

  test("a folder's repository and name: its account, a name only where git has none, and SSH's address read over https once asked", async (t) => {
    const dir = folderOf(t);
    const { l } = logins(t, dir);
    t.after(gitLoginsFrom(l.env));
    await l.add({ host: "github.com", token: "ghp_mak_token_1" });
    await l.add({ host: "github.com", token: "ghp_studio_token" });
    const repo = join(dir, "crab");
    mkdirSync(repo);
    const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
    git("init", "-q");
    git("remote", "add", "origin", "git@github.com:Studio/Crab.git");
    git("config", "user.email", "own@example.com");
    const s = await l.state(repo);
    assert.deepEqual([s.project?.key, s.project?.path, s.project?.ssh, s.project?.https, s.project?.account], ["github.com/studio/crab", "Studio/Crab", true, false, "github.com/mak-studio"]);
    assert.match(String(withGitLogins(/** @type {Record<string, string>} */ ({}), { cwd: repo }).GH_CONFIG_DIR), /mak-studio$/);
    assert.equal(withGitLogins(/** @type {Record<string, string>} */ ({}), { cwd: repo }).GIT_CONFIG_COUNT, "1", "the repository has a name of its own");
    await l.overHttps(repo, true);
    const url = execFileSync("git", ["remote", "get-url", "origin"], { cwd: repo, encoding: "utf8", env: { ...process.env, ...withGitLogins({}, { cwd: repo }) } }).trim();
    assert.equal(url, "https://github.com/Studio/Crab.git");
    assert.equal(git("remote", "get-url", "origin"), "git@github.com:Studio/Crab.git", "the repository's own config is as it was");
    await l.pick("github.com/studio/crab", "github.com/mak");
    assert.equal((await l.state(repo)).project?.account, "github.com/mak");
    await assert.rejects(l.pick("github.com/studio/crab", "gitlab.com/mak"), /not at this repository's host/);
    git("remote", "set-url", "origin", "git@github.com:Studio/Crab");
    assert.equal((await l.state(repo)).project?.https, false, "an address written since is another");
    await assert.rejects(l.overHttps(repo, true), /does not end in \.git/);
    await assert.rejects(l.overHttps(dir, true), /no repository of a host's/);
  });
  test("where git has no name to commit under, the account's is given, below every name set anywhere else", async (t) => {
    const dir = folderOf(t);
    const repo = join(dir, "repo");
    execFileSync("git", ["init", "-q", repo]);
    writeFileSync(join(dir, "system.gitconfig"), "[core]\n\tabbrev = 11\n");
    const { l } = logins(t, dir, { folder: async () => ({ host: "github.com", path: "studio/x", user: "", ssh: false, addresses: [], named: false }), here: { found: async () => [], token: async () => "", system: async () => [join(dir, "system.gitconfig").replaceAll("\\", "/")] } });
    await l.add({ host: "github.com", token: "ghp_studio_token" });
    await l.env.ready(repo);
    t.after(gitLoginsFrom(l.env));
    const env = { ...process.env, GIT_CONFIG_GLOBAL: join(dir, "none"), GIT_CONFIG_NOSYSTEM: "", ...withGitLogins({}, { cwd: repo }) };
    const says = (/** @type {string} */ key) => execFileSync("git", ["config", key], { cwd: repo, env, encoding: "utf8" }).trim();
    assert.deepEqual([says("user.name"), says("user.email"), says("core.abbrev")], ["mak-studio", "studio@example.com", "11"], "git's system settings stand beside it");
    execFileSync("git", ["config", "user.name", "Own"], { cwd: repo });
    assert.equal(says("user.name"), "Own");
    assert.equal("GIT_CONFIG_SYSTEM" in withGitLogins({}), false, "a program that serves many folders is given none");
    assert.ok(Array.isArray(await systemSettings()), "this git says where its system settings are");
  });
});

describe("what Filament starts has them", () => {
  /** An account at work for whatever this process starts. @param {import("node:test").TestContext} t */
  async function atWork(t) {
    const dir = folderOf(t);
    const { l, files } = logins(t, dir);
    await l.add({ host: "github.com", token: "ghp_mak_token_1" });
    t.after(gitLoginsFrom(l.env));
    const repo = join(dir, "repo");
    mkdirSync(repo);
    execFileSync("git", ["init", "-q", repo]);
    return { dir, l, files, repo };
  }
  const FILL = 'printf "protocol=https\\nhost=github.com\\npath=mak/tool.git\\n\\n" | git credential fill; echo "gh=$GH_CONFIG_DIR"';

  test("a command of the loop's: git answers, gh has its folder, and the login is no word a model reads; another person's agents' has none of it", async (t) => {
    const { files, repo } = await atWork(t);
    const out = String(await runHand("bash", { command: FILL }, { root: repo }));
    assert.match(out, /username=mak/);
    assert.match(out, /password=\[the git login of mak at github\.com hidden\]/);
    assert.ok(out.includes(`gh=${files.ghDir("github.com/mak")}`), out);
    assert.ok(!out.includes("ghp_mak_token_1"));
    for (const o of [{ pasted: false }, { gitLogins: false }]) {
      const theirs = String(await runHand("bash", { command: 'echo "gh=[$GH_CONFIG_DIR] git=[$GIT_CONFIG_COUNT]"' }, { root: repo, ...o }));
      assert.match(theirs, /gh=\[\] git=\[\]/, JSON.stringify(o));
    }
  });
  test("a hook follows the chat it runs for, and an MCP server is given none", async (t) => {
    const { dir, files, repo } = await atWork(t);
    const script = join(dir, "say.cjs");
    writeFileSync(script, "require('fs').writeFileSync(process.argv[2], String(process.env.GH_CONFIG_DIR ?? 'none'))");
    const said = join(dir, "said.txt");
    const doc = { hooks: [{ on: "turn-end", command: `"${NODE}" "${script}" "${said}"` }] };
    await createLoopHooks({ doc, cwd: repo })?.turnEnd(1, false);
    assert.equal(readFileSync(said, "utf8"), files.ghDir("github.com/mak"));
    await createLoopHooks({ doc, cwd: repo, gitLogins: false })?.turnEnd(1, false);
    assert.equal(readFileSync(said, "utf8"), "none");
    writeFileSync(said, "");
    await connectMcp({ name: "x", command: NODE, args: [script, said] }, { cwd: repo, timeoutMs: 20_000 }).then((c) => c.close(), () => {});
    assert.equal(readFileSync(said, "utf8"), "none");
  });
  test("a chat's command has them where the chat is the person's own, and not where it is a website's visitor's", () =>
    wireChat({ answer: (/** @type {any} */ body, /** @type {number} */ n) => (n % 2 ? reply([use(`c${n}`, "bash", { command: 'echo "gh=[$GH_CONFIG_DIR]"' })], "tool_use") : reply([text("Done.")])) }, async (chat) => {
      const takeBack = gitLoginsFrom({ given: () => ({ settings: [], vars: { GH_CONFIG_DIR: "/gh" } }), ready: async () => {} });
      try {
        const said = async () => /gh=\[[^\]]*\]/.exec(JSON.stringify((await chat.send("run it")).messages.at(-1)))?.[0];
        assert.equal(await said(), "gh=[/gh]");
        chat.archive.mergeMeta(chat.id, { visitor: "ana" });
        assert.equal(await said(), "gh=[]");
      } finally {
        takeBack();
      }
    }));
  test("what another machine lent is hidden in what a command says too", async (t) => {
    const lent = { ...STUDIO, id: "github.com/mak-studio", lent: { id: "m1", name: "Mac" } };
    const { l } = logins(t, folderOf(t), { lent: { accounts: () => [lent], login: async () => ({ username: "mak-studio", password: "ghp_lent_by_the_mac" }) } });
    await l.lentChanged();
    t.after(gitLoginsFrom(l.env));
    await l.login({ host: "github.com", path: "studio/x" });
    assert.ok(Object.values(l.env.hidden()).includes("ghp_lent_by_the_mac"));
  });

  test("Filament's own git, and a coding agent's process; Codex's are said in each thread, one by one on Windows", async (t) => {
    const { dir, l, files, repo } = await atWork(t);
    execFileSync("git", ["remote", "add", "origin", "git@github.com:mak/tool.git"], { cwd: repo });
    await l.overHttps(repo, true);
    assert.equal((await git(["ls-remote", "--get-url", "origin"], { cwd: repo })).out.trim(), "https://github.com/mak/tool.git");
    assert.equal((await git(["remote", "get-url", "origin"], { cwd: repo })).out.trim(), "git@github.com:mak/tool.git");
    const say = "require('fs').writeFileSync(process.argv[1], JSON.stringify([process.env.GH_CONFIG_DIR, process.env.GIT_CONFIG_COUNT]))";
    const ran = async (/** @type {any} */ o) => {
      const file = join(dir, "said.json");
      const p = new RpcProcess({ command: NODE, args: ["-e", say, file], cwd: dir, ...o });
      p.start();
      await new Promise((r) => p.child?.on("exit", r));
      return JSON.parse(readFileSync(file, "utf8"));
    };
    assert.deepEqual(await ran({}), [files.ghDir("github.com/mak"), "1"]);
    assert.deepEqual(await ran({ pasted: false }), [null, null]);
    assert.deepEqual(await ran({ gitLogins: false }), [null, null]);
    const up = { id: "cx", acp: { env: {} } };
    await l.env.ready(repo);
    const thread = (/** @type {any} */ o) => /** @type {Record<string, string>} */ (Object.fromEntries(Object.entries(gitSettings(up, repo, o)).map(([k, v]) => [k.replace("shell_environment_policy.set.", ""), v])));
    const mac = thread({ platform: "darwin" });
    assert.equal(mac.GIT_CONFIG_VALUE_0, files.settingsFile);
    assert.equal(mac.GH_CONFIG_DIR, files.ghDir("github.com/mak"));
    const win = thread({ platform: "win32" });
    const said = Object.keys(win).filter((k) => k.startsWith("GIT_CONFIG_KEY_")).map((k) => win[k]);
    assert.ok(said.includes("credential.https://github.com.helper") && said.includes("safe.directory") && !said.includes("include.path"), said.join(" "));
    t.after(gitLoginsFrom({ ...l.env, given: () => ({ settings: [], vars: { GIT_CONFIG_SYSTEM: "/names/a", GH_CONFIG_DIR: "/gh" } }) }));
    assert.deepEqual([thread({ platform: "win32" }).GIT_CONFIG_SYSTEM, thread({ platform: "darwin" }).GIT_CONFIG_SYSTEM], [undefined, "/names/a"], "its Windows sandbox's user may not read the file");
    assert.deepEqual(thread({ platform: "darwin", own: false }), {});
  });

  test("another of the person's own machines' agents are given them; another person's, a rented server's, and one let in no more are not", () => {
    /** @type {Record<string, any>} */
    const kept = {
      own: { scope: "agent", grants: { agents: true }, member: "m-own" }, rented: { scope: "agent", grants: { agents: true }, member: "m-rent" },
      blocked: { scope: "agent", grants: { agents: true }, member: "m-gone" }, friend: { scope: "agent", grants: { agents: true, full: true } },
      off: { scope: "agent", grants: { agents: false }, member: "m-own" }, revoked: { scope: "agent", grants: { agents: true }, member: "m-own", revokedAt: 1 },
      phone: { scope: "full", grants: { agents: true }, member: "m-own" },
    };
    /** @type {Record<string, any>} */
    const members = { "m-own": { role: "own", blocked: false }, "m-rent": { role: "rented", blocked: false }, "m-gone": { role: "own", blocked: true } };
    const own = Object.keys(kept).filter((id) => ownAgents(/** @type {any} */ ({ get: (/** @type {string} */ i) => kept[i] ?? null }), id, (m) => members[m] ?? null));
    assert.deepEqual(own, ["own"]);
    assert.equal(ownAgents(/** @type {any} */ ({ get: () => null }), "(unread)", () => null), false);
  });
});

describe("accounts come in", () => {
  test("a token is its host's to say whose; a narrow one says what it lacks; one refused is not kept", async (t) => {
    const { l } = logins(t, folderOf(t));
    const a = await l.add({ host: "github.com", token: "ghp_mak_token_1" });
    assert.deepEqual([a.login, a.email, a.owners, a.first], ["mak", "7+mak@users.noreply.github.com", ["tools"], true]);
    assert.equal("token" in a, false);
    await l.add({ host: "github.com", token: "ghp_studio_token" });
    const s = await l.state();
    assert.deepEqual(s.accounts.map((x) => [x.login, !!x.first, /lacks the "repo" scope/.test(x.lacks)]), [["mak", true, false], ["mak-studio", false, true]]);
    assert.doesNotMatch(JSON.stringify(s), /ghp_/);
    await assert.rejects(l.add({ host: "github.com", token: "ghp_nobodys_token" }), HostError);
    await assert.rejects(l.add({ host: "github.com", token: "two words here" }), /no token/);
    await assert.rejects(l.add({ host: "not a host", token: "ghp_mak_token_1" }), /Type the host/);
    assert.equal((await l.state()).accounts.length, 2);
    await assert.rejects(l.add({ host: "github.com", token: "ghp_studio_token", as: "github.com/mak" }), /That login is mak-studio's, not mak's/);
    assert.equal((await l.add({ host: "github.com", token: "ghp_mak_token_1", as: "github.com/mak" })).login, "mak");
  });
  test("signed in again while its host was asked: the new login stands, whatever is said of the old one", async (t) => {
    const clock = 1_000_000;
    /** @type {any} */
    let of = null;
    const again = () => of.store.set({ accounts: of.store.get().accounts.map((/** @type {any} */ a) => ({ ...a, token: "ghp_mak_token_9", refreshToken: undefined, expiresAt: undefined })) });
    for (const says of [{ access_token: "ghp_mak_token_2", expires_in: 28_800, refresh_token: "ghr_two" }, { error: "bad_refresh_token" }]) {
      of = logins(t, folderOf(t), { clientId: "c", now: () => clock, people: { ...PEOPLE, "/login/oauth/access_token": () => (again(), says) } });
      await of.l.add({ host: "github.com", token: "ghp_mak_token_1" });
      of.store.set({ accounts: of.store.get().accounts.map((/** @type {any} */ a) => ({ ...a, refreshToken: "ghr_one", expiresAt: clock + 1000 })) });
      assert.equal(/** @type {any} */ (await of.l.login({ host: "github.com", path: "mak/x" })).password, "ghp_mak_token_9");
      assert.deepEqual([of.store.get().accounts[0].token, of.store.get().accounts[0].ended], ["ghp_mak_token_9", null]);
    }
  });
  test("a login of this computer is taken with its token, and offered no more", async (t) => {
    const found = [{ how: /** @type {const} */ ("gh"), host: "github.com", login: "mak" }];
    const { l } = logins(t, folderOf(t), { here: { found: async () => found, token: async () => "ghp_mak_token_1" } });
    assert.deepEqual(await l.found(), found);
    await l.take(found[0]);
    assert.deepEqual(await l.found(), []);
  });
  test("no redirect is followed with a token, and no other host is asked", async (t) => {
    /** @type {any[]} */
    const asked = [];
    const { l } = logins(t, folderOf(t), { asked });
    await l.add({ host: "gitlab.example.com", kind: "gitlab", token: "glpat-lab-token" });
    assert.ok(asked.every((x) => x.redirect === "manual" && new URL(x.url).host === "gitlab.example.com" && new URL(x.url).protocol === "https:"));
  });

  test("GitHub's own page: the code shown, waited on, slowed down as asked, then the account; its login is made anew once, before it runs out", async (t) => {
    let clock = 1_000_000;
    /** @type {(() => void)[]} */
    const due = [];
    const said = [{ error: "authorization_pending" }, { error: "slow_down", interval: 10 }, { access_token: "ghp_mak_token_1", expires_in: 28_800, refresh_token: "ghr_one", refresh_token_expires_in: 15_897_600, scope: "repo" }];
    /** @type {any[]} */
    const renewals = [];
    /** @type {any[]} */
    const waits = [];
    const people = {
      ...PEOPLE,
      "ghp_mak_token_2": PEOPLE["ghp_mak_token_1"],
      "/login/device/code": (/** @type {any} */ f) => (assert.match(f.scope, /\brepo\b.*\boffline_access\b/), { device_code: "d1", user_code: "ABCD-1234", interval: 5, expires_in: 900 }),
      "/login/oauth/access_token": (/** @type {any} */ f) => (f.grant_type === "refresh_token" ? (renewals.push(f), { access_token: "ghp_mak_token_2", expires_in: 28_800, refresh_token: "ghr_two", refresh_token_expires_in: 15_897_600 }) : said.shift()),
    };
    const { l, store } = logins(t, folderOf(t), { people, clientId: "Iv1.test", now: () => clock, later: (/** @type {any} */ fn, /** @type {number} */ ms) => (waits.push(ms), due.push(fn)), stop: () => {} });
    const s = await l.signIn();
    assert.deepEqual([s?.code, s?.url, s?.state], ["ABCD-1234", "https://github.com/login/device", "waiting"]);
    for (let i = 0; i < 3; i++) await due.shift()?.();
    assert.deepEqual(waits.slice(0, 3), [5000, 5000, 15_000]);
    assert.deepEqual([(await l.state()).signing?.state, (await l.state()).signing?.words], ["done", "Signed in as mak."]);
    assert.deepEqual([store.get().accounts[0].how, store.get().accounts[0].refreshToken], ["oauth", "ghr_one"]);
    clock += 7.5 * 3_600_000;
    const got = await Promise.all([l.login({ host: "github.com", path: "mak/x" }), l.login({ host: "github.com", path: "mak/y" })]);
    assert.deepEqual(got.map((g) => /** @type {any} */ (g).password), ["ghp_mak_token_2", "ghp_mak_token_2"]);
    assert.equal(renewals.length, 1, "a refresh token is spent once: two asks wait on one renewal");
    assert.equal(renewals[0].client_secret, undefined);
    assert.equal(store.get().accounts[0].refreshToken, "ghr_two");
  });
});
