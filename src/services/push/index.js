// @ts-check
// The phones this machine tells of its chats while their app is out of sight, and the push key Apple takes such a word
// with. The key is of the person's own Apple membership, made by them at Apple and given to one of their machines: it is
// kept on their own machines alone, sealed as every secret here (services/config/secrets.js), and handed from one to the
// others over the calls they make each other (services/group/keeper.js). A phone is told that one is there, never shown it.
// Filament's own app needs none: its notes go by way of Filament's relay (relay.js), sealed all the same.
//
// A phone gives its token, by which Apple finds it, and a key of its own making, which Apple never sees: a note goes
// sealed with it (seal.js). What is told, and when, is app/phone-notes.js's.
import { createHmac, createPrivateKey } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tryRemoveFileSync } from "../../files/remove-tree.js";
import { replaceFileSync } from "../../files/replace-file.js";
import { isSealed, loadKey, open, seal } from "../config/secrets.js";
import { createApns } from "./apns.js";
import { createRelay } from "./relay.js";
import { NOTE_KEY_BYTES, sealNote } from "./seal.js";

export const PUSH_FILE = "push.json";
/** What Apple carries at most, all in all. */
const PAYLOAD_MOST = 4096;
/** How long Apple keeps a note for a phone that is off. */
const KEPT_MS = 24 * 60 * 60_000;
/** Seen by Apple, and by the person only where the phone cannot open what came with it. */
const SHOWN = Object.freeze({ title: "Filament", body: "Open Filament to see what is new." });
/** The notes taken back whose phone may still show them, told again with the next. */
const TAKEN_MOST = 20;

/** `at`: when it was given, or taken away where it has none. @typedef {{ at: number } & Partial<import("./apns.js").ApnsKey>} KeptKey */
/** What a phone wants to hear of. @typedef {{ needs: boolean, finished: boolean }} Wants */
/** `key`: the phone's own, by the id it knows it by. @typedef {{ token: string, env: import("./apns.js").ApnsEnv, topic: string, team: string, key: { id: string, bytes: string }, wants: Wants, at: number }} PushPhone */
/** `why`: the last note's fate at Apple, "" for well. @typedef {{ id: string, team: string, at: number, why: string }} KeySaid */

const TEAM = /^[A-Z0-9]{10}$/;
const NAMED = /AuthKey_([A-Z0-9]{10})\.p8$/i;
const is = (/** @type {unknown} */ v, /** @type {RegExp} */ shape) => typeof v === "string" && shape.test(v);

/** What keeps a phone's word of itself from being taken, in words; "" for nothing. @param {any} b */
export function phoneProblem(b) {
  if (!is(b?.token, /^[0-9a-f]{64,200}$/)) return "token is the phone's at Apple, in hex";
  if (b.env !== "production" && b.env !== "sandbox") return "env is production or sandbox";
  if (!is(b.topic, /^[A-Za-z0-9][A-Za-z0-9.-]{0,154}$/)) return "topic is the app's id";
  if (!is(b.team, TEAM)) return "team is the Apple team the app is signed by";
  if (!is(b.key?.id, /^[0-9a-f]{16}$/) || !is(b.key?.bytes, /^[A-Za-z0-9+/]{43}=$/) || Buffer.from(b.key.bytes, "base64").length !== NOTE_KEY_BYTES) return "key is { id, bytes }: 32 bytes of the phone's own making";
  if (typeof b.wants?.needs !== "boolean" || typeof b.wants?.finished !== "boolean") return "wants is { needs, finished }, each true or false";
  return "";
}

/** A push key's file read: Apple's own, on the curve it gives. Throws in words. @param {unknown} text */
function pemOf(text) {
  const pem = String(text ?? "").trim();
  try {
    if (pem.length < 4096 && createPrivateKey(pem).asymmetricKeyDetails?.namedCurve === "prime256v1") return pem;
  } catch {}
  throw Object.assign(new Error("That is no push key. Apple gives it once, as a file named AuthKey_ and ten letters, ending in .p8"), { status: 400 });
}

/**
 * @param {{ dataDir: string | null, encrypt?: () => boolean, apns?: import("./apns.js").Apns, relay?: import("./relay.js").Relay, log?: (level: string, msg: string) => void, now?: () => number,
 *   ask?: (mark: string) => Promise<any>, tell?: () => void, onMoved?: () => void }} o
 *   `ask`: another of the person's own machines asked for its key; `tell`: they are told that this one's is another;
 *   `onMoved`: the phones, or whether there is a key, moved
 */
export function createPush({ dataDir, encrypt = () => true, apns = createApns(), relay = createRelay(), log = () => {}, now = Date.now, ask = async () => null, tell = () => {}, onMoved = () => {} }) {
  const file = dataDir ? join(dataDir, PUSH_FILE) : "";
  /** @type {KeptKey} */
  let key = { at: 0 };
  /** By the device each is paired as. @type {Map<string, PushPhone>} */
  const phones = new Map();
  let why = "";
  /** @type {Map<string, string[]>} */
  const taken = new Map();
  let asking = false;

  /** A kept secret opened; "" where another secret.key sealed it. @param {unknown} s @param {Buffer | null} by */
  const opened = (s, by) => {
    try {
      return isSealed(s) ? (by ? open(s, by) : "") : String(s ?? "");
    } catch {
      return "";
    }
  };
  if (file && dataDir)
    try {
      const kept = JSON.parse(readFileSync(file, "utf8"));
      const by = loadKey(dataDir, { create: false });
      const pem = opened(kept?.key?.pem, by);
      key = pem ? { at: Number(kept.key.at) || 0, id: String(kept.key.id), team: String(kept.key.team), pem } : { at: kept?.key?.pem ? 0 : Number(kept?.key?.at) || 0 };
      for (const [device, row] of Object.entries(kept?.phones ?? {})) {
        const phone = { ...row, key: { ...row?.key, bytes: opened(row?.key?.bytes, by) } };
        if (!phoneProblem(phone)) phones.set(device, phone);
      }
    } catch (/** @type {any} */ e) {
      if (e?.code !== "ENOENT") log("warn", `push: ${PUSH_FILE} could not be read (${e.message}): each phone says itself again as its app is opened, and the push key is to be added again`);
    }
  const save = () => {
    if (!file || !dataDir) return;
    mkdirSync(dataDir, { recursive: true });
    const by = encrypt() ? loadKey(dataDir) : null;
    const shut = (/** @type {string} */ s) => (by ? seal(s, by) : s);
    const tmp = `${file}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({
        version: 1,
        key: key.pem ? { ...key, pem: shut(key.pem) } : key,
        phones: Object.fromEntries([...phones].map(([device, p]) => [device, { ...p, key: { ...p.key, bytes: shut(p.key.bytes) } }])),
      }, null, 2), { mode: 0o600, flush: true });
      replaceFileSync(tmp, file);
    } catch (e) {
      tryRemoveFileSync(tmp);
      throw e;
    }
  };
  /** @param {KeptKey} next @param {boolean} [told]  the others told of it */
  const keep = (next, told = true) => {
    const was = key;
    key = next;
    try {
      save();
    } catch (e) {
      key = was;
      throw e;
    }
    why = "";
    if (told) tell();
    onMoved();
  };
  /** The key whole, or null. @returns {import("./apns.js").ApnsKey | null} */
  const whole = () => (key.pem && key.id && key.team ? { id: key.id, team: key.team, pem: key.pem } : null);

  /** The way to a phone: the person's own key where it is of the phone's app, else the relay, else the key it has. @param {PushPhone} phone */
  const wayTo = (phone) => {
    const by = whole();
    if (by && (by.team === phone.team || !relay.serves(phone))) return (/** @type {import("./apns.js").ApnsNote} */ note) => apns.send(by, note);
    return relay.serves(phone) ? relay.send : null;
  };

  /** @param {string} device @param {PushPhone} phone @param {string} payload @param {"alert" | "background"} kind @param {string} about */
  async function goes(device, phone, payload, kind, about) {
    const send = wayTo(phone);
    if (!send) return false;
    const { token, env, topic } = phone;
    // By what it is about, and by nothing Apple can read.
    const collapse = createHmac("sha256", Buffer.from(phone.key.bytes, "base64")).update(about).digest("base64url").slice(0, 32);
    const said = await send({ token, env, topic, payload, kind, collapse, until: now() + KEPT_MS });
    if (said.gone && phones.get(device)?.token === token) {
      log("info", `push: Apple knows a phone no more (${said.why}): it is told again once its app was opened`);
      phones.delete(device);
      save();
      onMoved();
    } else if (!said.gone && said.why !== why) {
      why = said.why;
      if (why) log("warn", `push: a phone was not told: ${why}`);
      onMoved();
    }
    return said.ok;
  }

  return {
    /** What is kept, as the page shows it: of the key never more than its id. `relayed`: a phone told without the person's key. @returns {{ key: KeySaid | null, why: string, phones: { device: string, team: string, wants: Wants, at: number, relayed: boolean }[] }} */
    state: () => ({
      key: whole() ? { id: String(key.id), team: String(key.team), at: key.at, why } : null,
      why,
      phones: [...phones].map(([device, p]) => ({ device, team: p.team, wants: p.wants, at: p.at, relayed: relay.serves(p) && whole()?.team !== p.team })),
    }),
    /** A phone as it said itself, by its device; null for one that did not. @param {string} device */
    phone: (device) => phones.get(device) ?? null,
    /** The phones that can be told now. @returns {string[]} */
    told: () => [...phones].filter(([, p]) => wayTo(p)).map(([device]) => device),
    /** A phone says itself, as `phoneProblem` takes it. @param {string} device @param {Omit<PushPhone, "at">} b */
    take(device, { token, env, topic, team, key: { id, bytes }, wants }) {
      const said = { token, env, topic, team, key: { id, bytes }, wants: { needs: wants.needs, finished: wants.finished } };
      // It says so each time it comes, and mostly the same.
      const { at: _, ...was } = phones.get(device) ?? { at: 0 };
      if (JSON.stringify(was) === JSON.stringify(said)) return;
      // One app is told once: paired anew, it comes as another device.
      for (const [other, p] of phones) if (other !== device && p.token === token) phones.delete(other);
      phones.set(device, { ...said, at: now() });
      save();
      onMoved();
    },
    /** A phone is told no more. @param {string} device */
    drop(device) {
      taken.delete(device);
      if (!phones.delete(device)) return;
      save();
      onMoved();
    },
    /**
     * The person's push key, from the file Apple gave. Its id is in the file's name; its team is the one the phone's app
     * is signed by. Apple is asked whether it takes it, where a phone is there to ask for. Throws in words.
     * @param {{ text?: unknown, name?: unknown, id?: unknown, team?: unknown }} b @returns {Promise<string>}  why it could not be asked, "" where it was
     */
    async setKey({ text, name, id, team }) {
      const problem = (/** @type {string} */ words) => Object.assign(new Error(words), { status: 400 });
      const pem = pemOf(text);
      const phone = [...phones.values()].sort((a, b) => b.at - a.at)[0];
      const next = { id: String(id || NAMED.exec(String(name ?? ""))?.[1] || "").trim().toUpperCase(), team: String(team || phone?.team || "").trim().toUpperCase(), pem };
      if (!TEAM.test(next.id)) throw problem("Which key is it? Its id is ten letters and digits: in the name Apple gave the file, and beside it on Apple's page");
      if (!TEAM.test(next.team)) throw problem("Whose key is it? The team's id is ten letters and digits, on Apple's page under Membership details");
      const said = phone ? await apns.check(next, phone) : "";
      if (said && !said.startsWith("Apple was not reached")) throw problem(said);
      keep({ ...next, at: Math.max(now(), key.at + 1) });
      return said;
    },
    /** The key goes, here and on the person's other machines. */
    dropKey() {
      if (key.pem) keep({ at: Math.max(now(), key.at + 1) });
    },
    /**
     * Tells a phone. `gone`: what it may show that stands no more, by id.
     * @param {string} device @param {Record<string, any> & { id: string, body: string }} note
     */
    async note(device, note) {
      const phone = phones.get(device);
      if (!phone) return false;
      const made = (/** @type {object} */ said) =>
        JSON.stringify({ aps: { alert: SHOWN, "mutable-content": 1, sound: "default" }, k: phone.key.id, n: sealNote(JSON.stringify(said), Buffer.from(phone.key.bytes, "base64"), phone.key.id) });
      let payload = made({ ...note, gone: taken.get(device) ?? [] });
      // What does not fit is read in the app, and so is answered there.
      for (let most = 300; Buffer.byteLength(payload) > PAYLOAD_MOST && most > 0; most -= 100) payload = made({ ...note, act: undefined, body: `${note.body.slice(0, most)}…` });
      const ok = await goes(device, phone, payload, "alert", note.id);
      if (ok) taken.delete(device);
      return ok;
    },
    /** What a phone was told stands no more: answered, or read, somewhere else. It is said at once, and with its next note, as iOS may keep the first back. @param {string} device @param {string} id */
    async takeBack(device, id) {
      const phone = phones.get(device);
      if (!phone) return false;
      const gone = [...(taken.get(device) ?? []), id].slice(-TAKEN_MOST);
      taken.set(device, gone);
      const payload = JSON.stringify({ aps: { "content-available": 1 }, k: phone.key.id, n: sealNote(JSON.stringify({ gone }), Buffer.from(phone.key.bytes, "base64"), phone.key.id) });
      return goes(device, phone, payload, "background", id);
    },
    /** What the person's own machines hear of this one's key: which it is, or that it went, and since when. */
    said: () => (key.at ? { id: key.id ?? "", at: key.at } : undefined),
    /** One of them said the same: where its is newer, this machine has it too. @param {string} mark @param {any} said */
    async heard(mark, said) {
      const at = Number(said?.at);
      if (!Number.isSafeInteger(at) || at <= key.at || asking) return;
      if (!said.id) return keep({ at }, false);
      asking = true;
      try {
        const its = await ask(mark);
        if (Number(its?.at) > key.at && TEAM.test(its.id) && TEAM.test(its.team)) keep({ at: Number(its.at), id: its.id, team: its.team, pem: pemOf(its.pem) }, false);
      } catch (/** @type {any} */ e) {
        log("warn", `push: another machine's push key could not be taken: ${e?.message || e}`);
      } finally {
        asking = false;
      }
    },
    /** What one of them is answered that asks for it. */
    answer: () => (whole() ? { ...whole(), at: key.at } : null),
    stop: () => apns.stop(),
  };
}
/** @typedef {ReturnType<typeof createPush>} Push */
