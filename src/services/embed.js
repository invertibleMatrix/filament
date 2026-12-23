// @ts-check
// Filament shown inside a website: what its door for the website's visitors (http/embed-door.js) opens with
// (`embedSettings`), the tickets the website signs (`readTicket`), and the visits they begin (`createVisits`).
// The website holds the only key that signs; this Filament holds the public half, which opens nothing by itself.
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { same } from "../core/hash.js";
import { replaceFileSync } from "../files/replace-file.js";

/** The variable a hosted Filament is started with: the `server.embed` section as JSON, which wins over the config's. */
export const EMBED_VAR = "FILAMENT_EMBED";
/** The longest a ticket may be good for, and how far the website's clock may stand from this machine's. */
export const TICKET_MS = 60_000;
export const SKEW_MS = 30_000;
/** How long a visit lasts: past it, the website signs another ticket. */
export const VISIT_MS = 12 * 3_600_000;
/** The most visits kept at once; the one nearest its end goes for a new one. */
export const VISITS_MOST = 2000;
/** The most chats one visitor begins in an hour. */
const CHATS_AN_HOUR = 60;
/** The longest ticket read, and the most chats one names. */
const TICKET_CHARS = 32_768;
const CHATS_MOST = 500;
const TOKEN_PREFIX = "fvt_";
const CHAT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const TICKET_ID = /^[A-Za-z0-9._:-]{8,128}$/;
/** Taken for a visitor's where a chat's meta cannot be read: what a visitor's chat may not do, it does not. */
export const UNREAD_VISITOR = "(unread)";

/** @typedef {"chat" | "full"} VisitView */
/**
 * `name`: this Filament's own name in the website's tickets; `keys`: the website's public keys; `sites`: the origins
 * that may show it; `full`: a ticket may open the whole Filament; `memory`: its visitors' chats use memory; `feed`: where
 * its chats are told to the website as they go (app/outside-feed.js), null for nowhere — `all`: every chat here, not the
 * visitors' alone.
 * @typedef {{ url: string, token: string, all: boolean }} EmbedFeed
 * @typedef {{ enabled: boolean, host: string, port: number, name: string, keys: import("node:crypto").KeyObject[], sites: string[], full: boolean, memory: boolean, feed: EmbedFeed | null }} EmbedSettings
 */
/**
 * A visitor's stay, as its ticket began it. `chats`: the chats the ticket names, null for every chat of this visitor's;
 * `started`: those begun in this visit; `folder`: where a chat the visitor starts works, null where they start none;
 * `approve`: the visitor may answer a permission's card; `opens`: what the page of a visit to the whole of Filament opens
 * on; `signer`: which of the website's keys signed its ticket (`keyMark`).
 * @typedef {{ id: string, visitor: string, name: string, site: string, view: VisitView, opens: VisitView, chats: string[] | null, started: string[], folder: string | null, approve: boolean, signer: string, at: number, until: number }} Visit
 */
/** @typedef {Visit & { hash: string }} KeptVisit */

/** A ticket refused, with the words the website reads and the status it is answered. */
export class TicketRefused extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 401) {
    super(message);
    this.status = status;
  }
}

/**
 * A website's public key as the settings hold it: the `x` of an Ed25519 JWK (43 characters), or its PEM.
 * @param {unknown} text @returns {import("node:crypto").KeyObject}
 */
export function publicKeyOf(text) {
  const s = String(text ?? "").replace(/\\n/g, "\n").trim();
  if (/PRIVATE KEY/.test(s)) throw new Error("that is the website's private key: it stays with the website, and its public half goes here");
  const key = /^[A-Za-z0-9_-]{43}$/.test(s) ? createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: s }, format: "jwk" }) : createPublicKey(s);
  if (key.asymmetricKeyType !== "ed25519") throw new Error(`it is a key of another kind (${key.asymmetricKeyType}): tickets are signed with Ed25519`);
  return key;
}
/** A public key in one short word. @param {import("node:crypto").KeyObject} key */
const keyMark = (key) => createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("base64url").slice(0, 16);

/**
 * A website's origin as a browser says it, "" for none: https, or http on this computer for trying it out. One address
 * each, never a pattern: a ticket names its site whole.
 * @param {unknown} s
 */
export function siteOf(s) {
  try {
    const u = new URL(String(s ?? "").trim());
    if (u.hostname.includes("*")) return "";
    const here = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname.endsWith(".localhost");
    return u.protocol === "https:" || (u.protocol === "http:" && here) ? u.origin : "";
  } catch {
    return "";
  }
}

/**
 * What the door opens with: the config's `server.embed`, or the start's own (`EMBED_VAR`), which is on by being there.
 * `problem`, in words, where it is on and cannot open: it never opens half set.
 * @param {any} server  the `server` config section @param {NodeJS.ProcessEnv} [env]
 * @returns {{ settings: EmbedSettings, problem: string }}
 */
export function embedSettings(server, env = process.env) {
  /** @type {any} */
  let raw = server?.embed || {};
  let problem = "";
  const said = env[EMBED_VAR];
  if (said)
    try {
      const own = JSON.parse(said);
      if (!own || typeof own !== "object" || Array.isArray(own)) throw new Error("it is no object");
      raw = { ...own, enabled: own.enabled !== false };
    } catch (/** @type {any} */ e) {
      raw = { enabled: true };
      problem = `${EMBED_VAR} does not read as JSON (${e?.message || e})`;
    }
  /** @type {import("node:crypto").KeyObject[]} */
  const keys = [];
  for (const [i, k] of (Array.isArray(raw.keys) ? raw.keys : []).entries())
    try {
      keys.push(publicKeyOf(k));
    } catch (/** @type {any} */ e) {
      problem ||= `server.embed.keys[${i}] is not usable: ${e?.message || e}`;
    }
  /** @type {string[]} */
  const sites = [];
  for (const s of Array.isArray(raw.sites) ? raw.sites : []) {
    const site = siteOf(s);
    if (site) sites.push(site);
    else problem ||= `server.embed.sites: ${JSON.stringify(s)} is no website's address: https://… whole, with no *, or http://localhost to try it here`;
  }
  const feed = raw.feed?.url ? { url: String(raw.feed.url).trim(), token: String(raw.feed.token || ""), all: raw.feed.chats === "all" } : null;
  if (feed && !siteOf(feed.url)) problem ||= `server.embed.feed.url: ${JSON.stringify(feed.url)} is no address the feed can go to: https://…, or http://localhost to try it here`;
  const port = Number(raw.port ?? EMBED_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) problem ||= "server.embed.port must be a whole number from 0 to 65535";
  const settings = {
    enabled: raw.enabled === true,
    host: String(raw.host || "127.0.0.1"),
    port: Number.isInteger(port) ? port : EMBED_PORT,
    name: String(raw.name || "").trim(),
    keys,
    sites: [...new Set(sites)],
    full: raw.full === true,
    memory: raw.memory === true,
    feed: feed && siteOf(feed.url) ? feed : null,
  };
  if (!problem && !settings.name) problem = "server.embed.name is empty: the name the website's tickets are made out to";
  if (!problem && !keys.length) problem = "server.embed.keys is empty: the website's public key, which its tickets are checked with";
  if (!problem && !settings.sites.length) problem = "server.embed.sites is empty: the website that may show this Filament";
  return { settings, problem: settings.enabled ? problem : "" };
}
/** The port the door listens on unless the settings say another. */
export const EMBED_PORT = 20347;

/** A token's part as JSON. @param {string} part */
const jsonOf = (part) => {
  try {
    const v = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};

/**
 * A ticket's claims, its signature, name and times checked: a JWT signed with Ed25519 (`alg` "EdDSA") by one of the
 * website's keys (`signer`, which), made out to this Filament (`aud`), good for TICKET_MS at most, with an id of its own
 * (`jti`), and for `use`. Whether it was used before is the visits' to say (`createVisits` `spend`).
 * @param {string} token @param {"visit" | "call"} use @param {EmbedSettings} settings @param {number} [now]
 * @returns {any}
 */
export function readTicket(token, use, settings, now = Date.now()) {
  const text = String(token || "");
  const parts = text.split(".");
  if (!text || text.length > TICKET_CHARS || parts.length !== 3) throw new TicketRefused("no ticket Filament reads: a JWT signed with Ed25519");
  const head = jsonOf(parts[0]);
  if (head?.alg !== "EdDSA" || head.crit !== undefined) throw new TicketRefused('a ticket is a JWT with alg "EdDSA" and no crit');
  const sig = Buffer.from(parts[2], "base64url");
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
  const key = sig.length === 64 ? settings.keys.find((k) => verify(null, signed, k, sig)) : null;
  if (!key) throw new TicketRefused("the ticket is not signed by this Filament's website");
  const c = jsonOf(parts[1]);
  if (!c) throw new TicketRefused("the ticket's claims do not read as JSON");
  if (c.aud !== settings.name) throw new TicketRefused("the ticket is made out to another Filament");
  if (c.use !== use) throw new TicketRefused(use === "visit" ? "the ticket opens no visit" : "the ticket is for no call");
  const [iat, exp] = [Number(c.iat) * 1000, Number(c.exp) * 1000];
  if (!Number.isFinite(iat) || !Number.isFinite(exp) || exp <= iat || exp - iat > TICKET_MS) throw new TicketRefused(`a ticket says when it was made (iat) and ends (exp), ${TICKET_MS / 1000} seconds later at most`);
  if (now > exp + SKEW_MS) throw new TicketRefused("the ticket ran out: the website makes another");
  if (now < iat - SKEW_MS) throw new TicketRefused("the ticket is made in the future: the website's clock or this machine's is wrong");
  if (typeof c.jti !== "string" || !TICKET_ID.test(c.jti)) throw new TicketRefused("a ticket has an id of its own (jti): 8 to 128 letters, digits, . _ : and -");
  return { ...c, signer: keyMark(key) };
}

/** A line of the website's own words, or null. @param {unknown} v @param {number} most */
const line = (v, most) => (typeof v === "string" && v.trim() && v.length <= most && !/\p{Cc}/u.test(v) ? v.trim() : null);
/** A visitor's id as the website says it, "" for none. @param {unknown} v */
export const visitorIdOf = (v) => {
  const id = line(v, 128) || "";
  return id === UNREAD_VISITOR ? "" : id;
};

/**
 * What a visit's ticket opens, its claims checked against the settings: `sub`, the visitor; `site`, which of the
 * settings' websites shows it; `view`; `opens`; `chats`; `folder`; `approve`; `name`.
 * @param {any} c @param {EmbedSettings} settings @returns {Omit<Visit, "id" | "at" | "until" | "started">}
 */
export function visitClaims(c, settings) {
  const visitor = visitorIdOf(c.sub);
  if (!visitor) throw new TicketRefused("the ticket names no visitor (sub): one line, 128 characters at most", 400);
  const site = siteOf(c.site);
  if (!site || !settings.sites.includes(site)) throw new TicketRefused("the ticket's site is none of this Filament's websites (server.embed.sites)", 403);
  const view = c.view ?? "chat";
  if (view !== "chat" && view !== "full") throw new TicketRefused('the ticket\'s view is "chat" or "full"', 400);
  if (view === "full" && !settings.full) throw new TicketRefused("this Filament opens whole to no ticket (server.embed.full is off)", 403);
  const opens = c.opens ?? view;
  if (opens !== "chat" && opens !== view) throw new TicketRefused('the ticket\'s opens is "chat", or its view', 400);
  if (c.chats != null && !(Array.isArray(c.chats) && c.chats.length <= CHATS_MOST && c.chats.every((/** @type {unknown} */ x) => typeof x === "string" && CHAT_ID.test(x))))
    throw new TicketRefused(`the ticket's chats is a list of chats' ids, ${CHATS_MOST} at most`, 400);
  if (c.folder != null && !line(c.folder, 4096)) throw new TicketRefused("the ticket's folder is a full path", 400);
  return { visitor, name: line(c.name, 80) || "", site, view, opens, chats: c.chats ? [...new Set(/** @type {string[]} */ (c.chats))] : null, folder: line(c.folder, 4096), approve: c.approve === true, signer: String(c.signer || "") };
}

/**
 * Whether the settings as they are now still let a visit go on: its website, its view and the key its ticket was signed
 * with. One they no longer do ends (`createVisits`), what it holds open with it.
 * @param {Visit} v @param {EmbedSettings} settings
 */
export const visitStands = (v, settings) => settings.enabled && settings.sites.includes(v.site) && (v.view !== "full" || settings.full) && settings.keys.some((k) => keyMark(k) === v.signer);

/** The signature of a call's body, as its ticket says it. @param {string | Buffer} raw */
export const bodyMark = (raw) => createHash("sha256").update(raw).digest("base64url");

/** @param {string} secret */
const hashOf = (secret) => createHash("sha256").update(secret).digest("hex");
/** Whose visit it is, in one short word: a website's visitor, whatever their visits. @param {{ site: string, visitor: string }} v */
export const visitorMark = (v) => createHash("sha256").update(`${v.site}\n${v.visitor}`).digest("base64url").slice(0, 12);
/**
 * A visit as said to the rest of Filament: never the hash of what opens it. Its lists of chats are the visit's own, so
 * what a visit holds open sees a chat begun since. @param {KeptVisit} v @returns {Visit}
 */
const shown = ({ hash: _hash, ...v }) => v;

/**
 * The visits open now and the tickets spent, kept in `<dataDir>/embed.json` by hashes alone: a restart signs no visitor
 * out, and takes no ticket a second time. `stands`: whether a visit may go on (`visitStands`), asked at each use of it.
 * @param {{ dataDir?: string | null, now?: () => number, stands?: (v: Visit) => boolean, log?: (level: string, msg: string) => void }} [o]
 */
export function createVisits({ dataDir = null, now = () => Date.now(), stands = () => true, log = () => {} } = {}) {
  const file = dataDir ? join(dataDir, "embed.json") : null;
  /** @type {KeptVisit[]} */
  let visits = [];
  /** Each ticket's id used, and until when it would still be good. @type {Map<string, number>} */
  let spent = new Map();
  if (file)
    try {
      const j = JSON.parse(readFileSync(file, "utf8"));
      visits = (Array.isArray(j?.visits) ? j.visits : []).filter((/** @type {any} */ v) => typeof v?.id === "string" && /^[0-9a-f]{64}$/.test(String(v.hash)) && visitorIdOf(v.visitor) && Number.isFinite(v.until));
      spent = new Map((Array.isArray(j?.spent) ? j.spent : []).filter((/** @type {any} */ x) => Array.isArray(x) && typeof x[0] === "string" && Number.isFinite(x[1])));
    } catch (/** @type {any} */ e) {
      if (e?.code !== "ENOENT") log("warn", `embed: ${file} could not be read (${e?.message || e}): the website's visitors sign in again`);
    }
  /** When each visitor began their newest chats, within the hour, by their mark. @type {Map<string, number[]>} */
  const began = new Map();
  const lately = (/** @type {number[] | undefined} */ times) => (times || []).filter((at) => now() - at < 3_600_000);
  /** Whether the file is behind what is held here. */
  let behind = false;
  const save = () => {
    if (!file) return;
    behind = true;
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, visits, spent: [...spent] }), { mode: 0o600, flush: true });
    replaceFileSync(tmp, file);
    behind = false;
  };
  /** Kept as soon as the disk takes it: a visit that begins or ends does so whether it does or not (`sweep`). */
  const saveSoon = () => {
    try {
      save();
    } catch (/** @type {any} */ e) {
      log("warn", `embed: ${file} could not be written (${e?.message || e}): it is tried again`);
    }
  };
  /** @type {Set<(id: string) => void>} */
  const heard = new Set();
  /** @param {(v: KeptVisit) => boolean} goes */
  const end = (goes) => {
    const gone = visits.filter(goes);
    if (!gone.length) return 0;
    visits = visits.filter((v) => !gone.includes(v));
    for (const v of gone)
      for (const fn of [...heard])
        try {
          fn(v.id);
        } catch (/** @type {any} */ e) {
          log("warn", `embed: what a visit held open could not be ended (${e?.message || e})`);
        }
    return gone.length;
  };
  const sweep = () => {
    const t = now();
    for (const [id, until] of spent) if (t > until) spent.delete(id);
    for (const [who, times] of began) if (!lately(times).length) began.delete(who);
    return end((v) => t >= v.until || !stands(v));
  };
  /** The visit a cookie's secret opens, none past its time nor one the settings end. @param {unknown} secret @returns {KeptVisit | null} */
  const opened = (secret) => {
    const s = String(secret ?? "");
    if (!s.startsWith(TOKEN_PREFIX)) return null;
    const h = hashOf(s);
    const v = visits.find((x) => same(x.hash, h));
    return v && now() < v.until && stands(v) ? v : null;
  };

  return {
    /**
     * A ticket's id taken, once: a second time is refused. Kept before the ticket is acted on, so a stop in between
     * loses that ticket, never answers it twice. @param {{ jti: string, exp: number }} claims
     */
    spend({ jti, exp }) {
      sweep();
      if (spent.has(jti)) throw new TicketRefused("the ticket was used already: the website makes another");
      spent.set(jti, exp * 1000 + SKEW_MS + 1000);
      save();
    },
    /**
     * A visit begun: → it, the secret its cookie holds, said this once, and whether it is one that goes on. A browser
     * holds one of each view, all of one visitor: `had`, the secret it sent of this view, is of the visit this one takes
     * the place of. The same visitor's, from the same website, goes on instead — a second window of theirs, on another
     * chat —, and opens the chats either ticket named. `beside`, of the other view, ends where it is another visitor's
     * (`alone`).
     * @param {Omit<Visit, "id" | "at" | "until" | "started">} claims @param {unknown} [had] @param {unknown} [beside]
     */
    begin(claims, had = null, beside = null) {
      sweep();
      const before = opened(had);
      const by = visitorMark(claims);
      const other = opened(beside);
      const alone = !!other && visitorMark(other) !== by;
      if (other && alone) end((x) => x.id === other.id);
      const theirs = before && before.view === claims.view && visitorMark(before) === by ? before : null;
      if (theirs) {
        if (!claims.chats) theirs.chats = null;
        else theirs.chats?.push(...claims.chats.filter((c) => !theirs.chats?.includes(c)));
        Object.assign(theirs, { name: claims.name, opens: claims.opens, folder: claims.folder, approve: claims.approve, signer: claims.signer, until: now() + VISIT_MS });
        saveSoon();
        return { visit: shown(theirs), secret: String(had), goesOn: true, alone };
      }
      const secret = TOKEN_PREFIX + randomBytes(32).toString("base64url");
      /** @type {KeptVisit} */
      const v = { ...claims, id: randomUUID(), started: [], at: now(), until: now() + VISIT_MS, hash: hashOf(secret) };
      if (before) end((x) => x.id === before.id);
      const first = visits.length >= VISITS_MOST ? visits.reduce((a, b) => (b.until < a.until ? b : a)) : null;
      if (first) end((x) => x === first);
      visits.push(v);
      saveSoon();
      return { visit: shown(v), secret, goesOn: false, alone };
    },
    /** The visit a cookie's secret opens, null for none. @param {unknown} secret @returns {Visit | null} */
    of(secret) {
      const v = opened(secret);
      return v ? shown(v) : null;
    },
    /** Whether a visitor may begin one more chat now: counted where they may. @param {Visit} visit */
    mayStart(visit) {
      const who = visitorMark(visit);
      const times = lately(began.get(who));
      if (times.length >= CHATS_AN_HOUR) return false;
      began.set(who, [...times, now()]);
      return true;
    },
    /** A chat begun in a visit is that visit's too, whatever its ticket named. @param {string} id @param {string} chat */
    started(id, chat) {
      const v = visits.find((x) => x.id === id);
      if (!v || v.started.includes(chat)) return;
      v.started.push(chat);
      saveSoon();
    },
    /** Ends one visit. @param {string} id */
    leave(id) {
      if (end((v) => v.id === id)) saveSoon();
    },
    /** Ends every visit of a visitor's. → how many @param {string} visitor */
    leaveAll(visitor) {
      const n = end((v) => v.visitor === visitor);
      if (n) saveSoon();
      return n;
    },
    /** Ends every visit past its time, and every one the settings no longer let go on, what each holds open with it. */
    sweep() {
      if (sweep() || behind) saveSoon();
    },
    /** Hears a visit's end, by its id. → what stops hearing @param {(id: string) => void} fn */
    onEnd(fn) {
      heard.add(fn);
      return () => void heard.delete(fn);
    },
  };
}
/** @typedef {ReturnType<typeof createVisits>} Visits */

/**
 * Whether a visit opens a chat: one made through the door alone — a chat of the person's here never is —, and of
 * those the ones its ticket names, or its visitor's own where it names none.
 * @param {Visit} visit @param {string} chat @param {string | null} visitor  whose the chat is (`visitorOf`)
 */
export const visitOpens = (visit, chat, visitor) => {
  if (visitor === null || visitor === UNREAD_VISITOR) return false;
  return visit.chats ? visit.chats.includes(chat) || visit.started.includes(chat) : visitor === visit.visitor;
};

/**
 * The website's visitor a chat was made for (`meta.visitor`, kept as it was made through the door), null for any other.
 * @param {{ metaOf?: (id: string, keys: readonly string[]) => any } | null | undefined} archive @param {string | null | undefined} chat
 * @returns {string | null}
 */
export function visitorOf(archive, chat) {
  if (!chat) return null;
  try {
    const v = archive?.metaOf?.(String(chat), ["visitor"])?.visitor;
    return typeof v === "string" ? v : null;
  } catch {
    return UNREAD_VISITOR;
  }
}
