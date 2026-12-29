// @ts-check
// The person's look, sizes and keys on every machine's page the desktop app shows (the owner's of 12-29: a machine
// reached from another "can feel like it is native on that machine"): set on one, so on all; and what a machine's page
// keeps by itself — its panes, its folds — with it where the machine is reached another way, at another address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { createPageKeep } from "../desktop/lib/page-keep.js";
import { FOLLOWED, PREF_DEFAULTS, prefs } from "../src/ui/harness/prefs.js";
import { followPrefs } from "../src/ui/harness/lib/prefs-follow.js";
import { scratchDir } from "./helpers/scratch.js";

/** A browser's storage. @param {Record<string, string>} [had] */
const storage = (had = {}) => {
  const all = new Map(Object.entries(had));
  return Object.defineProperties(/** @type {any} */ ({}), {
    getItem: { value: (/** @type {string} */ k) => all.get(k) ?? null },
    setItem: { value: (/** @type {string} */ k, /** @type {string} */ v) => void (all.set(k, v)) },
    removeItem: { value: (/** @type {string} */ k) => void all.delete(k) },
    clear: { value: () => all.clear() },
    all: { get: () => Object.fromEntries(all) },
  });
};

test("what follows the person is a preference of the page's own; what a machine does by one stays its own", () => {
  assert.ok(FOLLOWED.every((k) => k in PREF_DEFAULTS || k === "motion"));
  for (const k of ["autoArchive", "notifyDone", "notifyFailed", "notifyAsks", "welcomeStep", "foldedMarks"]) assert.ok(!FOLLOWED.includes(k), k);
});

test("a page tells the app what it has as it starts and each change of its own, and wears what is changed on another without telling it back", () => {
  const g = /** @type {any} */ (globalThis);
  const was = g.localStorage;
  g.localStorage = storage({ "filament.harness.uiFontSize": "16" });
  try {
    /** @type {any[]} */
    const told = [];
    /** @type {any} */
    let hear = null;
    followPrefs(undefined);
    followPrefs({ prefs: (/** @type {any[]} */ ...a) => void told.push(a), onPrefs: (/** @type {any} */ fn) => (hear = fn) });
    assert.deepEqual([told[0][0].uiFontSize, told[0][0].theme, told[0][1], Object.keys(told[0][0]).length], ["16", null, true, FOLLOWED.length]);
    prefs.set("sendKey", "ctrl-enter");
    prefs.set("autoArchive", "7d");
    assert.deepEqual(told.slice(1), [[{ sendKey: "ctrl-enter" }, false]]);
    /** @type {any[]} */
    const heard = [];
    const off = prefs.onChange((k, v, h) => void heard.push([k, v, h]));
    hear({ uiFontSize: "18", sendKey: null, autoArchive: "1d", theme: 5 });
    assert.deepEqual(heard.splice(0), [["uiFontSize", 18, true], ["sendKey", "enter", true]]);
    // Another machine's page has it in its storage before it hears of it (machine-preload.cjs `wear`).
    g.localStorage.setItem("filament.harness.uiFontSize", "20");
    hear({ uiFontSize: "20" });
    off();
    assert.deepEqual(heard, [["uiFontSize", 20, true]], "worn at once, not from its next load");
    hear({ uiFontSize: "18" });
    assert.deepEqual([prefs.get("uiFontSize"), prefs.get("autoArchive"), told.length], [18, "7d", 2]);
  } finally {
    g.localStorage = was;
  }
});

test("the app holds them over a restart: This computer's page is their home, a change elsewhere reaches it even where it was gone", () => {
  const file = join(scratchDir("page-keep"), "desktop", "pages.json");
  const all = (/** @type {Record<string, string>} */ o) => ({ ...Object.fromEntries(FOLLOWED.map((k) => [k, null])), ...o });
  let keep = createPageKeep({ file });
  assert.deepEqual(keep.opened("m-pc", "https://10.0.0.2:3456"), { pairs: null, prefs: {} }, "none said yet");
  assert.deepEqual(keep.started(all({ theme: "dark", uiFontSize: "16" })), {});
  assert.deepEqual(keep.opened("m-pc", "https://10.0.0.2:3456").prefs, all({ theme: "dark", uiFontSize: "16" }));
  assert.deepEqual(keep.changed({ uiFontSize: "18", autoArchive: "1d", sendKey: 4, theme: "dark" }, true), { uiFontSize: "18" }, "what moved, and of what follows alone");
  assert.deepEqual(keep.changed({ uiFontSize: "18" }, true), {}, "once");
  assert.deepEqual(keep.changed({ sendKey: "ctrl-enter" }, false), { sendKey: "ctrl-enter" });
  assert.deepEqual(keep.started(all({ theme: "light", uiFontSize: "18" })), { sendKey: "ctrl-enter" }, "it was gone as that changed");
  assert.equal(existsSync(file), false, "a move of a page's is not a write each");
  keep.flush();
  keep = createPageKeep({ file });
  assert.deepEqual([keep.opened("m-pc", "x").prefs.theme, keep.opened("m-pc", "x").prefs.sendKey], ["light", "ctrl-enter"]);
  assert.deepEqual(keep.started(all({})), { theme: "light", uiFontSize: "18", sendKey: "ctrl-enter" }, "its own address a new one: it has them again");
  writeFileSync(file, "{ broken");
  assert.deepEqual(createPageKeep({ file }).opened("m-pc", "x"), { pairs: null, prefs: {} });
});

test("a machine's page opened at another of its addresses starts with what it held at the last, once a machine is kept no more nothing is", () => {
  const file = join(scratchDir("page-keep"), "pages.json");
  let keep = createPageKeep({ file });
  const [home, away] = ["https://10.0.0.2:3456", "https://100.64.0.2:3456"];
  keep.holds("m-pc", home, [["filament.harness.panes", "a"], ["filament.folds", "[]"]]);
  assert.equal(keep.opened("m-pc", home).pairs, null, "at the same address its own stands");
  keep.flush();
  keep = createPageKeep({ file });
  assert.deepEqual(keep.opened("m-pc", away).pairs, [["filament.harness.panes", "a"], ["filament.folds", "[]"]]);
  assert.equal(keep.opened("m-lab", away).pairs, null, "another machine's are its own");
  for (const no of [null, "x", [["a"]], [["a", 1]], [["a", "b".repeat(3_000_000)]]]) keep.holds("m-pc", away, no);
  keep.flush();
  assert.equal(JSON.parse(readFileSync(file, "utf8")).machines["m-pc"].at, home, "nothing else is kept");
  keep.only(["m-lab"]);
  assert.equal(keep.opened("m-pc", away).pairs, null);
});

test("a machine's page has them before its own scripts run, an older Filament's too; what it holds goes to the app as it moves", () => {
  const src = readFileSync(new URL("../desktop/machine-preload.cjs", import.meta.url), "utf8");
  const run = (/** @type {any} */ start, /** @type {Record<string, string>} */ had) => {
    /** @type {any[]} */
    const sent = [];
    /** @type {Map<string, Function>} */
    const on = new Map();
    /** @type {any} */
    const bridges = {};
    /** @type {Function[]} */
    const ticks = [];
    const kept = new Map(Object.entries(had));
    // Its keys are its own properties, as a browser's storage has them.
    const localStorage = new Proxy(/** @type {any} */ ({}), {
      get: (_t, k) => ({ getItem: (/** @type {string} */ n) => kept.get(n) ?? null, setItem: (/** @type {string} */ n, /** @type {string} */ v) => void kept.set(n, v), removeItem: (/** @type {string} */ n) => void kept.delete(n), clear: () => kept.clear() })[String(k)] ?? kept.get(String(k)),
      ownKeys: () => [...kept.keys()],
      getOwnPropertyDescriptor: (_t, k) => ({ value: kept.get(String(k)), enumerable: true, configurable: true }),
    });
    vm.runInNewContext(src, {
      require: () => ({
        contextBridge: { exposeInMainWorld: (/** @type {string} */ k, /** @type {any} */ v) => void (bridges[k] = v) },
        ipcRenderer: { sendSync: (/** @type {string} */ c) => (c === "filament:page-opened" ? start : null), send: (/** @type {any[]} */ ...a) => void sent.push(JSON.parse(JSON.stringify(a))), on: (/** @type {string} */ c, /** @type {Function} */ fn) => void on.set(c, fn), invoke: async () => null },
      }),
      sessionStorage: storage(), localStorage, document: { visibilityState: "visible" },
      setInterval: (/** @type {Function} */ fn) => void ticks.push(fn), addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => void ticks.push(fn),
    });
    return { kept, sent, on, page: bridges.filamentMachines, ticks };
  };
  const at = run({ pairs: null, prefs: { uiFontSize: "18", theme: null } }, { "filament.harness.theme": "light", "filament.folds": "[1]" });
  assert.deepEqual(Object.fromEntries(at.kept), { "filament.folds": "[1]", "filament.harness.uiFontSize": "18" }, "its own stay at its address, the person's worn");
  at.ticks[0]();
  at.ticks[0]();
  assert.deepEqual(at.sent, [["filament:page-holds", [["filament.folds", "[1]"], ["filament.harness.uiFontSize", "18"]]]], "once, till it moves");
  /** @type {any[]} */
  const worn = [];
  at.page.onPrefs((/** @type {any} */ v) => void worn.push(v));
  at.on.get("filament:page-prefs")?.({}, { theme: "dark" });
  assert.deepEqual([at.kept.get("filament.harness.theme"), worn], ["dark", [{ theme: "dark" }]]);
  at.page.prefs({ theme: null }, true);
  at.page.prefs({ sendKey: "enter" }, false);
  assert.deepEqual(at.sent.slice(1), [["filament:page-prefs", { sendKey: "enter" }, false]], "what it starts with it was given; a change of its own is told");
  const moved = run({ pairs: [["filament.folds", "[2]"]], prefs: {} }, { "filament.folds": "[0]", "filament.old": "x" });
  assert.deepEqual(Object.fromEntries(moved.kept), { "filament.folds": "[2]" }, "at another address, what the last one held");
  const none = run(null, { "filament.folds": "[1]" });
  assert.deepEqual([Object.fromEntries(none.kept), none.ticks.length], [{ "filament.folds": "[1]" }, 0], "no page of a machine's Filament: untouched");
});
