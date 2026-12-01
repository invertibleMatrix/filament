// @ts-check
// A provider's header this data folder's secret.key cannot open is never copied to another machine (s3c): the store
// opens it as "" where it reads a credential, by its name as by its value, and names its place (`unreadable()`); the
// copy is refused in words until a value is set there again. Through a real Filament.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { startApp } from "./helpers/app.js";
import { PRESS_HEADER, setPressKey } from "../src/http/guards.js";
import { OWNER_HEADER, ownerKeyOf } from "../src/services/owner.js";

const KEY = randomBytes(32).toString("base64url");

/** @type {Awaited<ReturnType<typeof startApp>>} */
let shim;
/** @type {Record<string, string>} */
let BOTH;

before(async () => {
  shim = await startApp({
    configure: (cfg) => {
      // Its key readable, its Authorization header sealed with another secret.key.
      cfg.upstreams.push({ id: "auth", name: "Auth", type: "openai-compatible", baseUrl: "https://auth.example/v1", apiKey: "auth-key-of-its-own", headers: { Authorization: `enc:v1:${randomBytes(40).toString("base64")}` } });
    },
  });
  BOTH = { [PRESS_HEADER]: KEY, [OWNER_HEADER]: ownerKeyOf(shim.dataDir) };
  setPressKey(KEY);
});
after(async () => {
  setPressKey("");
  await shim?.stop();
});

/** @param {any} body */
const copy = async (body) => {
  const r = await shim.api("/api/key-copies", { method: "POST", body, headers: BOTH });
  const text = await r.text();
  return { status: r.status, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};

// (fails before: yes — the route looked for a header's value still sealed, which a header named as a credential never is: it was sent as "Authorization: ")
test("a header named as a credential that no secret.key here opens is refused, a save that leaves it as shown keeps it so, and one typed again goes", async () => {
  const lost = await copy({ ids: ["auth"] });
  assert.equal(lost.status, 409, lost.text);
  assert.match(lost.json.error, /^Auth has a header here whose value cannot be read/);
  assert.ok(!lost.text.includes("auth-key-of-its-own"));
  const shown = await shim.api("/api/upstreams/auth", { method: "PATCH", body: { headers: { Authorization: "__SECRET__" } } });
  assert.equal(shown.status, 200, await shown.text());
  assert.equal((await copy({ ids: ["auth"] })).status, 409, "a save that sends it back as shown leaves it unreadable");
  const typed = await shim.api("/api/upstreams/auth", { method: "PATCH", body: { headers: { Authorization: "Bearer typed-here" } } });
  assert.equal(typed.status, 200, await typed.text());
  const r = await copy({ ids: ["auth"] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.json.keys[0].apiKey, r.json.keys[0].headers], ["auth-key-of-its-own", { Authorization: "Bearer typed-here" }]);
});
