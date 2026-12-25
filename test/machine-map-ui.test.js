// @ts-check
// Settings › Machines as a map, over the page's own reads: how each machine is and what each link lets, the same details
// a press on the map and on the list opens, what another machine lets this one do and where it is changed, and the ways
// a link starts from the map.
import { test } from "node:test";
import assert from "node:assert/strict";
import { textOf } from "./helpers/fake-dom.js";
import { banners, byClass, detailOf, entryAt, every, flip, headOf, isOn, isStill, listed, openMachines, pick, press, pressAt, rowAt, sectionOf, settle, stateIn, subOf, switchOf, unfold, unfoldThere } from "./helpers/machines-page.js";
import { agoWords } from "../src/ui/harness/settings/machine-words.js";

const NOW = 1_800_000_000_000;
/** A machine as the map's snapshot has it, by its name. @param {string} name @param {any} outgoing */
const node = (name, outgoing) => ({ id: name.toLowerCase(), name, outgoing });
/** One of the app's other machines, as it answers. @param {string} name @param {any} [o] */
const row = (name, o = {}) => ({ id: name.toLowerCase(), name, on: false, models: false, full: false, kept: false, ready: false, words: null, ...o });
/** A machine's app paired here, and its agents' device where it has `grants`. @param {string} name @param {any} [o] */
const paired = (name, { grants, ...o } = {}) => [
  { id: `d-${name}`, name: `Filament app on ${name}`, scope: "full", kind: "browser", machine: name.toLowerCase(), revokedAt: null, ...o },
  ...(grants ? [{ id: `a-${name}`, name: `Filament agents on ${name}`, scope: "agent", kind: "agents", of: `d-${name}`, from: name, grants, revokedAt: null }] : []),
];

/**
 * The page of Workstation in the desktop app, its machines and devices as given; `map`: shown as a map.
 * @param {{ rows?: any[], nodes?: any[], here?: any, devices?: any[], state?: any, schema?: any, tail?: any, map?: boolean }} [o]
 */
async function open(o = {}) {
  /** What the page asked the app, and wrote. @type {any[]} */
  const calls = [];
  let devices = structuredClone(o.devices || []);
  const api = async (/** @type {string} */ path, /** @type {any} */ init = {}) => {
    const method = init.method || "GET";
    if (method !== "GET") calls.push([method, path, init.body]);
    if (path === "/schema") return { config: o.schema || {} };
    if (path === "/state") return { version: "9.9.9", machine: { id: "m-here", name: "Workstation" }, viewer: "local", device: null, config: {}, ...(o.state || {}) };
    if (path === "/remote/devices") return { devices: structuredClone(devices), pending: [] };
    if (path === "/remote/tailscale" && o.tail) return structuredClone(o.tail);
    if (path === "/remote/pair" && method === "POST") return { id: "p1", code: "ABCD-EFGH", expiresAt: NOW + 300_000, links: [] };
    if (path === "/remote/pair?id=p1" && method === "DELETE") return {};
    const one = /^\/remote\/devices\/([^/]+)$/.exec(path);
    if (one && method === "PATCH") {
      devices = devices.map((d) => (d.id === one[1] ? { ...d, grants: { ...d.grants, ...init.body.grants } } : d));
      return { device: devices.find((d) => d.id === one[1]) };
    }
    throw Object.assign(new Error(`no route ${method} ${path}`), { status: 404, body: { error: `no route ${path}` } });
  };
  const p = await openMachines({
    api, now: () => NOW,
    app: {
      addMachine: () => void calls.push(["enter"]),
      machineMap: async () => ({ at: NOW, here: o.here ?? null, nodes: structuredClone(o.nodes || []) }),
      agentMachines: async () => ({ machines: structuredClone(o.rows || []) }),
      agentsOn: async () => null, agentsModels: async () => null, agentsFull: async () => null,
      openOn: async (/** @type {string} */ id, /** @type {string} */ route) => (calls.push(["open", id, route]), true),
    },
  });
  if (o.map) await press(p.body, "Map");
  return { ...p, calls, words: (/** @type {string} */ cls) => byClass(p.body, cls).map(textOf) };
}

test("each machine says how it is, and each line what the link lets either side do", async () => {
  const p = await open({
    map: true,
    devices: [...paired("Laptop", { lastSeenAt: NOW - 2 * 3_600_000, grants: { agents: true, models: false } }), ...paired("Old", { lastSeenAt: NOW - 90_000 })],
    rows: [row("Studio", { ready: true, on: true }), row("Old"), row("Mini", { full: true })],
    here: { system: "win32", agents: ["Claude Code"], activity: { works: 2 } },
    nodes: [
      node("Studio", { state: "online", access: "full", grants: ["codingAgents"], system: "darwin", agents: ["Codex", "Cursor"], activity: { works: 1, needs: 0 } }),
      node("Old", { state: "offline" }),
      node("Mini", { state: "online", access: "full", grants: ["full", "agents"], activity: { works: 0, needs: 1 } }),
      node("Viewed", { state: "online", access: "view", activity: { works: 0, needs: 0 } }),
    ],
  });
  assert.deepEqual(p.words("mnet-node"), [
    "Old|No answer · seen 1 min ago|+",
    "Studio|Online · 1 running|macOS · Codex, Cursor|+",
    "Mini|Online · 1 needs you|+",
    "Viewed|Online|+",
    "Laptop|Seen 2 h ago|+",
  ], "the machine that only connects in stands last");
  assert.match(p.words("mnet-local")[0], /^Workstation\|This computer\|Windows · Claude Code · 2 chats running/);
  // Each thing whole in a piece of its own, so that a long label breaks between two.
  assert.deepEqual(byClass(p.body, "mnet-pill").map((n) => every(n, (x) => x.tag === "span" && x !== n).map(textOf).join(" ")), ["Opens it here", "Run chats · Coding agents", "Full control", "View only", "Connects in only"]);
  assert.deepEqual(byClass(p.body, "is-offline").map((n) => n.attrs["data-key"]), ["old", "laptop"]);
  assert.deepEqual(["Old", "Studio", "Mini", "Viewed", "Laptop"].map((n) => stateIn(p.body, n)), [
    ["No answer · seen 1 min ago", "warn"], ["Online · 1 running", "up"], ["Online · 1 needs you", "up"], ["Online", "up"], ["Seen 2 h ago", "off"],
  ], "the list says the same");
});

test("two machines of one name say their ids, on the map and in the list", async () => {
  const p = await open({ map: true, rows: [row("Lab", { id: "aaaa-11111111" }), row("Lab", { id: "bbbb-22222222" })] });
  assert.ok(pressAt(p.body, "Open Lab · 11111111"));
  assert.ok(pressAt(p.body, "Open Lab · 22222222"));
  assert.deepEqual(listed(p.body), ["Workstation", "Lab · 11111111", "Lab · 22222222"]);
});

test("the map and the list open the same details; what the other machine lets this one do is said there, and what only it sets is changed there", async () => {
  const studio = { rows: [row("Studio", { ready: true, kept: true, on: true })], nodes: [node("Studio", { state: "online", access: "full", grants: ["agents", "codingAgents"] })] };
  const p = await open({ ...studio, map: true });
  await press(p.body, "Open Studio");
  assert.deepEqual([detailOf(p.body).attrs["data-of"], byClass(p.body, "mnet-stage").length], ["studio", 0], "a press on the map opens its details, the map put away");
  assert.equal(entryAt(p.body, "Studio").attrs["aria-current"], "true");
  await press(p.body, "Map");
  await press(p.body, "Open Workstation");
  assert.equal(detailOf(p.body).attrs["data-of"], "here", "this computer's too");
  await pick(p.body, "Studio");
  assert.equal(detailOf(p.body).attrs["data-of"], "studio");
  assert.equal(byClass(p.body, "mnet-stage").length, 0);
  await press(p.body, "Map");
  assert.equal(byClass(p.body, "mnet-stage").length, 1);
  await press(p.body, "List");
  assert.equal(byClass(p.body, "mnet-stage").length, 0);

  assert.ok(sectionOf(p.body, "On Workstation, Studio may"));
  assert.equal(textOf(sectionOf(p.body, "On Studio, Workstation may")), "Run chats, use its coding agents");
  const there = await unfoldThere(p.body, "Studio", "Workstation");
  assert.deepEqual(["Run my chats there (Studio)", "Use its models and keys (Studio)", "Full control there (Studio)"].map((n) => isOn(switchOf(there, n))), [true, false, false]);
  assert.equal(subOf(rowAt(there, "Set on Studio")), "Use its coding agents: yes · act without asking: no");
  await press(p.body, "Change on Studio");
  assert.deepEqual(p.calls, [["open", "studio", "#/settings/machines"]]);
});

test("what cannot be known or changed now says so", async () => {
  const devices = paired("Laptop");
  const off = await open({ rows: [row("Studio", { away: "quiet", words: "Studio does not answer." })], nodes: [node("Studio", { state: "offline" })], devices });
  await pick(off.body, "Studio");
  assert.match(textOf(sectionOf(off.body, "On Studio, Workstation may")), /^Not known until Studio answers/);
  assert.equal(pressAt(await unfoldThere(off.body, "Studio", "Workstation"), "Change on Studio"), null);

  const out = await open({ rows: [row("Studio", { words: "This app's sign-in on Studio is gone." })], nodes: [node("Studio", { state: "refused" })], devices });
  await pick(out.body, "Studio");
  assert.match(banners(out.body).join("\n"), /^This app's sign-in on Studio is gone\./, "in the app's own words: whether it was revoked there or ran out");
  await press(out.body, "Pair again with Studio");
  assert.deepEqual(out.calls, [["enter"]]);
  assert.equal(textOf(sectionOf(out.body, "On Studio, Workstation may")), "Nothing: it signed this computer out");
  assert.ok(!textOf(out.body).includes("Set on Studio"));

  await pick(off.body, "Laptop");
  assert.match(headOf(off.body), / · It opens this computer$/);
  assert.equal(sectionOf(off.body, "On Laptop, Workstation may"), null, "no link to it: nothing to say of what it lets");
  assert.ok(!textOf(off.body).includes("Set on Laptop"));
});

test("a switch in the details is written to this Filament, and a link starts from +, L or a drop", async () => {
  const p = await open({ map: true, rows: [row("Studio")], devices: paired("Studio", { grants: { agents: true } }) });
  /** The sheet a link starts on, by its title, and it closed again. */
  const sheet = async () => {
    await settle();
    const said = byClass(p.body, "mch-sheet-head").map((n) => textOf(n));
    if (said.length) await press(byClass(p.body, "mch-sheet")[0], "Close");
    return said;
  };
  await press(p.body, "Link Studio");
  assert.deepEqual(await sheet(), ["Link with Studio"]);
  assert.deepEqual(p.calls.splice(0), [["POST", "/remote/pair", { scope: "full" }], ["DELETE", "/remote/pair?id=p1", undefined]], "its code ends with it");
  pressAt(p.body, "Open Studio").dispatch("keydown", { key: "L" });
  assert.deepEqual(await sheet(), ["Link with Studio"]);
  byClass(p.body, "mnet-node")[0].dispatch("drop", { dataTransfer: { getData: () => "here" } });
  assert.deepEqual(await sheet(), ["Link with Studio"]);
  byClass(p.body, "mnet-local")[0].dispatch("drop", { dataTransfer: { getData: () => "studio" } });
  assert.deepEqual(await sheet(), ["Link with Studio"]);
  p.calls.length = 0;
  byClass(p.body, "mnet-local")[0].dispatch("drop", { dataTransfer: { getData: () => "a stranger's drag" } });
  assert.deepEqual([await sheet(), p.calls], [[], []]);

  await press(p.body, "Open Studio");
  await flip(p.body, "Run its chats here (Studio)");
  assert.deepEqual(p.calls, [["PATCH", "/remote/devices/a-Studio", { grants: { agents: false } }]]);

  const far = await open({ map: true, devices: paired("Studio"), state: { viewer: "remote", device: { id: "d9", name: "Laptop", scope: "full" } } });
  assert.ok(pressAt(far.body, "Open Studio"));
  assert.equal(pressAt(far.body, "Link Studio"), null, "read from another machine: no link starts here");
  assert.ok(isStill(pressAt(far.body, "Add a machine or a device")));
});

test("alone, the map says so, and the tailnet's name stays hidden until shown", async () => {
  const p = await open({
    schema: { server: { tailscale: { serve: { type: "boolean", default: false, description: "" }, trustOwnLogin: { type: "boolean", default: false, description: "" } } } },
    tail: { installed: true, running: true, name: "studio.tail1234.ts.net" },
  });
  await press(p.body, "Map");
  assert.match(textOf(byClass(p.body, "mch-map")[0]), /No other machine is linked yet\./);
  await press(p.body, "List");
  await unfold(p.body, "Over Tailscale");
  assert.doesNotMatch(textOf(p.body), /tail1234/);
  await press(p.body, "Show tailnet");
  assert.match(textOf(p.body), /studio\.tail1234\.ts\.net/);
  await press(p.body, "Hide tailnet");
  assert.doesNotMatch(textOf(p.body), /tail1234/);
});

test("how long ago, in the largest unit that fits", () => {
  assert.deepEqual([30_000, 5 * 60_000, 3 * 3_600_000, 50 * 3_600_000].map(agoWords), ["just now", "5 min ago", "3 h ago", "2 days ago"]);
});
