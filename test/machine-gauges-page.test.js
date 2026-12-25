// @ts-check
// How loaded each machine is, on its card in Settings › Machines: a gauge for each figure the desktop app read, moved in
// place while the page shows; none for a machine that does not answer, none at all where no app is there to read them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { h } from "../src/ui/lib/dom.js";
import { LOOK_MS, moveGauges } from "../src/ui/harness/settings/machine-gauges.js";
import { machinePanel } from "../src/ui/harness/settings/machine-map.js";
import { renderRemote } from "../src/ui/harness/settings/remote.js";

const cpu = (/** @type {number} */ used, short = false) => ({ id: "cpu", name: "CPU", value: `${used}%`, used, short, title: `12 CPUs, ${used}% busy` });
const disk = { id: "disk", name: "Disk", value: "191 GB free", used: 79, short: false, title: "Disk 191 GB free of 926 GB" };
const view = (/** @type {any[] | null} */ gauges, words = "") => ({ system: "macOS", gauges, words });

/** The panel over three machines: one that answers, one that does not, one that only connects in. @param {any} loads */
const panel = (loads) =>
  machinePanel(h, {
    here: "Workstation", selected: "", list: false, busy: false, loads,
    cards: /** @type {any} */ ([{ key: "m-mac", name: "Studio", row: { id: "m-mac", ready: true }, app: null, agents: null }, { key: "m-off", name: "Old", row: { id: "m-off" }, app: null, agents: null }, { key: "p1", name: "Phone", row: null, app: {}, agents: null }]),
    snapshot: { at: 1, here: { system: "win32" }, nodes: [{ id: "m-mac", name: "Studio", outgoing: { state: "online", access: "full" } }, { id: "m-off", name: "Old", outgoing: { state: "offline" } }] },
    layout() {}, select() {}, refresh() {}, incoming: () => null,
  });

test("the machines that answer have their gauges, this one too, moved in place as they are read again; one with nothing new to say has none", () => {
  const dom = stubDocument();
  try {
    const el = /** @type {any} */ (panel({ local: view([cpu(97, true), disk]), "m-mac": view(null, "Update Filament there to see its load") }));
    const places = () => /** @type {any[]} */ ([...el.querySelectorAll("[data-load]")]);
    assert.deepEqual(places().map((p) => [p.getAttribute("data-load"), p.textContent]), [["local", "CPU97%Disk191 GB free"], ["m-mac", "Update Filament there to see its load"]]);
    const first = places()[0].children[0];
    assert.deepEqual([first.classList.contains("is-short"), first.getAttribute("title"), first.getAttribute("role")], [true, "12 CPUs, 97% busy", "meter"]);
    moveGauges(el, { local: view([cpu(12), disk]), "m-mac": view([cpu(3), disk]) });
    assert.equal(places()[0].children[0], first, "the same bar, moved");
    assert.deepEqual([first.textContent, first.classList.contains("is-short"), first.children[2].children[0].style.width, first.getAttribute("aria-valuenow")], ["CPU12%", false, "12%", "12"]);
    assert.equal(places()[1].textContent, "CPU3%Disk191 GB free");
    moveGauges(el, { local: view([cpu(12)]), "m-mac": view(null) });
    assert.deepEqual(places().map((p) => p.textContent), ["CPU12%", ""]);
    assert.equal(/** @type {any} */ (panel(null)).querySelectorAll("[data-load]").length, 0, "no app reads them here");
  } finally {
    dom.restore();
  }
});

test("the page asks the app at once and every few seconds while it stands, one ask at a time, and no more once it is left; another machine's page never asks", async () => {
  const dom = stubDocument();
  const settle = async () => {
    for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
  };
  try {
    /** @param {any} state */
    const open = async (state) => {
      const body = /** @type {any} */ (globalThis.document.createElement("div"));
      globalThis.document.body.append(body);
      /** @type {{ fn: () => void, ms: number, over: boolean }[]} */
      const timers = [];
      let asked = 0;
      /** @type {((x: any) => void) | null} */
      let answer = null;
      renderRemote(body, {}, {
        bus: () => () => {},
        machines: true, now: () => 1, go() {}, copy: async () => {}, confirm: async () => false,
        every: (fn, ms) => {
          const t = { fn, ms, over: false };
          timers.push(t);
          return () => void (t.over = true);
        },
        api: async (/** @type {string} */ path) => (path === "/state" ? { config: {}, configVersion: 1, ...state } : { devices: [{ id: "d1", name: "Studio", machine: "m-mac", kind: "browser", scope: "full", lastSeenAt: 1 }] }),
        app: { machineMap: async () => ({ at: 1, here: { system: "win32" }, nodes: [] }), machineLoads: () => (asked++, new Promise((r) => (answer = r))) },
        desk: { hidden: () => new Set(), move: async () => ({ ok: true }) },
      });
      await settle();
      return { body, looks: () => timers.filter((t) => t.ms === LOOK_MS && !t.over), asked: () => asked, answer: (/** @type {any} */ x) => answer?.(x) };
    };
    const p = await open({ machine: { id: "m-here", name: "Workstation" } });
    assert.deepEqual([p.asked(), p.looks().length], [1, 1]);
    p.looks()[0].fn();
    assert.equal(p.asked(), 1, "the ask on its way is waited for");
    p.answer({ local: view([cpu(40)]) });
    await settle();
    p.looks()[0].fn();
    assert.equal(p.asked(), 2);
    p.answer({ local: view([cpu(41)]) });
    await settle();
    // (fails before: yes — the list, which has no gauge, had every machine asked every three seconds)
    const places = /** @type {any[]} */ ([...p.body.querySelectorAll("[data-load]")]);
    assert.ok(places.length > 0);
    for (const place of places) place.getClientRects = () => [];
    p.looks()[0].fn();
    assert.equal(p.asked(), 2, "no gauge in sight: nothing is asked");
    for (const place of places) place.getClientRects = () => [{}];
    p.looks()[0].fn();
    assert.equal(p.asked(), 3);
    p.body.remove();
    p.looks()[0].fn();
    assert.deepEqual([p.asked(), p.looks().length], [3, 0], "left: nothing more is asked");
    const away = await open({ viewer: "remote", machine: { id: "m-mac", name: "Studio" }, device: { id: "d1", scope: "full" } });
    assert.equal(away.asked(), 0);
  } finally {
    dom.restore();
  }
});
