// @ts-check
// Unit: a reply's head apart from its message. A coding agent's streamed chat turn opens its head at its run's start
// (OV-D33), and its pings keep the socket alive, yet neither begins the message: a route's backup takes a turn whose
// agent failed before its message began on in the same stream, under that head (acp-wire.js `openHead`, `started`,
// `handOver`; pipeline/respond.js `openHead`, `sendFailure`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { createAgentReply } from "../src/app/acp-wire.js";
import { openHead, sendFailure } from "../src/app/pipeline/respond.js";

/** A response stand-in that keeps what is written to it, its head once: a second head throws, as Node's does. */
const fakeRes = () => {
  /** @type {(() => void)[]} */
  const closers = [];
  const res = {
    status: 0,
    heads: 0,
    /** @type {Record<string, string>} */
    headers: {},
    headersSent: false,
    body: "",
    writableEnded: false,
    destroyed: false,
    /** @param {number} s @param {Record<string, string>} [h] */
    writeHead(s, h = {}) {
      if (res.headersSent) throw new Error("ERR_HTTP_HEADERS_SENT");
      res.status = s;
      res.headers = h;
      res.heads++;
      res.headersSent = true;
    },
    flushHeaders() {},
    /** @param {string} s */
    write(s) {
      if (!res.headersSent) res.writeHead(200);
      res.body += s;
      return true;
    },
    /** @param {string} [s] */
    end(s) {
      if (s) res.body += s;
      res.writableEnded = true;
      for (const f of closers) f();
    },
    /** @param {string} ev @param {() => void} f */
    on(ev, f) {
      if (ev === "close") closers.push(f);
    },
  };
  return res;
};
/** @param {any} res @param {number} [heartbeatMs] @param {{ last?: boolean }} [o] */
const wireOn = (res, heartbeatMs = 60_000, { last = true } = {}) =>
  createAgentReply({ res, format: "anthropic", model: "m", requestId: "r1", upstreamId: "u", stream: true, heartbeatMs, pacingMs: 0, onFirstByte: () => {}, last });

// (fails before: yes — t-stream-handon: the run's head went out with the message's start, and a ping started the message)
test("a reply's head and its pings go out before its message, which begins with the agent's output", async () => {
  const res = fakeRes();
  const wire = wireOn(res, 300);
  wire.openHead();
  assert.deepEqual([res.heads, res.body, wire.started], [1, "", false], "the head alone");
  await sleep(900);
  assert.match(res.body, /event: ping/, "its pings keep the socket alive");
  assert.doesNotMatch(res.body, /message_start/, "and begin no message");
  assert.equal(wire.started, false);
  wire.streamText("hello");
  await wire.flushPaced();
  assert.equal(wire.started, true);
  assert.equal(res.body.match(/event: message_start/g)?.length, 1);
  res.end();
});

// (fails before: yes — t-stream-handon: a backup's reply wrote a second head on a stream an agent had opened)
test("a backup's reply goes on under the head the agent before it opened, which wrote nothing more once it handed on", async () => {
  const res = fakeRes();
  const first = wireOn(res, 300);
  first.openHead();
  first.handOver();
  const next = wireOn(res);
  assert.equal(next.headersSent, true, "the head is out");
  next.streamText("from the backup");
  await next.flushPaced();
  await sleep(900);
  assert.equal(res.heads, 1, "one head");
  assert.equal(res.body.match(/event: message_start/g)?.length, 1, "one message");
  assert.doesNotMatch(res.body, /event: ping/, "the first reply's pings stopped as it handed on");
  res.end();
});

// (fails before: yes — t-stream-handon round 2: a head out before the message named the agent that then handed the turn
// on, and a backup's first ping waited a whole beat after the hand-on, the client silent all the while)
test("a head out before the message names its upstream only where no backup may follow; a backup's first ping goes at its first beat", async () => {
  const early = fakeRes();
  const first = wireOn(early, 60_000, { last: false });
  first.openHead();
  assert.deepEqual([early.headers["x-filament-request-id"], early.headers["x-filament-upstream"]], ["r1", undefined], "a backup may still answer under it");
  const alone = fakeRes();
  wireOn(alone).openHead();
  assert.equal(alone.headers["x-filament-upstream"], "u", "none follows this one");
  const began = fakeRes();
  const words = wireOn(began, 60_000, { last: false });
  words.streamText("hello");
  await words.flushPaced();
  assert.equal(began.headers["x-filament-upstream"], "u", "the message began with it");
  first.handOver();
  // A beat of 2 s is read each second: the backup's first reading pings, where a fresh reply waits out a whole beat.
  wireOn(early, 2000);
  await sleep(1600);
  assert.match(early.body, /event: ping/);
  early.end();
  began.end();
  alone.end();
});

// (fails before: yes — t-stream-handon: a failure after a hand-on wrote its status head on the open stream, which threw)
test("a failure is answered whichever way the head went: its status and body, or an error event ending the open stream", () => {
  const closed = fakeRes();
  assert.equal(sendFailure(/** @type {any} */ (closed), "anthropic", 404, { type: "error", error: { message: "no" } }, "no"), 404);
  assert.deepEqual([closed.status, JSON.parse(closed.body).error.message, closed.writableEnded], [404, "no", true]);
  const open = fakeRes();
  assert.equal(openHead(/** @type {any} */ (open), 200, {}), true);
  assert.equal(openHead(/** @type {any} */ (open), 502, {}), false, "a head already out is not written again");
  assert.equal(sendFailure(/** @type {any} */ (open), "anthropic", 502, { type: "error" }, "m2 answered HTTP 502: down"), 200, "the client got 200");
  assert.equal(open.heads, 1);
  assert.match(open.body, /^event: error\ndata: .*"message":"m2 answered HTTP 502: down"/);
  assert.equal(open.writableEnded, true);
});
