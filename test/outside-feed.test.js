// @ts-check
// The feed a hosted Filament tells its website what its chats say by (src/app/outside-feed.js, src/services/outbox.js): in
// order, numbered, again until taken, across restarts; its visitors' chats alone unless told otherwise.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, rmdirSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { fieldLeaf } from "../src/app/config-fields.js";
import { createOutsideFeed } from "../src/app/outside-feed.js";
import { createOutbox } from "../src/services/outbox.js";
import { embedSettings } from "../src/services/embed.js";
import { hosted, website } from "./helpers/embed.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

/** A website's address for the feed: what it was sent, and what it answers. */
async function siteServer() {
  /** @type {{ feed: string, name: string, items: any[], auth: string | undefined }[]} */
  const got = [];
  const state = { status: 200 };
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      if (state.status === 200) got.push({ ...JSON.parse(raw), auth: req.headers.authorization });
      res.writeHead(state.status).end();
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  return { got, state, url: `http://localhost:${port}/feed`, items: () => got.flatMap((g) => g.items), close: () => new Promise((r) => (server.closeAllConnections(), server.close(r))) };
}

describe("the outbox", () => {
  const boxOf = (/** @type {string} */ file, /** @type {any} */ o = {}) => {
    /** @type {[string, number[]][]} */
    const sent = [];
    const s = { refuse: false };
    const box = createOutbox({ file, againMs: 5, send: async (b) => { if (s.refuse) throw new Error("away"); sent.push([b.feed, b.items.map((i) => i.n)]); }, ...o });
    return { box, sent, s };
  };

  test("what is not taken is sent again, in order, by its own numbers", async () => {
    const { box, sent, s } = boxOf(join(scratchDir("filament-outbox-"), "feed.jsonl"));
    s.refuse = true;
    await box.put([{ a: 1 }, { a: 2 }]);
    await box.put([{ a: 3 }]);
    await until(() => box.state().why === "away", "the refusal");
    assert.equal(box.state().waiting, 3);
    s.refuse = false;
    await until(() => box.state().waiting === 0, "all taken");
    assert.deepEqual(sent.flatMap(([, n]) => n), [1, 2, 3]);
    await box.close();
  });

  test("a restart sends what was not taken under the numbers it had, then its own from 1 under a name of its own", async () => {
    const file = join(scratchDir("filament-outbox-"), "feed.jsonl");
    const one = boxOf(file);
    one.s.refuse = true;
    await one.box.put([{ a: 1 }, { a: 2 }], { "run:r1": { upTo: 7 } });
    await one.box.close();
    appendFileSync(file, '{"feed":"cut sho');
    const two = boxOf(file);
    assert.deepEqual(two.box.marks.get("run:r1"), { upTo: 7 });
    await two.box.put([{ a: 3 }], { "run:r1": null });
    await until(() => two.box.state().waiting === 0, "all taken");
    assert.deepEqual(two.sent.map(([, n]) => n), [[1, 2], [1]]);
    assert.notEqual(two.sent[0][0], two.sent[1][0]);
    await two.box.close();
    const three = boxOf(file);
    assert.deepEqual([three.box.state().waiting, three.box.marks.size], [0, 0], "what was taken is not kept");
    await three.box.close();
  });

  test("what waited at a start waits since that start, and what does not fit any more is let go of", async () => {
    const file = join(scratchDir("filament-outbox-"), "feed.jsonl");
    const one = boxOf(file);
    one.s.refuse = true;
    await one.box.put([{ chat: "a" }, { chat: "b" }], { "chat:a": 1, "chat:b": 1 });
    await one.box.close();
    let t = 5000;
    const two = boxOf(file, { now: () => t });
    t = 90_000;
    assert.deepEqual([two.box.state().waiting, two.box.state().since], [2, 5000]);
    await two.box.drop((i) => i.chat === "a", { "chat:b": null });
    assert.deepEqual([two.box.state().waiting, [...two.box.marks.keys()]], [1, ["chat:a"]]);
    await two.box.close();
    const three = boxOf(file);
    assert.deepEqual([three.box.state().waiting, [...three.box.marks.keys()]], [1, ["chat:a"]]);
    await three.box.close();
  });

  test("past its fill it takes no more until some is sent", async () => {
    const { box, s } = boxOf(join(scratchDir("filament-outbox-"), "feed.jsonl"), { fullBytes: 50 });
    s.refuse = true;
    await box.put([{ a: "x".repeat(80) }]);
    assert.equal(box.full, true);
    s.refuse = false;
    await until(() => !box.full, "room again");
    await box.close();
  });
});

describe("a hosted Filament's feed", () => {
  /** @type {Awaited<ReturnType<typeof siteServer>>} */
  let web;
  /** @type {Awaited<ReturnType<typeof hosted>>} */
  let h;
  /** @type {Awaited<ReturnType<Awaited<ReturnType<typeof hosted>>["visitor"]>>} */
  let ana;
  before(async () => {
    web = await siteServer();
    h = await hosted({ lead: { toolsOff: [] }, embed: { feed: { url: web.url, token: "t0k", chats: "visitors" } }, start: { overrides: { outsideFeed: { gatherMs: 20, box: { againMs: 20 } } } } });
    ana = await h.visitor({ approve: true });
  });
  after(async () => {
    await h.stop();
    await web.close();
  });
  const turn = (/** @type {string} */ chat, /** @type {any} */ content) => ana.json(`/api/sessions/${chat}/turns`, { method: "POST", body: { content, stream: false } });
  const of = (/** @type {string} */ chat) => web.items().filter((i) => i.chat === chat);
  const ended = (/** @type {string} */ chat, /** @type {number} */ n) => until(() => of(chat).filter((i) => i.type === "turn" && i.state !== "running").length >= n && of(chat).some((i) => i.type === "cost"), `${n} turn(s) told`);

  test("a chat is told whole and in order: its message, words, steps, sub-agent and cost", async () => {
    const chat = await h.chat(ana);
    await turn(chat, "WRITE a.txt");
    await turn(chat, "TEAM");
    await ended(chat, 2);
    await until(() => of(chat).some((i) => i.requests === 6), "each request's cost told");
    const all = of(chat);
    assert.deepEqual([all[0].type, all[0].visitor], ["chat", "ana"]);
    const first = all.filter((i) => i.turn === 1);
    assert.deepEqual(first.map((i) => [i.type, i.by ?? i.state ?? i.tool, i.text ?? i.subject ?? ""]), [["turn", "running", ""], ["message", "person", "WRITE a.txt"], ["step", "write", "a.txt"], ["message", "agent", "MODEL ANSWER"], ["turn", "done", ""]]);
    const agent = all.filter((i) => i.type === "agent");
    assert.deepEqual(agent.map((i) => [i.state, i.about ?? i.report]), [["running", "Look round"], ["done", "MODEL ANSWER"]]);
    assert.equal(agent[0].id, agent[1].id);
    const cost = all.filter((i) => i.type === "cost").at(-1);
    assert.equal(cost.requests, 6);
    assert.ok(cost.by.every((/** @type {any} */ r) => r.provider && r.model), "each row names its provider and model");
    const by = Object.fromEntries(cost.by.map((/** @type {any} */ r) => [r.agent ?? "", r.requests]));
    assert.deepEqual(Object.keys(by).sort(), ["", "builder"], "each agent's own part, a sub-agent's by its card's tag");
    assert.deepEqual([by[""] + by.builder, by.builder], [6, cost.agents.requests]);
    assert.equal(cost.unpriced, 6, "a model with no price is said to have none, never to cost nothing");
    assert.deepEqual([web.got[0].auth, web.got[0].name], ["Bearer t0k", "hosted"]);
    const numbers = web.items().map((i) => i.n);
    assert.deepEqual(numbers, numbers.map((_, i) => i + 1), "numbered with no gap");
  });

  test("a question waits open, and a picture goes by a name the website fetches it by", async () => {
    const chat = await h.chat(ana);
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    await turn(chat, [{ type: "text", text: "PICK" }, { type: "image", source: { type: "base64", media_type: "image/png", data: png } }]);
    await ended(chat, 1);
    const question = of(chat).find((i) => i.type === "question");
    assert.deepEqual([question.text, question.options, question.state], ["Which colour?", ["red", "blue"], "open"]);
    assert.equal(of(chat).filter((i) => i.type === "turn").at(-1).state, "paused");
    const ref = of(chat).find((i) => i.type === "message").pictures[0].ref;
    const path = `/embed/v1/pictures/${ref}`;
    const { createHash } = await import("node:crypto");
    const r = await fetch(h.door + path, { headers: { authorization: `Bearer ${h.site.ticket({ use: "call", method: "GET", path, body: createHash("sha256").update("").digest("base64url") })}` } });
    assert.deepEqual([r.status, r.headers.get("content-type"), Buffer.from(await r.arrayBuffer()).toString("base64")], [200, "image/png", png]);
    const copy = await h.site.call(h.door, "GET", `/embed/v1/chats/${chat}/turns`);
    assert.deepEqual([copy.status, copy.body.turns[0].message.text, copy.body.turns[0].message.pictures[0].ref], [200, "PICK", ref]);
  });

  test("an address away is told it all once it is back, and a chat deleted is said", async () => {
    const chat = await h.chat(ana);
    web.state.status = 503;
    await turn(chat, "make");
    await until(async () => /503/.test((await h.site.call(h.door, "GET", "/embed/v1/state")).body.feed?.why || ""), "the refusal said");
    assert.equal(of(chat).length, 0);
    web.state.status = 200;
    await ended(chat, 1);
    await h.site.call(h.door, "DELETE", `/embed/v1/chats/${chat}`);
    await until(() => of(chat).at(-1)?.type === "deleted", "the deletion told");
  });

  test("a chat of the person's own is not told of, nor given by the website's call", async () => {
    const own = await h.own();
    await h.t.api(`/api/sessions/${own}/turns`, { method: "POST", body: { content: "private", stream: false, model: "agent/m-1" } });
    const chat = await h.chat(ana);
    await turn(chat, "make");
    await ended(chat, 1);
    assert.deepEqual(of(own), []);
    assert.equal((await h.site.call(h.door, "GET", `/embed/v1/chats/${own}/turns`)).status, 404);
  });

  test("a key said in a chat is masked in the copy the website asks for too", async () => {
    const chat = await h.chat(ana);
    const key = `sk-ant-api03-${"abcdefghij0123456789".repeat(3)}`;
    await turn(chat, `use ${key}`);
    const copy = await h.site.call(h.door, "GET", `/embed/v1/chats/${chat}/turns`);
    assert.match(copy.body.turns[0].message.text, /^use /);
    assert.ok(!JSON.stringify(copy.body).includes(key.slice(0, 40)));
  });

  test("its secret is masked in the settings a page reads", async () => {
    const state = await (await h.t.api("/api/state")).json();
    assert.deepEqual([state.config.server.embed.feed.token, state.config.server.embed.feed.url], ["__SECRET__", web.url]);
  });
});

test("what a stop left untold is told at the next start, a chat deleted meanwhile too", async () => {
  const web = await siteServer();
  const dataDir = scratchDir("filament-feed-restart-");
  const start = { dataDir, keep: true, overrides: { outsideFeed: { gatherMs: 20, box: { againMs: 20 } } } };
  const embed = { feed: { url: web.url, chats: "visitors" } };
  try {
    web.state.status = 503;
    const one = await hosted({ embed, start });
    const ana = await one.visitor();
    const chat = await one.chat(ana);
    await ana.json(`/api/sessions/${chat}/turns`, { method: "POST", body: { content: "make", stream: false } });
    await one.stop();
    assert.equal(web.got.length, 0);
    web.state.status = 200;
    const two = await hosted({ embed, start });
    try {
      await until(() => web.items().some((i) => i.type === "cost"), "the first start's news");
      assert.deepEqual(web.items().filter((i, n) => i.type !== "chat" || !n).map((i) => [i.type, i.text ?? i.state ?? ""]), [["chat", ""], ["turn", "running"], ["message", "make"], ["message", "MODEL ANSWER"], ["turn", "done"], ["cost", ""]]);
      const again = await (await two.visitor()).json(`/api/sessions/${chat}/turns`, { method: "POST", body: { content: "more", stream: false } });
      assert.equal(again.status, 200);
      await until(() => web.items().some((i) => i.turn === 2 && i.state === "done"), "the second start's own");
      assert.ok(new Set(web.got.map((g) => g.feed)).size >= 2, "each start numbers its own under its own name");
    } finally {
      await two.stop();
    }
  } finally {
    await web.close();
  }
});

/**
 * A Filament's chats and runs stood in, for what the feed reads of them: `turn` adds a turn, `news` says something moved.
 * What the feed sends lands in `sent`, each with the origin it went to; `away` refuses it.
 */
function stoodIn(dataDir = scratchDir("filament-feed-read-")) {
  /** @type {Map<string, any>} */
  const chats = new Map();
  /** @type {Map<string, any>} */
  const logs = new Map();
  /** @type {Set<(p: any, e: any) => void>} */
  const ears = new Set();
  const s = { away: false, refuses: "", gone: new Set(), t: 1000, sent: /** @type {any[]} */ ([]), agents: /** @type {Record<string, any>} */ ({}), whys: /** @type {string[]} */ ([]) };
  const headOf = (/** @type {string} */ id) => {
    const c = chats.get(id);
    return c ? { id, kind: "interactive", title: c.title, turns: c.turns.length, last_at: s.t } : null;
  };
  const archive = {
    chainHead: headOf,
    wasDeleted: (/** @type {string} */ id) => s.gone.has(id),
    getTurns: (/** @type {string} */ id, /** @type {any} */ { from, to }) => chats.get(id).turns.filter((/** @type {any} */ t) => t.n >= from && t.n <= to).map((/** @type {any} */ t) => ({ id: t.turnId, n: t.n, started_at: t.startedAt })),
    metaOf: (/** @type {string} */ id) => ({ visitor: chats.get(id)?.visitor }),
    turnOutline: (/** @type {string} */ id) => chats.get(id).turns,
    rewoundOf: (/** @type {string} */ id) => chats.get(id).turns.filter((/** @type {any} */ t) => t.meta.rewound),
    turnBodies: (/** @type {string} */ id, /** @type {any} */ { after }) => chats.get(id).turns.filter((/** @type {any} */ t) => t.n > after).map((/** @type {any} */ t) => ({ ...t })),
    listChains: () => [...chats.keys()].map(headOf),
  };
  const make = (/** @type {any} */ more = {}) =>
    createOutsideFeed({
      dataDir,
      name: () => "hosted",
      archive: () => archive,
      transcript: (id, { ns }) => ({ turns: chats.get(id).turns.filter((/** @type {any} */ t) => ns.includes(t.n)).map((/** @type {any} */ t) => ({ ...t, open: !t.final })) }),
      agent: (_chat, id) => s.agents[id] ?? null,
      runs: /** @type {any} */ ({
        getRun: (/** @type {string} */ id) => logs.get(id)?.meta ?? null,
        events: (/** @type {string} */ id, /** @type {any} */ { since = 0, limit = 5000, types }) => {
          const l = logs.get(id);
          return l && { gap: l.gap ?? null, events: l.events.filter((/** @type {any} */ e) => e.n > since && types.includes(e.type)).slice(0, limit) };
        },
        keepImages: () => ({ images: [] }),
      }),
      events: { subscribe: (_t, fn) => (ears.add(fn), () => ears.delete(fn)) },
      ready: () => true,
      now: () => s.t,
      log: (_l, m) => void s.whys.push(m),
      gatherMs: 1,
      retryMs: 10,
      box: { againMs: 2 },
      fetch: /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o) => {
        if (s.away) return new Response(null, { status: 503 });
        if (s.refuses && o.body.includes(s.refuses)) return new Response(null, { status: 413 });
        s.sent.push(...JSON.parse(o.body).items.map((/** @type {any} */ i) => ({ ...i, to: new URL(url).origin })));
        return new Response(null, { status: 204 });
      }),
      ...more,
    });
  return {
    s,
    chats,
    logs,
    dataDir,
    make,
    chat: (/** @type {string} */ id, /** @type {string | undefined} */ visitor = undefined) => void chats.set(id, { title: id, visitor, turns: [] }),
    /** A turn that ran and ended, its run's log beside it unless `log` is false. */
    turn(/** @type {string} */ id, /** @type {string} */ text, /** @type {any} */ { events = [], log = true, over = true, meta = {}, run = "" } = {}) {
      const c = chats.get(id);
      const n = c.turns.length + 1;
      run ||= `${id}-r${n}`;
      c.turns.push({ n, turnId: n, startedAt: ++s.t, endedAt: over ? ++s.t : null, requestIds: [run], meta, user: { content: text }, work: [], tools: [], final: over ? { role: "assistant", content: `answer to ${text}` } : null });
      if (log) logs.set(run, { meta: { kind: "agent-turn", endedAt: over ? s.t : null, status: over ? "done" : "running", meta: { chain: id } }, events: [...events, { type: "round-text", round: 1, text: `answer to ${text}` }, ...(over ? [{ type: "run-end", status: "done" }] : [])].map((e, i) => ({ n: i + 1, ts: s.t, ...e })) });
      return run;
    },
    news: (/** @type {string} */ id, topic = "turns", /** @type {any} */ p = {}) => ears.forEach((fn) => fn({ chainId: id, ...p }, { topic })),
  };
}
const feedTo = (/** @type {string} */ origin, all = false) => ({ url: `${origin}/feed`, token: "", all });

describe("what the feed reads", () => {
  test("where the feed moves to its visitors' chats alone, nothing of the person's own that waited goes out; another website is told from then on", async () => {
    const f = stoodIn();
    const feed = f.make();
    await feed.apply(feedTo("https://a.example", true));
    f.s.away = true;
    f.chat("own");
    f.chat("hers", "ana");
    for (const id of ["own", "hers"]) (f.turn(id, `words of ${id}`), f.news(id));
    await until(() => feed.waits()?.waiting === 10, "both chats' items waiting");
    await feed.apply(feedTo("https://a.example"));
    f.s.away = false;
    await until(() => !feed.waits(), "all taken");
    assert.deepEqual([...new Set(f.s.sent.map((i) => i.chat))], ["hers"]);
    assert.ok(f.s.sent.some((i) => i.text === "words of hers"));

    f.s.away = true;
    f.turn("hers", "for the first website");
    f.news("hers");
    await until(() => (feed.waits()?.waiting ?? 0) > 4, "its second turn waiting");
    f.s.t += 1000;
    await feed.apply(feedTo("https://b.example"));
    f.s.away = false;
    f.turn("hers", "for the second");
    f.news("hers");
    await until(() => f.s.sent.some((i) => i.text === "answer to for the second"), "the second website told");
    assert.deepEqual(f.s.sent.filter((i) => i.to === "https://b.example" && i.by === "person").map((i) => i.text), ["for the second"]);
    await feed.close();
  });

  test("news a stop cut off before it was read is found at the next start, each turn's message with it", async () => {
    const f = stoodIn();
    const one = f.make({ ready: () => false });
    await one.apply(feedTo("https://a.example"));
    f.chat("c", "ana");
    for (let i = 1; i <= 7; i++) f.turn("c", `ask ${i}`);
    await one.close();
    const two = f.make();
    await two.apply(feedTo("https://a.example"));
    await until(() => !two.waits(), "all told");
    assert.deepEqual(f.s.sent.filter((i) => i.by === "person").map((i) => [i.turn, i.text]), [1, 2, 3, 4, 5, 6, 7].map((i) => [i, `ask ${i}`]));
    const n = f.s.sent.length;
    f.news("c");
    await until(() => !two.waits(), "read again");
    assert.equal(f.s.sent.length, n, "nothing is told twice");
    await two.close();
  });

  test("a turn whose log is gone, or has a gap, is told from the chat itself, under a run of its own", async () => {
    const f = stoodIn();
    const feed = f.make();
    await feed.apply(feedTo("https://a.example"));
    f.chat("c", "ana");
    f.turn("c", "no log", { log: false });
    /** @type {any} */ (f.logs.get(f.turn("c", "a gap"))).gap = { requested: 0, firstAvailable: 9 };
    f.news("c");
    await until(() => f.s.sent.filter((i) => i.type === "turn" && i.state === "done").length === 2, "both told");
    for (const n of [1, 2]) {
      const told = f.s.sent.filter((i) => i.turn === n);
      assert.deepEqual(told.map((i) => i.type), ["turn", "message", "message", "turn"]);
      assert.deepEqual(told[0].runs, [told[0].run]);
      assert.match(told[0].run, /^copy-/);
    }
    await feed.close();
  });

  test("the turns a rewind took are said to be undone, and how many there are as they come", async () => {
    const f = stoodIn();
    const feed = f.make();
    await feed.apply(feedTo("https://a.example"));
    f.chat("c", "ana");
    for (const words of ["one", "two", "three"]) f.turn("c", words);
    f.news("c");
    await until(() => f.s.sent.at(-1)?.type === "turn" && f.s.sent.at(-1).turn === 3, "three turns");
    for (const t of f.chats.get("c").turns.slice(1)) t.meta.rewound = { line: "r1" };
    f.turn("c", "two again");
    f.news("c");
    await until(() => f.s.sent.at(-1)?.turn === 4 && f.s.sent.at(-1).state === "done", "the fourth");
    assert.deepEqual(f.s.sent.filter((i) => i.type === "chat").map((i) => [i.turns, i.undone]), [[3, []], [4, [[2, 3]]]]);
    await feed.close();
  });

  test("a sub-agent that ends after the turn that sent it is told as ended", async () => {
    const f = stoodIn();
    const feed = f.make();
    await feed.apply(feedTo("https://a.example"));
    f.chat("c", "ana");
    f.s.agents.sa_1 = { status: "running", exchanges: [{ status: "running" }] };
    const run = f.turn("c", "send one off", { events: [{ type: "subagent-start", agentId: "sa_1", agent: "Artist", description: "Draw" }] });
    f.news("c");
    await until(() => f.s.sent.some((i) => i.type === "turn" && i.state === "done"), "the turn over");
    assert.deepEqual(f.s.sent.filter((i) => i.type === "agent").map((i) => i.state), ["running"]);
    f.s.agents.sa_1 = { status: "done", exchanges: [{ status: "done", startedAt: 10, endedAt: 40, report: "Drawn", spentUsd: 0.2 }] };
    f.news("c", "subagents", { type: "subagent", id: "sa_1" });
    await until(() => f.s.sent.filter((i) => i.type === "agent").length === 2, "its end");
    const { state, ms, report, usd, turn } = f.s.sent.at(-1);
    assert.deepEqual({ state, ms, report, usd, turn, run: f.s.sent.at(-1).run }, { state: "done", ms: 30, report: "Drawn", usd: 0.2, turn: 1, run });
    await feed.close();
  });

  test("a turn Filament began itself is said to be its own, with none of what it carried", async () => {
    const f = stoodIn();
    const feed = f.make();
    await feed.apply(feedTo("https://a.example"));
    f.chat("c", "ana");
    f.turn("c", "the output of a command", { meta: { by: "wake" } });
    f.news("c");
    await until(() => f.s.sent.at(-1)?.state === "done", "told");
    assert.deepEqual(f.s.sent.filter((i) => i.turn === 1).map((i) => [i.type, i.by ?? ""]), [["turn", "filament"], ["message", "agent"], ["turn", ""]]);
    await feed.close();
  });

  test("where an older copy of the chats is put back, the turns made since are told, and no chat it lacks is said to be deleted", async () => {
    const f = stoodIn();
    const first = f.make();
    await first.apply(feedTo("https://a.example"));
    for (const id of ["c", "newer", "gone"]) f.chat(id, "ana");
    for (const words of ["one", "two", "three"]) f.turn("c", words);
    f.turn("newer", "hello");
    f.turn("gone", "hello");
    for (const id of ["c", "newer", "gone"]) f.news(id);
    await until(() => f.s.sent.filter((i) => i.type === "turn" && i.state === "done").length === 5, "all told");
    await first.close();
    f.s.sent.length = 0;
    f.chats.get("c").turns.splice(1);
    f.chats.delete("newer");
    f.chats.delete("gone");
    f.s.gone.add("gone");
    for (const words of ["two again", "three again", "four"]) f.turn("c", words, { run: `new-${words}` });
    const second = f.make();
    await second.apply(feedTo("https://a.example"));
    await until(() => f.s.sent.some((i) => i.turn === 4 && i.state === "done"), "the turns made since");
    assert.deepEqual(f.s.sent.filter((i) => i.by === "person").map((i) => [i.turn, i.text]), [[2, "two again"], [3, "three again"], [4, "four"]]);
    await until(() => !second.waits(), "the rest");
    assert.deepEqual(f.s.sent.filter((i) => i.type === "deleted").map((i) => [i.chat, i.visitor]), [["gone", "ana"]]);
    await second.close();
  });

  test("an item its address never takes goes without its words, and holds none of the others back", async () => {
    const f = stoodIn();
    const feed = f.make({ box: { againMs: 1 } });
    f.s.refuses = "TOO BIG";
    await feed.apply(feedTo("https://a.example"));
    f.chat("c", "ana");
    f.turn("c", "one");
    f.turn("c", "this is TOO BIG");
    f.turn("c", "three");
    f.news("c");
    await until(() => f.s.sent.some((i) => i.turn === 3 && i.state === "done"), "the turn after it");
    const told = f.s.sent.filter((i) => i.turn === 2 && i.type === "message");
    assert.deepEqual(told.map((i) => [i.by, i.text, i.left]), [["person", undefined, true], ["agent", undefined, true]]);
    const numbers = f.s.sent.map((i) => i.n);
    assert.deepEqual(numbers, numbers.map((_, i) => i + 1), "in order, with no gap");
    await feed.close();
  });

  test("a key in a chat's words goes out masked, what the chat keeps out left out, and a very long text cut", async () => {
    const f = stoodIn();
    const feed = f.make({ redactor: () => (/** @type {string} */ t) => t.replaceAll("Payroll", "…") });
    await feed.apply(feedTo("https://a.example"));
    f.chat("c", "ana");
    const key = `sk-ant-api03-${"abcdefghij0123456789".repeat(3)}`;
    f.turn("c", `Payroll uses ${key}`);
    f.turn("c", "x".repeat(300_000));
    f.news("c");
    await until(() => f.s.sent.some((i) => i.turn === 2 && i.state === "done"), "both told");
    assert.ok(!JSON.stringify(f.s.sent).includes(key.slice(0, 40)) && !JSON.stringify(f.s.sent).includes("Payroll"));
    const long = f.s.sent.find((i) => i.turn === 2 && i.by === "person");
    assert.deepEqual([long.text.length, long.cut], [250_000, true]);
    await feed.close();
  });

  test("a drive that refuses the feed's file at first only delays it, and why is said", async () => {
    const f = stoodIn();
    const file = join(f.dataDir, "feed.jsonl");
    mkdirSync(file);
    const feed = f.make();
    await feed.apply(feedTo("https://a.example"));
    const at = feed.waits();
    assert.ok(at?.why, "the state says why");
    f.s.t += 70_000;
    assert.equal(feed.waits()?.since, at?.since, "and since when, so it holds no stop for ever");
    rmdirSync(file);
    await until(() => !feed.waits(), "begun");
    f.chat("c", "ana");
    f.turn("c", "hello");
    f.news("c");
    await until(() => f.s.sent.some((i) => i.text === "hello"), "told");
    assert.equal(f.s.whys.length, 1, "said once");
    await feed.close();
  });
});

test("its secret is set where secrets are, never read or written as a setting's words", () => {
  assert.throws(() => fieldLeaf("server.embed.feed.token"), /holds credentials/);
});

test("the feed goes to https, or to this computer; anything else keeps the door shut and says why", () => {
  const site = website();
  assert.equal(embedSettings({ embed: site.settings() }).settings.feed, null);
  assert.deepEqual(embedSettings({ embed: site.settings({ feed: { url: "https://a.example/feed", token: "x", chats: "all" } }) }).settings.feed, { url: "https://a.example/feed", token: "x", all: true });
  const bad = embedSettings({ embed: site.settings({ feed: { url: "http://a.example/feed" } }) });
  assert.match(bad.problem, /server\.embed\.feed\.url/);
  assert.equal(bad.settings.feed, null);
});
