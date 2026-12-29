// @ts-check
// Another machine's rows in this computer's Now (src/ui/harness/now-list.js, the remote desk of 11-22): one that asks you
// shows it by its row's mark alone, as a chat here does — nothing is answered in the left bar (the owner's of 12-23) —,
// and one whose changes wait on its machine carries its Bring back under its row.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fakeH, fakeDrawIn } from "./helpers/fake-dom.js";
import { createNow } from "../src/ui/harness/now-list.js";
import { deskLed, readDesk } from "../src/ui/harness/lib/desk.js";
import { deskGroups } from "../src/ui/rules/now.js";

const mk = /** @type {any} */ (fakeH);

/** Every node under `el` carrying class `c`. @param {any} el @param {string} c @returns {any[]} */
const every = (el, c) => {
  /** @type {any[]} */
  const out = [];
  /** @param {any} n */
  const walk = (n) => {
    for (const k of n?.kids || []) {
      if (!k || typeof k !== "object") continue;
      if (String(k.attrs?.class || "").split(/\s+/).includes(c)) out.push(k);
      walk(k);
    }
  };
  walk(el);
  return out;
};

describe("another machine's rows in the left bar's Now", () => {
  // (fails before: yes — the owner's of 12-23: its question stood under its row, with a button per answer and a box)
  test("one that asks you stands in Needs you by its row alone, a thread's or an agent's by its line, each marked as here; a press opens it there", async () => {
    const asks = (/** @type {Record<string, any>} */ o) => ({ key: `chat:${o.chain}`, thread: null, group: "needs", title: "Asks", fact: "asks: May I run this command?", tone: "asks", tile: "needs", at: 5, ...o });
    const chat = (/** @type {Record<string, any>} */ o) => ({ title: "A chat", project: "shop", when: 5, ...o });
    const d = readDesk({
      here: { id: "m-here", name: "Desk" },
      machines: [{
        id: "m-studio", name: "Studio", color: "teal", icon: "server", status: "online", flags: ["ask-events"],
        rows: { needs: [asks({ chain: "s1", at: 9 }), asks({ chain: "t1" }), asks({ chain: "t2", key: "thread:sa_1", thread: "sa_1", agent: "Builder" })], works: [], done: [] },
        recent: [chat({ chain: "s1", title: "Deploy" }), chat({ chain: "lead", title: "Ship it" }), chat({ chain: "t1", title: "Gate", threadOf: "lead" }), chat({ chain: "t2", title: "Sheet", threadOf: "lead" })],
      }],
    });
    /** @type {any[]} */
    const openedThere = [];
    const now = createNow({
      h: mk, drawIn: fakeDrawIn, call: /** @type {any} */ (async () => ({ events: [] })),
      chats: () => null, unread: () => new Set(), holders: () => new Map(), onOpen: () => assert.fail("no chat of this computer's"), onSeen: () => {},
      place: true,
      more: () => deskLed(deskGroups(d), d), onOpenMore: (r) => void openedThere.push(r.there),
      backCards: () => [], backKey: () => "",
    });
    await now.update(/** @type {any} */ ([]));
    const rows = every(now.el, "now-row");
    assert.deepEqual(rows.map((r) => [r.attrs["data-key"], /\bis-needs\b/.test(r.attrs.class)]), [["m:m-studio/chat:s1", true], ["m:m-studio/chat:lead", true]]);
    assert.deepEqual(every(now.el, "now-threads")[0].kids.map((/** @type {any} */ k) => k.attrs["data-key"]), ["m:m-studio/chat:t1", "m:m-studio/chat:t2", "line:m:m-studio/thread:sa_1"]);
    /** Every field of the list, by its tag: what a bar with an answer box would hold. @param {any} n @returns {string[]} */
    const fields = (n) => [...(["input", "textarea"].includes(String(n?.tag || "").toLowerCase()) ? [n.tag] : []), ...(n?.kids || []).filter((/** @type {any} */ k) => k && typeof k === "object").flatMap(fields)];
    assert.deepEqual(fields(now.el), [], "no box to answer in");
    rows[0].dispatch("click");
    every(now.el, "now-thread")[0].dispatch("click");
    every(now.el, "is-sub")[0].dispatch("click");
    assert.deepEqual(openedThere, [{ chain: "s1", thread: null }, { chain: "t1", thread: null }, { chain: "t2", thread: "sa_1" }]);
  });

  // (fails before: yes — the second read of the phone's left bar, 12-29: the flow's ask and its chat had one key, and a
  // come-back's time and what a lead waits on were dropped on the way)
  test("a flow that asks stands beside its chat at work; a come-back says how long until it, and a lead what it waits on", async () => {
    const at = Date.now();
    const row = (/** @type {Record<string, any>} */ o) => ({ key: `chat:${o.chain}`, thread: null, project: "shop", tone: "", at, under: [], ...o });
    const d = readDesk({
      here: { id: "m-here", name: "Desk" },
      machines: [{
        id: "m-studio", name: "Studio", color: "teal", icon: "server", status: "online", flags: [],
        rows: {
          needs: [row({ chain: "s1", key: "flow:f1", title: "Deploy", fact: "Review the plan", tone: "asks" })],
          works: [row({ chain: "s1", title: "Deploy", fact: "step 3" }), row({ chain: "s2", title: "Watch", fact: "comes back at 14:32", due: { at: at + 18 * 60_000, note: "look again" } }), row({ chain: "lead", title: "Ship it", fact: "waiting for 1 thread", waitsOn: { threads: 1, fact: "" } }), row({ chain: "t1", title: "Gate", fact: "step 9" })],
        },
        recent: [{ chain: "s1", title: "Deploy", when: at }, { chain: "s2", title: "Watch", when: at }, { chain: "lead", title: "Ship it", when: at }, { chain: "t1", title: "Gate", when: at, threadOf: "lead" }],
      }],
    });
    const now = createNow({
      h: mk, drawIn: fakeDrawIn, call: /** @type {any} */ (async () => ({ events: [] })),
      chats: () => null, unread: () => new Set(), holders: () => new Map(), onOpen: () => {}, onSeen: () => {},
      place: true,
      more: () => deskLed(deskGroups(d), d), onOpenMore: () => {}, backCards: () => [], backKey: () => "",
    });
    await now.update(/** @type {any} */ ([]));
    const text = (/** @type {any} */ n) => (typeof n === "string" ? n : (n?.kids || []).map(text).join(""));
    const said = Object.fromEntries(every(now.el, "now-row").map((r) => [r.attrs["data-key"], [every(r, "now-fact"), every(r, "now-age")].map(([n]) => text(n))]));
    assert.deepEqual(said, { "m:m-studio/flow:f1": ["Review the plan", "now"], "m:m-studio/chat:s1": ["step 3", "now"], "m:m-studio/chat:s2": ["comes back at 14:32", "in 18m"], "m:m-studio/chat:lead": ["1 thread · waits on 1", "now"] });
  });

  // (fails before: yes — the review of s2d: a Run on chat whose turn ended cleanly stands in Done, which asked for no
  // cards, so its Bring back card showed nowhere in Now)
  test("another machine's row in Done carries its cards too: a Run on chat's Bring back under it", async () => {
    const d = readDesk({
      here: { id: "m-here", name: "Desk" },
      machines: [{ id: "m-studio", name: "Studio", color: "teal", icon: "server", status: "online", flags: [], rows: { needs: [], works: [], done: [{ key: "chat:s3", chain: "s3", group: "done", title: "Widgets", fact: "done", tone: "done", tile: "done", at: Date.now() - 1000, under: [] }] }, recent: [] }],
    });
    const more = deskLed(deskGroups(d), d);
    const now = createNow({
      h: mk, drawIn: fakeDrawIn, call: /** @type {any} */ (async () => ({ events: [] })),
      chats: () => null, unread: () => new Set(), holders: () => new Map(), onOpen: () => {}, onSeen: () => {},
      // The bar's own Now (sidebar.js): its Done shows by itself.
      place: true,
      more: () => more, onOpenMore: () => {},
      backCards: (r, h) => (r.there?.chain === "s3" ? [h("div", { class: "desk-back" }, "3 files changed on Studio")] : []), backKey: () => "1",
    });
    await now.update(/** @type {any} */ ([]));
    const crews = every(now.el, "now-backs");
    assert.equal(crews.length, 1);
    assert.deepEqual(crews[0].kids.map((/** @type {any} */ k) => String(k.attrs.class).split(" ")[0]), ["now-row", "desk-back"]);
    assert.equal(crews[0].attrs["data-key"], "crew:m:m-studio/chat:s3");
  });

  // (fails before: yes — the review of 12-23: a thread at work put the chat's group under Working, whose rows asked for no
  // cards, and Now's having it took its row out of its project: nothing here brought its changes back)
  test("a chat whose changes wait carries its Bring back while a thread of it works on; greyed whole while its machine does not answer", async () => {
    const said = (/** @type {string} */ status) =>
      readDesk({
        here: { id: "m-here", name: "Desk" },
        machines: [{
          id: "m-studio", name: "Studio", color: "teal", icon: "server", status, flags: [],
          rows: { needs: [], works: [{ key: "chat:t1", chain: "t1", group: "works", title: "Sheet", fact: "working", tone: "", tile: "model", at: 5, under: [{ key: "thread:sa_1", thread: "sa_1", name: "Builder", at: 5 }] }], done: [] },
          recent: [{ chain: "lead", title: "Widgets", project: "shop", when: 5 }, { chain: "t1", title: "Sheet", project: "shop", when: 5, threadOf: "lead" }],
        }],
      });
    const shown = async (/** @type {string} */ status) => {
      const d = said(status);
      const now = createNow({
        h: mk, drawIn: fakeDrawIn, call: /** @type {any} */ (async () => ({ events: [] })),
        chats: () => null, unread: () => new Set(), holders: () => new Map(), onOpen: () => {}, onSeen: () => {},
        place: true,
        more: () => deskLed(deskGroups(d), d), onOpenMore: () => {},
        backCards: (r, h) => (r.there?.chain === "lead" ? [h("div", { class: "desk-back" }, "3 files changed on Studio")] : []), backKey: () => "1",
      });
      await now.update(/** @type {any} */ ([]));
      return now.el;
    };
    const [crew] = every(await shown("online"), "now-backs");
    assert.deepEqual(crew.kids.map((/** @type {any} */ k) => String(k.attrs.class).split(" ")[0]), ["now-row", "desk-back", "now-threads"]);
    assert.equal(every(crew, "is-away").length, 0);
    assert.deepEqual(every(await shown("offline"), "is-away").map((r) => r.attrs["data-key"]), ["m:m-studio/chat:lead", "m:m-studio/chat:t1", "line:m:m-studio/thread:sa_1"], "the agent's line with its thread's");
  });
});
