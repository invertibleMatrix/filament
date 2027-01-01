// @ts-check
// The line of a phone's (2027-01-01): a phone paired with this machine comes in by the door its person's machines come
// in by (door-child.js), from anywhere. It is none of them and holds no key of theirs: what it proves is a secret both
// sides make from its own pairing (devices.js `proofOf`), which goes as that pairing does.
//   the phone:  16 bytes at random, and its proof of them, as long as a machine's knock (knock.js)
//   the door:   16 of its own, and its proof of both
// From then on each side seals what it says under a key of those two and the secret, in pieces that count up: nobody on
// the way says a word in either's place, or one of theirs again. The phone's first piece says what the connection is
// for, and no more of Filament than the door hears of a caller before it. What goes inside is this machine's own https,
// which the phone pins, as on its network: that alone keeps its words and its token.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { Duplex } from "node:stream";

/** What a pairing's proof is made of for its line. */
export const PHONE_LINE = "phone line";
const NAME = "filament phone line 1";
const ONCE = 16;
const HEAD = 4;
const TAG = 16;
/** The most one piece holds, and the most its first says. */
const PIECE = 16 * 1024;
const WORDS_MOST = 1024;

/** A phone let in: its device here, and its line's secret in hex. @typedef {{ id: string, secret: string }} Phone */
/** What each side seals with. @typedef {{ phone: Buffer, door: Buffer }} LineKeys */

/** @param {string} secret @param {"phone" | "door"} who @param {Buffer[]} once */
const proof = (secret, who, ...once) => createHmac("sha256", Buffer.from(secret, "hex")).update(`${NAME} ${who}\n`).update(Buffer.concat(once)).digest();

/**
 * The phone a call is of, with what the door answers it and the line's keys; null for none of them.
 * @param {Buffer} once @param {Buffer} said  its proof @param {readonly Phone[]} phones
 * @returns {{ id: string, answer: Buffer, keys: LineKeys } | null}
 */
export function phoneOf(once, said, phones) {
  const phone = phones.find(({ secret }) => timingSafeEqual(said, proof(secret, "phone", once)));
  if (!phone) return null;
  const mine = randomBytes(ONCE);
  const key = (/** @type {string} */ who) => Buffer.from(hkdfSync("sha256", Buffer.from(phone.secret, "hex"), Buffer.concat([once, mine]), `${NAME} ${who}`, 32));
  return { id: phone.id, answer: Buffer.concat([mine, proof(phone.secret, "door", once, mine)]), keys: { phone: key("phone"), door: key("door") } };
}

/** A piece's place in its order, which no two under one key share. @param {bigint} n */
const nonce = (n) => {
  const at = Buffer.alloc(12);
  at.writeBigUInt64BE(n, 4);
  return at;
};

/**
 * The door's end of a phone's line, in the clear. It is ended by the first piece that is not the phone's next.
 * @param {Duplex} socket @param {LineKeys} keys
 * @param {(words: Record<string, unknown>) => void} onWords  the phone's first piece, once: before it, nothing is read
 */
export function phoneLine(socket, keys, onWords) {
  let [read, wrote] = [0n, 0n];
  /** What came and is no whole piece yet. @type {Buffer} */
  let rest = Buffer.alloc(0);
  const line = new Duplex({
    read: () => void socket.resume(),
    write(/** @type {Buffer} */ bytes, _, done) {
      const out = [];
      for (let at = 0; at < bytes.length; at += PIECE) {
        const piece = bytes.subarray(at, at + PIECE);
        const head = Buffer.alloc(HEAD);
        head.writeUInt32BE(piece.length + TAG);
        const seal = createCipheriv("aes-256-gcm", keys.door, nonce(wrote++)).setAAD(head);
        out.push(head, seal.update(piece), seal.final(), seal.getAuthTag());
      }
      socket.write(Buffer.concat(out), done);
    },
    final: (done) => void (socket.destroyed ? done() : socket.end(() => done())),
    destroy(e, done) {
      socket.destroy();
      done(e);
    },
  });
  line.on("error", () => {});
  /** @param {Buffer} piece */
  const take = (piece) => {
    if (read > 1n) return line.push(piece);
    const words = piece.length > WORDS_MOST ? null : JSON.parse(piece.toString("utf8"));
    if (!words || typeof words !== "object" || Array.isArray(words)) throw new Error("it said nothing this end reads");
    onWords(words);
    return true;
  };
  socket.on("data", (/** @type {Buffer} */ bytes) => {
    rest = rest.length ? Buffer.concat([rest, bytes]) : bytes;
    let [at, room] = [0, true];
    try {
      while (rest.length - at >= HEAD) {
        const size = rest.readUInt32BE(at);
        if (size <= TAG || size > PIECE + TAG) throw new Error("that is no piece");
        if (rest.length - at - HEAD < size) break;
        const head = rest.subarray(at, at + HEAD);
        const sealed = rest.subarray(at + HEAD, at + HEAD + size);
        const open = createDecipheriv("aes-256-gcm", keys.phone, nonce(read++)).setAAD(head).setAuthTag(sealed.subarray(-TAG));
        room = take(Buffer.concat([open.update(sealed.subarray(0, -TAG)), open.final()])) && room;
        at += HEAD + size;
      }
    } catch (/** @type {any} */ e) {
      return void line.destroy(e);
    }
    rest = at ? rest.subarray(at) : rest;
    if (!room) socket.pause();
  });
  let ended = false;
  socket.on("end", () => {
    ended = !rest.length;
    if (ended) line.push(null);
    else line.destroy(new Error("it ended in the middle of a piece"));
  });
  // What came before its end is read yet.
  socket.on("close", () => void (ended ? line.end() : line.destroy()));
  socket.resume();
  return line;
}
