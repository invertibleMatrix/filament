// The phone's connection as its native code makes it, on Node: for the line to talk to a real Filament with.
import { request as ask } from "node:https";
import type { TLSSocket } from "node:tls";
import WebSocket from "ws";
import type { Reply, SocketEvent, Transport } from "../../modules/filament-transport";

const fault = (code: string) => Object.assign(new Error(code), { code });

/** @param print the certificate's fingerprint, as the machine says it: another's is not talked to */
export function overNode(token: string, print: string) {
  const listeners = new Set<(event: SocketEvent) => void>();
  const tell = (event: SocketEvent) => { for (const listener of [...listeners]) listener(event); };
  const under = new Map<string, () => void>();
  const own = (socket: TLSSocket) => socket.getPeerCertificate().fingerprint256.replaceAll(":", "").toLowerCase() === print.replaceAll(":", "").toLowerCase();
  const headers = { authorization: `Bearer ${token}` };
  const elsewhere = () => Promise.reject(fault("invalid"));
  const transport: Transport = {
    look: elsewhere, pair: elsewhere, machines: elsewhere, keep: elsewhere, forget: elsewhere,
    refresh: async () => {},
    async connect(id, _machine, origin, path) {
      const socket = new WebSocket(origin.replace("https", "wss") + path, { rejectUnauthorized: false, headers });
      let open = false;
      const end = (why: any, status = 0) => { if (under.delete(id)) tell({ id, end: why, status }); };
      under.set(id, () => { end("cancelled"); socket.terminate(); });
      sockets.set(id, socket);
      socket.on("upgrade", (message) => { if (!own(message.socket as TLSSocket)) { end("trust"); socket.terminate(); } });
      socket.on("open", () => { open = true; if (under.has(id)) tell({ id, open: true }); });
      socket.on("message", (data) => { if (under.has(id)) tell({ id, text: String(data) }); });
      socket.on("unexpected-response", (_req, res) => end("refused", res.statusCode));
      socket.on("close", (code) => end(code === 1006 ? "cut" : "closed"));
      socket.on("error", () => end(open ? "cut" : "unreachable"));
    },
    async send(id, text) {
      const socket = sockets.get(id);
      if (!under.has(id) || socket?.readyState !== WebSocket.OPEN) throw fault("unreachable");
      socket.send(text);
    },
    async cancel(id) { under.get(id)?.(); },
    request: (id, _machine, { origin, path, method = "GET", body, headers: more }) =>
      new Promise<Reply>((done, fail) => {
        const req = ask(origin + path, { method, rejectUnauthorized: false, agent: false, headers: { ...headers, ...more } }, (res) => {
          let text = "";
          res.setEncoding("utf8").on("data", (piece) => (text += piece));
          res.on("end", () => done({ status: res.statusCode!, headers: res.headers as Record<string, string>, body: text, file: null })).on("error", () => fail(fault("cut")));
        });
        under.set(id, () => { req.destroy(); fail(fault("cancelled")); });
        req.on("close", () => under.delete(id)).on("error", () => fail(fault("unreachable")));
        req.end(body);
      }),
    addListener(_name, listener) {
      listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    },
  };
  const sockets = new Map<string, WebSocket>();
  return {
    transport,
    /** Every socket cut where it stands, as a network that is gone does. */
    cut() { for (const [id, socket] of sockets) if (under.has(id)) socket.terminate(); },
  };
}
