// @ts-check
// The keys a person's machines know each other by (one group of machines, 12-25). Each Filament has two, both EC P-256
// — the one curve a phone's secure hardware, a TPM and Node all sign with —:
// - the machine's, made once and kept in its data folder (store.js). It says "I am this machine", and nothing more is
//   given for it than another machine's agents are given: any program here, an agent's shell among them, could read it.
// - the person's at that machine: the desktop app's, which its server holds in memory alone (http/guards.js hears it
//   beside the press key), or, where no app runs, one kept beside the machine's. It signs who belongs, and opens another
//   machine's window as its owner.
// A public key is written as its SubjectPublicKeyInfo in base64url, one way for each key, so two strings that differ are
// two keys. What is signed always says what it is for (statements.js, entry.js): no signature made for one thing is good
// for another. Plain node:crypto.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, timingSafeEqual, verify } from "node:crypto";

/** A P-256 public key's SubjectPublicKeyInfo: 91 bytes, 122 characters. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{122}$/;
/** A P-256 signature as r and s beside each other: 64 bytes, 86 characters. */
const SIG_SHAPE = /^[A-Za-z0-9_-]{86}$/;
/** The most public keys kept parsed: far more than a person has machines. */
const PARSED_MOST = 256;

/** A key as made: its public part as others know it, its private part as it is kept. @typedef {{ public: string, private: string }} KeyPair */

/** @returns {KeyPair} */
export function makeKey() {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { public: pair.publicKey.export({ type: "spki", format: "der" }).toString("base64url"), private: pair.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url") };
}

/** Public keys read, by their text; null for one that is none. @type {Map<string, import("node:crypto").KeyObject | null>} */
const parsed = new Map();
/** @param {unknown} text @returns {import("node:crypto").KeyObject | null} */
const readKey = (text) => {
  if (!looksKey(text)) return null;
  const had = parsed.get(text);
  if (had !== undefined) return had;
  /** @type {import("node:crypto").KeyObject | null} */
  let key = null;
  try {
    const k = createPublicKey({ key: Buffer.from(text, "base64url"), type: "spki", format: "der" });
    // Its own curve, and written the one way: another text for the same key is no key.
    if (k.asymmetricKeyType === "ec" && k.asymmetricKeyDetails?.namedCurve === "prime256v1" && k.export({ type: "spki", format: "der" }).toString("base64url") === text) key = k;
  } catch {}
  if (parsed.size >= PARSED_MOST) parsed.delete(/** @type {string} */ (parsed.keys().next().value));
  parsed.set(text, key);
  return key;
};

/** Whether a text could be a public key: what costs nothing to say of a stranger's. @param {unknown} text @returns {text is string} */
export const looksKey = (text) => typeof text === "string" && KEY_SHAPE.test(text);
/** Whether a text is a public key as this file writes one. @param {unknown} text @returns {text is string} */
export const isKey = (text) => readKey(text) !== null;

/** The public part of a private key kept, or "" where it is none. @param {unknown} kept */
export function publicOf(kept) {
  try {
    const key = createPublicKey(createPrivateKey({ key: Buffer.from(String(kept ?? ""), "base64url"), type: "pkcs8", format: "der" }));
    const text = key.export({ type: "spki", format: "der" }).toString("base64url");
    return isKey(text) ? text : "";
  } catch {
    return "";
  }
}

/** @param {string} kept  the private key @param {string} text @returns {string} */
export const signText = (kept, text) =>
  sign("sha256", Buffer.from(text, "utf8"), { key: createPrivateKey({ key: Buffer.from(kept, "base64url"), type: "pkcs8", format: "der" }), dsaEncoding: "ieee-p1363" }).toString("base64url");

/** Whether `sig` is `key`'s over `text`. Anything that is no key or no signature is false. @param {unknown} key @param {string} text @param {unknown} sig */
export function signedBy(key, text, sig) {
  const k = readKey(key);
  if (!k || typeof sig !== "string" || !SIG_SHAPE.test(sig)) return false;
  try {
    return verify("sha256", Buffer.from(text, "utf8"), { key: k, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  } catch {
    return false;
  }
}

/** The short names of keys asked for lately: each is asked for at every word of its machine's. @type {Map<string, string>} */
const marks = new Map();
/** A key's short name, where the key itself is not needed: its SHA-256, 43 characters. @param {string} key */
export function markOf(key) {
  let mark = marks.get(key);
  if (mark) return mark;
  mark = createHash("sha256").update(key, "utf8").digest("base64url");
  if (marks.size >= PARSED_MOST) marks.delete(/** @type {string} */ (marks.keys().next().value));
  marks.set(key, mark);
  return mark;
}
/** Whether a text is such a short name. @param {unknown} text @returns {text is string} */
export const isMark = (text) => typeof text === "string" && /^[A-Za-z0-9_-]{43}$/.test(text);

/** A value used once: 128 bits. */
export const once = () => randomBytes(16).toString("base64url");
/** Whether a text is such a value. @param {unknown} text @returns {text is string} */
export const isOnce = (text) => typeof text === "string" && /^[A-Za-z0-9_-]{22}$/.test(text);

/** Two texts compared in a time that says nothing of where they differ. @param {string} a @param {string} b */
export const sameText = (a, b) => {
  const [x, y] = [Buffer.from(a, "utf8"), Buffer.from(b, "utf8")];
  return x.length === y.length && timingSafeEqual(x, y);
};
