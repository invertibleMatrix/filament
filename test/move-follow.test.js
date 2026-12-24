// @ts-check
// The chat on screen stays on screen as it moves between machines (src/ui/harness/lib/move-follow.js): its live chat takes
// the place of the copy left behind, in both directions, and nothing is opened for a person who looked away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { atField, createMoveFollow } from "../src/ui/harness/lib/move-follow.js";

/** A page: what it shows of this machine, or of another in place; whether that machine's list holds the chat yet; whether what is on screen is in use; whether the app shows a chat in place now. */
function page() {
  const at = { here: "ball", there: /** @type {{ machine: string, chain: string } | null} */ (null), listed: false, free: true, shows: true };
  /** @type {string[]} */
  const opened = [];
  /** @type {(() => void)[]} */
  const waits = [];
  const follow = createMoveFollow({
    here: () => (at.there || !at.here ? null : { chain: at.here, free: at.free }),
    there: () => at.there && { ...at.there, free: at.free },
    openThere: (chain) => {
      if (!at.listed) return null;
      opened.push(`there ${chain}${at.shows ? "" : " refused"}`);
      if (at.shows) at.there = { machine: "m-mac", chain };
      return Promise.resolve(at.shows);
    },
    openHere: (chain) => void opened.push(`here ${chain}`),
    later: (fn) => void waits.push(fn),
  });
  /** A move of "ball" and its thread, said at each step. @param {string[]} states @param {Record<string, any>} [o] */
  const say = (states, o = {}) => { for (const state of states) follow.heard({ transfer: "t1", state, chats: ["ball", "mesh"], to: { id: "M-Mac", name: "Mac" }, ...o }); };
  /** What waits a moment, that moment over. */
  const moment = async () => {
    await new Promise((r) => setImmediate(r));
    for (const fn of waits.splice(0)) fn();
    await new Promise((r) => setImmediate(r));
  };
  return { at, opened, follow, say, waits, moment };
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

// (fails before: yes — the review of 4691a73e1: it covered the Changes view, or a terminal, the person was at)
test("held while the person is at something the other would cover, both ways; shown once they are not", async () => {
  const p = page();
  Object.assign(p.at, { listed: true, free: false });
  p.say(["copying", "done"]);
  p.follow.look();
  await p.moment();
  assert.deepEqual(p.opened, []);
  assert.equal(p.waits.length, 1, "one look at a time waits, however many were asked");
  p.at.free = true;
  await p.moment();
  assert.deepEqual(p.opened, ["there ball"]);
  assert.equal(p.waits.length, 0, "and none after");

  const home = page();
  Object.assign(home.at, { there: { machine: "m-mac", chain: "ball" }, free: false });
  home.say(["copying", "done"], HOME);
  await home.moment();
  assert.deepEqual(home.opened, []);
  home.at.free = true;
  await home.moment();
  assert.deepEqual(home.opened, ["here ball"]);

  const left = page();
  Object.assign(left.at, { listed: true, free: false });
  left.say(["copying", "done"]);
  Object.assign(left.at, { here: "notes", free: true });
  await left.moment();
  left.at.here = "ball";
  await left.moment();
  assert.deepEqual(left.opened, [], "gone to another chat meanwhile: left where it is");
});

// (fails before: yes — the review of 4691a73e1: refused, the whole page of that machine opened over the chat being read there)
test("the app showing that machine's whole page, it waits for this computer's; its copy asked for meanwhile stays", async () => {
  const p = page();
  Object.assign(p.at, { listed: true, shows: false });
  p.say(["copying", "done"]);
  await p.moment();
  assert.deepEqual(p.opened, ["there ball refused", "there ball refused"]);
  p.at.shows = true;
  await p.moment();
  assert.equal(p.opened.at(-1), "there ball");
  await p.moment();
  assert.equal(p.opened.length, 3, "once");

  const copy = page();
  Object.assign(copy.at, { listed: true, shows: false });
  copy.follow.asked("ball");
  copy.follow.look();
  copy.follow.stays();
  copy.at.shows = true;
  await copy.moment();
  await copy.moment();
  assert.deepEqual(copy.opened, ["there ball refused"]);
});

test("a field of the chat's column is in use, its message box and the left bar's are not", () => {
  const field = (/** @type {string} */ where) => ({ where, matches: () => true });
  const column = { contains: (/** @type {any} */ el) => el.where !== "bar" };
  const box = { contains: (/** @type {any} */ el) => el.where === "box" };
  const at = (/** @type {any} */ el) => atField({ activeElement: el }, column, box);
  assert.deepEqual([at(field("terminal")), at(field("box")), at(field("bar")), at({ where: "text", matches: () => false }), at(null)], [true, false, false, false, false]);
});
