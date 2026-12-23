// @ts-check
// A page's calls that may take long, carried by its WebSocket (http/admin/run-socket.js). A browser gives a page six HTTP/1.1
// connections to this host, shared by every window of the app, and a call holds one until its answer ends: a message's
// turn as long as the turn runs, a compaction as long as its model writes. With six of them under way every other
// request — the transcript of the chat just clicked among them — waits in the browser. A WebSocket counts against none.
//
// A carried call is a request like any other: written on a connection made in this process to the same door the
// socket came in at, so the door's own guards say who asks and what they may, and each route reads and answers it as it
// does the browser's. It is the socket's caller's by what the browser sent as the socket opened — its cookies, its
// origin, what a proxy added — on a connection that says the socket's own addresses; the page adds only the headers its
// scripts set.
import http from "node:http";
import { duplexPair } from "node:stream";

/** What the socket's own request said of itself or of its connection, no word of a call's. */
const SOCKETS_OWN = /^(?:connection|keep-alive|upgrade|te|trailer|expect|transfer-encoding|content-(?:length|type)|accept(?:-encoding)?|sec-websocket-.*)$/;
/** What a page's script says in a call: its body's type, its keys, Filament's own headers. */
const PAGES = /^(?:content-type|accept|x-api-key|x-filament-[a-z-]+)$/;
/** What an answer says of its connection, and a cookie, which no script can keep. */
const ANSWERS_OWN = /^(?:connection|keep-alive|transfer-encoding|content-length|set-cookie)$/;
/** What of a connection the guards and the records read (http/guards.js). */
const ADDRESSES = ["remoteAddress", "remotePort", "remoteFamily", "localAddress", "localPort", "encrypted"];

/** The server that reads a door's carried calls: it listens nowhere. @type {WeakMap<http.RequestListener, http.Server>} */
const readers = new WeakMap();
/** @param {http.RequestListener} door */
function readerOf(door) {
  let s = readers.get(door);
  if (!s) readers.set(door, (s = http.createServer(door)));
  return s;
}

/**
 * What the socket's request said, as its browser sent it: read before a guard takes the owner's session out of it
 * (guards.js `ownerOf`). @param {http.IncomingMessage} req @returns {Record<string, string>}
 */
export function openedWith(req) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i].toLowerCase();
    if (SOCKETS_OWN.test(name)) continue;
    out[name] = name in out ? `${out[name]}${name === "cookie" ? "; " : ", "}${req.rawHeaders[i + 1]}` : req.rawHeaders[i + 1];
  }
  return out;
}

/**
 * @typedef {object} CallEars  what a carried call's answer is handed to, until one of the last two
 * @property {(status: number, headers: Record<string, string>) => void} head
 * @property {(text: string) => Promise<void> | null} text  the next piece of the body; a promise where the page must take what it has first
 * @property {() => void} end
 * @property {() => void} cut  the answer ended before its end, or none came
 */

/**
 * Ask a door a call of the page's. → its stop, as the browser hanging up.
 * @param {http.RequestListener} door
 * @param {{ socket: import("node:stream").Duplex, opened: Record<string, string> }} from  the page's socket, and what opened it
 * @param {{ method: string, path: string, headers: Record<string, string>, body: string | null }} call
 * @param {CallEars} ears
 * @returns {() => void}
 */
export function carryCall(door, { socket, opened }, { method, path, headers, body }, ears) {
  const [near, far] = duplexPair();
  // The door cut its answer off: its side's end says nothing to the other by itself.
  far.on("close", () => void (far.writableFinished || near.destroy(new Error("the answer was cut off"))));
  for (const name of ADDRESSES) Object.defineProperty(far, name, { value: /** @type {any} */ (socket)[name] });
  for (const side of [near, far]) side.on("error", () => {});
  /** @type {Record<string, string>} */
  const said = { ...opened };
  for (const [name, value] of Object.entries(headers)) if (PAGES.test(name.toLowerCase())) said[name.toLowerCase()] = String(value);
  let over = false;
  const hangUp = () => {
    near.destroy();
    far.destroy();
  };
  /** @param {(() => void) | null} say */
  const done = (say) => {
    if (over) return;
    over = true;
    hangUp();
    say?.();
  };
  readerOf(door).emit("connection", far);
  const req = http.request({ createConnection: () => near, method, path, headers: { ...said, ...(body === null ? {} : { "content-length": String(Buffer.byteLength(body)) }) } });
  req.on("error", () => done(ears.cut));
  req.on("response", (res) => {
    if (over) return;
    /** @type {Record<string, string>} */
    const answered = {};
    for (const [name, value] of Object.entries(res.headers)) if (!ANSWERS_OWN.test(name)) answered[name] = String(value);
    ears.head(res.statusCode || 502, answered);
    res.setEncoding("utf8");
    res.on("data", (/** @type {string} */ text) => {
      if (over) return;
      const room = ears.text(text);
      if (!room) return;
      res.pause();
      void room.then(() => void (over || res.resume()));
    });
    res.on("end", () => done(ears.end));
    res.on("error", () => done(ears.cut));
    res.on("close", () => done(ears.cut));
  });
  req.end(body ?? undefined);
  return () => done(null);
}
