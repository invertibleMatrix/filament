// @ts-check
// The sidebar keeps a short version of the chat title's menu. Shared actions stay in the same order.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { chatMenuItems, thereMenuItems } from "../src/ui/harness/lib/chat-menu.js";

const noop = () => {};
/** Every element under `el` that wears the class, in order. @param {any} el @param {string} cls @returns {any[]} */
const all = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((k) => all(k, cls))];
/** A chat's row in the list. @param {any} host @param {string} chain */
const rowOf = (host, chain) => all(host, "sess-row").find((r) => r.getAttribute("data-chain") === chain) || null;
/** Every action, each a no-op. @type {import("../src/ui/harness/lib/chat-menu.js").MenuActs} */
const acts = {
  pin: noop, rename: noop, archive: noop, unarchive: noop, markUnread: noop, detach: noop,
  header: { copyPath: noop, copyChatPath: noop, copyId: noop, reload: noop },
  fork: noop, child: { why: null, run: noop }, loadInto: noop, moves: [{ label: "Move to project…", icon: "folder", onClick: noop }], worktree: noop, moveOn: noop, watch: { can: true, run: noop },
  hidden: { n: 2, show: noop }, remove: noop,
};
const chat = { has: true, pinned: false, archived: false, thread: true, live: false, viewOnly: false };
/** @param {any[]} items */
const labels = (items) => items.map((i) => (i.type === "separator" ? "—" : i.label));
const WHOLE = ["Pin", "Rename…", "Archive", "Mark as unread", "Detach from its lead", "—", "Copy path", "Copy chat path", "Copy session ID", "—",
  "Fork…", "New child thread…", "Load into a new chat", "Move to project…", "Move to a worktree…", "Continue on another machine…", "Watch this chat…", "Reload session", "Show 2 hidden agent cards", "—", "Delete chat…"];

const SIDE = ["Pin", "Rename…", "Archive", "Mark as unread", "Detach from its lead", "—",
  "Fork…", "New child thread…", "Move to project…", "Move to a worktree…", "Continue on another machine…", "Watch this chat…", "Show 2 hidden agent cards", "—", "Delete chat…"];

// (fails before: yes — a chat another machine has offered none of these but on its open copy's bar, and a rename that wrote the copy)
test("a chat another machine has: Continue here, Bring back changes and its copy in place of Continue on; what only that machine can do is off, and says so", () => {
  const { header, ...side } = acts;
  /** @type {string[]} */
  const pressed = [];
  const elsewhere = { here: () => void pressed.push("here"), bring: () => void pressed.push("bring"), copy: () => void pressed.push("copy") };
  const gone = { ...chat, thread: false, away: "Studio" };
  const items = chatMenuItems(gone, { ...side, elsewhere });
  assert.deepEqual(labels(items).slice(8, 12), ["Move to a worktree…", "Continue here…", "Bring back changes…", "Open the copy here"]);
  for (const l of ["Continue here…", "Bring back changes…", "Open the copy here"]) items.find((i) => i.label === l).onClick();
  assert.deepEqual(pressed, ["here", "bring", "copy"]);
  assert.deepEqual(items.filter((i) => i.disabled).map((i) => [i.label, i.desc]), [["Rename…", "it is Studio's: rename it there"], ["Mark as unread", "it is Studio's: mark it there"], ["Move to a worktree…", "it is Studio's: move it there"]]);
  // A thread comes with its lead; a move under way takes neither.
  assert.equal(chatMenuItems({ ...gone, thread: true }, { ...side, elsewhere }).find((i) => i.label === "Continue here…").desc, "it comes with its lead");
  assert.deepEqual(chatMenuItems(gone, { ...side, elsewhere: { here: null, bring: null } }).filter((i) => i.disabled).map((i) => i.label).slice(-2), ["Continue here…", "Bring back changes…"]);
  // On its way there: nothing to bring back yet.
  assert.equal(chatMenuItems(gone, side).find((i) => i.label === "Continue on another machine…").desc, "it is Studio's: move it on from there");
});

// (fails before: yes — a chat shown in place offered every machine but the one the person sat at)
test("another machine's page beside this computer's list: the chat goes on here, or on another; back on its own machine is said by that one's name", () => {
  /** @type {string[]} */
  const pressed = [];
  const a = { ...acts, comeHere: { why: "", run: () => void pressed.push("here") } };
  const alone = { ...chat, thread: false, at: "Studio" };
  const items = chatMenuItems(alone, a);
  assert.deepEqual(labels(items).slice(13, 16), ["Move to a worktree…", "Continue here…", "Continue on another machine…"]);
  items.find((i) => i.label === "Continue here…").onClick();
  assert.deepEqual(pressed, ["here"]);
  assert.deepEqual(chatMenuItems({ ...alone, thread: true }, a).filter((i) => i.label === "Continue here…").map((i) => [i.disabled, i.desc]), [[true, "it comes with its lead"]]);
  const copy = labels(chatMenuItems({ ...alone, away: "Box" }, { ...a, elsewhere: { here: noop, bring: noop } }));
  assert.deepEqual([copy.includes("Continue on Studio…"), copy.includes("Continue here…")], [true, false], "a copy left there comes back to that machine, not to this one");
});

// (fails before: yes — another machine's row had no menu; the owner's of 12-25: then Continue here… alone)
test("a chat of another machine's in the bar: a chat's whole menu, done there, and Continue here…; off with why where it cannot be; on its way, what the move asks", () => {
  /** @type {any[]} */
  const pressed = [];
  const { header, hidden, unarchive, ...side } = acts;
  const a = { take: () => void pressed.push("take"), act: (/** @type {string} */ w) => void pressed.push(w), acts: { ...side, unarchive: () => void pressed.push("unarchive"), pin: (/** @type {boolean} */ on) => void pressed.push(on) } };
  const c = { machine: "Studio", pinned: false, live: false, away: "", thread: false, silent: "", lacks: "update Filament on Studio", card: null, pressed: false };
  const said = (/** @type {any} */ o, /** @type {any} */ over = {}) => thereMenuItems({ ...c, ...o }, { ...a, acts: { ...a.acts, ...over } }).map((i) => [i.label, i.disabled, i.desc]);
  const HERE = ["Pin", "Rename…", "Archive", "Mark as unread", "—", "Fork…", "New child thread…", "Move to project…", "Move to a worktree…", "Continue on another machine…", "Watch this chat…", "—", "Delete chat…"];
  assert.deepEqual(labels(chatMenuItems({ ...chat, thread: false }, { ...side, unarchive })), HERE);
  assert.deepEqual(labels(thereMenuItems(c, a)), HERE.toSpliced(9, 0, "Continue here…"), "one of this computer's, and Continue here…");
  assert.deepEqual(thereMenuItems(c, a).filter((i) => i.disabled || i.desc), []);
  thereMenuItems({ ...c, pinned: true }, a)[0].onClick();
  assert.deepEqual(pressed.splice(0), [false]);
  const put = thereMenuItems({ ...c, archived: true }, a);
  assert.deepEqual(labels(put).filter((/** @type {string} */ l) => /rchive/.test(l)), ["Unarchive"], "one archived there, as here");
  put.find((i) => i.label === "Unarchive").onClick();
  assert.deepEqual(pressed.splice(0), ["unarchive"]);
  const off = (/** @type {any} */ o, /** @type {any} */ over = {}) => said(o, over).filter((i) => i[1]);
  assert.deepEqual(off({ thread: true }), [["Continue here…", true, "it comes with its lead"], ["Continue on another machine…", true, "it goes with its lead: detach it to move it alone"]]);
  assert.deepEqual(off({ away: "Box" }).slice(-2), [["Continue here…", true, "it went on from Studio to Box"], ["Continue on another machine…", true, "it is Box's: move it on from there"]]);
  assert.deepEqual(off({ live: true }), [["Move to a worktree…", true, "not while a turn runs"]]);
  // An older Filament there takes none of what its own page asks about.
  const lacks = "update Filament on Studio";
  assert.deepEqual(off({}, { fork: undefined, moves: undefined, worktree: undefined, moveOn: undefined, watch: undefined }),
    ["Fork…", "Move to project…", "Move to a worktree…", "Continue on another machine…", "Watch this chat…"].map((l) => [l, true, lacks]));
  // A machine that does not answer: said once, over a menu that is all off.
  const silent = thereMenuItems({ ...c, silent: "Studio is offline" }, a);
  assert.deepEqual([silent[0].type, silent[0].label, silent.length], ["label", "Studio is offline", HERE.length + 2]);
  assert.equal(silent.slice(1).every((i) => i.type === "separator" || (i.disabled && !i.desc)), true);
  assert.deepEqual(said({ card: { words: "2 MB of 9 MB.", acts: ["cancel"] } }), [["Cancel coming here", false, "2 MB of 9 MB."]]);
  assert.deepEqual(off({ card: { words: "It opens the chat.", acts: [] } }), [["Continue here…", true, "It opens the chat."]], "given, and only to be opened: nothing to press");
  const failed = { ...c, card: { words: "The drive is full.", acts: /** @type {("again" | "dismiss")[]} */ (["again", "dismiss"]) } };
  assert.deepEqual(thereMenuItems({ ...failed, pressed: true }, a).map((i) => i.disabled), [true, true]);
  for (const i of [...thereMenuItems(c, a).filter((x) => x.label === "Continue here…"), ...thereMenuItems(failed, a)]) i.onClick();
  assert.deepEqual(pressed, ["take", "again", "dismiss"]);
});

test("the sidebar omits the header's copy, load and reload actions and explains only exceptions", () => {
  const { header, ...side } = acts;
  const items = chatMenuItems(chat, side);
  assert.deepEqual(labels(items), SIDE);
  // A thread goes on on another machine with its lead: off for it alone, and why.
  const on = "Continue on another machine…";
  assert.deepEqual(items.filter((i) => i.desc || i.disabled).map((i) => [i.label, i.desc]), [[on, "it goes with its lead: detach it to move it alone"]]);
  assert.deepEqual(chatMenuItems({ ...chat, thread: false, live: true }, side).filter((i) => i.label === on).map((i) => [i.disabled, i.desc]), [[false, ""]], "a turn that runs is waited for");
  assert.deepEqual(chatMenuItems({ ...chat, viewOnly: true }, side), []);
  const busy = chatMenuItems({ ...chat, live: true }, { ...side, watch: { can: "make", run: noop } });
  assert.equal(busy.find((i) => i.label === "Move to a worktree…").desc, "not while a turn runs");
  assert.match(busy.find((i) => i.label === "Watch this chat…").desc, /creates a Space/i);
});

test("one order: what the chat is, its paths, what makes or moves a chat, Delete last; a view-only page copies and reloads", () => {
  assert.deepEqual(labels(chatMenuItems(chat, acts)), WHOLE);
  assert.deepEqual(labels(chatMenuItems({ ...chat, thread: false, pinned: true, archived: true }, { ...acts, hidden: { n: 0, show: noop } })).slice(0, 4), ["Unpin", "Rename…", "Unarchive", "Mark as unread"]);
  assert.deepEqual(labels(chatMenuItems({ ...chat, viewOnly: true }, acts)), ["Copy path", "Copy chat path", "Copy session ID", "—", "Reload session"]);
  const live = chatMenuItems({ ...chat, live: true }, acts).find((i) => i.label === "Move to a worktree…");
  assert.deepEqual([live.disabled, live.desc], [true, "not while a turn runs"]);
  // (fails before: yes — the owner's of 12-19: no thread was the person's to make)
  const deep = chatMenuItems(chat, { ...acts, child: { why: "threads go 2 levels deep, and this is a thread at the deepest", run: noop } }).find((i) => i.label === "New child thread…");
  assert.deepEqual([deep.disabled, deep.desc], [true, "threads go 2 levels deep, and this is a thread at the deepest"]);
});

// (fails before: yes — as above)
test("an item the side cannot do here stands off and says why; an unborn chat's are off but its folder's path", () => {
  const { markUnread, detach, child, loadInto, moves, remove, ...own } = acts;
  const items = chatMenuItems(chat, own);
  assert.deepEqual(labels(items), WHOLE, "the same items");
  for (const w of ["Mark as unread", "Detach from its lead", "New child thread…", "Load into a new chat", "Move to project…", "Delete chat…"]) {
    const it = items.find((i) => i.label === w);
    assert.deepEqual([w, it.disabled, it.desc], [w, true, "once the left bar lists this chat"]);
  }
  const unborn = chatMenuItems({ ...chat, has: false, thread: false }, own).filter((i) => i.type !== "separator");
  assert.deepEqual(unborn.filter((i) => !i.disabled).map((i) => i.label), ["Copy path"]);
});

test("a linked thread can move from either menu and the header adds copy, load and reload", async () => {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
  const d = /** @type {any} */ (document);
  d.addEventListener = noop;
  d.removeEventListener = noop;
  g.EventSource = class {
    constructor() {
      this.onmessage = null;
    }
    addEventListener() {}
    close() {}
  };
  g.addEventListener = noop;
  g.removeEventListener = noop;
  // Now folded: every chat stays in its project.
  g.localStorage = { getItem: (/** @type {string} */ k) => (k === "harness.sidebar.nowOpen" ? "0" : null), setItem: noop, removeItem: noop };
  const when = new Date().toISOString();
  const sessions = [
    { id: "lead", title: "Ship remote access v2", when, project: "p1", cwd: "/x", native: true },
    // Finished since you looked: it stands as a line of its own, not behind its lead's finished line.
    { id: "t1", title: "Owner gate on every path", when, project: "p1", cwd: "/x", native: true, threadOf: "lead", unread: true },
  ];
  const team = { id: "team", title: "Review", kind: "team", when, project: "p1", cwd: "/x" };
  g.fetch = async (/** @type {string} */ url) => ({ ok: true, status: 200, json: async () => ({ sessions: String(url).includes("kind=team") ? [team] : sessions, projects: [{ id: "p1", name: "/x", cwd: "/x" }], runs: [] }) });
  try {
    const { createSidebar } = await import("../src/ui/harness/sidebar.js");
    const { createHeader } = await import("../src/ui/harness/header.js");
    const host = /** @type {any} */ (document.createElement("div"));
    doc.document.body.append(host);
    const loads = /** @type {string[]} */ ([]);
    const sb = createSidebar(host, {
      onLoadSession: (s) => loads.push(s.id),
      onNew: noop, onSettings: noop, onHide: noop, onSelectChat: noop, onOpen: noop, onChanged: noop,
      openActs: () => ({ worktree: noop, watch: { can: true, run: noop }, hidden: { n: 0, show: noop } }),
    });
    await sb.load();
    let current = "t1";
    let reloads = 0;
    const hd = /** @type {any} */ (createHeader(/** @type {any} */ ({
      onFork: noop, onReload: () => reloads++, onRenamed: noop, onArchived: noop, getChat: () => null, onToast: noop, platform: () => "win32", onOpenFolder: noop,
      onMove: noop, watchable: () => true, onWatch: noop, closedCards: () => 0, onShowClosedCards: noop, listActs: () => sb.listActs(current),
    })));
    doc.document.body.append(hd.el);
    hd.setChat({ chainId: "t1", cwd: "/x" });
    /** The menu last opened: each item's words and whether it is off. */
    const opened = () => {
      const m = doc.document.body.querySelectorAll(".zc-menu").at(-1);
      return /** @type {any[]} */ (m?.querySelectorAll(".zc-menu-item") || []).map((i) => [(i.querySelector(".zc-menu-label-line") || i.querySelector(".zc-menu-text"))?.textContent, i.hasAttribute("disabled")]);
    };
    hd.el.querySelector(".c-title-btn").dispatch("keydown", { key: "Enter", preventDefault() {} });
    const header = opened();
    assert.equal(doc.document.body.querySelectorAll(".zc-menu").at(-1)?.style.width, "300px");
    const action = (/** @type {string} */ label) => all(doc.document.body, "zc-menu-item").find((i) => i.querySelector(".zc-menu-text")?.textContent === label);
    action("Reload session").dispatch("click");
    assert.equal(reloads, 1);
    // Its lead opened, as its chevron opens it: the thread's row drawn.
    all(rowOf(host, "lead"), "row-fold")[0].dispatch("click");
    rowOf(host, "t1").dispatch("contextmenu", { preventDefault() {} });
    const row = opened();
    assert.equal(doc.document.body.querySelectorAll(".zc-menu").at(-1)?.style.width, "248px");
    const withLead = "Continue on another machine…";
    assert.deepEqual(row, SIDE.filter((w) => w !== "—" && w !== "Show 2 hidden agent cards").map((w) => [w, w === withLead]));
    assert.deepEqual(header.map(([w]) => w), ["Pin", "Rename…", "Archive", "Mark as unread", "Detach from its lead", "Copy path", "Copy chat path", "Copy session ID",
      "Fork…", "New child thread…", "Load into a new chat", "Move to project…", "Move to a worktree…", withLead, "Watch this chat…", "Reload session", "Delete chat…"], "a linked thread can move to a project by itself");
    assert.deepEqual(header.filter(([, off]) => off), [[withLead, true]], "each on, in both, but what its lead takes it along to");
    rowOf(host, "t1").dispatch("contextmenu", { preventDefault() {} });
    current = "team";
    hd.setChat({ chainId: current, cwd: "/x" });
    hd.el.querySelector(".c-title-btn").dispatch("keydown", { key: "Enter", preventDefault() {} });
    assert.deepEqual(opened().find(([label]) => label === "Load into a new chat"), ["Load into a new chat", false]);
    action("Load into a new chat").dispatch("click");
    assert.deepEqual(loads, ["team"], "the title menu can load a team's separate session");
  } finally {
    for (const [k, v] of Object.entries(had)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
    doc.restore();
  }
});
