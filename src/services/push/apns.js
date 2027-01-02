// @ts-check
// The line from this machine to Apple's push service, which alone may wake an iPhone: https/2 to Apple's own address,
// signed with the push key of the person's Apple membership. No one else's server stands between. What is sent is made
// by index.js; here it goes, and what Apple says of it is read.
import { createPrivateKey, sign } from "node:crypto";
import http2 from "node:http2";

/** An app put on a phone by Xcode is reached at the sandbox, one from the App Store or TestFlight at the other. */
export const APNS_HOSTS = Object.freeze({ production: "https://api.push.apple.com", sandbox: "https://api.sandbox.push.apple.com" });
/** @typedef {keyof typeof APNS_HOSTS} ApnsEnv */
/** The key Apple gave, by its id, and the membership it is of. @typedef {{ id: string, team: string, pem: string }} ApnsKey */
/** `kind`: shown, or only told to the app. `collapse`: one that stands for the same is replaced. @typedef {{ token: string, env: ApnsEnv, topic: string, payload: string, kind: "alert" | "background", collapse: string, until: number }} ApnsNote */
/**
 * `ok`; else why not, in words: `gone`, the phone's app is there no more (removed, or given another token); `key`, Apple
 * does not take the key.
 * @typedef {{ ok: boolean, gone?: true, key?: true, why: string }} ApnsSaid
 */

/** Apple takes a signature for an hour, and no new one within 20 minutes of the last. */
const SIGNED_MS = 50 * 60_000;
const ANSWER_MS = 15_000;
const AGAIN_MS = 3000;
/** How long an idle line is kept for the next note. */
const REST_MS = 5 * 60_000;
/** What Apple says of a phone it knows no more, and of a token that is none of this app's. */
const GONE = new Set(["Unregistered", "ExpiredToken", "BadDeviceToken", "DeviceTokenNotForTopic"]);
const KEYS = new Map([
  ["InvalidProviderToken", "Apple does not know this push key: it was removed there, or the key, its id and the team are not of one another"],
  ["ExpiredProviderToken", "Apple finds this computer's clock an hour off"],
  ["BadEnvironmentKeyInToken", "This push key is for Apple's other push address: make one for Sandbox & Production"],
  ["BadCertificateEnvironment", "This push key is for Apple's other push address: make one for Sandbox & Production"],
  ["TopicDisallowed", "This push key may not reach the app: make one for the whole team"],
]);
/**
 * What Apple's answer to a note says. `again`: it was busy, and may take it in a moment.
 * @param {number} status @param {string} reason @returns {ApnsSaid & { again?: true }}
 */
export function saidOf(status, reason) {
  if (status === 200) return { ok: true, why: "" };
  const why = reason || `Apple answered ${status}`;
  const ofKey = KEYS.get(why);
  if (ofKey) return { ok: false, key: true, why: ofKey };
  if (GONE.has(why) || status === 410) return { ok: false, gone: true, why };
  return { ok: false, why, ...(status === 429 || status >= 500 ? { again: true } : {}) };
}
const b64 = (/** @type {unknown} */ o) => Buffer.from(JSON.stringify(o)).toString("base64url");

/**
 * @param {{ hosts?: Record<ApnsEnv, string>, connect?: (host: string) => http2.ClientHttp2Session, now?: () => number, againMs?: number, answerMs?: number }} [o]
 */
export function createApns({ hosts = APNS_HOSTS, connect = (host) => http2.connect(host), now = Date.now, againMs = AGAIN_MS, answerMs = ANSWER_MS } = {}) {
  /** @type {Map<string, http2.ClientHttp2Session>} */
  const lines = new Map();
  /** @type {{ of: string, at: number, words: string } | null} */
  let signed = null;

  const signature = (/** @type {ApnsKey} */ { id, team, pem }) => {
    const of = `${id} ${team} ${pem}`;
    if (signed?.of !== of || Math.abs(now() - signed.at) > SIGNED_MS) {
      const said = `${b64({ alg: "ES256", kid: id })}.${b64({ iss: team, iat: Math.floor(now() / 1000) })}`;
      signed = { of, at: now(), words: `${said}.${sign("sha256", Buffer.from(said), { key: createPrivateKey(pem), dsaEncoding: "ieee-p1363" }).toString("base64url")}` };
    }
    return signed.words;
  };
  const line = (/** @type {ApnsEnv} */ env) => {
    const open = lines.get(env);
    if (open && !open.closed && !open.destroyed) return open;
    const made = connect(hosts[env]);
    lines.set(env, made);
    // Each request hears how its line ended.
    made.on("error", () => {});
    made.on("goaway", () => lines.get(env) === made && lines.delete(env));
    made.on("close", () => lines.get(env) === made && lines.delete(env));
    made.setTimeout(REST_MS, () => made.close());
    made.unref();
    return made;
  };
  /** @param {ApnsKey} key @param {ApnsNote} note @returns {Promise<{ status: number, reason: string }>} */
  const once = (key, { token, env, topic, payload, kind, collapse, until }) =>
    new Promise((resolve, reject) => {
      const asked = line(env).request({
        ":method": "POST", ":path": `/3/device/${token}`, authorization: `bearer ${signature(key)}`, "apns-topic": topic, "apns-push-type": kind,
        "apns-priority": kind === "alert" ? "10" : "5", "apns-expiration": String(Math.floor(until / 1000)), "apns-collapse-id": collapse,
      });
      let status = 0, said = "";
      asked.setEncoding("utf8");
      asked.setTimeout(answerMs, () => asked.destroy(new Error("Apple did not answer in time")));
      asked.on("response", (h) => void (status = Number(h[":status"]) || 0));
      asked.on("data", (piece) => void (said = (said + piece).slice(0, 4096)));
      asked.on("error", reject);
      asked.on("close", () => {
        if (!status) return reject(new Error("the line to Apple was cut"));
        let reason = "";
        try {
          reason = String(JSON.parse(said).reason || "");
        } catch {}
        resolve({ status, reason });
      });
      asked.end(payload);
    });

  /** @param {ApnsKey} key @param {ApnsNote} note @returns {Promise<ApnsSaid>} */
  async function send(key, note) {
    for (let again = false; ; again = true) {
      /** @type {ReturnType<typeof saidOf>} */
      let said;
      try {
        const { status, reason } = await once(key, note);
        said = saidOf(status, reason);
      } catch (/** @type {any} */ e) {
        said = { ok: false, why: `Apple was not reached (${e?.code || e?.message || e})`, again: true };
      }
      if (said.key) signed = null;
      const { again: busy, ...is } = said;
      if (again || !busy) return is;
      await new Promise((r) => setTimeout(r, againMs).unref());
    }
  }
  return {
    send,
    /**
     * Whether Apple takes a key for an app, in words where not, "" where it does: a note to a phone that is none, which
     * it says it does not know once it has taken the key.
     * @param {ApnsKey} key @param {{ env: ApnsEnv, topic: string }} app
     */
    async check(key, app) {
      const said = await send(key, { ...app, token: "0".repeat(64), payload: "{}", kind: "alert", collapse: "check", until: now() });
      return said.ok || said.gone ? "" : said.why;
    },
    stop() {
      for (const open of lines.values()) open.destroy();
      lines.clear();
    },
  };
}
/** @typedef {ReturnType<typeof createApns>} Apns */
