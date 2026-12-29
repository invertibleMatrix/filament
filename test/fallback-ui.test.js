// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeH, buttonsOf, textOf } from "./helpers/fake-dom.js";
import { accountOrderDialog } from "../src/ui/harness/lib/account-order.js";
import { tuningChoices } from "../src/ui/harness/lib/fallback-model.js";

const settle = () => new Promise(r => setImmediate(r));
const first = { upstream: "work", model: null };
const other = { upstream: "open", model: "open/fast" };
const order = { rows: [first, other], then: "next", goOn: false, goBack: true, paid: {} };

async function open({ fail = false, alone = 0, presets = /** @type {any[]} */ ([]), start = order, families = /** @type {any[]} */ ([]), popover = /** @type {any} */ (undefined) } = {}) {
  let sheet;
  /** @type {any[]} */
  const writes = [];
  const moves = [];
  const toasts = [];
  let made = 0;
  let value = structuredClone(start);
  const group = [{ agent: "codex", agentName: "Codex", label: "Work", upstream: "work", priority: { policy: { order: ["work"] } } }];
  accountOrderDialog(/** @type {any} */ (group), {
    h: /** @type {any} */ (fakeH),
    dialog: /** @type {any} */ ((d) => { sheet = d; return { close() {} }; }),
    popover,
    toast: /** @type {any} */ ((...said) => { toasts.push(said); }),
    api: /** @type {any} */ (async (path, opts) => {
      if (path === "/models?all=1") return { models: [
        { id: "open/fast", upstream: "open", upstreamName: "Provider" },
        { id: "open/large", upstream: "open", upstreamName: "Provider" },
      ], families };
      if (path === "/fallback-order/chats") {
        if (opts?.method === "POST") moves.push(opts.body);
        return opts?.method === "POST" ? { was: ["a", "b"], left: [] } : { alone, presets: { night: 2 } };
      }
      assert.equal(path, "/fallback-order");
      if (opts?.method === "PUT") {
        writes.push(structuredClone(opts.body));
        assert.deepEqual(opts.body.was, opts.body.presets ? presets : value);
        if (fail) throw new Error("Another tab changed the order");
        if (opts.body.presets) presets = opts.body.presets.map((p) => ({ ...structuredClone(p), id: p.id ?? ["night", "night-2"][made++] }));
        else value = structuredClone(opts.body.order);
      }
      const rows = (of) => of.rows.map(r => ({ ...r, payment: { billing: r.model ? "metered" : "plan" } }));
      return { order: structuredClone(value), rows: rows(value), presets: structuredClone(presets), presetRows: Object.fromEntries(presets.map((p) => [p.id, rows(p)])) };
    }),
  });
  await settle();
  const body = /** @type {any} */ (sheet)?.body;
  const click = async (word) => {
    const b = buttonsOf(body).find(b => (b.attrs["aria-label"] || textOf(b)) === word);
    assert.ok(b, word);
    b.dispatch("click");
    await settle();
  };
  const undo = async (from = toasts.at(-1)) => {
    from[2].action.onClick();
    await settle();
  };
  return { body, click, writes, moves, toasts, undo, current: () => /** @type {any} */ (sheet).body };
}

test("Fallback order saves a mixed list on each drop and the toast's Undo restores the exact order and rules", async () => {
  const { body, click, writes, undo, toasts } = await open();
  assert.match(textOf(body), /\|Provider\|Provider · Fast\|/, "a row says its connection and its model");
  await click("Move down · Codex");
  const moved = { ...order, rows: [other, first] };
  assert.deepEqual(writes, [{ was: order, order: moved }]);
  assert.equal(toasts[0][0], "Order saved: Provider → Codex");
  await undo();
  assert.deepEqual(writes[1], { was: moved, order });
  assert.equal(toasts.at(-1)[0], "Change undone");
});

// (fails before: yes — an older toast's Undo put its order back over every change since)
test("Undo takes back its own change alone: with a later one saved, nothing is undone and it says so", async () => {
  const { click, writes, undo, toasts } = await open();
  await click("Move down · Codex");
  const older = toasts.at(-1);
  await click("Leave out · Codex");
  assert.equal(writes.length, 2);
  await undo(older);
  assert.equal(writes.length, 2, "no write");
  assert.deepEqual(toasts.at(-1), ["The order changed since, so nothing was undone.", "err"]);
});

test("a provider model added through the sheet becomes a new fallback without a grant", async () => {
  const { body, current, click, writes } = await open();
  await click("+ Add a fallback…");
  buttonsOf(current()).find(b => textOf(b) === "Providers").dispatch("click");
  const add = buttonsOf(current()).find(b => String(b.attrs["aria-label"]).startsWith("Add Provider"));
  assert.ok(add);
  add.dispatch("click");
  await settle();
  assert.deepEqual(writes, [{ was: order, order: { ...order, rows: [...order.rows, { upstream: "open", model: "open/large" }] } }]);
  assert.equal(body.querySelectorAll(".fb-row").length, 3);
});

// (the owner's of 12-30: a row on another provider names its model, effort and context window)
test("a row on a model of its own changes its model, effort and window in the sheet, saved once as the menu closes", async () => {
  /** @type {any} */
  let menu;
  const levels = { via: "setting", levels: ["low", "high", "xhigh"] };
  const families = ["fast", "large"].map((id) => ({ id: `open/${id}`, upstream: "open", kind: "model", name: id, effort: levels, window: { via: "setting", standard: 200_000, options: [200_000, 1_000_000] }, members: [{ id: `open/${id}` }] }));
  const { body, click, writes } = await open({ families, popover: (_, content, o) => { menu = { content, ...o }; return { close() {} }; } });
  assert.match(textOf(body), /Fast · the chat's effort/);
  await click("Model for Provider: Fast · the chat's effort");
  const press = (/** @type {string} */ word) => buttonsOf(menu.content).find((b) => textOf(b) === word).dispatch("click");
  press("Large");
  press("Extra high");
  press("1M");
  assert.equal(writes.length, 0, "nothing is saved while the menu is open");
  menu.onClose();
  await settle();
  assert.deepEqual(writes[0].order.rows, [first, { upstream: "open", model: "open/large", effort: "xhigh", window: 1_000_000 }]);
  await click("Model for Provider: Large · Extra high · 1M");
  press("The chat's own");
  menu.onClose();
  await settle();
  assert.deepEqual(writes[1].order.rows[1], { upstream: "open", model: "open/large", window: 1_000_000 }, "the effort is the chat's again");
  await click("Model for Provider: Large · the chat's effort · 1M");
  menu.onClose();
  assert.equal(writes.length, 2, "looked at and closed: nothing is written");
});

test("a model whose ids spell their effort has the row name another of its ids", () => {
  const families = [{ id: "g/large", upstream: "g", kind: "model", name: "large", effort: { via: "name", levels: ["low", "high"] }, members: [{ id: "g/large-low", effort: "low" }, { id: "g/large-high", effort: "high" }] }];
  const [effort, ...rest] = tuningChoices({ upstream: "g", model: "g/large-low" }, families);
  assert.deepEqual([effort.value, effort.options.map((x) => x.id), rest], ["low", ["low", "high"], []]);
  assert.deepEqual(effort.as("high"), { upstream: "g", model: "g/large-high" });
});

// (the owner's of 12-30: orders of their own under a name, one picked in the composer)
test("a preset is a copy of the order shown, changed, renamed and deleted on its own, each with its Undo", async () => {
  const { body, click, writes, toasts, undo } = await open();
  const field = () => body.querySelector(".fb-name-field");
  const type = async (/** @type {string} */ word, /** @type {string} */ press) => { field().value = word; await click(press); };
  await click("+ New preset");
  await type("Night", "Save");
  const night = { id: "night", name: "Night", rows: order.rows, then: "next", goBack: true, goOn: false, paid: {} };
  const { id: _, ...named } = night;
  assert.deepEqual(writes[0], { was: [], presets: [named] }, "Filament gives it its id");
  await click("Leave out · Codex");
  assert.deepEqual(writes[1], { was: [night], presets: [{ ...night, rows: [other] }] }, "the default order keeps its rows");
  await undo();
  assert.deepEqual(writes[2], { was: [{ ...night, rows: [other] }], presets: [night] });
  await click("Rename");
  await type("Late night", "Rename");
  assert.deepEqual(writes[3].presets, [{ ...night, name: "Late night" }], "its id stays, and its chats with it");
  await click("Default");
  assert.equal(body.querySelectorAll(".fb-does").length, 0, "the default order is neither renamed nor deleted");
  await click("+ New preset");
  await type("night", "Save");
  assert.deepEqual(writes[4].presets.map((/** @type {any} */ p) => p.name), ["Late night", "night"]);
  await click("Late night");
  await click("Delete · Late night");
  assert.deepEqual(writes[5].presets.map((/** @type {any} */ p) => p.id), ["night-2"]);
  assert.equal(toasts.at(-1)[0], "Late night deleted · 2 chats use the default order now");
  await undo();
  assert.deepEqual(writes[6].presets.map((/** @type {any} */ p) => p.id), ["night", "night-2"]);
});

test("a stale save keeps the proposed change visible and never overwrites the other tab", async () => {
  const { body, click, writes } = await open({ fail: true });
  await click("Move down · Codex");
  assert.match(textOf(body), /Another tab changed/);
  assert.equal(writes.length, 1);
  assert.match(textOf(body.querySelectorAll(".fb-row")[0]), /Provider/);
  assert.ok(buttonsOf(body).some(b => textOf(b) === "Reload order"));
});

test("chats on one account alone go back on the order in one press, and Undo pins them again", async () => {
  const { body, click, moves, undo } = await open({ alone: 2 });
  assert.match(textOf(body), /2 chats run on one account alone\|, so they won't fall back\./);
  await click("Use the order in them");
  assert.deepEqual(moves, [{ all: true }]);
  assert.doesNotMatch(textOf(body), /on one account alone/);
  await undo();
  assert.deepEqual(moves[1], { chats: ["a", "b"] });
  assert.match(textOf(body), /2 chats run on one account alone/);
});

// (fails before: yes — the sheet drew nothing but an error)
test("a row whose login is gone still shows, and can be left out", async () => {
  const start = { ...order, rows: [first, { upstream: "gone", model: null }] };
  const { body, click, writes } = await open({ start });
  assert.match(textOf(body.querySelectorAll(".fb-row")[1]), /gone.*Not connected/);
  await click("Leave out · gone");
  assert.deepEqual(writes, [{ was: start, order: { ...order, rows: [first] } }]);
});
