// @ts-check
// Many streams over one connection between two of the person's machines (the way in from anywhere, 12-25), either end
// opening them: services/streams.js over a stream of bytes, each frame behind its length. A connection that crosses home
// routers goes silent with no word when one of them forgets it, or the laptop at its end sleeps or changes networks: each
// end says it is there every few seconds, and one not heard for a while is over. A stream may say more than its bytes as
// it opens: a small record of words (`said`), read by the end that takes it.
import { CLOSE, FAILED, OPEN, OPENED, PIECE, REFUSED, createMux, frameOf, tunnelError } from "../streams.js";

/** The first thing each end says, once it takes the other; what this one speaks. */
const HELLO = 16;
const PING = 17;
export const LINK_WIRE = 1;
/** How often an end says it is there, and how long it is not heard before it is over. */
export const PING_MS = 5000;
export const DEAD_MS = 16_000;
/** What one stream may have on its way: a home's upload to the other side of the world, a fifth of a second away, is kept full by it. */
const WINDOW = 2 * 1024 * 1024;
/** The streams one connection holds: a window's pages, its sockets, and a copy's. */
const STREAMS_MOST = 256;
/** The most of a frame: a piece and its head, or a stream's words. */
const FRAME_MOST = PIECE + 1024;
const SAID_MOST = 1024;
/** What may wait to be written: far more than a slow way ever holds up, as a stream's pieces wait for room. Past it, the other end asks and asks and reads nothing. */
const WAITS_MOST = 4 * 1024 * 1024;

/** What a stream says of itself as it opens. @typedef {Record<string, string | number>} Said */
/** @typedef {import("../streams.js").TunnelStream} Stream */
/**
 * What the end that is asked for a stream says: what takes it, or why not, in words.
 * @typedef {(said: Said) => ((s: Stream) => void) | string} Take
 */

/** @param {Buffer} body @returns {Said | null} */
const readSaid = (body) => {
  try {
    const j = body.length > SAID_MOST ? null : JSON.parse(body.toString("utf8"));
    return j && typeof j === "object" && !Array.isArray(j) && Object.values(j).every((v) => typeof v === "string" || typeof v === "number") ? j : null;
  } catch {
    return null;
  }
};

/**
 * One end of a connection. The end that dialled it (`dialled`) counts nothing until the other says it takes it: over TLS
 * 1.3 a caller turned away hears so only after its own handshake is done.
 * @param {{ socket: import("node:stream").Duplex, dialled: boolean, take: Take, onGone?: (why: string) => void, pingMs?: number, deadMs?: number, now?: () => number }} o
 */
export function createCarrier({ socket, dialled, take, onGone = () => {}, pingMs = PING_MS, deadMs = DEAD_MS, now = () => Date.now() }) {
  let over = "";
  let heardAt = now();
  /** @type {() => void} */
  let isReady = () => {};
  /** @type {(e: Error) => void} */
  let isNot = () => {};
  /** Taken by the other end. @type {Promise<void>} */
  const ready = new Promise((resolve, reject) => {
    isReady = resolve;
    isNot = reject;
  });
  ready.catch(() => {});
  let taken = false;

  /** @param {Buffer} frame */
  const write = (frame) => {
    if (over || socket.destroyed || socket.writableEnded) return;
    const head = Buffer.allocUnsafe(4);
    head.writeUInt32BE(frame.length, 0);
    socket.cork();
    socket.write(head);
    socket.write(frame);
    socket.uncork();
    if (socket.writableLength > WAITS_MOST) end("the other end reads nothing of what it asks for");
  };
  /** @param {string} why */
  const end = (why) => {
    if (over) return;
    over = why || "the connection ended";
    clearInterval(beat);
    mux.close(over);
    socket.destroy();
    isNot(new Error(over));
    onGone(over);
  };
  const mux = createMux({
    send: write,
    window: WINDOW,
    maxStreams: STREAMS_MOST,
    first: dialled ? 1 : 2,
    step: 2,
    room: () => !socket.writableNeedDrain,
    onOpen: (id, body) => {
      const said = readSaid(body);
      const by = said ? take(said) : "it opened a stream with no words this end reads";
      if (typeof by === "string") return mux.refuse(id, REFUSED, by);
      const s = mux.accept(id);
      s.on("error", () => {});
      s.opened = true;
      s.joined = true;
      write(frameOf(OPENED, id));
      try {
        by(s);
      } catch (/** @type {any} */ e) {
        s.destroy(tunnelError(FAILED, String(e?.message || e)));
      }
    },
  });

  /** What came and is no whole frame yet. @type {Buffer} */
  let rest = Buffer.alloc(0);
  socket.on("data", (/** @type {Buffer} */ b) => {
    heardAt = now();
    rest = rest.length ? Buffer.concat([rest, b]) : b;
    let at = 0;
    while (!over && rest.length - at >= 4) {
      const size = rest.readUInt32BE(at);
      if (size < 5 || size > FRAME_MOST) return end("the other end said what this one does not read");
      if (rest.length - at - 4 < size) break;
      const frame = rest.subarray(at + 4, at + 4 + size);
      at += 4 + size;
      if (frame[0] === HELLO) {
        const wire = frame.readUInt32BE(1);
        if (wire !== LINK_WIRE) return end(`the Filament there speaks another version of this (${wire}): update the older of the two`);
        taken = true;
        isReady();
      } else if (!taken) return end("the other end spoke before it said who it is");
      else if (frame[0] >= OPEN && frame[0] <= CLOSE) mux.take(frame);
    }
    rest = at ? rest.subarray(at) : rest;
  });
  socket.on("drain", () => mux.drained());
  socket.on("error", (/** @type {any} */ e) => end(String(e?.code || e?.message || e)));
  socket.on("end", () => end("the other end closed it"));
  socket.on("close", () => end("the connection closed"));
  const beat = setInterval(() => {
    if (now() - heardAt > deadMs) return end(`not heard for ${Math.round(deadMs / 1000)} seconds`);
    write(frameOf(PING, 0));
  }, pingMs);
  beat.unref?.();
  write(frameOf(HELLO, LINK_WIRE));

  return {
    /** Once the other end took it; fails with why it did not. */
    ready,
    /** Why it is over, "" while it stands. */
    get over() {
      return over;
    },
    /** The streams open now. */
    get streams() {
      return mux.size;
    },
    /** A stream opened: what is written goes at once, and fails where the other end does not take it. @param {Said} said @returns {Stream} */
    open(said) {
      const s = over ? null : mux.open(Buffer.from(JSON.stringify(said), "utf8"));
      if (!s) throw tunnelError(over ? FAILED : REFUSED, over || `${STREAMS_MOST} streams are open there already: another opens as one closes`);
      s.joined = true;
      // Its close says the same to whoever reads it: a connection that goes must not take Filament down with it.
      s.on("error", () => {});
      return s;
    },
    /** @param {string} why */
    close: (why) => end(why),
  };
}

/** @typedef {ReturnType<typeof createCarrier>} Carrier */
