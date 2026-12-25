// The person's machines on Settings › Remote access (one group of machines, 12-25): each on its card as one of theirs or
// a server they rent, by which other machine it came, and why it is not reached; Shut out here, let in again, Remove
// with why and what goes along, and Leave; in the desktop app, one that is not theirs yet has the way to make it so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeH, textOf } from "./helpers/fake-dom.js";
import { machinesOf, renderRemote } from "../src/ui/harness/settings/remote.js";

const T0 = 1_800_000_000_000;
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
/** A machine's card. @param {any} body @param {string} name */
const cardOf = (body, name) => every(body, (n) => hasClass(n, "rset-card") && every(n, (x) => hasClass(x, "rset-card-name") && textOf(x) === name).length > 0)[0] ?? null;
/** What the card says it is to the person. @param {any} card */
const yoursOf = (card) => every(card, (n) => n.attrs?.["data-yours"] !== undefined)[0] ?? null;
/** @param {any} el @param {string} act */
const press = (el, act) => every(el, (n) => n.attrs?.["data-act"] === act)[0] ?? null;

const member = (/** @type {string} */ name, /** @type {any} */ more = {}) => ({ mark: `mark-${name}`, id: `m-${name.toLowerCase()}`, name, kind: "desktop", role: "own", works: true, until: null, blocked: false, ways: [{ url: "https://192.168.0.7:20343" }], by: [{ here: true }], brought: [], ...more });

/**
 * The page over a Filament that knows `machines` as the person's.
 * @param {{ machines?: any[], group?: any, devices?: any[], app?: any, confirm?: boolean, why?: any, refuse?: string, state?: any }} o
 */
async function open(o = {}) {
  let machines = structuredClone(o.machines ?? []);
  /** @type {[string, string, any][]} */
  const calls = [];
  /** @type {[string, string | undefined][]} */
  const toasts = [];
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
    const one = /^\/group\/machines\/([^/]+)$/.exec(path);
    if (one && method === "DELETE") {
      machines = machines.filter((m) => m.mark !== one[1] && !init.body.also.includes(m.mark));
      return structuredClone({ machines });
    }
    throw Object.assign(new Error(`no route ${method} ${path}`), { status: 404, body: { error: `no route ${path}` } });
  };
  const body = /** @type {any} */ (fakeH("div", {}));
  renderRemote(body, { onToast: (/** @type {string} */ msg, /** @type {string | undefined} */ kind) => void toasts.push([msg, kind]) }, {
    h: fakeH,
    api,
    bus: (/** @type {(msg: any) => void} */ fn) => (hears.push(fn), () => void seen.unheard++),
    askRemove: async (/** @type {any} */ x) => (asked.push(x.name), o.why === undefined ? { lost: false, also: [] } : o.why),
    copy: async () => {},
    confirm: async (/** @type {any} */ q) => (asked.push(q), o.confirm ?? true),
    now: () => T0,
    every: () => () => {},
    go: () => {},
    app: o.app ?? null,
  });
  await settle();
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

test("each of the person's machines is on a card: one of theirs, or a server they rent; by which other machine it came, where this one did not add it; and why it did not answer", async () => {
  const p = await open({
    machines: [
      member("Mac"),
      member("Mini", { by: [{ mark: "mark-Mac", name: "Mac" }], last: { at: T0 - 120_000, answered: false, words: "the connection was refused" } }),
      member("Build", { role: "rented", works: false }),
    ],
  });
  assert.match(textOf(yoursOf(cardOf(p.body, "Mac"))), /^One of your machines\|Shut out here…\|Remove…$/, "added here: nothing said of who added it");
  const mini = textOf(yoursOf(cardOf(p.body, "Mini")));
  assert.match(mini, /One of your machines · by way of Mac/);
  assert.match(mini, /Did not answer 2 min ago: the connection was refused/);
  const build = cardOf(p.body, "Build");
  assert.match(textOf(yoursOf(build)), /A server you rent: your machines open it, it opens none/);
  assert.match(textOf(build), /Nothing: a server you rent opens none of your machines/);
});

test("a machine that is in no group has no Leave; where there are some, a view-only device is offered none either", async () => {
  assert.doesNotMatch(textOf((await open()).body), /Leave your machines/);
  assert.match(textOf((await open({ machines: [member("Mac")] })).body), /Leave your machines/);
  assert.doesNotMatch(textOf((await open({ machines: [member("Mac")], state: { viewer: "remote", device: { id: "d1", name: "Phone", scope: "view" } } })).body), /Leave your machines/);
});

test("Shut out here asks first and is said on the card; let in again asks nothing; a No moves nothing", async () => {
  const p = await open({ machines: [member("Mac")] });
  press(cardOf(p.body, "Mac"), "block").attrs.onclick();
  await settle();
  assert.match(p.asked[0].title, /Shut Mac out of/);
  assert.deepEqual(p.moves(), [["POST", "/group/machines/mark-Mac/block", { on: true }]]);
  assert.match(textOf(yoursOf(cardOf(p.body, "Mac"))), /Shut out here: it opens nothing on .+ Your other machines still let it in\.\|Let it in again/);
  press(cardOf(p.body, "Mac"), "block").attrs.onclick();
  await settle();
  assert.equal(p.asked.length, 1, "letting it in again asks nothing");
  assert.deepEqual(p.moves().at(-1), ["POST", "/group/machines/mark-Mac/block", { on: false }]);
  assert.doesNotMatch(textOf(cardOf(p.body, "Mac")), /Shut out here: it opens nothing/);

  const no = await open({ machines: [member("Mac")], confirm: false });
  press(cardOf(no.body, "Mac"), "block").attrs.onclick();
  await settle();
  assert.deepEqual(no.moves(), []);
});

test("Remove asks why, and takes along what the person ticked; let be, nothing goes; a refusal is said in its words and the card stays", async () => {
  const machines = [member("Mac", { brought: [{ mark: "mark-Mini", name: "Mini" }] }), member("Mini", { by: [{ mark: "mark-Mac", name: "Mac" }] })];
  const p = await open({ machines, why: { lost: true, also: ["mark-Mini"] } });
  press(cardOf(p.body, "Mac"), "remove").attrs.onclick();
  await settle();
  assert.deepEqual(p.asked, ["Mac"]);
  assert.deepEqual(p.moves(), [["DELETE", "/group/machines/mark-Mac", { lost: true, also: ["mark-Mini"] }]]);
  assert.deepEqual([cardOf(p.body, "Mac"), cardOf(p.body, "Mini")], [null, null]);
  assert.deepEqual(p.toasts.at(-1), ["Mac is removed from your machines", undefined]);

  const no = await open({ machines, why: null });
  press(cardOf(no.body, "Mac"), "remove").attrs.onclick();
  await settle();
  assert.deepEqual([no.moves(), !!cardOf(no.body, "Mac")], [[], true]);

  const refused = await open({ machines, refuse: "your key here is kept by the Filament app" });
  press(cardOf(refused.body, "Mac"), "remove").attrs.onclick();
  await settle();
  assert.match(refused.toasts.at(-1)?.[0] ?? "", /^Not removed: .*your key here is kept by the Filament app/);
  assert.ok(cardOf(refused.body, "Mac"));
});

test("Leave asks, then this machine and the others forget each other", async () => {
  const p = await open({ machines: [member("Mac")] });
  every(p.body, (n) => n.tag === "button" && textOf(n) === "Leave…")[0].attrs.onclick();
  await settle();
  assert.deepEqual(p.moves(), [["POST", "/group/leave", {}]]);
  assert.equal(cardOf(p.body, "Mac"), null);
});

test("a machine added or removed on another of them is drawn as Filament says it; other news reads nothing again", async () => {
  const p = await open({ machines: [member("Mac")] });
  await p.moved([member("Mac"), member("Mini")]);
  assert.ok(cardOf(p.body, "Mini"));
  const before = p.calls.length;
  p.say({ type: "session" });
  await settle();
  assert.equal(p.calls.length, before);
  p.body.isConnected = false;
  p.say({ type: "group" });
  assert.deepEqual([p.seen.unheard, p.calls.length], [1, before], "a page left hears no more");
});

test("in the desktop app: a machine this window alone opens has Add to your machines…, on the app's own sheet; one of theirs not in the window yet says why", async () => {
  /** @type {string[]} */
  const chosen = [];
  const row = (/** @type {string} */ name) => ({ id: `m-${name.toLowerCase()}`, name, on: true, models: false, full: false, kept: true, ready: true, words: null, agents: null });
  const app = {
    addMachine: () => {},
    agentMachines: async () => ({ machines: [row("Mac"), row("Work")] }),
    agentsOn: async () => null,
    chooseMachine: async (/** @type {string} */ id) => (chosen.push(id), { words: "Work does not answer: turn it on" }),
    missingMachines: async () => ({ "mark-Mini": "it does not answer" }),
  };
  const p = await open({ app, machines: [member("Mac"), member("Mini")] });
  assert.equal(press(cardOf(p.body, "Mac"), "choose"), null);
  const mini = textOf(cardOf(p.body, "Mini"));
  assert.match(mini, /Not in this window yet: it does not answer/);
  assert.match(mini, /it comes by itself once it answers/);
  assert.doesNotMatch(mini, /Add a machine…/, "it needs no second Add");
  const work = cardOf(p.body, "Work");
  assert.match(textOf(yoursOf(work)), /Not one of your machines\|This window opens it; your other machines do not\./);
  press(work, "choose").attrs.onclick();
  await settle();
  assert.deepEqual(chosen, ["m-work"]);
  assert.deepEqual(p.toasts.at(-1), ["Work does not answer: turn it on", "err"]);
  assert.equal(yoursOf(cardOf((await open({ machines: [] })).body, "Work")), null);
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
  await settle();
  const card = cardOf(it.body, "Mac");
  assert.equal(press(card, "remove"), null);
  assert.match(textOf(it.body), /Your other machines do not know the key this machine signs with now/);
  const again = press(card, "choose");
  assert.equal(textOf(again), "Add again…");
  await again.attrs.onclick();
  assert.deepEqual(chosen, ["m-mac"]);
  const lost = await open({ group: { unread: true } });
  await settle();
  assert.match(textOf(lost.body), /The list of your machines on this machine could not be read/);
});
