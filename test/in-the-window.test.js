// @ts-check
// What fills a coding agent's window (src/app/agent-window): read from the session file Claude Code and Codex write,
// each request word for word, else put together from Filament's own log of what it put in; as the Context popover and
// the page beside the chat show it (GET /sessions/:id/window and /window/words).
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "../src/core/hash.js";
import { sessionFile } from "../src/app/agent-window/files.js";
import { createAgentWindows } from "../src/app/agent-window/index.js";
import { tailLogged, turnLog } from "../src/app/agent-window/log.js";
import { filamentSpans, kindLabel, textPieces } from "../src/app/agent-window/pieces.js";
import { PAD_CHANGED, PAD_CHANGED_END, padText } from "../src/core/task-pad.js";
import { CONTEXT_HEAD, UPDATE_HEAD, contextUpdate, givenBlocks, givenRecord, stateOf } from "../src/adapters/agents/context.js";
import { TAIL_HEAD } from "../src/app/agent/tool-tail.js";
import { Archive } from "../src/services/memory/archive.js";
import { windowLines, windowOf } from "../src/cli/chat-window.js";
import { alike, drawnParts, filamentIn } from "../src/ui/harness/lib/agent-window.js";
import { FAKE_ACP_AGENT, startApp } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { scratchDir } from "./helpers/scratch.js";
import { removeDirs, until } from "./helpers/wait.js";

const dir = scratchDir("filament-window-");
after(() => removeDirs(dir));

const T0 = Date.parse("2026-12-20T10:00:00Z");
const iso = (/** @type {number} */ s) => new Date(T0 + s * 1000).toISOString();
/** A message as Claude Code hashes one: its objects' names in order. @param {any} v @returns {any} */
const ordered = (v) => (Array.isArray(v) ? v.map(ordered) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordered(v[k])])) : v);
const hashOf = (/** @type {any} */ m) => sha256(JSON.stringify(ordered(m)));

/** A Claude Code session file, line by line, as it writes one. */
function claudeLog() {
  /** @type {string[]} */
  const lines = [];
  const add = (/** @type {any} */ o) => void lines.push(JSON.stringify(o));
  let n = 0;
  return {
    lines,
    text: () => `${lines.join("\n")}\n`,
    /** @param {string} hash @param {string[]} system @param {any[]} tools */
    shape: (hash, system, tools) => add({ type: "api-request-shape", shapeHash: hash, shape: { system: system.map((text) => ({ type: "text", text })), tools } }),
    /** @param {any} message @param {number} s */
    blob: (message, s) => (add({ type: "api-request-blob", hash: hashOf(message), message, timestamp: iso(s) }), hashOf(message)),
    /** @param {any} message @param {number} s  a line of the transcript's */
    said: (message, s) => add({ parentUuid: "p", isSidechain: false, type: message.role, message: message.role === "assistant" ? { model: "claude-opus-5", id: message.id, ...message } : message, timestamp: iso(s) }),
    /** @param {{ shape: string, tail: string[], base?: string, keep?: number, s: number, source?: string }} o */
    request: ({ shape, tail, base, keep, s, source = "sdk" }) => (add({ type: "api-request", id: `r${++n}`, ...(base ? { base, keep } : {}), shapeHash: shape, tail: tail.map((hash) => ({ hash })), querySource: source, timestamp: iso(s) }), `r${n}`),
    /** @param {number} input @param {number} s */
    counted: (input, s) => add({ isSidechain: false, type: "assistant", message: { model: "claude-opus-5", id: `m${s}`, role: "assistant", content: [{ type: "text", text: "." }], usage: { input_tokens: 2, cache_creation_input_tokens: 8, cache_read_input_tokens: input - 10 } }, timestamp: iso(s) }),
    /** @param {number} before @param {number} afterwards @param {number} s */
    cut: (before, afterwards, s) => add({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: before, postTokens: afterwards }, timestamp: iso(s) }),
  };
}
const text = (/** @type {string} */ role, /** @type {string} */ words) => ({ role, content: [{ type: "text", text: words }] });
const block = (/** @type {string} */ kind, /** @type {string} */ words, family = "context") => `<filament-${family} kind="${kind}">\n${words}\n</filament-${family}>`;
const BACK = "[Filament: You compacted your context just now, and its summary may have left out what stands: here is the task graph.]\n\n1. Mend the lights";
const partsIn = (/** @type {readonly { part: string }[]} */ pieces) => pieces.map((p) => p.part);

/** The session a test reads: two requests, a compaction, after which Claude Code writes its system prompt again, and two more. */
function twoStretches() {
  const log = claudeLog();
  const shape = () => log.shape("aa11", ["You are Claude Code.", `${CONTEXT_HEAD}\n\n${block("work", "Read the code first.")}`], [{ name: "Bash", description: "Runs a command", input_schema: {} }, { name: "mcp__filament__tasks", description: "The task graph", input_schema: {} }, { name: "mcp__github__get_me", description: "Who", input_schema: {} }]);
  shape();
  const ask = log.blob(text("user", "Make the lights follow the round"), 1);
  const r1 = log.request({ shape: "aa11", tail: [ask], s: 1 });
  log.counted(90_000, 2);
  const call = { role: "assistant", id: "msg1", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "git status" } }] };
  log.said(call, 3);
  const result = { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "clean" }] };
  log.said(result, 4);
  // The two messages stand in the transcript alone: the request names them by the hash of its lines joined.
  const { id: _id, ...asSent } = call;
  log.request({ shape: "aa11", base: r1, keep: 1, tail: [hashOf(asSent), hashOf(result)], s: 5 });
  log.counted(91_000, 6);
  log.cut(91_000, 20_000, 10);
  const summary = log.blob(text("user", "This session is being continued from a previous conversation. The lights are half done."), 11);
  const again = log.blob(text("system", "<system-reminder>\nNote: lights.gd was read or changed before this conversation was summarized\n</system-reminder>"), 11);
  shape();
  const r3 = log.request({ shape: "aa11", tail: [summary, again], s: 12 });
  log.counted(30_000, 13);
  const hook = log.blob(text("system", `PostToolUse:Bash hook additional context: ${BACK}`), 14);
  log.request({ shape: "aa11", base: r3, keep: 2, tail: [hook], s: 15 });
  log.counted(31_000, 16);
  return log;
}

describe("Claude Code's session file", () => {
  test("the window is what its newest request sent: whose each piece is, a message its transcript alone holds, its own count", async () => {
    const file = join(dir, "claude-1.jsonl");
    writeFileSync(file, claudeLogBefore(twoStretches()));
    const f = sessionFile(file, { agent: "claude-code", whose: "Claude Code's" });
    await f.refresh();
    const w = /** @type {NonNullable<ReturnType<typeof f.window>>} */ (f.window());
    assert.equal(w.whole, true, "every message it names was found");
    assert.equal(w.held, 91_000);
    assert.deepEqual(partsIn(w.pieces), ["own", "filament", "filament", "tools", "filament", "mcp", "person", "work", "work"]);
    const labels = w.pieces.map((p) => p.label);
    assert.deepEqual(labels.slice(1, 6), ["How to read Filament's context", "How to work here", "Claude Code's own tools (1)", "Filament's tools (1)", "github (1 tool)"]);
    assert.equal(await f.words(String(w.pieces[6].ref)), "Make the lights follow the round");
    assert.equal(await f.words(String(w.pieces[2].ref)), block("work", "Read the code first."), "a block of Filament's, cut out of the system prompt it stands in");
    assert.equal(await f.words(String(w.pieces[7].ref)), 'Bash\n{\n  "command": "git status"\n}');
  });

  test("a compaction ends a stretch: what it held before and after, what its first request had, and what Filament put in since, as the file grows", async () => {
    const file = join(dir, "claude-2.jsonl");
    const log = twoStretches();
    writeFileSync(file, log.text());
    const f = sessionFile(file, { agent: "claude-code" });
    await f.refresh();
    const w = /** @type {NonNullable<ReturnType<typeof f.window>>} */ (f.window());
    assert.deepEqual(partsIn(w.pieces).slice(6), ["summary", "own", "filament"]);
    assert.equal(w.pieces.at(-1)?.back, true, "what Filament put back is told apart");
    assert.equal(f.more(), true, "the stretch before it is read when asked for");
    const [first, last] = await f.stretches({ all: true });
    assert.deepEqual([first.before, first.counted, last.before, last.after, last.counted, last.trigger], [0, 90_000, 91_000, 20_000, 30_000, "auto"]);
    assert.deepEqual(partsIn(last.first).slice(6), ["summary", "own"]);
    assert.deepEqual(last.filament.filter((p) => p.back).map((p) => p.label), ["What came back after its compaction"]);
    assert.equal(f.more(), false);
    // The next lines are read from where it stopped.
    const note = text("system", `PostToolUse:Bash hook additional context: [Filament: your background command bg_1 ended]`);
    const line = JSON.stringify({ type: "api-request-blob", hash: hashOf(note), message: note, timestamp: iso(20) });
    appendFileSync(file, `${line}\n${JSON.stringify({ type: "api-request", id: "r9", base: "r4", keep: 3, shapeHash: "aa11", tail: [{ hash: hashOf(note) }], querySource: "sdk", timestamp: iso(21) })}\n`);
    await f.refresh();
    assert.equal(f.window()?.pieces.at(-1)?.label, "A background command's result");
  });

  test("a sub-agent's request, a line cut short and one it does not know are passed over", async () => {
    const file = join(dir, "claude-3.jsonl");
    const log = twoStretches();
    const other = log.blob(text("user", "Look at the shells"), 30);
    log.request({ shape: "aa11", tail: [other], s: 31, source: "agent:custom" });
    writeFileSync(file, `${log.text()}{"type":"api-request","id":"r7","ta`);
    const f = sessionFile(file, { agent: "claude-code" });
    await f.refresh();
    assert.deepEqual(partsIn(f.window()?.pieces || []).slice(6), ["summary", "own", "filament"]);
    writeFileSync(file, "not a session\n");
    await f.refresh();
    assert.equal(f.window(), null, "a file that is no longer the one it read is read anew");
  });
});

/** The session's lines before its compaction. @param {ReturnType<typeof claudeLog>} log */
function claudeLogBefore(log) {
  return `${log.lines.slice(0, log.lines.findIndex((l) => l.includes("compact_boundary"))).join("\n")}\n`;
}

describe("Codex's rollout", () => {
  test("the window is what its newest compaction left and the items since", async () => {
    const file = join(dir, "rollout.jsonl");
    const line = (/** @type {string} */ type, /** @type {any} */ payload, /** @type {number} */ s) => `${JSON.stringify({ timestamp: iso(s), type, payload })}\n`;
    const message = (/** @type {string} */ role, /** @type {string[]} */ words, /** @type {string[]} */ kinds = []) => ({ type: "message", role, content: words.map((t) => ({ type: "input_text", text: t })), ...(kinds.length ? { internal_chat_message_metadata_passthrough: { content_item_kinds: kinds } } : {}) });
    writeFileSync(file, [
      line("session_meta", { id: "t", base_instructions: { text: "You are Codex." } }, 0),
      line("response_item", message("user", ["Balance the claws"]), 1),
      line("response_item", { type: "function_call", name: "shell", call_id: "c1", arguments: "ls" }, 2),
      line("response_item", { type: "function_call_output", call_id: "c1", output: "claws.gd" }, 3),
      line("token_usage_record", { usage: { input_tokens: 50_000 } }, 4),
      line("compacted", { message: "", replacement_history: [message("developer", ["You are Codex.", `${UPDATE_HEAD}\n\n${block("tasks", "Use tasks.")}`], ["model.base_instructions", "client"]), { type: "compaction", encrypted_content: "A".repeat(4000) }], latest_token_usage_record: { usage: { input_tokens: 50_000 } } }, 10),
      line("response_item", message("developer", [BACK], ["hooks.additional_context"]), 11),
      line("token_usage_record", { usage: { input_tokens: 12_000 } }, 12),
    ].join(""));
    const f = sessionFile(file, { agent: "codex" });
    await f.refresh();
    const w = /** @type {NonNullable<ReturnType<typeof f.window>>} */ (f.window());
    assert.equal(w.held, 12_000);
    assert.deepEqual(partsIn(w.pieces), ["own", "filament", "filament", "summary", "filament"]);
    assert.equal(w.pieces[3].ref, undefined, "its summary is sealed: a size, and no words");
    assert.equal(await f.words(String(w.pieces[2].ref)), block("tasks", "Use tasks."));
    const all = (await f.stretches({ all: true })).filter((s) => s.before > 0);
    assert.deepEqual(all.map((s) => [s.before, s.counted, s.filament.filter((p) => p.back).length]), [[50_000, 12_000, 1]]);
  });
});

describe("Filament's words among another's", () => {
  test("its blocks, its heads and the words its log holds; what stands between is the other's", () => {
    const words = `The result.\n\n${TAIL_HEAD}\n\nThe person is waiting.`;
    assert.deepEqual(filamentSpans(words).map((s) => words.slice(s.from, s.to)), [`${TAIL_HEAD}\n\nThe person is waiting.`]);
    assert.deepEqual(textPieces(words, { part: "work", label: "Bash", ref: "1-2.0" }).map((p) => [p.part, p.ref]), [["work", "1-2.0.0.13"], ["filament", `1-2.0.13.${words.length}`]]);
    const mine = Object.assign((/** @type {string} */ t) => (t.includes("Mind the tide.") ? [{ from: t.indexOf("Mind the tide."), to: t.indexOf("Mind the tide.") + 14, label: "A note as it worked" }] : []), { since: T0 });
    assert.deepEqual(partsIn(textPieces("Done. Mind the tide.", { part: "person", label: "Your messages", ref: "r", mine })), ["person", "filament"]);
    // A hook's answer the log does not hold, since it is kept, is the person's own hook's.
    assert.deepEqual(partsIn(textPieces("Lint passed.", { part: "person", label: "Said by your own hooks", ref: "r", all: true, mine, at: T0 + 5 })), ["person"]);
    assert.deepEqual([padText(["Working on now: nothing now"]), `${PAD_CHANGED}\nWorking on now: nothing now\n${PAD_CHANGED_END}`].map((t) => textPieces(t, { part: "filament", label: "x", ref: "r" })[0].label), ["Its scratch pad", "Its scratch pad"]);
    assert.equal(kindLabel("rules-of-play"), "Rules of play", "a kind with no name of its own here is said by its own");
  });
});

/** @param {Archive} archive @param {number} [turns] */
function chatIn(archive, turns = 2) {
  const project = archive.ensureProject("C:\\proj\\crab");
  archive.db.prepare("INSERT INTO chains (id, project_id, title, started_at, last_at) VALUES ('hs-1', ?, 'Lights', 1, 1)").run(project.id);
  for (let n = 1; n <= turns; n++) archive.db.prepare("INSERT INTO turns (chain_id, n, started_at) VALUES ('hs-1', ?, ?)").run(n, T0 + n * 60_000);
  return "hs-1";
}

describe("Filament's log of what it put in", () => {
  test("a turn's blocks, the words as it worked, a compaction and what came back, each with its words; what did not go in is taken out; it goes with its chat", () => {
    const archive = new Archive({ file: join(dir, "log-1.db") });
    try {
      const chain = chatIn(archive);
      const turn = Number(archive.db.prepare("SELECT id FROM turns WHERE n = 2").get()?.id);
      const log = turnLog({ archive, chain, turn: () => turn, session: () => "s1", upstream: "cc" });
      const state = stateOf(null);
      const b = (/** @type {string} */ id, /** @type {string} */ words) => ({ id, text: block(id, words) });
      const opened = [b("work", "Read first."), b("tasks", "Use tasks.")];
      const update = contextUpdate(state, [b("goal", "Ship the lights")]);
      const given = givenRecord({ opened, update, recall: [b("recall", "It was blue")], copy: { history: "turn 1" } });
      assert.deepEqual(givenBlocks(given).map((x) => [x.way, x.id]), [["system", "work"], ["system", "tasks"], ["copy", "copy"], ["prompt", "goal"], ["prompt", "recall"]]);
      assert.equal(JSON.stringify(given).includes("Read first."), false, "the record itself holds no word of them");
      log.began(given);
      log.compacted({ tokensBefore: 90_000, tokensAfter: 20_000 });
      log.said(BACK, { back: true });
      log.said("[Filament: never taken]")();
      tailLogged(archive, chain, `${TAIL_HEAD}\n\nThe person is waiting.`);
      const rows = archive.given.of(chain);
      assert.deepEqual(rows.map((r) => [r.way, r.what, r.turn]), [["system", "work", 2], ["system", "tasks", 2], ["copy", "copy", 2], ["prompt", "goal", 2], ["prompt", "recall", 2], ["compaction", "", 2], ["turn", "back", 2], ["tail", "note", 2]]);
      assert.equal(archive.given.words(chain, rows[6].id), BACK.trim());
      assert.equal(archive.given.words("hs-2", rows[6].id), null, "another chat's words are not told by this one's number");
      log.compacted({ result: "failed" });
      assert.equal(archive.given.of(chain).length, 8);
      archive.db.prepare("DELETE FROM chains WHERE id = ?").run(chain);
      assert.equal(archive.given.of(chain).length, 0);
      assert.deepEqual(archive.given.add({ chain }, [{ way: "turn", what: "note", tokens: 1, text: "late" }]), [], "a chat that is gone takes no more");
    } finally {
      archive.close();
    }
  });

  test("the window of an agent whose session file is not read: what stood, what came since its compaction, and the rest not itemised", async () => {
    const archive = new Archive({ file: join(dir, "log-2.db") });
    try {
      const chain = chatIn(archive);
      const log = turnLog({ archive, chain, turn: () => null, session: () => "s1", upstream: "qoder" });
      log.began(givenRecord({ opened: [{ id: "work", text: block("work", "Read first.") }], update: null, recall: [] }));
      log.said("[Filament: before it compacted]");
      log.compacted({ tokensBefore: 90_000, tokensAfter: 20_000 });
      log.said(BACK, { back: true });
      archive.db.prepare("UPDATE turns SET meta_json = ? WHERE n = 2").run(JSON.stringify({ facts: { context: { held: 40_000, own: 9000 } } }));
      const windows = createAgentWindows({ archive: () => archive, upstream: () => ({ id: "qoder", name: "Qoder", type: "acp", acp: { command: "qodercli" } }), records: () => [] });
      const w = /** @type {import("../src/app/agent-window/index.js").WindowNow} */ (await windows.now(chain, { full: true }));
      assert.deepEqual([w.source, w.held, w.cuts, w.last?.before, w.last?.after], ["log", 40_000, 1, 90_000, 20_000]);
      assert.equal(w.parts.find((p) => p.part === "own")?.tokens, 9000);
      assert.ok((w.parts.find((p) => p.part === "rest")?.tokens || 0) > 30_000);
      const ours = (w.pieces || []).filter((p) => p.part === "filament");
      assert.deepEqual(ours.map((p) => [p.label, !!p.back]), [["How to work here", false], ["What came back after its compaction", true]], "a note its compaction took is not held");
      assert.equal(await windows.words(chain, String(ours[1].ref)), BACK);
      assert.equal(await windows.now("hs-9"), null);
    } finally {
      archive.close();
    }
  });

  test("Claude Code's chat is read from its session file, in the folder its account names", async () => {
    const archive = new Archive({ file: join(dir, "log-3.db") });
    try {
      const chain = chatIn(archive);
      turnLog({ archive, chain, turn: () => null, session: () => "5f0e-1", upstream: "cc" }).said("[Filament: a note]");
      const home = join(dir, "home");
      mkdirSync(join(home, "projects", "C--proj-crab"), { recursive: true });
      writeFileSync(join(home, "projects", "C--proj-crab", "5f0e-1.jsonl"), twoStretches().text());
      const windows = createAgentWindows({ archive: () => archive, upstream: () => ({ id: "cc", name: "Claude Code", type: "acp", acp: { command: "claude-agent-acp", env: { CLAUDE_CONFIG_DIR: home } } }), records: () => [], env: {} });
      const w = /** @type {import("../src/app/agent-window/index.js").WindowNow} */ (await windows.now(chain));
      assert.deepEqual([w.source, w.held, w.cuts, w.more, w.last?.before, w.last?.after], ["file", 31_000, 1, true, 91_000, 30_000], "after: what its first request after it held, by its own count");
      assert.equal(w.pieces, undefined, "the popover's read tells the parts alone");
      assert.equal(w.parts.reduce((n, p) => n + p.tokens, 0), 31_000, "the parts add up to what it counted");
      assert.ok((w.last?.back || 0) > 0 && (w.last?.summary || 0) > 0);
    } finally {
      archive.close();
    }
  });
});

// (fails before: yes — the second read of 12-27: the file was kept by its account and thread, so once Codex had a folder
// of its own the view went on reading the thread's old copy)
test("a Codex chat is read where its thread stands: in the folder its account ran in before, then in the one it has now", async () => {
  const archive = new Archive({ file: join(dir, "log-4.db") });
  try {
    const chain = chatIn(archive), was = join(dir, "codex-was"), now = join(dir, "codex-now");
    turnLog({ archive, chain, turn: () => null, session: () => "7c1d-9", upstream: "codex" }).said("[Filament: a note]");
    const rollout = (/** @type {string} */ home, /** @type {number} */ held) => {
      mkdirSync(join(home, "sessions", "2026", "12", "20"), { recursive: true });
      writeFileSync(join(home, "sessions", "2026", "12", "20", "rollout-2026-12-20T10-00-00-7c1d-9.jsonl"), [
        { timestamp: iso(0), type: "session_meta", payload: { id: "7c1d-9", base_instructions: { text: "You are Codex." } } },
        { timestamp: iso(1), type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Balance the claws" }] } },
        { timestamp: iso(2), type: "token_usage_record", payload: { usage: { input_tokens: held } } },
      ].map((l) => `${JSON.stringify(l)}\n`).join(""));
    };
    rollout(was, 50_000);
    const up = { id: "codex", name: "Codex", type: "codex", acp: { home: now } };
    const windows = createAgentWindows({ archive: () => archive, upstream: () => up, records: () => [], former: () => [was] });
    assert.equal((await windows.now(chain))?.held, 50_000);
    rollout(now, 60_000);
    assert.equal((await windows.now(chain))?.held, 60_000);
  } finally {
    archive.close();
  }
});

describe("over the admin API", () => {
  test("a coding agent's chat: its window, whole when asked, and a piece's words; none for a chat no agent ran", async () => {
    const shim = await startApp({ memory: true, configure(cfg, { dataDir }) {
      cfg.upstreams = [{ id: "coder", name: "Coder", type: "acp", enabled: true, acp: { command: NODE, args: [FAKE_ACP_AGENT], cwdDefault: dataDir } }];
      cfg.routes = [{ match: "coder/*", upstream: "coder", upstreamModel: "{1}", enabled: true }];
      cfg.agentLoop = { enabled: true, permissions: "edit", roots: [dataDir], readerModel: "" };
    } });
    try {
      const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: shim.dataDir, model: "coder/fake-a", preset: "plain" } });
      const id = encodeURIComponent(String((await made.json()).id));
      const read = async (/** @type {string} */ path) => (await shim.api(`/api/sessions/${id}/window${path}`)).json();
      assert.deepEqual(await read(""), { window: null }, "nothing sent yet");
      await (await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "Mend the lights ~holds 120000", stream: true, runEvents: true } })).text();
      const { window: w } = await until(async () => { const r = await read("?full=1"); return r.window?.held === 120_000 ? r : null; }, "the agent's count on its turn");
      assert.equal(w.source, "log");
      const ours = w.pieces.filter((/** @type {any} */ p) => p.part === "filament");
      assert.ok(ours.length > 0, "what Filament put in");
      const { words } = await read(`/words?ref=${encodeURIComponent(ours[0].ref)}`);
      assert.match(words, /Filament/);
      assert.equal((await shim.api(`/api/sessions/${id}/window/words?ref=g999999`)).status, 404);
      // `filament chats window`: names and sizes, and no word of the chat.
      const printed = await windowOf({ get: async (/** @type {string} */ path) => (await shim.api(`/api${path}`)).json() }, decodeURIComponent(id));
      const lines = windowLines(printed);
      assert.match(lines[0], /^Coder held 120,000 tokens at its newest request, by its own count/);
      assert.ok(lines.some((l) => /^From Filament · [\d,]+$/.test(l)) && lines.some((l) => /^ {2}How to work here · \d+ · turn 1$/.test(l)), lines.join("\n"));
      assert.doesNotMatch(JSON.stringify(printed), /Mend the lights|"says"|"ref"/);
      assert.equal((await shim.api("/api/sessions/hs-none/window")).status, 404);
    } finally {
      await shim.stop();
    }
  });
});

describe("as the page draws it", () => {
  const p = (/** @type {any} */ part, /** @type {string} */ label, /** @type {number} */ tokens, back = false) => ({ part, label, tokens, ...(back ? { back: true } : {}) });
  test("the parts in groups, alike pieces as one, Filament's by when they went in", () => {
    const parts = drawnParts(/** @type {any} */ ({ parts: [{ part: "own", tokens: 5, n: 1 }, { part: "tools", tokens: 7, n: 1 }, { part: "person", tokens: 2, n: 1 }, { part: "agent", tokens: 3, n: 2 }, { part: "rest", tokens: 0, n: 0 }] }));
    assert.deepEqual(parts.map((d) => [d.label("Codex"), d.tokens]), [["Codex's own", 12], ["Messages", 5]]);
    assert.deepEqual(drawnParts(null), []);
    assert.deepEqual(alike([p("work", "Bash", 1), p("work", "Read", 9), p("work", "Bash", 3)]).map((g) => [g.label, g.tokens, g.pieces.length]), [["Read", 9, 1], ["Bash", 4, 2]]);
    const got = filamentIn([p("filament", "work", 1), p("summary", "s", 2), p("filament", "back", 3, true)], [p("filament", "back 2", 4, true), p("filament", "note", 5)]);
    assert.deepEqual([got.standing, got.back, got.notes].map((l) => l.map((x) => x.label)), [["work"], ["back", "back 2"], ["note"]]);
  });
});
