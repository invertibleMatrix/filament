// @ts-check
// One of the person's machines let in by another for its keys, with no code typed (one group of machines, 12-25). Two
// calls, over a way no one on the network reads and to a certificate the caller has from the machine itself (its card)
// or an authority signed:
//   hello  the caller names its key and a once; the machine answers with its own key, a once of its own, and its
//          signature over all of it: it is the machine the caller means, not whoever stands at its address now.
//   enter  the caller signs that once, with both keys and what it asks as. Signed by its machine's key (`machine`) it is
//          told the news, and its agents get a device; signed by its person's too (`window`), it gets a code that pairs a
//          window, claimed as any code is.
// Both keys are in every signature, so one a machine is given is good at no other machine; a once is good for a minute,
// once. The onces are this process's own (a MAC over the caller's key and the time), so nothing is kept for a caller who
// only says hello. What the caller is then given is the admin API's to say (http/admin/group.js).
import { createHmac, randomBytes } from "node:crypto";
import { saidOf } from "../../core/failure.js";
import { cleanName } from "../machine.js";
import { isKey, isOnce, makeKey, markOf, once, sameText, signText, signedBy } from "./keys.js";
import { GROUP_WIRE } from "./statements.js";

/** How long a machine's once is good for. */
export const ONCE_MS = 60_000;
/** What a machine asks to enter as. */
export const ENTERS = Object.freeze(["machine", "window"]);
/** @typedef {"machine" | "window"} As */

/** @param {string} there @param {string} here @param {string} asked @param {string} given */
const helloText = (there, here, asked, given) => `filament-group ${GROUP_WIRE} hello\n${JSON.stringify([there, here, asked, given])}`;
/** @param {{ to: string, key: string, person: string, once: string, as: As }} e */
const enterText = (e) => `filament-group ${GROUP_WIRE} enter\n${JSON.stringify([e.to, e.key, e.person, e.once, e.as])}`;

/**
 * What a machine that let another's agents in proves it by (devices.js `proofOf`): the once the asker chose, with both
 * their marks, so one that asks in between, for either of them, gets a proof that is good for no one. The asker proves
 * the same way that it holds the token, with the two marks the other way round: neither proof is the other's.
 * @param {string} asked @param {string} asker @param {string} answerer
 */
export const deviceText = (asked, asker, answerer) => `filament-group ${GROUP_WIRE} device\n${JSON.stringify([asked, asker, answerer])}`;

/** @typedef {{ key: string, once: string, sig: string }} Hello */
/** `personSig`: the person's key's own over the same, for a window. @typedef {{ key: string, person: string, once: string, as: As, sig: string, personSig?: string }} Proof */

/** The machine's side. @param {{ group: import("./index.js").Group, now?: () => number }} o */
export function createEntry({ group, now = () => Date.now() }) {
  const secret = randomBytes(32);
  /** The onces used, till they would be good no more. @type {Map<string, number>} */
  const used = new Map();
  /** `n`: the hellos before it, so two of one machine in the same moment get two. @param {string} key @param {number} at @param {number} n */
  const onceFor = (key, at, n) => `${at.toString(36)}.${n.toString(36)}.${createHmac("sha256", secret).update(`${group.key()}\n${key}\n${at}\n${n}`).digest("base64url")}`;
  let hellos = 0;
  return {
    /** The answer to a hello; null for one that is none. @param {any} b @returns {Hello | null} */
    hello(b) {
      if (!isKey(b?.key) || !isOnce(b.once) || b.key === group.key()) return null;
      const given = onceFor(b.key, now(), hellos++);
      return { key: group.key(), once: given, sig: signText(group.machineKey().private, helloText(group.key(), b.key, b.once, given)) };
    },
    /**
     * Who enters, by what they signed; else why not. Whether they may is not asked here.
     * @param {any} b @returns {{ mark: string, key: string, person: string, as: As } | { why: string }}
     */
    prove(b) {
      if (!isKey(b?.key) || !ENTERS.includes(b.as) || typeof b.once !== "string" || (b.as === "window" ? !isKey(b.person) : b.person !== "")) return { why: "that is no proof of who enters" };
      const t = now();
      for (const [o, until] of used) if (t >= until) used.delete(o);
      const [at, n] = b.once.split(".").map((/** @type {string} */ x) => parseInt(x, 36));
      if (!Number.isSafeInteger(at) || !Number.isSafeInteger(n) || at > t || t - at >= ONCE_MS || !sameText(b.once, onceFor(b.key, at, n)) || used.has(b.once)) return { why: "that hello is past its minute, or was answered before: say hello again" };
      const proof = { to: group.key(), key: b.key, person: b.person, once: b.once, as: b.as };
      if (!signedBy(b.key, enterText(proof), b.sig) || (b.as === "window" && !signedBy(b.person, enterText(proof), b.personSig))) return { why: "the signature is not that key's" };
      used.set(b.once, at + ONCE_MS);
      return { mark: markOf(b.key), key: b.key, person: b.person, as: b.as };
    },
  };
}

/** Why a machine was not entered: `at`, where it went wrong — `way`: no one, or another, answers there; `old`: its Filament knows no group; `no`: it said no, in its words (`body`). */
export class EntryError extends Error {
  /** @param {string} message @param {"way" | "old" | "no"} at @param {any} [body] */
  constructor(message, at, body = null) {
    super(message);
    this.at = at;
    this.body = body;
  }
}

/** The most of an answer read, and of what one that enters says: every word kept (table.js `KEPT_MOST`), every card, and room. */
export const ANSWER_MOST = 2 * 1024 * 1024;
/** What a machine said went wrong, as words of another's are said here: one line, cut. @param {any} j @param {number} status */
const wordsOf = (j, status) => (j?.error ? cleanName(j.error, 300) : "") || `HTTP ${status}`;

/**
 * The caller's side: a machine of the person's asked at one address whether it is the one meant, by its key. Nothing but
 * this machine's public key is sent before it proved to be. → what enters it there, by that proof, once.
 * @param {string} url  the address @param {string} key  the key of the machine meant
 * @param {{ group: import("./index.js").Group, as?: As, fetchImpl: typeof fetch, timeoutMs?: number, signal?: AbortSignal }} o
 *   `fetchImpl`: pinned to the certificate its card names, where it does; `signal`: ends the asking, never the entering
 * @returns {Promise<(body: Record<string, unknown>, signal?: AbortSignal) => Promise<any>>}  `body`: what is asked and told beside the proof
 */
export async function helloAt(url, key, { group, as = "machine", fetchImpl, timeoutMs = 8000, signal: asking }) {
  const person = as === "window" ? group.personKey() : null;
  if (as === "window" && !person) throw new EntryError("your key here is kept by the Filament app: open it", "no");
  /** @param {string} path @param {any} b @param {AbortSignal} [signal] */
  const call = async (path, b, signal) => {
    /** @type {Response} */
    let r;
    let text = "";
    try {
      const ends = AbortSignal.timeout(timeoutMs);
      r = await fetchImpl(`${url}/api/group/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b), redirect: "manual", signal: signal ? AbortSignal.any([ends, signal]) : ends });
      text = await textUpTo(r, ANSWER_MOST);
    } catch (/** @type {any} */ e) {
      throw new EntryError(e?.name === "TimeoutError" ? `no answer in ${Math.round(timeoutMs / 1000)} seconds` : saidOf(e).said, "way");
    }
    /** @type {any} */
    let j = null;
    try {
      j = JSON.parse(text);
    } catch {}
    // A Filament from before groups knows no such address, or asks who calls before it looks.
    if (path === "hello" && !r.ok) throw new EntryError(wordsOf(j, r.status), r.status === 429 ? "way" : "old", j);
    if (!r.ok || !j) throw new EntryError(wordsOf(j, r.status), "no", j);
    return j;
  };
  const asked = once();
  const hello = await call("hello", { key: group.key(), once: asked }, asking);
  if (hello.key !== key || typeof hello.once !== "string" || !signedBy(key, helloText(key, group.key(), asked, hello.once), hello.sig)) throw new EntryError("another machine answers there now", "way");
  const proof = { to: key, key: group.key(), person: person?.public ?? "", once: hello.once, as };
  const text = enterText(proof);
  return (body, signal) => call("enter", { ...body, key: proof.key, person: proof.person, once: proof.once, as, sig: signText(group.machineKey().private, text), ...(person ? { personSig: signText(person.private, text) } : {}) }, signal);
}
/**
 * One entered at one address: asked, then entered by what it proved (`helloAt`). → its answer.
 * @param {string} url @param {string} key @param {Parameters<typeof helloAt>[2] & { body?: Record<string, unknown> }} o @returns {Promise<any>}
 */
export const enterAt = async (url, key, { body = {}, ...o }) => (await helloAt(url, key, o))(body, o.signal);

/**
 * Whether what answers somewhere is the machine of a mark, by its own hello, asked under a key made for the asking
 * alone: it opens nothing. @param {string} mark @param {import("./introduce.js").Ask} ask
 */
export async function isMachine(mark, ask) {
  const [me, asked] = [makeKey().public, once()];
  const { json: h } = await ask("/group/hello", { method: "POST", body: { key: me, once: asked } });
  return isKey(h?.key) && markOf(h.key) === mark && typeof h.once === "string" && signedBy(h.key, helloText(h.key, me, asked, h.once), h.sig);
}

/** A response's text, up to `most` bytes. @param {Response} r @param {number} most */
async function textUpTo(r, most) {
  if (!r.body) return "";
  /** @type {Buffer[]} */
  const parts = [];
  let size = 0;
  for await (const part of /** @type {any} */ (r.body)) {
    size += part.length;
    if (size > most) throw new Error(`it answered more than ${most / 1024 / 1024} MB`);
    parts.push(Buffer.from(part));
  }
  return Buffer.concat(parts).toString("utf8");
}
