// @ts-check
// The home's router asked to hand one of its outside ports on to this machine, and to take it back (the way in from
// anywhere, 12-25): UPnP as nearly every home router has it, NAT-PMP where that one does not answer. Only a router on
// this machine's own network is asked, at the address it answered from: what it says of another address is not followed.
// A port is always named, never 0, which some routers take as every port there is (Tailscale's TS-2023-006). A port is
// lent for a time and asked for again before it ends (open-port.js), so one is not left open by a Filament that is gone.
//
// Where the router stands behind another, or a provider that shares one address among homes, the address it says is no
// outside one: that is asked of a server that answers what it sees (STUN), and nothing but that question goes there.
import { randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import http from "node:http";
import { lanIps } from "../lan-tls.js";

/** Where UPnP devices are asked who they are. */
const SSDP = Object.freeze({ address: "239.255.255.250", port: 1900 });
/** What a router's port forwarding is known by, the newer first. */
const SERVICES = Object.freeze(["urn:schemas-upnp-org:service:WANIPConnection:2", "urn:schemas-upnp-org:service:WANIPConnection:1", "urn:schemas-upnp-org:service:WANPPPConnection:1"]);
const SEARCHES = Object.freeze(["urn:schemas-upnp-org:device:InternetGatewayDevice:2", "urn:schemas-upnp-org:device:InternetGatewayDevice:1", ...SERVICES]);
/** How long the network's devices are heard, and how long one call to a router may take. */
const SEARCH_MS = 2500;
const CALL_MS = 5000;
/** How long one question over UDP waits for its answer at first, twice as long each time it is asked again. */
const HEAR_MS = 250;
/** The most read of what a router says of itself. */
const SAID_MOST = 64 * 1024;
/** How many places are read where a router may say what it is, and how many one device may name. */
const URLS_MOST = 24;
const URLS_EACH = 3;
const PMP_PORT = 5351;
/** The server asked what address this home has from outside: Cloudflare's, free for anyone's use. */
const STUN = Object.freeze({ host: "stun.cloudflare.com", port: 3478 });

/** Why a router did not do it: `taken`, the port is another's there; `refused`, it hands on none, or not to this machine; `lasting`, it lends no port for a time alone. */
export class RouterError extends Error {
  /** @param {string} message @param {"taken" | "refused" | "lasting" | "silent"} why */
  constructor(message, why) {
    super(message);
    this.why = why;
  }
}

/**
 * A router that hands ports on. `here`: this machine's address on its network; `address`: what it says is its outside
 * address, "" where it says none.
 * @typedef {{ kind: "upnp" | "pmp", at: string, here: string,
 *   open: (o: { outside: number, inside: number, seconds: number }) => Promise<{ outside: number, seconds: number }>,
 *   shut: (o: { outside: number, inside: number }) => Promise<void>, address: () => Promise<string> }} Router
 */

/** An IPv4 address's four numbers, or null. @param {unknown} ip */
const partsOf = (ip) => {
  const p = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip ?? "").trim())?.slice(1).map(Number);
  return p?.every((n) => n < 256) ? p : null;
};
/**
 * What an IPv4 address is to a machine elsewhere: `outside`, one it can be reached at; `shared`, a provider's own network
 * whose homes share an address (RFC 6598); `home`, a home's or this machine's own; "" for none.
 * @param {unknown} ip @returns {"outside" | "shared" | "home" | ""}
 */
export function kindOfAddress(ip) {
  const p = partsOf(ip);
  if (!p) return "";
  const [a, b] = p;
  if (a === 0 || a >= 224) return "";
  if (a === 100 && b >= 64 && b < 128) return "shared";
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) ? "home" : "outside";
}

/** Text as an XML element holds it. @param {string | number} s */
const xml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/**
 * The tags of what a router said, in turn: each one's name in small letters and without its prefix, "/" before an end's,
 * and the text after it. Read once through, whatever it holds: anything on the network may answer as a router.
 * @param {string} text
 */
function* tags(text) {
  for (let at = text.indexOf("<"), next = 0; at >= 0; at = next) {
    next = text.indexOf("<", at + 1);
    const piece = text.slice(at + 1, next < 0 ? undefined : next);
    const end = piece.indexOf(">");
    if (end < 0) continue;
    const name = piece.slice(0, end).split(/[\s/]+/).find(Boolean) ?? "";
    yield { name: (piece[0] === "/" ? "/" : "") + name.slice(name.lastIndexOf(":") + 1).toLowerCase(), text: piece.slice(end + 1).trim() };
  }
}
/** The first element of a name, its text; "" where there is none. @param {string} text @param {string} name */
const inside = (text, name) => {
  for (const t of tags(text)) if (t.name === name.toLowerCase()) return t.text;
  return "";
};
/** The services a device says it has. @param {string} text */
const servicesOf = (text) => {
  /** @type {{ type: string, control: string }[]} */
  const all = [];
  let open = false;
  for (const { name, text: said } of tags(text)) {
    if (name === "service") open = !!all.push({ type: "", control: "" });
    else if (name === "/service") open = false;
    else if (open && name === "servicetype") all[all.length - 1].type ||= said;
    else if (open && name === "controlurl") all[all.length - 1].control ||= said;
  }
  return all;
};

/**
 * One call to a router, from this machine's address on its network. @param {string} url
 * @param {{ here: string, method?: string, headers?: Record<string, string>, body?: string, ms?: number }} o
 * @returns {Promise<{ status: number, text: string }>}
 */
const ask = (url, { here, method = "GET", headers = {}, body, ms = CALL_MS }) =>
  new Promise((resolve, reject) => {
    const req = http.request(url, { method, agent: false, localAddress: here, headers: { ...headers, ...(body === undefined ? {} : { "content-length": String(Buffer.byteLength(body)) }) }, signal: AbortSignal.timeout(ms) }, (res) => {
      /** @type {Buffer[]} */
      const parts = [];
      let size = 0;
      res.on("data", (/** @type {Buffer} */ b) => {
        size += b.length;
        if (size > SAID_MOST) return void req.destroy(new Error("it said more than a router says of itself"));
        parts.push(b);
      });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(parts).toString("utf8") }));
      res.on("error", reject);
    });
    // One that changes the protocol says no more as a router, and Node says so of it by this alone.
    req.on("upgrade", (_res, socket) => (socket.destroy(), reject(new Error("it does not answer as a router does"))));
    req.on("error", reject);
    req.end(body);
  });

/** The devices on one of this machine's networks that say they hand ports on: where each says what it is. @param {string} here @param {{ to: { address: string, port: number }, ms: number }} o @returns {Promise<string[]>} */
const search = (here, { to, ms }) =>
  new Promise((resolve) => {
    /** Whose each is, by its address: where one is read, each device gives a few and no more. @type {Map<string, string>} */
    const found = new Map();
    const s = createSocket("udp4");
    const end = () => {
      clearTimeout(timer);
      try {
        s.close();
      } catch {}
      resolve([...found.keys()]);
    };
    const timer = setTimeout(end, ms);
    s.once("error", end);
    s.on("message", (msg, from) => {
      const at = /^location:\s*(\S+)/im.exec(msg.toString("latin1"))?.[1];
      try {
        const u = new URL(String(at));
        // It speaks for itself alone, at the address it answered from.
        if (u.protocol === "http:" && u.hostname === from.address && kindOfAddress(from.address) === "home" && found.size < URLS_MOST && [...found.values()].filter((ip) => ip === from.address).length < URLS_EACH) found.set(u.href, from.address);
      } catch {}
    });
    s.bind(0, here, () => {
      try {
        s.setMulticastInterface(here);
        s.setMulticastTTL(2);
      } catch {}
      for (const st of SEARCHES) s.send(`M-SEARCH * HTTP/1.1\r\nHOST: ${to.address}:${to.port}\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: ${st}\r\n\r\n`, to.port, to.address, () => {});
    });
  });

/** A router by what it says at `url`: its port forwarding, where it has one. @param {string} url @param {string} here @returns {Promise<Router | null>} */
async function upnpAt(url, here) {
  const { status, text } = await ask(url, { here });
  if (status !== 200) return null;
  const all = servicesOf(text);
  const service = SERVICES.map((t) => all.find((s) => s.type === t && s.control)).find(Boolean);
  if (!service) return null;
  const control = new URL(service.control.replaceAll("&amp;", "&"), url);
  if (control.host !== new URL(url).host || control.protocol !== "http:") return null;

  /** @param {string} action @param {Record<string, string | number>} [args] */
  const call = async (action, args = {}) => {
    const body = `<?xml version="1.0"?>\r\n<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${service.type}">${Object.entries(args).map(([k, v]) => `<${k}>${xml(v)}</${k}>`).join("")}</u:${action}></s:Body></s:Envelope>\r\n`;
    /** @type {{ status: number, text: string }} */
    let r;
    try {
      r = await ask(control.href, { here, method: "POST", body, headers: { "content-type": 'text/xml; charset="utf-8"', soapaction: `"${service.type}#${action}"` } });
    } catch (/** @type {any} */ e) {
      throw new RouterError(`your router did not answer: ${e?.name === "TimeoutError" ? "it took too long" : e?.code || e?.message || e}`, "silent");
    }
    if (r.status === 200) return r.text;
    const code = Number(inside(r.text, "errorCode")) || r.status;
    const words = inside(r.text, "errorDescription");
    throw Object.assign(new RouterError(`your router said no${words ? `: ${words.slice(0, 120)}` : ""} (${code})`, code === 718 ? "taken" : code === 725 ? "lasting" : "refused"), { code });
  };
  /** Who a port is handed on to there: this machine's port, another's, or no one. @param {number} outside @param {number} port */
  const holder = async (outside, port) => {
    try {
      const t = await call("GetSpecificPortMappingEntry", { NewRemoteHost: "", NewExternalPort: outside, NewProtocol: "TCP" });
      const [client, at] = [inside(t, "NewInternalClient"), Number(inside(t, "NewInternalPort"))];
      return !client ? "none" : client === here && at === port ? "here" : "other";
    } catch (e) {
      if (e instanceof RouterError && e.why === "silent") throw e;
      return "none";
    }
  };
  return {
    kind: "upnp",
    at: control.hostname,
    here,
    async open({ outside, inside: port, seconds }) {
      named(outside);
      // Several routers hand a port on anew with no word that it was another's.
      if ((await holder(outside, port)) === "other") throw new RouterError(`port ${outside} is another machine's at your router`, "taken");
      const args = { NewRemoteHost: "", NewExternalPort: outside, NewProtocol: "TCP", NewInternalPort: port, NewInternalClient: here, NewEnabled: 1, NewPortMappingDescription: "Filament", NewLeaseDuration: seconds };
      try {
        await call("AddPortMapping", args);
      } catch (e) {
        if (!(e instanceof RouterError) || e.why !== "lasting") throw e;
        await call("AddPortMapping", { ...args, NewLeaseDuration: 0 });
        seconds = 0;
      }
      return { outside, seconds };
    },
    async shut({ outside, inside: port }) {
      if ((await holder(outside, port)) === "here") await call("DeletePortMapping", { NewRemoteHost: "", NewExternalPort: outside, NewProtocol: "TCP" });
    },
    address: async () => {
      const ip = inside(await call("GetExternalIPAddress").catch(() => ""), "NewExternalIPAddress");
      return kindOfAddress(ip) ? ip : "";
    },
  };
}

/** @param {number} port */
const named = (port) => {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RouterError(`no port to open: ${port}`, "refused");
};

/** One question to a server over UDP, asked again as none answers; null where none did. @param {{ here?: string, to: { host: string, port: number }, say: Buffer, hear: (msg: Buffer) => any, hearMs: number, tries?: number }} o */
const askUdp = ({ here, to, say, hear, hearMs, tries = 3 }) =>
  new Promise((/** @type {(v: any) => void} */ resolve) => {
    const s = createSocket("udp4");
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    let left = tries;
    const end = (/** @type {any} */ v) => {
      clearTimeout(timer);
      try {
        s.close();
      } catch {}
      resolve(v);
    };
    const send = () => {
      if (!left--) return end(null);
      s.send(say, to.port, to.host, (e) => void (e && end(null)));
      timer = setTimeout(send, hearMs * 2 ** (tries - left - 1));
    };
    s.once("error", () => end(null));
    s.on("message", (msg) => {
      const v = hear(msg);
      if (v !== undefined) end(v);
    });
    s.bind(0, here, send);
  });

/** What a NAT-PMP router's numbers mean (RFC 6886 3.5). */
const PMP_SAID = /** @type {Record<number, string>} */ (Object.freeze({ 1: "it speaks another version", 2: "it is set to open no port", 3: "it has no address of its own from its provider yet", 4: "it has no room for another", 5: "it does not know how" }));
/** A router asked over NAT-PMP; null where none answers. @param {string} at @param {string} here @param {{ port: number, hearMs: number }} o @returns {Promise<Router | null>} */
async function pmpAt(at, here, { port, hearMs }) {
  /** @param {Buffer} say @param {number} op @param {number} size */
  const call = async (say, op, size) => {
    const got = await askUdp({ here, to: { host: at, port }, say, hearMs, hear: (m) => (m.length >= 4 && m[0] === 0 && m[1] === 128 + op ? m : undefined) });
    if (!got) throw new RouterError("your router did not answer", "silent");
    const code = got.readUInt16BE(2);
    if (code || got.length < size) throw new RouterError(`your router said no: ${PMP_SAID[code] ?? "its answer made no sense"}`, "refused");
    return /** @type {Buffer} */ (got);
  };
  const address = () => call(Buffer.from([0, 0]), 0, 12).then((m) => [...m.subarray(8, 12)].join("."));
  /** @param {{ outside: number, inside: number, seconds: number }} o */
  const map = ({ outside, inside: port, seconds }) => {
    const b = Buffer.alloc(12);
    b[1] = 2;
    b.writeUInt16BE(port, 4);
    b.writeUInt16BE(outside, 6);
    b.writeUInt32BE(seconds, 8);
    return call(b, 2, 16);
  };
  try {
    await address();
  } catch (e) {
    if (e instanceof RouterError && e.why === "silent") return null;
  }
  return {
    kind: "pmp",
    at,
    here,
    async open(o) {
      named(o.outside);
      const m = await map(o);
      const got = m.readUInt16BE(10);
      // It gives another where the one asked for is taken: only the one that is told to the other machines will do.
      if (got !== o.outside) {
        await map({ outside: 0, inside: o.inside, seconds: 0 }).catch(() => {});
        throw new RouterError(`port ${o.outside} is another machine's at your router`, "taken");
      }
      return { outside: got, seconds: m.readUInt32BE(12) };
    },
    shut: (o) => map({ outside: 0, inside: o.inside, seconds: 0 }).then(() => {}),
    address: () => address().then((ip) => (kindOfAddress(ip) ? ip : ""), () => ""),
  };
}

/**
 * The router of one of this machine's networks that hands ports on; null where none does.
 * @param {{ here?: readonly string[], ssdp?: { address: string, port: number }, searchMs?: number, pmpPort?: number, hearMs?: number }} [o]  `here`: this machine's addresses on its networks
 * @returns {Promise<Router | null>}
 */
export async function findRouter({ here = lanIps(), ssdp = SSDP, searchMs = SEARCH_MS, pmpPort = PMP_PORT, hearMs = HEAR_MS } = {}) {
  const said = await Promise.all(here.map(async (ip) => (await search(ip, { to: ssdp, ms: searchMs })).map((url) => ({ url, ip }))));
  const routers = await Promise.all(said.flat().map(({ url, ip }) => upnpAt(url, ip).catch(() => null)));
  const upnp = routers.find(Boolean);
  if (upnp) return upnp;
  // NAT-PMP is asked at the router's own address, which a home's is by habit: the first of its network.
  const others = await Promise.all(here.map((ip) => pmpAt([...(partsOf(ip) ?? []).slice(0, 3), 1].join("."), ip, { port: pmpPort, hearMs }).catch(() => null)));
  return others.find(Boolean) ?? null;
}

/**
 * The address this home has from outside, as a server there sees it (STUN, RFC 8489); "" where none answered.
 * @param {{ server?: { host: string, port: number }, hearMs?: number }} [o]
 */
export async function outsideAddress({ server = STUN, hearMs = HEAR_MS } = {}) {
  const id = randomBytes(12);
  const COOKIE = 0x2112a442;
  const say = Buffer.alloc(20);
  say.writeUInt16BE(1, 0);
  say.writeUInt32BE(COOKIE, 4);
  id.copy(say, 8);
  const ip = await askUdp({
    to: server,
    say,
    hearMs,
    hear: (m) => {
      if (m.length < 20 || m.readUInt16BE(0) !== 0x0101 || m.readUInt32BE(4) !== COOKIE || !m.subarray(8, 20).equals(id)) return undefined;
      for (let i = 20; i + 4 <= m.length; ) {
        const [type, size] = [m.readUInt16BE(i), m.readUInt16BE(i + 2)];
        // XOR-MAPPED-ADDRESS, an IPv4 one.
        if (type === 0x0020 && size >= 8 && i + 12 <= m.length && m[i + 5] === 1) return [24, 16, 8, 0].map((s) => (((m.readUInt32BE(i + 8) ^ COOKIE) >>> 0) >>> s) & 255).join(".");
        i += 4 + size + ((4 - (size % 4)) % 4);
      }
      return "";
    },
  });
  return kindOfAddress(ip) === "outside" ? String(ip) : "";
}
