// @ts-check
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { againOf, canResumeLimit } from "../src/ui/harness/lib/labels.js";
import { FIXTURES, anthropicReply, fakeUpstream, parseSse, startApp } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { removeDirs, until } from "./helpers/wait.js";

const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" } };

/** @param {import("node:test").TestContext} t @param {string} model @param {(cfg: any, root: string) => void} configure */
async function chat(t, model, configure) {
  const root = mkdtempSync(join(tmpdir(), "filament-delivery-"));
  const cwd = join(root, "project");
  mkdirSync(cwd);
  const app = await startApp({
    memory: true,
    overrides: { registryFetch: async () => new Response(null, { status: 503 }) },
    configure(cfg) {
      cfg.agentLoop = { enabled: true, permissions: "edit", roots: [cwd], readerModel: "" };
      configure(cfg, root);
    },
  });
  t.after(async () => {
    try { await app.stop(); } finally { await removeDirs(root); }
  });
  const made = await app.api("/api/sessions", { method: "POST", body: { cwd, model, preset: "plain", settings: { model: { fallbackOrder: false } } } });
  assert.equal(made.status, 200, await made.clone().text());
  const { id } = await made.json();
  const path = "/api/sessions/" + id;
  const send = (content, options = {}) => app.api(path + "/turns", { method: "POST", body: { content, stream: false, ...options } });
  return { app, root, id, path, send };
}

test("an unconfirmed Codex start cannot replay the prompt or pictures on another account", async (t) => {
  const { app, root, id, path, send } = await chat(t, "personal/gpt-6-astra", (cfg, folder) => {
    cfg.upstreams = ["personal", "work"].map((account, i) => {
      const home = join(folder, account);
      mkdirSync(home);
      writeFileSync(join(home, "fake-auth.json"), JSON.stringify({ email: account + "@example.com" }));
      const env = {
        FAKE_CODEX_SIGNED_OUT: "home", FAKE_CODEX_VERSION: "0.177.1", FAKE_CODEX_CALLS: join(folder, "calls.jsonl"),
        ...(!i && { FAKE_CODEX_TURN_START_EXIT: "1" }),
      };
      return { id: account, name: account, type: "codex", acp: { account, home, command: NODE, args: [join(FIXTURES, "fake-codex-app-server.mjs")], env, permissions: "allow-all" } };
    });
    cfg.routes = cfg.upstreams.map(({ id }) => ({ match: id + "/*", upstream: id, upstreamModel: "{1}", enabled: true }));
  });
  const content = [{ type: "text", text: "send this picture once" }, image];
  const response = await send(content, { stream: true, runEvents: true });
  const stream = await response.text();
  assert.match(stream, /did not confirm the turn start/);
  await until(() => !app.app.sessions.running().includes(id), "the interrupted turn to finish");
  const row = app.app.memory.archive?.turnBodies(id)[0];
  assert.equal(row?.meta.deliveryFailed, "unknown");
  const settingsPatch = { model: { name: "work/gpt-6-astra" } };
  const retry = await send(content, { continues: 1, settingsPatch });
  assert.equal(retry.status, 409, await retry.text());
  const resume = await send(undefined, { by: "resume", settingsPatch });
  assert.equal(resume.status, 409, await resume.text());
  const receipt = parseSse(stream).find(f => f.event === "error")?.data.error?.accountRecovery;
  assert.equal(receipt?.state, "paused");
  assert.deepEqual(row?.meta.accountRecovery, receipt);
  const turn = (await (await app.api(path + "/transcript?work=0")).json()).turns[0];
  assert.deepEqual(turn.accountRecovery, receipt);
  assert.deepEqual(againOf({ ...turn, userText: content[0].text, sent: [image] }), { once: true, text: "", attachments: [] });
  assert.equal(canResumeLimit(turn), false);

  // Older versions kept only deliveryFailed on a turn with no visible work.
  app.app.memory.archive?.mergeTurnMeta(row.turnId, { accountRecovery: undefined });
  const older = await send(content, { continues: 1, settingsPatch });
  assert.equal(older.status, 409, await older.text());
  const saved = (await (await app.api(path + "/transcript?work=0")).json()).turns[0];
  assert.deepEqual(againOf({ ...saved, userText: content[0].text, sent: [image] }), { once: true, text: "", attachments: [] });
  const calls = readFileSync(join(root, "calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  const starts = calls.filter(c => c.method === "turn/start");
  assert.equal(starts.length, 1);
  assert.ok(starts[0].params.input.some(b => b.type === "image"));
});

test("/btw rejects a mixed set of valid and unsupported pictures before asking the fork", async (t) => {
  const up = await fakeUpstream(() => anthropicReply("fixture reply"));
  t.after(() => up.close());
  const { send } = await chat(t, "m-1", cfg => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
  });
  assert.match(await (await send("first question")).text(), /fixture reply/);
  const mark = up.received.length;
  const question = { type: "text", text: "/btw compare the pictures" };
  for (const invalid of [
    { type: "image", source: { ...image.source, data: "" } },
    { type: "image", source: { type: "url", url: "https://example.invalid/image.png" } },
    { type: "image_url", image_url: { url: "https://example.invalid/image.png" } },
  ]) {
    const reply = await send([question, image, invalid]);
    assert.match(await reply.text(), /Could not ask on the side.*image/i);
    assert.equal(up.received.length, mark);
  }
  assert.match(await (await send([question, image])).text(), /fixture reply/);
  assert.equal(up.received.length, mark + 1);
});
