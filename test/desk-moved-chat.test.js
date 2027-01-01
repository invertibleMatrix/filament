// @ts-check
// A chat that moved to another machine, whose every machine keeps a copy of it, in the real left bar (sidebar.js) of the
// machine it left, of the one that has it and of a third, each machine heard through the desktop app's own watch
// (desktop/lib/watch.js): one row each time, live.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, bar, chat, closeBar, deskOf, every, MIN, T, turn, wordsOf } from "./helpers/desk-bar.js";
import { until } from "./helpers/wait.js";
import { readDesk } from "../src/ui/harness/lib/desk.js";
import { movedChats, NONE_MOVED } from "../src/ui/rules/family.js";

/** @typedef {import("./helpers/desk-bar.js").Filament} Filament */

const PC = { id: "m-pc", name: "PC" };
const MAC = { id: "m-mac", name: "Mac" };
const LAP = { id: "m-lap", name: "Laptop" };

/**
 * The machines after "Shader Ball" and its thread went from the PC to the Mac, half an hour ago: the PC's copy as it
 * stood, unread; on the Mac its newest name and age, and a thread started there since. @param {boolean} git  the project
 * has a repository every machine knows it by
 */
function machines(git) {
  const remoteKey = git ? "github.com/o/game" : null;
  const on = (/** @type {string} */ project, /** @type {string} */ cwd) => (/** @type {any} */ c) => ({ ...c, project, projectName: "game", cwd, remoteKey });
  const away = { standing: "given", transfer: "tr1", to: { id: "M-MAC", name: "Mac" }, at: T - 30 * MIN };
  return {
    /** @type {Filament} */
    pc: {
      sessions: [
        chat("notes", "Release notes", 20),
        chat("mesh", "Mesh import", 41, { threadOf: "ball", away }),
        chat("ball", "Shader ball, first try", 40, { unread: true, away }),
      ].map(on("p-pc", "/w/game")),
      projects: [{ id: "p-pc", name: "game", cwd: "/w/game", remoteKey }],
      runs: [turn("r1", "ball", "done", 40)],
    },
    /** @type {Filament} */
    mac: {
      sessions: [
        chat("probes", "Light probes", 2, { threadOf: "ball" }),
        chat("ball", "Shader Ball", 5),
        chat("mesh", "Mesh import", 25, { threadOf: "ball" }),
        chat("bake", "Bake settings", 60),
      ].map(on("p-mac", "/Users/w/game")),
      projects: [{ id: "p-mac", name: "game", cwd: "/Users/w/game", remoteKey }],
      runs: [],
    },
    /** @type {Filament} */
    lap: { sessions: [], projects: [], runs: [] },
  };
}

/** How many rows a chat has by its name, in Now and under the projects. @param {any[]} list @param {RegExp} name */
const rowsOf = (list, name) => list.filter((r) => Array.isArray(r) && name.test(r[0] === "Now" ? r[1] : r[0])).length;
const BALL = /shader ball/i;

for (const git of [true, false]) {
  const kind = git ? "with a repository" : "with no git";

  // (fails before: yes — two rows, the PC's old copy and the Mac's; with no git, in two projects)
  test(`${kind}: on the machine it left, its own row, live: its name, its age and its state there, the thread started there under it`, async () => {
    const m = machines(git);
    const { shown: list } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
    assert.deepEqual(list(), [
      `# game ${git ? 5 : 4}`,
      ["Shader Ball", "on Mac", "", ""],
      ["> Light probes", "on Mac", "2m", ""],
      ["> Mesh import", "on Mac", "25m", ""],
      ["Release notes", "", "20m", ""],
      ...(git ? [["Bake settings", "on Mac", "1h", ""]] : ["# game 1", ["Bake settings", "on Mac", "1h", ""]]),
    ]);
  });

  test(`${kind}: on the machine that has it, its own row alone`, async () => {
    const m = machines(git);
    const list = (await bar(m.mac, await deskOf(MAC, [[PC, m.pc]]))).shown();
    assert.equal(rowsOf(list, BALL), 1);
    assert.equal(rowsOf(list, /mesh import/i), 1);
    assert.ok(list.some((r) => r[0] === "Shader Ball" && r[1] === ""), "no other machine's name on it");
    assert.equal(list.filter((r) => r[0] === "Now").length, 0, "the copy the PC kept, unread as it left, asks for no look");
  });

  test(`${kind}: on a third, the row of the machine that has it`, async () => {
    const m = machines(git);
    const list = (await bar(m.lap, await deskOf(LAP, [[PC, m.pc], [MAC, m.mac]]))).shown();
    assert.equal(rowsOf(list, BALL), 1);
    assert.equal(rowsOf(list, /mesh import/i), 1);
    assert.deepEqual(list.find((r) => BALL.test(r[0]))?.slice(0, 2), ["Shader Ball", "on Mac"]);
  });
}

// (fails before: yes — the review of 12-25: by machine it stood under the project it runs in, apart from its lead)
test("a thread on a third machine of a chat that moved stands under it, by project and by machine", async () => {
  const m = machines(true);
  const on = { project: "p", projectName: "game", cwd: "/w/game", remoteKey: "github.com/o/game" };
  m.mac.sessions.push({ ...chat("far-tex", "Textures, as briefed", 12, { threadOf: "ball", there: { machine: { id: "M-LAP", name: "Laptop" }, chat: "tex", state: "rests" } }), ...on, project: "p-mac" });
  m.lap.sessions.push({ ...chat("tex", "Textures", 10, { fromAgents: { name: "Mac", machineId: "M-MAC", lead: { chat: "ball", title: "Shader Ball" } } }), ...on });
  m.lap.projects.push({ id: "p", name: "game", cwd: "/w/game", remoteKey: "github.com/o/game" });
  for (const by of /** @type {const} */ (["workspace", "machine"])) {
    const { shown: list } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac], [LAP, m.lap]]), { by });
    const names = list().filter((r) => Array.isArray(r)).map((r) => r[0]);
    const at = names.indexOf("Shader Ball");
    assert.deepEqual(names.slice(at, at + 4), ["Shader Ball", "> Light probes", "> Textures", "> Mesh import"], by);
    assert.equal(names.filter((n) => /Textures/.test(n)).length, 1, by);
    await closeBar();
  }
});

test("it works or asks there: the one row stands in Now, and its mark is on no second row", async () => {
  const m = machines(true);
  m.mac.runs = [turn("r9", "ball", "running", 0)];
  const { shown: list } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(rowsOf(list(), BALL), 1);
  assert.deepEqual(list().find((r) => BALL.test(String(r[1]))), ["Now", "Shader Ball", "2 threads · working"]);
  assert.equal(rowsOf(list(), /mesh import|light probes/i), 0, "its threads with it");
});

// (fails before: yes — the row's name and age were the copy's)
test("the row moves with the chat there, and stands as it was while that machine is silent, late or left out", async () => {
  const m = machines(true);
  const { tell, shown: list } = await bar(m.pc, await deskOf(PC, [[MAC, null]]));
  const row = () => list().find((r) => BALL.test(r[0]) || BALL.test(String(r[1])));
  assert.deepEqual(row()?.slice(0, 2), ["Shader ball, first try", "on Mac"], "its list not here yet: the copy's own words");
  assert.equal(list().filter((r) => r[0] === "Now").length, 0);
  tell(await deskOf(PC, [[MAC, m.mac]]));
  assert.deepEqual(row()?.slice(0, 2), ["Shader Ball", "on Mac"]);
  m.mac.sessions = m.mac.sessions.map((s) => (s.id === "ball" ? { ...s, title: "Shader Ball v2", lastAt: T } : s));
  tell(await deskOf(PC, [[MAC, m.mac, "offline"]]));
  assert.deepEqual(row()?.slice(0, 2), ["Shader Ball v2", "on Mac, which does not answer now"]);
  assert.equal(rowsOf(list(), BALL), 1);
  // Gone from that machine's list: its row here stands by itself.
  m.mac.sessions = m.mac.sessions.filter((s) => s.id !== "ball");
  tell(await deskOf(PC, [[MAC, m.mac]]));
  assert.deepEqual(row()?.slice(0, 2), ["Shader ball, first try", "on Mac"]);
});

test("that machine left out of the bar: the row here still lives, and asks in Now; the rest of that machine's chats stay out", async () => {
  const { state } = await import("../src/ui/harness/state.js");
  state.config = /** @type {any} */ ({ ui: { desk: { hidden: ["m-mac"] } } });
  const m = machines(true);
  const { tell, shown: list } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  assert.deepEqual(list().map((r) => (Array.isArray(r) ? r[0] : r)), ["# game 4", "Shader Ball", "> Light probes", "> Mesh import", "Release notes"]);
  m.mac.runs = [turn("r9", "ball", "running", 0)];
  tell(await deskOf(PC, [[MAC, m.mac]]));
  assert.deepEqual(list().map((r) => r[0]), ["Now", "#", "Release notes"]);
});

// (fails before: yes — another machine's row opened no menu: its chat could be taken there alone)
test("another machine's own chat is taken here from its row, under its project and in Now, which says so while it comes; a thread comes with its lead", async () => {
  const m = machines(true);
  /** What comes here, by its chat, as its page says it. @type {Map<string, any>} */
  const on = new Map();
  /** @type {any[]} */
  const pressed = [];
  const coming = {
    of: (/** @type {string} */ machine, /** @type {string} */ chain) => (machine === "m-mac" ? on.get(chain) ?? null : null),
    key: () => JSON.stringify([...on].map(([id, c]) => [id, c.words])),
    take: (/** @type {string[]} */ ...a) => void pressed.push(["take", ...a]),
    act: (/** @type {string[]} */ ...a) => void pressed.push(["act", ...a]),
  };
  const { host, sb, tell, shown: list } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]), { more: { coming } });
  /** A row's menu, by the mouse or the keys: its items, the menu closed again by the same. @param {RegExp} name @param {string} [cls] @param {string} [by] */
  const menuOf = (name, cls = "sess-row", by = "contextmenu") => {
    const row = all(host, cls).find((r) => name.test(wordsOf(r, cls === "now-row" ? "now-title" : "sess-title")));
    row.dispatch(by, { key: "F10", shiftKey: true });
    const items = all(all(document.body, "zc-menu").at(-1), "zc-menu-item");
    row.dispatch(by, { key: "F10", shiftKey: true });
    return items;
  };
  const labels = (/** @type {any[]} */ items) => items.map((i) => (all(i, "zc-menu-label-line")[0] || all(i, "zc-menu-text")[0])?.textContent);
  /** Its Continue here…. @param {any[]} items */
  const take = (items) => items[labels(items).indexOf("Continue here…")];
  for (const by of ["contextmenu", "keydown"]) assert.equal(take(menuOf(/^Bake/, "sess-row", by)).hasAttribute("disabled"), false);
  take(menuOf(/^Bake/)).dispatch("click");
  assert.deepEqual(pressed.splice(0), [["take", "m-mac", "bake"]]);
  assert.equal(take(menuOf(/^Light probes/)).hasAttribute("disabled"), true, "a thread there");
  assert.ok(labels(menuOf(/^Shader Ball/)).includes("Rename…"), "one that went there from here has its own menu");

  on.set("bake", { words: "coming here", card: { words: "2 MB of 9 MB.", acts: ["cancel"] }, pressed: false });
  sb.comingMoved();
  const row = () => list().find((r) => /^Bake/.test(r[0]) || /^Bake/.test(String(r[1])));
  assert.equal(row()?.[1], "on Mac · coming here");
  const items = menuOf(/^Bake/);
  assert.deepEqual(labels(items), ["Cancel coming here"]);
  items[0].dispatch("click");
  assert.deepEqual(pressed.splice(0), [["act", "m-mac", "bake", "cancel"]]);

  // It works there meanwhile: its row in Now says so too, and has the same menu.
  m.mac.runs = [turn("r9", "bake", "running", 0)];
  tell(await deskOf(PC, [[MAC, m.mac]]));
  const inNow = () => all(host, "now-row").find((r) => /^Bake/.test(wordsOf(r, "now-title")));
  assert.equal(wordsOf(inNow(), "now-from"), "coming here");
  assert.deepEqual(labels(menuOf(/^Bake/, "now-row")), ["Cancel coming here"]);
  on.clear();
  sb.comingMoved();
  assert.equal(wordsOf(inNow(), "now-from"), "");
});

// (fails before: yes — the owner's of 12-25: "right click only shows this and not rest of the items")
test("another machine's chat has a chat's whole menu in the bar, each item done there; a chat that went there from here does its own there too", async () => {
  const m = machines(true);
  const desk = await deskOf(PC, [[MAC, m.mac]]);
  desk.machines[0].flags = ["load", "chat-acts"];
  /** @type {string[]} */
  const said = [];
  /** @type {string[]} */
  const gone = [];
  const coming = { of: () => null, key: () => "", take() {}, act() {} };
  const { host, tell, opened } = await bar(m.pc, desk, { more: { coming, onToast: (/** @type {string} */ words) => void said.push(words), onDeletedThere: (/** @type {string[]} */ ...at) => void gone.push(at.join(" ")) } });
  /** @type {any[]} */
  const asked = [];
  /** @type {Record<string, any>} */
  const answers = {};
  /** @type {any} */ (globalThis).filamentMachines.call = async (/** @type {any} */ p) => (asked.push(p), answers[p.op] ?? { ok: true, status: 200, json: { ok: true } });
  /** @param {RegExp} name @returns {{ label: string, off: boolean, press: () => void }[]} */
  const menuOf = (name) => {
    const row = all(host, "sess-row").find((r) => name.test(wordsOf(r, "sess-title")));
    row.dispatch("contextmenu", {});
    const items = all(all(document.body, "zc-menu").at(-1), "zc-menu-item").map((i) => ({
      label: String((all(i, "zc-menu-label-line")[0] || all(i, "zc-menu-text")[0])?.textContent), off: i.hasAttribute("disabled"), press: () => i.dispatch("click"),
    }));
    row.dispatch("contextmenu", {});
    return items;
  };
  const press = (/** @type {RegExp} */ name, /** @type {string} */ label) => menuOf(name).find((i) => i.label === label)?.press();
  /** A dialog's button, by its words. @param {string} label */
  const button = (label) => all(document.body, "zc-btn").filter((b) => b.textContent === label).at(-1).dispatch("click");
  const settled = () => new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(menuOf(/^Bake/).filter((i) => !i.off).map((i) => i.label), ["Pin", "Rename…", "Archive", "Mark as unread", "Fork…", "New child thread…", "Move to project…", "Move to a worktree…", "Continue here…", "Continue on another machine…", "Watch this chat…", "Delete chat…"]);

  press(/^Bake/, "Pin");
  press(/^Bake/, "Mark as unread");
  press(/^Light probes/, "Detach from its lead");
  await settled();
  const there = (/** @type {string} */ op, /** @type {string} */ chat, o = {}) => ({ op, machine: "m-mac", chat, ...o });
  assert.deepEqual(asked.splice(0), [there("pin", "bake", { on: true }), there("unread", "bake"), there("detach", "probes")]);
  assert.deepEqual(said.splice(0), ["Light probes is a chat of its own now"]);

  // What needs the chat itself opens it there, whose own page asks.
  for (const [label, act] of [["Fork…", "fork"], ["Move to project…", "project"], ["Move to a worktree…", "worktree"], ["Continue on another machine…", "move"], ["Watch this chat…", "watch"]]) {
    opened.length = 0;
    press(/^Bake/, label);
    assert.deepEqual(opened, [`m-mac #/task/bake/${act}`]);
  }
  assert.deepEqual(asked, []);

  // A thread of its, made there and opened there.
  opened.length = 0;
  answers.child = { ok: true, status: 200, json: { chat: "t9" } };
  press(/^Bake/, "New child thread…");
  button("Create");
  await settled();
  assert.deepEqual([asked.splice(0), [...opened]], [[there("child", "bake", { title: "", tell: false })], ["m-mac #/task/t9"]]);

  // (fails before: yes — with no turn yet it stood behind "1 finished", here and there) Its row stands for its first message.
  m.mac.sessions.push({ ...chat("t9", "untitled", 0, { threadOf: "bake", turns: 0 }), project: "p-mac", projectName: "game", cwd: "/Users/w/game", remoteKey: "github.com/o/game" });
  desk.machines[0] = { ...(await deskOf(PC, [[MAC, m.mac]])).machines[0], flags: desk.machines[0].flags };
  tell(structuredClone(desk));
  assert.ok(all(host, "sess-row").some((r) => wordsOf(r, "sess-title") === "untitled"));

  // Archive reads what goes with it there first; a refusal is said in that machine's words.
  answers["archive-plan"] = { ok: true, status: 200, json: { lead: { id: "bake", title: "Bake settings", folder: null }, threads: [] } };
  answers.archive = { ok: false, status: 409, words: "Mac answered: it is being written" };
  press(/^Bake/, "Archive");
  await settled();
  assert.deepEqual([asked.splice(0), said.splice(0)], [[there("archive-plan", "bake"), there("archive", "bake", { threads: false })], ["Mac answered: it is being written"]]);

  press(/^Bake/, "Delete chat…");
  await settled();
  assert.deepEqual(asked, [], "asked first");
  button("Delete");
  await settled();
  assert.deepEqual([asked.splice(0), said.splice(0), gone], [[there("delete", "bake")], ["Chat deleted on Mac"], ["m-mac bake"]]);

  // Shader Ball went there from here: what is the chat's is done there, its row's pin stays this list's.
  press(/^Shader Ball/, "Mark as unread");
  opened.length = 0;
  press(/^Shader Ball/, "Fork…");
  assert.deepEqual([asked.splice(0), [...opened]], [[there("unread", "ball")], ["m-mac #/task/ball/fork"]]);

  // A thread that went there with it is detached there, and its row here follows.
  press(/^Mesh import/, "Detach from its lead");
  await settled();
  assert.deepEqual(asked.splice(0), [there("detach", "mesh")]);
  m.mac.sessions = m.mac.sessions.map((s) => (s.id === "mesh" ? { ...s, threadOf: null } : s));
  tell(await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(menuOf(/^Mesh import/).some((i) => i.label === "Detach from its lead"), false);

  // An older Filament there: what its page takes by no address yet is off. A machine that does not answer: all of it.
  tell(await deskOf(PC, [[MAC, m.mac]]));
  assert.deepEqual(menuOf(/^Bake/).filter((i) => i.off).map((i) => i.label), ["Fork…", "Move to project…", "Move to a worktree…", "Continue on another machine…", "Watch this chat…"]);
  assert.deepEqual(menuOf(/^Shader Ball/).filter((i) => i.off).map((i) => i.label), ["Fork…", "Move to project…", "Move to a worktree…", "Continue on another machine…", "Watch this chat…"], "nor on the copy here");
  tell(await deskOf(PC, [[MAC, m.mac, "offline"]]));
  assert.equal(menuOf(/^Bake/).every((i) => i.off), true);
  assert.equal(menuOf(/^Shader Ball/).find((i) => i.label === "Rename…")?.off, true);
});

// (fails before: yes — there its Archive left the record its lead's machine keeps in the bar, and nothing detached it)
test("a thread on a third machine is archived, detached and deleted through the machine that started it, and has the rest done where it runs", async () => {
  const m = machines(true);
  const on = { project: "p-mac", projectName: "game", cwd: "/Users/w/game", remoteKey: "github.com/o/game" };
  m.mac.sessions.push({ ...chat("far-tex", "Textures, as briefed", 12, { threadOf: "bake", there: { machine: { id: "M-LAP", name: "Laptop" }, chat: "tex", state: "rests" } }), ...on });
  m.lap.sessions.push({ ...chat("tex", "Textures", 10, { native: true, fromAgents: { name: "Mac", machineId: "M-MAC", lead: { chat: "bake", title: "Bake settings" }, depth: 1 } }), ...on, project: "p" });
  m.lap.projects.push({ id: "p", name: "game", cwd: "/w/game", remoteKey: "github.com/o/game" });
  const { host, tell } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac], [LAP, m.lap]]), { more: { coming: { of: () => null, key: () => "", take() {}, act() {} } } });
  /** @type {string[]} */
  const asked = [];
  /** @type {any} */ (globalThis).filamentMachines.call = async (/** @type {any} */ p) => {
    asked.push([p.op, p.machine, p.chat].join(" "));
    return { ok: true, status: 200, json: p.op === "archive-plan" ? { lead: { id: "far-tex", title: "x", folder: null }, threads: [] } : p.op === "child" ? { chat: "t1" } : { ok: true } };
  };
  const item = (/** @type {string} */ label) => {
    const row = all(host, "sess-row").find((r) => wordsOf(r, "sess-title") === "Textures");
    row.dispatch("contextmenu", {});
    const at = all(all(document.body, "zc-menu").at(-1), "zc-menu-item").find((i) => (all(i, "zc-menu-label-line")[0] || all(i, "zc-menu-text")[0])?.textContent === label);
    row.dispatch("contextmenu", {});
    return at;
  };
  const button = (/** @type {string} */ label) => all(document.body, "zc-btn").filter((b) => b.textContent === label).at(-1).dispatch("click");
  const settled = () => new Promise((r) => setTimeout(r, 5));
  for (const label of ["Pin", "Archive", "Detach from its lead"]) item(label).dispatch("click");
  item("New child thread…").dispatch("click");
  button("Create");
  await settled();
  item("Delete chat…").dispatch("click");
  await settled();
  assert.match(all(document.body, "zc-dialog").at(-1).textContent, /It is on Mac\..+Its chat on Laptop is archived there, and stays\./);
  button("Delete");
  await settled();
  assert.deepEqual(asked.splice(0).sort(), ["archive m-mac far-tex", "archive-plan m-mac far-tex", "child m-lap tex", "delete m-mac far-tex", "detach m-mac far-tex", "pin m-lap tex"]);
  // The machine that started it is silent: the chat is archived where it runs.
  tell(await deskOf(PC, [[MAC, m.mac, "offline"], [LAP, m.lap]]));
  item("Archive").dispatch("click");
  await settled();
  assert.deepEqual(asked, ["archive-plan m-lap tex", "archive m-lap tex"]);
});

test("moved on from machine to machine: the copy that knows best says where it is", () => {
  const at = (/** @type {string} */ id, /** @type {number} */ when) => ({ standing: "given", to: { id, name: id }, at: when });
  const desk = (/** @type {Record<string, any>} */ by) => readDesk({ machines: Object.entries(by).map(([id, away]) => ({ id, name: id, status: "online", recent: [{ chain: "c1", title: id, when: 1, ...(away ? { away } : {}) }] })) });
  const live = (/** @type {any} */ d, /** @type {any} */ mine) => movedChats(d, mine === undefined ? [] : [{ id: "c1", away: mine }]);
  // Here, then B, then C, which is not known here: B's copy is the last word.
  assert.equal(live(desk({ b: at("c", 20) }), at("b", 10)).live.get("c1")?.machine.id, "b");
  // C known: its own row.
  const three = live(desk({ b: at("c", 20), c: null }), at("b", 10));
  assert.deepEqual([three.live.get("c1")?.machine.id, three.gone("b", "c1"), three.worn("c", "c1"), three.leads.get("m:b/chat:c1")], ["c", true, true, "c1"]);
  // Home again: the copies there stand nowhere, whatever they say.
  const home = live(desk({ b: at("c", 20), c: at("here", 30) }), null);
  assert.deepEqual([home.live.size, home.gone("b", "c1"), home.gone("c", "c1")], [0, true, true]);
  // Given back here, this computer's own list not read again yet: here all the same, never "on" this computer.
  const back = movedChats(readDesk({ here: { id: "local", machine: "here" }, machines: [{ id: "b", name: "b", status: "online", recent: [{ chain: "c1", title: "b", when: 1, away: at("here", 30) }] }] }), [{ id: "c1", away: at("b", 10) }]);
  assert.deepEqual([back.live.size, back.gone("b", "c1")], [0, true]);
  // On a machine that never had it: the newest copy alone, but not in place of one it does not list.
  const none = live(desk({ b: at("c", 20), d: at("b", 5) }), undefined);
  assert.deepEqual([none.gone("b", "c1"), none.gone("d", "c1"), none.leads.get("m:d/chat:c1")], [false, true, "m:b/chat:c1"]);
  const hidden = movedChats(desk({ b: at("c", 20), c: null }), [], new Set(["c"]));
  assert.deepEqual([hidden.gone("b", "c1"), hidden.gone("c", "c1")], [false, false]);
  assert.equal(movedChats(desk({ b: null, c: null }), [{ id: "c1" }]), NONE_MOVED, "no copy says it moved: nothing is joined");
  // Two say it is theirs, and one does not answer: its word is old.
  const silent = (/** @type {Record<string, any>} */ by, /** @type {string} */ off) => { const d = desk(by); for (const x of d?.machines || []) if (x.id === off) x.status = "offline"; return d && readDesk(JSON.parse(JSON.stringify({ machines: d.machines.map((x) => ({ ...x, recent: x.recent.map((c) => ({ ...c, chain: c.there.chain })) })) }))); };
  for (const off of ["b", "c"]) {
    const on = off === "b" ? "c" : "b";
    const two = live(silent({ b: null, c: null, d: at("b", 5) }, off), at("b", 10));
    assert.deepEqual([two.live.get("c1")?.machine.id, two.gone(off, "c1"), two.gone(on, "c1")], [on, true, false], off);
    const third = live(silent({ b: null, c: null, d: at("b", 5) }, off), undefined);
    assert.deepEqual([third.gone(off, "c1"), third.gone(on, "c1")], [true, false], off);
  }
  // Home again as the machine it came from went silent: this computer's own row alone.
  assert.deepEqual(["b"].map((id) => live(silent({ b: null }, "b"), null).gone(id, "c1")), [true]);
});

// (fails before: yes — a press opened the copy, whose box takes no words, and the chat a second press on)
test("a press opens the chat on the machine that has it; its copy here while that machine is silent or it is on its way, and the chat again once it is back", async () => {
  const m = machines(true);
  const { sb, tell, press, opened, silent } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(press(BALL), "m-mac #/task/ball");
  assert.deepEqual(silent, []);
  assert.equal(press(/mesh/i), "m-mac #/task/mesh", "its thread too");
  assert.equal(press(/release/i), "notes", "one of this computer's: here");
  assert.equal(sb.liveOf("ball")?.machine.id, "m-mac");
  for (const status of ["offline", "reconnecting", "disconnected"]) {
    tell(await deskOf(PC, [[MAC, m.mac, status]]));
    assert.equal(press(BALL), "ball", status);
    assert.deepEqual(silent.splice(0), ["ball"], "said, for the page to open it there once it answers");
  }
  assert.equal(sb.liveRoute("ball"), null, "nor is it shown by itself there");
  tell(await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(press(BALL), "m-mac #/task/ball");
  assert.deepEqual([sb.liveRoute("ball")?.machine.id, sb.liveRoute("ball")?.route, sb.liveRoute("notes")], ["m-mac", "#/task/ball", null]);
  // On its way back here: its card here has the Cancel.
  m.mac.sessions = m.mac.sessions.map((s) => ({ ...s, away: { standing: "held", transfer: "tr2", to: PC, at: T } }));
  tell(await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(press(BALL), "ball");
  assert.deepEqual(silent, [], "one on its way is the move's to follow");
  assert.equal(sb.liveRoute("ball"), null);
  opened.length = 0;
  assert.equal(sb.openLive("notes"), false);
  assert.deepEqual(opened, []);
});

// (fails before: yes — no row was marked while the chat stood in place from there)
test("shown in place from the machine that has it, its row here is the one marked; a thread's stand-in the same", async () => {
  const m = machines(true);
  m.pc.sessions = [...m.pc.sessions, { ...m.pc.sessions.find((s) => s.id === "notes"), id: "far", title: "Far thread", threadOf: "notes", there: { machine: { id: "M-Mac", name: "Mac" }, chat: "bake", state: "rests", branch: null } }];
  const { sb, marks } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  sb.showingThere({ machine: "m-mac", chain: "ball" });
  assert.deepEqual(marks(), ["Shader Ball"]);
  sb.showingThere({ machine: "m-mac", chain: "bake" });
  assert.deepEqual(marks(), ["Bake settings"], "by its name there, as every machine's bar says it");
  sb.showingThere(null);
  assert.deepEqual(marks(), []);
});

test("a thread that runs on another machine opens there the same way: its stand-in here only while that machine is silent", async () => {
  const m = machines(true);
  m.pc.sessions = [{ ...m.pc.sessions[0] }, { ...m.pc.sessions[0], id: "far", title: "Far thread", threadOf: "notes", there: { machine: { id: "M-Mac", name: "Mac" }, chat: "bake", state: "rests", branch: null } }];
  const { tell, press } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(press(/bake/i), "m-mac #/task/bake");
  tell(await deskOf(PC, [[MAC, m.mac, "offline"]]));
  assert.equal(press(/bake/i), "far");
});

test("Alt+N opens what needs you newest on whichever machine it waits", async () => {
  const m = machines(true);
  m.mac.runs = [{ ...turn("r9", "ball", "running", 1), status: "paused" }];
  const { sb, opened } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(sb.openNext(), true);
  assert.deepEqual(opened, ["m-mac #/task/ball"]);
});

// (fails before: yes — the silent machine's page was asked for, whose chat could not be drawn)
test("its row in Now while the machine that has it is silent opens the copy here, and Alt+N goes to what can be opened", async () => {
  const m = machines(true);
  m.mac.runs = [{ ...turn("r9", "ball", "running", 1), status: "paused" }];
  m.lap = { ...m.lap, sessions: [{ ...m.mac.sessions[3], id: "far", title: "Far lights" }], projects: m.mac.projects, runs: [{ ...turn("r8", "far", "running", 9), status: "paused" }] };
  const { sb, tell, opened, pressNow } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac, "offline"], [LAP, m.lap]]));
  assert.equal(pressNow(BALL), "ball");
  opened.length = 0;
  assert.equal(sb.openNext(), true);
  assert.deepEqual(opened, ["m-lap #/task/far"], "the older of the two, on the machine that answers");
  tell(await deskOf(PC, [[MAC, m.mac], [LAP, m.lap]]));
  assert.equal(pressNow(BALL), "m-mac #/task/ball");
});

// (fails before: yes — the copy here stayed in Now beside the row of the machine that has it)
test("a chat of Now that goes to another machine leaves no row of this computer's there", async () => {
  const m = machines(true);
  const gone = m.pc.sessions;
  m.pc.sessions = gone.map(({ away: _, ...s }) => ({ ...s, unread: false }));
  m.pc.runs = [turn("r1", "ball", "running", 0)];
  const { sb, tell, shown: list } = await bar(m.pc, await deskOf(PC, [[MAC, null]]));
  assert.equal(list().filter((r) => r[0] === "Now" && BALL.test(r[1])).length, 1);
  m.pc.runs = [turn("r1", "ball", "done", 0)];
  m.pc.sessions = gone.map((s) => ({ ...s, unread: false }));
  await sb.load();
  await sb.loadRuns();
  tell(await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(rowsOf(list(), BALL), 1, JSON.stringify(list()));
  assert.equal(list().filter((r) => r[0] === "Now").length, 0);
});

// (fails before: yes — it stood over every chat used here since, whose list says their day alone)
test("its row stands by when it was last used there, to the minute, where the list says days", async () => {
  const m = machines(true);
  const day = (/** @type {any} */ s) => ({ ...s, when: new Date(T).toISOString().slice(0, 10), ...(s.id === "notes" ? { lastAt: T - MIN } : {}) });
  m.pc.sessions = m.pc.sessions.map(day);
  m.mac.sessions = m.mac.sessions.map(day);
  const { shown: list } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  assert.deepEqual(list().filter((r) => Array.isArray(r) && !r[0].startsWith(">")).map((r) => r[0]), ["Release notes", "Shader Ball", "Bake settings"]);
});

// (fails before: yes — the mark was its stand-in's here, which Now had no row of)
test("a thread's chat there that asks, shown in place: its row in Now is marked", async () => {
  const m = machines(true);
  m.pc.sessions = [...m.pc.sessions, { ...m.pc.sessions[0], id: "far", title: "Far thread", threadOf: "notes", there: { machine: { id: "M-Mac", name: "Mac" }, chat: "bake", state: "works", branch: null } }];
  m.mac.runs = [{ ...turn("r9", "bake", "running", 1), status: "paused" }];
  const { sb, marks } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  sb.showingThere({ machine: "m-mac", chain: "bake" });
  assert.ok(marks().includes("Bake settings"), marks().join());
});

// (fails before: yes — a press asked that machine for a chat it has no more)
test("a thread whose chat there is gone opens its stand-in here, which says so", async () => {
  const m = machines(true);
  m.pc.sessions = [{ ...m.pc.sessions[0] }, { ...m.pc.sessions[0], id: "far", title: "Far thread", threadOf: "notes", there: { machine: { id: "M-Mac", name: "Mac" }, chat: "none", state: "ended", branch: null } }];
  const { press } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(press(/far/i), "far");
});

// (fails before: yes — with only the archived chats listed, nothing was joined, and the address opened the copy here)
test("the Archived view on show, a moved chat named elsewhere on the page still opens where it runs", async () => {
  const m = machines(true);
  m.pc.sessions = [...m.pc.sessions, { ...m.pc.sessions[0], id: "old", title: "Old notes", archived: true }];
  const { host, sb, shown: list } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  every(host).find((x) => x.getAttribute?.("aria-label") === "Filter and sort").click();
  every(document.body).find((x) => x.getAttribute?.("role") === "menuitemcheckbox" && /Show archived/.test(x.textContent)).click();
  await until(() => rowsOf(list(), /old notes/i) === 1 && !rowsOf(list(), /release/i), "the archived chats alone");
  // (fails before: yes — words meant for its box there were dropped, or written in its copy's)
  assert.deepEqual([sb.machineOf("ball"), sb.machineOf("notes"), sb.machineOf("none")], ["Mac", "", ""]);
  assert.equal(sb.openLive("ball"), true);
});

// (fails before: yes — at work there, its row had no menu: neither Continue here nor Bring back)
test("its row in Now has its menu too, with its way back; a chat that never was here has none there", async () => {
  const m = machines(true);
  m.mac.runs = [turn("r9", "ball", "running", 0), turn("r8", "bake", "running", 0)];
  const { host } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  const menuOf = (/** @type {RegExp} */ name) => {
    const row = all(host, "now-row").find((r) => name.test(wordsOf(r, "now-title")));
    row.dispatchEvent({ type: "contextmenu", preventDefault() {}, currentTarget: row });
    return all(document.body, "zc-menu-item").map((x) => x.textContent);
  };
  assert.deepEqual(menuOf(/bake/i), []);
  assert.ok(menuOf(BALL).some((w) => w.startsWith("Delete chat")), menuOf(BALL).join());
});

test("by machine, one whose every chat moved on says so", async () => {
  const m = machines(true);
  m.pc.sessions = m.pc.sessions.map(({ away: _, ...s }) => ({ ...s, unread: false }));
  m.mac.sessions = m.mac.sessions.filter((s) => s.id === "ball").map((s) => ({ ...s, away: { standing: "given", transfer: "tr2", to: PC, at: T } }));
  const { host } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]), { by: "machine" });
  assert.equal(wordsOf(host, "desk-none"), "Its chats moved to another machine");
});

test("a third machine that does not know the one that has it keeps the copy's row, which says where the chat is", async () => {
  const m = machines(true);
  const list = (await bar(m.lap, await deskOf(LAP, [[PC, m.pc]]))).shown();
  assert.deepEqual(list.find((r) => BALL.test(r[0]))?.slice(0, 2), ["Shader ball, first try", "on Mac"]);
});

test("pinned here, it stands under Pinned with its threads, those started there among them; by machine, under the machine that has it", async () => {
  const m = machines(true);
  m.pc.sessions = m.pc.sessions.map((s) => (s.id === "ball" ? { ...s, pinned: true } : s));
  const pinned = (await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]))).shown();
  assert.deepEqual(pinned.slice(0, 4).map((r) => (Array.isArray(r) ? r[0] : r)), ["# Pinned", "Shader Ball", "> Light probes", "> Mesh import"]);
  assert.equal(rowsOf(pinned, BALL), 1);
  await closeBar();

  const by = (await bar(machines(true).pc, await deskOf(PC, [[MAC, m.mac]]), { by: "machine" })).shown().map((r) => (Array.isArray(r) ? r[0] : r));
  assert.deepEqual(by, ["# PC", "# game 1", "Release notes", "# Mac", "# game 4", "Shader Ball", "> Light probes", "> Mesh import", "Bake settings"]);
});

// (the owner's ZSwarm chat of 12-29: the app told the PC's page, picked in the top bar on the Mac, of no other machine, so
// the PC's own copy stood pinned as it had left, at rest, and a press opened it. The app tells it now: main.js `deskThere`)
test("pinned on the PC, at work on the Mac, the PC's page shown whole there: its one row says at work, and a press opens the chat that works", async () => {
  const m = machines(true);
  m.pc.sessions = m.pc.sessions.map((s) => (s.id === "ball" ? { ...s, pinned: true } : s));
  m.mac.runs = [turn("r9", "ball", "running", 0)];
  const alone = await bar(m.pc, { here: { id: "local", machine: "", name: "PC", color: "blue", icon: "monitor" }, machines: [] });
  assert.equal(alone.press(BALL), "ball", "a page that hears of no other machine has its copy alone");
  await closeBar();

  const { shown: list, press, pressNow } = await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]));
  assert.equal(rowsOf(list(), BALL), 1);
  assert.deepEqual(list().find((r) => BALL.test(String(r[1]))), ["Now", "Shader Ball", "2 threads · working"]);
  assert.equal(pressNow(BALL), "m-mac #/task/ball");
  assert.equal(press(/release/i), "notes", "one of the PC's own opens there");
});

test("on its way back: the machine it leaves has it still; two machines that both say it is theirs keep a row each", async () => {
  const m = machines(true);
  const home = { standing: "held", transfer: "tr2", to: { id: "m-pc", name: "PC" }, at: T };
  m.mac.sessions = m.mac.sessions.map((s) => (s.id === "ball" ? { ...s, away: home } : s));
  const one = (await bar(m.pc, await deskOf(PC, [[MAC, m.mac]]))).shown();
  assert.deepEqual(one.find((r) => BALL.test(r[0]))?.slice(0, 2), ["Shader Ball", "going to PC"]);
  assert.equal(rowsOf(one, BALL), 1);
  await closeBar();

  const two = machines(true);
  two.pc.sessions = two.pc.sessions.map(({ away: _, ...s }) => ({ ...s, unread: false }));
  assert.equal(rowsOf((await bar(two.pc, await deskOf(PC, [[MAC, two.mac]]))).shown(), BALL), 2);
});
