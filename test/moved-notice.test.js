// @ts-check
// The left bar's card that says once what the update that made Teams orchestrators moved (the plan's p8): the update's
// kind of card at the bar's foot, shown while `ui.notices.teamsMoved` holds lines; Open opens Library › Agents and leaves
// it there, Don't show again empties the lines for the data folder. Its own file: the page's API binds the `fetch` of
// when it loads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stubDocument } from "./helpers/dom-stub.js";
import { startApp } from "./helpers/app.js";

// (fails before: yes — p8e's review: no test held the card)
test("the card says what moved, three lines and how many more; Open leaves it there; Don't show again lets it go at once", async () => {
  const doc = stubDocument();
  try {
    const { movedNotice, MOVED_TITLE } = await import("../src/ui/harness/lib/moved-notice.js");
    /** @type {string[]} */
    const did = [];
    /** @type {string[]} */
    let said = [];
    const card = movedNotice({ lines: () => said, open: () => did.push("open"), letGo: () => did.push("let go") });
    const el = /** @type {any} */ (card.el);
    assert.equal(el.hidden, true, "hidden while it has nothing to say");
    said = ["Your team Docs crew is the orchestrator Docs crew", "2 chats led by BugHunters run as Bug Hunter"];
    card.paint();
    assert.equal(el.hidden, false);
    assert.ok(el.classList.contains("upd-notice"), "the update's kind of card");
    assert.equal(el.textContent, `${MOVED_TITLE}${said.join("")}OpenDon't show again`);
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

test("the lines are the configuration's: none before it is read, none once let go", async () => {
  const { movedLines } = await import("../src/ui/harness/lib/moved-notice.js");
  assert.deepEqual(movedLines(undefined), []);
  assert.deepEqual(movedLines({}), [], "the page's copy before it is read: no card, so one let go never shows for a moment");
  assert.deepEqual(movedLines({ ui: { notices: { teamsMoved: ["a", "", "b"] } } }), ["a", "b"]);
  assert.deepEqual(movedLines({ ui: { notices: { teamsMoved: [] } } }), [], "Don't show again: no card");
});

// (fails before: yes — p8e's review: a view-only device's page showed the card, and its Don't show again was refused)
test("the page shows it where the tour's card shows: not popped out, not a chat alone, not on a view-only device", () => {
  const app = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
  assert.match(app, /moved: \{ lines: \(\) => \(POPPED \|\| CHAT_ONLY \|\| viewOnlyPage\(\) \? \[\] : movedLines\(state\.config\)\),/);
  assert.match(app, /tour: \{ shows: \(\) => !POPPED && !CHAT_ONLY && !viewOnlyPage\(\) && tourCardShows\(state\.config\),/);
});

test("the data folder keeps Don't show again: the lines emptied through the harness's own fields", async () => {
  const shim = await startApp({});
  try {
    const st = await (await shim.api("/api/state")).json();
    assert.deepEqual(st.config?.ui?.notices?.teamsMoved, [], "a data folder no team moved in: no lines");
    const w = await shim.api("/api/config/fields", { method: "PATCH", body: { set: { "ui.notices.teamsMoved": [] } } });
    assert.equal(w.status, 200, await w.clone().text());
    assert.deepEqual((await (await shim.api("/api/state")).json()).config?.ui?.notices?.teamsMoved, []);
  } finally {
    await shim.stop();
  }
});
