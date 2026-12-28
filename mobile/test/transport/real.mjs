// A Filament of its own, on scratch data, for the phone's connection to pair with: what host.mjs plays, this is.
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scratch = mkdtempSync(join(tmpdir(), "filament-phone-"));
for (const name of ["FILAMENT_TEST_TMP", "TEMP", "TMP", "TMPDIR"]) process.env[name] = scratch;
const { startApp } = await import("../../../test/helpers/app.js");
// What it says of itself as it starts is no line of ours.
const say = console.log;
console.log = console.info = console.warn = () => {};

const app = await startApp({
  overrides: { lanHost: "127.0.0.1" },
  configure: (config) => {
    config.server.lan = { enabled: true, port: 0 };
  },
});
const { listening, fingerprint } = app.started.lan;
const ask = async (method, path, body) => (await fetch(app.url + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();

const TELL = {
  "/code": async () => (await ask("POST", "/api/remote/pair", { scope: "full" })).code,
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
    rmSync(scratch, { recursive: true, force: true });
    setTimeout(process.exit, 100, 0);
  })
  .resume();
