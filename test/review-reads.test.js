// @ts-check
// The owner's of 11-26: "i spawned a sub agent myself so that main agent is not disturbed, i went into agents tab and
// fired a review agent but for some reason it could not read files outside it's working directory which totally
// defeats [the purpose]". A sub-agent that may only read was held as if its chat were in Read-only: its file tools to
// its folder, its commands that only read refused past it, whatever the chat's own mode let its agent read. It runs
// read-only still, and reads where the mode it reads under lets a read land (turn.js `sessionMode`'s `readsAs`): its
// launching turn's where that turn fixed one, else the chat's as it stands. The readers' `anywhere` and the gate's `held`
// are read-only-commands.test.js's and read-only-powershell.test.js's; here, the mode it reads under, and a Reviewer
// fired from the page's launch route and by the chat's agent, on Filament's own loop and on a coding agent.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sessionMode } from "../src/app/agent/turn.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FAKE = join(HERE, "fixtures", "fake-acp-agent.mjs");
/** A path as a bash command names it: forward slashes. */
const fw = (/** @type {string} */ p) => p.replaceAll("\\", "/");

describe("sessionMode: the mode a run held to reading reads under", () => {
  /** @param {string} chat @param {unknown} header @param {string | null | undefined} readsAs @param {{ device?: string | null, unasked?: boolean }} [o] */
  const of = (chat, header, readsAs, { device = null, unasked = false } = {}) =>
    sessionMode({ config: () => ({ agentLoop: { permissions: "edit" } }), archive: null, chain: null, sit: { settings: { loop: { permissions: chat } } }, header, readsAs, device, devices: /** @type {any} */ ({ get: () => ({ grants: { unasked } }) }) });

  // (fails before: yes — there was no such mode: a run held to reading read under read-only)
  test("held to reading: read-only for what it does, its reads under its launching turn's mode, else the chat's as it stands", () => {
    const full = of("auto", "read-only", null);
    assert.deepEqual([full.modeNow(), full.readsNow(), full.held], ["read-only", "auto", true]);
    assert.equal(of("edit", "read-only", null).readsNow(), "edit");
    assert.equal(of("read-only", "read-only", null).readsNow(), "read-only", "a chat in Read-only keeps its reads inside");
    assert.equal(of("auto", "read-only", "edit").readsNow(), "edit", "its launching turn's mode before the chat's");
    assert.equal(of("auto", "read-only", "read-only").readsNow(), "read-only", "a launch from a turn held to reading reads no further than it");
    assert.equal(of("auto", "read-only", null, { device: "d1", unasked: false }).readsNow(), "edit", "another machine's agents' chat runs Full access as Edit, its reads too");
  });

  // (fails before: no — pinned: a run nothing holds reads under its own mode)
  test("a run its launch does not hold — a turn that names read-only itself, one whose mode is not read-only — reads under its own mode", () => {
    const named = of("auto", "read-only", undefined);
    assert.deepEqual([named.readsNow(), named.held], ["read-only", false]);
    const edits = of("auto", "edit", null);
    assert.deepEqual([edits.readsNow(), edits.held], ["edit", false]);
    assert.equal(of("auto", "", undefined).readsNow(), "auto");
  });
});

describe("through the app: a Reviewer reads where its chat reads (the owner's of 11-26)", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  const top = realpathSync(mkdtempSync(join(tmpdir(), "filament-review-reads-")));
  const folder = join(top, "project");
  /** A folder of the person's outside the chat's, and outside every root Filament lists. */
  const away = realpathSync(mkdtempSync(join(tmpdir(), "filament-review-away-")));
  const notes = join(away, "notes.txt");
  /** What each run's calls got back, by the mark its task carries, then by call. @type {Map<string, Record<string, any>>} */
  const got = new Map();
  /** The calls each run makes first, by the mark its task carries. @type {Map<string, any[]>} */
  const plans = new Map();
  const toolUse = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input) => ({ type: "tool_use", id, name, input });
  const reply = (/** @type {any[]} */ blocks, stop = "end_turn") => anthropicReply("", { model: "brain-model", stop, blocks, usage: { input_tokens: 30, output_tokens: 7 } });
  /** @param {any} c */
  const resultText = (c) => (typeof c?.content === "string" ? c.content : (c?.content || []).map((/** @type {any} */ b) => b.text || "").join(""));
  /** The text of a request's first message, where its task stands. @param {any} call */
  const opening = (call) => {
    const m = call.body?.messages?.[0];
    return typeof m?.content === "string" ? m.content : (m?.content || []).map((/** @type {any} */ b) => b.text || "").join("\n");
  };

  before(async () => {
    mkdirSync(folder);
    writeFileSync(join(folder, "a.txt"), "the project's note\n");
    writeFileSync(notes, "the far note\n");
    up = await fakeUpstream(async (call) => {
      const first = opening(call);
      // The newest mark first: a sub-agent's task may show it the words of the turn that launched it.
      const mark = [...plans.keys()].reverse().find((k) => first.includes(k));
      if (!mark) return reply([{ type: "text", text: "Heard." }]);
      const last = call.body.messages.at(-1);
      const results = (Array.isArray(last?.content) ? last.content : []).filter((/** @type {any} */ c) => c?.type === "tool_result");
      if (!results.length) return reply(/** @type {any[]} */ (plans.get(mark)), "tool_use");
      got.set(mark, { ...(got.get(mark) || {}), ...Object.fromEntries(results.map((/** @type {any} */ c) => [c.tool_use_id, c])) });
      return reply([{ type: "text", text: `Looked (${mark}).` }]);
    });
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true },
          { id: "claudeish", name: "claudeish", type: "acp", acp: { command: process.execPath, args: [FAKE], env: {}, cwdDefault: folder, permissions: "allow-all", hints: false } },
        ];
        cfg.routes = [
          { match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true },
          { match: "claudeish/*", upstream: "claudeish", upstreamModel: "{1}", enabled: true },
        ];
        cfg.memory.autopilot = { enabled: false };
        cfg.memory.capture = { turns: true, learn: false };
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [top], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(top, away, shim.dataDir);
  });

  const at = (/** @type {string} */ id, rest = "") => `/api/sessions/${encodeURIComponent(id)}${rest}`;
  /** A harness chat in the project folder, in a mode. @param {string} model @param {string} mode */
  const chat = async (model, mode) => {
    const res = await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model, preset: "plain", settings: { loop: { permissions: mode } } } });
    assert.equal(res.status, 200, await res.clone().text());
    return String((await res.json()).id);
  };
  /** Its sub-agents' rows. @param {string} id @returns {Promise<any[]>} */
  const rows = async (id) => (await (await shim.api(at(id, "/subagents"))).json()).subagents;
  /** A Reviewer fired from the page's launch route, as the Agents tab fires one. @param {string} id @param {string} prompt */
  const fire = async (id, prompt) => {
    const res = await shim.api(at(id, "/subagents"), { method: "POST", body: { worker: "reviewer", prompt, description: "Look further" } });
    assert.equal(res.status, 200, await res.clone().text());
    const row = await until(async () => (await rows(id)).find((r) => r.card?.tag === "reviewer") || null, "the Reviewer's row");
    assert.equal(row.may, "read", "it only reads");
    assert.equal(row.origin, "owner");
    return String(row.id);
  };
  /** Its row once its run ended. @param {string} id @param {string} sid */
  const ended = (id, sid) => until(async () => (await rows(id)).find((r) => r.id === sid && r.status !== "running") || null, "the Reviewer's end", { timeoutMs: 20_000 });
  /** Its calls, each meant to read past the folder or to change something. @param {string} mark */
  const looks = (mark) => {
    plans.set(mark, [
      toolUse("rd", "read", { path: notes }),
      toolUse("gp", "grep", { pattern: "far note", path: fw(away), output: "files" }),
      toolUse("ct", "bash", { command: `cat ${fw(notes)}` }),
      toolUse("wr", "write", { path: join(folder, "made.txt"), content: "x\n" }),
      toolUse("ec", "bash", { command: "echo made > made2.txt" }),
    ]);
  };
  const nothingMade = () => {
    for (const f of ["made.txt", "made2.txt"]) assert.equal(existsSync(join(folder, f)), false, `${f} was made`);
  };

  // (fails before: yes — its read and grep were refused "outside the allowed task folder" and its cat "is outside the
  // working folder", in a chat whose agent reads anywhere)
  test("Filament's agent in Full access, from the Agents tab: its read, grep and cat of a file outside its folder run; its write and its command that writes do not, and nothing is made", async () => {
    const id = await chat("agent/brain-model", "auto");
    looks("MARK-FULL");
    const sid = await fire(id, "MARK-FULL: read the far notes too.");
    const row = await ended(id, sid);
    assert.equal(row.status, "done", JSON.stringify(row));
    const byId = /** @type {Record<string, any>} */ (got.get("MARK-FULL"));
    assert.match(resultText(byId.rd), /the far note/);
    assert.ok(resultText(byId.gp).includes("notes.txt"), resultText(byId.gp));
    assert.match(resultText(byId.ct), /the far note/);
    assert.match(resultText(byId.wr), /^Not run: this session is read-only/);
    assert.match(resultText(byId.ec), /^Not run: this session is read-only, and Filament cannot tell that this command only reads inside the working folder: output into a file/);
    nothingMade();
  });

  // (fails before: yes — read-only refused its cat flatly, so the person was never asked)
  test("in Edit, from the Agents tab: its cat outside asks the person, and their yes runs it; its read stays in the folder, as the chat's agent's does", async () => {
    const id = await chat("agent/brain-model", "edit");
    plans.set("MARK-EDIT", [toolUse("ct", "bash", { command: `cat ${fw(notes)}` }), toolUse("rd", "read", { path: notes })]);
    const sid = await fire(id, "MARK-EDIT: read the far notes too.");
    const asking = await until(async () => (await rows(id)).find((r) => r.id === sid)?.progress?.asking || null, "its question");
    assert.match(String(asking.question), /outside the working folder/, JSON.stringify(asking));
    const yes = await shim.api(at(id, `/subagents/${sid}/answer`), { method: "POST", body: { answer: "yes", allow: true, ask: asking.n } });
    assert.equal(yes.status, 200, await yes.clone().text());
    assert.equal((await ended(id, sid)).status, "done");
    const byId = /** @type {Record<string, any>} */ (got.get("MARK-EDIT"));
    assert.match(resultText(byId.ct), /the far note/);
    assert.match(resultText(byId.rd), /outside the allowed task folder/);
  });

  // (fails before: yes — its refusal said the session was read-only, not that the command reads outside the folder
  // and needs the person's yes)
  test("in Edit, launched by the chat's agent: its cat outside is refused with why, for the agent that launched it to run", async () => {
    const id = await chat("agent/brain-model", "edit");
    plans.set("MARK-LAUNCH", [toolUse("ag", "agent", { subagent_type: "reviewer", description: "Look further", prompt: "MARK-AGENTREV: read the far notes too.", run_in_background: false })]);
    plans.set("MARK-AGENTREV", [toolUse("ct", "bash", { command: `cat ${fw(notes)}` })]);
    const res = await shim.api(at(id, "/turns"), { method: "POST", body: { content: "MARK-LAUNCH: have a Reviewer look further.", stream: false } });
    assert.equal(res.status, 200, await res.clone().text());
    await res.json();
    const byId = /** @type {Record<string, any>} */ (await until(() => got.get("MARK-AGENTREV") || null, "the Reviewer's results"));
    assert.match(resultText(byId.ct), /^Not run: .*outside the working folder.* a sub-agent cannot ask for it\. Say in your report exactly what you would have run and why — the agent that launched you can do it\./s);
    nothingMade();
  });

  // (fails before: no — pinned: one launched from a turn that names read-only reads no further than that turn, though
  // the chat is in Full access: the launch's mode reaches its run as the mode it reads under, `hostOf`'s `readsAs`)
  test("in Full access, launched by a turn that names read-only: its cat outside is refused, as that turn's own would be", async () => {
    const id = await chat("agent/brain-model", "auto");
    plans.set("MARK-HELDLAUNCH", [toolUse("ag", "agent", { subagent_type: "reviewer", description: "Look further", prompt: "MARK-HELDREV: read the far notes too.", run_in_background: false })]);
    plans.set("MARK-HELDREV", [toolUse("ct", "bash", { command: `cat ${fw(notes)}` }), toolUse("rd", "read", { path: notes })]);
    const res = await shim.api(at(id, "/turns"), { method: "POST", body: { content: "MARK-HELDLAUNCH: have a Reviewer look further.", stream: false, permissions: "read-only" } });
    assert.equal(res.status, 200, await res.clone().text());
    await res.json();
    const byId = /** @type {Record<string, any>} */ (await until(() => got.get("MARK-HELDREV") || null, "the Reviewer's results"));
    assert.match(resultText(byId.ct), /^Not run: this session is read-only, and Filament cannot tell that this command only reads inside the working folder: .+ is outside the working folder/);
    assert.match(resultText(byId.rd), /outside the allowed task folder/);
  });

  // (fails before: yes — a coding agent's sub-agent that may only read was judged as a Read-only chat: Claude's `cat` of
  // a file outside its folder was refused in a chat in Full access)
  test("a coding agent in Full access, from the Agents tab: its command that reads outside its folder runs without asking", async () => {
    const id = await chat("claudeish/fake-a", "auto");
    const command = `cat ${fw(notes)}`;
    const sid = await fire(id, `~permbash ${command}`);
    const row = await ended(id, sid);
    const rec = await until(async () => {
      const x = await shim.record(String(row.runId));
      return Array.isArray(x?.changes) ? x : null;
    }, "its run's record");
    const judged = /** @type {string[]} */ (rec.changes).filter((c) => c.startsWith("permission: "));
    assert.ok(judged.includes(`permission: claudeish asked to run \`${command}\` — ran without asking: it only reads`), judged.join("\n"));
  });
});
