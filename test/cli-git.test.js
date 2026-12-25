// @ts-check
// `filament git …` over real Filaments (helpers/two-machines.js) and a stand-in for GitHub and GitLab: an account added
// by a token typed as stars or piped in, by a login the computer has, and on GitHub's own page; the one a folder's
// repository uses; what the other machines are lent; and no token said back.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { PassThrough, Readable } from "node:stream";
import { runCli } from "../src/cli/main.js";
import { EXIT } from "../src/cli/client.js";
import { startMachine } from "./helpers/two-machines.js";
import { scratchDir } from "./helpers/scratch.js";
import { removeDirs, until } from "./helpers/wait.js";

/** Whose each token is. @type {Record<string, any>} */
const PEOPLE = { ghp_mak_one: { id: 7, login: "mak", name: "MAK" }, ghp_studio: { id: 8, login: "mak-studio", name: "Studio" }, ghu_by_page: { id: 9, login: "mak-page", name: "Page" }, "glpat-mak-one": { id: 3, username: "mak", name: "MAK" } };
/** What GitHub's sign-in page has said so far: null while the code is not typed. @type {any} */
let typed = null;
const json = (/** @type {any} */ x, status = 200) => new Response(JSON.stringify(x), { status, headers: { "x-oauth-scopes": "repo, read:org, workflow, gist" } });
const hosts = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o) => {
  const at = new URL(url).pathname;
  if (at === "/login/device/code") return json({ device_code: "d1", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 0.05 });
  if (at === "/login/oauth/access_token") return json(typed ?? { error: "authorization_pending" });
  const who = PEOPLE[String(o.headers.authorization || "").replace("Bearer ", "")];
  if (!who) return json({}, 401);
  return json(at.endsWith("/user") ? who : who.login === "mak-studio" ? [{ login: "Studio" }] : []);
});
const HERE = [{ how: /** @type {const} */ ("git"), host: "github.com", login: "mak" }, { how: /** @type {const} */ ("gh"), host: "github.com", login: "mak" }, { how: /** @type {const} */ ("gh"), host: "github.com", login: "mak-studio" }];

/** @type {Awaited<ReturnType<typeof startMachine>>} */
let pc;
const folder = scratchDir("cli-git-");
before(async () => {
  execFileSync("git", ["init", "-q", folder]);
  execFileSync("git", ["-C", folder, "remote", "add", "origin", "git@github.com:Studio/crab.git"]);
  pc = await startMachine({ name: "PC", configure: (/** @type {any} */ cfg) => { cfg.agentLoop = { ...cfg.agentLoop, roots: [folder] }; }, overrides: { gitHostFetch: hosts, githubClientId: "Iv1.standin", gitLoginsHere: { found: async () => HERE, token: async (/** @type {any} */ of) => (of.login === "mak-studio" ? "ghp_studio" : "ghp_mak_one") } } });
});
after(async () => {
  await pc.stop();
  await removeDirs(folder);
});

/** @param {string} key  what a person types at each question @returns {any} */
const terminal = (key) => {
  const input = /** @type {any} */ (new PassThrough());
  input.setRawMode = () => {};
  const output = new PassThrough();
  output.on("data", (c) => void (/: $/.test(String(c)) && setImmediate(() => input.write(`${key}\n`))));
  return { input, output, tty: true };
};
/** @param {any} term @param {string[]} argv */
const runAt = async (term, argv) => {
  /** @type {string[]} */
  const said = [];
  /** @type {string[]} */
  const err = [];
  const code = await runCli(argv, { dataDir: pc.dataDir, term, out: (s) => void said.push(s), err: (s) => void err.push(s), write: (s) => void said.push(s) });
  assert.doesNotMatch([...said, ...err].join("\n"), /ghp_|glpat-|ghu_/, "no login is said");
  return { code, text: [...said, ...err].join("\n"), get json() { return JSON.parse(said.join("\n")); } };
};
/** As an agent or a script runs it, `piped` on its stdin. @param {string} piped @param {...string} argv */
const pipe = (piped, ...argv) => runAt({ input: Readable.from(piped ? [piped] : []), output: new PassThrough(), tty: false }, argv);
/** @param {...string} argv */
const run = (...argv) => pipe("", ...argv);

test("an account is added by a token typed as stars or piped in, never by one on the command line; one its host refuses is said", async () => {
  assert.match((await run("git")).text, /^No git account yet: `filament git add` adds one/);
  const word = await run("git", "add", "github.com", "a-token-typed-here");
  assert.deepEqual([word.code, /never typed on the command line.*Nothing was added/.test(word.text)], [EXIT.usage, true], word.text);
  assert.equal((await run("git", "add")).code, EXIT.needsPerson);
  const no = await pipe("ghp_nobody_has", "git", "add", "--key-stdin");
  assert.deepEqual([no.code, /github\.com does not take this login|api\.github\.com does not take this login/.test(no.text)], [EXIT.failed, true], no.text);
  const yes = await runAt(terminal("ghp_mak_one"), ["git", "add"]);
  assert.deepEqual([yes.code, yes.text], [EXIT.ok, "mak at github.com is added: git, gh and pull requests use it in what Filament starts."]);
  assert.match((await pipe("glpat-mak-one\n", "git", "add", "git.example.com", "--key-stdin")).text, /^mak at git\.example\.com is added/);
  const both = await run("git", "check", "mak");
  assert.deepEqual([both.code, both.text], [EXIT.usage, 'filament git: 2 accounts are "mak": name one by its host (github.com/mak, git.example.com/mak)']);
  assert.match((await run("git", "remove", "git.example.com/mak")).text, /^mak at git\.example\.com is removed: Filament forgot its login\./);
});

test("a login the computer has is taken by its name, and one is signed in on GitHub's page by the code it says", async () => {
  assert.match((await run("git", "found")).text, /mak-studio\s+github\.com\s+gh's\n+filament git add github\.com mak-studio --here takes one\./);
  assert.match((await run("git", "add", "gitlab.com", "--here")).text, /gh and git have no login at gitlab\.com/);
  assert.match((await run("git", "add", "--here", "github.com", "mak-studio")).text, /^mak-studio at github\.com is added/);
  setTimeout(() => (typed = { access_token: "ghu_by_page", scope: "repo,read:org" }), 300);
  const page = await run("git", "add", "--sign-in");
  assert.deepEqual([page.code, page.text], [EXIT.ok, "Signed in as mak-page.\nOpen https://github.com/login/device and type ABCD-1234"]);
  assert.match((await run("git", "remove", "mak-page")).text, /is removed/);
  typed = null;
  const left = run("git", "add", "--sign-in");
  await until(async () => (await (await pc.api("/api/git-accounts")).json()).signing?.state === "waiting", "the sign-in waits");
  // Ctrl+C, as the command hears it.
  /** @type {any} */ (process.listeners("SIGINT").at(-1))();
  assert.equal((await left).code, EXIT.interrupted);
  assert.equal((await (await pc.api("/api/git-accounts")).json()).signing, null, "the code it showed is waited on no more");
});

test("the list says what each is used for and which this folder's repository uses, picked by hand, over https, or by its owner again", async () => {
  await run("git", "label", "mak-studio", "Work", "things");
  const all = await run("git", "--folder", folder);
  assert.match(all.text, /mak +github\.com +github\.com, where no other account is the owner's +default/);
  assert.match(all.text, /mak-studio +github\.com +repositories of studio +Work things/);
  assert.match(all.text, /github\.com\/Studio\/crab uses mak-studio \(by its owner\); push and pull go by SSH/i);
  assert.match((await run("git", "use", "mak", "--folder", folder)).text, /uses mak \(picked for it alone\)/);
  assert.equal((await run("git", "--folder", folder, "--json")).json.project.picked, "github.com/mak");
  assert.match((await run("git", "use", "--by-owner", "--folder", folder)).text, /uses mak-studio \(by its owner\)/);
  assert.match((await run("git", "https", "on", "--folder", folder)).text, /goes over https with your account there/);
  assert.doesNotMatch((await run("git", "--folder", folder)).text, /by SSH/);
  assert.equal((await run("git", "https", "--folder", folder)).code, EXIT.usage);
  assert.match((await run("git", "--folder", "")).text, /--folder takes a folder's path/);
  const none = await run("git", "use", "mak", "--folder", pc.dataDir);
  assert.deepEqual([none.code, /is no repository of GitHub's or GitLab's that Filament may read/.test(none.text)], [EXIT.usage, true], none.text);
  assert.match((await run("git", "default", "work", "things")).text, /^mak-studio is the default at github\.com/);
  assert.match((await run("git", "check", "mak-studio")).text, /^mak-studio is signed in at github\.com\.\nIt reads studio\./);
  assert.equal((await run("git", "check", "nobody")).code, EXIT.usage);
});

test("lending: on or off for all, or a machine by its name", async () => {
  assert.match((await run("git", "lend", "off")).text, /^None of your other machines is given a login of these any more/);
  assert.equal((await run("git", "--json")).json.lend, false);
  assert.match((await run("git", "lend", "on")).text, /^Your other machines may ask for these logins/);
  const no = await run("git", "lend", "Mac", "off");
  assert.deepEqual([no.code, no.text], [EXIT.usage, "filament git: you have added no other machine (filament machines add)"]);
  assert.equal((await run("git", "lend")).code, EXIT.usage);
});
