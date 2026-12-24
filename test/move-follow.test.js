// @ts-check
// The chat on screen stays on screen as it moves between machines (src/ui/harness/lib/move-follow.js): its live chat takes
// the place of the copy left behind, in both directions, and nothing is opened for a person who looked away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMoveFollow } from "../src/ui/harness/lib/move-follow.js";

/** A page: what it shows of this machine, or of another in place; whether that machine's list holds the chat yet. */
function page() {
  const at = { here: "ball", there: /** @type {{ machine: string, chain: string } | null} */ (null), listed: false };
  /** @type {string[]} */
  const opened = [];
  const follow = createMoveFollow({
    here: () => (at.there ? "" : at.here),
    there: () => at.there,
    openThere: (chain) => {
      if (!at.listed) return false;
      opened.push(`there ${chain}`);
      at.there = { machine: "m-mac", chain };
      return true;
    },
    openHere: (chain) => void opened.push(`here ${chain}`),
  });
  /** A move of "ball" and its thread, said at each step. @param {string[]} states @param {Record<string, any>} [o] */
  const say = (states, o = {}) => { for (const state of states) follow.heard({ transfer: "t1", state, chats: ["ball", "mesh"], to: { id: "M-Mac", name: "Mac" }, ...o }); };
  return { at, opened, follow, say };
}
const HOME = { here: true, of: { id: "M-Mac", name: "Mac" }, to: { id: "m-pc", name: "PC" } };

// (fails before: yes — the page stayed on the copy left here, which takes no words)
test("gone to another machine: its live chat takes the copy's place once that machine's list holds it, and once", () => {
  const p = page();
  p.say(["copying", "waiting", "handing", "giving", "given"]);
  assert.deepEqual(p.opened, [], "not while it is on its way");
  p.say(["done"]);
  p.follow.look();
  assert.deepEqual(p.opened, [], "its list is not here yet");
  p.at.listed = true;
  p.follow.look();
  p.follow.look();
  assert.deepEqual(p.opened, ["there ball"]);
});

test("a thread that goes with its lead is followed the same way", () => {
  const p = page();
  Object.assign(p.at, { here: "mesh", listed: true });
  p.say(["copying", "done"]);
  assert.deepEqual(p.opened, ["there mesh"]);
});

// (fails before: yes — the page stayed on the other machine's view of a chat it no longer had)
test("come to this machine, shown in place from the other: the chat here takes its place", () => {
  const p = page();
  p.at.there = { machine: "m-mac", chain: "ball" };
  p.say(["copying", "given", "done"], HOME);
  assert.deepEqual(p.opened, ["here ball"]);
});

// (fails before: yes — pressed a moment before its machine was known to answer, the copy stood until it was pressed again)
test("one opened by its copy as its machine did not answer opens there once it does; the copy asked for itself stays", () => {
  const p = page();
  p.follow.asked("ball");
  p.follow.look();
  assert.deepEqual(p.opened, []);
  p.at.listed = true;
  p.follow.look();
  assert.deepEqual(p.opened, ["there ball"]);
  const copy = page();
  copy.follow.asked("ball");
  copy.follow.stays();
  copy.at.listed = true;
  copy.follow.look();
  assert.deepEqual(copy.opened, []);
});

test("nothing is opened for one who looked away, for another chat, for a move that failed or was cancelled, nor for one already over", () => {
  const away = page();
  away.say(["copying", "done"]);
  away.at.here = "notes";
  away.at.listed = true;
  away.follow.look();
  away.at.here = "ball";
  away.follow.look();
  assert.deepEqual(away.opened, [], "back on it later: its row opens it");

  const other = page();
  Object.assign(other.at, { here: "notes", listed: true });
  other.say(["copying", "done"]);
  other.at.there = { machine: "m-lap", chain: "ball" };
  other.say(["copying", "done"], HOME);
  other.at.there = { machine: "m-mac", chain: "bake" };
  other.say(["copying", "done"], HOME);
  assert.deepEqual(other.opened, []);

  for (const states of [["copying", "failed"], ["copying", "cancelled"], ["done"]]) {
    const p = page();
    p.at.listed = true;
    p.say(states);
    assert.deepEqual(p.opened, [], states.join());
  }
});
