// @ts-check
// The lines between a person's machines from anywhere (services/link): real groups, real doors in processes of their
// own and real https inside; the internet and the home's router alone are stood in for.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import tls from "node:tls";
import { validateConfig } from "../src/services/config/store.js";
import { createGroup } from "../src/services/group/index.js";
import { makeKey, markOf } from "../src/services/group/keys.js";
import { createLanListener } from "../src/services/lan-tls.js";
import { createCarrier } from "../src/services/link/carrier.js";
import { createDoor } from "../src/services/link/door.js";
import { linkIdentity } from "../src/services/link/door-rules.js";
import { createLink } from "../src/services/link/index.js";
import { readTold } from "../src/services/link/told.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { dialSocket } from "../desktop/lib/pinned-socket.js";
import { wsAcceptKey } from "../src/http/ws.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

const BODY = randomBytes(24 * 1024 * 1024);
const sha = (/** @type {Uint8Array} */ b) => createHash("sha256").update(b).digest("hex");
/** Each home's address from outside, and the door it leads to: the internet. @type {Map<string, number>} */
const internet = new Map();
const freePort = () =>
  new Promise((/** @type {(port: number) => void} */ resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (s.address());
      s.close(() => resolve(port));
    });
  });
const stops = /** @type {(() => unknown)[]} */ ([]);
after(() => Promise.all(stops.map((stop) => stop())));

/**
 * A machine, with its door on where it is given an address. @param {string} name @param {{ address?: string, dir?: string, group?: any }} [o]
 */
const machine = async (name, { address = "", dir = scratchDir("filament-link-"), group = null } = {}) => {
  group ??= createGroup({ machine: () => ({ id: `id-${name}`, name }) });
  group.takePerson(makeKey().private);
  group.card([]);
  /** Where each request here said it came from. @type {string[]} */
  const from = [];
  const lan = createLanListener({
    dataDir: dir,
    nets: () => ({}),
    handler: async (req, res) => {
      from.push(`${req.socket.remoteAddress}`);
      if (req.url === "/big") return void res.end(BODY);
      if (req.url === "/once") res.setHeader("connection", "close");
      let size = 0;
      for await (const b of req) size += b.length;
      res.end(`${name} ${req.url} ${size}`);
    },
    upgrade: (req, socket) => {
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${wsAcceptKey(String(req.headers["sec-websocket-key"]))}\r\n\r\n`);
      socket.write(Buffer.from([0x81, name.length, ...Buffer.from(name)]));
    },
  });
  const settings = { enabled: !!address, port: address ? await freePort() : 20348 };
  /** @type {string[]} */
  const lost = [];
  const link = createLink({
    group,
    settings: () => settings,
    take: lan.take,
    print: lan.print,
    dataDir: dir,
    restMs: 20,
    onLost: (mark) => lost.push(mark),
    door: (o) => createDoor({ ...o, host: "127.0.0.1", againMs: [20] }),
    openPort: () => ({ state: () => ({ outside: 28443, address: settings.enabled ? address : "", open: settings.enabled, behind: "", words: "" }), start: async () => {}, stop: async () => {} }),
    dial: (o) => tls.connect({ ...o, host: "127.0.0.1", port: internet.get(String(o.host)) ?? 9 }),
  });
  stops.push(() => link.stop(), () => lan.close());
  await link.start();
  if (address) {
    await until(() => link.state().listening > 0, `${name}'s door`);
    internet.set(address, link.state().listening);
  }
  const mark = markOf(group.key());
  /** A call to another as Filament makes one: at its address here, pinned. @param {any} to @param {string} path @param {any} [init] */
  const call = async (to, path, init) => {
    await until(() => link.wayTo(to.mark), `${name}'s port for ${to.name}`);
    const way = /** @type {any} */ (link.wayTo(to.mark));
    return pinnedFetch(way.fingerprint)(way.url + path, init);
  };
  return { name, mark, group, lan, link, from, lost, call, settings, dir };
};
/** Added as the person's own on both, each told where the other is let in. @param {any} a @param {any} b */
const together = (a, b) => {
  b.group.add(a.group.introduction());
  a.group.add(b.group.introduction(), { role: "own", until: null });
  tell(a, b);
};
/** @param {any} a @param {any} b */
const tell = (a, b) => {
  a.group.hearLink(b.mark, b.link.said());
  b.group.hearLink(a.mark, a.link.said());
};

describe("a laptop away, and the machine at home", () => {
  test("the laptop reaches home by its key, big and small and by a socket, and is never taken for home's own computer", async () => {
    const [pc, mac] = await Promise.all([machine("pc", { address: "81.2.69.1" }), machine("mac")]);
    together(pc, mac);
    const small = Array.from({ length: 20 }, (_, i) => mac.call(pc, `/${i}`, { method: "POST", body: "x".repeat(i * 1000) }).then((r) => r.text()));
    const big = mac.call(pc, "/big").then(async (r) => sha(new Uint8Array(await r.arrayBuffer())));
    assert.deepEqual(await Promise.all(small), Array.from({ length: 20 }, (_, i) => `pc /${i} ${i * 1000}`));
    assert.equal(await big, sha(BODY));
    // The door here is dialled over loopback: said as no one's address, never as this computer.
    assert.deepEqual(new Set(pc.from), new Set(["0.0.0.0"]));
    const way = /** @type {any} */ (mac.link.wayTo(pc.mark));
    const said = await new Promise((resolve) => {
      const s = dialSocket({ url: `${way.url.replace("https:", "wss:")}/ws`, pin: way.fingerprint, onMessage: (m) => (resolve(String(m)), s.close()), onClose: (c) => resolve(c.why) });
    });
    assert.equal(said, "pc");
    // Home reaches the laptop back over the line it dialled, with nothing open where the laptop is.
    assert.equal(await (await pc.call(mac, "/back")).text(), "mac /back 0");
    assert.equal(mac.link.state().listening, 0);
    assert.ok(pc.link.line(mac.mark) && mac.link.line(pc.mark));
  });

  test("a line that breaks is said, and the next call dials another, though the door's process was killed", async () => {
    const [pc, mac] = await Promise.all([machine("pc", { address: "81.2.69.2" }), machine("mac")]);
    together(pc, mac);
    assert.equal((await mac.call(pc, "/a")).status, 200);
    const was = pc.link.state().listening;
    // As a fault a stranger found would: the process that listens is gone, and Filament goes on.
    process.kill(pc.link.state().pid);
    await until(() => mac.lost.length === 1 && pc.lost.length === 1, "both ends hear the line is over");
    await until(() => pc.link.state().listening === was, "the door open again");
    await until(() => mac.call(pc, "/b").then((r) => r.status === 200, () => false), "home reached again");
  });

  test("one removed, or that is not the machine meant, is hung up on", async () => {
    const [pc, mac, other] = await Promise.all([machine("pc", { address: "81.2.69.3" }), machine("mac"), machine("other", { address: "81.2.69.4" })]);
    together(pc, mac);
    assert.equal((await mac.call(pc, "/a")).status, 200);
    pc.group.remove(mac.mark, { lost: true });
    await until(() => !mac.link.line(pc.mark), "the line cut");
    await assert.rejects(mac.call(pc, "/b"));
    assert.equal(pc.link.wayTo(mac.mark), null);
    // Another answers where a home was: nothing is said to it.
    const [pc2, mac2] = await Promise.all([machine("pc", { address: "81.2.69.5" }), machine("mac")]);
    together(pc2, mac2);
    internet.set("81.2.69.5", other.link.state().listening);
    await assert.rejects(mac2.call(pc2, "/c"));
    assert.equal(other.from.length, 0);
  });

  test("a line no longer needed is let go once nothing uses it, and no one misses it", async () => {
    const [pc, mac] = await Promise.all([machine("pc", { address: "81.2.69.6" }), machine("mac")]);
    together(pc, mac);
    await (await mac.call(pc, "/once")).text();
    await until(() => (mac.link.rest(pc.mark), !mac.link.line(pc.mark)), "the line let go");
    assert.deepEqual(mac.lost, []);
  });
});

test("two that cannot dial each other go by a third that both can, which reads nothing of theirs", async () => {
  const [pc, mac, mini] = await Promise.all([machine("pc", { address: "81.2.70.1" }), machine("mac"), machine("mini")]);
  together(pc, mac);
  together(pc, mini);
  mac.group.hear(pc.group.news(mac.mark));
  mini.group.hear(pc.group.news(mini.mark));
  tell(mac, mini);
  // The mini holds a line home, as its calls there make one.
  await (await mini.call(pc, "/up")).text();
  assert.equal(await (await mac.call(mini, "/by")).text(), "mini /by 0");
  assert.equal(sha(new Uint8Array(await (await mac.call(mini, "/big")).arrayBuffer())), sha(BODY));
  assert.deepEqual(pc.from.length, 1, "the one between answered nothing itself");
  assert.equal(mac.link.line(mini.mark), null);
  // To one that is on no line, and lets no one in, there is no way.
  const away = await machine("away");
  together(pc, away);
  mac.group.hear(pc.group.news(mac.mark));
  tell(mac, away);
  await assert.rejects(mac.call(away, "/x"));
});

test("a stranger is hung up on: another key, none, or an older TLS; and one address cannot take every handshake", async () => {
  const pc = await machine("pc", { address: "81.2.71.1" });
  const port = pc.link.state().listening;
  /** @param {tls.ConnectionOptions} o */
  const knock = (o) =>
    new Promise((resolve) => {
      const c = tls.connect({ host: "127.0.0.1", port, rejectUnauthorized: false, ...o }, () => {
        const line = createCarrier({ socket: c, dialled: true, take: () => "no" });
        line.ready.then(() => resolve("let in"), () => resolve("hung up on"));
      });
      c.on("error", () => resolve("hung up on"));
    });
  assert.deepEqual(await Promise.all([knock(linkIdentity(makeKey())), knock({}), knock({ ...linkIdentity(makeKey()), minVersion: "TLSv1.2", maxVersion: "TLSv1.2" })]), Array(3).fill("hung up on"));
  // What it shows a stranger names no one, and its key is the door's own: the group's never reaches that process.
  const seen = await new Promise((resolve) => {
    const c = tls.connect({ host: "127.0.0.1", port, rejectUnauthorized: false }, () => {
      const x = c.getPeerX509Certificate();
      c.destroy();
      resolve([`${x?.subject} ${x?.subjectAltName}`, x?.publicKey.export({ type: "spki", format: "der" }).toString("base64url")]);
    });
    c.on("error", () => {});
  });
  assert.deepEqual(seen, ["CN=localhost DNS:localhost", pc.link.said().door]);
  assert.notEqual(pc.link.said().door, pc.group.key());
  // Connections that say nothing: past a few at once from one address, the rest are closed at the door.
  const { connect } = await import("node:net");
  let closed = 0;
  const idle = Array.from({ length: 30 }, () => connect(port, "127.0.0.1").on("close", () => closed++).on("error", () => {}));
  await until(() => closed >= 24, "all but a few closed");
  idle.forEach((c) => c.destroy());
  assert.equal(pc.from.length, 0);
});

test("another door at the address home had is told nothing: its key is not the one home said", async () => {
  const [pc, mac] = await Promise.all([machine("pc", { address: "81.2.73.1" }), machine("mac")]);
  together(pc, mac);
  mac.group.hearLink(pc.mark, { ...pc.link.said(), door: makeKey().public });
  await assert.rejects(mac.call(pc, "/x"));
  assert.equal(mac.link.line(pc.mark), null);
  tell(mac, pc);
  // The dial that failed is waited out.
  await until(() => mac.call(pc, "/y").then((r) => r.ok, () => false), "home, by its own key");
  assert.equal(pc.from.length, 1);
});

test("a machine's port here is the same at the next start, and another where a program took it", async () => {
  const [pc, mac] = await Promise.all([machine("pc", { address: "81.2.72.1" }), machine("mac")]);
  together(pc, mac);
  await until(() => mac.link.wayTo(pc.mark), "a port");
  const { url } = /** @type {any} */ (mac.link.wayTo(pc.mark));
  await mac.link.stop();
  const again = await machine("mac", { dir: mac.dir, group: mac.group });
  await until(() => again.link.wayTo(pc.mark), "a port again");
  assert.equal(again.link.wayTo(pc.mark)?.url, url);
  await again.link.stop();
  const taken = createServer().listen(Number(new URL(url).port), "127.0.0.1");
  stops.push(() => taken.close());
  await new Promise((r) => taken.once("listening", () => r(undefined)));
  const third = await machine("mac", { dir: mac.dir, group: mac.group });
  await until(() => third.link.wayTo(pc.mark) && third.link.wayTo(pc.mark)?.url !== url, "another port");
  assert.ok(third.link.isWay(/** @type {any} */ (third.link.wayTo(pc.mark)).url) && !third.link.isWay(url));
});

test("what another machine says of where it is let in is read, and an address of a home's own network is none", () => {
  const print = Array(32).fill("AB").join(":");
  const door = makeKey().public;
  assert.deepEqual(readTold({ address: "81.2.69.142", port: 28443, door, print }), { address: "81.2.69.142", port: 28443, door, print });
  assert.deepEqual(readTold({ address: "81.2.69.142", port: 28443, door: "x", print }), { address: "", port: 0, door: "", print });
  for (const said of [{ address: "192.168.1.1", port: 28443 }, { address: "127.0.0.1", port: 20300 }, { address: "81.2.69.142", port: 0 }, { address: "evil.example", port: 1 }, {}]) assert.deepEqual(readTold({ door, ...said, print }), { address: "", port: 0, door: "", print });
  assert.deepEqual([readTold(null), readTold({ address: "81.2.69.142", port: 1 }), readTold("x")], [null, null, null]);
});

test("the door's port is none of Filament's others'", () => {
  /** @param {any} link @param {any} [server] */
  const errors = (link, server = {}) => validateConfig({ server: { port: 20300, link, ...server }, upstreams: [], routes: [] }).errors.filter((/** @type {string} */ e) => e.startsWith("server.link"));
  assert.deepEqual([errors({ enabled: true }), errors({ enabled: true, port: 20348, outsidePort: 443 }), errors({ enabled: false, port: 20300 })], [[], [], []]);
  assert.match(errors({ enabled: true, port: 20300 })[0], /another of Filament's listeners/);
  assert.match(errors({ enabled: true, port: 20344 }, { lan: { enabled: true } })[0], /another of Filament's listeners/);
  assert.match(errors({ port: 0 })[0], /from 1 to 65535/);
  assert.match(errors({ outsidePort: 70000 })[0], /from 0 to 65535/);
});
