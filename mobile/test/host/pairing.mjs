// Run from the repository root with npm test -- mobile/test/host/pairing.mjs.
import assert from "node:assert/strict";
import { EventEmitter, on, once } from "node:events";
import { test } from "node:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { dialSocket } from "../../../desktop/lib/pinned-socket.js";
import { anthropicReply, fakeUpstream, startApp } from "../../../test/helpers/app.js";
import { createDevices } from "../../../src/services/devices.js";
import { pinnedFetch } from "../../../src/services/machines/pinned.js";
import { startTransportHost } from "./transport.mjs";

async function startHost(t) {
  assert.ok(process.env.FILAMENT_TEST_TMP, "Use the repository test runner to isolate the host's temp files");
  const model = "mobile-sample";
  const upstream = await fakeUpstream(() => anthropicReply("Sample reply", { model }));
  t.after(() => upstream.close());
  const host = await startApp({
    memory: true,
    overrides: { lanHost: "127.0.0.1" },
    configure(cfg) {
      cfg.server.lan = { enabled: true, port: 0 };
      cfg.upstreams = [
        {
          id: "sample",
          name: "Sample",
          type: "anthropic",
          baseUrl: upstream.url,
          apiKey: "sample",
          enabled: true,
        },
      ];
      cfg.routes = [{ match: model, upstream: "sample", upstreamModel: "{model}", enabled: true }];
    },
  });
  t.after(() => host.stop());
  const cwd = join(host.dataDir, "sample-project");
  mkdirSync(cwd);
  const session = await host.post("/api/sessions", { cwd, model, preset: "plain" });
  assert.equal(session.status, 200);
  const { id } = await session.json();
  assert.ok(id);
  const turn = await host.post("/api/sessions/" + encodeURIComponent(id) + "/turns", {
    content: "Sample question",
    stream: false,
  });
  assert.equal(turn.status, 200);
  const lan = host.started.lan;
  const origin = "https://127.0.0.1:" + lan.listening.port;
  const request = pinnedFetch(lan.fingerprint, { connectMs: 5000 });
  // As in lan-tls.test.js, the test proxy represents a phone outside loopback.
  const call = (path, token, body) =>
    request(origin + path, {
      headers: {
        "x-forwarded-for": "192.0.2.10",
        ...(token && { authorization: "Bearer " + token }),
        ...(body && { "content-type": "application/json" }),
      },
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  return { host, id, call, origin };
}

test("a pinned phone reads transcripts with either scope and sends turns only with full scope", async (t) => {
  const { host, id, call, origin } = await startHost(t);
  const discovery = "/.well-known/filament";
  await assert.rejects(pinnedFetch("00:".repeat(31) + "00")(origin + discovery), { code: "FILAMENT_PIN" });
  const machine = await (await call(discovery)).json();
  assert.ok(machine.id && machine.protocol >= machine.protocolLowest);
  assert.equal((await call("/api/remote/me")).status, 403);
  const claim = (code) => call("/api/remote/claim", null, { code, name: "Sample phone" });
  assert.equal((await claim("invalid")).status, 403);
  for (const scope of ["view", "full"]) {
    const pair = await host.post("/api/remote/pair", { scope });
    assert.equal(pair.status, 200);
    const { code } = await pair.json();
    const response = await claim(code);
    assert.equal(response.status, 200);
    assert.equal(response.headers.has("set-cookie"), false);
    const { token, device, machine: claimed } = await response.json();
    assert.ok(token && device.id);
    assert.equal(claimed.id, machine.id);
    assert.equal((await claim(code)).status, 403);
    const me = await (await call("/api/remote/me", token)).json();
    assert.deepEqual(
      [me.who, me.device.id, me.device.scope, me.machine.id],
      ["device", device.id, scope, machine.id],
    );
    assert.ok(Array.isArray(me.desk));
    const session = "/api/sessions/" + encodeURIComponent(id);
    const detail = await call(session, token);
    assert.equal(detail.status, 200);
    const truth = await detail.json();
    assert.equal(truth.identity.chainId, id);
    assert.equal(truth.inForce.graph, null);
    const owner = await call("/api/memory/sessions?limit=1&kind=interactive,fork,team&ids=" + encodeURIComponent(id), token);
    assert.equal(owner.status, 200);
    const { sessions } = await owner.json();
    assert.deepEqual(sessions.map((row) => row.id), [id]);
    assert.ok(!sessions[0].away && !sessions[0].archived && !("there" in sessions[0]));
    const history = await call(session + "/transcript", token);
    assert.equal(history.status, 200);
    assert.ok((await history.text()).includes("Sample reply"));
    const sent = await call(session + "/turns", token, {
      content: "Follow up",
      sendId: "mobile-test-01",
      stream: false,
    });
    if (scope === "view") {
      assert.equal(sent.status, 403);
    } else {
      assert.equal(sent.status, 200);
      assert.ok((await sent.text()).includes("Sample reply"));
    }
    assert.equal((await call("/api/remote/sign-out", token, {})).status, 200);
    assert.equal((await call("/api/remote/me", token)).status, 403);
  }
});

test("expired codes stay unusable and repeated failures are throttled", () => {
  let now = Date.now();
  const devices = createDevices({ now: () => now });
  const pair = devices.startPairing({ scope: "view" });
  now = pair.expiresAt + 1;
  for (let i = 0; i < 5; i++) {
    assert.equal(devices.claim(pair.code, { from: "192.0.2.10" }).ok, false);
  }
  const fresh = devices.startPairing();
  const refused = devices.claim(fresh.code, { from: "192.0.2.10" });
  assert.ok(!refused.ok && refused.retryAt > now);
});

async function nativeHost(t, options) {
  const fixture = await startTransportHost(options);
  t.after(() => fixture.close());
  const { origin, fingerprint, spki } = fixture.info;
  const fetchPinned = pinnedFetch(fingerprint, { connectMs: 5000 });
  const call = (path, token, body) =>
    fetchPinned(origin + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(token && { authorization: "Bearer " + token }),
        ...(body && { "content-type": "application/json" }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
  const claim = "/api/remote/claim";
  const device = { code: "TESTAPP2", name: "Sample phone" };
  const pair = async () => {
    const response = await call(claim, null, device);
    assert.equal(response.status, 200);
    const { token } = await response.json();
    assert.ok(token);
    return token;
  };
  return { fixture, origin, fingerprint, spki, call, claim, device, pair };
}

test("a View-only test device receives its scope on the first claim and every new claim", async (t) => {
  const { call, claim, device } = await nativeHost(t, { scope: "view" });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await call(claim, null, device);
    assert.equal(response.status, 200);
    const paired = await response.json();
    assert.equal(paired.device.scope, "view");
    const me = await call("/api/remote/me", paired.token);
    assert.equal((await me.json()).device.scope, "view");
    assert.equal((await call("/api/remote/sign-out", paired.token, {})).status, 200);
    assert.equal((await call("/api/remote/me", paired.token)).status, 403);
  }
});

test("the native test host renews and replaces its certificate on the same port", async (t) => {
  const { fixture, origin, fingerprint, spki, call, claim, device, pair } = await nativeHost(t);
  await assert.rejects(
    pinnedFetch("00:".repeat(31) + "00", { connectMs: 5000 })(origin + claim, {
      method: "POST",
      body: JSON.stringify(device),
    }),
    { code: "FILAMENT_PIN" },
  );
  assert.equal(fixture.counts.claims, 0);
  const token = await pair();
  const me = () => call("/api/remote/me", token);
  assert.equal((await me()).status, 200);
  assert.equal((await call("/api/test/redirect", token)).status, 307);
  assert.equal(fixture.counts.redirectsFollowed, 0);
  const events = await call("/api/events?tab=phone", token);
  const reader = events.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  while (!text.includes("\r\n\r\n")) {
    const { value, done } = await reader.read();
    if (done) break;
    text += value;
  }
  await reader.cancel();
  assert.match(text, /"title":"café"/);
  const rotate = async (path) => (await call("/api/test/" + path, token, {})).json();
  const renewed = await rotate("renew");
  assert.notEqual(renewed.fingerprint, fingerprint);
  assert.equal(renewed.spki, spki);
  assert.equal((await me()).status, 200);
  await call("/api/test/view", token, {});
  assert.equal((await (await me()).json()).device.scope, "view");
  const replacement = await rotate("replace");
  assert.notEqual(replacement.spki, spki);
  await assert.rejects(me(), { code: "FILAMENT_PIN" });
  assert.equal(fixture.counts.requestsAfterReplacement, 0);
});

test("the fixture limits methods and never revives a signed-out device credential", async (t) => {
  const { call, pair } = await nativeHost(t);
  const token = await pair();
  for (const path of ["/api/remote/me", "/api/events?tab=phone", "/api/test/redirect"]) {
    assert.equal((await call(path, token, {})).status, 404);
  }
  assert.equal((await call("/api/events", token)).status, 404);
  assert.equal((await call("/api/test/view", token)).status, 404);
  assert.equal((await call("/api/test/view", token, {})).status, 200);
  assert.equal((await call("/api/remote/sign-out", token, {})).status, 200);
  const next = await pair();
  assert.ok(next !== token);
  assert.equal((await call("/api/remote/me", token)).status, 403);
  assert.equal((await (await call("/api/remote/me", next)).json()).device.scope, "full");
});

test("the fixture filters event topics and ends open event streams at sign-out", async (t) => {
  const { call, pair } = await nativeHost(t);
  const token = await pair();
  const writers = await call("/api/events?tab=phone&only=writers", token);
  const turns = await call("/api/events?tab=other&only=writers,turns", token);
  assert.equal((await call("/api/remote/sign-out", token, {})).status, 200);
  const filtered = await writers.text();
  assert.match(filtered, /"type":"hello"/);
  assert.doesNotMatch(filtered, /"type":"turns"/);
  assert.match(await turns.text(), /"type":"turns","title":"café"/);
});

test("the pinned run socket stops just one follow and closes at sign-out", { timeout: 8000 }, async (t) => {
  const { fixture, origin, fingerprint, call, pair } = await nativeHost(t);
  const token = await pair();
  const url = origin.replace("https:", "wss:") + "/api/runs/socket";
  const refused = await new Promise((resolve) => {
    const guest = dialSocket({ url, pin: fingerprint, onClose: resolve, onOpen: () => guest.close() });
    t.after(() => guest.close());
  });
  assert.equal(refused.status, 403);
  assert.equal(fixture.counts.upgrades, 0);
  const inbox = new EventEmitter();
  const frames = on(inbox, "frame", { signal: AbortSignal.timeout(5000) });
  const closed = once(inbox, "closed");
  const socket = dialSocket({
    url,
    pin: fingerprint,
    headers: { authorization: "Bearer " + token },
    onOpen: () => inbox.emit("open"),
    onMessage: (text) => inbox.emit("frame", text),
    onClose: () => inbox.emit("closed"),
  });
  t.after(() => socket.close());
  await once(inbox, "open", { signal: AbortSignal.timeout(5000) });
  assert.equal(fixture.counts.upgrades, 1);
  const next = async () => JSON.parse((await frames.next()).value[0]);
  const follow = { op: "follow", key: "first", run: "held", since: 6, words: true };
  socket.send(JSON.stringify({ ...follow, key: "invalid", run: "" }));
  socket.send(JSON.stringify(follow));
  const hello = await next();
  assert.equal(hello.key, "first");
  assert.equal(hello.data.type, "hello");
  assert.equal(hello.data.run.id, "held");
  const words = await next();
  assert.equal(words.data.type, "words");
  assert.deepEqual(words.data.blocks, [{ type: "text", text: "sample" }]);
  assert.equal((await next()).data.n, 7);
  socket.send(JSON.stringify({ ...follow, key: "second", words: false }));
  assert.equal((await next()).data.type, "hello");
  assert.deepEqual(await next(), { key: "second", data: { type: "round-start", n: 7, round: 1 } });
  socket.send(JSON.stringify({ op: "stop", key: "first" }));
  // The ordinary run ends immediately, after the host has processed the preceding stop.
  socket.send(JSON.stringify({ ...follow, key: "third", run: "sample", words: false }));
  assert.equal((await next()).data.type, "hello");
  assert.equal((await next()).data.n, 7);
  assert.equal((await next()).data.type, "ended");
  assert.deepEqual(await next(), { key: "third", end: true });
  fixture.finishRuns();
  assert.deepEqual(await next(), { key: "second", data: { type: "ended", status: "done" } });
  assert.deepEqual(await next(), { key: "second", end: true });
  assert.equal((await call("/api/remote/sign-out", token, {})).status, 200);
  await closed;
});
