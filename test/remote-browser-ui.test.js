// @ts-check
// Settings › Machines in the desktop app (b-remote): under what a machine may do on this computer, its switch Use my
// browser — off at first, switched by the app (harness-preload.cjs `filamentApp.browserOn`), which keeps it in its own
// machines.json and makes or lets go the link; its link's state on the switch (`data-link`), its words in the switch's
// title and, while it is not connected, under it. Switched on where this app is a full device there and the machine
// answers, as Run my chats there is; switched off at any time. What it does said whole in its title. What this computer
// may do there and Forget, whose answers carry no browser switch, leave it and its link as they are. A browser, and
// another machine's page, show nothing of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { textOf } from "./helpers/fake-dom.js";
import { flip, isOn, isStill, listed, openMachines, pick, press, rowAround, sectionOf, settle, subOf, switchAt, switchOf, switchesIn, unfoldThere } from "./helpers/machines-page.js";
import { browserWords } from "../src/ui/harness/settings/machine-words.js";

const T0 = Date.parse("2026-11-08T12:00:00Z");
/** A machine's browser switch, by what it says to a screen reader. @param {string} name */
const browserOf = (name) => `Use my browser (${name})`;
/** A machine's browser switch once it is picked. @param {any} body @param {string} name */
const browserAt = async (body, name) => {
  await pick(body, name);
  return switchOf(sectionOf(body, `On Laptop, ${name} may`), browserOf(name));
};
/** Its link's state, none where it is off. @param {any} s */
const linkOf = (s) => s.attrs["data-link"] ?? null;

/** The page, its devices none unless given, the app's bridge as given. @param {{ app?: any, state?: Record<string, any>, devices?: any[] }} [o] */
async function open(o = {}) {
  /** This Filament's upstreams of other machines' models, as Use its models and keys adds and removes them. @type {any[]} */
  let ups = [];
  const api = async (/** @type {string} */ path, /** @type {any} */ init = {}) => {
    const method = init.method || "GET";
    if (path === "/schema") return { config: {} };
    if (path === "/state") return { version: "9.9.9", machine: { id: "m-1", name: "Laptop" }, viewer: "local", device: null, config: {}, ...(o.state || {}) };
    if (path === "/remote/devices") return { devices: structuredClone(o.devices || []), pending: [] };
    if (path === "/upstreams" && method === "GET") return { upstreams: structuredClone(ups) };
    if (path === "/upstreams" && method === "POST") {
      const u = { id: "mac-mini", name: "Mac mini", type: "filament", machine: init.body.machine };
      ups.push(u);
      return { upstream: u };
    }
    const one = /^\/upstreams\/([^?]+)$/.exec(path);
    if (one && method === "DELETE") {
      ups = ups.filter((u) => u.id !== decodeURIComponent(one[1]));
      return { removed: decodeURIComponent(one[1]) };
    }
    throw Object.assign(new Error(`no route ${path}`), { status: 404, body: { error: `no route ${path}` } });
  };
  return openMachines({ api, now: () => T0, app: o.app ?? null });
}

/**
 * The app's bridge over rows main would answer, each with its browser switch: its calls recorded.
 * @param {any[]} rows @param {{ on?: (id: string, on: boolean) => any, hosts?: boolean }} [o]
 */
const bridge = (rows, o = {}) => {
  /** @type {any[][]} */
  const calls = [];
  let list = structuredClone(rows);
  /** @type {any} */
  const app = {
    addMachine: () => {},
    agentMachines: async () => ({ machines: structuredClone(list) }),
    agentsOn: async () => null,
  };
  if (o.hosts !== false)
    app.browserOn = async (/** @type {string} */ id, /** @type {boolean} */ on) => {
      calls.push(["browser", id, on]);
      const x = list.find((y) => y.id === id);
      const got = o.on ? o.on(id, on) : { id, browser: on, browserLink: on ? "connecting" : "off", browserWords: on ? `Connecting to ${x.name}…` : null, said: on ? `The agent's pages for your chats on ${x.name} open in this app` : `The agent's pages for your chats on ${x.name} no longer open in this app` };
      list = list.map((y) => (y.id === id ? { ...y, ...got } : y));
      return got;
    };
  return { calls, app };
};

const MAC = { id: "m-mac", name: "Mac mini", on: false, kept: false, ready: true, words: null, browser: false, browserLink: "off", browserWords: null };
const BOX = { id: "m-box", name: "Build box", on: false, kept: false, ready: false, words: "This app reaches Build box through a tunnel where it is no paired device: remove it from the machines list and add it again by its ssh:// address — Pair makes a code there over SSH —, and this switch moves.", browser: false, browserLink: "off", browserWords: null };

test("each other machine's switch Use my browser, off at first; a press sends it to the app, the outcome said and the link's state drawn; off again at a press", async () => {
  const b = bridge([MAC, BOX]);
  const p = await open({ app: b.app });
  assert.deepEqual(listed(p.body), ["Laptop", "Mac mini", "Build box"]);
  const first = await browserAt(p.body, "Mac mini");
  assert.equal(first.attrs.title, browserWords("Mac mini"), "its whole meaning in its title");
  assert.match(browserWords("Mac mini"), /^Web pages agents open for your chats on Mac mini show in this app, signed in to nothing of yours, where you watch them and take them over\. Off, they open in Chrome on Mac mini\.$/);
  assert.deepEqual([textOf(rowAround(p.body, first)), isOn(first), isStill(first), linkOf(first)], ["Use my browser", false, false, null]);

  await flip(p.body, browserOf("Mac mini"));
  assert.deepEqual(b.calls, [["browser", "m-mac", true]]);
  assert.deepEqual(p.toasts.at(-1), ["The agent's pages for your chats on Mac mini open in this app", undefined]);
  const on = await browserAt(p.body, "Mac mini");
  assert.equal(isOn(on), true);
  assert.equal(linkOf(on), "connecting", "its link's state");
  assert.match(on.attrs.title, /Connecting to Mac mini…$/, "said in its title");
  assert.equal(subOf(rowAround(p.body, on)), "Connecting to Mac mini…", "and under it until it is connected");
  assert.equal(isOn(switchOf(await unfoldThere(p.body, "Mac mini"), "Run my chats there (Mac mini)")), false, "this computer's chats there untouched");

  await flip(p.body, browserOf("Mac mini"));
  assert.deepEqual(b.calls.at(-1), ["browser", "m-mac", false]);
  assert.deepEqual(p.toasts.at(-1), ["The agent's pages for your chats on Mac mini no longer open in this app", undefined]);
  const off = await browserAt(p.body, "Mac mini");
  assert.deepEqual([isOn(off), linkOf(off)], [false, null]);
  assert.doesNotMatch(textOf(p.body), /Connecting/);
});

test("where this app is no full device there — an SSH tunnel alone —: the switch stays off, said why; one on, refused there, says so and still switches off", async () => {
  const refused = { ...MAC, ready: false, words: "Mac mini does not know this app's sign-in any more.", browser: true, browserLink: "refused", browserWords: "Mac mini does not know this app's sign-in any more — revoked there, or signed out: pair it again with Add a machine and a code from its Settings › Machines." };
  const b = bridge([refused, BOX]);
  const p = await open({ app: b.app });
  const box = await browserAt(p.body, "Build box");
  assert.deepEqual([isOn(box), isStill(box)], [false, true], "no way to switch it on");
  assert.match(subOf(rowAround(p.body, box)), /through a tunnel where it is no paired device/);
  assert.match(box.attrs.title, /through a tunnel where it is no paired device/, "its title says why");
  const mac = await browserAt(p.body, "Mac mini");
  assert.deepEqual([isOn(mac), isStill(mac)], [true, false], "on: it always switches off");
  assert.equal(linkOf(mac), "refused");
  assert.match(subOf(rowAround(p.body, mac)), /revoked there, or signed out: pair it again/);
  await flip(p.body, browserOf("Mac mini"));
  assert.deepEqual(b.calls, [["browser", "m-mac", false]]);
});

test("an outcome that went wrong is said as the app said it", async () => {
  const b = bridge([MAC], { on: (id) => ({ id, browser: false, browserLink: "off", browserWords: "This window keeps no such machine now: open Settings › Machines again.", said: "No such machine in this window", failed: true }) });
  const p = await open({ app: b.app });
  await pick(p.body, "Mac mini");
  await flip(p.body, browserOf("Mac mini"));
  assert.deepEqual(p.toasts.at(-1), ["No such machine in this window", "err"]);
  assert.equal(isOn(switchOf(p.body, browserOf("Mac mini"))), false);
});

test("what this computer may do there and Forget keep the browser switch's state and its link: the app's answer to each says nothing of the browser", async () => {
  const linked = { ...MAC, on: true, models: false, kept: true, browser: true, browserLink: "connected", browserWords: "The agent's pages for your chats on Mac mini open in this app." };
  const b = bridge([linked]);
  /** The machine as main answers its chats, its models and Forget (machine-agents.js `AgentsRow`): no browser switch in it. @param {any} o */
  const row = (o) => ({ id: "m-mac", name: "Mac mini", on: true, models: false, kept: true, ready: true, words: null, ...o });
  b.app.agentsOn = async (/** @type {string} */ _id, /** @type {boolean} */ on) => row({ on });
  // It stops answering as its models are switched on: Forget shows.
  b.app.agentsModels = async (/** @type {string} */ _id, /** @type {boolean} */ on) => row({ models: on, ready: false, away: "quiet", words: "Mac mini does not answer." });
  b.app.agentsForget = async () => row({ on: false, models: false, kept: false, said: "Forgotten here, and revoked on Mac mini" });
  const p = await open({ app: b.app });
  await pick(p.body, "Mac mini");
  await unfoldThere(p.body, "Mac mini");
  const browser = () => switchOf(p.body, browserOf("Mac mini"));
  const kept = () => [isOn(browser()), linkOf(browser()), /open in this app\./.test(browser().attrs.title)];
  assert.deepEqual(kept(), [true, "connected", true]);

  await flip(p.body, "Run my chats there (Mac mini)");
  assert.equal(isOn(switchOf(p.body, "Run my chats there (Mac mini)")), false, "its chats there switched off");
  assert.deepEqual(kept(), [true, "connected", true], "after Run my chats there");

  await flip(p.body, "Use its models and keys (Mac mini)");
  assert.equal(isOn(switchOf(p.body, "Use its models and keys (Mac mini)")), true, "its models switched on");
  assert.deepEqual(kept(), [true, "connected", true], "after Use its models and keys");

  await press(p.body, "Forget this Filament's agents on Mac mini");
  assert.deepEqual(p.toasts.at(-1), ["Forgotten here, and revoked on Mac mini", undefined]);
  assert.deepEqual(kept(), [true, "connected", true], "after Forget");
  assert.deepEqual(b.calls, [], "the browser's switch never asked");
});

test("an app that lends no browser, a browser, and another machine's page: no switch Use my browser", async () => {
  const older = await open({ app: bridge([MAC], { hosts: false }).app });
  await pick(older.body, "Mac mini");
  assert.ok(switchOf(await unfoldThere(older.body, "Mac mini"), "Run my chats there (Mac mini)"));
  assert.equal(switchAt(older.body, browserOf("Mac mini")), null, "an app with no browserOn");
  assert.doesNotMatch(textOf(older.body), /Use my browser/, "nor said anywhere");
  // Mac mini's own app paired here, so it is in the list with no window's line to it.
  const devices = [{ id: "d1", name: "Filament app on Mac mini", scope: "full", kind: "browser", machine: "m-mac", revokedAt: null }];
  const browser = await open({ devices });
  assert.deepEqual(switchesIn(await pick(browser.body, "Mac mini")), [], "a browser has no app");
  const far = await open({ devices, app: bridge([MAC]).app, state: { viewer: "remote", device: { id: "d9", name: "Laptop", scope: "full" } } });
  assert.deepEqual(switchesIn(await pick(far.body, "Mac mini")), [], "another machine's page drives no window of this one's");
});

test("a link's state as it moves is said on its machine's switch, without the page read again; a machine not listed is left; a page left stops hearing it", async () => {
  const b = bridge([MAC, BOX]);
  /** @type {((row: any) => void)[]} */
  const hears = [];
  let unheard = 0;
  b.app.onBrowserLink = (/** @type {(row: any) => void} */ fn) => (hears.push(fn), () => void unheard++);
  const p = await open({ app: b.app });
  assert.equal(hears.length, 1, "heard from the start");
  await pick(p.body, "Mac mini");
  await flip(p.body, browserOf("Mac mini"));
  assert.equal(linkOf(switchOf(p.body, browserOf("Mac mini"))), "connecting");
  hears[0]({ id: "m-mac", browser: true, browserLink: "connected", browserWords: "Connected: the agent's pages for your chats on Mac mini open in this app." });
  await settle();
  const on = switchOf(p.body, browserOf("Mac mini"));
  assert.equal(linkOf(on), "connected");
  assert.match(on.attrs.title, /Connected: the agent's pages for your chats on Mac mini open in this app\.$/);
  assert.doesNotMatch(on.attrs.title, /Connecting to/);
  assert.equal(subOf(rowAround(p.body, on)), "", "connected: nothing more to say under it");
  assert.equal(isOn(on), true);
  hears[0]({ id: "m-gone", browser: true, browserLink: "connected", browserWords: "Connected." });
  await settle();
  assert.deepEqual(listed(p.body), ["Laptop", "Mac mini", "Build box"], "one not listed: nothing added");
  /** @type {any} */ (p.body).isConnected = false;
  hears[0]({ id: "m-mac", browser: true, browserLink: "connecting", browserWords: "Connecting to Mac mini…" });
  assert.equal(unheard, 1, "the page left: no longer heard");
});
