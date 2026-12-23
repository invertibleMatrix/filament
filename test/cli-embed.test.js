// @ts-check
// `filament embed` (src/cli/embed.js), and the lines docs/server.md gives to open the door a website's visitors come in
// by, run as they stand there against a Filament that runs.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createPrivateKey, createPublicKey } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { startApp } from "./helpers/app.js";
import { browser, website } from "./helpers/embed.js";
import { scratchDir } from "./helpers/scratch.js";

describe("filament embed", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let t;
  before(async () => void (t = await startApp({ memory: true, configure: (cfg) => void (cfg.server.embed.port = 0) })));
  after(() => t?.stop());
  /** @param {string[]} argv */
  const run = async (...argv) => {
    /** @type {string[]} */
    const said = [];
    const term = /** @type {any} */ ({ input: Readable.from([]), output: new PassThrough(), tty: false });
    const code = await runCli(argv, { dataDir: t.dataDir, term, out: (s) => said.push(s), err: (s) => said.push(s), write: (s) => said.push(s) });
    return { code, said: said.join("\n") };
  };

  test("keys: a pair whose public half is the private one's, printed and kept nowhere", async () => {
    const { code, said } = await run("embed", "keys", "--json");
    const pair = JSON.parse(said);
    assert.equal(code, EXIT.ok);
    assert.equal(createPublicKey(createPrivateKey(pair.private)).export({ format: "jwk" }).x, pair.public);
    assert.ok(!readdirSync(t.dataDir).some((f) => /\.(?:json|key)$/.test(f) && readFileSync(join(t.dataDir, f), "utf8").includes(pair.public)));
  });

  test("example: the website is written into a new folder, and never over what is there", async () => {
    const dir = join(scratchDir("filament-cli-embed-"), "site");
    assert.equal((await run("embed", "example", dir)).code, EXIT.ok);
    assert.deepEqual(readdirSync(dir).sort(), ["page.html", "website.mjs"]);
    const again = await run("embed", "example", dir);
    assert.deepEqual([again.code, /is not empty/.test(again.said)], [EXIT.failed, true]);
    assert.equal((await run("embed", "nonsense")).code, EXIT.usage);
  });

  test("the server page's lines open the door at once, and filament embed says how it stands before and after", async () => {
    assert.match((await run("embed")).said, /server\.embed is off/);
    const site = website({ name: "my-app", site: "https://app.example.com" });
    const doc = readFileSync(new URL("../docs/server.md", import.meta.url), "utf8");
    const lines = [...doc.matchAll(/^ *filament (settings set server\.embed\.\S+ .+)$/gm)].map((m) => m[1].replace("<public key>", site.key));
    assert.deepEqual(lines.map((l) => l.split(" ")[2]), ["server.embed.name", "server.embed.keys", "server.embed.sites", "server.embed.enabled"]);
    for (const line of lines) {
      const r = await run(...line.split(" ").map((w) => w.replace(/^'(.*)'$/, "$1")));
      assert.equal(r.code, EXIT.ok, r.said);
    }
    const { code, said } = await run("embed");
    const port = /127\.0\.0\.1:(\d+)/.exec(said)?.[1];
    assert.ok(code === EXIT.ok && port, said);
    assert.match(said, /Named +my-app[^]*Shown by +https:\/\/app\.example\.com/);
    assert.equal((await browser(`http://127.0.0.1:${port}`).enter(site.visit())).status, 200);
  });
});
