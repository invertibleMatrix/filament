// @ts-check
// `filament chats` (x81d): a chat stopped, archived and back, pinned and let go, and renamed from the command line, through
// the routes the sidebar and the Stop button write with; deleting one stays the harness's.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { startApp, fakeUpstream } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

describe("filament chats, against a running Filament", () => {
  /** @type {string} */
  let root;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-cli-chats-"));
    up = await fakeUpstream(() => undefined);
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-model", upstream: "m", upstreamModel: "brain-model", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(root);
  });

  /** A command as an agent runs it: no terminal. @param {string[]} argv */
  const run = async (argv) => {
    /** @type {{ out: string[], err: string[], written: string }} */
    const said = { out: [], err: [], written: "" };
    const term = /** @type {any} */ ({ input: Readable.from([]), output: new PassThrough(), tty: false });
    const code = await runCli(argv, { dataDir: shim.dataDir, term, out: (s) => said.out.push(s), err: (s) => said.err.push(s), write: (s) => (said.written += s) });
    return { code, ...said, text: [...said.out, ...said.err].join("\n") };
  };
  /** @param {string} path */
  const read = async (path) => /** @type {any} */ (await (await shim.api(`/api${path}`)).json());

  // (fails before: yes — no command stopped, archived, pinned or renamed a chat: an agent asked to tidy the list could not)
  test("a chat renamed, pinned and let go, archived and back, and its turn stopped where one runs", async () => {
    const said = await run(["chat", "--model", "brain-model", "--folder", root, "hello"]);
    assert.equal(said.code, EXIT.ok, said.text);
    const id = /** @type {string} */ (/\(chat (\S+) —/.exec(said.err.join("\n"))?.[1]);
    assert.ok(id, said.text);
    const renamed = await run(["chats", "rename", id, "Parser", "work"]);
    assert.equal(renamed.code, EXIT.ok, renamed.text);
    assert.deepEqual(renamed.out, [`Chat ${id} is named "Parser work".`]);
    assert.equal((await read(`/sessions/${encodeURIComponent(id)}/settings`)).flat["display.title"], "Parser work");
    assert.equal((await run(["chats", "rename", id])).code, EXIT.usage, "a rename says the name");
    assert.equal((await run(["chats", "pin", id])).code, EXIT.ok);
    assert.equal((await read(`/sessions/${encodeURIComponent(id)}/settings`)).flat["display.pinned"], true);
    const list = await run(["chats"]);
    assert.match(list.out.join("\n"), new RegExp(`\\n${id} +\\S.*\\(pinned\\) `));
    assert.equal(JSON.parse((await run(["chats", "--json"])).out.join("\n")).find((/** @type {any} */ c) => c.id === id)?.pinned, true);
    await run(["chats", "unpin", id]);
    assert.equal((await read(`/sessions/${encodeURIComponent(id)}/settings`)).flat["display.pinned"], false);
    const archived = await run(["chats", "archive", id]);
    assert.equal(archived.code, EXIT.ok, archived.text);
    assert.match(archived.out[0], /is archived: filament chats archived lists it/);
    assert.doesNotMatch((await run(["chats"])).out.join("\n"), new RegExp(id), "left out of the list");
    assert.match((await run(["chats", "archived"])).out.join("\n"), new RegExp(`\\n${id} `));
    await run(["chats", "unarchive", id]);
    assert.match((await run(["chats"])).out.join("\n"), new RegExp(`\\n${id} `));
    const stop = await run(["chats", "stop", id]);
    assert.equal(stop.code, EXIT.ok, stop.text);
    assert.deepEqual(stop.out, [`Chat ${id} has no turn running.`]);
    assert.equal((await run(["chats", "delete", id])).code, EXIT.usage, "deleting one stays the harness's");
  });
});
