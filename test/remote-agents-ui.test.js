// @ts-check
// Settings › Machines: what agents may do on both machines (the remote-agents plan's f-ui), in one machine's details. On
// the machine worked on, another machine's agents' device is in that machine's details, as what it may do here, and never
// listed as full: a switch for each thing they may do here, each PATCHing its grant, its whole meaning in its title. A
// browser or a command line is listed apart, with none. In the desktop app, the details have a line for what this
// machine may do there, which opens to its switches, Run my chats there first: Electron main mints the agents' device
// there with the window's sign-in, keeps its token in this Filament's machine store (services/machines `keep`), switches
// its grant there, and the page hears the outcome alone. A browser shows nothing new.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textOf, buttonsOf } from "./helpers/fake-dom.js";
import { banners, byClass, every, flip, groupsIn, hasClass, isOn, isStill, listed, openMachines, pick, pickKey, press, pressAt, rowAround, rowAt, sectionOf, settle, stateIn, subOf, switchesIn, switchOf, unfoldThere } from "./helpers/machines-page.js";
import { startTwoMachines } from "./helpers/two-machines.js";
import { FILTER_FROM } from "../src/ui/harness/settings/machines.js";
import { deviceKey, machinesOf } from "../src/ui/harness/settings/machine-cards.js";
import { BROWSER_LABEL, GRANT_ROWS, THERE_LABEL, deviceWords, mayWords, thereWords } from "../src/ui/harness/settings/machine-words.js";
import { createMachines } from "../src/services/machines/index.js";
import { REMOTES_FILE, readRemotes } from "../src/services/machines/remotes.js";
import { isSealed } from "../src/services/config/secrets.js";
import { createMachineAgents } from "../desktop/lib/machine-agents.js";
import { removeTreeSync } from "../src/files/remove-tree.js";

const T0 = Date.parse("2026-11-08T12:00:00Z");
const PRINT = `${"AB:".repeat(31)}CD`;
/** A data folder of its own, removed after. @param {import("node:test").TestContext} t */
const folder = (t) => {
  const d = mkdtempSync(join(tmpdir(), "filament-agents-ui-"));
  t.after(() => removeTreeSync(d));
  return d;
};

/** What a machine may do on this one: its card in the details. @param {any} body @param {string} name */
const letsOf = (body, name) => sectionOf(body, `On Workstation, ${name} may`);
/** The grants that have a switch under `el`, in order. @param {any} el @returns {string[]} */
const grantsIn = (el) => every(el, (n) => n.attrs?.["data-grant"]).map((n) => n.attrs["data-grant"]);
/** What this machine may do on the one picked, opened. @param {any} body @param {string} name */
const mayThere = (body, name) => unfoldThere(body, name, "Workstation");
/** The quiet line under a switch's words. @param {any} el @param {string} name */
const underOf = (el, name) => subOf(rowAround(el, switchOf(el, name)));
/** What a switch says it does, whole. @param {any} el @param {string} name */
const titleOf = (el, name) => rowAround(el, switchOf(el, name)).attrs.title;
/** The filter over the list, none where it has none. @param {any} el */
const filterOf = (el) => every(el, (n) => n.attrs?.["aria-label"] === "Filter the machines and devices")[0] ?? null;
/** The list's names after this computer's own. @param {any} body */
const others = (body) => listed(body).slice(1);

/**
 * The page over scripted routes: the devices as the server lists them, a grant PATCHed as it keeps it, a device revoked.
 * `held.on`: each read of the list is the list as it is when asked, its answer held until the test lets it go;
 * `patchHeld.on` holds a grant's answer so, the grant kept at once; `readFails.on` fails each read of the list.
 * `upstreams`: this computer's providers, as GET /upstreams lists them (none answered where not given); `pickKeys`: Copy keys' sheet.
 * @param {{ devices?: any[], state?: Record<string, any>, app?: any, confirm?: boolean, patchFails?: boolean, held?: { on: boolean, out: (() => void)[] }, patchHeld?: { on: boolean, out: (() => void)[] }, readFails?: { on: boolean }, upstreams?: any[], pickKeys?: (o: any) => Promise<string[] | null> }} [o]
 */
async function open(o = {}) {
  /** @type {any[]} */
  let devices = structuredClone(o.devices || []);
  /** @type {[string, string, any][]} */
  const calls = [];
  /** @type {any[]} */
  const asked = [];
  const api = async (/** @type {string} */ path, /** @type {any} */ init = {}) => {
    const method = init.method || "GET";
    calls.push([method, path, init.body]);
    if (path === "/schema") return { config: {} };
    if (path === "/upstreams" && method === "GET" && o.upstreams) return { upstreams: structuredClone(o.upstreams) };
    if (path === "/state") return { version: "9.9.9", machine: { id: "m-1", name: "Workstation" }, viewer: "local", device: null, config: {}, ...(o.state || {}) };
    if (path === "/remote/devices") {
      if (o.readFails?.on) throw Object.assign(new Error("refused"), { status: 502, body: { error: "the network went away" } });
      const now = structuredClone({ devices, pending: [] });
      const held = o.held;
      return held?.on ? new Promise((resolve) => held.out.push(() => resolve(now))) : now;
    }
    const clear = /^\/remote\/devices\/([^/?]+)\/copies\/clear$/.exec(path);
    if (clear && method === "POST") {
      const d = devices.find((x) => x.id === decodeURIComponent(clear[1]));
      const out = { cleared: d?.copies?.count ?? 0, bytes: d?.copies?.bytes ?? 0 };
      devices = devices.map((x) => (x === d ? (({ copies: _c, ...rest }) => rest)(x) : x));
      return out;
    }
    const one = /^\/remote\/devices\/([^?]+)$/.exec(path);
    if (one && method === "PATCH") {
      if (o.patchFails) throw Object.assign(new Error("refused"), { status: 500, body: { error: "the device list could not be saved" } });
      const id = decodeURIComponent(one[1]);
      devices = devices.map((d) => (d.id === id ? { ...d, grants: { ...d.grants, ...init.body.grants } } : d));
      const answer = { device: structuredClone(devices.find((d) => d.id === id)) };
      // Kept on the server at once, its answer held for the test to let go (`patchHeld`).
      const held = o.patchHeld;
      return held?.on ? new Promise((resolve) => held.out.push(() => resolve(answer))) : answer;
    }
    if (one && method === "DELETE") {
      const id = decodeURIComponent(one[1]);
      devices = devices.map((d) => (d.id === id || d.of === id ? { ...d, revokedAt: T0 } : d));
      return { ok: true };
    }
    const gone = /^\/remote\/devices\/([^?]+)\?forget=1$/.exec(path);
    if (gone && method === "DELETE") {
      const id = decodeURIComponent(gone[1]);
      devices = devices.filter((d) => d.id !== id && !(d.of === id && d.revokedAt));
      return { ok: true };
    }
    throw Object.assign(new Error(`no route ${method} ${path}`), { status: 404, body: { error: `no route ${path}` } });
  };
  const { body, toasts } = await openMachines({
    api,
    confirm: async (/** @type {any} */ q) => (asked.push(q), o.confirm ?? true),
    now: () => T0 + 120_000,
    app: o.app ?? null,
    ...(o.pickKeys ? { pickKeys: o.pickKeys } : {}),
  });
  return { body, calls, toasts, asked, devices: () => devices };
}

const FULL = { id: "d-laptop", name: "Laptop", scope: "full", kind: "browser", grants: { agents: false, models: false, browser: false }, createdAt: T0 - 9, lastSeenAt: T0, lastSeenFrom: "192.168.1.9", revokedAt: null };
const VIEW = { id: "d-phone", name: "Phone", scope: "view", kind: "browser", grants: { agents: false, models: false, browser: false }, createdAt: T0 - 8, lastSeenAt: null, lastSeenFrom: null, revokedAt: null };
const AGENTS = { id: "d-agents", name: "Filament agents on Laptop", scope: "agent", kind: "agents", of: "d-laptop", grants: { agents: true, models: false, browser: false }, createdAt: T0, lastSeenAt: null, lastSeenFrom: null, revokedAt: null };

test("on the machine worked on: another machine's agents' device is in its machine's details, as what it may do here, a switch for each grant that PATCHes it, its whole meaning in its title; a view-only browser is listed apart, with none", async () => {
  // Listed newest first, as the server lists them: the agents' device still goes with its full device.
  const p = await open({ devices: [AGENTS, VIEW, FULL] });
  assert.deepEqual(groupsIn(p.body), [["This computer", ["Workstation"]], ["They open this one", ["Laptop"]], ["Browsers and command lines", ["Phone"]]], "no entry of its own for an agents' device");
  assert.deepEqual(GRANT_ROWS.map((g) => [g.grant, g.label]), [["agents", "Run its chats here"], ["copies", "Run chats I send from it"], ["codingAgents", "Use my coding agents"], ["models", "Use my models and keys"], ["unasked", "Act without asking"], ["full", "Full control"]], "browser gets its switch once something reads it");
  assert.deepEqual([mayWords(AGENTS), deviceWords(AGENTS, T0)], ["Its agents' own sign-in", "Not used yet"], "never said full");
  const laptop = await pick(p.body, "Laptop");
  assert.deepEqual(stateIn(p.body, "Laptop"), ["Seen 2 min ago", "off"]);
  assert.equal(textOf(rowAt(laptop, "Last here")), "Last here|2 min ago");
  // A switch each, for the agents' device alone, named for its machine; its whole meaning in its title.
  assert.deepEqual(switchesIn(laptop).map((s) => [s, isOn(switchOf(laptop, s))]), [
    ["Run its chats here (Laptop)", true],
    ["Use my coding agents (Laptop)", false],
    ["Use my models and keys (Laptop)", false],
    ["Act without asking (Laptop)", false],
    ["Full control (Laptop)", false],
  ]);
  assert.deepEqual(grantsIn(letsOf(p.body, "Laptop")), ["agents", "codingAgents", "models", "unasked", "full"], "all of them under what it may do here");
  assert.equal(titleOf(laptop, "Use my models and keys (Laptop)"), "Laptop's chats may use the models set up here, on this machine's keys, sign-ins or its own GPU; never its coding agents. Usage counts what they spend.");
  assert.equal(titleOf(laptop, "Run its chats here (Laptop)"), "Laptop's agents may start chats here and run commands as you, in your project folders. What they ask comes to you on Laptop.");
  assert.deepEqual(switchesIn(await pick(p.body, "Phone")), [], "none for the view-only one");

  // A switch pressed: its grant PATCHed alone, and the switch says what the server kept.
  const agents = "Run its chats here (Laptop)";
  await flip(await pick(p.body, "Laptop"), agents);
  assert.deepEqual(p.calls.filter(([m]) => m === "PATCH"), [["PATCH", "/remote/devices/d-agents", { grants: { agents: false } }]]);
  assert.equal(isOn(switchOf(p.body, agents)), false);
  // Run its chats here holds the chats sent from it: their own switch stands while it is off alone.
  assert.equal(isOn(switchOf(p.body, "Run chats I send from it (Laptop)")), false);
  await flip(p.body, agents);
  assert.deepEqual(p.calls.filter(([m]) => m === "PATCH").at(-1), ["PATCH", "/remote/devices/d-agents", { grants: { agents: true } }]);
  assert.equal(isOn(switchOf(p.body, agents)), true);
  assert.ok(!grantsIn(p.body).includes("copies"), "held again");
  // Its models: a switch of their own, PATCHed alone (the remote-agents plan's m-door).
  await flip(p.body, "Use my models and keys (Laptop)");
  assert.deepEqual(p.calls.filter(([m]) => m === "PATCH").at(-1), ["PATCH", "/remote/devices/d-agents", { grants: { models: true } }]);
  assert.equal(isOn(switchOf(p.body, "Use my models and keys (Laptop)")), true);

  // Unlinked, the machine's one end: its window and its agents both, said so; then its switches go, and Forget stands.
  await press(await pick(p.body, "Laptop"), "Unlink…");
  assert.equal(p.asked[0].title, "Unlink Laptop?");
  assert.equal(p.asked[0].description, "Its app and its agents are signed out of this computer at once. To undo, pair it again with a code.");
  assert.deepEqual(p.calls.filter(([m]) => m === "DELETE"), [["DELETE", "/remote/devices/d-laptop", undefined]]);
  assert.deepEqual(p.toasts.at(-1), ["Laptop is unlinked", undefined]);
  assert.deepEqual(switchesIn(p.body), []);
  assert.deepEqual(stateIn(p.body, "Laptop"), ["Unlinked 2 min ago", "off"]);
  assert.equal(textOf(letsOf(p.body, "Laptop")), "Nothing: unlinked 2 min ago. Add it again with a code to undo.");
  // Forgotten: its agents' device, revoked with it, goes from the list with it.
  await press(await pick(p.body, "Laptop"), "Forget");
  assert.deepEqual(groupsIn(p.body), [["This computer", ["Workstation"]], ["Browsers and command lines", ["Phone"]]]);

  // Its agents here at another time than its app: said beside it.
  const worked = await open({ devices: [{ ...AGENTS, lastSeenAt: T0 - 60 * 60_000 }, FULL] });
  assert.equal(textOf(rowAt(await pick(worked.body, "Laptop"), "Last here")), "Last here|its agents 1 h ago|2 min ago");
});

test("on the machine worked on: the copies its agents work in here are in its details, how many, their size and their folder; Clear asks, clears, and the line goes", async () => {
  const folder = "/Users/kai/Filament copies/From Laptop";
  const copiesOf = (/** @type {any} */ el) => subOf(rowAt(el, "Copies from Laptop") ?? { kids: [] });
  const p = await open({ devices: [{ ...AGENTS, copies: { count: 3, bytes: 1.25 * 1024 ** 3, folder } }, FULL] });
  const laptop = await pick(p.body, "Laptop");
  assert.equal(copiesOf(laptop), `3 copies, 1.3 GB, in ${folder}`);
  await press(laptop, "Clear Laptop's copies");
  assert.deepEqual([p.asked[0].title, p.asked[0].description, p.asked[0].confirmLabel], ["Clear Laptop's copies?", "Its 3 copies on this computer are deleted, with the chats its agents worked in there: one at work there stops. The next time they work here, Laptop sends a new copy.", "Clear copies"]);
  assert.deepEqual(p.calls.filter(([m]) => m === "POST"), [["POST", "/remote/devices/d-agents/copies/clear", undefined]]);
  assert.deepEqual(p.toasts.at(-1), ["Laptop's copies are cleared: 1.3 GB freed", undefined]);
  assert.equal(rowAt(await pick(p.body, "Laptop"), "Copies from Laptop"), null);
  assert.equal(pressAt(p.body, "Clear Laptop's copies"), null);
  // Asked and not confirmed: nothing cleared. None kept: no line, no press.
  const kept = await open({ confirm: false, devices: [{ ...AGENTS, copies: { count: 1, bytes: 5 * 1024 ** 2, folder } }, FULL] });
  assert.equal(copiesOf(await pick(kept.body, "Laptop")), `1 copy, 5 MB, in ${folder}`);
  await press(kept.body, "Clear Laptop's copies");
  assert.equal(kept.asked[0].description, "Its copy on this computer is deleted, with the chats its agents worked in there: one at work there stops. The next time they work here, Laptop sends a new copy.");
  assert.deepEqual(kept.calls.filter(([m]) => m === "POST"), []);
  // The person's chats in copies placed for them go too: named first (s2a).
  const yours = await open({ confirm: false, devices: [{ ...AGENTS, copies: { count: 2, bytes: 0, folder, chats: [{ id: "c1", title: "Fix the widgets" }, { id: "c2", title: "" }] } }, FULL] });
  await press(await pick(yours.body, "Laptop"), "Clear Laptop's copies");
  assert.equal(yours.asked[0].description, "Its 2 copies on this computer are deleted, with the chats its agents worked in there: one at work there stops. Your 2 chats running there from Laptop are deleted too: “Fix the widgets”, “Untitled chat”. The next time they work here, Laptop sends a new copy.");
  const none = await open({ devices: [AGENTS, FULL] });
  assert.doesNotMatch(textOf(await pick(none.body, "Laptop")), /Copies from/);
  // Unlinked, its copies left are said, and Clear stands beside Forget (the review of s2a).
  const gone = await open({ confirm: false, devices: [{ ...AGENTS, revokedAt: T0, copies: { count: 2, bytes: 5 * 1024 ** 2, folder, chats: [{ id: "c1", title: "Fix the widgets" }] } }, { ...FULL, revokedAt: T0 }] });
  const unlinked = await pick(gone.body, "Laptop");
  assert.equal(copiesOf(unlinked), `2 copies, 5 MB, in ${folder}. Paired again it takes them back; else they go a week after last used`);
  assert.deepEqual(buttonsOf(unlinked).map((b) => textOf(b)), ["Clear…", "Forget"]);
  await press(unlinked, "Clear Laptop's copies");
  assert.match(gone.asked[0].description, /Your chat running there from Laptop is deleted too: “Fix the widgets”/);
  const bare = await open({ devices: [{ ...AGENTS, revokedAt: T0 }, { ...FULL, revokedAt: T0 }] });
  assert.deepEqual(buttonsOf(await pick(bare.body, "Laptop")).map((b) => textOf(b)), ["Forget"], "none kept: Forget alone");
  // Its old pairing revoked beside the app paired again, listed apart: its copies there, said, with their Clear.
  const old = { ...FULL, id: "d-laptop-old", machine: "m-laptop", createdAt: T0 - 50, revokedAt: T0 - 5 };
  const oldAgents = { ...AGENTS, id: "d-agents-old", of: "d-laptop-old", from: "Laptop", revokedAt: T0 - 5, copies: { count: 1, bytes: 0, folder } };
  const beside = await open({ devices: [{ ...AGENTS, from: "Laptop" }, { ...FULL, machine: "m-laptop" }, oldAgents, old] });
  const apart = await pickKey(beside.body, deviceKey(old));
  assert.match(copiesOf(apart), /^1 copy, /);
  assert.deepEqual(buttonsOf(apart).map((b) => textOf(b)), ["Clear…", "Forget"]);
});

test("a grant the server would not keep is said, and the list read again", async () => {
  const p = await open({ devices: [FULL, AGENTS], patchFails: true });
  const reads = p.calls.filter(([, path]) => path === "/remote/devices").length;
  await flip(await pick(p.body, "Laptop"), "Run its chats here (Laptop)");
  assert.deepEqual(p.toasts.at(-1), ["Not changed: the device list could not be saved", "err"]);
  assert.equal(p.calls.filter(([, path]) => path === "/remote/devices").length, reads + 1);
  assert.equal(isOn(switchOf(p.body, "Run its chats here (Laptop)")), true);
});

test("a grant's save outranks a read of the list begun before its answer: the switch stays as the server keeps it, and what else that read says stands", async () => {
  /** @type {{ on: boolean, out: (() => void)[] }} */
  const held = { on: false, out: [] };
  const p = await open({ devices: [FULL, VIEW, AGENTS], held });
  const agents = "Run its chats here (Laptop)";
  // Phone signed out: the list read again, its answer held; the switch pressed meanwhile.
  await pick(p.body, "Phone");
  held.on = true;
  await press(p.body, "Sign it out…");
  assert.equal(held.out.length, 1, "the read is out");
  await flip(await pick(p.body, "Laptop"), agents);
  assert.equal(isOn(switchOf(p.body, agents)), false);
  /** @type {() => void} */ (held.out.shift())();
  await settle();
  assert.equal(isOn(switchOf(p.body, agents)), false, "the read from before the save holds its grant no more");
  assert.ok(pressAt(await pick(p.body, "Phone"), "Forget"), "Phone signed out, as that read says");
  // A read begun after the save: the list as the server has it, the save's answer let go.
  held.on = false;
  p.devices().find((d) => d.id === "d-agents").grants.agents = true;
  await press(p.body, "Forget");
  await pick(p.body, "Laptop");
  assert.equal(isOn(switchOf(p.body, agents)), true, "pressed elsewhere since: the server's word");
});

test("a read of the list that fails after one that worked keeps the list as last read, and says so; the next that works says it again", async () => {
  const readFails = { on: false };
  /** What the list says could not be read, and why. @param {any} body */
  const unread = (body) => byClass(body, "mch-none").filter((n) => hasClass(n, "is-warn")).map((n) => [textOf(n), n.attrs.title]);
  const p = await open({ devices: [FULL, VIEW, AGENTS], readFails });
  assert.deepEqual(others(p.body), ["Laptop", "Phone"]);
  assert.deepEqual(unread(p.body), []);
  readFails.on = true;
  await press(await pick(p.body, "Phone"), "Sign it out…");
  assert.deepEqual(others(p.body), ["Laptop", "Phone"], "the machines stay, and the browsers");
  assert.deepEqual(unread(p.body), [["Shown as last read: it could not be read again just now", "the network went away"]]);
  readFails.on = false;
  // As last read, Phone is not signed out: pressed again, the list read anew says it is.
  await press(p.body, "Sign it out…");
  assert.deepEqual(unread(p.body), []);
  assert.ok(pressAt(p.body, "Forget"));
  // The first read failing: nothing was read, and that is said as before.
  const first = await open({ devices: [FULL, AGENTS], readFails: { on: true } });
  assert.deepEqual(others(first.body), []);
  assert.match(textOf(first.body), /Who is paired here could not be read: the network went away/);
});

test("two grants of one device pressed together are saved one after the other: each switch as the server keeps it, whatever order the answers come in", async () => {
  /** @type {{ on: boolean, out: (() => void)[] }} */
  const patchHeld = { on: true, out: [] };
  const p = await open({ devices: [FULL, AGENTS], patchHeld });
  const models = "Use my models and keys (Laptop)";
  const unasked = "Act without asking (Laptop)";
  await flip(await pick(p.body, "Laptop"), models);
  await flip(p.body, unasked);
  // The newest answer out let go first, each time.
  while (patchHeld.out.length) {
    /** @type {() => void} */ (patchHeld.out.pop())();
    await settle();
  }
  const kept = p.devices().find((d) => d.id === "d-agents").grants;
  assert.deepEqual([kept.models, kept.unasked], [true, true], "the server keeps both");
  assert.deepEqual([isOn(switchOf(p.body, models)), isOn(switchOf(p.body, unasked))], [true, true]);
  assert.equal(p.calls.filter(([m]) => m === "PATCH").length, 2);
});

test("one entry per machine: its app's device and its agents' in one, by the machine's id where its claim kept one, else by name; this window's line to it in the same one; a second app device of one machine, a browser, a command line and an agents' device revoked alone listed apart", async () => {
  const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const app = { ...FULL, id: "d-mbp", name: "Filament app on MacBook Pro", machine: ID };
  const old = { ...app, id: "d-mbp-old", createdAt: T0 - 50, revokedAt: T0 - 5 };
  const mbpAgents = { ...AGENTS, id: "d-mbp-agents", name: "Filament agents on MacBook Pro", of: "d-mbp", from: "MacBook Pro" };
  // No id from its claim (an app before rd-id): its card by its name.
  const ubuntu = { ...FULL, id: "d-ubu", name: "Filament app on Ubuntu desktop" };
  // Its full device forgotten already: a card by the name its machine gave.
  const pi = { ...AGENTS, id: "d-pi-agents", name: "Filament agents on Raspberry Pi", of: "d-gone", from: "Raspberry Pi" };
  const cli = { ...FULL, id: "d-cli", name: "Command line on build-box", kind: "cli", machine: "6b29fc40-ca47-4067-b31d-00dd010662da" };
  const alone = { ...AGENTS, id: "d-alone", name: "Filament agents on Studio", of: "d-studio-gone", from: "Studio", revokedAt: T0 - 7 };
  const rows = [
    { id: ID.toUpperCase(), name: "MBP", on: true, kept: true, ready: true, words: null },
    { id: "m-ubu", name: "ubuntu DESKTOP", on: false, kept: false, ready: true, words: null },
    { id: "m-box", name: "Build box", on: false, kept: false, ready: false, away: "quiet", words: "Build box does not answer." },
  ];
  const devices = [old, app, mbpAgents, ubuntu, pi, cli, VIEW, alone];
  const { cards: got, loose } = machinesOf(devices, rows);
  assert.deepEqual(got.map((c) => [c.key, c.name, c.app?.id ?? null, c.agents?.id ?? null, c.row?.id ?? null]), [
    [ID, "MBP", "d-mbp", "d-mbp-agents", ID.toUpperCase()],
    ["name:ubuntu desktop", "ubuntu DESKTOP", "d-ubu", null, "m-ubu"],
    ["name:raspberry pi", "Raspberry Pi", null, "d-pi-agents", null],
    ["m-box", "Build box", null, null, "m-box"],
  ]);
  assert.deepEqual(loose.map((d) => d.id), ["d-cli", "d-phone", "d-mbp-old", "d-alone"]);
  // Two rows of one name, or a card its claim named by id: no match by name.
  assert.equal(machinesOf([ubuntu], [rows[1], { ...rows[1], id: "m-ubu-2" }]).cards.filter((c) => c.app).at(0)?.row, null);
  assert.equal(machinesOf([app], [{ ...rows[0], id: "m-other", name: "MacBook Pro" }]).cards[0].row, null);

  const p = await open({ devices, app: bridge(rows).app });
  assert.deepEqual(groupsIn(p.body).slice(1), [
    ["Only in this window", ["MBP", "ubuntu DESKTOP", "Build box"]],
    ["They open this one", ["Raspberry Pi"]],
    ["Browsers and command lines", ["Command line on build-box", "Phone", "Filament app on MacBook Pro", "Filament agents on Studio"]],
  ]);
  const mbp = await pick(p.body, "MBP");
  assert.deepEqual(byClass(mbp, "mch-sec").map((n) => textOf(n)), ["On Workstation, MBP may", "On MBP, Workstation may", "In this window"], "what it may do here, what this machine may do there");
  assert.deepEqual(stateIn(p.body, "MBP"), ["Online", "up"]);
  assert.deepEqual(grantsIn(letsOf(p.body, "MBP")), GRANT_ROWS.map((g) => g.grant).filter((g) => g !== "copies"));
  assert.equal(isOn(switchOf(await mayThere(p.body, "MBP"), `${THERE_LABEL} (MBP)`)), true);
  await pick(p.body, "ubuntu DESKTOP");
  assert.match(textOf(letsOf(p.body, "ubuntu DESKTOP")), /Its chats can't run here yet: on ubuntu DESKTOP, in Settings › Machines, switch on Run my chats there for Workstation\./);
  await pick(p.body, "Build box");
  assert.deepEqual(stateIn(p.body, "Build box"), ["No answer", "warn"]);
  assert.deepEqual(banners(p.body), ["Build box does not answer. Check that it is on, with Filament open.|Try again"]);
  assert.equal(textOf(letsOf(p.body, "Build box")), "Nothing: it is not paired with this computer.", "paired here no way: said so");
  assert.ok(pressAt(await pick(p.body, "Filament agents on Studio"), "Forget"), "revoked alone: forgotten from here");

  // One of its agents alone: its end says so, and signs out its agents' device.
  const raspberry = await pick(p.body, "Raspberry Pi");
  assert.equal(textOf(rowAt(raspberry, "Last here")), "Last here|Not yet");
  await press(raspberry, "Unlink…");
  assert.equal(p.asked.at(-1).description, "Its agents are signed out of this computer at once, and what they have open here ends. They come back when it is let run its chats here again, on Raspberry Pi.");
  assert.deepEqual(p.calls.filter(([m]) => m === "DELETE").at(-1), ["DELETE", "/remote/devices/d-pi-agents", undefined]);
  assert.ok(pressAt(await pick(p.body, "Filament agents on Raspberry Pi"), "Forget"), "revoked: listed apart, to forget");
});

test("a machine whose agents alone have a sign-in here is said so, and one unlinked opens nothing: neither says it opens this computer", async () => {
  // Its app's device forgotten already: its window opens nothing here.
  const p = await open({ devices: [{ ...AGENTS, from: "Laptop" }, { ...FULL, id: "d-desk", name: "Filament app on Desk", revokedAt: T0 }] });
  const laptop = textOf(await pick(p.body, "Laptop"));
  assert.match(laptop, /Its agents' own sign-in/);
  assert.doesNotMatch(laptop, /It opens this computer/);
  assert.doesNotMatch(textOf(await pick(p.body, "Desk")), /It opens this computer/);
});

test("one machine's two app devices: its entry takes the one its agents came in by, the other listed apart with its own agents' switches; one paired before the claim named the machine joins its leftovers; each end says what it signs out; a view-only window's hint; the window's own entry says so", async () => {
  const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const older = { ...FULL, id: "d-old-app", name: "Filament app on Mac mini", machine: ID, createdAt: T0 - 90 };
  const newer = { ...FULL, id: "d-new-app", name: "Filament app on Mac mini", machine: ID, createdAt: T0 - 10 };
  const olderAgents = { ...AGENTS, id: "d-old-agents", name: "Filament agents on Mac mini", of: "d-old-app", from: "Mac mini", grants: { agents: true, full: true } };
  const switches = GRANT_ROWS.map((g) => g.grant).filter((g) => g !== "copies");
  // Listed newest first, as the server lists them.
  const p = await open({ devices: [newer, olderAgents, older] });
  assert.deepEqual(groupsIn(p.body).slice(1), [["They open this one", ["Mac mini"]], ["Browsers and command lines", ["Filament app on Mac mini"]]]);
  assert.deepEqual(machinesOf([newer, olderAgents, older]).cards.map((c) => [c.app.id, c.agents?.id]), [["d-old-app", "d-old-agents"]]);
  const mini = await pick(p.body, "Mac mini");
  assert.deepEqual(grantsIn(mini), switches, "its agents' switches in its details");
  assert.deepEqual([isOn(switchOf(mini, "Full control (Mac mini)")), underOf(mini, "Full control (Mac mini)")], [true, "acts here as you, in any folder"]);
  // The new one, apart, has none of its own, and its end is its window's alone.
  const spare = await pick(p.body, "Filament app on Mac mini");
  assert.deepEqual(switchesIn(spare), []);
  await press(spare, "Sign it out…");
  assert.equal(p.asked.at(-1).description, "It stops now, and what it has open here (a terminal, the live view) closes. It comes back with a new code.");

  // Both with agents: the entry takes the newest, the window's sign-in now; the one apart shows its own, and its end
  // says both go.
  const newerAgents = { ...olderAgents, id: "d-new-agents", of: "d-new-app", grants: { agents: true } };
  const two = await open({ devices: [newerAgents, newer, olderAgents, older] });
  const apart = await pick(two.body, "Filament app on Mac mini");
  const its = sectionOf(two.body, "By it, Mac mini's agents may");
  assert.deepEqual(grantsIn(its), switches, "Mac mini's agents work here by this sign-in too");
  assert.equal(switchOf(its, "Run its chats here (Mac mini)").attrs["data-grant"], "agents");
  await press(apart, "Sign it out…");
  assert.equal(two.asked.at(-1).title, "Unlink Mac mini?");
  assert.equal(two.asked.at(-1).description, "Its app and its agents are signed out of this computer at once. To undo, pair it again with a code.");
  assert.deepEqual(two.calls.filter(([m]) => m === "DELETE").at(-1), ["DELETE", "/remote/devices/d-old-app", undefined]);

  // Paired before the claim named the machine, revoked, beside one after: one machine.
  const before = { ...FULL, id: "d-before", name: "Filament app on Mac mini", createdAt: T0 - 200, revokedAt: T0 - 100 };
  const one = await open({ devices: [newer, before] });
  assert.deepEqual(groupsIn(one.body).slice(1), [["They open this one", ["Mac mini"]], ["Browsers and command lines", ["Filament app on Mac mini"]]]);
  assert.equal(stateIn(one.body, "Filament app on Mac mini")[0], "Signed out 2 min ago");
  // One with no agents: its end signs its window out, said so.
  await press(await pick(one.body, "Mac mini"), "Unlink…");
  assert.equal(one.asked.at(-1).description, "Its app is signed out of this computer at once. To undo, pair it again with a code.");

  // A view-only window: no switch there lets its agents in.
  const view = await open({ devices: [{ ...newer, scope: "view" }] });
  await pick(view.body, "Mac mini");
  assert.match(textOf(letsOf(view.body, "Mac mini")), /^Look at this computer, and change nothing\. Add it again with a full code to let its chats run here\./);
  assert.doesNotMatch(textOf(view.body), /switch on Run my chats there/);

  // Opened from that machine's window: its own entry says so.
  const far = await open({ devices: [newer], state: { viewer: "remote", device: { id: "d-new-app", name: newer.name, scope: "full" } } });
  assert.deepEqual(others(far.body), ["Mac mini (this device)"]);
  await pick(far.body, "Mac mini (this device)");
  assert.ok(letsOf(far.body, "Mac mini"), "what it may do on Workstation");
});

test("a long list: from FILTER_FROM machines and devices on, a filter by name over it, typed into, the list alone drawn again; none matching, said; a list made short again filters by nothing", async () => {
  const many = Array.from({ length: FILTER_FROM }, (_, i) => ({ ...FULL, id: `d-${i}`, name: i === 3 ? "Studio" : `Laptop ${i}` }));
  const p = await open({ devices: many });
  const field = filterOf(p.body);
  assert.ok(field, "a filter over the list");
  assert.equal(field.attrs.placeholder, "Filter");
  const asked = p.calls.length;
  field.attrs.oninput({ target: { value: "stud" } });
  assert.deepEqual(others(p.body), ["Studio"]);
  assert.equal(filterOf(p.body), field, "the field itself stays");
  assert.equal(p.calls.length, asked, "nothing read again: the list alone drawn");
  field.attrs.oninput({ target: { value: "nothing like it" } });
  assert.deepEqual(others(p.body), []);
  assert.match(textOf(p.body), /None is named so\./);
  // Fewer: no filter.
  const few = await open({ devices: many.slice(0, FILTER_FROM - 1) });
  assert.equal(filterOf(few.body), null);

  // Made short with a filter typed: its field gone, nothing filters it still.
  const short = await open({ devices: many });
  filterOf(short.body).attrs.oninput({ target: { value: "Laptop 7" } });
  assert.deepEqual(others(short.body), ["Laptop 7"]);
  await press(await pick(short.body, "Laptop 7"), "Sign it out…");
  await press(short.body, "Forget");
  assert.equal(filterOf(short.body), null, "too few for a field");
  assert.equal(others(short.body).length, FILTER_FROM - 1, "and none filtered out");

  // The machines, the same: found by name, a switch pressed draws the page again with what was typed kept.
  const apps = Array.from({ length: FILTER_FROM }, (_, i) => ({ ...FULL, id: `d-${i}`, name: `Filament app on ${i === 3 ? "Workbench" : `Box ${i}`}` }));
  const m = await open({ devices: [...apps, { ...AGENTS, of: "d-3", name: "Filament agents on Workbench" }] });
  const typed = filterOf(m.body);
  typed.attrs.oninput({ target: { value: "WORKB" } });
  assert.deepEqual(others(m.body), ["Workbench"]);
  await flip(await pick(m.body, "Workbench"), "Run its chats here (Workbench)");
  assert.equal(m.calls.filter(([method]) => method === "PATCH").length, 1);
  assert.equal(filterOf(m.body), typed);
  assert.deepEqual(others(m.body), ["Workbench"]);
  // The window's own machines count among them, beside the devices.
  const rows = Array.from({ length: FILTER_FROM }, (_, i) => ({ id: `m-${i}`, name: i === 5 ? "Mac mini" : `Box ${i}`, on: false, kept: false, ready: true, words: null }));
  const app = await open({ app: bridge(rows).app });
  filterOf(app.body).attrs.oninput({ target: { value: "MAC" } });
  assert.deepEqual(others(app.body), ["Mac mini"]);
  const both = await open({ devices: many.slice(0, FILTER_FROM - 1), app: bridge(rows.slice(5, 6)).app });
  assert.ok(filterOf(both.body), "machines and devices counted together");
});

/**
 * The app's bridge as the page sees it, over rows main would answer: its calls recorded.
 * @param {any[]} rows @param {{ on?: (id: string, on: boolean) => any }} [o]
 */
const bridge = (rows, o = {}) => {
  /** @type {any[][]} */
  const calls = [];
  let list = structuredClone(rows);
  return {
    calls,
    app: {
      addMachine: () => void calls.push(["add"]),
      agentMachines: async () => (calls.push(["list"]), { machines: structuredClone(list) }),
      agentsOn: async (/** @type {string} */ id, /** @type {boolean} */ on) => {
        calls.push(["on", id, on]);
        const got = o.on ? o.on(id, on) : { ...list.find((x) => x.id === id), on, kept: true };
        list = list.map((x) => (x.id === id ? got : x));
        return got;
      },
      agentsForget: async (/** @type {string} */ id) => {
        calls.push(["forget", id]);
        const got = { ...list.find((x) => x.id === id), on: false, kept: false, said: "Forgotten here, and revoked on Mac mini" };
        list = list.map((x) => (x.id === id ? got : x));
        return got;
      },
    },
  };
};

test("in the desktop app: each machine has a line for this machine there, its Run my chats there moved by the app; Forget where a token is kept and the machine does not answer; what stands in the way said, the switch still; a browser shows nothing new", async () => {
  const b = bridge([
    { id: "m-mac", name: "Mac mini", on: false, kept: false, ready: true, words: null },
    { id: "m-box", name: "Build box", on: false, kept: false, ready: false, words: "Build box does not answer: nothing listens at https://10.0.0.5:20343." },
  ]);
  const p = await open({ app: b.app });
  const forgets = (/** @type {any} */ el) => buttonsOf(el).filter((x) => String(x.attrs["aria-label"]).startsWith("Forget"));
  assert.deepEqual(groupsIn(p.body), [["This computer", ["Workstation"]], ["Only in this window", ["Mac mini", "Build box"]]]);
  assert.equal(isStill(pressAt(p.body, "Add a machine or a device")), false);
  await pick(p.body, "Mac mini");
  assert.match(textOf(letsOf(p.body, "Mac mini")), /it is not paired with this computer/);
  const agents = `${THERE_LABEL} (Mac mini)`;
  const mac = await mayThere(p.body, "Mac mini");
  assert.equal(titleOf(mac, agents), thereWords("Mac mini"), "its whole meaning in its title");
  assert.equal(thereWords("Mac mini"), "This machine's agents may start chats on Mac mini and run commands there as you. What they ask comes to you here.");
  assert.deepEqual([isOn(switchOf(mac, agents)), isStill(switchOf(mac, agents))], [false, false]);
  assert.deepEqual(forgets(mac), [], "nothing kept: nothing to forget");
  await pick(p.body, "Build box");
  const box = await mayThere(p.body, "Build box");
  assert.equal(isStill(switchOf(box, `${THERE_LABEL} (Build box)`)), true, "a machine that does not answer: its switch stays");
  assert.equal(underOf(box, `${THERE_LABEL} (Build box)`), "Build box does not answer: nothing listens at https://10.0.0.5:20343.", "and its line says why");

  await pick(p.body, "Mac mini");
  await flip(await mayThere(p.body, "Mac mini"), agents);
  assert.deepEqual(b.calls.filter((c) => c[0] === "on"), [["on", "m-mac", true]]);
  assert.deepEqual(p.toasts.at(-1), ["This Filament's agents may work on Mac mini", undefined]);
  const on = await mayThere(p.body, "Mac mini");
  assert.equal(isOn(switchOf(on, agents)), true);
  assert.equal(forgets(on).length, 1, "kept: it may be forgotten too, which a refused Run on asks for (run-on.js `copyRefusal`)");

  // Kept, and not answering: Forget, asked first, by the app.
  const quiet = bridge([{ id: "m-mac", name: "Mac mini", on: false, kept: true, ready: false, away: "quiet", words: "Mac mini does not answer." }]);
  const q = await open({ app: { ...quiet.app, agentsFull: async () => ({}) } });
  const full = "Full control there (Mac mini)";
  await pick(q.body, "Mac mini");
  // Each may still be on there: said not known, never as switched off, with Forget beside them.
  const unknown = await mayThere(q.body, "Mac mini");
  for (const name of [agents, full]) assert.deepEqual([isStill(switchOf(unknown, name)), underOf(unknown, name)], [true, "not known until it answers"], name);
  const notKept = await open({ app: { ...bridge([{ id: "m-mac", name: "Mac mini", on: false, kept: false, ready: false, away: "quiet", words: "Mac mini does not answer." }]).app, agentsFull: async () => ({}) } });
  await pick(notKept.body, "Mac mini");
  const off = await mayThere(notKept.body, "Mac mini");
  assert.deepEqual([isOn(switchOf(off, agents)), underOf(off, agents)], [false, "once it answers"], "no device kept here: off, as it is");
  await press(unknown, "Forget this Filament's agents on Mac mini");
  assert.match(q.asked.at(-1).title, /Forget this Filament's agents on Mac mini\?/);
  assert.deepEqual(quiet.calls.at(-1), ["forget", "m-mac"]);
  assert.deepEqual(q.toasts.at(-1), ["Forgotten here, and revoked on Mac mini", undefined]);
  const forgot = await mayThere(q.body, "Mac mini");
  assert.deepEqual([isOn(switchOf(forgot, agents)), underOf(forgot, agents), forgets(forgot).length], [false, "once it answers", 0]);

  // A browser, and another machine's page: nothing new.
  const plain = await open();
  assert.deepEqual([others(plain.body), switchesIn(plain.body)], [[], []], "a browser has no app");
  const idle = bridge([{ id: "m-mac", name: "Mac mini", on: false, kept: false, ready: true, words: null }]);
  const far = await open({ app: idle.app, state: { viewer: "remote", device: { id: "d9", name: "Laptop", scope: "full" } } });
  assert.deepEqual([others(far.body), switchesIn(far.body), idle.calls], [["Laptop (this device)"], [], []], "another machine's page drives no window of this one's");
  assert.equal(isStill(pressAt(far.body, "Add a machine or a device")), true);
});

test("a machine's own words are under its Run my chats there, its browser link's in its browser switch's title", async () => {
  const revoked = "Its agents' device on Mac mini was revoked there: switched on, Mac mini makes a new one.";
  const linked = "Connected: Mac mini's chats open their pages in this app.";
  const p = await open({ app: { ...bridge([{ id: "m-mac", name: "Mac mini", on: false, kept: true, ready: true, words: revoked, browser: true, browserLink: "connected", browserWords: linked }]).app, browserOn: async () => null } });
  await pick(p.body, "Mac mini");
  const mac = await mayThere(p.body, "Mac mini");
  assert.equal(underOf(mac, `${THERE_LABEL} (Mac mini)`), revoked);
  assert.ok(titleOf(letsOf(p.body, "Mac mini"), `${BROWSER_LABEL} (Mac mini)`).endsWith(linked));
  assert.deepEqual(banners(p.body), [], "nothing stands in its way: no warning");
});

test("what stands in a machine's way that is not its silence is a warning over its details, before its line is opened", async () => {
  // As the app says it of a sign-in gone, a view-only one or a tailnet login (desktop/lib/reach.js): no `away`.
  const why = "This app reaches Build box by your tailnet login, not as a paired device: pair it with a code from its Settings › Machines, and this switch moves.";
  const p = await open({ app: bridge([{ id: "m-box", name: "Build box", on: false, kept: false, ready: false, words: why }]).app });
  await pick(p.body, "Build box");
  assert.ok(banners(p.body).some((w) => w.startsWith(why)), `said over: ${textOf(sectionOf(p.body, "On Build box, Workstation may"))}; in the list: ${stateIn(p.body, "Build box")[0]}; banners: ${banners(p.body).length}`);
});

test("a machine on a wire this app does not speak: its details say which side to update, never that it does not answer; its switch, that it waits for that update", async () => {
  const why = "Studio runs Filament 9.0.0, too new for this app: update this app.";
  const quiet = { id: "m-box", name: "Build box", on: false, kept: true, ready: false, away: "quiet", words: "Build box does not answer." };
  const p = await open({ app: bridge([{ id: "m-studio", name: "Studio", on: false, kept: true, ready: false, away: "quiet", update: true, words: why }, quiet]).app });
  const studio = await pick(p.body, "Studio");
  assert.deepEqual(stateIn(p.body, "Studio"), ["Update needed", "warn"]);
  assert.deepEqual(banners(p.body), [`${why}|Try again`]);
  assert.doesNotMatch(textOf(studio), /does not answer|No answer/);
  assert.equal(underOf(await mayThere(p.body, "Studio"), `${THERE_LABEL} (Studio)`), "not known until that update");
  await pick(p.body, "Build box");
  assert.deepEqual(stateIn(p.body, "Build box"), ["No answer", "warn"]);
  assert.match(banners(p.body)[0], /^Build box does not answer\./, "one that does not answer: said as that");
  assert.equal(underOf(await mayThere(p.body, "Build box"), `${THERE_LABEL} (Build box)`), "not known until it answers");
});

test("an outcome that went wrong is said as the app said it", async () => {
  const b = bridge([{ id: "m-mac", name: "Mac mini", on: false, kept: false, ready: true, words: null }], {
    on: (id) => ({ id, name: "Mac mini", on: false, kept: false, ready: false, words: "This app's sign-in on Mac mini is gone.", said: "Not switched on: This app's sign-in on Mac mini is gone.", failed: true }),
  });
  const p = await open({ app: b.app });
  await pick(p.body, "Mac mini");
  await flip(await mayThere(p.body, "Mac mini"), `${THERE_LABEL} (Mac mini)`);
  assert.deepEqual(p.toasts.at(-1), ["Not switched on: This app's sign-in on Mac mini is gone.", "err"]);
  assert.match(textOf(sectionOf(p.body, "On Mac mini, Workstation may")), /sign-in on Mac mini is gone/);
});

// (fails before: yes — the store kept a machine only by claiming a pairing's code)
test("the machines store keeps a machine with a token it was given: sealed, said without it, the agents' device kept beside the person's; plain http to another machine and a short fingerprint refused; an agents' device forgotten asks nothing there", async (t) => {
  const dataDir = folder(t);
  const machines = createMachines({ dataDir });
  const token = "fdt_given-by-the-mint";
  const kept = machines.keep({ url: "https://192.0.2.7:20343/ui/harness.html", fingerprint: PRINT.toLowerCase().replace(/:/g, ""), machine: { id: "m-box", name: "Workstation" }, device: { id: "d-agents", name: "Filament agents on Laptop", scope: "agent" }, token });
  assert.equal("token" in kept, false, "said without its token");
  assert.deepEqual([kept.url, kept.fingerprint, kept.machine, kept.device], ["https://192.0.2.7:20343", PRINT, { id: "m-box", name: "Workstation" }, { id: "d-agents", name: "Filament agents on Laptop", scope: "agent" }]);
  assert.deepEqual(machines.list(), [kept]);
  assert.deepEqual(machines.find("workstation", { agents: true }), kept);
  assert.equal(machines.find("workstation"), null, "a name alone says the person's device, and none is kept");
  const file = readFileSync(join(dataDir, REMOTES_FILE), "utf8");
  assert.ok(!file.includes(token), "the file never holds the token plain");
  assert.ok(isSealed(JSON.parse(file).remotes[0].token));
  assert.equal(readRemotes(dataDir)[0].token, token);

  // Kept again: the one machine, as the new device.
  machines.keep({ url: "https://192.0.2.7:20343", machine: { id: "m-box", name: "Workstation" }, device: { id: "d-agents-2", name: "Filament agents on Laptop", scope: "agent" }, token: "fdt_second" });
  assert.deepEqual(machines.list().map((m) => [m.machine.id, m.device.id, m.fingerprint]), [["m-box", "d-agents-2", undefined]]);

  assert.throws(() => machines.keep({ url: "http://192.0.2.7:20300", machine: { id: "m-x" }, device: { id: "d" }, token: "fdt_x" }), /plain http to another machine/);
  assert.throws(() => machines.keep({ url: "https://192.0.2.7", fingerprint: "AB:CD", machine: { id: "m-x" }, device: { id: "d" }, token: "fdt_x" }), /64 hex digits/);
  assert.throws(() => machines.keep({ url: "https://192.0.2.7", machine: { id: "m-x" }, device: { id: "d" }, token: "" }), /no token/);
  assert.equal(machines.list().length, 1, "nothing refused is kept");

  // Forgotten: an agents' device signs nothing out there, so nothing is asked of an address that would not answer.
  const at = Date.now();
  const gone = await machines.forget("m-box", { agents: true });
  assert.ok(Date.now() - at < 2000, "nothing waited on the machine");
  assert.deepEqual([gone.signedOut, gone.machine.device.id], [false, "d-agents-2"]);
  assert.match(String(gone.why), /does not sign itself out: it stays listed on Workstation until it is revoked/);
  assert.deepEqual(machines.list(), []);
});

/**
 * A machine's admin API as main reaches it, scripted: `/remote/me`'s answer, its device list, the mint, a grant and a
 * revoke as the server answers them; every call recorded with the Cookie it carried.
 * `accounts`: its coding agents' accounts (GET /agent-accounts); `upstreams`: its providers (GET /upstreams); a key added
 * or set there is recorded (`sent`), refused in `keyRefused`'s words where given.
 * @param {{ me?: { status: number, json: any }, mint?: () => { status: number, json: any }, projects?: { status: number, json: any }, accounts?: any[], upstreams?: any[], keyRefused?: string }} [o]
 */
function scripted(o = {}) {
  /** @type {any[]} */
  const devices = [{ ...FULL, id: "d-window" }];
  /** @type {[string, string, string][]} */
  const calls = [];
  /** The bodies the mint was sent. @type {any[]} */
  const mints = [];
  /** The providers' keys sent there: method, path, body. @type {[string, string, any][]} */
  const sent = [];
  let minted = 0;
  /** @param {number} status @param {any} json */
  const answer = (status, json) => new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
  const fetchImpl = /** @type {typeof fetch} */ (
    async (u, init = {}) => {
      const url = new URL(String(u));
      const method = init.method || "GET";
      const path = url.pathname.replace(/^\/api/, "");
      calls.push([method, path, String(/** @type {any} */ (init.headers)?.cookie || "")]);
      if (path === "/remote/me") return o.me ? answer(o.me.status, o.me.json) : answer(200, { who: "device", device: devices[0], machine: { id: "m-mac", name: "Mac mini" }, pages: ["new"] });
      if (path === "/remote/devices") return answer(200, { devices });
      if (path === "/agent-accounts" && o.accounts) return answer(200, { agents: o.accounts });
      if (path === "/upstreams" && method === "GET" && o.upstreams) return answer(200, { upstreams: o.upstreams });
      if ((path === "/upstreams" && method === "POST") || (/^\/upstreams\/[^/]+$/.test(path) && method === "PATCH")) {
        sent.push([method, path, JSON.parse(String(init.body ?? "null"))]);
        return o.keyRefused ? answer(403, { error: o.keyRefused }) : answer(200, { upstream: { id: path.split("/")[2] || "new" } });
      }
      if (path === "/memory/projects" && method === "GET") return o.projects ? answer(o.projects.status, o.projects.json) : answer(200, { projects: [] });
      if (path === "/remote/agent-device" && method === "POST") {
        mints.push(JSON.parse(String(init.body ?? "null")));
        if (o.mint) {
          const r = o.mint();
          return answer(r.status, r.json);
        }
        const was = devices.find((d) => d.scope === "agent" && d.revokedAt == null);
        const d = { ...AGENTS, id: `d-agents-${++minted}`, of: "d-window", grants: { ...(was?.grants ?? { agents: false, models: false, browser: false }) } };
        if (was) devices.splice(devices.indexOf(was), 1);
        devices.push(d);
        return answer(200, { device: d, machine: { id: "m-mac", name: "Mac mini" }, token: `fdt_minted-${minted}` });
      }
      const one = /^\/remote\/devices\/(.+)$/.exec(path);
      const d = one ? devices.find((x) => x.id === decodeURIComponent(one[1])) : null;
      if (one && !d) return answer(404, { error: "no such device" });
      // A revoked device's grants are set no more, as the server answers (http/admin/remote.js).
      if (d && method === "PATCH" && d.revokedAt != null) return answer(409, { error: `${d.name} is revoked: no token of theirs comes in, and its grants are set no more` });
      if (d && method === "PATCH") {
        Object.assign(d.grants, JSON.parse(String(init.body)).grants);
        return answer(200, { device: d });
      }
      if (d && method === "DELETE") {
        d.revokedAt = T0;
        return answer(200, { device: d });
      }
      return answer(404, { error: `no route ${path}` });
    }
  );
  return { fetchImpl, calls, devices, minted: () => minted, mints, sent };
}

/** A machine the window keeps, reached at `routes`. @param {Record<string, any>} [o] @returns {import("../desktop/lib/machines.js").Machine} */
const kept = (o = {}) => ({ id: "m-mac", name: "Mac mini", routes: [{ kind: "lan", url: "https://192.0.2.9:20343", fingerprint: PRINT }], partition: "persist:machine-m-mac", addedAt: T0, ...o });

/**
 * The flow over a scripted machine: `pick` answers as the machine at its first route, or as no one where `answers` is off.
 * @param {import("node:test").TestContext} t @param {ReturnType<typeof scripted>} there
 * @param {{ machine?: Record<string, any>, answers?: boolean, ownName?: () => string, signedAt?: (origin: string) => boolean, keysOut?: (ids: string[]) => Promise<any[]>, log?: (line: string) => void, now?: () => number }} [o]
 *   `signedAt`: whether the window's partition holds a sign-in at an address (every one, unless said)
 */
const flowOver = (t, there, o = {}) => {
  const store = createMachines({ dataDir: folder(t) });
  /** @type {string[]} */
  const picked = [];
  const flow = createMachineAgents({
    machines: () => [kept(o.machine)],
    cookieOf: async (partition, origin) => (!o.signedAt || o.signedAt(origin) ? `__Host-filament_device=cookie-of-${partition}` : ""),
    store,
    pick: async (m) => {
      picked.push(...m.routes.map((r) => String(r.url)));
      return o.answers === false ? { route: null, name: null, version: null, tried: [{ url: String(m.routes[0]?.url), why: `nothing listens at ${m.routes[0]?.url}` }] } : { route: m.routes[0], name: m.name, version: "9", tried: [] };
    },
    fetchOf: () => there.fetchImpl,
    ...(o.ownName ? { ownName: o.ownName } : {}),
    ...(o.keysOut ? { keysOut: o.keysOut } : {}),
    ...(o.log ? { log: o.log } : {}),
    ...(o.now ? { now: o.now } : {}),
  });
  return { flow, store, picked };
};

test("a new desktop link grants chats and coding agents only when requested at Pair", async (t) => {
  const there = scripted();
  const { flow } = flowOver(t, there);
  const linked = await flow.set("m-mac", true, { pairing: true });
  assert.equal(linked.on, true);
  const d = there.devices.find(d => d.id === "d-agents-1");
  assert.deepEqual(d?.grants, { agents: true, codingAgents: true, models: false, browser: false, unasked: false, full: false, copies: false });
  const other = scripted();
  await flowOver(t, other).flow.set("m-mac", true);
  assert.deepEqual(other.devices.find(d => d.id === "d-agents-1")?.grants, { agents: true, models: false, browser: false });
});

// (fails before: yes — no flow minted another machine's agents' device or kept its token)
test("main's switch with fakes: on mints the agents' device with the window's sign-in, keeps its token here, switches its grant there; off keeps the token; on again mints nothing; two presses mint once; Forget revokes there and lets the token go", async (t) => {
  const there = scripted();
  const { flow, store } = flowOver(t, there);
  assert.deepEqual(await flow.list(), [{ id: "m-mac", name: "Mac mini", on: false, models: false, full: false, kept: false, ready: true, words: null, agents: null }]);

  const [a, b] = await Promise.all([flow.set("m-mac", true), flow.set("M-MAC", true)]);
  assert.equal(there.minted(), 1, "two presses at once mint one device");
  assert.deepEqual([a.on, a.kept, a.ready, b.on], [true, true, true, true]);
  assert.ok(there.calls.every(([, , cookie]) => cookie === "__Host-filament_device=cookie-of-persist:machine-m-mac"), "every call as the window's sign-in there");
  const row = store.list()[0];
  assert.deepEqual([row.url, row.fingerprint, row.machine, row.device], ["https://192.0.2.9:20343", PRINT, { id: "m-mac", name: "Mac mini" }, { id: "d-agents-1", name: "Filament agents on Laptop", scope: "agent" }]);
  assert.equal(there.devices.find((d) => d.id === "d-agents-1")?.grants.agents, true);
  assert.equal(JSON.stringify(a).includes("fdt_"), false, "no token in what the page hears");

  const off = await flow.set("m-mac", false);
  assert.deepEqual([off.on, off.kept], [false, true]);
  assert.equal(there.devices.find((d) => d.id === "d-agents-1")?.grants.agents, false);
  assert.equal(store.list().length, 1, "the token kept");
  const again = await flow.set("m-mac", true);
  assert.deepEqual([again.on, there.minted()], [true, 1], "on again: no new mint");

  // Revoked there meanwhile: said, and on again makes a new one.
  /** @type {any} */ (there.devices.find((d) => d.id === "d-agents-1")).revokedAt = T0;
  const revoked = (await flow.list())[0];
  assert.deepEqual([revoked.on, revoked.kept, revoked.ready], [false, true, true]);
  assert.match(String(revoked.words), /was revoked there: switched on, Mac mini makes a new one/);
  const anew = await flow.set("m-mac", true);
  assert.deepEqual([anew.on, there.minted(), store.list()[0].device.id], [true, 2, "d-agents-2"]);

  const forgot = await flow.forget("m-mac");
  assert.deepEqual([forgot.on, forgot.kept, forgot.said], [false, false, "Forgotten here, and revoked on Mac mini"]);
  assert.ok(there.calls.some(([m, path]) => m === "DELETE" && path === "/remote/devices/d-agents-2"));
  assert.equal(there.devices.find((d) => d.id === "d-agents-2")?.revokedAt, T0);
  assert.deepEqual(store.list(), []);
  assert.deepEqual(there.mints, [{}, {}], "with no name of its own, the mint is sent none");
});

// (fails before: yes — the mint was sent no name, so the machine named this Filament's agents for the app's device there,
// "Filament agents on Filament app on DESKTOP-1", and their chats "From Filament app on DESKTOP-1's agents")
test("main's switch sends this machine's own name with the mint, as its Settings › Machines says it", async (t) => {
  const there = scripted();
  const { flow } = flowOver(t, there, { ownName: () => " DESKTOP-1 " });
  assert.equal((await flow.set("m-mac", true)).on, true);
  assert.deepEqual(there.mints, [{ from: "DESKTOP-1" }]);
});

// (fails before: yes — the f-ui hunt's: a keep that failed threw out of the switch, which the page said as a bare
// "Not switched on")
test("main's switch: a device minted there whose token cannot be kept here is said so, its grant left off there; on again mints another", async (t) => {
  const there = scripted();
  const { flow, store } = flowOver(t, there);
  const keep = store.keep;
  store.keep = () => {
    throw new Error("EACCES: permission denied, open 'remotes.json'");
  };
  const row = await flow.set("m-mac", true);
  assert.deepEqual([row.on, row.kept, row.failed], [false, false, true]);
  assert.equal(row.said, "Mac mini made this Filament's agents a device, and its token could not be kept here: EACCES: permission denied, open 'remotes.json'. Switch it on again, and Mac mini makes another.");
  assert.equal(there.devices.find((d) => d.id === "d-agents-1")?.grants.agents, false, "its grant never switched on there");
  store.keep = keep;
  const again = await flow.set("m-mac", true);
  assert.deepEqual([again.on, there.minted(), store.list()[0].device.id], [true, 2, "d-agents-2"]);
});

// (fails before: yes — the review of x14: reach said the gap's words with no mark of it, so the row carried none, and
// Forget said the machine "did not answer")
test("a machine gone onto a wire this app does not speak: its row says which side to update, marked so; Forget sends it nothing, and says why in those words", async (t) => {
  const there = scripted();
  const store = createMachines({ dataDir: folder(t) });
  const why = "Mac mini runs Filament 9.0.0, too new for this app: update this app.";
  let gap = false;
  const flow = createMachineAgents({
    machines: () => [kept()],
    cookieOf: async () => "__Host-filament_device=c",
    store,
    pick: async (m) => (gap ? { route: null, name: m.name, version: "9.0.0", tried: [{ url: String(m.routes[0].url), why }], update: { side: "here", route: m.routes[0] } } : { route: m.routes[0], name: m.name, version: "9", tried: [] }),
    fetchOf: () => there.fetchImpl,
  });
  assert.equal((await flow.set("m-mac", true)).on, true);
  gap = true;
  const asked = there.calls.length;
  const row = (await flow.list()).find((x) => x.id === "m-mac");
  assert.deepEqual([row?.ready, row?.away, row?.update, row?.words, row?.kept], [false, "quiet", true, why, true]);
  const gone = await flow.forget("m-mac");
  assert.equal(gone.said, `Forgotten here. Mac mini was sent nothing (${why.replace(/\.$/, "")}): it stays listed there until it is revoked in its Settings › Machines.`);
  assert.deepEqual([gone.failed, gone.kept, store.list().length, there.calls.length], [true, false, 0, asked], "nothing sent there");
});

// (fails before: yes — the f-ui hunt's: the kept row's name stayed the one it was minted under, after the window renamed it)
test("main's switch on again: the kept row takes the machine's name as this window has it now", async (t) => {
  const there = scripted();
  /** @type {Record<string, any>} */
  const machine = {};
  const store = createMachines({ dataDir: folder(t) });
  const flow = createMachineAgents({
    machines: () => [kept(machine)],
    cookieOf: async () => "__Host-filament_device=c",
    store,
    pick: async (m) => ({ route: m.routes[0], name: m.name, version: "9", tried: [] }),
    fetchOf: () => there.fetchImpl,
  });
  assert.equal((await flow.set("m-mac", true)).on, true);
  assert.equal(store.list()[0].machine.name, "Mac mini");
  machine.name = "Studio";
  assert.equal((await flow.set("m-mac", false)).on, false);
  assert.equal((await flow.set("m-mac", true)).on, true);
  assert.deepEqual([there.minted(), store.list()[0].machine], [1, { id: "m-mac", name: "Studio" }]);
});

// (fails before: yes — the swarm's review of 11-10, the owner's own of 11-10: the kept row took the window's way to the
// machine at Agents on alone, so a machine that moved was called at its old address by sub-agents, commands and models
// while Settings read it at its new one)
test("the kept agents' device follows the way this window reaches its machine by, at each read and each switch, its token kept", async (t) => {
  const there = scripted();
  const machine = /** @type {Record<string, any>} */ ({});
  const store = createMachines({ dataDir: folder(t) });
  const flow = createMachineAgents({
    machines: () => [kept(machine)],
    cookieOf: async () => "__Host-filament_device=c",
    store,
    pick: async (m) => ({ route: m.routes[0], name: m.name, version: "9", tried: [] }),
    fetchOf: () => there.fetchImpl,
  });
  assert.equal((await flow.set("m-mac", true)).on, true);
  const wayOf = () => store.list().map((r) => [r.url, r.fingerprint ?? null, r.device.id]);
  assert.deepEqual(wayOf(), [["https://192.0.2.9:20343", PRINT, "d-agents-1"]]);
  const OTHER = PRINT.replace(/^../, "CD");
  machine.routes = [{ kind: "lan", url: "https://192.0.2.77:20343", fingerprint: OTHER }];
  await flow.list();
  assert.deepEqual(wayOf(), [["https://192.0.2.77:20343", OTHER, "d-agents-1"]], "a read of the list");
  machine.routes = [{ kind: "url", url: "https://mac.tail1234.ts.net" }];
  assert.equal((await flow.models("m-mac", true)).models, true);
  assert.deepEqual(wayOf(), [["https://mac.tail1234.ts.net", null, "d-agents-1"]], "a grant's switch; a tailnet's needs no pin");
  machine.routes = [{ kind: "lan", url: "https://192.0.2.9:20343", fingerprint: PRINT }];
  assert.equal((await flow.set("m-mac", false)).on, false);
  assert.deepEqual(wayOf(), [["https://192.0.2.9:20343", PRINT, "d-agents-1"]], "Agents off");
  assert.equal(there.minted(), 1, "nothing minted");
  // Revoked there: the row stays as it was, for Forget or a new mint to take its place.
  /** @type {any} */ (there.devices.find((d) => d.id === "d-agents-1")).revokedAt = T0;
  machine.routes = [{ kind: "lan", url: "https://192.0.2.200:20343", fingerprint: OTHER }];
  await flow.list();
  assert.deepEqual(wayOf(), [["https://192.0.2.9:20343", PRINT, "d-agents-1"]]);
});

// (fails before: yes — the review of s4b: reached at home by a way it said it has, the row moved there, and away from
// home this Filament's sub-agents, commands and models had no way to it)
test("the kept agents' device never takes a way the machine said it has on its home network: the best of its others instead, one held on this computer last; a learned tailnet way is one to take", async (t) => {
  const there = scripted();
  const tail = { kind: "url", url: "https://mac.tail1234.ts.net" };
  const home = { kind: "lan", url: "https://192.168.1.20:20343", fingerprint: PRINT, learned: true };
  const ssh = { kind: "ssh", url: "http://127.0.0.1:41000", alias: "mac", port: 20300 };
  const machine = /** @type {Record<string, any>} */ ({ routes: [home, ssh, tail] });
  const store = createMachines({ dataDir: folder(t) });
  const flow = createMachineAgents({
    machines: () => [kept(machine)],
    cookieOf: async () => "__Host-filament_device=c",
    store,
    pick: async (m) => ({ route: m.routes[0], name: m.name, version: "9", tried: [] }),
    fetchOf: () => there.fetchImpl,
  });
  assert.equal((await flow.set("m-mac", true)).on, true);
  const wayOf = () => store.list().map((r) => [r.url, r.fingerprint ?? null]);
  // (fails before: yes — s4d: the row held one way, its agents none where that one did not answer)
  const othersOf = () => store.list().map((r) => (r.routes ?? []).map((w) => [w.url, w.fingerprint ?? null]));
  assert.deepEqual(wayOf(), [["https://mac.tail1234.ts.net", null]], "minted at home: the tailnet's way, before an SSH tunnel");
  assert.deepEqual(othersOf(), [[["https://192.168.1.20:20343", PRINT], ["http://127.0.0.1:41000", null]]], "its others after it: the home network's, the tunnel last");
  machine.routes = [{ ...home, url: "https://192.168.1.31:20343" }, ssh];
  await flow.list();
  assert.deepEqual(wayOf(), [["http://127.0.0.1:41000", null]], "added over SSH alone: its tunnel, never the home network's");
  assert.deepEqual(othersOf(), [[["https://192.168.1.31:20343", PRINT]]], "the home network's, its agents' way once the tunnel ends at home");
  machine.routes = [{ ...tail, learned: true }, { kind: "lan", url: "https://192.168.1.9:20343", fingerprint: PRINT }];
  assert.equal((await flow.models("m-mac", true)).models, true);
  assert.deepEqual(wayOf(), [["https://mac.tail1234.ts.net", null]], "away from home, a learned tailnet way: taken");
  assert.deepEqual(othersOf(), [[["https://192.168.1.9:20343", PRINT]]]);
  const OTHER = PRINT.replace(/^../, "CD");
  machine.routes = [home, { kind: "lan", url: "https://192.168.1.9:20343", fingerprint: OTHER }, tail];
  await flow.list();
  assert.deepEqual(wayOf(), [["https://192.168.1.9:20343", OTHER]], "paired again at home: the way paired, its new pin");
  assert.deepEqual(othersOf(), [[["https://mac.tail1234.ts.net", null], ["https://192.168.1.20:20343", PRINT]]], "the tailnet's, then the home network's it said");
  // A way it says it has, learned while nothing was pressed: kept among its others at once, its address as it is.
  machine.routes = [home, { kind: "lan", url: "https://192.168.1.9:20343", fingerprint: OTHER }, tail, { kind: "url", url: "https://mac.example.net", learned: true }];
  assert.equal(flow.keepWays(), 1);
  assert.deepEqual(wayOf(), [["https://192.168.1.9:20343", OTHER]]);
  assert.deepEqual(othersOf(), [[["https://mac.tail1234.ts.net", null], ["https://mac.example.net", null], ["https://192.168.1.20:20343", PRINT]]]);
  assert.equal(flow.keepWays(), 0, "the same ways write nothing");
});

test("main's switch says what stands in the way, and moves nothing: no answer, the sign-in gone, view-only, a tailnet login, a tunnel with no device there, disconnected; a mint refused; a command line's device kept beside it", async (t) => {
  const quiet = scripted();
  const none = await flowOver(t, quiet, { answers: false }).flow.set("m-mac", true);
  assert.deepEqual([none.ready, none.on, none.failed], [false, false, true]);
  assert.equal(none.said, "Not switched on: Mac mini does not answer: nothing listens at https://192.0.2.9:20343.");
  assert.equal(quiet.calls.length, 0, "nothing sent where the machine did not answer as itself");

  const gone = (await flowOver(t, scripted({ me: { status: 401, json: { error: "pair this device" } } })).flow.list())[0];
  assert.match(String(gone.words), /This app's sign-in on Mac mini is gone — revoked there, or signed out: pair it again with Add a machine/);
  // (fails before: yes — s4f: one that lapsed unused there was said revoked)
  const lapsed = (await flowOver(t, scripted({ me: { status: 403, json: { error: "this device went unused here for 90 days…", lapsed: true, days: 90, pair: "/ui/pair.html" } } })).flow.list())[0];
  assert.equal(lapsed.words, "This app's sign-in on Mac mini ran out: it went unused there for 90 days. Pair it again with Add a machine and a code from its Settings › Machines.");
  assert.equal(lapsed.ready, false);
  const view = (await flowOver(t, scripted({ me: { status: 200, json: { who: "device", device: { ...VIEW } } } })).flow.list())[0];
  assert.match(String(view.words), /paired with Mac mini view-only: a full device lets this Filament's agents in/);
  const tail = (await flowOver(t, scripted({ me: { status: 200, json: { who: "tailnet", login: "me@example.com" } } })).flow.list())[0];
  assert.match(String(tail.words), /by your tailnet login, not as a paired device/);
  for (const r of [gone, view, tail]) assert.equal(r.ready, false);

  // (fails before: yes — s0b: an SSH tunnel was never taken, whether Add paired a device there over SSH or not)
  const TUNNEL = { kind: "ssh", url: "http://127.0.0.1:41000", alias: "mac", port: 20300 };
  const ssh = flowOver(t, scripted(), { machine: { routes: [TUNNEL] } });
  assert.deepEqual((await ssh.flow.list())[0], { id: "m-mac", name: "Mac mini", on: false, models: false, full: false, kept: false, ready: true, words: null, agents: null }, "its device there, through the tunnel");
  assert.deepEqual(ssh.picked, ["http://127.0.0.1:41000"]);
  assert.equal((await ssh.flow.set("m-mac", true)).on, true);
  assert.deepEqual(ssh.store.list().map((r) => [r.url, r.fingerprint ?? null, r.device.scope]), [["http://127.0.0.1:41000", null, "agent"]], "its agents reach it at the tunnel's address");
  /** A tunnel's answer of a Filament that takes the caller for this computer itself. @param {string[]} desk */
  const asLocal = (desk) => scripted({ me: { status: 200, json: { who: "local", machine: { id: "m-mac", name: "Mac mini" }, pages: ["new"], desk } } });
  /** No sign-in at the tunnel's address: Add kept it with no device there. @param {string} origin */
  const unsigned = (origin) => !origin.startsWith("http://127.0.0.1");
  const bare = (await flowOver(t, asLocal(["tunnel-device"]), { machine: { routes: [TUNNEL] }, signedAt: unsigned }).flow.list())[0];
  assert.equal(bare.words, "This app reaches Mac mini through a tunnel where it is no paired device: remove it from the machines list and add it again by its ssh:// address — Pair makes a code there over SSH; where the Filament app runs there, by the link its Settings › Machines shows —, and this switch moves.");
  const before = (await flowOver(t, asLocal([]), { machine: { routes: [TUNNEL] } }).flow.list())[0];
  assert.equal(before.words, "Filament on Mac mini takes this app through a tunnel for its own computer, never as a paired device: update it there (its ⋯ in the machines list), and this switch moves.");
  // (fails before: yes — the review of s0b: a sign-in the tunnel's machine no longer knows read as quiet)
  const lost = (await flowOver(t, asLocal(["tunnel-device"]), { machine: { routes: [TUNNEL] } }).flow.list())[0];
  assert.match(String(lost.words), /^This app's sign-in on Mac mini is gone — revoked there, or signed out/);
  // (fails before: yes — the review of s0b: a tunnel holding no sign-in was taken before an https way that holds one)
  const mixed = flowOver(t, scripted(), { machine: { routes: [TUNNEL, { kind: "url", url: "https://mac.tail0.ts.net" }] }, signedAt: unsigned });
  assert.deepEqual((await mixed.flow.list())[0].words, null);
  assert.deepEqual(mixed.picked, ["https://mac.tail0.ts.net"], "the tunnel with no sign-in passed over");
  for (const r of [bare, before, lost]) assert.equal(r.ready, false);

  const off = (await flowOver(t, scripted(), { machine: { off: true } }).flow.list())[0];
  assert.match(String(off.words), /disconnected in this window/);

  const refused = scripted({ mint: () => ({ status: 403, json: { error: "a full device paired with this Filament mints its machine's agents a device here; this is none" } }) });
  const r = flowOver(t, refused);
  const no = await r.flow.set("m-mac", true);
  assert.equal(no.said, "Mac mini made no device for this Filament's agents: a full device paired with this Filament mints its machine's agents a device here; this is none");
  assert.deepEqual([no.on, no.kept, r.store.list().length], [false, false, 0]);

  // The command line connected to it already: the agents' device is kept beside its device, never in its place.
  const cli = flowOver(t, scripted());
  // Kept as `filament connect` keeps a full device (connectTo writes the same row).
  cli.store.keep({ url: "https://192.0.2.9:20343", machine: { id: "m-mac", name: "Mac mini" }, device: { id: "d-cli", name: "Laptop (command line)", scope: "full" }, token: "fdt_cli" });
  assert.deepEqual((await cli.flow.list())[0].kept, false, "a command line's device is no agents' device");
  const took = await cli.flow.set("m-mac", true);
  assert.deepEqual([took.on, took.said], [true, undefined]);
  assert.deepEqual(cli.store.list().map((m) => m.device.scope), ["full", "agent"]);
  assert.equal(cli.store.find("Mac mini")?.device.id, "d-cli", "a name says the person's");
  assert.equal(cli.store.find("Mac mini", { agents: true })?.device.scope, "agent");

  const unknown = await cli.flow.set("m-gone", true);
  assert.deepEqual([unknown.failed, unknown.ready], [true, false]);
});

// Two Filaments: main's flow against a real one, its sign-in a full device's token as the window's partition sends it.
test("main's switch against another Filament: the agents' device minted there and kept here, sealed, reaching it as itself; off and on again; Forget revokes it there", async (t) => {
  const two = await startTwoMachines();
  t.after(() => two.stop());
  const { there } = two;
  // This Filament's data folder, as the desktop app's: its window's sign-in on `there` is the partition's, not in it.
  const here = folder(t);
  const store = createMachines({ dataDir: here });
  const machine = { id: there.machine.id.toLowerCase(), name: there.machine.name, routes: [{ kind: "lan", url: there.far, fingerprint: there.lan.fingerprint }], partition: "persist:machine-x", addedAt: T0 };
  const flow = createMachineAgents({ machines: () => [machine], cookieOf: async () => `filament_device=${two.remote.token}`, store });
  /** The device list as `there` keeps it. */
  const listed = async () => (await (await there.api("/api/remote/devices")).json()).devices;

  assert.deepEqual(await flow.list(), [{ id: machine.id, name: "Workstation", on: false, models: false, full: false, kept: false, ready: true, words: null, agents: [] }], "its coding agents' sign-ins read as the window's device there");
  const on = await flow.set(machine.id, true);
  assert.deepEqual([on.on, on.kept, on.said], [true, true, undefined]);
  const agents = (await listed()).filter((/** @type {any} */ d) => d.scope === "agent");
  assert.equal(agents.length, 1);
  assert.deepEqual([agents[0].name, agents[0].grants.agents, agents[0].of], ["Filament agents on Laptop", true, two.remote.device.id]);
  assert.ok(isSealed(JSON.parse(readFileSync(join(here, REMOTES_FILE), "utf8")).remotes[0].token), "its token sealed");
  const kept = store.list()[0];
  assert.deepEqual([kept.device.id, kept.device.scope, kept.url, kept.fingerprint], [agents[0].id, "agent", there.far, there.lan.fingerprint]);
  // This Filament's own agents reach it now with that token, as its agents' device.
  const client = await store.clientOf(machine.id, { agents: true });
  const me = await client.get("/remote/me");
  assert.deepEqual([me.who, me.device?.scope, me.device?.name], ["device", "agent", "Filament agents on Laptop"]);

  const off = await flow.set(machine.id, false);
  assert.deepEqual([off.on, off.kept], [false, true]);
  assert.equal((await listed()).find((/** @type {any} */ d) => d.id === agents[0].id)?.grants.agents, false);
  const again = await flow.set(machine.id, true);
  assert.equal(again.on, true);
  assert.deepEqual((await listed()).filter((/** @type {any} */ d) => d.scope === "agent").map((/** @type {any} */ d) => d.id), [agents[0].id], "on again: the same device, none minted");

  // (fails before: yes — the review of rd-ui: revoked there, its grant was refused (409) and on again minted nothing,
  // the row saying it would)
  assert.equal((await there.api(`/api/remote/devices/${agents[0].id}`, { method: "DELETE" })).status, 200);
  assert.match(String((await flow.list())[0].words), /was revoked there: switched on, Workstation makes a new one/);
  const anew = await flow.set(machine.id, true);
  assert.deepEqual([anew.on, anew.failed], [true, undefined]);
  const now = (await listed()).filter((/** @type {any} */ d) => d.scope === "agent" && d.revokedAt == null);
  assert.equal(now.length, 1);
  assert.notEqual(now[0].id, agents[0].id, "a new device minted there");
  assert.equal(store.list()[0].device.id, now[0].id);

  const forgot = await flow.forget(machine.id);
  assert.deepEqual([forgot.kept, forgot.on, forgot.said], [false, false, "Forgotten here, and revoked on Workstation"]);
  assert.ok((await listed()).find((/** @type {any} */ d) => d.id === now[0].id)?.revokedAt, "revoked there");
  assert.deepEqual(store.list(), []);
  assert.equal((await flow.list())[0].kept, false);
});

// (fails before: yes — the new-chat menu read no other machine's projects)
test("the new-chat menu's machines: each one's projects read there as the window's sign-in, newest first, the archived and folderless left out; a tailnet login reads them too; one that does not answer, a view-only pairing and a refusal each say why", async (t) => {
  const there = scripted({
    projects: {
      status: 200,
      json: {
        projects: [
          { id: "p1", cwd: "/Users/kai/web-shop", name: "web-shop", archived: false },
          { id: "p2", cwd: "/Users/kai/old", name: "old", archived: true },
          { id: "p3", cwd: "", name: "none" },
          { id: "p4", cwd: "/Users/kai/scratch", name: null, archived: false },
          // (fails before: yes — the swarm's review of 11-10: a project on a share was listed, and its page refused it)
          { id: "p5", cwd: "\\\\wsl$\\Ubuntu\\home\\kai\\app", name: "wsl app" },
          { id: "p6", cwd: "//nas/projects/site", name: "nas site" },
        ],
      },
    },
  });
  const { flow } = flowOver(t, there);
  assert.deepEqual(await flow.projects(), [
    { id: "m-mac", name: "Mac mini", projects: [{ cwd: "/Users/kai/web-shop", name: "web-shop" }, { cwd: "/Users/kai/scratch", name: "" }], words: null, newFolder: false },
  ]);
  assert.ok(there.calls.some(([m, path, cookie]) => m === "GET" && path === "/memory/projects" && cookie === "__Host-filament_device=cookie-of-persist:machine-m-mac"), "read as the window's sign-in there");

  const tailnet = scripted({ me: { status: 200, json: { who: "tailnet", machine: { id: "m-mac", name: "Mac mini" }, pages: ["new"] } }, projects: { status: 200, json: { projects: [{ id: "p1", cwd: "/Users/kai/a", name: "a" }] } } });
  assert.deepEqual((await flowOver(t, tailnet).flow.projects())[0].projects, [{ cwd: "/Users/kai/a", name: "a" }]);

  // (fails before: yes — the review of x108: Open folder was offered on a Filament whose page opens a plain Start at #/new-folder)
  const opens = scripted({ me: { status: 200, json: { who: "device", device: FULL, machine: { id: "m-mac", name: "Mac mini" }, pages: ["new", "new-folder"] } }, projects: { status: 200, json: { projects: [] } } });
  assert.deepEqual((await flowOver(t, opens).flow.projects())[0], { id: "m-mac", name: "Mac mini", projects: [], words: null, newFolder: true });

  const quiet = flowOver(t, scripted(), { answers: false });
  assert.deepEqual(await quiet.flow.projects(), [{ id: "m-mac", name: "Mac mini", projects: null, words: "Mac mini does not answer: nothing listens at https://192.0.2.9:20343." }]);

  const viewOnly = scripted({ me: { status: 200, json: { who: "device", device: { ...FULL, scope: "view" }, machine: { id: "m-mac", name: "Mac mini" } } } });
  assert.equal((await flowOver(t, viewOnly).flow.projects())[0].words, "This app is paired with Mac mini view-only: a full device starts chats there. Pair it again as Full with Add a machine.");

  const off = flowOver(t, scripted(), { machine: { off: true } });
  assert.equal((await off.flow.projects())[0].words, "Mac mini is disconnected in this window: connect it again from the machines list, and its projects show here.");

  const refused = scripted({ projects: { status: 503, json: { error: "no archive: memory is off" } } });
  assert.deepEqual((await flowOver(t, refused).flow.projects())[0], { id: "m-mac", name: "Mac mini", projects: null, words: "Mac mini's projects could not be read: no archive: memory is off." });
});

// (fails before: no — it pins Settings' words, which the new-chat menu's reach leaves as they were)
test("Settings' switch keeps its own words for a tailnet login and a view-only pairing", async (t) => {
  const tailnet = scripted({ me: { status: 200, json: { who: "tailnet", machine: { id: "m-mac", name: "Mac mini" } } } });
  assert.match(String((await flowOver(t, tailnet).flow.list())[0].words), /by your tailnet login, not as a paired device: pair it with a code from its Settings › Machines, and this switch moves\.$/);
  const viewOnly = scripted({ me: { status: 200, json: { who: "device", device: { ...FULL, scope: "view" }, machine: { id: "m-mac", name: "Mac mini" } } } });
  assert.match(String((await flowOver(t, viewOnly).flow.list())[0].words), /view-only: a full device lets this Filament's agents in\./);
});

// (fails before: yes — the review of pk-list: a Filament from before was offered, whose page starts a chat in another
// folder; a machine reached through an SSH tunnel alone was greyed; a long folder was cut, opening a chat in another;
// one machine's throw hid every machine; and the menu had no names to draw at the press)
test("the new-chat menu's machines: one whose page opens no new chat at an address is greyed, to update; a tunnel reads as its page does; a folder too long is left out, never cut; one that throws is said and the rest listed; their names at once, nothing asked", async (t) => {
  const old = scripted({ me: { status: 200, json: { who: "device", device: { ...FULL, id: "d-window" }, machine: { id: "m-mac", name: "Mac mini" } } }, projects: { status: 200, json: { projects: [{ id: "p1", cwd: "/a", name: "a" }] } } });
  const before = flowOver(t, old);
  assert.deepEqual(await before.flow.projects(), [{ id: "m-mac", name: "Mac mini", projects: null, words: "Filament on Mac mini opens no new chat from here yet: update it there, and its projects show here." }]);
  assert.equal(old.calls.some(([, path]) => path === "/memory/projects"), false, "nothing more asked of it");

  const tunnel = scripted({ me: { status: 200, json: { who: "local", machine: { id: "m-mac", name: "Mac mini" }, pages: ["new"] } }, projects: { status: 200, json: { projects: [{ id: "p1", cwd: "/a", name: "a" }, { id: "p2", cwd: `/${"x".repeat(450)}`, name: "long" }] } } });
  const through = flowOver(t, tunnel, { machine: { routes: [{ kind: "ssh", url: "http://127.0.0.1:20391", alias: "mac" }] } });
  assert.deepEqual((await through.flow.projects())[0], { id: "m-mac", name: "Mac mini", projects: [{ cwd: "/a", name: "a" }], words: null, newFolder: false }, "the long folder left out");
  // Settings' switch takes a tunnel only where a device of this window's is paired there.
  assert.match(String((await through.flow.list())[0].words), /takes this app through a tunnel for its own computer, never as a paired device/);

  const store = createMachines({ dataDir: folder(t) });
  const flow = createMachineAgents({
    // A machine kept with no ways to it, as a hand-edited file might: its read throws.
    machines: () => [kept(), kept({ id: "m-box", name: "Build box", partition: "persist:machine-m-box", routes: null })],
    cookieOf: async () => "",
    store,
    pick: async (m) => ({ route: m.routes[0], name: m.name, version: "9", tried: [] }),
    fetchOf: () => scripted({ projects: { status: 200, json: { projects: [{ id: "p1", cwd: "/a", name: "a" }] } } }).fetchImpl,
  });
  assert.deepEqual(flow.names(), [{ id: "m-mac", name: "Mac mini" }, { id: "m-box", name: "Build box" }]);
  const both = await flow.projects();
  assert.deepEqual(both[0].projects, [{ cwd: "/a", name: "a" }]);
  assert.deepEqual([both[1].id, both[1].projects], ["m-box", null]);
  assert.match(String(both[1].words), /^Build box's projects could not be read: .+\.$/);
});

const ACCOUNTS = [
  { upstream: "claude-code", name: "Claude Code", account: { identity: { label: "me@example.com" }, signedOut: false } },
  { upstream: "codex", name: "Codex", account: { signedOut: true } },
  { upstream: "gemini", name: "Gemini CLI", off: true, account: null },
  { upstream: "qwen", name: "Qwen Code", account: null },
];
const KEYS = {
  anthropic: { id: "anthropic", name: "Anthropic", provider: "anthropic", plan: "api", type: "anthropic", baseUrl: "https://api.anthropic.com", apiKey: "sk-ant-COPIED-aaaaaaaaaaaa", authStyle: "auto", modelsPath: "", headers: {}, hiddenModels: [] },
  openrouter: { id: "openrouter", name: "OpenRouter", type: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1", apiKey: "sk-or-COPIED-bbbbbbbbbbbb", authStyle: "auto", wireApi: "auto", modelsPath: "", headers: {}, hiddenModels: [] },
  groq: { id: "groq", name: "Groq", type: "openai-compatible", baseUrl: "https://api.groq.com/openai/v1", apiKey: "gsk-COPIED-cccccccccccc", authStyle: "auto", modelsPath: "", headers: {}, hiddenModels: [] },
};
/** The keys named, as this computer's Filament hands them. @param {string[]} ids */
const keysOf = (ids) => ids.map((id) => structuredClone(/** @type {any} */ (KEYS)[id]));

// (fails before: yes — s3c: a machine's card said nothing of its coding agents, and no key reached it but by hand there)
test("main's card: a machine's coding agents' sign-ins as it lists them; Copy keys sends the keys named alone, as the window's full device there — added, set anew at the same address, left where its address is another — and says where each came from; no log line holds a key", async (t) => {
  const there = scripted({ accounts: ACCOUNTS, upstreams: [{ id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1/" }, { id: "groq", name: "Groq", baseUrl: "https://elsewhere.example/v1" }] });
  /** @type {string[][]} */
  const asked = [];
  /** @type {string[]} */
  const logged = [];
  const { flow } = flowOver(t, there, { ownName: () => "Desk", keysOut: async (ids) => (asked.push(ids), keysOf(ids)), log: (line) => void logged.push(line), now: () => Date.UTC(2026, 10, 24, 9) });
  const [row] = await flow.list();
  assert.deepEqual(row.agents, [
    { name: "Claude Code", state: "in", who: "me@example.com" },
    { name: "Codex", state: "out", who: null },
    { name: "Gemini CLI", state: "off", who: null },
    { name: "Qwen Code", state: "unknown", who: null },
  ]);
  const got = /** @type {any} */ (await flow.copyKeys("m-mac", ["anthropic", "openrouter", "groq", "anthropic"]));
  assert.deepEqual(asked, [["anthropic", "openrouter", "groq"]], "named once each, read here at the press");
  const { id: _id, apiKey: _k, ...anthropic } = KEYS.anthropic;
  assert.deepEqual(there.sent, [
    ["POST", "/upstreams", { ...anthropic, apiKey: KEYS.anthropic.apiKey, prefix: "anthropic", keyFrom: "Desk on 2026-11-24" }],
    ["PATCH", "/upstreams/openrouter", { apiKey: KEYS.openrouter.apiKey, keyFrom: "Desk on 2026-11-24" }],
  ]);
  assert.ok(there.calls.every(([, , cookie]) => cookie === "__Host-filament_device=cookie-of-persist:machine-m-mac"), "every call as the window's sign-in there");
  assert.deepEqual(got.copied, [
    { id: "anthropic", name: "Anthropic", ok: true, words: null },
    { id: "openrouter", name: "OpenRouter", ok: true, words: null },
    { id: "groq", name: "Groq", ok: false, words: 'Mac mini has a provider "groq" of its own at another address: its key there is left as it is.' },
  ]);
  assert.equal(got.said, 'Copied to Mac mini: Anthropic, OpenRouter. Not copied: Groq (Mac mini has a provider "groq" of its own at another address: its key there is left as it is.)');
  assert.equal(got.failed, true);
  assert.deepEqual(logged, ["machines: providers' keys copied to Mac mini: Anthropic, OpenRouter; not: Groq"]);
  for (const k of Object.values(KEYS)) assert.ok(!JSON.stringify([got, logged]).includes(k.apiKey), "no key in the answer to the page, nor in the log");
  // Refused there: said in its words, nothing kept as copied.
  const refused = scripted({ upstreams: [], keyRefused: "the press key is the app's alone" });
  const r = await flowOver(t, refused, { ownName: () => "Workstation ".repeat(8), keysOut: async (ids) => keysOf(ids), now: () => Date.UTC(2026, 10, 24, 9) }).flow.copyKeys("m-mac", ["anthropic"]);
  assert.equal(r.said, "Not copied: Anthropic (the press key is the app's alone)");
  const from = String(refused.sent[0]?.[2]?.keyFrom);
  assert.ok(from.length <= 64 && /^Workstation Workstation .+ on 2026-11-24$/.test(from), `a long name cut, the day said whole: ${from}`);
  // Not reached: nothing is read here, and it says why.
  /** @type {string[][]} */
  const none = [];
  const away = await flowOver(t, scripted(), { answers: false, keysOut: async (ids) => (none.push(ids), []) }).flow.copyKeys("m-mac", ["anthropic"]);
  assert.deepEqual([away.failed, none], [true, []]);
  assert.match(String(away.said), /^No key copied: Mac mini does not answer/);
  // Nothing chosen, or this computer's Filament refused: no machine is sent a thing.
  assert.equal((await flow.copyKeys("m-mac", [])).said, "No key copied: none was chosen");
  const no = await flowOver(t, scripted({ upstreams: [] }), { keysOut: async () => Promise.reject(new Error("Only the Filament app on this computer copies its providers' keys")) }).flow.copyKeys("m-mac", ["anthropic"]);
  assert.equal(no.said, "No key copied: Only the Filament app on this computer copies its providers' keys");
  // (the review of s3c) Its own under another name at the same address takes the key, a name in other letters too;
  // several there at that address, or a coding agent of that name, are left and said.
  const other = scripted({
    upstreams: [
      { id: "claude", name: "Claude", baseUrl: "https://api.anthropic.com/" },
      { id: "or-a", baseUrl: "https://openrouter.ai/api/v1" },
      { id: "or-b", baseUrl: "https://openrouter.ai/api/v1/" },
      { id: "Groq", name: "Groq", agent: true, baseUrl: "" },
    ],
  });
  const o = await flowOver(t, other, { ownName: () => "Desk", keysOut: async (ids) => keysOf(ids), now: () => Date.UTC(2026, 10, 24, 9) }).flow.copyKeys("m-mac", ["anthropic", "openrouter", "groq"]);
  assert.deepEqual(other.sent, [["PATCH", "/upstreams/claude", { apiKey: KEYS.anthropic.apiKey, keyFrom: "Desk on 2026-11-24" }]]);
  assert.equal(o.said, 'Copied to Mac mini: Anthropic. Not copied: OpenRouter (Mac mini has 2 providers at that address ("or-a", "or-b"): set the key of the one you mean in its Settings › Providers.); Groq ("Groq" on Mac mini is a coding agent or another machine\'s models: it is left as it is.)');
  // Its providers not read: no key read here, none sent.
  /** @type {string[][]} */
  const unread = [];
  const blind = scripted();
  const b = await flowOver(t, blind, { keysOut: async (ids) => (unread.push(ids), keysOf(ids)) }).flow.copyKeys("m-mac", ["anthropic"]);
  assert.match(String(b.said), /^No key copied: Mac mini's providers could not be read — .+/);
  assert.deepEqual([b.failed, unread, blind.sent], [true, [], []]);
  // (the hunt on s1c) One under another name at that address takes the key only where it holds none, or one copied there:
  // a key set there is that machine's own, left and said.
  const keyed = scripted({
    upstreams: [
      { id: "claude", name: "Claude", baseUrl: "https://api.anthropic.com", key: { stored: true, masked: "sk-ant-…zzzz" } },
      { id: "or-copied", baseUrl: "https://openrouter.ai/api/v1", key: { stored: true, masked: "sk-or-…bbbb", from: "Desk on 2026-11-20" } },
      { id: "groq-empty", baseUrl: "https://api.groq.com/openai/v1", key: { stored: false, masked: "" } },
    ],
  });
  const k = await flowOver(t, keyed, { ownName: () => "Desk", keysOut: async (ids) => keysOf(ids), now: () => Date.UTC(2026, 10, 24, 9) }).flow.copyKeys("m-mac", ["anthropic", "openrouter", "groq"]);
  assert.deepEqual(keyed.sent, [
    ["PATCH", "/upstreams/or-copied", { apiKey: KEYS.openrouter.apiKey, keyFrom: "Desk on 2026-11-24" }],
    ["PATCH", "/upstreams/groq-empty", { apiKey: KEYS.groq.apiKey, keyFrom: "Desk on 2026-11-24" }],
  ]);
  assert.equal(k.said, 'Copied to Mac mini: OpenRouter, Groq. Not copied: Anthropic (Mac mini\'s provider "claude" at that address has a key of its own: it is left as it is.)');
  // (the hunt on s3c) Two keys ticked at one address: the first takes the provider there — the one it has, or the one
  // the copy adds —, the second is said, never written over it.
  const work = { ...KEYS.anthropic, id: "claude-work", name: "Claude work", apiKey: "sk-ant-COPIED-wwwwwwwwwwww" };
  const one = scripted({ upstreams: [{ id: "claude", name: "Claude", baseUrl: "https://api.anthropic.com" }] });
  const twice = await flowOver(t, one, { ownName: () => "Desk", keysOut: async () => [structuredClone(KEYS.anthropic), work], now: () => Date.UTC(2026, 10, 24, 9) }).flow.copyKeys("m-mac", ["anthropic", "claude-work"]);
  assert.deepEqual(one.sent, [["PATCH", "/upstreams/claude", { apiKey: KEYS.anthropic.apiKey, keyFrom: "Desk on 2026-11-24" }]]);
  assert.equal(twice.said, 'Copied to Mac mini: Anthropic. Not copied: Claude work (Mac mini\'s provider "claude" at that address took Anthropic\'s key in this copy: set the key of the one you mean in its Settings › Providers.)');
  const empty = scripted({ upstreams: [] });
  const added = await flowOver(t, empty, { ownName: () => "Desk", keysOut: async () => [structuredClone(KEYS.anthropic), work], now: () => Date.UTC(2026, 10, 24, 9) }).flow.copyKeys("m-mac", ["anthropic", "claude-work"]);
  assert.deepEqual(
    empty.sent.map(([method, path]) => [method, path]),
    [["POST", "/upstreams"]],
    "the one added takes the address",
  );
  assert.match(String(added.said), /^Copied to Mac mini: Anthropic\. Not copied: Claude work \(Mac mini's provider "\w+" at that address took Anthropic's key in this copy/);
});

test("a machine's coding agents: their line, an email masked; Sign in there opens that machine's Settings › Coding agents in its page here; Copy keys lists this computer's providers with a key, the ticked go by the app, its words said", async () => {
  /** @type {any[][]} */
  const did = [];
  const agents = [{ name: "Claude Code", state: "in", who: "me@example.com" }, { name: "Codex", state: "out", who: null }];
  /** Whether the machine's coding agents were read as the app answers. */
  let read = true;
  // The switch's answer, as the app gives it (machine-agents.js `granted`): its sign-ins never read.
  const b = bridge([{ id: "m-mac", name: "Mac mini", on: false, kept: false, ready: true, words: null, agents }], { on: (id, on) => ({ id, name: "Mac mini", on, kept: true, ready: true, words: null }) });
  const app = {
    ...b.app,
    openOn: async (/** @type {string} */ id, /** @type {string} */ route) => (did.push(["open", id, route]), true),
    copyKeys: async (/** @type {string} */ id, /** @type {string[]} */ ids) => (did.push(["copy", id, ids]), { id, name: "Mac mini", on: false, kept: false, ready: true, words: null, agents: read ? agents : null, said: "Copied to Mac mini: Anthropic" }),
  };
  const upstreams = [
    { id: "anthropic", name: "Anthropic", type: "anthropic", key: { stored: true, masked: "sk-a…aa" } },
    { id: "local", name: "Ollama", type: "openai-compatible", key: { stored: false, masked: "" } },
    { id: "old", name: "Old", type: "openai", key: { stored: true, masked: "", unreadable: true } },
    { id: "claude-code", name: "Claude Code", type: "acp", agent: true, key: { stored: false, masked: "" } },
    { id: "studio", name: "Studio", type: "filament", machine: "m-studio", key: { stored: false, masked: "" } },
    { id: "qoder", name: "Qoder", type: "qoder", key: { stored: true, masked: "pt-…zz" } },
  ];
  /** @type {any[]} */
  const sheets = [];
  /** @type {(string[] | null)[]} */
  const picks = [["anthropic"], [], null];
  const p = await open({ app, upstreams, pickKeys: async (o) => (sheets.push(o), picks.shift() ?? null) });
  const signIns = "Claude Code signed in as m••@example.com · Codex nobody signed in";
  assert.equal(subOf(rowAt(await pick(p.body, "Mac mini"), "Coding agents there")), signIns);
  // (the hunt on s3c) A switch's answer, which never read the sign-ins, leaves their line and Sign in there standing.
  await flip(await mayThere(p.body, "Mac mini"), `${THERE_LABEL} (Mac mini)`);
  assert.deepEqual(b.calls.filter((c) => c[0] === "on"), [["on", "m-mac", true]]);
  const mac = await pick(p.body, "Mac mini");
  assert.equal(subOf(rowAt(mac, "Coding agents there")), signIns);
  await press(mac, "Sign in there…");
  await press(mac, "Copy keys…");
  assert.deepEqual(did, [["open", "m-mac", "#/settings/agents"], ["copy", "m-mac", ["anthropic"]]]);
  assert.deepEqual(sheets.map((s) => [s.name, s.providers.map((/** @type {any} */ u) => u.id)]), [["Mac mini", ["anthropic"]]], "an API's provider with a key it can read alone");
  assert.ok(p.toasts.some(([msg]) => msg === "Copied to Mac mini: Anthropic"), JSON.stringify(p.toasts));
  // (the review of s3c) Copy with none ticked is said; Cancel says nothing; neither sends a thing.
  await press(p.body, "Copy keys…");
  assert.ok(p.toasts.some(([msg]) => msg === "No key copied: none was ticked"), JSON.stringify(p.toasts));
  const toasts = p.toasts.length;
  await press(p.body, "Copy keys…");
  assert.deepEqual([did.length, p.toasts.length], [2, toasts]);
  // An answer that could not read its coding agents leaves no line standing from before.
  read = false;
  picks.push(["anthropic"]);
  await press(p.body, "Copy keys…");
  assert.equal(rowAt(p.body, "Coding agents there"), null);
  // All signed in: no Sign in there; a browser (no copyKeys in its bridge) has no Copy keys.
  const all = await open({ app: { ...bridge([{ id: "m-mac", name: "Mac mini", on: false, kept: false, ready: true, words: null, agents: [agents[0]] }]).app, openOn: app.openOn } });
  const signedIn = await pick(all.body, "Mac mini");
  assert.ok(rowAt(signedIn, "Coding agents there"));
  assert.deepEqual(buttonsOf(signedIn).map((x) => textOf(x)).filter((x) => /Sign in|Copy keys/.test(x)), []);
});
