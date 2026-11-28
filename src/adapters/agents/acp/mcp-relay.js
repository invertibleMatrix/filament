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
// does every call still open once the agent closes its end. Node's own modules alone: it runs on the app's own program
// as Node (ELECTRON_RUN_AS_NODE), from the app's folder.
import http from "node:http";
import https from "node:https";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

/** The variable the relay reads Filament's address from. */
export const RELAY_ADDRESS_VAR = "FILAMENT_RELAY_ADDRESS";

/** The longest the stream of what the server says by itself waits before it is opened again after it ended, ms. */
const LISTEN_WAIT_MAX_MS = 30_000;

/**
 * An event stream read as it comes: each whole event's `data:` lines joined, handed on as its JSON-RPC messages.
 * @param {(m: any) => void} each @returns {(chunk: string) => void}
 */
function eventsOf(each) {
  let buf = "";
  return (chunk) => {
    buf += chunk;
    for (let at = buf.search(/\r?\n\r?\n/); at >= 0; at = buf.search(/\r?\n\r?\n/)) {
      const ev = buf.slice(0, at);
      buf = buf.slice(at).replace(/^\r?\n\r?\n/, "");
      const data = ev
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""))
        .join("\n");
      if (!data.trim()) continue;
      try {
        const m = JSON.parse(data);
        for (const x of Array.isArray(m) ? m : [m]) each(x);
      } catch {}
    }
  };
}

/**
 * A message posted to Filament's address: its status, its session's id where it gives one, and, for an answer that is
 * no stream, its body. An answer's stream is read as it comes (`each`: a call's progress before its result). `open` is
 * handed the request, which closing stops the call at Filament; `head`, the session's id as the answer begins — before
 * any of it is written to the agent, which may answer at once.
 * @param {URL} url @param {string} body @param {string} session @param {(req: http.ClientRequest) => void} open
 * @param {(m: any) => void} each @param {(session: string) => void} head
 * @returns {Promise<{ status: number, session: string, type: string, text: string }>}
 */
function post(url, body, session, open, each, head) {
  return new Promise((done, fail) => {
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(session ? { "mcp-session-id": session } : {}) };
    // Closed with no whole answer — closed on purpose, or cut — it fails, whatever the close says of itself.
    const hungUp = () => fail(new Error("the connection closed before Filament answered"));
    let answering = false;
    const req = (url.protocol === "https:" ? https : http).request(url, { method: "POST", headers }, (res) => {
      answering = true;
      const given = res.headers["mcp-session-id"];
      if (typeof given === "string" && given && (res.statusCode || 0) < 300) head(given);
      const type = String(res.headers["content-type"] || "");
      const streams = /text\/event-stream/i.test(type) && (res.statusCode || 0) < 300;
      const read = streams ? eventsOf(each) : null;
      /** @type {Buffer[]} */
      const chunks = [];
      res.setEncoding("utf8");
      res.on("data", (/** @type {string} */ c) => (read ? read(c) : chunks.push(Buffer.from(c))));
      res.on("error", fail);
      res.on("end", () => {
        const sid = res.headers["mcp-session-id"];
        done({ status: res.statusCode || 0, session: typeof sid === "string" ? sid : "", type, text: Buffer.concat(chunks).toString("utf8") });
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
 * (405, or any 4xx) is not asked again. → its stop.
 * @param {URL} url @param {() => string} session @param {(m: any) => void} each
 */
function listen(url, session, each) {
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
      const read = eventsOf(each);
      res.setEncoding("utf8");
      res.on("data", (/** @type {string} */ c) => read(c));
      res.on("end", next);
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
  const bodies = /text\/event-stream/i.test(type)
    ? text
        .split(/\r?\n\r?\n/)
        .map((ev) =>
          ev
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).replace(/^ /, ""))
            .join("\n"),
        )
        .filter((b) => b.trim())
    : text.trim()
      ? [text]
      : [];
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
 * The relay, reading `input` and writing to `output` (the process's own; a test's streams).
 * @param {string} address @param {NodeJS.ReadableStream} input @param {NodeJS.WritableStream} output
 * @returns {Promise<void>}  once the agent closed its end and every call is answered or closed
 */
export function relay(address, input, output) {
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
      if (!closed) listening = listen(url, () => session, write);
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
        write,
        // The session an answer names is the relay's from the agent's initialize, or from one under the session as it
        // stands — not from one under a session since replaced, which would put the next request under the old one.
        (sid) => {
          if (!initializes && under !== session) return;
          session = sid;
          lost = false;
        },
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
      if (res.status < 200 || res.status >= 300) return failed(sent, `answered ${res.status}${res.text.trim() ? `: ${res.text.trim().slice(0, 200)}` : ""}`);
      if (!/text\/event-stream/i.test(res.type)) for (const m of answersOf(res.type, res.text)) write(m);
      // Once a session stands, what the server says by itself — its lists' changes — reaches the agent too.
      if (session && !listening && !closed) listening = listen(url, () => session, write);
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
  const lines = createInterface({ input, crlfDelay: Infinity });
  lines.on("line", (l) => void (l.trim() && one(l)));
  lines.on("close", () => {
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
