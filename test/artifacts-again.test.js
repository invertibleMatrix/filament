// @ts-check
// The artifacts a page shows once its events stream came back: one published or deleted while the stream was away is
// told then, as the stream would have told it.
import { test, after } from "node:test";
import assert from "node:assert/strict";

const g = /** @type {any} */ (globalThis);
const had = { fetch: g.fetch, EventSource: g.EventSource, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener };
g.EventSource = class { close() {} };
g.addEventListener = g.removeEventListener = () => {};
after(() => Object.assign(g, had));

test("what moved while the events stream was away is told as it comes back, and nothing else", async () => {
  const { artifactRecord, artifactsAgain, onPublished } = await import("../src/ui/harness/artifacts-live.js");
  const record = (/** @type {string} */ name, /** @type {number} */ versions) => ({ name, title: name, versions: Array.from({ length: versions }, (_, i) => ({ v: i + 1 })) });
  /** @type {Record<string, any>} */
  const kept = { same: record("same", 1), newer: record("newer", 1), gone: record("gone", 1) };
  g.fetch = async (/** @type {string} */ url) => {
    const a = kept[String(url).split("/").at(-1) ?? ""];
    const body = a ?? { error: "no artifact" };
    return new Response(JSON.stringify(body), { status: a ? 200 : 404, headers: { "content-type": "application/json" } });
  };
  /** @type {any[]} */
  const told = [];
  const off = onPublished((p) => told.push([p.name, p.v, p.change]));
  for (const name of Object.keys(kept)) await artifactRecord(name);
  kept.newer = record("newer", 2);
  delete kept.gone;
  await artifactsAgain();
  off();
  assert.deepEqual(told, [["newer", 2, ""], ["gone", 0, "deleted"]]);
  assert.equal((await artifactRecord("newer")).versions.length, 2);
});
