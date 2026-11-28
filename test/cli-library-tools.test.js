// @ts-check
// `filament library connectors`, `library skills`, `library plugins` and `library flows` (x81c): the connectors (MCP
// servers), skills and plugins of every chat or one chat, and the saved flows, from the command line, through the
// routes their pages write with; a connector's env only on stdin; a saved flow put into a chat as a draft.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { startApp, fakeUpstream } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

const MCP_FIXTURE = fileURLToPath(new URL("./fixtures/mcp-server.mjs", import.meta.url));

describe("filament library connectors, skills, plugins and flows, against a running Filament", () => {
  /** @type {string} */
  let root;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** A chat of the project's. */
  let chat = "";
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-cli-tools-"));
    up = await fakeUpstream(() => undefined);
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-model", upstream: "m", upstreamModel: "brain-model", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
    /** @type {any} */
    const made = await (await shim.api("/api/sessions", { method: "POST", body: JSON.stringify({ cwd: root, model: "brain-model" }), headers: { "content-type": "application/json" } })).json();
    chat = String(made.id);
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(root);
  });

  /** A command as an agent runs it: no terminal, stdin `input`. @param {string[]} argv @param {string} [input] */
  const run = async (argv, input = "") => {
    /** @type {{ out: string[], err: string[] }} */
    const said = { out: [], err: [] };
    const term = /** @type {any} */ ({ input: Readable.from(input ? [input] : []), output: new PassThrough(), tty: false });
    const code = await runCli(argv, { dataDir: shim.dataDir, term, out: (s) => said.out.push(s), err: (s) => said.err.push(s) });
    return { code, ...said, text: [...said.out, ...said.err].join("\n") };
  };
  /** @param {string} path */
  const read = async (path) => /** @type {any} */ (await (await shim.api(`/api${path}`)).json());

  // (fails before: yes — no command added, changed or switched a connector: an agent asked for one could only say the steps)
  test("connectors: added for every chat, its env on stdin alone and never shown, tested, switched off for one chat, and removed", async () => {
    assert.match((await run(["library", "connectors"])).out.join("\n"), /^No connector reaches every chat\./);
    const flagged = await run(["library", "connectors", "add", "demo", "--command", process.execPath, "--args", MCP_FIXTURE, "--env", "TOKEN=s3cret"]);
    assert.equal(flagged.code, EXIT.usage);
    assert.match(flagged.text, /env may hold keys, which a command line shows to every program here: hand them in on stdin with --json-stdin/);
    const bare = await run(["library", "connectors", "add", "demo", "--command", process.execPath, "--args", "--stdio"]);
    assert.equal(bare.code, EXIT.usage, "a flag left with no value is refused, never dropped unsaid");
    assert.match(bare.text, /--args takes a value: one that starts with -- goes as --args=--stdio/);
    const add = await run(["library", "connectors", "add", "demo", "--command", process.execPath, "--args", MCP_FIXTURE, "--note", "for the tests", "--json-stdin"], JSON.stringify({ env: { TOKEN: "s3cret", DATABASE_URL: "postgres://u:hunter2@db/app" } }));
    assert.equal(add.code, EXIT.ok, add.text);
    assert.match(add.out[0], /^Added demo for every chat, on: its chats get its tools from their next turn\./);
    const again = await run(["library", "connectors", "add", "demo", "--url", "https://example.invalid/mcp"]);
    assert.equal(again.code, EXIT.usage, "one of that name is changed with edit");
    const list = await run(["library", "connectors"]);
    assert.match(list.out.join("\n"), /\ndemo +stdio +on +all chats/);
    const show = await run(["library", "connectors", "show", "demo"]);
    assert.match(show.out.join("\n"), /^demo \(stdio, on, from all chats\)\n {2}program: [^\n]*mcp-server\.mjs\n {2}env: TOKEN, DATABASE_URL \(values kept, not shown\)\n {2}note: for the tests\n/);
    assert.doesNotMatch(show.text + JSON.stringify(await read("/mcp-servers?scope=all")), /s3cret/, "the key is never said back");
    const json = [(await run(["library", "connectors", "show", "demo", "--json"])).text, (await run(["library", "connectors", "--json"])).text].join("\n");
    assert.match(json, /"DATABASE_URL": "\(kept\)"/);
    assert.doesNotMatch(json, /s3cret|hunter2/, "--json says no env value, whatever its name");
    const edit = await run(["library", "connectors", "edit", "demo", "--note", "echoes for the tests"]);
    assert.equal(edit.code, EXIT.ok, edit.text);
    assert.match((await run(["library", "connectors", "show", "demo"])).out.join("\n"), /note: echoes for the tests/);
    const args = await run(["library", "connectors", "edit", "demo", "--args", `["${MCP_FIXTURE.replace(/\\/g, "\\\\")}", "--stderr"]`]);
    assert.equal(args.code, EXIT.ok, args.text);
    /** @type {any} */
    const kept = (await read("/mcp-servers?scope=all")).servers.find((/** @type {any} */ s) => s.name === "demo");
    assert.deepEqual([kept.spec.args.at(-1), Object.keys(kept.spec.env)], ["--stderr", ["TOKEN", "DATABASE_URL"]], "an edit keeps what it does not name, its env too");
    // Env merges by name (null takes one out), and a new program alone keeps its arguments. Each write past the first
    // puts TOKEN's hidden value back from what is stored, which the route refuses when none stands behind it.
    const env = await run(["library", "connectors", "edit", "demo", "--json-stdin"], JSON.stringify({ env: { EXTRA: "1", DATABASE_URL: null } }));
    assert.equal(env.code, EXIT.ok, env.text);
    const program = await run(["library", "connectors", "edit", "demo", "--command", process.execPath]);
    assert.equal(program.code, EXIT.ok, program.text);
    /** @type {any} */
    const merged = (await read("/mcp-servers?scope=all")).servers.find((/** @type {any} */ s) => s.name === "demo");
    assert.deepEqual([merged.spec.args.at(-1), Object.keys(merged.spec.env).sort()], ["--stderr", ["EXTRA", "TOKEN"]]);
    assert.equal((await run(["library", "connectors", "edit", "demo", "--note", ""])).code, EXIT.ok);
    assert.doesNotMatch((await run(["library", "connectors", "show", "demo"])).out.join("\n"), /note:/, '--note "" takes the note away');
    // (fails before: yes — s6 g-client: a server had no time limits of its own to set)
    assert.equal((await run(["library", "connectors", "edit", "demo", "--startup-timeout", "45", "--tool-timeout", "600"])).code, EXIT.ok);
    assert.match((await run(["library", "connectors", "show", "demo"])).out.join("\n"), /\n {2}time limits: 45 s to start, 600 s a call\n/);
    const bad = await run(["library", "connectors", "edit", "demo", "--tool-timeout", "soon"]);
    assert.equal(bad.code, EXIT.usage);
    assert.match(bad.text, /--tool-timeout takes a number of seconds above 0, or "" for Filament's own/);
    assert.equal((await run(["library", "connectors", "edit", "demo", "--tool-timeout", ""])).code, EXIT.ok);
    assert.match((await run(["library", "connectors", "show", "demo"])).out.join("\n"), /\n {2}time limits: 45 s to start\n/, '--tool-timeout "" takes that one away');
    const tested = await run(["library", "connectors", "test", "demo"]);
    assert.equal(tested.code, EXIT.ok, tested.text);
    assert.match(tested.out[0], /^demo answered: \d+ tools?/);
    assert.match(tested.out.join("\n"), /echo \(reads\)/);
    const off = await run(["library", "connectors", "off", "demo", "--chat", chat]);
    assert.equal(off.code, EXIT.ok, off.text);
    assert.match(off.out[0], new RegExp(`^demo is off for chat ${chat}`));
    assert.match((await run(["library", "connectors", "--chat", chat])).out.join("\n"), /\ndemo +stdio +off +all chats/);
    assert.match((await run(["library", "connectors"])).out.join("\n"), /\ndemo +stdio +on +all chats/, "every other chat keeps it on");
    // Remove at the chat takes out the chat's own switch (the page's Clear): it follows every chat's again.
    const here = await run(["library", "connectors", "remove", "demo", "--chat", chat, "--yes"]);
    assert.equal(here.code, EXIT.ok, here.text);
    assert.equal(here.out[0], `Chat ${chat} has no word of its own on demo now: it follows all chats again.`);
    assert.match((await run(["library", "connectors", "--chat", chat])).out.join("\n"), /\ndemo +stdio +on +all chats/);
    const none = await run(["library", "connectors", "remove", "demo", "--chat", chat, "--yes"]);
    assert.equal(none.code, EXIT.usage);
    assert.match(none.text, /comes from all chats: remove it there, or switch it off here/);
    assert.equal((await run(["library", "connectors", "remove", "demo"])).code, EXIT.needsPerson, "a removal asks first");
    const gone = await run(["library", "connectors", "remove", "demo", "--yes"]);
    assert.equal(gone.code, EXIT.ok, gone.text);
    assert.equal((await read("/mcp-servers?scope=all")).servers.length, 0);
    assert.equal((await run(["library", "connectors", "show", "nothing"])).code, EXIT.usage);
  });

  // (fails before: yes — the skill tool only read skills: none was made, turned on or off, or removed on the person's word)
  test("skills: added off as the page adds one, or on with --on; written from stdin, off for one chat and back to what it inherits, and removed", async () => {
    const quiet = await run(["library", "skills", "add", "--make", "draft-notes"]);
    assert.equal(quiet.code, EXIT.ok, quiet.text);
    assert.match(quiet.out[0], /^Added draft-notes, off: filament library skills on <name> turns one on\.\n/);
    assert.match((await run(["library", "skills"])).out.join("\n"), /\ndraft-notes +off /);
    const add = await run(["library", "skills", "add", "--make", "release-notes", "--description", "Writes the release notes", "--on"]);
    assert.equal(add.code, EXIT.ok, add.text);
    assert.match(add.out.join("\n"), /^Added release-notes; on for every chat: release-notes\.\nWrite its SKILL\.md: filament library skills write release-notes < SKILL\.md$/);
    const words = "---\nname: release-notes\ndescription: Writes the release notes from the commits since the last tag\n---\n\n# Release notes\n\n1. Read git log.\n";
    const wrote = await run(["library", "skills", "write", "release-notes"], words);
    assert.equal(wrote.code, EXIT.ok, wrote.text);
    const show = await run(["library", "skills", "show", "release-notes"]);
    assert.match(show.out.join("\n"), /^release-notes \([^)]*\)\n {2}for: Writes the release notes from the commits since the last tag\n/);
    assert.match((await run(["library", "skills"])).out.join("\n"), /\nrelease-notes +on here /);
    const off = await run(["library", "skills", "off", "release-notes", "--chat", chat]);
    assert.equal(off.code, EXIT.ok, off.text);
    assert.match(off.out[0], /^release-notes is off for /);
    assert.match((await run(["library", "skills", "--chat", chat])).out.join("\n"), /\nrelease-notes +off /);
    const back = await run(["library", "skills", "inherit", "release-notes", "--chat", chat]);
    assert.match(back.out[0], /^release-notes is on \(all chats\) for /);
    assert.equal((await run(["library", "skills", "add"])).code, EXIT.usage, "say what to add");
    for (const n of ["release-notes", "draft-notes"]) {
      const gone = await run(["library", "skills", "remove", n, "--yes"]);
      assert.equal(gone.code, EXIT.ok, gone.text);
    }
    assert.ok(!(await read("/skills")).skills.some((/** @type {any} */ s) => s.name === "release-notes" || s.name === "draft-notes"));
  });

  test("plugins: none installed is said", async () => {
    const list = await run(["library", "plugins"]);
    assert.equal(list.code, EXIT.ok, list.text);
    assert.match(list.out.join("\n"), /^No plugin is installed: Settings › Plugins installs them\.$/);
  });

  // (fails before: yes — the saved flows were the Agents tab's alone)
  test("flows: the saved ones listed and shown, one put into a chat as a draft for the person's Start; the one that ships stays", async () => {
    /** @type {any} */
    const saved = await read("/flows/saved");
    const first = saved.flows[0];
    const list = await run(["library", "flows"]);
    assert.equal(list.code, EXIT.ok, list.text);
    assert.match(list.out.join("\n"), new RegExp(`\\n${first.key} +${first.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} +\\d+ +\\d+ +Filament\\n`));
    const show = await run(["library", "flows", "show", first.key]);
    assert.match(show.out.join("\n"), new RegExp(`^${first.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(\`${first.key}\`, ships with Filament\\)\\n {2}1\\. `));
    assert.equal((await run(["library", "flows", "draft", first.key, "a login page"])).code, EXIT.usage, "a draft goes into a chat");
    const draft = await run(["library", "flows", "draft", first.key, "--chat", chat, "build", "a", "login", "page"]);
    assert.equal(draft.code, EXIT.ok, draft.text);
    assert.match(draft.out[0], new RegExp(`waits in chat ${chat} as a draft[^:]*: it starts on the person's Start, on its card there\\.$`));
    /** @type {any} */
    const flows = await read(`/sessions/${encodeURIComponent(chat)}/flows`);
    assert.equal(flows.flows.length, 1);
    assert.notEqual(flows.flows[0].state, "running", "nothing started");
    const shipped = await run(["library", "flows", "remove", first.key, "--yes"]);
    assert.equal(shipped.code, EXIT.usage);
    assert.match(shipped.text, /ships with Filament and stays/);
  });
});
