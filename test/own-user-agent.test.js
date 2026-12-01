// @ts-check
// The User-Agent every call of Filament's own goes out under carries its version, as package.json says it: a model
// request to a provider, the provider's model list (a Test, discovery), another machine's model list, and Anthropic's
// Models API asked what a coding agent's key may use. Core reads no file: the app says the version once as it starts
// (core/headers.js `wireOwnVersion`), and each of these reads it there. Every address here is the test's own.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { startApp, fakeUpstream } from "./helpers/app.js";
import { filamentDestination } from "../src/adapters/providers/filament.js";
import { keyModels } from "../src/adapters/agents/acp/key-models.js";

const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const AGENT = `filament/${VERSION}`;

/** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
let up;
/** @type {Awaited<ReturnType<typeof startApp>>} */
let s;

before(async () => {
  up = await fakeUpstream();
  s = await startApp({
    configure: (cfg) => {
      cfg.upstreams = [{ id: "p", name: "p", type: "openai-compatible", baseUrl: up.url, apiKey: "x", discoverModels: false }];
      cfg.routes = [{ match: "p/*", upstream: "p", upstreamModel: "{1}" }];
    },
  });
});
after(async () => {
  await s?.stop();
  await up?.close();
});

// (fails before: yes — every request went out as filament/0.1, whatever Filament's version)
test("a model request to a provider, and its dry run, carry Filament's version", async () => {
  up.reset();
  const r = await s.post("/v1/chat/completions", { model: "p/m-1", messages: [{ role: "user", content: "hello" }] });
  assert.equal(r.status, 200, await r.clone().text());
  await r.json();
  assert.equal(up.received[0].headers["user-agent"], AGENT);
  const dry = /** @type {any} */ (await (await s.api("/api/dry-run", { method: "POST", body: { format: "openai", body: { model: "p/m-1", messages: [{ role: "user", content: "hi" }] } } })).json());
  assert.equal(dry.headers["user-agent"], AGENT, "the dry run shows the same");
});

// (fails before: yes — the listing went out as filament/0.1)
test("a provider's model list, as its Test reads it, is asked with Filament's version", async () => {
  up.reset();
  const r = await s.api("/api/upstreams/p/test");
  assert.equal(r.status, 200, await r.clone().text());
  await r.json();
  const listing = up.received.find((c) => c.kind === "models");
  assert.ok(listing, `the model list was asked: ${JSON.stringify(up.received.map((c) => c.path))}`);
  assert.equal(listing.headers["user-agent"], AGENT);
});

// (fails before: yes — another machine's model list was asked as filament/0.1)
test("another machine's model list is asked with Filament's version", async () => {
  /** @type {http.IncomingHttpHeaders[]} */
  const seen = [];
  const machine = http.createServer((req, res) => {
    seen.push(req.headers);
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "m-1" }] }));
    });
  });
  await new Promise((r) => machine.listen(0, "127.0.0.1", () => r(undefined)));
  try {
    const url = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (machine.address()).port}`;
    const machines = { modelsWay: async () => ({ url, fetch: null, headers: { authorization: "Bearer fdt_unit" } }) };
    const d = /** @type {any} */ (filamentDestination({ id: "ua-machine", name: "Unit", type: "filament", machine: "ua-machine-id" }, /** @type {any} */ ({ machines, inFlight: 4 })));
    await d.test();
    assert.equal(seen.length, 1, "its list was asked once");
    assert.equal(seen[0]["user-agent"], AGENT);
  } finally {
    await new Promise((r) => machine.close(() => r(undefined)));
  }
});

// (fails before: yes — Anthropic's Models API was asked as filament/0.1)
test("the Models API asked what a coding agent's key may use hears Filament's version", async () => {
  up.reset();
  await keyModels({ key: "sk-ant-api03-TESTONLY-user-agent", base: up.url });
  assert.ok(up.received.length > 0, "the list was asked");
  assert.equal(up.received[0].headers["user-agent"], AGENT);
});
