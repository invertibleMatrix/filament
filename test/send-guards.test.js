// @ts-check
// What a write says it counts on (services/session-writers.js `GUARDS`), so one kept back for a while — a phone's, sent
// as its network comes back — never lands on what moved meanwhile: `x-filament-writer: held`, its tab writes the chat
// still; `x-filament-asks: none`, nothing waits there that its words would answer. Refused, it names which did not hold.
// (fails before: yes — a message kept back took the chat over, or answered a question it was not written for)
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { until, readEvents } from "./helpers/wait.js";
import { SessionWriters, writeRefusal } from "../src/services/session-writers.js";

const HELD = { "x-filament-writer": "held" };
const NO_ASK = { "x-filament-asks": "none" };

test("a write that counts on its tab writing the chat goes from that tab alone, and takes the chat over in no case", () => {
  const writers = new SessionWriters();
  const by = (/** @type {string} */ tab, /** @type {Record<string, string>} */ headers = HELD) => writeRefusal(writers, /** @type {any} */ ({ headers: { "x-filament-tab": tab, ...headers } }), "c1");
  const shut = [writers.connect("A"), writers.connect("B")];
  const gone = { error: "this window does not write this chat any more, so this did not go", readOnly: true, guard: "writer" };
  assert.deepEqual(by("A"), gone, "nobody writes it: this tab neither");
  assert.equal(by("A", {}), null, "one that counts on nothing goes, as ever");
  writers.open("A", "c1");
  assert.equal(by("A"), null);
  const refused = { error: "this chat is open for writing in another window now, so this did not go", readOnly: true, guard: "writer" };
  assert.deepEqual(by("B"), refused);
  assert.deepEqual(by("B", { ...HELD, "x-filament-take": "c1" }), refused, "a take beside it is not read");
  assert.deepEqual(by(""), refused, "a write that names no tab holds nothing");
  assert.equal(writers.writerOf("c1"), "A");
  assert.deepEqual(by("B", {}), { error: writers.refusal("c1", "B"), readOnly: true }, "a refusal of no guard names none");
  shut[0]();
  assert.deepEqual(by("A"), gone, "its stream ended: the chat is let go");
  shut[1]();
});

describe("against a running Filament", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */ let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */ let shim;
  before(async () => {
    up = await fakeUpstream((call) => {
      const last = (call.body?.messages || []).at(-1);
      const asks = JSON.stringify(last?.content || "").includes("ask me") && !JSON.stringify(last.content).includes("tool_result");
      return anthropicReply(asks ? "" : "ok", {
        model: "m-1", stop: asks ? "tool_use" : "end_turn",
        ...(asks ? { blocks: [{ type: "tool_use", id: "q1", name: "ask", input: { question: "Which name?" } }] } : {}),
      });
    });
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
  });

  /** A chat, and two windows whose streams are open. @param {string} name */
  const chat = async (name) => {
    const { id } = await (await shim.api("/api/sessions", { method: "POST", body: { cwd: shim.dataDir, model: "m-1" } })).json();
    const [A, B] = [`${name}A`, `${name}B`];
    const feeds = [];
    for (const tab of [A, B]) feeds.push(readEvents(await shim.api(`/api/events?tab=${tab}`)));
    await until(() => feeds.every((f) => f.events.some((e) => e.data?.type === "hello")), "both windows' streams");
    const open = async (/** @type {string} */ tab, /** @type {any} */ o = {}) => (await shim.api("/api/tabs/open", { method: "PUT", body: { chainId: id, ...o }, headers: { "x-filament-tab": tab } })).json();
    const turn = async (/** @type {string} */ tab, /** @type {string} */ content, /** @type {any} */ headers = {}, /** @type {any} */ more = {}) => {
      const r = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false, ...more }, headers: { "x-filament-tab": tab, ...headers } });
      return { status: r.status, body: await r.json() };
    };
    const turns = async () => (await (await shim.api(`/api/sessions/${id}/transcript`)).json()).turns.length;
    return { id, A, B, open, turn, turns, close: () => Promise.all(feeds.map((f) => f.stop())) };
  };

  test("a message that counts on its window goes from it, and is refused once another took the chat; the window's answer names the guards", async () => {
    const c = await chat("w");
    try {
      assert.deepEqual((await c.open(c.A)).guards, ["writer", "asks"]);
      assert.equal((await c.turn(c.A, "one", HELD)).status, 200);
      assert.equal((await c.open(c.B, { take: true })).you, true);
      const late = await c.turn(c.A, "two", { ...HELD, "x-filament-take": c.id });
      assert.deepEqual([late.status, late.body.guard, late.body.readOnly], [409, "writer", true]);
      assert.equal((await c.open(c.A, { peek: true })).writer, c.B, "nothing taken over");
      const set = await shim.api(`/api/sessions/${c.id}/settings`, { method: "PATCH", body: { patch: { loop: { permissions: "read-only" } } }, headers: { "x-filament-tab": c.A, ...HELD } });
      assert.deepEqual([set.status, (await set.json()).guard], [409, "writer"], "any write to the chat, as a turn");
      assert.equal(await c.turns(), 1, "the refused message left nothing");
    } finally {
      await c.close();
    }
  });

  test("taken over while its body was on the way, it is refused all the same", async () => {
    const c = await chat("b");
    try {
      await c.open(c.A);
      for (const [method, path, body] of /** @type {const} */ ([["POST", "turns", { content: "slow", stream: false }], ["PATCH", "settings", { patch: { loop: { permissions: "read-only" } } }]])) {
        await c.open(c.A, { take: true });
        const url = new URL(`${shim.url}/api/sessions/${c.id}/${path}`);
        const text = JSON.stringify(body);
        const answer = new Promise((resolve, reject) => {
          const req = http.request(url, { method, headers: { ...shim.headers, "content-type": "application/json", "content-length": Buffer.byteLength(text), "x-filament-tab": c.A, ...HELD } }, (res) => {
            let out = "";
            res.on("data", (d) => (out += d));
            res.on("end", () => resolve([res.statusCode, JSON.parse(out).guard]));
          });
          req.on("error", reject);
          req.write(text.slice(0, 5));
          void new Promise((r) => setTimeout(r, 150)).then(() => c.open(c.B, { take: true })).then(() => req.end(text.slice(5)), reject);
        });
        assert.deepEqual(await answer, [409, "writer"], path);
      }
      assert.equal(await c.turns(), 0);
    } finally {
      await c.close();
    }
  });

  test("a message written while nothing waited answers no question that came since; one without the word answers it as ever", async () => {
    const c = await chat("q");
    try {
      await c.open(c.A);
      assert.equal((await c.turn(c.A, "hello", NO_ASK)).status, 200, "nothing waits");
      assert.equal((await c.turn(c.A, "ask me", { ...HELD, ...NO_ASK })).status, 200);
      const kept = await c.turn(c.A, "and another thing", { ...HELD, ...NO_ASK });
      assert.deepEqual([kept.status, kept.body.guard, kept.body.readOnly], [409, "asks", undefined]);
      const waits = async () => (await (await shim.api(`/api/sessions/${c.id}/transcript`)).json()).paused?.question ?? null;
      assert.equal(await waits(), "Which name?", "the question waits on");
      assert.equal((await c.turn(c.A, "a.txt", HELD)).status, 200);
      assert.equal(await waits(), null);
    } finally {
      await c.close();
    }
  });

  test("a message sent again is told that it went, whatever moved since", async () => {
    const c = await chat("s");
    try {
      await c.open(c.A);
      assert.equal((await c.turn(c.A, "ask me", { ...HELD, ...NO_ASK }, { sendId: "send-0001" })).status, 200);
      await c.open(c.B, { take: true });
      const again = await c.turn(c.A, "ask me", { ...HELD, ...NO_ASK }, { sendId: "send-0001" });
      assert.deepEqual([again.status, again.body.sent, again.body.guard], [409, true, undefined]);
    } finally {
      await c.close();
    }
  });
});
