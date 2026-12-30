// @ts-check
// A link to another machine's localhost opened on this computer (desktop/lib/near-ports.js): the agent on a machine says
// "it runs at http://localhost:5173", and pressed in that machine's page in this app the address leads to that machine's
// server, by a port held here, over a link that carries streams alone (src/http/admin/browser.js `STREAMS_PATH`). Here
// over the real socket, the app's own dial and real loopback servers; the machine is this one, so its server's own port
// is always taken here, and the port held is another.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { createBrowserHost, deviceHost } from "../src/app/browser/host.js";
import { browserUpgrade } from "../src/http/admin/browser.js";
import { STREAMS_PATH, tunnelsFor } from "../src/http/admin/tunnel.js";
import { createDevices } from "../src/services/devices.js";
import { OPEN, OPENED, frameOf } from "../src/services/streams.js";
import { dialSocket } from "../desktop/lib/pinned-socket.js";
import { createNearPorts, leadsThere, localhostIn } from "../desktop/lib/near-ports.js";
import { until } from "./helpers/wait.js";

const ID = "1a8abe5b-793a-444b-81d9-f37af35b242e";
const KEY = "the-inbound-key-of-this-test";
/** What the tailnet's door hands on: a proxy on this machine, over loopback, says whose request it was. */
const FAR = { "x-forwarded-for": "100.101.102.103" };

/** A server on 127.0.0.1, and its port. @param {http.Server | net.Server} server @param {number} [port] */
const listening = async (server, port = 0) => {
  await new Promise((yes, no) => void (server.once("error", no), server.listen(port, "127.0.0.1", () => yes(undefined))));
  return /** @type {net.AddressInfo} */ (server.address()).port;
};
/** @param {string} url @returns {Promise<{ status: number, body: string }>} */
const get = (url) =>
  new Promise((yes, no) => {
    http.get(url, { agent: false }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (body += d));
      res.on("end", () => yes({ status: Number(res.statusCode), body }));
    }).on("error", no);
  });

/**
 * The machine with its Filament's sockets, a dev server on its localhost, and this app's ports to it. `older`: its
 * Filament from before the link for streams alone.
 * @param {import("node:test").TestContext} t @param {{ scope?: "full" | "view", older?: boolean, linkIdleMs?: number, portIdleMs?: number }} [o]
 */
async function setup(t, { scope = "full", older = false, ...ms } = {}) {
  const devices = createDevices();
  const host = createBrowserHost();
  const config = { get: () => ({ server: { host: "127.0.0.1", inboundKeys: [KEY], allowedHosts: [], maxBodyBytes: 1 << 20, loopbackTrust: "legacy" } }) };
  /** @type {number[]} */
  const own = [];
  const upgrade = browserUpgrade({ config, browserHost: host, devices, tunnels: tunnelsFor({ places: () => ({ ports: own }), name: () => "Workstation" }) });
  /** @type {Set<import("node:stream").Duplex>} */
  const links = new Set();
  let dials = 0;
  const filament = http.createServer((_q, s) => void s.end("Filament"));
  filament.on("upgrade", (req, socket, head) => {
    if (req.url === STREAMS_PATH) {
      dials++;
      links.add(socket);
      socket.on("close", () => links.delete(socket));
    }
    if ((older && req.url === STREAMS_PATH) || !upgrade(req, socket, head)) {
      socket.write("HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\nno such websocket");
      socket.destroy();
    }
  });
  const at = await listening(filament);
  own.push(at);
  const dev = http.createServer((req, res) => void res.end(`hello ${req.url}`));
  const port = await listening(dev);
  const got = devices.claim(devices.startPairing({ scope }).code, { name: "Laptop", from: FAR["x-forwarded-for"] });
  assert.ok(got.ok);
  /** @type {any[]} */
  let kept = [{ id: ID, name: "Workstation", partition: "p", routes: [] }];
  /** @type {string[]} */
  const lines = [];
  const near = createNearPorts({
    machines: () => kept,
    reach: /** @type {any} */ (async () => ({ route: { kind: "url", url: `http://127.0.0.1:${at}` }, origin: `http://127.0.0.1:${at}` })),
    cookieOf: async () => `__Host-filament_device=${got.token}`,
    never: () => [at],
    dial: (o) => dialSocket({ ...o, headers: { ...o.headers, ...FAR } }),
    log: (l) => lines.push(l),
    ...ms,
  });
  t.after(async () => {
    near.destroy();
    host.stop();
    dev.closeAllConnections();
    filament.closeAllConnections();
    for (const s of links) s.destroy();
    await Promise.all([dev, filament].map((s) => new Promise((r) => s.close(() => r(undefined)))));
  });
  return { near, host, dev, port, at, lines, links, dials: () => dials, devices, device: got.device, token: got.token, keep: (/** @type {any[]} */ list) => void (kept = list) };
}

/** The ports to a machine whose every port answers, the ports asked there in order. @param {import("node:test").TestContext} t @param {number[]} never */
function answering(t, never) {
  /** @type {number[]} */
  const asked = [];
  const near = createNearPorts({
    machines: () => /** @type {any} */ ([{ id: ID, name: "Workstation", partition: "p", routes: [] }]),
    reach: /** @type {any} */ (async () => ({ route: { kind: "url", url: "https://w.example" }, origin: "https://w.example" })),
    cookieOf: async () => "c=1",
    never: () => never,
    dial: ({ onOpen, onBinary }) => {
      queueMicrotask(() => onOpen?.());
      const sendBinary = (/** @type {Buffer} */ b) => {
        if (b[0] !== OPEN) return;
        asked.push(b.readUInt16BE(5));
        queueMicrotask(() => onBinary?.(frameOf(OPENED, b.readUInt32BE(1))));
      };
      return { send: () => {}, sendBinary, queued: () => 0, close: () => {} };
    },
  });
  t.after(() => near.destroy());
  return { near, asked };
}

describe("a link to another machine's localhost, opened here", () => {
  // (fails before: yes — the review of 12-30: an artifact's Open in browser asked the machine for a port of this computer's)
  test("a machine reached by an SSH tunnel or a line: its page's own port here, and its artifacts', lead there already", () => {
    const tunnel = "http://127.0.0.1:53121";
    assert.equal(leadsThere("http://filament-ab12.art.localhost:53121/a", tunnel), true);
    assert.equal(leadsThere("http://127.0.0.1:53121/ui/harness.html", tunnel), true);
    assert.equal(leadsThere("http://localhost:5173/", tunnel), false, "a server of its own");
    assert.equal(leadsThere("http://localhost:53122/", tunnel), false);
    assert.equal(leadsThere("https://127.0.0.1:41001/a", "https://127.0.0.1:41000"), true, "a line's artifacts, at the next");
    assert.equal(leadsThere("http://localhost:3456/", "https://192.168.0.9:3456"), false, "reached over the network: its localhost is not this one");
    assert.equal(leadsThere("http://localhost:5173/", null), false);
  });

  test("it leads to that machine's server by a port held here, its path and query kept; pressed again, by the same port", async (t) => {
    const m = await setup(t);
    const a = await m.near.open(ID, `http://localhost:${m.port}/app/?q=1#top`);
    assert.ok("url" in a, JSON.stringify(a));
    const u = new URL(a.url);
    assert.equal(u.hostname, "localhost");
    assert.equal(`${u.pathname}${u.search}${u.hash}`, "/app/?q=1#top");
    assert.notEqual(Number(u.port), m.port, "the number is taken here: another");
    assert.deepEqual(await get(a.url), { status: 200, body: "hello /app/?q=1" });
    const b = await m.near.open(ID, `http://127.0.0.1:${m.port}/two`);
    assert.ok("url" in b);
    assert.equal(new URL(b.url).port, u.port, "one address there is one port here, by either name");
    assert.equal(m.dials(), 1, "over one link");
    assert.equal(m.host.choose(deviceHost(m.device.id)), null, "which is no chat's browser");
    assert.match(m.lines.join("\n"), new RegExp(`Workstation's localhost:${m.port} is this computer's localhost:${u.port}`));
  });

  test("the same number here where it is free; another where this computer's Filament has it, or a program here", async (t) => {
    /** Numbers free here a moment ago. @type {number[]} */
    const free = [];
    for (let i = 0; i < 2; i++) {
      const s = net.createServer();
      free.push(await listening(s));
      await new Promise((r) => s.close(() => r(undefined)));
    }
    const { near, asked } = answering(t, [free[1]]);
    assert.deepEqual(await near.open(ID, `http://localhost:${free[0]}/`), { url: `http://localhost:${free[0]}/` });
    // A dev server of this computer's own, listening at ::1 alone as Vite does: a browser asks localhost there too.
    const mine = net.createServer((s) => s.destroy());
    await new Promise((r) => mine.listen(0, "::1", () => r(undefined)));
    t.after(() => new Promise((r) => mine.close(() => r(undefined))));
    const has = /** @type {net.AddressInfo} */ (mine.address()).port;
    for (const port of [free[1], has]) {
      const got = await near.open(ID, `http://localhost:${port}/`);
      assert.ok("url" in got);
      assert.notEqual(new URL(got.url).port, String(port));
    }
    assert.deepEqual(asked, [free[0], free[1], has], "each asked on that machine by its own number");
  });

  test("a server that does not run there, and Filament's own port there, are said in words, no port held", async (t) => {
    const m = await setup(t);
    m.dev.closeAllConnections();
    await new Promise((r) => m.dev.close(() => r(undefined)));
    const gone = await m.near.open(ID, `http://localhost:${m.port}/`);
    assert.match(/** @type {any} */ (gone).words, /Nothing on Workstation answers at localhost:\d+ .*is its server running there\?/);
    const own = await m.near.open(ID, `http://localhost:${m.at}/`);
    assert.match(/** @type {any} */ (own).words, /where Workstation's Filament is reached/);
    m.dev.listen(0);
  });

  test("a server that stops after its page opened: the next load says so, in the browser", async (t) => {
    const m = await setup(t);
    const a = await m.near.open(ID, `http://localhost:${m.port}/`);
    assert.ok("url" in a);
    m.dev.closeAllConnections();
    await new Promise((r) => m.dev.close(() => r(undefined)));
    const said = await get(a.url);
    assert.equal(said.status, 502);
    assert.match(said.body, /Nothing on Workstation answers/);
    await listening(m.dev, m.port);
    assert.equal((await get(a.url)).status, 200, "running again, it loads");
  });

  test("the link goes once nothing is open on it, and is made again by the next load; a port long unused is given back", async (t) => {
    const m = await setup(t, { linkIdleMs: 50, portIdleMs: 400 });
    const a = await m.near.open(ID, `http://localhost:${m.port}/`);
    assert.ok("url" in a);
    await until(() => m.links.size === 0, "the link stood on with nothing open");
    assert.equal((await get(a.url)).status, 200);
    assert.equal(m.dials(), 2);
    // Each look is a use of the port: let go at once, and the next one after its time unused.
    const refused = () =>
      new Promise((r) => {
        const s = net.connect(Number(new URL(a.url).port), "127.0.0.1").on("error", () => r(true));
        s.once("connect", () => (s.destroy(), setTimeout(r, 1000, false)));
      });
    await until(refused, "the port stood on unused");
  });

  test("a view-only device, an older Filament, a machine gone from the window: each in words; its ports go with a machine", async (t) => {
    const view = await setup(t, { scope: "view" });
    assert.match(/** @type {any} */ (await view.near.open(ID, `http://localhost:${view.port}/`)).words, /Laptop is a view-only device: it reaches no server on this machine's localhost/);
    const old = await setup(t, { older: true });
    assert.match(/** @type {any} */ (await old.near.open(ID, `http://localhost:${old.port}/`)).words, /The Filament on Workstation is older than this app: update it/);
    const m = await setup(t);
    const a = await m.near.open(ID, `http://localhost:${m.port}/`);
    assert.ok("url" in a);
    m.keep([]);
    m.near.sync();
    await until(() => m.links.size === 0, "its link stood on");
    await assert.rejects(get(a.url));
    assert.match(/** @type {any} */ (await m.near.open(ID, `http://localhost:${m.port}/`)).words, /holds no connection to that machine/);
  });

  test("the link's own door: a page, a program there, an agents' device, a device it does not know — each refused", async (t) => {
    const m = await setup(t);
    const agents = m.devices.mintAgents(m.device.id, { from: "Laptop" });
    assert.ok(agents.ok);
    /** @param {Record<string, string>} headers @returns {Promise<number>} */
    const door = (headers) =>
      new Promise((yes, no) => {
        const r = http.request({ host: "127.0.0.1", port: m.at, path: STREAMS_PATH, headers: { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", ...headers } });
        r.on("response", (res) => (res.resume(), yes(Number(res.statusCode))));
        r.on("upgrade", (_res, s) => (s.destroy(), yes(101)));
        r.on("error", no);
        r.end();
      });
    const cookie = `__Host-filament_device=${m.token}`;
    assert.equal(await door({ ...FAR, cookie }), 101);
    assert.equal(await door({ ...FAR, cookie, origin: "http://localhost:5173" }), 403);
    assert.equal(await door({ authorization: `Bearer ${KEY}` }), 403);
    assert.equal(await door({ ...FAR, authorization: `Bearer ${agents.token}` }), 403);
    assert.equal(await door({ ...FAR, cookie: "__Host-filament_device=nobody" }), 401);
  });

  test("a device revoked there loses its link at once", async (t) => {
    const m = await setup(t);
    const a = await m.near.open(ID, `http://localhost:${m.port}/`);
    assert.ok("url" in a);
    m.devices.revoke(m.device.id);
    await until(() => m.links.size === 0, "the link of a revoked device stood on");
    assert.equal((await get(a.url)).status, 502);
  });

  test("what is another machine's localhost, and what is not", () => {
    const at = (/** @type {string} */ url) => {
      const x = localhostIn(url);
      return x && [x.host, x.port, x.at.kind];
    };
    assert.deepEqual(at("http://localhost:5173/a"), ["localhost", 5173, 0]);
    assert.deepEqual(at("https://app.localhost/"), ["app.localhost", 443, 0]);
    assert.deepEqual(at("http://127.0.0.1:80/"), ["127.0.0.1", 80, 0]);
    assert.deepEqual(at("http://127.0.0.2:3000/"), ["127.0.0.1", 3000, 4]);
    assert.deepEqual(at("http://0.0.0.0:8000/"), ["localhost", 8000, 0]);
    assert.deepEqual(at("http://[::1]:8000/"), ["[::1]", 8000, 6]);
    for (const url of ["https://example.com/", "http://192.168.1.4:3000/", "vscode://file/x", "http://localhost.example.com/", "nothing"]) assert.equal(at(url), null, url);
  });
});
