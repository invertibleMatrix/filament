// @ts-check
// What Filament fetches to run, install or trust comes over https alone (core/https-only.js): its first address and
// each one it is sent on to, followed by hand, checked before it is asked. Node's own fetch
// against a server of the test's own: an https address on a `.test` host is sent to it (as a stand-in for TLS), and a
// plain one it names is its own plain address, which a check that fails would reach.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { HOPS_MAX, getHttps, isHttps } from "../src/core/https-only.js";

/** @type {import("node:http").Server} */
let server;
/** The server's own plain address. */
let plain = "";
/** Each request it took: its path and its user-agent. @type {{ path: string, agent: string }[]} */
const came = [];

before(async () => {
  server = createServer((req, res) => {
    const path = String(req.url || "");
    came.push({ path, agent: String(req.headers["user-agent"] || "") });
    // `/<host>/<path>`: a.test's start sends on to b.test's end; plain.test's sends on to the server's plain address;
    // loop.test's n sends on to n+1.
    const loop = /^\/loop\.test\/(\d+)$/.exec(path);
    if (path === "/a.test/start") return void res.writeHead(302, { location: "https://b.test/end" }).end();
    if (path === "/b.test/end") return void res.writeHead(200, { "content-type": "text/plain" }).end("the file");
    if (path === "/down.test/start") return void res.writeHead(301, { location: `${plain}/kept` }).end("moved");
    if (path === "/kept") return void res.writeHead(200).end("reached over plain http");
    if (loop) return void res.writeHead(302, { location: `https://loop.test/${Number(loop[1]) + 1}` }).end();
    res.writeHead(404).end();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", () => done(null)));
  plain = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
});
after(() => new Promise((done) => server.close(() => done(null))));

/** Node's fetch, an https address on a `.test` host sent to the server as `/<host>/<path>`. @type {typeof fetch} */
const get = (url, init) => fetch(String(url).replace(/^https:\/\/([a-z]+\.test)\//, `${plain}/$1/`), init);

// (fails before: yes — no module checked a download's first address, and services/updates.js, registry.js, web-pins.js
// and the memory engine's download followed every redirect unchecked)
test("an https address and each redirect, followed by hand: the answer and the address it came from; every hop asked with the request's headers", async () => {
  came.length = 0;
  const { res, url } = await getHttps(get, "https://a.test/start", { headers: { "user-agent": "filament-test" } });
  assert.deepEqual([res.status, await res.text(), url], [200, "the file", "https://b.test/end"]);
  assert.deepEqual(came, [{ path: "/a.test/start", agent: "filament-test" }, { path: "/b.test/end", agent: "filament-test" }]);
  assert.deepEqual([isHttps("https://x.test/a"), isHttps("http://x.test/a"), isHttps("file:///etc/passwd"), isHttps("not an address"), isHttps(undefined)], [true, false, false, false, false]);
});

// (fails before: yes — as above)
test("refused in words: a first address that isn't https, asked of no one; a redirect to a plain address, never asked; one more redirect than HOPS_MAX; a stop", async () => {
  came.length = 0;
  for (const url of [`${plain}/kept`, "ftp://a.test/x", "not an address"])
    await assert.rejects(getHttps(get, url, {}, { what: "the download" }), { message: "the download isn't at an https address" }, url);
  assert.equal(came.length, 0, "nothing asked");
  await assert.rejects(getHttps(get, "https://down.test/start"), { message: "it was sent on to an address that isn't https" });
  assert.deepEqual(came.map((c) => c.path), ["/down.test/start"], "the plain address is never asked");
  came.length = 0;
  await assert.rejects(getHttps(get, "https://loop.test/0"), { message: `it was sent on more than ${HOPS_MAX} times` });
  assert.equal(came.length, HOPS_MAX + 1);
  const stop = new AbortController();
  stop.abort();
  came.length = 0;
  await assert.rejects(getHttps(get, "https://a.test/start", { signal: stop.signal }), { name: "AbortError" });
  assert.deepEqual(came, []);
});
