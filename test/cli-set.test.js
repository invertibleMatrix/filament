// @ts-check
// `filament set` and `filament settings show` (x81a): one chat's settings, a project's or your defaults, as a chat's /set
// and /settings say them, through the routes Settings' pages write with; and the model new chats start on, kept for the
// data folder (`ui.newChatModel`), which `filament chat` starts on too.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { fallbackOrder } from "../src/cli/fallback.js";
import { parseArgs, runCli } from "../src/cli/main.js";
import { cliWords, settingOf } from "../src/cli/set.js";
import { startApp, fakeUpstream } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

describe("filament set and settings show, against a running Filament", () => {
  /** @type {string} */
  let root;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-cli-set-"));
    up = await fakeUpstream(() => undefined);
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [
          { match: "brain-model", upstream: "m", upstreamModel: "brain-model", enabled: true },
          { match: "abs*", upstream: "m", upstreamModel: "{model}", enabled: true },
        ];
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

  // (fails before: yes — the command line set none of a chat's settings: an agent asked "high effort by default" had no way)
  test("your defaults: a setting by its name or its ending, unset again; a value it does not take says the command line's words", async () => {
    const set = await run(["set", "model.effort", "high", "--defaults"]);
    assert.equal(set.code, EXIT.ok, set.text);
    assert.deepEqual(set.out, ["model.effort is high for your defaults (it was not set).\nEvery chat that has not chosen its own takes it from its next request."]);
    let d = await read("/defaults/settings");
    assert.equal(d.flat["model.effort"], "high");
    assert.equal(d.sources["model.effort"], "yours");
    assert.equal(settingOf("effort"), "model.effort", "an ending names it, as /set reads it");
    assert.match((await run(["set", "effort", "medium", "--defaults"])).out.join("\n"), /^model\.effort is medium for your defaults \(it was high\)\./);
    const same = await run(["set", "effort", "medium", "--defaults"]);
    assert.equal(same.code, EXIT.ok);
    assert.match(same.out.join("\n"), /already medium for your defaults; nothing was written/);
    const shown = await run(["settings", "show", "--defaults"]);
    assert.equal(shown.code, EXIT.ok, shown.text);
    assert.match(shown.out.join("\n"), /\n {2}model\.effort = medium · your defaults\n/);
    const bad = await run(["set", "model.effort", "ultra", "--defaults"]);
    assert.equal(bad.code, EXIT.usage);
    assert.match(bad.text, /filament set model\.effort /, "the command line's words, not a chat's");
    assert.doesNotMatch(bad.text, /\/set /);
    const gone = await run(["set", "model.effort", "--unset", "--defaults"]);
    assert.equal(gone.code, EXIT.ok, gone.text);
    assert.match(gone.out[0], /^model\.effort is no longer set for your defaults \(it was medium\)/);
    d = await read("/defaults/settings");
    assert.equal(d.sources["model.effort"], "default");
    const j = JSON.parse((await run(["set", "model.fast", "on", "--defaults", "--json"])).out.join("\n"));
    assert.deepEqual(j, { place: "defaults", setting: "model.fast", changed: true, from: null, to: true });
    await run(["set", "model.fast", "--unset", "--defaults"]);
  });

  test("where is said once: none, two, a setting no one knows, and one chat's own setting off a chat are usage errors", async () => {
    for (const argv of [["set", "model.effort", "high"], ["set", "model.effort", "high", "--defaults", "--chat", "x"], ["set", "model.effort"], ["set", "model.effort", "high", "--unset", "--defaults"], ["settings", "show"]]) {
      const r = await run(argv);
      assert.equal(r.code, EXIT.usage, `${argv.join(" ")}: ${r.text}`);
    }
    const none = await run(["set", "model.efort", "high", "--defaults"]);
    assert.equal(none.code, EXIT.usage);
    assert.match(none.text, /no setting "model\.efort"\. Did you mean model\.effort\?/);
    const own = await run(["set", "display.title", "x", "--defaults"]);
    assert.equal(own.code, EXIT.usage);
    assert.match(own.text, /display\.title belongs to one chat: set it with --chat <id>/);
    // (fails before: yes — `model` was the compaction's model; the second read of x81a)
    const model = await run(["set", "model", "brain-model", "--defaults"]);
    assert.equal(model.code, EXIT.usage, model.text);
    assert.match(model.text, /"model" names more than one setting: [^\n]*context\.compaction\.model[^\n]*model\.name/);
    assert.equal(parseArgs(["set", "a", "--defaults", "b"], new Set(["defaults"])).words.join(" "), "set a b", "--defaults takes no value");
    assert.equal(cliWords("/settings all lists every setting"), "filament settings show --defaults --all lists every setting");
  });

  test("one chat and its project: the chat's own layer, shown with where it comes from; a project takes its repository's settings alone", async () => {
    /** @type {any} */
    const made = await (await shim.api("/api/sessions", { method: "POST", body: JSON.stringify({ cwd: root, model: "brain-model" }), headers: { "content-type": "application/json" } })).json();
    const id = String(made.id);
    const set = await run(["set", "model.effort", "low", "--chat", id]);
    assert.equal(set.code, EXIT.ok, set.text);
    assert.deepEqual(set.out, [`model.effort is low for chat ${id} (it was not set).\nIts next turn uses it.`]);
    const s = await read(`/sessions/${encodeURIComponent(id)}/settings`);
    assert.equal(s.flat["model.effort"], "low");
    assert.equal(s.sources["model.effort"], "session");
    const shown = await run(["settings", "show", "effort", "--chat", id]);
    assert.equal(shown.code, EXIT.ok, shown.text);
    assert.match(shown.out.join("\n"), new RegExp(`^Chat ${id} \\(effort\\):\\n {2}model\\.effort = low · this chat\\n`));
    // (fails before: yes — a chat's "global" was "your defaults" whether your defaults or the settings' own rules held
    // it, and a name that ends two settings found neither; the second read of x81a)
    const rules = await run(["settings", "show", "loop.permissions", "--chat", id]);
    assert.match(rules.out.join("\n"), /\n {2}loop\.permissions = edit · Settings › All settings\n/, "the config's own agentLoop.permissions");
    await run(["set", "context.view.stubChars", "200", "--defaults"]);
    const yours = await run(["settings", "show", "context.view.stubChars", "--chat", id]);
    assert.match(yours.out.join("\n"), /\n {2}context\.view\.stubChars = 200 · your defaults\n/);
    assert.equal(JSON.parse((await run(["settings", "show", "context.view.stubChars", "--chat", id, "--json"])).out.join("\n")).settings[0].from, "yours");
    await run(["set", "context.view.stubChars", "--unset", "--defaults"]);
    const both = await run(["settings", "show", "learn", "--chat", id]);
    assert.equal(both.code, EXIT.ok, both.text);
    assert.match(both.out.join("\n"), /\n {2}memory\.learn = [^\n]*\n {2}privacy\.learn = /, "each setting the name ends");
    const learn = await run(["set", "privacy.learn", "off", "--project", root]);
    assert.equal(learn.code, EXIT.ok, learn.text);
    assert.match(learn.out[0], /^privacy\.learn is off for the project /);
    const p = await read(`/projects/${encodeURIComponent(String(made.projectId))}/settings`);
    assert.equal(p.layer?.privacy?.learn, false);
    const mode = await run(["set", "model.effort", "high", "--project", root]);
    assert.equal(mode.code, EXIT.failed, "the project's layer refuses it, in its own words");
    assert.match(mode.text, /mode setting: the project layer holds repo facts only/);
    const nowhere = await run(["set", "privacy.learn", "off", "--project", join(root, "no-such-folder")]);
    assert.equal(nowhere.code, EXIT.usage);
    assert.match(nowhere.text, /no project at /);
  });

  test("filament fallback chats counts the chats that run on one connection alone, and moves them only with --yes", async () => {
    const sessions = /** @type {any} */ (shim.app).sessions;
    const { id } = sessions.create({ cwd: root, model: "brain-model", title: "alone", settings: { model: { fallbackOrder: false } } });
    const archive = /** @type {any} */ (shim.app.memory.archive);
    const { turnId } = archive.beginTurn(id, { requestId: "req-alone", model: "brain-model", upstream: "m", client: "harness", window: "harness", userMessage: { role: "user", content: "hi" } });
    archive.finishTurn(turnId, { finalMessage: { role: "assistant", content: "Hello." } });
    const said = await run(["fallback", "chats"]);
    assert.equal(said.code, EXIT.needsPerson);
    assert.match(said.text, /^1 chat runs on one connection alone and won’t fall back\. Repeat with --yes to use the order in it\./);
    assert.deepEqual(JSON.parse((await run(["fallback", "chats", "--json"])).text), { alone: 1, applied: false, needsPerson: true, review: "Repeat with --yes to use the order in it." });
    assert.match((await run(["fallback", "chats", "--yes"])).text, /^1 chat now uses the order\./);
    const none = await run(["fallback", "chats"]);
    assert.deepEqual([none.code, none.text.trim()], [EXIT.ok, "Every chat uses the order."]);
    assert.equal((await run(["fallback", "chats", "more"])).code, EXIT.usage);
    /** @type {string[]} */
    const lines = [];
    const code = await fallbackOrder(/** @type {any} */ ({ flags: { yes: true }, out: (/** @type {string} */ s) => lines.push(s),
      client: { get: async () => ({ alone: 2 }), post: async () => { throw Object.assign(new Error("Approve it in the app"), { status: 403, body: { press: true } }); } } }), ["chats"]);
    assert.deepEqual([code, lines], [EXIT.needsPerson, ["2 chats run on one connection alone and won’t fall back. This change needs your approval in the desktop app."]]);
  });

  test("filament fallback keeps presets by name, changes one with --preset, and puts a chat on it", async () => {
    const orders = async () => (await shim.api("/api/fallback-order")).json();
    const { id } = /** @type {any} */ (shim.app).sessions.create({ cwd: root, model: "brain-model", title: "late" });
    const preset = async () => (await (await shim.api(`/api/sessions/${id}/settings`)).json()).layers.session.model?.fallbackPreset ?? null;
    assert.match((await run(["fallback", "presets"])).text, /^No presets\./);
    const proposed = await run(["fallback", "presets", "new", "Late", "night"]);
    assert.equal(proposed.code, EXIT.needsPerson);
    assert.match(proposed.text, /^Proposed preset Late night · next/);
    assert.deepEqual((await orders()).presets, []);
    assert.match((await run(["fallback", "presets", "new", "Late", "night", "--yes"])).text, /^Saved preset Late night/);
    const was = (await orders()).order;
    assert.match((await run(["fallback", "add", "m", "brain-model", "high", "--preset", "late night", "--yes"])).text, /^Saved preset Late night[\s\S]*1\. m · brain-model · high/);
    const now = await orders();
    const late = now.presets[0].id;
    assert.match(late, /^late-night-[a-z0-9]+$/, "an id none had: a chat may still name one deleted");
    assert.deepEqual([now.order, now.presets[0].rows], [was, [{ upstream: "m", model: "brain-model", effort: "high" }]]);
    assert.match((await run(["fallback", "show"])).text, /Presets · Late night/);
    assert.match((await run(["fallback", "use", late, id])).text, /uses Late night\./);
    assert.equal(await preset(), late);
    await run(["fallback", "presets", "rename", late, "Night", "--yes"]);
    assert.match((await run(["fallback", "presets"])).text, new RegExp(`^Night · ${late} · brain-model`));
    await run(["fallback", "use", "default", id]);
    assert.equal(await preset(), null);
    assert.equal((await run(["fallback", "show", "--preset", "none"])).code, EXIT.failed);
    assert.match((await run(["fallback", "presets", "delete", "Night", "--yes"])).text, /^Deleted preset Night/);
    assert.deepEqual((await orders()).presets, []);
  });

  test("filament fallback proposes before saving, checks the row and rejects a stale order", async () => {
    const path = "/api/fallback-order";
    const prev = await shim.api(path);
    assert.equal(prev.status, 200);
    const { order: was } = await prev.json();
    const propose = await run(["fallback", "add", "m", "brain-model", "high", "--json"]);
    assert.equal(propose.code, EXIT.needsPerson, propose.text);
    const { order } = JSON.parse(propose.text);
    assert.deepEqual(order.rows, [{ upstream: "m", model: "brain-model", effort: "high" }]);
    assert.deepEqual((await (await shim.api(path)).json()).order, was);
    const put = (prior, next) => shim.api(path, { method: "PUT", body: { was: prior, order: next } });
    assert.equal((await put(was, { ...order, rows: [{ upstream: "m", model: "missing" }] })).status, 400);
    const ok = await put(was, order);
    assert.equal(ok.status, 200, await ok.clone().text());
    try {
      const shown = await run(["fallback", "show", "--json"]);
      assert.equal(shown.code, EXIT.ok, shown.text);
      assert.deepEqual(JSON.parse(shown.text).order, order);
      assert.equal((await put(was, was)).status, 409);
      const proposed = async (...args) => JSON.parse((await run(["fallback", ...args, "--json"])).text).order;
      assert.deepEqual((await proposed("remove", "1")).rows, []);
      assert.equal((await proposed("then", "ask")).then, "ask");
      assert.equal((await proposed("paid", "m", "skip")).paid.m, "skip");
      assert.equal((await run(["fallback", "move", "2", "1"])).code, EXIT.usage);
      assert.equal((await run(["fallback", "set", "oops"])).code, EXIT.usage);
      // One whose provider was turned off since still moves with the others; as a new row it is refused.
      const on = (/** @type {boolean} */ yes) => (shim.app.config.upstreams.find((/** @type {any} */ u) => u.id === "m").enabled = yes);
      on(false);
      try {
        assert.equal((await put(order, { ...order, then: "ask" })).status, 200);
        assert.equal((await put({ ...order, then: "ask" }, { ...order, rows: [...order.rows, { upstream: "m", model: "another" }] })).status, 400);
        assert.equal((await put({ ...order, then: "ask" }, order)).status, 200);
      } finally {
        on(true);
      }
    } finally {
      assert.equal((await put(order, was)).status, 200);
    }
  });

  // (fails before: yes — resetting the name cleared the archive's model too, so the next send had none)
  test("resetting a chat's model takes the new-chat choice once, else keeps that chat's last model", async () => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model" } });
    assert.equal(r.status, 200);
    const { id } = await r.json();
    const url = `/sessions/${id}`;
    const reset = () => run(["set", "model.name", "--unset", "--chat", id]);
    /** @param {string} name */
    const check = async (name) => {
      assert.equal((await read(url + "/settings")).flat["model.name"], name);
      assert.equal(shim.app.memory.archive?.getChain(id).model, name);
    };
    try {
      assert.equal((await reset()).code, EXIT.ok);
      await check("agent/brain-model");
      await run(["set", "model.name", "absent", "--defaults"]);
      const held = await reset();
      await check("agent/brain-model");
      assert.match(held.text, /agent\/brain-model/);
      await run(["set", "model.name", "brain-model", "--defaults"]);
      const urlSettings = "/api" + url + "/settings";
      const invalid = await shim.api(urlSettings, { method: "PATCH", body: { unset: ["model.name", "bad.knob"] } });
      assert.equal(invalid.status, 400);
      await check("agent/brain-model");
      const changed = await reset();
      await check("brain-model");
      assert.match(changed.text, /brain-model/);
      assert.doesNotMatch(changed.text, /follows the layers below/);
      await run(["set", "model.name", "agent/brain-model", "--defaults"]);
      const cleared = await shim.api(urlSettings, { method: "PATCH", body: { patch: { model: { name: null } } } });
      assert.equal(cleared.status, 200);
      await check("agent/brain-model");
      await run(["set", "model.name", "brain-model", "--defaults"]);
      const unset = await shim.api("/api" + url + "/turns", { method: "POST", body: { content: "/unset model.name", stream: false } });
      assert.equal(unset.status, 200, await unset.text());
      await check("brain-model");
      await run(["set", "model.name", "--unset", "--defaults"]);
      await check("brain-model");
      const next = await shim.api("/api" + url + "/turns", { method: "POST", body: { content: "go on", stream: false } });
      assert.equal(next.status, 200, await next.text());
      assert.equal(up.received.at(-1)?.body.model, "brain-model");
    } finally {
      await run(["set", "model.name", "--unset", "--defaults"]);
    }
  });

  // (fails before: yes — New chats start on was one browser's: no agent, no other device and no command line could set it)
  test("the model new chats start on is the data folder's: set with --defaults, said where it is not offered, and filament chat starts on it", async () => {
    const set = await run(["set", "model.name", "brain-model", "--defaults"]);
    assert.equal(set.code, EXIT.ok, set.text);
    assert.match(set.out.join("\n"), /^New chats start on brain-model, on every device and from filament chat/);
    assert.equal((await read("/state")).config?.ui?.newChatModel, "brain-model");
    assert.match((await run(["settings", "show", "--defaults"])).out.join("\n"), /New chats start on brain-model \(ui\.newChatModel;/);
    const chat = await run(["chat", "--folder", root, "say", "hello"]);
    assert.equal(chat.code, EXIT.ok, chat.text);
    assert.equal(chat.written, "MODEL ANSWER\n", "a chat with no --model starts on it");
    // (fails before: yes — settings show model.name --defaults said no such setting; the second read of x81a)
    const byName = await run(["settings", "show", "model.name", "--defaults"]);
    assert.equal(byName.code, EXIT.ok, byName.text);
    assert.deepEqual(byName.out, ["New chats start on brain-model (ui.newChatModel; filament set model.name <model> --defaults changes it)."]);
    assert.equal(JSON.parse((await run(["settings", "show", "model.name", "--defaults", "--json"])).out.join("\n")).newChatModel, "brain-model");
    const again = JSON.parse((await run(["set", "model.name", "brain-model", "--defaults", "--json"])).out.join("\n"));
    assert.deepEqual(again, { place: "defaults", setting: "ui.newChatModel", changed: false, from: "brain-model", to: "brain-model", offered: true });
    const gone = await run(["set", "model.name", "no-such-model", "--defaults"]);
    assert.equal(gone.code, EXIT.ok, gone.text);
    assert.match(gone.out.join("\n"), /no-such-model is not offered now \(filament models lists what is\)/);
    // (fails before: yes — filament chat started on a model the picker no longer offered; the second read of x81a)
    const off = await run(["chat", "--folder", root, "say", "hello"]);
    assert.match(off.err.join("\n"), /new chats start on no-such-model, which is not offered now/);
    const made = /** @type {any[]} */ ((await read("/sessions")).sessions || (await read("/sessions")));
    assert.ok(!JSON.stringify(made).includes("no-such-model"), "no chat was made on it");
    const back = JSON.parse((await run(["set", "model.name", "--unset", "--defaults", "--json"])).out.join("\n"));
    assert.deepEqual(back, { place: "defaults", setting: "ui.newChatModel", changed: true, from: "no-such-model", to: "", offered: true }, "a set's shape, and an unset's alike");
    assert.equal((await read("/state")).config?.ui?.newChatModel, "");
  });
});
