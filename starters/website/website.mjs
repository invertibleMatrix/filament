// A small website that shows Filament's chat to its own visitors, with nothing to install: node website.mjs
// It makes its key pair at the first start, keeps it in website-key.json beside it, and prints the line that starts a
// Filament for it. Each part is said in Filament's guide, "Your website shows the chat".
import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, randomUUID, sign, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
/** This website's address, and Filament's door, as a visitor's browser reaches them. */
const SITE = process.env.SITE || `http://localhost:${PORT}`;
const DOOR = process.env.DOOR || "http://localhost:20347";
/** This Filament's name in the tickets, as its `server.embed.name` says it. */
const NAME = process.env.NAME || "example";
/** Where the chats work, a folder a visitor, on the machine Filament runs on. */
const WORK = process.env.WORK || join(here, "work");

/** The key the tickets are signed with, and the word Filament's feed says to this website. Neither ever goes to a browser. */
const secrets = (() => {
  const file = join(here, "website-key.json");
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const pair = generateKeyPairSync("ed25519");
  const made = { public: pair.publicKey.export({ format: "jwk" }).x, private: pair.privateKey.export({ type: "pkcs8", format: "pem" }), feed: randomBytes(24).toString("base64url") };
  writeFileSync(file, JSON.stringify(made, null, 2), { mode: 0o600 });
  return made;
})();
const key = createPrivateKey(secrets.private);

/** A ticket: what it claims, signed, good for a minute and once. */
function ticket(claims) {
  const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const said = `${part({ alg: "EdDSA" })}.${part({ aud: NAME, iat: now, exp: now + 60, jti: randomUUID(), ...claims })}`;
  return `${said}.${sign(null, Buffer.from(said), key).toString("base64url")}`;
}

/** A call of this website's own to Filament, with a ticket for that call alone. */
async function call(method, path, body) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const mine = ticket({ use: "call", method, path, body: createHash("sha256").update(raw).digest("base64url") });
  const r = await fetch(DOOR + path, { method, headers: { authorization: `Bearer ${mine}`, "content-type": "application/json" }, ...(raw ? { body: raw } : {}) });
  return { status: r.status, ...(await r.json()) };
}

/** The visitors. A real website has its own sign-in here: a ticket must only ever be made for whom it knows is asking. */
const PEOPLE = { ada: "Ada", ben: "Ben" };
const whoAsks = (req) => {
  const id = /(?:^|;\s*)person=(\w+)/.exec(req.headers.cookie || "")?.[1];
  return Object.hasOwn(PEOPLE, id) ? id : "ada";
};

/** What the feed told of each chat. A real website keeps it, and how far it got, in its database. */
const chats = new Map();
let feed = "", upTo = 0;
function take(post) {
  if (post.feed !== feed) [feed, upTo] = [post.feed, 0];
  for (const item of post.items) {
    if (item.n <= upTo) continue;
    upTo = item.n;
    if (item.type === "deleted") {
      chats.delete(item.chat);
      continue;
    }
    const c = chats.get(item.chat) || { id: item.chat, visitor: "", title: "", state: "", usd: 0 };
    if (item.type === "chat") Object.assign(c, { visitor: item.visitor, title: item.title || "" });
    if (item.type === "turn") c.state = item.state;
    if (item.type === "cost") c.usd = Number(item.usd) || 0;
    chats.set(item.chat, c);
  }
}

const read = async (req) => {
  let all = "";
  for await (const part of req.setEncoding("utf8")) if ((all += part).length > 8_000_000) throw new Error("too long");
  return all;
};
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const server = createServer(async (req, res) => {
  const json = (status, body, more = {}) => res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...more }).end(JSON.stringify(body));
  try {
    const path = new URL(req.url, SITE).pathname;
    const asked = `${req.method} ${path}`;
    if (asked === "GET /") {
      const page = readFileSync(join(here, "page.html"), "utf8").replaceAll("{{door}}", DOOR).replaceAll("{{person}}", whoAsks(req));
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(page);
    }
    // Filament's feed, which says the word it was given: kept first, then answered.
    if (asked === "POST /filament") {
      if (!same(req.headers.authorization || "", `Bearer ${secrets.feed}`)) return json(401, { error: "not this website's Filament" });
      take(JSON.parse(await read(req)));
      return json(200, { ok: true });
    }
    // Everything a browser changes here is asked by this website's own page.
    if (req.method !== "GET" && req.headers.origin !== SITE) return json(403, { error: "asked from another website" });
    const person = whoAsks(req);
    if (asked === "POST /ticket") {
      const folder = join(WORK, person);
      mkdirSync(folder, { recursive: true });
      return json(200, { ticket: ticket({ use: "visit", sub: person, name: PEOPLE[person], site: SITE, folder }) });
    }
    if (asked === "GET /chats") return json(200, { chats: [...chats.values()].filter((c) => c.visitor === person) });
    const gone = /^DELETE \/chats\/([\w-]+)$/.exec(asked)?.[1];
    if (gone) {
      if (chats.get(gone)?.visitor !== person) return json(404, { error: "no such chat of yours" });
      const { status, error } = await call("DELETE", `/embed/v1/chats/${gone}`);
      return json(status, { ok: !error, error });
    }
    const other = /^POST \/be\/(\w+)$/.exec(asked)?.[1];
    if (other && Object.hasOwn(PEOPLE, other)) return json(200, { ok: true }, { "set-cookie": `person=${other}; Path=/; HttpOnly; SameSite=Lax` });
    json(404, { error: "not found" });
  } catch (e) {
    json(500, { error: e.message });
  }
});

server.listen(PORT, () => {
  const settings = JSON.stringify({ name: NAME, keys: [secrets.public], sites: [SITE], feed: { url: `${SITE}/filament`, token: secrets.feed } });
  console.log(`The website is at ${SITE}

Start a Filament for it, in another terminal:
  Linux, a Mac:  FILAMENT_EMBED='${settings}' filament start
  PowerShell:    $env:FILAMENT_EMBED='${settings}'; filament start`);
});
