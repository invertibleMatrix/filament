// @ts-check
// A text body as the archive's file holds it: packed (gzip) where that makes it smaller, then sealed with the archive's
// key when it has one. A body's text is JSON, which never begins with gzip's first byte, so a packed body tells itself
// from one written before bodies were packed, and both open alike.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

/** What a packing thread is told between two slices (`archive-pack.js`): go on, end, or wait. */
export const PACKING = Object.freeze({ GO: 0, STOP: 1, HOLD: 2 });
/** Below this many bytes packing saves next to nothing. */
const PACK_FROM = 1024;
/** Above this many bytes packing takes tens of milliseconds: a body is kept as it is, for `archive-pack.js` to pack. */
const PACK_NOW = 256 * 1024;

/** @param {Uint8Array} buf */
const isPacked = (buf) => buf[0] === 0x1f && buf[1] === 0x8b;

/** @param {Buffer} buf */
function pack(buf) {
  if (buf.length < PACK_FROM) return buf;
  const small = gzipSync(buf, { level: 3 });
  return small.length < buf.length ? small : buf;
}

/** 12-byte IV + 16-byte GCM tag + ciphertext with a key, the bytes themselves without. @param {Buffer} buf @param {Buffer | null} key */
export function sealBytes(buf, key) {
  if (!key) return buf;
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

/** Throws where the key does not open it. @param {Uint8Array} blob @param {Buffer | null} key @returns {Buffer} */
export function openBytes(blob, key) {
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
  if (!key) return buf;
  const d = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}

/** @param {string} text @param {Buffer | null} key */
export function sealText(text, key) {
  const buf = Buffer.from(text, "utf8");
  return sealBytes(buf.length > PACK_NOW ? buf : pack(buf), key);
}

/** @param {Uint8Array} blob @param {Buffer | null} key @returns {string} */
export function openText(blob, key) {
  const buf = openBytes(blob, key);
  return (isPacked(buf) ? gunzipSync(buf) : buf).toString("utf8");
}

/** A body kept whole, packed and sealed again; null where it is packed already, gains nothing or does not open. @param {Uint8Array} blob @param {Buffer | null} key */
export function repacked(blob, key) {
  let buf;
  try {
    buf = openBytes(blob, key);
  } catch {
    return null;
  }
  if (isPacked(buf)) return null;
  const small = pack(buf);
  return small === buf ? null : sealBytes(small, key);
}
