// @ts-check
// A test's mocked clock beside real work. node:test's mock timers replace setTimeout and clearTimeout — and
// setInterval, setImmediate and their clears, where they are asked to — for the whole process, on globalThis and on
// node:timers. A timer armed on the real clock before they were turned on — the app's own, the spawn pool's clock on a
// git call under way — is then cleared through the mock's clear, which knows only the timers it made: the real one
// stays armed, and holds the file's process past its tests (the stall of 12-02, test/helpers/stall.js). `mockTimers`
// turns them on with a clear of one of Node's own timers going to the real clear, as the code that made it means.
// Every test file mocks its clock through it (test/helpers-clock.test.js holds them to it).
import { createRequire } from "node:module";

/** node:timers as code that does not import its names reads it: the mock replaces its clears too. */
const nodeTimers = createRequire(import.meta.url)("node:timers");

/** Node's own timer and immediate, made on the real clock as this file loads: no mock makes one of either. */
const probeTimeout = setTimeout(() => {}, 0);
clearTimeout(probeTimeout);
const probeImmediate = setImmediate(() => {});
clearImmediate(probeImmediate);
const RealTimeout = /** @type {Function} */ (probeTimeout.constructor);
const RealImmediate = /** @type {Function} */ (probeImmediate.constructor);

/**
 * What Node's own clear takes, for each clear an api mocks: its timers (setTimeout's and setInterval's, which either
 * clear ends), and their ids (`+timer`), which the mock's clear has no word for; an immediate alone.
 * @type {[api: string, clear: "clearTimeout" | "clearInterval" | "clearImmediate", isReal: (x: unknown) => boolean][]}
 */
const CLEARS = [
  ["setTimeout", "clearTimeout", (x) => x instanceof RealTimeout || typeof x === "number" || typeof x === "string"],
  ["setInterval", "clearInterval", (x) => x instanceof RealTimeout || typeof x === "number" || typeof x === "string"],
  ["setImmediate", "clearImmediate", (x) => x instanceof RealImmediate],
];

/**
 * `timers` — a test's `t.mock.timers`, or node:test's `mock.timers` — turned on as its `enable(options)` turns it on
 * (every api where `options` names none), each clear it mocks handing one of Node's own timers to the real clear and
 * the rest to the mock's. Its `reset()`, or the end of the test whose mock it is, puts the real clears back with the
 * rest. @param {import("node:test").MockTimers} timers @param {import("node:test").MockTimersOptions} [options]
 */
export function mockTimers(timers, options) {
  const apis = /** @type {readonly string[] | undefined} */ (options?.apis) ?? ["setTimeout", "setInterval", "setImmediate"];
  /** @type {any[]} */
  const owners = [globalThis, nodeTimers];
  const mocked = CLEARS.filter(([api]) => apis.includes(api)).flatMap(([, clear, isReal]) =>
    owners.map((owner) => ({ owner, clear, isReal, own: owner[clear] })),
  );
  timers.enable(options);
  for (const { owner, clear, isReal, own } of mocked) {
    const mock = owner[clear];
    owner[clear] = (/** @type {unknown} */ timer) => (isReal(timer) ? own(timer) : mock(timer));
  }
}
