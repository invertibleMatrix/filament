// @ts-check
// The page's calls that may take long go on its WebSocket (ui/harness/lib/carried.js, http/carried-calls.js). A browser
// gives a page six connections to Filament, and a message's turn or a compaction held one until it ended: with four
// turns, the events' stream and one compaction under way, no other chat opened (the owner's of 12-23).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { pageSocket } from "./helpers/page-socket.js";
import { runSocketUpgrade } from "../src/http/admin/run-socket.js";
import { ownerKeyOf, OWNER_HEADER } from "../src/services/owner.js";
import { pointPageAt } from "./helpers/run-socket.js";
import { until } from "./helpers/wait.js";
import { mockTimers } from "./helpers/clock.js";
import { api, postTurn } from "../src/ui/harness/lib/api.js";
import { WAITING_READS, carried } from "../src/ui/harness/lib/carried.js";
import { createRunSocket } from "../src/ui/harness/lib/run-socket.js";
import { carryCall, openedWith } from "../src/http/carried-calls.js";

const ROWS = new Set(readFileSync(new URL("./fixtures/admin-routes.txt", import.meta.url), "utf8").split("\n").map((l) => l.trim()));

test("what a press starts goes on the socket, and so does a read that waits for another; the other reads are the browser's", () => {
  for (const [method, path] of [["POST", "/sessions/a/turns"], ["POST", "/sessions/a/compact"], ["PATCH", "/sessions/a/settings"], ["DELETE", "/agents/a"], ["PUT", "/config"]])
    assert.ok(carried(method, `/api${path}`), path);
  assert.ok(!carried("POST", "/api/remote/sign-out"), "its answer sets a cookie, which no script can");
  assert.ok(!carried("DELETE", "/api/remote/devices/d1?forget=1"), "the page's own device taken out ends its socket before the answer");
  assert.ok(carried("PATCH", "/api/remote/devices/d1") && carried("POST", "/api/remote/devices/d1/copies/clear"));
  for (const row of WAITING_READS) {
    assert.ok(ROWS.has(`GET /api${row.split("?")[0].replace(/:[a-z]+/g, "*")}`), `${row} is no row`);
    assert.ok(carried("GET", `/api${row.replace(/:[a-z]+/g, "a%2Fb")}${row.includes("?") ? "&" : "?"}x=1`), row);
  }
  for (const path of ["/models", "/models?refresh=10", "/sessions/a/transcript", "/sessions/a", "/state"]) assert.ok(!carried("GET", `/api${path}`), path);
});

describe("against the app", () => {
  /** @type {any} */ let shim;
  /** @type {any} */ let up;
  /** What the page asked by `fetch`. @type {string[]} */
  const plain = [];
  const real = globalThis.fetch;
  /** Lets the model answer the calls that wait. @type {() => void} */
  let answer = () => {};
  before(async () => {
    const answered = new Promise((r) => void (answer = () => r(undefined)));
    up = await fakeUpstream(async (call) => {
      if (/HOLD/.test(JSON.stringify((call.body?.messages ?? []).at(-1) ?? ""))) await answered;
      return anthropicReply("Twelve größere words ✓", { model: "m-1" });
    });
    shim = await startApp({
      memory: true,
      configure: (/** @type {any} */ cfg) => {
        cfg.server.maxBodyBytes = 2 * 1024 * 1024;
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
      },
    });
    pointPageAt(shim.url);
    globalThis.fetch = /** @type {any} */ ((/** @type {any} */ url, /** @type {any} */ init) => {
      if (!String(url).startsWith("/")) return real(url, init);
      plain.push(`${init?.method || "GET"} ${url}`);
      return real(shim.url + url, { ...init, headers: { ...init?.headers, ...browsers } });
    });
  });
  after(async () => {
    answer();
    globalThis.fetch = real;
    await shim?.stop();
    await up?.close();
  });
  const create = async () => (await api("/sessions", { method: "POST", body: { cwd: shim.dataDir, model: "m-1" } })).id;
  /** Every request the browser makes of its own says this too. @type {Record<string, string>} */
  const browsers = {};
  /** @param {string} chainId @param {string} content @param {Partial<Parameters<typeof postTurn>[0]>} [more] */
  const send = (chainId, content, more = {}) => postTurn({ chainId, content, signal: new AbortController().signal, onEvent: () => {}, ...more });

  // (fails before: yes — each was a request of the browser's, open till its answer ended)
  test("a turn goes on the page's socket, its head and its words as a request's, and no request waits on it", async () => {
    const id = await create();
    /** @type {any} */ let head = null;
    const r = await send(id, "say it", { onHeaders: (_id, marks) => void (head = marks) });
    assert.deepEqual([r.status, head.turn, r.reply.blocks[0].text, r.reply.stopReason], [200, 1, "Twelve größere words ✓", "end_turn"]);
    assert.ok(r.requestId);
    assert.deepEqual(plain.filter((p) => /\/turns$/.test(p)), []);
  });

  test("a refusal is heard as a request's is: its status, its words, what its body says", async () => {
    await assert.rejects(api(`/sessions/${await create()}/compact`, { method: "POST", body: { method: "no-such-way" } }), (/** @type {any} */ e) => e.status >= 400 && !!e.body?.error && e.message === e.body.error);
    assert.deepEqual(plain.filter((p) => /\/compact$/.test(p)), []);
  });

  test("let go of by the page, the server hears its caller hang up and the turn runs on; the page's other calls stay", async () => {
    const [a, b] = [await create(), await create()];
    const gone = new AbortController();
    const cut = send(a, "HOLD one", { signal: gone.signal });
    const stays = send(b, "HOLD two");
    await until(() => shim.app.sessionTurns.holders().length === 2, "both turns");
    gone.abort();
    await assert.rejects(cut, { name: "AbortError" });
    answer();
    assert.equal((await stays).reply.stopReason, "end_turn");
    await until(() => shim.app.sessionTurns.holders().length === 0, "the turn let go of, ended");
    const [turn] = (await api(`/sessions/${a}/transcript`)).turns;
    assert.match(JSON.stringify(turn.final), /Twelve größere words/);
  });

  test("a body larger than Filament takes is refused in its words, and the socket stays", async () => {
    const id = await create();
    await assert.rejects(api(`/sessions/${id}/compact`, { method: "POST", body: { method: "x".repeat(3 * 1024 * 1024) } }), (/** @type {any} */ e) => e.status === 413 && /too large/i.test(e.message));
    assert.deepEqual(plain.filter((p) => /\/compact$/.test(p)), []);
  });

  test("a sign-in that is over is refused on the socket it opened, and the browser asks the call by the one it holds now", async () => {
    await create();
    const owner = { [OWNER_HEADER]: ownerKeyOf(shim.dataDir) };
    const trust = (/** @type {string} */ to) => real(`${shim.url}/api/config/fields`, { method: "PATCH", headers: { "content-type": "application/json", ...owner }, body: JSON.stringify({ set: { "server.loopbackTrust": to } }) });
    assert.equal((await trust("token")).status, 200);
    Object.assign(browsers, owner);
    try {
      plain.length = 0;
      assert.ok(await create());
      assert.deepEqual(plain, ["POST /api/sessions"]);
    } finally {
      delete browsers[OWNER_HEADER];
      await trust("legacy");
    }
    plain.length = 0;
    assert.ok(await create());
    assert.deepEqual(plain, [], "let in again, it goes on a socket opened anew");
  });
});

describe("a socket and what it carries", () => {
  /** @type {http.Server} */ let server;
  /** @type {Set<any>} */ const open = new Set();
  /** The live event's way in. @type {(evt: any) => void} */ let live = () => {};
  /** The calls the door holds. @type {http.ServerResponse[]} */ const held = [];
  let left = 0;
  before(async () => {
    const run = { id: "r", endedAt: null };
    const runs = { events: () => ({ run, events: [], firstAvailable: 1, gap: null }), getRun: () => run, subscribe: (/** @type {string} */ _id, /** @type {any} */ fn) => ((live = fn), () => void (live = () => {})) };
    const upgrade = runSocketUpgrade({ config: { get: () => ({ server: { maxBodyBytes: 1024 * 1024, loopbackTrust: "legacy" } }) }, runs: /** @type {any} */ (runs), sseClients: open });
    server = http.createServer();
    server.on("upgrade", (req, socket, head) => void upgrade(req, socket, head, (_q, res) => {
      held.push(res);
      res.on("close", () => void (left += res.writableEnded ? 0 : 1));
    }));
    await new Promise((r) => void server.listen(0, "127.0.0.1", () => r(undefined)));
  });
  after(() => void server.close());
  const page = () => pageSocket({ port: /** @type {any} */ (server.address()).port });

  // (fails before: yes — the socket was cut off, and the calls under way on it with it)
  test("a page that falls behind loses the follow that adds to it, and the call under way is answered", async () => {
    const p = await page();
    p.say({ op: "follow", key: "f", run: "r", since: 0 });
    const call = p.ask("POST", "/api/x");
    await until(() => held.length === 1, "the call");
    await until(() => p.got.some((m) => m.key === "f"), "the follow");
    p.socket.pause();
    const big = "x".repeat(512 * 1024);
    let sent = 0;
    const hear = live;
    while (live === hear && sent < 200) {
      hear({ n: ++sent, type: "text", text: big });
      await new Promise((r) => setImmediate(r));
    }
    assert.ok(sent < 200, "the follow ended");
    held[0].end("{}");
    p.socket.resume();
    assert.equal((await call).status, 200);
    const f = p.got.filter((m) => m.key === "f");
    assert.ok(f.at(-1).failed, "said over");
    assert.equal(f.at(-2).data.n, sent - 1, "what it had is whole up to there: the page asks on from it");
    p.socket.destroy();
  });

  test("Filament's stop ends the calls under way, as a browser's hanging up", async () => {
    held.length = left = 0;
    const p = await page();
    const call = assert.rejects(p.ask("POST", "/api/x"), /cut/);
    await until(() => held.length === 1, "the call");
    for (const s of [...open]) s.end();
    await call;
    await until(() => left === 1, "its door heard it");
    assert.equal(open.size, 0);
  });
});

describe("a carried call at its door", () => {
  /** One call asked of `door`, its answer whole. @param {http.RequestListener} door @param {any} from @param {any} call */
  const asked = (door, from, call) =>
    new Promise((resolve) => {
      /** @type {any} */
      const got = { text: "" };
      got.stop = carryCall(door, from, { method: "POST", path: "/api/x", headers: {}, body: null, ...call }, {
        head: (status, headers) => void Object.assign(got, { status, headers }),
        text: (t) => ((got.text += t), null),
        end: () => resolve({ ...got, ended: true }),
        cut: () => resolve({ ...got, ended: false }),
      });
    });
  const socket = /** @type {any} */ ({ remoteAddress: "10.0.0.7", localPort: 4321, encrypted: true });

  test("it is its socket's caller's: the addresses, what a proxy added and the cookies are the socket's, and no header of the page's stands for them", async () => {
    const opened = openedWith(/** @type {any} */ ({
      rawHeaders: ["Host", "studio:1", "Origin", "https://studio:1", "Cookie", "a=1", "Cookie", "b=2", "X-Forwarded-For", "10.9.9.9", "X-Filament-Owner-Session", "s", "Connection", "Upgrade", "Upgrade", "websocket", "Sec-WebSocket-Key", "k", "Accept-Encoding", "gzip", "Sec-Fetch-Site", "same-origin"],
      headers: {},
    }));
    const r = await asked(
      (req, res) => {
        const s = /** @type {any} */ (req.socket);
        let body = "";
        req.on("data", (c) => void (body += c)).on("end", () => {
          res.setHeader("set-cookie", "c=3").setHeader("x-filament-turn", "4").end(JSON.stringify({ h: req.headers, at: [s.remoteAddress, s.localPort, s.encrypted], body }));
        });
      },
      { socket, opened },
      { headers: { "Content-Type": "application/json", "x-filament-tab": "t1", cookie: "a=9", host: "evil", "x-forwarded-for": "127.0.0.1", origin: "https://evil" }, body: "{\"ö\":1}" },
    );
    const { h, at, body } = JSON.parse(r.text);
    assert.deepEqual(at, ["10.0.0.7", 4321, true]);
    assert.equal(body, "{\"ö\":1}");
    assert.deepEqual([h.host, h.origin, h.cookie, h["x-forwarded-for"], h["x-filament-owner-session"], h["sec-fetch-site"]], ["studio:1", "https://studio:1", "a=1; b=2", "10.9.9.9", "s", "same-origin"]);
    assert.deepEqual([h["content-type"], h["x-filament-tab"], h.upgrade, h["accept-encoding"]], ["application/json", "t1", undefined, undefined]);
    assert.deepEqual([r.status, r.headers["x-filament-turn"], r.headers["set-cookie"], r.ended], [200, "4", undefined, true]);
  });

  test("its answer cut off is said cut, and its stop is its caller hanging up", async () => {
    const r = await asked((_req, res) => void (res.write("half"), setImmediate(() => res.destroy())), { socket, opened: { host: "h" } }, {});
    assert.deepEqual([r.text, r.ended], ["half", false]);
    /** @type {() => void} */ let left = () => {};
    const hungUp = new Promise((r2) => void (left = () => r2(true)));
    /** @type {() => void} */ let stop = () => {};
    stop = carryCall((_req, res) => void (res.on("close", left), res.write("on"), setImmediate(() => stop())), { socket, opened: { host: "h" } }, { method: "POST", path: "/api/x", headers: {}, body: null }, { head: () => {}, text: () => null, end: () => assert.fail("ended"), cut: () => assert.fail("cut") });
    assert.equal(await hungUp, true);
  });

  test("a page that reads slowly is waited for", async () => {
    let written = 0;
    /** @type {() => void} */ let room = () => {};
    let pieces = 0;
    carryCall((_req, res) => {
      const more = () => {
        while (written < 40) if ((written++, !res.write("x".repeat(64 * 1024)))) return void res.once("drain", more);
        res.end();
      };
      more();
    }, { socket, opened: { host: "h" } }, { method: "GET", path: "/api/x", headers: {}, body: null }, { head: () => {}, text: () => (pieces++, pieces === 1 ? new Promise((r) => void (room = () => r(undefined))) : null), end: () => void (pieces = -1), cut: () => {} });
    await until(() => pieces > 0, "the first piece");
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(written < 40, `${written} pieces written for a page that took none`);
    room();
    await until(() => pieces === -1, "the rest");
  });
});

describe("the page's side", () => {
  class FakeWs {
    constructor() {
      this.readyState = 0;
      /** @type {any[]} */ this.sent = [];
      /** @type {any} */ this.onopen = null;
      /** @type {any} */ this.onmessage = null;
      /** @type {any} */ this.onclose = null;
    }
    /** @param {string} t */
    send(t) { this.sent.push(JSON.parse(t)); }
    open() { this.readyState = 1; this.onopen(); }
    /** @param {any} m */
    hear(m) { this.onmessage({ data: JSON.stringify(m) }); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  const made = () => {
    /** @type {FakeWs[]} */
    const all = [];
    return { all, socket: createRunSocket({ open: () => /** @type {any} */ (all[all.length] = new FakeWs()), hereMs: 30 }) };
  };
  const CALL = { method: "POST", headers: { "x-filament-ui": "1" }, body: "{}" };

  test("the call goes once the socket says it is alive, and its answer is a Response", async () => {
    const { all, socket } = made();
    const asked = socket.ask("/api/sessions/a/turns", CALL);
    all[0].open();
    assert.deepEqual(all[0].sent, [{ op: "here", key: "1" }]);
    all[0].hear({ key: "1", here: true });
    assert.deepEqual(all[0].sent[1], { op: "ask", key: "1", method: "POST", path: "/api/sessions/a/turns", headers: CALL.headers, body: "{}" });
    all[0].hear({ key: "1", head: { status: 409, words: "Conflict", headers: { "content-type": "application/json" } } });
    const r = /** @type {Response} */ (await asked);
    assert.deepEqual([r.ok, r.status, r.statusText, r.headers.get("content-type")], [false, 409, "Conflict", "application/json"]);
    all[0].hear({ key: "1", text: '{"error":' });
    all[0].hear({ key: "1", text: '"no"}' });
    all[0].hear({ key: "1", end: true });
    assert.deepEqual(await r.json(), { error: "no" });
    // Heard a moment ago, it takes the next call at once; the page's socket stays for it.
    void socket.ask("/api/sessions/a/stop", CALL);
    assert.deepEqual([all.length, all[0].readyState, all[0].sent[2].op, all[0].sent[2].path], [1, 1, "ask", "/api/sessions/a/stop"]);
  });

  test("a socket not heard for a while is asked again whether it lives", async (t) => {
    mockTimers(t.mock.timers, { apis: ["Date"] });
    const { all, socket } = made();
    const asked = [socket.ask("/api/x", CALL)];
    all[0].open();
    all[0].hear({ key: "1", here: true });
    t.mock.timers.tick(15_000);
    all[0].hear({ beat: true });
    t.mock.timers.tick(15_000);
    asked.push(socket.ask("/api/y", CALL));
    t.mock.timers.tick(15_000);
    asked.push(socket.ask("/api/z", CALL));
    assert.deepEqual(all[0].sent.map((m) => m.op), ["here", "ask", "ask", "here"]);
    all[0].close();
    assert.deepEqual((await Promise.allSettled(asked)).map((r) => r.status), ["rejected", "rejected", "fulfilled"], "what went is lost with its socket, what did not goes another way");
  });

  test("a socket that does not open, says nothing or carries no calls sends nothing: the call goes another way", async () => {
    const never = made();
    const a = never.socket.ask("/api/x", CALL);
    never.all[0].close();
    assert.equal(await a, null);
    const dead = made();
    dead.socket.tap("run", {}, { frame: () => {}, missing: () => {}, end: () => {}, drop: () => assert.fail("what else it carries was dropped") });
    const b = dead.socket.ask("/api/x", CALL);
    dead.all[0].open();
    assert.equal(await b, null);
    assert.equal(dead.all[0].readyState, 1);
    dead.all[0].hear({ key: "2", here: true });
    assert.deepEqual(dead.all[0].sent.map((m) => m.op), ["follow", "here", "stop"], "a word that comes late sends no call twice");
    const visitors = made();
    const c = visitors.socket.ask("/api/x", CALL);
    visitors.all[0].open();
    visitors.all[0].hear({ key: "1", here: false });
    assert.equal(await c, null);
    assert.equal(await made().socket.ask("/api/x", { ...CALL, body: "x".repeat(8 * 1024 * 1024 + 1) }), null, "one this large goes by itself");
  });

  test("a socket that said nothing in time is asked no more for a while, unless it says a word", async (t) => {
    const { all, socket } = made();
    socket.tap("run", {}, { frame: () => {}, missing: () => {}, end: () => {}, drop: () => {} });
    const first = socket.ask("/api/x", CALL);
    all[0].open();
    assert.equal(await first, null);
    mockTimers(t.mock.timers, { apis: ["Date"], now: Date.now() + 1000 });
    assert.equal(await socket.ask("/api/y", CALL), null, "at once: no other wait for it");
    assert.deepEqual(all[0].sent.map((m) => m.op), ["follow", "here", "stop"]);
    all[0].hear({ key: "1", data: { type: "hello" } });
    void socket.ask("/api/z", CALL);
    assert.equal(all[0].sent.at(-1).op, "here", "heard again, it is asked");
  });

  test("a socket that takes calls and is heard no more is given up: its call is lost, its follow asks again", async (t) => {
    mockTimers(t.mock.timers, { apis: ["Date", "setInterval"] });
    const { all, socket } = made();
    let dropped = 0;
    socket.tap("run", {}, { frame: () => {}, missing: () => {}, end: () => {}, drop: () => void dropped++ });
    const call = socket.ask("/api/x", CALL);
    all[0].open();
    all[0].hear({ key: "2", here: true });
    for (let i = 0; i < 6; i++) {
      t.mock.timers.tick(14_999);
      all[0].hear({ beat: true });
      t.mock.timers.tick(1);
    }
    t.mock.timers.tick(44_998);
    assert.deepEqual([all[0].readyState, dropped], [1, 0], "a word heard just before a look, then two missed: no lost link");
    t.mock.timers.tick(2);
    assert.deepEqual([all[0].readyState, dropped], [3, 1]);
    await assert.rejects(/** @type {Promise<any>} */ (call), TypeError);
  });

  // (fails before: yes — the socket was closed with all it carried: a call accepted before, and one refused beside it)
  test("a socket whose sign-in is over ends the calls under way on it; what follows, and a call it refused, goes on the next", async () => {
    const { all, socket } = made();
    let dropped = 0;
    socket.tap("run", {}, { frame: () => {}, missing: () => {}, end: () => {}, drop: () => void dropped++ });
    const kept = socket.ask("/api/turn", CALL);
    all[0].open();
    all[0].hear({ key: "2", here: true });
    all[0].hear({ key: "2", head: { status: 200, words: "OK", headers: {} } });
    const refused = [socket.ask("/api/a", CALL), socket.ask("/api/b", CALL)];
    const no = { status: 403, words: "Forbidden", headers: { "x-filament-stranger": "1" } };
    all[0].hear({ key: "3", head: no });
    all[0].hear({ key: "4", head: no });
    assert.deepEqual(await Promise.all(refused), [null, null], "each asked another way, for nothing was done");
    assert.deepEqual([dropped, all[0].readyState], [1, 1], "its follow asks again; the call under way stays");
    void socket.ask("/api/c", CALL);
    assert.equal(all.length, 2, "the next call opens another");
    all[0].hear({ key: "2", text: "whole" });
    all[0].hear({ key: "2", end: true });
    assert.equal(await /** @type {Response} */ (await kept).text(), "whole");
    assert.deepEqual([all[0].readyState, all[1].readyState], [3, 0], "its last call over, it closes");

    const told = made();
    const lost = assert.rejects(/** @type {Promise<any>} */ (told.socket.ask("/api/x", CALL)), TypeError);
    told.all[0].open();
    told.all[0].hear({ key: "1", here: true });
    told.all[0].hear({ over: true });
    assert.equal(told.all[0].readyState, 1);
    told.all[0].hear({ key: "1", cut: true });
    await lost;
    assert.equal(told.all[0].readyState, 3);
  });

  test("a connection lost is a TypeError, before its head and after; an abort is the signal's reason, and says stop", async () => {
    const one = made();
    const a = one.socket.ask("/api/x", CALL);
    one.all[0].open();
    one.all[0].hear({ key: "1", here: true });
    one.all[0].close();
    await assert.rejects(/** @type {Promise<any>} */ (a), TypeError);
    const two = made();
    const b = two.socket.ask("/api/x", CALL);
    two.all[0].open();
    two.all[0].hear({ key: "1", here: true });
    two.all[0].hear({ key: "1", head: { status: 200, headers: {} } });
    const r = /** @type {Response} */ (await b);
    two.all[0].hear({ key: "1", cut: true });
    await assert.rejects(r.text(), TypeError);
    const three = made();
    three.socket.tap("run", {}, { frame: () => {}, missing: () => {}, end: () => {}, drop: () => {} });
    const stop = new AbortController();
    const c = three.socket.ask("/api/x", { ...CALL, signal: stop.signal });
    three.all[0].open();
    three.all[0].hear({ key: "2", here: true });
    stop.abort();
    await assert.rejects(/** @type {Promise<any>} */ (c), { name: "AbortError" });
    assert.deepEqual(three.all[0].sent.at(-1), { op: "stop", key: "2" });
  });
});
