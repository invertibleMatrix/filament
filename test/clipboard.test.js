// @ts-check
// The pages' one way onto the clipboard (ui/lib/clipboard.js, GitHub #19), the copy itself with its fallback and its
// reasons, and each page's way of saying how it went on top: the harness's (harness/lib/clipboard.js — the icon button
// pressed shows a check, then its own icon again; any other copy a toast naming what it copied; a copy that failed a
// toast that says why), the console's (copy.js — "Copied" on the button, a toast for the palette, a refusal's why in a
// toast) and Filament's own artifact pages' (their words in place). None throws, and no other file of src/ui touches
// the browser's clipboard. Drawn on the stub document, the browser's clipboard a stand-in.
import { test, describe, before, after, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { stubDocument } from "./helpers/dom-stub.js";
import { mockTimers } from "./helpers/clock.js";
import { h } from "../src/ui/lib/dom.js";
import { clipboardText } from "../src/ui/lib/clipboard.js";
import { ICONS } from "../src/ui/harness/lib/icons.js";
import { CHECK_MS, copyText } from "../src/ui/harness/lib/clipboard.js";
import { copyBtn, copySaid } from "../src/ui/copy.js";
import { bindUi, ui } from "../src/ui/runtime.js";
import { copyButtons } from "../src/ui/artifacts/markdown-page.js";
import { TYPE_MODULES, joinModules } from "../src/core/artifacts.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const UI = join(ROOT, "src", "ui");
const g = /** @type {any} */ (globalThis);
/** Whatever is waiting on a promise settled. */
const settled = () => new Promise((r) => setImmediate(r));
const NOT_ALLOWED = () => Object.assign(new Error("Write permission denied."), { name: "NotAllowedError" });

describe("one way onto the clipboard", () => {
  // (fails before: yes — 32 harness files wrote to navigator.clipboard themselves, nine through a wrapper of their own,
  // most of them saying nothing either way; and outside the harness the console's copy.js, its palette in app.js, the
  // Lab's curl Copy, a Dashboard's Copy row and a Doc's code Copy each wrote on their own, with no fallback)
  test("no file of src/ui but lib/clipboard.js touches the browser's clipboard (vendored code aside)", () => {
    /** @type {string[]} */
    const files = [];
    /** @param {string} p */
    const walk = (p) => {
      if (statSync(p).isDirectory()) { if (!p.endsWith("vendor")) for (const f of readdirSync(p)) walk(join(p, f)); }
      else if (/\.(m?js|html)$/.test(p)) files.push(p);
    };
    walk(UI);
    const own = join(UI, "lib", "clipboard.js");
    assert.ok(files.includes(own), "the shared module is where the walk looks");
    assert.ok(files.includes(join(UI, "harness", "lib", "clipboard.js")), "the harness's files are walked too");
    const touching = files
      .filter((f) => f !== own && /navigator\s*\??\.\s*clipboard|writeText\s*\(/.test(readFileSync(f, "utf8")))
      .map((f) => relative(ROOT, f).replace(/\\/g, "/"));
    assert.deepEqual(touching, []);
  });
});

describe("copyText says how each copy went", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  /** @type {PropertyDescriptor | undefined} */
  let hadNavigator;
  /** @type {any} */
  let hadRaf;
  /** What the stand-in clipboard was handed. @type {string[]} */
  const written = [];
  /** The browser's clipboard as the test sets it: null for a page given none. @param {((text: string) => Promise<void>) | null} write */
  const clipboard = (write) => {
    Object.defineProperty(g, "navigator", { value: write ? { clipboard: { writeText: write, readText: async () => "pasted" } } : {}, configurable: true });
  };
  const toasts = () => /** @type {any[]} */ (doc.document.body.querySelectorAll(".zc-toast")).map((t) => [t.textContent, t.className.includes(" err")]);

  before(() => {
    hadNavigator = Object.getOwnPropertyDescriptor(g, "navigator");
    hadRaf = g.requestAnimationFrame;
    doc = stubDocument();
    // A toast stays on the page: nothing here takes it away.
    g.window.setTimeout = () => 0;
    g.requestAnimationFrame = () => 0;
  });
  after(() => {
    doc.restore();
    if (hadNavigator) Object.defineProperty(g, "navigator", hadNavigator);
    else delete g.navigator;
    if (hadRaf === undefined) delete g.requestAnimationFrame;
    else g.requestAnimationFrame = hadRaf;
    delete g.isSecureContext;
  });
  beforeEach(() => {
    written.length = 0;
    doc.document.body.replaceChildren();
    clipboard(async (t) => void written.push(t));
    mockTimers(mock.timers, { apis: ["setTimeout"] });
  });
  afterEach(() => {
    mock.timers.reset();
    delete g.isSecureContext;
  });

  /** An icon button on the page, its icon a node of its own as a parsed `html` makes one. */
  const iconButton = () => {
    const glyph = h("span", { class: "glyph" });
    const b = h("button", { class: "mset-act", type: "button", "aria-label": "Copy the path" }, glyph);
    doc.document.body.append(b);
    return { b: /** @type {any} */ (b), glyph };
  };

  // (fails before: yes — no helper; a pressed icon showed nothing, or a check its own way for 2 s at two sites)
  test("an icon button pressed: the check for a moment, no toast, then its own icon again — pressed twice, still its own", async () => {
    const { b, glyph } = iconButton();
    assert.equal(await copyText("C:\\data\\filament", { what: "the path", el: b }), true);
    assert.deepEqual(written, ["C:\\data\\filament"]);
    assert.ok(b.classList.contains("copied"));
    assert.equal(b.innerHTML, ICONS.check, "the check in the icon's place");
    assert.deepEqual(toasts(), [], "the check says it: no toast");
    mock.timers.tick(CHECK_MS - 1);
    assert.equal(await copyText("C:\\data\\filament", { what: "the path", el: b }), true, "pressed again while the check stands");
    mock.timers.tick(CHECK_MS - 1);
    assert.ok(b.classList.contains("copied"), "the second press holds the check its whole moment");
    mock.timers.tick(1);
    assert.ok(!b.classList.contains("copied"));
    assert.deepEqual(b.childNodes, [glyph], "the same icon back, not the check kept as if it were the icon");
    assert.equal(b.innerHTML, "");
  });

  // (fails before: yes — a menu's Copy session ID and Copy path said nothing at all)
  test("no button to mark: a toast names what was copied, never the text; what to do with it after", async () => {
    assert.equal(await copyText("c-123", { what: "the session ID" }), true);
    assert.equal(await copyText("{\"env\":{}}", { what: "the block", next: "fill in your key where it says so" }), true);
    const { b } = iconButton();
    assert.equal(await copyText("claude mcp add", { what: "the command", el: b, next: "run it in a terminal" }), true);
    assert.deepEqual(toasts(), [
      ["Copied the session ID", false],
      ["Copied the block: fill in your key where it says so", false],
      ["Copied the command: run it in a terminal", false],
    ], "what to do next is said even where the check shows");
    assert.ok(b.classList.contains("copied"));
  });

  // (fails before: yes — eight sites swallowed the refusal (`.catch(() => {})`), and the person took a copy that worked
  // for one that did not, and the other way round)
  test("the browser refuses: false, a toast that says it failed and why, what to do instead; the button keeps its icon", async () => {
    clipboard(async () => { throw Object.assign(new Error("Write permission denied."), { name: "NotAllowedError" }); });
    const { b, glyph } = iconButton();
    assert.equal(await copyText("C:\\data", { what: "the path", el: b, instead: "select it instead" }), false);
    assert.deepEqual(toasts(), [["Could not copy the path: the browser did not allow it. Select it instead", true]]);
    assert.ok(!b.classList.contains("copied"));
    assert.deepEqual(b.childNodes, [glyph]);
    /** @type {any} */ (doc.document).hasFocus = () => false;
    try {
      assert.equal(await copyText("C:\\data", { what: "the path" }), false);
      assert.deepEqual(toasts().at(-1), ["Could not copy the path: the page was not in focus: click in it and try again", true]);
    } finally {
      delete (/** @type {any} */ (doc.document)).hasFocus;
    }
    clipboard(async () => { throw new Error("The clipboard is busy."); });
    assert.equal(await copyText("x", { what: "the code" }), false);
    assert.deepEqual(toasts().at(-1), ["Could not copy the code: The clipboard is busy", true], "another refusal in the browser's own words");
  });

  // (fails before: yes — header.js, interaction.js, code-viewer.js, files.js, outputs.js, plan.js and prompt.js read
  // navigator.clipboard.writeText where a page over plain http to another computer has no navigator.clipboard: a
  // TypeError before any toast)
  test("a page given no clipboard: no throw, false, and the toast says why", async () => {
    clipboard(null);
    assert.equal(await copyText("c-123", { what: "the session ID" }), false);
    g.isSecureContext = false;
    assert.equal(await copyText("c-123", { what: "the session ID" }), false);
    assert.deepEqual(toasts(), [
      ["Could not copy the session ID: this browser gives the page no clipboard", true],
      ["Could not copy the session ID: the browser lets a page copy only over https or on this computer, and this one is open over plain http", true],
    ]);
  });

  // (fails before: yes — such a page copied nothing anywhere)
  test("a page given no clipboard copies through a selection of its own, which it takes away again", async () => {
    clipboard(null);
    const d = /** @type {any} */ (doc.document);
    const make = d.createElement;
    /** What the browser's copy command found selected. @type {string[]} */
    const copied = [];
    d.createElement = (/** @type {string} */ tag) => {
      const el = make(tag);
      if (tag === "textarea") {
        el.select = () => { el.selected = true; };
        el.setSelectionRange = () => {};
      }
      return el;
    };
    d.execCommand = (/** @type {string} */ cmd) => {
      const field = d.body.querySelector("textarea");
      if (cmd !== "copy" || !field?.selected) return false;
      copied.push(field.value);
      return true;
    };
    try {
      assert.equal(await copyText("http://192.168.1.4:7878/#/task/c-1", { what: "the chat path" }), true);
      assert.deepEqual(copied, ["http://192.168.1.4:7878/#/task/c-1"]);
      assert.equal(d.body.querySelector("textarea"), null, "its field is gone again");
      assert.deepEqual(toasts(), [["Copied the chat path", false]]);
    } finally {
      d.createElement = make;
      delete d.execCommand;
    }
  });

  // (fails before: no — the sites that guarded an empty text said nothing; this pins that nothing is copied and it is said)
  test("nothing to copy: nothing written, and said", async () => {
    assert.equal(await copyText("", { what: "your message" }), false);
    assert.deepEqual(written, []);
    assert.deepEqual(toasts(), [["Could not copy your message: it is empty", true]]);
  });

  // (fails before: no — the terminal's paste read the clipboard itself; it now reads it here, a refusal giving nothing)
  test("clipboardText: the clipboard's text, or nothing where the page may not read it", async () => {
    assert.equal(await clipboardText(), "pasted");
    Object.defineProperty(g, "navigator", { value: { clipboard: { readText: async () => { throw new Error("denied"); } } }, configurable: true });
    assert.equal(await clipboardText(), "");
    clipboard(null);
    assert.equal(await clipboardText(), "");
  });
});

describe("the console and Filament's own artifact pages say it their own way, over the same copy", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  /** @type {PropertyDescriptor | undefined} */
  let hadNavigator;
  /** What the stand-in clipboard was handed. @type {string[]} */
  const written = [];
  /** The console's toasts. @type {[string, string | undefined][]} */
  const said = [];
  /** @param {((text: string) => Promise<void>) | null} write */
  const clipboard = (write) => {
    Object.defineProperty(g, "navigator", { value: write ? { clipboard: { writeText: write } } : {}, configurable: true });
  };

  before(() => {
    hadNavigator = Object.getOwnPropertyDescriptor(g, "navigator");
    doc = stubDocument();
    bindUi({ toast: (/** @type {string} */ msg, /** @type {string} */ kind) => void said.push([msg, kind]) });
  });
  after(() => {
    doc.restore();
    if (hadNavigator) Object.defineProperty(g, "navigator", hadNavigator);
    else delete g.navigator;
    delete ui.toast;
  });
  beforeEach(() => {
    written.length = 0;
    said.length = 0;
    doc.document.body.replaceChildren();
    clipboard(async (t) => void written.push(t));
    mockTimers(mock.timers, { apis: ["setTimeout"] });
  });
  afterEach(() => mock.timers.reset());

  // (fails before: yes — refused for any cause it said "Clipboard blocked by the browser", and on a page given no
  // clipboard it said nothing at all; the Lab's Copy, its own button then, read its text the same way)
  test("the console's Copy: \"Copied\" in its place for a moment; not copied, a toast says why; its text read at the press", async () => {
    let curl = "curl http://127.0.0.1:7878/v1/models";
    const b = /** @type {any} */ (copyBtn(() => curl));
    doc.document.body.append(b);
    curl = "curl http://127.0.0.1:7878/v1/chat/completions";
    b.dispatch("click");
    await settled();
    assert.deepEqual([written, b.textContent, said], [["curl http://127.0.0.1:7878/v1/chat/completions"], "Copied", []]);
    mock.timers.tick(1200);
    assert.equal(b.textContent, "Copy");
    clipboard(async () => { throw NOT_ALLOWED(); });
    b.dispatch("click");
    await settled();
    clipboard(null);
    b.dispatch("click");
    await settled();
    assert.equal(b.textContent, "Copy", "nothing said on the button where it was not copied");
    assert.deepEqual(said, [["Could not copy: the browser did not allow it", "err"], ["Could not copy: this browser gives the page no clipboard", "err"]]);
  });

  // (fails before: yes — the palette's Copy base URL and Copy inbound API key said "Copied" when the copy worked and
  // nothing when it did not; there was no copySaid)
  test("the console palette's copies: a toast names what was copied, never the text, or says why not", async () => {
    await copySaid("http://127.0.0.1:7878/v1", "base URL");
    clipboard(async () => { throw new Error("Document is not focused."); });
    await copySaid("sk-filament-secret", "inbound key");
    assert.deepEqual(written, ["http://127.0.0.1:7878/v1"]);
    assert.deepEqual(said, [["Copied base URL", undefined], ["Could not copy inbound key: Document is not focused", "err"]]);
    assert.ok(said.every(([m]) => !m.includes("sk-filament")), "the key stays off the screen");
  });

  // (fails before: yes — refused it said "Not copied" with no why, and on a page given no clipboard nothing at all)
  test("a Doc's code Copy: \"Copied\" in its place; not copied, why, there, long enough to read", async () => {
    const root = h("div", {}, h("pre", {}, h("code", {}, "npm test")), h("pre", { "data-lang": "mermaid" }, h("code", {}, "graph TD")));
    copyButtons(/** @type {any} */ (root));
    const b = /** @type {any} */ (root).querySelectorAll("button.copy");
    assert.equal(b.length, 1, "a diagram's fence has none");
    b[0].dispatch("click");
    await settled();
    assert.deepEqual([written, b[0].textContent], [["npm test"], "Copied"]);
    mock.timers.tick(1500);
    assert.equal(b[0].textContent, "Copy");
    clipboard(null);
    b[0].dispatch("click");
    await settled();
    assert.deepEqual([b[0].textContent, b[0].classList.contains("refused")], ["Not copied: this browser gives the page no clipboard", true]);
    mock.timers.tick(4999);
    assert.ok(b[0].classList.contains("refused"), "the reason stays to be read");
    mock.timers.tick(1);
    assert.deepEqual([b[0].textContent, b[0].classList.contains("refused")], ["Copy", false]);
  });

  // (fails before: yes — refused for any cause it said "Couldn't copy: the browser said no", and on a page given no
  // clipboard nothing at all)
  test("a Dashboard's Copy row, as its download joins the page: \"Copied\", then the menu closes; not copied, why, in its place", async () => {
    const UI_TEXT = (/** @type {string} */ p) => readFileSync(join(UI, ...p.split("/")), "utf8");
    const joined = joinModules(TYPE_MODULES.dashboard.map(UI_TEXT)).replace(/\nstartDashboard\(\);\s*$/, "\n");
    /** The page's clocks, held: what each would run. @type {[() => void, number][]} */
    const clocks = [];
    /** @type {any} */
    const page = { document: doc.document, setTimeout: (/** @type {() => void} */ f, /** @type {number} */ ms) => clocks.push([f, ms]), addEventListener() {}, removeEventListener() {}, innerHeight: 800, innerWidth: 1200 };
    page.window = page;
    page.parent = page;
    const { rowMenu } = vm.runInNewContext(`${joined}\n;({ rowMenu })`, page);
    /** The row's menu opened over a row whose deploy is c1, and its Copy row pressed. */
    const pressCopyRow = async () => {
      const anchor = h("button", {}, "⋯");
      doc.document.body.append(anchor);
      rowMenu(anchor, { title: "Deploys" }, { service: "api", version: "c1" }, ["service", "version"], { title: "Status" });
      const item = /** @type {any} */ (doc.document.body.querySelector(".row-menu")).querySelectorAll("button").find((/** @type {any} */ x) => x.textContent === "Copy row");
      item.dispatch("click");
      await settled();
      return item;
    };
    page.navigator = { clipboard: { writeText: async (/** @type {string} */ t) => void written.push(t) } };
    const copied = await pressCopyRow();
    assert.deepEqual([written, copied.textContent, clocks.map(([, ms]) => ms)], [["service: api\nversion: c1"], "Copied", [600]]);
    clocks[0][0]();
    assert.equal(doc.document.body.querySelector(".row-menu"), null, "closed once it said so");
    page.navigator = { clipboard: { writeText: async () => { throw NOT_ALLOWED(); } } };
    assert.equal((await pressCopyRow()).textContent, "Couldn't copy: the browser did not allow it");
    page.navigator = {};
    assert.equal((await pressCopyRow()).textContent, "Couldn't copy: this browser gives the page no clipboard");
    assert.ok(doc.document.body.querySelector(".row-menu"), "the menu stays open with the reason in it");
    assert.equal(clocks.length, 1, "no clock closes it");
  });
});
