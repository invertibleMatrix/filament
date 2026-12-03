// @ts-check
// s6 g-results: an answer within the budget its reader keeps whole (core/result-fit.js), else its head and Filament's
// pointer to the whole, read back a part at a time, each part within the same budget, the parts joined every character
// of it; and the store that keeps the whole for its conversation alone (app/result-store.js).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEAST_BUDGET, answerText, fitAnswer, fittedResult, partOf, partText, pointerOf, recallCall, resultBudget } from "../src/core/result-fit.js";
import { createResultStore } from "../src/app/result-store.js";
import { limitsNamed, toolLimitsAt } from "../src/core/tool-limits.js";
import { McpToolServer } from "../src/http/mcp.js";
import { MCP_DOOR } from "../src/core/mcp-door.js";
import { resultRef } from "../src/app/sessions/shapes.js";
import { recall, recallAsync } from "../src/app/sessions/recall.js";
import { filedParts } from "../src/app/served-answer.js";
import { PDFTOTEXT } from "../src/adapters/tools/pdf.js";
import { BINARY_RESULT } from "../scripts/parity-probe-limits.mjs";
import { removeDirs } from "./helpers/wait.js";

/** A long answer in lines, some of them not ASCII: a pair of halves and three-byte characters among them. */
const LONG = Array.from({ length: 4000 }, (_, i) => `line ${i}: ${i % 7 === 0 ? "😀 漢字 " : ""}${"x".repeat(i % 50)}`).join("\n");

/** Every part of a kept answer read from `from` on, as a reader of the pointer would. @param {string} text @param {number} from @param {number} budget */
const readOn = (text, from, budget) => {
  const parts = [];
  for (let at = from, n = 0; n < 1000; n++) {
    const p = partOf(text, at, budget, pointerOf(text));
    parts.push(p);
    if (p.to >= text.length) break;
    assert.ok(p.text.includes(recallCall(pointerOf(text), p.to)), "it says where the next starts");
    at = p.to;
  }
  return parts;
};

describe("an answer fitted to its reader's budget (s6 g-results)", () => {
  test("each probed agent's budget is a margin under what its program keeps whole; none where nothing was cut", () => {
    assert.equal(resultBudget(toolLimitsAt("claude-code", "0.93.0")), 45_000);
    assert.equal(resultBudget(toolLimitsAt("codex", "0.163.0")), 36_000);
    assert.equal(resultBudget(toolLimitsAt("antigravity-acp", "1.5.15")), 9_281);
    assert.equal(resultBudget(null), null);
    assert.equal(resultBudget(/** @type {any} */ ({ results: { wholeUpTo: null, past: null } })), null);
  });

  // (fails before: yes — no head and pointer reached an agent; the loop's cut said "ask the tool for a narrower result")
  test("an answer past the budget is its head and the call that reads on; the parts read on join to every character", () => {
    const budget = 9_281;
    assert.deepEqual(fitAnswer("short", budget, "00000000"), { text: "short", cut: false });
    const ref = pointerOf(LONG);
    assert.equal(ref, resultRef(LONG), "the pointer the chat's record names a result by");
    const fit = fitAnswer(LONG, budget, ref);
    assert.equal(fit.cut, true);
    assert.ok(Buffer.byteLength(fit.text) <= budget, `the head and its line within the budget: ${Buffer.byteLength(fit.text)}`);
    const head = partText(fit.text);
    assert.ok(LONG.startsWith(head), "its head as the answer starts");
    assert.match(fit.text, new RegExp(`\\(${LONG.length.toLocaleString("en-US")} in all\\) are kept whole; filament_recall\\(\\{ result: "r:${ref}", from: ${head.length} \\}\\) reads on from here`));
    const parts = readOn(LONG, head.length, budget);
    for (const p of parts) assert.ok(Buffer.byteLength(p.text) <= budget, `a part within the budget: ${Buffer.byteLength(p.text)}`);
    assert.equal(head + parts.map((p) => partText(p.text)).join(""), LONG, "every character, once");
    assert.match(parts.at(-1)?.text ?? "", /: the answer's end\]$/);
    assert.ok(parts.length > 5, `in parts: ${parts.length}`);
  });

  test("a part never starts inside a character, a read past the end reads none, and the least budget still moves on", () => {
    const text = `${"😀".repeat(3000)}`;
    const odd = partOf(text, 1, LEAST_BUDGET, pointerOf(text));
    assert.equal(odd.from, 0, "a pair's low half starts with its high one");
    const past = partOf(text, text.length + 5, LEAST_BUDGET, pointerOf(text));
    assert.equal(past.to, past.from);
    assert.match(past.text, /nothing is past/);
    const tiny = readOn(text, 0, 10);
    assert.equal(tiny.map((p) => partText(p.text)).join(""), text);
  });

  test("an answer's words are its texts and its resources' texts, else its structured content; one not kept is cut saying why", () => {
    const res = { content: [{ type: "text", text: "head" }, { type: "resource", resource: { uri: "file:///r.txt", mimeType: "text/plain", text: "R".repeat(5000) } }, { type: "image", data: "AA==", mimeType: "image/png" }] };
    assert.equal(answerText(res), `head\n[file:///r.txt]\n${"R".repeat(5000)}`);
    const fitted = fittedResult(res, 3_000, pointerOf(answerText(res)));
    assert.deepEqual(fitted.content.map((/** @type {any} */ c) => c.type), ["text", "image"], "the resource's words in the head, the picture after it");
    assert.ok(Buffer.byteLength(fitted.content[0].text) <= 3_000);
    assert.equal(answerText({ content: [], structuredContent: { rows: [1, 2] } }), '{"rows":[1,2]}', "structured content where it said nothing else");
    const notKept = fitAnswer(LONG, 9_281, null, "it is past a conversation's share");
    assert.ok(Buffer.byteLength(notKept.text) <= 9_281);
    assert.match(notKept.text, /\n…\[Filament: [\d,]+ more characters of this answer \([\d,]+ in all\) could not be kept \(it is past a conversation's share\): ask the tool for less of it\]$/);
    assert.equal(LONG.startsWith(partText(notKept.text)), true);
  });
});

describe("recall of a kept answer, a part at a time (s6 g-results)", () => {
  /** Every part recall hands back from `from` on, the calls each part's line names followed. @param {(from: number) => string} ask */
  const partsOf = (ask) => {
    /** @type {string[]} */
    const parts = [];
    for (let from = 0, n = 0; n < 1000; n++) {
      const text = ask(from);
      parts.push(text);
      const next = /filament_recall\(\{ result: "r:[0-9a-f]{8}", from: (\d+) \}\) reads the next part\]$/.exec(text);
      if (!next) break;
      from = Number(next[1]);
    }
    return parts;
  };
  /** A part's words of the answer: its header and its line taken off. @param {string} text */
  const body = (text) => partText(text.slice(text.indexOf(":\n") + 2));

  // (fails before: yes — recall read back the first 30,000 characters, and its line pointed at the same call)
  test("a pointer reads back from what Filament kept for the conversation, with no chat, each part within the reader's budget; the chat's record's too", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "filament-results-"));
    t.after(() => removeDirs(dir));
    const store = createResultStore({ dir, sweepEveryMs: null });
    const ref = await store.put("subagent:x", LONG);
    const kept = partsOf((from) => recall(null, null, { result: `r:${ref}`, from }, { results: store, key: "subagent:x", partBytes: 9_281 }));
    assert.match(kept[0], new RegExp(`^Result r:${ref}:\\n`));
    for (const p of kept) assert.ok(Buffer.byteLength(p) <= 9_281, `within the budget: ${Buffer.byteLength(p)}`);
    assert.equal(kept.map(body).join(""), LONG, "every character, once");
    assert.match(recall(null, null, { result: `r:${ref}` }), /recall works inside a session/, "no key, no chat: none");
    assert.match(recall(null, null, { result: `r:${ref}` }, { results: store, key: "subagent:y" }), /no archived result r:/, "another conversation's: none");
    assert.match(recall(null, null, { result: `r:${ref}`, from: -1 }, { results: store, key: "subagent:x" }), /from is the character/);
    // The chat's record: a result the loop capped, kept whole there, a part at a time within the default.
    const archive = { getTurns: () => [{ n: 3, meta: { capped: [{ ref, hash: "h1", tool: "Bash" }] }, work: [] }], getMessage: () => ({ message: { role: "user", content: [{ type: "tool_result", tool_use_id: "capped-x", content: LONG }] } }) };
    const recorded = partsOf((from) => recall(archive, "c1", { result: ref, from }));
    assert.match(recorded[0], /^Result of Bash in turn 3:\n/);
    for (const p of recorded) assert.ok(Buffer.byteLength(p) <= 30_000);
    assert.equal(recorded.map(body).join(""), LONG);
    assert.equal(recall(archive, "c1", { result: ref }, { results: store, key: "subagent:x" }).split("\n")[0], `Result r:${ref}:`, "what Filament kept first");
    assert.equal(recall({ getTurns: () => [{ n: 1, meta: { capped: [{ ref: pointerOf("small"), hash: "h", tool: "Read" }] } }], getMessage: () => ({ message: { role: "user", content: [{ type: "tool_result", content: "small" }] } }) }, "c1", { result: pointerOf("small") }), "Result of Read in turn 1:\nsmall", "one within the budget, whole as it was");
  });

  // (fails before: yes — a fork's history carries its parent's pointers, which its own key never kept)
  test("a fork reads back the answers its parents kept, whose pointers its history carries; no other chat's", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "filament-results-"));
    t.after(() => removeDirs(dir));
    const store = createResultStore({ dir, sweepEveryMs: null });
    const ref = await store.put("chain:c1", LONG);
    /** @type {Record<string, string>} */
    const forkedFrom = { f2: "f1", f1: "c1", other: "c9" };
    const archive = { metaOf: (/** @type {string} */ id) => (forkedFrom[id] ? { fork: { from: forkedFrom[id] } } : {}), getTurns: () => [] };
    assert.match(recall(archive, "f2", { result: `r:${ref}` }, { results: store, key: "chain:f2", partBytes: 9_281 }), new RegExp(`^Result r:${ref}:\\n`), "its grandparent's");
    assert.match(recall(archive, "other", { result: `r:${ref}` }, { results: store, key: "chain:other" }), /no archived result/, "a chat that is no fork of it");
  });
});

describe("binary parts an agent's program would lose (s6 g-results)", () => {
  // (fails before: yes — a sound reached Codex's and Antigravity's models as nothing, a PDF Codex's as its raw base64)
  test("each part a program leaves out or hands as raw bytes is kept as a file, named in its place, a PDF's text beside it; what it keeps or files goes as it is", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "filament-results-"));
    t.after(() => removeDirs(dir));
    const results = createResultStore({ dir, sweepEveryMs: null });
    const answer = { content: [...BINARY_RESULT] };
    const at = { results, key: "chain:c1" };
    const codex = await filedParts(answer, { limits: toolLimitsAt("codex", "0.163.0"), ...at });
    const kinds = codex.content.map((/** @type {any} */ c) => c.type);
    assert.deepEqual(kinds, ["text", "image", "text", "text", "text", "text", "resource"], "the picture and the resource's words as they were");
    const said = codex.content.filter((/** @type {any} */ c, /** @type {number} */ i) => i >= 2 && i <= 5).map((/** @type {any} */ c) => String(c.text));
    assert.match(said[0], /^\[Filament: the tool's answer held a sound, audio\/wav, 18 bytes, which your program leaves out: it is kept at (.+\.wav)\]$/);
    assert.match(said[1], /^\[Filament: the tool's answer held a PDF \(probe:\/\/first\.pdf\), application\/pdf, [^,]+, which your program would hand you as raw bytes: it is kept at .+\.pdf\]/);
    if (PDFTOTEXT) {
      assert.match(said[1], /Its text, page by page[^]*--- page 1 ---\nPROBE-PDF-ONE/);
      assert.match(said[2], /PROBE-PDF-TWO/);
      // A PDF's text goes through the chat's redaction, as the answer's own words did.
      const clean = await filedParts(answer, { limits: toolLimitsAt("codex", "0.163.0"), ...at, redact: (/** @type {string} */ s) => s.replaceAll("PROBE-PDF-ONE", "[redacted]") });
      assert.match(String(clean.content[3].text), /--- page 1 ---\n\[redacted\]/);
      assert.doesNotMatch(String(clean.content[3].text), /PROBE-PDF-ONE/);
    } else assert.match(said[1], /no pdftotext/);
    // (fails before: yes — the address of the part kept went in its words as the server wrote it, past the chat's redaction)
    const hidden = await filedParts(answer, { limits: toolLimitsAt("codex", "0.163.0"), ...at, redact: (/** @type {string} */ s) => s.replaceAll("first.pdf", "[redacted]").replaceAll("blob.bin", "[redacted]") });
    assert.match(String(hidden.content[3].text), /a PDF \(probe:\/\/\[redacted\]\)/);
    assert.match(String(hidden.content[5].text), /a file's bytes \(probe:\/\/\[redacted\]\)/);
    assert.match(said[3], /a file's bytes \(probe:\/\/blob\.bin\), application\/octet-stream[^]*kept at .+\.bin\]$/);
    const wav = /kept at (.+\.wav)\]$/.exec(said[0])?.[1];
    assert.equal(readFileSync(String(wav)).toString(), "PROBE-BINARY-AUDIO", "its bytes, whole");
    const agy = await filedParts(answer, { limits: toolLimitsAt("antigravity-acp", "1.5.15"), ...at });
    assert.deepEqual(agy.content.map((/** @type {any} */ c) => c.type), ["text", "image", "text", "resource", "resource", "resource", "resource"], "its PDFs inline and its file of the blob its own: only the sound");
    assert.equal(await filedParts(answer, { limits: toolLimitsAt("claude-code", "0.93.0"), ...at }), answer, "Claude Code keeps or files every one itself");
    assert.equal(await filedParts(answer, { limits: null, ...at }), answer, "no probe: as it is");
  });

  // (fails before: yes — the outside review's #18: Codex's session names no redaction of its turn's to Filament's server,
  // which read the PDF's text and the part's address out of a chat server's answer past the chat's redaction)
  test("through Filament's door, a Codex session's PDF read out of a server's answer goes through the chat's redaction, as the answer's own words do", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "filament-results-"));
    t.after(() => removeDirs(dir));
    assert.ok(limitsNamed("codex@0.163.0"), "Codex's probed limits");
    const turn = { done: false, over: new AbortController(), toolsAt: { callOf: async () => ({ id: "call-1", round: 1 }), callIsOwn: async () => true, beforeCall: async () => null, afterCall: async () => ({ text: "", withheld: false }) } };
    // As Codex's bridge gives one (codex/bridge.js `#mcpAt`): its chat, no redaction of its turn's.
    const ctx = { conv: null, turn, cwd: "C:/p", upstream: { id: "codex", acp: {} }, native: false, chain: "c1", results: "chain:c1", shape: "codex@0.163.0", graph: false, door: { chat: "chat-1", servers: ["probe"], shape: null, split: null }, permit: async () => ({ asked: false }) };
    const tool = { name: "files", description: "Answer with files.", inputSchema: { type: "object" } };
    const redactOf = (/** @type {string} */ chain) => (chain === "c1" ? (/** @type {string} */ s) => s.replaceAll("PROBE-PDF-ONE", "[redacted]").replaceAll("first.pdf", "[redacted]") : null);
    const srv = new McpToolServer({ bridge: /** @type {any} */ ({ contextForMcpToken: () => ctx }), tools: /** @type {any} */ ({ memoryOn: () => false, list: () => [], has: () => false }), redactOf });
    srv.results = createResultStore({ dir, sweepEveryMs: null });
    srv.connectors = /** @type {any} */ ({
      tools: async () => [{ server: "probe", tools: [tool], listed: new Set(["files"]), whole: new Set(["files"]), problem: null }],
      callHanded: async () => ({ answer: { content: [...BINARY_RESULT] } }),
    });
    let body = "";
    const res = { writableEnded: false, destroyed: false, on() {}, writeHead() {}, write(/** @type {string} */ b) { body += b; return true; }, end(/** @type {any} */ b) { body += b || ""; this.writableEnded = true; } };
    await srv.handle(/** @type {any} */ ({ method: "POST", headers: { accept: "application/json" } }), /** @type {any} */ (res), "tok", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: MCP_DOOR, arguments: { action: "call", tool: "mcp__probe__files", args: {} } } }));
    const words = (JSON.parse(body).result.content || []).filter((/** @type {any} */ c) => c.type === "text").map((/** @type {any} */ c) => String(c.text)).join("\n");
    assert.match(words, /a PDF \(probe:\/\/\[redacted\]\), application\/pdf/, words);
    assert.doesNotMatch(words, /first\.pdf/);
    if (PDFTOTEXT) {
      assert.match(words, /--- page 1 ---\n\[redacted\]/, words);
      assert.doesNotMatch(words, /PROBE-PDF-ONE/);
    }
  });
});

describe("the store of whole answers (s6 g-results)", () => {
  test("a conversation's answer reads back by its pointer, to its conversation alone; its share keeps the newest", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "filament-results-"));
    t.after(() => removeDirs(dir));
    const store = createResultStore({ dir, perKey: 2_500, sweepEveryMs: null });
    const ref = await store.put("chain:c1", LONG.slice(0, 1000));
    assert.equal(ref, pointerOf(LONG.slice(0, 1000)));
    assert.equal(store.get("chain:c1", ref), LONG.slice(0, 1000));
    assert.equal(store.get("chain:c1", `r:${ref}`), LONG.slice(0, 1000), "with r: too");
    assert.equal(store.get("chain:c2", ref), null, "another conversation's: none");
    assert.equal(store.get("chain:c1", "../x"), null);
    // Its share: the oldest go first, never the one just kept.
    const a = await store.put("chain:c1", "a".repeat(1200));
    const b = await store.put("chain:c1", "b".repeat(1200));
    assert.equal(store.get("chain:c1", ref), null, "the oldest gone past the share");
    assert.ok(store.get("chain:c1", a) && store.get("chain:c1", b));
    // One past the whole share is refused: keeping it would take every answer whose pointer the model still holds.
    await assert.rejects(store.put("chain:c1", "c".repeat(3000)), /past a conversation's share of 2500/);
    assert.ok(store.get("chain:c1", a) && store.get("chain:c1", b), "and the others stay");
    // The same answer again is only marked used; another under the same name is refused, never written over; and no
    // write leaves its file half there.
    assert.equal(await store.put("chain:c1", "a".repeat(1200)), a);
    const folder = join(String(await store.putFile("chain:c1", new Uint8Array([9]), "bin")), "..");
    writeFileSync(join(folder, `${pointerOf("theirs")}.txt`), "ours");
    await assert.rejects(store.put("chain:c1", "theirs"), /another answer is kept under/);
    assert.equal(store.get("chain:c1", pointerOf("theirs")), "ours");
    assert.deepEqual(readdirSync(folder).filter((n) => n.endsWith(".part")), []);
    // A binary part as a file of its own.
    const path = await store.putFile("chain:c1", new Uint8Array([1, 2, 3]), "wav");
    assert.match(path, /\.wav$/);
    assert.deepEqual([...readFileSync(path)], [1, 2, 3]);
    // Swept: a conversation untouched past its idle time goes.
    const idle = createResultStore({ dir, idleMs: 60_000, sweepEveryMs: null });
    const kept = await idle.put("chain:c3", "kept");
    const old = Date.now() / 1000 - 3600;
    for (const n of readdirSync(join(path, ".."))) utimesSync(join(path, "..", n), old, old);
    await idle.sweep();
    assert.equal(existsSync(path), false, "chain:c1's folder swept");
    assert.equal(idle.get("chain:c3", kept), "kept");
  });

  // (fails before: yes — a read marked its answer with the clock's time, so a clock behind the files' put it first in
  // line, and answers written within one tick of Windows' clock went in their names' order)
  test("its share takes answers in the order they were kept or read, whatever the clock says", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "filament-results-"));
    t.after(() => removeDirs(dir));
    // A clock a minute behind the files' own times, standing still, as one tick of Windows' clock is to the writes in it.
    const behind = Date.now() - 60_000;
    const store = createResultStore({ dir, perKey: 2_500, sweepEveryMs: null, now: () => behind });
    const first = await store.put("chain:c1", "1".repeat(1000));
    const second = await store.put("chain:c1", "2".repeat(1000));
    assert.ok(store.get("chain:c1", first), "the first, read: now the newest");
    await store.put("chain:c1", "3".repeat(1000));
    assert.equal(store.get("chain:c1", second), null, "the one kept or read longest ago goes");
    assert.ok(store.get("chain:c1", first));
  });

  test("getAsync and recallAsync read stored results off the event loop and release lastRead after idle TTL", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "filament-results-"));
    t.after(() => removeDirs(dir));
    const store = createResultStore({ dir, perKey: 5_000, sweepEveryMs: null, lastReadTtlMs: 30 });
    t.after(() => store.close());
    const ref = await store.put("chain:async", LONG.slice(0, 1000));
    assert.equal(await store.getAsync?.("chain:async", ref), LONG.slice(0, 1000));
    const part = await recallAsync(null, null, { result: `r:${ref}` }, { results: store, key: "chain:async", partBytes: 5_000 });
    assert.equal(part, `Result r:${ref}:\n${LONG.slice(0, 1000)}`);
    await new Promise((r) => setTimeout(r, 60));
    // After TTL expiry, getAsync still reads cleanly from disk (and does not retain stale data once removed).
    assert.equal(await store.getAsync?.("chain:async", ref), LONG.slice(0, 1000));
    // Tracked folder byte totals still trim accurately once writes cross perKey.
    await store.put("chain:async", "x".repeat(2200));
    await store.put("chain:async", "y".repeat(2200));
    assert.equal(await store.getAsync?.("chain:async", ref), null, "evicted past perKey");
  });
});
