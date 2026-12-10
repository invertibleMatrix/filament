// @ts-check
// An IDE on this computer asks to press as the desktop app's window does (src/services/ide-asks.js; the owner's of
// 12-11: who tries Filament in a JetBrains IDE comes to the app after, and that must not break them). While the app
// holds its key a browser here presses nothing, the JetBrains plugin's page among them; the plugin asks, and the app's
// window answers. Any program here could ask under an IDE's name, so the IDE shows a number and the card three: the one
// the IDE shows, pressed, lets its page press (devices.js `allowed`) or hands a page still to pair a code that pairs it
// so; another number turns the ask away. Only the app's key lists and answers the asks. An IDE let in answers asks, on
// this computer alone: a pairing, a grant and the keys stay the app window's. With no app there is nothing to ask.
// (fails before: yes — no ask could be made: a browser here pressed nothing while the app held its key, and the plugin's
// page answered no ask once the app took its Filament over)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startApp } from "./helpers/app.js";
import { IDE_DOOR_REFUSED, PRESS_HEADER, TAILNET_PRESS_REFUSED, doorRefused, pressRefusal, setPressKey } from "../src/http/guards.js";
import { createDevices } from "../src/services/devices.js";
import { IDE_ANSWER_MS, IDE_ASK_MS, IDE_ASKS_OPEN, IDE_CHOICES, createIdeAsks } from "../src/services/ide-asks.js";
import { ideAskWords } from "../src/ui/harness/lib/ide-notice.js";
import { ideAskNote } from "../desktop/lib/notes.js";

const KEY = randomBytes(32).toString("base64url");
const PRESS = { [PRESS_HEADER]: KEY };

test("the asks: the IDE's number among the card's, none twice; a device's ask replaces its own, one still to pair none; the oldest goes past IDE_ASKS_OPEN; listed without secret, number or code; answered once, taken by the secret alone until it runs out", () => {
  let t = 1_000;
  const asks = createIdeAsks({ now: () => t });
  const a = asks.ask({ name: "Rider", device: "d1" });
  assert.ok(Number.isInteger(a.match) && a.match >= 10 && a.match <= 99, String(a.match));
  const again = asks.ask({ name: "Rider", device: "d1" });
  const unpaired = asks.ask({ name: "IntelliJ IDEA", device: null });
  const forged = asks.ask({ name: "IntelliJ IDEA", device: null });
  const shown = asks.waiting();
  assert.deepEqual(shown.map((w) => [w.id, w.name, w.paired]), [[again.id, "Rider", true], [unpaired.id, "IntelliJ IDEA", false], [forged.id, "IntelliJ IDEA", false]], "the device's second ask takes its first's place; an ask to pair replaces none");
  for (const w of shown) assert.equal(new Set(w.choices).size, IDE_CHOICES);
  assert.ok(shown[0].choices.includes(again.match));
  assert.ok(!JSON.stringify(shown).includes(again.secret), "no secret listed");
  assert.deepEqual(Object.keys(shown[0]).sort(), ["at", "choices", "id", "name", "paired"], "nor which number is the IDE's");
  assert.deepEqual(asks.take(a.id, a.secret), { state: "gone" }, "the one replaced");
  assert.deepEqual(asks.take(again.id, unpaired.secret), { state: "gone" }, "another ask's secret takes nothing");
  assert.deepEqual(asks.take(again.id, undefined), { state: "gone" });
  assert.deepEqual(asks.take(again.id, again.secret), { state: "waiting" });
  assert.equal(asks.answer(again.id, "allowed"), true);
  assert.equal(asks.answer(again.id, "declined"), false, "answered once");
  assert.equal(asks.get(again.id), null, "no longer waiting");
  assert.deepEqual(asks.take(again.id, again.secret), { state: "allowed" });
  assert.deepEqual(asks.take(again.id, again.secret), { state: "allowed" }, "taken again: one lost on its way is not");
  assert.equal(asks.answer(unpaired.id, "allowed", { code: "ABCD-EFGH", pageHost: "filament-0123456789ab.localhost" }), true);
  assert.deepEqual(asks.take(unpaired.id, unpaired.secret), { state: "allowed", code: "ABCD-EFGH", pageHost: "filament-0123456789ab.localhost" });
  asks.answer(forged.id, "wrong");
  assert.deepEqual(asks.take(forged.id, forged.secret), { state: "wrong" });
  assert.deepEqual(asks.waiting(), [], "an answered ask is listed no more");
  const old = asks.ask({ name: "Old", device: "d3" });
  t += IDE_ASK_MS;
  assert.deepEqual(asks.take(old.id, old.secret), { state: "gone" }, "a waiting ask runs out");
  assert.deepEqual(asks.take(again.id, again.secret), { state: "gone" }, "and so does an answer");
  const many = Array.from({ length: IDE_ASKS_OPEN + 1 }, (_, i) => asks.ask({ name: `IDE ${i}`, device: `m${i}` }));
  assert.deepEqual(asks.waiting().map((w) => w.name), many.slice(1).map((_, i) => `IDE ${i + 1}`), "the oldest went");
  assert.equal(asks.ask({ name: "  ", device: null }).name, "An IDE");
  const late = asks.ask({ name: "Late", device: "d4" });
  asks.answer(late.id, "declined");
  t += IDE_ANSWER_MS;
  assert.deepEqual(asks.take(late.id, late.secret), { state: "gone" }, "an answer runs out");
});

test("the words: the card names the IDE, what letting it in lets it do, and to press the number it shows; the app's notification is said once an ask", () => {
  assert.deepEqual(ideAskWords({ name: "Rider", paired: true }), {
    title: "Allow Rider?",
    sub: "Rider's Filament panel on this computer asks to answer asks and approve what chats run, as this window does. Press the number Rider shows.",
  });
  assert.match(ideAskWords({ name: "IntelliJ IDEA", paired: false }, 2).sub, /asks to sign in and answer asks .* 2 more waiting\.$/);
  const seen = new Set();
  assert.deepEqual(ideAskNote([{ id: "a", name: "Rider" }], seen), { title: "Allow Rider?", text: "Rider asks to answer Filament's asks from its panel. Open Filament and press the number Rider shows.", tone: "info" });
  assert.equal(ideAskNote([{ id: "a", name: "Rider" }], seen), null, "said once");
  assert.equal(ideAskNote(null, seen), null);
  assert.equal(ideAskNote([{ id: "a" }, { id: "b" }, { id: "c" }], seen)?.title, "2 IDEs ask to answer Filament's asks");
});

// (fails before: yes — the review of 12-11: an IDE let in opened the door too, and pressed through the tailnet)
test("an IDE let in presses on this computer alone, its door shut: never through the tailnet; a browser here not let in presses nothing", () => {
  const host = "filament-0123456789ab.localhost";
  const devices = createDevices({ pageHost: () => host });
  const allowed = devices.claim(devices.startPairing({ scope: "full", here: true, allowed: true }).code, { name: "Rider", local: true, at: host });
  const plain = devices.claim(devices.startPairing({ scope: "full", here: true }).code, { name: "Chrome", local: true, at: host });
  assert.ok(allowed.ok && plain.ok);
  assert.equal(allowed.device.allowed, true);
  assert.equal(plain.device.allowed, undefined);
  const req = (/** @type {string} */ token) => /** @type {any} */ ({ headers: { cookie: `filament_device=${token}` }, socket: { remoteAddress: "127.0.0.1" } });
  setPressKey(KEY);
  try {
    const here = req(allowed.token);
    assert.equal(pressRefusal(here, { kind: "local" }, devices), null, "it presses");
    assert.equal(doorRefused(here), IDE_DOOR_REFUSED, "its door shut");
    assert.equal(pressRefusal(req(allowed.token), /** @type {any} */ ({ kind: "tailnet", login: "me@x" }), devices), TAILNET_PRESS_REFUSED, "through the tailnet, no one's");
    assert.match(String(pressRefusal(req(plain.token), { kind: "local" }, devices)), /Filament app/, "a browser here not let in");
    const sure = devices.allow(plain.device.id);
    assert.equal(sure?.allowed, true);
    assert.equal(pressRefusal(req(plain.token), { kind: "local" }, devices), null, "let in, it presses");
    assert.equal(devices.allow("no-such"), null);
  } finally {
    setPressKey("");
  }
});

/**
 * A request over node:http, so the test sets every header itself.
 * @param {number} port @param {string} path @param {{ method?: string, headers?: Record<string, string>, body?: any }} [o]
 * @returns {Promise<{ status: number, headers: http.IncomingHttpHeaders, json: any, text: string }>}
 */
const ask = (port, path, { method = "GET", headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const text = body === undefined ? "" : JSON.stringify(body);
    const req = http.request({ host: "127.0.0.1", port, path, method, agent: false, headers: { host: `127.0.0.1:${port}`, ...(text ? { "content-type": "application/json" } : {}), ...headers } });
    req.on("response", (res) => {
      let b = "";
      res.on("data", (d) => (b += d));
      res.on("end", () => {
        let json = null;
        try {
          json = JSON.parse(b);
        } catch {}
        resolve({ status: Number(res.statusCode), headers: res.headers, json, text: b });
      });
    });
    req.on("error", reject);
    req.end(text || undefined);
  });

describe("an IDE's ask, on one Filament the app holds", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @param {string} path @param {{ method?: string, headers?: Record<string, string>, body?: any }} [o] */
  const call = (path, o) => ask(shim.port, path, o);
  /** This Filament's own name under localhost, where a browser here is paired. */
  let own = { host: "", origin: "" };
  /** A browser here paired at its own name by `code`, named `name`: its cookie. @param {string} code @param {string} name */
  const claim = async (code, name) => {
    const r = await call("/api/remote/claim", { method: "POST", headers: own, body: { code, name } });
    assert.equal(r.status, 200, r.text);
    return String(r.headers["set-cookie"]?.[0] || "").split(";")[0];
  };
  /** Whether a press — the config read again — goes through for a caller here with `cookie`, as the plugin sends it (to 127.0.0.1). @param {string} cookie */
  const presses = async (cookie) => (await call("/api/config/reload", { method: "POST", headers: { cookie } })).status === 200;
  /** The ask `id` as the app's window lists it. @param {string} id */
  const listed = async (id) => (await call("/api/remote/ide-asks", { headers: PRESS })).json.asks.find((/** @type {any} */ a) => a.id === id);
  /** A number on the card that is not the IDE's. @param {any} shown @param {number} match */
  const other = (shown, match) => shown.choices.find((/** @type {number} */ n) => n !== match);

  before(async () => {
    setPressKey("");
    shim = await startApp({});
    const name = `${JSON.parse(readFileSync(join(shim.dataDir, "machine.json"), "utf8")).page}.localhost`;
    own = { host: `${name}:${shim.port}`, origin: `http://${name}:${shim.port}` };
  });
  after(async () => {
    setPressKey("");
    await shim.stop();
  });

  test("with no app nothing is asked; the IDE's page paired then presses nothing once the app holds its key, until the app's window presses the number it shows — never a program here, nor a wrong number", async () => {
    // The plugin's own Filament, no app: its page pairs itself as `filament open` does, and presses.
    const made = await call("/api/remote/pair", { method: "POST", body: { scope: "full", here: true } });
    assert.equal(made.status, 200, made.text);
    const cookie = await claim(made.json.code, "Rider");
    assert.equal(await presses(cookie), true);
    const none = await call("/api/remote/ide-asks", { method: "POST", headers: { cookie }, body: { name: "Rider 2026.3" } });
    assert.deepEqual([none.status, none.json?.held], [409, false], none.text);
    // The app took it over: its key held.
    setPressKey(KEY);
    assert.equal(await presses(cookie), false, "a browser here presses nothing while the app holds its key");
    const me = (await call("/api/remote/me", { headers: { cookie } })).json;
    assert.deepEqual([me.held, me.presses, me.here?.name, me.here?.allowed], [true, false, "Rider", false], "what the plugin reads of its page");
    const first = await call("/api/remote/ide-asks", { method: "POST", headers: { cookie }, body: { name: "Not what it was paired as" } });
    assert.equal(first.status, 200, first.text);
    // Only the app's key lists the asks.
    assert.equal((await call("/api/remote/ide-asks")).status, 403, "a program here lists none");
    const card = await listed(first.json.id);
    assert.equal(card.name, "Rider", "a paired ask is named as its device was paired");
    assert.ok(card.choices.includes(first.json.match));
    // A program here answers nothing, nor does the asking page itself.
    for (const [who, headers] of /** @type {[string, Record<string, string>][]} */ ([["a program", {}], ["the asking page", { cookie }]])) {
      for (const body of [{ pick: first.json.match }, { allow: false }]) assert.equal((await call(`/api/remote/ide-asks/${first.json.id}`, { method: "POST", headers, body })).status, 403, `${who}: ${JSON.stringify(body)}`);
    }
    assert.deepEqual((await call(`/api/remote/ide-asks/${first.json.id}/take`, { method: "POST", body: { secret: first.json.secret } })).json, { state: "waiting" });
    assert.deepEqual((await call(`/api/remote/ide-asks/${first.json.id}/take`, { method: "POST", body: { secret: "x" } })).json, { state: "gone" });
    assert.equal((await call(`/api/remote/ide-asks/${first.json.id}`, { method: "POST", headers: PRESS, body: { allow: true } })).status, 400, "no number, no Allow");
    // A number the IDE does not show turns it away.
    const wrong = await call(`/api/remote/ide-asks/${first.json.id}`, { method: "POST", headers: PRESS, body: { pick: other(card, first.json.match) } });
    assert.deepEqual([wrong.status, wrong.json?.wrong], [409, true], wrong.text);
    assert.match(wrong.json.error, /^That is not the number Rider shows/);
    assert.deepEqual((await call(`/api/remote/ide-asks/${first.json.id}/take`, { method: "POST", body: { secret: first.json.secret } })).json, { state: "wrong" });
    assert.equal(await presses(cookie), false);
    // Asked again, the number it shows pressed in the app's window.
    const asked = await call("/api/remote/ide-asks", { method: "POST", headers: { cookie }, body: { name: "Rider" } });
    const yes = await call(`/api/remote/ide-asks/${asked.json.id}`, { method: "POST", headers: PRESS, body: { pick: asked.json.match } });
    assert.equal(yes.status, 200, yes.text);
    assert.deepEqual((await call(`/api/remote/ide-asks/${asked.json.id}/take`, { method: "POST", body: { secret: asked.json.secret } })).json, { state: "allowed" }, "its own sign-in: no code");
    assert.equal(await presses(cookie), true, "the IDE's page presses");
    assert.equal((await call("/api/remote/me", { headers: { cookie } })).json.here.allowed, true);
    assert.deepEqual((await call("/api/remote/ide-asks", { method: "POST", headers: { cookie }, body: { name: "Rider" } })).json, { state: "allowed" }, "asked again, nothing to ask");
    // Its door stays shut: no pairing, no IDE's ask answered, no key read, made or set.
    const shut = /** @type {[string, string, any][]} */ ([
      ["/api/remote/pair", "POST", { scope: "full" }],
      ["/api/keys", "GET", undefined],
      ["/api/keys/rotate", "POST", {}],
    ]);
    for (const [path, method, body] of shut) {
      const r = await call(path, { method, headers: { cookie }, body });
      assert.deepEqual([r.status, r.json?.error], [403, IDE_DOOR_REFUSED], `${method} ${path}: ${r.text}`);
    }
    const planted = structuredClone((await call("/api/state")).json.config);
    // The port it listens on is its own (the test's file says 0 until a save).
    planted.server.port = shim.port;
    planted.server.inboundKeys = [...(planted.server.inboundKeys || []), `sk-ide-${randomBytes(8).toString("hex")}`];
    const put = await call("/api/config", { method: "PUT", headers: { cookie }, body: planted });
    assert.deepEqual([put.status, put.json?.error], [403, IDE_DOOR_REFUSED], put.text);
    const another = await call("/api/remote/ide-asks", { method: "POST", body: { name: "GoLand" } });
    assert.equal((await call(`/api/remote/ide-asks/${another.json.id}`, { method: "POST", headers: { cookie }, body: { pick: another.json.match } })).status, 403, "nor another IDE's ask");
    // Its token at 127.0.0.1 is still no one's from the network.
    assert.equal((await call("/api/state", { headers: { "x-forwarded-for": "100.101.102.103", cookie } })).status, 403);
  });

  test("an IDE still to pair while the app holds its key: its number pressed hands it a code that pairs its page so, at this Filament's own name; Not now hands nothing", async () => {
    setPressKey(KEY);
    const refused = await call("/api/remote/pair", { method: "POST", body: { scope: "full", here: true } });
    assert.equal(refused.status, 403, "no code for a program here: it asks the app");
    const asked = await call("/api/remote/ide-asks", { method: "POST", body: { name: "IntelliJ IDEA" } });
    assert.equal(asked.status, 200, asked.text);
    assert.equal((await listed(asked.json.id))?.paired, false);
    assert.equal((await call(`/api/remote/ide-asks/${asked.json.id}`, { method: "POST", headers: PRESS, body: { pick: asked.json.match } })).status, 200);
    const got = (await call(`/api/remote/ide-asks/${asked.json.id}/take`, { method: "POST", body: { secret: asked.json.secret } })).json;
    assert.equal(got.state, "allowed");
    assert.equal(got.pageHost, own.host.split(":")[0]);
    assert.match(got.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const cookie = await claim(got.code, "IntelliJ IDEA");
    assert.equal(await presses(cookie), true, "paired so, it presses");
    const no = await call("/api/remote/ide-asks", { method: "POST", body: { name: "GoLand" } });
    assert.equal((await call(`/api/remote/ide-asks/${no.json.id}`, { method: "POST", headers: PRESS, body: { allow: false } })).status, 200);
    assert.deepEqual((await call(`/api/remote/ide-asks/${no.json.id}/take`, { method: "POST", body: { secret: no.json.secret } })).json, { state: "declined" });
    assert.equal((await call(`/api/remote/ide-asks/${no.json.id}`, { method: "POST", headers: PRESS, body: { pick: no.json.match } })).status, 404, "answered once");
  });
});
