// @ts-check
// The front door (HarnessV3-Launch L2). LD-D1: one rule for whether a model can answer, read by Get started, Home's
// hero and `--open`; LD-D2: Get started's facts come from the server.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { upstreamCanAnswer, memoryTarget, modelsThatAnswer, startFacts } from "../src/app/readiness.js";
import { learningNotice } from "../src/ui/harness/lib/memory-learning.js";
import { setLearningModel } from "../src/cli/memory.js";
import { buildFamilies } from "../src/core/model-families.js";
import { startApp, fakeUpstream, FIXTURES } from "./helpers/app.js";
import { loadConfig } from "../src/config.js";
import { until } from "./helpers/wait.js";
import { fakeH, textOf } from "./helpers/fake-dom.js";
import { defaultButton, emptyList } from "../src/ui/harness/composer/model.js";
import { NODE } from "./helpers/runtime.js";
import { placeOfOld } from "../src/ui/harness/lib/router.js";
import { takeJump } from "../src/ui/harness/settings/search.js";

describe("a model can answer (LD-D1)", () => {
  // (fails before: yes — there was no rule: Home said "Ready" with nothing behind it, and `--open` opened the console always)
  test("an upstream can answer when it is enabled and holds what its type needs", () => {
    const http = { id: "z", type: "openai-compatible", baseUrl: "https://api.z.ai/api/coding/paas/v4" };
    assert.equal(upstreamCanAnswer({ ...http, apiKey: "k" }), true, "a key");
    assert.equal(upstreamCanAnswer(http), false, "no key");
    assert.equal(upstreamCanAnswer({ ...http, apiKey: "k", enabled: false }), false, "switched off");
    assert.equal(upstreamCanAnswer({ id: "o", type: "openai-compatible", baseUrl: "http://localhost:11434/v1" }), true, "a local server the catalogue marks keyless");
    assert.equal(upstreamCanAnswer({ id: "cc", type: "acp", acp: { command: "claude" } }), true, "a coding agent brings its own login");
    assert.equal(upstreamCanAnswer({ id: "cs", type: "cursor-sdk" }), false, "the Cursor SDK needs its key");
    assert.equal(upstreamCanAnswer({ id: "cs", type: "cursor-sdk", apiKey: "k" }), true);
    assert.equal(upstreamCanAnswer({ id: "q", type: "qoder" }), false, "Qoder before its login");
    assert.equal(upstreamCanAnswer({ id: "q", type: "qoder", qoder: { accessToken: "t", userId: "u" } }), true, "Qoder's login");
    assert.equal(upstreamCanAnswer({ id: "q", type: "qoder", apiKey: "pt-x" }), true, "or a personal token");
    assert.equal(upstreamCanAnswer(null), false);
  });

  test("the models that answer: a model on an upstream that can, never its twins or a model not for chat", () => {
    const cfg = {
      upstreams: [
        { id: "z", type: "openai-compatible", baseUrl: "https://example.test/v1", apiKey: "k" },
        { id: "bare", type: "anthropic", baseUrl: "https://api.anthropic.com" },
        { id: "cc", type: "acp", acp: { command: "claude" } },
      ],
      routes: [],
    };
    const models = [
      { id: "z/glm", upstream: "z", upstreamModel: "glm", source: "discovered" },
      { id: "z/glm-high", upstream: "z", upstreamModel: "glm", source: "effort-variant" },
      { id: "z/text-embedding-3", upstream: "z", upstreamModel: "text-embedding-3", source: "discovered" },
      { id: "bare/claude", upstream: "bare", upstreamModel: "claude", source: "discovered" },
      { id: "claude-code/sonnet", upstream: "cc", upstreamModel: "sonnet", source: "discovered" },
    ];
    assert.deepEqual(modelsThatAnswer(cfg, models).map((m) => m.id), ["z/glm", "claude-code/sonnet"]);
  });

  // (fails before: yes, for the families — they left out every row of an upstream named agent-loop, the upstream the
  // loop's own names once carried)
  test("an upstream of yours may carry the loop's record name: its models answer, and are the families'", () => {
    // Upstream ids are yours to choose: one may carry the name the loop's own records give their upstream.
    const keyed = (/** @type {string} */ id) => ({ id, type: "openai-compatible", baseUrl: "https://example.test/v1", apiKey: "k" });
    const cfg = { upstreams: [keyed("agent-loop")], routes: [] };
    const models = [{ id: "agent-loop/glm", upstream: "agent-loop", upstreamModel: "glm", source: "discovered" }];
    assert.deepEqual(modelsThatAnswer(cfg, models).map((m) => m.id), ["agent-loop/glm"], "the upstream itself answers");
    assert.deepEqual(buildFamilies(cfg, models).flatMap((f) => f.members.map((/** @type {any} */ m) => m.id)), ["agent-loop/glm"]);
  });

  test("Memory distinguishes local and hosted models, temporary sessions and coding agent backups", () => {
    const upstreams = [
      { id: "local", type: "openai-compatible", baseUrl: "http://localhost:11434/v1" },
      { id: "provider", type: "anthropic", apiKey: "test" },
      { id: "missing", type: "anthropic" },
      { id: "agent", type: "acp", acp: { command: "test" } },
      { id: "old", type: "cursor-sdk" },
    ];
    const cfg = {
      upstreams, rules: { resilience: { failover: true } },
      routes: [...upstreams.map(({ id }) => ({ match: id, upstream: id })),
        { match: "mixed", upstream: "provider", fallbacks: [{ upstream: "agent" }] },
        { match: "backup", upstream: "missing", fallbacks: [{ upstream: "agent" }] }],
    };
    const target = (/** @type {string} */ name, rawMessages = true) => memoryTarget({ cfg }, name, { agent: { rawMessages } });
    assert.equal(target("local").kind, "local-provider");
    assert.equal(target("provider").kind, "provider");
    assert.ok(target("missing").problem);
    assert.ok(target("removed").problem);
    assert.ok(target("old").problem);
    assert.ok(target("agent", false).problem);
    assert.equal(target("agent").problem, null);
    assert.equal(target("backup").kind, "agent");
    assert.deepEqual(target("mixed").agents, ["agent"]);
    assert.deepEqual(target("mixed").destinations, ["provider", "agent"]);
    cfg.rules.resilience.failover = false;
    assert.deepEqual(target("mixed").agents, []);
  });

  test("Memory reviews local and hosted destinations with the same name in the app and CLI", async (t) => {
    const shim = await startApp({
      configure(cfg) {
        cfg.upstreams = [
          { id: "local", name: "Compatible", type: "openai-compatible", baseUrl: "http://localhost:11434/v1", enabled: true },
          { id: "hosted", name: "Compatible", type: "openai-compatible", baseUrl: "https://hosted.invalid/v1", apiKey: "test", enabled: true },
        ];
        cfg.routes = [{ match: "example", upstream: "local", upstreamModel: "{model}", enabled: true, fallbacks: [{ upstream: "hosted" }] }];
        cfg.rules.resilience.failover = true;
      },
    });
    t.after(() => shim.stop());
    const get = async (/** @type {string} */ path) => (await shim.api("/api" + path)).json();
    const { target } = await get("/memory/models?preview=example");
    assert.deepEqual(target.upstreams, ["local", "hosted"]);
    assert.deepEqual(target.destinations, ["Compatible (local)", "Compatible (hosted)"]);
    assert.match(learningNotice(target), /Compatible \(hosted\).*charges may apply/);
    /** @type {string[]} */
    const out = [];
    const cli = /** @type {any} */ ({ client: { get, post: () => assert.fail("unapproved save") }, term: { tty: false }, flags: {}, out: (/** @type {string} */ s) => out.push(s) });
    assert.equal(await setLearningModel(cli, "example"), null);
    assert.match(out.join(" "), /Compatible \(hosted\).*--yes/);
    const save = (/** @type {any} */ reviewed) => shim.api("/api/memory/models", { method: "POST", body: { summarizer: "example", reviewed } });
    assert.equal((await save(undefined)).status, 409);
    assert.equal((await save({ ...target, destinations: ["Compatible"] })).status, 409);
    assert.equal((await save(target)).status, 200);
  });

  for (const mode of ["native", "auto", "never"]) test("Memory checks a backup when the primary is disabled — " + mode, async (t) => {
    const shim = await startApp({
      configure(cfg) {
        cfg.upstreams = [
          { id: "first", type: "anthropic", baseUrl: "https://first.invalid", enabled: false },
          { id: "second", type: mode === "native" ? "anthropic" : "openai-compatible", baseUrl: "https://second.invalid", apiKey: "test", enabled: true,
            rules: { translate: { mode: "never" } } },
        ];
        cfg.routes = [{ match: "example", upstream: "first", upstreamModel: "{model}", enabled: true, fallbacks: [{ upstream: "second" }],
          ...(mode === "auto" ? { rules: { translate: { mode } } } : {}) }];
        cfg.rules.resilience.failover = true;
      },
    });
    t.after(() => shim.stop());
    const { target } = await (await shim.api("/api/memory/models?preview=example")).json();
    assert.deepEqual(target.upstreams, ["second"]);
    const save = await shim.api("/api/memory/models", { method: "POST", body: { summarizer: "example", reviewed: target } });
    if (mode === "never") {
      assert.equal(save.status, 400);
      assert.match(target.problem, /translate/);
      assert.equal((await save.json()).error, target.problem);
    } else {
      assert.equal(target.problem, null);
      assert.equal(save.status, 200, await save.text());
    }
  });

  test("Memory refuses an embedding route in the CLI preview and on save", async (t) => {
    const shim = await startApp({
      configure(cfg) {
        cfg.upstreams = [{ id: "api", type: "openai-compatible", baseUrl: "https://api.invalid/v1", apiKey: "test", enabled: true }];
        cfg.routes = [{ match: "alias", upstream: "api", upstreamModel: "text-embedding-3", enabled: true }];
      },
    });
    t.after(() => shim.stop());
    const { target } = await (await shim.api("/api/memory/models?preview=alias")).json();
    assert.match(target.problem, /chat model/);
    const save = await shim.api("/api/memory/models", { method: "POST", body: { summarizer: "alias", reviewed: target } });
    assert.equal(save.status, 400);
    assert.match((await save.json()).error, /chat model/);
  });

  test("the Memory list and preview include an eligible backup when the first provider has no key", async (t) => {
    const shim = await startApp({
      configure(cfg) {
        cfg.upstreams = [
          { id: "first", name: "First", type: "anthropic", baseUrl: "https://first.invalid", enabled: true },
          { id: "second", name: "Second", type: "anthropic", baseUrl: "https://second.invalid", apiKey: "test", enabled: true },
        ];
        cfg.routes = [{ match: "example", upstream: "first", upstreamModel: "{model}", enabled: true, fallbacks: [{ upstream: "second" }] }];
        cfg.rules.resilience.failover = true;
      },
    });
    t.after(() => shim.stop());
    const read = async (/** @type {string} */ path) => (await shim.api("/api/" + path)).json();
    const { target } = await read("memory/models?preview=example");
    assert.deepEqual(target.destinations, ["First", "Second"]);
    assert.equal(target.problem, null);
    const { models } = await read("models?all=1");
    assert.equal(models.find((/** @type {any} */ m) => m.id === "example")?.answers, false);
    const choices = await read("models?all=1&memory=1");
    assert.deepEqual(choices.models.find((/** @type {any} */ m) => m.id === "example")?.memory, target);
    const save = await shim.api("/api/memory/models", { method: "POST", body: { summarizer: "example", reviewed: target } });
    assert.equal(save.status, 200, await save.text());
  });

  test("setup and the catalogue follow Codex sign-in without losing its listed models", async (t) => {
    const shim = await startApp({
      configure(cfg, { dataDir }) {
        cfg.upstreams = [{
          id: "cx", name: "Codex", type: "codex", enabled: true,
          acp: {
            command: NODE, args: [join(FIXTURES, "fake-codex-app-server.mjs")], cwdDefault: dataDir,
            env: { CODEX_HOME: dataDir, FAKE_CODEX_SIGNED_OUT: "home" },
          },
        }];
        cfg.routes = [{ match: "cx/*", upstream: "cx", upstreamModel: "{1}", enabled: true }];
      },
    });
    t.after(() => shim.stop());
    const read = async (/** @type {string} */ path) => (await shim.api("/api/" + path)).json();
    const auth = async (/** @type {string} */ action, body = {}) => {
      const res = await shim.api("/api/agent-accounts/cx/" + action, { method: "POST", body });
      assert.equal(res.status, 200);
      return res.json();
    };
    const checkAvailability = async (/** @type {boolean} */ signedIn) => {
      const { models, families } = await read("models?all=1");
      const { connected } = await read("start");
      assert.ok(models.some((/** @type {any} */ m) => m.upstream === "cx"), "Codex listed models");
      assert.ok(families.length > 0 && families.length < models.length, "effort options share a model row");
      assert.equal(connected.ok, signedIn);
      assert.equal(connected.models, signedIn ? families.length : 0);
      assert.equal(!!connected.example, signedIn);
      assert.equal(models.some((/** @type {any} */ m) => m.answers), signedIn);
    };
    assert.equal((await auth("check")).agent.account.signedOut, true);
    // Codex is asked for its list as Filament starts, and answers in its own time.
    await until(async () => (await read("models?all=1")).models.some((/** @type {any} */ m) => m.upstream === "cx"), "Codex's first list");
    await checkAvailability(false);
    await auth("sign-in", { way: "chatgpt-code" });
    await until(async () => (await read("agent-accounts")).agents[0]?.lastSignIn?.outcome === "signed-in", "test account signed in");
    await checkAvailability(true);
    const name = "cx/gpt-6-astra";
    const options = await read("models?all=1&memory=1");
    const choice = options.models.find((/** @type {any} */ m) => m.id === name);
    assert.equal(choice?.memory?.kind, "agent");
    assert.deepEqual(choice.memory.agents, ["Codex"]);
    const preview = await read("memory/models?preview=" + encodeURIComponent(name));
    assert.deepEqual(preview.target, choice.memory);
    const select = (reviewed = choice.memory) => shim.api("/api/memory/models", { method: "POST", body: { summarizer: name, reviewed } });
    assert.equal((await shim.api("/api/memory/models", { method: "POST", body: { summarizer: name } })).status, 409);
    assert.equal((await select({ ...choice.memory, upstreams: ["other"] })).status, 409);
    assert.notEqual((await read("memory/models")).models.summarizer, name);
    assert.equal((await select()).status, 200);
    const idle = (await read("start")).memory;
    assert.deepEqual([idle.enabled, idle.learnsWith, idle.summarizer], [false, null, name]);
    assert.equal((await shim.api("/api/memory/enabled", { method: "POST", body: { enabled: true } })).status, 200);
    assert.equal((await read("start")).memory.learnsWith, name);
    await auth("sign-out");
    await checkAvailability(false);
    const paused = (await read("memory/models")).models;
    assert.equal(paused.summarizer, name);
    assert.equal(paused.now, null);
    assert.match(paused.whyNone, /signed out/i);
    assert.equal((await read("start")).memory.learnsWith, null);
    assert.equal((await read("models?all=1&memory=1")).models.length, 0);
    assert.equal((await select()).status, 400);
    await auth("sign-in", { way: "chatgpt-code" });
    await until(async () => (await read("agent-accounts")).agents[0]?.account?.signedOut === false, "test account signed in again");
    assert.equal((await read("memory/models")).models.now, name);
  });

  // (fails before: yes — before the first model `--open`, `/` and a coding agent's words led to the console, a second app)
  test("--open, the address alone and the console's old address lead into the app, with what the address asked", async () => {
    const t = await startApp();
    try {
      for (const [from, to] of [["/", "/ui/harness.html"], ["/ui", "/ui/harness.html"], ["/ui/", "/ui/harness.html"], ["/ui/index.html?theme=dark", "/ui/harness.html?theme=dark"]]) {
        const r = await fetch(t.url + from, { redirect: "manual" });
        assert.deepEqual([r.status, r.headers.get("location")], [302, to], from);
      }
      assert.equal((await fetch(`${t.url}/`)).status, 200, "and the app is there");
    } finally {
      await t.stop();
    }
    const bin = readFileSync("bin/filament.js", "utf8");
    assert.match(bin, /app\.start\(\)\.then\(\(\{ host, port, created, configFile, answering, engine, lan, took \}\) =>/, "start() says how many models answer");
  });

  test("an old bookmark of the console's opens what it named", () => {
    assert.deepEqual(placeOfOld("#requests"), { hash: "#/settings/requests" });
    assert.deepEqual(placeOfOld("#destinations"), { hash: "#/settings/providers" });
    assert.deepEqual(placeOfOld("#memory:conflicts"), { hash: "#/library/memory" });
    assert.deepEqual(placeOfOld("#docs:setup-a-tunnel"), { hash: "#/", docs: "setup-a-tunnel" });
    assert.deepEqual(placeOfOld("#toString"), { hash: "#/" }, "a page nobody had: the app's own start");
    for (const own of ["", "#", "#/", "#/task/abc", "#/settings/usage"]) assert.equal(placeOfOld(own), null, own);
  });
});

describe("a provider Filament has no list for says so (LD-D3)", () => {
  // (fails before: yes — L2's tour, tour4: a provider set up outside the console read "Not set up yet: connect a model"
  // over requests that worked, and its models appeared nowhere)
  test("set up outside the console: named until its models are listed, then a model can answer", async () => {
    const acme = await fakeUpstream((call) =>
      call.method === "GET" ? { json: { data: [{ id: "echo-1", type: "model", display_name: "Echo 1" }], has_more: false } } : undefined,
    );
    const t = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "acme", name: "Acme AI", type: "anthropic", baseUrl: acme.url, apiKey: "k-test", enabled: true }];
        cfg.routes = [{ match: "echo-*", upstream: "acme", upstreamModel: "{model}", enabled: true }];
      },
    });
    try {
      let f = await (await t.api("/api/start")).json();
      assert.deepEqual([f.connected.ok, f.connected.unlisted], [false, ["Acme AI"]]);
      assert.equal((await (await t.api("/api/models")).json()).upstreams.acme?.unasked, true, "the Destinations card says so too");
      assert.equal(acme.received.length, 0, "a read never asks");
      const listed = await t.api("/api/models?refresh=1");
      assert.equal(listed.status, 200, await listed.clone().text());
      f = await (await t.api("/api/start")).json();
      assert.deepEqual([f.connected.ok, f.connected.example, f.connected.unlisted], [true, "echo-1", []]);
    } finally {
      await t.stop();
      await acme.close();
    }
  });

  test("named: can answer, a route reaches it, nothing asked it, and the catalogue lists none of its models", async () => {
    const up = (/** @type {string} */ id, extra = {}) => ({ id, name: `${id} name`, type: "anthropic", apiKey: "k", enabled: true, ...extra });
    const cfg = {
      upstreams: [up("bare"), up("keyless", { apiKey: "" }), up("unrouted"), up("asked"), up("named"), up("off", { enabled: false }), up("routeoff")],
      // (fails before: no — L2's mutation pass: a route switched off reaches nothing)
      routes: [
        ...["bare", "keyless", "asked", "named", "off"].map((id) => ({ match: `${id}/*`, upstream: id, upstreamModel: "{1}", enabled: true })),
        { match: "routeoff/*", upstream: "routeoff", upstreamModel: "{1}", enabled: false },
      ],
    };
    const models = [{ id: "named/m", upstream: "named", upstreamModel: "m", source: "route" }];
    const discoveryOf = (/** @type {string} */ id) => (id === "asked" ? null : { asking: false, unasked: true });
    const f = await startFacts({ cfg, models, memory: null, discoveryOf });
    assert.deepEqual(f.connected.unlisted, ["bare name"]);
    assert.deepEqual((await startFacts({ cfg, models, memory: null })).connected.unlisted, [], "with no word on what was asked, none is named");
  });
});

describe("Get started's facts come from the server (LD-D2)", () => {
  // (fails before: yes — no /api/start; the page guessed from the redacted config, which knows no catalogue)
  test("a fresh install: nothing answers, memory is off, the harness has no task, and start() says none answers", async () => {
    const t = await startApp();
    try {
      assert.equal(t.started.answering, 0);
      const f = await (await t.api("/api/start")).json();
      assert.deepEqual(f.connected, { ok: false, models: 0, example: null, unlisted: [] });
      assert.equal(f.memory.enabled, false);
      assert.equal(f.memory.summarizer, "", "memory's model as set: none");
      assert.equal(f.harness.used, false);
    } finally {
      await t.stop();
    }
  });

  test("a provider with a key and a model: it answers; a harness task ticks the harness", async () => {
    const t = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "m", name: "m", type: "anthropic", baseUrl: "http://127.0.0.1:9", apiKey: "s", enabled: true },
          { id: "off", name: "off", type: "anthropic", baseUrl: "http://127.0.0.1:9", enabled: true },
        ];
        cfg.routes = [
          { match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true },
          { match: "keyless-1", upstream: "off", upstreamModel: "{model}", enabled: true },
        ];
      },
    });
    try {
      assert.equal(t.started.answering, 1, "start() counts the model on the keyed upstream alone");
      const f = await (await t.api("/api/start")).json();
      assert.deepEqual(f.connected, { ok: true, models: 1, example: "m-1", unlisted: [] }, "a provider whose model a route names is not unlisted, asked or not");
      assert.equal(f.memory.enabled, true);
      assert.equal(f.harness.used, false, "no task yet");
      const made = await t.api("/api/sessions", { method: "POST", body: { cwd: t.dataDir, autoTitle: true } });
      assert.equal(made.status, 200, await made.clone().text());
      const after = await (await t.api("/api/start")).json();
      assert.equal(after.harness.used, true, "a task made on the page");
    } finally {
      await t.stop();
    }
  });

  // (fails before: yes — L2's mutation pass: a finished install, or another job running, drew as the install in progress,
  // and memory's model as set was never read back)
  test("the install in progress is an install that runs; memory's model is said as set", async () => {
    const running = { id: "install-2", kind: "install", status: "running" };
    /** Memory's facts for a status with these jobs. @param {any[]} jobs */
    const memoryWith = async (jobs) =>
      (
        await startFacts({
          cfg: { upstreams: [], routes: [] },
          models: [],
          memory: {
            status: async () => ({ enabled: true, engine: { installed: false }, jobs }),
            models: () => ({ summarizer: "off", now: null, from: "off", whyNone: "memory's model is off (Settings › Memory › Model)" }),
            sessions: () => [],
          },
        })
      ).memory;
    const busy = await memoryWith([{ id: "install-1", kind: "install", status: "done" }, { id: "update-1", kind: "update", status: "running" }, running]);
    assert.deepEqual(busy.installing, running, "the one install that runs, not one that ended nor another job");
    const idle = await memoryWith([{ id: "install-1", kind: "install", status: "failed" }, { id: "backup-1", kind: "backup", status: "running" }]);
    assert.equal(idle.installing, null);
    assert.equal(idle.summarizer, "off", "as set: \"learns nothing\" reads differently when it was asked for");
  });

  // (fails before: yes — the facts said nothing of a bundle (HarnessV3-AtHome AH-D2), so the step promised a download)
  test("whether the bundle that came with Filament is here: the status's word, false when it has none", async () => {
    /** @param {any} engine */
    const factsWith = async (engine) =>
      (
        await startFacts({
          cfg: { upstreams: [], routes: [] },
          models: [],
          memory: { status: async () => ({ enabled: true, engine, jobs: [] }), models: () => null, sessions: () => [] },
        })
      ).memory.bundled;
    assert.equal(await factsWith({ installed: false, bundle: { ready: true, why: null, current: false } }), true);
    assert.equal(await factsWith({ installed: false, bundle: { ready: false, why: "none here", current: false } }), false);
    assert.equal(await factsWith({ installed: false }), false);
    assert.equal((await startFacts({ cfg: { upstreams: [], routes: [] }, models: [], memory: null })).memory.bundled, false, "no memory: no bundle");
  });

  // (fails before: yes — L2's mutation pass: another client's session ticked the harness's step, and an archived task
  // unticked it)
  test("the harness's step ticks for its own tasks alone, archived ones too", async () => {
    const up = await fakeUpstream();
    const t = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
      },
    });
    try {
      const used = async () => (await (await t.api("/api/start")).json()).harness.used;
      const sessions = async (/** @type {string} */ q) => (await (await t.api(`/api/memory/sessions?${q}`)).json()).sessions || [];
      const asked = await t.post("/v1/messages", { model: "m-1", max_tokens: 50, messages: [{ role: "user", content: "hello from another client" }] }, { "user-agent": "claude-cli/2.1.258 (external, cli)" });
      assert.equal(asked.status, 200, await asked.clone().text());
      await until(async () => (await sessions("archived=all")).length > 0, "Claude Code's session is in the archive");
      assert.deepEqual((await sessions("archived=all")).map((s) => [s.client, s.kind]), [["claude-code", "interactive"]]);
      assert.equal(await used(), false, "a task of another client's is not the harness's");
      const made = await (await t.api("/api/sessions", { method: "POST", body: { cwd: t.dataDir, autoTitle: true } })).json();
      assert.equal(await used(), true);
      const archived = await t.api(`/api/sessions/${encodeURIComponent(made.id)}/settings`, { method: "PATCH", body: { patch: { display: { archived: true } } } });
      assert.equal(archived.status, 200, await archived.clone().text());
      assert.deepEqual((await sessions("archived=only")).map((s) => s.id), [made.id], "archived");
      assert.equal(await used(), true, "an archived task: the harness was opened all the same");
    } finally {
      await t.stop();
      await up.close();
    }
  });

  // (fails before: yes — memory went on only through a full config save on Memory → Settings)
  test("memory's one switch: saved at once, said in the op log, refused unless it is true or false", async () => {
    const t = await startApp();
    try {
      const saved = () => loadConfig(t.dataDir).config.memory.enabled;
      const bad = await t.api("/api/memory/enabled", { method: "POST", body: { enabled: "yes" } });
      assert.equal(bad.status, 400);
      assert.notEqual(saved(), true, "a refusal changes nothing");
      const on = await t.api("/api/memory/enabled", { method: "POST", body: { enabled: true } });
      assert.deepEqual(await on.json(), { ok: true, enabled: true });
      assert.equal(saved(), true, "saved at once, as the failover switch is");
      const f = await (await t.api("/api/start")).json();
      assert.equal(f.memory.enabled, true);
      assert.equal(f.memory.installed, false, "the engine is its own click: this switch installs nothing");
      const ops = (await (await t.api("/api/ops?kinds=config&limit=20")).json()).ops;
      assert.ok(ops.some((o) => o.title === "memory switched on" && o.sub === "memory-enabled"), JSON.stringify(ops.map((o) => o.title)));
      await t.api("/api/memory/enabled", { method: "POST", body: { enabled: false } });
      assert.equal(saved(), false);
    } finally {
      await t.stop();
    }
  });
});

describe("the harness never strands a newcomer (LD-D4)", () => {
  // (fails before: yes — the list said "No models here", and Send's toast sent them to "the dashboard (Destinations)")
  test("the picker with no model at all: No models yet, and Connect a model opens Settings › Providers with Add a provider", () => {
    let left = 0;
    const none = /** @type {any} */ (emptyList("", true, () => left++, /** @type {any} */ (fakeH)));
    assert.equal(textOf(none), "No models yet|Connect a model");
    /** @type {any[]} */
    const links = [];
    const walk = (/** @type {any} */ n) => { if (n && typeof n === "object") { if (n.tag === "a") links.push(n); for (const k of n.kids || []) walk(k); } };
    walk(none);
    assert.deepEqual(links.map((a) => [a.attrs.href, a.attrs.target]), [["#/settings/providers", undefined]]);
    links[0].dispatch("click");
    assert.equal(left, 1, "the menu closes as the page opens");
    assert.deepEqual(takeJump((s) => s === "providers"), { section: "providers", start: "add" }, "the add sheet, once the page has read");
    assert.equal(textOf(/** @type {any} */ (emptyList("", false, undefined, /** @type {any} */ (fakeH)))), "No models here", "a source with none, others with some");
    assert.equal(textOf(/** @type {any} */ (emptyList("gpt", true, undefined, /** @type {any} */ (fakeH)))), "No model matches “gpt”");
  });

  // (fails before: yes — L2's probe: Send opens this picker, and with no model at all it offered "Use the default", with
  // no default to fall back on)
  test("the picker's way back to the default: none with no model at all, nor where there is no default to go back to", () => {
    const mk = /** @type {any} */ (fakeH);
    assert.equal(defaultButton({ none: true, title: "t", onUseDefault() {} }, mk), null);
    assert.equal(defaultButton({ none: false, title: "t", onUseDefault: null }, mk), null);
    let used = 0;
    const back = /** @type {any} */ (defaultButton({ none: false, title: "the project's", onUseDefault: () => used++ }, mk));
    assert.deepEqual([textOf(back), back.attrs.title], ["Use the default", "the project's"]);
    back.dispatch("click");
    assert.equal(used, 1);
    // The picker that draws it needs a browser (L2's probe opens it): its wiring is pinned whole.
    const picker = readFileSync("src/ui/harness/composer/model.js", "utf8");
    const wired = [
      "    const back = defaultButton({",
      "      none: !sources().length,",
      "      title: cb.defaultDesc || (meta?.models?.length",
      "        ? `Unset this session's own model: ${meta.name}'s backing models apply`",
      "        : \"Use the model new chats start on, or keep this chat’s model if no default is available\"),",
      "      onUseDefault: cb.onUseDefault ? () => { d?.close(); cb.onUseDefault?.(); } : null,",
      "    });",
    ].join("\n");
    assert.ok(picker.includes(wired), "it knows when there is no model at all, and what the default is");
  });

  test("Send with no model says no model can answer yet and opens the picker", () => {
    const app = readFileSync("src/ui/harness/app.js", "utf8");
    assert.ok(app.includes('return no(state.models.length ? "Choose a model first" : "No model can answer yet: connect one from the model picker");'), "Send's toast");
    assert.match(app, /const no = \(words, shown = true\) => \{\s+refuse\(words, shown\);\s+return null;/, "the chat is not ready, in the send's own refusal");
    assert.match(app, /const refuse = \(words, shown = true\) => \{\s+if \(shown\) toast\(words, "err"\);\s+return false;/, "said in a toast");
    assert.match(app, /async function readySession\([^\n]*why = noRefusal\(\) \} = \{\}\) \{\s+const refuse = refuserOf\(why\);/, "and kept on the send's own refusal, for the queue");
    assert.ok(!/add a model on the dashboard/.test(app), "the old words are gone");
    // (fails before: no — L2's mutation pass: the picker opening was held by nothing)
    assert.ok(app.includes('    composer.openModel?.();\n    return no(state.models.length ? "Choose a model first"'), "and the picker opens, on its Connect a model");
    // The picker and the greeting need a browser: their wiring is pinned by their source, their rules by the tests above.
    const picker = readFileSync("src/ui/harness/composer/model.js", "utf8");
    assert.ok(picker.includes("emptyList(search.value.trim(), !all.length, () => d?.close())"), "the list knows when there is no model at all");
    const empty = readFileSync("src/ui/harness/conversation/empty.js", "utf8");
    assert.ok(empty.includes("greetingAt(now.getHours(), workedToday(state.sessions, now))"), "the greeting reads the sidebar's tasks");
    assert.ok(/composer\.setFamilies\(models\.families \|\| \[\]\);[\s\S]{0,900}if \(!chatOf\(state\.currentId\)\?\.chainId\) transcript\.startChanged\(\);\n    \},/.test(app), "a model connected meanwhile reaches the Start board");
  });

  // (fails before: yes — L2's probe: a fresh install's Send asked for a project folder first, and said no model could
  // answer only once one was picked)
  test("Send says no model can answer before it asks for a project folder", () => {
    const app = readFileSync("src/ui/harness/app.js", "utf8");
    // A chat is made ready for a message in one place (HarnessV4_Tasks E15 step 2): the send's, and a question to saved
    // agents in a chat that has no session yet.
    const ready = app.slice(app.indexOf("async function readySession("), app.indexOf("async function sendMessage("));
    const send = app.slice(app.indexOf("async function sendMessage("), app.indexOf("async function stopCurrent("));
    // The check is shell glue (it needs a browser: L2's probe drives it), so it is pinned whole, just before the folder's.
    const check = [
      "  const model = composer.modelName() || chat.model || lastModel();",
      "  // A visitor's chat runs as its website's pack says, which its page is not told.",
      "  if (!model && !GUEST) {",
      "    // With no model at all, the picker opens on its Connect a model (LD-D4).",
      "    composer.openModel?.();",
      '    return no(state.models.length ? "Choose a model first" : "No model can answer yet: connect one from the model picker");',
      "  }",
      "  const chip = folderIn.value.trim();",
    ].join("\n");
    const at = ready.indexOf(check);
    assert.ok(at > 0, "the model's check, whole, just before the header's folder is read");
    assert.ok(at < ready.indexOf("pickProjectFolder()"), "what stops the send is said before the folder is asked");
    assert.equal(ready.split("const model = ").length, 2, "one model, read once");
    assert.match(send, /const ready = away \? readyAway\(chat, why\) : await readySession\(chat, \{ opens: fresh, why \}\);\n {2}if \(!ready\) return false;\n {2}chat = ready\.chat;/, "the send makes its chat ready there — a chat not shown as its own turn left it — and stops where it is not");
    assert.ok(!send.includes("pickProjectFolder()") && !send.includes("const model = "), "and asks for no model or folder of its own");
    const ask = app.slice(app.indexOf("async function askAgents("), app.indexOf("// The dock's decisions"));
    assert.match(ask, /if \(!chat\.chainId\) \{\n {4}const ready = await readySession\(chat, \{ title: question\.split\("\\n"\)\[0\]\.trim\(\), opens: true \}\);\n {4}if \(!ready\) return false;/, "a question to agents in a chat with no session meets the same checks");
    // (fails before: yes — found by hand in the browser: the card stayed on Starting… and the chat was "untitled",
    // because nothing told the page's list of agents, the header or the sidebar that the chat now had a session)
    assert.match(ask, /chat = ready\.chat;\n {4}if \(chat\.id === state\.currentId\) setTitle\(chat\);\n {4}refreshStatus\(chat\);\n {4}sidebar\.load\(\);\n {2}\}/, "and the header, the page's list of the session's agents and the sidebar follow the session made for it");
    assert.match(app, /async function ensureSession\(chat, model, permissions = "", effort = "", title = ""\) \{\s+if \(chat\.chainId\) return chat\.chainId;\s+chat\.making \|\|= makeSession\(chat, model, permissions, effort, title\)/, "the one session a chat's sends wait for is made with the name");
    const start = app.indexOf("async function makeSession(chat, model, permissions, effort, title) {");
    assert.ok(start >= 0);
    const make = app.slice(start, app.indexOf("\n}", start));
    const body = make.indexOf("  const body = sessionStartBody(startChoiceOf(chat), chat.cwd, model, title, permissions, effort, composer.heldSettings());");
    const folder = make.indexOf('const home = await api("/memory/projects/everything"');
    assert.ok(body >= 0 && body < folder && folder < make.indexOf('const request = api("/sessions"'), "the question's title and tuning are taken before waiting for a folder");
    assert.ok(make.includes([
      '  const request = api("/sessions", { method: "POST", body });',
      "  const row = await (choice?.repositories ? watchCheckout(choice, request) : request);",
      "  if (title) chat.title = row.title || title;",
    ].join("\n")), "both checkout paths name a session after the question that created it");
    assert.equal((ready.match(/await ensureSession\(chat, model, perm, effort, title\);/g) || []).length, 2, "the name goes with the session wherever it is made");
  });
});

describe("the repo's front door (HarnessV3-Launch LD-D12)", () => {
  // (fails before: yes — the README opened with the shim, "One local address for every AI model …", and memory was a
  // bullet under "The proxy underneath")
  // The README rewritten for the public repo (11-22): the demo's moving picture and the three pillars first, then a
  // section and a picture for each feature, the long reference left to the guide.
  test("the README leads with the pitch, the moving picture and the three pillars, then a picture for each feature", () => {
    const readme = readFileSync("README.md", "utf8");
    const at = (/** @type {string} */ s, /** @type {string} */ what) => {
      const i = s.indexOf(what);
      assert.ok(i >= 0, `missing: ${what}`);
      return i;
    };
    assert.match(readme, /^<img src="assets\/filament-logo\.png" alt="Filament" width="96" \/>\n\n# Filament\n\n\*\*Any model\. Any agent\. One memory\.\*\*\n/, "the pitch first");
    const lead = readme.slice(0, at(readme, "\n## "));
    assert.ok(lead.includes('<img src="assets/readme/story.webp" alt="'), "the moving picture before any section");
    assert.match(lead, /a scripted demo on a sample project/, "said for what it is");
    assert.ok(lead.includes('<a href="https://filamentdev.com/#tour"><img src="assets/readme/tour.webp" '), "the tour, linked where it plays");
    const pillars = ["1. **The harness**", "2. **Memory**", "3. **A local API for your other tools**"].map((p) => at(lead, `\n${p}: `));
    assert.deepEqual([...pillars].sort((a, b) => a - b), pillars, "the harness, memory, the local API");
    const features = [
      "## Several agents on one project, without collisions",
      "## Claude Code, Codex, Cursor, Antigravity, Devin and Any ACP Agent inside Filament with any number of accounts signed in at the same time.",
      "## A memory that steers every agent",
      "## Every change in view, and a way back",
      "## About 99% read from the provider's cache",
      "## Every model you pay for. Every agent you use.",
    ];
    const rest = ["## And a lot more", "## Your data stays yours", "## Download", "## Run it from source", "## Contributing", "## Supporting Filament", "## License"];
    const heads = [...features, ...rest].map((h) => at(readme, `\n${h}\n`));
    assert.deepEqual([...heads].sort((a, b) => a - b), heads, "the features, then the rest, in order");
    const section = (/** @type {number} */ i) => readme.slice(heads[i], heads[i + 1]);
    features.forEach((h, i) => assert.equal((section(i).match(/<img src="assets\/readme\/[a-z-]+\.webp" alt="[^"]+"/g) || []).length, 1, `${h}: one picture, with its words`));
    // Claims with their source: the maker's numbers as the maker's own, the cache's from real use.
    assert.ok(section(0).includes("not a published benchmark"), "the maker's own runs, said so");
    assert.ok(section(4).includes("98.87%") && section(4).includes("4,491 model calls"), "the cache figure, with what it was measured over");
    assert.ok(section(features.length + 2).includes("about 500 MB"), "memory's engine and its size, said at the download");
    // Every picture the README names is in the repo, and the folder holds no picture it doesn't name.
    const named = [...readme.matchAll(/src="(assets\/readme\/[^"]+)"/g)].map((m) => m[1]).sort();
    for (const f of named) assert.ok(existsSync(f), `${f} is missing`);
    const kept = readdirSync("assets/readme").filter((f) => f.endsWith(".webp"));
    assert.deepEqual(kept.map((f) => `assets/readme/${f}`).sort(), named, "no picture left over");
  });
});
