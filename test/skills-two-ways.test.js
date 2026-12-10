// @ts-check
// Library › Skills as Product's Library redesign of 12-10 has it (01–03): Always on at the place shown, its skills as
// tags with what their lines cost every message; each skill named by its tag ($name) with Copy always beside it and a
// Where button that says where it is always on; Filament's own in a section of their own; the search always shown; How
// skills work open on the first visit; and Add skill turning nothing on: what it adds a tag loads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderSkills, HOW_CARDS, HOW_FOOT, NONE_ON } from "../src/ui/harness/library/skills.js";
import { SKILL_SECTIONS } from "../src/ui/harness/composer/slash.js";
import { fakeDrawIn, fakeH, recordingPopover, textOf, buttonsOf } from "./helpers/fake-dom.js";
import { stubDocument } from "./helpers/dom-stub.js";

const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
/** A skill as the list answers it, on at all chats or not. @param {string} name @param {boolean} on @param {number} tokens @param {Record<string, any>} [o] */
const skill = (name, on, tokens, o = {}) => ({
  name, kind: "linked", from: "codex", fromWords: "Codex", path: `C:/u/${name}`, description: `What ${name} does, and when to use it`, there: true, at: 1, lineTokens: tokens,
  on: { place: "all", label: "all chats", on, here: on, from: null }, places: on ? [{ place: "all", label: "all chats", kind: "all", on: true }] : [], ...o,
});
/** One of Filament's own, on by Filament's default or not. @param {string} name @param {boolean} on @param {number} tokens */
const shipped = (name, on, tokens) => skill(name, on, tokens, { kind: "shipped", from: "filament", fromWords: "Filament", on: { place: "all", label: "all chats", on, here: false, from: on ? "filament" : null }, places: on ? [{ place: "all", label: "all chats", kind: "all", on: true }] : [] });
/** Every node under `el` that wears the class. @param {any} el @param {string} cls @returns {any[]} */
const all = (el, cls) => [...(String(el?.attrs?.class || "").split(" ").includes(cls) ? [el] : []), ...(el?.kids || []).flatMap((/** @type {any} */ k) => all(k, cls))];
/** The first node under `el` drawn for `key` (its `data-key`), or null. @param {any} el @param {string} key @returns {any} */
const keyed = (el, key) => (el?.attrs?.["data-key"] === key ? el : (el?.kids || []).map((/** @type {any} */ k) => keyed(k, key)).find(Boolean) || null);
/** The first node under `el` named `label` for a screen reader. @param {any} el @param {string} label @returns {any} */
const labelled = (el, label) => (el?.attrs?.["aria-label"] === label ? el : (el?.kids || []).map((/** @type {any} */ k) => labelled(k, label)).find(Boolean) || null);

/** The page on the fake DOM, with a recording server, clipboard, popover and store. @param {any[]} skills @param {{ seen?: boolean }} [o] */
function page(skills, o = {}) {
  /** @type {{ path: string, method: string, body: any }[]} */
  const calls = [];
  /** @type {string[]} */
  const toasts = [];
  /** @type {string[]} */
  const copied = [];
  /** @type {[string, string][]} */
  const copiedAs = [];
  /** @type {any[]} */
  const dialogs = [];
  /** @type {Record<string, string>} */
  const kept = o.seen ? { "filament.skills.howSeen": "1" } : {};
  const { popover, pops } = recordingPopover();
  const api = async (/** @type {string} */ path, /** @type {any} */ opts = {}) => {
    const method = opts.method || "GET";
    calls.push({ path, method, body: opts.body });
    if (path.startsWith("/memory/projects")) return { projects: [] };
    if (path.startsWith("/spaces/own")) return { spaces: [] };
    if (path.startsWith("/skills?")) return { place: { place: "all", label: "all chats" }, skills, plugins: [], count: skills.filter((s) => s.on.on).length, most: 64 };
    // (changed with the bug hunt of 12-10: found answers at /skills-found, beside /skills/:name)
    if (path.startsWith("/skills-found")) return { agents: [{ agent: "codex", label: "Codex", folders: ["C:/x"], where: ["~/.agents/skills"], skills: [{ name: "pdf", description: "", path: "C:/x/pdf", added: false, clash: null }] }] };
    if (path === "/skills" && method === "POST") return { ok: true, added: [{ name: "pdf" }], skipped: [] };
    return { ok: true };
  };
  const body = fakeH("div");
  const acts = fakeH("span");
  const io = /** @type {any} */ ({
    h: fakeH, api, menu: () => {}, confirm: async () => true, go: () => {}, popover, drawIn: fakeDrawIn,
    dialog: (/** @type {any} */ d) => { const rec = { ...d, closed: false, close() { rec.closed = true; } }; dialogs.push(rec); return rec; },
    // The page's copy (lib/clipboard.js) says how it went, as clipboard.test.js pins: here, what it is handed to say.
    copy: async (/** @type {string} */ t, /** @type {any} */ how) => { copied.push(t); copiedAs.push([how.what, how.next]); },
    store: { getItem: (/** @type {string} */ k) => kept[k] ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { kept[k] = v; } },
  });
  renderSkills(body, { onToast: (msg) => toasts.push(msg), acts }, io);
  return { body, acts, calls, toasts, copied, copiedAs, dialogs, kept, pops };
}

// (changed with the owner's of 12-10: Library redesign — Always on is a box of tags over the list, each row says where
// it is always on on its Where button, and Filament's own stand apart; fails before: yes — Filament's own sat among
// yours, and none of the list said which were Filament's default)
test("Always on: its skills as tags, what their lines cost every message, Filament's default said; each row named by its tag with Copy, and its Where button's words", async () => {
  const p = page([skill("ship-a-release", true, 68), skill("unity-cli", true, 52), skill("pdf", false, 40), shipped("filament-guide", true, 30), shipped("filament-memory", false, 20)], { seen: true });
  await flush();
  assert.equal(textOf(keyed(p.body, "ao")), "Always on in All chats|3 skills · about 150 tokens in every message|$ship-a-release|$unity-cli|$filament-guide|Filament's default|Each is one line in every chat's prompt, so the agent can load it by itself when a request needs it. Every other skill works when you tag it.");
  const words = (/** @type {string} */ name) => textOf(keyed(p.body, `where:skill:${name}`));
  assert.deepEqual(["ship-a-release", "unity-cli", "pdf"].map(words), ["Always on", "Always on", "When tagged"]);
  // (changed with the owner's of 12-10: the page lists them by name, whatever order the server read them in)
  assert.match(textOf(keyed(p.body, "yours")), /^Yours\|3 · skills you added or made\|\$pdf\|/);
  assert.doesNotMatch(textOf(keyed(p.body, "yours")), /filament-/, "Filament's own are not yours");
  assert.equal(textOf(keyed(p.body, "shipped")), "Comes with Filament|2 · how-tos about Filament itself, read-only|Show as a list|$filament-guide|$filament-memory|$filament-guide is always on by Filament's default; the rest work when you tag them. Open one to read it or change where it's on.");
  assert.deepEqual(all(keyed(p.body, "shipped"), "skl-tag").map((t) => t.attrs.class), ["skl-tag on", "skl-tag"]);
  // As a list, each with its Where button.
  buttonsOf(p.body).find((b) => textOf(b) === "Show as a list")?.dispatch("click");
  assert.equal(words("filament-guide"), "Always on · Filament's default");
  assert.equal(words("filament-memory"), "When tagged");
  // Copy $name: the tag to paste, always beside the name.
  labelled(p.body, "Copy $pdf").dispatch("click");
  await flush();
  assert.deepEqual(p.copied, ["$pdf"]);
  assert.deepEqual(p.copiedAs, [["$pdf", "paste it in a message and the agent loads the skill for that message"]], "said as Copied $pdf, then what to do with it");
  assert.ok(!p.toasts.some((t) => /copied/i.test(t)), "the page's copy says it, once: the page itself says nothing of it");
});

test("none always on: the box says a tag still loads each; How skills work opens on the first visit only, Hide closes it and the link opens it again", async () => {
  const p = page([skill("pdf", false, 40)]);
  await flush();
  assert.equal(textOf(keyed(p.body, "ao")), `Always on in All chats|${NONE_ON}`);
  const how = keyed(p.body, "how");
  assert.ok(how, "open on the first visit");
  for (const c of HOW_CARDS) assert.ok(textOf(how).includes(c.title) && textOf(how).includes(c.words), c.title);
  assert.ok(textOf(how).includes(HOW_FOOT));
  assert.match(textOf(how), /Check the build before Friday's cut \|\$release-checks/);
  assert.match(textOf(how), /write its name after \$ or \//, "both ways to call one");
  assert.equal(p.kept["filament.skills.howSeen"], "1");
  buttonsOf(how).find((b) => textOf(b) === "Hide")?.dispatch("click");
  assert.equal(keyed(p.body, "how"), null, "hidden");
  const again = page([skill("pdf", false, 40)], { seen: true });
  await flush();
  assert.equal(keyed(again.body, "how"), null, "seen: closed");
  const link = all(again.body, "skl-how-link")[0];
  assert.match(textOf(again.body), /^How-tos your agents follow\. Any skill works when you tag it in a message\|, like \|\$pdf\|\. Keep the few you use all the time \|always on\|, so the agent knows them in every chat\. \|How skills work/);
  link.dispatch("click");
  assert.ok(keyed(again.body, "how"), "and there to open");
  assert.equal(link.attrs["aria-expanded"], "true");
});

// (changed with the owner's of 12-10: Library redesign — Add skill opens Add a skill on its link tab; the agents' skills
// are a tab of their own)
test("Add skill turns nothing on: the place says only whose a folder is, and the toast says how a tag loads it", async () => {
  const p = page([skill("unity-cli", true, 52)]);
  await flush();
  buttonsOf(p.acts).find((b) => textOf(b) === "Add skill")?.dispatch("click");
  await flush();
  const d = p.dialogs[0];
  assert.equal(d.description, "A skill works as soon as it's here: tag it in a message. Make it always on from its row.");
  buttonsOf(d.body).find((b) => textOf(b) === "From your agents · 1")?.dispatch("click");
  labelled(d.body, "Add pdf").dispatch("change", { target: { checked: true } });
  buttonsOf(d.body).find((b) => textOf(b) === "Add")?.dispatch("click");
  await flush();
  assert.deepEqual(p.calls.filter((c) => c.method === "POST" && c.path === "/skills").map((c) => c.body), [{ paths: ["C:/x/pdf"], place: "all", on: false }]);
  assert.equal(p.toasts.at(-1), "pdf is added: tag it as $pdf when you need it.");
});

// (fails before: yes — the review: a name searched as its row shows it found nothing, and Copy where the page has no
// clipboard said the browser's own words)
test("a tag searched finds its skill; Copy with no clipboard says it failed", async () => {
  const p = page([skill("pdf", false, 40), skill("unity-cli", true, 52)]);
  await flush();
  const field = all(p.body, "skl-filter")[0];
  field.dispatch("input", { target: { value: "$pdf" } });
  assert.deepEqual(buttonsOf(p.body).filter((b) => b.attrs.class === "skl-name").map((b) => textOf(b)), ["$pdf"]);
  const g = /** @type {any} */ (globalThis);
  const had = Object.getOwnPropertyDescriptor(g, "navigator");
  const hadRaf = g.requestAnimationFrame;
  Object.defineProperty(g, "navigator", { value: {}, configurable: true });
  // The page's copy says it in the page's toast (lib/ui.js), drawn on the stub document, where it stays.
  const doc = stubDocument();
  g.window.setTimeout = () => 0;
  g.requestAnimationFrame = () => 0;
  try {
    // The page's own copy, with no clipboard to reach: its default, not a stand-in.
    const body = fakeH("div");
    /** @type {string[]} */
    const said = [];
    renderSkills(body, { onToast: (msg, kind) => said.push(`${kind || "ok"}: ${msg}`) }, /** @type {any} */ ({ h: fakeH, drawIn: fakeDrawIn, api: async (/** @type {string} */ path) => (path.startsWith("/skills?") ? { place: { place: "all" }, skills: [skill("pdf", false, 40)], plugins: [], count: 0, most: 64 } : { projects: [], spaces: [] }), menu: () => {}, store: null }));
    await flush();
    labelled(body, "Copy $pdf").dispatch("click");
    await flush();
    const toasts = /** @type {any[]} */ (doc.document.body.querySelectorAll(".zc-toast")).map((t) => `${t.className.includes(" err") ? "err" : "ok"}: ${t.textContent}`);
    assert.deepEqual(toasts, ["err: Could not copy $pdf: this browser gives the page no clipboard"], "it failed, and why");
    assert.deepEqual(said, [], "said once, by the page's copy");
  } finally {
    doc.restore();
    if (hadRaf === undefined) delete g.requestAnimationFrame;
    else g.requestAnimationFrame = hadRaf;
    if (had) Object.defineProperty(g, "navigator", had);
    else delete g.navigator;
  }
});

// (fails before: yes — the list was painted anew whole at each change, so a popover over a row lost the button it hung
// from; drawn in place, the row's Where button stands through the redraw its own write asked for, and reads the newest)
test("drawn in place: a Where popover's write redraws the list under it, and the button it hangs from stands and says the newest", async () => {
  const doc = stubDocument();
  try {
    let on = false;
    /** @type {string[]} */
    const calls = [];
    const { popover, pops } = recordingPopover();
    const api = async (/** @type {string} */ path, /** @type {any} */ opts = {}) => {
      calls.push(`${opts.method || "GET"} ${path}`);
      if (path.startsWith("/memory/projects")) return { projects: [] };
      if (path.startsWith("/spaces/own")) return { spaces: [] };
      if (path === "/skills/pdf/where") return { places: [{ place: "all", label: "all chats", kind: "all" }], at: { all: { on, set: on ? true : null, from: null } }, chats: { on: 0, off: 0 } };
      if (path === "/skills/pdf/on") {
        on = !!opts.body.on;
        return { on, here: true, from: null };
      }
      if (path.startsWith("/skills?")) return { place: { place: "all", label: "all chats" }, skills: [skill("pdf", on, 40)], plugins: [], count: on ? 1 : 0, most: 64 };
      return { ok: true };
    };
    const body = /** @type {any} */ (doc.document.createElement("div"));
    doc.document.body.append(body);
    renderSkills(body, {}, /** @type {any} */ ({ api, menu: () => {}, popover, store: null }));
    await flush();
    const where = body.querySelector('[data-key="where:skill:pdf"]');
    assert.ok(where);
    assert.equal(where.textContent, "When tagged");
    where.dispatch("click");
    await flush();
    assert.equal(pops.length, 1);
    assert.equal(pops[0].anchor, where, "it hangs from the row's button");
    pops[0].body.querySelector('[aria-label="$pdf in All chats"]').dispatch("click");
    await flush();
    assert.ok(calls.includes("POST /skills/pdf/on"));
    assert.equal(body.querySelector('[data-key="where:skill:pdf"]'), where, "the button that stood");
    assert.equal(where.textContent, "Always on", "reading the newest answer");
    assert.equal(pops[0].closed, false, "the popover stays open");
    assert.equal(body.querySelector('[data-key="ao"]').textContent.includes("$pdf"), true, "Always on has it now");
  } finally {
    doc.restore();
  }
});

test("the $ list in the message box says the same two ways", () => {
  assert.deepEqual(SKILL_SECTIONS, { on: "Always on in this chat", off: "Tag to load it for this message", plugin: "From your plugins" });
});
