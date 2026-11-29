// @ts-check
// An agent's own kind of lasting output that only its own app shows (TL-11, catalogues.js `ownArtifacts`: Cursor's CLI's
// canvas, which only Cursor's IDE opens): where Filament's artifact tool is given, its standing context names that tool
// in its place; and one it writes anyway is said on the chat's page, with where it lies.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyFakeAcp, FIXTURES, startApp, parseSse } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { agentOwnArtifacts, ownArtifactIn } from "../src/core/catalogues.js";
import { agentContext } from "../src/app/agent-context.js";
import { givenTools, standingFor } from "../src/adapters/agents/context.js";

const CANVAS = { tool: "canvas", shownIn: "Cursor's IDE", files: ".cursor/projects/*/canvases/*.canvas.tsx" };

describe("an agent's own kind of lasting output (TL-11)", () => {
  // (fails before: yes — the catalogue said nothing of Cursor's canvas)
  test("Cursor's CLI makes canvases, found by where its program writes them, on either slash", () => {
    assert.deepEqual(agentOwnArtifacts({ type: "acp", acp: { command: "agent" } }), CANVAS);
    assert.equal(agentOwnArtifacts({ type: "cursor-sdk" }), null, "Cursor's SDK route is not its CLI");
    assert.equal(agentOwnArtifacts({ type: "acp", acp: { command: "agy" } }), null);
    const win = "C:\\Users\\x\\.cursor\\projects\\C-Users-x-repo\\canvases\\report.canvas.tsx";
    assert.equal(ownArtifactIn(CANVAS, [null, "src/app.tsx", win]), win);
    assert.equal(ownArtifactIn(CANVAS, ["/home/x/.cursor/projects/repo/canvases/a.canvas.tsx"]), "/home/x/.cursor/projects/repo/canvases/a.canvas.tsx");
    for (const p of ["/home/x/.cursor/projects/repo/canvases/a.tsx", "/home/x/.cursor/projects/canvases/a.canvas.tsx", "/home/x/cursor/projects/r/canvases/a.canvas.tsx", "/r/canvases/a.canvas.tsx"]) assert.equal(ownArtifactIn(CANVAS, [p]), null, p);
  });

  // (fails before: yes — no rule named Filament's artifact in the canvas's place)
  test("its rule names Filament's artifact in its place, standing only where the session lists that tool", () => {
    const standing = (/** @type {any} */ o) => agentContext({ format: "anthropic", body: { model: "m", messages: [{ role: "user", content: "hi" }] }, graph: false, ...o });
    const ctx = standing({ work: "main", ownArtifacts: CANVAS });
    const rule = ctx.standing.find((b) => b.id === "own-artifacts");
    assert.ok(rule);
    assert.equal(rule.tool, "artifact");
    assert.match(rule.text, /use Filament's artifact, never your own canvas: .*a canvas opens only in Cursor's IDE/);
    const given = (/** @type {boolean} */ artifact) => standingFor(ctx, givenTools({ graph: false, launch: false, artifact })).some((b) => b.id === "own-artifacts");
    assert.equal(given(true), true, "the artifact tool given");
    assert.equal(given(false), false, "not given: no rule naming it");
    assert.ok(standing({ work: "part", ownArtifacts: CANVAS }).standing.some((b) => b.id === "own-artifacts"), "a sub-agent's too: its program makes them as well");
    assert.equal(standing({ work: null, ownArtifacts: CANVAS }).standing.some((b) => b.id === "own-artifacts"), false, "no rules for an outside client's request");
    assert.equal(standing({ work: "main" }).standing.some((b) => b.id === "own-artifacts"), false, "an agent with none");
  });
});

describe("Cursor's canvas through the app (TL-11)", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-own-artifacts-"));
  const projDir = join(root, "project");
  const seenLog = join(root, "seen.jsonl");
  /** The fake beside a program named `name`, as the catalogue knows the agent by it. @param {string} name */
  const programNamed = (name) => {
    const at = join(root, "bin", name);
    mkdirSync(at, { recursive: true });
    if (process.platform === "win32") {
      copyFakeAcp(at);
      writeFileSync(join(at, `${name}.cmd`), `@"%~dp0\\node.exe" "%dp0%\\fake-acp-agent.mjs" %*\r\n`);
      return join(at, `${name}.cmd`);
    }
    writeFileSync(join(at, name), `#!/bin/sh\nexec "${process.execPath}" "${join(FIXTURES, "fake-acp-agent.mjs")}" "$@"\n`);
    chmodSync(join(at, name), 0o755);
    return join(at, name);
  };
  before(async () => {
    mkdirSync(projDir);
    writeFileSync(join(projDir, "README.md"), "hello agent\n");
    const env = { FAKE_ACP_SEEN: seenLog };
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "cursor", name: "Cursor", type: "acp", acp: { command: programNamed("agent"), args: [], env: { ...env, FAKE_ACP_CURSOR: "1" }, cwdDefault: projDir, permissions: "allow-all", hints: false } },
          { id: "plain", name: "plain", type: "acp", acp: { command: process.execPath, args: [join(FIXTURES, "fake-acp-agent.mjs")], env, cwdDefault: projDir, permissions: "allow-all", hints: false } },
        ];
        cfg.routes = ["cursor", "plain"].map((id) => ({ match: `${id}/*`, upstream: id, upstreamModel: "{1}", enabled: true }));
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await removeDirs(root);
  });

  /** @param {string} model @param {any} [settings] */
  const session = async (model, settings = {}) => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model, preset: "plain", settings } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /** @param {string} id @param {string} content */
  const turn = async (id, content) => {
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: true, runEvents: true } });
    assert.equal(res.status, 200);
    return { res, runId: String(res.headers.get("x-filament-request-id")) };
  };
  /** @param {string} runId @returns {Promise<any[]>} */
  const runEvents = async (runId) => (await (await shim.api(`/api/runs/${encodeURIComponent(runId)}/events?since=0&limit=5000`)).json()).events;
  /** @param {Response} res */
  const drained = async (res) => {
    for (const _ of parseSse(await res.text()));
  };
  /** What the fakes saw, a JSON line each. @returns {any[]} */
  const seen = () => (existsSync(seenLog) ? readFileSync(seenLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

  /** The prompts the fake saw in a session, after the `before`th line it logged. @param {string} sessionId @param {number} [before] */
  const promptsIn = (sessionId, before = 0) => seen().slice(before).filter((x) => x.what === "prompt" && x.sessionId === sessionId).map((x) => String(x.text || ""));
  /** The session the fake opened listing Filament's artifact tool, or not, after the `before`th line it logged. @param {number} before */
  const openedSince = (before) => seen().slice(before).find((x) => x.what === "open");
  /** A canvas of Cursor's under the project's folder, as its home holds them. @param {string} name */
  const canvasAt = (name) => join(projDir, ".cursor", "projects", "repo", "canvases", `${name}.canvas.tsx`);
  /** A canvas written an hour ago, as an earlier turn left it. @param {string} name */
  const oldCanvas = (name) => {
    const at = canvasAt(name);
    mkdirSync(join(at, ".."), { recursive: true });
    writeFileSync(at, "export default function Old() { return null; }\n");
    const hourAgo = new Date(Date.now() - 3_600_000);
    utimesSync(at, hourAgo, hourAgo);
    return at;
  };
  const MADE = "Cursor made a canvas, which only Cursor's IDE opens";

  // (fails before: yes — a canvas Cursor wrote went unsaid, its rules named no artifact in its place, and its turn ended
  // with the canvas the only place what it made lay)
  test("its rules name the artifact tool; a canvas it writes anyway is said on the page once, and its turn goes on to make it an artifact", async () => {
    const canvas = canvasAt("report");
    const before = seen().length;
    // The one canvas twice, under two spellings of its path: one file, said once.
    const { res, runId } = await turn(await session("cursor/fake-a"), `~cursorfile write ${canvas}\n~cursorfile write ${canvas.replace(/\\/g, "/")}`);
    await drained(res);
    const notices = (await runEvents(runId)).filter((e) => e.type === "agent-notice");
    assert.deepEqual(notices.map((e) => [e.title, e.description]), [[MADE, canvas]], "said once, with where it lies");
    const open = openedSince(before);
    assert.ok(open?.tools?.some((/** @type {any} */ t) => t.name === "artifact"), "its session lists the artifact tool");
    const [asked, carried, ...more] = promptsIn(open.sessionId, before);
    assert.match(asked, /use Filament's artifact, never your own canvas/);
    assert.ok(String(carried).includes(`[Filament: your turn would end with your canvas ${canvas}, which opens only in Cursor's IDE, `), String(carried));
    assert.match(String(carried), /Make what it shows with Filament's artifact/, "its turn goes on with what it made");
    assert.deepEqual(more, [], "told once: the turn then ends");
  });

  // (fails before: yes — a write Cursor named some other kind went unsaid as any canvas did)
  test("a canvas is known by what its call did to the file, whatever kind of call Cursor names it", async () => {
    const canvas = canvasAt("other-kind");
    const { res, runId } = await turn(await session("cursor/fake-a"), `~cursorfile write ${canvas} as other`);
    await drained(res);
    assert.deepEqual((await runEvents(runId)).filter((e) => e.type === "agent-notice").map((e) => e.description), [canvas]);
  });

  // (fails before: no — nothing was said of a canvas before; held here as the file decides it)
  test("a read of a canvas, a write that changed none, and a file elsewhere make none", async () => {
    const read = oldCanvas("read-me");
    const touched = oldCanvas("touched");
    for (const content of [`~cursorfile read ${read}`, `~cursorfile touch ${touched}`, `~cursorfile write ${join(projDir, "notes.md")}`, `~cursorfile write ${join(projDir, "canvases", "loose.canvas.tsx")}`]) {
      const before = seen().length;
      const c = await turn(await session("cursor/fake-a"), content);
      await drained(c.res);
      assert.equal((await runEvents(c.runId)).some((e) => e.type === "agent-notice"), false, content);
      assert.equal(promptsIn(String(openedSince(before)?.sessionId), before).length, 1, `${content}: no turn carried on`);
    }
  });

  // (fails before: yes — the same notice was missing; with artifacts off, no words name the tool it lacks)
  test("a chat with artifacts off is told of no artifact tool, and its canvas is said on the page alone", async () => {
    const canvas = canvasAt("no-artifacts");
    const before = seen().length;
    const { res, runId } = await turn(await session("cursor/fake-a", { loop: { tools: { artifact: false } } }), `~cursorfile write ${canvas}`);
    await drained(res);
    assert.deepEqual((await runEvents(runId)).filter((e) => e.type === "agent-notice").map((e) => e.description), [canvas]);
    const open = openedSince(before);
    assert.equal(open?.tools?.some((/** @type {any} */ t) => t.name === "artifact"), false, "no artifact tool listed");
    const prompts = promptsIn(open.sessionId, before);
    assert.equal(prompts.length, 1, "its turn ends at its own end");
    assert.doesNotMatch(prompts[0], /never your own canvas/);
  });

  // (fails before: no — an agent the catalogue names no such output for was never told of one; held here)
  test("an agent that makes none is told no such rule", async () => {
    const before = seen().length;
    const p = await turn(await session("plain/fake-a"), "hello");
    await drained(p.res);
    await until(() => seen().slice(before).some((x) => x.what === "prompt"), "its prompt");
    assert.doesNotMatch(String(seen().slice(before).find((x) => x.what === "prompt")?.text || ""), /never your own canvas/);
  });
});
