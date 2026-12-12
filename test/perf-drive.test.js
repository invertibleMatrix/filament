// @ts-check
// The desktop drive must see the requested chat. Previously the old row (even on
// the hidden shelf) ended the wait before the new chat reached a single frame.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { join } from "node:path";

const drive = readFileSync(new URL("../scripts/perf-drive.mjs", import.meta.url), "utf8");
const instrument = drive.split("const INSTRUMENT = `")[1].split("`;")[0];

// Previously --from copied the data but wrote turns back to the seed's absolute memory folder.
test("the desktop drive measures a copy without growing the saved chat", () => {
  const config = drive.slice(drive.indexOf("  cfg.server.port = port;", drive.indexOf("async function measure(")), drive.indexOf("  writeFileSync(join(data,", drive.indexOf("async function measure(")));
  const cfg = { memory: { folder: join("seed", "mem") }, server: {}, upstreams: [{}] };
  vm.runInNewContext(config, { cfg, data: "copy", join, port: 0, up: { url: "" } });
  assert.equal(cfg.memory.folder, join("copy", "mem"));
});

test("chat switching times the new row and its frame, separately from settling", async () => {
  let now = 0;
  const old = {};
  const next = {};
  const location = { hash: "#/task/b/side" };
  /** @type {any} */
  const window = {};
  /** @type {() => void} */
  let changed = () => {};
  /** @type {(() => void)[]} */
  const frames = [];
  /** @type {(() => void)[]} */
  const timers = [];
  vm.runInNewContext(instrument, {
    window, location, addEventListener() {},
    performance: { now: () => now },
    document: {
      querySelector(/** @type {string} */ sel) {
        if (sel === ".transcript section.turn") return now < 5 ? old : now < 10 ? null : next;
        return old;
      },
    },
    MutationObserver: class {
      constructor(/** @type {Function} */ cb) { changed = () => cb([{}]); }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: (/** @type {() => void} */ fn) => frames.push(fn),
    setTimeout: (/** @type {() => void} */ fn) => timers.push(fn),
  });
  const result = window.__perf.settle("b", 0, old, 400);
  for (now of [5, 10, 16, 20, 500]) {
    if (now === 10) location.hash = "#/task/a";
    if (now === 16) location.hash = "#/task/b";
    if (now <= 16) changed();
    if (now === 20) frames.splice(0).forEach((fn) => fn());
    timers.splice(0).forEach((fn) => fn());
  }
  const reading = await result;
  assert.equal(reading.firstMs, 16);
  assert.equal(reading.frameMs, 20);
  assert.equal(reading.settledMs, 16);
  assert.equal(reading.timedOut, false);
});

test("only a chat known to be empty can finish opening on its draft", async () => {
  /** @type {any} */
  const window = {};
  let now = 0;
  vm.runInNewContext(instrument, {
    window, location: { hash: "#/task/new" }, addEventListener() {},
    performance: { now: () => now },
    document: { querySelector: (/** @type {string} */ sel) => sel === ".transcript-inner.draft" ? {} : null },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: (/** @type {() => void} */ fn) => fn(),
    setTimeout: (/** @type {() => void} */ fn) => { now += 10; fn(); },
  });
  assert.equal((await window.__perf.settle("new", now, null, 0, 100)).frameMs, null);
  assert.equal((await window.__perf.settle("new", now, null, 0, 100, true)).frameMs, 10);
});
