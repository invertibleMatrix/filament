// @ts-check
// Filament's own documents read in the app (the owner's of 12-26; the old console's Docs gone with it): the guide
// first, a tab each, the outline narrowed to the sections that hold what is typed, a link to a neighbour opened there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { DOCS, docNamed, openDocs, sectionsWith } from "../src/ui/harness/views/docs-reader.js";
import { outlineOf } from "../src/ui/harness/views/note-reader.js";
import { stubDocument } from "./helpers/dom-stub.js";

const GUIDE = "# The guide\n\nHello.\n\n## Keys\n\nPaste a key.\n\n## Machines\n\nPair one: [a server](server.md#2-a-key).\n";

test("every document named ships with this version", () => {
  assert.deepEqual(DOCS.filter((d) => !existsSync(new URL(`../docs/${d.file}`, import.meta.url))), []);
});

test("an address names a document, with a heading of it, or a heading of the guide", () => {
  assert.deepEqual(docNamed("COMMANDS"), { file: "COMMANDS.md", at: "" });
  assert.deepEqual(docNamed("memory-guide:keys"), { file: "memory-guide.md", at: "keys" });
  assert.deepEqual(docNamed("setup-a-tunnel"), { at: "setup-a-tunnel" });
});

test("a search leaves the sections that hold every word, in their heading or their text, code left as text", () => {
  const text = "# One\n\napple\n\n```\n## not a heading\npear\n```\n\n## Two\n\nApple pear\n";
  const heads = outlineOf(text, "d");
  assert.deepEqual([...sectionsWith(text, heads, "apple PEAR")], ["d-one", "d-two"]);
  assert.deepEqual([...sectionsWith(text, heads, "two")], ["d-two"]);
});

test("the guide opens first; a neighbour's link opens it at its heading; one that cannot be read says why", async () => {
  const { document: doc, restore } = stubDocument();
  try {
    /** @type {string[]} */
    const read = [];
    /** @type {any} */
    let shown;
    const docs = { "GUIDE.md": GUIDE, "server.md": "# A server\n\n## 2. A key\n\nHere.\n" };
    const r = openDocs({}, {
      sheet: (o) => ((shown = doc.createElement("div")), shown.append(o.head, o.body), doc.body.append(shown), { el: shown, scroller: shown, close: () => {} }),
      read: async (f) => {
        read.push(f);
        if (!(f in docs)) throw new Error("it is not among this version's documents");
        return /** @type {any} */ (docs)[f];
      },
    });
    await r.landed;
    const names = () => shown.querySelectorAll(".tg-rd-go").map((/** @type {any} */ b) => b.textContent);
    assert.deepEqual(names(), ["The guide", "Keys", "Machines"]);
    assert.equal(shown.querySelectorAll(".dcs-tab").find((/** @type {any} */ b) => b.getAttribute("aria-selected") === "true").textContent, "Guide");
    const q = shown.querySelector(".dcs-search");
    q.value = "paste";
    q.dispatch("input", { target: q });
    assert.deepEqual(names(), ["Keys"]);
    shown.querySelector(".tg-rd-doc").dispatch("click", { target: { closest: () => ({ getAttribute: () => "#docs1:file:server.md#2-a-key" }) }, preventDefault() {}, stopImmediatePropagation() {} });
    await new Promise((done) => setImmediate(done));
    assert.deepEqual([read, names()], [["GUIDE.md", "server.md"], ["A server", "2. A key"]]);
    shown.querySelectorAll(".dcs-tab").find((/** @type {any} */ b) => b.textContent === "Context").click();
    await new Promise((done) => setImmediate(done));
    assert.match(shown.textContent, /Not read: it is not among this version's documents/);
  } finally {
    restore();
  }
});
