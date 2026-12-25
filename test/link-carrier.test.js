// @ts-check
// Many streams over one connection between two machines (services/link/carrier.js): either end opens them, a big one
// holds up no small one, and a connection that went silent is over.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import net from "node:net";
import { buffer, text } from "node:stream/consumers";
import { createCarrier } from "../src/services/link/carrier.js";
import { until } from "./helpers/wait.js";

const ends = /** @type {(() => void)[]} */ ([]);
after(() => ends.forEach((end) => end()));

/** Two ends of a real connection. @returns {Promise<[net.Socket, net.Socket]>} */
const pair = async () => {
  const server = net.createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const near = net.connect(/** @type {net.AddressInfo} */ (server.address()).port, "127.0.0.1");
  const far = /** @type {net.Socket} */ (await new Promise((r) => server.once("connection", r)));
  server.close();
  ends.push(() => (near.destroy(), far.destroy()));
  return [near, far];
};
/** Both ends as carriers, each stream said back by what takes it. @param {{ near?: any, far?: any }} [o] */
const line = async ({ near = {}, far = {} } = {}) => {
  const [a, b] = await pair();
  /** @type {import("../src/services/link/carrier.js").Take} */
  const echo = () => (s) => void s.pipe(s);
  const [n, f] = [createCarrier({ socket: a, dialled: true, take: echo, ...near }), createCarrier({ socket: b, dialled: false, take: echo, ...far })];
  await Promise.all([n.ready, f.ready]);
  return { near: n, far: f, sockets: [a, b] };
};

test("either end opens streams at once, each its own, whole and in order", async () => {
  const { near, far } = await line();
  const all = Array.from({ length: 60 }, (_, i) => ({ by: i % 2 ? near : far, body: randomBytes(1 + i * 5000) }));
  const got = await Promise.all(all.map(({ by, body }) => {
    const s = by.open({ to: "x" });
    s.end(body);
    return buffer(s);
  }));
  got.forEach((b, i) => assert.ok(b.equals(all[i].body), `stream ${i}`));
  await until(() => near.streams + far.streams === 0, "every stream let go");
});

test("what a stream says as it opens is read by the end that takes it, or it is refused in words", async () => {
  const { near } = await line({ far: { take: (/** @type {any} */ said) => (said.to === "pc" ? (/** @type {any} */ s) => s.end(`for ${said.to} from ${said.from}`) : "no machine of yours by that name") } });
  assert.equal(await text(near.open({ to: "pc", from: "mac" })), "for pc from mac");
  await assert.rejects(text(near.open({ to: "other" })), /no machine of yours by that name/);
});

test("a small call beside a big copy waits on a few pieces of it, not on all that is on its way", async () => {
  const size = 48 * 1024 * 1024;
  /** @type {import("../src/services/link/carrier.js").Take} */
  const take = (said) => (said.to === "big" ? (s) => s.end(Buffer.alloc(size, 7)) : (s) => void s.pipe(s));
  const { near, sockets } = await line({ far: { take } });
  // A slow way: what is read is let through a little at a time.
  const [a] = sockets;
  const slow = setInterval(() => (a.isPaused() ? a.resume() : a.pause()), 4);
  ends.push(() => clearInterval(slow));
  let read = 0;
  const big = near.open({ to: "big" });
  big.on("data", (/** @type {Buffer} */ b) => (read += b.length));
  await until(() => read > 1024 * 1024, "the copy under way");
  /** @type {number[]} */
  const past = [];
  for (let i = 0; i < 10; i++) {
    const before = read;
    const s = near.open({ to: "small" });
    s.end("ping");
    assert.equal(await text(s), "ping");
    past.push(read - before);
  }
  clearInterval(slow);
  a.resume();
  await until(() => read === size, "the copy whole");
  assert.ok(Math.max(...past) < size / 4, `the most of the copy that came first: ${Math.max(...past)}`);
});

test("50 MB comes whole over a stream whose reader is slow, and gathers at neither end", async () => {
  const body = randomBytes(50 * 1024 * 1024);
  const { near } = await line({ far: { take: () => (/** @type {any} */ s) => s.end(body) } });
  const hash = createHash("sha256");
  let most = 0;
  let n = 0;
  const s = near.open({});
  for await (const b of s) {
    hash.update(b);
    most = Math.max(most, s.readableLength + s.unread);
    if (++n % 200 === 0) await new Promise((r) => setTimeout(r, 2));
  }
  assert.equal(hash.digest("hex"), createHash("sha256").update(body).digest("hex"));
  assert.ok(most <= 4 * 1024 * 1024, `the most that waited: ${most}`);
});

test("a connection that goes silent is over in time, its streams with it; one that ends says so", async () => {
  /** @type {string[]} */
  const why = [];
  const { near, far, sockets } = await line({ near: { pingMs: 10, deadMs: 80, onGone: (/** @type {string} */ w) => why.push(w) }, far: { pingMs: 10_000 } });
  const s = near.open({});
  s.on("error", () => {});
  sockets[1].pause();
  await until(() => why.length > 0, "the silence heard");
  assert.match(why[0], /not heard for/);
  assert.ok(s.destroyed && near.over);
  assert.throws(() => near.open({}), /not heard for/);
  sockets[1].resume();
  await until(() => far.over !== "", "the other end over too");
});

test("bytes that are no frames, or speak before their hello, end it; an end that is never taken says why", async () => {
  /** @param {Buffer} bytes */
  const say = async (bytes) => {
    const [a, b] = await pair();
    const c = createCarrier({ socket: a, dialled: true, take: () => "no" });
    b.on("error", () => {});
    b.write(bytes);
    return c.ready.then(() => "ready", (e) => e.message);
  };
  const frame = (/** @type {number} */ kind, /** @type {number} */ id) => {
    const f = Buffer.alloc(9);
    f.writeUInt32BE(5, 0);
    f[4] = kind;
    f.writeUInt32BE(id, 5);
    return f;
  };
  assert.match(await say(Buffer.from("GET / HTTP/1.1\r\n\r\n")), /does not read/);
  assert.match(await say(frame(1, 1)), /before it said who it is/);
  assert.match(await say(frame(16, 9)), /another version of this \(9\)/);
  assert.equal(await say(frame(16, 1)), "ready");
  const [a, b] = await pair();
  const c = createCarrier({ socket: a, dialled: true, take: () => "no" });
  b.destroy();
  await assert.rejects(c.ready, /closed|ECONNRESET/);
});

test("an end that asks for stream after stream and reads no answer is let go, and one that takes the other's numbers is refused", async () => {
  /** @type {string[]} */
  const why = [];
  const { far, sockets } = await line({ far: { take: () => "no".repeat(400), onGone: (/** @type {string} */ w) => why.push(w) } });
  /** A frame as the dialling end writes one. @param {number} kind @param {number} id @param {string} body */
  const frame = (kind, id, body) => {
    const b = Buffer.alloc(9 + body.length);
    b.writeUInt32BE(5 + body.length, 0);
    b[4] = kind;
    b.writeUInt32BE(id, 5);
    b.write(body, 9);
    return b;
  };
  /** What the far end says back to the near one. */
  let back = Buffer.alloc(0);
  sockets[0].removeAllListeners("data").on("data", (b) => (back = Buffer.concat([back, b])));
  sockets[0].write(frame(1, 2, "{}"));
  await until(() => back.includes("that number is this end's to give"), "refused");
  sockets[0].removeAllListeners("data").pause();
  const many = Buffer.concat(Array.from({ length: 2000 }, (_, i) => frame(1, 2 * i + 101, "{}")));
  const flood = setInterval(() => sockets[0].write(many), 1);
  await until(() => far.over, "let go");
  clearInterval(flood);
  assert.deepEqual(why, ["the other end reads nothing of what it asks for"]);
});
