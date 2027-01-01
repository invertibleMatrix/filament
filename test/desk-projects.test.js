// @ts-check
// What only another machine has, in this one's left bar, as its own bar has it (the owner's of 12-29: "in scenario
// number one the left bar should be same"): a project's menu and its Space rows, its chats in the list by time, their
// cards, their Pin, and its archived chats — on the real bar, told by the app's own watch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWatch } from "../desktop/lib/watch.js";
import { MIN, T, all, api, bar, chat, deskOf, every, turn, wordsOf } from "./helpers/desk-bar.js";
import { until } from "./helpers/wait.js";
import { closeOverlays } from "../src/ui/harness/lib/ui.js";

const PC = { id: "pc", name: "Desk" };
const MAC = { id: "mac", name: "MacBook" };
const SRV = { id: "srv", name: "Server" };
const g = /** @type {any} */ (globalThis);

/** A project's record, and what a chat says of it. @param {string} id @param {Record<string, any>} [o] */
const project = (id, o = {}) => ({ id, name: id, cwd: `/w/${id}`, last_seen: T - 600 * MIN, ...o });
/** @param {string} id */
const inIt = (id) => ({ project: id, projectName: id, cwd: `/w/${id}`, turns: 2 });
const here = () => ({ sessions: [chat("h1", "Here now", 10, inIt("app")), chat("h2", "Here last week", 9 * 24 * 60, inIt("app"))], projects: [project("app")], runs: [] });
const there = (/** @type {any} */ o = {}) => ({
  sessions: [chat("t1", "Port the shaders", 20, { ...inIt("engine"), unread: false }), chat("t2", "Old idea", 12 * 24 * 60, inIt("engine"))],
  projects: [project("engine"), project("attic", { archived: true })],
  runs: [],
  spaces: { open: { engine: 3 }, back: {}, own: [], routines: { engine: { failed: true } }, watchers: {}, apps: { engine: [{ name: "pulse", title: "Pulse", type: "app", v: 1, state: "kept", draft: false, paused: true, liveV: 1, sources: {} }, null, { sources: 7 }] } },
  ...o,
});

/** What the app is asked of other machines, answered by `answers`. @param {Record<string, any>} [answers] */
const asks = (answers = {}) => {
  /** @type {any[]} */
  const asked = [];
  g.filamentMachines.call = async (/** @type {any} */ p) => {
    asked.push(p);
    const a = answers[p.op];
    return (typeof a === "function" ? a(p) : a) ?? { ok: true, status: 200, json: { ok: true } };
  };
  return asked;
};
/** The menu a press opened: each item's words, whether it is off, its press. */
const menuNow = () => {
  const m = all(document.body, "zc-menu").at(-1);
  const labelOf = (/** @type {any} */ i) => String((all(i, "zc-menu-label-line")[0] || all(i, "zc-menu-text")[0] || i).textContent);
  return { labels: () => all(m, "zc-menu-item").map(labelOf), off: () => all(m, "zc-menu-item").every((i) => i.hasAttribute("disabled")), words: () => String(m.textContent), press: (/** @type {RegExp} */ re) => all(m, "zc-menu-item").find((i) => re.test(labelOf(i))).dispatch("click") };
};
/** @param {any} host @param {string} name */
const group = (host, name) => all(host, "sess-group").find((d) => wordsOf(d, "proj") === name);
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
/** The dialog's own button of these words pressed. @param {RegExp} re */
const answer = async (re) => {
  await until(() => every(document.body).some((x) => x.getAttribute?.("role") === "dialog"), "a dialog");
  const d = every(document.body).filter((x) => x.getAttribute?.("role") === "dialog").at(-1);
  const said = d.textContent;
  every(d).find((x) => String(x.tagName).toLowerCase() === "button" && re.test(x.textContent)).dispatch("click");
  await settle();
  return said;
};

test("a project only another machine has shows its Space there first, with its routines and apps, opened on that machine's whole page", async () => {
  /** @type {string[]} */
  const whole = [];
  const { host } = await bar(here(), await deskOf(PC, [[MAC, there()]]), { more: { openWhole: (/** @type {any} */ m, /** @type {string} */ route) => void whole.push(`${m.id} ${route}`) } });
  const engine = group(host, "engine");
  const [space] = all(engine, "space-row");
  assert.deepEqual([wordsOf(space, "sess-title"), wordsOf(space, "space-row-facts")], ["Space", "3 tasks"]);
  assert.deepEqual(all(engine, "space-app-row").map((r) => [wordsOf(r, "sess-title"), all(r, "sdb-dot").length]), [["Routines", 1], ["Pulse · paused", 0]], "a failed routine's dot; what is no app, none");
  space.click();
  all(engine, "space-app-row")[1].click();
  assert.deepEqual(whole, ["mac #/space/engine", "mac #/space/engine/pulse"]);
  assert.equal(all(group(host, "app"), "space-row").length, 0, "none under a project here");
});

test("its menu is a project's own, each item done on its machine and asked about in the same words", async () => {
  /** @type {string[]} */
  const said = [];
  /** @type {string[]} */
  const whole = [];
  const { host } = await bar(here(), await deskOf(PC, [[MAC, there()]]), { more: { onToast: (/** @type {string} */ w) => void said.push(w), openWhole: (/** @type {any} */ m, /** @type {string} */ route) => void whole.push(`${m.id} ${route}`) } });
  const asked = asks({ "project-goes": { ok: true, json: { words: "Its Space goes too: 3 tasks", kept: "" } } });
  const open = (by = "contextmenu") => {
    const head = every(group(host, "engine")).find((x) => String(x.tagName).toLowerCase() === "summary");
    if (by === "contextmenu") head.dispatch("contextmenu", {});
    else every(head).find((x) => x.getAttribute?.("title") === "project menu").dispatch("click");
    return menuNow();
  };
  assert.deepEqual(open("button").labels(), ["Open its Space", "Copy path", "Delete Space…", "Archive project", "Delete project"]);
  closeOverlays();
  open().press(/^Open its Space/);
  assert.deepEqual(whole, ["mac #/space/engine"]);
  open().press(/^Archive project/);
  await settle();
  assert.deepEqual(asked.at(-1), { op: "project-archive", machine: "mac", project: "engine" });
  assert.match(said.at(-1) || "", /^Project archived on MacBook: its chats stay/);
  open().press(/^Delete project/);
  const words = await answer(/^Delete$/);
  assert.match(words, /It is on MacBook\..*Its Space goes too: 3 tasks.*The folder and its files stay\./);
  assert.deepEqual(asked.slice(-2).map((p) => p.op), ["project-goes", "project-delete"]);
  assert.equal(said.at(-1), "Project deleted on MacBook");
  // A refusal there is said in that machine's words.
  asks({ "project-archive": { ok: false, words: "MacBook refused it: pair again" } });
  open().press(/^Archive project/);
  await settle();
  assert.equal(said.at(-1), "MacBook refused it: pair again");
});

test("a project with no Space there offers one, or its deleted one back; a machine that is off, nothing but why", async () => {
  const none = there({ spaces: { open: {}, back: { engine: 5 }, own: [] } });
  const { host, tell } = await bar(here(), await deskOf(PC, [[MAC, none]]));
  const open = () => {
    every(group(host, "engine")).find((x) => String(x.tagName).toLowerCase() === "summary").dispatch("contextmenu", {});
    return menuNow();
  };
  assert.deepEqual(open().labels().slice(0, 3), ["Open its page", "Make a Space", "Bring back its Space"]);
  assert.equal(all(group(host, "engine"), "space-row").length, 0);
  closeOverlays();
  tell(await deskOf(PC, [[MAC, there(), "offline"]]));
  assert.ok(all(group(host, "engine"), "space-row")[0].classList.contains("is-away"));
  const off = open();
  assert.match(off.words(), /MacBook is offline/);
  assert.equal(off.off(), true, "nothing is done there while it does not answer");
});

// (fails before: yes — it had a project's menu, whose Delete Space… that machine refuses)
test("a Space of the person's own there: opened from here, kept or deleted on its own page", async () => {
  const f = there();
  f.spaces.own = /** @type {any} */ ([{ project: "engine", name: "Engine", folder: "/w/engine" }]);
  const { host } = await bar(here(), await deskOf(PC, [[MAC, f]]));
  every(group(host, "engine")).find((x) => String(x.tagName).toLowerCase() === "summary").dispatch("contextmenu", {});
  assert.deepEqual(menuNow().labels(), ["Open its Space", "Copy path"]);
});

test("a repository two machines have and this one has not: one group, each machine's menu under its name", async () => {
  const remoteKey = "github.com/o/engine";
  const of = (/** @type {string} */ id) => there({ sessions: [chat(`${id}-1`, `On ${id}`, 20, { ...inIt("engine"), remoteKey })] });
  const { host } = await bar(here(), await deskOf(PC, [[MAC, of("mac")], [SRV, of("srv")]]));
  const asked = asks();
  assert.equal(all(host, "sess-group").filter((d) => wordsOf(d, "proj") === "engine").length, 1);
  assert.equal(all(group(host, "engine"), "space-row").length, 2, "each one's Space");
  every(group(host, "engine")).find((x) => String(x.tagName).toLowerCase() === "summary").dispatch("contextmenu", {});
  const m = menuNow();
  assert.match(m.words(), /MacBook.*Open its Space.*Server.*Open its Space/);
  assert.equal(m.labels().length, 10);
  m.press(/^Archive project/);
  await settle();
  assert.deepEqual(asked, [{ op: "project-archive", machine: "mac", project: "engine" }]);
});

// (fails before: yes — by time, the list held this computer's chats alone)
test("by time, every machine's chats stand in one list, each under its day with its project; a chat Now shows stands there alone", async () => {
  const busy = there();
  busy.sessions.push(chat("t3", "At work there", 1, inIt("engine")));
  /** @type {any} */ (busy).runs = [turn("r1", "t3", "running", 0)];
  const { host } = await bar(here(), await deskOf(PC, [[MAC, busy]]), { by: "grouped" });
  const listed = every(host).flatMap((el) => {
    if (el.classList?.contains("sess-group-label")) return [`# ${el.textContent}`];
    return el.classList?.contains("sess-row") ? [wordsOf(el, "sess-title")] : [];
  });
  assert.deepEqual(listed.filter((x) => !x.startsWith("#")), ["Here now", "Port the shaders", "Here last week", "Old idea"]);
  assert.ok(listed.indexOf("Port the shaders") < listed.indexOf("Here last week") && listed.lastIndexOf("# Older") !== 0);
  const theirs = all(host, "sess-row").find((r) => wordsOf(r, "sess-title") === "Port the shaders");
  assert.equal(wordsOf(theirs, "row-proj"), "engine");
  assert.ok(all(host, "now-row").some((r) => wordsOf(r, "now-title") === "At work there"));
  assert.ok(all(host, "space-row").some((r) => wordsOf(r, "sess-title") === "engine"), "its Space under Spaces, named for its project");
});

test("a row of theirs has the card and the Pin this computer's rows have: its turns and last words read from its machine once, again only after it was used", async () => {
  const { host, tell } = await bar(here(), await deskOf(PC, [[MAC, there()]]));
  Object.assign(g.window, { setTimeout, clearTimeout, setInterval, clearInterval });
  document.body.append(/** @type {any} */ (host));
  let turns = 7;
  const asked = asks({ about: () => ({ ok: true, json: { turns, last: "The shaders are ported." } }) });
  const rowNow = () => all(host, "sess-row").find((r) => wordsOf(r, "sess-title") === "Port the shaders");
  const pin = every(rowNow()).find((x) => x.classList?.contains("pin"));
  pin.dispatch("click");
  assert.deepEqual(asked, [{ op: "pin", machine: "mac", chat: "t1", on: true }]);
  assert.equal(rowNow().getAttribute("title"), null, "no tooltip beside its card");
  const hover = async () => {
    const row = rowNow();
    row.matches = (/** @type {string} */ s) => s === ":hover";
    row.dispatch("pointerover", { target: row, currentTarget: row, buttons: 0 });
    await until(() => all(document.body, "chat-card").length > 0, "its card");
    await settle();
    const said = all(document.body, "chat-card").at(-1).textContent;
    row.dispatch("pointerleave", { currentTarget: row });
    return said;
  };
  assert.match(await hover(), /Port the shaders.*engine.*7 turns.*On MacBook.*The shaders are ported\./);
  await hover();
  assert.equal(asked.filter((p) => p.op === "about").length, 1, "asked once for the chat as it stands");
  const used = there();
  used.sessions[0] = chat("t1", "Port the shaders", 5, inIt("engine"));
  turns = 8;
  tell(await deskOf(PC, [[MAC, used]]));
  assert.match(await hover(), /8 turns/);
  tell(await deskOf(PC, [[MAC, used, "offline"]]));
  assert.match(await hover(), /MacBook is offline: its chats as they last stood/);
  assert.equal(every(rowNow()).some((x) => x.classList?.contains("pin")), false, "no Pin while it does not answer");
});

// (fails before: yes — the Archived view listed this computer's alone, and none there could be brought back from here)
test("Show archived lists every machine's archived chats, those of an archived project too, and brings one back; a machine that is off is named, and read once it answers", async () => {
  const old = { chain: "z1", title: "Put away there", project: "engine", projectId: "engine", cwd: "/w/engine", when: T - 90 * MIN, archived: true, kind: "interactive" };
  let left = [old];
  /** @type {string[]} */
  const said = [];
  const mine = here();
  mine.sessions.push(chat("h9", "Put away here", 100, { ...inIt("app"), archived: true }));
  const coming = { key: () => "", of: () => null, take() {}, act() {} };
  const { host, tell, sb } = await bar(mine, await deskOf(PC, [[MAC, there()], [SRV, there(), "offline"]]), { more: { coming, onToast: (/** @type {string} */ w) => void said.push(w) } });
  const asked = asks({
    archived: (/** @type {any} */ p) => ({ ok: true, json: { chats: p.project ? [{ ...old, chain: "z2", title: "In the attic", project: "attic", projectId: "attic", archived: false }] : left, more: false } }),
    unarchive: { ok: true, json: { threadsBack: ["z3"], foldersNotMade: [] } },
  });
  const press = (/** @type {RegExp} */ re) => every(document.body).find((x) => x.getAttribute?.("role") === "menuitemcheckbox" && re.test(x.textContent)).click();
  every(host).find((x) => x.getAttribute?.("aria-label") === "Filter and sort").click();
  press(/Show archived/);
  closeOverlays();
  const titles = () => all(host, "sess-row").map((r) => wordsOf(r, "sess-title"));
  await until(() => titles().includes("In the attic"), "the archived chats there");
  assert.deepEqual(titles().sort(), ["In the attic", "Put away here", "Put away there"]);
  assert.deepEqual(asked.map((p) => [p.op, p.machine, p.project ?? "", p.page]), [["archived", "mac", "", 0], ["archived", "mac", "attic", 0]], "the one that is off is not asked");
  assert.match(host.textContent, /Server's archived chats are not all listed: Server is offline/);
  // Brought back: the list read again without it.
  const row = all(host, "sess-row").find((r) => wordsOf(r, "sess-title") === "Put away there");
  row.dispatch("contextmenu", {});
  const m = menuNow();
  assert.ok(m.labels().includes("Unarchive") && !m.labels().includes("Archive"));
  left = [];
  m.press(/^Unarchive/);
  await until(() => !titles().includes("Put away there"), "it left the Archived view");
  assert.deepEqual(asked.find((p) => p.op === "unarchive"), { op: "unarchive", machine: "mac", chat: "z1" });
  assert.equal(said.at(-1), "Put away there and its thread are back");
  // The one that was off answers.
  tell(await deskOf(PC, [[MAC, there()], [SRV, there()]]));
  await until(() => asked.some((p) => p.op === "archived" && p.machine === "srv"), "the other machine asked once it answers");
  await settle();
  assert.doesNotMatch(host.textContent, /Server is offline/);
  // One that said them all goes off: they stay, greyed, and none is missing.
  tell(await deskOf(PC, [[MAC, there(), "offline"], [SRV, there()]]));
  await sb.load();
  await settle();
  const attic = all(host, "sess-row").filter((r) => wordsOf(r, "sess-title") === "In the attic").find((r) => r.getAttribute("data-machine") === "mac");
  assert.ok(attic?.classList.contains("is-away"));
  assert.doesNotMatch(host.textContent, /not all listed/);
});

// (fails before: yes — the review of 2027-01-01: the thread's own record alone came back, and its lead's machine kept it archived)
test("in the Archived view, a thread that runs on another machine than its lead comes back through its lead's machine, this one or a third", async () => {
  const on = { project: "engine", projectId: "engine", cwd: "/w/engine", when: T - 90 * MIN, archived: true, kind: "interactive" };
  const mine = here();
  mine.sessions.push(chat("s-mine", "As briefed here", 100, { ...inIt("app"), archived: true, there: { machine: { id: "mac", name: "MacBook" }, chat: "z1", state: "archived" } }));
  const chats = /** @type {Record<string, any[]>} */ ({
    mac: [{ ...on, chain: "z1", title: "Led from here", from: "PC", leadThere: { machine: "pc", chat: "h1" } }, { ...on, chain: "z2", title: "Led from the server", from: "Server", leadThere: { machine: "srv", chat: "v1" } }],
    srv: [{ ...on, chain: "s-srv", title: "As briefed there", threadOf: "v1", runsOn: { machine: { id: "mac", name: "MacBook" }, chat: "z2", state: "archived" } }],
  });
  const { host } = await bar(mine, await deskOf(PC, [[MAC, there()], [SRV, there()]]), { more: { coming: { key: () => "", of: () => null, take() {}, act() {} } } });
  const asked = asks({ archived: (/** @type {any} */ p) => ({ ok: true, json: { chats: p.project ? [] : chats[p.machine], more: false } }), unarchive: { ok: true, json: {} } });
  every(host).find((x) => x.getAttribute?.("aria-label") === "Filter and sort").click();
  every(document.body).find((x) => x.getAttribute?.("role") === "menuitemcheckbox" && /Show archived/.test(x.textContent)).click();
  closeOverlays();
  const row = (/** @type {string} */ title) => all(host, "sess-row").find((r) => wordsOf(r, "sess-title") === title);
  await until(() => row("Led from here") && row("As briefed there"), "the archived chats of both");
  /** @type {string[]} */
  const patched = [];
  const before = g.fetch;
  g.fetch = async (/** @type {string} */ url, /** @type {any} */ o) => (o?.method === "PATCH" && patched.push(String(url)), before(url, o));
  for (const title of ["Led from here", "Led from the server"]) {
    row(title).dispatch("contextmenu", {});
    menuNow().press(/^Unarchive/);
    closeOverlays();
  }
  await settle();
  assert.deepEqual(asked.filter((p) => p.op === "unarchive"), [{ op: "unarchive", machine: "srv", chat: "s-srv" }]);
  assert.deepEqual(patched, ["/api/sessions/s-mine/settings"]);
});

// (fails before: yes — the row kept its old name and pin, and a machine whose read failed was never asked again)
test("in the Archived view, a press on a chat there reads its machine's again, once a time; a read that failed keeps what it had and is asked again", async () => {
  const old = { chain: "z1", title: "Put away there", project: "engine", projectId: "engine", cwd: "/w/engine", when: T - 90 * MIN, archived: true, kind: "interactive" };
  const { host, tell } = await bar(here(), await deskOf(PC, [[MAC, there()]]));
  let pinned = false;
  let fails = false;
  /** @type {(() => void)[]} */
  const held = [];
  let holds = false;
  const asked = asks({
    archived: async (/** @type {any} */ p) => {
      if (holds) await new Promise((r) => held.push(() => r(undefined)));
      return fails ? { ok: false, words: "MacBook did not answer in time" } : { ok: true, json: { chats: p.project ? [] : [{ ...old, pinned }], more: false } };
    },
    pin: () => ((pinned = true), { ok: true, json: {} }),
  });
  const reads = () => asked.filter((p) => p.op === "archived" && !p.project).length;
  every(host).find((x) => x.getAttribute?.("aria-label") === "Filter and sort").click();
  every(document.body).find((x) => x.getAttribute?.("role") === "menuitemcheckbox" && /Show archived/.test(x.textContent)).click();
  closeOverlays();
  const row = () => all(host, "sess-row").find((r) => wordsOf(r, "sess-title") === "Put away there");
  await until(() => !!row(), "the archived chat there");
  // The app tells the desk every few seconds: nothing is read for it.
  for (let i = 0; i < 3; i++) tell(await deskOf(PC, [[MAC, there()]]));
  await settle();
  assert.equal(reads(), 1);
  every(row()).find((x) => x.classList?.contains("pin")).dispatch("click");
  await until(() => row()?.classList.contains("pinned"), "its pin shows");
  assert.equal(reads(), 2);
  // Two presses while a read runs: one read more after it.
  holds = true;
  for (let i = 0; i < 3; i++) every(row()).find((x) => x.classList?.contains("pin")).dispatch("click");
  await settle();
  assert.equal(reads(), 3);
  [holds, fails] = [false, true];
  held.splice(0).forEach((go) => go());
  await until(() => /archived chats are not all listed: MacBook did not answer in time/.test(host.textContent), "said why");
  await settle();
  assert.equal(reads(), 4);
  assert.ok(row(), "what it said before stays");
  fails = false;
  const clock = Date.now;
  try {
    Date.now = () => clock() + 11_000;
    tell(await deskOf(PC, [[MAC, there()]]));
    await until(() => !/not all listed/.test(host.textContent), "asked again by itself");
  } finally { Date.now = clock; }
});

test("by time, no chat anywhere says so; every one of them in Now or pinned does not", async () => {
  const none = { sessions: [], projects: [project("app")], runs: [] };
  const only = there({ sessions: [chat("t1", "Port the shaders", 20, { ...inIt("engine"), pinned: true })] });
  const a = await bar(none, await deskOf(PC, [[MAC, only]]), { by: "grouped" });
  assert.doesNotMatch(a.host.textContent, /No chats yet/);
  a.tell(await deskOf(PC, [[MAC, there({ sessions: [] })]]));
  assert.match(a.host.textContent, /No chats yet/);
});

// (fails before: yes — one asked while a read ran was lost for a minute)
test("the app's watch: a machine's projects and Spaces read with its whole list, not at each look; read again once one moved, though a read was under way, or did not come", async () => {
  /** @type {string[]} */
  const asked = [];
  let slow = /** @type {Promise<void> | null} */ (null);
  let down = false;
  const f = there();
  const watch = createWatch({
    desk: true,
    call: async (path) => {
      asked.push(path.split("?")[0]);
      if (path === "/memory/projects" && slow) await slow;
      if (path === "/memory/projects" && down) throw new Error("no answer");
      return api(f)(path);
    },
  });
  const reads = () => asked.filter((p) => p === "/memory/projects").length;
  const look = await watch.look();
  assert.deepEqual(look?.projects.map((p) => [p.id, !!p.archived, p.space?.open]), [["engine", false, 3], ["attic", true, undefined]]);
  await watch.look();
  assert.deepEqual([reads(), asked.filter((p) => p === "/spaces").length], [1, 1]);
  let go = () => {};
  slow = new Promise((r) => (go = () => r()));
  watch.rereadWhole();
  const under = watch.look();
  await settle();
  watch.rereadWhole();
  slow = null;
  go();
  await under;
  assert.equal(reads(), 2);
  down = true;
  await watch.look();
  assert.equal(reads(), 3, "owed after the one under way");
  down = false;
  await watch.look();
  await watch.look();
  assert.equal(reads(), 4, "again where it did not come, then at its pace");
});
