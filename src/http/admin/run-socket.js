// @ts-check
// A page's run follows, on one WebSocket (`/api/runs/socket`). A browser gives a page six HTTP/1.1 connections to this
// host, shared by every window of the app, and each run the harness followed held one as an event stream for as long
// as the run ran — the chats running in the background, their threads — so with a handful of
// chats at work every other request, the transcript of the chat just clicked among them, waited in line. A WebSocket
// counts against none of the six. One socket carries every follow of the page, each the run's stream as
// `GET /runs/:id/events?stream=1` sends it (http/admin/runs.js), keyed by the follow it belongs to:
//
//   page → server   { op: "follow", key, run, since, words }    { op: "stop", key }
//   server → page   { key, data }          one frame of the stream: exactly the JSON the events route sends as `data:`
//                                          (the hello, each event with its `n`, the words, `ended`)
//                   { key, missing: true } the run is not held — where the route answers 404
//                   { key, failed }        it could not be read — where the route answers an error —, or the page reads it
//                                          too slowly: the page asks it again from where it stands
//                   { key, end: true }     the follow is over — where the route ends its response
//
// The same socket carries a chat's browser, live, to a page with no app of its own to show the page itself — another
// machine's harness, a browser's tab (the owner's remote Filament of 11-06, Part 4): the tab its Browser pane shows, as
// the app casts it (app/browser/registry.js `watch`), and the person's clicks and keys back while they have taken it.
//
//   page → server   { op: "cast", key, chain, video?, sharp?, fields? }    { op: "stop", key }
//                   { op: "input", key, input: { kind, … } }
//                                          (registry.js `inputCommand`: a mouse's, a key's, text put in); `video`: the
//                                          codecs the page decodes a video in; `sharp`: how many times finer than the
//                                          page's own points it draws it; `fields`: it wants `field`
//                   { op: "seen", key, seq }   the piece of a video the page drew last
//   server → page   { key, cast: { on, tab, why? } }   where the cast stands: on, or off and why (no tab, no app, an
//                                          app that casts nothing) — the page reads a picture of the page then
//                   { key, frame: { tab, seq, data, width, height, way, key?, codec? } }   the page as the app paints it, a
//                                          JPEG in base64, or, its `way` "video", the next piece of its video (`key`: one that
//                                          stands by itself), at its own size (`width` × `height`, the space its points are in)
//                   { key, field }         after the page's own press: the field that takes typing now ("text", "email",
//                                          "lines", …), "" for none — a phone's keyboard comes up by it
//                   { key, refused }       an input not taken, and why: the browser is not the person's, or the
//                                          page is a view-only device's (whose cast is off, VIEW_CAST_WORDS)
//
// A frame the socket cannot take yet waits as the newest alone: one that comes meanwhile takes its place, so a slow
// network shows the page as it is now, never a backlog of how it was. A video's pieces each build on the one before:
// where the page is behind — the socket takes no more, or what it was sent is not drawn after a while (`FILM_LATE_MS`) —
// they are left out, fewer bits a second are asked for, and it goes on from a piece that stands by itself.
//
// And it carries the page's calls that may take long (ui/harness/lib/carried.js), which would hold one of the six until
// their answer ends: a message's turn, a compaction, an install (http/carried-calls.js).
//
//   page → server   { op: "here", key }    { op: "ask", key, method, path, headers, body }    { op: "stop", key }
//   server → page   { key, here: carries } the socket is alive, and whether it carries calls at this door; asked once,
//                                          it says so again with each ping: { beat: true }
//                   { key, head: { status, words, headers } }    { key, text }   the answer's head, then its body, in pieces
//                   { key, end: true }     the answer ended, whole
//                   { key, cut: true }     it ended before its end, or none came: a connection lost, to its caller
//                   { over: true }         the sign-in the socket was opened by is over: the page asks nothing more on it,
//                                          and closes it as its calls under way have ended
//
// And the feed of this machine's chats (services/chat-feed.js), for a page that lists them away from this machine — a
// phone's: every row once, or from the version it kept those that moved since, then each that moves (GET /feed says the
// same once). A page that reads slowly is told less often, each time all that moved since it was last told.
//
//   page → server   { op: "feed", key, since }    { op: "stop", key }
//   server → page   { key, feed: { version, whole, rows, gone } }
//                   { key, missing: true } no feed is kept here for this caller    { key, failed }    it cannot be read now
//
// A phone holds no events stream beside it, by which a window counts as open (services/session-writers.js): its socket
// says so, and it counts as one for as long as it follows this.
//
//   page → server   { op: "tab", key, tab }    { op: "stop", key }
//   server → page   { key, tab: true }         { key, missing: true }  no window of the person's: a view-only device's
//
// An upgrade passes no front door, so the socket holds the terminal stream's guards itself (admin/terminal.js): the
// artifacts' fence, the Host check, loopback or the admin token. A page anywhere may open a WebSocket to this host,
// where its fetch of the events route could never read the answer, so an Origin other than this server's is refused
// too. A frame the socket cannot take yet waits in its queue (http/events.js `writeHeld`). A page that falls behind loses
// the follow that would take the queue past half its cap, which resumes from its own cursor, and keeps the rest, the
// calls under way among them; one whose queue goes past the cap even so is cut off, and all it followed resumes on its
// next socket.
import { CAST_CODECS } from "../../core/browser.js";
import { lowerHeaders } from "../../core/headers.js";
import { artifactNameOfHost, isArtifactOrigin, nearOf } from "../../core/artifacts.js";
import { agentsDevice, atVisitorsDoor, countOwnerless, drives, endsWithDevice, hostAllowed, hostNameOf, ownOrigin, safeEq, whoIs } from "../guards.js";
import { wsHandshake, wsTextFrame, wsCloseFrame, wsPingFrame, wsPongFrame, WsDecoder } from "../ws.js";
import { BACKLOG_BYTES, drainedOrGone, writeHeld } from "../events.js";
import { carryCall, openedWith } from "../carried-calls.js";
import { eventJson, followRunEvents } from "../../services/runs.js";
import { placeOf } from "../../services/session-writers.js";
import { wordsFrames } from "../../services/live-words.js";
import { GUEST_FAILED, guestEvent, guestRun, opener } from "./embed.js";

export const RUN_SOCKET_PATH = "/api/runs/socket";
/** The replay's page, as the events route pages it. */
const PAGE = 5000;
/** A ping this often keeps an idle socket open through whatever sits between, as the events route's comment does. */
const HEARTBEAT_MS = 15_000;
/**
 * A socket that counts as a window is gone once nothing came on it for this long, the answers to three pings among it: a
 * phone's network drops with no word of it, and its chat would stay in sight here until this machine's own network
 * gave up on it. One that still has something to take in is slow, not gone.
 */
const SILENT_MS = 3.5 * HEARTBEAT_MS;
/** What a call's message holds beside its body, whose own size its door weighs (server.maxBodyBytes). */
const CALL_ROOM_BYTES = 1024 * 1024;
/**
 * The largest body a page sends here, as its message holds it (ui/harness/lib/run-socket.js CARRIED_BYTES): read whole
 * whatever the door takes, so that one too large for it is refused in the door's words, not by the socket's end.
 */
const CALL_BODY_BYTES = 32 * 1024 * 1024;
/** What the socket may hold unsent before a follow that adds to it ends: the page asks again from where it stands. */
const FOLLOW_BACKLOG_BYTES = BACKLOG_BYTES / 2;
/** A follow's key is the page's own short name for it. */
const MAX_KEY = 64;
/** The runs a website's visitor's socket follows at once, and the most one message of theirs holds. */
const GUEST_FOLLOWS = 64;
const GUEST_MESSAGE_BYTES = 16 * 1024;
/** What a cast says where this Filament was handed no chats' browsers. */
const NO_CASTS = "this Filament casts no browser";
/** A piece of a video not drawn this long past the line's own way there and back, the shortest it was: its page is behind. */
const FILM_LATE_MS = 600;
/** The way there and back, until the page first says what it drew. */
const FILM_ROUND_MS = 1500;
/** A piece never told drawn is taken for lost after this long. */
const FILM_LOST_MS = 4000;
/** And so is one whose socket holds this much not gone yet: a piece that stands by itself may be a good part of it. */
const FILM_QUEUED = 512 * 1024;
/** A piece that stands by itself is asked for this far apart at the least. */
const FILM_AGAIN_MS = 400;
/** What a view-only device's input is refused with. */
export const VIEW_INPUT_WORDS = "This device is paired view-only: it uses no chat's browser.";
/**
 * What a cast says to a view-only device: it reads none of a chat's browser, as the browser's own routes refuse it
 * (remote.js VIEW_ROUTES) — a page the developer uses there may show what they sign in with (the review of p4-browser).
 */
export const VIEW_CAST_WORDS = "A view-only device does not see the chat's browser.";

/**
 * @typedef {{ watch: (chain: string, w: { frame: (f: any) => void, state: (s: any) => void, video?: readonly string[], sharp?: number, field?: (kind: string) => void }) => () => void, input: (chain: string, ev: any, by?: any) => Promise<void>, again?: (chain: string, how: { key?: boolean, slower?: boolean }) => void }} Casts
 *   the chats' browsers as a cast reaches them (app/browser/registry.js)
 * @typedef {Pick<import("../../services/session-writers.js").SessionWriters, "connect">} Writers
 * @typedef {(silentMs: number) => void} Leave  a window's count ends, last heard that long ago
 */

/**
 * The upgrade for a page's run socket, or false where the path is another's.
 * @param {{ config: any, runs: import("../../services/runs.js").RunLog, liveWords?: import("../../services/live-words.js").LiveWords | null, sseClients?: Set<any> | null, devices?: import("../../services/devices.js").DeviceStore | null, browsers?: Casts | null, chatFeed?: import("../../services/chat-feed.js").ChatFeed | null, sessionWriters?: Writers | null, here?: () => string, archive?: () => any }} a
 *   `archive`: memory's, which knows a website's visitor's chats: their socket follows the runs of those alone.
 *   `sseClients`: the open streams shutdown ends — each socket joins them. `devices`: the paired devices, whose
 *   browsers' cookies open it. `browsers`: the chats' browsers, which a page watches live on it;
 *   `chatFeed`: this machine's chats as they move, which a website's visitor is told nothing of; `sessionWriters`: the
 *   windows that count as open, a phone's among them; `here`: this machine's name
 * @returns {(req: import("node:http").IncomingMessage, socket: import("node:stream").Duplex, head: Buffer, door?: import("node:http").RequestListener | null) => boolean}  true when it answered.
 *   `door`: what answers a request at the door the socket came in at, which its carried calls go to; none carries none
 */
export function runSocketUpgrade(a) {
  const { config, runs, liveWords = null, sseClients = null, devices = null, browsers = null, chatFeed = null, sessionWriters = null, here: hereNamed = () => "", archive = () => null } = a;
  return (req, socket, head, door = null) => {
    const url = new URL(String(req.url || ""), "http://localhost");
    if (url.pathname !== RUN_SOCKET_PATH) return false;
    // Read before `whoIs` below, which takes the owner's session out of the request.
    const calls = door && { door, opened: openedWith(req), by: req };
    /** @param {string} why @param {number} status */
    const refuse = (why, status) => {
      socket.write(`HTTP/1.1 ${status} ${status === 404 ? "Not Found" : status === 400 ? "Bad Request" : "Forbidden"}\r\nconnection: close\r\n\r\n${why}`);
      socket.destroy();
      return true;
    };
    const h = lowerHeaders(req.headers);
    if (artifactNameOfHost(hostNameOf(req)) !== null) return refuse("no such websocket", 404);
    if (isArtifactOrigin(h.origin, nearOf(req))) return refuse("an artifact's page reaches nothing of Filament's", 403);
    const server = config.get().server;
    if (!hostAllowed(req, server)) return refuse("host not allowed", 403);
    const token = url.searchParams.get("token") || (h["authorization"] || "").replace(/^bearer\s+/i, "") || h["x-filament-admin"] || "";
    // This computer, the admin token, or a paired device — a view-only one too: the socket follows runs, and reads.
    const who = whoIs(req, server, devices);
    // This computer's socket without its owner key, counted as its calls are (guards.js `countOwnerless`).
    countOwnerless(req, who);
    if (!who && (atVisitorsDoor(req) || !(server.adminToken && safeEq(token, server.adminToken)))) return refuse("the run socket answers this machine, a paired device, or server.adminToken", 403);
    // Another machine's agents follow the runs of their chats by their events (/api/runs/:id/events), as their grant
    // lets them (remote.js AGENT_ROUTES): the socket follows every run, and serves the person's pages.
    if (agentsDevice(who)) return refuse("another machine's agents follow a run by its events (/api/runs/:id/events), not the run socket", 403);
    if (h.origin && !ownOrigin(h.origin, String(h.host || ""))) return refuse(`a page of another site reaches no run of Filament's (Origin ${h.origin})`, 403);
    const key = h["sec-websocket-key"];
    if (!key) return refuse("not a websocket handshake", 400);
    socket.write(wsHandshake(key));
    // Who may see and use a chat's browser from it, as from the pane: this computer, the admin token, a full device —
    // a view-only device neither.
    const opens = who?.kind === "guest" ? opener(who.visit, archive()) : null;
    const page = serve(socket, head, { runs, liveWords, sseClients, maxBytes: opens ? GUEST_MESSAGE_BYTES : Math.max(server.maxBodyBytes, CALL_BODY_BYTES) + CALL_ROOM_BYTES, browsers, drive: !who || drives(who), chatFeed: opens ? null : chatFeed, counts: sessionWriters && !opens && (!who || drives(who)) ? (tab) => sessionWriters.connect(tab, placeOf(who, hereNamed())) : null, opens, calls: opens ? null : calls });
    // A device revoked, or signed out, follows no more: its socket closes at once.
    socket.on("close", endsWithDevice(devices, who, () => socket.destroy()));
    // A browser of this computer paired again has another cookie, which its page's next socket is opened with: what is
    // under way here, let in by the first, ends in its own time, as this computer's requests do.
    const here = who && "here" in who ? who.here : null;
    if (here && devices) socket.on("close", devices.onRevoke((gone) => void (gone === here && page.over())));
    return true;
  };
}

/**
 * One page's socket, from its handshake to its close.
 * @param {import("node:stream").Duplex} socket @param {Buffer} head
 * @param {{ runs: import("../../services/runs.js").RunLog, liveWords: import("../../services/live-words.js").LiveWords | null, sseClients: Set<any> | null, maxBytes?: number, browsers: Casts | null, drive: boolean, chatFeed?: import("../../services/chat-feed.js").ChatFeed | null, counts?: ((tab: string) => Leave) | null, opens?: ((chat: unknown) => boolean) | null, calls?: { door: import("node:http").RequestListener, opened: Record<string, string>, by: import("node:http").IncomingMessage } | null }} o
 *   `maxBytes`: the most one message of the page's may hold; `calls`: the door its carried calls go to, and what opened the socket; `drive`: its caller may see and use
 *   a chat's browser — a view-only device does neither; `counts`: a window of the person's counted as open, until the
 *   stop it answers with; `opens`: for a website's visitor, the chats that are theirs:
 *   they follow those chats' runs, each event as a visitor reads it (embed.js `guestEvent`)
 */
function serve(socket, head, { runs, liveWords, sseClients, maxBytes, browsers, drive, chatFeed = null, counts = null, opens = null, calls = null }) {
  /** The follows the page holds, and its carried calls under way, by key: each one's stop. @type {Map<string, () => void>} */
  const follows = new Map();
  /** The casts among them: each one's chat. @type {Map<string, string>} */
  const casts = new Map();
  /** What each cast's page says it drew last. @type {Map<string, (seq: number) => void>} */
  const drew = new Map();
  /** Each cast's watcher, which its input is sent as: a button it holds is let go as the cast stops. @type {Map<string, object>} */
  const watchers = new Map();
  /** The follows that count as a window, by key. @type {Set<string>} */
  const windows = new Set();
  /** When the page was last heard. */
  let heardAt = Date.now();
  let closed = false;
  const shut = () => {
    if (closed) return;
    closed = true;
    clearInterval(ping);
    for (const stop of [...follows.values()]) stop();
    sseClients?.delete(closer);
  };
  // Shutdown ends the socket with a close frame, as it ends the event streams.
  const closer = {
    end: () => {
      shut();
      try {
        socket.end(wsCloseFrame());
      } catch {}
    },
  };
  sseClients?.add(closer);
  /** One message to the page; false once the socket is gone, or was cut off for its backlog. @param {string} text */
  const send = (text) => {
    if (closed) return false;
    if (writeHeld(socket, wsTextFrame(text))) return true;
    shut();
    return false;
  };
  /** A follow that could not be read, said to the page. @param {string} key @param {any} e */
  const failed = (key, e) => send(JSON.stringify({ key, failed: opens ? GUEST_FAILED : String(e?.message || e) }));
  /** The page asks calls of the socket: it hears a word of it as often as a ping goes, and so knows it is alive. */
  let beats = false;
  const ping = setInterval(() => {
    if (windows.size && !socket.writableLength && Date.now() - heardAt > SILENT_MS) {
      shut();
      return void socket.destroy();
    }
    if (beats) send('{"beat":true}');
    if (!closed && !writeHeld(socket, wsPingFrame())) shut();
  }, HEARTBEAT_MS);
  ping.unref?.();

  /**
   * A follow, as the events route serves one: the hello, the words when asked, the replay and then live, `ended` at
   * the run's end. A key the page asks again starts over.
   * @param {string} key @param {string} runId @param {number} since @param {boolean} words
   */
  const follow = (key, runId, since, words) => {
    if (closed) return;
    follows.get(key)?.();
    const keyed = JSON.stringify(key);
    /**
     * A frame of the stream, spliced in as its JSON: an event's is the run log's own string. One the page is too far
     * behind to take ends the follow, never the socket and what else it carries. @param {string} json
     */
    const data = (json) => {
      if (over) return false;
      if (!socket.writableNeedDrain || socket.writableLength + Buffer.byteLength(json) <= FOLLOW_BACKLOG_BYTES) return send(`{"key":${keyed},"data":${json}}`);
      stop();
      failed(key, "the page fell behind");
      return false;
    };
    /** @param {Record<string, unknown>} said */
    const say = (said) => send(JSON.stringify({ key, ...said }));
    if (opens && (follows.size >= GUEST_FOLLOWS || !opens(runs.getRun(runId)?.meta?.chain))) return void say({ missing: true });
    const page = runs.events(runId, { since, limit: PAGE });
    if (!page) return void say({ missing: true });
    let over = false;
    /** @type {{ stop: () => void, live: Promise<void> } | null} */
    let run = null;
    /** @type {(() => void) | null} */
    let leaveWords = null;
    const stop = () => {
      if (over) return;
      over = true;
      run?.stop();
      leaveWords?.();
      if (follows.get(key) === stop) follows.delete(key);
    };
    follows.set(key, stop);
    data(JSON.stringify({ type: "hello", run: opens ? guestRun(page.run) : page.run, firstAvailable: page.firstAvailable, gap: page.gap }));
    if (over) return;
    if (words && liveWords) {
      const frames = wordsFrames({
        blocks: () => liveWords.blocks(runId),
        open: () => liveWords.open(runId),
        write: (frame) => data(JSON.stringify(frame)),
      });
      frames.start();
      if (over) return;
      leaveWords = liveWords.follow(runId, frames.piece);
    }
    run = followRunEvents(runs, runId, page, {
      since,
      pageSize: PAGE,
      send: (evt) => {
        const heard = opens ? guestEvent(evt) : evt;
        return !over && (!heard || data(eventJson(heard)));
      },
      needsDrain: () => socket.writableNeedDrain,
      drained: () => drainedOrGone(socket),
      // A gap past the first page is said as the first page's is, in a hello of its own.
      onGap: (gap) => data(JSON.stringify({ type: "hello", gap })),
      onEnded: (status) => {
        data(JSON.stringify({ type: "ended", status }));
        stop();
        say({ end: true });
      },
    });
    // A page of the replay that could not be read fails the follow: the page asks again from its cursor.
    run.live.catch((/** @type {any} */ e) => {
      if (over) return;
      stop();
      failed(key, e);
    });
  };

  /**
   * A cast: the chat's browser, live — where the cast stands, then each frame of the tab its pane shows. A frame the
   * socket cannot take yet waits as the newest alone: one that comes meanwhile takes its place. A key the page asks
   * again starts over.
   * @param {string} key @param {string} chain
   * @param {{ video: readonly string[], sharp: number, fields: boolean }} as  as the page asked for it
   */
  const cast = (key, chain, { video, sharp, fields }) => {
    // A socket shut takes no new watch: none would ever be stopped (the review of p4-browser).
    if (closed) return;
    follows.get(key)?.();
    /** @param {Record<string, unknown>} said */
    const say = (said) => send(JSON.stringify({ key, ...said }));
    if (!browsers) return void say({ cast: { on: false, tab: null, why: NO_CASTS } });
    if (!drive) return void say({ cast: { on: false, tab: null, why: VIEW_CAST_WORDS } });
    let over = false;
    /** The tab cast now, as the chat's browser last said: a frame held of another goes nowhere. @type {string | null} */
    let tab = null;
    /** The newest frame the socket could not take yet. @type {any} */
    let held = null;
    let waiting = false;
    /** @type {() => void} */
    let unwatch = () => {};
    /** The pieces of a video sent and not drawn yet: when each went, by its number. @type {Map<number, number>} */
    const out = new Map();
    /** Whether the page waits for a piece that stands by itself: it has none yet, or some were left out. */
    let wants = true;
    let round = FILM_ROUND_MS;
    let askedAt = -Infinity;
    /** @type {any} */
    let asking = null;
    /** Whether the page has more of a video than it takes now. */
    const behind = () => {
      const [first] = out.values();
      if (first !== undefined && Date.now() - first > FILM_LOST_MS) out.clear();
      return socket.writableLength > FILM_QUEUED || (out.size > 0 && Date.now() - first > FILM_LATE_MS + round);
    };
    /** It is asked for, once the page takes one: a page at rest makes no other piece to ask by. */
    const askAgain = () => {
      clearTimeout(asking);
      if (over || !wants) return;
      if (behind()) return void (asking = setTimeout(askAgain, FILM_AGAIN_MS));
      const early = askedAt + FILM_AGAIN_MS - Date.now();
      if (early > 0) return void (asking = setTimeout(askAgain, early));
      askedAt = Date.now();
      browsers?.again?.(chain, { key: true });
    };
    /** The next piece of a video, sent in its turn, or left out with those after it up to one that stands by itself. @param {any} f */
    const piece = (f) => {
      if (behind()) {
        if (!wants) browsers?.again?.(chain, { slower: true });
        wants = true;
        return askAgain();
      }
      if (wants && !f.key) return askAgain();
      wants = false;
      out.set(f.seq, Date.now());
      say({ frame: f });
    };
    /** @param {any} f */
    const frame = (f) => {
      if (over) return;
      if (f.way === "video") return piece(f);
      if (!socket.writableNeedDrain) return void say({ frame: f });
      held = f;
      if (waiting) return;
      waiting = true;
      void drainedOrGone(socket).then(() => {
        waiting = false;
        const next = held;
        held = null;
        if (next && next.tab === tab) frame(next);
      });
    };
    const stop = () => {
      if (over) return;
      over = true;
      held = null;
      clearTimeout(asking);
      unwatch();
      if (follows.get(key) === stop) {
        follows.delete(key);
        casts.delete(key);
        watchers.delete(key);
        drew.delete(key);
      }
    };
    const watcher = {
      video,
      sharp,
      ...(fields ? { field: (/** @type {string} */ field) => void (over || say({ field })) } : {}),
      frame,
      state: (/** @type {any} */ s) => {
        if (over) return;
        const next = s?.tab ?? null;
        // Another tab's video begins anew, and one that was off.
        if (next !== tab || !s?.on) {
          wants = true;
          out.clear();
        }
        tab = next;
        say({ cast: s });
        // One that comes to a video under way has none of it.
        if (s?.on && video.length) askAgain();
      },
    };
    follows.set(key, stop);
    casts.set(key, chain);
    watchers.set(key, watcher);
    drew.set(key, (seq) => {
      const went = out.get(seq);
      if (went !== undefined) round = Math.min(round, Date.now() - went);
      for (const n of out.keys()) if (n <= seq) out.delete(n);
      askAgain();
    });
    // What it says at once may find the socket gone: the watch it began then goes too.
    const off = browsers.watch(chain, watcher);
    if (over) off();
    else unwatch = off;
  };
  /**
   * The feed of this machine's chats from the version the page kept, then all that moved each time some did: while the
   * socket cannot take more, what moves waits to be told at once. A key the page asks again starts over.
   * @param {string} key @param {unknown} since
   */
  const feed = async (key, since) => {
    if (closed) return;
    follows.get(key)?.();
    /** @param {Record<string, unknown>} said */
    const say = (said) => send(JSON.stringify({ key, ...said }));
    if (!chatFeed) return void say({ missing: true });
    let over = false;
    let telling = true;
    /** The version the page was last told. */
    let at = "";
    const tell = async () => {
      if (telling) return;
      telling = true;
      while (!over && chatFeed.version() !== at) {
        await drainedOrGone(socket);
        if (over) break;
        const news = chatFeed.at(at);
        at = news.version;
        say({ feed: news });
      }
      telling = false;
    };
    const unlisten = chatFeed.listen(() => void tell());
    const stop = () => {
      if (over) return;
      over = true;
      unlisten();
      if (follows.get(key) === stop) follows.delete(key);
    };
    follows.set(key, stop);
    try {
      const first = await chatFeed.since(since);
      if (over) return;
      at = first.version;
      say({ feed: first });
      telling = false;
      await tell();
    } catch (/** @type {any} */ e) {
      if (over) return;
      stop();
      failed(key, e);
    }
  };
  /** A window counted as open while this is followed. @param {string} key @param {string} tab */
  const countTab = (key, tab) => {
    follows.get(key)?.();
    const leave = counts?.(tab);
    if (!leave) return void send(JSON.stringify({ key, missing: true }));
    const stop = () => {
      if (follows.get(key) === stop) {
        follows.delete(key);
        windows.delete(key);
      }
      leave(Date.now() - heardAt);
    };
    follows.set(key, stop);
    windows.add(key);
    send(JSON.stringify({ key, tab: true }));
  };
  /**
   * The person's click, key or paste on a cast's page, sent on by the chat's browser while they have it; a refusal
   * said to the page — the browser the agent's, or the page a view-only device's.
   * @param {string} key @param {any} ev
   */
  const input = (key, ev) => {
    if (!drive) return void send(JSON.stringify({ key, refused: VIEW_INPUT_WORDS }));
    const chain = casts.get(key);
    if (chain === undefined || !browsers) return;
    browsers.input(chain, ev, watchers.get(key)).catch((/** @type {any} */ e) => {
      if (casts.get(key) === chain) send(JSON.stringify({ key, refused: String(e?.message || e) }));
    });
  };

  /**
   * A call of the page's, asked of the socket's own door: its answer in pieces, as they come. Its stop is the
   * browser hanging up, as the socket's end is.
   * @param {string} key @param {any} msg
   */
  const ask = (key, msg) => {
    if (closed || !calls) return;
    follows.get(key)?.();
    /** @param {Record<string, unknown>} said */
    const say = (said) => send(JSON.stringify({ key, ...said }));
    const over = () => void (follows.get(key) === stop && follows.delete(key));
    /** @param {Record<string, unknown>} said */
    const last = (said) => (over(), void say(said));
    const hangUp = carryCall(calls.door, { socket, opened: calls.opened, by: calls.by }, { method: String(msg.method || "POST"), path: msg.path, headers: msg.headers || {}, body: typeof msg.body === "string" ? msg.body : null }, {
      head: (status, headers, words) => void say({ head: { status, words, headers } }),
      text: (text) => (say({ text }), socket.writableNeedDrain ? drainedOrGone(socket) : null),
      end: () => last({ end: true }),
      cut: () => last({ cut: true }),
    });
    const stop = () => (over(), hangUp());
    follows.set(key, stop);
  };

  const dec = new WsDecoder(maxBytes);
  const onChunk = (/** @type {Buffer} */ chunk) => {
    heardAt = Date.now();
    let frames;
    try {
      frames = dec.feed(chunk);
    } catch {
      socket.destroy();
      return;
    }
    for (const f of frames) {
      // Shut — a close frame, or a write that ended it — the rest of the chunk is read no further.
      if (closed) return;
      if (f.opcode === 8) {
        closer.end();
        return;
      }
      if (f.opcode === 9) {
        writeHeld(socket, wsPongFrame(f.data));
        continue;
      }
      if (f.opcode !== 1) continue;
      /** @type {any} */
      let msg = null;
      try {
        msg = JSON.parse(f.text);
      } catch {}
      const key = typeof msg?.key === "string" ? msg.key : "";
      if (!key || key.length > MAX_KEY) continue;
      if (msg.op === "stop") follows.get(key)?.();
      else if (msg.op === "follow" && typeof msg.run === "string" && msg.run) {
        // A follow that cannot be read (the run log failed) is said to the page, never thrown into the socket's reader.
        try {
          follow(key, msg.run, Math.max(0, Number(msg.since) || 0), msg.words === true);
        } catch (/** @type {any} */ e) {
          follows.get(key)?.();
          failed(key, e);
        }
      } else if (msg.op === "cast" && typeof msg.chain === "string" && msg.chain) {
        try {
          cast(key, msg.chain, { video: Array.isArray(msg.video) ? CAST_CODECS.filter((c) => msg.video.includes(c)) : [], sharp: Number(msg.sharp) || 1, fields: msg.fields === true });
        } catch (/** @type {any} */ e) {
          follows.get(key)?.();
          send(JSON.stringify({ key, failed: String(e?.message || e) }));
        }
      } else if (msg.op === "seen") drew.get(key)?.(Number(msg.seq) || 0);
      else if (msg.op === "input") input(key, msg.input);
      else if (msg.op === "feed") void feed(key, msg.since);
      else if (msg.op === "tab" && typeof msg.tab === "string" && msg.tab) countTab(key, msg.tab.slice(0, 80));
      else if (msg.op === "here") {
        beats = !!calls;
        send(JSON.stringify({ key, here: beats }));
      }
      else if (msg.op === "ask" && typeof msg.path === "string" && msg.path.startsWith("/api/")) {
        try {
          ask(key, msg);
        } catch {
          follows.get(key)?.();
          send(JSON.stringify({ key, cut: true }));
        }
      }
    }
  };
  socket.on("data", onChunk);
  // Bytes that arrived with the upgrade belong to the stream, same as any later chunk.
  if (head?.length) onChunk(head);
  socket.on("close", shut);
  socket.on("error", () => {
    shut();
    socket.destroy();
  });
  return { over: () => void send('{"over":true}') };
}
