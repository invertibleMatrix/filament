// A machine to test the phone's connection against, on this computer alone: Filament's own certificates and sockets, and
// on asking every fault of a network. It says where it is in one line, and does what it is told over plain http beside.
import { constants, generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { fingerprintOf, selfSigned } from "../../../src/core/x509.js";
import { proofByToken } from "../../../src/services/devices.js";
import { createDoor } from "../../../src/services/link/door.js";
import { createPush } from "../../../src/services/push/index.js";
import { linkIdentity } from "../../../src/services/link/door-rules.js";
import { makeSecret } from "../../../src/services/link/knock.js";
import { makeKey, publicOf } from "../../../src/services/group/keys.js";
import { join } from "../../../src/services/streams.js";
import { WsDecoder, wsCloseFrame, wsHandshake, wsPongFrame, wsTextFrame } from "../../../src/http/ws.js";

const newKey = () => generateKeyPairSync("ec", { namedCurve: "P-256" });
const serves = (keys) => {
  const { pem } = selfSigned({ ...keys, name: "Filament test", dns: ["elsewhere.invalid"], ips: ["192.0.2.1"] });
  return { key: keys.privateKey.export({ type: "pkcs8", format: "pem" }), cert: pem, secureOptions: constants.SSL_OP_NO_TICKET };
};

let keys = newKey();
let tls = serves(keys);
const machine = { id: "TEST-Machine", name: "Sample host" };
/** Each device's token, and its id. */
const tokens = new Map();
let devices = 0;
/** What a claim is answered with, where it is not the truth. */
let claimed = "";
/** How often each path was asked, and `connections`: how many handshakes there were. */
let counts = {};
const count = (what) => void (counts[what] = (counts[what] ?? 0) + 1);
const sockets = new Set();
const cutAll = () => Promise.all([...sockets].map((s) => (s.destroy(), s.closed || once(s, "close"))));
const tokenOf = (req) => String(req.headers.authorization ?? "").replace("Bearer ", "");

const read = async (req) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  return Buffer.concat(parts).toString("utf8");
};

async function answer(req, res) {
  const url = new URL(req.url, "https://host");
  const say = (status, body, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };
  count(url.pathname);
  if (url.pathname === "/.well-known/filament") return say(200, { ...machine, protocol: 1, protocolLowest: 1 });
  if (url.pathname === "/api/remote/claim") {
    const { code, name } = JSON.parse(await read(req));
    if (code !== "TESTAPP2") return say(403, { error: "that code is not one" });
    if (claimed) return say(200, claimed);
    const token = "fdt_" + randomBytes(32).toString("base64url");
    tokens.set(token, "device-" + ++devices);
    letIn();
    return say(200, { token, machine, device: { id: tokens.get(token), name, scope: "full" } });
  }
  if (!tokens.has(tokenOf(req))) return say(403, { error: "pair this device" }, { "x-filament-stranger": "1" });
  switch (url.pathname) {
    case "/api/remote/devices":
      return say(200, { devices: [...tokens.values()].map((id) => ({ id })) });
    case "/api/remote/sign-out":
      tokens.delete(tokenOf(req));
      return say(200, { ok: true });
    case "/api/say":
      return say(Number(url.searchParams.get("status")), url.searchParams.get("body") ?? "", { "set-cookie": "filament_device=" + tokenOf(req) });
    case "/api/echo":
      return say(200, { method: req.method, headers: { ...req.headers, authorization: undefined }, body: await read(req) });
    case "/api/picture":
      res.writeHead(200, { "content-type": "image/png" });
      return res.end(Buffer.from(Array.from({ length: 70_000 }, (_, i) => i % 256)));
    case "/api/large":
      return say(200, "é".repeat(Number(url.searchParams.get("bytes")) / 2));
    case "/api/redirect":
      return say(307, "", { location: "/api/trap" });
    case "/api/slow":
      return void setTimeout(() => say(200, "late"), Number(url.searchParams.get("ms")));
    case "/api/half":
      res.writeHead(200, { "content-length": "1000" });
      res.write("half");
      return void setTimeout(() => res.destroy(), 50);
    case "/api/begins":
      await read(req);
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "x-filament-turn": "7" });
      return void res.write("event: on\n\n");
    case "/api/hang-up":
      await read(req);
      return req.socket.destroy();
  }
  say(404, { error: "no such path" });
}

const server = https.createServer(tls, (req, res) => void answer(req, res).catch(() => res.destroy()));
server.keepAliveTimeout = 65_000;
/** Whether each connection ends as it is made. */
let ends = false;
server.on("secureConnection", (socket) => {
  count("connections");
  if (ends) socket.end();
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket)).on("error", () => socket.destroy());
});
server.on("upgrade", (req, socket, head) => {
  if (!tokens.has(tokenOf(req))) return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  socket.write(wsHandshake(req.headers["sec-websocket-key"]));
  const decoder = new WsDecoder(8 * 1024 * 1024);
  const { pathname } = new URL(req.url, "https://host");
  /** A Filament of before 0.9.100 answers a ping with an empty pong, and a machine that is gone with none. */
  const pong = (data) => (pathname === "/api/gone" ? [] : [wsPongFrame(pathname === "/api/old" ? undefined : data)]);
  const receive = (chunk) => {
    for (const frame of decoder.feed(chunk)) {
      if (frame.opcode === 8) return socket.end(wsCloseFrame());
      if (frame.opcode === 9) for (const said of pong(frame.data)) socket.write(said);
      if (frame.opcode !== 1) continue;
      if (frame.text === "close") return socket.end(wsCloseFrame());
      if (frame.text === "drop") return socket.destroy();
      if (frame.text.startsWith("large ")) socket.write(wsTextFrame("é".repeat(Number(frame.text.slice(6)) / 2)));
      else socket.write(wsTextFrame(frame.text));
    }
  };
  socket.on("data", receive);
  receive(head);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const { port } = server.address();

// Where it shows what its agents made, as src/http/artifacts.js does: a page's address leads a device to one with a pass.
const pages = https.createServer(tls, (req, res) => {
  const { pathname } = new URL(req.url, "https://host");
  count("pages");
  if (!tokens.has(tokenOf(req))) return void res.writeHead(403).end();
  const [, name, rest] = /^(\/[a-z-]+)(\/.*)$/.exec(pathname) ?? [];
  res.writeHead(name ? 302 : 404, name ? { location: `${name}/~cGFzcw.c2lnbmVk${rest}` } : {}).end();
});
pages.listen(0, "127.0.0.1");
await once(pages, "listening");
const shown = pages.address().port;

// Its home's door, which the phone comes in by from anywhere: Filament's own, leading to the machine above.
const own = makeKey().private;
const door = createDoor({
  host: "127.0.0.1",
  onCaller: ({ stream }) => stream.destroy(),
  onPhone: ({ stream, art }) => (count("lines"), join(net.connect(art ? shown : port, "127.0.0.1"), stream)),
});
function letIn() {
  door.admit([], [...tokens].map(([token, id]) => ({ id, secret: proofByToken(token, "phone line") })));
}
await door.open({ port: 0, secret: makeSecret(), ...linkIdentity({ public: publicOf(own), private: own }) });
while (!door.state().port) await new Promise((r) => setTimeout(r, 20));

/** A note as a computer hands it to Apple for this phone, which opens it with `key`. */
async function noted() {
  const carried = [];
  const pem = newKey().privateKey.export({ type: "pkcs8", format: "pem" });
  const push = createPush({ dataDir: null, apns: { send: async (_, note) => (carried.push(JSON.parse(note.payload)), { ok: true, why: "" }), check: async () => "", stop() {} } });
  const key = { id: "0123456789abcdef", bytes: randomBytes(32).toString("base64") };
  push.take("d1", { token: "a1".repeat(32), env: "sandbox", topic: "com.example.app", team: "ABCDE12345", key, wants: { needs: true, finished: true } });
  await push.setKey({ text: pem, id: "ABC123DEFG" });
  const act = { path: "/say?status=200", allow: { choice: "allow" }, deny: { choice: "deny" } };
  await push.takeBack("d1", "ask:r0");
  await push.note("d1", { id: "ask:r1", kind: "needs", machine: "TEST-Machine", chat: "c1", title: "Fix the login", sub: "shop on Sample host", body: "Run a command?\nnpm test → “é”", act });
  await push.note("d1", { id: "end:c1:2", kind: "finished", machine: "TEST-Machine", chat: "c1", title: "Fix the login", sub: "", body: "Done." });
  return { key: key.bytes, name: key.id, carried };
}

const TELL = {
  "/note": noted,
  "/counts": () => counts,
  "/fresh": async () => (await cutAll(), (counts = {})),
  "/cut": cutAll,
  "/revoke": () => (tokens.clear(), letIn()),
  "/tokens": () => tokens.size,
  "/claims-deep": () => (claimed = "[".repeat(60_000)),
  "/claims-large": () => (claimed = " ".repeat(100_000)),
  "/claims-true": () => (claimed = ""),
  // A renewal keeps the key; a new key is another machine to whoever pinned the first.
  "/renew": () => (server.setSecureContext((tls = serves(keys))), cutAll()),
  "/new-key": () => ((keys = newKey()), server.setSecureContext((tls = serves(keys))), pages.setSecureContext(tls), pages.closeAllConnections(), cutAll()),
  "/print": () => fingerprintOf(tls.cert),
  "/ends": () => ((ends = true), cutAll()),
  "/stays": () => (ends = false),
  "/down": () => (server.close(), cutAll()),
  "/up": () => once(server.listen(port, "127.0.0.1"), "listening"),
};
const told = http.createServer(async (req, res) => res.end(JSON.stringify((await TELL[req.url]()) ?? null)));
told.listen(0, "127.0.0.1");
await once(told, "listening");
console.log(JSON.stringify({ origin: `https://127.0.0.1:${port}`, line: `line://127.0.0.1:${door.state().port}`, pages: `https://127.0.0.1:${shown}`, print: fingerprintOf(tls.cert), told: `http://127.0.0.1:${told.address().port}` }));
// It goes with whoever started it.
process.stdin.on("close", () => process.exit(0)).resume();
