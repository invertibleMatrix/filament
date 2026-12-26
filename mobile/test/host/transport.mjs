// Loopback only. Run from a full checkout so the phone tests use Filament's actual LAN certificates and frames.
import { constants, generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:https";
import { pathToFileURL } from "node:url";
import { fingerprintOf, keyPrintOf, selfSigned } from "../../../src/core/x509.js";
import { WsDecoder, wsCloseFrame, wsHandshake, wsPongFrame, wsTextFrame } from "../../../src/http/ws.js";
import { wordsFrames } from "../../../src/services/live-words.js";

function identity(keys = generateKeyPairSync("ec", { namedCurve: "P-256" })) {
  const { pem } = selfSigned({ ...keys, name: "Filament test", dns: ["localhost"], ips: ["127.0.0.1"] });
  return {
    keys,
    tls: {
      key: keys.privateKey.export({ type: "pkcs8", format: "pem" }),
      cert: pem,
      secureOptions: constants.SSL_OP_NO_TICKET,
      sessionIdContext: randomBytes(16).toString("hex"),
    },
  };
}

function runSocket(socket, head) {
  const decoder = new WsDecoder(4096);
  const held = new Map();
  function receive(chunk) {
    if (socket.writableEnded || socket.destroyed) return;
    try {
      for (const frame of decoder.feed(chunk)) {
        if (frame.opcode === 8) return socket.end(wsCloseFrame());
        if (frame.opcode === 9) socket.write(wsPongFrame());
        if (frame.opcode !== 1) continue;
        const { op, key, run, since, words } = JSON.parse(frame.text);
        if (typeof key !== "string" || !key || key.length > 64 || /\s/.test(key)) continue;
        if (op === "stop") {
          held.delete(key);
          continue;
        }
        if (
          op !== "follow" ||
          typeof run !== "string" ||
          !run ||
          run.length > 256 ||
          /\s/.test(run) ||
          typeof words !== "boolean" ||
          !Number.isSafeInteger(since) ||
          since < 0 ||
          since === Number.MAX_SAFE_INTEGER
        )
          continue;
        held.delete(key);
        const send = (body) => socket.write(wsTextFrame(JSON.stringify({ key, ...body })));
        const write = (data) => send({ data });
        const finish = () => {
          write({ type: "ended", status: "done" });
          send({ end: true });
        };
        write({ type: "hello", run: { id: run, status: "running" }, firstAvailable: 0, gap: null });
        if (words)
          wordsFrames({ blocks: () => [{ type: "text", text: "sample" }], open: () => false, write }).start();
        write({ type: "round-start", n: since + 1, round: 1 });
        // Only the held run waits for the test to finish it, so stop needs no timing race.
        if (run === "held") held.set(key, finish);
        else finish();
      }
    } catch {
      socket.destroy();
    }
  }
  socket.on("data", receive);
  receive(head);
  return () => {
    for (const finish of held.values()) finish();
    held.clear();
  };
}

export async function startTransportHost({ scope = "full" } = {}) {
  if (scope !== "full" && scope !== "view") throw new Error("Unsupported fixture scope");
  const first = identity();
  const machine = { id: "test-machine", name: "Sample host" };
  const device = { id: "test-device", scope };
  const sockets = new Set();
  const events = new Set();
  const runs = new Map();
  const counts = { claims: 0, redirectsFollowed: 0, requestsAfterReplacement: 0, upgrades: 0 };
  let replaced = false;
  let token = null;

  function signOut() {
    token = null;
    for (const response of events) response.end();
    events.clear();
    for (const socket of runs.keys()) if (socket.writable) socket.end(wsCloseFrame());
    runs.clear();
  }

  function allowed(req) {
    return token && req.headers.authorization === "Bearer " + token && !req.headers.cookie;
  }

  const server = createServer(first.tls, (req, res) => {
    const url = new URL("https://localhost" + (req.url.startsWith("/") ? req.url : "/"));
    const json = (status, body) => {
      res.writeHead(status, { "content-type": "application/json", connection: "close" });
      res.end(JSON.stringify(body));
    };
    if (replaced) counts.requestsAfterReplacement++;
    if (url.pathname === "/api/test/trap") counts.redirectsFollowed++;
    if (req.method === "GET" && url.pathname === "/.well-known/filament") {
      return json(200, { ...machine, protocol: 1, protocolLowest: 1 });
    }
    if (req.method === "POST" && url.pathname === "/api/remote/claim") {
      counts.claims++;
      if (req.headers.origin || req.headers.authorization || req.headers.cookie) return json(403, {});
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (part) => {
        data += part;
        if (data.length > 4096) req.destroy();
      });
      req.on("end", () => {
        let body;
        try {
          body = JSON.parse(data);
        } catch {
          return json(400, {});
        }
        if (typeof body?.name !== "string" || !body.name.trim() || body.code !== "TESTAPP2")
          return json(403, {});
        signOut();
        device.scope = scope;
        token = "fdt_" + randomBytes(32).toString("base64url");
        return json(200, { token, machine, device });
      });
      return;
    }
    if (!allowed(req)) return json(403, {});
    if (req.method === "GET" && url.pathname === "/api/remote/me") {
      return json(200, { who: "device", machine, device, desk: ["events-only"] });
    }
    if (req.method === "GET" && url.pathname === "/api/events" && url.searchParams.get("tab")?.trim()) {
      events.add(res);
      res.once("close", () => events.delete(res));
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      res.write(': ping\n\ndata: {"type":"hello"}\n\n');
      const only = url.searchParams.get("only");
      if (only !== null && !only.split(",").some((topic) => topic.trim() === "turns")) return;
      // A multibyte character split between writes must survive streaming decode.
      const event = Buffer.from('data: {"type":"turns","title":"café"}\r\n\r\n');
      const split = event.indexOf("é") + 1;
      res.write(event.subarray(0, split));
      setImmediate(() => {
        if (events.has(res)) res.write(event.subarray(split));
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/test/redirect") {
      res.writeHead(307, { location: "/api/test/trap", connection: "close" });
      return res.end();
    }
    if (req.method !== "POST") return json(404, {});
    switch (url.pathname) {
      case "/api/test/view":
        device.scope = "view";
        break;
      case "/api/test/renew":
      case "/api/test/replace": {
        replaced = url.pathname.endsWith("/replace");
        const next = identity(replaced ? undefined : first.keys);
        server.setSecureContext(next.tls);
        server.setTicketKeys(randomBytes(48));
        for (const socket of sockets) if (socket !== req.socket) socket.destroy();
        return json(200, { fingerprint: fingerprintOf(next.tls.cert), spki: keyPrintOf(next.tls.cert) });
      }
      case "/api/remote/sign-out":
        signOut();
        break;
      default:
        return json(404, {});
    }
    json(200, { ok: true });
  });
  server.on("secureConnection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("upgrade", (req, socket, head) => {
    if (replaced) counts.requestsAfterReplacement++;
    socket.on("error", () => socket.destroy());
    if (!allowed(req)) return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    const key = req.headers["sec-websocket-key"];
    if (
      req.method !== "GET" ||
      req.url !== "/api/runs/socket" ||
      req.headers.upgrade?.toLowerCase() !== "websocket" ||
      req.headers["sec-websocket-version"] !== "13" ||
      !key
    )
      return socket.destroy();
    counts.upgrades++;
    socket.write(wsHandshake(key));
    runs.set(socket, runSocket(socket, head));
    socket.once("close", () => runs.delete(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const info = {
    origin: "https://127.0.0.1:" + server.address().port,
    fingerprint: fingerprintOf(first.tls.cert),
    spki: keyPrintOf(first.tls.cert),
  };
  return {
    info,
    counts,
    finishRuns() {
      for (const finish of runs.values()) finish();
    },
    close() {
      for (const socket of sockets) socket.destroy();
      server.closeAllConnections();
      server.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = await startTransportHost();
  console.log(JSON.stringify(host.info));
  function finish() {
    host.close();
    console.log(JSON.stringify(host.counts));
    if (host.counts.redirectsFollowed || host.counts.requestsAfterReplacement) process.exitCode = 1;
  }
  process.once("SIGINT", finish);
  process.once("SIGTERM", finish);
}
