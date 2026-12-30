// @ts-check
// This machine's localhost in a viewer's app (b-tunnel, the owner's design of 11-08): the agent here builds a web app and
// runs its dev server on localhost:5173, and its page in the developer's app — on another computer — opens
// http://localhost:5173 and loads it from here, believing itself on localhost: its cookies, its CORS, its OAuth
// redirects, its dev server's WebSocket alike. The app's profile for this machine sends its loopback to a proxy of the
// app's own (desktop/lib/tunnel.js), whose connections come here as streams over the viewer's link — the socket its
// pages are driven over (admin/browser.js), so a stream is that link's: the same full device, its revoke and its pings,
// gone as it goes. A stream is opened to this machine's loopback alone (127.x, ::1, a localhost name), never another
// host, and never at a port this Filament listens on (server.js `ownPlaces`): a connection there lands as this machine's
// own caller, the developer, admin of everything. A link that is no full device's viewer's carries none.
// The app opens a second link for its streams alone (`STREAMS_PATH`), which holds no chat's pages: a link to this
// machine's localhost pressed in its page over there opens in that computer's own browser (desktop/lib/near-ports.js).
//
// The streams (services/streams.js) ride the socket's binary messages, each a frame. The app opens them, and an OPEN says
// where: port (u16), host (u8: 0 a localhost name, 4 an IPv4 address of 127/8 and its 4 bytes, 6 ::1).
import net from "node:net";
import { FAILED, MAX_STREAMS, OPENED, REFUSED, WINDOW, createMux, frameOf, join, tunnelError } from "../../services/streams.js";

/** The path of a link that carries streams alone (admin/browser.js `browserUpgrade`). */
export const STREAMS_PATH = "/api/tunnel";
/** A localhost name, an IPv4 address of 127/8, ::1: the host an OPEN names. */
export const HOST_NAME = 0;
export const HOST_V4 = 4;
export const HOST_V6 = 6;

/**
 * A host on loopback as an OPEN names it — a localhost name, an IPv4 address of 127/8 (IPv6's way of writing one too),
 * ::1 — or null for any other. @param {string} hostname  as a URL or a CONNECT writes it
 * @returns {{ kind: number, v4?: number[] } | null}
 */
export function loopbackOf(hostname) {
  let h = String(hostname ?? "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
  if (hex) {
    const [a, b] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
    h = `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  h = h.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
  if (h === "localhost" || h.endsWith(".localhost")) return { kind: HOST_NAME };
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const n = v4.slice(1).map(Number);
    return n[0] === 127 && n.every((x) => x <= 255) ? { kind: HOST_V4, v4: n } : null;
  }
  return h === "::1" ? { kind: HOST_V6 } : null;
}

/** An OPEN's body. @param {number} port @param {{ kind: number, v4?: number[] }} at */
export function openBody(port, at) {
  return Buffer.from([port >> 8, port & 255, at.kind, ...(at.kind === HOST_V4 ? at.v4 ?? [] : [])]);
}

/**
 * What an OPEN asks: its port and the addresses it is tried at, in order — a localhost name at 127.0.0.1, then ::1 (a
 * dev server listens on either) —, or why it is no OPEN this end takes.
 * @param {Buffer} body @returns {{ port: number, addresses: string[], said: string } | { refused: string }}
 */
export function readOpen(body) {
  if (body.length < 3) return { refused: "the stream named no port" };
  const port = body.readUInt16BE(0);
  const kind = body[2];
  if (kind === HOST_NAME) return { port, addresses: ["127.0.0.1", "::1"], said: `localhost:${port}` };
  if (kind === HOST_V6) return { port, addresses: ["::1"], said: `[::1]:${port}` };
  if (kind === HOST_V4 && body.length >= 7 && body[3] === 127) {
    const at = [...body.subarray(3, 7)].join(".");
    return { port, addresses: [at], said: `${at}:${port}` };
  }
  return { refused: "the stream named a host that is no loopback's" };
}

/**
 * This machine's end of a link's streams: each OPEN a connection to its loopback at the port, the words said back where
 * it is refused — a link no full device's viewer holds (`viewer` null), a host that is no loopback's, a port this
 * Filament listens on — or nothing answers there. `close` as the link goes: every stream ends.
 * @param {{ send: (b: Buffer) => void, viewer: boolean, places: () => { ports: number[] }, name?: () => string,
 *   connect?: (o: net.NetConnectOpts) => net.Socket, window?: number, maxStreams?: number }} o
 */
export function tunnelEnd({ send, viewer, places, name = () => "this machine", connect = net.connect, window = WINDOW, maxStreams = MAX_STREAMS }) {
  /** @param {number} id @param {Buffer} body */
  const onOpen = (id, body) => {
    const here = name() || "this machine";
    if (!viewer) return mux.refuse(id, REFUSED, `Only the desktop app of a full device that views ${here} carries pages to its localhost.`);
    const at = readOpen(body);
    if ("refused" in at) return mux.refuse(id, REFUSED, `The tunnel to ${here} carries its own localhost alone (localhost, 127.x, ::1): ${at.refused}.`);
    let own = true;
    try {
      own = places().ports.includes(at.port) || at.port === 0;
    } catch {}
    if (own) return mux.refuse(id, REFUSED, `${at.said} is where ${here}'s Filament is reached: its API acts for the developer, so no page reaches it.`);
    const s = mux.accept(id);
    // Its failure is told to the other end as it closes (`_destroy`); nothing more listens for it here.
    s.on("error", () => {});
    /** @param {number} i */
    const dial = (i) => {
      // Half open as the page's own end is: a server's end reaches the page, and what the page still sends reaches it.
      const sock = connect({ host: at.addresses[i], port: at.port, allowHalfOpen: true });
      sock.setNoDelay?.(true);
      let up = false;
      const gone = () => void sock.destroy();
      s.once("close", gone);
      sock.once("connect", () => {
        up = true;
        if (s.destroyed) return void sock.destroy();
        mux.send(frameOf(OPENED, id));
        // Open at both ends now: a CLOSE that comes after ends it as a joined stream ends, never as one that never opened.
        s.opened = true;
        join(sock, s);
      });
      sock.once("error", (/** @type {any} */ e) => {
        if (up) return;
        s.off("close", gone);
        sock.destroy();
        if (s.destroyed) return;
        if (i + 1 < at.addresses.length) return dial(i + 1);
        s.destroy(tunnelError(FAILED, `Nothing on ${here} answers at ${at.said} (${String(e?.code || e?.message || e)}): is its server running there?`));
      });
    };
    dial(0);
  };
  const mux = createMux({ send, window, maxStreams, onOpen });
  return {
    take: mux.take,
    /** The link went: every stream ends. @param {string} [why] */
    close: (why = "the link went") => mux.close(why),
    /** The streams open now. */
    get streams() {
      return mux.size;
    },
  };
}

/**
 * Each link's end of the streams, for the browser host's socket (admin/browser.js): a full device's viewer's link
 * carries streams to this machine's loopback; any other link's are refused.
 * @param {{ places: () => { ports: number[] }, name?: () => string, connect?: (o: net.NetConnectOpts) => net.Socket, window?: number, maxStreams?: number }} o
 * @returns {(viewer: { scope?: string } | null, send: (b: Buffer) => void) => ReturnType<typeof tunnelEnd>}
 */
export const tunnelsFor = (o) => (viewer, send) => tunnelEnd({ ...o, send, viewer: viewer?.scope === "full" });
