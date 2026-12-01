// @ts-check
// `/set`, `/unset` and `/settings` keep a server's credentials as every other settings answer does (HS-D8): an MCP
// server's env and headers, and what a language server's options and settings hold under a credential's name, are the
// placeholder in the reply, on its card and in the chat's transcript; a `/set` that sends the placeholder back keeps the
// value it stands for, which the chat's servers still start with. Through the real pipeline, in a harness chat.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { SECRET_MARK } from "../src/services/mcp-servers.js";
import { startApp, fakeUpstream } from "./helpers/app.js";

// Credentials no reply, card or turn may ever hold in the clear.
const TOKEN = `ghp_${randomBytes(12).toString("hex")}`;
const TYPED = `ghp_${randomBytes(12).toString("hex")}`;
const BEARER = `Bearer lin_${randomBytes(12).toString("hex")}`;
const LICENCE = `lic-${randomBytes(12).toString("hex")}`;
const SECRETS = [TOKEN, TYPED, BEARER, LICENCE];
/** Which of the credentials `x` holds, written as JSON. @param {unknown} x */
const leaks = (x) => SECRETS.filter((s) => JSON.stringify(x ?? null).includes(s));

/** The chat's own MCP server, a key in its env: a program no computer has, so nothing here ever starts it. */
const github = { name: "github", command: "filament-test-no-such-server", env: { GITHUB_TOKEN: TOKEN, LOG_LEVEL: "info" } };
/** An MCP server for all chats (your defaults), a key in its headers. */
const linear = { name: "linear", url: "https://127.0.0.1:9/mcp", headers: { Authorization: BEARER, Accept: "application/json" } };
/** The chat's own language server, a licence key in its options and, deeper, in its settings. */
const zls = { name: "zls", command: "filament-test-no-such-lsp", extensionToLanguage: { ".zig": "zig" }, initializationOptions: { licenceKey: LICENCE, plain: "x" }, settings: { zls: { licenceKey: LICENCE, style: "on" } } };

describe("/set, /unset and /settings keep a server's credentials (HS-D8)", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  let id = "";
  const root = mkdtempSync(join(tmpdir(), "filament-set-secrets-"));
  before(async () => {
    up = await fakeUpstream();
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.sessions = { ...cfg.sessions, defaults: { plugins: { mcp: [linear] } } };
      },
    });
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "brain-model" } });
    assert.equal(made.status, 200, await made.clone().text());
    id = String((await made.json()).id);
  });
  after(async () => {
    await shim.stop();
    await up.close();
    rmSync(root, { recursive: true, force: true });
  });

  /** A command typed in the chat: its reply's words and the record it was answered on. @param {string} content */
  const said = async (content) => {
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, `${content}: ${await r.clone().text()}`);
    const text = ((await r.json()).content || []).map((/** @type {any} */ b) => b.text || "").join("");
    return { text, rec: await shim.record(String(r.headers.get("x-filament-request-id"))) };
  };
  /** The chat's servers as it starts them. */
  const effective = () => shim.app.sessions.settingsOf(id).effective;
  /** The archive the chat's layers and turns are kept in. */
  const archive = () => /** @type {any} */ (shim.app.memory.archive);
  /** The chat's own layer as each test starts: its MCP server and its language server, with their keys. */
  const fresh = () => assert.deepEqual(shim.app.memory.patchSessionSettings(id, { patch: { plugins: { mcp: [github] }, lsp: { servers: [zls] } } }).errors, []);

  // (fails before: yes — `/settings`'s reply held the chat's MCP key, the defaults' bearer and the language server's
  // licence key in plain; its card's rows carried the same values)
  test("/settings — the list, a section, all, one setting explained — holds no credential: not its reply, not its card, not the turn the transcript keeps", async () => {
    fresh();
    const before = archive().getTurns(id).length;
    for (const words of ["/settings", "/settings plugins", "/settings all", "/settings plugins.mcp", "/settings lsp.servers"]) {
      const { text, rec } = await said(words);
      assert.deepEqual(leaks(text), [], `${words}: its reply\n${text}`);
      assert.deepEqual(leaks(rec.card), [], `${words}: its card`);
      assert.deepEqual(leaks(rec), [], `${words}: its record`);
      assert.ok(text.includes(SECRET_MARK), `${words}: each credential the placeholder\n${text}`);
    }
    // The rest of each server as it is: what it runs, its plain env, its options' other values.
    const one = (await said("/settings plugins.mcp")).text;
    assert.match(one, /- in force: .*"GITHUB_TOKEN":"__SECRET__","LOG_LEVEL":"info"/);
    assert.match(one, /- layers: session \[.*"GITHUB_TOKEN":"__SECRET__".*\] · project — · global \[.*"Authorization":"__SECRET__","Accept":"application\/json".*\]/);
    const { rec } = await said("/settings lsp.");
    const row = rec.card.rows.find((/** @type {any} */ r) => r.path === "lsp.servers");
    assert.deepEqual(row.value, [{ ...zls, enabled: true, initializationOptions: { licenceKey: SECRET_MARK, plain: "x" }, settings: { zls: { licenceKey: SECRET_MARK, style: "on" } } }], "the merged list's, as in force");
    assert.equal(row.valueText, JSON.stringify(row.value), "the card's words are its value's");
    const turns = archive().getTurns(id).slice(before);
    assert.equal(turns.length, 7, "each command a turn of the transcript");
    assert.deepEqual(leaks(turns), [], "the transcript");
    assert.equal(effective().plugins.mcp.find((/** @type {any} */ s) => s.name === "github").env.GITHUB_TOKEN, TOKEN, "the chat runs its servers with the real keys");
  });

  // (fails before: yes — /set's reply said the value it wrote and the one it replaced in plain: the key typed in the
  // command, the chat's MCP key and the defaults' bearer)
  test("/set and /unset say the values written, replaced and followed with each credential the placeholder", async () => {
    fresh();
    const typed = { ...github, env: { GITHUB_TOKEN: TYPED, LOG_LEVEL: "info" } };
    const set = await said(`/set plugins.mcp ${JSON.stringify([typed])}`);
    assert.match(set.text, /^`plugins\.mcp` is \[.*"GITHUB_TOKEN":"__SECRET__".*\] for this session \(it was \[.*"Authorization":"__SECRET__".*\], from this session\)/);
    assert.deepEqual([leaks(set.text), leaks(set.rec.card)], [[], []]);
    assert.equal(archive().chainSettings(id).plugins.mcp[0].env.GITHUB_TOKEN, TYPED, "the key typed is the one kept");
    const again = await said(`/set plugins.mcp ${JSON.stringify([typed])}`);
    assert.match(again.text, /^`plugins\.mcp` is already \[.*"GITHUB_TOKEN":"__SECRET__".*\] \(this session\); nothing was written\.$/);
    assert.deepEqual(leaks(again.text), []);
    const lsp = await said(`/set lsp.servers ${JSON.stringify([{ ...zls, args: ["--stdio"] }])}`);
    assert.match(lsp.text, /\(it was \[.*"licenceKey":"__SECRET__".*\], from this session\)/);
    assert.deepEqual([leaks(lsp.text), leaks(lsp.rec.card)], [[], []]);
    const unset = await said("/unset plugins.mcp");
    assert.match(unset.text, /^`plugins\.mcp` follows your global settings again: \[.*"Authorization":"__SECRET__".*\]\.$/);
    const not = await said("/unset plugins.mcp");
    assert.match(not.text, /^This session doesn't set `plugins\.mcp`; it already follows your global settings: \[.*"Authorization":"__SECRET__".*\]\.$/);
    assert.deepEqual([leaks(unset.text), leaks(unset.rec.card), leaks(not.text)], [[], [], []]);
  });

  // (fails before: yes — /settings showed the chat's key in plain, so what it showed held no placeholder to send back;
  // the write's own restore, the one writer's `applyPatch`, kept a placeholder's value already)
  test("a /set that sends back what /settings showed keeps the kept credentials, which the chat's servers start with; a placeholder nothing stands behind is refused and nothing is written", async () => {
    fresh();
    const mcp = JSON.parse(/^- layers: session (.*) · project — · global /m.exec((await said("/settings plugins.mcp")).text)?.[1] || "null");
    assert.deepEqual(mcp, [{ ...github, env: { GITHUB_TOKEN: SECRET_MARK, LOG_LEVEL: "info" } }], "the chat's own list, as /settings showed it");
    const set = await said(`/set plugins.mcp ${JSON.stringify([{ ...mcp[0], env: { ...mcp[0].env, LOG_LEVEL: "debug" } }])}`);
    assert.match(set.text, /^`plugins\.mcp` is /);
    assert.deepEqual(archive().chainSettings(id).plugins.mcp, [{ ...github, env: { GITHUB_TOKEN: TOKEN, LOG_LEVEL: "debug" } }], "the key kept, the rest as written");
    assert.equal(effective().plugins.mcp.find((/** @type {any} */ s) => s.name === "github").env.GITHUB_TOKEN, TOKEN, "the server starts with it");
    const lsp = JSON.parse(/^- layers: session (.*) · project — · global /m.exec((await said("/settings lsp.servers")).text)?.[1] || "null");
    assert.equal(lsp[0].initializationOptions.licenceKey, SECRET_MARK);
    await said(`/set lsp.servers ${JSON.stringify([{ ...lsp[0], args: ["--stdio"] }])}`);
    assert.deepEqual(archive().chainSettings(id).lsp.servers, [{ ...zls, args: ["--stdio"] }]);
    assert.equal(effective().lsp.servers[0].settings.zls.licenceKey, LICENCE, "the language server starts with it");
    // The defaults' server, its bearer the placeholder, written as the chat's own: no value of the chat's stands behind it.
    const linearShown = { ...linear, headers: { Authorization: SECRET_MARK, Accept: "application/json" } };
    const refused = await said(`/set plugins.mcp ${JSON.stringify([linearShown])}`);
    assert.equal(refused.text, 'Memory command failed: "plugins.mcp" server linear: the value of the header Authorization is hidden and none is kept to stand for it — type its value');
    assert.deepEqual(archive().chainSettings(id).plugins.mcp, [{ ...github, env: { GITHUB_TOKEN: TOKEN, LOG_LEVEL: "debug" } }], "nothing written");
    assert.equal(effective().plugins.mcp.find((/** @type {any} */ s) => s.name === "linear").headers.Authorization, BEARER, "the defaults' server keeps its own");
  });
});
