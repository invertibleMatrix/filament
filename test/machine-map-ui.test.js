// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonsOf, fakeH, textOf } from "./helpers/fake-dom.js";
import { openMachineMap } from "../src/ui/harness/settings/machine-map.js";

const tick = () => new Promise((resolve) => setImmediate(resolve));
const full = { state: "online", access: "full", via: "lan", connectMs: 4, grants: [], models: 3, activity: { works: 2, needs: 1 } };
const data = {
  at: 1000, incomingKnown: true, here: { name: "Studio" },
  nodes: [
    { name: "Lab", id: "one", outgoing: full, incoming: [{ access: "expired", grants: ["agents"] }] },
    { name: "Lab", id: "two", outgoing: { ...full, via: "tailnet", grants: ["unasked", "codingAgents"] }, incoming: [] },
    { name: "Laptop", id: "three", outgoing: { state: "offline" }, incoming: [] },
    { name: "View", id: "four", outgoing: { state: "online", access: "view" }, incoming: [] },
    { name: "Linked", id: "five", outgoing: { ...full, grants: ["agents", "copies"] }, incoming: [] },
    { name: "Other", id: "six", outgoing: null, incoming: [{ access: "full", grants: [] }] },
  ],
};

/** @param {() => Promise<any>} [read] */
async function open(read = async () => data) {
  /** @type {string[]} */
  const calls = [];
  /** @type {any} */
  let body;
  const sheet = openMachineMap({
    read, h: fakeH, dialog: (o) => {
      body = o.body;
      return { el: body, close: () => o.onClose?.() };
    },
    allow: async (id) => {
      calls.push(id);
      return id !== "two" || calls.filter((x) => x === "two").length > 1;
    },
  });
  await tick();
  /** @param {string} label */
  const button = (label) => {
    const b = buttonsOf(body).find((x) => (x.attrs["aria-label"] || textOf(x)) === label);
    assert.ok(b, `${label} in ${textOf(body)}`);
    return b;
  };
  /** @type {any[]} */
  const boxes = [];
  /** @param {any} n */
  function walk(n) {
    if (n?.tag === "input") boxes.push(n);
    for (const k of n?.kids || []) walk(k);
  }
  walk(body);
  return { body, button, boxes, calls, sheet };
}

test("directions and grants stay separate, with no action for offline, view-only, linked or incoming-only machines", async () => {
  const { body, boxes, button, calls } = await open();
  assert.deepEqual(boxes.map((x) => x.attrs["aria-label"]), ["Select Lab (one) for agent access", "Select Lab (two) for agent access"]);
  const words = textOf(body);
  for (const term of ["LAN · 4 ms", "Tailnet", "To Lab · Full app access", "From Lab · App expired · Agents", "2 working · 1 waiting for you · 3 models", "Offline", "View only", "Incoming only", "Agents, Run on"]) assert.ok(words.includes(term), term);
  assert.equal(button("Review links").disabled, true);
  boxes[0].checked = true;
  boxes[0].dispatch("change");
  button("Review links (1)").dispatch("click");
  assert.ok(button("Allow agents on Lab (one)"));
  assert.doesNotMatch(textOf(body), /Lab \(two\)/);
  button("Back to map").dispatch("click");
  await tick();
  assert.equal(button("Review links").disabled, true);
  assert.deepEqual(calls, []);
});

test("reviewing multiple links lets each machine succeed or retry independently, with no duplicate press", async () => {
  const { body, boxes, button, calls } = await open();
  for (const box of boxes) { box.checked = true; box.dispatch("change"); }
  button("Review links (2)").dispatch("click");
  assert.deepEqual(calls, []);
  assert.match(textOf(body), /run commands as you/);
  assert.match(textOf(body), /Existing permissions · Without asking, Coding agents/);
  for (const id of ["one", "two"]) {
    const allow = button(`Allow agents on Lab (${id})`);
    allow.dispatch("click");
    assert.equal(button("Back to map").disabled, true);
    assert.equal(allow.attrs["aria-disabled"], "true");
    assert.ok(!allow.disabled, "the pending approval keeps keyboard focus");
    allow.dispatch("click");
  }
  await tick();
  assert.deepEqual(calls, ["one", "two"]);
  assert.ok(button("Allowed on Lab (one)").disabled);
  assert.equal(button("Back to map").disabled, false);
  assert.match(textOf(body), /Could not confirm/);
  button("Retry on Lab (two)").dispatch("click");
  await tick();
  assert.deepEqual(calls, ["one", "two", "two"]);
  assert.ok(button("Allowed on Lab (two)").disabled);
});

test("a failed read clears the old map and offers a retry, and closing a preview grants nothing", async () => {
  let n = 0;
  const { body, button, calls, sheet } = await open(async () => {
    if (++n === 2) throw new Error("private");
    return data;
  });
  button("Refresh").dispatch("click");
  await tick();
  assert.doesNotMatch(textOf(body), /Lab|private/);
  button("Retry").dispatch("click");
  await tick();
  assert.match(textOf(body), /Studio/);
  assert.deepEqual(calls, []);
  sheet.close();
  const fresh = await open();
  fresh.boxes[0].checked = true;
  fresh.boxes[0].dispatch("change");
  fresh.button("Review links (1)").dispatch("click");
  const press = fresh.button("Allow agents on Lab (one)");
  fresh.sheet.close();
  press.dispatch("click");
  assert.deepEqual(fresh.calls, []);
});
