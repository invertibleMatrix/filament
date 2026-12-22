// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonsOf, fakeH, textOf } from "./helpers/fake-dom.js";
import { every } from "./helpers/agents-page.js";
import { agoWords, machinePanel } from "../src/ui/harness/settings/machine-map.js";

const NOW = 1_800_000_000_000;
const card = (/** @type {string} */ key, /** @type {any} */ o = {}) => ({ key, name: key, app: null, agents: null, row: null, ...o });
const node = (/** @type {string} */ id, /** @type {any} */ outgoing) => ({ id, name: id, outgoing });

/** @param {any} [o] */
function panel(o = {}) {
  /** @type {any[]} */
  const calls = [];
  const say = (/** @type {string} */ what) => (/** @type {any[]} */ ...a) => void calls.push([what, ...a]);
  const el = machinePanel(/** @type {any} */ (fakeH), {
    here: "Workstation", cards: [], snapshot: null, selected: "", list: false, busy: false, now: () => NOW,
    layout: say("layout"), select: say("select"), refresh: say("refresh"), link: say("link"), change: say("change"), incoming: () => null, ...o,
  });
  const button = (/** @type {string} */ label) => {
    const b = buttonsOf(el).find((x) => (x.attrs["aria-label"] || textOf(x)) === label);
    assert.ok(b, `${label} in ${textOf(el)}`);
    return b;
  };
  const words = (/** @type {string} */ cls) => every(el, cls).map(textOf);
  return { el, calls, button, words };
}

test("each machine says how it is, and each line what the link lets either side do", () => {
  const p = panel({
    cards: [
      card("Laptop", { app: { lastSeenAt: NOW - 2 * 3_600_000 }, agents: { grants: { agents: true, models: false } } }),
      card("Studio", { row: { id: "Studio", ready: true, on: true } }),
      card("Old", { row: { id: "Old" }, app: { lastSeenAt: NOW - 90_000 } }),
      card("Mini", { row: { id: "Mini", full: true } }),
    ],
    snapshot: { at: NOW, here: { system: "win32", agents: ["Claude Code"], activity: { works: 2 } }, nodes: [
      node("Studio", { state: "online", access: "full", grants: ["codingAgents"], system: "darwin", agents: ["Codex", "Cursor"], activity: { works: 1, needs: 0 } }),
      node("Old", { state: "offline" }),
      node("Mini", { state: "online", access: "full", grants: ["full", "agents"], activity: { works: 0, needs: 1 } }),
      node("Viewed", { state: "online", access: "view", activity: { works: 0, needs: 0 } }),
    ] },
  });
  assert.deepEqual(p.words("mnet-node").map((w) => w.replace(/^.*?\|/, "")), [
    "Studio|Online · 1 running|macOS · Codex, Cursor|+",
    "Old|Offline · seen 1 min ago|+",
    "Mini|Online · 1 needs you|+",
    "Viewed|Online · idle|+",
    "Laptop|Last seen 2 h ago|+",
  ], "the machine that only connects in stands last");
  assert.match(p.words("mnet-local")[0], /Workstation\|This machine\|Windows · Claude Code · 2 chats running/);
  assert.deepEqual(p.words("mnet-pill"), ["Run chats · Coding agents", "Opens it here", "Full control", "View only", "connects in only"]);
  assert.deepEqual(every(p.el, "is-offline").map((n) => n.attrs["data-key"]), ["Old", "Laptop"]);
});

test("two machines of one name say their ids, on the map and in the list", () => {
  const p = panel({ cards: [card("aaaa-11111111", { name: "Lab", row: { id: "a" } }), card("bbbb-22222222", { name: "Lab", row: { id: "b" } })] });
  assert.ok(p.button("Inspect Lab · 11111111"));
  assert.ok(p.button("Inspect Lab · 22222222"));
  assert.match(p.words("mnet-row").join("\n"), /Lab · 11111111.*\n.*Lab · 22222222/);
});

test("the map and the list open one inspector; what the other machine lets this one do is set there", () => {
  const cards = [card("Studio", { row: { id: "Studio", ready: true } })];
  const snapshot = { nodes: [node("Studio", { state: "online", access: "full", grants: ["agents", "codingAgents"] })] };
  const p = panel({ cards, snapshot });
  for (const b of buttonsOf(p.el).filter((x) => x.attrs["data-pick"] === "Studio")) b.dispatch("click");
  assert.deepEqual(p.calls.splice(0), [["select", "Studio"], ["select", "Studio"]]);
  p.button("List").dispatch("click");
  assert.deepEqual(p.calls.splice(0), [["layout", true]]);

  const open = panel({ cards, snapshot, selected: "Studio" });
  const inspector = every(open.el, "mnet-inspector")[0];
  assert.match(textOf(inspector), /Workstation → Studio/);
  assert.match(textOf(inspector), /✓\|Run chats there · use its coding agents\|—\|Models and keys · without asking · full control/);
  open.button("Change on Studio").dispatch("click");
  assert.deepEqual(open.calls.splice(0), [["change", "Studio"]]);
  inspector.dispatch("keydown", { key: "Escape", stopPropagation() {} });
  assert.deepEqual(open.calls, [["select", ""]]);
});

test("what cannot be known or changed now says so", () => {
  const cards = [card("Studio", { row: { id: "Studio" } }), card("Laptop", { app: {} })];
  const snapshot = { nodes: [node("Studio", { state: "offline" })] };
  const off = panel({ cards, snapshot, selected: "Studio" });
  assert.match(textOf(every(off.el, "mnet-inspector")[0]), /Not known until Studio answers/);
  assert.ok("disabled" in off.button("Change on Studio").attrs);
  // (fails before: yes — a machine that signed this one out said "Sign in again" and gave no way to)
  /** @type {string[]} */
  const entered = [];
  const out = panel({ cards, snapshot: { nodes: [node("Studio", { state: "refused" })] }, selected: "Studio", enter: () => entered.push("code") });
  assert.match(textOf(every(out.el, "mnet-inspector")[0]), /Studio signed this machine out\. Make a code there, then enter it here\./);
  out.button("Pair again with Studio").dispatch("click");
  assert.deepEqual(entered, ["code"]);
  assert.ok(!textOf(out.el).includes("Change on Studio"));
  const incoming = panel({ cards, snapshot, selected: "Laptop" });
  assert.match(textOf(every(incoming.el, "mnet-inspector")[0]), /Nothing: this machine has no link to it/);
  assert.ok(!textOf(incoming.el).includes("Change on Laptop"));
});

test("a switch in the inspector is the caller's to write, and a link starts from +, L or a drop", () => {
  /** @type {any[]} */
  const set = [];
  const p = panel({ cards: [card("Studio", { row: { id: "Studio" }, app: {} })], selected: "Studio", incoming: () => ({
    lets: [{ id: "agents", label: "Run its chats here", name: "Run its chats here (Studio)", on: true, title: "t", onChange: (/** @type {boolean} */ on) => set.push(on) }], notes: [], unlink: null }) });
  p.button("Run its chats here (Studio)").dispatch("click");
  assert.deepEqual(set, [false]);
  p.button("Link Studio").dispatch("click");
  p.button("Inspect Studio").dispatch("keydown", { key: "L", preventDefault() {} });
  every(p.el, "mnet-node")[0].dispatch("drop", { preventDefault() {}, dataTransfer: { getData: () => "here" } });
  every(p.el, "mnet-local")[0].dispatch("drop", { preventDefault() {}, dataTransfer: { getData: () => "Studio" } });
  every(p.el, "mnet-local")[0].dispatch("drop", { preventDefault() {}, dataTransfer: { getData: () => "a stranger's drag" } });
  assert.deepEqual(p.calls, [["link", "Studio"], ["link", "Studio"], ["link", "Studio"], ["link", "Studio"]]);
  assert.ok(!textOf(panel({ link: undefined }).el).includes("Add"), "read from another machine: no link starts here");
});

test("alone, the page says so, and the tailnet's name stays hidden until shown", () => {
  /** @type {any[]} */
  const shown = [];
  const p = panel({ tailnet: { shown: false, name: "studio.tail1234.ts.net", toggle: () => shown.push(1) } });
  assert.match(textOf(p.el), /No other machine is linked yet\./);
  assert.doesNotMatch(textOf(p.el), /tail1234/);
  p.button("Show tailnet").dispatch("click");
  assert.equal(shown.length, 1);
  assert.match(textOf(panel({ tailnet: { shown: true, name: "studio.tail1234.ts.net", toggle() {} } }).el), /studio\.tail1234\.ts\.net/);
});

test("how long ago, in the largest unit that fits", () => {
  assert.deepEqual([30_000, 5 * 60_000, 3 * 3_600_000, 50 * 3_600_000].map(agoWords), ["just now", "5 min ago", "3 h ago", "2 days ago"]);
});
