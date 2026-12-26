// @ts-check
// What Filament comes to find the person about, in the app (the owner's of 12-26: the old console's banner gone with
// it): each alert said as it comes, a kind at most every few minutes, all standing until dismissed — one kind's alone or
// every page at once —; and memory's backups on Settings › Memory: one taken now, one put back after a question that says
// what it replaces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { alertGroups, alertStrip, createAlerts } from "../src/ui/harness/alerts.js";
import { backupWords, memoryBackups } from "../src/ui/harness/settings/memory-backups.js";
import { startApp } from "./helpers/app.js";
import { stubDocument } from "./helpers/dom-stub.js";

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};
const alert = (/** @type {string} */ id, /** @type {string} */ kind, text = `${id} happened`) => ({ id, kind, text, at: "2026-12-26T08:00:00Z" });

test("an alert is said as it comes, its kind quiet for a while after; the list holds each, grouped, until it is dismissed", async () => {
  const { restore } = stubDocument();
  try {
    /** @type {(m: any) => void} */
    let say = () => {};
    /** @type {any[]} */
    const [toasts, sent] = [[], []];
    let t = 0;
    const keeper = createAlerts({ bus: (fn) => ((say = fn), () => {}), toast: (...a) => void toasts.push(a), open: () => {}, now: () => t, api: async (path, o) => (sent.push([path, o?.body]), path === "/alerts" ? { alerts: [alert("a", "budget")] } : { ok: true }) });
    say({ type: "hello" });
    await settle();
    assert.equal(toasts.length, 0, "what stood before the page opened is not said again");
    const strip = /** @type {any} */ (alertStrip(keeper));
    const memory = /** @type {any} */ (alertStrip(keeper, { kind: "memory" }));
    say({ type: "alert", alert: alert("b", "failover") });
    say({ type: "alert", alert: alert("c", "failover") });
    assert.deepEqual(toasts.map((x) => x[0]), ["B happened"], "one of a kind, then its list");
    t += 6 * 60_000;
    say({ type: "alert", alert: alert("d", "failover") });
    assert.equal(toasts.length, 2);
    assert.deepEqual(alertGroups(keeper.list()).map((g) => [g.about, g.ids]), [["A backup answered", ["d", "c", "b"]], ["Spend", ["a"]]]);
    assert.equal(memory.children.length, 0);
    // A strip not on the page yet is drawn when the page shows it: drawn anew here.
    assert.match(alertStrip(keeper).textContent, /D happened.*and 2 like it before/);
    void strip;
    await keeper.dismiss(["b", "c", "d"]);
    assert.deepEqual(sent.at(-1), ["/alerts/ack", { ids: ["b", "c", "d"] }]);
    assert.deepEqual(keeper.list().map((a) => a.id), ["a"]);
    say({ type: "alerts-read", ids: null });
    assert.deepEqual(keeper.list(), []);
  } finally {
    restore();
  }
});

test("the server takes off the alerts named, or all of them, and says so to every page", async () => {
  const t = await startApp();
  try {
    /** @type {any[]} */
    const heard = [];
    t.app.events.subscribe("alerts", (/** @type {any} */ m) => void heard.push(m));
    const ack = (/** @type {any} */ body) => t.api("/api/alerts/ack", { method: "POST", body });
    assert.equal((await ack({ ids: ["x"] })).status, 200);
    assert.equal((await ack({})).status, 200);
    assert.deepEqual(heard, [{ type: "alerts-read", ids: ["x"] }, { type: "alerts-read", ids: null }]);
  } finally {
    await t.stop();
  }
});

test("memory's backups: said in words, one taken now, one put back only after a yes that says what it replaces", async () => {
  const { document: doc, restore } = stubDocument();
  try {
    assert.match(backupWords({}), /Name a backup folder/);
    assert.match(backupWords({ folder: "D:/b", destinationExists: false }), /is not there now/);
    /** @type {any[]} */
    const [sent, asks, toasts] = [[], [], []];
    let yes = false;
    const list = Array.from({ length: 7 }, (_, i) => ({ dir: `D:/b/${i}`, at: `2026-12-${20 - i}T03:00:00Z`, bytes: 1024 * 1024 * (i + 1), place: i === 1 ? "x" : "" }));
    const el = /** @type {any} */ (memoryBackups({ onToast: (w) => void toasts.push(w) }, {
      confirm: async (q) => (asks.push(q), yes),
      api: async (path, o) => (o && sent.push([path, o.body]), path === "/memory/backups" ? { folder: "D:/b", destinationExists: true, last: list[0], backups: list } : { bytes: 2048 }),
    }));
    doc.body.append(el);
    await settle();
    assert.equal(el.querySelectorAll(".mbk-row").length, 5);
    assert.match(el.querySelectorAll(".mbk-row")[1].textContent, /2\.0 MB · kept by Filament itself/);
    el.querySelector(".mbk-more").click();
    assert.equal(el.querySelectorAll(".mbk-row").length, 7);
    const press = async (/** @type {any} */ b) => (b.click(), await settle());
    await press(el.querySelectorAll(".mbk-row")[2].querySelector("button"));
    assert.deepEqual([sent.length, asks.length], [0, 1], "no yes, nothing done");
    assert.match(asks[0].description, /chats made since.*switch that off first/s);
    yes = true;
    await press(el.querySelectorAll(".mbk-row")[2].querySelector("button"));
    await press(el.querySelector(".nset-acts").querySelector("button"));
    assert.deepEqual(sent, [["/memory/restore", { dir: "D:/b/2" }], ["/memory/backup", {}]]);
    assert.match(toasts[1], /A backup was taken, 2 KB/);
  } finally {
    restore();
  }
});
