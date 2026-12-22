// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeH, buttonsOf, textOf } from "./helpers/fake-dom.js";
import { accountOrderDialog } from "../src/ui/harness/lib/account-order.js";

const settle = () => new Promise(r => setImmediate(r));
const first = { upstream: "work", model: null };
const other = { upstream: "open", model: "open/fast" };
const order = { rows: [first, other], then: "next", goOn: false, goBack: true, paid: {} };

async function open({ fail = false, alone = 0, start = order } = {}) {
  let sheet;
  const writes = [];
  const moves = [];
  const toasts = [];
  let value = structuredClone(start);
  const group = [{ agent: "codex", agentName: "Codex", label: "Work", upstream: "work", priority: { policy: { order: ["work"] } } }];
  accountOrderDialog(/** @type {any} */ (group), {
    h: /** @type {any} */ (fakeH),
    dialog: /** @type {any} */ ((d) => { sheet = d; return { close() {} }; }),
    toast: /** @type {any} */ ((...said) => { toasts.push(said); }),
    api: /** @type {any} */ (async (path, opts) => {
      if (path === "/models?all=1") return { models: [
        { id: "open/fast", upstream: "open", upstreamName: "Provider" },
        { id: "open/large", upstream: "open", upstreamName: "Provider" },
      ] };
      if (path === "/fallback-order/chats") {
        if (opts?.method === "POST") moves.push(opts.body);
        return opts?.method === "POST" ? { was: ["a", "b"], left: [] } : { alone };
      }
      assert.equal(path, "/fallback-order");
      if (opts?.method === "PUT") {
        writes.push(structuredClone(opts.body));
        assert.deepEqual(opts.body.was, value);
        if (fail) throw new Error("Another tab changed the order");
        value = structuredClone(opts.body.order);
      }
      return { order: structuredClone(value), rows: value.rows.map(r => ({ ...r, payment: { billing: r.model ? "metered" : "plan" } })) };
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
