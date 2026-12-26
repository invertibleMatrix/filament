// The person's machines on Settings › Machines (one group of machines, 12-25): each in the list as one of theirs or a
// server they rent, by which other machine it came, and why it is not reached; Shut out here, let in again, Remove with
// why and what goes along, and Leave under this computer; in the desktop app, one that is not theirs yet has the way to
// make it so. The list's groups stand in one order, and the one picked that goes leaves this computer picked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { textOf } from "./helpers/fake-dom.js";
import { banners, detailOf, entryAt, groupsIn, headOf, listed, openMachines, pick, press, pressAt, sectionOf, settle, stateIn, switchesIn } from "./helpers/machines-page.js";
import { machinesOf } from "../src/ui/harness/settings/machine-cards.js";

const T0 = 1_800_000_000_000;

const member = (/** @type {string} */ name, /** @type {any} */ more = {}) => ({ mark: `mark-${name}`, id: `m-${name.toLowerCase()}`, name, kind: "desktop", role: "own", works: true, until: null, blocked: false, ways: [{ url: "https://192.168.0.7:20343" }], by: [{ here: true }], brought: [], ...more });
/** One of the app's other machines, as it answers. @param {string} name */
const row = (name) => ({ id: `m-${name.toLowerCase()}`, name, on: true, models: false, full: false, kept: true, ready: true, words: null, agents: null });
/** Everything the details of the one picked say. @param {any} body */
const words = (body) => textOf(detailOf(body));

/**
 * The page over a Filament that knows `machines` as the person's.
 * @param {{ machines?: any[], group?: any, devices?: any[], app?: any, confirm?: boolean, why?: any, refuse?: string, state?: any }} o
 */
async function open(o = {}) {
  let machines = structuredClone(o.machines ?? []);
  /** @type {[string, string, any][]} */
  const calls = [];
  /** @type {any[]} */
  const asked = [];
  /** @type {((msg: any) => void)[]} */
  const hears = [];
  const seen = { unheard: 0 };
  const api = async (/** @type {string} */ path, /** @type {any} */ init = {}) => {
    const method = init.method || "GET";
    calls.push([method, path, init.body]);
    if (path === "/schema") return { config: {} };
    if (path === "/state") return { version: "9.9.9", machine: { id: "m-here", name: "Workstation" }, viewer: "local", device: null, config: {}, ...(o.state || {}) };
    if (path === "/remote/devices") return structuredClone({ devices: o.devices ?? [], pending: [] });
    if (method !== "GET" && o.refuse) throw Object.assign(new Error("refused"), { status: 409, body: { error: o.refuse } });
    if (path === "/group") return structuredClone({ machine: { id: "m-here", name: "Workstation" }, mark: "mark-here", machines, gone: [], ...(o.group || {}) });
    if (path === "/group/sync") return { machines };
    if (path === "/group/leave" && method === "POST") return void (machines = []), { machines };
    const block = /^\/group\/machines\/([^/]+)\/block$/.exec(path);
    if (block && method === "POST") {
      machines = machines.map((m) => (m.mark === block[1] ? { ...m, blocked: init.body.on } : m));
      return structuredClone({ machines });
    }
    const wake = /^\/group\/machines\/([^/]+)\/wake$/.exec(path);
    if (wake && method === "POST") {
      machines = machines.map((m) => (m.mark === wake[1] ? { ...m, waking: { at: T0 } } : m));
      return structuredClone({ machines });
    }
    const one = /^\/group\/machines\/([^/]+)$/.exec(path);
    if (one && method === "DELETE") {
      machines = machines.filter((m) => m.mark !== one[1] && !init.body.also.includes(m.mark));
      return structuredClone({ machines });
    }
    throw Object.assign(new Error(`no route ${method} ${path}`), { status: 404, body: { error: `no route ${path}` } });
  };
  const { body, toasts } = await openMachines({
    api,
    bus: (/** @type {(msg: any) => void} */ fn) => (hears.push(fn), () => void seen.unheard++),
    askRemove: async (/** @type {any} */ x) => (asked.push(x.name), o.why === undefined ? { lost: false, also: [] } : o.why),
    confirm: async (/** @type {any} */ q) => (asked.push(q), o.confirm ?? true),
    now: () => T0,
    app: o.app ?? null,
  });
  return {
    body, calls, toasts, asked, seen,
    /** The calls that change something. */
    moves: () => calls.filter(([m]) => m !== "GET"),
    /** The list as another window, or another machine, moved it. @param {any[]} list */
    async moved(list) {
      machines = structuredClone(list);
      for (const fn of hears) fn({ type: "group" });
      await settle();
    },
    /** @param {any} msg */
    say: (msg) => void hears.forEach((fn) => fn(msg)),
  };
}

test("the list has this computer first, then its groups in their order, each with who is in it; an empty one is left out", async () => {
  const p = await open({
    machines: [member("Build", { role: "rented", works: false }), member("Mac"), member("Phone", { kind: "phone", works: false, ways: [] })],
    app: { agentMachines: async () => ({ machines: [row("Work"), row("Mac")] }) },
    devices: [
      { id: "d-ff", name: "Firefox on Linux", scope: "full", kind: "browser", revokedAt: null },
      { id: "d-guest", name: "Filament app on Guest", scope: "full", kind: "browser", machine: "m-guest", revokedAt: null },
      { id: "d-cli", name: "filament on build-7", scope: "full", kind: "cli", revokedAt: null },
    ],
  });
  assert.deepEqual(groupsIn(p.body), [
    ["This computer", ["Workstation"]],
    ["Your machines", ["Mac", "Phone"]],
    ["Servers you rent", ["Build"]],
    ["Only in this window", ["Work"]],
    ["They open this one", ["Guest"]],
    ["Browsers and command lines", ["Firefox on Linux", "filament on build-7"]],
  ]);
  assert.deepEqual(groupsIn((await open({ machines: [member("Mac")] })).body), [["This computer", ["Workstation"]], ["Your machines", ["Mac"]]]);
});

test("each of the person's machines says what it is: one of theirs, or a server they rent; by which other machine it came, where this one did not add it; and why it did not answer", async () => {
  const p = await open({
    machines: [
      member("Mac"),
      member("Mini", { by: [{ mark: "mark-Mac", name: "Mac" }], last: { at: T0 - 120_000, answered: false, words: "the connection was refused" } }),
      member("Build", { role: "rented", works: false }),
    ],
  });
  const mac = await pick(p.body, "Mac");
  assert.match(headOf(p.body), / · One of your machines$/, "added here: nothing said of who added it");
  assert.deepEqual(banners(p.body), []);
  assert.ok(pressAt(mac, "Shut out here…") && pressAt(mac, "Remove…"));
  await pick(p.body, "Mini");
  assert.match(headOf(p.body), / · One of your machines, added by Mac$/);
  assert.deepEqual(banners(p.body), ["It did not answer 2 min ago: the connection was refused|Try again"]);
  await pick(p.body, "Build");
  assert.match(headOf(p.body), / · A server you rent$/);
  assert.equal(textOf(sectionOf(p.body, "On Workstation, Build may")), "It cannot open this computer: your machines open it, never the other way round.");
});

test("one that is asleep says since when, and Wake it asks it to, where one of theirs is on its network; whether it woke is said", async () => {
  const mac = member("Mac", { asleep: T0 - 3 * 3_600_000, wakes: true, last: { at: T0 - 60_000, answered: false, words: "no answer" } });
  const p = await open({ machines: [mac, member("Far", { asleep: T0 - 60_000 })] });
  await pick(p.body, "Far");
  assert.deepEqual(banners(p.body), ["It went to sleep 1 min ago.|Try again"], "none of theirs is on its network");
  const at = await pick(p.body, "Mac");
  assert.deepEqual(stateIn(p.body, "Mac"), ["Asleep · 3 h ago", "off"]);
  assert.deepEqual(banners(p.body), ["It went to sleep 3 h ago.|Try again|Wake it"]);
  await press(at, "Wake it");
  assert.deepEqual([p.moves().at(-1)?.[1], p.toasts.at(-1)?.[0]], ["/group/machines/mark-Mac/wake", "Mac was asked to wake"]);
  assert.deepEqual([stateIn(p.body, "Mac")[0], banners(p.body)], ["Waking…", ["Asked to wake: that can take a minute."]]);
  await p.moved([{ ...mac, waking: { at: T0 - 90_000, failed: true } }]);
  assert.match(banners(p.body).join(), /It was asked to wake, and did not\. .+\|Try again\|Wake it$/);
  await p.moved([member("Mac")]);
  assert.deepEqual(banners(p.body), []);
});

test("a machine whose bringer is no longer one of the person's says so, and Remove stands there", async () => {
  const p = await open({ machines: [member("Mac"), member("Stray", { by: [] })] });
  await pick(p.body, "Stray");
  assert.deepEqual(banners(p.body), ["It was added on a machine that is no longer one of yours. Remove it if you do not know it."]);
  await press(detailOf(p.body), "Remove…");
  assert.deepEqual(p.moves(), [["DELETE", "/group/machines/mark-Stray", { lost: false, also: [] }]]);
  assert.deepEqual(listed(p.body), ["Workstation", "Mac"]);
});

test("a phone among the person's machines says no agent works on it, and has no switch for one, here or there", async () => {
  const p = await open({
    machines: [member("Phone", { kind: "phone", works: false, ways: [] })],
    app: { agentMachines: async () => ({ machines: [] }) },
    devices: [{ id: "d-phone", name: "Phone", scope: "full", kind: "browser", machine: "m-phone", revokedAt: null }],
  });
  const el = await pick(p.body, "Phone");
  assert.match(headOf(p.body), / · Your phone$/);
  assert.match(textOf(sectionOf(p.body, "On Workstation, Phone may")), /^Everything you can on this computer\. No agent works on it, and none of its own works here\./);
  assert.equal(sectionOf(p.body, "On Phone, Workstation may"), null);
  assert.deepEqual(switchesIn(el), []);
});

test("a machine that is in no group has no Leave; where there are some, a view-only device is offered none either", async () => {
  assert.doesNotMatch(textOf((await open()).body), /Leave your machines/);
  assert.match(textOf((await open({ machines: [member("Mac")] })).body), /Leave your machines/);
  assert.doesNotMatch(textOf((await open({ machines: [member("Mac")], state: { viewer: "remote", device: { id: "d1", name: "Phone", scope: "view" } } })).body), /Leave your machines/);
});

test("Shut out here asks first and is said on the machine; let in again asks nothing; a No moves nothing", async () => {
  const p = await open({ machines: [member("Mac")] });
  await pick(p.body, "Mac");
  await press(p.body, "Shut out here…");
  assert.match(p.asked[0].title, /Shut Mac out of/);
  assert.deepEqual(p.moves(), [["POST", "/group/machines/mark-Mac/block", { on: true }]]);
  assert.deepEqual(stateIn(p.body, "Mac"), ["Shut out here", "warn"]);
  assert.deepEqual(banners(p.body), ["Shut out here: it opens nothing on this computer. Your other machines still let it in."]);
  await press(p.body, "Let it in again");
  assert.equal(p.asked.length, 1, "letting it in again asks nothing");
  assert.deepEqual(p.moves().at(-1), ["POST", "/group/machines/mark-Mac/block", { on: false }]);
  assert.doesNotMatch(words(p.body), /Shut out here: it opens nothing/);
  assert.notEqual(stateIn(p.body, "Mac")[0], "Shut out here");

  const no = await open({ machines: [member("Mac")], confirm: false });
  await pick(no.body, "Mac");
  await press(no.body, "Shut out here…");
  assert.deepEqual(no.moves(), []);
});

test("Remove asks why, and takes along what the person ticked, this computer picked then; let be, nothing goes; a refusal is said in its words and the machine stays", async () => {
  const machines = [member("Mac", { brought: [{ mark: "mark-Mini", name: "Mini" }] }), member("Mini", { by: [{ mark: "mark-Mac", name: "Mac" }] })];
  const p = await open({ machines, why: { lost: true, also: ["mark-Mini"] } });
  await press(await pick(p.body, "Mac"), "Remove…");
  assert.deepEqual(p.asked, ["Mac"]);
  assert.deepEqual(p.moves(), [["DELETE", "/group/machines/mark-Mac", { lost: true, also: ["mark-Mini"] }]]);
  assert.deepEqual([listed(p.body), detailOf(p.body).attrs["data-of"]], [["Workstation"], "here"]);
  assert.deepEqual(p.toasts.at(-1), ["Mac is removed from your machines", undefined]);

  const no = await open({ machines, why: null });
  await press(await pick(no.body, "Mac"), "Remove…");
  assert.deepEqual([no.moves(), listed(no.body)], [[], ["Workstation", "Mac", "Mini"]]);

  const refused = await open({ machines, refuse: "your key here is kept by the Filament app" });
  await press(await pick(refused.body, "Mac"), "Remove…");
  assert.match(refused.toasts.at(-1)?.[0] ?? "", /^Not removed: .*your key here is kept by the Filament app/);
  assert.ok(entryAt(refused.body, "Mac"));
});

test("Leave asks, then this machine and the others forget each other", async () => {
  const p = await open({ machines: [member("Mac")] });
  await press(p.body, "Leave your machines…");
  assert.equal(p.asked[0].title, "Leave your machines?");
  assert.deepEqual(p.moves(), [["POST", "/group/leave", {}]]);
  assert.deepEqual(listed(p.body), ["Workstation"]);
  assert.match(p.asked[0].description, /Mac is not reached now and would not hear it: leave once it is on, or remove this computer there too\./);
  const on = await open({ machines: [member("Mac", { last: { at: Date.now(), answered: true, words: "" } }), member("Mini")] });
  await press(on.body, "Leave your machines…");
  assert.doesNotMatch(on.asked[0].description, /not reached/, "the Mac hears it, and tells the Mini");
});

test("a machine added or removed on another of them is drawn as Filament says it; other news reads nothing again", async () => {
  const p = await open({ machines: [member("Mac")] });
  await p.moved([member("Mac"), member("Mini")]);
  assert.deepEqual(listed(p.body), ["Workstation", "Mac", "Mini"]);
  const before = p.calls.length;
  p.say({ type: "session" });
  await settle();
  assert.equal(p.calls.length, before);
  p.body.isConnected = false;
  p.say({ type: "group" });
  assert.deepEqual([p.seen.unheard, p.calls.length], [1, before], "a page left hears no more");
});

test("the one picked that goes leaves this computer picked; another that goes leaves it as it is", async () => {
  const p = await open({ machines: [member("Mac"), member("Mini"), member("Old")] });
  await pick(p.body, "Mini");
  await p.moved([member("Mac"), member("Mini")]);
  assert.equal(detailOf(p.body).attrs["data-of"], "m-mini", "still picked");
  assert.equal(entryAt(p.body, "Mini").attrs["aria-current"], "true");
  await p.moved([member("Mac")]);
  assert.equal(detailOf(p.body).attrs["data-of"], "here");
  assert.equal(entryAt(p.body, "Workstation").attrs["aria-current"], "true");
  assert.match(headOf(p.body), /^This computer · /);
});

test("in the desktop app: a machine this window alone opens has Add to your machines…, on the app's own sheet; one of theirs not in the window yet says why", async () => {
  /** @type {string[]} */
  const chosen = [];
  const app = {
    addMachine: () => {},
    agentMachines: async () => ({ machines: [row("Mac"), row("Work")] }),
    agentsOn: async () => null,
    chooseMachine: async (/** @type {string} */ id) => (chosen.push(id), { words: "Work does not answer: turn it on" }),
    missingMachines: async () => ({ "mark-Mini": "it does not answer" }),
  };
  const p = await open({ app, machines: [member("Mac"), member("Mini")] });
  assert.equal(pressAt(await pick(p.body, "Mac"), "Add to your machines…"), null);
  await pick(p.body, "Mini");
  assert.deepEqual(banners(p.body), ["Not in this window yet: it does not answer"]);
  assert.match(words(p.body), /it comes by itself once it answers/);
  assert.doesNotMatch(words(p.body), /Add a machine/, "it needs no second Add");
  const work = await pick(p.body, "Work");
  assert.match(headOf(p.body), / · Only this window opens it$/);
  assert.deepEqual(banners(p.body), ["Make it one of your machines, and every other one opens it too.|Add to your machines…"]);
  await press(work, "Add to your machines…");
  assert.deepEqual(chosen, ["m-work"]);
  assert.deepEqual(p.toasts.at(-1), ["Work does not answer: turn it on", "err"]);
  assert.deepEqual(listed((await open({ machines: [] })).body), ["Workstation"], "with no app here, no window's machine");
});

test("machinesOf: a member meets its own card by id, whichever of its app, its agents or the window's row is there; agents let in by its key are its", () => {
  const agents = { id: "d-agents", scope: "agent", name: "Filament agents on Mac", from: "Mac", machine: "m-mac", revokedAt: null };
  const app = { id: "d-app", scope: "full", kind: "desktop", name: "Filament app on Mac", machine: "m-mac", revokedAt: null };
  const both = machinesOf([app, agents], [{ id: "M-MAC", name: "Mac" }], [member("Mac")]);
  assert.equal(both.cards.length, 1);
  assert.deepEqual([both.cards[0].app?.id, both.cards[0].agents?.id, both.cards[0].row?.id, both.cards[0].yours?.mark], ["d-app", "d-agents", "M-MAC", "mark-Mac"]);
  const alone = machinesOf([agents], [], [member("Mac"), member("Mini")]);
  assert.deepEqual(alone.cards.map((c) => [c.name, !!c.agents, c.yours?.mark]), [["Mac", true, "mark-Mac"], ["Mini", false, "mark-Mini"]]);
  // Two machines of one name are two cards.
  const twins = machinesOf([], [], [member("Mac"), { ...member("Mac"), mark: "mark-2", id: "m-2" }]);
  assert.equal(twins.cards.length, 2);
});

test("a machine that has not said who it is has a card of its own, and is no other's", () => {
  const { cards } = machinesOf([{ id: "d1", name: "Filament app on Old", scope: "full", kind: "browser", revokedAt: null }], [], [member("Later", { id: "" })]);
  assert.deepEqual(cards.map((c) => [c.name, c.yours?.name ?? null]), [["Old", null], ["Later", "Later"]]);
});

test("where the others do not know this machine's key, or its list was lost, that is said, and what mends it; none is removed by it", async () => {
  /** @type {string[]} */
  const chosen = [];
  const app = { machines: async () => [], agentMachines: async () => ({ machines: [{ id: "m-mac", name: "Mac", routes: [] }] }), chooseMachine: async (/** @type {string} */ id) => void chosen.push(id), missingMachines: async () => ({}) };
  const it = await open({ machines: [member("Mac")], group: { strange: true }, app });
  assert.match(banners(it.body).join("\n"), /^Your other machines do not know the key this computer signs with now/);
  const mac = await pick(it.body, "Mac");
  assert.equal(pressAt(mac, "Remove…"), null);
  await press(mac, "Add again…");
  assert.deepEqual(chosen, ["m-mac"]);
  const lost = await open({ group: { unread: true } });
  assert.match(banners(lost.body).join("\n"), /^The list of your machines on this computer could not be read/);
});
