// @ts-check
// The process that listens where anyone on the internet may knock (services/link/door.js starts it, 12-25). It ends TLS
// and looks at the caller's key, and nothing else: one of the person's machines is handed on to Filament over the pipe
// between the two, and anyone else is hung up on, having been told nothing but a certificate that names no one. What a
// stranger can make fail or slow down here is this process alone, which Filament starts again: never Filament, its
// chats, or a turn that runs. It holds no secret but the key it answers with, the door's alone,
// and reads and writes no file.
import { Socket } from "node:net";
import { constants } from "node:crypto";
import tls from "node:tls";
import { createCarrier } from "./carrier.js";
import { DOOR_LIMITS as L, keyOfPeer } from "./door-rules.js";

const pipe = new Socket({ fd: 4, readable: true, writable: true });
// Filament is gone, or lets this one go: there is nothing to listen for.
const inner = createCarrier({ socket: pipe, dialled: false, take: () => "this end opens the streams", onGone: () => process.exit(0), pingMs: 60_000, deadMs: Infinity });

/** The keys of the machines let in. @type {Set<string>} */
let keys = new Set();
/** The connections let in, by their key. @type {Map<tls.TLSSocket, string>} */
const held = new Map();
/** Handshakes under way, in all and by address. */
let under = 0;
/** @type {Map<string, number>} */
const underBy = new Map();
/** How many more each address may begin now, and all of them, filled again with time. @type {Map<string, { left: number, at: number }>} */
const allowed = new Map();
const everyone = { left: L.all, at: Date.now() };
/** What ends a handshake's count, by where it comes from. @type {Map<string, () => void>} */
const counted = new Map();
/** @param {{ remoteAddress?: string, remotePort?: number }} c */
const from = (c) => `${c.remoteAddress} ${c.remotePort}`;
/** @param {{ left: number, at: number }} a @param {number} most */
const spend = (a, most) => {
  const t = Date.now();
  a.left = Math.min(most, a.left + ((t - a.at) / 60_000) * most);
  a.at = t;
  if (a.left < 1) return false;
  a.left -= 1;
  return true;
};
setInterval(() => {
  const t = Date.now();
  for (const [ip, a] of allowed) if (t - a.at > 60_000) allowed.delete(ip);
}, 60_000).unref();

/** @param {Record<string, unknown>} m */
const say = (m) => void process.send?.(m);

/** @type {tls.Server | null} */
let server = null;

/** @param {{ key: string, cert: string, port: number, host: string }} o */
function listen({ key, cert, port, host }) {
  const s = tls.createServer({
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
  s.on("connection", (/** @type {Socket} */ c) => {
    const ip = c.remoteAddress ?? "";
    let by = allowed.get(ip);
    if (!by) {
      if (allowed.size >= L.addresses) return void c.destroy();
      allowed.set(ip, (by = { left: L.each, at: Date.now() }));
    }
    if (under >= L.under || (underBy.get(ip) ?? 0) >= L.underEach || !spend(by, L.each) || !spend(everyone, L.all)) return void c.destroy();
    under++;
    underBy.set(ip, (underBy.get(ip) ?? 0) + 1);
    const who = from(c);
    const done = () => {
      if (!counted.delete(who)) return;
      under--;
      const n = (underBy.get(ip) ?? 1) - 1;
      if (n) underBy.set(ip, n);
      else underBy.delete(ip);
    };
    counted.set(who, done);
    c.once("close", done);
    c.on("error", () => {});
  });
  s.on("tlsClientError", () => {});
  s.on("secureConnection", (c) => {
    c.on("error", () => {});
    counted.get(from(c))?.();
    const theirs = c.isSessionReused() || c.getProtocol() !== "TLSv1.3" ? "" : keyOfPeer(c);
    if (!theirs || !keys.has(theirs) || held.size >= L.held) return void c.destroy();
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
  s.once("error", (/** @type {any} */ e) => say({ failed: e?.code === "EADDRINUSE" ? "in use" : String(e?.code || e?.message || e) }));
  s.listen(port, host, () => {
    s.on("error", () => {});
    say({ listening: /** @type {import("node:net").AddressInfo} */ (s.address()).port });
  });
  server = s;
}

process.on("message", (/** @type {any} */ m) => {
  if (Array.isArray(m?.keys)) {
    keys = new Set(m.keys);
    // One that is the person's no more is hung up on.
    for (const [c, k] of held) if (!keys.has(k)) c.destroy();
  }
  if (m?.listen && !server) listen(m.listen);
});
process.on("disconnect", () => process.exit(0));
say({ ready: true });
