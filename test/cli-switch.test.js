// @ts-check
// `filament set` on a chat whose turn runs (the owner's of 12-05: "i should be able to switch models and efforts in a
// running turn"): a change of its model or effort is a switch the running turn may follow. Without --now the turn goes
// on on what it runs on, and the command says how --now would switch it; with --now it answers the switch as the page's
// card answers it, step, and with --carry says what a move to another engine carries.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { startApp, fakeUpstream, anthropicReply, FAKE_ACP_AGENT, TEST_ENVIRONMENT } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

describe("filament set while a chat's turn runs", () => {
  /** @type {string} */
  let root;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** What brain-model's first request of a turn waits for. @type {Promise<void>} */
  let hold = Promise.resolve();
  /** Requests waiting at `hold` now. */
  let held = 0;
  before(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "filament-cli-switch-")));
    writeFileSync(join(root, "a.txt"), "A-TEXT");
    up = await fakeUpstream(async (/** @type {any} */ call) => {
      const b = call.body;
      if (call.kind !== "anthropic") return undefined;
      if (!(b.tools || []).length) return anthropicReply("A title", { model: b.model });
      // A turn's first request, no result in it yet: held, then a read.
      if (!JSON.stringify(b.messages || []).includes('"tool_result"')) {
        held++;
        await hold.finally(() => held--);
        return anthropicReply("", { model: b.model, stop: "tool_use", blocks: [{ type: "tool_use", id: "r1", name: "read", input: { path: "a.txt" } }] });
      }
      return anthropicReply("done", { model: b.model });
    });
    shim = await startApp({
      memory: true,
      environment: TEST_ENVIRONMENT,
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true },
          { id: "ag", name: "ag", type: "acp", acp: { command: process.execPath, args: [FAKE_ACP_AGENT], cwdDefault: root, permissions: "allow-all", hints: false }, pricing: { "fake-big": { contextTokens: 1_000_000 } } },
        ];
        cfg.routes = [
          { match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true },
          { match: "ag/*", upstream: "ag", upstreamModel: "{1}", enabled: true },
        ];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [root], readerModel: "" };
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
    /** @type {{ out: string[], err: string[] }} */
    const said = { out: [], err: [] };
    const term = /** @type {any} */ ({ input: Readable.from([]), output: new PassThrough(), tty: false });
    const code = await runCli(argv, { dataDir: shim.dataDir, term, out: (s) => said.out.push(s), err: (s) => said.err.push(s), write: () => {} });
    return { code, ...said, text: [...said.out, ...said.err].join("\n") };
  };
  /** A chat on Filament's loop on brain-model. → its id. */
  const chat = async () => {
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain" } });
    assert.equal(made.status, 200, await made.clone().text());
    return String((await made.json()).id);
  };
  /** The chat's switch as it stands. @param {string} id */
  const switchOf = async (id) => (await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/switch`)).json()).switch;
  /**
   * A turn of the chat held at its first request while `during` runs, then let go. → the turn's answer.
   * @param {string} id @param {() => Promise<void>} during
   */
  const heldTurn = async (id, during) => {
    /** @type {() => void} */
    let release = () => {};
    hold = new Promise((r) => (release = () => r(undefined)));
    try {
      const going = shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content: "read a.txt", stream: false } });
      await until(async () => (await switchOf(id))?.on?.upstream === "m", "the turn running on brain-model");
      // Its first round's request waits at the upstream: a switch answered now meets its next step, never its first.
      await until(() => held > 0, "the turn's first request held");
      await during();
      release();
      const r = await going;
      assert.equal(r.status, 200, await r.clone().text());
      return r;
    } finally {
      release();
      hold = Promise.resolve();
    }
  };

  // (fails before: yes — the command wrote the setting and said nothing of the running turn, which had no way from a
  // shell to switch at its next step)
  test("without --now the running turn goes on and the command says how --now switches it; with --now it follows at its next step", async () => {
    const id = await chat();
    await heldTurn(id, async () => {
      const said = await run(["set", "model.effort", "high", "--chat", id]);
      assert.equal(said.code, EXIT.ok, said.text);
      assert.match(said.out.join("\n"), /\nA turn runs in this chat on agent\/brain-model: it goes on there, and its next turn uses \S+\. --now switches it at its next step\.$/);
      assert.equal((await switchOf(id))?.pending?.follows, null, "nothing was answered");
      // (fails before: yes — the line said nothing of the cache; brain-model takes no level inside the conversation)
      const plain = await run(["set", "model.effort", "high", "--chat", id, "--now"]);
      assert.equal(plain.code, EXIT.ok, plain.text);
      assert.match(plain.out.join("\n"), /\nThe running turn goes on on \S+ from its next step, its cache written once more\.$/);
      const now = await run(["set", "model.effort", "high", "--chat", id, "--now", "--json"]);
      assert.equal(now.code, EXIT.ok, now.text);
      const j = JSON.parse(now.out.join("\n"));
      assert.deepEqual([j.changed, j.switch?.answered, j.switch?.pending?.kind, j.switch?.pending?.follows], [false, "step", "effort", true]);
      assert.equal((await switchOf(id))?.pending?.follows, true, "the turn follows it at its next step");
    });
  });

  // (fails before: yes — no --now, nor --carry)
  test("a move to another engine with --now and --carry: the turn ends at its next step, and the next goes on there carrying it", async () => {
    const id = await chat();
    await heldTurn(id, async () => {
      const said = await run(["set", "model.name", "ag/fake-big", "--chat", id, "--now", "--carry", "plain"]);
      assert.equal(said.code, EXIT.ok, said.text);
      assert.match(said.out.join("\n"), /\nThe running turn ends at its next step, and Filament starts the next turn on ag\/fake-big, carrying plain\.$/);
      const p = (await switchOf(id))?.pending;
      assert.deepEqual([p?.kind, p?.follows, p?.carry], ["engine", true, "plain"]);
    });
    const turns = await until(() => {
      const all = /** @type {any} */ (shim.app.memory.archive).turnBodies(id);
      return all.filter((/** @type {any} */ t) => t.finished).length >= 2 ? all : null;
    }, "the turn that goes on, finished", { timeoutMs: 20_000 });
    assert.deepEqual(turns.map((/** @type {any} */ t) => [t.meta?.by || "person", t.meta?.facts?.upstream]), [["person", "agent-loop"], ["switch", "ag"]]);
  });

  // (fails before: yes — --now and --carry were read as words, or not at all)
  test("--now and --carry are refused where they cannot go, in the command line's words; a carry that side does not take, in the server's", async () => {
    const id = await chat();
    for (const [argv, words] of /** @type {[string[], RegExp][]} */ ([
      [["set", "model.effort", "high", "--chat", id, "--carry", "plain"], /^filament set: --carry goes with --now/],
      [["set", "model.effort", "high", "--defaults", "--now"], /^filament set: --now switches the turn running in one chat: with --chat <id>/],
      [["set", "loop.permissions", "ask", "--chat", id, "--now"], /^filament set: --now switches a running turn's model or effort: model\.name, model\.effort/],
      [["set", "model.effort", "high", "--chat", id, "--now", "--carry"], /^filament set: --carry names what a move to another engine carries/],
    ])) {
      const r = await run(argv);
      assert.equal(r.code, EXIT.usage, `${argv.join(" ")}: ${r.text}`);
      assert.match(r.err.join("\n"), words, argv.join(" "));
    }
    const idle = await run(["set", "model.effort", "low", "--chat", id, "--now"]);
    assert.equal(idle.code, EXIT.ok, idle.text);
    assert.match(idle.out.join("\n"), /\nNo turn runs in this chat: its next turn uses it\.$/);
    await heldTurn(id, async () => {
      const r = await run(["set", "model.name", "ag/fake-big", "--chat", id, "--now", "--carry", "send"]);
      assert.notEqual(r.code, EXIT.ok);
      assert.match(r.err.join("\n"), /into a coding agent, carry is one of words, fold, fold\+2, plain, handoff, side/);
      // Back on the loop, so the turn's end moves nothing.
      assert.equal((await run(["set", "model.name", "agent/brain-model", "--chat", id])).code, EXIT.ok);
    });
  });
});
