// @ts-check
// A website that shows Filament, stood in: the key it signs with, its tickets, its visitors' browsers and its own calls,
// as a test's Filament meets them at the door (src/http/embed-door.js).
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { VISIT_COOKIES } from "../../src/http/embed-door.js";
import { anthropicReply, fakeUpstream, startApp } from "./app.js";
import { scratchDir } from "./scratch.js";

export const SITE = "https://site.example";

/** @param {{ name?: string, site?: string }} [o] */
export function website({ name = "hosted", site = SITE } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const key = String(publicKey.export({ format: "jwk" }).x);
  const part = (/** @type {any} */ v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
  /**
   * A ticket of the website's: `claims` over a good one's, a claim said `undefined` left out.
   * @param {Record<string, any>} claims @param {{ head?: any, signer?: import("node:crypto").KeyObject }} [o]
   */
  const ticket = (claims, { head = { alg: "EdDSA", typ: "JWT" }, signer = privateKey } = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const said = `${part(head)}.${part({ aud: name, iat: now, exp: now + 60, jti: randomUUID(), ...claims })}`;
    return `${said}.${sign(null, Buffer.from(said), signer).toString("base64url")}`;
  };
  return {
    key,
    name,
    site,
    ticket,
    /** `server.embed` as a Filament this website shows is set. @param {Record<string, any>} [more] */
    settings: (more = {}) => ({ enabled: true, host: "127.0.0.1", port: 0, name, keys: [key], sites: [site], full: false, memory: false, ...more }),
    /** The ticket a visitor comes in with. @param {Record<string, any>} [claims] */
    visit: (claims = {}) => ticket({ use: "visit", sub: "ana", site, ...claims }),
    /**
     * A call of the website's own. @param {string} door @param {string} method @param {string} path @param {any} [body]
     * @param {Record<string, any>} [claims]
     */
    call: async (door, method, path, body = undefined, claims = {}) => {
      const raw = body === undefined ? "" : JSON.stringify(body);
      const signed = ticket({ use: "call", method, path, body: createHash("sha256").update(raw).digest("base64url"), ...claims });
      const r = await fetch(door + path, { method, headers: { authorization: `Bearer ${signed}`, ...(raw ? { "content-type": "application/json" } : {}) }, ...(raw ? { body: raw } : {}) });
      return { status: r.status, body: /** @type {any} */ (await r.json()) };
    },
  };
}

/** A visitor's browser at the door: what it holds is its cookies, a visit's each, by the view it is of. @param {string} door */
export function browser(door) {
  /** @type {Record<string, string>} */
  const jar = {};
  /** The view it came in by last. */
  let view = "chat";
  const headers = (/** @type {Record<string, string>} */ more = {}) => {
    const held = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${VISIT_COOKIES[/** @type {"chat"} */ (k)]}=${v}`);
    return { ...(held.length ? { cookie: ["theme=dark", ...held].join("; ") } : {}), "sec-fetch-site": "same-origin", ...more };
  };
  /** @param {string} path @param {{ method?: string, body?: any, headers?: Record<string, string> }} [o] */
  const ask = async (path, { method = "GET", body = undefined, headers: more = {} } = {}) => {
    const r = await fetch(door + path, {
      method,
      redirect: "manual",
      headers: headers({ ...(method === "GET" ? {} : { origin: door, "content-type": "application/json" }), ...more }),
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    for (const c of r.headers.getSetCookie())
      for (const [of, name] of Object.entries(VISIT_COOKIES))
        if (c.startsWith(`${name}=`)) {
          jar[of] = c.slice(name.length + 1, c.indexOf(";"));
          if (jar[of]) view = of;
        }
    return r;
  };
  return {
    ask,
    headers,
    jar,
    get cookie() {
      return jar[view] || "";
    },
    set cookie(v) {
      jar[view] = v;
    },
    /** A request and its answer read as JSON. @param {string} path @param {any} [o] @returns {Promise<{ status: number, body: any }>} */
    async json(path, o) {
      const r = await ask(path, o);
      const text = await r.text();
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
      return { status: r.status, body };
    },
    /** @param {string} ticket @returns {Promise<{ status: number, body: any }>} */
    async enter(ticket) {
      const r = await ask("/embed/enter", { method: "POST", body: { ticket } });
      return { status: r.status, body: await r.json() };
    },
    /** @param {string} [path] @param {Record<string, string>} [more] */
    socket: (path = "/api/runs/socket", more = {}) => new WebSocket(door.replace(/^http/, "ws") + path, /** @type {any} */ ({ headers: headers({ origin: door, ...more }) })),
  };
}

/** The pack a hosted Filament starts with: a lead that goes without the shell, and a worker. @param {Record<string, any>} [lead] */
export function teamPack(lead = {}) {
  const dir = scratchDir("filament-embed-pack-");
  const card = (/** @type {any} */ c) => ({ goodFor: "The game", thinks: "", may: "edit", ...c });
  writeFileSync(join(dir, "pack.json"), JSON.stringify({ version: 1, name: "Team", agent: "lead", lock: true, settings: { "loop.permissions": "edit" } }));
  writeFileSync(
    join(dir, "agents.json"),
    JSON.stringify({
      version: 1,
      agents: {
        lead: card({ tag: "lead", name: "Lead", meta: true, thinks: "You lead the team.", models: [EMBED_MODEL], toolsOff: ["shell"], ...lead }),
        artist: card({ tag: "artist", name: "Artist", thinks: "You draw." }),
      },
    }),
  );
  return dir;
}
/** What the model's provider says where a turn fails: nothing of it is a visitor's. */
export const BROKEN = "secret-provider m-1: no credit on key sk-live, read from /srv/keys/a";
/** The model the pack's lead names, answered by Filament's own loop. */
export const EMBED_MODEL = "agent/m-1";

/**
 * A model that does what the newest message says: `PICK` asks a question, `WRITE a.txt` writes a file, `READ a.txt` reads one, `RUN` a command, `TEAM`
 * launches a sub-agent, `BREAK` fails as a provider does, in `BROKEN`, `HOLD` answers once `release()` is called; anything else is answered in words.
 */
export function brain() {
  /** @type {(() => void)[]} */
  const held = [];
  const uses = (/** @type {string} */ name, /** @type {any} */ input) =>
    anthropicReply("", { model: "m-1", stop: "tool_use", blocks: /** @type {any} */ ([{ type: "tool_use", id: `call_${name}`, name, input }]) });
  return {
    release: () => held.splice(0).forEach((go) => go()),
    get holds() {
      return held.length;
    },
    /** @param {any} call */
    async script(call) {
      if (call.kind !== "anthropic") return undefined;
      const last = call.body.messages.at(-1);
      const blocks = Array.isArray(last?.content) ? last.content : [];
      const said = typeof last?.content === "string" ? last.content : blocks.map((/** @type {any} */ b) => b?.text ?? "").join("\n");
      if (!blocks.some((/** @type {any} */ b) => b?.type === "tool_result")) {
        if (/PICK/.test(said)) return uses("ask", { question: "Which colour?", options: ["red", "blue"] });
        const file = /WRITE (\S+)/.exec(said)?.[1];
        if (file) return uses("write", { path: file, content: "hello" });
        const read = /READ (\S+)/.exec(said)?.[1];
        if (read) return uses("read", { path: read });
        if (/RUN/.test(said)) return uses("bash", { command: "echo hello" });
        if (/TEAM/.test(said)) return uses("agent", { description: "Look round", prompt: "Say what you see." });
      }
      if (/BREAK/.test(said)) return { status: 400, json: { type: "error", error: { type: "invalid_request_error", message: BROKEN } } };
      if (/HOLD/.test(said)) await new Promise((go) => held.push(() => go(undefined)));
      return anthropicReply("MODEL ANSWER", { model: "m-1" });
    },
  };
}

/**
 * A Filament a website shows: started with the pack, its door open, its model the `brain` above.
 * @param {{ embed?: Record<string, any>, lead?: Record<string, any>, configure?: (cfg: any) => void, start?: Record<string, any> }} [o]
 */
export async function hosted({ embed = {}, lead = {}, configure = () => {}, start = {} } = {}) {
  const site = website();
  const mind = brain();
  const up = await fakeUpstream(mind.script);
  const folder = scratchDir("filament-embed-work-");
  const t = await startApp({
    memory: true,
    configure: (cfg) => {
      cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
      cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
      cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "ask", roots: [], readerModel: "" };
      cfg.server.embed = site.settings(embed);
      configure(cfg);
    },
    ...start,
    overrides: { pack: teamPack(lead), ...start.overrides },
  });
  const door = `http://127.0.0.1:${/** @type {any} */ (t.started).embed.listening?.port}`;
  return {
    t,
    site,
    up,
    mind,
    folder,
    door,
    archive: /** @type {any} */ (t.app.memory).archive,
    /** A visitor's browser, let in. @param {Record<string, any>} [claims] */
    async visitor(claims = {}) {
      const b = browser(door);
      const r = await b.enter(site.visit({ folder, ...claims }));
      if (r.status !== 200) throw new Error(`the ticket was refused: ${r.status} ${JSON.stringify(r.body)}`);
      return b;
    },
    /** A chat the visitor starts: its id. @param {ReturnType<typeof browser>} b @returns {Promise<string>} */
    async chat(b) {
      const r = await b.json("/api/sessions", { method: "POST", body: {} });
      if (r.status !== 200) throw new Error(`the chat was refused: ${r.status} ${JSON.stringify(r.body)}`);
      return String(r.body.id);
    },
    /** A chat of the person's own here. @param {Record<string, any>} [body] @returns {Promise<string>} */
    async own(body = {}) {
      const r = await t.api("/api/sessions", { method: "POST", body: { cwd: folder, settings: {}, ...body } });
      return String((await r.json()).id);
    },
    async stop() {
      mind.release();
      await t.stop();
      await up.close();
    },
  };
}
