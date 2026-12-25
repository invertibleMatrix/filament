// @ts-check
// Settings › Remote access › Machines in the desktop app (the owner's of 12-02): each other machine's card has a Left bar
// pill, "List <machine>'s chats in this computer's left bar", on by default, whether the machine answers or not. A press
// leaves its chats out of this computer's left bar, or lists them again, through state.js `setDeskHidden` (the data
// folder's `ui.desk.hidden`, by the machine's id in lower case); the pill waits while it moves, and a move refused is
// said. Moved elsewhere (the left bar's Machines, the machines menu, another window, `filament desk`), the pill is drawn
// again as it stands, and a page left stops hearing it.
// (fails before: yes — the card had no such switch)
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeH, textOf } from "./helpers/fake-dom.js";
import { renderRemote } from "../src/ui/harness/settings/remote.js";

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
/** Every node under `el` a test picks. @param {any} el @param {(n: any) => boolean} pick @returns {any[]} */
const every = (el, pick) => {
  /** @type {any[]} */
  const out = [];
  /** @param {any} n */
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (pick(n)) out.push(n);
    for (const k of n.kids || []) walk(k);
  };
  walk(el);
  return out;
};
/** @param {any} n @param {string} cls */
const hasClass = (n, cls) => String(n.attrs?.class || "").split(/\s+/).includes(cls);
/** A machine's Left bar pill, none where it has none. @param {any} el @param {string} name */
const barOf = (el, name) => every(el, (n) => hasClass(n, "rset-pill") && n.attrs["aria-label"] === `List ${name}'s chats in this computer's left bar`)[0] ?? null;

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
  /** @type {[string, string | undefined][]} */
  const toasts = [];
  const api = async (/** @type {string} */ path) => {
    if (path === "/schema") return { config: {} };
    if (path === "/state") return { version: "9.9.9", machine: { id: "m-1", name: "Laptop" }, viewer: "local", device: null, config: {} };
    if (path === "/remote/devices") return { devices: [], pending: [] };
    if (path === "/upstreams") return { upstreams: [] };
    throw Object.assign(new Error(`no route ${path}`), { status: 404, body: { error: `no route ${path}` } });
  };
  const body = /** @type {any} */ (fakeH("div", {}));
  renderRemote(body, { onToast: (/** @type {string} */ msg, /** @type {string | undefined} */ kind) => void toasts.push([msg, kind]) }, {
    bus: () => () => {},
    h: fakeH,
    api,
    copy: async () => {},
    confirm: async () => true,
    now: () => 0,
    every: () => () => {},
    go: () => {},
    app: { addMachine: () => {}, agentMachines: async () => ({ machines: structuredClone(rows) }), agentsOn: async () => null },
    desk,
  });
  await settle();
  return { body, toasts };
}

const MAC = { id: "M-Mac", name: "Mac mini", on: false, kept: false, ready: true, words: null };
const BOX = { id: "m-box", name: "Build box", on: false, kept: false, ready: false, away: "quiet", words: "Build box does not answer." };

test("each other machine's Left bar pill, on by default whether it answers or not; a press leaves its chats out by its id in lower case, the pill waiting meanwhile, and lists them again", async () => {
  const d = deskOf({ hold: true });
  const p = await open([MAC, BOX], d.desk);
  for (const name of ["Mac mini", "Build box"]) {
    const pill = barOf(p.body, name);
    assert.ok(pill, `${name}'s pill`);
    assert.deepEqual([textOf(pill), pill.attrs["aria-pressed"], pill.attrs.disabled ?? null], ["Left bar", "true", null]);
  }
  assert.equal(barOf(p.body, "Mac mini").attrs["data-desk"], "m-mac");
  assert.match(barOf(p.body, "Mac mini").attrs.title, /^Mac mini's chats and threads are listed in this computer's left bar beside its own\. Press to leave them out\.$/);
  // Its own group, never among what this Filament may do there.
  const groups = every(p.body, (n) => hasClass(n, "rset-pills") && n.attrs["aria-label"] === "How this computer's left bar shows Mac mini");
  assert.equal(groups.length, 1);
  assert.equal(every(groups[0], (n) => hasClass(n, "rset-pill")).length, 1);

  barOf(p.body, "Mac mini").attrs.onclick();
  await settle();
  assert.deepEqual(d.moves, [{ "m-mac": true }]);
  assert.deepEqual([barOf(p.body, "Mac mini").attrs["aria-pressed"], barOf(p.body, "Mac mini").attrs.disabled], ["false", ""], "off at once, waiting while it moves");
  barOf(p.body, "Mac mini").attrs.onclick();
  await settle();
  assert.equal(d.moves.length, 1, "a press while it moves asks nothing");
  d.free();
  await settle();
  const off = barOf(p.body, "Mac mini");
  assert.deepEqual([off.attrs["aria-pressed"], off.attrs.disabled ?? null], ["false", null]);
  assert.match(off.attrs.title, /^Mac mini's chats stay out of this computer's left bar and its search: open them by going to Mac mini in the machines menu, whose chip still counts what needs you there\. Press to list them again\.$/);
  assert.equal(barOf(p.body, "Build box").attrs["aria-pressed"], "true", "another machine's untouched");

  off.attrs.onclick();
  await settle();
  assert.deepEqual(d.moves.at(-1), { "m-mac": false });
  assert.equal(barOf(p.body, "Mac mini").attrs["aria-pressed"], "true");
  assert.deepEqual(p.toasts, []);
});

test("a move refused is said, the pill as the setting stands", async () => {
  const d = deskOf({ refuse: "a view-only device's page writes no setting" });
  const p = await open([MAC], d.desk);
  barOf(p.body, "Mac mini").attrs.onclick();
  await settle();
  assert.deepEqual(p.toasts, [["Not changed: a view-only device's page writes no setting", "err"]]);
  assert.equal(barOf(p.body, "Mac mini").attrs["aria-pressed"], "true");
});

// (fails before: yes — the pill stayed as the card last drew it while the left bar, the machines menu or another window
// moved the setting)
test("moved elsewhere, the pill is drawn again as it stands; a page left stops hearing it", async () => {
  const d = deskOf({ hidden: ["m-box"] });
  const p = await open([MAC, BOX], d.desk);
  assert.equal(d.hears.length, 1, "heard from the start");
  assert.equal(barOf(p.body, "Build box").attrs["aria-pressed"], "false", "as the setting stands");
  d.hidden.add("m-mac");
  d.hidden.delete("m-box");
  d.hears[0]();
  await settle();
  assert.deepEqual([barOf(p.body, "Mac mini").attrs["aria-pressed"], barOf(p.body, "Build box").attrs["aria-pressed"]], ["false", "true"]);
  /** @type {any} */ (p.body).isConnected = false;
  d.hears[0]();
  assert.equal(d.seen.unheard, 1, "the page left: no longer heard");
});
