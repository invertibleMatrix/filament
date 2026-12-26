// @ts-check
// What the old console alone showed, at a terminal (the owner's of 12-26): the model calls and one whole, everything
// Filament did besides, the coding agents' programs, and what a request would be sent as.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { runCli } from "../src/cli/main.js";
import { EXIT } from "../src/cli/client.js";
import { agentsRunning, memoryCopies, requestsRead } from "../src/cli/inspect.js";

const table = (/** @type {any[][]} */ rows) => rows.map((r) => r.join(" | ")).join("\n");
/** @type {any} */ let up;
/** @type {any} */ let shim;
before(async () => {
  up = await fakeUpstream((call) => (call.body?.model === "broken" ? { status: 400, json: { type: "error", error: { type: "invalid_request_error", message: "no such thing" } } } : anthropicReply("hello")));
  shim = await startApp({
    configure: (cfg) => {
      cfg.upstreams = [{ id: "m", name: "M", type: "anthropic", baseUrl: up.url, apiKey: "k-secret-1234567890", enabled: true }];
      cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }, { match: "broken", upstream: "m", upstreamModel: "{model}", enabled: true }];
    },
  });
  for (const model of ["brain-model", "broken"]) await shim.api("/v1/messages", { method: "POST", body: { model, max_tokens: 20, messages: [{ role: "user", content: "hi" }] } });
});
after(async () => {
  await shim.stop();
  await up.close();
});
/** @param {string[]} argv */
const run = async (argv) => {
  /** @type {string[]} */
  const said = [];
  const code = await runCli(argv, { dataDir: shim.dataDir, out: (s) => void said.push(s), err: (s) => void said.push(s) });
  return { code, text: said.join("\n") };
};

test("filament requests lists the calls, the failed alone, and one whole", async () => {
  const all = await run(["requests"]);
  assert.equal(all.code, EXIT.ok, all.text);
  assert.match(all.text, /^ID +WHEN +MODEL/);
  assert.match(all.text, /brain-model +m +.*done/);
  const failed = await run(["requests", "--failed"]);
  assert.match(failed.text, /broken +m +.*failed 400/);
  assert.ok(!failed.text.includes("brain-model"));
  assert.equal((await run(["requests", "--running"])).text, "Nothing is running.");
  const id = JSON.parse((await run(["requests", "--failed", "--json"])).text)[0].id;
  const one = await run(["requests", "show", id]);
  assert.match(one.text, /^Asked for +broken\nWent to +m\nStands +failed 400/);
  assert.match(one.text, /\nFailed with .*no such thing/);
  assert.equal((await run(["requests", "show"])).code, EXIT.usage);
  assert.equal((await run(["requests", "stop", id])).code, EXIT.failed, "one that ended is not stopped");
});

test("a request passed on from a provider that failed names it", async () => {
  const said = await requestsRead({ get: async () => ({ id: "r1", model: "a", upstream: "b", status: "ok", source: "client", ua: "curl/8", tokens: { input: 3, cacheRead: 7, output: 2 }, listCost: 0.5, failover: { servedBy: "b", trail: [{ upstream: "a", status: 529, text: "overloaded" }] } }) }, ["show", "r1"], {}, { table });
  assert.deepEqual(said.lines, ["Asked for   a", "Went to     b", "Stands      done", "Read        10 tokens, 7 from the cache", "Wrote       2 tokens", "Cost        $0.50 at list", "From        curl/8", "Passed over a 529 (overloaded)"]);
});

test("filament log says what Filament did, the newest last, by words or by kind", async () => {
  await shim.api("/api/config/fields", { method: "PATCH", body: { set: { "sessions.commitTrailer": false } } });
  const log = await run(["log"]);
  assert.equal(log.code, EXIT.ok, log.text);
  assert.match(log.text, /config/);
  const none = await run(["log", "no-such-words-at-all"]);
  assert.equal(none.text, "Nothing in the log matches.");
  const kinds = await run(["log", "--kind", "config", "--json"]);
  assert.ok(JSON.parse(kinds.text).every((/** @type {any} */ o) => o.kind === "config"));
  assert.equal((await run(["log", "--kind", "nonsense"])).code, EXIT.usage);
});

test("filament routes try says where a model goes and what is changed, and sends nothing", async () => {
  const before = up.received.length;
  const said = await run(["routes", "try", "brain-model"]);
  assert.equal(said.code, EXIT.ok, said.text);
  assert.match(said.text, /^brain-model goes to m, by the route brain-\*, at http/);
  assert.match(said.text, /\nNothing was sent\./);
  assert.equal(up.received.length, before);
  assert.ok(!(await run(["routes", "try", "brain-model", "--json"])).text.includes("k-secret-1234567890"), "its key is masked");
  assert.equal((await run(["routes", "try", "nobody"])).code, EXIT.failed);
});

test("filament agents running lists the agents' programs and stops one by its process id", async () => {
  assert.equal((await run(["agents", "running"])).text, "No coding agent's program runs now.");
  /** @type {string[]} */
  const posted = [];
  const client = { get: async () => ({ processes: [{ key: "claude|C:/x|{}", pid: 42, startedAt: Date.now() - 120_000, idleMs: 5000 }], turns: [{}], conversations: [{ live: true }, { live: false }] }), post: async (/** @type {string} */ path) => (posted.push(path), { ok: true }) };
  const said = await agentsRunning(client, [], { table });
  assert.deepEqual(said.lines, ["PID | AGENT | STARTED | LAST USED\n42 | claude | 2 min 0 s ago | 5.0 s ago", "1 turn runs in them, 1 chat is open. Stop one: filament agents running stop <pid>."]);
  await assert.rejects(agentsRunning(client, ["stop", "7"], { table }), /no coding agent Filament started has the process id 7/);
  assert.match((await agentsRunning(client, ["stop", "42"], { table })).lines[0], /^Stopped claude \(42\)/);
  assert.deepEqual(posted, [`/acp/processes/${encodeURIComponent("claude|C:/x|{}")}/kill`]);
});

test("filament memory backups lists the copies, takes one and puts one back once the person says so", async () => {
  /** @type {any[]} */
  const posted = [];
  const client = {
    get: async () => ({ folder: "D:/copies", destinationExists: true, backups: [{ dir: "D:/copies/a", at: "2026-12-20T03:00:00Z", bytes: 2_500_000 }] }),
    post: async (/** @type {string} */ path, /** @type {any} */ body) => (posted.push([path, body]), { ok: true, dir: "D:/copies/b", bytes: 3000 }),
  };
  const r = (/** @type {string[]} */ words, /** @type {any} */ flags = {}) => ({ words, flags, term: {} });
  const list = /** @type {any} */ (await memoryCopies(client, r(["backups"])));
  assert.match(list.lines[0], /^2026-12-20 .*, 3 MB {2}D:\/copies\/a$/);
  assert.equal(/** @type {any} */ (await memoryCopies(client, r(["backup"]))).lines[0], "A backup was taken, 3 KB: D:/copies/b.");
  await assert.rejects(memoryCopies(client, r(["restore", "D:/copies/z"], { yes: true })), /no backup is kept at D:\/copies\/z/);
  await assert.rejects(memoryCopies(client, r(["restore"])), /usage: filament memory backups/);
  assert.match(/** @type {any} */ (await memoryCopies(client, r(["restore", "D:/copies/a"], { yes: true }))).lines[0], /^Memory is back as it was 2026-12-20/);
  assert.deepEqual(posted, [["/memory/backup", {}], ["/memory/restore", { dir: "D:/copies/a" }]]);
});
