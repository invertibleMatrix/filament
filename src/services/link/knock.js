// @ts-check
// What the two ends of a line prove to each other before anything else is said (services/link): that each knows the
// secret home told the person's other machines, over the calls they make each other anyway (told.js). The door answers
// nobody who does not. Whoever scans the internet finds a port that takes a connection and says nothing: no certificate
// to know this home again by, and no handshake to hold a place with. And the one that dials hears the door prove the
// same before it begins its own TLS, so whoever has the home's old address by now learns nothing of who called.
//   the one that dials: 16 bytes at random, and its proof of them
//   the door:           its own proof of the same bytes
// Who comes in is not decided here: that is TLS's, by the keys its two ends hold (door-rules.js). Whoever sits on the
// way between them may pass a call on, or say one again once the door was started anew, and learn their public keys so.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { phoneOf } from "./phone.js";

const ONCE = 16;
const PROOF = 32;
/** How long the one that dials is waited for, and the door's answer. */
export const KNOCK_MS = 10_000;
/** How many calls the door remembers. */
const HEARD_MOST = 4096;

/** A door's secret, made once. */
export const makeSecret = () => randomBytes(32).toString("base64url");
/** @param {unknown} v @returns {v is string} */
export const isSecret = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);

/** @param {string} secret @param {"caller" | "door"} who @param {Buffer} once */
const proof = (secret, who, once) => createHmac("sha256", Buffer.from(secret, "base64url")).update(`filament line 1 ${who}\n`).update(once).digest();

/** Just so many bytes of what a socket hears first, and none after them. @param {import("node:net").Socket} socket @param {number} size @param {number} ms @returns {Promise<Buffer>} */
const hear = (socket, size, ms) =>
  new Promise((resolve, reject) => {
    /** @param {Error | null} e @param {Buffer} [got] */
    const done = (e, got) => {
      clearTimeout(late);
      socket.off("readable", read).off("close", closed).off("error", done);
      if (e || !got) reject(e);
      else resolve(got);
    };
    const read = () => {
      const got = /** @type {Buffer | null} */ (socket.read(size));
      if (got) done(got.length === size && !socket.readableLength ? null : new Error("it said what this end does not read"), got);
    };
    const closed = () => done(new Error("it hung up"));
    const late = setTimeout(() => done(new Error(`no answer in ${ms / 1000} seconds`)), ms);
    socket.on("readable", read).once("close", closed).once("error", done);
  });

/** The one that dials: once the door proved it knows the secret; fails where it does not. @param {import("node:net").Socket} socket @param {string} secret @param {number} [ms] */
export async function knock(socket, secret, ms = KNOCK_MS) {
  const once = randomBytes(ONCE);
  socket.write(Buffer.concat([once, proof(secret, "caller", once)]));
  if (!timingSafeEqual(await hear(socket, PROOF, ms), proof(secret, "door", once))) throw new Error("another machine answers there now");
}

/**
 * The door: who called, "machine" for one that knows the secret, or the phone it is (phone.js), told that the door knows
 * as much; null for anyone else. A call heard before is none: whoever watched the way may say it again.
 * @param {import("node:net").Socket} socket @param {string} secret @param {Set<string>} heard
 * @param {{ phones?: () => readonly import("./phone.js").Phone[], ms?: number }} [o]
 * @returns {Promise<"machine" | { id: string, keys: import("./phone.js").LineKeys } | null>}
 */
export async function answer(socket, secret, heard, { phones = () => [], ms = KNOCK_MS } = {}) {
  const call = await hear(socket, ONCE + PROOF, ms).catch(() => null);
  if (!call) return null;
  const [once, said] = [call.subarray(0, ONCE), call.subarray(ONCE)];
  const machine = timingSafeEqual(said, proof(secret, "caller", once));
  const phone = machine ? null : phoneOf(once, said, phones());
  if (!(machine || phone) || heard.has(once.toString("hex"))) return null;
  heard.add(once.toString("hex"));
  if (heard.size > HEARD_MOST) heard.delete(/** @type {string} */ (heard.values().next().value));
  socket.write(phone ? phone.answer : proof(secret, "door", once));
  return phone ? { id: phone.id, keys: phone.keys } : "machine";
}
