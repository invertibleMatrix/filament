// @ts-check
// Many streams over one connection, for whatever carries their frames: another machine's localhost over the app's socket
// (http/admin/tunnel.js), and one of the person's machines at another over their line (services/link/carrier.js).
//
// A frame is its kind (u8), its stream's id (u32) and its body.
//   OPEN    what the one that opens it says of it
//   OPENED  the other end took it
//   DATA    bytes, PIECE at the most, within what the other end granted
//   CREDIT  n (u32): n more bytes may come
//   END     no more bytes from this end
//   CLOSE   code (u8: DONE, REFUSED, FAILED), words: the stream is over, and why
// Each end may send a stream WINDOW bytes past what the other has granted, and grants as it hands bytes on: a big
// download waits on its reader instead of gathering at either end. A connection holds MAX_STREAMS at once.
import { Duplex } from "node:stream";

export const OPEN = 1;
export const OPENED = 2;
export const DATA = 3;
export const CREDIT = 4;
export const END = 5;
export const CLOSE = 6;
/** How a stream ended: by its ends' choice, refused by this machine's rules, or failed on the way. */
export const DONE = 0;
export const REFUSED = 1;
export const FAILED = 2;
/** The bytes an end may send a stream past what the other end has granted. */
export const WINDOW = 256 * 1024;
/** The most one DATA frame carries: the connection's other messages wait behind no more. */
export const PIECE = 32 * 1024;
/** The streams one connection holds at once. */
export const MAX_STREAMS = 64;

/** A frame. @param {number} kind @param {number} id @param {Buffer} [body] */
export function frameOf(kind, id, body) {
  const b = Buffer.allocUnsafe(5 + (body?.length ?? 0));
  b[0] = kind;
  b.writeUInt32BE(id >>> 0, 1);
  body?.copy(b, 5);
  return b;
}

/** A CLOSE's body. @param {number} code @param {string} words */
const closeBody = (code, words) => Buffer.concat([Buffer.from([code]), Buffer.from(String(words || "").slice(0, 1000), "utf8")]);
/** @param {number} n */
const u32 = (n) => {
  const b = Buffer.allocUnsafe(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
};

/** A stream's end in words, its code with it. @param {number} code @param {string} words */
export const tunnelError = (code, words) => Object.assign(new Error(words), { tunnel: code });

/**
 * A stream of a link's, as a Duplex: what is written goes to the other end, within the credit it granted; what the
 * other end sends is read, and granted back as it is read on — held back while the reader is full.
 */
export class TunnelStream extends Duplex {
  /** @param {Mux} mux @param {number} id @param {number} window */
  constructor(mux, id, window) {
    super({ readableHighWaterMark: 2 * PIECE, writableHighWaterMark: 2 * PIECE });
    this.mux = mux;
    this.id = id;
    this.window = window;
    /** What this end may still send. */
    this.credit = window;
    /** What the other end sent and was not granted back yet. */
    this.unread = 0;
    /** Of it, read on and held back while the reader was full: granted as it asks for more. */
    this.owed = 0;
    /** A write waiting on credit. @type {{ chunk: Buffer, at: number, done: () => void } | null} */
    this.pending = null;
    /** The other end has closed it: nothing more goes there. */
    this.peerClosed = false;
    /** The other end sent its END. */
    this.eof = false;
    /** Its bytes have a reader: a socket joined to it, or a request over it. */
    this.joined = false;
    /** The other end connected it. */
    this.opened = false;
  }
  /** @param {Buffer} chunk @param {BufferEncoding} _enc @param {() => void} done */
  _write(chunk, _enc, done) {
    if (this.peerClosed) return done();
    this.pending = { chunk, at: 0, done };
    this.pump();
  }
  /** The waiting write sent, as far as the credit and the connection's room go. */
  pump() {
    while (this.mux.room() && this.piece());
  }
  /** One piece of the waiting write sent, and the write done with its last. → whether one went */
  piece() {
    const p = this.pending;
    const n = p ? Math.min(this.credit, PIECE, p.chunk.length - p.at) : 0;
    if (!p || (n <= 0 && p.chunk.length)) return false;
    if (n) this.mux.send(frameOf(DATA, this.id, p.chunk.subarray(p.at, p.at + n)));
    p.at += n;
    this.credit -= n;
    if (p.at >= p.chunk.length) {
      this.pending = null;
      p.done();
    }
    return true;
  }
  /** @param {(e?: Error | null) => void} done */
  _final(done) {
    if (!this.peerClosed) this.mux.send(frameOf(END, this.id));
    done();
  }
  _read() {
    if (!this.owed) return;
    const n = this.owed;
    this.owed = 0;
    this.grant(n);
  }
  /** @param {number} n */
  grant(n) {
    this.unread -= n;
    if (!this.peerClosed) this.mux.send(frameOf(CREDIT, this.id, u32(n)));
  }
  /** @param {Error | null} err @param {(e?: Error | null) => void} done */
  _destroy(err, done) {
    this.mux.forget(this);
    this.pending = null;
    if (!this.peerClosed) {
      this.peerClosed = true;
      const code = err ? Number(/** @type {any} */ (err).tunnel ?? FAILED) : DONE;
      this.mux.send(frameOf(CLOSE, this.id, closeBody(code, err ? err.message : "")));
    }
    done(err);
  }
  /** The other end's bytes. @param {Buffer} buf */
  hearData(buf) {
    if (this.eof || this.destroyed) return;
    if (this.unread + buf.length > this.window) return void this.destroy(tunnelError(FAILED, "the other end sent past the window it was granted"));
    this.unread += buf.length;
    if (this.push(buf)) this.grant(buf.length);
    else this.owed += buf.length;
  }
  /** @param {number} n */
  hearCredit(n) {
    this.credit += n;
    this.pump();
  }
  hearEnd() {
    if (this.eof) return;
    this.eof = true;
    this.push(null);
  }
  /** @param {number} code @param {string} words */
  hearClose(code, words) {
    this.peerClosed = true;
    // Gone from the link at once — no frame of its is read, and it holds no place under the cap — whatever its socket
    // here still takes to close.
    this.mux.forget(this);
    // Closed before it opened, however: it fails, so what waits on its opening hears it (a CONNECT answered).
    if (!this.opened) return void this.destroy(tunnelError(code === DONE ? FAILED : code, words || "the stream closed before it opened"));
    // Failed before the other end said its END, its bytes are cut short: the stream fails here too. Over by its choice,
    // or after its END, all it sent is here and is read to its end; what is written here has nowhere to go.
    if (!this.joined || (code !== DONE && !this.eof)) return void this.destroy(code === DONE ? undefined : tunnelError(code, words || "the stream failed"));
    this.hearEnd();
    const p = this.pending;
    this.pending = null;
    p?.done();
  }
}

/**
 * @typedef {{ send: (b: Buffer) => void, forget: (s: TunnelStream) => void, readonly size: number, open: (body: Buffer) => TunnelStream | null,
 *   room: () => boolean, drained: () => void, accept: (id: number) => TunnelStream, refuse: (id: number, code: number, words: string) => void, take: (buf: Buffer) => void,
 *   close: (why: string) => void }} Mux
 */

/**
 * A link's streams: each frame read is its stream's, each frame written goes out by `send`. `onOpen` hears what the
 * other end opens — none is taken where it is not given. Where both ends open streams, one numbers its own from 1 and
 * the other from 2, each `step` 2 apart. `room` says whether the connection takes more bytes now: while it does not,
 * every stream's wait here, and `drained`, told that it does again, sends a piece of each in turn, so a big one holds
 * up no small one behind what it has already written.
 * @param {{ send: (b: Buffer) => void, window?: number, maxStreams?: number, onOpen?: ((id: number, body: Buffer) => void) | null, first?: number, step?: number, room?: () => boolean }} o
 * @returns {Mux}
 */
export function createMux({ send, window = WINDOW, maxStreams = MAX_STREAMS, onOpen = null, first = 1, step = 1, room = () => true }) {
  /** @type {Map<number, TunnelStream>} */
  const streams = new Map();
  let shut = false;
  let next = first;
  /** @type {Mux} */
  const mux = {
    send: (b) => {
      if (!shut) send(b);
    },
    forget: (s) => {
      if (streams.get(s.id) === s) streams.delete(s.id);
    },
    get size() {
      return streams.size;
    },
    room,
    drained() {
      for (let sent = true; sent; ) {
        sent = false;
        for (const s of [...streams.values()]) {
          if (shut || !room()) return;
          if (!s.piece()) continue;
          sent = true;
          // Behind the others for the next.
          if (streams.delete(s.id)) streams.set(s.id, s);
        }
      }
    },
    open(body) {
      if (shut || streams.size >= maxStreams) return null;
      const id = next;
      next = next + step > 0xffffffff ? first : next + step;
      const s = new TunnelStream(mux, id, window);
      streams.set(id, s);
      send(frameOf(OPEN, id, body));
      return s;
    },
    accept(id) {
      const s = new TunnelStream(mux, id, window);
      streams.set(id, s);
      return s;
    },
    refuse(id, code, words) {
      mux.send(frameOf(CLOSE, id, closeBody(code, words)));
    },
    take(buf) {
      if (shut || buf.length < 5) return;
      const kind = buf[0];
      const id = buf.readUInt32BE(1);
      const body = buf.subarray(5);
      const s = streams.get(id);
      if (kind === OPEN) {
        if (s) return void s.destroy(tunnelError(FAILED, "a stream was opened twice"));
        if (step > 1 && id % step === first % step) return mux.refuse(id, REFUSED, "that number is this end's to give");
        if (!onOpen) return mux.refuse(id, REFUSED, "this end opens no stream for the other");
        if (streams.size >= maxStreams) return mux.refuse(id, REFUSED, `${maxStreams} streams are open on this link already: another opens as one closes`);
        return onOpen(id, body);
      }
      if (!s) return;
      if (kind === OPENED) {
        s.opened = true;
        s.emit("opened");
      } else if (kind === DATA) s.hearData(body);
      else if (kind === CREDIT && body.length >= 4) s.hearCredit(body.readUInt32BE(0));
      else if (kind === END) s.hearEnd();
      else if (kind === CLOSE) s.hearClose(body.length ? body[0] : DONE, body.subarray(1).toString("utf8"));
    },
    close(why) {
      if (shut) return;
      shut = true;
      for (const s of [...streams.values()]) {
        s.peerClosed = true;
        s.destroy(tunnelError(FAILED, why));
      }
      streams.clear();
    },
  };
  return mux;
}

/**
 * A socket and a stream joined: each one's bytes the other's, each one's end the other's. A socket that closes before
 * it ended the stream ends it abruptly, told to the other end; one that closes after reads off what still comes.
 * @param {import("node:stream").Duplex} sock @param {TunnelStream} s
 */
export function join(sock, s) {
  s.joined = true;
  sock.pipe(s);
  s.pipe(sock);
  sock.on("error", (/** @type {any} */ e) => s.destroy(tunnelError(FAILED, String(e?.code || e?.message || e))));
  sock.on("close", () => {
    if (!s.writableEnded) return void s.destroy();
    s.resume();
  });
  s.on("error", () => sock.destroy());
  s.on("close", () => {
    if (!sock.destroyed) sock.end();
  });
}
