// The phone's connection as its native code makes it, on Node: for the app to talk to a real Filament with.
import { request as ask, type RequestOptions } from "node:https";
import { connect as meet, type TLSSocket } from "node:tls";
import WebSocket from "ws";
import type { Machine, Reply, SocketEvent, Transport } from "../../modules/filament-transport";

const fault = (code: string) => Object.assign(new Error(code), { code });
const plain = (print: string) => print.replaceAll(":", "").toLowerCase();
const printOf = (socket: TLSSocket) => plain(socket.getPeerCertificate().fingerprint256);

export function overNode() {
  const listeners = new Set<(event: SocketEvent) => void>();
  const tell = (event: SocketEvent) => { for (const listener of [...listeners]) listener(event); };
  const under = new Map<string, () => void>();
  const sockets = new Map<string, WebSocket>();
  /** The machines paired with, each with its token and its certificate. */
  const book = new Map<string, { machine: Machine; token: string; print: string }>();
  /** The calls whose answer is to be lost: by the address of one, then by its name on the socket. */
  const lost = new Set<string>();
  const rowOf = (id: string) => {
    const row = book.get(id);
    if (!row) throw fault("unknown");
    return row;
  };
  const go = (id: string, origin: string, print: string, path: string, options: RequestOptions, body?: string) =>
    new Promise<Reply>((done, fail) => {
      const req = ask(origin + path, { ...options, rejectUnauthorized: false, agent: false }, (res) => {
        if (printOf(res.socket as TLSSocket) !== print) return req.destroy(), fail(fault("trust"));
        let text = "";
        res.setEncoding("utf8").on("data", (piece) => (text += piece));
        res.on("end", () => done({ status: res.statusCode!, headers: res.headers as Record<string, string>, body: text, file: null })).on("error", () => fail(fault("cut")));
      });
      under.set(id, () => { req.destroy(); fail(fault("cancelled")); });
      req.on("close", () => under.delete(id)).on("error", () => fail(fault("unreachable")));
      req.end(body);
    });
  /** No machine is reached: what is asked of one comes to nothing. */
  let away = false;
  const signed = (token: string) => ({ authorization: `Bearer ${token}` });

  const transport: Transport = {
    phone: async () => "Galaxy",
    certificate: (_id, origin) =>
      new Promise((done, fail) => {
        const { hostname: host, port } = new URL(origin);
        const socket = meet({ host, port: Number(port || 443), rejectUnauthorized: false }, () => { done(printOf(socket)); socket.destroy(); }).on("error", () => fail(fault("unreachable")));
      }),
    look: async (id, { origin, print }) => go(id, origin, plain(print!), "/.well-known/filament", {}),
    async pair(id, { origin, print }, code, name) {
      const reply = await go(id, origin, plain(print!), "/api/remote/claim", { method: "POST", headers: { "content-type": "application/json" } }, JSON.stringify({ code, name }));
      if (reply.status !== 200) return { machine: null, refused: reply };
      const said = JSON.parse(reply.body);
      const machine: Machine = { id: said.machine.id.toLowerCase(), device: said.device.id, scope: said.device.scope, name: said.machine.name, origins: [origin], locked: false };
      const old = book.get(machine.id);
      book.set(machine.id, { machine, token: said.token, print: plain(print!) });
      if (old) void go("old", origin, plain(print!), "/api/remote/sign-out", { method: "POST", headers: signed(old.token) }).catch(() => {});
      return { machine, refused: null };
    },
    machines: async () => [...book.values()].map((row) => row.machine),
    async keep(id, origins, print) {
      const row = rowOf(id);
      book.set(id, { ...row, machine: { ...row.machine, origins }, print: print ? plain(print) : row.print });
      return rowOf(id).machine;
    },
    async forget(id) { if (!book.delete(id)) throw fault("unknown"); },
    refresh: async () => {},
    async connect(id, machine, origin, path) {
      const { token, print } = rowOf(machine);
      if (away) throw fault("unreachable");
      const socket = new WebSocket(origin.replace("https", "wss") + path, { rejectUnauthorized: false, headers: signed(token) });
      let open = false;
      /** What came with the answer that is lost is lost with it. */
      let gone = false;
      const end = (why: any, status = 0) => { if (under.delete(id)) tell({ id, end: why, status }); };
      under.set(id, () => { end("cancelled"); socket.terminate(); });
      sockets.set(id, socket);
      socket.on("upgrade", (message) => { if (printOf(message.socket as TLSSocket) !== print) { end("trust"); socket.terminate(); } });
      socket.on("open", () => { open = true; if (under.has(id)) tell({ id, open: true }); });
      socket.on("message", (data) => {
        if (lost.delete(JSON.parse(String(data)).key)) {
          gone = true;
          socket.terminate();
        }
        if (!gone && under.has(id)) tell({ id, text: String(data) });
      });
      socket.on("unexpected-response", (_req, res) => end("refused", res.statusCode));
      socket.on("close", (code) => end(code === 1006 ? "cut" : "closed"));
      socket.on("error", () => end(open ? "cut" : "unreachable"));
    },
    async send(id, text) {
      const socket = sockets.get(id);
      if (!under.has(id) || socket?.readyState !== WebSocket.OPEN) throw fault("unreachable");
      const { op, key, method, path } = JSON.parse(text);
      if (op === "ask" && lost.delete(`${method} ${path}`)) lost.add(key);
      socket.send(text);
    },
    async cancel(id) { under.get(id)?.(); },
    async request(id, machine, { origin, path, method = "GET", body, headers }) {
      const { token, print } = rowOf(machine);
      if (away) throw fault("unreachable");
      return go(id, origin, print, path, { method, headers: { ...signed(token), ...headers } }, body);
    },
    async page(id, machine, origin, page) {
      const { token, print } = rowOf(machine);
      const { port, pathname } = new URL(page);
      const at = `https://${new URL(origin).hostname}:${port}`;
      const { status, headers } = await go(id, at, print, pathname, { headers: signed(token) });
      return { url: status === 302 ? at + headers.location : null, status };
    },
    addListener(_name, listener) {
      listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    },
  };
  const cut = () => { for (const [id, socket] of sockets) if (under.has(id)) socket.terminate(); };
  return {
    transport,
    /** The next call to this address, method and all, is done there, and the line is gone before its answer comes. */
    lose: (address: string) => void lost.add(address),
    /** How many of those are still to come. */
    lost: () => lost.size,
    /** Every socket cut where it stands, as a network that is gone does. */
    cut,
    /** The phone has no network from here on, until it has one again. */
    away(on: boolean) {
      away = on;
      if (on) cut();
    },
  };
}
