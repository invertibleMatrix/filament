// @ts-check
// `filament keys show|set`, `filament routes` and `settings set rules.*` (x81e): one provider's fields, each model's
// backups and the request rules from the command line, through the routes Settings › Providers and the settings' rules
// write with; a key and a header's value only on stdin, never said back.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { startApp, fakeUpstream } from "./helpers/app.js";

describe("filament keys show and set, routes and settings set rules, against a running Filament", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  before(async () => {
    up = await fakeUpstream(() => undefined);
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "first-key-0001", enabled: true },
          { id: "n", name: "Spare", type: "anthropic", baseUrl: up.url, apiKey: "second-key-0002", enabled: true },
          // Two of one name: a word that names both names neither.
          { id: "o1", name: "Twin", type: "anthropic", baseUrl: up.url, apiKey: "twin-key-0003", enabled: true },
          { id: "o2", name: "Twin", type: "anthropic", baseUrl: up.url, apiKey: "twin-key-0004", enabled: true },
        ];
        cfg.routes = [{ match: "brain-model", upstream: "m", upstreamModel: "brain-model", enabled: true }];
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
  });

  /** A command as an agent runs it: no terminal, stdin `input`. @param {string[]} argv @param {string} [input] */
  const run = async (argv, input = "") => {
    /** @type {{ out: string[], err: string[] }} */
    const said = { out: [], err: [] };
    const term = /** @type {any} */ ({ input: Readable.from(input ? [input] : []), output: new PassThrough(), tty: false });
    const code = await runCli(argv, { dataDir: shim.dataDir, term, out: (s) => said.out.push(s), err: (s) => said.err.push(s) });
    return { code, ...said, text: [...said.out, ...said.err].join("\n") };
  };
  /** @param {string} id */
  const provider = async (id) => /** @type {any} */ ((await (await shim.api("/api/upstreams")).json()).upstreams.find((/** @type {any} */ u) => u.id === id));
  /** A provider as the running Filament keeps it, its values whole. @param {string} id */
  const stored = (id) => /** @type {any} */ (shim.app).config.upstreams.find((/** @type {any} */ u) => u.id === id);

  // (fails before: yes — a provider was added or removed from the command line, never changed: an agent asked to hide a
  // model or rename a provider could only say the steps)
  test("keys: one shown, its fields set one by one, a new key and headers only on stdin, never said back", async () => {
    const show = await run(["keys", "show", "m"]);
    assert.equal(show.code, EXIT.ok, show.text);
    assert.match(show.out.join("\n"), /^m \(m, anthropic, on\)\n {2}address: http[^\n]*\n {2}key: set\n/);
    assert.doesNotMatch(show.text, /first-key/);
    // --json says no part of a key off the person's terminal, as `filament keys` does: an agent's shell runs it unasked.
    const masked = String((await provider("m")).key.masked);
    assert.ok(masked.length > 4, "the route masks it");
    const json = await run(["keys", "show", "m", "--json"]);
    assert.equal(JSON.parse(json.out.join("\n")).key.stored, true);
    assert.ok(!json.text.includes(masked) && !/"masked"/.test(json.text), json.text);
    const twin = await run(["keys", "set", "Twin", "enabled", "off"]);
    assert.equal(twin.code, EXIT.usage);
    assert.match(twin.text, /"Twin" names 2 providers: o1, o2 — name one by its id/);
    assert.equal((await provider("o1")).enabled, true, "neither changed");
    assert.equal((await run(["keys", "set", "o2", "billing", "Plan"])).code, EXIT.ok, "a field's word in any case");
    assert.equal((await provider("o2")).billing, "plan");
    const named = await run(["keys", "set", "m", "name", "Main", "account"]);
    assert.equal(named.code, EXIT.ok, named.text);
    assert.equal(named.out[0], 'Main account changed: name: "Main account".');
    assert.equal((await run(["keys", "set", "Main account", "enabled", "off"])).code, EXIT.ok, "a provider is named by its name too");
    assert.equal((await provider("m")).enabled, false);
    assert.equal((await run(["keys", "set", "m", "enabled", "on"])).code, EXIT.ok);
    const hidden = await run(["keys", "set", "m", "hiddenModels", "old-model,older-model"]);
    assert.equal(hidden.code, EXIT.ok, hidden.text);
    assert.match(hidden.out[0], /hiddenModels: old-model, older-model\.$/);
    assert.deepEqual((await provider("m")).hiddenModels, ["old-model", "older-model"]);
    assert.equal((await run(["keys", "set", "m", "hiddenModels", "none"])).code, EXIT.ok);
    assert.deepEqual((await provider("m")).hiddenModels, []);
    assert.equal((await run(["keys", "set", "m", "billing", "plan"])).code, EXIT.ok);
    assert.equal((await provider("m")).billing, "plan");
    assert.equal((await run(["keys", "set", "m", "billing", "default"])).code, EXIT.ok);
    assert.equal((await provider("m")).billing, null);
    assert.equal((await run(["keys", "set", "m", "enabled"])).code, EXIT.usage, "a field with no value is refused");
    assert.equal((await run(["keys", "set", "m", "colour", "blue"])).code, EXIT.usage);
    assert.equal((await run(["keys", "set", "m", "enabled", "maybe"])).code, EXIT.usage);

    // A key typed as a word is refused and nothing changes; one piped in is set.
    const was = (await provider("m")).key.masked;
    const typed = await run(["keys", "set", "m", "key", "third-key-0003"]);
    assert.equal(typed.code, EXIT.usage);
    assert.match(typed.text, /a key is never typed on the command line[^]*Nothing was changed\./);
    assert.equal((await provider("m")).key.masked, was);
    assert.equal((await run(["keys", "set", "m", "key"])).code, EXIT.needsPerson, "with no terminal, a key is piped in");
    const piped = await run(["keys", "set", "m", "key", "--key-stdin"], "third-key-0003\n");
    assert.equal(piped.code, EXIT.ok, piped.text);
    assert.match(piped.out.join("\n"), /^Main account changed: its key\.\nfilament keys test m asks the provider whether it answers\.$/);
    assert.notEqual((await provider("m")).key.masked, was);
    assert.doesNotMatch(piped.text, /third-key/);

    // Headers by name on stdin, their values never said back; null takes one out and keeps the rest's values.
    assert.equal((await run(["keys", "set", "m", "headers", '{"X-Org": "acme"}'])).code, EXIT.usage, "a header's value is never a word");
    const headers = await run(["keys", "set", "m", "headers", "--json-stdin"], JSON.stringify({ "X-Org": "acme", Authorization: "Bearer zzz-secret" }));
    assert.equal(headers.code, EXIT.ok, headers.text);
    const shown = [(await run(["keys", "show", "m"])).text, (await run(["keys", "show", "m", "--json"])).text].join("\n");
    assert.match(shown, /headers: X-Org, Authorization \(values kept, not shown\)/);
    assert.doesNotMatch(shown, /acme|zzz-secret/);
    const less = await run(["keys", "set", "m", "headers", "--json-stdin"], JSON.stringify({ "X-Org": null }));
    assert.equal(less.code, EXIT.ok, less.text);
    assert.deepEqual(Object.keys((await provider("m")).headers), ["Authorization"]);
    assert.equal((await run(["keys", "set", "m", "headers", "--json-stdin"], JSON.stringify({ "X-Team": "core" }))).code, EXIT.ok);
    assert.deepEqual(Object.keys((await provider("m")).headers).sort(), ["Authorization", "X-Team"]);
    assert.equal(stored("m").headers.Authorization, "Bearer zzz-secret", "a kept header's hidden value is put back by the route, never its placeholder");
    // A name in other letters is the kept one, under its kept spelling.
    assert.equal((await run(["keys", "set", "m", "headers", "--json-stdin"], JSON.stringify({ "x-team": null, authorization: "Bearer new-secret" }))).code, EXIT.ok);
    assert.deepEqual(stored("m").headers, { Authorization: "Bearer new-secret" });
  });

  // (fails before: yes — a model's backups were Settings › Providers' alone)
  test("routes: none with backups said, a model's backups set in order, shown, and taken away", async () => {
    const list = await run(["routes"]);
    assert.equal(list.code, EXIT.ok, list.text);
    assert.match(list.out.join("\n"), /^Failover: off \(filament settings set rules\.resilience\.failover true turns it on\)\nNo model has backups/);
    assert.equal((await run(["routes", "backups", "brain-model"])).code, EXIT.usage, "say its backups, or --none");
    assert.equal((await run(["routes", "backups", "brain-model", "nobody=x"])).code, EXIT.usage);
    assert.equal((await run(["routes", "backups", "brain-model", "Spare"])).code, EXIT.usage, "a backup names the model there");
    const set = await run(["routes", "backups", "brain-model", "Spare=spare-model"]);
    assert.equal(set.code, EXIT.ok, set.text);
    assert.equal(set.out[0], "brain-model's backups: Spare as spare-model.");
    const show = await run(["routes", "show", "brain-model"]);
    assert.match(show.out.join("\n"), /^brain-model\n {2}goes first to: [^\n]* as brain-model\n {2}backups: Spare as spare-model\n/);
    assert.match((await run(["routes"])).out.join("\n"), /\nbrain-model +[^\n]+ +Spare as spare-model$/m);
    const none = await run(["routes", "backups", "brain-model", "--none"]);
    assert.equal(none.code, EXIT.ok, none.text);
    assert.equal(none.out[0], "brain-model's backups: none.");
  });

  // (fails before: yes — the second read of x81e: a variant its lead's backups do not cover had its backups written to
  // the lead, and kept none)
  test("routes: a variant its lead's backups do not cover gets its own, and says so", async () => {
    /** @type {any[]} */
    const puts = [];
    const view = {
      failover: false,
      version: 7,
      providers: [{ id: "n", name: "Spare" }],
      routes: [],
      models: [{ id: "kimi", lead: "kimi-k3", members: [{ id: "kimi-k3" }, { id: "kimi-k3-fast" }], alone: ["kimi-k3-fast"], upstream: { id: "m", name: "m", enabled: true }, sent: "kimi-k3", backups: [{ name: "Spare", sent: "kimi-k3" }], can: true }],
    };
    const client = { get: async () => view, put: async (/** @type {string} */ _p, /** @type {any} */ b) => (puts.push(b), view) };
    const { runRoutes } = await import("../src/cli/provider-tools.js");
    const r = (/** @type {string[]} */ words) => ({ words, flags: {}, term: { output: {} } });
    const shown = await runRoutes(client, r(["show", "kimi-k3-fast"]));
    assert.match(shown.lines.join("\n"), /^kimi-k3-fast \(a variant of kimi-k3, whose backups do not cover it\)/);
    const set = await runRoutes(client, r(["backups", "kimi-k3-fast", "Spare=kimi-k3-fast"]));
    assert.deepEqual(puts.at(-1), { name: "kimi-k3-fast", backups: [{ upstream: "n", upstreamModel: "kimi-k3-fast" }], base: 7 });
    assert.equal(set.lines[0], "kimi-k3-fast's backups: Spare as kimi-k3-fast.");
    await runRoutes(client, r(["backups", "kimi-k3", "Spare=other"]));
    assert.equal(puts.at(-1).name, "kimi-k3", "the lead's own go to the lead");
  });

  // (fails before: yes — settings set took eight sections, and the request rules were a page's alone)
  test("settings set rules: failover and a rule set, a pattern checked, the headers every request is sent with refused", async () => {
    const on = await run(["settings", "set", "rules.resilience.failover", "true"]);
    assert.equal(on.code, EXIT.ok, on.text);
    assert.match(on.out[0], /rules\.resilience\.failover/);
    assert.match((await run(["routes"])).out[0], /^Failover: on/);
    assert.equal((await run(["settings", "set", "rules.cache.ttl", "1h"])).code, EXIT.ok);
    const ttl = await run(["settings", "set", "rules.cache.ttl", "1d"]);
    assert.notEqual(ttl.code, EXIT.ok);
    assert.match(ttl.text, /rules\.cache\.ttl is one of 5m, 1h/);
    const pattern = await run(["settings", "set", "rules.thinking.adaptiveOnlyModels", "claude-(opus"]);
    assert.notEqual(pattern.code, EXIT.ok);
    assert.match(pattern.text, /is a pattern \(a regular expression\)/);
    assert.equal((await run(["settings", "set", "rules.thinking.adaptiveOnlyModels", "claude-opus"])).code, EXIT.ok);
    const keyed = await run(["settings", "set", "rules.headers.set", '{"Authorization": "Bearer x"}']);
    assert.notEqual(keyed.code, EXIT.ok);
    assert.match(keyed.text, /holds credentials, which are not set here: Settings › All settings › Edit as text sets it/);
  });
});
