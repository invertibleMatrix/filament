// @ts-check
// Two whole Filaments with no way to each other but a line (services/link): the laptop reaches home by it as it does by
// any other way, home the laptop back, a window's pages and artifacts are opened over it, and it lets nobody in who has
// no sign-in. The router is a stand-in: the real one was tried by hand (docs/architecture/services.md).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import net, { createServer } from "node:net";
import { join } from "node:path";
import tls from "node:tls";
import { startApp } from "./helpers/app.js";
import { dialPhone } from "./helpers/phone-line.js";
import { until } from "./helpers/wait.js";
import { createDoor } from "../src/services/link/door.js";
import { introduce } from "../src/services/group/introduce.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";

const OUTSIDE = "81.2.69.200";
/** @type {any} */
let home;
/** @type {any} */
let laptop;
/** The laptop's row of home. @type {any} */
let row;
/** @param {any} app */
const ask = (app) => async (/** @type {string} */ path, /** @type {any} */ o = {}) => {
  const r = await app.api(`/api${path}`, o);
  return { status: r.status, json: await r.json().catch(() => null) };
};

before(async () => {
  const free = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => free.once("listening", () => r(undefined)));
  const port = /** @type {any} */ (free.address()).port;
  await new Promise((r) => free.close(() => r(undefined)));
  const link = {
    door: (/** @type {any} */ o) => createDoor({ ...o, host: "127.0.0.1" }),
    openPort: () => {
      let open = false;
      return { state: () => ({ outside: open ? 28443 : 0, address: open ? OUTSIDE : "", open, behind: "", words: "" }), start: async () => void (open = true), stop: async () => void (open = false) };
    },
    dial: (/** @type {{ host: string }} */ at) => net.connect({ host: "127.0.0.1", port: at.host === OUTSIDE ? port : 9 }),
  };
  const up = (/** @type {string} */ name, /** @type {any} */ server = {}) =>
    startApp({
      configure: (/** @type {any} */ cfg, /** @type {any} */ ctx) => {
        Object.assign(cfg.server, server);
        writeFileSync(join(ctx.dataDir, "machine.json"), JSON.stringify({ version: 1, id: randomUUID(), name }));
      },
      overrides: { link, groupMs: 300 },
    });
  [home, laptop] = await Promise.all([up("Home", { link: { enabled: true, port } }), up("Laptop")]);
  const [a, b] = await Promise.all([ask(laptop)("/group"), ask(home)("/group")]);
  const got = await introduce({ here: ask(laptop), there: ask(home), as: "own", name: "Home", mark: b.json.mark, gone: a.json.gone });
  assert.deepEqual({ ...got, mark: "" }, { ok: true, mark: "" });
  await until(() => home.app.link.said().port, "home's port");
  laptop.app.group.hearLink(b.json.mark, home.app.link.said());
  row = await until(async () => (await ask(laptop)("/group")).json.machines.find((/** @type {any} */ x) => x.last?.answered && x.line && x.near), "home reached by a line", { timeoutMs: 15_000 });
});
after(() => Promise.all([home?.stop(), laptop?.stop()]));

describe("two whole Filaments, one away", () => {
  test("home reaches the laptop back, whose way the laptop's own Filament keeps last", async () => {
    await until(async () => (await ask(home)("/group")).json.machines.find((/** @type {any} */ x) => x.last?.answered), "the laptop answered home", { timeoutMs: 15_000 });
    assert.match(row.near.url, /^https:\/\/127\.0\.0\.1:\d+$/);
    const state = (await ask(home)("/group")).json.link;
    assert.deepEqual([state.on, state.open, state.words, state.address], [true, true, "", OUTSIDE]);
  });

  test("a phone reads where home is let in from anywhere, comes in there as soon as it is paired, and no more once it is not", async () => {
    const f = pinnedFetch(row.near.fingerprint);
    const code = (await ask(home)("/remote/pair", { method: "POST", body: { scope: "full" } })).json.code;
    const { token, device } = await (await f(`${row.near.url}/api/remote/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "iPhone" }) })).json();
    const headers = { authorization: `Bearer ${token}` };
    const { line, listening } = await (await f(`${row.near.url}/api/remote/link?firewall=0`, { headers })).json();
    assert.deepEqual(line, { address: OUTSIDE, name: "", port: 28443, print: row.near.fingerprint });
    const c = tls.connect({ socket: await dialPhone(listening, token), rejectUnauthorized: false });
    c.write(`GET /api/remote/me HTTP/1.1\r\nhost: 127.0.0.1\r\nconnection: close\r\nauthorization: Bearer ${token}\r\n\r\n`);
    let said = "";
    for await (const b of c) said += b;
    assert.match(said, /^HTTP\/1\.1 200 /);
    assert.equal((await ask(home)(`/remote/devices/${device.id}`, { method: "DELETE" })).status, 200);
    await assert.rejects(dialPhone(listening, token), /hung up/);
  });

  test("a window's page and its artifacts are opened over it, each at a port here, with a sign-in alone", async () => {
    const f = pinnedFetch(row.near.fingerprint);
    const state = (/** @type {Record<string, string>} */ headers = {}) => f(`${row.near.url}/api/state`, { headers });
    assert.equal((await state()).status, 403, "no sign-in");
    const code = (await ask(home)("/remote/pair", { method: "POST", body: { scope: "full" } })).json.code;
    const claimed = await (await f(`${row.near.url}/api/remote/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "a window" }) })).json();
    const headers = { authorization: `Bearer ${claimed.token}` };
    const said = await (await state(headers)).json();
    const art = `https://127.0.0.1:${Number(new URL(row.near.url).port) + 1}`;
    assert.equal(said.artifacts.page, `${art}/{name}/`, "with home's network off");
    assert.equal(said.viewer, "remote");
    // The artifacts' address gives each page's load a pass of its own, and knows none of that name; nothing of a page's
    // there reaches home itself.
    const led = await f(`${art}/none-abcd/`, { headers });
    assert.deepEqual([led.status, /^\/none-abcd\/~[^/]+\/$/.test(led.headers.get("location") || "")], [302, true]);
    const none = await f(art + led.headers.get("location"));
    assert.deepEqual([none.status, /artifact/.test(await none.text())], [404, true]);
    const page = await f(`${row.near.url}/api/state`, { headers: { ...headers, origin: art } });
    assert.equal(page.status, 403);
    // Its page may frame the artifacts there, and no other port of that machine's.
    const rule = (await f(`${row.near.url}/ui/pair.html`)).headers.get("content-security-policy") || "";
    assert.deepEqual(rule.match(/https:\/\/[^ ;]+/g), [art]);
  });
});
