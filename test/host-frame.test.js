// @ts-check
// The chat page's talk with the website around it (src/ui/harness/lib/site-talk.js): with that website's window alone, at
// the origin the visit's ticket named, each standing told once as it moves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { whoWorks, createSiteTalk, picturesSent } from "../src/ui/harness/lib/site-talk.js";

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

test("who works: the chat's agent and each it gave work to, with the tool it uses, none while its model writes; nobody once both ended", () => {
  const calls = { order: ["a", "b"], tools: new Map([["a", { name: "read", args: "x.js" }], ["b", { name: "agent", card: { subject: "Fix the timer" }, args: { prompt: "…" } }]]) };
  const turn = { startedAt: 5, aligned: { byRound: new Map([[1, { order: ["z"], tools: new Map() }], [2, calls]]) } };
  const rows = [
    { status: "running", startedAt: 1, card: { tag: "builder", name: "Builder" }, exchanges: [{ startedAt: 1 }, { startedAt: 9 }], progress: { tool: { name: "edit", args: "game.html\nmore" } } },
    { status: "running", startedAt: 7, card: { tag: "artist", name: "Artist" }, exchanges: [], progress: null },
    { status: "running", startedAt: 8, card: { tag: "sound", name: "Sound" }, exchanges: [], progress: { tool: { name: "bash", args: "ls" }, call: { round: 2 } } },
    { status: "done", startedAt: 2, card: { tag: "qa", name: "QA" }, exchanges: [] },
  ];
  assert.deepEqual(whoWorks({ turn, tag: "lead", name: "Lead", rows }), [
    { agent: "lead", name: "Lead", main: true, tool: "agent", on: "Fix the timer", since: 5 },
    { agent: "builder", name: "Builder", tool: "edit", on: "game.html", since: 9 },
    { agent: "artist", name: "Artist", tool: null, on: "", since: 7 },
    { agent: "sound", name: "Sound", tool: null, on: "", since: 8 },
  ]);
  assert.deepEqual(whoWorks({ turn: { startedAt: 5 }, tag: null, name: "", rows: [] }), [{ agent: null, name: "", main: true, tool: null, on: "", since: 5 }]);
  assert.deepEqual(whoWorks({ turn: null, tag: "lead", name: "Lead", rows: rows.slice(3) }), []);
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

test("a message's pictures go to the website as bytes, its other files not", () => {
  const [one, ...more] = picturesSent([{ kind: "image", name: "fox.png", type: "image/png", data: btoa("fox") }, { kind: "text", name: "a.txt", text: "hi" }, { kind: "pdf", name: "b.pdf", data: "AA==" }]);
  assert.deepEqual([one.name, one.type, new TextDecoder().decode(one.bytes), more.length], ["fox.png", "image/png", "fox", 0]);
});
