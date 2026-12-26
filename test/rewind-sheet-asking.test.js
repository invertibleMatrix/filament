// @ts-check
// The files card's Undo while a question waits for the person's answer (the decision of 11-02): the server refuses files
// put back then, so the dialog says so up front, from what its read of the plan says, and its button stays off. app.js's
// dialog is lifted out (helpers/app-lift.js) and drawn on the stub document.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { lift } from "./helpers/app-lift.js";

/** @type {ReturnType<typeof stubDocument>} */
let dom;
/** @type {Record<string, any>} */
let mods;
before(async () => {
  dom = stubDocument();
  const [{ h }, rewound, history] = await Promise.all([import("../src/ui/lib/dom.js"), import("../src/ui/harness/conversation/rewound.js"), import("../src/ui/harness/conversation/history.js")]);
  mods = { h, ...rewound, unsent: history.unsent };
});
after(() => dom.restore());

/** What the server's read says of the files changed since turn 2, while that turn's question waits. */
const PLAN = { turn: 2, hash: "h1", files: [{ place: "/w", path: "fresh.txt", kind: "added" }], left: [], outside: [], cannot: [], errors: [], folder: "/w", asking: true };

/** The dialog opened at a turn, its read answered with `plan`: its body, its main button and what was posted. @param {any} plan */
const sheet = async (plan) => {
  let press = () => {};
  /** @type {any} */
  let body = null;
  /** @type {any[]} */
  const posted = [];
  const main = mods.h("button", {}, "");
  const fns = lift(["undoFiles", "agoWords", "clipLine"], {
    ...mods,
    toast: () => {},
    errText: (/** @type {any} */ e) => e.message,
    seenMoved: () => {},
    hydrate: async () => {},
    api: async (/** @type {any} */ _, /** @type {any} */ req) => (req ? (posted.push(req.body), { files: 1 }) : plan),
    dialog: (/** @type {any} */ o) => {
      body = o.body;
      press = o.actions.at(-1).onClick;
      return { el: { querySelector: () => main, addEventListener() {} }, close() {} };
    },
  });
  fns.undoFiles({ id: "c1", chainId: "s1", turns: [] }, { n: 2, status: "done", userText: "edit fresh.txt then check", startedAt: Date.now() });
  await new Promise((r) => setImmediate(r));
  return { body, main, posted, press: async () => { press(); await new Promise((r) => setImmediate(r)); } };
};

test("while a question waits, the dialog says so and puts nothing back; with none it puts the files back alone", async () => {
  const s = await sheet(PLAN);
  assert.equal(s.body.querySelector(".rw-asking")?.textContent, "A question waits for your answer: answer it first, then undo.");
  assert.equal(!!s.main.disabled, true);
  await s.press();
  assert.deepEqual(s.posted, []);
  const plain = await sheet({ ...PLAN, asking: false });
  assert.equal(plain.body.querySelector(".rw-asking"), null);
  assert.equal(!!plain.main.disabled, false);
  await plain.press();
  assert.deepEqual(plain.posted, [{ turn: 2, what: "files", hash: "h1" }]);
});
