// @ts-check
// Git accounts lent between the person's own machines (Settings › Git accounts), between real Filaments
// (helpers/two-machines.js) against a stand-in for GitHub: the real git on one is answered with the other's login, asked
// for each time; one no longer lent to, and a server they rent, get none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pairMachines, startMachine } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { enterAt } from "../src/services/group/entry.js";
import { settingsEnv } from "../src/core/git-logins.js";
import { accountSaid, createGitLending } from "../src/app/git-lending.js";

/** @typedef {Awaited<ReturnType<typeof startMachine>>} Machine */
/** Whose each token is, at GitHub. @type {Record<string, any>} */
const PEOPLE = { ghp_mak_one: { id: 7, login: "mak", name: "MAK" }, ghp_mak_two: { id: 7, login: "mak", name: "MAK" }, ghp_studio: { id: 8, login: "mak-studio", name: "Studio" } };
const github = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o) => {
  const who = PEOPLE[String(o.headers.authorization || "").replace("Bearer ", "")];
  if (!who) return new Response("{}", { status: 401 });
  return new Response(JSON.stringify(new URL(url).pathname.endsWith("/user") ? who : who.login === "mak-studio" ? [{ login: "Studio" }] : []), { status: 200, headers: { "x-oauth-scopes": "repo" } });
});
/** @param {string[]} names @returns {Promise<Machine[]>} */
const start = (...names) =>
  Promise.all(
    names.map(async (name) => {
      const at = { ways: /** @type {any[]} */ ([]) };
      const m = await startMachine({ name, overrides: { groupWays: () => at.ways, groupMs: 60_000, gitHostFetch: github, gitLoginsHere: { found: async () => [], token: async () => "" } } });
      at.ways = [{ url: m.far, fingerprint: m.lan.fingerprint }];
      m.app.groupKeeper.look();
      return m;
    }),
  );
/** @param {Machine} m @param {string} method @param {string} path @param {any} [body] */
const call = async (m, method, path, body) => {
  const r = await m.api(`/api${path}`, { method, ...(body === undefined ? {} : { body }) });
  const said = await r.json();
  assert.equal(r.status, 200, JSON.stringify(said));
  return said;
};
/** @param {Machine} a @param {Machine} b @param {"own" | "rented"} [role] */
async function add(a, b, role = "own") {
  const pairing = await pairMachines(a, b);
  const there = await (await pairing.ask("/api/group")).json();
  const who = await call(a, "POST", "/group/introduction", role === "rented" ? { to: there.mark } : {});
  const joined = await (await pairing.ask("/api/group/join", { method: "POST", headers: { "content-type": "application/json", "x-filament-ui": "1" }, body: JSON.stringify({ who, as: role }) })).json();
  await call(a, "POST", "/group/machines", { who: joined.who, role });
}
/** The real git on `m` asking for a login, as in a program its Filament started. @param {Machine} m @param {string} path @returns {Promise<{ password: string, words: string }>} */
const asks = (m, path) =>
  new Promise((done) => {
    const given = m.app.gitLogins.env.given(null);
    const child = execFile("git", ["credential", "fill"], { env: { ...process.env, ...settingsEnv({}, given?.settings ?? []), GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "" }, timeout: 20_000 }, (_e, out, err) =>
      done({ password: /^password=(.*)$/m.exec(out)?.[1] ?? "", words: err }));
    child.stdin?.end(`protocol=https\nhost=github.com\npath=${path}\n\n`);
  });
/** @param {Machine} m */
const logins = async (m) => (await call(m, "GET", "/git-accounts")).accounts.map((/** @type {any} */ x) => `${x.login}${x.lent ? ` from ${x.lent.name}` : ""}`).join(", ");

test("git on one of the person's machines is answered by the other, each time, until it is lent to no more; a rented server gets none", async () => {
  const [pc, mac, server] = await start("PC", "Mac", "Server");
  try {
    await call(pc, "POST", "/git-accounts", { host: "github.com", token: "ghp_mak_one" });
    await call(pc, "POST", "/git-accounts", { host: "github.com", token: "ghp_studio" });
    await add(pc, mac);
    await add(pc, server, "rented");
    await until(async () => (await logins(mac)) === "mak from PC, mak-studio from PC", "the Mac hears whose accounts the PC has");
    assert.equal(await logins(server), "");
    const seen = await call(mac, "GET", "/git-accounts");
    assert.ok(!JSON.stringify(seen).includes("ghp_"), "no login is said");

    // The repository's owner says which, as on the PC.
    assert.equal((await asks(mac, "studio/crab.git")).password, "ghp_studio");
    assert.equal((await asks(mac, "mak/tool.git")).password, "ghp_mak_one");
    const used = (await call(pc, "GET", "/git-accounts")).machines;
    assert.deepEqual(used.map((/** @type {any} */ m) => [m.name, m.lent, m.used?.repo, m.used?.account]), [["Mac", true, "mak/tool", "github.com/mak"]]);

    // gh there works by the file its Filament keeps, made anew where the account is signed in again on the PC.
    const hosts = () => readFileSync(join(String(mac.app.gitLogins.env.given(null)?.vars.GH_CONFIG_DIR), "hosts.yml"), "utf8");
    await until(() => hosts().includes("ghp_mak_one"), "gh's file on the Mac");
    await call(pc, "POST", "/git-accounts", { host: "github.com", token: "ghp_mak_two" });
    await until(() => hosts().includes("ghp_mak_two") && !hosts().includes("ghp_mak_one"), "gh's file made anew");
    assert.equal((await asks(mac, "mak/tool.git")).password, "ghp_mak_two");

    // By its key at the PC's address, a rented server is told no.
    const there = await enterAt(pc.far, pc.app.group.key(), { group: server.app.group, body: { gitLogin: { host: "github.com", path: "mak/tool", account: "github.com/mak" } }, fetchImpl: pinnedFetch(pc.lan.fingerprint) });
    assert.deepEqual(there.git, { why: "none is lent to a server you rent" });

    // Off, the PC gives none, and git says whose it was.
    pc.relay.down(true);
    const off = await asks(mac, "mak/tool.git");
    assert.equal(off.password, "");
    assert.match(off.words, /mak at github\.com is lent by PC, which gave no login/);
    pc.relay.down(false);

    // No longer lent to the Mac: its list empties, and what it still asks for is refused.
    const mark = used[0].mark;
    await call(pc, "PUT", "/git-accounts/lend", { machine: mark, may: false });
    await until(async () => (await logins(mac)) === "", "the Mac hears it is lent to no more");
    assert.equal(mac.app.gitLogins.env.given(null), null);
    assert.deepEqual(await mac.app.groupKeeper.gitLogin((await call(mac, "GET", "/group")).machines.find((/** @type {any} */ m) => m.name === "PC").mark, { host: "github.com", path: "", account: "github.com/mak" }), { why: "it lends its git accounts to this machine no more" });
  } finally {
    await Promise.all([pc, mac, server].map((m) => m.stop()));
  }
});

test("whose accounts each lends is remembered, an ended one as ended, and one asleep is asked last", async () => {
  const mak = { kind: "github", host: "github.com", login: "mak", name: "MAK", email: "m@x", owners: [], first: true };
  /** @type {any} */
  let kept = {};
  /** @type {string[]} */
  const asked = [];
  let awake = "m2";
  const gives = { username: "mak", password: "ghp_mak_one" };
  const make = (/** @type {any} */ heard) => createGitLending({ member: (mark) => (mark === "gone" ? null : { role: "own", card: { name: mark } }), awake: (mark) => mark === awake, ask: async (mark) => (asked.push(mark), gives), changed: () => {}, heard, keep: (h) => void (kept = h) });
  let l = make({});
  l.heard("m2", [mak]);
  l.heard("m1", [{ ...mak, ended: { at: 5, why: "it was revoked" } }]);
  assert.deepEqual(l.accounts().map((a) => [a.id, a.lent?.id, !!a.ended]), [["github.com/mak", "m2", false]], "from one whose login stands");
  // Filament started again, before any of them has answered.
  l = make({ ...kept, gone: [mak] });
  assert.deepEqual(l.accounts().map((a) => a.lent?.id), ["m2"]);
  l.look();
  assert.deepEqual(Object.keys(kept).sort(), ["m1", "m2"], "one no longer the person's is forgotten");
  l.heard("m1", [mak]);
  awake = "m2";
  await l.login(l.accounts()[0], { host: "github.com", repo: "a/b" });
  assert.deepEqual(asked, ["m2"]);
  l.heard("m2", [{ ...mak, ended: { at: 5, why: "it was revoked" } }]);
  l.heard("m1", [{ ...mak, ended: { at: 5, why: "it was revoked" } }]);
  assert.deepEqual(l.accounts().map((a) => a.ended?.why), ["it was revoked"], "ended everywhere, it stands as ended, so no other answers in its place");
});

test("what another machine says of an account is held to what git's and gh's files take", () => {
  assert.equal(accountSaid({ kind: "github", host: 'github.com"]\n[core', login: "mak" }), null);
  assert.equal(accountSaid({ kind: "github", host: "github.com", login: "mak\nhelper = x" }), null);
  assert.equal(accountSaid({ kind: "svn", host: "github.com", login: "mak" }), null);
  assert.deepEqual(accountSaid({ id: "other", kind: "github", host: "GitHub.com", login: "Mak", name: "M\nA", email: "m@x", owners: ["Studio", 3], token: "ghp_x" }), { id: "github.com/mak", kind: "github", host: "github.com", login: "Mak", name: "M A", email: "m@x", owners: ["studio"], first: false });
});
