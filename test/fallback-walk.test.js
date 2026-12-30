// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { walkFallback } from "../src/core/fallback-order.js";
import { createFallbackPins } from "../src/app/sessions/fallback-pins.js";
import { createAccountPayments } from "../src/services/account-payments.js";

const current = { upstream: "work", model: "first" };
const spent = { ...current, reason: "Spent", until: 240 };
const next = { upstream: "other", model: "second", effort: "high" };
const paid = { upstream: "key", model: "third", paid: true };
const room = { ...current, at: 81 };

test("a paid turn holds one slot across rounds and summaries, and a late request loses it on revoke", () => {
  const row = { upstream: "api", model: "third" };
  const cfg = { upstreams: [{ id: "api", type: "anthropic", baseUrl: "https://example.invalid" }],
    routes: [{ match: "third", upstream: "api" }], sessions: { fallbackOrder: { rows: [row] } } };
  const config = () => cfg;
  const payments = createAccountPayments({ config: { get: config, onChange() {} },
    accounts: /** @type {any} */ ({ view: () => null, onChange() {} }), now: () => 20 });
  const pins = createFallbackPins({ config, payments, marker: () => ({ row }) });
  const turn = { "x-filament-chain": "chat" };
  const summary = { "x-filament-memory-for": "chat", "x-filament-memory-purpose": "compact" };
  assert.equal(pins.call(summary, "third")?.current(), false);
  const approve = () => payments.approve("api", { billing: "metered", until: 1000, uncapped: true });
  assert.ok(approve());
  const slot = pins.start("chat", row);
  assert.ok(slot?.current());
  assert.equal(pins.start("other", row)?.current(), false);
  const round = pins.call(turn, "third");
  assert.equal(round?.upstream, "api");
  round?.release();
  assert.ok(pins.call(summary, "third")?.current());
  assert.ok(pins.call(turn, "third")?.current());
  payments.revoke("api");
  assert.equal(round?.current(), false);
  slot?.release();
  assert.ok(approve());
  const after = pins.call(summary, "third");
  assert.ok(after?.current());
  after?.release();
  assert.equal(payments.view("api").busy, false);
});

// (fails before: yes — the review of 12-30: a chat on an order that skips a connection's paid use went on paying for it
// while another order's approval stood)
test("a paid turn holds no slot where the chat's own order skips that connection's paid use", () => {
  const row = { upstream: "api", model: "third" };
  const start = (/** @type {any} */ paid) => ({ upstreams: [{ id: "api", type: "anthropic", baseUrl: "https://example.invalid" }], routes: [{ match: "third", upstream: "api" }],
    sessions: { fallbackOrder: { rows: [row] }, fallbackPresets: [{ id: "night", name: "Night", rows: [row], paid }] } });
  /** @type {any} */
  let cfg = start({});
  const payments = createAccountPayments({ config: { get: () => cfg, onChange() {} }, accounts: /** @type {any} */ ({ view: () => null, onChange() {} }), now: () => 20 });
  const pins = createFallbackPins({ config: () => cfg, payments, marker: () => ({ row }), preset: (id) => (id === "late" ? "night" : null) });
  assert.ok(payments.approve("api", { billing: "metered", until: 1000, uncapped: true }));
  const pin = pins.start("late", row);
  assert.equal(pin?.current(), true);
  cfg = start({ api: "skip" });
  assert.equal(pin?.current(), false, "skipped meanwhile");
  pin?.release();
  assert.equal(pins.start("late", row)?.current(), false);
  const day = pins.start("day", row);
  assert.equal(day?.current(), true, "the order that asks still may");
  day?.release();
});

test("a setting saved in the middle of a turn leaves its connection; the connection changed or left out ends it", () => {
  const row = { upstream: "api", model: "third" };
  const start = () => ({ upstreams: [{ id: "api", type: "anthropic", baseUrl: "http://127.0.0.1:9" }],
    routes: [{ match: "third", upstream: "api" }], sessions: { fallbackOrder: { rows: [row] } }, coach: {} });
  /** @type {any} */
  let cfg = start();
  const payments = createAccountPayments({ config: { get: () => cfg, onChange() {} },
    accounts: /** @type {any} */ ({ view: () => null, onChange() {} }), now: () => 20 });
  const pins = createFallbackPins({ config: () => cfg, payments, marker: () => ({ row }) });
  const pin = pins.start("chat", row);
  cfg = { ...start(), coach: { seen: ["tip"] } };
  assert.equal(pin?.current(), true);
  assert.equal(pins.call({ "x-filament-chain": "chat" }, "third")?.current(), true);
  cfg = { ...start(), upstreams: [{ ...cfg.upstreams[0], baseUrl: "http://127.0.0.1:10" }] };
  assert.equal(pin?.current(), false);
  cfg = { ...start(), sessions: { fallbackOrder: { rows: [] } } };
  assert.equal(pin?.current(), false);
});

test("the order moves on evidence and only to a row it may use", () => {
  /** @type {[string, object, string, any][]} */
  const cases = [
    ["pin, card or special turn", { excluded: true }, "skip", null],
    ["working", { current }, "stay", current],
    ["an unknown current reading", { current: { ...spent, unknown: true } }, "hold", null],
    ["a known limit", {}, "move", next],
    ["a stale target", { rows: [{ ...current, unknown: true }, next] }, "move", next],
    ["no usable row", { rows: [spent, { ...next, unknown: true }] }, "hold", null],
    ["ask before moving", { then: "ask" }, "ask", next],
    ["unattended cannot answer", { then: "ask", unattended: true }, "hold", next],
    ["payment needed", { rows: [paid, next] }, "ask", paid],
    ["a running allowance", { rows: [{ ...paid, allowed: true }] }, "move", { ...paid, allowed: true }],
    ["an unattended turn passes over unapproved paid rows", { rows: [paid, next], unattended: true }, "move", next],
    ["paid but blocked", { rows: [{ ...paid, reason: "Skip" }, next] }, "move", next],
    ["allowance expired while on a paid row", { current: paid }, "ask", paid],
    ["no silent spend in a wake", { current: paid, unattended: true, rows: [] }, "hold", null],
  ];
  for (const [why, change, kind, row] of cases) {
    const decision = walkFallback({ current: spent, rows: [next], ...change });
    assert.equal(decision.kind, kind, why);
    assert.deepEqual(decision.row, row, why);
  }
});

test("return to the pick needs new room after the move, or its own API wall lifting", () => {
  const walk = (/** @type {object} */ change) => walkFallback({ current: next, rows: [], back: room, since: 80, ...change });
  assert.equal(walk({}).kind, "back");
  assert.equal(walk({ goBack: false }).kind, "stay");
  for (const back of [{ ...room, at: 80 }, { ...room, unknown: true }, { ...room, paid: true }, spent])
    assert.equal(walk({ back }).kind, "stay");
  assert.equal(walk({ back: current, lifted: true }).kind, "back");
  assert.equal(walk({ back: current, lifted: true, bounced: true }).kind, "stay");
  assert.equal(walk({ bounced: true }).kind, "back");
});
