// @ts-check
// Filament's MCP server over stdio, for an agent that takes MCP servers over stdio alone: ACP asks every agent to take
// them so, and HTTP is a capability it may lack (the review of 11-10: an agent of ACP's registry without it went
// without Filament's tools, its task graph, memory and sub-agents) — and so each of its chat's servers, at Filament's
// MCP door (http/mcp-connector.js, s6 g-gateway). The agent starts this as its server: each JSON-RPC
// message it writes, a line each, is posted to Filament's address — in its variable `FILAMENT_RELAY_ADDRESS`, which
// only its own user can read, never on its command line, which anyone on the computer can — and what Filament answers
// is written back, a line each, as it comes: a call's progress before its result. Once a session stands, the stream of
// what its server says by itself (streamable HTTP's GET) is read too, its lists' changes written to the agent; one
// Filament no longer knows (a 404) is opened anew with the agent's own initialize, as MCP asks of a client. Messages
// go side by side, since a tool call may take many minutes; none is given a clock, as an agent's own HTTP client gives none to a call. Filament stops a call
// when its connection closes: a call the agent cancels (`notifications/cancelled`) has its connection closed, and so
// does every call still open once the agent closes its end. An event or an answer's body of Filament's past what the
// relay reads of one (core/event-stream.js, core/lines.js) is dropped unread, and the request it answered told so; a
// line of the agent's past it too, its request answered in words. Node's own modules alone, and core's event-stream
// reader with the line readers it shares (core/lines.js), which import nothing else: it runs on the app's own program
// as Node (ELECTRON_RUN_AS_NODE), from the app's folder.
import http from "node:http";
import https from "node:https";
import { pathToFileURL } from "node:url";
import { eventStreamReader, overWords } from "../../../core/event-stream.js";
import { ENDS_KEPT, LINE_MAX, bodyWords, createBodyReader, createLineReader, lineWords, overFields } from "../../../core/lines.js";

/** The variable the relay reads Filament's address from. */
export const RELAY_ADDRESS_VAR = "FILAMENT_RELAY_ADDRESS";

/** The longest the stream of what the server says by itself waits before it is opened again after it ended, ms. */
const LISTEN_WAIT_MAX_MS = 30_000;

/**
 * The most characters an event is held to, and what is told of each past it, dropped unread (core/event-stream.js).
 * @typedef {{ max?: number, onOver?: (over: import("../../../core/event-stream.js").EventOver) => void }} EventBound
 */

/**
 * An event stream read as it comes (core/event-stream.js): each whole event's data handed on as its JSON-RPC messages,
 * a last one the stream ended without its blank line at its `end`, one past `bound.max` told of (`bound.onOver`).
 * @param {(m: any) => void} each @param {EventBound} [bound]
 */
const eventsOf = (each, bound = {}) =>
  eventStreamReader((e) => {
    try {
      const m = JSON.parse(e.data);
      for (const x of Array.isArray(m) ? m : [m]) each(x);
    } catch {}
  }, bound);

/**
 * A message posted to Filament's address: its status, its session's id where it gives one, and, for an answer that is
 * no stream, its body. An answer's stream is read as it comes (`each`: a call's progress before its result). `open` is
 * handed the request, which closing stops the call at Filament; `head`, the session's id as the answer begins — before
 * any of it is written to the agent, which may answer at once; `bound`, its stream's events' most, which a body that is
 * no stream is held to too — a failure's to its head, which says what failed (`ENDS_KEPT`): one past it is read no
 * further, its request closed, as the answer is all it carries, and `over` says how much came and its start.
 * @param {URL} url @param {string} body @param {string} session @param {(req: http.ClientRequest) => void} open
 * @param {(m: any) => void} each @param {(session: string) => void} head @param {EventBound} [bound]
 * @returns {Promise<{ status: number, session: string, type: string, text: string, over: import("../../../core/lines.js").Over | null }>}
 */
function post(url, body, session, open, each, head, bound) {
  return new Promise((done, fail) => {
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(session ? { "mcp-session-id": session } : {}) };
    // Closed with no whole answer — closed on purpose, or cut — it fails, whatever the close says of itself.
    const hungUp = () => fail(new Error("the connection closed before Filament answered"));
    let answering = false;
    const req = (url.protocol === "https:" ? https : http).request(url, { method: "POST", headers }, (res) => {
      answering = true;
      const status = res.statusCode || 0;
      const given = res.headers["mcp-session-id"];
      if (typeof given === "string" && given && status < 300) head(given);
      const type = String(res.headers["content-type"] || "");
      const streams = /text\/event-stream/i.test(type) && status < 300;
      const read = streams ? eventsOf(each, bound) : null;
      const most = bound?.max ?? LINE_MAX;
      const kept = read ? null : createBodyReader(status < 300 ? most : Math.min(most, ENDS_KEPT));
      /** @param {string} text @param {import("../../../core/lines.js").Over | null} over */
      const answered = (text, over) => done({ status, session: typeof given === "string" ? given : "", type, text, over });
      res.setEncoding("utf8");
      res.on("data", (/** @type {string} */ c) => {
        if (read) read.push(c);
        else if (kept?.push(c)) {
          answered("", kept.over);
          req.destroy();
        }
      });
      res.on("error", fail);
      res.on("end", () => {
        read?.end();
        answered(kept?.text ?? "", kept?.over ?? null);
      });
      res.on("close", hungUp);
    });
    req.on("error", fail);
    req.on("close", () => void (answering || hungUp()));
    open(req);
    req.end(body);
  });
}

/**
 * The session's stream of what the server says by itself (streamable HTTP's GET), written to the agent as it comes, and
 * opened again after it ended, waiting longer each time, until the relay closes; a server that keeps no such stream
 * (405, or any 4xx) is not asked again; `bound`, its events' most. → its stop.
 * @param {URL} url @param {() => string} session @param {(m: any) => void} each @param {EventBound} [bound]
 */
function listen(url, session, each, bound) {
  let stopped = false;
  /** @type {http.ClientRequest | null} */
  let req = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let wait = 1000;
  const again = () => {
    if (stopped) return;
    timer = setTimeout(open, wait);
    timer.unref?.();
    wait = Math.min(LISTEN_WAIT_MAX_MS, wait * 2);
  };
  const open = () => {
    if (stopped) return;
    // One way on from each opening, whichever of its ends comes first.
    let gone = false;
    const next = () => {
      if (gone) return;
      gone = true;
      again();
    };
    req = (url.protocol === "https:" ? https : http).request(url, { method: "GET", headers: { accept: "text/event-stream", "mcp-session-id": session() } }, (res) => {
      const code = res.statusCode || 0;
      if (code >= 400 && code < 500) {
        gone = true;
        return void res.resume();
      }
      if (code >= 300 || !/text\/event-stream/i.test(String(res.headers["content-type"] || ""))) {
        res.resume();
        return void res.on("end", next);
      }
      wait = 1000;
      const read = eventsOf(each, bound);
      res.setEncoding("utf8");
      res.on("data", (/** @type {string} */ c) => read.push(c));
      res.on("end", () => {
        read.end();
        next();
      });
      res.on("error", next);
    });
    req.on("error", next);
    req.end();
  };
  open();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    req?.destroy();
  };
}

/**
 * The JSON-RPC messages an answer holds: a body of JSON, or an event stream's events, each its `data:` lines joined.
 * @param {string} type @param {string} text @returns {any[]}
 */
export function answersOf(type, text) {
  /** @type {string[]} */
  const bodies = [];
  if (/text\/event-stream/i.test(type)) {
    const read = eventStreamReader((e) => void (e.data.trim() && bodies.push(e.data)));
    read.push(text);
    read.end();
  } else if (text.trim()) bodies.push(text);
  return bodies.flatMap((b) => {
    const m = JSON.parse(b);
    return Array.isArray(m) ? m : [m];
  });
}

/**
 * The requests among what the agent sent, which each wait for an answer: an error goes to each where Filament gave none.
 * @param {any} sent @returns {any[]}
 */
const requestsOf = (sent) => (Array.isArray(sent) ? sent : [sent]).filter((m) => m && typeof m === "object" && typeof m.method === "string" && m.id !== undefined && m.id !== null);

/**
 * The calls a message cancels (`notifications/cancelled`), by their ids. @param {any} sent @returns {unknown[]}
 */
const cancelsOf = (sent) => (Array.isArray(sent) ? sent : [sent]).filter((m) => m?.method === "notifications/cancelled" && m.params?.requestId != null).map((m) => m.params.requestId);

/**
 * The relay, reading `input` and writing to `output` (the process's own; a test's streams). `max`: the most characters
 * one message is held to — a line of the agent's, an event of Filament's streams, an answer's body (core/lines.js,
 * core/event-stream.js) —, `LINE_MAX` but in a test.
 * @param {string} address @param {NodeJS.ReadableStream} input @param {NodeJS.WritableStream} output
 * @param {{ max?: number }} [o]
 * @returns {Promise<void>}  once the agent closed its end and every call is answered or closed
 */
export function relay(address, input, output, { max = LINE_MAX } = {}) {
  const url = new URL(address);
  let session = "";
  let closed = false;
  /** The calls at Filament, by the id of the request each carries (a batch's under each of its ids). @type {Map<unknown, http.ClientRequest>} */
  const calls = new Map();
  /** Every request still open. @type {Set<http.ClientRequest>} */
  const open = new Set();
  /** Requests closed on purpose: a cancel, or the agent's end closed. Nothing is written for them. @type {WeakSet<http.ClientRequest>} */
  const dropped = new WeakSet();
  /** The stream of what the server says by itself, once a session stands: its stop. @type {(() => void) | null} */
  let listening = null;
  /** @type {() => void} */
  let ended = () => {};
  const over = new Promise((r) => (ended = () => r(undefined)));
  const write = (/** @type {any} */ m) => output.write(`${JSON.stringify(m)}\n`);
  /** @param {any} sent @param {string} words */
  const failed = (sent, words) => {
    for (const m of requestsOf(sent)) write({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: `Filament's MCP server ${words}` } });
  };
  /** @param {http.ClientRequest} req */
  const drop = (req) => {
    dropped.add(req);
    req.destroy();
  };
  /** The agent's own initialize, which a new session opens with as its first did. @type {any} */
  let opening = null;
  /** The requests not yet answered, by their ids: one cancelled before it was sent is never sent. @type {Set<unknown>} */
  const waiting = new Set();
  /** Calls the agent cancelled while a new session was opened under them: not sent (again). @type {Set<unknown>} */
  const cancelled = new Set();
  /** A new session opening, shared by every request that met the old one's end. @type {Promise<void> | null} */
  let reopening = null;
  /** Each initialize the relay sends of its own, by its own id. */
  let own = 0;
  /** A session the server no longer knew, whose new one could not be opened: opened again before the next request. */
  let lost = false;
  /**
   * An event of Filament's past what the relay reads of one, dropped unread, that its ends (`overFields`) say is the
   * server's own: a request, refused at Filament so it waits on nothing, or a notification, lost. → whether it was.
   * @param {import("../../../core/event-stream.js").EventOver} over
   */
  const theirs = (over) => {
    const { id, method } = overFields(over);
    if (typeof method !== "string") return false;
    if (typeof id === "number" || typeof id === "string") void one(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32000, message: `Filament's MCP relay dropped this ${method} request unread: it was ${overWords(over)}` } }));
    return true;
  };
  /** The stream of what the server says by itself, its events held to `max`. @type {EventBound} */
  const heard = { max, onOver: (over) => void theirs(over) };
  /**
   * A new session, as MCP asks of a client whose session the server no longer knows (a 404 to a request that named it):
   * the agent's own initialize again, its answer kept from the agent, which has had one, then `initialized`, and the
   * stream of what the server says by itself opened on it. The agent is told nothing of it: where the server's tools
   * changed since it listed them, Filament's door says so on that stream.
   */
  const reopen = () =>
    (reopening ||= (async () => {
      listening?.();
      listening = null;
      session = "";
      lost = true;
      const asked = await post(url, JSON.stringify({ ...opening, id: `filament-relay-${++own}` }), "", () => {}, () => {}, (sid) => (session = sid));
      if (asked.status >= 300 || !session) throw new Error(`Filament's MCP server answered ${asked.status} to a new session`);
      await post(url, JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }), session, () => {}, () => {}, () => {});
      lost = false;
      if (!closed) listening = listen(url, () => session, write, heard);
    })().finally(() => (reopening = null)));
  /** @param {string} line */
  const one = async (line) => {
    /** @type {any} */
    let sent;
    try {
      sent = JSON.parse(line);
    } catch {
      return write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    }
    for (const id of cancelsOf(sent)) {
      const req = calls.get(id);
      if (req) {
        cancelled.add(id);
        drop(req);
      } else if (waiting.has(id)) cancelled.add(id);
    }
    const asked = requestsOf(sent);
    const ids = asked.map((m) => m.id);
    for (const id of ids) waiting.add(id);
    const initializes = asked.some((m) => m.method === "initialize");
    if (initializes) opening = asked.find((m) => m.method === "initialize");
    /** @type {http.ClientRequest | null} */
    let mine = null;
    /** Its requests answered so far, an answer dropped unread too. @type {Set<unknown>} */
    const answered = new Set();
    /** @param {any} m */
    const each = (m) => {
      if (m && typeof m === "object" && m.method === undefined && ids.includes(m.id)) answered.add(m.id);
      write(m);
    };
    /**
     * An event of its answer's stream past what the relay reads of one, dropped unread: one of the server's own is
     * `theirs`; an answer fails in words the request its ends name, else each it carries not yet answered, and the
     * stream is closed once none is left to answer, which stops the call at Filament.
     * @param {import("../../../core/event-stream.js").EventOver} over
     */
    const tooLong = (over) => {
      if (theirs(over)) return;
      const { id } = overFields(over);
      const owed = ids.filter((x) => !answered.has(x) && (id === undefined || x === id));
      for (const x of owed) {
        answered.add(x);
        write({ jsonrpc: "2.0", id: x, error: { code: -32603, message: `Filament's MCP server answered with ${overWords(over)}: the relay dropped it unread` } });
      }
      if (owed.length && mine && ids.every((x) => answered.has(x))) drop(mine);
    };
    /** @param {string} under */
    const send = (under) =>
      post(
        url,
        line,
        under,
        (req) => {
          if (mine) open.delete(mine);
          mine = req;
          open.add(req);
          for (const id of ids) calls.set(id, req);
        },
        each,
        // The session an answer names is the relay's from the agent's initialize, or from one under the session as it
        // stands — not from one under a session since replaced, which would put the next request under the old one.
        (sid) => {
          if (!initializes && under !== session) return;
          session = sid;
          lost = false;
        },
        { max, onOver: tooLong },
      );
    try {
      // A request goes under a session that stands — under the old one, it would only be lost: one opening is waited
      // for (it is lost until it stands), and one that could not be opened is opened again first.
      if (lost && opening && !initializes && !closed) await reopen();
      if (ids.length && ids.every((id) => cancelled.has(id))) return;
      const under = session;
      let res = await send(under);
      // The server no longer knows the session (Filament let it go): a new one, and the request again under it.
      // Another request may have met that end first: its new session is taken, or opened again where it could not be.
      if (res.status === 404 && under && opening && !initializes && !closed) {
        if (session === under || reopening || lost) await reopen();
        if (ids.length && ids.every((id) => cancelled.has(id))) return;
        res = await send(session);
      }
      if (res.status < 200 || res.status >= 300) {
        const said = (res.over ? res.over.start : res.text).trim();
        return failed(sent, `answered ${res.status}${said ? `: ${said.slice(0, 200)}` : ""}`);
      }
      // An answer's body past what the relay reads of one fails each request it carried: none of them was answered.
      if (res.over) failed(sent, `answered with ${bodyWords(max)}: the relay dropped it unread`);
      else if (!/text\/event-stream/i.test(res.type)) for (const m of answersOf(res.type, res.text)) write(m);
      // Once a session stands, what the server says by itself — its lists' changes — reaches the agent too.
      if (session && !listening && !closed) listening = listen(url, () => session, write, heard);
    } catch (e) {
      if (!(mine && dropped.has(mine))) failed(sent, `could not be reached (${/** @type {Error} */ (e).message})`);
    } finally {
      if (mine) open.delete(mine);
      for (const id of ids) {
        if (calls.get(id) === mine) calls.delete(id);
        cancelled.delete(id);
        waiting.delete(id);
      }
      if (closed && !open.size) ended();
    }
  };
  /**
   * A line of the agent's past what the relay reads of one, dropped unread, said by its ends (`overFields`): its request
   * is answered in words, and its answer to a request of the server's own goes on as a refusal, so neither waits on
   * it; a notification is lost.
   * @param {import("../../../core/lines.js").Over} over
   */
  const tooLongLine = (over) => {
    const { id, method } = overFields(over);
    if (typeof id !== "number" && typeof id !== "string") return;
    const size = lineWords(over, max);
    if (typeof method === "string") write({ jsonrpc: "2.0", id, error: { code: -32000, message: `Filament's MCP relay dropped this ${method} request unread: it was ${size}` } });
    else void one(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32000, message: `the agent's answer was ${size}: Filament's MCP relay dropped it unread` } }));
  };
  // The agent's messages, a line each, each held to `max` (core/lines.js); a last one with no newline is read at the end.
  const lines = createLineReader((l) => void (l.trim() && one(l)), { max, onOver: tooLongLine });
  input.setEncoding("utf8");
  input.on("data", (/** @type {string} */ c) => void lines.push(c));
  input.on("end", () => {
    const rest = lines.end();
    if (rest.trim()) void one(rest);
    closed = true;
    listening?.();
    // The agent is gone or done: what it still waits on is stopped at Filament, its answer read by nobody.
    for (const req of open) drop(req);
    if (!open.size) ended();
  });
  return over;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const address = process.env[RELAY_ADDRESS_VAR];
  if (!address) {
    process.stderr.write(`Filament's MCP relay: no address in ${RELAY_ADDRESS_VAR}\n`);
    process.exit(2);
  }
  // Out once every answer written has gone: an empty write's callback comes after the writes before it.
  void relay(address, process.stdin, process.stdout).then(() => process.stdout.write("", () => process.exit(0)));
}
