// @ts-check
// A switch at a chat — a plugin's, a skill's, as a connector's — from a tab that only follows the chat is refused in
// words, as every other write to the chat is (services/session-writers.js `placeRefusal`); at another place, or from the
// tab that writes the chat, it goes on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pluginRoutes } from "../src/http/admin/plugins.js";
import { skillRoutes } from "../src/http/admin/skills.js";
import { createRouter } from "../src/http/router.js";
import { SessionWriters, placeRefusal } from "../src/services/session-writers.js";

/** The routes over stand-ins: the plugin `sentry@m` and the skill `docs`, each switch kept as it was asked. */
const routesWith = () => {
  const writers = new SessionWriters();
  /** @type {any[]} */
  const turned = [];
  const a = {
    sessionWriters: writers,
    plugins: { get: (/** @type {string} */ id) => ({ id }) },
    pluginPlaces: { turn: (/** @type {string} */ id, /** @type {any} */ o) => (turned.push([id, o.place, o.on]), { place: o.place, on: o.on }) },
    skillStore: { named: (/** @type {string} */ name) => ({ name }) },
    skillPlaces: { turn: (/** @type {string} */ name, /** @type {any} */ o) => (turned.push([name, o.place, o.on]), { place: o.place, on: o.on }) },
  };
  const route = createRouter([...pluginRoutes(a), ...skillRoutes(a)]);
  /** @param {string} path @param {any} body @param {string} tab */
  const post = async (path, body, tab) => {
    const url = new URL(`http://x${path}`);
    const m = route("POST", url.pathname);
    assert.ok(m, `POST ${path} has a row`);
    let out = "";
    let status = 0;
    const res = /** @type {any} */ ({
      headersSent: false,
      writableEnded: false,
      setHeader() {},
      getHeader() {},
      writeHead(/** @type {number} */ s) { status = s; this.headersSent = true; return this; },
      write(/** @type {string} */ c) { out += c; },
      end(/** @type {string} */ c = "") { out += c; this.writableEnded = true; },
      on() {},
    });
    const req = { headers: { "x-api-key": "k", "x-filament-tab": tab }, method: "POST", socket: { remoteAddress: "127.0.0.1" }, on() {} };
    await m.handler({ req, res, url, path: url.pathname, method: "POST", params: m.params, json: async () => body }, a);
    return { status, body: out ? JSON.parse(out) : null };
  };
  return { writers, turned, post };
};

// (fails before: yes — the review of 12-10: the plugins' and skills' switches at a chat skipped the refusal the
// connectors' gave, so a tab that only follows the chat changed what it runs)
test("a plugin's or a skill's switch at a chat, from a tab that only follows it: refused in words, nothing turned; the writing tab's, or another place's, goes on", async () => {
  const t = routesWith();
  const close = t.writers.connect("tab-a");
  t.writers.open("tab-a", "c1");
  try {
    for (const path of ["/plugins/installed/sentry%40m/on", "/skills/docs/on"]) {
      const refused = await t.post(path, { place: "chat:c1", on: false }, "tab-b");
      assert.deepEqual([refused.status, refused.body], [409, placeRefusal(t.writers, /** @type {any} */ ({ headers: { "x-filament-tab": "tab-b" } }), "chat:c1")], path);
      assert.equal(refused.body.readOnly, true);
      assert.match(refused.body.error, /^this chat is open for writing in another window/);
      assert.equal((await t.post(path, { place: "chat:c1", on: false }, "tab-a")).status, 200, "the writing tab's");
      assert.equal((await t.post(path, { place: "all", on: true }, "tab-b")).status, 200, "another place's is no chat's");
    }
    assert.deepEqual(t.turned, [["sentry@m", "chat:c1", false], ["sentry@m", "all", true], ["docs", "chat:c1", false], ["docs", "all", true]], "the refused ones turned nothing");
  } finally {
    close();
  }
});

test("a place's refusal: a chat's alone, and none where no writer is counted or the request names no tab", () => {
  const writers = new SessionWriters();
  const req = (/** @type {string} */ tab) => /** @type {any} */ ({ headers: tab ? { "x-filament-tab": tab } : {} });
  assert.equal(placeRefusal(writers, req("tab-b"), "chat:c1"), null, "no writer counted");
  const close = writers.connect("tab-a");
  writers.open("tab-a", "c1");
  try {
    assert.match(String(placeRefusal(writers, req("tab-b"), "chat:c1")?.error), /^this chat is open for writing/);
    assert.deepEqual([placeRefusal(writers, req("tab-b"), "project:p1"), placeRefusal(writers, req("tab-b"), "all"), placeRefusal(writers, req("tab-b"), 7), placeRefusal(null, req("tab-b"), "chat:c1")], [null, null, null, null]);
    assert.equal(placeRefusal(writers, req(""), "chat:c1"), null, "no tab: no harness tab's write");
  } finally {
    close();
  }
});
