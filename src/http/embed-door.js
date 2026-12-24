// @ts-check
// The door a website's visitors come in by, where Filament is shown inside that website (`server.embed`): a listener of
// its own, plain http on loopback, which the machine's host or a proxy gives an https address. Nothing at it is this
// computer (guards.js `takeVisitorSocket`): a visitor is who their visit's cookie says, a visit begins with a ticket the
// website signed (services/embed.js), and the website's own calls each carry one. What comes in is held to an address
// list: the page that takes the ticket, the chat page and its files, the admin API as its gate answers a visitor
// (admin/embed.js), the run socket, and the website's calls. Anything else — the model endpoints, MCP, a hook, an
// artifact, the docs — is not there.
import http from "node:http";
import { sendJson } from "../app/pipeline/respond.js";
import { artifactNameOfHost } from "../core/artifacts.js";
import { costOf } from "../core/chat-export.js";
import { FILAMENT_MARK, lowerHeaders } from "../core/headers.js";
import { stateWords } from "../core/running-state.js";
import { grantsOf } from "../services/devices.js";
import { usageOf } from "../services/spend.js";
import { TicketRefused, UNREAD_VISITOR, VISIT_MS, bodyMark, readTicket, visitClaims, visitorIdOf, visitorMark, visitorOf } from "../services/embed.js";
import { GUEST_BODY_BYTES, guestChats } from "./admin/embed.js";
import { hostNameOf, ownOrigin, readBody, sayVisitor, takeVisitorSocket } from "./guards.js";
import { serveStatic } from "./static.js";

/** @typedef {import("../services/embed.js").Visit} Visit */
/** @typedef {import("../services/embed.js").EmbedSettings} EmbedSettings */
/** @typedef {import("node:http").IncomingMessage} Req */
/** @typedef {import("node:http").ServerResponse} Res */

/** @typedef {import("../services/embed.js").VisitView} VisitView */
/**
 * A visit's cookie: this address's alone, over https alone, and apart for each website that shows it. One of each view:
 * a visitor's chat goes on in one window while another shows the whole of Filament.
 * @type {Readonly<Record<VisitView, string>>}
 */
export const VISIT_COOKIES = Object.freeze({ chat: "__Host-filament_visit", full: "__Host-filament_full" });
/** @param {VisitView} view @param {string} value @param {number} seconds */
const visitCookie = (view, value, seconds) => `${VISIT_COOKIES[view]}=${value}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${seconds}`;
/** Where a browser takes its ticket to, and the chat page a visit opens. */
export const EMBED_PAGE = "/embed";
const CHAT_PAGE = "/ui/harness.html";
const CONSOLE_PAGES = Object.freeze(["/ui", "/ui/", "/ui/index.html"]);
/** The files pages are built of, by a clean address. */
const ASSET = /^\/ui\/(?:b\/[0-9a-f]{12}\/)?[A-Za-z0-9_./-]+\.(?:js|mjs|css|svg|png|ico|woff2)$/;
/** A ticket's request, and a call's answer to a visitor whose visit is over. */
const ENTER_BYTES = 64 * 1024;
/** Nobody has shown a ticket yet: its body is this long on its way at most. */
const ENTER_MS = 10_000;
/** The most connections the door holds at once. */
const CONNECTIONS = 4096;
/** The most one visit holds open at once: its streams, its sockets, its requests going on. */
const HELD_MOST = 100;
/** The bodies of a visitor's requests being read at once, all together: two of the largest (admin/embed.js). */
const READING_BYTES = 2 * GUEST_BODY_BYTES;
const TOO_MUCH = "this page asks for too much at once: try again in a moment";
export const NO_VISIT = "this visit is over: open the chat from its website again";
/** An answer to a page whose visitor is no longer this browser's. */
const OTHER_VISIT = "another visitor came in by this browser: open the chat from its website again";
/** How often the visits past their time are looked for. */
const SWEEP_MS = 60_000;
/** How long an answer a visit's end finds not begun yet may still take before it is cut. */
const END_GRACE_MS = 1000;

/**
 * The headers a request keeps past this door, beside a browser's own `sec-` ones: what the pages send. Every other —
 * a key, a proxy's word on where it came from, a header Filament's own calls carry — goes no further.
 */
const KEPT_HEADERS = new Set([
  "host", "connection", "upgrade", "content-type", "content-length", "transfer-encoding", "accept", "accept-encoding", "accept-language", "user-agent",
  "origin", "range", "last-event-id", "if-none-match", "x-filament-ui", "x-filament-tab", "x-filament-take", "x-filament-sent-at",
]);

/** The path of a request's target, null for one no address reads. @param {Req} req */
const urlOf = (req) => {
  try {
    return new URL(String(req.url || ""), "http://x");
  } catch {
    return null;
  }
};

/**
 * Whose page an address is of: its view, "" where it does not say, and its visitor's mark; null for an address of no
 * page of a visit's. A page's own requests name it as where they come from, and in a header of theirs (ui/harness/lib/visit.js)
 * for a browser that says no such thing; a socket and the events' stream say it in their address.
 * @param {URL | null} url @returns {{ view: VisitView | "", who: string } | null}
 */
const pageAt = (url) => {
  if (!url) return null;
  const view = url.searchParams.get("visit");
  if (url.pathname !== CHAT_PAGE && !CONSOLE_PAGES.includes(url.pathname) && !view) return null;
  return { view: view === "chat" || view === "full" ? view : "", who: url.searchParams.get("who") || "" };
};

/** Refused, with the words its caller reads. @param {number} status @param {string} message */
const refused = (status, message) => new TicketRefused(message, status);

/**
 * @param {{
 *   settings: () => EmbedSettings, visits: import("../services/embed.js").Visits,
 *   front: (req: Req, res: Res) => unknown,
 *   upgrades: { runs: (req: Req, socket: import("node:stream").Duplex, head: Buffer) => boolean, terminal: (req: Req, socket: import("node:stream").Duplex, head: Buffer) => unknown },
 *   archive: () => any, sessions: () => any,
 *   call: (path: string, body: unknown) => Promise<Response>, modelProblem: (name: string) => string | null, messages: Pick<import("../app/site-messages.js").SiteMessages, "send">,
 *   work: Pick<import("../app/work-now.js").WorkNow, "look">, memorySpent?: () => import("../services/records.js").MemorySpent[],
 *   feed?: Pick<ReturnType<typeof import("../app/outside-feed.js").createOutsideFeed>, "tells" | "waits">, copyOf?: (chat: string) => any[],
 *   picture?: (ref: string) => { type: string, bytes: Buffer } | null,
 *   machine?: () => { number: number, data: import("../services/safe-copies.js").DataState } | null, begun?: () => boolean,
 *   port: () => number, ready: () => boolean, maxBytes: () => number,
 *   log?: (level: string, msg: string) => void, sweepMs?: number,
 * }} o  `modelProblem`: why a chat can go on no such model; `memorySpent`: what memory's own calls cost so far, which no chat's cost holds; `feed`, `copyOf`: which chats the website is told of beside its visitors', and one's turns readable
 *   (core/chat-export.js); `picture`: one kept here, by its name; `machine`: this machine's number and what its start found of the data, where the data folder moves between machines; `begun`: the start is done, whether or not the archive opened; `front`: the front door, which the admin API is asked through; `call`: a POST to Filament's own admin API as this
 *   computer (services/loopback.js), which the website's calls are done by
 */
export function createEmbedDoor({ settings, visits, front, upgrades, archive, sessions, call, modelProblem, messages, work, memorySpent = () => [], feed = { tells: () => false, waits: () => null }, copyOf = () => [], picture = () => null, machine = () => null, port, ready, begun = ready, maxBytes, log = () => {}, sweepMs = SWEEP_MS }) {
  /** What each visit holds open: its streams, its sockets, its requests. @type {Map<string, Set<() => void>>} */
  const held = new Map();
  /** @param {string} id @param {() => void} close @returns {() => void} what lets it go */
  const hold = (id, close) => {
    const all = held.get(id) || new Set();
    if (all.size >= HELD_MOST) throw refused(429, TOO_MUCH);
    held.set(id, all.add(close));
    return () => {
      all.delete(close);
      if (!all.size && held.get(id) === all) held.delete(id);
    };
  };
  const stopHearing = visits.onEnd((id) => {
    for (const close of [...(held.get(id) || [])]) close();
    held.delete(id);
  });
  /** The bytes of each visitor's bodies being read now, by visit. @type {Map<string, number>} */
  const reading = new Map();
  /**
   * A visitor's request's body, held to its size and to what their others being read leave.
   * @param {Visit} visit @param {Req} req @param {Res} res
   */
  const roomFor = (visit, req, res) => {
    const size = req.headers["content-length"] != null ? Number(req.headers["content-length"]) : req.headers["transfer-encoding"] ? GUEST_BODY_BYTES : 0;
    if (!size) return;
    if (!(size <= GUEST_BODY_BYTES)) throw refused(413, "request body too large");
    const now = reading.get(visit.id) || 0;
    if (now + size > READING_BYTES) throw refused(429, TOO_MUCH);
    reading.set(visit.id, now + size);
    let read = false;
    const done = () => {
      if (read) return;
      read = true;
      const left = (reading.get(visit.id) || 0) - size;
      if (left > 0) reading.set(visit.id, left);
      else reading.delete(visit.id);
    };
    req.once("close", done);
    res.once("close", done);
  };
  const sweep = setInterval(() => visits.sweep(), sweepMs);
  sweep.unref?.();

  /**
   * The request as the rest of Filament may read it: its visit taken from its cookie, and every header but those kept
   * gone. → its browser's visits' secrets, whose page sent it, and its own ticket where it is a call of the website's.
   * @param {Req} req @param {URL} url
   */
  const taken = (req, url) => {
    const h = lowerHeaders(req.headers);
    const cookies = String(h.cookie || "").split(/;\s*/);
    const secretOf = (/** @type {string} */ name) => cookies.find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) || "";
    const secrets = { chat: secretOf(VISIT_COOKIES.chat), full: secretOf(VISIT_COOKIES.full) };
    const [, view = "", who = ""] = /^(chat|full)\.([\w-]*)$/.exec(String(h["x-filament-visit"] || "")) || [];
    const from = pageAt(url) || (view ? { view: /** @type {VisitView} */ (view), who } : pageAt(URL.canParse(String(h.referer || "")) ? new URL(String(h.referer)) : null));
    const ticket = /^bearer\s+(\S+)$/i.exec(String(h.authorization || ""))?.[1] || "";
    for (const k of Object.keys(req.headers)) if (!KEPT_HEADERS.has(k) && !k.startsWith("sec-")) delete req.headers[k];
    return { secrets, from, ticket };
  };
  /**
   * The visit a request is of: the one its page shows, of its page's visitor. A page of the whole Filament's may not say
   * which it is (a popped-out one), a chat's always does. Null for none.
   * @param {{ chat: string, full: string }} secrets @param {ReturnType<typeof pageAt>} from @returns {Visit | null}
   */
  const visitFor = (secrets, from) => {
    /** @type {VisitView[]} */
    const views = from?.view ? [from.view] : from ? ["full", "chat"] : ["chat", "full"];
    const visit = views.map((view) => visits.of(secrets[view])).find((v) => v) || null;
    if (visit && from?.who && from.who !== visitorMark(visit)) throw refused(401, OTHER_VISIT);
    return visit;
  };
  /**
   * Who a visit's request is: its chats' alone, or, where its ticket opened Filament whole, as a paired browser of the
   * person's — one no pairing made, so none of theirs is told, counted or let go by it. @param {Visit} v
   * @returns {import("./guards.js").Caller}
   */
  const callerOf = (v) =>
    v.view === "full"
      ? {
          kind: "device",
          scope: "full",
          visit: v.id,
          site: v.site,
          device: { id: `visit-${v.id}`, name: v.name || "A website's visitor", scope: "full", kind: "browser", grants: grantsOf(null), createdAt: v.at, lastSeenAt: null, lastSeenFrom: null, revokedAt: null, expiresAt: v.until },
        }
      : { kind: "guest", visit: v };

  /** @param {Res} res @param {readonly string[]} framers @param {Req} req @param {string} path */
  const page = (res, framers, req, path) => serveStatic(res, path, port(), { req, framers });
  /**
   * The page a visit opens on, at the first of the chats named that it opens, else at its newest. The page reads what it
   * is from its address (ui/harness/lib/visit.js) before it hears who its visitor is.
   * @param {Visit} v @param {readonly unknown[]} named
   */
  const openAt = (v, named) => {
    const mine = ready() ? guestChats(v, archive()) : [];
    const opens = (/** @type {unknown} */ c) => typeof c === "string" && !!c && (mine.some((m) => m.id === c) || (v.view === "full" && ready() && !!archive().chainHead(c)));
    const on = named.find(opens) || (mine.find((m) => !m.archived) || mine[0])?.id || "";
    return `${CHAT_PAGE}?host=website&visit=${v.view}&who=${visitorMark(v)}${v.view === "full" && v.opens === "chat" ? "&view=chat" : ""}${on ? `#/task/${encodeURIComponent(String(on))}` : ""}`;
  };

  /**
   * A ticket taken for a visit, from this door's own pages: the first, and the chat's own as its website hands it
   * another (`chat`: the one it shows).
   * @param {Req} req @param {Res} res @param {{ chat: string, full: string }} secrets
   */
  const enter = async (req, res, secrets) => {
    const h = lowerHeaders(req.headers);
    if (!h.origin || !ownOrigin(h.origin, String(h.host || ""))) throw refused(403, "a ticket is taken by this door's own page");
    if (!String(h["content-type"] || "").toLowerCase().startsWith("application/json")) throw refused(415, "a ticket is sent as JSON: { ticket }");
    const late = setTimeout(() => req.destroy(), ENTER_MS);
    const b = jsonIn(await readBody(req, ENTER_BYTES).finally(() => clearTimeout(late)));
    const at = settings();
    const c = readTicket(b.ticket, "visit", at);
    const claims = visitClaims(c, at);
    visits.spend(c);
    const beside = claims.view === "full" ? "chat" : "full";
    const begun = visits.begin(claims, secrets[claims.view], secrets[beside]);
    log("info", `embed: a visit from ${claims.site}${claims.view === "full" ? ", to the whole of Filament" : ""}`);
    sendJson(res, 200, { to: openAt(begun.visit, [c.chat, b.chat, ...(claims.chats || [])]), goesOn: begun.goesOn }, { "set-cookie": [visitCookie(claims.view, begun.secret, VISIT_MS / 1000), ...(begun.alone ? [visitCookie(beside, "", 0)] : [])], "cache-control": "no-store" });
  };
  /** @param {Req} req @param {Res} res @param {Visit | null} v */
  const leave = (req, res, v) => {
    const h = lowerHeaders(req.headers);
    if (!h.origin || !ownOrigin(h.origin, String(h.host || ""))) throw refused(403, "a visit is left from its own page");
    if (v) visits.leave(v.id);
    sendJson(res, 200, { ok: true }, { ...(v ? { "set-cookie": visitCookie(v.view, "", 0) } : {}), "cache-control": "no-store" });
  };

  /** The calls of the website's going on now, each by what makes it one: asked again meanwhile, it is answered with them. @type {Map<string, Promise<any>>} */
  const going = new Map();
  /** @template T @param {string} key @param {() => Promise<T>} run @returns {Promise<T>} */
  const once = (key, run) => {
    const had = going.get(key);
    if (had) return had;
    const p = run().finally(() => going.delete(key));
    going.set(key, p);
    return p;
  };
  /** An answer of Filament's own, or its refusal passed on. @param {string} path @param {unknown} body */
  const asked = async (path, body) => {
    const r = await call(path, body);
    const j = await r.json().catch(() => null);
    if (!r.ok) throw refused(r.status, String(j?.error?.message || j?.error || `Filament answered ${r.status}`));
    return j;
  };
  /** @param {string} chat */
  const at = (chat) => `sessions/${encodeURIComponent(chat)}`;

  /** A model the website names for a chat, as Filament's own list names it. @param {unknown} name */
  const modelNamed = (name) => {
    const n = typeof name === "string" ? name.trim() : "";
    const why = n ? modelProblem(n) : "model is one of this Filament's models, by its name";
    if (why) throw refused(400, why);
    return n;
  };
  /** @param {string} chat */
  const modelOf = (chat) => String(sessions().effectiveOf(chat)?.model?.name || archive().chainHead(chat)?.model || "") || null;

  /** @param {any} b */
  const makeChat = (b) => {
    const visitor = visitorIdOf(b.visitor);
    if (!visitor) throw refused(400, "visitor is whom the chat is for: one line, 128 characters at most");
    if (typeof b.folder !== "string" || !b.folder.trim()) throw refused(400, "folder is where the chat works: a full path on this machine");
    if (b.title != null && typeof b.title !== "string") throw refused(400, "title is the chat's name");
    if (b.key != null && (typeof b.key !== "string" || !b.key || b.key.length > 128)) throw refused(400, "key is your own name for the chat, 128 characters at most: asked for again by it, the same chat answers");
    const make = async () => {
      const had = b.key ? archive().visitorChats({ visitor }).find((/** @type {any} */ c) => c.key === b.key) : null;
      if (had) return { id: had.id, made: false };
      const made = await asked("sessions", { cwd: b.folder, title: b.title ?? null, autoTitle: !b.title, visitor, ...(b.model != null ? { model: modelNamed(b.model) } : {}), ...(b.key ? { siteKey: b.key } : {}) });
      return { id: String(made.id), made: true };
    };
    return b.key ? once(`chat\0${visitor}\0${b.key}`, make) : make();
  };

  /** What Filament is at, as the website hears it: a chat is named where it is a visitor's, and said without its id elsewhere. */
  const stateFor = (/** @type {import("../core/running-state.js").RunningState} */ now) => {
    /** @template {{ chat: string | null }} T @param {T} x @returns {T} */
    const named = (x) => {
      const visitor = archive() ? visitorOf(archive(), x.chat) : null;
      return visitor === null || visitor === UNREAD_VISITOR ? { ...x, chat: null } : x;
    };
    const here = machine(), spent = memorySpent();
    return { ...now, holds: now.holds.map(named), waits: now.waits.map(named), next: now.next && named(now.next), words: stateWords(now), feed: feed.waits(), ...(spent.length ? { memory: { spent } } : {}), ...(here ? { machine: here } : {}) };
  };
  /** Stopped where nothing works that the website does not let go: decided by the stop itself, in one step. @param {any} b @param {Res} res */
  const stopIdle = async (b, res) => {
    const r = await call("shutdown", { unlessAtWork: true, waiting: b.waiting === true, commands: b.commands === true, learn: b.learn === true });
    const j = await r.json().catch(() => null);
    if (r.status === 409) return sendJson(res, 409, { error: String(j?.note || "not stopped"), ...stateFor(j.state) });
    if (!r.ok) throw refused(r.status, String(j?.error?.message || j?.error || `Filament answered ${r.status}`));
    const { waits, next } = stateFor(j.state);
    sendJson(res, 200, { ok: true, waits, next });
  };

  /**
   * A call of the website's (`/embed/v1/…`), by a ticket of its own for this method, this address and this body.
   * @param {Req} req @param {Res} res @param {URL} url @param {string} ticket
   */
  const siteCall = async (req, res, url, ticket) => {
    const c = readTicket(ticket, "call", settings());
    if (c.method !== req.method || c.path !== url.pathname || url.search) throw refused(401, "the ticket is for another call: it names this one's method and path, and its address has no query");
    const raw = await readBody(req, maxBytes());
    if (c.body !== bodyMark(raw)) throw refused(401, "the ticket is for another body: it names this one's SHA-256, base64url, of the empty body too");
    // Before its ticket is spent: the same call is sent again. The state is said of a Filament whose archive did not open
    // too: how its data stands is in it.
    if (!(req.method === "GET" && url.pathname === "/embed/v1/state" ? begun() : ready())) throw refused(503, "Filament is still opening: try again in a moment");
    visits.spend(c);
    const b = raw ? jsonIn(raw) : {};
    const parts = url.pathname.split("/").slice(3);
    const what = `${req.method} ${parts.map((p, i) => (parts[0] === "chats" && i === 1 ? ":id" : p)).join("/")}`;
    if (what === "GET state") return sendJson(res, 200, stateFor(work.look()));
    if (what === "POST stop") return await stopIdle(b, res);
    if (what === "POST chats") return sendJson(res, 200, await makeChat(b));
    if (what === "POST visitors/leave") {
      const visitor = visitorIdOf(b.visitor);
      if (!visitor) throw refused(400, "visitor is whose visits end");
      return sendJson(res, 200, { ok: true, ended: visits.leaveAll(visitor) });
    }
    if (req.method === "GET" && parts[0] === "pictures" && parts.length === 2) {
      const p = picture(parts[1]);
      if (!p) throw refused(404, "no such picture here");
      res.writeHead(200, { "content-type": p.type, "content-length": p.bytes.length, "cache-control": "no-store" });
      return void res.end(p.bytes);
    }
    const chat = parts[0] === "chats" ? parts[1] || "" : "";
    if (what === "GET chats/:id/turns" && feed.tells(chat)) return sendJson(res, 200, { id: chat, turns: copyOf(chat) });
    const visitor = chat ? visitorOf(archive(), chat) : null;
    if (visitor === null || visitor === UNREAD_VISITOR) throw refused(404, chat ? "no such chat of a visitor's" : `no such call: ${req.method} ${url.pathname}`);
    if (what === "GET chats/:id") {
      const s = sessions().threadState(chat);
      const { busy, asking, goesOn, archived, began, last } = s;
      return sendJson(res, 200, { id: chat, visitor, title: archive().chainHead(chat)?.title || null, model: modelOf(chat), busy, asking, goesOn, archived, began, last, turn: Number(archive().newestTurnN(chat)) || 0, cost: costOf(usageOf({ meta: archive().metaOf(chat, ["spend"]) })) });
    }
    if (what === "GET chats/:id/turns") return sendJson(res, 200, { id: chat, turns: copyOf(chat) });
    if (what === "POST chats/:id/messages") return sendJson(res, 200, await once(`send\0${chat}\0${b.id}`, () => messages.send(chat, b)));
    if (what === "POST chats/:id/model") {
      const name = modelNamed(b.model);
      try {
        sessions().patchSettings(chat, { patch: { model: { name } } }, { via: "the website" });
      } catch (/** @type {any} */ e) {
        throw e?.status ? refused(e.status, e.message) : e;
      }
      return sendJson(res, 200, { ok: true, model: modelOf(chat) });
    }
    if (what === "POST chats/:id/stop") return sendJson(res, 200, { ok: true, stopped: (await asked(`${at(chat)}/stop`, {})).stopped ?? null });
    if (what === "DELETE chats/:id") {
      await asked(`${at(chat)}/stop`, {});
      await asked(`memory/sessions/${encodeURIComponent(chat)}/delete`, {});
      return sendJson(res, 200, { ok: true });
    }
    throw refused(404, `no such call: ${req.method} ${url.pathname}`);
  };

  /** @param {Req} req @param {Res} res */
  const handler = async (req, res) => {
    res.setHeader(FILAMENT_MARK, "1");
    res.setHeader("x-content-type-options", "nosniff");
    try {
      const url = urlOf(req);
      if (!url) throw refused(400, "the request's target is no address");
      const { secrets, from, ticket } = taken(req, url);
      if (artifactNameOfHost(hostNameOf(req)) !== null) throw refused(404, "not found");
      const path = url.pathname;
      const reads = req.method === "GET" || req.method === "HEAD";
      if (path.startsWith("/embed/v1/")) return void (await siteCall(req, res, url, ticket));
      if (reads && path === "/embed/health") return void sendJson(res, 200, { ok: true, ready: ready() }, { "cache-control": "no-store" });
      if (reads && (path === EMBED_PAGE || path === "/")) return void (await page(res, settings().sites, req, "/ui/embed.html"));
      if (reads && ASSET.test(path) && !path.includes("..")) return void (await page(res, settings().sites, req, path));
      if (req.method === "POST" && path === "/embed/enter") return void (await enter(req, res, secrets));
      const visit = visitFor(secrets, from);
      if (req.method === "POST" && path === "/embed/leave") return leave(req, res, visit);
      if (reads && (path === CHAT_PAGE || CONSOLE_PAGES.includes(path))) {
        if (path !== CHAT_PAGE && visit?.view === "chat") throw refused(404, "not found");
        if (visit) return void (await page(res, [visit.site], req, path));
        return void res.writeHead(302, { location: EMBED_PAGE, "cache-control": "no-store" }).end();
      }
      if (path.startsWith("/api/")) {
        if (!visit) throw refused(401, NO_VISIT);
        res.setHeader("content-security-policy", `frame-ancestors 'self' ${visit.site}`);
        if (visit.view === "chat") roomFor(visit, req, res);
        sayVisitor(req, callerOf(visit));
        // An answer not begun yet is let finish first: a sign-out ends its visit before it answers.
        res.on("close", hold(visit.id, () => void (res.headersSent ? res.destroy() : setTimeout(() => void (res.writableEnded || res.destroy()), END_GRACE_MS).unref())));
        return void (await front(req, res));
      }
      throw refused(404, "not found");
    } catch (/** @type {any} */ e) {
      // The caller hung up before its request was whole: nobody waits for an answer.
      if (res.headersSent || (e && req.errored === e)) return void res.destroy();
      if (e instanceof TicketRefused) return void sendJson(res, e.status, { error: e.message, ...(e.message === NO_VISIT ? { visit: false } : e.message === OTHER_VISIT ? { visit: false, other: true } : {}) });
      if (e?.status === 413) return void sendJson(res, 413, { error: "request body too large" });
      log("error", `embed: ${req.method} ${String(req.url || "").split(/[?#]/)[0]}: ${e?.stack || e}`);
      sendJson(res, 500, { error: "Filament could not answer this" });
    }
  };

  /** @param {Req} req @param {import("node:stream").Duplex} socket @param {Buffer} head */
  const upgrade = (req, socket, head) => {
    /** @param {string} line @param {string} why */
    const no = (line, why) => {
      socket.write(`HTTP/1.1 ${line}\r\nconnection: close\r\n\r\n${why}`);
      socket.destroy();
    };
    const url = urlOf(req);
    if (!url) return no("400 Bad Request", "the request's target is no address");
    const { secrets, from } = taken(req, url);
    const h = lowerHeaders(req.headers);
    if (artifactNameOfHost(hostNameOf(req)) !== null) return no("404 Not Found", "no such websocket");
    if (!h.origin || !ownOrigin(h.origin, String(h.host || ""))) return no("403 Forbidden", "a visitor's socket is opened by their own page");
    /** @type {Visit | null} */
    let visit = null;
    try {
      visit = visitFor(secrets, from);
    } catch {}
    if (!visit) return no("401 Unauthorized", NO_VISIT);
    sayVisitor(req, callerOf(visit));
    try {
      socket.on("close", hold(visit.id, () => socket.destroy()));
    } catch {
      return no("429 Too Many Requests", TOO_MUCH);
    }
    if (upgrades.runs(req, socket, head)) return;
    if (visit.view === "full" && url.pathname.startsWith("/api/terminal/")) return void upgrades.terminal(req, socket, head);
    no("404 Not Found", "no such websocket");
  };

  return {
    handler,
    upgrade,
    /** Off for good, as Filament stops. */
    close() {
      clearInterval(sweep);
      stopHearing();
    },
  };
}

/** A body as the JSON object it is. @param {string} text @returns {any} */
function jsonIn(text) {
  try {
    const v = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {}
  throw refused(400, "a JSON object is required");
}

/**
 * The door's listener: on, off and to another port as `apply` says, each change after the one before it. A port it
 * cannot have, or settings it cannot open with, are said (`state`) and never stop Filament.
 * @param {{ door: { handler: any, upgrade: any }, requestMs?: number, log?: (level: string, msg: string) => void }} o
 */
export function createEmbedListener({ door, requestMs = 600_000, log = () => {} }) {
  /** @type {http.Server | null} */
  let server = null;
  /** @type {{ host: string, port: number, asked: number } | null} */
  let at = null;
  let error = "";
  let on = false;
  let closed = false;
  /** @type {Set<import("node:net").Socket>} */
  const sockets = new Set();
  let chain = Promise.resolve();
  const stop = () =>
    new Promise((resolve) => {
      const s = server;
      server = null;
      at = null;
      if (!s) return resolve(undefined);
      s.close(() => resolve(undefined));
      for (const c of sockets) c.destroy();
      sockets.clear();
    });
  /** @param {string} host @param {number} port */
  const start = (host, port) =>
    new Promise((resolve) => {
      const s = http.createServer({ connectionsCheckingInterval: Math.min(30_000, requestMs) }, door.handler);
      s.maxConnections = CONNECTIONS;
      s.requestTimeout = requestMs;
      s.headersTimeout = Math.min(60_000, requestMs);
      s.keepAliveTimeout = 65_000;
      // Marked before a byte of it is read: nothing that comes in here is this computer (guards.js).
      s.on("connection", (c) => {
        takeVisitorSocket(c);
        sockets.add(c);
        c.once("close", () => sockets.delete(c));
      });
      s.on("upgrade", door.upgrade);
      s.once("error", (/** @type {any} */ e) => {
        error = e?.code === "EADDRINUSE" ? `port ${port} is another program's: set server.embed.port to a free one` : `it could not listen at ${host}:${port}: ${e?.message || e}`;
        log("warn", `embed: ${error}`);
        resolve(undefined);
      });
      s.listen(port, host, () => {
        s.removeAllListeners("error");
        s.on("error", (e) => log("warn", `embed: the listener: ${e?.message || e}`));
        server = s;
        at = { host, port: /** @type {import("node:net").AddressInfo} */ (s.address()).port, asked: port };
        log("info", `embed: a website's visitors reach Filament at ${host}:${at.port}`);
        resolve(undefined);
      });
    });
  return {
    /** @param {{ settings: EmbedSettings, problem: string }} now */
    apply({ settings, problem }) {
      if (closed) return chain;
      return (chain = chain.then(async () => {
        on = settings.enabled;
        error = problem;
        if (!on || problem || closed) {
          if (server) log("info", "embed: a website's visitors reach Filament no more");
          if (on && problem) log("warn", `embed: not open to a website's visitors: ${problem}`);
          return void (await stop());
        }
        if (at && at.host === settings.host && (settings.port === 0 || settings.port === at.asked || settings.port === at.port)) return;
        await stop();
        await start(settings.host, settings.port);
      }));
    },
    /** @returns {{ on: boolean, listening: { host: string, port: number } | null, error: string | null }} */
    state: () => ({ on, listening: at && { host: at.host, port: at.port }, error: (on && error) || null }),
    close() {
      closed = true;
      return (chain = chain.then(async () => void (await stop())));
    },
  };
}
