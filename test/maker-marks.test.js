// @ts-check
// Whose model a chat or a sub-agent runs on, as the left bar and Now show it (ui-marks, the owner's design of 12-01): the
// server keeps what a chat's newest turn ran on in its meta and sends it with the sessions list (core/turn-facts.js
// `ranOnOf`, memory/index.js `turnFactsAdd`, brain.js `ranOnRow`); the page reads the maker of the model the agent said
// answered, else of the model sent, else of the agent itself (lib/makers.js), and draws its vendored mark — its ring
// while it works, one badge in its corner.
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ranOnOf } from "../src/core/turn-facts.js";
import { MemoryService } from "../src/memory-service.js";
import { MARKS } from "../src/ui/harness/vendor/makers/marks.mjs";
import { VENDORS } from "../src/ui/harness/lib/families.js";
import { makerMark, makerNamed, makerOf, makerTile, makerWords, onKey, runOn, subagentOn } from "../src/ui/harness/lib/makers.js";
import { readDesk, readDeskChats } from "../src/ui/harness/lib/desk.js";
import { nowRows } from "../src/ui/harness/lib/now.js";
import { ICONS } from "../src/ui/harness/lib/icons.js";
import { fakeH } from "./helpers/fake-dom.js";

const mk = /** @type {any} */ (fakeH);

// (fails before: yes — no record said what a chat's turn ran on, so its row could name no maker)
test("ranOnOf names what a turn's own request or its loop's round ran on, its agent's answer with it, and nothing of another's", () => {
  const agentTurn = { id: "r1", upstream: "claude-code-x", model: "claude-code-x/opus-xhigh", upstreamModel: "opus-xhigh", acp: { agentModel: "claude-opus-5-5", agent: "claude-code" } };
  assert.deepEqual(ranOnOf(agentTurn, { own: true }), { model: "opus-xhigh", upstream: "claude-code-x", agentModel: "claude-opus-5-5", agent: "claude-code" });
  // The native loop's own request names the loop; its round names the model that served it — a backup's where one did.
  assert.equal(ranOnOf({ id: "p", upstream: "agent-loop", model: "agent/claude-opus-5-5" }, { own: true }), null);
  assert.deepEqual(ranOnOf({ id: "round", upstream: "openrouter", model: "anthropic/claude-opus-5-5", upstreamModel: "anthropic/claude-opus-5-5" }, { round: true }), { model: "anthropic/claude-opus-5-5", upstream: "openrouter" });
  // A sub-agent's call, memory's own and Filament's own answer book on no turn of the chat's.
  assert.equal(ranOnOf(agentTurn, {}), null);
  assert.equal(ranOnOf({ ...agentTurn, memoryFor: "c1" }, { own: true }), null);
  assert.equal(ranOnOf({ id: "nothing" }, { own: true }), null, "a record that names neither model nor upstream says nothing");
});

describe("the sessions list says what each chat's newest turn ran on", () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-ranon-"));
  /** @type {MemoryService[]} */
  const services = [];
  after(async () => {
    for (const s of services) { try { await s.shutdown(); } catch {} }
    rmSync(dir, { recursive: true, force: true });
  });

  // (fails before: yes — the list's rows carried no `ranOn`)
  test("a finished turn's record keeps it in its chat's meta, newest last; a chat no turn has said so of names its model", () => {
    const folder = join(dir, "mem");
    // A coding agent's upstream and its route: what names the agent where nothing kept does.
    const cfg = { memory: { enabled: true, folder, privacy: { encryptArchive: false } }, upstreams: [{ id: "cx", name: "Codex", type: "codex" }], routes: [{ match: "cx/*", upstream: "cx", upstreamModel: "{1}", enabled: true }] };
    const s = new MemoryService({ getConfig: () => cfg, dataDir: dir, log: () => {} });
    services.push(s);
    s.start();
    const a = /** @type {any} */ (s.archive);
    const user = { role: "user", content: [{ type: "text", text: "go" }] };
    const ch = a.chainForKey("k-ran", { cwd: dir, client: "harness", model: "claude-code-x/opus-xhigh" });
    const quiet = a.chainForKey("k-quiet", { cwd: dir, client: "harness", model: "gpt-5.5" });
    const { turnId } = a.beginTurn(ch.id, { requestId: "t1", model: "claude-code-x/opus-xhigh", userMessage: user });
    a.beginTurn(quiet.id, { requestId: "q1", model: "gpt-5.5", userMessage: user });
    const rec = (/** @type {string} */ id, /** @type {any} */ over) => ({
      id, ts: new Date(1000).toISOString(), totalMs: 100, status: "ok", tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, thinking: 0 },
      memory: { chain: ch.id, turnId }, ...over,
    });
    const first = rec("t1", { upstream: "claude-code-x", model: "claude-code-x/opus-xhigh", upstreamModel: "opus-xhigh", acp: { agentModel: "claude-opus-5-5", agent: "claude-code" } });
    // A backup taking the next turn over serves its own record: its model is the newest the chat ran on.
    const backup = rec("t2", { upstream: "codex-y", model: "codex-y/gpt-5.5", upstreamModel: "gpt-5.5", acp: { agent: "codex" } });
    // The ring the lineage walk reads (`records.byId`), as turn-facts.test.js hands it.
    /** @type {any} */ (s).records = { byId: new Map([[first.id, first], [backup.id, backup]]) };
    s.turnFactsAdd(first);
    const row = (/** @type {string} */ id) => s.sessions("", { limit: 10 }).find((/** @type {any} */ r) => r.id === id);
    assert.deepEqual(row(ch.id).ranOn, { model: "opus-xhigh", upstream: "claude-code-x", agentModel: "claude-opus-5-5", agent: "claude-code" });
    s.turnFactsAdd(backup);
    assert.deepEqual(row(ch.id).ranOn, { model: "gpt-5.5", upstream: "codex-y", agent: "codex" }, "the newest record's, the agent's model it no longer says gone");
    assert.deepEqual(row(quiet.id).ranOn, { model: "gpt-5.5" });
    // (fails before: yes — the review of 12-01: a chat on an agent's own model ("default") whose turn had not finished, or
    // whose kept record named no agent (a refusal before it answered), said no maker at all)
    const fresh = a.chainForKey("k-fresh", { cwd: dir, client: "harness", model: "cx/default" });
    a.beginTurn(fresh.id, { requestId: "f1", model: "cx/default", userMessage: user });
    assert.deepEqual(row(fresh.id).ranOn, { model: "cx/default", upstream: "cx", agent: "codex" }, "the agent its model's route goes to");
    const refused = rec("t3", { upstream: "cx", model: "cx/default", upstreamModel: "default", status: "error", error: "refused" });
    /** @type {any} */ (s).records.byId.set(refused.id, refused);
    s.turnFactsAdd(refused);
    assert.deepEqual(row(ch.id).ranOn, { model: "default", upstream: "cx", agent: "codex" }, "the agent its upstream is");
  });
});

// (fails before: yes — the page knew a model's maker by its id alone, and "default" read as Cursor's)
test("makerOf: the maker of the model the agent said answered, else of the model sent, else the agent's own; none known, a letter", () => {
  const key = (/** @type {any} */ on) => makerOf(on).key;
  assert.equal(key("claude-opus-5-5"), "anthropic");
  assert.equal(key({ model: "opus-xhigh", agentModel: "claude-opus-5-5", agent: "claude-code" }), "anthropic");
  assert.equal(key({ model: "default", agentModel: "gpt-5.5", agent: "claude-code" }), "openai", "the model that answered, whoever's agent ran it");
  assert.equal(key({ model: "claude-code-x/default", agent: "claude-code" }), "anthropic", "an agent that names no model, its own maker's");
  assert.equal(key({ model: "auto", agent: "cursor" }), "cursor");
  assert.equal(key({ model: "auto", agent: "antigravity-acp" }), "google", "auto is no model of Cursor's on another agent");
  assert.equal(key({ model: "<synthetic>", agent: "grok-build" }), "xai");
  assert.equal(key({ model: "mystery-9", agent: "claude-code" }), "other", "a model named and not known is claimed for no maker");
  const glm = makerOf({ model: "glm-5.3" });
  assert.deepEqual([glm.key, glm.name, glm.model], ["zhipu", "Z.ai", "GLM-5.3"], "GLM's mark is Z.ai's, and named so");
  const claude = makerOf("claude-opus-5-5");
  assert.deepEqual([claude.name, claude.hue, claude.letter, claude.paths], ["Anthropic", VENDORS.anthropic.hue, "A", MARKS.anthropic]);
  assert.equal(makerWords(claude), "Claude Opus 5.5 · Anthropic");
  const unknown = makerOf({ model: "auto", agent: "qoder" });
  assert.deepEqual([unknown.key, unknown.letter, unknown.paths, unknown.hue], ["other", "Q", null, VENDORS.other.hue], "an agent of no one maker's, its letter");
  assert.deepEqual([makerOf(null).letter, makerOf(null).name, makerWords(makerOf(null))], ["", "", ""], "nothing said, an empty frame");
  assert.equal(makerOf({ model: "mystery-9" }).letter, "M");
});

// (fails before: yes — lib/makers.js is new)
test("a mark wears its maker's glyph or letter, its ring while it works, one badge, and says them; Now's tile is the maker's hue", () => {
  const glyph = makerMark(mk, makerOf("gpt-5.5"), { run: true, title: "Codex is working on its own" });
  assert.equal(glyph.attrs.class, "mk run");
  assert.deepEqual([glyph.attrs["data-maker"], glyph.attrs["data-b"], glyph.attrs.role], ["openai", null, "img"]);
  assert.equal(glyph.attrs.title, "GPT-5.5 · OpenAI\nCodex is working on its own");
  assert.equal(glyph.attrs["aria-label"], "GPT-5.5 · OpenAI, working");
  assert.match(glyph.kids[0].attrs.html, /^<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="M/);
  const waits = makerMark(mk, makerOf("claude-opus-5-5"), { badge: "needs" });
  assert.deepEqual([waits.attrs.class, waits.attrs["data-b"], waits.attrs.title], ["mk", "needs", "Claude Opus 5.5 · Anthropic\nwaits for you"]);
  const letter = makerMark(mk, makerOf({ model: "mystery-9" }), { small: true, badge: "done" });
  assert.deepEqual([letter.attrs.class, letter.attrs["data-b"], letter.kids[0].kids], ["mk sm ltr", "done", ["M"]]);
  // Nothing names a model: the chat's glyph, never an empty frame; Now keeps the row's own tile for it.
  const none = makerMark(mk, makerOf(null));
  assert.deepEqual([none.attrs.class, none.attrs["aria-label"], none.kids[0].attrs.html], ["mk", "model not known", ICONS.messageSquare]);
  assert.deepEqual([makerNamed(makerOf(null)), makerNamed(makerOf({ model: "mystery-9" })), makerNamed(makerOf("gpt-5.5"))], [false, true, true]);
  const tile = makerTile(mk, makerOf("gemini-3.1-pro"));
  assert.deepEqual([tile.attrs.class, tile.attrs.style, tile.attrs["data-maker"]], ["now-tile t-maker", `--tile:${VENDORS.google.hue}`, "google"]);
  const ltrTile = makerTile(mk, makerOf({ model: "mystery-9" }));
  assert.deepEqual([ltrTile.attrs.class, ltrTile.kids], ["now-tile t-maker ltr", ["M"]]);
  // A sub-agent's: the model its calls went to, its agent and that agent's answer.
  assert.deepEqual(subagentOn({ model: "sonnet", upstreamModel: "claude-sonnet-5-5", agent: "claude-code", agentModel: "claude-sonnet-5-5" }), { model: "claude-sonnet-5-5", agentModel: "claude-sonnet-5-5", agent: "claude-code" });
  assert.deepEqual(subagentOn({ model: "gpt-5.5" }), { model: "gpt-5.5" });
  assert.equal(onKey({ model: "a", agent: "b" }), "a||b|");
  assert.equal(onKey(null), "");
});

// (fails before: yes — the review of 12-01: a chat switched to another model wore the last turn's maker all through the
// turn that ran on the new one)
test("a turn at work wears what its run was sent to, its coding agent's maker where it names no model; a finished one, what its chat ran on", () => {
  assert.deepEqual(runOn({ meta: { chain: "c1", model: "default", agentKey: "claude-code", upstream: "cc" } }), { model: "default", agent: "claude-code", upstream: "cc" });
  assert.deepEqual(runOn({ meta: { chain: "c1", model: "gpt-5.5" } }), { model: "gpt-5.5" });
  assert.equal(runOn({ meta: { chain: "c1" } }), null);
  const turn = (/** @type {string} */ id, /** @type {string} */ chain, /** @type {any} */ meta, /** @type {any} */ over = {}) => ({ id, kind: "agent-turn", status: "running", startedAt: 1, endedAt: null, events: 1, meta: { chain, ...meta }, ...over });
  const g = nowRows({
    runs: [turn("r1", "c1", { model: "gpt-5.5" }), turn("r2", "c2", { model: "default", agentKey: "claude-code" }, { kind: "coding-agent" }), turn("r3", "c3", { model: "x" }, { status: "done", endedAt: 5 })],
    folds: new Map(), threads: new Map(), holders: new Map(), unread: new Set(["c3"]), now: 10,
    chats: (chain) => ({ title: chain, project: "p", when: 5, unread: chain === "c3", ranOn: { model: "claude-opus-5-5" } }),
  });
  const by = (/** @type {any[]} */ rows) => Object.fromEntries(rows.map((r) => [r.chain, makerOf(r.ranOn).key]));
  assert.deepEqual(by(g.works), { c1: "openai", c2: "anthropic" });
  assert.deepEqual(by(g.done), { c3: "anthropic" }, "its end's: what its chat says it ran on");
});

// (fails before: yes — no mark was vendored)
test("the vendored marks are path data alone, one for every maker the page knows, credited with their licence", () => {
  const makers = Object.keys(VENDORS).filter((k) => k !== "other");
  assert.deepEqual(Object.keys(MARKS).sort(), [...makers].sort());
  for (const [maker, paths] of Object.entries(MARKS)) {
    assert.ok(paths.length > 0, maker);
    for (const d of paths) assert.match(d, /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/, `${maker}'s path is commands and numbers`);
  }
  const here = new URL("../", import.meta.url);
  assert.match(readFileSync(new URL("src/ui/harness/vendor/makers/LICENSE", here), "utf8"), /^MIT License\n\nCopyright \(c\) 2023 LobeHub\n/);
  assert.match(readFileSync(new URL("THIRD_PARTY_NOTICES.md", here), "utf8"), /\| @lobehub\/icons-static-svg \| 1\.107\.0 \| src\/ui\/harness\/vendor\/makers\/marks\.mjs \| MIT \|/);
});

// (fails before: yes — another machine's chats said nothing of their model)
test("another machine's chats and Now rows keep what they ran on as words, each part checked", () => {
  const m = { id: "studio", name: "Studio", color: "blue", icon: "monitor", status: /** @type {const} */ ("online"), refused: false };
  const [c] = readDeskChats([{ chain: "c1", title: "A chat", ranOn: { model: "claude-opus-5-5\u0000", agent: 7, upstream: "", agentModel: "x".repeat(200) } }], m);
  assert.deepEqual(c.ranOn, { model: "claude-opus-5-5 ", agentModel: "x".repeat(80) });
  assert.equal(readDeskChats([{ chain: "c2", ranOn: "claude" }], m)[0].ranOn, null);
  const desk = readDesk({
    here: { id: "local", name: "This computer", color: "purple", icon: "monitor" },
    machines: [{ ...m, flags: [], recent: [], rows: { needs: [], works: [{ chain: "c1", title: "A chat", group: "works", ranOn: { model: "gpt-5.5", agent: "codex" } }], done: [] } }],
  });
  assert.deepEqual(desk?.machines[0].rows.works[0].ranOn, { model: "gpt-5.5", agent: "codex" });
});
