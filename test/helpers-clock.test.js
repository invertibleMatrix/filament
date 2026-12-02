// @ts-check
// The suite's mocked clock (test/helpers/clock.js): while node:test's mock timers are on, a clear of one of Node's own
// timers — armed on the real clock before they were — still clears it, and a timer the mock made is still the mock's.
// Every test file turns the mock on through it, so none can bring back the stall of 12-02. Beside it, the same kind of
// rule for test folders: none asks rmSync for the retries it never makes; they wait through removeDirs. Nor does
// Filament's own code or its scripts: they remove through the promise form's rm, which makes them.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mockTimers } from "./helpers/clock.js";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const nodeTimers = createRequire(import.meta.url)("node:timers");
/** Cleared, or fired: Node's own mark (test/helpers/stall.js `over`), as `hasRef` stays true on a cleared timer. */
const over = (/** @type {any} */ timer) => timer._destroyed === true;

describe("mockTimers: a mocked clock leaves Node's own timers to the real clock", () => {
  // (fails before: yes — the mock's clear knows only its own timers: the real one stayed armed, as the spawn pool's
  // clock on a git call did in mcp-client.test.js)
  test("a real timer armed before the mock and cleared while it is on is cleared, and the real clear is back after reset", (t) => {
    const clear = globalThis.clearTimeout;
    const armed = setTimeout(() => {}, 60_000);
    t.after(() => clear(armed));
    mockTimers(t.mock.timers, { apis: ["setTimeout"] });
    assert.notEqual(globalThis.clearTimeout, clear, "the mock is on");
    clearTimeout(armed);
    assert.equal(over(armed), true, "its clear reached the real clock");
    t.mock.timers.reset();
    assert.equal(globalThis.clearTimeout, clear, "and the real clear is back once the mock is off");
  });

  // (fails before: yes — node:timers' clear is the mock's too, and the mock's clear has no word for an id)
  test("so is one cleared through node:timers, and one cleared by its id", (t) => {
    const clear = nodeTimers.clearTimeout;
    const viaModule = setTimeout(() => {}, 60_000);
    const byId = setTimeout(() => {}, 60_000);
    const id = Number(byId);
    t.after(() => (clear(viaModule), clear(byId)));
    mockTimers(t.mock.timers, { apis: ["setTimeout"] });
    nodeTimers.clearTimeout(viaModule);
    clearTimeout(id);
    assert.equal(over(viaModule), true, "cleared through node:timers");
    assert.equal(over(byId), true, "cleared by its id");
    t.mock.timers.reset();
    assert.equal(nodeTimers.clearTimeout, clear, "and node:timers' real clear is back once the mock is off");
  });

  // (fails before: yes — the mock's clearInterval and clearImmediate know only their own, as its clearTimeout does)
  test("with every api mocked (none named), an interval and an immediate made before it are cleared on the real clock", async (t) => {
    const clears = { interval: globalThis.clearInterval, immediate: globalThis.clearImmediate };
    let ran = false;
    const interval = setInterval(() => {}, 60_000);
    const immediate = setImmediate(() => (ran = true));
    t.after(() => (clears.interval(interval), clears.immediate(immediate)));
    mockTimers(t.mock.timers);
    clearInterval(interval);
    clearImmediate(immediate);
    assert.equal(over(interval), true, "the interval's clear reached the real clock");
    assert.equal(over(immediate), true, "the immediate's clear reached the real clock");
    t.mock.timers.reset();
    assert.deepEqual({ interval: globalThis.clearInterval, immediate: globalThis.clearImmediate }, clears, "the real clears are back");
    await new Promise((r) => setImmediate(r));
    assert.equal(ran, false, "the immediate never ran");
  });

  test("a timer the mock made is still the mock's: cleared, it does not fire on a tick; left, it does", (t) => {
    mockTimers(t.mock.timers, { apis: ["setTimeout", "setInterval", "setImmediate"] });
    /** @type {string[]} */
    const fired = [];
    const cleared = setTimeout(() => fired.push("cleared"), 100);
    setTimeout(() => fired.push("left"), 100);
    const interval = setInterval(() => fired.push("interval"), 100);
    const immediate = setImmediate(() => fired.push("immediate"));
    clearTimeout(cleared);
    clearInterval(interval);
    clearImmediate(immediate);
    t.mock.timers.tick(1_000);
    assert.deepEqual(fired, ["left"]);
  });
});

describe("every test file mocks its clock through mockTimers", () => {
  // (fails before: yes — 52 test files turned node:test's mock timers on themselves)
  test("no test file but test/helpers/clock.js turns node:test's mock timers on itself", () => {
    const own = readdirSync(TEST_DIR, { recursive: true, encoding: "utf8" })
      .map((f) => f.split("\\").join("/"))
      .filter((f) => /\.[cm]?js$/.test(f) && !f.split("/").includes("node_modules") && f !== "helpers/clock.js")
      .filter((f) => /\btimers\s*\.\s*enable\s*\(/.test(readFileSync(join(TEST_DIR, f), "utf8")));
    assert.deepEqual(own, [], "these turn the mock on themselves: use mockTimers (test/helpers/clock.js)");
  });
});

describe("every test folder a stopped child may hold is removed through removeDirs", () => {
  // (fails before: yes — 87 calls in 56 files asked rmSync for retries its synchronous form never made: a folder a
  // stopped child still held for a moment failed remote-turns.test.js with EPERM)
  test("no file in test/ asks rmSync for retries", () => {
    const retrying = readdirSync(TEST_DIR, { recursive: true, encoding: "utf8" })
      .map((f) => f.split("\\").join("/"))
      .filter((f) => /\.[cm]?js$/.test(f) && !f.split("/").includes("node_modules"))
      .filter((f) => /\brmSync\s*\([^;]*?\bmaxRetries\b/.test(readFileSync(join(TEST_DIR, f), "utf8")));
    assert.deepEqual(retrying, [], "these ask rmSync for retries it never makes here: await removeDirs (test/helpers/wait.js)");
  });
});

describe("what Filament or a script removes after a process ends is tried again through the promise form's rm", () => {
  // (fails before: yes — app-sql.js and app-runs.js asked it as an app was deleted, and seven scripts after their
  // children ended: rmSync gave up at once on what a process just ended still held)
  test("no file in src/ or scripts/ asks rmSync for retries", () => {
    const root = join(TEST_DIR, "..");
    const retrying = ["src", "scripts"]
      .flatMap((d) => readdirSync(join(root, d), { recursive: true, encoding: "utf8" }).map((f) => `${d}/${f.split("\\").join("/")}`))
      .filter((f) => /\.[cm]?js$/.test(f) && !f.split("/").includes("node_modules"))
      .filter((f) => /\brmSync\s*\([^;]*?\bmaxRetries\b/.test(readFileSync(join(root, f), "utf8")));
    assert.deepEqual(retrying, [], "these ask rmSync for retries it never makes on Windows: await rm from node:fs/promises, which makes them");
  });
});
