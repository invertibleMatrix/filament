// @ts-check
// A page's run socket as its browser opens it at one of Filament's doors: with the headers that browser sends there,
// over http or https — what node's own WebSocket cannot say. Its carried calls are asked and heard as the page's are
// (http/admin/run-socket.js).
import http from "node:http";
import https from "node:https";
import { WsDecoder, wsTextFrame } from "../../src/http/ws.js";

/**
 * @param {{ port: number, headers?: Record<string, string>, secure?: boolean, below?: string }} at  `below`: what stands before the path
 * @returns {Promise<{ socket: import("node:net").Socket, got: any[], closed: () => boolean, say: (msg: any) => void,
 *   ask: (method: string, path: string, o?: { headers?: Record<string, string>, body?: any }) => Promise<{ status: number, words: string, headers: Record<string, string>, text: string, json: any }> }>}
 *   `ask`: rejects where its answer was cut, or its socket closed
 */
export function pageSocket({ port, headers = {}, secure = false, below = "" }) {
  return new Promise((resolve, reject) => {
    const req = (secure ? https : http).request({
      host: "127.0.0.1", port, path: `${below}/api/runs/socket`, agent: false, rejectUnauthorized: false,
      headers: { host: `127.0.0.1:${port}`, ...headers, connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" },
    });
    req.on("error", reject);
    req.on("response", (res) => (res.resume(), reject(new Error(`the upgrade was answered ${res.statusCode}`))));
    req.on("upgrade", (_res, socket, head) => {
      /** @type {any[]} */
      const got = [];
      /** The calls under way: what each hears. @type {Map<string, (m: any) => void>} */
      const calls = new Map();
      let keys = 0;
      let closed = false;
      const dec = new WsDecoder();
      /** @param {Buffer} chunk */
      const hear = (chunk) => {
        for (const f of dec.feed(chunk)) {
          if (f.opcode !== 1) continue;
          const m = JSON.parse(f.text);
          got.push(m);
          calls.get(m.key)?.(m);
        }
      };
      socket.on("data", hear);
      socket.on("error", () => {});
      socket.on("close", () => {
        closed = true;
        for (const call of [...calls.values()]) call({ cut: true });
      });
      const say = (/** @type {any} */ msg) => void socket.write(wsTextFrame(JSON.stringify(msg)));
      if (head.length) hear(head);
      resolve({
        socket: /** @type {any} */ (socket),
        got,
        closed: () => closed,
        say,
        ask: (method, path, { headers: said = {}, body } = {}) =>
          new Promise((yes, no) => {
            const key = `call-${++keys}`;
            const answer = { status: 0, words: "", headers: {}, text: "", json: /** @type {any} */ (null) };
            calls.set(key, (m) => {
              if (m.head) Object.assign(answer, m.head);
              if (m.text) answer.text += m.text;
              if (!m.end && !m.cut) return;
              calls.delete(key);
              if (m.cut) return no(new Error("the call was cut"));
              if (answer.text.startsWith("{")) answer.json = JSON.parse(answer.text);
              yes(answer);
            });
            say({ op: "ask", key, method, path, headers: { "content-type": "application/json", "x-filament-ui": "1", ...said }, body: body === undefined ? null : JSON.stringify(body) });
          }),
      });
    });
    req.end();
  });
}
