// @ts-check
// The chat page's talk with the website around it (src/ui/harness/lib/site-talk.js): with that website's window alone, at
// the origin the visit's ticket named, each standing told once as it moves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSiteTalk } from "../src/ui/harness/lib/site-talk.js";

const SITE = "https://site.example";
const frame = () => {
  /** @type {[any, string][]} */
  const told = [];
  /** @type {((e: any) => void)[]} */
  const hearing = [];
  const parent = { postMessage: (/** @type {any} */ m, /** @type {string} */ to) => told.push([m, to]) };
  return { told, parent, w: { parent, addEventListener: (/** @type {string} */ _t, /** @type {any} */ f) => hearing.push(f) }, say: (/** @type {any} */ e) => hearing.forEach((f) => f({ source: parent, origin: SITE, ...e })) };
};

test("only the website's own window, at its own origin, is heard", () => {
  const f = frame();
  /** @type {any[]} */
  const heard = [];
  createSiteTalk({ site: SITE, hears: { open: (m) => heard.push(m.chat) }, w: f.w });
  f.say({ data: { filament: 1, type: "open", chat: "h1" } });
  f.say({ data: { filament: 1, type: "open", chat: "h2" }, origin: "https://evil.example" });
  f.say({ data: { filament: 1, type: "open", chat: "h3" }, source: {} });
  f.say({ data: { type: "open", chat: "h4" } });
  f.say({ data: { filament: 1, type: "toString" } });
  f.say({ data: null });
  assert.deepEqual(heard, ["h1"]);
});

test("the website is told at its own origin, a standing again only as it moves", () => {
  const f = frame();
  const talk = createSiteTalk({ site: SITE, hears: {}, w: f.w });
  talk.says("turn", { chat: "h1", running: true });
  talk.says("turn", { chat: "h1", running: true });
  talk.says("turn", { chat: "h1", running: false });
  talk.tell("ticket-wanted", { view: "full" });
  talk.tell("ticket-wanted", { view: "full" });
  assert.deepEqual(f.told.map(([m, to]) => [m.filament, m.type, m.running, to]), [[1, "turn", true, SITE], [1, "turn", false, SITE], [1, "ticket-wanted", undefined, SITE], [1, "ticket-wanted", undefined, SITE]]);
});

test("a page opened in a window of its own tells nobody", () => {
  const f = frame();
  const w = /** @type {any} */ ({ addEventListener: () => assert.fail("hears nobody") });
  w.parent = w;
  const talk = createSiteTalk({ site: SITE, hears: {}, w });
  talk.tell("ready");
  assert.equal(talk.framed, false);
  assert.equal(createSiteTalk({ site: "", hears: {}, w: f.w }).framed, false, "nor one whose website is not known");
});
