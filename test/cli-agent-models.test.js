// @ts-check
// `filament agents models <id>`: which of its agent's models an account shows in the pickers, from the command line,
// against a running Filament whose accounts have listed theirs — read, shown, hidden, copied from another account —, and
// what the lists' routes say for it: each model in its agent's words, and every name the pickers leave out.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { FAKE_ACP_AGENT, startApp } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";

const LABELS = { opus: { label: "Opus 5.6", note: "For complex work and everyday tasks" }, fable: { label: "Fable 5.2" }, haiku: { label: "Haiku 5.5" }, "claude-opus-5": { label: "Opus 5" } };
const NAMES = Object.keys(LABELS);
/** What another account of it lists: a model with an id per level. */
const LEVELS = ["opus", "grok-4.7", "grok-4.7-high", "grok-4.7-low"];

describe("filament agents models", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  before(async () => {
    shim = await startApp({
      configure: (cfg, { dataDir }) => {
        // An added account is its agent's by the program it runs: Node, by the name of Claude Code's adapter.
        const exe = join(dataDir, process.platform === "win32" ? "claude-agent-acp.exe" : "claude-agent-acp");
        if (process.platform === "win32") copyFileSync(NODE, exe);
        else symlinkSync(NODE, exe);
        const claude = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ acp, /** @type {any} */ more) => ({ id, name, type: "acp", enabled: true, acp: { command: exe, args: [FAKE_ACP_AGENT], env: { FAKE_ACP_CLAUDE: "1" }, ...acp }, ...more });
        cfg.upstreams = [
          claude("claude-code", "Claude Code", {}, { hiddenModels: ["claude-opus-5"], knownModels: NAMES.filter((n) => n !== "haiku") }),
          claude("claude-code-work", "Claude Code · Work", { account: "Work" }, {}),
          claude("claude-code-lab", "Claude Code · My Lab", { account: "My Lab" }, {}),
          claude("claude-code-new", "Claude Code · New", { account: "New" }, {}),
        ];
        cfg.routes = cfg.upstreams.map((/** @type {any} */ u) => ({ match: `${u.id}/*`, upstream: u.id, upstreamModel: "{1}", enabled: true }));
        const kept = { at: Date.now(), names: NAMES, labels: LABELS };
        writeFileSync(join(dataDir, "models-cache.json"), JSON.stringify({ local: { "claude-code": kept, "claude-code-work": kept, "claude-code-lab": { ...kept, names: LEVELS } }, agentWindows: {} }));
      },
    });
  });
  after(async () => { await shim.stop(); });

  const run = async (/** @type {string[]} */ ...argv) => {
    /** @type {string[]} */
    const said = [];
    const term = /** @type {any} */ ({ input: Readable.from([]), output: new PassThrough(), tty: false });
    const code = await runCli(["agents", "models", ...argv], { dataDir: shim.dataDir, term, out: (s) => said.push(s), err: (s) => said.push(s) });
    return { code, text: said.join("\n") };
  };
  const stored = (/** @type {string} */ id) => /** @type {any} */ (shim.app).config.upstreams.find((/** @type {any} */ u) => u.id === id);
  const DEFAULT = ["claude-code", "--account", "claude-code"];

  // (fails before: yes — the caps route answered an agent's model by its id alone, and a list was changed from the
  // command line only as a line of names to hide)
  test("each model by its agent's words, whether the pickers show it, and the ones that came since", async () => {
    const two = await run("claude-code");
    assert.equal(two.code, EXIT.usage, "an agent of two accounts needs the one it is about");
    assert.match(two.text, /has 4 accounts: name one with --account/);
    const list = await run(...DEFAULT);
    assert.equal(list.code, EXIT.ok, list.text);
    assert.match(list.text, /yes +Opus 5\.6 +opus +For complex work and everyday tasks/);
    assert.match(list.text, /no, new +Haiku 5\.5 +haiku/);
    assert.match(list.text, /no +Opus 5 +claude-opus-5/);
    assert.match(list.text, /The pickers show 2 of 4 models of Claude Code\. New: it came since/);
    const json = JSON.parse((await run(...DEFAULT, "--json")).text);
    assert.deepEqual([json.shown, json.total, json.models[2]], [2, 4, { name: "Haiku 5.5", names: ["haiku"], ids: ["claude-code/haiku"], shown: false, new: true }]);
  });

  test("show and hide, by a model's name in any of its spellings; a name it does not list changes nothing", async () => {
    const shown = await run("claude-code", "show", "haiku 5.5", "--account", "claude-code");
    assert.equal(shown.code, EXIT.ok, shown.text);
    assert.equal(shown.text, "The pickers show 3 of 4 models of Claude Code: Opus 5.6, Fable 5.2, Haiku 5.5.");
    await run("claude-code", "hide", "opus,claude-code/fable", "--account", "claude-code");
    assert.deepEqual([...stored("claude-code").hiddenModels].sort(), ["claude-opus-5", "fable", "opus"]);
    const none = await run("claude-code", "hide", "gpt-6", "--account", "claude-code");
    assert.equal(none.code, EXIT.usage);
    assert.match(none.text, /lists no model "gpt-6": filament agents models claude-code --account Default lists them\. Nothing was changed/);
  });

  test("copy takes over what another account shows, once; show all follows the agent again", async () => {
    const copied = await run("claude-code", "copy", "claude-code", "--account", "work");
    assert.equal(copied.code, EXIT.ok, copied.text);
    assert.equal(copied.text, "The pickers show 1 of 4 models of Claude Code · Work: Haiku 5.5.");
    await run("claude-code", "show", "all", "--account", "claude-code");
    assert.deepEqual([stored("claude-code").hiddenModels, stored("claude-code-work").hiddenModels.length], [[], 3], "each keeps a list of its own");
    const itself = await run("claude-code", "copy", "work", "--account", "work");
    assert.equal(itself.code, EXIT.usage);
    const byId = await run("claude-code-work", "copy", "claude-code");
    assert.deepEqual([byId.code, byId.text], [EXIT.ok, "The pickers show 4 of 4 models of Claude Code · Work: Opus 5.6, Fable 5.2, Haiku 5.5, Opus 5. Its new ones show as they come."]);
  });

  // (fails before: yes — an id of a model with an id per level hid the model whole)
  test("one id of a model with an id per level goes alone, the name its line has takes the model whole", async () => {
    const LAB = ["claude-code", "--account", "my lab"];
    const one = await run(...LAB, "hide", "grok-4.7-low");
    assert.deepEqual([one.code, stored("claude-code-lab").hiddenModels], [EXIT.ok, ["grok-4.7-low"]]);
    assert.match(one.text, /show 2 of 2 models of .*: Opus 5\.6, grok-4\.7 \(in part\)/);
    assert.match((await run(...LAB)).text, /in part +grok-4\.7 +grok-4\.7/);
    await run(...LAB, "hide", "grok-4.7");
    assert.deepEqual([...stored("claude-code-lab").hiddenModels].sort(), LEVELS.slice(1).sort());
    await run(...LAB, "show", "claude-code-lab/grok-4.7-high");
    assert.deepEqual([...stored("claude-code-lab").hiddenModels].sort(), ["grok-4.7", "grok-4.7-low"]);
    assert.match((await run(...LAB, "hide", "gpt-6")).text, /agents models claude-code --account "My Lab" lists them/);
  });

  test("an account that listed no model yet: nothing to change is a failure, and the list says how it is asked", async () => {
    const list = await run("claude-code-new", "--json");
    assert.deepEqual([list.code, JSON.parse(list.text)], [EXIT.ok, { upstream: "claude-code-new", shown: 0, total: 0, models: [] }]);
    const no = await run("claude-code-new", "hide", "opus");
    assert.equal(no.code, EXIT.failed);
    assert.match(no.text, /has listed no model yet: filament agents check claude-code-new asks it\. Nothing was changed/);
  });
});
