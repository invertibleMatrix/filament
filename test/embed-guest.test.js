// @ts-check
// What a website's visitor reaches of Filament (src/http/admin/embed.js): of every address the admin API has, the ones
// its table names, of their own chats alone, each answer and each event without what is not theirs.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUEST_FAILED, GUEST_ROUTES, GUEST_RUN_EVENTS, answerGuest, guestEvent, guestFeed } from "../src/http/admin/embed.js";
import { onlyAsks } from "../src/adapters/agents/asks.js";
import { hosted } from "./helpers/embed.js";
import { scaledMs, until } from "./helpers/wait.js";

const ROUTES = readFileSync(new URL("./fixtures/admin-routes.txt", import.meta.url), "utf8").split(/\r?\n/).filter(Boolean);
/** A row of the table as the route list writes it. @param {string} key */
const listed = (key) => key.replace(" /", " /api/").replace(/:[a-z]+/g, "*");
/** What Filament does not tell a visitor, by the names it goes by. */
const OURS = /"(?:model|models|upstream|provider|costUsd|spentUsd|childCostUsd|inputTokens|outputTokens|tokensIn|tokensOut|usage|settings|cwd|root|project|projectId)"/;

describe("a visitor and the admin API", () => {
  /** @type {Awaited<ReturnType<typeof hosted>>} */
  let h;
  /** @type {Awaited<ReturnType<typeof h.visitor>>} */
  let ana;
  /** @type {Awaited<ReturnType<typeof h.visitor>>} */
  let bob;
  /** Ana's chat, with a file written, a sub-agent and a question; Bob's; the person's own, with a run each. */
  const chats = { ana: "", bob: "", own: "" };
  const S = (/** @type {string} */ id) => `/api/sessions/${id}`;
  /** @param {Awaited<ReturnType<typeof h.visitor>>} who @param {string} chat @param {string} content */
  const turn = async (who, chat, content) => {
    const r = await who.json(`${S(chat)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, `${content}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  /** @param {string} chat @returns {Promise<any[]>} */
  const runsOf = async (chat) => (await (await h.t.api("/api/runs?limit=50")).json()).runs.filter((/** @type {any} */ r) => r.meta?.chain === chat);
  before(async () => {
    h = await hosted();
    ana = await h.visitor();
    bob = await h.visitor({ sub: "bob" });
    chats.ana = await h.chat(ana);
    chats.bob = await h.chat(bob);
    chats.own = await h.own();
    for (const words of ["hello", "WRITE a.txt", "TEAM", "PICK one"]) await turn(ana, chats.ana, words);
    await turn(bob, chats.bob, "hello, I am bob");
    const own = await h.t.api(`${S(chats.own)}/turns`, { method: "POST", body: { content: "the person's words", stream: false } });
    assert.equal(own.status, 200, await own.text());
  });
  after(() => h?.stop());

  test("of every address there is, the table's alone are there: any other answers as one that is not", async () => {
    const theirs = new Set(Object.keys(GUEST_ROUTES).map(listed));
    assert.deepEqual([...theirs].filter((r) => !ROUTES.includes(r)), [], "each row of the table is an address of the admin API");
    const rest = ROUTES.filter((r) => !theirs.has(r));
    assert.ok(rest.length > 450);
    /** @type {string[]} */
    const answered = [];
    const ask = async (/** @type {string} */ r) => {
      const [method, pattern] = r.split(" ");
      const path = pattern.replace(/^(\/api\/sessions\/)\*/, `$1${chats.ana}`).replaceAll("*", "x");
      const got = await ana.json(path, { method, ...(method === "GET" ? {} : { body: {} }) });
      if (got.status !== 404 || got.body?.error !== `unknown admin endpoint ${method} ${path.slice(4)}`) answered.push(`${r}: ${got.status} ${JSON.stringify(got.body).slice(0, 200)}`);
    };
    for (let i = 0; i < rest.length; i += 20) await Promise.all(rest.slice(i, i + 20).map(ask));
    assert.deepEqual(answered, []);
    const none = await ana.json("/api/nothing/here");
    assert.deepEqual([none.status, none.body.error], [404, "unknown admin endpoint GET /nothing/here"], "in the very words of an address nobody has");
  });

  test("of a chat or a run that is not theirs, a row answers as of one that is not there", async () => {
    const [bobs] = await runsOf(chats.bob);
    const [owns] = await runsOf(chats.own);
    assert.ok(bobs && owns);
    /** @type {string[]} */
    const wrong = [];
    for (const key of Object.keys(GUEST_ROUTES)) {
      const [method, pattern] = key.split(" ");
      const about = pattern.startsWith("/sessions/:id") ? [chats.bob, chats.own, "hnothere"] : pattern.startsWith("/runs/:id") ? [bobs.id, owns.id, "nothere"] : [];
      for (const id of about) {
        const path = `/api${pattern.replace(":id", id).replace(/:[a-z]+/g, "1")}`;
        const got = await ana.json(path, { method, ...(method === "GET" ? {} : { body: {} }) });
        if (got.status !== 404 || !/^no such (?:session|run)$/.test(got.body?.error)) wrong.push(`${method} ${path}: ${got.status} ${JSON.stringify(got.body)}`);
      }
    }
    assert.deepEqual(wrong, []);
    assert.equal((await ana.json(`/api/sessions/%ZZ`)).status, 404, "an id no address could carry");
  });

  test("the list of chats is theirs alone, whichever are asked for", async () => {
    const ids = async (/** @type {any} */ who, more = "") => (await who.json(`/api/memory/sessions?limit=50&kind=interactive,fork${more}`)).body.sessions.map((/** @type {any} */ s) => s.id);
    assert.deepEqual(await ids(ana), [chats.ana]);
    assert.deepEqual(await ids(bob), [chats.bob]);
    assert.deepEqual(await ids(ana, `&ids=${chats.own},${chats.bob}`), []);
    assert.deepEqual(await ids(ana, `&ids=${chats.own},${chats.ana}`), [chats.ana]);
    const row = (await ana.json("/api/memory/sessions?limit=50")).body.sessions[0];
    assert.equal(row.title, "hello");
    assert.ok(!OURS.test(JSON.stringify(row)), JSON.stringify(row));
  });

  test("the list of chats comes a page at a time, those put away apart", async () => {
    const cat = await h.visitor({ sub: "cat" });
    const mine = [];
    for (let i = 0; i < 5; i++) mine.unshift(await h.chat(cat));
    h.archive.mergeMeta(mine[1], { archived: true });
    const ids = async (/** @type {string} */ asks) => (await cat.json(`/api/memory/sessions?${asks}`)).body.sessions.map((/** @type {any} */ s) => s.id);
    const left = mine.filter((_, i) => i !== 1);
    const pages = [await ids("limit=3"), await ids("limit=3&offset=3"), await ids("limit=3&offset=6")];
    assert.deepEqual(pages.map((p) => p.length), [3, 1, 0]);
    assert.deepEqual(pages.flat().sort(), [...left].sort());
    assert.deepEqual(await ids("archived=only"), [mine[1]]);
    assert.equal((await ids("archived=all")).length, 5);
  });

  test("a visit whose ticket names chats opens those, and the ones it starts, alone", async () => {
    const more = await h.chat(ana);
    const one = await h.visitor({ chats: [chats.ana, chats.own] });
    assert.equal((await one.json(`${S(chats.ana)}/transcript`)).status, 200);
    assert.equal((await one.json(`${S(more)}/transcript`)).status, 404, "another chat of the same visitor's, not named");
    assert.equal((await one.json(`${S(chats.own)}/transcript`)).status, 404, "a chat of the person's is no visitor's, named or not");
    const begun = await h.chat(one);
    assert.equal((await one.json(`${S(begun)}/transcript`)).status, 200);
    const list = (await one.json("/api/memory/sessions?limit=50")).body.sessions.map((/** @type {any} */ s) => s.id);
    assert.deepEqual(list.sort(), [chats.ana, begun].sort());
  });

  test("what they read of a chat holds what was said and done, and nothing of whose model it is or what it cost", async () => {
    const { body } = await ana.json(`${S(chats.ana)}/transcript?work=1`);
    assert.deepEqual(body.turns.map((/** @type {any} */ t) => t.user.content[0].text), ["hello", "WRITE a.txt", "TEAM", "PICK one"]);
    assert.equal(body.turns[0].final.content[0].text, "MODEL ANSWER");
    assert.equal(body.turns[1].tools[0].card.subject, "a.txt");
    assert.equal(body.turns[1].work.length, 2);
    assert.equal(body.paused.question, "Which colour?");
    const subs = (await ana.json(`${S(chats.ana)}/subagents`)).body;
    assert.equal(subs.subagents[0].description, "Look round");
    const sub = (await ana.json(`${S(chats.ana)}/subagents/${subs.subagents[0].id}`)).body;
    assert.equal(sub.subagent.exchanges[0].report, "MODEL ANSWER");
    const asks = (await ana.json(`${S(chats.ana)}/asks`)).body;
    assert.deepEqual(asks.asks.map((/** @type {any} */ a) => [a.kind, a.question]), [["question", "Which colour?"]]);
    const head = (await ana.json(S(chats.ana))).body;
    assert.equal(head.identity.title, "hello");
    const written = (await ana.json(`${S(chats.ana)}/turns/2/calls/call_write/change`)).body;
    assert.match(JSON.stringify(written), /hello/);
    for (const [what, v] of Object.entries({ transcript: body, subagents: subs, subagent: sub, asks, head, state: (await ana.json("/api/state")).body }))
      assert.ok(!OURS.test(JSON.stringify(v)), `${what}: ${OURS.exec(JSON.stringify(v))?.[0]}`);
  });

  test("a run's events are its chat's: what was told the model, and what it took, stay out", async () => {
    let seen = 0;
    for (const run of await runsOf(chats.ana)) {
      const all = (await (await h.t.api(`/api/runs/${run.id}/events?limit=500`)).json()).events;
      const { body } = await ana.json(`/api/runs/${run.id}/events?limit=500`);
      seen += body.events.length;
      assert.ok(body.events.length < all.length);
      assert.ok(body.events.every((/** @type {any} */ e) => GUEST_RUN_EVENTS.includes(e.type)));
      assert.ok(!OURS.test(JSON.stringify(body)), OURS.exec(JSON.stringify(body))?.[0]);
      assert.ok(!OURS.test(JSON.stringify((await ana.json(`/api/runs/${run.id}`)).body)));
    }
    assert.ok(seen > 20);
    const [run] = await runsOf(chats.ana);
    const asked = await ana.json(`/api/runs/${run.id}/events`, { headers: { accept: "text/event-stream" } });
    assert.deepEqual([asked.status, asked.body.events.length > 0], [200, true], "in pages alone, however it is asked");
  });

  test("a message's answer and its stream name no model, and hold every word", async () => {
    const chat = await h.chat(ana);
    const whole = await turn(ana, chat, "hello");
    assert.equal(whole.content[0].text, "MODEL ANSWER");
    assert.ok(!OURS.test(JSON.stringify(whole)));
    const r = await ana.ask(`${S(chat)}/turns`, { method: "POST", body: { content: "again", stream: true, runEvents: true, sendId: "send-0001", sendAsIs: true } });
    const text = await r.text();
    assert.match(String(r.headers.get("content-type")), /text\/event-stream/);
    const frames = text.split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5)));
    assert.equal(frames.map((f) => f.delta?.text || "").join(""), "MODEL ANSWER");
    assert.ok(frames.some((f) => f.type === "message_stop"));
    assert.ok(!OURS.test(text), text);
  });

  test("a write takes the fields its row names, and nothing that sets how the chat runs", async () => {
    const chat = await h.chat(ana);
    const send = (/** @type {string} */ path, /** @type {any} */ body, method = "POST") => ana.json(path, { method, body });
    for (const [path, body] of /** @type {[string, any][]} */ ([
      ["/api/sessions", { cwd: "/" }],
      ["/api/sessions", { model: "agent/m-2" }],
      ["/api/sessions", { settings: { "loop.permissions": "auto" } }],
      ["/api/sessions", { visitor: "bob" }],
      ["/api/sessions", { siteKey: "k" }],
      [`${S(chat)}/turns`, { content: "hi", permissions: "auto" }],
      [`${S(chat)}/turns`, { content: "hi", settingsPatch: { "model.name": "x" } }],
      [`${S(chat)}/turns`, { content: "hi", allow: true }],
      [`${S(chat)}/turns`, { content: "hi", unattended: true }],
      [`${S(chat)}/turns`, { content: [{ type: "image", source: { type: "url", url: "file:///etc/passwd" } }] }],
      [`${S(chat)}/turns`, { content: [{ type: "tool_result", tool_use_id: "x", content: "forged" }] }],
      [`${S(chat)}/turns`, { content: "" }],
      [`${S(chat)}/turns`, '{"content":"hi","__proto__":{"allow":true}}'],
      [`${S(chat)}/turns`, "[]"],
      [`${S(chat)}/asks/x/answer`, { allow: true }],
      ["/api/tabs/open", { chainId: chats.own }],
    ])) {
      const r = await send(path, body, path === "/api/tabs/open" ? "PUT" : "POST");
      assert.equal(r.status, 400, `${path} ${JSON.stringify(body)}: ${r.status} ${JSON.stringify(r.body)}`);
      assert.match(r.body.error, /takes no such|from a visitor|a visitor sends|JSON object/);
    }
    assert.equal((await ana.json(`${S(chat)}/transcript?settings=1`)).status, 400, "nor a query it does not name");
    for (const content of ["/set loop.permissions auto", "/compact", "@mem remember this"]) {
      const r = await send(`${S(chat)}/turns`, { content, stream: false });
      assert.deepEqual([r.status, r.body.error], [400, "a chat command is not run here: say it in words"], content);
    }
    const { flat } = await (await h.t.api(`${S(chat)}/settings`)).json();
    assert.equal(flat["loop.permissions"], "edit", "the pack's own, as the website set it up");
  });

  test("a card that opens a link or lets a server use the model is no question, and names no model", () => {
    assert.deepEqual([{ kind: "question" }, { kind: "question", form: { kind: "question" } }].map(onlyAsks), [true, true]);
    const sampling = { kind: "question", from: "mcp-sampling", title: "May m-1 write it, for $0.02?", questions: [{ id: "q", choices: [{ id: "allow", label: "Let m-1 write it", description: "about $0.02" }, { id: "deny", label: "No" }] }] };
    assert.deepEqual([{ kind: "permission" }, { kind: "question", form: { kind: "link" } }, { kind: "question", form: sampling }].map(onlyAsks), [false, false, false]);
    const read = guestEvent({ type: "ask", kind: "question", form: sampling, options: sampling.questions[0].choices });
    assert.ok(!/m-1|0\.02/.test(JSON.stringify(read)), JSON.stringify(read));
    assert.deepEqual(read.options.map((/** @type {any} */ c) => c.id), ["allow", "deny"]);
  });

  test("a visit with no folder starts no chat", async () => {
    const reader = await h.visitor({ folder: undefined });
    const r = await reader.json("/api/sessions", { method: "POST", body: {} });
    assert.deepEqual([r.status, r.body.error], [403, "this visit starts no chat: its website does"]);
    assert.equal((await reader.json("/api/state")).body.guest.starts, false);
  });

  test("their question is answered; a permission is theirs to give only where their ticket says so", async () => {
    const asks = async (/** @type {any} */ who, /** @type {string} */ chat) => (await who.json(`${S(chat)}/asks`)).body.asks;
    const [q] = await asks(ana, chats.ana);
    const picked = await ana.json(`${S(chats.ana)}/asks/${q.id}/answer`, { method: "POST", body: { choice: "2" } });
    assert.equal(picked.status, 200, JSON.stringify(picked.body));
    assert.match(JSON.stringify(h.up.received.at(-1)?.body.messages), /blue/);
    // The pack's level is Edit: the chat's file writes run, and what the person set to ask waits on somebody.
    const chat = await h.chat(ana);
    const set = await h.t.api(`${S(chat)}/settings`, { method: "PATCH", body: { patch: { "loop.permissions": "ask" } } });
    assert.equal(set.status, 200, await set.text());
    await turn(ana, chat, "WRITE b.txt");
    const [ask] = await asks(ana, chat);
    assert.equal(ask.kind, "permission");
    const no = await ana.json(`${S(chat)}/asks/${ask.id}/answer`, { method: "POST", body: { words: "yes, do it" } });
    assert.deepEqual([no.status, /answers this chat's questions/.test(no.body.error)], [403, true]);
    assert.equal((await ana.json(`${S(chat)}/turns`, { method: "POST", body: { content: "yes", allow: true } })).status, 400);
    const lead = await h.visitor({ approve: true });
    assert.equal((await lead.json("/api/state")).body.guest.approves, true);
    const yes = await lead.json(`${S(chat)}/asks/${ask.id}/answer`, { method: "POST", body: { allow: true } });
    assert.equal(yes.status, 200, JSON.stringify(yes.body));
    assert.match(JSON.stringify(h.up.received.at(-1)?.body.messages), /Successfully wrote/);
  });

  test("words sent while a permission waits leave its call not run", async () => {
    const chat = await h.chat(ana);
    await h.t.api(`${S(chat)}/settings`, { method: "PATCH", body: { patch: { "loop.permissions": "ask" } } });
    await turn(ana, chat, "WRITE c.txt");
    await turn(ana, chat, "/allow");
    const sent = JSON.stringify(h.up.received.at(-1)?.body.messages);
    assert.ok(!/Successfully wrote/.test(sent), sent);
    assert.match(sent, /\/allow/);
  });

  test("the feed says what moved in their chats, and nothing of any other", async () => {
    const heard = async (/** @type {any} */ who) => {
      const stop = new AbortController();
      const r = await fetch(`${h.door}/api/events?tab=${Math.random().toString(36).slice(2)}`, { headers: who.headers(), signal: stop.signal });
      assert.equal(r.status, 200);
      /** @type {any[]} */
      const got = [];
      void (async () => {
        let rest = "";
        try {
          for await (const chunk of /** @type {any} */ (r.body)) {
            const parts = (rest + Buffer.from(chunk).toString("utf8")).split("\n\n");
            rest = parts.pop() || "";
            for (const p of parts) if (p.startsWith("data: ")) got.push(JSON.parse(p.slice(6)));
          }
        } catch {}
      })();
      return { got, stop: () => stop.abort() };
    };
    const [a, b] = [await heard(ana), await heard(bob)];
    try {
      const chat = await h.chat(ana);
      await turn(ana, chat, "hello");
      await h.t.api(`${S(chats.own)}/turns`, { method: "POST", body: { content: "more", stream: false } });
      await turn(bob, chats.bob, "hello again");
      await until(() => b.got.some((m) => m.type === "run-moved"), "Bob's turn on Bob's feed");
      await until(() => a.got.some((m) => m.type === "run-moved"), "Ana's turn on Ana's feed");
      const about = (/** @type {any[]} */ got) => [...new Set(got.flatMap((m) => m.chainIds || [m.chainId ?? m.chain]).filter(Boolean))];
      assert.deepEqual(about(a.got), [chat]);
      assert.deepEqual(about(b.got), [chats.bob]);
    } finally {
      a.stop();
      b.stop();
    }
  });

  test("their socket follows their runs alone, as they read them, and their page's cast of a browser is refused", async () => {
    const [theirs] = await runsOf(chats.ana);
    const [bobs] = await runsOf(chats.bob);
    const ws = ana.socket();
    /** @type {any[]} */
    const got = [];
    ws.onmessage = (e) => got.push(JSON.parse(String(e.data)));
    await new Promise((resolve, reject) => {
      ws.onopen = () => resolve(undefined);
      ws.onerror = reject;
    });
    try {
      ws.send(JSON.stringify({ op: "follow", key: "a", run: theirs.id, since: 0 }));
      ws.send(JSON.stringify({ op: "follow", key: "b", run: bobs.id, since: 0 }));
      ws.send(JSON.stringify({ op: "cast", key: "c", chain: chats.ana }));
      const of = (/** @type {string} */ key) => got.filter((m) => m.key === key);
      await until(() => of("a").some((m) => m.end) && of("b").length && of("c").length, "the three follows");
      assert.deepEqual(of("b"), [{ key: "b", missing: true }]);
      assert.ok(of("a").some((m) => m.data?.type === "run-end"));
      assert.ok(!OURS.test(JSON.stringify(of("a"))), OURS.exec(JSON.stringify(of("a")))?.[0]);
      const kinds = [...new Set(of("a").map((m) => m.data?.type).filter(Boolean))];
      assert.deepEqual(kinds.filter((k) => !["hello", "words", "ended", ...GUEST_RUN_EVENTS].includes(k)), []);
      assert.notEqual(of("c")[0].cast?.on, true);
    } finally {
      ws.close();
    }
  });

  test("their socket follows so many runs and no more, and takes no message longer than a page sends", async () => {
    const chat = await h.chat(ana);
    const going = turn(ana, chat, "HOLD");
    await until(() => h.mind.holds, "the turn to run");
    const [theirs] = await runsOf(chat);
    const ws = ana.socket();
    /** @type {any[]} */
    const got = [];
    let closed = false;
    ws.onmessage = (e) => got.push(JSON.parse(String(e.data)));
    ws.onclose = () => (closed = true);
    await new Promise((resolve, reject) => ((ws.onopen = () => resolve(undefined)), (ws.onerror = reject)));
    ws.onerror = null;
    for (let i = 0; i <= 64; i++) ws.send(JSON.stringify({ op: "follow", key: `k${i}`, run: theirs.id, since: 0 }));
    await until(() => got.some((m) => m.key === "k64"), "the last follow answered");
    assert.deepEqual([got.filter((m) => m.missing).map((m) => m.key)], [["k64"]]);
    ws.send(JSON.stringify({ op: "follow", key: "x".repeat(20_000), run: theirs.id }));
    await until(() => closed, "the socket to be shut");
    h.mind.release();
    await going;
  });

  test("a turn whose model fails tells them nothing of which, where or why", async () => {
    const chat = await h.chat(ana);
    await turn(ana, chat, "hello");
    const sent = await ana.json(`${S(chat)}/turns`, { method: "POST", body: { content: "BREAK", stream: false } });
    const streamed = await (await ana.ask(`${S(chat)}/turns`, { method: "POST", body: { content: "BREAK again", stream: true } })).text();
    const read = await ana.json(`${S(chat)}/transcript`);
    const events = await Promise.all((await runsOf(chat)).map(async (r) => (await ana.json(`/api/runs/${r.id}/events`)).body));
    for (const [what, said] of Object.entries({ answer: sent.body, streamed, read: read.body, events })) assert.ok(!/secret-provider|sk-live|srv.keys|m-1/.test(JSON.stringify(said)), `${what}: ${JSON.stringify(said).slice(0, 2000)}`);
    assert.ok(JSON.stringify(read.body).includes(GUEST_FAILED), JSON.stringify(read.body).slice(0, 2000));
  });

  test("a window's name is its own visitor's: another speaks for none of it", async () => {
    const stop = new AbortController();
    const r = await fetch(`${h.door}/api/events?tab=ana-window`, { headers: ana.headers(), signal: stop.signal });
    try {
      assert.equal(r.status, 200);
      const taken = await bob.json("/api/tabs/open", { method: "PUT", body: { chainId: chats.bob }, headers: { "x-filament-tab": "ana-window" } });
      assert.deepEqual([taken.status, taken.body.error], [403, "that window is not this visitor's"]);
      assert.equal((await bob.json("/api/events?tab=ana-window")).status, 403);
      const mine = await ana.json("/api/tabs/open", { method: "PUT", body: { chainId: chats.ana }, headers: { "x-filament-tab": "ana-window" } });
      assert.deepEqual(mine, { status: 200, body: { chainId: chats.ana, writer: "ana-window", you: true } });
    } finally {
      stop.abort();
    }
  });

  test("a note sent into their running turn is read by it, taken back or changed by them alone", async () => {
    const chat = await h.chat(ana);
    const going = ana.ask(`${S(chat)}/turns`, { method: "POST", body: { content: "HOLD on", stream: true } }).then((r) => r.text());
    await until(() => h.mind.holds, "the turn to wait on its model");
    const run = (await ana.json(`${S(chat)}/live-state`)).body.live.requestId;
    const note = await ana.json(`/api/runs/${run}/steer`, { method: "POST", body: { kind: "note", text: "and be brief" } });
    assert.equal(note.status, 200, JSON.stringify(note.body));
    for (const body of [{ kind: "settings", text: "x" }, { kind: "note", text: "x", by: "owner" }])
      assert.equal((await ana.json(`/api/runs/${run}/steer`, { method: "POST", body })).status, 400);
    assert.equal((await bob.json(`/api/runs/${run}/steer`, { method: "POST", body: { kind: "note", text: "from Bob" } })).status, 404);
    h.mind.release();
    await going;
    assert.match(JSON.stringify((await ana.json(`${S(chat)}/transcript?work=1`)).body), /and be brief/);
    assert.ok(!/from Bob/.test(JSON.stringify(h.up.received.map((c) => c.body))));
  });

  test("their stop ends their turn", async () => {
    const chat = await h.chat(ana);
    const going = ana.ask(`${S(chat)}/turns`, { method: "POST", body: { content: "HOLD on", stream: false } }).then((r) => r.text());
    await until(() => h.mind.holds, "the turn to wait on its model");
    const r = await ana.json(`${S(chat)}/stop`, { method: "POST", body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    h.mind.release();
    await going;
    await until(async () => (await ana.json(`${S(chat)}/live-state`)).body.live === null, "the turn's end", { timeoutMs: scaledMs(5000) });
  });
});

describe("what of an answer and an event is a visitor's", () => {
  test("an event of a kind the table does not name, or of a chat that is not theirs, is not heard", () => {
    const opens = (/** @type {unknown} */ c) => c === "h1";
    assert.equal(guestFeed({ type: "settings", chainId: "h1", hash: "x" }, opens), null);
    assert.equal(guestFeed({ type: "turn", chainId: "h2" }, opens), null);
    assert.equal(guestFeed({ type: "turn" }, opens), null);
    assert.equal(guestFeed({ type: "constructor", chainId: "h1" }, opens), null);
    assert.deepEqual(guestFeed({ type: "turn", chainId: "h1", holder: 1 }, opens), { type: "turn", chainId: "h1", holder: 1 });
    assert.deepEqual(guestFeed({ type: "sessions-moved", chainIds: ["h1", "h2"], why: "x" }, opens), { type: "sessions-moved", chainIds: ["h1"] });
    assert.equal(guestFeed({ type: "sessions-moved", chainIds: ["h2"] }, opens), null);
    assert.deepEqual(guestFeed({ type: "writer", chainId: "h1", tab: "t", where: "DESK-1" }, opens), { type: "writer", chainId: "h1", tab: "t" });
    assert.deepEqual(guestFeed({ type: "subagent-progress", chainId: "h1", progress: { round: 2, spent: 1, context: 9 } }, opens), { type: "subagent-progress", chainId: "h1", progress: { round: 2 } });
  });

  test("a run's event keeps what its chat shows", () => {
    assert.equal(guestEvent({ type: "snapshot", ref: "x" }), null);
    assert.equal(guestEvent(null), null);
    assert.deepEqual(guestEvent({ type: "run-start", title: "m-1", meta: { model: "m-1", chain: "h1", root: "/work" } }), { type: "run-start", meta: { chain: "h1" } });
    assert.deepEqual(guestEvent({ type: "run-end", status: "done", summary: { rounds: 2, childCostUsd: 1, inputTokens: 3 } }), { type: "run-end", status: "done", summary: { rounds: 2 } });
    assert.deepEqual(guestEvent({ type: "turn-state", to: "waiting", why: "Anthropic said 529", retry: { upstream: "claude-2", waitMs: 5, next: 2, of: 9 } }), { type: "turn-state", to: "waiting", why: "the model is busy: Filament tries again", retry: { waitMs: 5, next: 2, of: 9 } });
    assert.deepEqual(guestEvent({ type: "turn-state", to: "failed", why: "m-1 at H:\\work: 401" }), { type: "turn-state", to: "failed", why: GUEST_FAILED });
    assert.deepEqual(guestEvent({ type: "run-end", status: "failed", error: "m-1: no key", summary: { error: "m-1: no key" } }), { type: "run-end", status: "failed", summary: { error: GUEST_FAILED } });
    assert.deepEqual(guestEvent({ type: "subagent-end", agentId: "a1", status: "failed", error: "m-1: no key", model: "m-1" }), { type: "subagent-end", agentId: "a1", status: "failed", error: GUEST_FAILED });
    assert.deepEqual(guestEvent({ type: "compaction", round: 1, summary: "for the model" }), { type: "compaction", round: 1 });
    assert.deepEqual(guestEvent({ type: "tool-start", name: "write", input: { model: "in a tool's own input" } }).input, { model: "in a tool's own input" });
  });

  /** A response as a row writes to it, and what went on. */
  const answered = (/** @type {any} */ row, /** @type {(res: any) => void} */ write) => {
    const sent = { status: 0, headers: /** @type {any} */ ({}), body: "" };
    /** @type {any} */
    const res = {
      req: { headers: {} }, headersSent: false, writableNeedDrain: false, setHeader() {}, getHeader() {}, removeHeader() {},
      writeHead: (/** @type {number} */ s, /** @type {any} */ x) => ((sent.status = s), (sent.headers = x), res),
      write: (/** @type {any} */ c) => ((sent.body += c), true),
      end: (/** @type {any} */ c) => ((sent.body += c ?? ""), res),
    };
    answerGuest(res, row, /** @type {any} */ ({ visit: {}, version: "", opens: () => true }));
    write(res);
    return sent;
  };

  test("an answer is its row's named fields; a refusal says its error alone; anything else goes nowhere", () => {
    const row = GUEST_ROUTES["GET /sessions/:id/live-state"];
    const json = (/** @type {number} */ s, /** @type {any} */ b) => (/** @type {any} */ res) => {
      res.writeHead(s, { "content-type": "application/json" });
      res.end(JSON.stringify(b));
    };
    assert.deepEqual(JSON.parse(answered(row, json(200, { live: null, secret: 1 })).body), { live: null });
    const no = answered(row, json(409, { error: "busy", busy: true, holder: { client: "x" } }));
    assert.deepEqual([no.status, JSON.parse(no.body)], [409, { error: "busy", busy: true }]);
    for (const [status, body] of /** @type {[number, any][]} */ ([[500, { error: "m-1: no key" }], [400, { error: { message: "m-1 says no" } }], [404, { error: "no folder H:\\work\\a" }], [409, { error: "in /home/me/work already" }], [403, {}]]))
      assert.deepEqual(JSON.parse(answered(row, json(status, body)).body), { error: GUEST_FAILED });
    assert.deepEqual(JSON.parse(answered(row, json(503, { error: "Filament is starting again", restarting: true })).body).error, "Filament is starting again");
    const page = answered(row, (res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<b>secret</b>");
    });
    assert.deepEqual([page.status, /secret/.test(page.body)], [502, false]);
  });

  test("a stream that fails says so in fixed words", () => {
    const { body } = answered(GUEST_ROUTES["POST /sessions/:id/turns"], (res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(`event: error\ndata: {"type":"error","error":{"type":"api_error","message":"m-1 at https://up.example: 401"}}\n\n`);
    });
    assert.ok(body.includes(GUEST_FAILED) && !/m-1|up\.example/.test(body), body);
  });

  test("a stream cut anywhere is read whole: no model in it, every word there", () => {
    const frames = `event: message_start\ndata: {"type":"message_start","message":{"id":"m","model":"m-1","usage":{"input_tokens":3}}}\n\ndata: {"type":"content_block_delta","delta":{"text":"héllo \\"model\\""}}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":4}}\n\n: ping\n\ndata: {"type":"message_stop"}\n\n`;
    const bytes = Buffer.from(frames);
    for (const size of [1, 7, bytes.length]) {
      const { body } = answered(GUEST_ROUTES["POST /sessions/:id/turns"], (res) => {
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (let i = 0; i < bytes.length; i += size) res.write(bytes.subarray(i, i + size));
        res.end();
      });
      assert.equal(
        body,
        `event: message_start\ndata: {"type":"message_start","message":{"id":"m"}}\n\ndata: {"type":"content_block_delta","delta":{"text":"héllo \\"model\\""}}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n: ping\n\ndata: {"type":"message_stop"}\n\n`,
      );
    }
  });
});
