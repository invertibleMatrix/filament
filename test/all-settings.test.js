// @ts-check
// Settings › All settings (the owner's of 12-26: the console gone, what only it set set in the app): every setting of
// the schema has a row there or is said where it is set, found by its words and its name; the settings file as text,
// weighed before it is saved — what changes, what Filament has no setting for, why it cannot be —, with no credential
// in it and none lost by it; and a credential typed by itself.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { schemaAsJson } from "../src/core/schema.js";
import { defaultConfig } from "../src/config.js";
import { GROUPS, renderAllSettings, settingsOf } from "../src/ui/harness/settings/all.js";
import { drawConfigText } from "../src/ui/harness/settings/config-text.js";
import { walkGroup } from "../src/ui/harness/lib/config-rows.js";
import { FIELD_SECTIONS } from "../src/app/config-fields.js";
import { startApp } from "./helpers/app.js";
import { stubDocument } from "./helpers/dom-stub.js";

const settle = async () => {
  for (let i = 0; i < 15; i++) await new Promise((r) => setImmediate(r));
};

test("every setting of the sections a page may write is in one group, but the keys other apps use and the headers, which are said to be set elsewhere", () => {
  const schema = schemaAsJson();
  const here = GROUPS.flatMap((g) => settingsOf(schema, defaultConfig(), g).map((s) => s.path));
  assert.equal(new Set(here).size, here.length, "none twice");
  const all = FIELD_SECTIONS.flatMap((s) => walkGroup(/** @type {any} */ (schema.config)[s], s).map(([p]) => p));
  assert.deepEqual(all.filter((p) => !here.includes(p)), ["server.inboundKeys", "rules.headers.set"]);
});

describe("the page", () => {
  /** @param {(cfg: any) => void} [edit] */
  async function page(edit) {
    const { document: doc, restore } = stubDocument();
    const cfg = defaultConfig();
    edit?.(cfg);
    /** @type {any[]} */
    const asked = [];
    const body = /** @type {any} */ (doc.createElement("div"));
    doc.body.append(body);
    renderAllSettings(body, {}, { api: async (path, o) => (asked.push([path, o]), path === "/schema" ? schemaAsJson() : path === "/state" ? { config: cfg, configVersion: 4 } : path === "/config/text" ? { text: "{}\n", version: 4, changes: [] } : { changes: ["x"], values: {} }) });
    await settle();
    const paths = () => body.querySelectorAll(".settings-row").map((/** @type {any} */ r) => r.getAttribute("data-path"));
    const search = async (/** @type {string} */ words) => {
      const f = body.querySelector(".all-search");
      f.value = words;
      f.dispatch("input", { target: f });
      await settle();
    };
    return { body, asked, paths, search, restore };
  }

  test("its groups stand folded; a search opens what matches, by a name in config.json, by words or by a value; Set by you leaves the rest out", async () => {
    const p = await page((cfg) => (cfg.memory.enabled = false));
    try {
      assert.deepEqual(p.paths(), []);
      assert.equal(p.body.querySelectorAll(".all-group").length, GROUPS.length);
      await p.search("rules.resilience.failover");
      assert.deepEqual(p.paths(), ["rules.resilience.failover"]);
      assert.equal(p.body.querySelector(".all-path").textContent, "rules.resilience.failover");
      await p.search("zzqx");
      assert.match(p.body.querySelector(".all-list").textContent, /No setting matches/);
      await p.search("");
      p.body.querySelectorAll(".pt-seg-b")[1].click();
      await settle();
      assert.deepEqual(p.paths(), ["memory.enabled"]);
    } finally {
      p.restore();
    }
  });

  test("a credential is typed in its row and never drawn: whether one is set, a field for a new one, and Clear", async () => {
    const p = await page((cfg) => (cfg.server.adminToken = "__SECRET__"));
    try {
      await p.search("server.adminToken");
      const row = p.body.querySelector(".settings-row");
      assert.match(row.textContent, /Set · sealed on this computer/);
      const f = row.querySelector("input");
      assert.deepEqual([f.getAttribute("type"), f.getAttribute("value") || ""], ["password", ""]);
      f.value = "tok-123456";
      f.onkeydown({ key: "Enter", preventDefault() {} });
      await settle();
      assert.deepEqual(p.asked.find(([, o]) => o?.method === "PATCH")?.[1].body, { secret: { "server.adminToken": "tok-123456" }, base: 4 });
    } finally {
      p.restore();
    }
  });
});

describe("the settings as text", () => {
  /** @param {any} b  what the server answers a text with */
  async function editor(b) {
    const { document: doc, restore } = stubDocument();
    /** @type {any[]} */
    const sent = [];
    const body = /** @type {any} */ (doc.createElement("div"));
    drawConfigText(body, { onBack: () => {} }, {
      after: (fn) => (fn(), () => {}),
      api: async (path, o) => {
        if (!o) return { text: "{\n}\n", version: 7 };
        sent.push(o.body);
        if (b instanceof Error) throw b;
        return { text: o.body.text, version: 8, ...b };
      },
    });
    await settle();
    const area = body.querySelector(".cft-area");
    const type = async (/** @type {string} */ t) => {
      area.value = t;
      area.dispatch("input", { target: area });
      await settle();
    };
    const save = body.querySelectorAll(".pt-btn").find((/** @type {any} */ x) => x.textContent === "Save");
    return { body, sent, type, save, said: () => body.querySelector(".cft-said").textContent, restore };
  }

  test("what a save would change is said first, with the names Filament does not know; Save sends the text against the version it was read at", async () => {
    const p = await editor({ changes: ["memory.enabled: true → false"], unknown: ["ruls"] });
    try {
      assert.equal(p.save.disabled, true, "nothing to save");
      await p.type('{ "memory": { "enabled": false }, "ruls": {} }');
      assert.match(p.said(), /One change.*memory\.enabled: true → false.*no setting by this name, and leaves it out: ruls/);
      assert.equal(p.save.disabled, false);
      p.save.click();
      await settle();
      assert.deepEqual(p.sent.map((s) => [s.base, s.check]), [[7, true], [7, undefined]]);
      assert.equal(p.save.disabled, true, "saved: what stands is what is kept");
    } finally {
      p.restore();
    }
  });

  test("a text that cannot be saved says why, setting by setting, and Save stays off", async () => {
    const p = await editor(Object.assign(new Error("400"), { body: { error: "validation failed", errors: ["server.port: a number from 1 to 65535"] } }));
    try {
      await p.type('{ "server": { "port": 99999999 } }');
      assert.match(p.said(), /can't be saved as it is.*server\.port: a number from 1 to 65535/);
      assert.equal(p.save.disabled, true);
    } finally {
      p.restore();
    }
  });
});

describe("the server", () => {
  /** @param {(cfg: any) => void} [configure] */
  const app = async (configure) => {
    const t = await startApp({ configure });
    /** @param {string} method @param {string} path @param {any} [body] */
    const ask = async (method, path, body) => {
      const r = await t.api(`/api${path}`, { method, ...(body && { body }) });
      return { status: r.status, body: await r.json() };
    };
    return { t, ask };
  };

  test("the text holds what differs from the defaults and no credential; sent back as it is it changes nothing, its secrets kept", async () => {
    const { t, ask } = await app((cfg) => {
      cfg.server.adminToken = "admin-token-1234";
      cfg.memory.enabled = false;
    });
    try {
      const { text, version } = (await ask("GET", "/config/text")).body;
      assert.doesNotMatch(text, /admin-token-1234|inboundKeys/);
      const doc = JSON.parse(text);
      assert.deepEqual([doc.memory.enabled, doc.server.adminToken], [false, "__SECRET__"]);
      const keys = t.app.config.server.inboundKeys.slice();
      assert.deepEqual((await ask("PUT", "/config/text", { text, base: version, check: true })).body.changes, []);
      doc.memory.enabled = true;
      doc.ruls = { x: 1 };
      doc.server.prt = 1;
      const weighed = await ask("PUT", "/config/text", { text: JSON.stringify(doc), base: version, check: true });
      assert.deepEqual(weighed.body.unknown.sort(), ["ruls", "server.prt"]);
      assert.equal(weighed.body.changes.length, 1);
      assert.equal(t.app.config.memory.enabled, false, "weighed, not saved");
      const saved = await ask("PUT", "/config/text", { text: JSON.stringify(doc), base: version });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      const now = t.app.config;
      assert.deepEqual([now.memory.enabled, now.server.adminToken, now.server.inboundKeys], [true, "admin-token-1234", keys]);
      const stale = await ask("PUT", "/config/text", { text, base: version });
      assert.deepEqual([stale.status, stale.body.stale], [409, true]);
      assert.match((await ask("PUT", "/config/text", { text: "{ nope", base: saved.body.version })).body.error, /not JSON/);
    } finally {
      await t.stop();
    }
  });

  test("a credential is set by its own name: never as a plain value, never said again, taken away by none", async () => {
    const { t, ask } = await app();
    try {
      const set = await ask("PATCH", "/config/fields", { secret: { "agentLoop.web.searchApiKey": " key-abcdefgh " } });
      assert.equal(set.status, 200, JSON.stringify(set.body));
      assert.doesNotMatch(JSON.stringify(set.body), /key-abcdefgh/);
      assert.equal(t.app.config.agentLoop.web.searchApiKey, "key-abcdefgh");
      assert.equal((await ask("PATCH", "/config/fields", { set: { "agentLoop.web.searchApiKey": "x" } })).status, 400);
      for (const bad of [{ "server.port": "1" }, { "server.adminToken": "two words" }, { "server.adminToken": "__SECRET__" }]) assert.equal((await ask("PATCH", "/config/fields", { secret: bad })).status, 400, JSON.stringify(bad));
      await ask("PATCH", "/config/fields", { secret: { "agentLoop.web.searchApiKey": "" } });
      assert.equal(t.app.config.agentLoop.web.searchApiKey, "");
    } finally {
      await t.stop();
    }
  });
});

