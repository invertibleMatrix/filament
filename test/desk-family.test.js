// @ts-check
// A family of chats spread over machines — a lead, its threads, theirs — in the real left bar of each machine
// (sidebar.js), the others heard through the desktop app's own watch: the same rows in the same order on every one of
// them, each thread under its lead, and a machine said only where a row runs on another (the owner's of 12-25: one line
// a row, "consistent across different machines", "the parent child relationship").
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, bar, chat, closeBar, deskOf, MIN, T, turn, wordsOf } from "./helpers/desk-bar.js";

const PC = { id: "m-pc", name: "Main PC", color: "blue", icon: "monitor" };
const MAC = { id: "m-mac", name: "Sam's MacBook Pro", color: "purple", icon: "laptop" };
const SRV = { id: "m-srv", name: "build-1", color: "teal", icon: "server" };
const MACHINES = [PC, MAC, SRV];
const MAC_SAID = "on MacBook Pro";

/** @typedef {{ on: typeof PC, title: string, ago: number, of?: string, project?: string, branch?: string, unread?: true, pinned?: true, status?: string }} Member  `status`: its run's, where it has one under way */
/** The chats, by their ids: where each runs, and the chat that started it. @returns {Record<string, Member>} */
const family = () => ({
  apps: { on: PC, title: "Mobile apps", ago: 1 },
  android: { on: MAC, title: "Android app", ago: 1.5, of: "apps", branch: "feat/android" },
  core: { on: PC, title: "Sync core", ago: 3, of: "apps", branch: "feat/core" },
  ci: { on: SRV, title: "Nightly builds", ago: 4, of: "apps" },
  arena: { on: MAC, title: "Arena level", ago: 14, project: "crab", pinned: true },
  light: { on: PC, title: "Bake the lighting", ago: 16, of: "arena", project: "crab" },
  props: { on: MAC, title: "Props", ago: 21, of: "arena", project: "crab" },
  camera: { on: PC, title: "Camera shake", ago: 90, project: "crab" },
  plan: { on: PC, title: "Launch plan", ago: 180 },
  store: { on: MAC, title: "Store page", ago: 190, of: "plan" },
  frames: { on: MAC, title: "Phone frames", ago: 195, of: "store" },
  push: { on: PC, title: "Push notifications", ago: 200, of: "plan" },
  sign: { on: MAC, title: "Signing", ago: 420, branch: "mac/signing" },
});

/** The projects each machine has, by its id. @type {Record<string, string[]>} */
const EVERY = { [PC.id]: ["app", "crab"], [MAC.id]: ["app", "crab"], [SRV.id]: ["app", "crab"] };
/**
 * A machine's Filament: the chats that run on it, and beside a lead here a stand-in for each thread of it that runs on
 * another (src/app/remote-threads.js), whose own machine says who started it. @param {typeof PC} at @param {Record<string, Member>} chats
 * @param {Record<string, string[]>} [has]  the projects each has @returns {import("./helpers/desk-bar.js").Filament}
 */
function filamentOf(at, chats, has = EVERY) {
  /** @type {any[]} */
  const sessions = [];
  /** @type {any[]} */
  const runs = [];
  /** @type {Record<string, any>} */
  const places = {};
  for (const [id, m] of Object.entries(chats)) {
    const project = m.project || "app";
    const cwd = m.branch ? `/wt/${m.branch}` : `/w/${project}`;
    const lead = m.of ? chats[m.of] : null;
    const said = { project, projectName: project, cwd, remoteKey: `github.com/o/${project}`, turns: 2 };
    if (m.on === at) {
      const apart = lead && lead.on !== at;
      sessions.push(chat(id, m.title, m.ago, { ...said, unread: !!m.unread, pinned: !!m.pinned, ...(apart ? { fromAgents: { name: lead.on.name, machineId: lead.on.id, lead: { chat: m.of, title: lead.title } } } : lead ? { threadOf: m.of } : {}) }));
      if (m.status) runs.push(turn(`r-${id}`, id, m.status, m.ago));
      if (m.branch) places[cwd] = { ok: true, place: cwd, main: `/w/${project}`, worktree: true, branch: m.branch, base: "main", onBase: false, ahead: 0, behind: 0, uncommitted: { files: 0 } };
    } else if (lead?.on === at) {
      const state = m.status === "paused" ? "asks" : m.status ? "works" : "rests";
      // In its lead's project, whichever its chat runs in.
      const beside = lead.project || "app";
      sessions.push(chat(`far-${id}`, `${m.title}, as briefed`, m.ago + 5, { ...said, project: beside, projectName: beside, remoteKey: `github.com/o/${beside}`, cwd: `/w/${beside}`, threadOf: m.of, there: { machine: { id: m.on.id.toUpperCase(), name: m.on.name }, chat: id, state, branch: null, why: null, came: false, back: null } }));
    }
  }
  sessions.sort((a, b) => b.lastAt - a.lastAt);
  return { sessions, runs, places, projects: has[at.id].map((id) => ({ id, name: id, cwd: `/w/${id}`, remoteKey: `github.com/o/${id}`, last_seen: T - MIN })) };
}

/** What a bar draws, from its top: each head, and each row a step in under the row it stands under, its branch with it; and what each row says of its machine. @param {any} host */
function drawn(host) {
  /** @type {string[]} */
  const rows = [];
  /** @type {Record<string, string>} */
  const on = {};
  const walk = (/** @type {any} */ el, /** @type {number} */ deep) => {
    const is = (/** @type {string} */ c) => el.classList?.contains(c);
    const said = is("now-row") ? "now-title" : is("now-under") ? "now-under-name" : is("sess-row") ? "sess-title" : "";
    if (is("now-group")) rows.push(`# ${el.textContent}`);
    else if (is("pinned-head")) rows.push("# Pinned");
    else if (is("desk-machine")) rows.push(`@ ${el.textContent}`);
    else if (is("sess-group")) rows.push([`# ${wordsOf(el, "proj")} ${wordsOf(el, "proj-count")}`, all(el, "proj-stack")[0]?.getAttribute("aria-label")].filter(Boolean).join(" · "));
    if (said) {
      const title = wordsOf(el, said);
      rows.push(["  ".repeat(deep) + title, wordsOf(el, is("sess-row") ? "row-where" : "now-where")].filter(Boolean).join(" · "));
      const mark = all(el, "row-on")[0];
      if (mark) on[title] = mark.getAttribute("aria-label");
      return;
    }
    for (const kid of el.children || []) walk(kid, deep + (is("row-threads") || is("now-threads") ? 1 : 0));
  };
  walk(host, 0);
  return { rows, on };
}

/** The bar of each machine over these chats, one after another. @param {Record<string, Member>} chats @param {{ by?: "workspace" | "machine", foldNow?: boolean, has?: Record<string, string[]> }} [o] */
async function bars(chats, { has = EVERY, ...o } = {}) {
  const out = [];
  for (const at of MACHINES) {
    const others = MACHINES.filter((m) => m !== at);
    const b = await bar(filamentOf(at, chats, has), await deskOf(at, others.map((m) => [m, filamentOf(m, chats, has)])), o);
    out.push({ at, ...drawn(b.host) });
    await closeBar();
  }
  return out;
}

/** Each chat stands once, and one that runs on another machine than the bar's says which, by the name rows say; none else says any. @param {Record<string, Member>} chats @param {{ at: typeof PC, rows: string[], on: Record<string, string> }} b */
const marksOnlyElsewhere = (chats, { at, rows, on }) => {
  const names = { [PC.id]: "on Main PC", [MAC.id]: MAC_SAID, [SRV.id]: "on build-1" };
  const titles = rows.map((r) => r.trim().split(" · ")[0]);
  const listed = Object.values(chats).filter((m) => titles.includes(m.title));
  assert.deepEqual(listed.filter((m) => titles.filter((t) => t === m.title).length > 1).map((m) => m.title), [], `twice on ${at.name}`);
  assert.deepEqual(on, Object.fromEntries(listed.filter((m) => m.on !== at).map((m) => [m.title, names[m.on.id]])), `on ${at.name}`);
};

// (fails before: yes — a thread there stood in that machine's own list alone, "From PC agents", and on a third machine
// twice, its stand-in beside it; own chats stood first, so each machine's order was its own)
test("a family over three machines at rest: the same rows in the same order in each bar, each thread under its lead, its branch said; a machine only on what runs elsewhere", async () => {
  const chats = family();
  const each = await bars(chats);
  assert.deepEqual(each[0].rows, [
    "# Pinned", "Arena level", "  2 finished", "  Bake the lighting", "  Props",
    "# app 9",
    "Mobile apps", "  3 finished", "  Android app · feat/android", "  Sync core · feat/core", "  Nightly builds",
    "Launch plan", "  3 finished", "  Store page", "    Phone frames", "  Push notifications",
    "Signing · mac/signing",
    "# crab 1", "Camera shake",
  ]);
  for (const b of each.slice(1)) assert.deepEqual(b.rows, each[0].rows, `on ${b.at.name} as on ${PC.name}`);
  for (const b of each) marksOnlyElsewhere(chats, b);
});

// (fails before: yes — a thread there that asked or worked was a row of its own in Now, its lead's group without it)
test("at work, asking and finished: Now's groups the same on each machine, a thread that asks in its lead's group", async () => {
  const chats = family();
  Object.assign(chats.apps, { status: "running" });
  Object.assign(chats.android, { status: "paused" });
  Object.assign(chats.ci, { status: "running" });
  Object.assign(chats.light, { unread: true });
  Object.assign(chats.frames, { unread: true });
  const each = await bars(chats);
  const now = (/** @type {string[]} */ rows) => rows.slice(0, rows.findIndex((r) => r.startsWith("# app")));
  assert.deepEqual(now(each[0].rows).map((r) => r.split(" · ")[0]), [
    "# Needs you", "Mobile apps", "  Android app", "  Nightly builds", "  1 finished",
    "# DoneClear", "Arena level", "  Bake the lighting", "  1 finished", "Launch plan", "  Store page", "    Phone frames", "  1 finished",
  ]);
  for (const b of each.slice(1)) assert.deepEqual(b.rows, each[0].rows, `on ${b.at.name} as on ${PC.name}`);
  for (const b of each) marksOnlyElsewhere(chats, b);
});

test("by machine: a family stands whole under its lead's machine, on each of them", async () => {
  const chats = family();
  const each = await bars(chats, { by: "machine" });
  /** What stands under each machine's name, by it, a project with no chat left out. @param {string[]} rows */
  const under = (rows) => {
    /** @type {Record<string, string[]>} */
    const out = {};
    let at = "";
    for (const r of rows) if (r.startsWith("@ ")) out[(at = r.slice(2))] = [];
    else if (at && !/^# .* 0$/.test(r)) out[at].push(r);
    return out;
  };
  assert.deepEqual(under(each[0].rows), {
    "Main PC": ["# app 8", "Mobile apps", "  3 finished", "  Android app · feat/android", "  Sync core · feat/core", "  Nightly builds", "Launch plan", "  3 finished", "  Store page", "    Phone frames", "  Push notifications", "# crab 1", "Camera shake"],
    "Sam's MacBook Pro": ["# app 1", "Signing · mac/signing"],
    "build-1": [],
  });
  for (const b of each.slice(1)) assert.deepEqual(under(b.rows), under(each[0].rows), b.at.name);
  for (const b of each) marksOnlyElsewhere(chats, b);
});

// (fails before: yes — the review of 12-25: a project stood by its pinned chat's age where it was this computer's, and
// one only another machine has by the newest of its chats at home, or nowhere while none was)
test("projects stand in one order on each machine: by their newest chat, wherever it stands, a project only one machine has among them", async () => {
  /** @type {Record<string, Member>} */
  const chats = {
    apps: { on: PC, title: "Mobile apps", ago: 30 },
    arena: { on: MAC, title: "Arena level", ago: 500, project: "crab", pinned: true },
    camera: { on: MAC, title: "Camera shake", ago: 10, project: "crab" },
    clean: { on: SRV, title: "Clean the cache", ago: 5, project: "tools", pinned: true },
    index: { on: SRV, title: "Index the assets", ago: 40, project: "tools" },
    mirror: { on: SRV, title: "Mirror", ago: 20, project: "vendor", pinned: true },
  };
  const has = { [PC.id]: ["app", "crab"], [MAC.id]: ["app", "crab"], [SRV.id]: ["app", "tools", "vendor"] };
  const each = await bars(chats, { has });
  assert.deepEqual(each[0].rows, ["# Pinned", "Clean the cache", "Mirror", "Arena level", "# tools 1", "Index the assets", "# crab 1", "Camera shake", "# vendor 0", "# app 1", "Mobile apps"]);
  for (const b of each.slice(1)) assert.deepEqual(b.rows, each[0].rows, `on ${b.at.name} as on ${PC.name}`);
});

// (fails before: yes — the review of 12-25: a thread here of a chat there was counted twice in its project, and a folded
// project marked this computer's own at work alone)
test("Now folded: a project counts each chat once on each machine, and its head says the same of who works and waits in it", async () => {
  const chats = family();
  delete chats.arena.pinned;
  Object.assign(chats.android, { status: "paused" });
  Object.assign(chats.core, { status: "running" });
  Object.assign(chats.light, { status: "running" });
  Object.assign(chats.props, { status: "running" });
  for (const has of [EVERY, { ...EVERY, [SRV.id]: ["app"] }]) {
    const each = await bars(chats, { foldNow: true, has });
    assert.deepEqual(each[0].rows.filter((r) => r.startsWith("# ") && !r.startsWith("# Now")), ["# app 9 · A chat in it waits for you · 1 working in it", "# crab 4 · 2 working in it"]);
    for (const b of each.slice(1)) assert.deepEqual(b.rows, each[0].rows, `on ${b.at.name} as on ${PC.name}`);
    for (const b of each) marksOnlyElsewhere(chats, b);
  }
});

// (fails before: yes — the review of 12-25: a stand-in stood by its own pin and its own age, which its chat's machine never saw)
test("a thread pinned where it runs stands under Pinned on each machine, by when it was used there", async () => {
  const chats = family();
  Object.assign(chats.store, { pinned: true });
  chats.notes = { on: PC, title: "Release notes", ago: 193, pinned: true };
  const each = await bars(chats);
  assert.deepEqual(each[0].rows.slice(0, each[0].rows.findIndex((r) => r.startsWith("# app"))), ["# Pinned", "Arena level", "  2 finished", "  Bake the lighting", "  Props", "Store page", "  1 finished", "  Phone frames", "Release notes"]);
  for (const b of each.slice(1)) assert.deepEqual(b.rows, each[0].rows, `on ${b.at.name} as on ${PC.name}`);
  for (const b of each) marksOnlyElsewhere(chats, b);
});

// (fails before: yes — the review of 12-25: the row went with its chat into the project archived there, and stood nowhere)
test("a thread whose project is archived on the machine it runs on: its stand-in stands under its lead on each machine", async () => {
  const chats = family();
  chats.props.ago = 30;
  /** @param {typeof PC} at */
  const of = (at) => {
    const f = filamentOf(at, chats);
    if (at === PC) f.projects = f.projects.map((p) => (p.id === "crab" ? { ...p, archived: true } : p));
    return f;
  };
  for (const at of MACHINES) {
    const { host } = await bar(of(at), await deskOf(at, MACHINES.filter((m) => m !== at).map((m) => [m, of(m)])));
    const { rows } = drawn(host);
    assert.deepEqual(rows.slice(1, 5), ["Arena level", "  2 finished", "  Bake the lighting, as briefed", "  Props"], at.name);
    assert.ok(!rows.includes("Bake the lighting"), at.name);
    await closeBar();
  }
});

// (fails before: yes — the second read of 12-25: at work it stood in Now by itself and by its stand-in in the list, or
// twice in Now where its lead's project was the archived one)
test("a thread at work whose project is archived, on its machine or its lead's, stands once on each machine, Now open or folded", async () => {
  for (const archivedOn of [PC, MAC]) for (const foldNow of [false, true]) {
    const chats = family();
    delete chats.arena.pinned;
    Object.assign(chats.light, { status: "running" });
    /** @param {typeof PC} at */
    const of = (at) => {
      const f = filamentOf(at, chats);
      if (at === archivedOn) f.projects = f.projects.map((p) => (p.id === "crab" ? { ...p, archived: true } : p));
      return f;
    };
    for (const at of MACHINES) {
      const { host } = await bar(of(at), await deskOf(at, MACHINES.filter((m) => m !== at).map((m) => [m, of(m)])), { foldNow });
      const { rows } = drawn(host);
      const said = `${at.name}, archived on ${archivedOn.name}${foldNow ? ", Now folded" : ""}\n${rows.join("\n")}`;
      assert.equal(rows.filter((r) => /^ *Bake the lighting/.test(r)).length, 1, said);
      if (!foldNow) assert.deepEqual(rows.slice(0, 3).map((r) => r.replace(", as briefed", "")), ["# Working", "Arena level", "  Bake the lighting"], said);
      await closeBar();
    }
  }
});

// (fails before: yes — the second read of 12-25: a thread there lifted its lead's project on the lead's machine alone)
test("a thread lifts the project it runs in, on each machine, by project and by machine", async () => {
  /** @type {Record<string, Member>} */
  const chats = {
    apps: { on: PC, title: "Mobile apps", ago: 5 },
    android: { on: MAC, title: "Android app", ago: 1, of: "apps", project: "tools" },
    camera: { on: PC, title: "Camera shake", ago: 3, project: "crab" },
    clean: { on: MAC, title: "Clean the cache", ago: 9, project: "tools" },
  };
  const has = { [PC.id]: ["app", "crab"], [MAC.id]: ["app", "crab", "tools"], [SRV.id]: ["app"] };
  const each = await bars(chats, { has });
  assert.deepEqual(each[0].rows, ["# tools 1", "Clean the cache", "# crab 1", "Camera shake", "# app 2", "Mobile apps", "  1 finished", "  Android app"]);
  for (const b of each.slice(1)) assert.deepEqual(b.rows, each[0].rows, `on ${b.at.name} as on ${PC.name}`);
  for (const b of await bars(chats, { by: "machine", has })) {
    const rows = b.rows.filter((r) => !/^# .* 0$/.test(r));
    assert.deepEqual(rows.slice(rows.indexOf("@ Main PC") + 1).slice(0, 6), ["# crab 1", "Camera shake", "# app 2", "Mobile apps", "  1 finished", "  Android app"], b.at.name);
  }
});

// (fails before: yes — the review of 12-25: Pin wrote the stand-in's own, which nothing shows, and stood on while its
// machine was silent; so did the open page's Pin and its title's double press)
test("a thread there of a chat here: pinned, named and marked on its machine, and none of it while that one does not answer", async () => {
  const chats = family();
  Object.assign(chats.android, { pinned: true });
  const on = async (/** @type {string} */ status) => {
    const { host, sb } = await bar(filamentOf(PC, chats), await deskOf(PC, [[MAC, filamentOf(MAC, chats), status], [SRV, filamentOf(SRV, chats)]]));
    /** @type {any[]} */
    const asked = [];
    /** @type {any} */ (globalThis).filamentMachines.call = async (/** @type {any} */ p) => (asked.push([p.op, p.machine, p.chat, p.on]), { ok: true, status: 200, json: { ok: true } });
    const row = all(host, "sess-row").find((r) => wordsOf(r, "sess-title") === "Android app");
    row.dispatch("contextmenu", {});
    const items = all(all(document.body, "zc-menu").at(-1), "zc-menu-item");
    const item = (/** @type {RegExp} */ label) => items.find((i) => label.test(i.textContent));
    const { createHeader } = await import("../src/ui/harness/header.js");
    /** @type {string[]} */
    const said = [];
    const noop = () => {};
    const head = /** @type {any} */ (createHeader({ onFork: noop, onReload: noop, onRenamed: noop, onArchived: noop, getChat: () => null, onToast: (words) => void said.push(words), listActs: () => sb.listActs("far-android") }));
    head.setChat({ chainId: "far-android", title: "Android app, as briefed", pinned: false });
    return { row, item, asked, said, head, name: all(head.el, "c-title-btn")[0] };
  };
  const up = await on("online");
  assert.ok(!up.item(/^Rename/).hasAttribute("disabled") && !up.item(/^Mark as unread/).hasAttribute("disabled"));
  up.item(/^Unpin/).dispatch("click");
  all(up.row, "pin")[0].dispatch("click");
  await up.head.togglePinned();
  assert.deepEqual(up.asked, Array(3).fill(["pin", "m-mac", "android", false]), "its row's menu, its row's button and the open page's Pin");
  up.name.dispatch("dblclick");
  assert.equal(all(document.body, "zc-dialog").length, 1, "its name asked for the chat there");
  assert.equal(all(up.head.el, "c-title-edit").length, 0);
  await closeBar();
  const off = await on("offline");
  for (const label of [/^Unpin/, /^Rename/, /^Mark as unread/]) assert.ok(off.item(label).hasAttribute("disabled") && /MacBook Pro is offline/.test(off.item(label).textContent), String(label));
  assert.equal(all(off.row, "pin").length, 0);
  await off.head.togglePinned();
  off.name.dispatch("dblclick");
  assert.deepEqual([off.said, off.asked, all(off.head.el, "c-title-edit").length], [Array(2).fill("Sam's MacBook Pro is offline"), [], 0]);
});

/** How often a chat's name stands in a bar. @param {any} host @param {string} title */
const times = (host, title) => drawn(host).rows.filter((r) => r.trim().split(" · ")[0] === title).length;

// (fails before: yes — the review of 12-25: Clear left the group, its thread there marked only after the group was
// placed again)
test("Done's Clear, once: a group with threads on both machines goes, each marked seen on its own", async () => {
  const chats = family();
  Object.assign(chats.store, { unread: true });
  Object.assign(chats.push, { unread: true });
  const { host } = await bar(filamentOf(PC, chats), await deskOf(PC, [[MAC, filamentOf(MAC, chats)], [SRV, filamentOf(SRV, chats)]]));
  /** @type {any[]} */
  const seen = [];
  /** @type {any} */ (globalThis).filamentMachines.seen = async (/** @type {any[]} */ ...a) => void seen.push(a);
  assert.deepEqual(drawn(host).rows.slice(0, 5), ["# DoneClear", "Launch plan", "  Store page", "  Push notifications", "  1 finished"]);
  all(host, "now-clear")[0].dispatch("click");
  assert.equal(all(host, "now-row").length, 0);
  assert.deepEqual(seen, [["m-mac", ["store"]]]);
  assert.equal(times(host, "Launch plan"), 1, "home in its project, its threads folded under it");
});

// (fails before: yes — the review of 12-25: a group led there was no row of this Now's to place, so its chat here stood
// twice as its turn began and nowhere as it ended in a list by time)
test("a thread here of a chat there, by project and by time: its group rises into Now as its turn begins, stays its quiet minute as it ends, and stands once each time", async () => {
  for (const by of /** @type {const} */ (["workspace", "grouped"])) {
    const chats = family();
    const pc = filamentOf(PC, chats);
    const { host, sb } = await bar(pc, await deskOf(PC, [[MAC, filamentOf(MAC, chats)], [SRV, filamentOf(SRV, chats)]]), { by });
    const inNow = () => all(host, "now-under-name").some((x) => x.textContent === "Bake the lighting");
    assert.deepEqual([times(host, "Bake the lighting"), inNow()], [1, false], by);
    pc.runs = [turn("r1", "light", "running", 0)];
    await sb.loadRuns();
    assert.deepEqual([times(host, "Bake the lighting"), inNow()], [1, true], `${by}: at work`);
    assert.equal(all(host, "now-row").map((r) => wordsOf(r, "now-title")).join(), "Arena level", "in its lead's group");
    pc.runs = [turn("r1", "light", "done", 0)];
    // Its Filament marks it as it ends, nobody looking.
    pc.sessions.find((s) => s.id === "light").unread = true;
    await sb.load();
    await sb.loadRuns();
    assert.equal(times(host, "Bake the lighting"), 1, `${by}: ended`);
    assert.equal(all(host, "now-row").map((r) => wordsOf(r, "now-title")).join(), "Arena level", `${by}: its quiet minute, as on the lead's machine`);
    await closeBar();
  }
});

// (fails before: yes — the Mac's row of its own chat was a chat apart from its lead)
test("a thread pressed opens where it runs, from each bar; its row on its own machine has the menu it has alone", async () => {
  const chats = family();
  const menuOf = async (/** @type {any} */ desk) => {
    const { host, press } = await bar(filamentOf(MAC, chats), desk);
    const opened = press(/^Android/);
    const row = all(host, "sess-row").find((r) => /^Android/.test(wordsOf(r, "sess-title")));
    row.dispatch("contextmenu");
    const labels = all(all(document.body, "zc-menu").at(-1), "zc-menu-item").map((x) => x.textContent);
    await closeBar();
    return { opened, labels };
  };
  const others = await deskOf(MAC, [[PC, filamentOf(PC, chats)], [SRV, filamentOf(SRV, chats)]]);
  const alone = await menuOf(null);
  assert.equal(alone.opened, "android");
  assert.ok(alone.labels.length > 3);
  assert.deepEqual(await menuOf(others), alone, "its own chat, as ever");
  for (const at of [PC, SRV]) {
    const { press } = await bar(filamentOf(at, chats), await deskOf(at, MACHINES.filter((m) => m !== at).map((m) => [m, filamentOf(m, chats)])));
    assert.equal(press(/^Android/), "m-mac #/task/android", at.name);
    await closeBar();
  }
});

test("a machine's word alone moves no other machine's chat: one it says is its thread stands where its own machine has it", async () => {
  const chats = family();
  const mac = filamentOf(MAC, chats);
  mac.sessions.push({ ...mac.sessions[0], id: "far-camera", title: "Mine now", threadOf: "sign", there: { machine: { id: PC.id, name: PC.name }, chat: "camera", state: "rests", branch: null } });
  const on = await bar(filamentOf(PC, chats), await deskOf(PC, [[MAC, mac], [SRV, filamentOf(SRV, chats)]]));
  assert.ok(drawn(on.host).rows.includes("Camera shake"), drawn(on.host).rows.join("\n"));
  assert.ok(drawn(on.host).rows.includes("Signing · mac/signing"), "with no thread under it but what that machine keeps there");
  await closeBar();
  const third = await bar(filamentOf(SRV, chats), await deskOf(SRV, [[PC, filamentOf(PC, chats)], [MAC, mac]]));
  assert.ok(drawn(third.host).rows.includes("Camera shake"));
});
