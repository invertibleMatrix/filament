// @ts-check
// What a turn says around its work, as the conversation and the phone's app draw it alike: the row that stands in its
// message's place, the marks under a message, its folds, its offers, and what stands under its reply
// (lib/turn-words.js, lib/turn-foot.js), with no page here.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { alignEvents } from "../src/ui/harness/lib/labels.js";
import { detailRows, footSaid, treeSaid, uncertainSaid } from "../src/ui/harness/lib/turn-foot.js";
import { afterSaid, capsuleOf, flowOffered, foldsSaid, lineFolds, messageMarks, planLeft, planOffered, sentOf, tallySaid, unusedWords } from "../src/ui/harness/lib/turn-words.js";
import { pageFree } from "./helpers/page-free.js";

test("a turn's words are page-free, as the phone needs them", () => {
  for (const f of ["turn-words.js", "turn-foot.js", "overrules.js"]) pageFree(f);
});

describe("what began a turn", () => {
  /** Its icon, kind, words, and what it folds. @param {any} turn */
  const row = (turn) => {
    const c = capsuleOf(turn);
    return c && [c.icon, c.kind || "", Array.isArray(c.words) ? c.words.map((p) => (typeof p === "string" ? p : `<${p.name}>`)).join("") : c.words, c.read?.label || ""];
  };
  test("each kind of turn no message of the person's began, by its row; theirs, and a thread's brief, by none", () => {
    /** @type {[any, any][]} */
    const table = [
      [{ own: { agent: "Codex" } }, ["bot", "", "Codex went on by itself", ""]],
      [{ own: { agent: "Codex", tasks: [{}, {}] } }, ["bot", "", "Codex · 2 background tasks ended", ""]],
      [{ resumed: true }, ["rotateCcw", "", "Filament went on by itself — a restart cut off the turn above", ""]],
      [{ by: "unanswered" }, ["hourglass", "", "Nobody answered the card above in time — Filament said no for you, and the agent went on without it", ""]],
      [{ by: "switch", switchFrom: 3, receivedSteers: ["a"] }, ["arrowRightLeft", "", "Continued your message from turn 3 and 1 held message after the model switch", ""]],
      [{ by: "switch", switchFrom: 46, tookOver: { from: "Claude Code · Work", to: "Claude Code · Home" } }, ["arrowRightLeft", "", "Claude Code · Home took over from Claude Code · Work, on your message from turn 46", ""]],
      [{ by: "switch", switchFrom: 46, tookOver: { from: "Codex", to: "zai/glm-5.3" }, receivedSteers: ["a"] }, ["arrowRightLeft", "", "GLM-5.3 took over from Codex, on your message from turn 46 and 1 held message", ""]],
      [{ goalRound: { round: 2, cap: 9 } }, ["goal", "", "Filament went on by itself — the goal's round 2 of 9", ""]],
      [{ woke: true, letters: 1, deliveries: 1 }, ["terminal", "", "Filament went on by itself — a letter came", ""]],
      [{ synced: true, syncText: "[Filament: x]" }, ["refreshCw", "sync", "A sync from the project's Space — you ran it there", "What the agent read"]],
      [{ teamResult: true, flowEnd: true }, ["waypoints", "beside", "A workflow beside this chat finished — its end went to the agent", ""]],
      [{ flowSaid: "back", flowText: "no" }, ["rotateCcw", "beside", "Your workflow sent its part back from the gate", "What the lead read: the gate's answer and your line"]],
      [{ watched: true, watch: { words: ["Nightly heard ", { chain: "c1", name: "Build" }, " end"] } }, ["eye", "watched", "Nightly heard <Build> end", ""]],
      [{ guided: true, guide: { title: "Supervisor" } }, ["eye", "guided", "Guidance from “Supervisor”", ""]],
      [{ goesOn: { went: true } }, ["rotateCcw", "", "Retried: the turn above goes on from its last finished round", ""]],
      [{ goesOn: {} }, null], [{ brief: { text: "go" }, watched: true }, null], [{ userText: "hi" }, null],
    ];
    for (const [turn, want] of table) assert.deepEqual(row(turn), want, JSON.stringify(turn));
  });

  test("the first that holds is the row: one agent's own turn is that, whatever else rode with it", () => {
    assert.equal(capsuleOf({ own: { agent: "Codex" }, woke: true, guided: true })?.icon, "bot");
    assert.equal(capsuleOf({ goesOn: { went: false }, resumed: true })?.icon, "rotateCcw", "a Retry that went as its own turn is drawn as any");
  });

  test("what the agent was told, a line each in its tone; a long one, or one of several lines, folds", () => {
    const lines = capsuleOf({ own: { agent: "Codex", tasks: [{ status: "completed", summary: "ok" }, { status: "failed", summary: "a\nb" }, { status: "odd" }] } })?.lines || [];
    assert.deepEqual(lines.map((l) => [l.tone, l.glyph, l.words, lineFolds(l)]), [["ok", "✓", "ok", false], ["error", "!", "a\nb", true], ["", "•", "The task odd, with no summary", false]]);
  });

  test("a watcher's guidance: its words, and which watcher to pause where it names one", () => {
    const g = capsuleOf({ guided: true, guide: { text: "Stop", watcher: "w", project: "p" } })?.guide;
    assert.deepEqual(g, { title: "A watcher", text: "Stop", chat: "", of: { id: "w", project: "p", paused: false } });
    assert.equal(capsuleOf({ guided: true, guide: { text: "Stop", watcher: "w" } })?.guide?.of, null);
  });
});

describe("a message", () => {
  test("its marks, in their order; none for a plain one, nor the window's name on the harness's own", () => {
    assert.deepEqual(messageMarks({ history: true, client: "harness", deliveries: 0 }), []);
    const marks = messageMarks({ use: [{ tag: "s", name: "Skeptic" }, { key: "h", name: "Hunters" }], flow: true, plan: true, deliveries: 2, history: true, client: "pi", clientLabel: "Pi" });
    assert.deepEqual(marks.map((m) => [m.key, m.words]), [["use", "Your agent will use Skeptic and the Hunters team"], ["flow", "Workflow draft requested"], ["plan", "/plan · for your agent to plan"], ["from", "from Pi"]]);
    assert.deepEqual(messageMarks({ flow: true, plan: true }, ["plan"]).map((m) => m.key), ["plan"]);
  });
  test("a picture its machine keeps apart is asked for at its address there", () => {
    const kept = { type: "image", source: { type: "kept", media_type: "image/png", bytes: 70, path: "/sessions/s1/turns/2/files/ab12-0" } };
    assert.deepEqual(sentOf({ userText: "Like this", userContent: [kept, { type: "text", text: "Like this" }] }).pics, [{ src: "/api/sessions/s1/turns/2/files/ab12-0", alt: "A picture you sent" }]);
  });

  test("pictures sent alone need no words under them; files alone still say so", () => {
    const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "AA" } };
    assert.deepEqual(sentOf({ userText: "(attachments)", userContent: [image], attachments: [{ kind: "image", name: "shot.png" }] }), { pics: [{ src: "data:image/png;base64,AA", alt: "shot.png" }], files: [], text: "", bubble: false });
    assert.deepEqual(sentOf({ userText: "(attachments)", attachments: [{ kind: "file", name: "n.txt" }] }), { pics: [], files: ["n.txt"], text: "(attachments)", bubble: true });
  });
});

describe("the folds of a turn's work", () => {
  const box = { kind: "cards" };
  const T0 = Date.UTC(2026, 11, 29);
  const run = (/** @type {number} */ r, /** @type {number} */ at) => [{ type: "round-start", round: r, ts: T0 + at }, { type: "tool-start", round: r, id: `c${r}`, name: "bash", args: {}, ts: T0 + at }, { type: "tool-end", round: r, id: `c${r}`, ok: true, ts: T0 + at + 100 }];
  const aligned = alignEvents([...run(1, 0), ...run(2, 60_000), ...run(3, 120_000)]);
  test("split where its agent compacted, the turn's fold says the whole turn and the next the work after it", () => {
    const { head, after, rounds } = foldsSaid({ aligned }, { before: [], after: [{ line: { round: 1 }, segs: [box] }] }, null);
    assert.deepEqual([head, rounds, after.map((p) => p && afterSaid(p))], [null, [1], [{ words: "The work after it", counts: "2 tool calls", title: "After the compaction: 2 tool calls in 2 steps: a step is one go of the agent's — it calls one or more tools, then reads what they answer" }]]);
  });
  test("split by a message, each says its part; the stop's word goes to the last with work, and pictures alone fold nothing", () => {
    const parts = { before: [], after: [{ line: null, round: 1, heard: T0 + 50_000, segs: [box] }, { line: null, round: 3, heard: T0 + 130_000, segs: [{ kind: "visual" }] }] };
    const { head, after } = foldsSaid({ aligned, status: "stopped", startedAt: T0, endedAt: T0 + 180_000 }, parts, null);
    assert.deepEqual([head?.tally, head?.stopped, after[0]?.tally, after[0]?.stopped, after[0]?.of, after[1]], [{ legs: 1, calls: 1 }, false, { legs: 2, calls: 2 }, true, "message", null]);
    assert.match(String(after[0]?.words), /^Stopped/);
  });
  test("no calls, no count", () => assert.deepEqual([tallySaid(null), tallySaid({ legs: 0, calls: 0 }).words, tallySaid({ legs: 1, calls: 1 }).words], [{ words: "", title: "" }, "", "1 tool call"]));
});

describe("what a reply offers", () => {
  const done = { status: "done", userText: " ship it " };
  test("a flow, with the message's words; a plan at the depth chosen, else the agent's, while it stands; what a plan left", () => {
    assert.deepEqual([flowOffered({ ...done, flowOffer: true }), flowOffered({ ...done, flowOffer: true, stopped: true }), flowOffered(done)], ["ship it", "", ""]);
    const plan = { ...done, planOffer: { depth: "deep" } };
    assert.deepEqual([planOffered(plan, true), planOffered(plan, true, "light")?.depth, planOffered({ ...done, planOffer: { depth: "odd" } }, true)?.depth, planOffered(plan, false), planOffered({ ...plan, status: "streaming" }, true)], [{ words: "ship it", depth: "deep" }, "light", "standard", null, null]);
    assert.deepEqual([planLeft({ status: "done", planReady: { tasks: 2, steps: 0, goal: " G " } }), planLeft({ status: "done", planReady: {} })], ["Your plan is ready: 2 tasks on the task graph — G", ""]);
    assert.deepEqual([unusedWords({ unused: [{ tag: "a" }, { key: "b" }] }), unusedWords({})], ["You named @a and @b; they were not used", ""]);
  });
});

describe("under a reply", () => {
  const acts = (/** @type {any} */ turn, o = {}) => footSaid(turn, o).acts.map((a) => (a.disabled ? `(${a.key})` : a.key));
  test("the actions each turn has, and which of them write to the chat", () => {
    assert.deepEqual(acts({ status: "done", runId: "r" }, { folds: true }), ["copy", "fork", "retry", "details", "fold"]);
    assert.deepEqual(acts({ status: "streaming" }), ["copy", "(fork)", "retry"], "one running is forked once it ends");
    assert.deepEqual(acts({ status: "error" }), ["copy", "retry"], "one that failed has no answer to fork at");
    assert.deepEqual([acts({ status: "waiting" }), acts({ status: "done", withdrawn: true }), acts({ status: "done", own: {} }), acts({ status: "done", watched: true })], [[], ["retry"], ["copy", "fork"], ["copy", "fork"]]);
    assert.deepEqual(acts({ status: "done", runId: "r" }, { guest: true }), ["copy", "fork", "retry"], "a website's visitor reads no numbers");
    assert.deepEqual(footSaid({ status: "done", runId: "r" }, { folds: true }).acts.filter((a) => a.writes).map((a) => a.key), ["fork", "retry"]);
  });
  const flags = (/** @type {any} */ turn, o = {}) => footSaid(turn, o).status.map((f) => [f.press || f.tone, f.words]);
  test("what must not hide: a failure once, a stop to ask in its own tone, a cut reply, and a waiting message's ways out", () => {
    assert.deepEqual(flags({ status: "error", error: "boom" }), [["err", "failed"]]);
    assert.deepEqual(flags({ status: "error" }, { asked: "waits for room" }), [["ask", "waits for room"]]);
    assert.deepEqual(flags({ status: "stopped", reply: { stopReason: "max_tokens" } }), [], "a stop is said once, by the fold");
    assert.equal(flags({ status: "done", reply: { stopReason: "max_tokens" } })[0]?.[0], "warn");
    assert.deepEqual(flags({ status: "waiting", cancelWait() {}, stopIt() {} }), [["waiting", "Waiting — the chat is busy"], ["cancel", "Cancel"], ["go-first", "Stop it and go first"]]);
    const paused = { status: "error", accountChoice: { upstream: "b" }, accountRecovery: { state: "paused", from: "a", reason: "Out." } };
    assert.deepEqual([flags(paused, { accounts: true }).map((f) => f[0]), flags(paused).length], [["", "warn", "accounts"], 2], "the accounts are offered where they can be reviewed");
  });
  test("the details name each fact once, and the shape later requests see", () => {
    assert.deepEqual(detailRows({ segments: [{ id: "sent", text: "sent 300", title: "t", tone: "" }], shape: "folded by a compaction" }).map((r) => [r.label, r.value]), [["Sent", "300"], ["Later requests", "folded by a compaction"]]);
  });
});

describe("the files a turn changed", () => {
  test("its head, its rows with the place where that is another, and what is counted apart", () => {
    const t = treeSaid({ tree: { folder: "/a", totals: { files: 2, added: 3, removed: 1 }, files: [{ path: "z.js", status: "modified", added: 3, removed: 0 }, { path: "new.js", oldPath: "old.js", status: "renamed", place: "/b/c", via: "command", removed: 1 }], outside: [{ path: "/tmp/x" }, { path: "/tmp/x" }] } });
    assert.deepEqual([t?.head, t?.added, t?.removed, t?.outside, t?.during], ["2 files changed", "+3", "−1", 1, null]);
    assert.deepEqual(t?.rows.map((r) => [r.letter, r.label, r.path, r.via, r.added, r.removed]), [["M", "modified z.js", "z.js", "", "+3", "−0"], ["R", "renamed new.js", "old.js → new.js", "via a command", "+0", "−1"]]);
    assert.match(String(t?.rows[1].place), /^in /);
  });
  test("nothing written, no card; a website's visitor hears of no file outside", () => {
    assert.equal(treeSaid({}), null);
    const outside = { tree: { outside: [{ path: "x" }] } };
    assert.deepEqual([treeSaid(outside)?.count, treeSaid(outside)?.note, treeSaid(outside, { visit: true })], [0, "", null]);
  });
  test("what changed while commands ran: eight of its files, and how many more", () => {
    const u = uncertainSaid(11, Array.from({ length: 11 }, (_, i) => ({ place: i ? "/a" : "/z", path: `f${i}` })), "/a");
    assert.deepEqual([u.names.length, u.names[0], u.names[1], u.more], [8, "/z/f0", "f1", "… 3 more"]);
  });
});
