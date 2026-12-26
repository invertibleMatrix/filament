import { test } from "node:test";
import assert from "node:assert/strict";
import { chatMenuItems, thereMenuItems } from "../../../src/ui/harness/lib/chat-menu.js";
import { FOLDS, STRIP_FOLDS } from "../../../src/ui/harness/composer/bar-fit.js";
import controls from "../fixtures/controls.json" with { type: "json" };

const idle = { has: true, pinned: false, archived: false, thread: false, live: false, viewOnly: false };
const run = () => {};
const acts = {
  pin: run, rename: run, archive: run, unarchive: run, markUnread: run, detach: run, fork: run,
  child: { run }, moves: [{ label: "Move to project…", onClick: run }], worktree: run,
  moveOn: run, watch: { can: true, run }, remove: run,
};
const header = { copyPath: run, copyChatPath: run, copyId: run, reload: run };
const labels = (items) => items.filter((item) => !item.type).map((item) => item.label);

test("the phone menu inventory follows desktop row and title actions in order", () => {
  assert.deepEqual(labels(chatMenuItems(idle, acts)), controls.sidebar);
  const active = { ...idle, thread: true, pinned: true, archived: true, live: true };
  const items = chatMenuItems(active, acts);
  assert.deepEqual(labels(items), controls.thread);
  assert.deepEqual(labels(items.filter((item) => item.disabled)), [
    "Move to a worktree…", "Continue on another machine…",
  ]);
  const away = chatMenuItems({ ...idle, away: "Office", reach: true }, {
    ...acts, header, loadInto: run, hidden: { n: 2, show: run }, elsewhere: { here: run, bring: run, copy: run },
  });
  assert.deepEqual(labels(away), controls.header);
  assert.equal(away.at(-1).variant, "destructive");
});

test("a read-only device, offline machine and transfer each restrict the same target", () => {
  const view = { ...idle, viewOnly: true };
  assert.deepEqual(labels(chatMenuItems(view, acts)), []);
  assert.deepEqual(labels(chatMenuItems(view, { ...acts, header })), controls.viewHeader);
  const seat = { machine: "Office", silent: "Not connected", card: null, pressed: false };
  const actions = { take: run, act: run, acts };
  const remote = thereMenuItems(seat, actions).filter((item) => !item.type);
  assert.ok(remote.length > 0 && remote.every((item) => item.disabled));
  const transfer = thereMenuItems({ ...seat, silent: "", card: { words: "Interrupted", acts: ["again", "dismiss"] } }, actions);
  assert.deepEqual(labels(transfer), ["Try again", "Dismiss"]);
});

test("desktop composer folding priorities match the compact layout inventory", () => {
  assert.deepEqual(FOLDS, controls.bar);
  assert.deepEqual(STRIP_FOLDS, controls.strip);
});
