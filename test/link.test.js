// @ts-check
// The lines between a person's machines from anywhere (services/link): real groups, real doors in processes of their
// own and real https inside; the internet and the home's router alone are stood in for.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import net, { createServer } from "node:net";
import { Duplex, duplexPair } from "node:stream";
import tls from "node:tls";
import { validateConfig } from "../src/services/config/store.js";
import { createGroup } from "../src/services/group/index.js";
import { makeKey, markOf } from "../src/services/group/keys.js";
import { createLanListener } from "../src/services/lan-tls.js";
import { createCarrier } from "../src/services/link/carrier.js";
import { createDoor } from "../src/services/link/door.js";
import { linkIdentity } from "../src/services/link/door-rules.js";
import { createLink } from "../src/services/link/index.js";
import { answer, knock, makeSecret } from "../src/services/link/knock.js";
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
/** Where names lead. @type {Map<string, string[]>} */
const names = new Map();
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
 * A machine, with its door on where it is given an address. @param {string} name @param {{ address?: string, called?: string, dir?: string, group?: any }} [o]
 */
const machine = async (name, { address = "", called = "", dir = scratchDir("filament-link-"), group = null } = {}) => {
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
  const settings = { enabled: !!address, port: address ? await freePort() : 20348, name: called };
  /** @type {[string[], string[]]} */
  const [lost, dialled] = [[], []];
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
    dial: (at) => {
      dialled.push(at.host);
      return net.connect({ host: "127.0.0.1", port: internet.get(at.host) ?? 9 });
    },
    resolve: async (name) => names.get(name) ?? Promise.reject(new Error("no such name")),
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
  return { name, mark, group, lan, link, from, lost, dialled, call, settings, dir };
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
  // Shut out where it is read, it is cut off there though the one between still lets it in.
  /** @type {(why: unknown) => void} */
  let over = () => {};
  const cut = new Promise((r) => (over = r));
  const way = /** @type {any} */ (mac.link.wayTo(mini.mark));
  const held = tls.connect({ host: "127.0.0.1", port: Number(new URL(way.url).port), rejectUnauthorized: false }).on("error", () => {}).once("close", over);
  await new Promise((r) => held.once("secureConnect", () => r(undefined)));
  mini.group.remove(mac.mark, { lost: true });
  await cut;
  await assert.rejects(mac.call(mini, "/again"));
  assert.ok(mac.link.line(pc.mark) && !mini.from.includes("/again"));
  // To one that is on no line, and lets no one in, there is no way.
  const away = await machine("away");
  together(pc, away);
  mac.group.hear(pc.group.news(mac.mark));
  tell(mac, away);
  await assert.rejects(mac.call(away, "/x"));
});

/** A connection to a door, past its knock where the secret is given. @param {number} port @param {string} [secret] */
const reach = async (port, secret) => {
  const c = net.connect(port, "127.0.0.1").on("error", () => {});
  if (secret) await knock(c, secret);
  return c;
};

test("a stranger is told nothing: no certificate, no word, whatever they say; one who knows the secret, and not a machine's key, is hung up on", async () => {
  const pc = await machine("pc", { address: "81.2.71.1" });
  const [port, { secret, door }] = [pc.link.state().listening, pc.link.said()];
  /** What the door says to one that says this, and whether it hangs up. @param {string | Buffer} words */
  const say = async (words) => {
    const c = await reach(port);
    let got = 0;
    c.on("data", (b) => (got += b.length));
    c.write(words);
    await new Promise((r) => c.once("close", r));
    return got;
  };
  assert.deepEqual(await Promise.all([say(randomBytes(48)), say(randomBytes(2000)), say(`GET / HTTP/1.1\r\nhost: a\r\n${"x".repeat(60)}\r\n\r\n`)]), [0, 0, 0]);
  const hello = tls.connect({ host: "127.0.0.1", port, rejectUnauthorized: false });
  assert.match(String(await new Promise((r) => hello.once("error", r).once("secureConnect", () => r("a handshake")))), /ECONNRESET|disconnected/);
  await assert.rejects(reach(port, makeSecret()), /hung up/);
  /** One that knows it, and shakes hands so. @param {tls.ConnectionOptions} o */
  const shake = async (o) => {
    const c = tls.connect({ socket: await reach(port, secret), rejectUnauthorized: false, ...o });
    return new Promise((resolve) => {
      c.once("secureConnect", () => createCarrier({ socket: c, dialled: true, take: () => "no" }).ready.then(() => resolve("let in"), () => resolve("hung up on")));
      c.on("error", () => resolve("hung up on"));
    });
  };
  assert.deepEqual(await Promise.all([shake(linkIdentity(makeKey())), shake({}), shake({ ...linkIdentity(makeKey()), minVersion: "TLSv1.2", maxVersion: "TLSv1.2" })]), Array(3).fill("hung up on"));
  // The key it answers with is the door's own: the group's never reaches that process.
  const seen = await reach(port, secret).then((socket) => new Promise((resolve) => {
    const c = tls.connect({ socket, rejectUnauthorized: false }, () => (resolve(c.getPeerX509Certificate()?.publicKey.export({ type: "spki", format: "der" }).toString("base64url")), c.destroy()));
    c.on("error", () => {});
  }));
  assert.equal(seen, door);
  assert.notEqual(door, pc.group.key());
  assert.equal(pc.from.length, 0);
});

test("strangers who fill the door keep no machine of the person's out, and a call said again is none", async () => {
  const [pc, mac] = await Promise.all([machine("pc", { address: "81.2.71.2" }), machine("mac")]);
  together(pc, mac);
  let closed = 0;
  const idle = Array.from({ length: 300 }, () => net.connect(pc.link.state().listening, "127.0.0.1").on("close", () => closed++).on("error", () => {}));
  await until(() => closed >= 200, "the first to come let go for the next");
  assert.equal(await (await mac.call(pc, "/a")).text(), "pc /a 0");
  idle.forEach((c) => c.destroy());
  // What whoever watched the way wrote down, said to the door again.
  const secret = makeSecret();
  /** @type {Buffer[]} */
  const wire = [];
  /** @type {Set<string>} */
  const heard = new Set();
  /** @type {any[]} */
  const knows = [];
  const door = createServer((c) => void (c.on("error", () => {}), answer(c, secret, heard, { ms: 2000 }).then((is) => (knows.push(is), c.end()))));
  await new Promise((r) => door.listen(0, "127.0.0.1", () => r(undefined)));
  stops.push(() => door.close());
  const at = /** @type {net.AddressInfo} */ (door.address()).port;
  const first = net.connect(at, "127.0.0.1").on("error", () => {});
  const write = first.write.bind(first);
  first.write = /** @type {any} */ ((/** @type {Buffer} */ b) => (wire.push(b), write(b)));
  await knock(first, secret);
  net.connect(at, "127.0.0.1").on("error", () => {}).write(wire[0]);
  await until(() => knows.length === 2, "both heard");
  assert.deepEqual(knows, ["machine", null]);
});

test("a machine holds a few connections at the door, the newest: one that takes more loses its first", async () => {
  const [pc, mac] = await Promise.all([machine("pc", { address: "81.2.71.3" }), machine("mac")]);
  together(pc, mac);
  /** @type {any[]} */
  const over = [];
  for (let i = 0; i < 6; i++) {
    const c = tls.connect({ socket: await reach(pc.link.state().listening, pc.link.said().secret), ...linkIdentity(mac.group.machineKey()), rejectUnauthorized: false });
    c.on("error", () => {}).once("close", () => (over[i] = true));
    const line = createCarrier({ socket: c, dialled: true, take: () => "no" });
    stops.push(() => line.close("done"));
    await line.ready;
  }
  await until(() => over[0] && over[1], "the first two let go");
  assert.deepEqual([2, 3, 4, 5].map((i) => !!over[i]), [false, false, false, false]);
});

test("a port forwarded by hand is open once a machine came in by it from outside, whatever the router says, and until another is set", async () => {
  /** @type {any} */
  let caller;
  let outside = 28443;
  const group = createGroup({ machine: () => ({ id: "id-pc", name: "pc" }) });
  const mac = createGroup({ machine: () => ({ id: "id-mac", name: "mac" }) });
  for (const g of [group, mac]) (g.takePerson(makeKey().private), g.card([]));
  group.add(mac.introduction(), { role: "own", until: null });
  const link = createLink({
    group,
    settings: () => ({ enabled: true }),
    take: () => {},
    print: () => "",
    door: (o) => ((caller = o.onCaller), /** @type {any} */ ({ state: () => ({ port: 20348, error: "", refused: false, pid: 1 }), admit() {}, open: async () => {}, close: async () => {} })),
    openPort: () => ({ state: () => ({ outside, address: "81.2.71.9", open: false, behind: "", words: "no router here opens a port by itself" }), start: async () => {}, stop: async () => {} }),
  });
  stops.push(() => link.stop());
  await link.start();
  const come = (/** @type {string} */ address) => caller({ key: mac.key(), address, port: 5000, stream: new Duplex({ read() {}, write: (_b, _e, done) => done() }) });
  const is = () => [link.state().open, link.state().words];
  come("192.168.0.4");
  come("81.2.71.9");
  assert.deepEqual(is(), [false, "no router here opens a port by itself"], "from this home, by its network or its router");
  come("81.2.99.1");
  assert.deepEqual(is(), [true, ""]);
  outside = 9000;
  assert.deepEqual(is(), [false, "no router here opens a port by itself"]);
});

test("a connection by a line that asks nothing is ended; one that asked is waited for", async () => {
  const lan = createLanListener({ dataDir: scratchDir("filament-link-"), nets: () => ({}), handler: (_q, res) => void setTimeout(() => res.end("late"), 400), upgrade: () => {}, firstMs: 150 });
  stops.push(() => lan.close());
  const open = async () => {
    const [near, far] = duplexPair();
    lan.take(/** @type {any} */ (far), { address: "81.2.71.4", port: 5000 });
    const c = tls.connect({ socket: near, rejectUnauthorized: false });
    await new Promise((r) => c.once("secureConnect", () => r(undefined)));
    return { c, over: new Promise((r) => far.once("close", r)) };
  };
  const [silent, asks] = await Promise.all([open(), open()]);
  let said = "";
  asks.c.on("data", (d) => (said += d)).write("GET / HTTP/1.1\r\nhost: a\r\n\r\n");
  await silent.over;
  assert.equal(said, "", "ended before the other's answer");
  await until(() => said.endsWith("late"), "the answer");
});

test("saved again and again, one door listens, at the port asked for last; another port outside is asked for at once, and none once it is off", async () => {
  /** @type {any} */
  const settings = { enabled: true, port: await freePort() };
  /** @type {string[]} */
  const asked = [];
  const link = createLink({
    group: createGroup({ machine: () => ({ id: "id-pc", name: "pc" }) }),
    settings: () => settings,
    take: () => {},
    print: () => "",
    door: (o) => createDoor({ ...o, host: "127.0.0.1", againMs: [30_000] }),
    openPort: () => ({ state: () => ({ outside: 0, address: "", open: false, behind: "", words: "" }), start: async () => void asked.push(`open ${settings.outsidePort ?? 0}`), stop: async () => void asked.push("shut") }),
  });
  stops.push(() => link.stop());
  await link.start();
  const saves = [];
  for (let i = 0; i < 3; i++) {
    settings.port = await freePort();
    saves.push(link.apply());
  }
  await Promise.all(saves);
  await until(() => link.state().listening === settings.port, "the last port listened at");
  assert.equal(link.state().words, "");
  settings.outsidePort = 8443;
  await link.apply();
  assert.equal(asked.at(-1), "open 8443");
  settings.enabled = false;
  await link.apply();
  assert.deepEqual([asked.at(-1), link.state().listening, link.state().pid], ["shut", 0, 0]);
});

test("the router's port follows the door: none while another program has the port here, one once it is free", async () => {
  const taken = createServer();
  const port = await new Promise((/** @type {(port: number) => void} */ r) => taken.listen(0, "127.0.0.1", () => r(/** @type {net.AddressInfo} */ (taken.address()).port)));
  /** @type {string[]} */
  const asked = [];
  let open = false;
  const group = createGroup({ machine: () => ({ id: "id-pc", name: "pc" }) });
  const link = createLink({
    group,
    settings: () => ({ enabled: true, port }),
    take: () => {},
    print: () => "",
    door: (o) => createDoor({ ...o, host: "127.0.0.1", againMs: [20, 60] }),
    openPort: () => ({ state: () => ({ outside: 28443, address: "81.2.71.9", open, behind: "", words: "" }), start: async () => void ((open = true), asked.push("open")), stop: async () => void ((open = false), asked.push("shut")) }),
  });
  stops.push(() => link.stop(), () => taken.close());
  await link.start();
  await until(() => /another program/.test(link.state().words), "the port taken");
  assert.ok(!asked.includes("open") && !link.said().port);
  taken.close();
  await until(() => link.state().listening === port, "the port had once it is free");
  assert.equal(asked.at(-1), "open");
});

test("a home whose address changed while the laptop was away is found by its name, and what stands at the old one hears nothing", async () => {
  const [pc, mac] = await Promise.all([machine("pc", { address: "81.2.74.1", called: "home.example.com" }), machine("mac")]);
  names.set("home.example.com", ["81.2.74.1"]);
  together(pc, mac);
  assert.deepEqual(await pc.link.named(), { name: "home.example.com", address: "81.2.74.1", here: true });
  assert.equal(await (await mac.call(pc, "/a")).text(), "pc /a 0");
  assert.deepEqual(mac.dialled, ["81.2.74.1"], "its name is not asked while its address answers");
  // Another home has the address now, and takes connections and says nothing.
  mac.link.rest(pc.mark);
  await until(() => (mac.link.rest(pc.mark), !mac.link.line(pc.mark)), "the line let go");
  let heard = 0;
  const silent = createServer((c) => void c.on("error", () => {}).on("data", (b) => (heard += b.length)));
  await new Promise((r) => silent.listen(0, "127.0.0.1", () => r(undefined)));
  stops.push(() => silent.close());
  internet.set("81.2.74.2", pc.link.state().listening).set("81.2.74.1", /** @type {net.AddressInfo} */ (silent.address()).port);
  names.set("home.example.com", ["192.168.0.4", "81.2.74.2"]);
  assert.equal(await (await mac.call(pc, "/b")).text(), "pc /b 0");
  assert.deepEqual([mac.dialled, heard, mac.link.line(pc.mark)?.address], [["81.2.74.1", "81.2.74.1", "81.2.74.2"], 48, "81.2.74.2"]);
  // The name is behind: said where it is set, and a name that leads into a network is none.
  assert.equal((await pc.link.named())?.here, false);
  names.set("home.example.com", ["192.168.0.4"]);
  assert.deepEqual(await pc.link.named(), { name: "home.example.com", address: "", here: false });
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
  const [door, secret] = [makeKey().public, makeSecret()];
  const none = { address: "", name: "", port: 0, door: "", secret: "", print };
  assert.deepEqual(readTold({ address: "81.2.69.142", port: 28443, door, secret, print }), { address: "81.2.69.142", name: "", port: 28443, door, secret, print });
  // By its name alone too; a name is a host's, never an address.
  assert.deepEqual(readTold({ name: "home.example.com", port: 28443, door, secret, print }), { address: "", name: "home.example.com", port: 28443, door, secret, print });
  for (const name of ["127.0.0.1", "localhost", "a b.example", "home.example.com:80", "-a.example"]) assert.deepEqual(readTold({ name, port: 28443, door, secret, print }), none, name);
  for (const half of [{ door: "x", secret }, { door, secret: "x" }, { door }]) assert.deepEqual(readTold({ address: "81.2.69.142", port: 28443, ...half, print }), none);
  for (const said of [{ address: "192.168.1.1", port: 28443 }, { address: "127.0.0.1", port: 20300 }, { address: "81.2.69.142", port: 0 }, { address: "evil.example", port: 1 }, {}]) assert.deepEqual(readTold({ door, secret, ...said, print }), none);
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
  assert.deepEqual([errors({ name: "" }), errors({ name: "home.duckdns.org" })], [[], []]);
  for (const name of ["https://home.example.com", "home.example.com:443", "81.2.69.142", 5]) assert.match(errors({ name })[0], /a name such as home\.example\.com/);
});
