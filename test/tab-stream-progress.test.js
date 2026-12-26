// @ts-check
// A harness page's events stream (`?tab=`) carries no record and no operation (http/events.js): it hears each run's move
// instead (`runs`: `run-moved`). A stream that names no tab, Settings › Requests' own among them, is sent each request's
// start, first byte and end in brief (services/records.js `briefOf`) and no progress: a coding agent's line said every
// permission its turn was asked, 140 KB once a second (the owner's of 11-17: 2.5 s of a 14.5 s hold of the server went to
// making those lines), and its finish as much again. Each line is made once for all the windows it goes to.
// (fails before: yes — the old console's stream was sent every progress, and the starts and ends whole)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createEventBus } from "../src/services/events.js";
import { attachEventsStream } from "../src/http/events.js";

/** A window's stream, stood in: what the route writes, and its request's close. @param {string} url */
const window = (url) => {
  const req = Object.assign(new EventEmitter(), { url });
  /** @type {string[]} */
  const wrote = [];
  const res = { writableEnded: false, destroyed: false, writableNeedDrain: false, writableLength: 0, writeHead: () => res, write: (/** @type {string} */ s) => (wrote.push(s), true), destroy() {} };
  return { req, res, wrote, heard: () => wrote.slice(1).map((l) => JSON.parse(l.slice("data: ".length)).type) };
};

/** JSON.stringify counted for the payloads named. @param {object[]} payloads @param {() => void} fn */
function serialisations(payloads, fn) {
  const counts = new Map(payloads.map((p) => [p, 0]));
  const real = JSON.stringify;
  JSON.stringify = /** @type {any} */ (function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
    if (counts.has(v)) counts.set(v, /** @type {number} */ (counts.get(v)) + 1);
    return real.call(JSON, v, ...rest);
  });
  try {
    fn();
  } finally {
    JSON.stringify = real;
  }
  return payloads.map((p) => counts.get(p));
}

const record = { id: "r1", model: "m", priorChanges: ["permission: Claude Code asked to run `ls`"] };
const events = () => ["start", "first-byte", "progress", "progress", "finish"].map((type) => ({ type, record }));

test("a harness page's stream gets each run's move and no record or operation; one that names no tab gets each start, first byte and end, and the operations", () => {
  const bus = createEventBus();
  const sseClients = new Set();
  const page = window("/api/events?tab=t1");
  const requests = window("/api/events?only=record");
  const whole = window("/api/events");
  for (const w of [page, requests, whole]) attachEventsStream(/** @type {any} */ (w.req), /** @type {any} */ (w.res), { events: bus, sseClients, VERSION: "t" });
  for (const ev of events()) bus.publish("record", ev);
  bus.publish("op", { type: "op", name: "x" });
  bus.publish("runs", { type: "run-moved", id: "r1", kind: "agent-turn", chain: "c1", status: "running", events: 3 });
  assert.deepEqual(page.heard(), ["run-moved"]);
  assert.deepEqual(requests.heard(), ["start", "first-byte", "finish"]);
  assert.deepEqual(whole.heard(), ["start", "first-byte", "finish", "op"]);
  for (const w of [page, requests, whole]) w.req.emit("close");
  assert.equal(sseClients.size, 0);
  // Closed, the page's stream hears nothing more: its subscriptions went with it.
  bus.publish("runs", { type: "run-moved", id: "r1", kind: "agent-turn", chain: "c1", status: "done", events: 4 });
  assert.deepEqual(page.heard(), ["run-moved"]);
});

test("with only harness pages open, no record's line is made; a run's move's line is made once for every window", () => {
  const bus = createEventBus();
  const sseClients = new Set();
  const pages = [window("/api/events?tab=a"), window("/api/events?tab=b")];
  for (const w of pages) attachEventsStream(/** @type {any} */ (w.req), /** @type {any} */ (w.res), { events: bus, sseClients, VERSION: "t" });
  const [progress, finish] = [{ type: "progress", record }, { type: "finish", record }];
  const moved = { type: "run-moved", id: "r1", kind: "agent-turn", chain: "c1", status: "running", events: 3 };
  assert.deepEqual(serialisations([progress, finish, moved], () => (bus.publish("record", progress), bus.publish("record", finish), bus.publish("runs", moved))), [0, 0, 1]);
  for (const w of pages) w.wrote.splice(1);
  // Two Requests pages beside them: a finish's line made once for both, and none for a progress.
  const lists = [window("/api/events?only=record"), window("/api/events?only=record")];
  for (const w of lists) attachEventsStream(/** @type {any} */ (w.req), /** @type {any} */ (w.res), { events: bus, sseClients, VERSION: "t" });
  const real = JSON.stringify;
  /** @type {string[]} */
  const lines = [];
  JSON.stringify = /** @type {any} */ (function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
    if (v?.record) lines.push(v.type);
    return real.call(JSON, v, ...rest);
  });
  try {
    bus.publish("record", { type: "progress", record });
    bus.publish("record", { type: "finish", record });
  } finally {
    JSON.stringify = real;
  }
  assert.deepEqual(lines, ["finish"]);
  for (const w of pages) assert.deepEqual(w.heard(), []);
  for (const w of lists) assert.deepEqual(w.heard(), ["finish"]);
  for (const w of [...pages, ...lists]) w.req.emit("close");
});

test("a request's end is sent in brief, and the bus's other listeners hear it whole", () => {
  const bus = createEventBus();
  const w = window("/api/events?only=record");
  attachEventsStream(/** @type {any} */ (w.req), /** @type {any} */ (w.res), { events: bus, sseClients: new Set(), VERSION: "t" });
  /** @type {any[]} */
  const inProcess = [];
  const off = bus.subscribe("record", (/** @type {any} */ p) => void inProcess.push(p));
  const rec = { id: "r2", model: "m", status: "ok", tokens: { output: 5 }, changes: ["memory: 2 claims"], priorChanges: ["permission: run `ls`", "permission: read a.txt"] };
  bus.publish("record", { type: "finish", record: rec });
  assert.deepEqual(JSON.parse(w.wrote[1].slice("data: ".length)), { type: "finish", record: { id: "r2", status: "ok", model: "m", tokens: { output: 5 } } });
  assert.equal(inProcess[0].record, rec, "the record itself, untouched");
  off();
  w.req.emit("close");
});
