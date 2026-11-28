// @ts-check
// An agent's own clock on an MCP call, as the fakes play it (s6 g-time): the clock its probe measured (core/tool-limits.js
// `calls`), handed to the fake scaled (FAKE_CALL_CLOCK, JSON: `{ silentMs, progressMs, progressHolds, asksProgress,
// liftedBy, scale }`). A call is posted as its program posts one — its progress asked where the program asks it, its
// answer taken as a stream or as JSON — and ended as its program ends one: where progress holds the clock off, once it is
// silent that long, each progress notification starting it again; else at its length, whatever comes, or at the clock
// the server's entry sets where an entry lifts it. Ended, its answer is the MCP SDK's timeout. Each request goes on a
// socket of its own that closes with it, as the ACP fake's do (no pooled socket left for Node's exit on Windows).
import { request } from "node:http";

/** What an agent's client reads when its clock ends a call, as the MCP SDK words it. */
export const TIMED_OUT = "MCP error -32001: Request timed out";

/**
 * The clock the fake plays, or null where it plays none.
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ silentMs: number | null, progressMs: number | null, progressHolds?: boolean, asksProgress?: boolean, liftedBy?: string[] | null, scale?: number } | null}
 */
export function playedClock(env = process.env) {
  try {
    const c = env.FAKE_CALL_CLOCK ? JSON.parse(env.FAKE_CALL_CLOCK) : null;
    return c && typeof c === "object" ? c : null;
  } catch {
    return null;
  }
}

/**
 * When a call ends: silent that long (`silentMs`, where progress holds the clock off), or that long whatever comes
 * (`hardMs`); null where it never does. `liftedS`: the clock of the server's entry, which counts where an entry lifts it.
 * @param {NonNullable<ReturnType<typeof playedClock>>} clock @param {number | null} liftedS
 */
export function lengthsOf(clock, liftedS) {
  const scale = Number(clock.scale) > 0 ? Number(clock.scale) : 1;
  const at = (/** @type {number | null | undefined} */ ms) => (typeof ms === "number" ? ms * scale : null);
  if (Number(liftedS) > 0 && Array.isArray(clock.liftedBy) && clock.liftedBy.includes("server")) return { silentMs: null, hardMs: Number(liftedS) * 1000 * scale };
  if (clock.progressHolds) return { silentMs: at(clock.silentMs), hardMs: at(clock.progressMs) };
  return { silentMs: null, hardMs: at(clock.silentMs ?? clock.progressMs) };
}

/**
 * A POST of one message, each message of its answer handed to `onMessage` as it comes — a stream's events one by one,
 * JSON's whole at its end. → its status and headers once it ended.
 * @param {string} url @param {any} msg @param {Record<string, string>} head @param {(m: any) => void} onMessage @param {AbortSignal} [signal]
 * @returns {Promise<{ status: number | undefined, headers: import("node:http").IncomingHttpHeaders }>}
 */
const post = (url, msg, head, onMessage, signal) =>
  new Promise((resolve, reject) => {
    const body = JSON.stringify(msg);
    const req = request(url, { method: "POST", agent: false, ...(signal ? { signal } : {}), headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "content-length": Buffer.byteLength(body), ...head } }, (res) => {
      res.setEncoding("utf8");
      const streamed = /\btext\/event-stream\b/i.test(String(res.headers["content-type"] || ""));
      let buf = "";
      /** @param {string} data */
      const heard = (data) => {
        try {
          onMessage(JSON.parse(data));
        } catch {}
      };
      res.on("data", (c) => {
        buf += c;
        if (!streamed) return;
        buf = buf.replace(/\r\n/g, "\n");
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const event = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = event.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
          if (data) heard(data);
        }
      });
      res.on("end", () => {
        if (!streamed && buf.trim()) heard(buf);
        resolve({ status: res.statusCode, headers: res.headers });
      });
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(body);
  });

/**
 * One request of an MCP server over HTTP under the agent's clock (`clock`; none: it waits for the answer). `open`: the
 * server keeps sessions, so it is initialized first, as at Filament's door; Filament's own server keeps none.
 * → its answer as a JSON-RPC message, and what the clock saw (`played`: how long it ran, the progress heard, whether
 * the clock ended it, and its lengths).
 * @param {string} url @param {string} method @param {any} params @param {ReturnType<typeof playedClock>} clock
 * @param {{ liftedS?: number | null, open?: boolean }} [o]
 */
export async function clockedAsk(url, method, params, clock, { liftedS = null, open = false } = {}) {
  /** @type {Record<string, string>} */
  let head = {};
  if (open) {
    const init = await post(url, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake", version: "1" } } }, {}, () => {});
    const session = init.headers["mcp-session-id"];
    head = session ? { "mcp-session-id": String(session) } : {};
    await post(url, { jsonrpc: "2.0", method: "notifications/initialized" }, head, () => {});
  }
  const id = 2;
  const token = clock?.asksProgress ? `fake-${id}` : null;
  const msg = { jsonrpc: "2.0", id, method, params: token ? { ...params, _meta: { ...(params?._meta || {}), progressToken: token } } : params };
  const { silentMs, hardMs } = clock ? lengthsOf(clock, liftedS) : { silentMs: null, hardMs: null };
  const ctl = new AbortController();
  const started = Date.now();
  let progress = 0;
  /** @type {any} */
  let answer = null;
  let cut = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let silent;
  const ended = () => {
    if (answer) return;
    cut = true;
    ctl.abort();
  };
  const quiet = () => {
    clearTimeout(silent);
    if (silentMs != null) silent = setTimeout(ended, silentMs);
  };
  const hard = hardMs != null ? setTimeout(ended, hardMs) : undefined;
  quiet();
  try {
    await post(
      url,
      msg,
      head,
      (m) => {
        if (m?.method === "notifications/progress" && token != null && m.params?.progressToken === token) {
          progress++;
          if (clock?.progressHolds) quiet();
        } else if (m?.id === id) answer = m;
      },
      ctl.signal,
    );
  } catch (/** @type {any} */ e) {
    if (!cut && !answer) answer = { jsonrpc: "2.0", id, error: { message: String(e?.message || e) } };
  } finally {
    clearTimeout(silent);
    clearTimeout(hard);
  }
  if (cut) answer = { jsonrpc: "2.0", id, error: { code: -32001, message: TIMED_OUT } };
  return { answer: answer ?? { jsonrpc: "2.0", id, error: { message: "no answer came" } }, played: { ms: Date.now() - started, progress, cut, silentMs, hardMs } };
}
