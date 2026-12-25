// @ts-check
// The process that listens where anyone on the internet may knock (services/link/door.js starts it, 12-25). It ends TLS
// and looks at the caller's key, and nothing else: one of the person's machines is handed on to Filament over the pipe
// between the two, and anyone else is hung up on, having been told nothing at all (knock.js). What a stranger can make
// fail or slow down here is this process alone, which Filament starts again: never Filament, its chats, or a turn that
// runs. It holds the door's own key and secret, nothing that speaks for this machine anywhere else, and reads and
// writes no file.
import { Socket, createServer } from "node:net";
import { constants } from "node:crypto";
import tls from "node:tls";
import { createCarrier } from "./carrier.js";
import { DOOR_LIMITS as L, keyOfPeer } from "./door-rules.js";
import { answer } from "./knock.js";

const pipe = new Socket({ fd: 4, readable: true, writable: true });
// Filament is gone, or lets this one go: there is nothing to listen for.
const inner = createCarrier({ socket: pipe, dialled: false, take: () => "this end opens the streams", onGone: () => process.exit(0), pingMs: 60_000, deadMs: Infinity });

/** The keys of the machines let in. @type {Set<string>} */
let keys = new Set();
/** The connections let in, by their key. @type {Map<tls.TLSSocket, string>} */
const held = new Map();
/** Those that have not shown they know the secret, the first to come first, with where each calls from. @type {Map<Socket, string>} */
const strangers = new Map();
/** Those that have, and shake hands, by where each calls from. @type {Map<string, Socket>} */
const shaking = new Map();
/** The calls answered. @type {Set<string>} */
const heard = new Set();
/** @param {{ remoteAddress?: string, remotePort?: number }} c */
const from = (c) => `${c.remoteAddress} ${c.remotePort}`;
/** A place made where so many are taken: the first to come goes, never the one that comes now. @template T @param {T[]} all @param {number} most @param {(first: T) => void} go */
const placeIn = (all, most, go) => all.slice(0, Math.max(0, all.length - most + 1)).forEach(go);

/** @param {Record<string, unknown>} m */
const say = (m) => void process.send?.(m);

let listening = false;

/** @param {{ key: string, cert: string, secret: string, port: number, host: string }} o */
function listen({ key, cert, secret, port, host }) {
  // It listens nowhere itself: a connection comes to it once its caller has shown it knows the secret.
  const inside = tls.createServer({
    key,
    cert,
    minVersion: "TLSv1.3",
    maxVersion: "TLSv1.3",
    // Each connection proves its key anew: none goes on from one before it.
    secureOptions: constants.SSL_OP_NO_TICKET,
    sessionTimeout: 1,
    requestCert: true,
    // No authority signed these: the key itself is looked at below.
    rejectUnauthorized: false,
    handshakeTimeout: L.handshakeMs,
  });
  inside.on("tlsClientError", () => {});
  inside.on("secureConnection", (c) => {
    c.on("error", () => {});
    shaking.delete(from(c));
    const theirs = c.isSessionReused() || c.getProtocol() !== "TLSv1.3" ? "" : keyOfPeer(c);
    if (!theirs || !keys.has(theirs)) return void c.destroy();
    placeIn([...held].filter(([, k]) => k === theirs), L.held, ([first]) => void (held.delete(first), first.destroy()));
    held.set(c, theirs);
    c.once("close", () => held.delete(c));
    c.setNoDelay(true);
    c.setKeepAlive(true, 30_000);
    /** @type {import("./carrier.js").Stream} */
    let on;
    try {
      on = inner.open({ key: theirs, address: c.remoteAddress ?? "", port: c.remotePort ?? 0 });
    } catch {
      return void c.destroy();
    }
    c.pipe(on);
    on.pipe(c);
    c.once("close", () => on.destroy());
    on.once("close", () => c.destroy());
  });
  const s = createServer((c) => {
    c.on("error", () => {});
    const ip = c.remoteAddress ?? "";
    const who = from(c);
    /** @param {Socket} first */
    const go = (first) => void (strangers.delete(first), first.destroy());
    placeIn([...strangers].flatMap(([x, at]) => (at === ip ? [x] : [])), L.each, go);
    placeIn([...strangers.keys()], L.strangers, go);
    strangers.set(c, ip);
    c.once("close", () => {
      strangers.delete(c);
      if (shaking.get(who) === c) shaking.delete(who);
    });
    void answer(c, secret, heard, L.knockMs).then((knows) => {
      strangers.delete(c);
      if (!knows || c.destroyed) return void c.destroy();
      /** @param {[string, Socket]} first */
      const drop = ([at, first]) => void (shaking.delete(at), first.destroy());
      placeIn([...shaking].filter(([at]) => at.startsWith(`${ip} `)), L.shakingEach, drop);
      placeIn([...shaking], L.shaking, drop);
      shaking.set(who, c);
      inside.emit("connection", c);
    });
  });
  s.once("error", (/** @type {any} */ e) => say({ failed: e?.code === "EADDRINUSE" ? "in use" : String(e?.code || e?.message || e) }));
  s.listen(port, host, () => {
    s.on("error", () => {});
    say({ listening: /** @type {import("node:net").AddressInfo} */ (s.address()).port });
  });
}

process.on("message", (/** @type {any} */ m) => {
  if (Array.isArray(m?.keys)) {
    keys = new Set(m.keys);
    // One that is the person's no more is hung up on.
    for (const [c, k] of held) if (!keys.has(k)) c.destroy();
  }
  if (m?.listen && !listening) {
    listening = true;
    listen(m.listen);
  }
});
process.on("disconnect", () => process.exit(0));
say({ ready: true });
