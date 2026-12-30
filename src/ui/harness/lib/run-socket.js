// @ts-check
// The page's run follows, on one WebSocket (http/admin/run-socket.js). A browser gives a page six HTTP/1.1 connections
// to a host, shared by every window of the app, and a run followed as an event stream held one of them for as long as
// it ran: with a few chats at work — followed while they run, whichever is shown — and their
// threads, the page's other requests, the transcript of the chat just clicked among them, waited for a free one. A
// WebSocket counts against none of the six. The socket opens with the page's first follow and closes as its last one
// ends; the server keys every frame by the follow it belongs to. A chat's browser, live, rides it too (`cast`): for a
// Browser pane with no app of its own, the page's frames, and the person's clicks and keys back. So do the page's calls
// that may take long (`ask`; lib/carried.js), each answered as `fetch` answers it: a socket that took one stays open.
// One opened by a sign-in that is over takes nothing more: the calls under way on it end there, and what follows goes on
// the next, opened by the sign-in the browser holds now.

import { VISIT_QUERY } from "./visit.js";

/**
 * One follow's ears: what the socket hands it, until one of the last three.
 * @typedef {object} RunTap
 * @property {(j: any, data: string) => void} frame  one frame of the run's stream, parsed, and its JSON as it came
 * @property {() => void} missing  the server holds no such run
 * @property {() => void} end  the server ended the follow: the run's end was sent, or it has nothing more to send
 * @property {() => void} drop  the socket closed, or the server could not read the run: the follow is gone there
 */

/**
 * A cast's frame: the page as the app paints it, a JPEG in base64, or the next piece of its video (`way` "video"), at the page's own size — the space its points are in.
 * @typedef {{ tab: string, seq: number, data: string, width: number, height: number, way?: string, key?: boolean, codec?: string }} CastFrame
 */

/**
 * One cast's ears (http/admin/run-socket.js): where it stands, each frame, an input refused — until the drop.
 * @typedef {object} CastTap
 * @property {(s: { on: boolean, tab: string | null, why?: string }) => void} state  on, or off and why
 * @property {(f: CastFrame) => void} frame
 * @property {(why: string) => void} refused  an input of the person's was not taken
 * @property {() => void} drop  the socket closed, or the server ended the cast: it is gone there
 */

/**
 * A call's ears: whether the socket carries calls (`here`), then the answer's head, its body in pieces, its end — or its
 * cut, as the socket's own drop is.
 * @typedef {object} CallTap
 * @property {(carries: boolean) => void} here
 * @property {(status: number, headers: Record<string, string>, words: string) => void} head  `words`: the status's own
 * @property {(text: string) => void} text
 * @property {() => void} end
 * @property {() => void} drop
 */

const OPEN = 1; // WebSocket.OPEN
/** A socket heard this lately is alive: the server says a word each 15 s on one that carries calls. */
const HEARD_MS = 20_000;
/** How long it may take to say so before a call goes another way. */
const HERE_MS = 2500;
/** How long one that did not say so is asked no more, unless it says a word: each call would wait for it again. */
const SILENT_MS = 60_000;
/** A socket that takes calls is looked at as often as its server says a word on it. */
const BEAT_MS = 15_000;
/**
 * The looks in a row that heard nothing before it is given up: its link is gone, and what waits on it would wait on. A
 * word heard just before a look counts for it, so that is three words missed at least.
 */
const DEAD_LOOKS = 4;
/** The header a refusal of the gate's carries, said before anything is done (http/guards.js STRANGER_HEADER). */
const STRANGER = "x-filament-stranger";
/** The largest body a call takes to the socket: a larger one goes by `fetch`, whose bytes no frame waits behind. */
const CARRIED_BYTES = 8 * 1024 * 1024;
/** The statuses whose answer has no body (`Response` takes none with them). */
const NO_BODY = new Set([204, 205, 304]);
/** What a call's caller is told where its connection was lost: as `fetch` says it, a TypeError. */
const lost = () => new TypeError("The connection to Filament was lost");

/**
 * One socket of the page's: whether it takes calls, as it said (`here`), when it last said a word, and the looks at it
 * since — counted, no time told, for a sleep stops both ends.
 * @typedef {{ sock: WebSocket, carries: boolean, heardAt: number, looks: number, looking: any }} Link
 */
/**
 * What a socket carries: its ears — a run's (`tap`), a cast's (`cast`) or a call's (`call`) — and the ask that starts it
 * on a socket that opens. @typedef {{ tap?: RunTap, cast?: CastTap, call?: CallTap, ask: string }} Carried
 */
/** @param {Carried} t */
const dropped = (t) => (t.tap || t.cast || t.call)?.drop();

/** The socket's address, on the page's own host. */
const address = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/runs/socket${VISIT_QUERY && `?${VISIT_QUERY}`}`;

/**
 * The page's run socket. `open`: the socket to use (a test's; the page's own by default).
 * `hereMs`: how long it may take to say it is alive.
 * @param {{ open?: () => WebSocket, hereMs?: number }} [o]
 */
export function createRunSocket({ open = () => new WebSocket(address()), hereMs = HERE_MS } = {}) {
  /** The socket the next follow or call goes on. @type {Link | null} */
  let link = null;
  let keys = 0;
  /** When one last did not say it is alive in time. */
  let silentAt = 0;
  /** What the page's sockets carry, by key. @type {Map<string, Carried & { link: Link | null }>} */
  const taps = new Map();
  /** @param {Link} l */
  const on = (l) => [...taps].filter(([, t]) => t.link === l);
  /** @param {Link} l @param {string} text */
  const say = (l, text) => void (l.sock.readyState === OPEN && l.sock.send(text));
  /** A socket that ended, or is given up, and all it carried with it. @param {Link} l */
  const end = (l) => {
    clearInterval(l.looking);
    if (link === l) link = null;
    l.sock.onclose = null;
    l.sock.close();
    const gone = on(l);
    for (const [key] of gone) taps.delete(key);
    for (const [, t] of gone) dropped(t);
  };
  /** A socket closes as its last is over: the page's own stays where it takes calls. @param {Link} l */
  const rest = (l) => {
    if (!on(l).length && !(l.carries && link === l)) end(l);
  };
  /** A socket whose sign-in is over: its calls end on it, its follows ask again on the next. @param {Link} l */
  const retire = (l) => {
    if (link === l) link = null;
    for (const [key, t] of on(l)) {
      if (t.call) continue;
      taps.delete(key);
      say(l, JSON.stringify({ op: "stop", key }));
      dropped(t);
    }
    rest(l);
  };
  /** A socket takes calls, as it said: looked at from now on. @param {Link} l */
  const taken = (l) => {
    if (l.carries) return;
    l.carries = true;
    l.looking = setInterval(() => void (++l.looks >= DEAD_LOOKS && end(l)), BEAT_MS);
    l.looking.unref?.();
  };
  /**
   * A follow on the socket — opened now when none is. → its key, its socket and its stop: it asks the server to stop,
   * and closes the socket when it was the last follow.
   * @param {(key: string) => Carried} make
   */
  const start = (make) => {
    const key = String(++keys);
    const l = link ?? connect();
    const t = { ...make(key), link: l };
    taps.set(key, t);
    if (l) say(l, t.ask);
    // No socket could be made: as one that closed at once, said after the follow has its stop.
    else void Promise.resolve().then(() => void (taps.delete(key) && dropped(t)));
    return {
      key,
      link: l,
      stop: () => {
        if (!taps.delete(key) || !l) return;
        say(l, JSON.stringify({ op: "stop", key }));
        rest(l);
      },
    };
  };
  /** @returns {Link | null} */
  const connect = () => {
    /** @type {WebSocket} */
    let sock;
    try {
      sock = open();
    } catch {
      return null;
    }
    /** @type {Link} */
    const l = { sock, carries: false, heardAt: 0, looks: 0, looking: null };
    link = l;
    sock.onopen = () => {
      for (const [, { ask }] of on(l)) sock.send(ask);
    };
    sock.onmessage = (e) => {
      const text = String(e.data);
      l.heardAt = Date.now();
      l.looks = 0;
      /** @type {any} */
      let m = null;
      try {
        m = JSON.parse(text);
      } catch {}
      if (m?.over) return retire(l);
      const t = taps.get(String(m?.key));
      if (!t) return;
      // The frame is spliced in after its key, as the server wrote it: its JSON is the message's own text.
      if (t.tap && "data" in m) return t.tap.frame(m.data, text.slice(text.indexOf(',"data":') + 8, -1));
      if (t.cast && "frame" in m) return t.cast.frame(m.frame);
      if (t.cast && "cast" in m) return t.cast.state(m.cast);
      if (t.cast && "refused" in m) return t.cast.refused(String(m.refused));
      if (t.call && "text" in m) return t.call.text(m.text);
      if (t.call && "head" in m) return t.call.head(m.head.status, m.head.headers, String(m.head.words || ""));
      if (t.call && "here" in m) return t.call.here(m.here === true);
      taps.delete(m.key);
      rest(l);
      if (t.call) return m.end ? t.call.end() : t.call.drop();
      if (t.cast) t.cast.drop();
      else if (m.missing) t.tap?.missing();
      else if (m.end) t.tap?.end();
      else t.tap?.drop();
    };
    sock.onclose = () => end(l);
    return l;
  };
  return {
    /**
     * Follow a run on the page's socket — opened now when none is — after event `since`, with its words when asked.
     * → the stop: it asks the server to stop, and closes the socket when it was the last follow.
     * @param {string} run @param {{ since?: number, words?: boolean }} from @param {RunTap} tap
     * @returns {() => void}
     */
    tap(run, { since = 0, words = false }, tap) {
      return start((key) => ({ tap, ask: JSON.stringify({ op: "follow", key, run, since, words }) })).stop;
    },
    /**
     * Watch a chat's browser live on the page's socket: where its cast stands, then each frame of the tab its pane
     * shows. → its stop, and `input`: the person's click, key or paste, sent to the page while the socket is open
     * (http/admin/run-socket.js; nothing is kept for a socket not open — a click late is no click); `seen`: the piece
     * of its video drawn last, so no more come than the page takes.
     * @param {string} chain @param {CastTap} cast @param {readonly string[]} [video]  the codecs the page decodes a video in
     * @returns {{ stop: () => void, input: (ev: Record<string, unknown>) => void, seen: (seq: number) => void }}
     */
    cast(chain, cast, video = []) {
      const { key, link: l, stop } = start((k) => ({ cast, ask: JSON.stringify({ op: "cast", key: k, chain, ...(video.length ? { video } : {}) }) }));
      return {
        stop,
        seen: (seq) => {
          if (l && taps.has(key)) say(l, JSON.stringify({ op: "seen", key, seq }));
        },
        input: (ev) => {
          // Its own fields apart from the message's: a key's `key` is the key pressed, not the follow's.
          if (l && taps.has(key)) say(l, JSON.stringify({ op: "input", key, input: ev }));
        },
      };
    },
    /**
     * A call on the page's socket, answered as `fetch` answers it: its Response, a TypeError where the connection is
     * lost, the signal's reason where it is aborted. A socket not heard lately first says it is alive — one a sleep or a
     * network's change left dead says nothing —, and only then does the call go: null where it did not go, or was refused
     * before anything was done for a sign-in that is over, and the caller asks it another way.
     * @param {string} path @param {{ method: string, headers: Record<string, string>, body?: string | null, signal?: AbortSignal | null }} init
     * @returns {Promise<Response | null>}
     */
    ask(path, { method, headers, body = null, signal = null }) {
      if (body !== null && body.length > CARRIED_BYTES) return Promise.resolve(null);
      if (silentAt > (link?.heardAt ?? 0) && Date.now() - silentAt < SILENT_MS) return Promise.resolve(null);
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        /** @type {ReadableStreamDefaultController<Uint8Array> | null} */
        let out = null;
        let sent = !!link?.carries && link.sock.readyState === OPEN && Date.now() - link.heardAt < HEARD_MS;
        /** @param {string} key */
        const call = (key) => JSON.stringify({ op: "ask", key, method, path, headers, body });
        const bytes = new TextEncoder();
        const aborted = () => {
          stop();
          fail(signal?.reason);
        };
        const over = () => {
          clearTimeout(quiet);
          signal?.removeEventListener("abort", aborted);
        };
        /** The call failed: said by its answer where that began, else by the call. @param {any} why */
        const fail = (why) => {
          over();
          if (out) out.error(why);
          else reject(why);
        };
        const elsewhere = () => {
          stop();
          over();
          resolve(null);
        };
        const { key, link: l, stop } = start((k) => ({
          ask: sent ? call(k) : JSON.stringify({ op: "here", key: k }),
          call: {
            here: (takes) => {
              if (sent || !l) return;
              if (!takes) return elsewhere();
              taken(l);
              clearTimeout(quiet);
              sent = true;
              say(l, call(key));
            },
            head: (status, said, words) => {
              if (l && STRANGER in said) {
                elsewhere();
                return retire(l);
              }
              const stream = new ReadableStream({ start: (c) => void (out = c), cancel: () => (stop(), over()) });
              resolve(new Response(NO_BODY.has(status) ? null : stream, { status, statusText: words, headers: said }));
            },
            text: (text) => out?.enqueue(bytes.encode(text)),
            end: () => {
              over();
              out?.close();
            },
            drop: () => (sent ? fail(lost()) : elsewhere()),
          },
        }));
        // The socket itself stays as it is: a server busy for a moment is no dead one, and other calls may be on it.
        const quiet = sent ? undefined : setTimeout(() => ((silentAt = Date.now()), elsewhere()), hereMs);
        signal?.addEventListener("abort", aborted);
      });
    },
  };
}

/** The page's one run socket. */
export const runSocket = createRunSocket();
