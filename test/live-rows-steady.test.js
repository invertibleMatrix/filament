// @ts-check
// A running turn's rows never fold back under the reader (the owner's of 12-08: "when this would run there will be a
// flash of these tool calls and then the line would collapse into one making the very tail of the transcript getting
// snapped quite a bit"). A call that runs joins the row it will stand in once it ends; a box's rows only grow in the
// turn's view, the turn running or ended — a new call joins the last row or starts one, no row is formed again from
// another's calls, and one that must stand alone now (it ended showing pictures) parts its row where it stood, the part
// after it open where the row was. The row says its sentence, and once
// its call has run a moment, folded, that call's own line, its seconds and its Run in background with it. The folding
// stays (the owner's "we still need to be able to fold all these").
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { cardOf } from "../src/core/tool-vocab.js";
import { groupRuns, roundRows, steadyRuns, OFFER_AFTER_MS } from "../src/ui/harness/conversation/tools/render.js";
import { chipActions } from "../src/ui/harness/conversation/tools/layout.js";
import { CALL_NAMED_AFTER_MS } from "../src/ui/harness/lib/labels.js";
import { stubDocument } from "./helpers/dom-stub.js";

const g = /** @type {any} */ (globalThis);

/** @param {string} id @param {string} name @param {any} input @param {string} [state] */
const call = (id, name, input, state = "done") => ({ id, name, args: input, card: cardOf(name, input), state });
const EDIT = call("e1", "Edit", { file_path: "src/gamePlan.ts", old_string: "a", new_string: "b" });
const RUN = call("b1", "Bash", { command: "node --experimental-strip-types sandbox-agent/plan-check.mjs tests/fixtures/game.json" }, "running");
const RUN2 = call("b2", "Bash", { command: "npm run lint" }, "running");
const READS = [call("r1", "Read", { file_path: "a.js" }), call("r2", "Read", { file_path: "b.js" }), call("r3", "Read", { file_path: "c.js" })];
const SHOT = call("s1", "Read", { file_path: "shot.png" }, "running");
const PICTURED = { ...SHOT, state: "done", images: [{ ref: "p1", mediaType: "image/png" }] };
/** A test's own copy of a call: the page keeps what was opened by call id for the session. @param {any} t @param {string} tag */
const own = (t, tag) => ({ ...t, id: `${t.id}-${tag}` });
/** @param {any[]} runs */
const ids = (runs) => runs.map((r) => r.ids.join(","));

// (fails before: yes — a running call stood apart from every group until it ended, then folded into one)
test("a call that runs joins the group it will stand in once it ends; one its run's end left running does not", () => {
  assert.deepEqual(groupRuns([EDIT, RUN]), [{ start: 0, length: 2, family: "work" }]);
  assert.deepEqual(groupRuns([READS[0], { ...READS[1], state: "running" }]), [{ start: 0, length: 2, family: "explore" }]);
  // Whatever the round held, the groups while a call runs are the groups once it has ended.
  const rounds = [[EDIT, RUN], [...READS], [READS[0], EDIT, READS[1], READS[2]], [EDIT, READS[0], RUN], [RUN, EDIT, READS[0]]];
  for (const tools of rounds) {
    const ended = tools.map((t) => ({ ...t, state: "done" }));
    for (let i = 0; i < ended.length; i++) {
      const now = [...ended.slice(0, i), { ...ended[i], state: "running" }, ...ended.slice(i + 1)];
      assert.deepEqual(groupRuns(now), groupRuns(ended), `${tools.map((t) => t.id).join(",")}, ${ended[i].id} running`);
    }
  }
  // The call a turn broke at is not folded under "ran 3 commands".
  assert.deepEqual(groupRuns([EDIT, { ...RUN, state: "cut" }]), []);
  assert.deepEqual(groupRuns([EDIT, { ...RUN, state: "unfollowed" }]), []);
});

// (fails before: yes — there was no steadyRuns: each drawing grouped the box anew, and a later call took an earlier
// row's call into a group of its own, the row the person had open among them)
test("while it runs, a box's rows grow: a new call joins the last row or starts one, and no row is formed again", () => {
  const first = steadyRuns([EDIT, RUN], undefined, undefined, null);
  assert.deepEqual(ids(first.rows), ["e1,b1"], "nothing drawn before: the groups as groupRuns finds them");
  const next = steadyRuns([EDIT, { ...RUN, state: "done" }, RUN2], undefined, undefined, first.rows);
  assert.deepEqual(ids(next.rows), ["e1,b1,b2"], "the next command joins the row that stands, not a Terminal of its own");
  assert.deepEqual(next.runs, [{ start: 0, length: 3, family: "work" }]);
  assert.deepEqual(groupRuns([EDIT, { ...RUN, state: "done" }, RUN2]), [{ start: 1, length: 2, family: "terminal" }], "as a settled turn draws it");
  // A family's row takes its own; another kind starts a row, which the next call may join.
  const reads = steadyRuns(READS.slice(0, 2), undefined, undefined, null);
  const more = steadyRuns([...READS.slice(0, 2), EDIT], undefined, undefined, reads.rows);
  assert.deepEqual(ids(more.rows), ["r1,r2", "e1"]);
  assert.deepEqual(ids(steadyRuns([...READS.slice(0, 2), EDIT, READS[2]], undefined, undefined, more.rows).rows), ["r1,r2", "e1,r3"]);
  // A call that must stand alone now parts its row where it stood: the rows grow.
  const shot = steadyRuns([EDIT, SHOT], undefined, undefined, null);
  assert.deepEqual(ids(shot.rows), ["e1,s1"]);
  assert.deepEqual(ids(steadyRuns([EDIT, PICTURED], undefined, undefined, shot.rows).rows), ["e1", "s1"]);
  // One opened where it stood alone takes no call in with it.
  const alone = (/** @type {any} */ t) => t.id === "b1";
  assert.deepEqual(ids(steadyRuns([RUN, EDIT], undefined, alone, [{ ids: ["b1"], family: null }]).rows), ["b1", "e1"]);
  // (changed with the review of 12-08: a call new before one drawn before takes no row of it; only calls drawn before
  // and come in another order draw the box anew)
  assert.deepEqual(ids(steadyRuns([RUN, EDIT], undefined, undefined, [{ ids: ["e1"], family: null }]).rows), ["b1", "e1"]);
  assert.deepEqual(ids(steadyRuns([RUN, EDIT], undefined, undefined, [{ ids: ["e1"], family: null }, { ids: ["b1"], family: null }]).rows), ["b1,e1"]);
});

// (fails before: yes — a box with fewer calls than drawn before was drawn anew: the edit apart, the reads an Explore row)
test("a call that leaves the box, or a box parted in two, moves no row: each call stays in the row it stood in", () => {
  const work = [{ ids: ["e1", "r1", "r2"], family: "work" }, { ids: ["t1"], family: null }];
  assert.deepEqual(ids(steadyRuns([EDIT, READS[0], READS[1]], undefined, undefined, work).rows), ["e1,r1,r2"], "a plan call its card took");
  const parted = [{ ids: ["e1", "r1", "r2", "r3"], family: "work" }];
  assert.deepEqual(ids(steadyRuns([EDIT, READS[0]], undefined, undefined, parted).rows), ["e1,r1"], "a box's first part");
  const second = steadyRuns([READS[1], READS[2]], undefined, undefined, parted);
  assert.deepEqual([ids(second.rows), second.runs], [["r2,r3"], [{ start: 0, length: 2, family: "work", from: "e1" }]], "its second: the row it went on from");
});

// (fails before: no — a guard: with groupRuns alone too, a call's start or end never leaves fewer rows once running calls
// join theirs; before that, one ending took the rows from two to one)
test("over any run of calls starting and ending, with pictures among them, a box never has fewer rows than before", () => {
  const calls = [EDIT, READS[0], RUN, SHOT, READS[1], RUN2, READS[2]];
  const ended = (/** @type {any} */ t) => (t === SHOT ? PICTURED : { ...t, state: t.state === "running" ? "done" : t.state });
  for (let seed = 1; seed <= 40; seed++) {
    let n = seed;
    const rand = () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);
    /** @type {any[]} */
    const now = [];
    /** @type {any} */
    let was = null;
    let rows = 0;
    for (let step = 0; step < 14; step++) {
      const open = now.map((t, i) => [t, i]).filter(([t]) => t.state === "running");
      if (now.length < calls.length && (rand() < 0.5 || !open.length)) now.push({ ...calls[now.length], state: "running" });
      else if (open.length) {
        const [t, i] = open[Math.floor(rand() * open.length)];
        now[i] = ended({ ...calls.find((c) => c.id === t.id) });
      }
      const s = steadyRuns(now, undefined, undefined, was);
      assert.ok(s.rows.length >= rows, `seed ${seed} step ${step}: ${ids(was || [])} → ${ids(s.rows)}`);
      rows = s.rows.length;
      was = s.rows;
    }
  }
});

describe("a running round's rows", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  before(() => {
    doc = stubDocument();
  });
  after(() => doc.restore());
  /** @param {any[]} tools */
  const cellOf = (tools) => ({ round: 1, order: tools.map((t) => t.id), tools: new Map(tools.map((t) => [t.id, t])), plan: null });
  /** The line a row shows: a running group's sentence, or its call's once it names it while folded; else its own. @param {any} row */
  const lineOf = (row) => {
    const summary = row.children[0];
    const named = row.classList.contains("is-naming") && !row.open;
    return summary.querySelector(named ? ".tool-line.is-call" : ".tool-line.is-sentence") || summary;
  };
  /** What the line a row shows says in a part. @param {any} row @param {string} cls */
  const said = (row, cls) => lineOf(row).querySelector(`.${cls}`)?.textContent ?? null;
  /** The person opens a row: a press on it, the row opening. @param {any} row */
  const press = (row) => {
    row.querySelector("summary").dispatch("click");
    row.open = true;
    row.dispatch("toggle");
  };
  /** Timers the test runs itself, on the page's window and the global's. */
  const clock = () => {
    /** @type {[() => void, number][]} */
    const due = [];
    const was = [g.window.setTimeout, g.setTimeout];
    g.window.setTimeout = g.setTimeout = (/** @type {() => void} */ fn, /** @type {number} */ ms) => due.push([fn, ms]);
    return { due, run: () => due.splice(0).forEach(([fn]) => fn()), restore: () => void ([g.window.setTimeout, g.setTimeout] = was) };
  };

  // (fails before: yes — the edit and the running command stood as two rows, then folded into one as it ended)
  test("call by call, its rows never fold back: the row names the call that runs, then says the group's sentence", () => {
    /** @type {import("../src/ui/harness/conversation/tools/render.js").DrawnRows} */
    const drawn = new Map();
    const at = Date.now() - 3000;
    const steps = [
      [{ ...EDIT, state: "running" }],
      [EDIT],
      [EDIT, { ...RUN, at }],
      [EDIT, { ...RUN, at, live: "checking 12 plans\n" }],
      [EDIT, { ...RUN, at, state: "done", preview: "12 plans ok", exitCode: 0 }],
    ];
    /** @type {any[][]} */
    const drawnRows = [];
    /** @type {any} */
    let running = null;
    for (const [i, tools] of steps.entries()) {
      const rows = /** @type {any[]} */ (roundRows(cellOf(tools), { live: true, drawn, runId: "run1", moveRun: "run1" }));
      drawnRows.push(rows);
      if (i !== 2 && i !== 3) continue;
      // The command has run three seconds: folded, the row names it as its own row did.
      const [row] = rows;
      assert.ok(row.classList.contains("running"), "it reads as running");
      assert.equal(said(row, "tool-kind"), "Run", "the call's own line: its kind");
      assert.match(String(said(row, "tool-secondary")), /^node --experimental-strip-types sandbox-agent\/plan-check\.mjs/);
      assert.equal(said(row, "tool-after")?.startsWith("· 3s"), true, "its seconds");
      assert.equal(said(row, "tool-status"), "+1", "and how many more calls the row holds");
      assert.equal(row.querySelector(".tool-children").children.length, 2, "opened: each of its calls, the running one too");
      // A mark on the group's line, which a drawing of it takes off: a line of output draws the command's row alone.
      if (i === 2) lineOf(row).setAttribute("data-unchanged", "");
      else assert.equal(lineOf(row).hasAttribute("data-unchanged"), true, "a line of its output draws the command's row, not the group's line");
      if (i === 3) assert.match(String(row.querySelector(".tool-children .term-out.live")?.textContent), /checking 12 plans/, "the output is in the command's own card");
      running = row;
    }
    assert.deepEqual(drawnRows.map((rows) => rows.length), [1, 1, 1, 1, 1], "never two rows and back to one");

    const [ended] = drawnRows[4];
    assert.equal(ended, running, "the same row on the page, drawn into");
    assert.equal(ended.classList.contains("running"), false);
    assert.equal(said(ended, "tool-kind"), "Changed 1 file and ran 1 command", "ended: the group's own sentence");
    assert.equal(said(ended, "tool-after"), null, "no seconds once it ended");
    assert.equal(said(ended, "tool-status"), null);
  });

  // (fails before: yes — the line swapped to each call's own as it started, however soon it ended)
  test("a call is named once it has run a moment: till then, and opened, the row says its sentence", () => {
    const timers = clock();
    try {
      const [row] = /** @type {any[]} */ (roundRows(cellOf([own(EDIT, "name"), { ...own(RUN, "name"), at: Date.now() - 100 }]), { live: true, drawn: new Map(), runId: "run1" }));
      assert.equal(row.classList.contains("is-naming"), false);
      assert.equal(said(row, "tool-kind"), "Changed 1 file and ran 1 command", "the call counted as it will stand once it ends");
      const naming = timers.due.find(([, ms]) => ms > 800 && ms <= CALL_NAMED_AFTER_MS);
      assert.ok(naming, "named when it has run CALL_NAMED_AFTER_MS, though no event draws it again");
      naming[0]();
      assert.equal(row.classList.contains("is-naming"), true);
      assert.equal(said(row, "tool-kind"), "Run");
      press(row);
      assert.equal(said(row, "tool-kind"), "Changed 1 file and ran 1 command", "opened: its sentence over each of its calls");
    } finally {
      timers.restore();
    }
  });

  // (fails before: yes — the next command's line was drawn into the one that stood, its Run in background the last
  // command's, whose wait had passed: hidden for good)
  test("the next command in the row offers its own Run in background once it has run a while", () => {
    const was = chipActions.toBackground;
    chipActions.toBackground = async () => null;
    const timers = clock();
    try {
      /** @type {import("../src/ui/harness/conversation/tools/render.js").DrawnRows} */
      const drawn = new Map();
      const o = { live: true, drawn, runId: "run1", moveRun: "run1" };
      const edit = own(EDIT, "bg");
      const first = { ...own(RUN, "bg"), at: Date.now() - OFFER_AFTER_MS - 1000, movable: true };
      const [row] = /** @type {any[]} */ (roundRows(cellOf([edit, first]), o));
      assert.equal(lineOf(row).querySelector(".tool-bg")?.classList.contains("hidden"), false, "the first, long past its wait: offered");
      const second = { ...own(RUN2, "bg"), at: Date.now() - 100, movable: true };
      const [again] = /** @type {any[]} */ (roundRows(cellOf([edit, { ...first, state: "done", preview: "ok" }, second]), o));
      assert.equal(again, row);
      const btn = () => row.querySelector(".tool-line.is-call .tool-bg");
      assert.equal(btn()?.classList.contains("hidden"), true, "the second, just started: not yet");
      timers.run();
      assert.equal(btn()?.classList.contains("hidden"), false, "past its wait: offered on the row that stands");
    } finally {
      timers.restore();
      chipActions.toBackground = was;
    }
  });

  // (fails before: no — a guard the review of 12-08 asked for: with groupRuns alone too, the picture's call ending adds a
  // row and takes none)
  test("a call that ends showing pictures steps out of its row after the calls before it: the rows grow", () => {
    /** @type {import("../src/ui/harness/conversation/tools/render.js").DrawnRows} */
    const drawn = new Map();
    const o = { live: true, drawn, runId: "run1" };
    const edit = own(EDIT, "pic");
    const [row] = /** @type {any[]} */ (roundRows(cellOf([edit, own(SHOT, "pic")]), o));
    const rows = /** @type {any[]} */ (roundRows(cellOf([edit, own(PICTURED, "pic")]), o));
    assert.equal(row.querySelector(".tool-children")?.children.length, 2, "one row while it ran");
    assert.equal(rows.length, 2);
    assert.match(String(rows[0].textContent), /gamePlan\.ts/, "the edit where the row stood, the picture's call after it");
  });

  // (fails before: yes — the next command formed a Terminal group of its own with the one opened, closed, and the open
  // row went)
  test("a card opened in its row stays there, open, as the next calls come and end", () => {
    /** @type {import("../src/ui/harness/conversation/tools/render.js").DrawnRows} */
    const drawn = new Map();
    const o = { live: true, drawn, runId: "run1" };
    const [edit, run, run2] = [own(EDIT, "open"), own(RUN, "open"), own(RUN2, "open")];
    const [row] = /** @type {any[]} */ (roundRows(cellOf([edit, { ...run, at: Date.now() }]), o));
    press(row);
    press(row.querySelector(".tool-children").children[1]);
    const steps = [
      [edit, { ...run, state: "done", preview: "ok" }, { ...run2, at: Date.now() }],
      [edit, { ...run, state: "done", preview: "ok" }, { ...run2, state: "done", preview: "clean" }],
    ];
    for (const tools of steps) {
      const rows = /** @type {any[]} */ (roundRows(cellOf(tools), o));
      assert.deepEqual([rows.length, rows[0], rows[0].open], [1, row, true], "the row that was open");
      const kids = rows[0].querySelector(".tool-children").children;
      assert.deepEqual([kids.length, kids[1].open], [3, true], "the card opened in it");
    }
  });

  // (fails before: no — before, no running call joined a group, so none opened stood out of one; it fails where a
  // running command you opened is not held apart, `heldOpen`, its card folding into the group as the next call starts)
  test("a command whose card you opened as it ran alone stands alone, running and once it ended", () => {
    /** @type {import("../src/ui/harness/conversation/tools/render.js").DrawnRows} */
    const drawn = new Map();
    const watched = { ...RUN, id: "b9", at: Date.now() };
    const [alone] = roundRows(cellOf([watched]), { live: true, drawn, runId: "run1" });
    press(alone);
    const later = call("r9", "Read", { file_path: "notes.md" }, "running");
    const rows = roundRows(cellOf([watched, later]), { live: true, drawn, runId: "run1" });
    assert.equal(rows.length, 2);
    assert.equal(rows[0], alone, "its card stays where you opened it");
    const done = roundRows(cellOf([{ ...watched, state: "done", preview: "ok" }, { ...later, state: "done" }]), { live: true, drawn, runId: "run1" });
    assert.equal(done.length, 2, "nor folds as it ends");
    assert.equal(roundRows(cellOf([{ ...watched, state: "done", preview: "ok" }, { ...later, state: "done" }]), { runId: "run1" }).length, 1, "the chat opened again: the turn's work folds");
  });

  // (fails before: yes — the turn's end laid its rows out anew: the edit apart and the commands a Terminal row of their
  // own, closed, the row the person had open and the card they opened in it gone from view)
  test("the turn's end lays no row anew: its view keeps the rows it watched grow, open as they were", () => {
    /** @type {import("../src/ui/harness/conversation/tools/render.js").DrawnRows} */
    const drawn = new Map();
    const [edit, run, run2] = [own(EDIT, "end"), own(RUN, "end"), own(RUN2, "end")];
    const done = (/** @type {any} */ t) => ({ ...t, state: "done", preview: "ok" });
    roundRows(cellOf([edit, { ...run, at: Date.now() }]), { live: true, drawn, runId: "run1" });
    const [row] = /** @type {any[]} */ (roundRows(cellOf([edit, done(run), { ...run2, at: Date.now() }]), { live: true, drawn, runId: "run1" }));
    press(row);
    press(row.querySelector(".tool-children").children[1]);
    const settled = /** @type {any[]} */ (roundRows(cellOf([edit, done(run), done(run2)]), { drawn, runId: "run1" }));
    assert.deepEqual([settled.length, settled[0], settled[0].open], [1, row, true], "the row the person had open, where it stood");
    assert.equal(said(settled[0], "tool-kind"), "Changed 1 file and ran 2 commands");
    assert.equal(settled[0].querySelector(".tool-children").children[1].open, true, "and the card opened in it");
    assert.equal(roundRows(cellOf([edit, done(run), done(run2)]), { runId: "run1" }).length, 2, "the chat opened again: its rows fall as a finished turn's");
  });

  // (fails before: yes — the calls after the picture's formed a group of their own, closed, the card opened in it hidden)
  test("a row parted by a call that ends showing pictures keeps its calls in view: the part after it is open as the row was", () => {
    /** @type {import("../src/ui/harness/conversation/tools/render.js").DrawnRows} */
    const drawn = new Map();
    const o = { live: true, drawn, runId: "run1" };
    const [edit, shot, b, c] = [own(EDIT, "part"), own(SHOT, "part"), own(READS[1], "part"), { ...own(READS[2], "part"), state: "running" }];
    for (const tools of [[edit], [edit, shot], [edit, shot, b]]) roundRows(cellOf(tools), o);
    const [row] = /** @type {any[]} */ (roundRows(cellOf([edit, shot, b, c]), o));
    press(row);
    press(row.querySelector(".tool-children").children[2]);
    const rows = /** @type {any[]} */ (roundRows(cellOf([edit, { ...PICTURED, id: shot.id }, b, c]), o));
    assert.equal(rows.length, 3, "the edit, the picture's call, the reads after it");
    const kids = rows[2].querySelector(".tool-children").children;
    assert.deepEqual([rows[2].open, kids.length, kids[0].open], [true, 2, true], "open, with the card opened in it");
  });

  // (fails before: yes — the folded line's button, drawn before the card's was pressed, sent the command a second time)
  test("Run in background sends a command once, whichever of its buttons is pressed", () => {
    const was = chipActions.toBackground;
    /** @type {string[]} */
    const sent = [];
    chipActions.toBackground = async (_run, id) => (sent.push(id), null);
    try {
      const cmd = { ...own(RUN, "once"), at: Date.now() - OFFER_AFTER_MS - 1000, movable: true };
      const [row] = /** @type {any[]} */ (roundRows(cellOf([own(EDIT, "once"), cmd]), { live: true, drawn: new Map(), runId: "run1", moveRun: "run1" }));
      const card = row.querySelector(".tool-children .tool-bg");
      const line = row.querySelector(".tool-line.is-call .tool-bg");
      assert.ok(card && line && card !== line, "the card's own and the folded line's");
      card.dispatch("click", { preventDefault() {}, stopPropagation() {} });
      line.dispatch("click", { preventDefault() {}, stopPropagation() {} });
      assert.deepEqual(sent, [cmd.id]);
      assert.deepEqual([card.textContent, line.textContent], ["Sending…", "Sending…"]);
    } finally {
      chipActions.toBackground = was;
    }
  });

  // (fails before: yes — the folded line, drawn again while its command was sent from its card, stayed a dead
  // "Sending…" once the move was refused)
  test("a refused move gives back each of its command's buttons, one drawn while it was sent among them", async () => {
    const was = chipActions.toBackground;
    /** @type {(why: string | null) => void} */
    let answer = () => {};
    chipActions.toBackground = () => new Promise((r) => (answer = r));
    try {
      const o = { live: true, drawn: new Map(), runId: "run1", moveRun: "run1" };
      const read = { ...own(READS[0], "refused"), state: "running" };
      const cmd = { ...own(RUN, "refused"), at: Date.now() - OFFER_AFTER_MS - 1000, movable: true };
      const [row] = /** @type {any[]} */ (roundRows(cellOf([read, cmd]), o));
      row.querySelector(".tool-children .tool-bg").dispatch("click", { preventDefault() {}, stopPropagation() {} });
      // The read ends meanwhile: the group's line is drawn again, its command's button as sent.
      const [again] = /** @type {any[]} */ (roundRows(cellOf([{ ...read, state: "done" }, cmd]), o));
      assert.equal(again, row);
      const buttons = () => [row.querySelector(".tool-line.is-call .tool-bg"), row.querySelector(".tool-children .tool-bg")];
      assert.deepEqual(buttons().map((b) => b.textContent), ["Sending…", "Sending…"]);
      answer("It finished before it could move");
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(buttons().map((b) => [b.textContent, !!b.disabled]), [["Run in background", false], ["Run in background", false]]);
    } finally {
      chipActions.toBackground = was;
    }
  });
});
