// @ts-check
// Add a skill (Product's Library redesign 06–08 of 12-10) on the fake DOM: one dialog, three tabs, opened on the tab
// asked for; From a link or folder saying what the address typed will do; From your agents with nothing ticked, Tick
// all, Show N more, a filter, and a project's own folders; one Add sending the ticked and the typed on nowhere; Write a
// new one whose hint follows the name typed, made on nowhere with its page opened.
// (fails before: yes — Add skills… was one long sheet, its folders first and the address below, and New skill… a dialog
// of its own reached from the title row alone)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addSays, addedWords, isGit, linkNote, openAddSkill, repoWords, FOLD_AGENT } from "../src/ui/harness/library/add-skill.js";
import { fakeH, textOf, buttonsOf } from "./helpers/fake-dom.js";

const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
/** The button whose words are these. @param {any} el @param {string} words */
const button = (el, words) => {
  const b = buttonsOf(el).find((x) => textOf(x) === words);
  assert.ok(b, `a button "${words}" in: ${textOf(el)}`);
  return b;
};
/** Every node under `el` named `label` for a screen reader. @param {any} el @param {string} label @returns {any[]} */
const labelled = (el, label) => [...(el?.attrs?.["aria-label"] === label ? [el] : []), ...(el?.kids || []).flatMap((/** @type {any} */ k) => (k && typeof k === "object" ? labelled(k, label) : []))];

/** A skill an agent keeps. @param {string} name @param {Record<string, any>} [o] */
const kept = (name, o = {}) => ({ name, description: `What ${name} does`, path: `C:/a/${name}`, added: false, clash: null, ...o });
const FOUND = { agents: [
  { agent: "claude-code", label: "Claude Code", where: ["~/.claude/skills"], skills: [kept("docs"), kept("pdf", { added: true })] },
  { agent: "codex", label: "Codex", where: ["~/.agents/skills"], skills: [kept("ui"), kept("docs", { clash: "docs" })] },
] };

/** The dialog on the fake DOM over a recording server. @param {{ tab?: any, place?: string, placeName?: string, reply?: (path: string, method: string, body: any) => any }} [o] */
function open(o = {}) {
  /** @type {{ path: string, method: string, body: any }[]} */
  const calls = [];
  /** @type {any[]} */
  const dialogs = [];
  /** @type {any[]} */
  const menus = [];
  /** @type {[string, string | undefined][]} */
  const toasts = [];
  /** @type {string[]} */
  const went = [];
  let added = 0;
  /** @type {string[]} */
  const made = [];
  const api = async (/** @type {string} */ path, /** @type {any} */ opts = {}) => {
    const method = opts.method || "GET";
    calls.push({ path, method, body: opts.body });
    const r = o.reply?.(path, method, opts.body);
    if (r instanceof Error) throw r;
    if (r !== undefined) return r;
    if (path.startsWith("/skills-found")) return FOUND;
    if (path === "/memory/projects") return { projects: [{ id: "p1", name: "Unity Game" }, { id: "old", name: "Old", archived: true }] };
    if (path === "/skills" && method === "POST") return { ok: true, added: [{ name: opts.body.make || "ui" }], skipped: [] };
    return { ok: true };
  };
  const io = /** @type {any} */ ({
    h: fakeH, api, go: (/** @type {string} */ hash) => went.push(hash),
    menu: (/** @type {any[]} */ items, /** @type {any} */ mo) => menus.push({ items, o: mo }),
    dialog: (/** @type {any} */ d) => { const rec = { ...d, closed: false, close() { rec.closed = true; } }; dialogs.push(rec); return rec; },
  });
  openAddSkill({ tab: o.tab, place: o.place || "all", placeName: o.placeName, onToast: (msg, kind) => toasts.push([msg, kind]), onAdded: () => { added++; }, onMade: (name) => made.push(name) }, io);
  return { d: dialogs[0], calls, menus, toasts, went, made, added: () => added };
}

describe("the words (pure)", () => {
  test("a git address or a folder, what each will do; the foot's words; the toast; a repository's short name", () => {
    assert.deepEqual([isGit("https://github.com/o/r"), isGit("git@github.com:o/r.git"), isGit("o/r"), isGit("C:\\skills\\unity"), isGit("/home/me/skills")], [true, true, true, false, false]);
    assert.equal(linkNote(""), null);
    assert.deepEqual(linkNote("o/r"), { kind: "git", lead: "A git address.", words: "Filament copies the repository and adds every skill in it. Update fetches it again later." });
    assert.equal(linkNote("C:\\skills")?.kind, "folder");
    assert.equal(addSays(0, "", "link"), "Paste a git address, or pick a folder");
    assert.equal(addSays(0, "", "agents"), "Tick the skills to add");
    assert.equal(addSays(2, "", "agents"), "2 ticked to add");
    assert.equal(addSays(1, "o/r", "link"), "1 ticked and 1 repository to add", "the one Add sends both, from either tab");
    assert.equal(addSays(0, "C:\\skills", "link"), "1 folder to add");
    // (changed with the owner's of 12-10: Library redesign — the drive read "Made on nowhere" as no sentence)
    assert.equal(addSays(3, "", "new"), "It works when you tag it; make it always on from its page");
    assert.deepEqual(addedWords(["a", "b", "c"], [], "ana-ruiz/agent-skills"), { words: "3 skills are added from ana-ruiz/agent-skills: tag one with $ and its name when you need it.", err: false });
    assert.deepEqual(addedWords(["pdf"], []), { words: "pdf is added: tag it as $pdf when you need it.", err: false });
    assert.deepEqual(addedWords([], ["x: no SKILL.md"]), { words: "Not added: x: no SKILL.md", err: true });
    assert.equal(repoWords("https://github.com/ana-ruiz/agent-skills.git"), "ana-ruiz/agent-skills");
    assert.equal(repoWords("git@github.com:o/r.git"), "o/r");
    assert.equal(repoWords("ssh://git@host.example/o/r"), "o/r");
    assert.equal(repoWords("owner/skills"), "owner/skills", "the short form as it is");
  });
});

describe("the dialog", () => {
  test("opens on From a link or folder; the address typed says what it will do; Add sends it on nowhere, the toast naming the repository", async () => {
    const v = open({ reply: (path, method) => (path === "/skills" && method === "POST" ? { ok: true, added: [{ name: "a" }, { name: "b" }], skipped: [] } : undefined) });
    await flush();
    assert.deepEqual([v.d.title, v.d.description, v.d.wide], ["Add a skill", "A skill works as soon as it's here: tag it in a message. Make it always on from its row.", true]);
    assert.match(textOf(v.d.body), /^From a link or folder\|From your agents · 2\|Write a new one\|Git address or folder\|/, "the agents' tab counts what can be added");
    const tabs = buttonsOf(v.d.body).filter((b) => b.attrs.role === "tab");
    assert.deepEqual(tabs.map((t) => t.attrs["aria-selected"]), ["true", "false", "false"]);
    const add = button(v.d.body, "Add");
    assert.ok("disabled" in add.attrs, "nothing to add yet");
    assert.match(textOf(v.d.body), /Paste a git address, or pick a folder/);
    const typed = labelled(v.d.body, "A folder or a git address")[0];
    typed.value = "ana-ruiz/agent-skills";
    typed.dispatch("input");
    assert.match(textOf(v.d.body), /A git address\.\| Filament copies the repository and adds every skill in it\. Update fetches it again later\./);
    assert.match(textOf(v.d.body), /1 repository to add/);
    assert.ok(!("disabled" in add.attrs));
    add.dispatch("click");
    await flush();
    assert.deepEqual(v.calls.filter((c) => c.method === "POST").map((c) => c.body), [{ git: "ana-ruiz/agent-skills" }]);
    assert.equal(v.d.closed, true);
    assert.deepEqual(v.toasts, [["2 skills are added from ana-ruiz/agent-skills: tag one with $ and its name when you need it.", undefined]]);
    assert.equal(v.added(), 1, "the list hears it");
  });

  // (fails before: yes — each tab took a Tab stop of its own, and the arrow keys moved nothing)
  test("its tabs as the keyboard has them: one Tab stop, the tab shown's; the arrows, Home and End show their tab and take the focus to it", async () => {
    const v = open();
    await flush();
    const tabs = buttonsOf(v.d.body).filter((b) => b.attrs.role === "tab");
    /** @param {any} n @returns {any} */
    const find = (n) => (n?.attrs?.role === "tablist" ? n : (n?.kids || []).map((/** @type {any} */ k) => (k && typeof k === "object" ? find(k) : null)).find(Boolean) || null);
    const list = find(v.d.body);
    const state = () => tabs.map((t) => `${t.attrs.tabindex}${t.attrs["aria-selected"] === "true" ? "*" : ""}${t.focused ? "!" : ""}`);
    assert.deepEqual(state(), ["0*", "-1", "-1"]);
    const key = (/** @type {string} */ k) => { tabs.forEach((t) => { t.focused = false; }); list.dispatch("keydown", { key: k }); };
    key("ArrowRight");
    assert.deepEqual(state(), ["-1", "0*!", "-1"]);
    assert.match(textOf(v.d.body), /Claude Code, Codex and Cursor keep these for themselves\./, "its pane shown");
    key("End");
    assert.deepEqual(state(), ["-1", "-1", "0*!"]);
    key("ArrowRight");
    assert.deepEqual(state(), ["0*!", "-1", "-1"], "past the last, the first");
    key("ArrowLeft");
    key("Home");
    assert.deepEqual(state(), ["0*!", "-1", "-1"]);
  });

  test("Plugins & Connectors, from the link tab, closes the dialog and goes there", async () => {
    const v = open();
    await flush();
    button(v.d.body, "Plugins & Connectors").dispatch("click");
    assert.deepEqual([v.d.closed, v.went], [true, ["#/library/plugins"]]);
  });

  test("From your agents: nothing ticked; one yours or clashing has no tick; Tick all; the one Add sends the ticked and the typed for the place", async () => {
    const v = open({ tab: "agents" });
    await flush();
    const text = textOf(v.d.body);
    assert.match(text, /Claude Code, Codex and Cursor keep these for themselves\./);
    assert.match(text, /Claude Code\|2 · ~\/\.claude\/skills\|docs\|What docs does\|pdf\|What pdf does\|In your skills already\|/);
    assert.match(text, /Codex\|2 · ~\/\.agents\/skills\|/, "the folder that holds them");
    assert.match(text, /Another skill is named docs: this one would be left out\./);
    assert.equal(labelled(v.d.body, "Add pdf").length, 0);
    const ui = labelled(v.d.body, "Add ui")[0];
    assert.ok(!ui.attrs.checked, "nothing ticked by default");
    assert.equal(buttonsOf(v.d.body).filter((b) => textOf(b) === "Tick all").length, 0, "one to tick: no Tick all");
    ui.dispatch("change", { target: { checked: true } });
    assert.match(textOf(v.d.body), /1 ticked to add/);
    // The typed address rides the same Add, from the link tab.
    button(v.d.body, "From a link or folder").dispatch("click");
    const typed = labelled(v.d.body, "A folder or a git address")[0];
    typed.value = "owner/skills";
    typed.dispatch("input");
    assert.match(textOf(v.d.body), /1 ticked and 1 repository to add/);
    button(v.d.body, "Add").dispatch("click");
    await flush();
    assert.deepEqual(v.calls.filter((c) => c.method === "POST" && c.path === "/skills").map((c) => c.body), [{ paths: ["C:/a/ui"], place: "all", on: false }, { git: "owner/skills" }], "turned on nowhere");
    assert.deepEqual(v.toasts[0], ["2 skills are added: tag one with $ and its name when you need it.", undefined]);
  });

  test("an agent's many: Show N more; Tick all ticks what the filter leaves, never one it hides, folded ones too, and becomes Untick all", async () => {
    const many = Array.from({ length: FOLD_AGENT + 3 }, (_, i) => kept(`s${i}`, { description: i === 6 ? "Bake the lightmaps" : "Other" }));
    const v = open({ tab: "agents", reply: (path) => (path.startsWith("/skills-found") ? { agents: [{ agent: "codex", label: "Codex", where: ["~/.agents/skills"], skills: many }] } : undefined) });
    await flush();
    assert.equal(labelled(v.d.body, "Add s6").length, 0, "folded");
    const filter = labelled(v.d.body, "Filter your agents' skills")[0];
    filter.dispatch("input", { target: { value: "other" } });
    button(v.d.body, "Tick all").dispatch("click");
    assert.match(textOf(v.d.body), /7 ticked to add/);
    assert.ok(button(v.d.body, "Add 7"), "Add says how many");
    filter.dispatch("input", { target: { value: "lightmap" } });
    assert.deepEqual([labelled(v.d.body, "Add s6").length, labelled(v.d.body, "Add s0").length], [1, 0], "the one that holds the words");
    assert.equal(labelled(v.d.body, "Add s6")[0].attrs.checked, undefined, "the filter hid it from Tick all");
    filter.dispatch("input", { target: { value: "" } });
    button(v.d.body, "Tick all").dispatch("click");
    assert.match(textOf(v.d.body), /8 ticked to add/);
    assert.ok(button(v.d.body, "Untick all"));
    button(v.d.body, "Show 3 more").dispatch("click");
    assert.equal(labelled(v.d.body, "Add s6")[0].attrs.checked, "", "ticked while folded");
    filter.dispatch("input", { target: { value: "nothing like it" } });
    assert.match(textOf(v.d.body), /None of their skills holds those words\./);
  });

  test("Choose a project: its own folders are read too, and what is added there rides for it", async () => {
    const v = open({ tab: "agents" });
    await flush();
    button(v.d.body, "Choose a project ▾").dispatch("click");
    await flush();
    const m = v.menus.at(-1);
    assert.deepEqual(m.items.map((/** @type {any} */ i) => i.label), ["No project: your agents' own folders", "Unity Game"], "archived ones left out");
    m.items[1].onClick();
    await flush();
    assert.ok(v.calls.some((c) => c.path === "/skills-found?place=project%3Ap1"));
    assert.ok(button(v.d.body, "Unity Game ▾"));
    labelled(v.d.body, "Add ui")[0].dispatch("change", { target: { checked: true } });
    button(v.d.body, "Add").dispatch("click");
    await flush();
    assert.deepEqual(v.calls.filter((c) => c.method === "POST").at(-1)?.body, { paths: ["C:/a/ui"], place: "project:p1", on: false });
  });

  // (fails before: yes — the review of 12-10: one ticked in a project's own folders, then another place chosen, went
  // with that place, and Filament took it for a plain folder; a later write refused was named as the address typed)
  test("ticked in a project's own folders, then another place chosen: each goes with the place it was listed at; one refused is named", async () => {
    const game = kept("game-tools", { path: "C:/p/game/.claude/skills/game-tools" });
    const v = open({
      tab: "agents",
      reply: (path, method, body) => {
        if (path === "/skills-found?place=project%3Ap1") return { agents: [{ ...FOUND.agents[0], skills: [...FOUND.agents[0].skills, game] }, FOUND.agents[1]] };
        if (path === "/skills" && method === "POST") return body.place === "all" ? new Error("its folder is gone") : { ok: true, added: [{ name: "game-tools" }], skipped: [] };
        return undefined;
      },
    });
    await flush();
    button(v.d.body, "Choose a project ▾").dispatch("click");
    await flush();
    v.menus.at(-1).items[1].onClick();
    await flush();
    labelled(v.d.body, "Add game-tools")[0].dispatch("change", { target: { checked: true } });
    button(v.d.body, "Unity Game ▾").dispatch("click");
    await flush();
    v.menus.at(-1).items[0].onClick();
    await flush();
    assert.equal(labelled(v.d.body, "Add game-tools").length, 0, "not listed here");
    labelled(v.d.body, "Add ui")[0].dispatch("change", { target: { checked: true } });
    assert.match(textOf(v.d.body), /2 ticked to add/);
    button(v.d.body, "Add 2").dispatch("click");
    await flush();
    assert.deepEqual(v.calls.filter((c) => c.method === "POST" && c.path === "/skills").map((c) => c.body), [
      { paths: ["C:/p/game/.claude/skills/game-tools"], place: "project:p1", on: false },
      { paths: ["C:/a/ui"], place: "all", on: false },
    ]);
    assert.deepEqual(v.toasts, [["game-tools is added: tag it as $game-tools when you need it. Not added: ui: its folder is gone", undefined]]);
  });

  test("Write a new one: the hint follows the name typed; Make skill makes it on nowhere, and its page opens", async () => {
    const v = open({ tab: "new" });
    await flush();
    assert.match(textOf(v.d.body), /You'll tag it as \$ and its name\.\| Letters, digits, \. _ and -\./);
    assert.match(textOf(v.d.body), /What comes next\|Its page opens\./);
    // (changed with the owner's of 12-10: Library redesign — the foot's words said plainly)
    assert.match(textOf(v.d.body), /It works when you tag it; make it always on from its page/);
    assert.equal(buttonsOf(v.d.body).find((b) => textOf(b) === "Add")?.attrs.hidden, "", "no Add on this tab");
    const make = button(v.d.body, "Make skill");
    assert.ok("disabled" in make.attrs, "no name, nothing to make");
    const name = labelled(v.d.body, "Name")[0];
    name.value = "deploy-notes";
    name.dispatch("input");
    assert.match(textOf(v.d.body), /You'll tag it as \|\$deploy-notes\|\./);
    assert.ok(!("disabled" in make.attrs));
    labelled(v.d.body, "What it is for")[0].value = "How we deploy the shop";
    make.dispatch("click");
    await flush();
    assert.deepEqual(v.calls.filter((c) => c.method === "POST").at(-1)?.body, { make: "deploy-notes", description: "How we deploy the shop" }, "no place: it starts on nowhere");
    assert.deepEqual([v.d.closed, v.made, v.toasts.at(-1)], [true, ["deploy-notes"], ["deploy-notes is made. It is on nowhere: a message that tags it as $deploy-notes has the agent load it.", undefined]]);
  });

  test("a refusal stays in the dialog and says why; nothing is said added", async () => {
    const v = open({ reply: (path, method) => (path === "/skills" && method === "POST" ? new Error("git clone failed: repository not found") : undefined) });
    await flush();
    const typed = labelled(v.d.body, "A folder or a git address")[0];
    typed.value = "o/missing";
    typed.dispatch("input");
    button(v.d.body, "Add").dispatch("click");
    await flush();
    assert.equal(v.d.closed, false);
    assert.match(textOf(v.d.body), /git clone failed: repository not found/);
    assert.deepEqual([v.toasts, v.added()], [[], 0]);
    assert.ok(!("disabled" in button(v.d.body, "Add").attrs), "it can be tried again");
  });

  test("ticked ones added before the address failed: the dialog closes on them, and the toast says what did not go in", async () => {
    const v = open({ tab: "agents", reply: (path, method, body) => (path === "/skills" && method === "POST" ? (body.git ? new Error("repository not found") : { ok: true, added: [{ name: "ui" }], skipped: [] }) : undefined) });
    await flush();
    labelled(v.d.body, "Add ui")[0].dispatch("change", { target: { checked: true } });
    button(v.d.body, "From a link or folder").dispatch("click");
    const typed = labelled(v.d.body, "A folder or a git address")[0];
    typed.value = "o/missing";
    typed.dispatch("input");
    button(v.d.body, "Add").dispatch("click");
    await flush();
    assert.equal(v.d.closed, true);
    assert.deepEqual(v.toasts, [["ui is added: tag it as $ui when you need it. Not added: o/missing: repository not found", undefined]]);
    assert.equal(v.added(), 1);
  });

  // (fails before: yes — the body's bare min-height let it shrink under a long list without scrolling, so your agents'
  // skills ran over the foot and its Add; aqua.css, loaded after library.css, set the filter's padding back to 10px and
  // put the glass over its first letters: the scratch run of 12-10)
  test("the body under the tabs is the part that scrolls, the foot in sight; the filter's words clear its glass", () => {
    const css = readFileSync(new URL("../src/ui/harness/library/library.css", import.meta.url), "utf8");
    assert.match(css, /\n\.skl-add-body \{ flex: 0 1 400px; min-height: 160px;[^}]*overflow-y: auto;/);
    assert.match(css, /\n\.skl-search > \.skl-filter \{[^}]*padding-left: 31px;/, "held over .zc-input's own padding");
  });
});
