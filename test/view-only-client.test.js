// A view-only device's page asks no write of the server: the gate is the shared client's (ui/lib/api.js), one place for
// every page Filament serves (the review of p4-view-ui).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("every client the pages make asks no write on a view-only device's page, in the page's words", async () => {
  const { createApi, setViewOnly, viewOnlyNow, VIEW_ONLY_REFUSED } = await import("../src/ui/lib/api.js");
  /** @type {string[]} */
  const asked = [];
  const fetchImpl = async (url, init) => {
    asked.push(`${init?.method || "GET"} ${url}`);
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const one = createApi({ fetchImpl });
  const other = createApi({ base: "/elsewhere", headers: { "x-filament-tab": "t1" }, fetchImpl });
  try {
    setViewOnly(true);
    assert.equal(viewOnlyNow(), true);
    for (const client of [one, other]) {
      for (const [method, path] of [["POST", "/config"], ["PUT", "/config"], ["DELETE", "/keys/k1"], ["PATCH", "/sessions/c1"], ["HEAD", "/state"], ["post", "/dry-run"], ["POST", "/remote/sign-out/x"]]) {
        await assert.rejects(client(path, { method, body: {} }), (e) => {
          assert.equal(e.message, VIEW_ONLY_REFUSED, `${method} ${path}`);
          assert.equal(e.status, 403);
          assert.equal(e.body.viewOnly, true);
          return true;
        });
      }
    }
    assert.deepEqual(asked, [], "nothing asked of the server");
    assert.deepEqual(await one("/state"), { ok: true });
    assert.deepEqual(await other("/sessions?x=1", { method: "get" }), { ok: true });
    assert.deepEqual(await one("/remote/sign-out", { method: "POST" }), { ok: true });
    assert.deepEqual(await one("/remote/sign-out?then=pair", { method: "POST" }), { ok: true });
    assert.deepEqual(asked, ["GET /api/state", "get /elsewhere/sessions?x=1", "POST /api/remote/sign-out", "POST /api/remote/sign-out?then=pair"], "a GET and the device's own sign-out go");
    setViewOnly(false);
    assert.equal(viewOnlyNow(), false);
    assert.deepEqual(await one("/config", { method: "PUT", body: { a: 1 } }), { ok: true }, "a full page's write goes");
    assert.equal(asked.at(-1), "PUT /api/config");
    setViewOnly(/** @type {any} */ ("yes"));
    assert.equal(viewOnlyNow(), false, "only true turns it on");
  } finally {
    setViewOnly(false);
  }
});

test("the harness's client keeps no gate of its own: it sets the shared one", async () => {
  const harness = await import("../src/ui/harness/lib/api.js");
  const shared = await import("../src/ui/lib/api.js");
  assert.equal(harness.VIEW_ONLY_REFUSED, shared.VIEW_ONLY_REFUSED);
  try {
    harness.setViewOnlyApi(true);
    assert.equal(shared.viewOnlyNow(), true, "the harness's page turns on the one gate");
    harness.setViewOnlyApi(false);
    assert.equal(shared.viewOnlyNow(), false);
  } finally {
    shared.setViewOnly(false);
  }
  const src = read("../src/ui/harness/lib/api.js");
  assert.doesNotMatch(src, /viewAsks|let viewOnly/, "one place");
});
