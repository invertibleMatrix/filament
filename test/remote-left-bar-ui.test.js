// @ts-check
// Settings › Machines in the desktop app (the owner's of 12-02): each other machine has a switch, List its chats in the
// left bar, on by default, whether the machine answers or not. A press leaves its chats out of this computer's left
// bar, or lists them again, through state.js `setDeskHidden` (the data folder's `ui.desk.hidden`, by the machine's id
// in lower case); the switch waits while it moves, and a move refused is said. Moved elsewhere (the left bar's Machines,
// the machines menu, another window, `filament desk`), it is drawn again as it stands, and a page left stops hearing it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isOn, isStill, openMachines, pick, sectionOf, settle, switchAt, switchesIn } from "./helpers/machines-page.js";

/** A machine's left bar switch once it is picked, none where it has none. @param {any} body @param {string} name */
const barOf = async (body, name) => switchAt(await pick(body, name), `List its chats in the left bar (${name})`);

/**
 * The machines left out as state.js keeps them, a move held until `let` where `hold` is set, refused where `refuse` is;
 * the moves and what hears them recorded. @param {{ hidden?: string[], refuse?: string, hold?: boolean }} [o]
 */
const deskOf = (o = {}) => {
  const hidden = new Set(o.hidden || []);
  /** @type {Record<string, boolean>[]} */
  const moves = [];
  /** @type {(() => void)[]} */
  const hears = [];
  const seen = { unheard: 0 };
  /** @type {() => void} */
  let free = () => {};
  const held = new Promise((r) => void (free = () => r(undefined)));
  const desk = {
    hidden: () => hidden,
    /** @param {Record<string, boolean>} m */
    move: async (m) => {
      moves.push(m);
      const was = new Set(hidden);
      for (const [id, hide] of Object.entries(m)) hide ? hidden.add(id) : hidden.delete(id);
      if (o.hold) await held;
      if (!o.refuse) return { ok: true };
      hidden.clear();
      for (const id of was) hidden.add(id);
      return { ok: false, error: o.refuse };
    },
    /** @param {() => void} fn */
    onMoved: (fn) => (hears.push(fn), () => void seen.unheard++),
  };
  return { desk, hidden, moves, hears, seen, free: () => free() };
};

/** The page, its devices none, the app's bridge over `rows`, the left bar's machines as `desk` keeps them. @param {any[]} rows @param {any} desk */
async function open(rows, desk) {
  const api = async (/** @type {string} */ path) => {
    if (path === "/schema") return { config: {} };
    if (path === "/state") return { version: "9.9.9", machine: { id: "m-1", name: "Laptop" }, viewer: "local", device: null, config: {} };
    if (path === "/remote/devices") return { devices: [], pending: [] };
    if (path === "/upstreams") return { upstreams: [] };
    throw Object.assign(new Error(`no route ${path}`), { status: 404, body: { error: `no route ${path}` } });
  };
  return openMachines({ api, desk, app: { addMachine: () => {}, agentMachines: async () => ({ machines: structuredClone(rows) }), agentsOn: async () => null } });
}

const MAC = { id: "M-Mac", name: "Mac mini", on: false, kept: false, ready: true, words: null };
const BOX = { id: "m-box", name: "Build box", on: false, kept: false, ready: false, away: "quiet", words: "Build box does not answer." };

test("each other machine's left bar switch, on by default whether it answers or not; a press leaves its chats out by its id in lower case, the switch waiting meanwhile, and lists them again", async () => {
  const d = deskOf({ hold: true });
  const p = await open([MAC, BOX], d.desk);
  for (const name of ["Mac mini", "Build box"]) {
    const s = await barOf(p.body, name);
    assert.ok(s, `${name}'s switch`);
    assert.deepEqual([isOn(s), isStill(s)], [true, false]);
  }
  const mac = await barOf(p.body, "Mac mini");
  assert.equal(mac.attrs["data-desk"], "m-mac");
  // How this window shows it is a part of its own, never among what this Filament may do there.
  const shown = sectionOf(p.body, "In this window");
  assert.deepEqual(switchesIn(shown), ["List its chats in the left bar (Mac mini)"]);
  assert.equal(shown.kids[0].attrs.title, "Its chats and threads are listed in this computer's left bar beside its own.");

  mac.attrs.onclick();
  await settle();
  assert.deepEqual(d.moves, [{ "m-mac": true }]);
  const moving = await barOf(p.body, "Mac mini");
  assert.deepEqual([isOn(moving), isStill(moving)], [false, true], "off at once, waiting while it moves");
  moving.attrs.onclick();
  await settle();
  assert.equal(d.moves.length, 1, "a press while it moves asks nothing");
  d.free();
  await settle();
  const off = await barOf(p.body, "Mac mini");
  assert.deepEqual([isOn(off), isStill(off)], [false, false]);
  assert.equal(sectionOf(p.body, "In this window").kids[0].attrs.title, "Its chats stay out of this computer's left bar and its search: open them by going to Mac mini in the machines menu, whose chip still counts what needs you there.");
  assert.equal(isOn(await barOf(p.body, "Build box")), true, "another machine's untouched");

  (await barOf(p.body, "Mac mini")).attrs.onclick();
  await settle();
  assert.deepEqual(d.moves.at(-1), { "m-mac": false });
  assert.equal(isOn(await barOf(p.body, "Mac mini")), true);
  assert.deepEqual(p.toasts, []);
});

test("a move refused is said, the switch as the setting stands", async () => {
  const d = deskOf({ refuse: "a view-only device's page writes no setting" });
  const p = await open([MAC], d.desk);
  (await barOf(p.body, "Mac mini")).attrs.onclick();
  await settle();
  assert.deepEqual(p.toasts, [["Not changed: a view-only device's page writes no setting", "err"]]);
  assert.equal(isOn(await barOf(p.body, "Mac mini")), true);
});

test("moved elsewhere, the switch is drawn again as it stands, with no press on the page; a page left stops hearing it", async () => {
  const d = deskOf({ hidden: ["m-box"] });
  const p = await open([MAC, BOX], d.desk);
  assert.equal(d.hears.length, 1, "heard from the start");
  assert.equal(isOn(await barOf(p.body, "Build box")), false, "as the setting stands");
  d.hidden.add("m-mac");
  d.hidden.delete("m-box");
  d.hears[0]();
  assert.equal(isOn(switchAt(p.body, "List its chats in the left bar (Build box)")), true);
  assert.equal(isOn(await barOf(p.body, "Mac mini")), false);
  /** @type {any} */ (p.body).isConnected = false;
  d.hears[0]();
  assert.equal(d.seen.unheard, 1, "the page left: no longer heard");
});
