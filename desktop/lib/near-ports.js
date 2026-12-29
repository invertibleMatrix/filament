// @ts-check
// A link to another machine's localhost, opened here: the agent there says "it runs at http://localhost:5173", and
// pressed in that machine's page in this app the address would lead to this computer's own port 5173, where nothing of
// it runs. So the app holds the port here — the same number where it is free, else another —, on this computer's
// loopback alone, and carries each connection to that machine's as a stream (src/http/admin/tunnel.js) over a link of
// its own, which holds no chat's browser: it stands whether or not that machine may use this app's browser, and only
// while something is open on it. That machine lets a full device alone in, and never at its Filament's own ports. The
// address is asked there before it opens, so a server that does not run is said in words. As a dev server's own port
// here would be, a port held so is open to every program on this computer while it is held. Plain Node (NA-D13).
import net from "node:net";
import { STREAMS_PATH, loopbackOf, openBody } from "../../src/http/admin/tunnel.js";
import { createMux, join } from "../../src/services/streams.js";
import { dialSocket } from "./pinned-socket.js";
import { FOR } from "./reach.js";

/** How long a machine's link stands with nothing open on it. */
export const LINK_IDLE_MS = 60_000;
/** How long a port is held here after the last connection to it closed: a page left open is loaded again after a while. */
export const PORT_IDLE_MS = 2 * 60 * 60_000;
/** How long something at a port here has to answer before the port is taken for free. */
const TAKEN_MS = 300;
/** The other ports tried where the same number is taken here. */
const TRIES = 5;

/**
 * An address on a machine's own localhost: where its page is asked, and the host it is opened at here. Null for any
 * other. `0.0.0.0` and `[::]`, as a server says it listens everywhere, are its localhost too; 127.0.0.1 is asked as the
 * name is, which tries it first, so the two are one port here.
 * @param {string} url
 * @returns {{ u: URL, port: number, at: { kind: number, v4?: number[] }, host: string } | null}
 */
export function localhostIn(url) {
  /** @type {URL} */
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const port = Number(u.port || (u.protocol === "https:" ? 443 : 80));
  if (u.hostname === "0.0.0.0" || u.hostname === "[::]") return { u, port, at: /** @type {any} */ (loopbackOf("localhost")), host: "localhost" };
  const at = loopbackOf(u.hostname);
  if (!at) return null;
  if (at.v4) return { u, port, at: at.v4.join(".") === "127.0.0.1" ? /** @type {any} */ (loopbackOf("localhost")) : at, host: "127.0.0.1" };
  return { u, port, at, host: u.hostname };
}

/**
 * Whether an address on this computer's loopback leads to the machine already: its page is reached here by a port of an
 * SSH tunnel's or a line's (`at`, the page's own address), and an artifact of its stands at that port too, a line's at
 * the next. @param {string} url @param {string | null} at
 */
export function leadsThere(url, at) {
  const [to, page] = [localhostIn(url), at ? localhostIn(at) : null];
  return !!to && !!page && (to.port === page.port || (page.u.protocol === "https:" && to.port === page.port + 1));
}

/** Whether something answers at a port of this computer's loopback, by either of its addresses. @param {number} port */
const taken = (port) =>
  Promise.all(
    ["127.0.0.1", "::1"].map(
      (host) =>
        new Promise((resolve) => {
          const s = net.connect({ host, port });
          const done = (/** @type {boolean} */ yes) => {
            clearTimeout(slow);
            s.destroy();
            resolve(yes);
          };
          const slow = setTimeout(done, TAKEN_MS, false);
          s.once("connect", () => done(true));
          s.once("error", () => done(false));
        }),
    ),
  ).then((x) => x.includes(true));

/** A server listening, or why it does not. @param {net.Server} server @param {number} port @param {string} host @returns {Promise<string>} "" once it listens */
const listen = (server, port, host) =>
  new Promise((resolve) => {
    const failed = (/** @type {any} */ e) => resolve(String(e?.code || e?.message || e));
    server.once("error", failed);
    server.listen({ port, host, exclusive: true }, () => {
      server.off("error", failed);
      resolve("");
    });
  });

/**
 * A port of this computer's loopback, held at both its addresses — a browser asks `localhost` at either —: `port` where
 * nothing answers there, else another. A system with no ::1 holds 127.0.0.1 alone.
 * @param {number} port @param {(sock: net.Socket) => void} onConnection @param {number[]} never  ports of this computer's Filament's own
 * @returns {Promise<{ port: number, v6: boolean, close: () => void }>}
 */
async function holdPort(port, onConnection, never) {
  let why = "";
  for (let i = 0; i <= TRIES; i++) {
    if (i === 0 && (never.includes(port) || (await taken(port)))) continue;
    const make = () => net.createServer({ allowHalfOpen: true }, onConnection);
    const [v4, v6] = [make(), make()];
    why = await listen(v4, i === 0 ? port : 0, "127.0.0.1");
    if (why) continue;
    const got = /** @type {net.AddressInfo} */ (v4.address()).port;
    const other = await listen(v6, got, "::1");
    // Another program's at ::1: `localhost` would lead there as often as here.
    if (other === "EADDRINUSE") {
      v4.close();
      why = other;
      continue;
    }
    for (const s of [v4, v6]) s.on("error", () => {});
    return { port: got, v6: !other, close: () => void (v4.close(), other || v6.close()) };
  }
  throw new Error(`This computer gave no port to open it at${why ? ` (${why})` : ""}.`);
}

/** A connection that comes to nothing answered in words where it speaks http, else closed. @param {net.Socket} sock @param {string} words */
function sayTo(sock, words) {
  const head = sock.read();
  if (!sock.writable || !/^[A-Z]+ \S+ HTTP\/1\.\d\r\n/.test(String(head ?? "").slice(0, 4096))) return void sock.destroy();
  sock.on("data", () => {});
  sock.end(`HTTP/1.1 502 Bad Gateway\r\ncontent-type: text/plain; charset=utf-8\r\ncontent-length: ${Buffer.byteLength(words)}\r\ncache-control: no-store\r\nconnection: close\r\n\r\n${words}`);
}

/**
 * @typedef {import("./machines.js").Machine} Machine
 * @typedef {{ mux: import("../../src/services/streams.js").Mux, close: () => void, idle: NodeJS.Timeout | null }} Link
 * @typedef {{ id: string, port: number, v6: boolean, close: () => void, socks: Set<net.Socket>, idle: NodeJS.Timeout | null }} Held
 */

/**
 * @param {{ machines: () => Machine[], reach: ReturnType<typeof import("./reach.js").createReach>,
 *   cookieOf: (partition: string, origin: string) => Promise<string>, never?: () => number[], dial?: typeof dialSocket,
 *   log?: (line: string) => void, linkIdleMs?: number, portIdleMs?: number }} o
 *   `never`: the ports this computer's Filament is reached at, held for no other machine even while it starts again
 */
export function createNearPorts({ machines, reach, cookieOf, never = () => [], dial = dialSocket, log = () => {}, linkIdleMs = LINK_IDLE_MS, portIdleMs = PORT_IDLE_MS }) {
  /** Each machine's link, once it stands or as it is made. @type {Map<string, Promise<Link>>} */
  const links = new Map();
  /** Each port held here, by its machine and the address there. @type {Map<string, Promise<Held>>} */
  const ports = new Map();
  const machineOf = (/** @type {string} */ id) => machines().find((m) => !m.local && !m.off && m.id === id) ?? null;

  /** @param {string} id @returns {Promise<Link>} */
  async function connect(id) {
    const m = machineOf(id);
    if (!m) throw new Error("This window holds no connection to that machine now.");
    const got = await reach(m, FOR.links);
    if ("words" in got) throw new Error(got.words);
    const cookie = await cookieOf(m.partition, got.origin);
    return new Promise((resolve, reject) => {
      /** @type {Link | null} */
      let link = null;
      const sock = dial({
        url: `${got.origin.replace(/^http/, "ws")}${STREAMS_PATH}`,
        headers: { cookie },
        pin: got.route.kind === "lan" ? String(/** @type {any} */ (got.route).fingerprint || "") : "",
        onOpen: () => {
          link = { mux: createMux({ send: (b) => sock.sendBinary(b) }), close: () => sock.close(), idle: null };
          resolve(link);
        },
        onBinary: (b) => link?.mux.take(b),
        onClose: ({ status, why }) => {
          if (link?.idle) clearTimeout(link.idle);
          link?.mux.close(`the link to ${m.name} went`);
          links.delete(id);
          // An older Filament knows no such link.
          reject(new Error(status === 404 ? `The Filament on ${m.name} is older than this app: update it, and links to its localhost open here.` : `${m.name} let this app's link to its localhost go: ${why}`));
        },
      });
    });
  }
  /** A machine's link, made where none stands. @param {string} id @returns {Promise<Link>} */
  const linkOf = (id) => {
    const had = links.get(id);
    if (had) return had;
    const made = connect(id);
    links.set(id, made);
    made.catch(() => links.get(id) === made && links.delete(id));
    return made;
  };

  /**
   * A stream open on a machine's loopback, once that machine has connected it; else thrown, its words why.
   * @param {string} id @param {Buffer} body
   */
  async function streamTo(id, body) {
    const link = await linkOf(id);
    if (link.idle) clearTimeout(link.idle);
    link.idle = null;
    const s = link.mux.open(body);
    if (!s) throw new Error("Too many connections to that machine are open already: another opens as one closes.");
    s.once("close", () => {
      if (link.mux.size || link.idle) return;
      link.idle = setTimeout(link.close, linkIdleMs);
      link.idle.unref?.();
    });
    await new Promise((resolve, reject) => {
      s.once("opened", () => resolve(undefined));
      s.once("error", reject);
      s.once("close", () => reject(new Error("It closed before it opened.")));
    });
    return s;
  }

  /** A connection to a port held here, carried to its machine. @param {string} id @param {Buffer} body @param {net.Socket} sock */
  async function carry(id, body, sock) {
    sock.on("error", () => {});
    sock.setNoDelay(true);
    try {
      const s = await streamTo(id, body);
      if (sock.destroyed) return void s.destroy();
      join(sock, s);
    } catch (/** @type {any} */ e) {
      sayTo(sock, String(e?.message || e));
    }
  }

  /** @param {string} key @param {string} id @param {number} port @param {Buffer} body @returns {Promise<Held>} */
  async function hold(key, id, port, body) {
    /** @type {Held} */
    const held = { id, port: 0, v6: false, close: () => {}, socks: new Set(), idle: null };
    const rest = () => {
      held.idle = setTimeout(() => drop(key), portIdleMs);
      held.idle.unref?.();
    };
    const got = await holdPort(
      port,
      (sock) => {
        if (held.idle) clearTimeout(held.idle);
        held.socks.add(sock);
        sock.on("close", () => {
          held.socks.delete(sock);
          if (!held.socks.size && ports.has(key)) rest();
        });
        void carry(id, body, sock);
      },
      never(),
    );
    Object.assign(held, got);
    rest();
    return held;
  }
  /** A port held no more, its connections closed. @param {string} key */
  const drop = (key) => {
    const p = ports.get(key);
    ports.delete(key);
    p?.then(
      (h) => {
        if (h.idle) clearTimeout(h.idle);
        h.close();
        for (const s of h.socks) s.destroy();
      },
      () => {},
    );
  };
  /** @param {(id: string) => boolean} which */
  const dropAll = (which) => {
    for (const key of [...ports.keys()]) if (which(key.split(" ")[0])) drop(key);
    for (const [id, l] of [...links]) {
      if (!which(id)) continue;
      links.delete(id);
      l.then((x) => x.close(), () => {});
    }
  };

  return {
    /**
     * An address on a machine's localhost, as this computer's browser opens it: that machine asked first whether anything
     * answers there, then the port held here. Else why not, in words.
     * @param {string} id @param {string} url @returns {Promise<{ url: string } | { words: string }>}
     */
    async open(id, url) {
      const there = localhostIn(url);
      if (!there) return { url };
      const body = openBody(there.port, there.at);
      const key = `${id} ${body.toString("hex")}`;
      try {
        (await streamTo(id, body)).destroy();
        let held = ports.get(key);
        if (!held) {
          held = hold(key, id, there.port, body);
          ports.set(key, held);
          held.then(
            (h) => log(`machines: ${machineOf(id)?.name ?? id}'s localhost:${there.port} is this computer's localhost:${h.port}`),
            () => ports.get(key) === held && ports.delete(key),
          );
        }
        const h = await held;
        const out = new URL(there.u);
        out.hostname = there.host === "[::1]" && !h.v6 ? "127.0.0.1" : there.host;
        out.port = String(h.port);
        return { url: out.href };
      } catch (/** @type {any} */ e) {
        return { words: String(e?.message || e) };
      }
    },
    /** The machines read again: one removed or disconnected in this window holds no port here, and no link. */
    sync: () => dropAll((id) => !machineOf(id)),
    /** The app quits. */
    destroy: () => dropAll(() => true),
  };
}
