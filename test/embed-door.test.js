// @ts-check
// The door a website's visitors come in by (src/http/embed-door.js), against a Filament started with a team's pack: a
// ticket opens the chat page in the website's frame, nothing that comes in there is this computer or holds its keys, the
// website makes chats and sends messages by tickets of its own, and a visitor's chat stays inside its agent's card.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { connect } from "node:net";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VISIT_COOKIES } from "../src/http/embed-door.js";
import { EMBED_VAR } from "../src/services/embed.js";
import { SITE, browser, hosted, teamPack } from "./helpers/embed.js";
import { noteSendId } from "../src/app/site-messages.js";
import { startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const S = (/** @type {string} */ id) => `/api/sessions/${id}`;

describe("a visitor at the door", () => {
  /** @type {Awaited<ReturnType<typeof hosted>>} */
  let h;
  before(async () => void (h = await hosted({ embed: { full: true }, configure: (cfg) => void (cfg.server.adminToken = "admin-token") })));
  after(() => h?.stop());

  test("the ticket's page is shown by the website alone, and nothing else is without a visit", async () => {
    const b = browser(h.door);
    for (const path of ["/embed", "/"]) {
      const page = await b.ask(path);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /embed\.js/);
      assert.equal(page.headers.get("content-security-policy"), `frame-src 'none'; frame-ancestors ${SITE}`);
    }
    const ui = await b.ask("/ui/harness.html?host=website&visit=chat");
    assert.deepEqual([ui.status, ui.headers.get("location")], [302, "/embed"]);
    const api = await b.json("/api/state");
    assert.deepEqual([api.status, api.body.visit], [401, false]);
    assert.equal((await b.ask("/ui/harness/app.js")).status, 200, "the files the page is built of are nobody's secret");
    assert.deepEqual(await (await b.ask("/embed/health")).json(), { ok: true, ready: true });
  });

  test("a ticket opens the chat page once: a cookie of this address alone, and no trace of the ticket", async () => {
    const b = browser(h.door);
    const ticket = h.site.visit({ folder: h.folder });
    const r = await b.ask("/embed/enter", { method: "POST", body: { ticket } });
    const cookie = String(r.headers.get("set-cookie"));
    for (const part of [`${VISIT_COOKIES.chat}=fvt_`, "Path=/", "HttpOnly", "Secure", "SameSite=None", "Partitioned", "Max-Age=43200"]) assert.ok(cookie.includes(part), `${part}: ${cookie}`);
    assert.ok(!/domain=/i.test(cookie));
    const { to, goesOn } = await r.json();
    assert.match(to, /^\/ui\/harness\.html\?host=website&visit=chat&who=[\w-]{12}$/);
    assert.equal(goesOn, false);
    const page = await b.ask("/ui/harness.html?host=website&visit=chat");
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("content-security-policy"), `frame-src 'none'; frame-ancestors ${SITE}`);
    for (const path of ["/ui", "/ui/index.html"]) assert.equal((await b.ask(path)).status, 404, "the console is not theirs");
    const again = await browser(h.door).enter(ticket);
    assert.deepEqual([again.status, again.body.error], [401, "the ticket was used already: the website makes another"]);
  });

  test("one browser holds a visit of each view side by side, all of one visitor", async () => {
    const b = await h.visitor();
    const chat = (await b.enter(h.site.visit({ folder: h.folder }))).body.to;
    const full = (await b.enter(h.site.visit({ view: "full" }))).body.to;
    /** Who the state's reader is, asked by a page of that address. @param {string} [page] */
    const reader = async (page) => (await b.json("/api/state", page ? { headers: { referer: h.door + page } } : {})).body;
    assert.deepEqual([(await reader(chat)).viewer, (await reader(full)).viewer, (await reader("/ui/harness.html?pane=files")).viewer], ["guest", "remote", "remote"]);
    assert.equal((await reader()).viewer, "guest", "a request that names no page is the least of the two");
    assert.equal((await b.enter(h.site.visit({ folder: h.folder }))).body.goesOn, true, "the chat's visit goes on beside the full one");

    const bob = (await b.enter(h.site.visit({ sub: "bob", folder: h.folder }))).body.to;
    assert.equal((await reader(bob)).guest.view, "chat");
    assert.deepEqual([(await reader(chat)).visit, (await reader(chat)).other], [false, true], "a page left open from before is never answered as another's");
    assert.equal(b.jar.full, "", "the visitor before leaves no whole Filament behind");
    assert.equal((await reader(full)).visit, false);
  });

  test("a ticket is taken from the door's own page alone", async () => {
    const send = async (/** @type {any} */ headers) => (await fetch(`${h.door}/embed/enter`, { method: "POST", headers, body: JSON.stringify({ ticket: h.site.visit() }) })).status;
    assert.equal(await send({ "content-type": "application/json", origin: SITE }), 403);
    assert.equal(await send({ "content-type": "application/json" }), 403);
    assert.equal(await send({ "content-type": "text/plain", origin: h.door }), 415);
    assert.equal(await send({ "content-type": "application/json", origin: h.door }), 200);
  });

  // (fails before: yes — each one was an error with its stack in the record of operations)
  test("a stranger who hangs up in the middle of a ticket is no error", async () => {
    const said = async () => {
      const r = await h.t.api("/api/ops?limit=200", { headers: { "x-filament-admin": "admin-token" } });
      assert.equal(r.status, 200);
      return r.text();
    };
    const { hostname, port } = new URL(h.door);
    await new Promise((resolve) => {
      const c = connect(Number(port), hostname, () => {
        c.write(`POST /embed/enter HTTP/1.1\r\nhost: ${hostname}:${port}\r\norigin: ${h.door}\r\ncontent-type: application/json\r\ncontent-length: 5000\r\n\r\n{"ticket":`);
        setTimeout(() => c.destroy(), 100);
      });
      c.on("close", resolve);
    });
    await new Promise((r) => setTimeout(r, 200));
    assert.doesNotMatch(await said(), /embed: POST \/embed\/enter/);
    assert.equal((await fetch(`${h.door}/embed/health`)).status, 200);
  });

  test("a visit opens on the chat its ticket names, where that is theirs", async () => {
    const ana = await h.visitor();
    const [one, two] = [await h.chat(ana), await h.chat(ana)];
    const own = await h.own();
    const to = async (/** @type {any} */ claims) => (await browser(h.door).enter(h.site.visit(claims))).body.to.replace(/&who=[\w-]+/, "");
    assert.equal(await to({ chat: one }), `/ui/harness.html?host=website&visit=chat#/task/${one}`);
    assert.equal(await to({ chats: [one, two] }), `/ui/harness.html?host=website&visit=chat#/task/${one}`);
    assert.match(await to({ chat: own }), new RegExp(`#/task/(${one}|${two})$`), "never on a chat of the person's");
    const windows = browser(h.door);
    await windows.enter(h.site.visit({ chats: [one] }));
    assert.equal(new URL((await windows.enter(h.site.visit({ chats: [two] }))).body.to, h.door).hash, `#/task/${two}`, "a second window opens on its own ticket's");
    assert.equal(await to({ sub: "newcomer", chat: one }), "/ui/harness.html?host=website&visit=chat");
  });

  test("no key, token or header makes a visitor anyone else, nor lets one in without a visit", async () => {
    const owner = readFileSync(join(h.t.dataDir, "owner.key"), "utf8").trim();
    const forged = {
      "x-filament-owner": owner, "x-api-key": h.t.key, authorization: `Bearer admin-token`, "x-filament-admin": "admin-token",
      "x-forwarded-for": "127.0.0.1", forwarded: "for=127.0.0.1", "x-real-ip": "127.0.0.1", "tailscale-user-login": "me@example.com",
      "x-filament-permissions": "auto", "x-filament-chain": "x", "x-filament-house": owner,
    };
    const nobody = browser(h.door);
    assert.equal((await nobody.json("/api/state", { headers: forged })).status, 401);
    assert.equal((await nobody.json("/api/state?token=admin-token", { headers: forged })).status, 401);
    const ana = await h.visitor();
    const state = await ana.json("/api/state", { headers: forged });
    assert.equal(state.body.viewer, "guest");
    assert.equal(state.body.config, undefined);
    assert.equal((await ana.json("/api/config", { headers: forged })).status, 404);
    // A header Filament's own calls carry changes nothing of a turn.
    const chat = await h.chat(ana);
    const r = await ana.json(`${S(chat)}/turns`, { method: "POST", body: { content: "hello", stream: false }, headers: forged });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { flat } = await (await h.t.api(`${S(chat)}/settings`)).json();
    assert.equal(flat["loop.permissions"], "edit");
  });

  test("of Filament's own addresses the page and the admin API's alone are at this door", async () => {
    const ana = await h.visitor({ view: "full" });
    for (const [method, path] of [
      ["POST", "/v1/messages"], ["POST", "/v1/chat/completions"], ["POST", "/v1/responses"], ["GET", "/v1/models"], ["POST", "/mcp"], ["GET", "/mcp"], ["GET", "/health"],
      ["POST", "/hooks/x"], ["GET", "/docs"], ["GET", "/ui/pair.html"], ["GET", "/pair"], ["GET", "/ui/../server.js"], ["GET", "/ui/%2e%2e/server.js"], ["GET", "/embed/v2/chats"], ["GET", "/favicon.ico"],
    ]) {
      const r = await ana.json(path, { method, headers: { "x-api-key": h.t.key }, ...(method === "GET" ? {} : { body: {} }) });
      assert.equal(r.status, 404, `${method} ${path}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    }
  });

  test("another website's page asks nothing here, its reader's cookie or not", async () => {
    const ana = await h.visitor();
    assert.equal((await ana.json("/api/state", { headers: { origin: "https://evil.example" } })).status, 403);
    assert.equal((await ana.json("/api/state", { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
    assert.equal((await ana.json("/api/sessions", { method: "POST", body: {}, headers: { origin: SITE } })).status, 403);
    /** @param {string} path @param {any} headers @returns {Promise<number>} */
    const upgrade = (path, headers) =>
      new Promise((resolve, reject) => {
        const req = http.request(h.door + path, { headers: { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", ...headers } });
        req.on("upgrade", (_res, socket) => (socket.destroy(), resolve(101)));
        req.on("response", (res) => (res.resume(), resolve(res.statusCode || 0)));
        req.on("error", reject);
        req.end();
      });
    const mine = ana.headers({ origin: h.door });
    assert.equal(await upgrade("/api/runs/socket", mine), 101);
    assert.equal(await upgrade("/api/runs/socket", { ...mine, origin: SITE }), 403);
    assert.equal(await upgrade("/api/runs/socket", { origin: h.door }), 401);
    assert.equal(await upgrade("/api/runs/socket?token=admin-token", { origin: h.door, authorization: "Bearer admin-token" }), 401);
    for (const path of ["/api/terminal/x", "/api/browser/host", "/api/nothing"]) assert.equal(await upgrade(path, mine), 404, path);
  });

  test("a visit holds so much open at once, and its messages have a size", async () => {
    const b = await h.visitor({ sub: "greedy" });
    /** @type {AbortController[]} */
    const held = [];
    try {
      const open = async () => {
        const stop = new AbortController();
        held.push(stop);
        return (await fetch(`${h.door}/api/events?tab=t${held.length}`, { headers: b.headers(), signal: stop.signal })).status;
      };
      const got = [];
      for (let i = 0; i < 101; i++) got.push(await open());
      assert.deepEqual([got.filter((s) => s === 200).length, got.at(-1)], [100, 429]);
      assert.equal((await (await h.visitor()).json("/api/state")).status, 200, "another visitor is in nobody's way");
    } finally {
      for (const s of held) s.abort();
    }
    await until(async () => (await b.json("/api/state")).status === 200, "room again");
    const big = await new Promise((resolve, reject) => {
      const { port } = new URL(h.door);
      const req = http.request({ port, host: "127.0.0.1", path: "/api/sessions", method: "POST", headers: { ...b.headers(), origin: h.door, "content-type": "application/json", "content-length": String(33 * 1024 * 1024) } }, (res) => resolve(res.statusCode));
      req.on("error", reject);
      req.write("{");
    });
    assert.equal(big, 413, "refused by its length, before it is read");
  });

  test("a page says which visit is its own in a header, where its browser says no address", async () => {
    const b = await h.visitor({ sub: "eve" });
    const { body } = await b.enter(h.site.visit({ sub: "eve", view: "full", folder: h.folder }));
    const who = new URL(body.to, h.door).searchParams.get("who");
    const view = async (/** @type {Record<string, string>} */ headers) => (await b.json("/api/state", { headers })).body;
    assert.ok((await view({ "x-filament-visit": `chat.${who}` })).guest, "the chat alone");
    assert.ok(!(await view({ "x-filament-visit": `full.${who}` })).guest, "the whole");
    assert.equal((await b.json("/api/state", { headers: { "x-filament-visit": "chat.somebodyelse" } })).status, 401);
  });

  test("no page of another's frames an answer of the API, nor reads it as another kind", async () => {
    const r = await (await h.visitor()).ask("/api/state");
    assert.deepEqual([r.headers.get("content-security-policy"), r.headers.get("x-content-type-options")], [`frame-ancestors 'self' ${SITE}`, "nosniff"]);
  });

  test("leaving ends what the visit holds open, and its cookie opens nothing after", async () => {
    const ana = await h.visitor();
    const feed = await fetch(`${h.door}/api/events?tab=leaving`, { headers: ana.headers() });
    const ws = ana.socket();
    await new Promise((resolve) => (ws.onopen = resolve));
    const closed = new Promise((resolve) => (ws.onclose = resolve));
    const before = ana.cookie;
    assert.equal((await ana.json("/embed/leave", { method: "POST", body: {} })).status, 200);
    await closed;
    await assert.rejects(async () => {
      for await (const _ of /** @type {any} */ (feed.body)) void _;
    });
    ana.cookie = before;
    assert.equal((await ana.json("/api/state")).status, 401);
  });

  test("a visitor let into the whole of Filament is one of its devices for the visit, on no list, and signs out of it", async () => {
    const lead = await h.visitor({ view: "full", name: "Lead" });
    const state = (await lead.json("/api/state")).body;
    assert.deepEqual([state.viewer, state.device.name, state.device.scope], ["remote", "Lead", "full"]);
    assert.ok(state.config.server);
    assert.deepEqual((await lead.json("/api/remote/devices")).body.devices, []);
    assert.equal((await lead.json("/api/remote/agent-device", { method: "POST", body: {} })).status, 403, "and mints none that outlives it");
    assert.equal((await lead.json("/api/remote/pair", { method: "POST", body: { scope: "full" } })).status, 403);
    const { cookie } = lead;
    assert.deepEqual((await lead.json("/api/remote/sign-out", { method: "POST", body: {} })).body, { ok: true });
    lead.cookie = cookie;
    assert.equal((await lead.json("/api/state")).status, 401);
  });
});

describe("the website's own calls", () => {
  /** @type {Awaited<ReturnType<typeof hosted>>} */
  let h;
  before(async () => void (h = await hosted()));
  after(() => h?.stop());
  /** @param {string} method @param {string} path @param {any} [body] @param {any} [claims] */
  const call = (method, path, body, claims) => h.site.call(h.door, method, `/embed/v1/${path}`, body, claims);
  const make = async (/** @type {any} */ body = {}) => (await call("POST", "chats", { visitor: "ana", folder: h.folder, ...body })).body.id;
  const sent = () => JSON.stringify(h.up.received.map((c) => c.body?.messages));

  test("each needs a ticket for that call, that address and that body, and is answered once", async () => {
    const id = await make();
    for (const [what, claims, words] of /** @type {[string, any, RegExp][]} */ ([
      ["a visitor's ticket", { use: "visit" }, /for no call/],
      ["another method's", { method: "DELETE" }, /another call/],
      ["another address's", { path: "/embed/v1/chats/other" }, /another call/],
      ["another body's", { body: "x" }, /another body/],
    ])) {
      const r = await call("GET", `chats/${id}`, undefined, claims);
      assert.equal(r.status, 401, what);
      assert.match(r.body.error, words, what);
    }
    const claims = { jti: "a-call-once-1" };
    const said = await call("GET", `chats/${id}`, undefined, claims);
    assert.deepEqual([said.status, said.body.turn, said.body.cost.usd, said.body.cost.requests, said.body.cost.by], [200, 0, 0, 0, []]);
    assert.equal((await call("GET", `chats/${id}`, undefined, claims)).status, 401);
    const none = await fetch(`${h.door}/embed/v1/chats/${id}`);
    assert.equal(none.status, 401);
    const visitor = await h.visitor();
    assert.equal((await visitor.json(`/embed/v1/chats/${id}`)).status, 401, "a visit makes no call of the website's");
    const query = await call("GET", `chats/${id}?all=1`);
    assert.equal(query.status, 401);
  });

  test("a chat is made for a visitor, once by the website's own name for it, and is theirs", async () => {
    const body = { visitor: "ana", folder: h.folder, title: "Space race", key: "game-1" };
    const both = await Promise.all([call("POST", "chats", body), call("POST", "chats", body)]);
    assert.equal(both[0].body.id, both[1].body.id, "asked twice at once, one is made");
    const again = await call("POST", "chats", body);
    assert.deepEqual(again.body, { id: both[0].body.id, made: false });
    assert.notEqual((await call("POST", "chats", { ...body, visitor: "bob" })).body.id, both[0].body.id, "another visitor's of that name is another");
    assert.deepEqual(h.archive.metaOf(again.body.id, ["visitor", "siteKey"]), { visitor: "ana", siteKey: "game-1" });
    const ana = await h.visitor();
    assert.equal((await ana.json(`${S(again.body.id)}/transcript`)).body.title, "Space race");
    for (const [wrong, words] of /** @type {[any, RegExp][]} */ ([[{ visitor: "" }, /visitor is whom/], [{ folder: "" }, /folder is where/], [{ folder: join(h.folder, "none") }, /does not exist/], [{ key: 5 }, /key is your own name/], [{ title: {} }, /title is/]])) {
      const r = await call("POST", "chats", { ...body, key: "x", ...wrong });
      assert.equal(r.status, 400, JSON.stringify(r.body));
      assert.match(r.body.error, words);
    }
  });

  test("the website puts a chat on another model as the pack lets it, and the chat stays on the pack's agent", async () => {
    const free = await hosted({ lead: { models: ["agent/m-1", "agent/m-2"] } });
    try {
      const ask = (/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body = undefined) => free.site.call(free.door, method, `/embed/v1/${path}`, body);
      const made = (await ask("POST", "chats", { visitor: "ana", folder: free.folder, model: "agent/m-2" })).body.id;
      const settings = async () => (await (await free.t.api(`${S(made)}/settings`)).json()).flat;
      assert.equal((await ask("GET", `chats/${made}`)).body.model, "agent/m-2", "by the name it was given, as the picker writes one");
      assert.match(String((await settings())["model.meta"]), /lead$/);
      assert.deepEqual((await ask("POST", `chats/${made}/model`, { model: "m-1" })).body, { ok: true, model: "m-1" });
      assert.equal((await settings())["model.name"], "m-1");
      for (const [model, status] of /** @type {[any, number][]} */ ([["", 400], [5, 400], ["agent/none-1", 400], ["agent/m-3", 403]])) {
        assert.equal((await ask("POST", `chats/${made}/model`, { model })).status, status, String(model));
        assert.equal((await ask("POST", "chats", { visitor: "ana", folder: free.folder, model })).status, status, String(model));
      }
    } finally {
      await free.stop();
    }
  });

  test("a chat of the person's is none of the website's", async () => {
    const own = await h.own();
    for (const [method, path, body] of /** @type {[string, string, any][]} */ ([["GET", `chats/${own}`], ["POST", `chats/${own}/messages`, { id: "message-9", text: "x" }], ["POST", `chats/${own}/stop`], ["DELETE", `chats/${own}`]])) {
      const r = await call(method, path, body);
      assert.deepEqual([r.status, r.body.error], [404, "no such chat of a visitor's"], `${method} ${path}`);
    }
    assert.ok(h.archive.hasChain(own));
  });

  test("a message is sent once whatever it is asked, and answered in the chat", async () => {
    const id = await make();
    const say = (/** @type {any} */ body) => call("POST", `chats/${id}/messages`, body);
    const both = await Promise.all([say({ id: "message-1", text: "Make it blue" }), say({ id: "message-1", text: "Make it blue" })]);
    assert.deepEqual(both.map((r) => r.status), [200, 200], JSON.stringify(both));
    await until(async () => (await call("GET", `chats/${id}`)).body.busy === false && h.archive.getTurns(id, { last: 5 }).length === 1, "the turn's end");
    assert.equal((await say({ id: "message-1", text: "Make it blue" })).body.again, true);
    assert.equal(h.archive.getTurns(id, { last: 5 }).length, 1);
    const ana = await h.visitor();
    const { body } = await ana.json(`${S(id)}/transcript`);
    assert.deepEqual([body.turns[0].user.content[0].text, body.turns[0].final.content[0].text], ["Make it blue", "MODEL ANSWER"]);
    for (const wrong of [{ text: "x" }, { id: "short", text: "x" }, { id: "message-2" }, { id: "message-2", content: [{ type: "tool_result", tool_use_id: "x", content: "y" }] }]) assert.equal((await say(wrong)).status, 400);
    const command = await say({ id: "message-3", text: "/set loop.permissions auto" });
    assert.deepEqual([command.status, command.body.error], [400, "a chat command is not run here: say it in words"]);
  });

  test("a message that meets a running turn goes into it, once", async () => {
    const id = await make();
    assert.equal((await call("POST", `chats/${id}/messages`, { id: "message-1", text: "HOLD on" })).body.as, "turn");
    await until(() => h.mind.holds, "the turn to wait on its model");
    assert.equal((await call("GET", `chats/${id}`)).body.busy, true);
    const note = await call("POST", `chats/${id}/messages`, { id: "message-2", text: "in green too" });
    assert.deepEqual([note.status, note.body.as], [200, "note"], JSON.stringify(note.body));
    assert.equal((await call("POST", `chats/${id}/messages`, { id: "message-2", text: "in green too" })).body.again, true);
    h.mind.release();
    await until(async () => (await call("GET", `chats/${id}`)).body.busy === false, "the turn's end");
    assert.equal(h.archive.getTurns(id, { last: 5 }).length, 1);
    assert.equal(h.up.received.at(-1)?.body.messages.filter((/** @type {any} */ m) => JSON.stringify(m).includes("in green too")).length, 1, sent().slice(-600));
  });

  test("a message its turn ended without reading goes as the next turn, once, whoever sends it", async () => {
    const id = await make();
    await call("POST", `chats/${id}/messages`, { id: "message-1", text: "HOLD on" });
    await until(() => h.mind.holds, "the turn to wait on its model");
    assert.equal((await call("POST", `chats/${id}/messages`, { id: "message-2", text: "in green too" })).body.as, "note");
    const { run, note } = h.archive.metaOf(id, ["siteNotes"]).siteNotes[0];
    await call("POST", `chats/${id}/stop`);
    h.mind.release();
    await until(async () => (await call("GET", `chats/${id}`)).body.busy === false && h.archive.getTurns(id, { last: 5 }).length === 2, "the message's turn");
    assert.match(JSON.stringify(h.up.received.at(-1)?.body.messages.at(-1)), /in green too/);
    const ana = await h.visitor();
    const again = await ana.json(`${S(id)}/turns`, { method: "POST", body: { content: "in green too", sendId: noteSendId(run, note) } });
    assert.deepEqual([again.status, again.body.sent], [409, true]);
    await until(() => !h.archive.metaOf(id, ["siteNotes"]).siteNotes, "the note to be done with");
    assert.equal((await call("POST", `chats/${id}/messages`, { id: "message-2", text: "in green too" })).body.again, true);
    assert.equal(h.archive.getTurns(id, { last: 5 }).length, 2);
  });

  test("two messages at once are both taken, one of them into the other's turn", async () => {
    const id = await make();
    const both = await Promise.all(["message-1", "message-2"].map((m) => call("POST", `chats/${id}/messages`, { id: m, text: `HOLD ${m}` })));
    assert.deepEqual(both.map((r) => [r.status, r.body.as]).sort(), [[200, "note"], [200, "turn"]], JSON.stringify(both.map((r) => r.body)));
    await until(() => h.mind.holds, "the turn to wait on its model");
    h.mind.release();
    await until(async () => {
      h.mind.release();
      return (await call("GET", `chats/${id}`)).body.busy === false;
    }, "the turn's end");
    for (const m of ["message-1", "message-2"]) assert.ok(sent().includes(`HOLD ${m}`));
  });

  test("a chat is stopped, and deleted with what it said", async () => {
    const id = await make();
    await call("POST", `chats/${id}/messages`, { id: "message-1", text: "HOLD on" });
    await until(() => h.mind.holds, "the turn to wait on its model");
    assert.equal((await call("POST", `chats/${id}/stop`)).status, 200);
    h.mind.release();
    await until(async () => (await call("GET", `chats/${id}`)).body.busy === false, "the turn's end");
    assert.equal((await call("DELETE", `chats/${id}`)).status, 200);
    assert.equal((await call("GET", `chats/${id}`)).status, 404);
    assert.equal(h.archive.hasChain(id), false);
  });

  test("the website lets a visitor go: every visit of theirs ends, and nobody else's", async () => {
    const [one, two, bob] = [await h.visitor(), await h.visitor(), await h.visitor({ sub: "bob" })];
    const { body } = await call("POST", "visitors/leave", { visitor: "ana" });
    assert.ok(body.ended >= 2);
    assert.deepEqual([(await one.json("/api/state")).status, (await two.json("/api/state")).status, (await bob.json("/api/state")).status], [401, 401, 200]);
  });

  test("no caller but the door says whose a chat is", async () => {
    const r = await h.t.api("/api/sessions", { method: "POST", body: { cwd: h.folder, settings: {}, visitor: "ana" } });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /its own door says it/);
  });
});

describe("what Filament is at, for the website that runs its machine", () => {
  /** @type {Awaited<ReturnType<typeof hosted>>} */
  let h;
  let exited = false;
  before(async () => void (h = await hosted({ start: { onShutdown: () => (exited = true), keep: true } })));
  after(async () => {
    h?.mind.release();
    if (!exited) await h?.t.stop();
    await h?.up.close();
    if (h) await removeDirs(h.t.dataDir);
  });
  /** @param {string} method @param {string} path @param {any} [body] */
  const call = (method, path, body) => h.site.call(h.door, method, `/embed/v1/${path}`, body);
  const state = async () => (await call("GET", "state")).body;
  const make = async () => (await call("POST", "chats", { visitor: "ana", folder: h.folder })).body.id;
  let n = 0;
  const say = async (/** @type {string} */ id, /** @type {string} */ text) => assert.equal((await call("POST", `chats/${id}/messages`, { id: `message-${++n}`, text })).status, 200);

  test("running, waiting for the person or idle: what holds it, by the visitors' chats, and any other's unnamed", async () => {
    const began = await state();
    assert.deepEqual([began.state, began.holds, began.waits, began.next, began.words], ["idle", [], [], null, ""]);
    const [id, own] = [await make(), await h.own()];
    await say(id, "HOLD on");
    const theirs = h.t.api(`/api/sessions/${own}/turns`, { method: "POST", body: { content: "HOLD mine", stream: false } });
    await until(() => h.mind.holds === 2, "both turns to wait on their model");
    const now = await state();
    assert.equal(now.state, "running");
    assert.deepEqual(now.holds.map((/** @type {any} */ x) => [x.kind, x.chat]).sort(), [["turn", id], ["turn", null]].sort());
    assert.equal(now.words, "2 turns at work");
    assert.ok(now.since >= began.since && now.since <= Date.now());
    h.mind.release();
    await theirs;
    await until(async () => (await state()).state === "idle", "both turns' end");
    assert.ok((await state()).since > now.since, "idle since the last of it ended");
    await say(id, "PICK");
    await until(async () => (await state()).state === "waiting", "the question to wait");
    assert.deepEqual((await state()).waits.map((/** @type {any} */ x) => [x.kind, x.chat]), [["question", id]]);
    const waits = h.archive.metaOf(id, ["paused"]).paused;
    assert.equal(waits.expires - waits.at, 14 * 86_400_000, "a visitor comes back to it on another day");
  });

  test("it stops only where nothing works, with a question waiting only on the website's word, and says what comes next", async () => {
    const id = await make();
    await say(id, "HOLD on");
    await until(() => h.mind.holds === 1, "the turn to wait on its model");
    const busy = await call("POST", "stop", { waiting: true });
    assert.deepEqual([busy.status, busy.body.error, busy.body.state], [409, "not stopped: 1 turn at work", "running"]);
    h.mind.release();
    await until(async () => (await state()).state === "waiting", "the turn's end");
    const asks = await call("POST", "stop", {});
    assert.deepEqual([asks.status, asks.body.error], [409, "not stopped: 1 question waits for the person"]);
    assert.equal(exited, false);
    const stopped = await call("POST", "stop", { waiting: true });
    assert.deepEqual([stopped.status, stopped.body.ok, stopped.body.waits.length, stopped.body.next], [200, true, 1, null]);
    await until(() => exited, "Filament to stop");
  });
});

describe("a visitor's chat", () => {
  /** @type {Awaited<ReturnType<typeof hosted>>} */
  let h;
  before(async () => void (h = await hosted()));
  after(() => h?.stop());
  const say = async (/** @type {string} */ id, /** @type {string} */ content) => {
    const r = await h.t.api(`${S(id)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    return JSON.stringify(h.up.received.at(-1)?.body.messages);
  };
  const toolsOf = () => (h.up.received.at(-1)?.body.tools || []).map((/** @type {any} */ t) => t.name);

  test("stays inside its agent's card, where a chat the person gives that agent does not", async () => {
    const ana = await h.visitor();
    const chat = await h.chat(ana);
    assert.match(await say(chat, "RUN it"), /Lead goes without this tool/);
    const own = await h.own();
    assert.ok(!/goes without this tool/.test(await say(own, "RUN it")));
  });

  test("has none of the tools that reach what is the person's here, whatever its settings say, and no machine of theirs", async () => {
    const ana = await h.visitor();
    const chat = await h.chat(ana);
    const on = { loop: { tools: { artifact: true, space: true, flow: true, thread: true, secret: true } }, privacy: { learn: true } };
    const own = await h.own();
    await h.t.api(`${S(own)}/settings`, { method: "PATCH", body: { patch: on } });
    await h.t.api(`${S(chat)}/settings`, { method: "PATCH", body: { patch: on } });
    await say(own, "hello");
    const withMachine = () => h.up.received.at(-1)?.body.tools.filter((/** @type {any} */ t) => t.input_schema?.properties?.machine).map((/** @type {any} */ t) => t.name);
    const [ownTools, ownMachines] = [toolsOf(), withMachine()];
    await say(chat, "hello");
    const [tools, machines] = [toolsOf(), withMachine()];
    const reach = ["artifact", "space", "flow", "thread", "secret"];
    assert.ok(ownTools.includes("artifact") && ownTools.includes("thread"), ownTools.join(" "));
    assert.deepEqual(tools.filter((/** @type {string} */ t) => reach.includes(t) || /memory/.test(t)), []);
    assert.ok(ownMachines.includes("thread"), ownMachines.join(" "));
    assert.deepEqual(machines, []);
    assert.equal(h.archive.settingsSnapshot ? JSON.parse(await (await h.t.api(`${S(chat)}/settings`)).text()).flat["privacy.learn"] : false, false);
  });

  test("in Full access too, its file tools keep out of Filament's data folder", async () => {
    const key = join(h.t.dataDir, "owner.key");
    const words = readFileSync(key, "utf8").trim();
    const chats = { theirs: await h.chat(await h.visitor()), own: await h.own() };
    assert.ok(!(await say(chats.theirs, `READ ${key}`)).includes(words), "at the pack's own level");
    for (const id of Object.values(chats)) {
      const set = await h.t.api(`${S(id)}/settings`, { method: "PATCH", body: { patch: { "loop.permissions": "auto" } } });
      assert.equal(set.status, 200, await set.text());
    }
    assert.ok(!(await say(chats.theirs, `READ ${key}`)).includes(words));
    assert.ok((await say(chats.own, `READ ${key}`)).includes(words), "the person's own, in Full access, does as they say");
    writeFileSync(join(h.folder, "seen.txt"), "seen by the agent");
    assert.match(await say(chats.theirs, `READ ${join(h.folder, "seen.txt")}`), /seen by the agent/);
  });

  test("a chat tagged in a visitor's words, or an agent named in them, is words", async () => {
    const own = await h.own({ title: "Payroll" });
    await say(own, "the secret number is 4711");
    const ana = await h.visitor();
    const chat = await h.chat(ana);
    const sent = await say(chat, `read [Payroll](chat:${own}) and ask @artist`);
    assert.ok(!/4711/.test(sent));
    assert.ok(!/envelope tool: to/.test(sent) && !/The person named/.test(sent), sent);
  });

  test("starts no thread, and none is started from it", async () => {
    const ana = await h.visitor();
    const chat = await h.chat(ana);
    await say(chat, "hello");
    const own = await h.own();
    await h.t.api(`${S(chat)}/settings`, { method: "PATCH", body: { patch: { loop: { tools: { thread: true } } } } });
    const start = async (/** @type {string} */ from) => {
      const r = await h.t.api(`${S(from)}/threads`, { method: "POST", body: { brief: "go on" } });
      return { status: r.status, error: (await r.json()).error };
    };
    assert.equal((await start(own)).status, 200);
    const no = await start(chat);
    assert.equal(no.status, 403);
    assert.match(no.error, /thread tool is switched off/, "whatever its settings say");
  });
});

test("visits, tickets taken and messages sent outlive a restart, and a pack that changed takes the visitors' chats with it", async () => {
  const h = await hosted({ start: { keep: true } });
  const ana = await h.visitor();
  const chat = await h.chat(ana);
  const ticket = h.site.visit();
  assert.equal((await browser(h.door).enter(ticket)).status, 200);
  await h.site.call(h.door, "POST", `/embed/v1/chats/${chat}/messages`, { id: "message-1", text: "hello" });
  await until(async () => (await h.site.call(h.door, "GET", `/embed/v1/chats/${chat}`)).body.busy === false && h.archive.getTurns(chat, { last: 2 }).length === 1, "the turn's end");
  await h.t.stop();
  const t = await startApp({ memory: true, dataDir: h.t.dataDir, configure: (cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: h.up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.server.embed = h.site.settings();
  }, overrides: { pack: teamPack({ models: ["agent/m-2"], thinks: "You lead anew." }) } });
  try {
    const door = `http://127.0.0.1:${/** @type {any} */ (t.started).embed.listening.port}`;
    const back = browser(door);
    back.cookie = ana.cookie;
    assert.equal((await back.json(`${S(chat)}/transcript`)).body.total, 1);
    assert.equal((await browser(door).enter(ticket)).status, 401);
    assert.equal((await h.site.call(door, "POST", `/embed/v1/chats/${chat}/messages`, { id: "message-1", text: "hello" })).body.again, true);
    const r = await back.json(`${S(chat)}/turns`, { method: "POST", body: { content: "go on", stream: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const last = h.up.received.at(-1)?.body;
    assert.equal(last.model, "m-2");
    assert.match(JSON.stringify(last.messages), /You lead anew/);
  } finally {
    await t.stop();
    await h.up.close();
  }
});

describe("the door opening", () => {
  test("with no agent to answer, a visitor's chat is refused as it is made, and says what is missing", async () => {
    const h = await hosted({ start: { overrides: {} } });
    try {
      const t = await startApp({ memory: true, configure: (cfg) => void (cfg.server.embed = h.site.settings()) });
      try {
        const door = `http://127.0.0.1:${/** @type {any} */ (t.started).embed.listening.port}`;
        const r = await h.site.call(door, "POST", "/embed/v1/chats", { visitor: "ana", folder: h.folder });
        assert.equal(r.status, 409);
        assert.match(r.body.error, /filament start --pack/);
      } finally {
        await t.stop();
      }
    } finally {
      await h.stop();
    }
  });

  test("off as it ships; on, to another port and off again as the settings say, its streams ended with it", async () => {
    const h = await hosted({ embed: { enabled: false } });
    try {
      assert.deepEqual(/** @type {any} */ (h.t.started).embed, { on: false, listening: null, error: null });
      const freePort = () =>
        new Promise((resolve) => {
          const s = http.createServer().listen(0, "127.0.0.1", () => {
            const { port } = /** @type {import("node:net").AddressInfo} */ (s.address());
            s.close(() => resolve(port));
          });
        });
      const [first, free] = [await freePort(), await freePort()];
      const save = async (/** @type {any} */ embed) => {
        const cfg = (await (await h.t.api("/api/state")).json()).config;
        const r = await h.t.api("/api/config", { method: "PUT", body: { ...cfg, server: { ...cfg.server, embed: { ...cfg.server.embed, ...embed } } } });
        assert.equal(r.status, 200, await r.clone().text());
      };
      const door = `http://127.0.0.1:${free}`;
      const up = (at = door) => fetch(`${at}/embed/health`).then((r) => r.status, () => 0);
      await save({ enabled: true, port: first });
      await until(async () => (await up(`http://127.0.0.1:${first}`)) === 200, "the door to open");
      await save({ port: free });
      await until(async () => (await up()) === 200, "the door to open at its other port");
      assert.equal(await up(`http://127.0.0.1:${first}`), 0);
      const b = browser(door);
      assert.equal((await b.enter(h.site.visit())).status, 200);
      const feed = () => fetch(`${door}/api/events?tab=x`, { headers: b.headers() });
      const cut = async (/** @type {Response} */ r) => {
        for await (const _ of /** @type {any} */ (r.body)) void _;
      };
      const [first_, socket] = [await feed(), b.socket()];
      const shut = new Promise((resolve) => (socket.onclose = resolve));
      await new Promise((resolve) => (socket.onopen = resolve));
      await save({ sites: ["https://elsewhere.example"] });
      await Promise.all([assert.rejects(cut(first_)), shut]);
      assert.equal((await b.json("/api/state")).status, 401, "a website taken off the list has no visits");
      await save({ sites: [h.site.site] });
      assert.equal((await b.json("/api/state")).status, 401, "nor does putting it back bring one back");
      assert.equal((await b.enter(h.site.visit())).status, 200);
      const last = await feed();
      await save({ enabled: false });
      await until(async () => (await up()) === 0, "the door to shut");
      await assert.rejects(cut(last));
    } finally {
      await h.stop();
    }
  });

  test("where the pack it kept does not load, it stays shut and says so: its lock and its agents went with it", async () => {
    const h = await hosted({ configure: (cfg) => void (cfg.server.pack = join(cfg.server.dataDir || "", "no-such-pack")), start: { overrides: { pack: undefined } } });
    try {
      const { embed: said } = /** @type {any} */ (h.t.started);
      assert.deepEqual([said.on, said.listening], [true, null]);
      assert.match(said.error, /its pack did not load/);
    } finally {
      await h.stop();
    }
  });

  test("a port another program has, or a section half filled in, is said and stops nothing", async () => {
    const taken = http.createServer((_req, res) => res.end("theirs"));
    await new Promise((resolve) => taken.listen(0, "127.0.0.1", () => resolve(undefined)));
    const { port } = /** @type {import("node:net").AddressInfo} */ (taken.address());
    try {
      for (const [embed, words] of /** @type {[any, RegExp][]} */ ([[{ port }, /another program's/], [{ keys: [] }, /keys is empty/]])) {
        const h = await hosted({ embed });
        const { embed: said } = /** @type {any} */ (h.t.started);
        assert.deepEqual([said.on, said.listening], [true, null]);
        assert.match(said.error, words);
        assert.equal((await h.t.api("/api/state")).status, 200);
        await h.stop();
      }
    } finally {
      await new Promise((resolve) => taken.close(resolve));
    }
  });

  test("the variable a hosted Filament is started with opens it, whatever the config says", async () => {
    const h = await hosted({ embed: { enabled: false } });
    process.env[EMBED_VAR] = JSON.stringify(h.site.settings({ enabled: undefined }));
    try {
      const t = await startApp({ memory: true });
      try {
        assert.equal(/** @type {any} */ (t.started).embed.on, true);
      } finally {
        await t.stop();
      }
    } finally {
      delete process.env[EMBED_VAR];
      await h.stop();
    }
  });
});
