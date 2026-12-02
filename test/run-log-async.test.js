// @ts-check
// The run files' writer off the server's thread (services/runs.js `toFile`): a run's file is opened, written and its
// big bodies kept through the disk the log is handed, each run's writes in the order its events were numbered, while the
// thread goes on. A held disk call holds the writer alone: the events logged meanwhile wait in the ring, served whole
// from there, and land after it in order; the index the writer keeps of the lines as they land finds a page where a
// fresh read of the file finds it; no line on disk names a body that is not there yet. What waits is read as the file
// will hold it, a key redacted, from the moment it is recorded; and a file that takes no write for long is said, once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEventBus } from "../src/services/events.js";
import { createRunLog, eventJson, RUN_DISK } from "../src/services/runs.js";

const scratch = () => mkdtempSync(join(tmpdir(), "filament-run-async-"));
const knobs = (/** @type {any} */ over = {}) => () => ({ observability: { runEvents: { persist: true, retentionDays: 7, maxPerRun: 50, keepRuns: 10, ...over } } });

/**
 * The disk the run log writes through (`RUN_DISK`), each call of `name` held until `release`, counted as it is asked.
 * @param {"open" | "writeFile"} name
 */
function holding(name) {
  /** @type {() => void} */
  let open = () => {};
  const gate = new Promise((r) => (open = () => r(undefined)));
  const held = {
    asked: 0,
    released: false,
    release() {
      held.released = true;
      open();
    },
  };
  /** @type {any} */
  const real = RUN_DISK;
  const disk = /** @type {import("../src/services/runs.js").RunDisk} */ ({
    ...RUN_DISK,
    [name]: async (/** @type {any[]} */ ...args) => {
      held.asked++;
      await gate;
      return real[name](...args);
    },
  });
  return { disk, held };
}

/** A run file's lines, parsed; none where there is no file. @param {string} dir @param {string} id */
const linesOf = (dir, id) => {
  const file = join(dir, "runs", `${id}.jsonl`);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
};

/**
 * The pages a run log and a fresh one over the same folder give from each of `sinces`: what the log found by the index
 * its writer kept, what the fresh one by an index of the file read afresh.
 * @param {any} runs @param {string} dir @param {string} id @param {number[]} sinces @param {number} limit
 */
const pagesBoth = (runs, dir, id, sinces, limit) => {
  const fresh = createRunLog({ events: createEventBus(), dataDir: dir, config: knobs() });
  try {
    return sinces.map((since) => [runs.events(id, { since, limit })?.events, fresh.events(id, { since, limit })?.events]);
  } finally {
    void fresh.close();
  }
};

// (fails before: yes — the log took no disk: it opened its file and wrote each line on the thread (openSync, writeSync),
// so nothing waited on the held open: it was never asked, and the file held all 601 lines before the timer ran)
test("a run's file open held: the thread goes on, the events logged meanwhile are served from the ring and land after it in order, the index's offsets exact", async () => {
  const dir = scratch();
  const bus = createEventBus();
  const { disk, held } = holding("open");
  const runs = createRunLog({ events: bus, dataDir: dir, config: knobs(), disk });
  try {
    runs.startRun({ id: "r", kind: "agent-turn" });
    for (let i = 1; i <= 300; i++) bus.publish("run:r", { type: "tool-output", round: 1, id: "c1", text: `line ${i}` });
    // A timer set as the open is held, and more events while it waits: it fires on time, the open still held.
    const t0 = Date.now();
    const fired = new Promise((r) => setTimeout(() => r(Date.now() - t0), 20));
    for (let i = 301; i <= 600; i++) bus.publish("run:r", { type: "tool-output", round: 1, id: "c1", text: `line ${i}` });
    const late = /** @type {number} */ (await fired) - 20;
    assert.deepEqual([held.asked, held.released], [1, false], "the timer ran while the open was held");
    assert.ok(late < 1000, `on time (${late} ms late)`);
    assert.deepEqual(linesOf(dir, "r"), [], "nothing on disk yet");
    const meanwhile = /** @type {any} */ (runs.events("r", { since: 0, limit: 50000 }));
    assert.deepEqual([meanwhile.gap, meanwhile.events.length], [null, 601], "every event, from the ring: none it holds alone is let go of past maxPerRun");
    assert.deepEqual(
      meanwhile.events.map((/** @type {any} */ e) => e.n),
      Array.from({ length: 601 }, (_, i) => i + 1),
    );
    assert.deepEqual(/** @type {any} */ (runs.events("r", { since: 300, limit: 3 })).events.map((/** @type {any} */ e) => e.text), ["line 300", "line 301", "line 302"]);

    held.release();
    await runs.settled();
    const lines = linesOf(dir, "r");
    assert.deepEqual(
      lines.map((e) => e.n),
      Array.from({ length: 601 }, (_, i) => i + 1),
      "every event on file once, in the order it was numbered",
    );
    assert.deepEqual(lines, meanwhile.events, "as the ring served them");
    assert.equal(/** @type {any} */ (runs.getRun("r")).events, 601);
    // The ring is back to its 50; the rest is read from the file at the offsets the writer noted as its lines landed,
    // across the index's marks (one every 256 lines).
    const sinces = [0, 1, 99, 255, 256, 257, 300, 301, 511, 512, 513, 540];
    for (const [i, [mine, fresh]] of pagesBoth(runs, dir, "r", sinces, 10).entries()) {
      assert.deepEqual(mine, fresh, `from ${sinces[i]}: as a fresh read of the file finds it`);
      assert.deepEqual(
        mine.map((/** @type {any} */ e) => e.n),
        Array.from({ length: 10 }, (_, k) => sinces[i] + k + 1),
      );
    }
    runs.endRun("r");
    await runs.settled();
    assert.deepEqual(linesOf(dir, "r").at(-1)?.type, "run-end", "its end, after them");
  } finally {
    held.release();
    await runs.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// (fails before: yes — the log took no disk: it kept the body with writeFileSync and appended the line at once, so the
// held write was never asked and the file held the graph's line and every tick after it before the timer ran)
test("a big body's write held: the events after it wait for it and land after it, the index right; a reader meanwhile gets the whole event, and no line on disk names a body not there", async () => {
  const dir = scratch();
  const bus = createEventBus();
  const { disk, held } = holding("writeFile");
  const runs = createRunLog({ events: bus, dataDir: dir, config: knobs({ maxPerRun: 20 }), disk });
  const graph = { pad: "g".repeat(300_000) };
  const body = join(dir, "runs", "bodies", "big", "2.json");
  try {
    runs.startRun({ id: "big", kind: "agent-turn" });
    bus.publish("run:big", { type: "graph", round: 1, graph });
    for (let i = 1; i <= 50; i++) bus.publish("run:big", { type: "tick", i });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([held.asked, held.released], [1, false], "the body's write asked, and held while the timer ran");
    assert.deepEqual(
      linesOf(dir, "big").map((e) => e.type),
      ["run-start"],
      "the line before it written; the graph's and the ticks' wait for its body",
    );
    assert.equal(existsSync(body), false);
    const all = /** @type {any} */ (runs.events("big", { since: 0, limit: 50000 }));
    assert.deepEqual([all.gap, all.events.length], [null, 52], "every event, the ring past maxPerRun: none it holds alone is let go of");
    assert.deepEqual(all.events[1].graph, graph, "the graph whole, from the body on its way");
    const bare = /** @type {any} */ (runs.events("big", { since: 1, limit: 1, bodies: false })).events[0];
    assert.deepEqual([bare.type, bare.graph, bare.body, bare.truncated > 300_000], ["graph", undefined, true, true], "its envelope where no body is asked for");
    // A reader of the file alone (another process's, a fresh log's) finds the run as far as its file holds it.
    assert.deepEqual(pagesBoth(runs, dir, "big", [0], 100)[0][1]?.map((/** @type {any} */ e) => e.type), ["run-start"]);

    held.release();
    await runs.settled();
    const lines = linesOf(dir, "big");
    assert.deepEqual(
      lines.map((e) => e.n),
      Array.from({ length: 52 }, (_, i) => i + 1),
      "in the order they were numbered: the graph's line, then the ticks",
    );
    assert.deepEqual([lines[1].type, lines[1].body, lines[1].graph], ["graph", true, undefined], "the graph's line names its body");
    assert.deepEqual(JSON.parse(readFileSync(body, "utf8")).graph, graph, "which is there");
    // The ring is back to its 20; the rest is read from the file at the offsets the writer noted.
    const sinces = [0, 1, 2, 3, 10, 25];
    for (const [i, [mine, fresh]] of pagesBoth(runs, dir, "big", sinces, 5).entries()) {
      assert.deepEqual(mine, fresh, `from ${sinces[i]}: as a fresh read of the file finds it`);
      assert.deepEqual(
        mine.map((/** @type {any} */ e) => e.n),
        Array.from({ length: 5 }, (_, k) => sinces[i] + k + 1),
      );
    }
    assert.deepEqual(/** @type {any} */ (runs.events("big", { since: 1, limit: 1 })).events[0].graph, graph, "the graph whole, from its body on disk");
  } finally {
    held.release();
    await runs.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

const KEY = "Authorization: Bearer sk-ant-api03-verysecretkeyvalue1234567890";
const SECRET = /verysecretkeyvalue/;

// (fails before: yes — the ring held each event as published while its run ran, so the key came back from events() and
// to a viewer; since the file is written off the thread, so did the ended run's last events until their write landed;
// and getRun() and the list kept the title and the end's summary as given while the run stayed in memory)
test("a run is read redacted from the moment each event is recorded — while it runs, and in the hold of its end's write: its events, getRun, the list, a viewer", async () => {
  const dir = scratch();
  const bus = createEventBus();
  const { disk, held } = holding("open");
  const runs = createRunLog({ events: bus, dataDir: dir, config: knobs(), disk });
  /** @type {string[]} */
  const viewed = [];
  const graph = { pad: "g".repeat(300_000), note: KEY };
  /** What every reader is given now, as one text: the run's events whole and as envelopes, its meta, the list, a viewer's. */
  const readers = () => JSON.stringify([runs.events("k", { since: 0, limit: 50000 }), runs.events("k", { since: 0, bodies: false }), runs.getRun("k"), runs.listRuns(), viewed]);
  try {
    runs.startRun({ id: "k", kind: "agent-turn", title: `deploy with ${KEY}` });
    runs.subscribe("k", (e) => void viewed.push(eventJson(e)));
    bus.publish("run:k", { type: "tool-end", round: 1, id: "c1", name: "bash", ok: false, preview: `401 from gateway: ${KEY}` });
    bus.publish("run:k", { type: "graph", round: 1, graph });
    assert.doesNotMatch(readers(), SECRET, "while it runs");
    runs.endRun("k", { status: "error", summary: { error: `the gateway said ${KEY}` } });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([held.asked, held.released, linesOf(dir, "k")], [1, false, []], "its file's open held: no line of it written, its end's neither");
    const inHold = readers();
    assert.doesNotMatch(inHold, SECRET, "in the hold of its end's write");
    const events = /** @type {any} */ (runs.events("k", { since: 0, limit: 50000 })).events;
    assert.deepEqual(
      events.map((/** @type {any} */ e) => e.type),
      ["run-start", "tool-end", "graph", "run-end"],
    );
    assert.equal(events[1].preview, "401 from gateway: Authorization: Bearer sk-ant-…", "each event there, its key cut");
    assert.deepEqual([events[2].graph.pad.length, events[2].graph.note], [300_000, "Authorization: Bearer sk-ant-…"], "the graph whole, from the body on its way");
    assert.deepEqual([runs.getRun("k")?.title, runs.getRun("k")?.summary], ["deploy with Authorization: Bearer sk-ant-…", { error: "the gateway said Authorization: Bearer sk-ant-…" }]);

    held.release();
    await runs.settled();
    const onDisk = readFileSync(join(dir, "runs", "k.jsonl"), "utf8") + readFileSync(join(dir, "runs", "bodies", "k", "3.json"), "utf8");
    assert.doesNotMatch(onDisk, SECRET, "nor on disk");
    assert.deepEqual(/** @type {any} */ (runs.events("k", { since: 0, limit: 50000 })).events, events, "read from its file as it was read in the hold");
    assert.doesNotMatch(readers(), SECRET);
  } finally {
    held.release();
    await runs.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// (fails before: yes — nothing said it: a disk that never answered grew the ring with every event, in silence, and
// memory() counted no event waiting)
test("a run's file that takes no write for 30 s is said once in the log, as an event comes; memory() counts what waits", async () => {
  const dir = scratch();
  const bus = createEventBus();
  const { disk, held } = holding("open");
  let clock = 1_000_000;
  /** @type {string[]} */
  const said = [];
  const runs = createRunLog({ events: bus, dataDir: dir, config: knobs(), disk, now: () => clock, log: (level, msg) => void said.push(`${level}: ${msg}`) });
  const waitSaid = () => said.filter((s) => /has taken no write/.test(s));
  try {
    runs.startRun({ id: "w", kind: "agent-turn" });
    bus.publish("run:w", { type: "tick", i: 1 });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([held.asked, runs.memory().waiting], [1, 2], "the start and the tick, in the write the open holds");
    clock += 29_000;
    bus.publish("run:w", { type: "tick", i: 2 });
    assert.deepEqual(waitSaid(), [], "under 30 s: nothing said");
    clock += 2_000;
    bus.publish("run:w", { type: "tick", i: 3 });
    assert.deepEqual(waitSaid(), ["warn: run log: w's file has taken no write for 31 s: the disk does not answer, and 4 of the run's events wait for it in memory"]);
    clock += 60_000;
    for (let i = 4; i <= 10; i++) bus.publish("run:w", { type: "tick", i });
    assert.deepEqual([waitSaid().length, runs.memory().waiting], [1, 11], "said once; every event since waits, none dropped");
    held.release();
    await runs.settled();
    assert.equal(runs.memory().waiting, 0);
    assert.deepEqual(
      linesOf(dir, "w").map((e) => e.n),
      Array.from({ length: 11 }, (_, i) => i + 1),
      "every one lands, in order",
    );
    assert.equal(waitSaid().length, 1);
  } finally {
    held.release();
    await runs.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
