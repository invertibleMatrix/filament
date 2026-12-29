// A Filament of its own, on scratch data, for the phone's connection to pair with: what host.mjs plays, this is.
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scratch = mkdtempSync(join(tmpdir(), "filament-phone-"));
for (const name of ["FILAMENT_TEST_TMP", "TEMP", "TMP", "TMPDIR"]) process.env[name] = scratch;
const { anthropicReply, fakeUpstream, startApp } = await import("../../../test/helpers/app.js");
// What it says of itself as it starts is no line of ours.
const say = console.log;
console.log = console.info = console.warn = () => {};

// Its model says one thing, once told to where the message asks it to wait.
let answer = null;
const model = await fakeUpstream(async (call) => {
  if (call.kind !== "anthropic") return undefined;
  if (JSON.stringify(call.body?.messages?.at(-1) ?? "").includes("wait")) await new Promise((done) => (answer = done));
  return anthropicReply("Here it is.", { model: "m-1" });
});
const app = await startApp({
  memory: true,
  overrides: { lanHost: "127.0.0.1" },
  configure: (config) => {
    config.server.lan = { enabled: true, port: 0 };
    config.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: model.url, apiKey: "s", enabled: true }];
    config.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
  },
});
const { listening, fingerprint } = app.started.lan;
const ask = async (method, path, body) => (await fetch(app.url + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();

const TELL = {
  "/code": async () => (await ask("POST", "/api/remote/pair", { scope: "full" })).code,
  "/code-view": async () => (await ask("POST", "/api/remote/pair", { scope: "view" })).code,
  "/links": async () => (await ask("POST", "/api/remote/pair", { scope: "full" })).links,
  "/chat": async () => (await ask("POST", "/api/sessions", { cwd: scratch, model: "m-1" })).id,
  "/waits": async () => !!answer,
  "/answer": async () => answer(),
  "/devices": async () => (await ask("GET", "/api/remote/devices")).devices.filter((d) => d.revokedAt == null).map((d) => d.name),
  "/revoke": async () => {
    for (const { id } of (await ask("GET", "/api/remote/devices")).devices) await ask("DELETE", "/api/remote/devices/" + id);
  },
};
const told = http.createServer(async (req, res) => res.end(JSON.stringify((await TELL[req.url]()) ?? null)));
told.listen(0, "127.0.0.1");
await once(told, "listening");
say(JSON.stringify({ origin: `https://127.0.0.1:${listening.port}`, print: fingerprint, told: `http://127.0.0.1:${told.address().port}` }));
process.stdin
  .on("close", async () => {
    await app.stop();
    await model.close();
    rmSync(scratch, { recursive: true, force: true });
    setTimeout(process.exit, 100, 0);
  })
  .resume();
