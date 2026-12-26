// @ts-check
// Where memory's engine stands, on the pages (HarnessV3-AtHome AH-D2): the shared words, `followEngine` keeping the
// state off an app's events fan-out. DOM-free, on a hand-run timer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { engineProgress, engineMissing, followEngine, installWords, otherEngine, uninstallWords, WITHOUT_ENGINE } from "../src/ui/lib/engine.js";

const settle = () => new Promise((r) => setImmediate(r));

// (fails before: no — written after the words; the mutation pass proves it bites)
test("the engine's words: an install by where it takes its packages from, a missing engine and why, and whether an Install can bring it", () => {
  assert.deepEqual(engineProgress({ state: "installing", percent: 39.6, source: "bundle", auto: true }), {
    percent: 40,
    sub: "getting ready — 40%",
    line: "Memory is getting ready — 40%: installing its engine from the copy that came with Filament",
    meanwhile: `Until it's ready, ${WITHOUT_ENGINE}.`,
  });
  assert.equal(engineProgress({ state: "installing", percent: 140, source: "bundle" })?.line, "Memory is getting ready — 100%: installing its engine from the copy that came with Filament", "never past 100");
  assert.equal(engineProgress({ state: "installing", percent: "x", source: null })?.line, "Memory is getting ready — 0%: installing its engine");
  for (const now of [{ state: "ready", source: "bundle" }, { state: "missing", error: null }, { state: "off" }, null, undefined]) assert.equal(engineProgress(now), null, JSON.stringify(now));
  assert.deepEqual(engineMissing({ state: "missing", error: null }), { short: "its engine isn't installed", note: `Its engine isn't installed, so ${WITHOUT_ENGINE}.`, failed: false, installable: true });
  assert.deepEqual(engineMissing({ state: "missing", error: "no network" }), { short: "its engine didn't install", note: `Its engine didn't install (no network), so ${WITHOUT_ENGINE}.`, failed: true, installable: true });
  // (fails before: yes — the second Hunter's find: a missing engine always offered Install, a bundle here or not)
  const why = "this Filament has no memory engine bundle for win32-x64 in C:\\f: reinstall Filament, or in a checkout build it with npm run engine:bundle";
  assert.deepEqual(engineMissing({ state: "missing", error: null, why }), { short: "it has no engine", note: `Its engine isn't installed, and can't be: ${why}. Meanwhile ${WITHOUT_ENGINE}.`, failed: false, installable: false });
  assert.equal(engineMissing({ state: "installing", percent: 3 }), null);
  assert.equal(engineMissing(null), null);
});

// (fails before: yes — the Memory page said every install downloads, and an Uninstall never said the engine comes back;
// then that one without a bundle downloads, which none does now)
test("the Memory page's Install and Uninstall words: the copy that came with Filament, or why there is none; whether it comes back by itself; another engine than this Filament's", () => {
  const why = "this Filament has no memory engine bundle for win32-x64 in C:\\f: reinstall Filament, or in a checkout build it with npm run engine:bundle";
  assert.equal(installWords({ ready: false, why }), `There is nothing to install it from: ${why}.`);
  assert.equal(installWords(undefined), "There is nothing to install it from: this Filament came without its memory engine.", "a status that says nothing of a bundle");
  assert.equal(installWords({ ready: true, why: null }), "Installing copies uv, a private Python 3.12, Mnemosyne and a 65 MB embedding model into the engine folder from the copy that came with Filament, offline: about 500 MB.");
  assert.equal(otherEngine({ installed: true, bundle: { ready: true, current: false } }), true);
  for (const e of [{ installed: true, bundle: { ready: true, current: true } }, { installed: true, bundle: { ready: false, current: false } }, { installed: false, bundle: { ready: true, current: false } }, { installed: true }, null])
    assert.equal(otherEngine(e), false, JSON.stringify(e));
  assert.equal(uninstallWords({ again: true }), "Remove the engine folder (uv, Python, the Mnemosyne package and the embedding model)? Your memory folder with the archive and the Mnemosyne database is kept. With memory on, Filament installs the engine again by itself when it next starts; Install brings it back now.");
  assert.equal(uninstallWords({ again: false }), "Remove the engine folder (uv, Python, the Mnemosyne package and the embedding model)? Your memory folder with the archive and the Mnemosyne database is kept; Install brings the engine back.");
  // (fails before: yes — the second Hunter's find: with no bundle here it promised an Install that nothing can make)
  assert.equal(uninstallWords({ again: true, bundled: false }), "Remove the engine folder (uv, Python, the Mnemosyne package and the embedding model)? Your memory folder with the archive and the Mnemosyne database is kept, but this Filament came without its engine, so nothing here can install it again: reinstall Filament, or in a checkout build it with npm run engine:bundle (about 500 MB to download).");
});

// (fails before: no — written after followEngine; the mutation pass proves it bites)
test("followEngine: read on each hello, kept by the engine messages, and a read older than a message is dropped", async () => {
  /** @type {((msg: any) => void)[]} */
  const subs = [];
  let undone = 0;
  const subscribe = (/** @type {(msg: any) => void} */ fn) => { subs.push(fn); return () => { undone++; }; };
  const hand = (/** @type {any} */ msg) => { for (const fn of subs) fn(msg); };
  /** @type {{ resolve: (v: any) => void, reject: (e: any) => void }[]} */
  const reads = [];
  /** @type {any[]} */
  const said = [];
  const off = followEngine(subscribe, { read: () => new Promise((resolve, reject) => reads.push({ resolve, reject })), onSaid: (now) => said.push(now) });
  assert.equal(reads.length, 0, "nothing read before the stream says hello");
  hand({ type: "hello", version: "x" });
  assert.equal(reads.length, 1);
  reads[0].resolve({ state: "installing", percent: 0, source: null, auto: true });
  await settle();
  assert.deepEqual(said, [{ state: "installing", percent: 0, source: null, auto: true }]);
  hand({ type: "engine", engine: { state: "installing", percent: 15, source: "bundle", auto: true } });
  assert.equal(said.length, 2);
  // A reconnect's read that a message overtakes: the message is newer.
  hand({ type: "hello" });
  hand({ type: "engine", engine: { state: "ready", source: "bundle" } });
  reads[1].resolve({ state: "installing", percent: 15, source: "bundle", auto: true });
  await settle();
  assert.deepEqual(said.at(-1), { state: "ready", source: "bundle" });
  assert.equal(said.length, 3, "the older read is dropped");
  // A read that fails says nothing; other messages and an engine message without its state are not the engine's.
  hand({ type: "hello" });
  reads[2].reject(new Error("offline"));
  hand({ type: "claims", last: "1" });
  hand({ type: "engine" });
  await settle();
  assert.equal(said.length, 3);
  off();
  assert.equal(undone, 1, "the undo is the subscription's");
});

