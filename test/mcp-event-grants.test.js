// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { startApp } from "./helpers/app.js";
import { ownerHeaders } from "../src/services/owner.js";
import { PRESS_HEADER, setPressKey } from "../src/http/guards.js";

const path = "/api/mcp-events";

/** @param {import("node:test").TestContext} t */
async function setup(t) {
  const shim = await startApp({ memory: true });
  t.after(() => shim.stop());
  const db = shim.app.memory.archive;
  assert.ok(db);
  const chat = db.chainForKey("scope", { cwd: shim.dataDir, meta: { native: true } });
  const owner = ownerHeaders(shim.dataDir, shim.url);
  const selection = { projectId: chat.project_id, chatId: chat.id, events: ["turn.settled"], hours: 1 };
  return { shim, owner, selection };
}

test("only the local owner can manage readers, with a desktop press to create access", async (t) => {
  const { shim, owner, selection } = await setup(t);
  const { mcpEvents } = shim.app;
  assert.equal((await shim.api(path)).status, 403);
  assert.equal((await shim.post(path, selection)).status, 403);
  assert.deepEqual(mcpEvents.list(), []);
  const key = randomBytes(32).toString("base64url");
  setPressKey(key);
  t.after(() => setPressKey(""));
  const denied = await shim.post(path, selection, owner);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).press, true);
  assert.deepEqual(mcpEvents.list(), []);
  const before = Date.now();
  const created = await shim.post(path, selection, { ...owner, [PRESS_HEADER]: key });
  assert.equal(created.status, 201);
  assert.match(created.headers.get("cache-control") || "", /no-store/);
  const { token, grant: draft, activateBy } = await created.json();
  assert.ok(activateBy > before && activateBy <= draft.issuedAt + 300000);
  assert.equal(mcpEvents.authenticate(token), null);
  assert.deepEqual(mcpEvents.list(), []);
  const activate = path + "/" + draft.id + "/activate";
  assert.equal((await shim.post(activate, {}, owner)).status, 403);
  const approved = { ...owner, [PRESS_HEADER]: key };
  const active = await shim.post(activate, {}, approved);
  assert.equal(active.status, 200);
  const { grant } = await active.json();
  assert.equal(grant.id, draft.id);
  assert.ok(!(await (await shim.post(activate, {}, approved)).text()).includes(token));
  assert.ok(token && mcpEvents.authenticate(token)?.id === grant.id);
  assert.ok(grant.issuedAt >= before);
  assert.equal(grant.expiresAt, grant.issuedAt + 3600000);
  assert.equal(grant.chatId, selection.chatId);
  assert.deepEqual(grant.events, selection.events);
  const read = await shim.api(path, { headers: owner });
  assert.equal(read.status, 200);
  assert.match(read.headers.get("cache-control") || "", /no-store/);
  const list = await read.json();
  assert.deepEqual(list.grants, [grant]);
  assert.ok(list.types.some((/** @type {any} */ type) => type.name === "input.resolved"));
  assert.ok(!JSON.stringify(list).includes(token));
  const url = path + "/" + grant.id;
  assert.equal((await shim.api(url, { method: "DELETE" })).status, 403);
  assert.ok(mcpEvents.authenticate(token));
  assert.equal((await shim.api(url, { method: "DELETE", headers: owner })).status, 200);
  assert.equal(mcpEvents.authenticate(token), null);
  assert.equal((await shim.api(url, { method: "DELETE", headers: owner })).status, 404);
});

test("only the owner can opt a new event grant into one callback and the API never echoes its path", async (t) => {
  const { shim, owner, selection } = await setup(t);
  const callbackUrl = "https://hooks.example.org/events/receiver-A?channel=review";
  const request = { ...selection, callbackUrl };
  assert.equal((await shim.post(path, request)).status, 403);
  for (const bad of [null, "http://hooks.example.org", "https://user@hooks.example.org", callbackUrl + "#fragment"]) {
    assert.equal((await shim.post(path, { ...request, callbackUrl: bad }, owner)).status, 400);
  }
  const created = await shim.post(path, request, owner);
  assert.equal(created.status, 201);
  const made = await created.json();
  assert.deepEqual(made.grant.webhook, { origin: "https://hooks.example.org" });
  assert.doesNotMatch(JSON.stringify(made), /receiver-A|channel=review/);
  assert.deepEqual(shim.app.mcpEvents.list(), []);
  const active = await shim.post(path + "/" + made.grant.id + "/activate", {}, owner);
  assert.equal(active.status, 200);
  const activation = await active.json();
  assert.deepEqual(activation.grant.webhook, made.grant.webhook);
  assert.doesNotMatch(JSON.stringify(activation), /receiver-A|channel=review/);
  const list = await (await shim.api(path, { headers: owner })).json();
  assert.deepEqual(list.grants[0].webhook, made.grant.webhook);
  assert.doesNotMatch(JSON.stringify(list), /receiver-A|channel=review/);
});

test("a grant needs an explicit project, audience, event set and lifetime", async (t) => {
  const { shim, owner, selection } = await setup(t);
  for (const patch of [
    { projectId: undefined }, { chatId: undefined }, { chatId: "" }, { chatId: [] },
    { events: [] }, { events: ["input.needed", "*"] }, { events: ["input.needed", "input.needed"] },
    { hours: 0 }, { hours: 2000 }, { hours: "1" }, { hours: undefined }, { scope: "all" },
  ]) {
    assert.equal((await shim.post(path, { ...selection, ...patch }, owner)).status, 400, JSON.stringify(patch));
  }
  for (const patch of [{ chatId: "notfound" }, { projectId: "missing" }, { chatId: null, projectId: "missing" }]) {
    assert.equal((await shim.post(path, { ...selection, ...patch }, owner)).status, 403);
  }
  assert.deepEqual(shim.app.mcpEvents.list(), []);
  const before = Date.now();
  const created = await shim.post(path, { ...selection, chatId: null, hours: 168 }, owner);
  assert.equal(created.status, 201);
  const { grant } = await created.json();
  assert.equal(grant.chatId, null);
  assert.ok(grant.expiresAt >= before + 168 * 3600000 && grant.expiresAt <= grant.issuedAt + 168 * 3600000);
});

test("closing before copying leaves no reader or history to recover", async (t) => {
  const { shim, owner, selection } = await setup(t);
  const created = await shim.post(path, selection, owner);
  const { grant, token } = await created.json();
  assert.deepEqual(shim.app.mcpEvents.list(), []);
  assert.ok(!shim.app.mcpEvents.authenticate(token));
  const url = path + "/" + grant.id;
  assert.equal((await shim.api(url, { method: "DELETE", headers: owner })).status, 200);
  assert.equal((await shim.post(url + "/activate", {}, owner)).status, 404);
  assert.deepEqual(shim.app.mcpEvents.list(), []);
});
