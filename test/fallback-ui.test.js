// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeH, buttonsOf, textOf } from "./helpers/fake-dom.js";
import { accountOrderDialog } from "../src/ui/harness/lib/account-order.js";

const settle = () => new Promise(r => setImmediate(r));
const first = { upstream: "work", model: null };
const other = { upstream: "open", model: "open/fast" };
const order = { rows: [first, other], then: "next", goOn: false, goBack: true, paid: {} };

async function open(fail = false) {
  let sheet;
  const writes = [];
  let value = structuredClone(order);
  const group = [{ agent: "codex", agentName: "Codex", label: "Work", upstream: "work", priority: { policy: { order: ["work"] } } }];
  accountOrderDialog(/** @type {any} */ (group), {
    h: /** @type {any} */ (fakeH),
    dialog: /** @type {any} */ ((d) => { sheet = d; return { close() {} }; }),
    api: /** @type {any} */ (async (path, opts) => {
      if (path === "/models?all=1") return { models: [
        { id: "open/fast", upstream: "open", upstreamName: "Provider" },
        { id: "open/large", upstream: "open", upstreamName: "Provider" },
      ] };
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
  return { body, click, writes, current: () => /** @type {any} */ (sheet).body };
}

test("Fallback order saves a mixed list on each drop and undo restores the exact order and rules", async () => {
  const { body, click, writes } = await open();
  assert.match(textOf(body), /open\/fast/);
  await click("Move Work down");
  const moved = { ...order, rows: [other, first] };
  assert.deepEqual(writes, [{ was: order, order: moved }]);
  await click("Undo");
  assert.deepEqual(writes[1], { was: moved, order });
  assert.doesNotMatch(textOf(body), /Save order|Use automatic/);
});

test("a provider model added through the sheet becomes a new fallback without a grant", async () => {
  const { current, click, writes } = await open();
  await click("+ Add a fallback…");
  buttonsOf(current()).find(b => textOf(b) === "Providers").dispatch("click");
  const add = buttonsOf(current()).find(b => b.attrs["aria-label"] === "Add open/large");
  assert.ok(add);
  add.dispatch("click");
  await settle();
  assert.deepEqual(writes, [{ was: order, order: { ...order, rows: [...order.rows, { upstream: "open", model: "open/large" }] } }]);
});

test("a stale save keeps the proposed change visible and never overwrites the other tab", async () => {
  const { body, click, writes } = await open(true);
  await click("Move Work down");
  assert.match(textOf(body), /Another tab changed/);
  assert.equal(writes.length, 1);
  assert.ok(textOf(body).indexOf("open/fast") < textOf(body).indexOf("Work"));
  assert.ok(buttonsOf(body).some(b => textOf(b) === "Reload order"));
});
