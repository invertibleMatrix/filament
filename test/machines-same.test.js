// @ts-check
// "The same on your machines" on Settings › Machines, its second switch: settings, skills and saved agents. What stood
// differently before the machines met opens in place, each thing with what every machine has and whose is to stand;
// what could not be taken says why.
import assert from "node:assert/strict";
import { test } from "node:test";
import { textOf } from "./helpers/fake-dom.js";
import { byClass, detailOf, every, flip, openMachines, press, pressAt, rowAt, settle, subOf, unfold } from "./helpers/machines-page.js";

const NOW = Date.UTC(2026, 11, 26, 12);
const leaf = { type: "boolean", default: true, description: "" };
const WHAT = "How Filament and its agents behave, your skills and your saved agents";
const machine = (/** @type {string} */ name, /** @type {any} */ settings = { at: NOW, words: "", same: true }) => ({ mark: `mark-${name}`, id: name.toLowerCase(), name, role: "own", by: [{ here: true }], brought: [], last: { at: NOW, answered: true, words: "" }, settings });
const IDLE = { key: "set:sessions.idleWakeMinutes", kind: "setting", name: "sessions.idleWakeMinutes", here: "9", there: [{ mark: "mark-Mac", machine: "Mac", words: "30" }, { mark: "mark-Studio", machine: "Studio", words: "45" }] };
const SCOUT = { key: "agent:scout", kind: "agent", name: "@scout", here: "", there: [{ mark: "mark-Mac", machine: "Mac", words: "differs in its name" }] };
const SHARP = { key: "on:sharp", kind: "skill on", name: "sharp", here: "on", there: [{ mark: "mark-Mac", machine: "Mac", words: "off" }] };

/** The page over a Filament whose machines stand so. @param {{ yours?: any[], differs?: any[], left?: any[], held?: any[], confirm?: boolean, not?: any[], refuse?: string }} [o] */
async function open(o = {}) {
  /** @type {[string, string, any][]} */
  const calls = [];
  /** @type {any[]} */
  const asked = [];
  /** @type {((msg: any) => void)[]} */
  const hears = [];
  const now = { differs: structuredClone(o.differs ?? []) };
  const config = { server: { same: { settings: true } } };
  const api = async (/** @type {string} */ path, /** @type {any} */ init = {}) => {
    const method = init.method || "GET";
    calls.push([method, path, init.body]);
    if (path === "/schema") return { config: { server: { same: { settings: leaf } } } };
    if (path === "/state") return structuredClone({ machine: { name: "Workstation" }, viewer: "local", device: null, config });
    if (path === "/config/fields") return (config.server.same.settings = init.body.set["server.same.settings"]), { changes: ["server.same.settings"], values: init.body.set };
    if (path === "/remote/devices") return { devices: [], pending: [] };
    if (path === "/group") return structuredClone({ machines: o.yours ?? [machine("Mac"), machine("Studio")], settings: { kept: "", differs: now.differs.length, left: o.left ?? [], ...(o.held ? { held: o.held } : {}) } });
    if (path === "/group/differs" && method === "GET") return structuredClone({ differs: now.differs });
    if (path === "/group/differs") {
      if (o.refuse) throw Object.assign(new Error("no"), { status: 409, body: { error: o.refuse } });
      now.differs = now.differs.filter((d) => !init.body.keys.includes(d.key) || o.not?.some((x) => x.key === d.key));
      return structuredClone({ used: init.body.keys.length - (o.not?.length ?? 0), not: o.not ?? [], differs: now.differs });
    }
    if (path.startsWith("/remote/")) return {};
    throw new Error(`no route ${method} ${path}`);
  };
  const p = await openMachines({ api, app: null, now: () => NOW, bus: (/** @type {(msg: any) => void} */ fn) => (hears.push(fn), () => {}), confirm: async (/** @type {any} */ q) => (asked.push(q), o.confirm ?? true) });
  return { ...p, calls, asked, now, picks: () => calls.filter(([m, path]) => m === "POST" && path === "/group/differs").map((c) => c[2]),
    moved: async () => (hears.forEach((fn) => fn({ type: "group" })), await settle()) };
}
const at = (/** @type {any} */ p, /** @type {string} */ label) => rowAt(detailOf(p.body), label);
const texts = (/** @type {any} */ row) => every(row, (n) => n.tag === "button").map((n) => textOf(n));

test("settings, skills and agents are one switch, which says where they are the same", async () => {
  const p = await open();
  assert.equal(subOf(at(p, "Settings, skills and agents")), `${WHAT} · the same on Mac and Studio`);
  assert.ok(!textOf(detailOf(p.body)).includes("set differently"), "nothing differs, and nothing is said of it");
  await flip(p.body, "Settings, skills and agents");
  assert.deepEqual(p.calls.find(([m]) => m === "PATCH")?.[2].set, { "server.same.settings": false });
  assert.equal(subOf(at(p, "Settings, skills and agents")), `${WHAT}. Off: this computer keeps its own and hears none of the others'`);
  const old = await open({ yours: [machine("Mac", {}), { ...machine("Box"), settings: undefined, role: "rented" }] });
  assert.equal(subOf(at(old, "Settings, skills and agents")), `${WHAT} · Mac's Filament is older and shares none: update it`);
  assert.equal(at(await open({ yours: [] }), "Settings, skills and agents"), null);
});

test("what was set differently is read as it is opened, each thing with what every machine has; a pick is said and drawn as it stands", async () => {
  const p = await open({ differs: [IDLE, SCOUT, SHARP] });
  assert.ok(!p.calls.some(([, path]) => path === "/group/differs"), "not read before it is opened");
  await unfold(p.body, "3 were set differently");
  assert.equal(subOf(at(p, "Settings, skills and agents")), `${WHAT} · the same on Mac and Studio, but for the 3 below`);
  const lines = (/** @type {string} */ label) => byClass(at(p, label), "mch-whose")[0].kids.map(textOf).join(" ");
  assert.equal(lines("Idle wake minutes"), "This computer 9 Keep Mac 30 Use Studio 45 Use");
  assert.equal(lines("Agent @scout"), "This computer as it is here Keep Mac differs in its name Use");
  assert.equal(lines("Skill sharp in every chat"), "This computer on Keep Mac off Use");
  await press(at(p, "Idle wake minutes"), "Use Mac's: Idle wake minutes");
  await press(at(p, "Agent @scout"), "Keep");
  assert.deepEqual(p.picks(), [{ keys: [IDLE.key], from: "mark-Mac" }, { keys: [SCOUT.key], from: null }]);
  assert.deepEqual(p.toasts.map((/** @type {any[]} */ t) => t[0]), ["Idle wake minutes: Mac's on every machine", "Agent @scout: this computer's on every machine"]);
  assert.equal(at(p, "Idle wake minutes"), null);
  assert.ok(textOf(detailOf(p.body)).includes("1 was set differently"));
  assert.deepEqual(p.asked, [], "one thing asks nothing");
});

test("all of them at once is asked first, and takes from a machine only what it has", async () => {
  const p = await open({ differs: [IDLE, SCOUT, SHARP] });
  await unfold(p.body, "3 were set differently");
  const foot = () => byClass(detailOf(p.body), "mch-foot")[0];
  assert.deepEqual(texts(foot()), ["Keep this computer's", "Use Mac's", "Use Studio's"]);
  await press(foot(), "Use Studio's");
  assert.deepEqual([p.asked[0].title, p.picks()], ["Use Studio's for all 1?", [{ keys: [IDLE.key], from: "mark-Studio" }]]);
  await press(foot(), "Keep this computer's");
  assert.deepEqual(p.picks().at(-1), { keys: [SCOUT.key, SHARP.key], from: null });
  const no = await open({ differs: [IDLE, SCOUT], confirm: false });
  await unfold(no.body, "2 were set differently");
  await press(byClass(detailOf(no.body), "mch-foot")[0], "Use Mac's");
  assert.deepEqual(no.picks(), []);
});

test("picked or changed on another machine, the list is read again; what is refused or could not be taken says why", async () => {
  const p = await open({ differs: [IDLE, SCOUT] });
  await unfold(p.body, "2 were set differently");
  p.now.differs = [SCOUT];
  await p.moved();
  assert.deepEqual([at(p, "Idle wake minutes"), !!at(p, "Agent @scout")], [null, true]);
  const why = "it runs commands here: set it on this machine";
  const left = await open({ differs: [SCOUT], not: [{ key: SCOUT.key, why }], left: [{ name: "sharp", why: "a folder of that name is here", machine: "Mac" }] });
  await unfold(left.body, "1 was set differently");
  await press(at(left, "Agent @scout"), "Use");
  assert.deepEqual(left.toasts, [[`Not taken: ${why}`, "err"]]);
  assert.ok(pressAt(at(left, "Agent @scout"), "Keep"), "and it still differs");
  await unfold(left.body, "1 could not be taken");
  assert.ok(textOf(detailOf(left.body)).includes("sharp from Mac: a folder of that name is here"));
  const holds = await open({ held: [{ name: "calm", why: "the skill calm here has no SKILL.md" }] });
  assert.equal(subOf(at(holds, "Settings, skills and agents")), `${WHAT} · the same on Mac and Studio, but for the one below`);
  await unfold(holds.body, "1 stays on this computer");
  assert.ok(textOf(detailOf(holds.body)).includes("calm: the skill calm here has no SKILL.md"));
  const no = await open({ differs: [SCOUT], refuse: "that machine is none of yours here" });
  await unfold(no.body, "1 was set differently");
  await press(at(no, "Agent @scout"), "Use");
  assert.deepEqual(no.toasts, [["Not picked: that machine is none of yours here", "err"]]);
});
