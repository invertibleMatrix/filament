// @ts-check
// A check that just passed counts again while nothing it ran on changed (app/agent/passed-checks.js), and what tells the
// installed packages it used apart (adapters/git/dependency-stamp.js).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COUNTS_MS, createPassedChecks } from "../src/app/agent/passed-checks.js";
import { dependencyStamp } from "../src/adapters/git/dependency-stamp.js";
import { runCheckAnswer } from "../src/app/agent/run-check.js";
import { removeTreeSync } from "../src/files/remove-tree.js";

/** @type {string[]} */
const made = [];
after(() => {
  for (const d of made)
    try {
      removeTreeSync(d);
    } catch {}
});

const on = () => new AbortController().signal;
/** @param {string} command @param {Record<string, any>} [more] @returns {any} */
const RAN = (command, more = {}) => ({ command, exit: 0, ms: 5000, output: `${command} ok`, stopped: false, first: null, ...more });
/** Take a check, and end each command it has to run as `end` says. @param {any} checks @param {string} key @param {string[]} commands @param {(c: string) => any} [end] */
const pass = async (checks, key, commands, end = RAN) => {
  const t = await checks.take(key, commands, on());
  for (const c of t.run) t.ran(end(c));
  t.end();
  return [t.run, t.counted.map((/** @type {any} */ r) => r.command)];
};
const settled = () => new Promise((r) => setImmediate(r));

test("a command that passed counts on the same files for half an hour: not on others, not later, and not where the files cannot be told", async () => {
  let at = 1_000_000;
  const checks = createPassedChecks({ now: () => at });
  assert.deepEqual(await pass(checks, "k1", ["test"]), [["test"], []]);
  at += 4 * 60_000;
  const again = await checks.take("k1", ["test"], on());
  assert.deepEqual([again.run, again.counted], [[], [RAN("test", { ago: 4 * 60_000 })]]);
  assert.deepEqual(await pass(checks, "k2", ["test"]), [["test"], []], "other files");
  at += COUNTS_MS - 4 * 60_000 + 1;
  assert.deepEqual(await pass(checks, "k1", ["test"]), [["test"], []], "too long ago");
  const untold = await checks.take(null, ["test"], on());
  assert.deepEqual([untold.run, untold.counted], [["test"], []]);
});

test("a failure, a pass on a second run and a stopped run never count, and a failure takes an earlier pass away", async () => {
  const checks = createPassedChecks();
  for (const more of [{ exit: 1 }, { first: { exit: 1, ms: 1 } }, { exit: null, stopped: true }]) {
    await pass(checks, "k", ["test"], (c) => RAN(c, more));
    assert.deepEqual(await pass(checks, "k", ["test"], (c) => RAN(c, { exit: 1 })), [["test"], []], JSON.stringify(more));
  }
  await pass(checks, "k2", ["build", "test"]);
  assert.deepEqual(await pass(checks, "k2", ["test"], (c) => RAN(c, { exit: 1 })), [["test"], []], "it passed after build, which this check leaves out");
  assert.deepEqual(await pass(checks, "k2", ["build", "test"]), [["build", "test"], []]);
});

test("what comes before a command that must run is run too, and what comes after it counts", async () => {
  const checks = createPassedChecks();
  await pass(checks, "k", ["build", "test"]);
  assert.deepEqual(await pass(checks, "k", ["build", "lint", "test"]), [["build", "lint"], ["test"]]);
  assert.deepEqual(await pass(checks, "k", ["build", "lint", "test"]), [[], ["build", "lint", "test"]]);
});

test("the same command under way on the same files is waited for: it counts once it passes, and runs where it did not", async () => {
  const checks = createPassedChecks();
  for (const exit of [0, 1]) {
    const key = `k${exit}`;
    const first = await checks.take(key, ["build", "test"], on());
    let waited = false;
    const asked = checks.take(key, ["build", "test"], on()).finally(() => (waited = true));
    first.ran(RAN("build"));
    await settled();
    assert.equal(waited, false, "test is still under way");
    first.ran(RAN("test", { exit }));
    const second = await asked;
    assert.deepEqual(second.run, exit ? ["build", "test"] : []);
    second.end();
  }
  const first = await checks.take("cut", ["test"], on());
  const waits = checks.take("cut", ["test"], on());
  first.end();
  assert.deepEqual((await waits).run, ["test"], "one that was cut leaves the wait to run its own");
});

test("a stop ends the wait for a command under way", async () => {
  const checks = createPassedChecks();
  await checks.take("k", ["test"], on());
  const stop = new AbortController();
  const waits = checks.take("k", ["test"], stop.signal);
  await settled();
  stop.abort();
  assert.deepEqual((await waits).counted, []);
});

test("run_check says what counted, with what it printed", () => {
  const said = runCheckAnswer({ ran: true, commands: ["npm test"], runs: [RAN("npm test", { ago: 3 * 60_000 })], bounces: 0, stopped: false });
  assert.match(/** @type {any} */ (said).text, /\$ npm test\npassed 3 min earlier on the same files, so it was not run again — the end of its output:\nnpm test ok/);
});

test("the packages' stamp moves with an install, not with a tool's cache, and is none where a package is a folder in place", async () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-stamp-"));
  made.push(dir);
  const at = (/** @type {string[]} */ ...p) => join(dir, ...p);
  const none = await dependencyStamp(dir, dir);
  for (const p of ["left-pad", "@types/node", ".bin"]) mkdirSync(at("node_modules", p), { recursive: true });
  const first = await dependencyStamp(dir, dir);
  assert.ok(first && none && first !== none);
  mkdirSync(at("node_modules", ".cache"));
  assert.equal(await dependencyStamp(dir, dir), first, "a cache");
  utimesSync(at("node_modules", "@types", "node"), new Date(1), new Date(1));
  const scoped = await dependencyStamp(dir, dir);
  assert.notEqual(scoped, first, "a package under a scope");
  writeFileSync(at("node_modules", ".package-lock.json"), "{}");
  assert.notEqual(await dependencyStamp(dir, dir), scoped, "an install's own record");
  mkdirSync(at("packages", "ui"), { recursive: true });
  symlinkSync(at("packages", "ui"), at("node_modules", "ui"), process.platform === "win32" ? "junction" : "dir");
  assert.equal(await dependencyStamp(dir, dir), null, "a workspace's package");

  const py = mkdtempSync(join(tmpdir(), "filament-stamp-"));
  made.push(py);
  const site = process.platform === "win32" ? join(py, ".venv", "Lib", "site-packages") : join(py, ".venv", "lib", "python3.13", "site-packages");
  mkdirSync(join(site, "requests"), { recursive: true });
  const venv = await dependencyStamp(py, py);
  writeFileSync(join(site, "pywin32.pth"), "win32\nimport pywin32_bootstrap\n");
  assert.ok(venv && (await dependencyStamp(py, py)) && venv !== (await dependencyStamp(py, py)));
  writeFileSync(join(site, "mine.pth"), `${py}\n`);
  assert.equal(await dependencyStamp(py, py), null, "a project installed in place");
});
