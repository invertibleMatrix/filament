// @ts-check
// The composer's speed gauge and the tray read one figure: what the provider counted a turn's model calls wrote over the
// time they were writing, said on the turn's run as `speed` (app/live-speed.js). Never what the stream shows of a call
// that will be counted: about a seventh of a coding agent's, in bursts (852 tok/s on a model that writes 150).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UsageStore } from "../src/services/records.js";
import { createLiveSpeed } from "../src/app/live-speed.js";
import { createEventBus } from "../src/services/events.js";
import { eventJson, followRunEvents } from "../src/services/runs.js";
import { startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/** A model call that streams 40 characters every 50 ms for 400 ms, its progress as the store says it. @param {UsageStore} store @param {any} meta */
const streamed = async (store, meta) => {
  const rec = store.start(meta);
  store.firstByte(rec);
  for (let i = 1; i <= 8; i++) {
    store.progress(rec, { outChars: 40 * i });
    await sleep(50);
  }
  return rec;
};

describe("a model call's speed", () => {
  test("a request whose provider's counts are not known as it runs: its progress says its speed on its stream, the figure the live list says", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-live-speed-"));
    const store = new UsageStore({ dataDir: dir, options: {} });
    /** @type {any[]} */
    const said = [];
    store.on("event", (e) => e.type === "progress" && said.push(e));
    try {
      const rec = await streamed(store, { model: "m", source: "agent-tick" });
      // The throttle says what it held back once its second ends.
      await until(() => said.length >= 2 && said.at(-1).tps > 0, "a figure said");
      const live = store.live().find((r) => r.id === rec.id);
      assert.equal(said[0].tps, null, "before a quarter second of writing: none");
      assert.equal(said.at(-1).tps, live?.liveTpsWriting, "the live list's own figure");
      assert.ok(said.at(-1).tps > 100 && said.at(-1).tps < 300, `about 200 tokens a second: ${said.at(-1).tps}`);
    } finally {
      await removeDirs(dir);
    }
  });

  /** An open run's gauge: `call` a counted model call, `streams` a request's progress, `said` the figures its run said. */
  const gauge = () => {
    const events = createEventBus();
    /** @type {[string, number][]} */
    const said = [];
    events.subscribe("*", (e, entry) => { if (e.type === "speed") said.push([entry.topic, e.tps]); });
    const speed = createLiveSpeed({ getRun: (id) => (id === "old" ? { endedAt: 5 } : id === "none" ? null : { endedAt: null }) }, events);
    return {
      said, speed, events,
      call: (/** @type {string} */ id, /** @type {number} */ output, /** @type {number | null} */ ms) => events.publish(`run:${id}`, { type: "round-written", round: 1, output, ms }),
      streams: (/** @type {any} */ record) => speed.heard({ type: "progress", record, tps: speed.of(record) }),
    };
  };
  const burst = { ms: 300, chars: 1022 };

  // (fails before: yes — 852 tok/s, the owner's of 12-23: a second's visible words over the 300 ms they came in)
  test("a call that will be counted is never rated on its stream: nothing until its count, then the count over its writing time", () => {
    const g = gauge();
    g.streams({ id: "t1", _counts: true, _writing: burst });
    g.streams({ id: "c1", agentOf: "t1", _writing: burst });
    assert.deepEqual(g.said, []);
    g.call("t1", 1500, 10_000);
    assert.deepEqual(g.said, [["run:t1", 150]], "said as the call is counted");
    g.streams({ id: "t1", _counts: true, _writing: burst });
    g.streams({ id: "c2", agentOf: "t1", _writing: burst });
    assert.deepEqual(g.said.slice(1), [["run:t1", 150], ["run:t1", 150]], "and as the next one writes, so the gauge knows it does");
    g.streams({ id: "t2", _writing: burst });
    assert.deepEqual(g.said.at(-1), ["run:t2", 851.7], "an agent that gives no counts: its stream");
  });

  test("the figure averages the newest minute of writing, waits for two seconds of it, and leaves out a call with no time", () => {
    const g = gauge();
    g.call("t1", 300, 1000);
    assert.deepEqual(g.said, [], "one second of writing says little");
    g.call("t1", 900, null);
    g.call("t1", 100, 1000);
    assert.deepEqual(g.said.at(-1), ["run:t1", 200]);
    g.call("t1", 6000, 40_000);
    g.call("t1", 2000, 20_000);
    assert.deepEqual(g.said.at(-1), ["run:t1", 133.3], "the calls before the newest minute are gone");
  });

  test("only an open run hears it, and a run's end forgets its calls", () => {
    const g = gauge();
    g.call("old", 1500, 10_000);
    g.call("none", 1500, 10_000);
    assert.deepEqual(g.said, []);
    g.call("t1", 1500, 10_000);
    g.events.publish("run:t1", { type: "run-end", status: "done" });
    assert.equal(g.speed.of({ id: "t1", _counts: true }), null);
  });

  // (fails before: yes — nothing said it on the run; then the run's log kept each one, a third of a long turn's events)
  test("Filament says it to a page following the turn's run, and the run's log keeps none: its numbers go on whole", async () => {
    const shim = await startApp({});
    try {
      const app = /** @type {any} */ (shim.app);
      app.runs.startRun({ id: "turn-speed", kind: "agent-turn" });
      /** @type {any[]} */
      const heard = [];
      const follow = followRunEvents(app.runs, "turn-speed", app.runs.events("turn-speed"), { send: (evt) => (heard.push(JSON.parse(eventJson(evt))), true) });
      await follow.live;
      app.events.publish("run:turn-speed", { type: "round-written", round: 1, output: 1500, ms: 10_000 });
      await streamed(app.usage, { model: "m", source: "agent-tick", agentOf: "turn-speed" });
      const speeds = await until(() => {
        const s = heard.filter((e) => e.type === "speed");
        return s.length ? s : null;
      }, "the run's speed");
      assert.deepEqual([...new Set(speeds?.map((/** @type {any} */ e) => e.tps))], [150], "the count's, never the stream's 200");
      app.runs.endRun("turn-speed", { status: "done" });
      assert.deepEqual(app.runs.events("turn-speed").events.map((/** @type {any} */ e) => [e.n, e.type]), [[1, "run-start"], [2, "round-written"], [3, "run-end"]]);
      assert.deepEqual(heard.filter((e) => e.type !== "speed").map((e) => [e.n, e.type]), [[1, "run-start"], [2, "round-written"], [3, "run-end"]]);
    } finally {
      await shim.stop();
    }
  });
});
