// @ts-check
// `filament desk` (the owner's of 12-02: other machines' chats in this computer's left bar, on by default, a switch per
// machine, reached from the CLI too): the machines this computer's desktop app drives (its machines file, read alone),
// each listed or left out as the data folder's `ui.desk.hidden` says; `desk hide|show <machine>` moves one, named by its
// name or its id, against the setting as it stands; a machine left out that the app drives no more is said and can be
// listed again by its id. An agent's shell lists them unasked (read-only-commands.test.js).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { startApp } from "./helpers/app.js";

const MAC = { id: "M-Mac", name: "Mac mini", routes: [], partition: "persist:machine-m-mac" };
const BOX = { id: "m-box", name: "Build box", routes: [], partition: "persist:machine-m-box", off: true };

describe("filament desk, against a running Filament", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  before(async () => {
    shim = await startApp({});
  });
  after(async () => {
    await shim.stop();
  });

  /** A command as an agent runs it: no terminal. @param {string[]} argv */
  const run = async (argv) => {
    /** @type {{ out: string[], err: string[] }} */
    const said = { out: [], err: [] };
    const term = /** @type {any} */ ({ input: Readable.from([]), output: new PassThrough(), tty: false });
    const code = await runCli(argv, { dataDir: shim.dataDir, term, out: (s) => said.out.push(s), err: (s) => said.err.push(s), write: () => {} });
    return { code, ...said, text: [...said.out, ...said.err].join("\n") };
  };
  /** The desktop app's machines file, as it writes it; none where `machines` is null. @param {any[] | null} machines */
  const appKeeps = (machines) => {
    const dir = join(shim.dataDir, "desktop");
    if (machines === null) return rmSync(join(dir, "machines.json"), { force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "machines.json"), JSON.stringify({ machines, here: { color: "blue" } }));
  };
  /** The machines left out, as the data folder keeps them. @returns {Promise<any>} */
  const hidden = async () => (await (await shim.api("/api/state")).json()).config?.ui?.desk?.hidden;

  test("desk map separates saved routes from live access and withholds private connection details", async () => {
    appKeeps([{ ...MAC, routes: [{ url: "https://private.invalid", fingerprint: "private" }] }, BOX]);
    const mapped = await run(["desk", "map", "--json"]);
    assert.equal(mapped.code, 0, mapped.text);
    const map = JSON.parse(mapped.text);
    assert.equal(map.incomingKnown, true);
    assert.equal(map.nodes[0].outgoing.state, "unknown");
    assert.equal(map.nodes[0].outgoing.grants, null);
    assert.equal(map.nodes[1].outgoing.state, "disconnected");
    assert.doesNotMatch(mapped.text, /private|partition|fingerprint|https:/);
    assert.match((await run(["desk", "map"])).text, /Mac mini[\s\S]*access not checked[\s\S]*Build box[\s\S]*disconnected/);
    assert.equal((await run(["desk", "map", "extra"])).code, EXIT.usage);
    assert.equal((await run(["desk", "map", "--machine", "far"])).code, EXIT.usage);
  });

  // (fails before: yes — no command read or moved which machines' chats the left bar lists)
  test("lists the app's machines, every one listed by default; hide and show move one by its name or its id, said and kept", async () => {
    appKeeps([MAC, BOX, { id: "local", name: "This computer" }, { id: "not an id!", name: "Bad" }]);
    const first = await run(["desk"]);
    assert.equal(first.code, 0, first.text);
    assert.equal(first.text, "Other machines this computer's desktop app drives, and whether their chats are in its left bar:\n- Mac mini  m-mac  listed\n- Build box  m-box  listed · disconnected");

    const hid = await run(["desk", "hide", "mac MINI"]);
    assert.equal(hid.code, 0, hid.text);
    assert.equal(hid.text, "Mac mini's chats are now left out of this computer's left bar: the machines menu at the top of the desktop app opens Mac mini, whose chip still counts what needs you there.");
    assert.deepEqual(await hidden(), ["m-mac"]);
    assert.equal((await run(["desk", "hide", "m-mac"])).text, "Mac mini's chats were already left out of this computer's left bar: the machines menu at the top of the desktop app opens Mac mini, whose chip still counts what needs you there.");
    const box = JSON.parse((await run(["desk", "hide", "m-box", "--json"])).out.join("\n"));
    assert.deepEqual(box, { id: "m-box", name: "Build box", listed: false, changed: true, hidden: ["m-mac", "m-box"] });
    assert.deepEqual(JSON.parse((await run(["desk", "list", "--json"])).out.join("\n")), {
      machines: [{ id: "m-mac", name: "Mac mini", off: false, listed: false }, { id: "m-box", name: "Build box", off: true, listed: false }],
      hidden: ["m-mac", "m-box"],
    });

    const shown = await run(["desk", "show", "Mac mini"]);
    assert.equal(shown.text, "Mac mini's chats are now listed in this computer's left bar.");
    assert.deepEqual(await hidden(), ["m-box"]);
    assert.equal((await run(["desk", "show", "Mac mini"])).text, "Mac mini's chats were already listed in this computer's left bar.");
  });

  // (fails before: yes — as above)
  test("one removed from the app while left out is said and listed again by its id; a name two machines share, one the app does not drive, a word missing, another machine's Filament: refused", async () => {
    appKeeps([MAC, BOX]);
    assert.equal((await run(["desk", "hide", "m-box"])).code, 0);
    appKeeps([MAC, { ...BOX, id: "m-box2", name: "Mac mini" }]);
    const gone = await run(["desk"]);
    assert.match(gone.text, /\nLeft out, and no longer among the app's machines: m-box \(filament desk show <id> lists one again\)\.$/);
    assert.equal((await run(["desk", "show", "m-box"])).text, "m-box's chats are now listed in this computer's left bar.");
    assert.deepEqual(await hidden(), []);

    const two = await run(["desk", "hide", "Mac mini"]);
    assert.equal(two.code, EXIT.usage);
    assert.equal(two.text, `filament desk: 2 machines are named "Mac mini": name one by its id (m-mac, m-box2)`);
    const none = await run(["desk", "hide", "Laptop"]);
    assert.equal(none.code, EXIT.usage);
    assert.equal(none.text, `filament desk: This computer's desktop app drives no machine "Laptop": filament desk lists those it drives`);
    assert.equal((await run(["desk", "hide"])).code, EXIT.usage);
    assert.equal((await run(["desk", "pin", "m-mac"])).code, EXIT.usage);
    const far = await run(["desk", "--machine", "Workstation"]);
    assert.equal(far.code, EXIT.usage);
    assert.match(far.text, /^filament desk: it lists and moves this computer's own left bar: run it on the computer whose desktop app it is/);
    assert.deepEqual(await hidden(), [], "nothing moved");
  });

  test("an app that drives no other machine says so; a machines file that does not read is said, never taken for none", async () => {
    appKeeps(null);
    assert.equal((await run(["desk"])).text, "This computer's desktop app drives no other machine: its machines menu's Add a machine adds one.");
    mkdirSync(join(shim.dataDir, "desktop"), { recursive: true });
    writeFileSync(join(shim.dataDir, "desktop", "machines.json"), "private-route-here");
    const map = await run(["desk", "map", "--json"]);
    assert.equal(map.code, EXIT.failed);
    assert.doesNotMatch(map.text, /private-route/);
    const bad = await run(["desk"]);
    assert.equal(bad.code, EXIT.failed);
    assert.match(bad.text, /^filament desk: This computer's desktop app keeps its machines in .+machines\.json, which does not read: /);
    appKeeps(null);
  });
});
