// @ts-check
// HarnessV4_Skills_Plan S1-6, the page half (the Designer's of 10-27; Product's Library redesign of 12-10): Library ›
// Skills on the fake DOM — the words a row, a toast and a confirm say; the list as Show for shows a place, each row with
// its Where button, a plugin's skills and commands under it, Filament's own, the search over all of them; a first
// visit's ways to add a skill; Add skills… with nothing ticked; a skill's own page. The server half is in
// skills-api.test.js.
// (fails before: Library › Abilities stood here; skills were a switch and a folder list in Settings › Instructions)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { agentsCard, bookLine, bringsWords, changeWords, filesShown, fromLine, metaWords, noTextLine, overWords, pageSpans, partsWords, removeWords, renderSkillPage, renderSkills, repoWords, shippedHint, skillsPlace, toastWords, updatedWords, whereWords } from "../src/ui/harness/library/skills.js";
import { LIBRARY_PAGES, parseRoute, routeFor } from "../src/ui/harness/lib/router.js";
import { fakeDrawIn, fakeH, recordingPopover, textOf, buttonsOf } from "./helpers/fake-dom.js";

const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const button = (/** @type {any} */ el, /** @type {string} */ words) => {
  const b = buttonsOf(el).find((x) => textOf(x) === words);
  assert.ok(b, `a button "${words}" in: ${textOf(el)}`);
  return b;
};
/** Every node under `el` named `label` for a screen reader. @param {any} el @param {string} label */
const labelled = (el, label) => {
  /** @type {any[]} */
  const out = [];
  const walk = (/** @type {any} */ n) => {
    if (!n || typeof n !== "object") return;
    if (n.attrs?.["aria-label"] === label) out.push(n);
    for (const k of n.kids || []) walk(k);
  };
  walk(el);
  return out;
};
/** The first node under `el` drawn for `key` (its `data-key`), or null. @param {any} el @param {string} key @returns {any} */
const keyed = (el, key) => {
  if (!el || typeof el !== "object") return null;
  if (el.attrs?.["data-key"] === key) return el;
  for (const k of el.kids || []) {
    const got = keyed(k, key);
    if (got) return got;
  }
  return null;
};
/** The names of a plugin's skills and commands as their rows show them. @param {any} el @returns {string[]} */
const partNames = (el) => (!el || typeof el !== "object" ? [] : [...(el.attrs?.class === "skl-part-name" ? [textOf(el)] : []), ...(el.kids || []).flatMap(partNames)]);

/** A skill as the list answers it. @param {Record<string, any>} [o] */
const skill = (o = {}) => ({ name: "unity-cli", kind: "linked", from: "codex", fromWords: "Codex", path: "C:/u/.agents/skills/unity-cli", description: "Run Unity from the command line", there: true, at: 1, on: { place: "all", label: "all chats", on: true, here: true, from: null }, places: [{ place: "all", label: "all chats", on: true }], ...o });
const listOf = (/** @type {Record<string, any>} */ o = {}) => ({ place: { place: "all", label: "all chats", projectId: null, chainId: null }, skills: [skill()], plugins: [], count: 1, most: 64, ...o });

/** The page on the fake DOM with a recording server, menu, popover, dialog, confirm and clipboard, on a first visit. @param {{ reply?: (path: string, method: string, body: any) => any, start?: string | null, confirm?: boolean }} [o] */
function pageWith(o = {}) {
  /** @type {{ path: string, method: string, body: any }[]} */
  const calls = [];
  /** @type {[string, string | undefined][]} */
  const toasts = [];
  /** @type {any[]} */
  const menus = [];
  /** @type {any[]} */
  const dialogs = [];
  /** @type {any[]} */
  const asks = [];
  /** @type {string[]} */
  const went = [];
  /** @type {string[]} */
  const copied = [];
  /** @type {Record<string, string>} */
  const kept = {};
  const { popover, pops } = recordingPopover();
  const api = async (/** @type {string} */ path, /** @type {any} */ opts = {}) => {
    const method = opts.method || "GET";
    calls.push({ path, method, body: opts.body });
    const r = o.reply ? await o.reply(path, method, opts.body) : undefined;
    if (r instanceof Error) throw r;
    if (r !== undefined) return r;
    if (path.startsWith("/memory/projects")) return { projects: [{ id: "p1", name: "Unity Game" }] };
    if (path.startsWith("/spaces/own")) return { spaces: [] };
    if (path.startsWith("/skills?")) return listOf();
    // (changed with the bug hunt of 12-10: found answers at /skills-found, beside /skills/:name)
    if (path.startsWith("/skills-found")) return { agents: [] };
    return { ok: true };
  };
  const body = fakeH("div");
  const acts = fakeH("span");
  const io = /** @type {any} */ ({
    h: fakeH, api,
    menu: (/** @type {any[]} */ items, /** @type {any} */ mo) => menus.push({ items, o: mo }),
    dialog: (/** @type {any} */ d) => { const rec = { ...d, closed: false, close() { if (rec.closed) return; rec.closed = true; d.onClose?.(); } }; dialogs.push(rec); return rec; },
    confirm: async (/** @type {any} */ q) => { asks.push(q); return o.confirm ?? true; },
    go: (/** @type {string} */ hash) => went.push(hash),
    popover, drawIn: fakeDrawIn,
    copy: async (/** @type {string} */ t) => { copied.push(t); },
    store: { getItem: (/** @type {string} */ k) => kept[k] ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { kept[k] = v; } },
  });
  return { body, acts, io, calls, toasts, menus, dialogs, asks, went, copied, pops, onToast: (/** @type {string} */ msg, /** @type {string | undefined} */ kind) => toasts.push([msg, kind]) };
}

describe("the words (pure)", () => {
  // (changed with the owner's of 12-10: Library redesign — a row says where it came from and, for a place shown, where
  // its state there comes from; where it is on is its Where button's, lib/where.js)
  test("a row's line, a git address, what a plugin brings, the strip's changes, the agents' card, Filament's own; a toast, Remove's warning by source, the page's line, over the most", () => {
    // the agents' names are the server's (fromWords): the page holds no table of them (FB 6)
    const came = [["linked", "claude-code", "Claude Code"], ["linked", "codex", "Codex"], ["linked", "folder", "a folder"], ["git", "git", "git"], ["made", "made", "made in Filament"], ["shipped", "filament", "Filament"]];
    assert.deepEqual(came.map(([kind, from, fromWords]) => metaWords({ kind, from, fromWords, path: "D:/notes/x", url: "https://github.com/ana-ruiz/agent-skills.git" })), [["From Claude Code's folder"], ["From Codex's folder"], ["From a folder", "D:/notes/x"], ["From git", "ana-ruiz/agent-skills"], ["Made in Filament"], ["Comes with Filament"]]);
    const at = (/** @type {any} */ on, /** @type {any[]} */ places = []) => metaWords({ kind: "made", from: "made", path: "x", on, places }, "project:shop");
    assert.deepEqual(at({ on: true, here: false, from: "all" }, [{ place: "all", label: "all chats", kind: "all", on: true }]), ["Made in Filament", "as All chats"]);
    assert.deepEqual(at({ on: true, here: false, from: "project:work" }, [{ place: "project:work", label: "Work", kind: "space", on: true }]), ["Made in Filament", "as Work"]);
    assert.deepEqual(at({ on: true, here: false, from: "filament" }), ["Made in Filament", "Filament's default"]);
    assert.deepEqual(at({ on: false, here: true, from: null }), ["Made in Filament"], "its own word here is the row's chip");
    assert.deepEqual(at({ on: false, here: false, from: null }, [{ place: "project:lumen", label: "Lumen", kind: "project", on: true }]), ["Made in Filament", "always on in Lumen"]);
    assert.deepEqual(at({ on: false, here: false, from: null }, [{ place: "project:a", label: "A", on: true }, { place: "project:b", label: "B", on: true }]), ["Made in Filament", "always on in 2 places"]);
    assert.deepEqual(at({ on: false, here: false, from: null }), ["Made in Filament"], "on nowhere is no fault: a tag loads it");
    assert.equal(whereWords([{ label: "all chats", on: true }, { label: "Unity Game", on: true }, { label: "Work", on: false }]), "on for all chats, Unity Game · off for Work");
    assert.equal(whereWords([{ label: "Work", on: false }]), "", "off where nothing beneath turns it on says nothing more");
    assert.equal(repoWords("git@github.com:o/r.git"), "o/r");
    assert.equal(repoWords("ssh://git@host.example/o/r"), "o/r");
    assert.equal(repoWords("owner/skills"), "owner/skills", "the short form as it is");
    assert.equal(bringsWords({ skills: ["a", "b"], commands: ["c"] }), "brings 2 skills and a command");
    assert.equal(bringsWords({ skills: ["a"], commands: [] }), "brings 1 skill");
    assert.equal(bringsWords({ skills: [], commands: ["c", "d"] }), "brings 2 commands");
    assert.equal(changeWords([]), "Nothing is changed for it yet.");
    assert.equal(changeWords([{ name: "pr-review", on: false }]), "1 change: $pr-review is off here.");
    assert.equal(changeWords([{ name: "pr-review", on: true }, { name: "Code review kit", on: true, plugin: true }]), "2 changes: $pr-review is always on here, Code review kit is on here.");
    assert.equal(changeWords([{ name: "a", on: true }, { name: "b", on: false }, { name: "c", on: true }]), "3 changes: $a, $b and 1 more are set here.");
    const free = { added: false, clash: null };
    assert.deepEqual(agentsCard([{ label: "Claude Code", skills: [free, free] }, { label: "Codex", skills: [free, { added: true }] }, { label: "Cursor", skills: [] }]), { n: 3, words: "Claude Code and Codex keep 3 skills on this computer, each for itself. Bring them in and every agent gets them." });
    assert.equal(agentsCard([{ label: "Codex", skills: [free] }])?.words, "Codex keeps 1 skill on this computer, each for itself. Bring them in and every agent gets them.");
    assert.equal(agentsCard([{ label: "Codex", skills: [{ added: true }, { added: false, clash: "x" }] }]), null, "none to add: no card");
    const guide = { name: "filament-guide", on: { on: true, from: "filament" } };
    const memory = { name: "filament-memory", on: { on: false, from: null } };
    assert.equal(shippedHint([guide, memory]), "$filament-guide is always on by Filament's default; the rest work when you tag them. Open one to read it or change where it's on.");
    assert.equal(shippedHint([memory]), "Each works when you tag it. Open one to read it or change where it's on.");
    assert.equal(shippedHint([{ ...memory, on: { on: true, from: null } }, guide], "project:shop"), "$filament-memory and $filament-guide are always on here. Open one to read it or change where it's on.");
    assert.equal(toastWords("unity-cli", true, "Unity Game", 52), "unity-cli is always on in Unity Game: about 52 tokens in every message, starting with each chat's next message.");
    assert.equal(toastWords("unity-cli", false, "Unity Game"), "unity-cli is off for Unity Game. Tag it as $unity-cli when you need it.");
    assert.equal(updatedWords("alpha", { changed: true, before: "aaa", now: "bbb", added: [{ name: "gamma" }, { name: "delta" }] }), "alpha is up to date: aaa → bbb. New in it: gamma, delta.");
    assert.equal(updatedWords("alpha", { changed: false, before: "aaa", now: "aaa" }), "alpha was up to date already.");
    assert.equal(removeWords({ kind: "linked", from: "codex", fromWords: "Codex" }), "The files stay in Codex's folder; Codex keeps loading it.");
    assert.equal(removeWords({ kind: "linked", from: "folder" }), "The folder stays; Filament stops reading it.");
    assert.equal(removeWords({ kind: "git", from: "git" }), "Filament's copy goes.");
    assert.equal(fromLine({ kind: "linked", from: "codex", fromWords: "Codex", path: "x" }), "From Codex's folder — Codex loads it itself; Filament gives it to the other agents.");
    assert.equal(overWords("Unity Game", 70, 64), "Unity Game has 70 skills on: its chats get the first 64, and 6 are left out.");
  });

  test("Skills takes Abilities' place in the Library, and a skill has an address of its own", () => {
    // Connectors is a part of Plugins & Connectors since the owner's of 11-09 (test/library-plugins-connectors.test.js).
    assert.deepEqual(LIBRARY_PAGES, ["agents", "skills", "memory", "plugins", "accounts"]);
    assert.equal(routeFor("library", { page: "skills", scope: "unity-cli" }), "#/library/skills/unity-cli");
    assert.deepEqual(parseRoute("#/library/skills/unity-cli"), { kind: "library", page: "skills", scope: "unity-cli" });
    // (fails before: yes — Hunter's find: an old bookmark of Abilities opened Agents and teams)
    assert.deepEqual(parseRoute("#/library/abilities"), { kind: "library", page: "skills", scope: "" }, "the old page's address opens what took its place");
    assert.deepEqual(parseRoute("#/library/nope"), { kind: "library", page: "agents", scope: "" }, "an unknown page, the first");
  });
});

// (changed with the owner's of 12-10: Library redesign — one Add skill, Show for in place of Always on in, a Where
// button in place of a switch, Copy always shown, three groups and a search over all of them)
describe("the list", () => {
  test("a row: its tag opens it, Copy beside it, its words and where it came from; its Where button says where it is always on and opens every place; one Add skill in the title row", async () => {
    const p = pageWith({ reply: (path) => (path === "/skills/unity-cli/where" ? { places: [{ place: "all", label: "all chats", kind: "all" }], at: { all: { on: true, set: true, from: null } }, chats: { on: 0, off: 0 } } : undefined) });
    renderSkills(p.body, { onToast: p.onToast, acts: p.acts }, p.io);
    await flush();
    assert.equal(textOf(p.acts), "Add skill");
    const row = keyed(p.body, "skill:unity-cli");
    assert.match(textOf(row), /^\$unity-cli\|Run Unity from the command line\|From Codex's folder\|Always on$/);
    button(row, "$unity-cli").dispatch("click");
    assert.deepEqual(p.went, ["#/library/skills/unity-cli"]);
    labelled(row, "Copy $unity-cli")[0].dispatch("click");
    await flush();
    assert.deepEqual(p.copied, ["$unity-cli"]);
    keyed(row, "where:skill:unity-cli").dispatch("click");
    await flush();
    assert.equal(p.pops.length, 1);
    assert.match(textOf(p.pops[0].body), /Where \$unity-cli is always on\|All chats\|On/);
    labelled(p.pops[0].body, "$unity-cli in All chats")[0].dispatch("click");
    await flush();
    assert.deepEqual(p.calls.find((c) => c.method === "POST"), { path: "/skills/unity-cli/on", method: "POST", body: { place: "all", on: false } });
    assert.deepEqual(p.toasts.at(-1), ["$unity-cli is on only when tagged in All chats, from each chat's next message.", undefined]);
    assert.ok(p.calls.filter((c) => c.path.startsWith("/skills?")).length >= 2, "the list read again after the write");
  });

  test("a project shown: Set for it on a skill it says itself, the strip says what changed, a plugin's skills and commands with their words, its Where button; over the most, said", async () => {
    const p = pageWith({
      reply: (path) =>
        path.startsWith("/skills?place=project")
          ? listOf({
              place: { place: "project:p1", label: "Unity Game" },
              skills: [skill({ on: { place: "project:p1", label: "Unity Game", on: false, here: true, from: null }, places: [{ place: "all", label: "all chats", kind: "all", on: true }, { place: "project:p1", label: "Unity Game", kind: "project", on: false }] })],
              plugins: [{ id: "linear@m", name: "linear", title: "Linear", skills: ["linear:triage"], commands: ["linear:standup"], about: { skills: { "linear:triage": "Triage Linear issues" }, commands: { "linear:standup": "Write the standup" } }, on: true, places: [{ place: "all", label: "all chats", kind: "all", on: true }] }],
              count: 70,
            })
          : undefined,
    });
    renderSkills(p.body, { onToast: p.onToast, start: "project:p1" }, p.io);
    await flush();
    assert.match(textOf(p.body), /Unity Game has 70 skills on: its chats get the first 64, and 6 are left out\./);
    assert.match(textOf(p.body), /Show for\|Unity Game\|Unity Game\| gets what's always on for All chats, plus the changes made for it\.\| \|1 change: \$unity-cli is off here\.\|Back to All chats/);
    const row = keyed(p.body, "skill:unity-cli");
    assert.match(textOf(row), /^\$unity-cli\|Set for Unity Game\|Run Unity from the command line\|From Codex's folder\|When tagged here$/);
    assert.match(String(keyed(row, "where:skill:unity-cli").attrs.class), /\bhere\b/, "its own word here, marked");
    const plugin = keyed(p.body, "plugin:linear@m");
    assert.match(textOf(plugin), /^Linear\|plugin\|brings 1 skill and a command\|On here\|Open plugin ›\|\$linear:triage\|Triage Linear issues\|\/linear:standup\|Write the standup\|A command: type it in a message$/);
    assert.equal(labelled(plugin, "Copy $linear:triage").length, 1);
    assert.equal(labelled(plugin, "Copy /linear:standup").length, 0, "a command is typed, not tagged");
    button(plugin, "Open plugin ›").dispatch("click");
    assert.deepEqual(p.went, ["#/library/plugins/linear%40m"]);
    keyed(plugin, "where:plugin:Linear").dispatch("click");
    await flush();
    assert.ok(p.calls.some((c) => c.path === "/plugins/installed/linear%40m/where"), "the whole plugin's places");
  });

  test("⋯: Copy, Open, Update from git for a git one, Remove from Filament… with its source's words; Filament's own has no Remove", async () => {
    const p = pageWith({ reply: (path) => (path.startsWith("/skills?") ? listOf({ skills: [skill({ kind: "git", from: "git", name: "pack", url: "https://github.com/o/pack.git" }), skill({ kind: "shipped", from: "filament", name: "filament-guide" })] }) : undefined) });
    renderSkills(p.body, { onToast: p.onToast }, p.io);
    await flush();
    assert.match(textOf(keyed(p.body, "skill:pack")), /From git\|·\|o\/pack/);
    labelled(p.body, "More for pack")[0].dispatch("click");
    assert.deepEqual(p.menus[0].items.map((/** @type {any} */ i) => i.label || i.type), ["Copy $pack", "Open", "Update from git", "separator", "Remove from Filament…"]);
    p.menus[0].items[4].onClick();
    await flush();
    assert.deepEqual(p.asks[0], { title: "Remove pack from Filament?", description: "It goes off every chat. Filament's copy goes.", confirmLabel: "Remove", destructive: true });
    assert.ok(p.calls.some((c) => c.method === "DELETE" && c.path === "/skills/pack"));
    button(p.body, "Show as a list").dispatch("click");
    labelled(p.body, "More for filament-guide")[0].dispatch("click");
    assert.deepEqual(p.menus.at(-1).items.map((/** @type {any} */ i) => i.label || i.type), ["Copy $filament-guide", "Open"]);
  });

  // (fails before: yes — Hunter's finds: a place whose list could not be read kept the last place's switches, which
  // then wrote to the new place from the old place's state; and Back to Skills had no place to come back to)
  test("a place that can't be read says why, with no Where buttons of another place's; the place shown is kept for Back to Skills", async () => {
    const p = pageWith({ reply: (path) => (path.startsWith("/skills?place=project") ? new Error("the project's settings can't be read") : undefined) });
    renderSkills(p.body, { onToast: p.onToast, acts: p.acts }, p.io);
    await flush();
    assert.ok(keyed(p.body, "where:skill:unity-cli"));
    button(p.body, "All chats").dispatch("click");
    await flush();
    p.menus.at(-1).items.find((/** @type {any} */ i) => i.label === "Unity Game").onClick();
    await flush();
    assert.match(textOf(p.body), /the project's settings can't be read/);
    assert.equal(keyed(p.body, "where:skill:unity-cli"), null, "no Where button from another place");
    assert.equal(skillsPlace(), "project:p1");
    button(p.body, "Back to All chats").dispatch("click");
    await flush();
    assert.equal(skillsPlace(), "all");
  });

  // (fails before: yes — the search went over your skills alone: Filament's own and your plugins' were never found;
  // and, Hunter's find, each letter painted the list again, field and all, so the field lost the focus)
  test("the search goes over every skill, yours, your plugins' by their words and Filament's own; the field stays the one typed in", async () => {
    const many = Array.from({ length: 13 }, (_, i) => skill({ name: `skill-${i}`, description: i === 3 ? "Ship a build" : "Other work" }));
    const plugins = [{ id: "linear@m", name: "linear", title: "Linear", skills: ["linear:triage", "linear:cycle"], commands: ["linear:standup"], about: { skills: { "linear:triage": "Sort the inbox", "linear:cycle": "Plan a cycle" }, commands: { "linear:standup": "Write the standup" } }, on: true, places: [] }];
    const p = pageWith({ reply: (path) => (path.startsWith("/skills?") ? listOf({ skills: [...many, skill({ kind: "shipped", from: "filament", name: "filament-memory", description: "What memory keeps" })], plugins, count: many.length }) : undefined) });
    renderSkills(p.body, { onToast: p.onToast, acts: p.acts }, p.io);
    await flush();
    const field = p.body.querySelector("skl-filter");
    assert.ok(field);
    assert.equal(field.attrs.placeholder, "Search all 17 skills");
    const names = () => [...buttonsOf(p.body).filter((b) => b.attrs.class === "skl-name").map((b) => textOf(b)), ...partNames(p.body)];
    field.dispatch("input", { target: { value: "ship" } });
    assert.equal(p.body.querySelector("skl-filter"), field, "the same field, still in the page");
    assert.deepEqual(names(), ["$skill-3"]);
    field.dispatch("input", { target: { value: "$filament-memory" } });
    assert.deepEqual(names(), ["$filament-memory"], "Filament's own, as a row");
    field.dispatch("input", { target: { value: "inbox" } });
    assert.deepEqual(names(), ["$linear:triage"], "a plugin's skill by its words");
    field.dispatch("input", { target: { value: "linear" } });
    assert.deepEqual(names(), ["$linear:triage", "$linear:cycle", "/linear:standup"], "a plugin's name finds all it brings");
    field.dispatch("input", { target: { value: "nothing like it" } });
    assert.match(textOf(p.body), /No skill holds those words\./);
    assert.equal(p.body.querySelector("skl-filter"), field);
  });

  test("none of yours: three ways to add one, the agents' card counting what they keep; How skills work after them on the first visit", async () => {
    const p = pageWith({ reply: (path) => (path.startsWith("/skills?") ? listOf({ skills: [] }) : path.startsWith("/skills-found") ? { agents: [{ agent: "codex", label: "Codex", folders: ["C:/h/.agents/skills"], skills: [{ name: "ui", added: false, clash: null }, { name: "unity-cli", added: false, clash: null }] }] } : undefined) });
    renderSkills(p.body, { onToast: p.onToast }, p.io);
    await flush();
    const yours = keyed(p.body, "yours");
    assert.match(textOf(yours), /^Yours\|none yet\|A skill someone sent you\|.*\|Add from a link or folder\|Your agents' skills\|Codex keeps 2 skills on this computer, each for itself\. Bring them in and every agent gets them\.\|Choose from 2…\|Write your own\|.*\|New skill…$/);
    const sections = p.body.querySelector("skl").kids.map((/** @type {any} */ k) => k.attrs["data-key"]);
    assert.deepEqual(sections, ["ao", "yours", "how"], "How skills work after the ways to add one");
    assert.match(textOf(keyed(p.body, "how")), /^How skills work\|shown on your first visit; the link at the top opens it again\|Hide\|/);
    button(yours, "New skill…").dispatch("click");
    assert.equal(p.dialogs.at(-1).title, "New skill");
    button(yours, "Add from a link or folder").dispatch("click");
    await flush();
    assert.equal(p.dialogs.at(-1).title, "Add skills");
  });
});

describe("Add skills…", () => {
  test("nothing ticked; one yours or clashing has no tick; ticked ones and a typed address go to the place the button names", async () => {
    const found = { agents: [
      { agent: "claude-code", label: "Claude Code", folders: ["C:/Users/a/.claude/skills"], where: ["~/.claude/skills"], skills: [{ name: "docs", description: "Editable docs", path: "C:/c/docs", added: false, clash: null }, { name: "pdf", description: "", path: "C:/c/pdf", added: true, clash: null }] },
      { agent: "codex", label: "Codex", folders: ["C:/Users/a/.codex/skills"], where: ["~/.agents/skills"], skills: [{ name: "ui", description: "Unity UI", path: "C:/x/ui", added: false, clash: null }, { name: "docs", description: "", path: "C:/x/docs", added: false, clash: "docs" }] },
    ] };
    const p = pageWith({ reply: (path, method) => (path.startsWith("/skills-found") ? found : path === "/skills" && method === "POST" ? { ok: true, added: [{ name: "ui" }], skipped: [] } : undefined) });
    renderSkills(p.body, { onToast: p.onToast, acts: p.acts }, p.io);
    await flush();
    // (changed with the owner's of 12-10: Library redesign — one Add skill)
    button(p.acts, "Add skill").dispatch("click");
    await flush();
    const d = p.dialogs[0];
    assert.deepEqual([d.title, d.description, d.wide], ["Add skills", "Into your skills: a tag loads one when you need it, and its switch turns it on for chats that should always have it.", true]);
    const text = textOf(d.body);
    assert.match(text, /Found on this computer\|Your agents keep these for themselves\./);
    assert.match(text, /Claude Code\|2 · ~\/\.claude\/skills/);
    assert.match(text, /Codex\|2 · ~\/\.agents\/skills/, "the folder that holds them, not the agent's first");
    assert.match(text, /In your skills already\./);
    assert.match(text, /Another skill is named docs: this one would be left out\./);
    const ticks = labelled(d.body, "Add ui");
    assert.equal(ticks.length, 1);
    assert.equal(labelled(d.body, "Add pdf").length, 0);
    assert.ok(!ticks[0].attrs.checked, "nothing ticked by default");
    const add = button(d.body, "Add");
    assert.ok("disabled" in add.attrs);
    ticks[0].dispatch("change", { target: { checked: true } });
    assert.ok(!("disabled" in add.attrs));
    const typed = labelled(d.body, "A folder or a git address")[0];
    typed.value = "owner/skills";
    add.dispatch("click");
    await flush();
    const posts = p.calls.filter((c) => c.method === "POST" && c.path === "/skills").map((c) => c.body);
    assert.deepEqual(posts, [{ paths: ["C:/x/ui"], place: "all", on: false }, { git: "owner/skills" }], "turned on nowhere: what it adds is tagged when needed");
    assert.equal(d.closed, true);
    assert.deepEqual(p.toasts[0], ["2 skills are added: tag one with $ and its name when you need it.", undefined]);
  });
});

describe("a skill's page", () => {
  test("where it came from, where it is on, what it costs; its files beside SKILL.md drawn; another file read; a made one is edited and saved", async () => {
    const page = { ...skill({ name: "game-rules", kind: "made", from: "made" }), text: "---\nname: game-rules\n---\n# Rules\nPlay fair.", files: [{ path: "references", dir: true, size: 0 }, { path: "references/01.md", dir: false, size: 9 }, { path: "SKILL.md", dir: false, size: 40 }], more: false, places: [{ place: "all", label: "all chats", on: true }], lineTokens: 12 };
    const p = pageWith({ reply: (path, method) => (path === "/skills/game-rules" ? page : path.startsWith("/skills/game-rules/file?") ? { path: "references/01.md", text: "# One\nThe board.", size: 16 } : method === "PUT" ? { ok: true } : undefined) });
    /** @type {string[]} */
    const head = [];
    renderSkillPage(p.body, "game-rules", { onToast: p.onToast, acts: p.acts, head: (t, l) => head.push(t, l) }, p.io);
    await flush();
    assert.deepEqual(head, ["game-rules", "Run Unity from the command line"]);
    const text = textOf(p.body);
    assert.match(text, /Made in Filament: written here\./);
    assert.match(text, /Always on in\|All chats\|Change…/);
    assert.match(text, /Every request where it is on: about 12 tokens; the rest loads only when it is used\./);
    assert.match(text, /Files\|references\/\|01\.md\|SKILL\.md/);
    assert.match(text, /SKILL\.md · 40 B/, "its size on disk, as its folder lists it");
    assert.equal(textOf(p.acts), "Remove…");
    button(p.body, "01.md").dispatch("click");
    await flush();
    assert.ok(p.calls.some((c) => c.path === "/skills/game-rules/file?path=references%2F01.md"));
    assert.match(textOf(p.body), /references\/01\.md · 16 B/);
    button(p.body, "SKILL.md").dispatch("click");
    await flush();
    button(p.body, "Edit").dispatch("click");
    const area = labelled(p.body, "game-rules's SKILL.md")[0];
    area.value = "---\nname: game-rules\n---\nPlay fairer.";
    button(p.body, "Save").dispatch("click");
    await flush();
    assert.deepEqual(p.calls.find((c) => c.method === "PUT"), { path: "/skills/game-rules/file", method: "PUT", body: { path: "SKILL.md", text: "---\nname: game-rules\n---\nPlay fairer." } });
  });

  // (fails before: yes — Hunter's finds: a slow file read landed over the one picked after it; a SKILL.md past what the
  // page reads was edited from its start and saved as the whole)
  test("a file read late does not cover the one picked after it; a SKILL.md longer than the page reads is not edited here", async () => {
    /** @type {(v: any) => void} */
    let release = () => {};
    const slow = new Promise((r) => { release = r; });
    const page = { ...skill({ name: "game-rules", kind: "made", from: "made" }), text: "---\nname: game-rules\n---\nRules.", files: [{ path: "a.md", dir: false, size: 5 }, { path: "b.md", dir: false, size: 5 }, { path: "SKILL.md", dir: false, size: 30 }], places: [], lineTokens: 9 };
    const p = pageWith({ reply: (path) => (path === "/skills/game-rules" ? page : path.endsWith("path=a.md") ? slow : path.endsWith("path=b.md") ? { path: "b.md", text: "Bee.", size: 4 } : undefined) });
    renderSkillPage(p.body, "game-rules", { onToast: p.onToast, acts: p.acts }, p.io);
    await flush();
    button(p.body, "a.md").dispatch("click");
    button(p.body, "b.md").dispatch("click");
    await flush();
    release({ path: "a.md", text: "Ay.", size: 3 });
    await flush();
    const view = p.body.querySelector("skl-view");
    assert.match(textOf(view), /b\.md · 4 B/);
    assert.doesNotMatch(textOf(view), /a\.md/, "the late one is not shown");

    const long = { ...page, cut: true, files: [{ path: "SKILL.md", dir: false, size: 1_400_000 }] };
    const q = pageWith({ reply: (path) => (path === "/skills/game-rules" ? long : undefined) });
    renderSkillPage(q.body, "game-rules", { onToast: q.onToast, acts: q.acts }, q.io);
    await flush();
    assert.match(textOf(q.body), /SKILL\.md · 1\.3 MB\|It is longer than the page reads: its start is shown, and it is edited in its folder/);
    assert.equal(buttonsOf(q.body).filter((b) => textOf(b) === "Edit").length, 0, "no Edit");
  });

  test("on nowhere: Turn on for… opens the places, a switch each", async () => {
    const page = { ...skill({ name: "books", kind: "linked", from: "folder" }), text: "x", files: [], places: [], lineTokens: 8 };
    const p = pageWith({ reply: (path) => (path === "/skills/books" ? page : path.startsWith("/skills/books/on?") ? { on: false, here: false, from: null } : undefined) });
    renderSkillPage(p.body, "books", { onToast: p.onToast, acts: p.acts }, p.io);
    await flush();
    assert.match(textOf(p.body), /Always on nowhere: tag it as \$books in a message when you need it\./);
    assert.match(textOf(p.body), /Read-only here: change it in its folder\./);
    button(p.body, "Turn on for…").dispatch("click");
    await flush();
    const d = p.dialogs[0];
    assert.equal(d.title, "Where books is on");
    labelled(d.body, "books for Unity Game")[0].dispatch("click");
    await flush();
    assert.deepEqual(p.calls.filter((c) => c.method === "POST").at(-1), { path: "/skills/books/on", method: "POST", body: { place: "project:p1", on: true } });
    assert.deepEqual(p.toasts.at(-1), ["books is always on in Unity Game: about 8 tokens in every message, starting with each chat's next message.", undefined]);
  });
});

// (fails before: yes — HarnessV4_Skills_Plan step 2, the Designer's of 10-27: a made skill carried no books, and nothing
// on the page made a skill)
describe("a made skill's Books, and New skill…", () => {
  const part = (/** @type {[number, number] | null} */ pages) => ({ file: "references/x/01.md", title: "x", pages, chars: 10 });
  const book = (/** @type {Record<string, any>} */ o = {}) => ({ id: "release-it", title: "release-it", name: "release-it.pdf", source: "sources/release-it.pdf", kind: "pdf", pages: 312, files: 1, split: "chapters", parts: Array.from({ length: 24 }, () => part([1, 2])), noText: [], at: 1, ...o });

  test("the words: how a book was split, its pages with no text, the files folded, Remove naming the books", () => {
    assert.equal(bookLine(book()), "312 pages · 24 parts, one per chapter");
    assert.equal(bookLine(book({ split: "pages", pages: 96, parts: Array.from({ length: 5 }, () => part([1, 20])) })), "96 pages · 5 parts of 20 pages — it has no chapters to split by");
    assert.equal(bookLine(book({ kind: "md", pages: null, split: "headings", parts: [part(null), part(null)] })), "2 parts, one per heading");
    assert.equal(bookLine(book({ kind: "txt", pages: null, split: "whole", parts: [part(null)] })), "1 part — it has no headings to split by");
    assert.equal(bookLine(book({ kind: "folder", pages: null, files: 37, split: "files", parts: Array.from({ length: 52 }, () => part(null)) })), "37 files · 52 parts, one per file and heading");
    assert.equal(partsWords(book({ pages: 1, parts: [part([1, 1])] })), "1 part, one per chapter");
    assert.equal(pageSpans([180, 140, 141, 142, 7]), "7, 140–142, 180");
    assert.equal(noTextLine(book({ noText: [140, 141, 142] })), "No text on pages 140–142 — blank, or scans: agents can't look up what is on them.");
    assert.equal(noTextLine(book()), "");
    const files = [
      { path: "references", dir: true, size: 0 }, { path: "references/INDEX.md", dir: false, size: 9 },
      { path: "references/release-it", dir: true, size: 0 }, ...Array.from({ length: 9 }, (_, i) => ({ path: `references/release-it/0${i}.md`, dir: false, size: 1 })),
      { path: "SKILL.md", dir: false, size: 40 },
    ];
    assert.deepEqual(filesShown(files, new Set()).map((f) => `${f.path}${f.folded ? ` · ${f.folded}` : ""}`), ["references", "references/INDEX.md", "references/release-it · 9", "SKILL.md"]);
    assert.equal(filesShown(files, new Set(["references/release-it"])).length, files.length, "opened: every file");
    assert.equal(removeWords({ kind: "made", from: "made", books: [book(), book()] }), "Its folder in Filament goes with everything in it: its SKILL.md and its 2 books.");
  });

  test("Books on its page: a row a book, its split and its pages with no text; one taken out after a confirm; a book's name shows its parts", async () => {
    const page = { ...skill({ name: "release", kind: "made", from: "made" }), text: "---\nname: release\n---\nShip.", files: [{ path: "references", dir: true, size: 0 }, { path: "references/INDEX.md", dir: false, size: 9 }, { path: "SKILL.md", dir: false, size: 30 }], places: [], lineTokens: 9, books: [book({ noText: [140, 141] })], readsPdf: true, pagesPerPart: 20 };
    const p = pageWith({ reply: (path, method) => (path === "/skills/release" ? page : path.startsWith("/skills/release/file?") ? { text: "# release's library\n\n## release-it\n", size: 30 } : method === "DELETE" ? { ok: true, removed: "release-it.pdf", books: [] } : undefined) });
    /** @type {string[]} */
    const crafted = [];
    renderSkillPage(p.body, "release", { onToast: p.onToast, acts: p.acts, onCraft: (/** @type {string} */ name) => void crafted.push(name) }, p.io);
    await flush();
    const text = textOf(p.body);
    assert.match(text, /Books\|1 book · 24 parts\|Craft it in a chat…\|Add books…\|release-it\.pdf\|312 pages · 24 parts, one per chapter\|No text on pages 140–141/);
    assert.match(text, /Agents search the parts by words and read only the passage they need/);
    assert.equal(p.body.querySelector("is-warn"), null, "two blank pages of 312 are any book's: said, not in the warning's colour");
    assert.doesNotMatch(text, /Made here: Edit writes its SKILL\.md/, "a made skill's foot would repeat its From line");
    button(p.body, "release-it.pdf").dispatch("click");
    await flush();
    assert.ok(p.calls.some((c) => c.path === "/skills/release/file?path=references%2FINDEX.md"), "its name shows the table of contents");
    // (fails before: yes — the button opened a dialog whose model wrote the skill in the background)
    button(p.body, "Craft it in a chat…").dispatch("click");
    await flush();
    assert.deepEqual([crafted, p.dialogs.length], [["release"], 0], "its crafter chat opens, no dialog");
    labelled(p.body, "Remove release-it.pdf…")[0].dispatch("click");
    await flush();
    assert.deepEqual(p.asks[0], { title: "Remove release-it.pdf?", description: "Its 24 parts and Filament's copy of it go; agents can no longer look anything up in it. Your own file stays where it is.", confirmLabel: "Remove", destructive: true });
    assert.ok(p.calls.some((c) => c.method === "DELETE" && c.path === "/skills/release/books/release-it"));
    assert.deepEqual(p.toasts.at(-1), ["release-it.pdf is removed from release's books.", undefined]);
  });

  test("Add books…: files dropped on Books are picked, one of another kind said; each sent on its own; all added, a toast; some not, the dialog says which", async () => {
    const page = { ...skill({ name: "release", kind: "made", from: "made" }), text: "x", files: [], places: [], lineTokens: 9, books: [], readsPdf: false, pagesPerPart: 20 };
    /** @type {any[]} */
    let answers = [];
    const p = pageWith({ reply: (path, method) => (path === "/skills/release" ? page : method === "POST" && path === "/skills/release/books" ? answers.shift() : undefined) });
    p.io.base64 = async (/** @type {any} */ f) => `b64:${f.name}`;
    renderSkillPage(p.body, "release", { onToast: p.onToast, acts: p.acts }, p.io);
    await flush();
    assert.match(textOf(p.body), /No books yet\. Add a PDF, a Markdown or text file, or a folder of them/);
    assert.doesNotMatch(textOf(p.body), /Craft it in a chat…/, "no crafter where the page was given none");
    const books = p.body.querySelector("skl-books");
    books.dispatch("drop", { dataTransfer: { files: [{ name: "guide.md", size: 2048 }, { name: "notes.txt", size: 10 }, { name: "photo.png", size: 5 }] } });
    const d = p.dialogs[0];
    assert.deepEqual([d.title, d.description], ["Add books", "Into release · agents look things up in them"]);
    const sheet = textOf(d.body);
    assert.match(sheet, /This computer has no pdftotext, so PDFs can't be added/);
    assert.match(sheet, /guide\.md\|Markdown · 2\.0 KB\|notes\.txt\|Text · 10 B\|photo\.png\|Filament reads PDF, Markdown and text files only\./);
    assert.match(sheet, /2 books to add/);
    assert.match(sheet, /a PDF without them, every 20 pages/);
    answers = [{ added: [book({ name: "guide.md", id: "guide", kind: "md", pages: null, split: "headings", parts: [part(null), part(null)] })], skipped: [] }, { added: [book({ name: "notes.txt", id: "notes", kind: "txt", pages: null, split: "whole", parts: [part(null)] })], skipped: [] }];
    button(d.body, "Add").dispatch("click");
    await flush();
    const posts = p.calls.filter((c) => c.method === "POST").map((c) => c.body);
    assert.deepEqual(posts, [{ files: [{ name: "guide.md", data: "b64:guide.md" }] }, { files: [{ name: "notes.txt", data: "b64:notes.txt" }] }], "one file a request: the count is true");
    assert.equal(d.closed, true);
    assert.deepEqual(p.toasts.at(-1), ["Added 2 books to release: 3 parts.", undefined]);

    // Some not added: the dialog stays and says which.
    renderSkillPage(p.body, "release", { onToast: p.onToast, acts: p.acts }, p.io);
    await flush();
    button(p.body.querySelector("skl-books"), "Add books…").dispatch("click");
    const d2 = p.dialogs.at(-1);
    const path = labelled(d2.body, "A file or folder on this computer")[0];
    path.value = "C:\\Books";
    path.dispatch("input");
    answers = [{ added: [book({ name: "a.pdf", id: "a" })], skipped: [{ name: "scan.pdf", why: "no text: a scanned PDF needs OCR, which Filament does not do" }] }];
    button(d2.body, "Add").dispatch("click");
    await flush();
    assert.deepEqual(p.calls.filter((c) => c.method === "POST").at(-1)?.body, { paths: ["C:\\Books"] });
    assert.equal(d2.closed, false);
    assert.match(textOf(d2.body), /Added 1 of 2\|a\.pdf\|312 pages · 24 parts, one per chapter\|scan\.pdf\|Not added: no text: a scanned PDF needs OCR, which Filament does not do\|+Done/);
  });

  // (changed with the owner's of 12-10: Library redesign — New skill… is a first visit's card, and Add skill's)
  test("New skill…: a name and what it is for; made on nowhere, its page opened", async () => {
    const p = pageWith({ reply: (path, method) => (method === "POST" && path === "/skills" ? { ok: true, added: [{ name: "release-checks" }], skipped: [], place: null } : path.startsWith("/skills?") ? listOf({ skills: [] }) : undefined) });
    renderSkills(p.body, { onToast: p.onToast, acts: p.acts }, p.io);
    await flush();
    button(p.body, "New skill…").dispatch("click");
    const d = p.dialogs[0];
    assert.deepEqual([d.title, d.description], ["New skill", "Made in Filament: you write it here and give it books to look things up in."]);
    const make = buttonsOf(d.body).find((b) => textOf(b) === "Make skill");
    assert.ok("disabled" in make.attrs, "no name, nothing to make");
    const name = labelled(d.body, "Name")[0];
    name.value = "release-checks";
    name.dispatch("input");
    labelled(d.body, "What it is for")[0].value = "How a release is checked, from the release book";
    make.dispatch("click");
    await flush();
    assert.deepEqual(p.calls.filter((c) => c.method === "POST").at(-1)?.body, { make: "release-checks", description: "How a release is checked, from the release book" }, "no place: it starts on nowhere");
    assert.deepEqual([d.closed, p.went.at(-1), p.toasts.at(-1)], [true, "#/library/skills/release-checks", ["release-checks is made. It is on nowhere: a message that tags it as $release-checks has the agent load it.", undefined]]);
  });
});
