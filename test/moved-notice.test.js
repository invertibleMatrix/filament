// @ts-check
// The left bar's cards that each say once what an update's move moved (the plan's p8: Teams to orchestrators; 12-10:
// Cursor to Grok Build / Cursor): the update's kind of card at the bar's foot, shown while its `ui.notices.<key>` holds
// lines; Open opens the page its move names and leaves it there, Don't show again empties its lines for the data folder.
// Its own file: the page's API binds the `fetch` of when it loads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stubDocument } from "./helpers/dom-stub.js";
import { startApp } from "./helpers/app.js";

// (fails before: yes — p8e's review: no test held the card)
test("the card says what moved, three lines and how many more; Open leaves it there; Don't show again lets it go at once", async () => {
  const doc = stubDocument();
  try {
    const { movedNotice, MOVED_NOTICES } = await import("../src/ui/harness/lib/moved-notice.js");
    const kind = /** @type {import("../src/ui/harness/lib/moved-notice.js").MovedKind} */ (MOVED_NOTICES.find((k) => k.key === "teamsMoved"));
    /** @type {string[]} */
    const did = [];
    /** @type {string[]} */
    let said = [];
    const card = movedNotice({ kind, lines: () => said, open: () => did.push("open"), letGo: () => did.push("let go") });
    const el = /** @type {any} */ (card.el);
    assert.equal(el.hidden, true, "hidden while it has nothing to say");
    said = ["Your team Docs crew is the orchestrator Docs crew", "2 chats led by BugHunters run as Bug Hunter"];
    card.paint();
    assert.equal(el.hidden, false);
    assert.ok(el.classList.contains("upd-notice"), "the update's kind of card");
    assert.equal(el.textContent, `Teams became orchestrators${said.join("")}OpenDon't show again`);
    said = ["one", "two", "three", "four", "five"];
    card.paint();
    assert.equal(el.querySelector(".upd-sub").textContent, "onetwothreeand 2 more");
    assert.equal(el.title, said.join("\n"), "every line on its tip");
    const go = el.querySelector(".upd-go");
    assert.equal(go.getAttribute("aria-label"), "Open Library › Agents");
    go.dispatch("click");
    assert.deepEqual(did, ["open"]);
    assert.equal(el.hidden, false, "Open leaves the card where it is");
    el.querySelector(".upd-later").dispatch("click");
    assert.deepEqual(did, ["open", "let go"]);
    assert.equal(el.hidden, true, "Don't show again: gone at once");
    card.paint();
    assert.equal(el.hidden, true, "and gone still, whatever a read says before the write lands");
  } finally {
    doc.restore();
  }
});

// (fails before: yes — the card said Teams' move alone, so Cursor's had none)
test("Cursor's move has a card of its own, which opens Settings › Coding agents", async () => {
  const doc = stubDocument();
  try {
    const { movedNotice, MOVED_NOTICES } = await import("../src/ui/harness/lib/moved-notice.js");
    assert.deepEqual(MOVED_NOTICES.map((k) => k.key), ["teamsMoved", "cursorMoved"]);
    const kind = /** @type {import("../src/ui/harness/lib/moved-notice.js").MovedKind} */ (MOVED_NOTICES.find((k) => k.key === "cursorMoved"));
    const said = ["Cursor's CLI is Grok Build / Cursor now: your Cursor connection moved there"];
    const card = movedNotice({ kind, lines: () => said, open: () => {}, letGo: () => {} });
    const el = /** @type {any} */ (card.el);
    assert.equal(el.textContent, `Cursor became Grok Build / Cursor${said.join("")}OpenDon't show again`);
    assert.equal(el.querySelector(".upd-go").getAttribute("aria-label"), "Open Settings › Coding agents");
  } finally {
    doc.restore();
  }
});

test("the lines are the configuration's: none before it is read, none once let go, each kind its own", async () => {
  const { movedLines } = await import("../src/ui/harness/lib/moved-notice.js");
  assert.deepEqual(movedLines(undefined, "teamsMoved"), []);
  assert.deepEqual(movedLines({}, "teamsMoved"), [], "the page's copy before it is read: no card, so one let go never shows for a moment");
  assert.deepEqual(movedLines({ ui: { notices: { teamsMoved: ["a", "", "b"] } } }, "teamsMoved"), ["a", "b"]);
  assert.deepEqual(movedLines({ ui: { notices: { teamsMoved: [] } } }, "teamsMoved"), [], "Don't show again: no card");
  assert.deepEqual(movedLines({ ui: { notices: { teamsMoved: ["a"], cursorMoved: ["c"] } } }, "cursorMoved"), ["c"]);
});

// (fails before: yes — p8e's review: a view-only device's page showed the card, and its Don't show again was refused)
test("the page shows them where the tour's card shows: not popped out, not a chat alone, not on a view-only device", () => {
  const app = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
  assert.match(app, /lines: \(\) => \(POPPED \|\| CHAT_ONLY \|\| viewOnlyPage\(\) \? \[\] : movedLines\(state\.config, kind\.key\)\),/);
  assert.match(app, /tour: \{ shows: \(\) => !POPPED && !CHAT_ONLY && !viewOnlyPage\(\) && tourCardShows\(state\.config\),/);
});

test("the data folder keeps Don't show again: each kind's lines emptied through the harness's own fields", async () => {
  const shim = await startApp({});
  try {
    const st = await (await shim.api("/api/state")).json();
    for (const key of ["teamsMoved", "cursorMoved"]) {
      assert.deepEqual(st.config?.ui?.notices?.[key], [], `a data folder nothing moved in: no ${key} lines`);
      const w = await shim.api("/api/config/fields", { method: "PATCH", body: { set: { [`ui.notices.${key}`]: [] } } });
      assert.equal(w.status, 200, await w.clone().text());
      assert.deepEqual((await (await shim.api("/api/state")).json()).config?.ui?.notices?.[key], []);
    }
  } finally {
    await shim.stop();
  }
});
