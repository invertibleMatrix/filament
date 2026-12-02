// @ts-check
// The fake provider the tests talk to read each chunk of a request as text of its own, so a character whose bytes two
// chunks split came out as replacement characters: a large request — a fork's, carrying the planner's prompt and
// tools — now and then differed from the planner's at an em dash, and task-graph-run's byte-for-byte test failed.
// It answered every call to its port: a stopped Filament of another test file, sending to its own old port that the
// system had since handed this one, took a round of this file's script.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { fakeUpstream } from "./helpers/app.js";

// (fails before: yes — the em dash split across two chunks read as three U+FFFD)
test("the fake provider reads a request whose chunks split a character as the one text sent", async () => {
  const up = await fakeUpstream();
  try {
    const bytes = Buffer.from(JSON.stringify({ model: "m", max_tokens: 1, messages: [{ role: "user", content: "a — b" }] }));
    const at = bytes.indexOf(Buffer.from("—")) + 1;
    await new Promise((resolve, reject) => {
      const req = http.request(`${up.url}/v1/messages`, { method: "POST", headers: { "content-type": "application/json", "content-length": bytes.length } }, (res) => {
        res.resume();
        res.on("end", resolve);
      });
      req.on("error", reject);
      req.write(bytes.subarray(0, at));
      setTimeout(() => req.end(bytes.subarray(at)), 50);
    });
    assert.equal(/** @type {any} */ (up.received.at(-1)?.body)?.messages?.[0]?.content, "a — b");
  } finally {
    await up.close();
  }
});

/** A model call to an address. @param {string} url */
const ask = async (url) => {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-api-key": "s" }, body: JSON.stringify({ model: "m", max_tokens: 1, messages: [{ role: "user", content: "another chat's wake" }] }) });
  return { status: r.status, json: await r.json() };
};

// (fails before: yes — its address was its port, so each of these calls reached the script and was answered 200)
test("a call to the fake provider's port outside its address is refused, and neither its script nor its calls see it", async () => {
  let seen = 0;
  const up = await fakeUpstream(() => void seen++);
  try {
    for (const url of [`http://127.0.0.1:${up.port}/v1/messages?beta=true`, `http://127.0.0.1:${up.port}/u-000000000000/v1/messages?beta=true`, `${up.url}0/v1/messages?beta=true`]) {
      const r = await ask(url);
      assert.equal(r.status, 404, url);
      assert.equal(r.json.error.type, "not_found_error", url);
      assert.match(r.json.error.message, /is not under this upstream's address$/, url);
    }
    assert.deepEqual([seen, up.received.length], [0, 0]);
    assert.match(up.url, new RegExp(`^http://127\\.0\\.0\\.1:${up.port}/u-[0-9a-f]{12}$`), "its address: its port and a base of its own");
  } finally {
    await up.close();
  }
});

// (fails before: no — its address was its port, under which a call's path was already the whole path asked)
test("a call under the fake provider's address is seen with its path under that address", async () => {
  let seen = 0;
  const up = await fakeUpstream(() => void seen++);
  try {
    assert.equal((await ask(`${up.url}/v1/messages?beta=true`)).status, 200);
    assert.equal((await fetch(`${up.url}/v1/models`)).status, 200);
    assert.equal((await fetch(up.url)).status, 404, "no handler for its bare address");
    assert.equal(seen, 3);
    assert.deepEqual(up.received.map((c) => [c.n, c.method, c.path, c.kind]), [[1, "POST", "/v1/messages?beta=true", "anthropic"], [2, "GET", "/v1/models", "models"], [3, "GET", "/", "other"]]);
  } finally {
    await up.close();
  }
});
