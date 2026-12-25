// @ts-check
// The home's router asked for a port and asked for it back (services/link/router.js), against a stand-in that answers
// as real ones do, and the port kept open while the person has it on (services/link/open-port.js).
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import http from "node:http";
import { createOpenPort } from "../src/services/link/open-port.js";
import { RouterError, findRouter, kindOfAddress, outsideAddress } from "../src/services/link/router.js";
import { until } from "./helpers/wait.js";

const IGD = "urn:schemas-upnp-org:service:WANIPConnection:1";
const ends = /** @type {(() => void)[]} */ ([]);
after(() => ends.forEach((end) => end()));

/** A UDP server on this machine that answers by `hear`. @param {(msg: Buffer, say: (b: Buffer) => void) => void} hear @param {number} [at] */
const udp = async (hear, at = 0) => {
  const s = createSocket("udp4");
  s.on("message", (m, from) => hear(m, (b) => s.send(b, from.port, from.address)));
  await new Promise((r) => s.bind(at, "127.0.0.1", () => r(undefined)));
  ends.push(() => s.close());
  return s.address().port;
};

/**
 * A router that speaks UPnP. `ports`: who each outside port is handed on to; `lasting`: it lends for good alone;
 * `location`: where it says it is.
 * @param {{ address?: string, lasting?: boolean, location?: (port: number) => string, control?: string, deny?: boolean }} [o]
 */
async function upnp({ address = "81.2.69.142", lasting = false, location, control = "/ctl", deny = false } = {}) {
  /** @type {Map<number, { client: string, port: number, seconds: number }>} */
  const ports = new Map();
  /** @type {string[]} */
  const calls = [];
  const server = http.createServer(async (req, res) => {
    if (req.method === "GET") return void res.end(`<root><device><serviceList><service><serviceType>urn:x:other</serviceType><controlURL>/no</controlURL></service><service><serviceType>${IGD}</serviceType><controlURL>${control}</controlURL></service></serviceList></device></root>`);
    let body = "";
    for await (const b of req) body += b;
    const action = String(req.headers.soapaction).split("#")[1].replace('"', "");
    const arg = (/** @type {string} */ n) => new RegExp(`<${n}>([^<]*)<`).exec(body)?.[1] ?? "";
    const no = (/** @type {number} */ code, /** @type {string} */ words) => {
      res.statusCode = 500;
      res.end(`<s:Envelope><s:Body><s:Fault><detail><UPnPError><errorCode>${code}</errorCode><errorDescription>${words}</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>`);
    };
    const yes = (/** @type {string} */ inner = "") => res.end(`<s:Envelope><s:Body><u:${action}Response xmlns:u="${IGD}">${inner}</u:${action}Response></s:Body></s:Envelope>`);
    calls.push(action);
    const outside = Number(arg("NewExternalPort"));
    if (action === "GetExternalIPAddress") return yes(`<NewExternalIPAddress>${address}</NewExternalIPAddress>`);
    if (action === "GetSpecificPortMappingEntry") {
      const at = ports.get(outside);
      return at ? yes(`<NewInternalPort>${at.port}</NewInternalPort><NewInternalClient>${at.client}</NewInternalClient>`) : no(714, "NoSuchEntryInArray");
    }
    if (action === "DeletePortMapping") return ports.delete(outside) ? yes() : no(714, "NoSuchEntryInArray");
    const seconds = Number(arg("NewLeaseDuration"));
    if (deny) return no(606, "Action not authorized");
    if (lasting && seconds) return no(725, "OnlyPermanentLeasesSupported");
    ports.set(outside, { client: arg("NewInternalClient"), port: Number(arg("NewInternalPort")), seconds });
    yes();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  ends.push(() => server.close());
  const at = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  const ssdp = await udp((m, say) => {
    if (m.toString().includes("InternetGatewayDevice:1")) say(Buffer.from(`HTTP/1.1 200 OK\r\nST: x\r\nLOCATION: ${location?.(at) ?? `http://127.0.0.1:${at}/root.xml`}\r\n\r\n`));
  });
  return { ports, calls, find: () => findRouter({ here: ["127.0.0.1"], ssdp: { address: "127.0.0.1", port: ssdp }, searchMs: 150, pmpPort: 9, hearMs: 5 }) };
}

/** A failure's reason. @param {Promise<unknown>} p */
const why = (p) => p.then(() => "none", (e) => (e instanceof RouterError ? e.why : String(e)));

describe("a router over UPnP", () => {
  test("a port is opened for this machine, for a time, and taken back; another machine's is left alone", async () => {
    const r = await upnp();
    const router = await r.find();
    assert.ok(router);
    assert.deepEqual(await router.open({ outside: 28443, inside: 20348, seconds: 3600 }), { outside: 28443, seconds: 3600 });
    assert.deepEqual(r.ports.get(28443), { client: "127.0.0.1", port: 20348, seconds: 3600 });
    assert.equal(await router.address(), "81.2.69.142");
    // Asked again before its hour ends, it is the same one.
    await router.open({ outside: 28443, inside: 20348, seconds: 3600 });
    r.ports.set(443, { client: "192.168.0.7", port: 443, seconds: 0 });
    assert.equal(await why(router.open({ outside: 443, inside: 20348, seconds: 3600 })), "taken");
    await router.shut({ outside: 443, inside: 20348 });
    await router.shut({ outside: 28443, inside: 20348 });
    assert.deepEqual([...r.ports.keys()], [443]);
  });

  test("no port is ever asked for as 0, which some routers take as every port", async () => {
    const r = await upnp();
    const router = await r.find();
    for (const outside of [0, -1, 65536, NaN]) assert.equal(await why(/** @type {any} */ (router).open({ outside, inside: 20348, seconds: 60 })), "refused");
    assert.deepEqual([r.ports.size, r.calls.includes("AddPortMapping")], [0, false]);
  });

  test("one that lends for good alone does so, and one that says no is said in its words", async () => {
    const good = await (await upnp({ lasting: true })).find();
    assert.deepEqual(await good?.open({ outside: 28443, inside: 20348, seconds: 3600 }), { outside: 28443, seconds: 0 });
    const no = await (await upnp({ deny: true })).find();
    await assert.rejects(/** @type {any} */ (no).open({ outside: 28443, inside: 20348, seconds: 3600 }), /your router said no: Action not authorized \(606\)/);
  });

  test("a device that changes the protocol where it is asked what it is, is none", async () => {
    const server = http.createServer(() => {});
    server.on("connection", (s) => void s.on("error", () => {}).once("data", () => s.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n")));
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    ends.push(() => server.close());
    const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
    const ssdp = await udp((_m, say) => say(Buffer.from(`HTTP/1.1 200 OK\r\nLOCATION: http://127.0.0.1:${port}/root.xml\r\n\r\n`)));
    assert.equal(await findRouter({ here: ["127.0.0.1"], ssdp: { address: "127.0.0.1", port: ssdp }, searchMs: 150, pmpPort: 9, hearMs: 5 }), null);
  });

  test("a neighbour that names a hundred places and fills them all with half-said services holds nothing up", async () => {
    let read = 0;
    const server = http.createServer((_req, res) => (read++, res.end("<service><serviceType ".repeat(2900))));
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    ends.push(() => server.close());
    const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
    const ssdp = await udp((_m, say) => {
      for (let i = 0; i < 20; i++) say(Buffer.from(`HTTP/1.1 200 OK\r\nLOCATION: http://127.0.0.1:${port}/${i}.xml\r\n\r\n`));
    });
    /** The longest this process answered nothing. */
    let [stuck, last] = [0, performance.now()];
    const beat = setInterval(() => ((stuck = Math.max(stuck, performance.now() - last)), (last = performance.now())), 1);
    assert.equal(await findRouter({ here: ["127.0.0.1"], ssdp: { address: "127.0.0.1", port: ssdp }, searchMs: 150, pmpPort: 9, hearMs: 5 }), null);
    clearInterval(beat);
    assert.equal(read, 3, "one device's places, a few");
    assert.ok(stuck < 250, `stuck for ${Math.round(stuck)} ms`);
  });

  test("a device that names another address than its own is not followed, there or where its calls go", async () => {
    const all = [{ location: () => "http://169.254.169.254/latest" }, { location: (/** @type {number} */ p) => `https://127.0.0.1:${p}/root.xml` }, { control: "http://10.0.0.9/ctl" }];
    assert.deepEqual(await Promise.all(all.map(async (o) => (await upnp(o)).find())), [null, null, null]);
  });
});

test("a router over NAT-PMP: the port asked for or none, and why it says no", async () => {
  let give = 28443;
  let code = 0;
  /** @type {number[][]} */
  const asked = [];
  // Its address by habit is the network's first, which is this machine's own in a test.
  const port = await udp((m, say) => {
    const b = Buffer.alloc(m[1] ? 16 : 12);
    b[1] = 128 + m[1];
    b.writeUInt16BE(m[1] ? code : 0, 2);
    if (!m[1]) Buffer.from([81, 2, 69, 142]).copy(b, 8);
    else {
      asked.push([m.readUInt16BE(4), m.readUInt16BE(6), m.readUInt32BE(8)]);
      b.writeUInt16BE(give, 10);
      b.writeUInt32BE(3600, 12);
    }
    say(b);
  });
  const router = await findRouter({ here: ["127.0.0.1"], ssdp: { address: "127.0.0.1", port: 9 }, searchMs: 20, pmpPort: port, hearMs: 100 });
  assert.equal(router?.kind, "pmp");
  assert.equal(await router?.address(), "81.2.69.142");
  assert.deepEqual(await router?.open({ outside: 28443, inside: 20348, seconds: 3600 }), { outside: 28443, seconds: 3600 });
  give = 30000;
  assert.equal(await why(/** @type {any} */ (router).open({ outside: 28443, inside: 20348, seconds: 3600 })), "taken");
  assert.deepEqual(asked.at(-1), [20348, 0, 0], "the other port it gave is given back");
  code = 2;
  await assert.rejects(/** @type {any} */ (router).open({ outside: 28443, inside: 20348, seconds: 3600 }), /it is set to open no port/);
});

test("the home's address as one outside sees it; an answer to another's question is none", async () => {
  /** @param {(id: Buffer) => Buffer} idOf @param {string} ip */
  const server = (idOf, ip) =>
    udp((m, say) => {
      const b = Buffer.alloc(32);
      b.writeUInt16BE(0x0101, 0);
      b.writeUInt16BE(12, 2);
      b.writeUInt32BE(0x2112a442, 4);
      idOf(m.subarray(8, 20)).copy(b, 8);
      b.writeUInt16BE(0x0020, 20);
      b.writeUInt16BE(8, 22);
      b[25] = 1;
      b.writeUInt32BE((ip.split(".").reduce((a, n) => a * 256 + Number(n), 0) ^ 0x2112a442) >>> 0, 28);
      say(b);
    });
  const at = async (/** @type {Promise<number>} */ port) => outsideAddress({ server: { host: "127.0.0.1", port: await port }, hearMs: 60 });
  assert.deepEqual(await Promise.all([at(server((id) => id, "81.2.69.142")), at(server(() => Buffer.alloc(12), "81.2.69.142")), at(server((id) => id, "192.168.1.5"))]), ["81.2.69.142", "", ""]);
});

test("what an address is to a machine elsewhere", () => {
  assert.deepEqual(["81.2.69.142", "192.168.1.1", "10.0.0.1", "172.16.0.1", "172.32.0.1", "100.64.0.1", "100.128.0.1", "169.254.1.1", "0.0.0.0", "224.0.0.1", "", "81.2.69", "81.2.69.999"].map(kindOfAddress), ["outside", "home", "home", "home", "outside", "shared", "outside", "home", "", "", "", "", ""]);
});

describe("a port kept open", () => {
  /** @param {Partial<import("../src/services/link/router.js").Router>} [r] */
  const stand = (r = {}) => {
    /** @type {string[]} */
    const said = [];
    /** @type {import("../src/services/link/router.js").Router} */
    const router = {
      kind: "upnp",
      at: "192.168.0.1",
      here: "192.168.0.9",
      open: async (o) => (said.push(`open ${o.outside}`), { outside: o.outside, seconds: o.seconds }),
      shut: async (o) => void said.push(`shut ${o.outside}`),
      address: async () => "81.2.69.142",
      ...r,
    };
    return { said, router };
  };
  const base = { inside: () => 20348, seen: async () => "81.2.69.142", here: () => ["192.168.0.9"] };

  test("one of its own choosing, the same at the next start; asked for again in time, and taken back once off", async () => {
    const { said, router } = stand();
    /** @type {any} */
    const kept = {};
    let writes = 0;
    const p = createOpenPort({ ...base, kept, keep: () => void writes++, find: async () => router, renewMs: 20 });
    await p.start();
    const { outside } = p.state();
    assert.ok(outside >= 20_000 && outside < 32_000);
    assert.deepEqual([p.state(), kept, writes], [{ outside, address: "81.2.69.142", open: true, behind: "", words: "" }, { outside }, 1]);
    await until(() => said.length >= 3, "the port asked for again");
    await p.stop();
    assert.deepEqual([new Set(said.slice(0, -1)), said.at(-1), p.state().open, p.state().address], [new Set([`open ${outside}`]), `shut ${outside}`, false, ""]);
    const next = createOpenPort({ ...base, kept, keep: () => {}, find: async () => router });
    await next.start();
    assert.equal(next.state().outside, outside);
    await next.stop();
  });

  test("another where that one is taken, but never another than the person set", async () => {
    let no = 2;
    const { router } = stand({
      open: async (o) => {
        if (no-- > 0) throw new RouterError("taken there", "taken");
        return { outside: o.outside, seconds: o.seconds };
      },
    });
    const p = createOpenPort({ ...base, kept: { outside: 25000 }, keep: () => {}, find: async () => router });
    await p.start();
    assert.ok(p.state().open && p.state().outside !== 25000);
    await p.stop();
    no = 9;
    const set = createOpenPort({ ...base, chosen: () => 8443, kept: {}, keep: () => {}, find: async () => router });
    await set.start();
    assert.deepEqual([set.state().outside, set.state().open, set.state().words, no], [8443, false, "taken there", 8]);
    await set.stop();
  });

  test("switched off while the router is still looked for, it opens none; a door that listens elsewhere takes the port with it", async () => {
    const { said, router } = stand();
    /** @type {any} */
    let found = null;
    const slow = createOpenPort({ ...base, kept: {}, keep: () => {}, find: () => new Promise((r) => (found = r)) });
    const starts = slow.start();
    await until(() => found, "asked for");
    const stops = slow.stop();
    found(router);
    await Promise.all([starts, stops]);
    assert.deepEqual([said, slow.state().open], [[], false]);
    let inside = 20348;
    const p = createOpenPort({ ...base, inside: () => inside, kept: { outside: 25000 }, keep: () => {}, find: async () => router });
    await p.start();
    inside = 20400;
    await p.start();
    await p.stop();
    assert.deepEqual(said, ["open 25000", "shut 25000", "open 25000", "shut 25000"]);
  });

  test("a router that lends for a short while is asked again before it ends", async () => {
    const { said, router } = stand({ open: async (/** @type {any} */ o) => (said.push("open"), { outside: o.outside, seconds: 60 }) });
    /** @type {number[]} */
    const waits = [];
    const real = globalThis.setTimeout;
    globalThis.setTimeout = /** @type {any} */ ((/** @type {any} */ f, /** @type {number} */ ms, /** @type {any[]} */ ...a) => (waits.push(ms), real(f, ms, ...a)));
    const p = createOpenPort({ ...base, kept: {}, keep: () => {}, find: async () => router });
    try {
      await p.start();
    } finally {
      globalThis.setTimeout = real;
      await p.stop();
    }
    assert.deepEqual(waits, [30_000]);
  });

  test("what stands in front of the router is said; with no router that helps, the address is told all the same", async () => {
    /** @param {string} says @param {any} [o] */
    const state = async (says, o = {}) => {
      const p = createOpenPort({ ...base, kept: { outside: 25000 }, keep: () => {}, find: async () => stand({ address: async () => says }).router, ...o });
      await p.start();
      const s = p.state();
      await p.stop();
      return s;
    };
    assert.deepEqual([(await state("")).behind, (await state("192.168.1.2")).behind, (await state("100.70.1.2")).behind, (await state("81.2.69.142")).behind], ["router", "router", "shared", ""]);
    const none = await state("", { find: async () => null });
    assert.deepEqual([none.address, none.outside, none.open], ["81.2.69.142", 25000, false]);
    assert.match(none.words, /turn on UPnP in your router's settings, or forward a port to this machine's port 20348/);
    assert.deepEqual(await state("", { find: async () => null, here: () => ["10.8.0.2", "81.2.69.142"] }), { outside: 20348, address: "81.2.69.142", open: true, behind: "", words: "" }, "a machine on the internet itself");
    assert.match((await state("", { seen: async () => "" })).words, /is this machine online/);
    assert.match((await state("", { here: () => [] })).words, /on no network/);
  });

  test("on another network its router is asked anew; a port lent for good is taken back at a start with the switch off", async () => {
    const { said, router } = stand({ open: async (o) => (said.push(`open ${o.outside}`), { outside: o.outside, seconds: 0 }) });
    let at = "192.168.0.9";
    let found = 0;
    /** @type {any} */
    const kept = { outside: 25000 };
    const o = { ...base, kept, keep: () => {}, here: () => [at], find: async () => (found++, router), lookMs: 10 };
    const p = createOpenPort(o);
    await p.start();
    assert.deepEqual([found, kept.left], [1, { outside: 25000, inside: 20348 }]);
    at = "10.0.0.4";
    await until(() => found === 2, "the other network's router asked");
    // Gone with no stop, as in a crash; the next start finds the switch off.
    const next = createOpenPort(o);
    await next.stop();
    assert.deepEqual([said.at(-1), kept], ["shut 25000", { outside: 25000 }]);
    await p.stop();
  });
});
