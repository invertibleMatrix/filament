// @ts-check
// A note sealed for one phone. Apple carries it and has no part of the key, which the phone made and told this machine
// alone (services/push/index.js): what passes there is bytes. AES-256-GCM, laid out as Apple's CryptoKit reads it
// (`combined`: the nonce, the words, the tag), so the phone opens it with nothing of ours.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const NOTE_KEY_BYTES = 32;
const NONCE = 12;
const TAG = 16;

/** @param {string} words @param {Buffer} key @param {string} about  what the phone knows the key by: sealed under another's, it opens no more @returns {string} */
export function sealNote(words, key, about) {
  const nonce = randomBytes(NONCE);
  const c = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.from(about));
  return Buffer.concat([nonce, c.update(words, "utf8"), c.final(), c.getAuthTag()]).toString("base64");
}

/** What a phone reads of one: throws where it was not sealed so. @param {string} sealed @param {Buffer} key @param {string} about */
export function openNote(sealed, key, about) {
  const all = Buffer.from(sealed, "base64");
  const d = createDecipheriv("aes-256-gcm", key, all.subarray(0, NONCE)).setAAD(Buffer.from(about));
  d.setAuthTag(all.subarray(-TAG));
  return Buffer.concat([d.update(all.subarray(NONCE, -TAG)), d.final()]).toString("utf8");
}
