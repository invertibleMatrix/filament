// @ts-check
// What an older chat holds from Teams, drawn as it was (conversation/past-teams.js; the plan's p8: Teams became
// orchestrators, and the chats they led stay readable): where its engine changed, the lead's launches as order rows,
// its signature and its tag, and the mark a team sent beside the chat left. Moved from the Teams tests as Teams went.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { engineDivider, engineDividers, engineSig, engineTag, orderRows, orderRowsEl, teamMarkRow } from "../src/ui/harness/conversation/past-teams.js";
import { alignEvents, messageTimeLabel } from "../src/ui/harness/lib/labels.js";
import { ICONS } from "../src/ui/harness/lib/icons.js";
import { chipActions } from "../src/ui/harness/conversation/tools/layout.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { fakeH, textOf, buttonsOf } from "./helpers/fake-dom.js";

const NOW = 1_700_000_000_000;
/** Every node under `n` that `pred` picks. @param {any} n @param {(x: any) => boolean} pred @param {any[]} [out] @returns {any[]} */
const all = (n, pred, out = []) => {
  if (n && typeof n === "object") {
    if (pred(n)) out.push(n);
    for (const k of n.kids || []) all(k, pred, out);
  }
  return out;
};
/** The first node under `n` wearing a class. @param {any} n @param {string} cls */
const one = (n, cls) => all(n, (x) => String(x.attrs?.class || "").split(/\s+/).includes(cls))[0];
/** A sub-agent's row as the list answers it. @param {Record<string, any>} o */
const row = (o) => ({ id: "sa_1", status: "running", startedAt: 1000, team: null, progress: null, exchanges: [{ startedAt: 1000, endedAt: null }], ...o });
/** A turn some engine answered, by its stamp. @param {number} n @param {string | null} team @param {number | null} at */
const stamped = (n, team, at) => ({ n, startedAt: at, engine: team ? { kind: "team", team, name: team } : null });

describe("where an older chat's engine changed", () => {
  test("dividers stand where the engine changed: a team's first turn, back to your agent, one team to another; a first team turn opens it", () => {
    const team = (/** @type {string} */ key, /** @type {string} */ name) => ({ engine: { kind: "team", team: key, name } });
    const t = [team("architect", "Architect"), team("architect", "Architect"), { command: true }, { engine: { kind: "loop" } }, {}, team("one-shot", "One-Shot"), team("architect", "Architect"), { command: true }, {}];
    const d = engineDividers(t);
    assert.deepEqual([...d.entries()].map(([turn, v]) => [t.indexOf(turn), v.words]), [
      [0, "Architect's lead leads this chat"],
      [3, "Your agent has this chat again"],
      [5, "One-Shot's lead took over this chat"],
      [6, "Architect's lead took over this chat"],
      [8, "Your agent has this chat again"],
    ]);
    // With the turns it took over: a command's answer is no turn of the chat's.
    assert.deepEqual(d.get(t[5]), { to: "team", key: "one-shot", name: "One-Shot", words: "One-Shot's lead took over this chat", after: 4 });
    assert.equal(d.get(t[6])?.after, 5);
    assert.equal(engineDividers([{ engine: { kind: "loop" } }, {}]).size, 0, "your agent all along: none");
  });

  test("handed away and back between two of a team's turns: taken over again", () => {
    const mark = (/** @type {number} */ afterTurn, /** @type {string | null} */ to) => ({ type: "engine", afterTurn, to });
    // The server's marks stand before the next turn; the page's own after the turn they follow.
    const served = [stamped(1, "architect", 100), stamped(2, "architect", 200), { ...stamped(3, "architect", 300), boundaries: [mark(2, null), mark(2, "architect")] }];
    const later = [stamped(1, "architect", 100), { ...stamped(2, "architect", 200), boundariesAfter: [mark(2, null), mark(2, "architect")] }, stamped(3, "architect", 300)];
    for (const turns of [served, later]) {
      assert.deepEqual([...engineDividers(turns).entries()].map(([t, v]) => [t.n, v.words, v.after]), [[1, "architect's lead leads this chat", undefined], [3, "architect's lead took over this chat", 2]]);
    }
    // Over a command's answer too; a switch that came back to its agent between two of its turns draws nothing.
    const over = [stamped(1, "architect", 100), { n: 2, command: true, boundariesAfter: [mark(2, null)] }, { ...stamped(3, "architect", 300), boundaries: [mark(2, "architect")] }];
    assert.deepEqual([...engineDividers(over).entries()].map(([t, v]) => [t.n, v.words]), [[1, "architect's lead leads this chat"], [3, "architect's lead took over this chat"]]);
    const agent = [stamped(1, null, 100), { ...stamped(2, null, 200), boundaries: [mark(1, "architect"), mark(1, null)] }];
    assert.equal(engineDividers(agent).size, 0);
  });

  test("the divider: a team's tile, its words, the turns it took over and the turn's time; back to your agent with no tile", () => {
    const at = NOW - 60_000;
    const time = messageTimeLabel(at);
    const d = engineDivider({ to: "team", key: "builders", name: "Builders", words: "Builders' lead took over this chat", after: 142 }, at, fakeH);
    assert.deepEqual([d.attrs.class, d.attrs.role, d.attrs["aria-label"], one(d, "team-tile").attrs.html, textOf(d)],
      ["eng-divider", "separator", `Builders' lead took over this chat, after 142 turns · ${time}`, ICONS.wrench, `Builders' lead took over this chat|after 142 turns · ${time}`]);
    assert.equal(textOf(engineDivider({ to: "team", key: "builders", name: "Builders", words: "Builders' lead took over this chat", after: 1 }, null, fakeH)), "Builders' lead took over this chat|after 1 turn");
    assert.equal(one(engineDivider({ to: "team", key: "architect", name: "architect", words: "architect's lead took over this chat" }, null, fakeH), "team-tile").attrs.html, ICONS.users, "a key Filament never shipped: a team's people");
    const back = engineDivider({ to: "agent", words: "Your agent has this chat again" }, null, fakeH);
    assert.deepEqual([back.attrs.class, back.attrs["aria-label"], one(back, "team-tile"), textOf(back)], ["eng-divider is-agent", "Your agent has this chat again", undefined, "Your agent has this chat again"]);
  });
});

describe("a lead's launches in an older turn", () => {
  test("as order rows: member, worker and task in call order, the worker's state from the list, else its run's", () => {
    const al = alignEvents([
      { type: "round-start", round: 1 },
      { type: "tool-start", round: 1, name: "agent", args: "Lexer", id: "u1" },
      { type: "subagent-start", round: 1, parent: "u1", agentId: "sa_a", description: "Lexer: names and =", team: "architect", role: "builder" },
      { type: "tool-start", round: 1, name: "agent", args: "plain", id: "u2" },
      { type: "subagent-start", round: 1, parent: "u2", agentId: "sa_p", description: "a plain look" },
      { type: "round-start", round: 2 },
      { type: "tool-start", round: 2, name: "agent", args: "Map", id: "u3" },
      { type: "subagent-start", round: 2, parent: "u3", agentId: "sa_b", description: "Map the code", team: "architect", role: "scout", seat: "Scout", card: { tag: "reviewer", name: "Reviewer" } },
      { type: "subagent-end", round: 2, parent: "u3", agentId: "sa_b", status: "done", ok: true },
      { type: "tool-start", round: 2, name: "agent", args: "Docs", id: "u4" },
      { type: "subagent-start", round: 2, parent: "u4", agentId: "sa_t", description: "Docs in French", team: "my-crew", role: "translator" },
      { type: "tool-start", round: 2, name: "agent", args: "Read", id: "u5" },
      { type: "subagent-start", round: 2, parent: "u5", agentId: "sa_r", description: "Read it over", team: "my-crew", role: "proofreader" },
      { type: "tool-start", round: 2, name: "agent", args: "Test", id: "u6" },
      { type: "subagent-start", round: 2, parent: "u6", agentId: "sa_x", description: "Test the lexer", team: "architect", role: "tester", seat: "Tester", card: { tag: "builder", name: "Builder" } },
    ]);
    const rows = [
      row({ id: "sa_a", progress: { asking: { tool: "bash" } } }),
      row({ id: "sa_t", team: { key: "my-crew", role: "translator", place: null }, card: { tag: "translator", name: "Translator" }, may: "copy" }),
      row({ id: "sa_x", team: { key: "architect", role: "tester", place: "builder", seat: "Tester" }, card: { tag: "builder", name: "Builder" }, may: "edit" }),
    ];
    assert.deepEqual(orderRows(al, rows), [
      { id: "u1", agentId: "sa_a", role: "builder", word: "Builder", icon: "hammer", task: "Lexer: names and =", state: "asking" },
      { id: "u3", agentId: "sa_b", role: "scout", word: "Scout", icon: "eye", task: "Map the code", state: "done" },
      { id: "u4", agentId: "sa_t", role: "translator", word: "Translator", icon: "hammer", task: "Docs in French", state: "running" },
      { id: "u5", agentId: "sa_r", role: "proofreader", word: "proofreader", icon: "bot", task: "Read it over", state: "running" },
      { id: "u6", agentId: "sa_x", role: "tester", word: "Tester", icon: "hammer", task: "Test the lexer", state: "running" },
    ], "a worker the list has stamped by its seat or card; one it has not by what the launch named, its seat first; one read before the list has it by its tag");
    assert.deepEqual(orderRows(null, []), []);
  });

  test("the order rows drawn: a group of buttons, each the member, the task and its state, bringing the worker's card", () => {
    /** @type {string[]} */
    const opened = [];
    const el = orderRowsEl([
      { id: "u1", agentId: "w1", role: "builder", word: "Builder", icon: "hammer", task: "Build the lexer", state: "running" },
      { id: "u2", agentId: "w2", role: "auditor", word: "auditor", icon: "bot", task: "Audit", state: "done" },
    ], (id) => { opened.push(id); }, fakeH);
    assert.deepEqual([el.attrs.role, el.attrs["aria-label"]], ["group", "The lead's orders"]);
    const [a, b] = buttonsOf(el);
    assert.deepEqual([a.attrs.class, a.attrs.title, textOf(a)], ["od-row is-running", "w1: its card on the Agents tab", "Builder|Build the lexer|running"]);
    assert.deepEqual([textOf(b), one(b, "role-tile").attrs.html], ["auditor|Audit|done", ICONS.bot]);
    assert.equal(one(a, "role-tile").attrs.html, ICONS.hammer, "a member wears its glyph");
    b.dispatch("click");
    assert.deepEqual(opened, ["w2"]);
  });
});

describe("who answered an older turn", () => {
  test("the footer's tag: a team's lead by name; nothing for your agent", () => {
    assert.deepEqual([engineTag(undefined, fakeH), engineTag({ kind: "model" }, fakeH)], [null, null]);
    const tag = engineTag({ kind: "team", team: "builders", name: "Builders" }, fakeH);
    assert.deepEqual([tag.attrs.class, tag.attrs.title, textOf(tag), one(tag, "team-tile").attrs.html], ["eng-tag", "Answered by the Builders team's lead", "Builders' lead", ICONS.wrench]);
    assert.equal(textOf(engineTag({ kind: "team", team: "my-crew" }, fakeH)), "my-crew's lead", "a stamp with no name names its team by its key");
  });

  test("the lead's signature at the head of each turn a team answered: its team's crowned portrait, its name, lead; nothing for your agent", () => {
    assert.deepEqual([engineSig(undefined, fakeH), engineSig({ kind: "model" }, fakeH)], [null, null]);
    const sig = engineSig({ kind: "team", team: "builders", name: "Builders" }, fakeH);
    assert.deepEqual([sig.attrs.class, textOf(sig), one(sig, "pf").attrs.class, one(sig, "pf-ic").attrs.html, one(sig, "pf-crown").attrs.html, sig.attrs.title],
      ["a-sig", "Builders|· lead", "pf s24 t-orange", ICONS.wrench, ICONS.crown, "Builders' lead answered in this chat while its team was in charge"]);
    assert.equal(textOf(engineSig({ kind: "team", team: "my-crew" }, fakeH)), "my-crew|· lead", "a stamp with no name names its team by its key");
    const timeline = readFileSync("src/ui/harness/conversation/timeline.js", "utf8");
    assert.match(timeline, /const sig = engineSig\(turn\.engine\);\n\s*const group = h\("div", \{ class: "assistant-turn" \}, sig, fold \? fold\.el : a, final\);/, "at the head of the turn's reply, by its stamp");
    assert.match(timeline, /placeChildren\(v\.group, \[v\.sig, \.\.\.parts\.before/, "and kept there where a compaction's lines part the work");
  });
});

describe("the mark a team beside the chat left", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  before(() => { doc = stubDocument(); });
  after(() => doc.restore());

  test("one plain row: what happened, and its chat to open, which stays readable", () => {
    /** @type {string[]} */
    const opened = [];
    const was = chipActions.openChat;
    chipActions.openChat = (id) => { opened.push(id); };
    try {
      const fired = /** @type {any} */ (teamMarkRow({ event: "fired", id: "t1" }));
      assert.equal(fired.querySelector(".bes-mark-words").textContent, "A team was sent on the side of this chat");
      fired.querySelector(".subagent-open").dispatch("click");
      assert.deepEqual(opened, ["t1"]);
      const ended = /** @type {any} */ (teamMarkRow({ event: "result" }));
      assert.equal(ended.querySelector(".bes-mark-words").textContent, "A team on the side of this chat finished");
      assert.equal(ended.querySelector(".subagent-open"), null, "no chat named: nothing to open");
    } finally {
      chipActions.openChat = was;
    }
    assert.match(readFileSync("src/ui/harness/conversation/timeline.js", "utf8"), /if \(b\.type === "team"\) return h\("div", \{ class: "boundary-row is-subagent is-beside" \}, teamMarkRow\(b\)\);/);
  });
});
