// @ts-check
// A phone that comes in from anywhere (src/services/link/phone.js): a real pairing, the real door in its own process and
// this machine's own https inside; the phone's end is written anew (helpers/phone-line.js).
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import net, { createServer } from "node:net";
import tls from "node:tls";
import { createDevices } from "../src/services/devices.js";
import { createGroup } from "../src/services/group/index.js";
import { createLanListener } from "../src/services/lan-tls.js";
import { createDoor } from "../src/services/link/door.js";
import { DOOR_LIMITS } from "../src/services/link/door-rules.js";
import { createLink } from "../src/services/link/index.js";
import { dialPhone, secretOf } from "./helpers/phone-line.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

const BODY = randomBytes(8 * 1024 * 1024);
const sha = (/** @type {Uint8Array} */ b) => createHash("sha256").update(b).digest("hex");
const stops = /** @type {(() => unknown)[]} */ ([]);
after(() => Promise.all(stops.map((stop) => stop())));
const freePort = () =>
  new Promise((/** @type {(port: number) => void} */ resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = /** @type {net.AddressInfo} */ (s.address());
      s.close(() => resolve(port));
    });
  });

/** A home whose door is open, its pairings, and what reached its Filament. */
async function home() {
  const dir = scratchDir("filament-phone-line-");
  const devices = createDevices({ dataDir: dir });
  /** @type {string[]} */
  const reached = [];
  const lan = createLanListener({
    dataDir: dir,
    nets: () => ({}),
    handler: async (req, res) => {
      const chunks = [];
      for await (const b of req) chunks.push(b);
      reached.push(`${req.socket.remoteAddress} ${req.method} ${req.url} ${sha(Buffer.concat(chunks))}`);
      res.end(req.url === "/big" ? BODY : "home");
    },
    upgrade: (_req, socket) => socket.end(),
  });
  /** What came for an artifact, and the port the phone has it at. @type {number[]} */
  const art = [];
  const settings = { enabled: true, port: await freePort() };
  const link = createLink({
    group: createGroup({ machine: () => ({ id: "home", name: "home" }) }),
    settings: () => settings,
    take: (s, from) => (reached.push("a connection"), lan.take(s, from)),
    takeArt: (s, { near }) => (art.push(near), s.destroy()),
    print: lan.print,
    phones: () => devices.phones(),
    dataDir: dir,
    door: (o) => createDoor({ ...o, host: "127.0.0.1", againMs: [20] }),
    openPort: () => ({ state: () => ({ outside: 28443, address: "81.2.71.9", open: true, behind: "", words: "" }), start: async () => {}, stop: async () => {} }),
  });
  devices.onRevoke(() => link.look());
  await link.start();
  await until(() => link.state().listening, "the door");
  stops.push(() => link.stop(), () => lan.close());
  /** @param {{ scope?: string, kind?: string, machine?: string }} [o] */
  const pair = ({ scope = "full", kind = "cli", machine } = {}) => {
    const got = devices.claim(devices.startPairing({ scope }).code, { name: "iPhone", kind, machine, from: "192.168.1.9" });
    assert.ok(got.ok);
    link.look();
    return got;
  };
  /** A call over a line of the phone's. @param {string} token @param {string} path @param {Buffer} [body] @param {any} [o] */
  const call = async (token, path, body, o) => {
    const c = tls.connect({ socket: await dialPhone(link.state().listening, token, o), rejectUnauthorized: false });
    c.on("error", () => {});
    await new Promise((resolve, reject) => c.once("secureConnect", resolve).once("close", () => reject(new Error("it hung up"))));
    assert.equal(c.getPeerX509Certificate()?.fingerprint256, lan.print(), "it is this machine's own certificate the phone sees");
    c.write(`POST ${path} HTTP/1.1\r\nhost: 127.0.0.1\r\nconnection: close\r\ncontent-length: ${body?.length ?? 0}\r\n\r\n`);
    if (body) c.write(body);
    const chunks = [];
    for await (const b of c) chunks.push(b);
    const all = Buffer.concat(chunks);
    const at = all.indexOf("\r\n\r\n");
    return { head: all.subarray(0, at).toString(), body: /chunked/i.test(all.subarray(0, at).toString()) ? null : all.subarray(at + 4) };
  };
  return { devices, link, lan, reached, art, pair, call, port: () => link.state().listening };
}

describe("a phone from anywhere", () => {
  test("comes in by its pairing alone: small and big, either way, and is never taken for this computer's own", async () => {
    const h = await home();
    const { token } = h.pair();
    assert.equal(h.devices.phones()[0].secret, secretOf(token), "both sides make the same of the pairing");
    assert.equal((await h.call(token, "/a")).body?.toString(), "home");
    const [big, up] = await Promise.all([h.call(token, "/big"), h.call(token, "/up", BODY)]);
    assert.equal(sha(big.body ?? Buffer.alloc(0)), sha(BODY));
    assert.equal(up.body?.toString(), "home");
    assert.ok(h.reached.includes(`0.0.0.0 POST /up ${sha(BODY)}`), "whole and in order, from an address that is not this computer");
    const many = await Promise.all(Array.from({ length: 20 }, (_, i) => h.call(token, `/${i}`)));
    assert.equal(many.filter((a) => a.body?.toString() === "home").length, 20, "twenty of its calls at once");
  });

  test("says it is for an artifact, and at which port of its own", async () => {
    const h = await home();
    await dialPhone(h.port(), h.pair().token, { words: { art: 1, near: 51234 } });
    await until(() => h.art.length, "the artifact's");
    assert.deepEqual(h.art, [51234]);
  });

  test("anyone else is hung up on and told nothing: a device that only reads, a browser's, another machine's, one never paired, one let in no more", async () => {
    const h = await home();
    const [view, browser, machine, gone] = [h.pair({ scope: "view" }), h.pair({ kind: "browser" }), h.pair({ machine: randomUUID() }), h.pair()];
    assert.ok(machine.device.machine);
    h.devices.revoke(gone.device.id);
    for (const token of [view.token, browser.token, machine.token, gone.token, `fdt_${"a".repeat(43)}`]) await assert.rejects(dialPhone(h.port(), token), /hung up/);
    assert.deepEqual(h.reached, []);
  });

  test("one that is unpaired with a call open is cut off there and then", async () => {
    const h = await home();
    const { token, device } = h.pair();
    const line = await dialPhone(h.port(), token);
    let over = false;
    line.once("close", () => (over = true));
    line.resume();
    await until(() => h.reached.length, "its connection");
    h.devices.revoke(device.id);
    await until(() => over, "the line's end");
  });

  test("its knocks said again once the door was started anew take no place of its own connections", async () => {
    const h = await home();
    const { token } = h.pair();
    /** @type {Buffer[][]} */
    const wires = Array.from({ length: DOOR_LIMITS.phone + 4 }, () => []);
    for (const wire of wires) (await dialPhone(h.port(), token, { wire })).destroy();
    const was = h.link.state().pid;
    process.kill(was);
    await until(() => h.port() && h.link.state().pid !== was, "the door, anew");
    const had = h.reached.length;
    const line = await dialPhone(h.port(), token);
    await until(() => h.reached.length > had, "its connection");
    const again = wires.map(([knock]) => {
      const s = net.connect(h.port(), "127.0.0.1");
      s.on("error", () => {}).write(knock);
      return s;
    });
    const answered = await Promise.all(again.map((s) => new Promise((resolve) => s.once("data", () => resolve(true)).once("close", () => resolve(false)))));
    assert.ok(answered.filter(Boolean).length >= DOOR_LIMITS.phone, "the door anew takes them for knocks it has not heard");
    const c = tls.connect({ socket: line, rejectUnauthorized: false });
    await new Promise((resolve, reject) => c.once("secureConnect", resolve).once("error", reject).once("close", () => reject(new Error("what it has open was cut"))));
    for (const s of [c, ...again]) s.destroy();
  });

  test("what it said once is nothing said again, and a byte changed on the way ends the line before Filament hears of it", async () => {
    const h = await home();
    const { token } = h.pair();
    /** @type {Buffer[]} */
    const wire = [];
    await h.call(token, "/a", undefined, { wire });
    const had = h.reached.length;
    const again = net.connect(h.port(), "127.0.0.1");
    let [heard, closed] = [0, false];
    again.on("error", () => {}).on("data", (b) => (heard += b.length)).on("close", () => (closed = true));
    again.write(wire[0]);
    await until(() => closed, "the same knock turned away");
    assert.equal(heard, 0);
    // A new knock, and after it what was sealed for the line before.
    const spoil = (/** @type {Buffer} */ piece, /** @type {number} */ n) => void (n === 0 && wire[1].copy(piece));
    await assert.rejects(h.call(token, "/b", undefined, { spoil }), /hung up/);
    await assert.rejects(h.call(token, "/b", undefined, { spoil: (/** @type {Buffer} */ piece) => void (piece[piece.length - 1] ^= 1) }), /hung up/);
    assert.equal(h.reached.length, had, "none of it reached Filament");
  });
});
