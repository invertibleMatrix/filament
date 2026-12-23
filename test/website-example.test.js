// @ts-check
// The example website Filament ships (starters/website): started as its own words say, with a Filament started by the
// line it prints, its visitor chats, its feed hears of it, and one visitor's chats are never another's.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { NODE } from "./helpers/runtime.js";
import { browser, hosted } from "./helpers/embed.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

/** @returns {Promise<number>} */
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer().on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (s.address());
      s.close(() => resolve(port));
    });
  });

describe("the example website", () => {
  /** @type {import("node:child_process").ChildProcess} */
  let web;
  /** @type {Awaited<ReturnType<typeof hosted>>} */
  let h;
  let site = "", said = "";
  before(async () => {
    const [port, door] = [await freePort(), await freePort()];
    const dir = scratchDir("filament-website-");
    cpSync(new URL("../starters/website", import.meta.url), dir, { recursive: true });
    site = `http://localhost:${port}`;
    web = spawn(NODE, [join(dir, "website.mjs")], { cwd: scratchDir("filament-elsewhere-"), env: { ...process.env, PORT: String(port), DOOR: `http://127.0.0.1:${door}` }, stdio: ["ignore", "pipe", "inherit"] });
    web.stdout?.setEncoding("utf8").on("data", (t) => (said += t));
    await until(() => said.includes("PowerShell:"), "the website says how to start");
    const line = /FILAMENT_EMBED='(\{.*?\})' filament start/.exec(said);
    assert.ok(line, said);
    h = await hosted({ configure: (cfg) => void (cfg.server.embed = { ...JSON.parse(line[1]), enabled: true, host: "127.0.0.1", port: door }) });
  });
  after(async () => {
    web?.kill();
    await h?.stop();
  });

  /** A person's browser at the website. @param {string} person */
  const at = (person) => async (/** @type {string} */ method, /** @type {string} */ path, /** @type {Record<string, string>} */ headers = {}) => {
    const r = await fetch(site + path, { method, headers: { cookie: `person=${person}`, origin: site, ...headers } });
    return { status: r.status, body: await r.json() };
  };

  test("its page frames the door, and holds no key", async () => {
    const page = await (await fetch(site)).text();
    assert.ok(page.includes(h.door) && !page.includes("{{"));
    assert.ok(!page.includes("PRIVATE KEY"));
  });

  test("a visitor chats by its ticket, the feed tells the website, and only that visitor sees or deletes it", async () => {
    const ada = at("ada"), ben = at("ben");
    const b = browser(h.door);
    assert.equal((await b.enter((await ada("POST", "/ticket")).body.ticket)).status, 200);
    const chat = await h.chat(b);
    const sent = await b.json(`/api/sessions/${chat}/turns`, { method: "POST", body: { content: "Hello there", stream: false, sendId: "s1" } });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    const mine = async () => (await ada("GET", "/chats")).body.chats;
    await until(async () => (await mine())[0]?.state === "done", "the feed tells of the finished turn");
    assert.deepEqual((await mine()).map((/** @type {any} */ c) => [c.id, c.visitor]), [[chat, "ada"]]);
    assert.deepEqual((await ben("GET", "/chats")).body.chats, []);
    assert.equal((await ben("DELETE", `/chats/${chat}`)).status, 404);
    assert.equal((await ada("DELETE", `/chats/${chat}`, { origin: "https://elsewhere.example" })).status, 403);
    assert.equal((await ada("DELETE", `/chats/${chat}`)).status, 200);
    await until(async () => !(await mine()).length, "the feed tells of the deleted chat");
    assert.equal(h.archive.chainHead(chat), null);
  });

  test("a ticket is made for its own page alone, and the feed is taken from its own Filament alone", async () => {
    assert.equal((await at("ada")("POST", "/ticket", { origin: "https://elsewhere.example" })).status, 403);
    const r = await fetch(`${site}/filament`, { method: "POST", headers: { authorization: "Bearer guess" }, body: JSON.stringify({ feed: "f", items: [] }) });
    assert.equal(r.status, 401);
  });
});
