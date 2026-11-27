// @ts-check
// Filament's stop ends what it started before it says it is done (t-idle-eperm). On Windows a folder stays held while a
// process works in it: a stop that returned while a command or an agent's own command was still being ended left the
// folder it ran in unremovable for a moment, and whoever stopped Filament (a test's cleanup, the person deleting the
// folder) failed with EPERM.
// (fails before: yes — a command whose stop a chat's delete began had left the background shells' list, and Filament's
// stop waited on none such: under load idle-wake-live's cleanup failed with EPERM, 2 runs in 8, on the folder its
// Claude chat's command had run in. And the bridges' shutdown dropped their kills' promises, so an agent's own command
// in the chat's folder could outlive the stop.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AcpBridge } from "../src/acp.js";
import { disposeBackgroundShells, endChatShells, startCommandShell } from "../src/adapters/tools/hands.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

const FAKE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-acp-agent.mjs");
/** An agent that works in `dir`. @param {string} dir */
const agentIn = (dir) => ({ id: "fake", name: "fake", type: "acp", acp: { command: process.execPath, args: [FAKE], modelSelection: "none", cwdDefault: dir, permissions: "allow-all" } });
const WAITS = `node -e "setTimeout(() => {}, 60000)"`;

test("a bridge's shutdown settles once its agents have ended: the folder one left a command running in is removable at once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-stop-agent-"));
  const bridge = new AcpBridge({ log: () => {} });
  try {
    const out = await bridge.run({ upstream: agentIn(dir), modelId: "auto", format: "anthropic", body: { model: "m", max_tokens: 50, messages: [{ role: "user", content: "~holdcmd" }] }, conversationId: "stop", onEvent: () => {} });
    assert.equal(out.stopReason, "end_turn");
    assert.equal(bridge.procs.size, 1, "its agent runs on after the turn");
    const ended = bridge.shutdown();
    assert.ok(ended instanceof Promise, "a stop has something to wait on");
    await ended;
    // No retries: a held folder throws.
    rmSync(dir, { recursive: true, force: true });
    assert.equal(existsSync(dir), false);
  } finally {
    await removeDirs(dir);
  }
});

test("Filament's stop ends the agents it ran before it returns: the chat's folder their command ran in is removable at once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-stop-chat-"));
  const up = await fakeUpstream(async () => anthropicReply("A title", { model: "m-1" }));
  const shim = await startApp({
    configure: (cfg) => {
      cfg.upstreams = [
        { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true },
        { id: "claude", name: "Claude Code", type: "acp", acp: { command: process.execPath, args: [FAKE], env: { FAKE_ACP_CLAUDE: "1" }, cwdDefault: dir, permissions: "allow-all", hints: false } },
      ];
      cfg.routes = [
        { match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true },
        { match: "claude/*", upstream: "claude", upstreamModel: "{1}", enabled: true },
      ];
      cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "auto", roots: [dir], readerModel: "" };
    },
  });
  let stopped = false;
  try {
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: dir, model: "claude/haiku", preset: "plain" } });
    assert.equal(made.status, 200, await made.clone().text());
    const id = String((await made.json()).id);
    const r = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "~holdcmd", stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    assert.ok(/** @type {any} */ (shim.app).acp.procs.size >= 1, "its agent runs on after the turn");
    stopped = true;
    await shim.stop();
    rmSync(dir, { recursive: true, force: true });
    assert.equal(existsSync(dir), false);
  } finally {
    if (!stopped) await shim.stop();
    await up.close();
    await removeDirs(dir);
  }
});

test("a command whose stop began before Filament's — its chat deleted — is waited for by it: its folder is removable at once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-stop-shell-"));
  try {
    startCommandShell(WAITS, dir, { session: "chat-gone", agent: null }, { onEnd: () => {} });
    // As the server's delete of a chat does: its stop begins, and nobody waits for it.
    void endChatShells("chat-gone");
    await disposeBackgroundShells();
    rmSync(dir, { recursive: true, force: true });
    assert.equal(existsSync(dir), false);
  } finally {
    await removeDirs(dir);
  }
});
