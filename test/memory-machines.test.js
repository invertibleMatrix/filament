// @ts-check
// Three Filaments, two of them the person's own and one a server they rent: a memory of one is the other's by itself,
// over the way the person's machines enter one another, each repository's to the same repository's; the server is told
// nothing, though it asks; and the switch keeps a machine's to itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pairMachines, startMachine } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { enterAt } from "../src/services/group/entry.js";
import { addressOf, createProjectNames } from "../src/app/project-names.js";
import { mergeKey } from "../src/ui/rules/family.js";

/** @typedef {Awaited<ReturnType<typeof startMachine>>} Machine */
/** @param {string[]} names @returns {Promise<Machine[]>} */
const start = (...names) =>
  Promise.all(
    names.map(async (name) => {
      const at = { ways: /** @type {any[]} */ ([]) };
      const m = await startMachine({ name, memory: true, overrides: { groupWays: () => at.ways, groupMs: 60_000, memorySyncMs: 50 } });
      at.ways = [{ url: m.far, fingerprint: m.lan.fingerprint }];
      m.app.groupKeeper.look();
      return m;
    }),
  );
/** @param {Machine} m */
const kept = (m) => /** @type {import("../src/services/memory/archive.js").Archive} */ (m.app.memory.archive);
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
/** A clone of \`url\` in a folder of the machine's, and the project it is there. @param {Machine} m @param {string} name @param {string} url @returns {string} */
const clone = (m, name, url) => {
  const cwd = join(m.dataDir, name);
  mkdirSync(cwd);
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { cwd, stdio: "ignore" });
  git("init", "-q");
  if (url) git("remote", "add", "origin", url);
  return String(kept(m).ensureProject(cwd, { name }).id);
};
/** @param {Machine} m @param {string | null} project @param {string} text @param {string} [origin] */
const learn = (m, project, text, origin = "learner") => kept(m).items.add({ projectId: project, kind: "rule", text, origin }).id;
/** @param {Machine} m @returns {any[]} */
const standing = (m) => kept(m).items.list({ limit: 99 }).filter((/** @type {any} */ i) => i.status !== "dismissed");
const texts = (/** @type {Machine} */ m) => standing(m).map((i) => i.text).sort().join(", ");

test("a memory learned on one of the person's machines is the other's by itself; a rented server gets none; off, a machine keeps its own", async () => {
  const [pc, mac, server] = await start("PC", "Mac", "Server");
  try {
    const game = clone(pc, "game", "git@github.com:mak/crab.git");
    const crab = clone(mac, "crab", "https://github.com/Mak/Crab");
    const serversOwn = clone(server, "crab", "https://github.com/mak/crab");
    const id = learn(pc, game, "the crab has eight legs");
    learn(pc, null, "never push on a Friday", "person");
    learn(pc, clone(pc, "secret", ""), "of a folder the Mac has not");
    await add(pc, mac);
    await add(pc, server, "rented");
    await until(() => texts(mac) === "never push on a Friday, the crab has eight legs", "the Mac knows what the PC does");
    const there = standing(mac).find((i) => /eight/.test(i.text));
    assert.equal(there.project_id, crab, "of the same repository, whatever its folder and its address's form");

    // Changed on either, it is so on both; with no word but the machines' own.
    await call(mac, "POST", `/memory/items/i${there.id}/status`, { status: "dismissed", reason: "ten, really" }).catch(() => kept(mac).items.setStatus(there.id, "dismissed", { by: "owner", reason: "ten, really" }));
    await until(() => kept(pc).items.get(id).status === "dismissed", "the PC hears it is retired");
    assert.equal(kept(pc).items.get(id).invalid_reason, "ten, really");
    const mine = (await call(pc, "GET", "/group")).machines;
    await until(async () => (await call(pc, "GET", "/group")).machines.find((/** @type {any} */ m) => m.name === "Mac").memories.at > 0, "how it stands is said");
    assert.equal(mine.find((/** @type {any} */ m) => m.name === "Server").memories, undefined);
    await pc.app.groupKeeper.run();
    const its = (await call(server, "GET", "/group")).machines.find((/** @type {any} */ m) => m.name === "PC");
    assert.deepEqual([its.role, its.memories], ["own", undefined], "a server the person rents says of none that they share");
    assert.deepEqual([(await call(pc, "GET", "/group")).memories, (await call(server, "GET", "/group")).memories], [{ kept: "", shared: true }, undefined]);
    assert.match((await call(pc, "GET", `/space/${game}/goes`)).kept, /^Your other machines keep what they learned in it/);
    assert.equal((await call(server, "GET", `/space/${serversOwn}/goes`)).kept, "");

    // The rented server, by its own key, asks as one of the person's own would.
    assert.equal(texts(server), "");
    const asked = await enterAt(pc.far, pc.app.group.key(), { group: server.app.group, body: { asks: "memory", q: { list: true } }, fetchImpl: pinnedFetch(pc.lan.fingerprint) });
    assert.deepEqual(asked.says, { off: true, why: "nothing is shared with a server you rent" });
    assert.ok(!("memory" in asked), "nor is it told where they stand");

    // Kept to itself, the Mac says nothing and takes nothing, till it is on again.
    await call(mac, "PATCH", "/config/fields", { set: { "server.same.memories": false } });
    learn(mac, null, "only the Mac's");
    learn(pc, null, "said meanwhile");
    await pc.app.groupKeeper.run();
    await pc.app.memorySync.catchUp();
    assert.equal(texts(pc).includes("only the Mac's"), false);
    assert.equal(texts(mac).includes("said meanwhile"), false);
    await call(mac, "PATCH", "/config/fields", { set: { "server.same.memories": true } });
    await until(() => texts(pc).includes("only the Mac's") && texts(mac).includes("said meanwhile"), "on again, each hears the other");
  } finally {
    await Promise.all([pc, mac, server].map((m) => m.stop()));
  }
});

test("a project is known by its repository's address and its place in it; one with no remote by its first commit; one that is not there by nothing", async () => {
  for (const url of ["git@github.com:mak/crab.git", "https://x@github.com/Mak/Crab", "/srv/git/crab", "C:\\repos\\crab", "file:///srv/crab", "../crab", "https://github.com"])
    assert.equal(addressOf(url), mergeKey((await import("../src/adapters/git/inspect.js")).remoteKey(url)), `the left bar's rule: ${url}`);
  for (const url of ["http://localhost:3000/mak/crab", "git@127.0.0.1:mak/crab.git"]) assert.equal(addressOf(url), null, `a server on this computer is another one on each: ${url}`);
  const [m] = await start("PC");
  try {
    clone(m, "game", "git@github.com:mak/crab.git");
    mkdirSync(join(m.dataDir, "game", "Tools", "Level"), { recursive: true });
    clone(m, "bare", "");
    execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-q", "--allow-empty", "-m", "first"], { cwd: join(m.dataDir, "bare") });
    mkdirSync(join(m.dataDir, "plain"));
    const names = await createProjectNames().of(["game", "game/Tools/Level", "bare", "plain", "gone"].map((p) => ({ id: p, cwd: join(m.dataDir, p) })), (id) => (id === "plain" ? ["n1"] : []));
    assert.deepEqual(names.get("game"), { git: "github.com/mak/crab", root: null, names: [] });
    assert.deepEqual(names.get("game/Tools/Level"), { git: "github.com/mak/crab#tools/level", root: null, names: [] });
    assert.match(String(names.get("bare")?.root), /^[0-9a-f]{40}\/bare$/);
    assert.deepEqual([names.get("plain"), names.has("gone")], [{ git: null, root: null, names: ["n1"] }, false]);
  } finally {
    await m.stop();
  }
});
