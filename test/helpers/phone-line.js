// @ts-check
// A phone's end of its line (src/services/link/phone.js), as its app writes it: nothing here is taken from the door's
// side but the words they both hold to.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";
import net from "node:net";
import { Duplex } from "node:stream";

const NAME = "filament phone line 1";
/** @param {string} key @param {string | Buffer} what */
const hmac = (key, what) => createHmac("sha256", Buffer.from(key, "hex")).update(what).digest();

/** The line's secret, as a phone makes it from its token. @param {string} token */
export const secretOf = (token) => createHmac("sha256", createHash("sha256").update(token).digest("hex")).update("filament device\nphone line").digest("hex");

/** So many bytes of a socket's. @param {net.Socket} socket @param {number} size @returns {Promise<Buffer>} */
const bytes = (socket, size) =>
  new Promise((resolve, reject) => {
    const read = () => {
      const got = socket.read(size);
      if (!got) return;
      socket.off("readable", read);
      resolve(got);
    };
    socket.on("readable", read).once("close", () => reject(new Error("it hung up"))).once("error", reject);
    read();
  });

/**
 * A phone's connection to a door, in the clear. `wire` is given every byte the phone sends.
 * @param {number} port @param {string} token @param {{ words?: any, wire?: Buffer[], spoil?: (piece: Buffer, n: number) => void }} [o]
 *   `spoil`: what someone on the way does to a piece of the phone's
 * @returns {Promise<Duplex>}
 */
export async function dialPhone(port, token, { words = {}, wire = [], spoil = () => {} } = {}) {
  const secret = secretOf(token);
  const socket = net.connect(port, "127.0.0.1");
  socket.on("error", () => {});
  const say = (/** @type {Buffer} */ b, /** @type {() => void} */ done = () => {}) => (wire.push(b), socket.write(b, done));
  const mine = randomBytes(16);
  say(Buffer.concat([mine, hmac(secret, Buffer.concat([Buffer.from(`${NAME} phone\n`), mine]))]));
  const answer = await bytes(socket, 48);
  const once = Buffer.concat([mine, answer.subarray(0, 16)]);
  if (!answer.subarray(16).equals(hmac(secret, Buffer.concat([Buffer.from(`${NAME} door\n`), once])))) throw new Error("another machine answers there");
  const key = (/** @type {string} */ who) => Buffer.from(hkdfSync("sha256", Buffer.from(secret, "hex"), once, `${NAME} ${who}`, 32));
  const [phone, door] = [key("phone"), key("door")];
  let [said, heard] = [0, 0];
  const nonce = (/** @type {number} */ n) => Buffer.concat([Buffer.alloc(4), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
  const seal = (/** @type {Buffer} */ piece) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(piece.length + 16);
    const c = createCipheriv("aes-256-gcm", phone, nonce(said)).setAAD(head);
    const sealed = Buffer.concat([head, c.update(piece), c.final(), c.getAuthTag()]);
    spoil(sealed, said++);
    return sealed;
  };
  let rest = Buffer.alloc(0);
  const line = new Duplex({
    read: () => void socket.resume(),
    write(b, _, done) {
      for (let at = 0; at < b.length; at += 16384) say(seal(b.subarray(at, at + 16384)), at + 16384 >= b.length ? () => done() : undefined);
    },
    final: (done) => void socket.end(() => done()),
    destroy(e, done) {
      socket.destroy();
      done(e);
    },
  });
  line.on("error", () => {});
  socket.on("data", (b) => {
    rest = Buffer.concat([rest, b]);
    let room = true;
    while (rest.length >= 4 && rest.length >= 4 + rest.readUInt32BE(0)) {
      const size = rest.readUInt32BE(0);
      const [head, sealed] = [rest.subarray(0, 4), rest.subarray(4, 4 + size)];
      const d = createDecipheriv("aes-256-gcm", door, nonce(heard++)).setAAD(head).setAuthTag(sealed.subarray(-16));
      room = line.push(Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()])) && room;
      rest = rest.subarray(4 + size);
    }
    if (!room) socket.pause();
  });
  socket.on("end", () => line.push(null));
  socket.on("close", () => void (line.readableEnded ? line.end() : line.destroy()));
  say(seal(Buffer.from(JSON.stringify(words))));
  return line;
}
