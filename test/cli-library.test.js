// @ts-check
// `filament library agents` and `filament library teams` (x81b): Library › Agents and teams from the command line —
// list, show, add, edit, remove, and whether your agent may use one by itself — through the routes the Library's pages
// write with.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { listOf } from "../src/cli/library.js";
import { startApp, fakeUpstream } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

describe("filament library, against a running Filament", () => {
  /** @type {string} */
  let root;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-cli-library-"));
    up = await fakeUpstream(() => undefined);
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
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

  // (fails before: yes — no command made or changed a saved agent: an agent asked to make one could only say the steps)
  test("agents: listed with whose each is, one made with its models and what it sees, shown, changed, used by your agent, and removed", async () => {
    const list = await run(["library", "agents"]);
    assert.equal(list.code, EXIT.ok, list.text);
    assert.match(list.out.join("\n"), /^TAG +NAME +MAY +MODELS +WHOSE +YOUR AGENT\n/);
    assert.match(list.out.join("\n"), /\n@builder +Builder +edit +the chat's own +Filament +always\n/);
    const add = await run(["library", "agents", "add", "@qa", "--name", "QA", "--good-for", "checks a change against its tests", "--thinks", "You check.", "--may", "read", "--models", "brain-a,brain-b", "--sees", "folded"]);
    assert.equal(add.code, EXIT.ok, add.text);
    assert.match(add.out.join("\n"), /^Saved @qa — QA\.\nYour agent uses it only once you say so: filament library agents use qa on\.$/);
    let card = (await read("/agents")).saved.find((/** @type {any} */ c) => c.tag === "qa");
    assert.deepEqual([card.name, card.may, card.models, card.sees.view, card.thinks], ["QA", "read", ["brain-a", "brain-b"], "folded", "You check."]);
    const show = await run(["library", "agents", "show", "qa"]);
    assert.match(show.out.join("\n"), /^@qa — QA \(yours\)\n {2}good for: checks a change against its tests\n {2}may: read\n {2}models: brain-a, brain-b\n {2}sees: folded\n/);
    const edit = await run(["library", "agents", "edit", "qa", "--models", "brain-c", "--tools-off", "browser,web", "--json"]);
    assert.equal(edit.code, EXIT.ok, edit.text);
    assert.deepEqual(JSON.parse(edit.out.join("\n")).models, ["brain-c"]);
    card = (await read("/agents")).saved.find((/** @type {any} */ c) => c.tag === "qa");
    assert.deepEqual([card.models, card.toolsOff, card.sees.view], [["brain-c"], ["browser", "web"], "folded"], "what it sees kept");
    const piped = await run(["library", "agents", "edit", "qa", "--json-stdin"], JSON.stringify({ sees: { view: "none", running: true } }));
    assert.equal(piped.code, EXIT.ok, piped.text);
    assert.deepEqual((await read("/agents")).saved.find((/** @type {any} */ c) => c.tag === "qa").sees, { view: "none", running: true, changes: null });
    assert.equal((await run(["library", "agents", "edit", "qa"])).code, EXIT.usage, "an edit names what changes");
    const on = await run(["library", "agents", "use", "qa", "on"]);
    assert.equal(on.code, EXIT.ok, on.text);
    assert.ok((await read("/agents")).ask.includes("qa"));
    assert.match((await run(["library", "agents"])).out.join("\n"), /\n@qa +QA +read +brain-c +yours +may use/);
    await run(["library", "agents", "use", "qa", "off"]);
    assert.ok(!(await read("/agents")).ask.includes("qa"));
    assert.match((await run(["library", "agents", "use", "builder", "on"])).out.join("\n"), /can always use @builder/);
    const asks = await run(["library", "agents", "remove", "qa"]);
    assert.equal(asks.code, EXIT.needsPerson, "a removal asks first");
    assert.match(asks.text, /add --yes/);
    const shipped = await run(["library", "agents", "remove", "reviewer", "--yes"]);
    assert.equal(shipped.code, EXIT.usage);
    assert.match(shipped.text, /ships with Filament and stays/);
    const gone = await run(["library", "agents", "remove", "qa", "--yes"]);
    assert.equal(gone.code, EXIT.ok, gone.text);
    assert.ok(!(await read("/agents")).saved.some((/** @type {any} */ c) => c.tag === "qa"));
    assert.equal((await run(["library", "agents", "show", "nobody"])).code, EXIT.usage);
    assert.equal((await run(["library", "nothing"])).code, EXIT.usage);
  });

  test("teams: listed, one made with its lead and workers, changed, started by your agent, and removed", async () => {
    await run(["library", "agents", "add", "night", "--name", "Night lead", "--good-for", "leads at night"]);
    const list = await run(["library", "teams"]);
    assert.equal(list.code, EXIT.ok, list.text);
    assert.match(list.out.join("\n"), /\nbuilders +Builders +@buildlead +@scout, @builder, @tester, @reviewer +no +Filament/);
    const add = await run(["library", "teams", "add", "Night", "crew", "--lead", "night", "--members", "builder,reviewer", "--models", "brain-a"]);
    assert.equal(add.code, EXIT.ok, add.text);
    assert.match(add.out[0], /^Saved the team Night crew \(`night-crew`\)\./);
    let team = (await read("/teams")).saved.find((/** @type {any} */ t) => t.key === "night-crew");
    assert.deepEqual([team.lead.tag, team.members.map((/** @type {any} */ m) => m.tag), team.models], ["night", ["builder", "reviewer"], ["brain-a"]]);
    const edit = await run(["library", "teams", "edit", "night-crew", "--read-only", "on", "--lead-models", "brain-b"]);
    assert.equal(edit.code, EXIT.ok, edit.text);
    team = (await read("/teams")).saved.find((/** @type {any} */ t) => t.key === "night-crew");
    assert.deepEqual([team.readOnly, team.leadModels], [true, ["brain-b"]]);
    assert.match((await run(["library", "teams", "show", "Night crew"])).out.join("\n"), /^Night crew \(`night-crew`, yours\)[\s\S]*\n {2}read-only: yes\n/);
    const use = await run(["library", "teams", "use", "night-crew", "on"]);
    assert.equal(use.code, EXIT.ok, use.text);
    assert.ok((await read("/teams")).agentTeams.includes("night-crew"));
    await run(["library", "teams", "use", "night-crew", "off"]);
    assert.ok(!(await read("/teams")).agentTeams.includes("night-crew"));
    const gone = await run(["library", "teams", "remove", "night-crew", "--yes"]);
    assert.equal(gone.code, EXIT.ok, gone.text);
    assert.ok(!(await read("/teams")).saved.some((/** @type {any} */ t) => t.key === "night-crew"));
    assert.equal((await run(["library", "teams", "remove", "builders", "--yes"])).code, EXIT.usage, "a shipped team stays");
  });

  test("a list is typed as names with commas or as JSON", () => {
    assert.deepEqual(listOf("a, b,,c"), ["a", "b", "c"]);
    assert.deepEqual(listOf('["npm test", "npm run lint"]'), ["npm test", "npm run lint"]);
    assert.throws(() => listOf("[1, 2]"), /a list is strings/);
  });
});
