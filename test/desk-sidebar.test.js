// @ts-check
// The desk in the left bar (the remote desk of 11-22, s1b): every other machine's chats beside This computer's. What
// the app tells the page is read field by field — every string in it is another machine's — and each row keyed by its
// machine, never a chat id of this computer's (lib/desk.js); Now draws their rows among its own, each with its machine's
// chip, greyed while that machine does not answer, a press opening it on its machine (now-list.js); and under the
// projects, a repository's chats on every machine stand as one — by a remote that names a host alone (sidebar.js).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeH, fakeDrawIn, textOf } from "./helpers/fake-dom.js";
import { createNow } from "../src/ui/harness/now-list.js";
import { withThreads } from "../src/ui/harness/lib/now.js";
import { ICONS } from "../src/ui/harness/lib/icons.js";
import { MACHINE_COLORS, MACHINE_ICONS, awayWords, deskLed, deskListKey, deskRoute, deskRowsIn, deskShows, readDesk, shortNames } from "../src/ui/harness/lib/desk.js";
import { followLeads, kinOf, mergeKey, NO_KIN } from "../src/ui/rules/family.js";
import { deskProjects, ownKeysOf, stateOf } from "../src/ui/rules/lists.js";
import { deskGroups, deskMarks } from "../src/ui/rules/now.js";
import { appSource, harnessCss } from "./helpers/page-source.js";

const mk = /** @type {any} */ (fakeH);
/** Every node under `el` that carries the class, in order. @param {any} el @param {string} c @returns {any[]} */
const every = (el, c) => {
  /** @type {any[]} */
  const out = [];
  /** @param {any} n */
  const walk = (n) => {
    for (const k of n?.kids || []) {
      if (!k || typeof k !== "object") continue;
      if (String(k.attrs?.class || "").split(/\s+/).includes(c)) out.push(k);
      walk(k);
    }
  };
  walk(el);
  return out;
};

const T = 90_000_000;
/** A row of a machine's Now as its watch gives it (lib/now.js NowRow). @param {Record<string, any>} o */
const nowRow = (o) => ({ key: `chat:${o.chain}`, thread: null, group: "works", title: "A chat", project: "shop", fact: "working", tone: "", icon: "messageSquare", tile: "model", model: "opus", at: T, under: [], team: "", step: "", ...o });
/** A chat as its watch lists it (desktop/lib/watch.js DeskChat). @param {Record<string, any>} o */
const chat = (o) => ({ title: "A chat", project: "shop", projectId: "p1", cwd: "/w/shop", when: T, unread: false, pinned: false, threadOf: null, from: "", remoteKey: null, ...o });
/** Their rows as Now groups them (now-list.js). @param {import("../src/ui/harness/lib/desk.js").DeskNow} l @returns {import("../src/ui/harness/lib/desk.js").DeskGroups} */
const grouped = (l) => /** @type {any} */ (withThreads(l, { chats: l.chats, made: (id) => /** @type {any} */ (l.made(id)) }));
/** The desk as main.js tells it: This computer, Studio online, Laptop offline. */
const told = () => ({
  here: { id: "local", name: "This computer", color: "purple", icon: "monitor" },
  machines: [
    {
      id: "m-studio", name: "Studio", status: "online", refused: false, color: "teal", icon: "server", flags: ["remote-key"],
      rows: { needs: [nowRow({ chain: "s1", group: "needs", fact: "asks: Which branch?", tone: "asks", tile: "needs", at: T - 1000 })], works: [nowRow({ chain: "s2", at: T - 5000 })], done: [] },
      recent: [chat({ chain: "s1", remoteKey: "github.com/o/shop" }), chat({ chain: "s3", title: "Docs pass", remoteKey: "github.com/o/shop", when: T - 9000 }), chat({ chain: "s4", title: "Infra", project: "infra", projectId: "p9", remoteKey: "/srv/git/infra", when: T - 8000 })],
    },
    {
      id: "m-laptop", name: "Laptop", status: "offline", refused: false, color: "orange", icon: "laptop", flags: [],
      rows: { needs: [], works: [nowRow({ chain: "l1", at: T - 2000 })], done: [nowRow({ chain: "l2", group: "done", fact: "finished", tile: "done", at: T - 3000 })] },
      recent: [chat({ chain: "l3", title: "Laptop's shop chat", remoteKey: "github.com/o/shop", when: T - 4000 }), chat({ chain: "l4", title: "Laptop's infra", project: "infra", projectId: "q2", remoteKey: "/srv/git/infra", when: T - 7000 }), chat({ chain: "l5", title: "Blog", project: "blog", projectId: "q3", remoteKey: "gitlab.example/me/blog", when: T - 6000 })],
    },
  ],
});

describe("lib/desk.js: what the app tells, read", () => {
  // (fails before: yes — the page read no desk)
  test("each row keyed by its machine, its chat's id there apart; every field checked; a refused machine's rows none", () => {
    const raw = told();
    raw.machines[0].rows.works.push(nowRow({ chain: "s9", title: "x\u0007y".padEnd(400, "z"), icon: "constructor", tile: "evil", tone: "<b>", project: 5, space: undefined }), nowRow({ chain: "bad id!" }), nowRow({ chain: "s10", space: { project: "p", name: "Pulse" } }));
    raw.machines.push({ id: "m-gone", name: "Gone", status: "online", refused: true, color: "blue", icon: "cloud", flags: [], rows: { needs: [nowRow({ chain: "g1" })], works: [], done: [] }, recent: [chat({ chain: "g2" })] });
    raw.machines.push(/** @type {any} */ ({ id: "local", name: "Me again", rows: { needs: [nowRow({ chain: "z" })] } }), /** @type {any} */ ({ id: "m-studio", name: "Studio twin" }), /** @type {any} */ ({ name: "no id" }));
    const d = readDesk(raw);
    assert.ok(d);
    assert.deepEqual(d.machines.map((m) => [m.id, m.name, m.status, m.color, m.icon]), [
      ["m-studio", "Studio", "online", "teal", "server"],
      ["m-laptop", "Laptop", "offline", "orange", "laptop"],
      ["m-gone", "Gone", "online", "blue", "cloud"],
    ], "This computer's own id, a second of one id and one with none: none");
    const s = d.machines[0];
    assert.deepEqual(s.rows.needs.map((r) => [r.key, r.chain, r.there.chain, r.group, r.tone]), [["m:m-studio/chat:s1", "m:m-studio/chat:s1", "s1", "needs", "asks"]], "no chat of this computer's is found by it");
    const odd = s.rows.works.find((r) => r.there.chain === "s9");
    assert.ok(odd);
    assert.deepEqual([odd.title.length, odd.title.slice(0, 3), odd.icon, odd.tile, odd.tone, odd.project], [300, "x y", "messageSquare", "agent", "", ""], "words clipped, control characters gone, a glyph this page has, its marks as they may be");
    assert.equal(Object.prototype.hasOwnProperty.call(ICONS, "constructor"), false);
    assert.deepEqual(s.rows.works.map((r) => r.there.chain), ["s2", "s9"], "an id that is no id, and a Space's button: none");
    assert.deepEqual([d.machines[2].rows, d.machines[2].recent], [{ needs: [], works: [], done: [] }, []], "a machine that signed this window out: none of its rows");
    assert.deepEqual(s.flags, ["remote-key"]);
    const c = s.recent[0];
    assert.deepEqual([c.key, c.there.chain, c.remoteKey, c.merge, c.machine.name], ["m:m-studio/chat:s1", "s1", "github.com/o/shop", "github.com/o/shop", "Studio"]);
    assert.equal(s.recent[2].merge, null, "a remote that is a folder stands with nothing");
    assert.equal(readDesk(null), null);
    assert.equal(readDesk({ machines: "x" }), null);
    const bad = readDesk({ machines: [{ id: "m-x", color: "red; background:url(x)", icon: "<svg>", status: "pwned" }] });
    assert.deepEqual([bad?.machines[0].color, bad?.machines[0].icon, bad?.machines[0].status, bad?.machines[0].name], ["blue", "monitor", "reconnecting", "Another machine"], "a colour, an icon and a state this page knows, else its own");
    // (fails before: yes — the s1e review) A chat whose id is dots alone, which Clear would send up its path there
    // (/sessions/../settings), is no chat; a machine's no machine.
    const dots = readDesk({ machines: [{ id: "..", name: "Up" }, { id: "m-y", name: "Y", recent: [{ chain: "..", title: "up", when: 1 }, { chain: "c.1", title: "ok", when: 2 }] }] });
    assert.deepEqual([dots?.machines.map((m) => m.id), dots?.machines[0].recent.map((c) => c.there.chain)], [["m-y"], ["c.1"]]);
  });

  // (fails before: yes — the desk's page knew neither this computer's id nor where a chat of another machine's went)
  test("where a chat is now that its machine holds a copy of, and this computer's id as the others know it: each read, checked, and drawn again as it moves", () => {
    const raw = /** @type {any} */ (told());
    raw.here.machine = "M-Here";
    const to = { id: "M-Here", name: "Desk" };
    const said = (/** @type {any} */ away) => {
      raw.machines[0].recent[0].away = away;
      return readDesk(raw);
    };
    const d = said({ standing: "given", to, at: T });
    assert.equal(d?.here.machine, "m-here");
    assert.deepEqual(d?.machines[0].recent[0].away, { standing: "given", to: { id: "m-here", name: "Desk" }, at: T });
    assert.equal(d?.machines[0].recent[1].away, null);
    assert.equal(said({ standing: "held", to: { id: "m-z" }, at: "x" })?.machines[0].recent[0].away?.to.name, "another machine");
    for (const away of [{ standing: "lost", to }, { standing: "given", to: { id: "../x" } }, { standing: "given" }, "given", null]) assert.equal(said(away)?.machines[0].recent[0].away, null, JSON.stringify(away));
    assert.equal(readDesk(told())?.here.machine, "");
    const key = (/** @type {any} */ x) => deskListKey(x, new Set(), new Map());
    assert.notEqual(key(said({ standing: "given", to, at: T })), key(said({ standing: "held", to, at: T })));
  });

  test("mergeKey: a key that names a host; a folder, a relative path, a drive, a home folder, none", () => {
    assert.equal(mergeKey("github.com/o/r"), "github.com/o/r");
    assert.equal(mergeKey("GitLab.Example/Group/Sub/R"), "gitlab.example/group/sub/r");
    assert.equal(mergeKey("gitserver/repo"), "gitserver/repo");
    for (const k of ["/srv/git/app", "../app", "./app", "C:/repos/app", "c:/x", "~/app", "\\\\server\\share", "github.com", "github.com/", "", "a b/c", null, 7]) assert.equal(mergeKey(k), null, String(k));
  });

  test("deskRoute: a chat's address on its machine's page, a sub-agent's with it beside the chat", () => {
    assert.equal(deskRoute({ chain: "s1", thread: null }), "#/task/s1");
    assert.equal(deskRoute({ chain: "a/b", thread: "t1" }), "#/task/a%2Fb/agent/t1");
  });

  test("deskGroups: every machine's Now as one, newest first; a machine left out, none of its", () => {
    const d = readDesk(told());
    const g = deskGroups(d);
    assert.deepEqual(g.works.map((r) => r.key), ["m:m-laptop/chat:l1", "m:m-studio/chat:s2"]);
    assert.deepEqual(g.done.map((r) => r.key), ["m:m-laptop/chat:l2"]);
    assert.deepEqual(deskGroups(d, new Set(["m-laptop"])).works.map((r) => r.key), ["m:m-studio/chat:s2"]);
    assert.deepEqual(deskGroups(null), { needs: [], works: [], done: [] });
  });

  // (fails before: yes — no list said a chat's repository)
  test("deskProjects: a repository's chats under the project here that has it; the rest as one per repository, else per machine's project; by machine, apart", () => {
    const d = readDesk(told());
    const { joined, apart } = deskProjects(d, new Map([["github.com/o/shop", "own-shop"]]));
    assert.deepEqual(joined.get("own-shop")?.map((c) => c.key), ["m:m-studio/chat:s1", "m:m-laptop/chat:l3", "m:m-studio/chat:s3"], "both machines' chats of its repository, newest first");
    assert.deepEqual(apart.map((g) => [g.key, g.name, g.machines.map((m) => m.id), g.chats.map((c) => c.there.chain)]), [
      ["repo:gitlab.example/me/blog", "blog", ["m-laptop"], ["l5"]],
      ["m:m-laptop/project:q2", "infra", ["m-laptop"], ["l4"]],
      ["m:m-studio/project:p9", "infra", ["m-studio"], ["s4"]],
    ], "two machines' /srv/git/infra are two projects: a folder says nothing across machines");
    const none = deskProjects(d, new Map());
    assert.deepEqual(none.apart[0].key, "repo:github.com/o/shop");
    assert.deepEqual(none.apart[0].machines.map((m) => m.id), ["m-studio", "m-laptop"], "one repository on two machines: one group");
    const byMachine = deskProjects(d, new Map([["github.com/o/shop", "own-shop"]]), new Set(["m-laptop"]), { merge: false });
    assert.equal(byMachine.joined.size, 0);
    assert.deepEqual(byMachine.apart.map((g) => g.key), ["m:m-studio/project:p1", "m:m-studio/project:p9"], "one machine's, each project its own");
  });

  // (fails before: yes — the review of s1b: every chat with a row in their Now stood nowhere while Now hid it, and a
  // side team's chat stood as a project's own; and, the owner's of 12-22, a thread stood nowhere, where its own machine's
  // bar draws it under its lead)
  test("deskProjects: what Now shows stands there alone; the rest here, a thread with its project's chats, its lead's key on it; a side team's none", () => {
    const raw = told();
    raw.machines[0].recent.push(chat({ chain: "s5", title: "Its thread", threadOf: "s3", remoteKey: "github.com/o/shop" }), chat({ chain: "s6", title: "Side team", kind: "team", remoteKey: "github.com/o/shop" }));
    const d = readDesk(raw);
    const keys = (/** @type {ReturnType<typeof deskProjects>} */ p) => [...(p.joined.get("own") || []), ...p.apart.flatMap((g) => g.chats)].map((c) => c.there.chain).sort();
    const own = new Map([["github.com/o/shop", "own"]]);
    assert.deepEqual(keys(deskProjects(d, own)), ["l3", "l4", "l5", "s1", "s3", "s4", "s5"], "Now folded: every one of theirs here");
    assert.equal(d?.machines[0].recent.find((c) => c.there.chain === "s5")?.threadOf, "m:m-studio/chat:s3", "never a chat of this computer's");
    assert.deepEqual(keys(deskProjects(d, own, new Set(), { inNow: new Set(["m:m-studio/chat:s1"]) })), ["l3", "l4", "l5", "s3", "s4", "s5"], "one Now shows: there alone");
  });

  // (fails before: yes — the owner's of 12-22: a chat pinned on its machine stood here as a plain chat of its project)
  test("deskProjects: a chat pinned on its machine stands under Pinned with its threads, whatever their project, and in no project; by machine too", () => {
    const raw = told();
    raw.machines[0].recent.push(
      chat({ chain: "p1", title: "Pinned", pinned: true, remoteKey: "github.com/o/shop", when: T - 20_000 }),
      chat({ chain: "p2", title: "Its thread", threadOf: "p1", project: "infra", projectId: "p9", when: T - 1000 }),
      chat({ chain: "p3", title: "That one's, its starter archived", threadOf: "gone", threadUnder: "p2", threadOfName: "Old lead", when: T - 30_000 }),
    );
    const d = readDesk(raw);
    const own = new Map([["github.com/o/shop", "own"]]);
    const of = (/** @type {ReturnType<typeof deskProjects>} */ p) => [p.pinned.map((c) => c.there.chain), [...(p.joined.get("own") || []), ...p.apart.flatMap((g) => g.chats)].map((c) => c.there.chain).filter((c) => c.startsWith("p"))];
    assert.deepEqual(of(deskProjects(d, own)), [["p2", "p1", "p3"], []]);
    assert.deepEqual(of(deskProjects(d, new Map(), new Set(["m-laptop"]), { merge: false })), [["p2", "p1", "p3"], []]);
    assert.deepEqual(of(deskProjects(d, own, new Set(["m-studio"]))), [[], []], "its machine left out: none of them");
    assert.deepEqual(of(deskProjects(d, own, new Set(), { inNow: new Set(["m:m-studio/chat:p1", "m:m-studio/chat:p2", "m:m-studio/chat:p3"]) })), [[], []], "in Now: there alone");
    const moved = readDesk(raw);
    if (!moved) throw new Error("no desk");
    const base = deskListKey(d, new Set(), new Map());
    moved.machines[0].recent[3].pinned = false;
    assert.notEqual(deskListKey(moved, new Set(), new Map()), base, "unpinned there: the list drawn again");
  });

  // (fails before: yes — the owner's of 12-22: a lead and its threads were rows of their own, or none)
  test("deskLed: a lead and its threads are one group under the highest of them, once; a machine left out brings none, nor a stand-in here", () => {
    const raw = told();
    raw.machines[0].recent.push(chat({ chain: "t1", title: "Failed and seen", threadOf: "s3", last: { fact: "failed: out of memory", failed: true, at: T - 6000 } }), chat({ chain: "s2", title: "At work", threadOf: "s3" }));
    /** @type {any} */ (raw.machines[0].rows.works[0]).under = [{ key: "thread:sa_1", thread: "sa_1", name: "Builder\u0007", at: T, ranOn: { model: "opus" }, onclick: "x" }, { thread: "bad id!" }];
    const d = readDesk(raw);
    const flat = deskGroups(d);
    const g = grouped(deskLed(flat, d));
    assert.deepEqual(g.works.map((r) => [r.key, r.fact, (r.threads || []).map((t) => [t.key, t.tone, t.fact])]), [
      ["m:m-laptop/chat:l1", "working", []],
      ["m:m-studio/chat:s3", "2 threads", [["m:m-studio/chat:s2", "", "working"], ["m:m-studio/chat:t1", "error", "failed: out of memory"]]],
    ]);
    const lead = /** @type {import("../src/ui/harness/lib/desk.js").DeskRow} */ (g.works[1]);
    assert.deepEqual([lead.machine.name, lead.there], ["Studio", { chain: "s3", thread: null }], "a lead with no row of its own is one made for it, opened on its machine");
    assert.deepEqual(lead.threads?.[0].under, [{ key: "m:m-studio/thread:sa_1", thread: "sa_1", name: "Builder ", at: T, ranOn: { model: "opus" } }], "a thread's agent at work under it, its fields checked");
    assert.deepEqual(deskRowsIn(g.works).map((r) => r.there.chain), ["l1", "s3", "s2", "t1"]);
    // Its machine left out: the row of a chat kept for its Bring back stands alone, with none of the rest.
    const out = new Set(["m-studio"]);
    /** @type {import("../src/ui/harness/lib/desk.js").DeskKept} */
    const kept = (_, chain) => chain === "s2";
    assert.deepEqual(grouped(deskLed(deskGroups(d, out, kept), d, out, kept)).works.map((r) => [r.there.chain, r.threads?.length || 0]), [["l1", 0], ["s2", 0]]);
    // The lead a stand-in here shows: its thread at work there stands by itself.
    /** @type {import("../src/ui/harness/lib/desk.js").DeskStandIns} */
    const standIns = (_, chain) => chain === "s3";
    assert.deepEqual(grouped(deskLed(deskGroups(d, new Set(), undefined, standIns), d, new Set(), undefined, standIns)).works.map((r) => [r.there.chain, r.threads?.length || 0]), [["l1", 0], ["s2", 0]]);
  });

  // (fails before: yes — the review of 12-23: past the fifty Done rows read of a machine, a thread finished since you
  // looked went behind its lead's finished line as one seen; and a chat of a project archived there stood under Pinned)
  test("a thread finished since you looked whose row was not told is a line of its lead's group, never behind its finished line; a chat of a project archived there stands in Now alone", () => {
    const raw = told();
    raw.machines[0].recent.push(
      chat({ chain: "t1", title: "New to you", threadOf: "s3", unread: true }), chat({ chain: "t2", title: "Seen", threadOf: "s3" }),
      chat({ chain: "p1", title: "Shelved", pinned: true, project: "attic", projectId: "p7", shelved: true }), chat({ chain: "p2", title: "Its thread", threadOf: "p1", project: "attic", projectId: "p7", shelved: true }),
    );
    raw.machines[0].rows.works.push(nowRow({ chain: "s3" }), nowRow({ chain: "p2" }));
    const d = readDesk(raw);
    const works = grouped(deskLed(deskGroups(d), d)).works;
    const seen = grouped(deskLed(deskGroups(d), d, new Set(), undefined, undefined, { seen: (key) => key === "m:m-studio/chat:t1" })).works.find((r) => r.there.chain === "s3");
    assert.deepEqual(seen?.threads?.map((t) => !!t.behind), [true, true], "opened here, its machine's list a moment behind: seen");
    const of = (/** @type {string} */ chain) => (works.find((r) => r.there.chain === chain)?.threads || []).map((t) => [/** @type {any} */ (t).there.chain, !!t.behind]);
    assert.deepEqual(of("s3"), [["t1", false], ["t2", true]]);
    assert.deepEqual(of("p1"), [["p2", false]], "one at work: in its lead's group");
    const p = deskProjects(d, new Map());
    assert.deepEqual([p.pinned, p.apart.flatMap((g) => g.chats)].flat().filter((c) => c.projectId === "p7"), []);
    // But one whose changes wait to come back here, whose Bring back its row carries.
    const waits = deskProjects(d, new Map(), new Set(), { kept: (_, chain) => chain === "p2" });
    assert.deepEqual(waits.apart.flatMap((g) => g.chats).filter((c) => c.projectId === "p7").map((c) => c.there.chain), ["p2"]);
  });

  test("ownKeysOf: each project here by its repository, a key two share the first's; mergeKey's rule", () => {
    assert.deepEqual([...ownKeysOf([{ id: "p1", remoteKey: "github.com/o/shop" }, { id: "p2", remoteKey: "github.com/o/shop" }, { id: "p3", remoteKey: "/srv/git/x" }, { id: "p4" }, null])], [["github.com/o/shop", "p1"]]);
  });

  // (fails before: yes — the review of s1b: every word their agents said drew the bar whole)
  test("deskListKey moves with what the list shows — a chat's title, a machine's state, what stands in Now, a mark — and not with a Now row's words", () => {
    const d = readDesk(told());
    const base = deskListKey(d, new Set(), new Map());
    const moved = readDesk(told());
    if (!moved) throw new Error("no desk");
    moved.machines[0].rows.works[0].fact = "Edit src/app.js";
    assert.equal(deskListKey(moved, new Set(), new Map()), base, "Now draws that alone");
    moved.machines[1].status = "online";
    assert.notEqual(deskListKey(moved, new Set(), new Map()), base);
    assert.notEqual(deskListKey(d, new Set(["m:m-studio/chat:s1"]), new Map()), base);
    assert.notEqual(deskListKey(d, new Set(), deskMarks(deskGroups(d))), base);
    assert.deepEqual([...deskMarks(deskGroups(d))], [["m:m-laptop/chat:l1", "works"], ["m:m-studio/chat:s2", "works"], ["m:m-studio/chat:s1", "needs"]]);
  });

  // (fails before: yes — x98's second read: a machine left out took a Run on chat's Bring back with it, and each word of
  // its agents still drew the bar)
  test("a machine left out: none of its rows or chats, but those kept — a Run on chat whose changes wait to come back —; its moves move no key", () => {
    const d = readDesk(told());
    const out = new Set(["m-laptop"]);
    /** @type {import("../src/ui/harness/lib/desk.js").DeskKept} */
    const kept = (machine, chain) => machine === "m-laptop" && (chain === "l2" || chain === "l5");
    assert.deepEqual(deskGroups(d, out).done.map((r) => r.key), []);
    assert.deepEqual(deskGroups(d, out, kept).done.map((r) => r.key), ["m:m-laptop/chat:l2"], "kept in Now: its Bring back under its row");
    assert.deepEqual(deskGroups(d, out, kept).works.map((r) => r.key), ["m:m-studio/chat:s2"], "the rest of it left out");
    const own = new Map([["github.com/o/shop", "own-shop"]]);
    const chains = (/** @type {ReturnType<typeof deskProjects>} */ p) => [...[...p.joined.values()].flat(), ...p.apart.flatMap((g) => g.chats)].map((c) => c.key).sort();
    assert.deepEqual(chains(deskProjects(d, own, out, { kept })), ["m:m-laptop/chat:l5", "m:m-studio/chat:s1", "m:m-studio/chat:s3", "m:m-studio/chat:s4"]);
    const [studio, laptop] = d?.machines || [];
    assert.deepEqual([deskShows(laptop, out), deskShows(laptop, out, kept), deskShows(studio, out)], [false, true, true]);
    // Its moves draw nothing: a chat of it that is not kept moved, the key is the same.
    const base = deskListKey(d, new Set(), new Map(), out, kept);
    const moved = readDesk(told());
    if (!moved) throw new Error("no desk");
    moved.machines[1].recent[1].title = "Renamed there";
    moved.machines[1].status = "online";
    assert.equal(deskListKey(moved, new Set(), new Map(), out), deskListKey(d, new Set(), new Map(), out), "a machine left out moves nothing");
    assert.notEqual(deskListKey(moved, new Set(), new Map(), out, kept), base, "one with a kept chat stands, its state with it");
    moved.machines[1].status = "offline";
    assert.equal(deskListKey(moved, new Set(), new Map(), out, kept), base, "a chat of it not kept: nothing");
  });

  // (fails before: yes — the remote threads plan's rt3a: a thread on another machine of a chat here stood twice, its
  // stand-in under its lead and its chat there in that machine's Now and projects)
  test("a chat a stand-in here shows — a thread on that machine of a chat here — stands in neither Now's Working nor the projects, but under Needs you while it asks there; once it comes, the list's key moves", () => {
    const d = readDesk(told());
    /** @type {import("../src/ui/harness/lib/desk.js").DeskStandIns} */
    const standIns = (machine, chain) => machine === "m-studio" && (chain === "s1" || chain === "s2" || chain === "s3");
    assert.deepEqual(deskGroups(d, new Set(), undefined, standIns).works.map((r) => r.key), ["m:m-laptop/chat:l1"], "its row in their Now: under its lead here instead");
    assert.deepEqual(deskGroups(d, new Set(), undefined, standIns).needs.map((r) => r.key), ["m:m-studio/chat:s1"], "asking there: the one row that says so");
    const own = new Map([["github.com/o/shop", "own-shop"]]);
    const chains = (/** @type {ReturnType<typeof deskProjects>} */ p) => [...[...p.joined.values()].flat(), ...p.apart.flatMap((g) => g.chats)].map((c) => c.key).sort();
    assert.ok(chains(deskProjects(d, own)).includes("m:m-studio/chat:s3"));
    assert.ok(!chains(deskProjects(d, own, new Set(), { standIns })).includes("m:m-studio/chat:s3"), "nor among their projects");
    assert.ok(chains(deskProjects(d, own, new Set(), { standIns: (machine, chain) => machine === "m-laptop" && chain === "s3" })).includes("m:m-studio/chat:s3"), "its id on another machine: that one's chat stands");
    assert.notEqual(deskListKey(d, new Set(), new Map(), new Set(), undefined, standIns), deskListKey(d, new Set(), new Map()), "its stand-in come: the list drawn again without it");
  });

  // (fails before: yes — the owner's of 12-25: a thread and its stand-in were two rows, on two machines or on a third)
  test("kinOf: a thread that runs apart from its lead and its stand-in are one row; a machine's word alone joins none of another's chats", () => {
    const raw = /** @type {any} */ (told());
    raw.here.machine = "m-here";
    const standIn = (/** @type {string} */ chain, /** @type {string} */ machine, /** @type {string} */ of, o = {}) => chat({ chain, title: "As briefed", threadOf: "s3", runsOn: { machine: { id: machine, name: "M" }, chat: of, state: "works" }, ...o });
    raw.machines[0].recent.push(standIn("f1", "m-laptop", "l3"), standIn("f2", "m-here", "mine"), standIn("f3", "m-here", "notes"), standIn("f4", "m-laptop", "l4"));
    raw.machines[1].recent.find((/** @type {any} */ c) => c.chain === "l3").leadThere = { machine: "M-Studio", chat: "s3" };
    const own = [
      { id: "lead", title: "Here" },
      { id: "far", title: "Its thread there", threadOf: "lead", there: { machine: { id: "M-Laptop", name: "Laptop" }, chat: "l5", state: "rests" } },
      { id: "mine", title: "Started from Studio", fromAgents: { name: "Studio", machineId: "M-Studio", lead: { chat: "s3", title: "Docs pass" } } },
      { id: "notes", title: "Nobody's thread" },
    ];
    const d = readDesk(raw);
    const kin = kinOf(d, own, () => true);
    assert.deepEqual([...kin.rows], [
      ["m:m-laptop/chat:l5", "far"],
      ["m:m-studio/chat:f1", "m:m-laptop/chat:l3"],
      ["m:m-studio/chat:f2", "mine"],
    ], "a stand-in here for its chat there; there, its chat for it, here or on a third machine — never one that does not say so itself (notes, l4)");
    assert.deepEqual([...kin.leads].map(([id, l]) => [id, l.threadOf]), [["m:m-laptop/chat:l3", "m:m-studio/chat:s3"], ["mine", "m:m-studio/chat:s3"]]);
    assert.deepEqual([...kin.twins].map(([id, c]) => [id, c.title]), [["far", d?.machines[1].recent.find((c) => c.there.chain === "l5")?.title]]);
    assert.equal(kinOf(null, own, () => true), NO_KIN);
    assert.equal(kinOf(readDesk(told()), [{ id: "a" }], () => true), NO_KIN, "no thread apart: nothing joined");
  });

  test("stateOf: a stand-in whose thread runs on a machine that is not told of stands as it says the thread does", () => {
    const on = (/** @type {string} */ state) => /** @type {any} */ ({ key: "m:a/chat:f", runsOn: { machine: { id: "b" }, chat: "l", state }, unread: true });
    assert.deepEqual(["asks", "works", "rests", "away", "ended"].map((state) => stateOf(on(state), new Map())), ["needs", "works", "unread", "unread", "unread"]);
    assert.equal(stateOf(on("works"), new Map([["m:a/chat:f", /** @type {const} */ ("needs")]])), "needs", "its row in Now goes before");
  });

  // (fails before: yes — the review of 12-25: whichever machine was read last had it)
  test("kinOf: two machines keep a stand-in of one chat, its lead moved between them: it stands as the one it names says", () => {
    const own = [{ id: "mine", title: "Started from Studio", fromAgents: { name: "Studio", machineId: "M-Studio", lead: { chat: "s3", title: "Docs pass" } } }];
    const standIn = () => chat({ chain: "f", title: "As briefed", threadOf: "s3", runsOn: { machine: { id: "m-here", name: "Here" }, chat: "mine", state: "works" } });
    for (const turned of [false, true]) {
      const raw = /** @type {any} */ (told());
      raw.here.machine = "m-here";
      for (const m of raw.machines) m.recent.push(standIn());
      if (turned) raw.machines.reverse();
      const kin = kinOf(readDesk(raw), own, () => true);
      assert.deepEqual([...kin.rows.keys()].sort(), ["m:m-laptop/chat:f", "m:m-studio/chat:f"]);
      assert.equal(kin.leads.get("mine")?.threadOf, "m:m-studio/chat:s3");
    }
  });

  test("followLeads: each chat in the list that has its lead, one behind another; one whose lead stands nowhere is handed back", () => {
    const a = [{ id: "a" }];
    const at = new Map([["a", a]]);
    const left = followLeads([{ chat: { id: "c" }, lead: "b" }, { chat: { id: "b" }, lead: "a" }, { chat: { id: "x" }, lead: "gone" }], at);
    assert.deepEqual([a.map((c) => c.id), left.map((f) => f.chat.id)], [["a", "b", "c"], ["x"]]);
  });

  test("shortNames: a machine without its owner's name, but where two would be named alike", () => {
    const names = (/** @type {string[]} */ ...list) => [...shortNames(list.map((name, i) => ({ id: `m${i}`, name }))).values()];
    assert.deepEqual(names("Sam's MacBook Pro", "Main PC", "Ana’s Mac mini", "it's"), ["MacBook Pro", "Main PC", "Mac mini", "it's"]);
    assert.deepEqual(names("Sam's MacBook Pro", "Ana's MacBook Pro", "Studio"), ["Sam's MacBook Pro", "Ana's MacBook Pro", "Studio"]);
  });

  // (fails before: yes — the review of s1b: a moment past a Date's threw where its row's age is written, and the bar drew no more)
  test("a moment no Date holds is none", () => {
    const raw = told();
    raw.machines[0].recent[0].when = 1e20;
    raw.machines[0].rows.works[0].at = 1e20;
    const d = readDesk(raw);
    assert.deepEqual([d?.machines[0].recent[0].when, d?.machines[0].rows.works[0].at], [0, 0]);
  });

  test("awayWords: none while it answers; why its rows stand as they last stood", () => {
    const d = readDesk(told());
    assert.equal(awayWords(d?.machines[0] ?? /** @type {any} */ ({})), "");
    assert.equal(awayWords(d?.machines[1] ?? /** @type {any} */ ({})), "Laptop is offline: its chats as they last stood");
    assert.match(awayWords({ id: "x", name: "Box", color: "blue", icon: "server", status: "disconnected", refused: false }), /disconnected in this window/);
  });

  test("the machine chip and the desk name the same colours and icons as the app (desktop/lib/machines.js)", async () => {
    const m = await import("../desktop/lib/machines.js");
    assert.deepEqual([...MACHINE_COLORS], [...m.MACHINE_COLORS]);
    assert.deepEqual([...MACHINE_ICONS], [...m.MACHINE_ICONS]);
    for (const i of MACHINE_ICONS) assert.ok(Object.prototype.hasOwnProperty.call(ICONS, i), `${i} drawn`);
  });
});

describe("Now lists every machine's rows (now-list.js)", () => {
  /** Now with one chat of its own at work, and the desk's rows. */
  async function deskNow() {
    const t = Date.now();
    const d = readDesk(told());
    // Their moments as now's: Now reads its own clock.
    for (const m of d?.machines || []) for (const g of /** @type {const} */ (["needs", "works", "done"])) for (const r of m.rows[g]) r.at = t - (T - r.at);
    const runs = [{ id: "r1", kind: "agent-turn", status: "running", startedAt: t - 3000, endedAt: null, events: 1, meta: { chain: "c1", model: "opus" } }];
    /** @type {any[]} */
    const opened = [];
    /** @type {any[]} */
    const openedThere = [];
    /** @type {any[]} */
    const seenThere = [];
    let more = /** @type {any} */ (deskLed(deskGroups(d), d));
    /** What the rail's badge was told, each time. @type {[number, number][]} */
    const counts = [];
    const now = createNow({
      h: mk, drawIn: fakeDrawIn, call: /** @type {any} */ (async () => ({ events: [] })),
      chats: (c) => (c === "c1" ? { title: "Parser refactor", project: "filament", when: t, unread: false } : null),
      unread: () => new Set(), holders: () => new Map(), onOpen: (r) => void opened.push(r.chain), onSeen: () => {},
      on: (r) => { const m = /** @type {any} */ (r).machine; return m ? { id: m.id, name: m.name, icon: m.icon, color: m.color, off: m.status !== "online" } : null; },
      more: () => more, onOpenMore: (r) => void openedThere.push([r.machine.id, r.there.chain]), onSeenMore: (rows) => void seenThere.push(rows.map((r) => r.key)),
      onCount: (n, w) => void counts.push([n, w]),
    });
    await now.update(/** @type {any} */ (runs));
    return { now, opened, openedThere, seenThere, counts, more: () => more, setMore: (/** @type {any} */ m) => { more = m; now.refresh(); } };
  }

  // (fails before: yes — the hunt on s1b: the rail's badge counted this computer's alone, and heard nothing of theirs moving)
  test("the rail's badge is told what needs you and what works anywhere, as Now's head counts it — again as only theirs move", async () => {
    const { counts, more, setMore } = await deskNow();
    const g = more();
    assert.ok(g.needs.length > 0 && g.works.length > 0, "the desk has rows of both");
    assert.deepEqual(counts.at(-1), [g.needs.length, 1 + g.works.length], "this computer's one at work, and theirs");
    setMore({ ...g, needs: [] });
    assert.deepEqual(counts.at(-1), [0, 1 + g.works.length], "theirs moved alone: told");
    setMore(null);
    assert.deepEqual(counts.at(-1), [0, 1], "the bar on This computer's alone");
  });

  // (fails before: yes — Now listed This computer's rows alone)
  test("their rows among its own, newest first, each with its machine; keyed by machine, no chat id of this computer's; greyed while away", async () => {
    const { now } = await deskNow();
    const rows = every(now.el, "now-row");
    // Laptop's at work since 2 s ago, this computer's since 3 s, Studio's since 5 s.
    assert.deepEqual(rows.map((r) => [r.attrs["data-key"], r.attrs["data-chain"] ?? null, r.attrs["data-machine"] ?? null]), [
      ["m:m-studio/chat:s1", null, "m-studio"],
      ["m:m-laptop/chat:l1", null, "m-laptop"],
      ["chat:c1", "c1", null],
      ["m:m-studio/chat:s2", null, "m-studio"],
      ["m:m-laptop/chat:l2", null, "m-laptop"],
    ]);
    assert.deepEqual(rows.map((r) => every(every(r, "now-title-line")[0], "row-on").map((c) => [c.attrs.class, c.attrs["aria-label"], textOf(c)])), [
      [["row-on c-teal", "on Studio", "Studio"]], [["row-on c-orange is-off", "on Laptop, which does not answer now", "Laptop"]], [], [["row-on c-teal", "on Studio", "Studio"]], [["row-on c-orange is-off", "on Laptop, which does not answer now", "Laptop"]],
    ], "on the title's own line, and none on this computer's");
    assert.equal(every(rows[0], "row-on-ic")[0].attrs.html, ICONS.server);
    assert.deepEqual(rows.map((r) => String(r.attrs.class).includes("is-away")), [false, true, false, false, true], "Laptop does not answer: its rows as they last stood, greyed");
    assert.match(String(rows[1].attrs.title), /Laptop is offline/);
    assert.deepEqual(every(now.el, "now-count").map((c) => textOf(c)), ["1"], "what needs you there counts in Now's head");
  });

  test("a press opens it on its machine — never a chat here —; Done's Clear marks theirs seen there; none told, none drawn", async () => {
    const { now, opened, openedThere, seenThere, setMore } = await deskNow();
    const rows = every(now.el, "now-row");
    rows[0].dispatch("click");
    rows[3].dispatch("keydown", { key: "Enter" });
    rows[2].dispatch("click");
    assert.deepEqual(openedThere, [["m-studio", "s1"], ["m-studio", "s2"]]);
    assert.deepEqual(opened, ["c1"], "its own row opens its own chat");
    every(now.el, "now-clear")[0].dispatch("click");
    assert.deepEqual(seenThere, [["m:m-laptop/chat:l2"]]);
    setMore(null);
    assert.deepEqual(every(now.el, "now-row").map((r) => r.attrs["data-key"]), ["chat:c1"], "the bar on This computer's alone: its own rows");
  });
});

describe("the bar's own Now and the other machines' Done (now-list.js, place)", () => {
  /** The bar's own Now, nothing at work here, five of Studio's finished unread. */
  async function barNow() {
    const t = Date.now();
    const raw = told();
    raw.machines = [raw.machines[0]];
    raw.machines[0].rows = { needs: [], works: [], done: [1, 2, 3, 4, 5].map((i) => nowRow({ chain: `d${i}`, group: "done", fact: "finished", tile: "done", at: t - i * 1000 })) };
    const d = readDesk(raw);
    const now = createNow({
      h: mk, drawIn: fakeDrawIn, call: /** @type {any} */ (async () => ({ events: [] })), chats: () => null, unread: () => new Set(), holders: () => new Map(),
      onOpen: () => {}, onSeen: () => {}, place: true, held: () => 0, more: () => deskLed(deskGroups(d), d),
    });
    await now.update([]);
    return now;
  }

  // (fails before: yes — the review of s1b: Earlier drew nothing where this computer's Done moved not)
  test("their Done past its newest three under Earlier, which shows them at once; Now says which of theirs it shows", async () => {
    const now = await barNow();
    const done = () => every(now.el, "now-row").map((r) => r.attrs["data-key"]);
    assert.deepEqual(done(), ["m:m-studio/chat:d1", "m:m-studio/chat:d2", "m:m-studio/chat:d3"]);
    assert.deepEqual([...now.theirsShown()], done(), "the rest stand in their projects");
    const earlier = every(now.el, "now-earlier");
    assert.deepEqual(earlier.map((b) => textOf(b)), ["Earlier (2)"]);
    earlier[0].dispatch("click");
    assert.equal(done().length, 5, "drawn at once");
    assert.equal(now.theirsShown().size, 5);
  });

  // (fails before: yes — the review of s1b: folded, theirs stood nowhere)
  test("folded, Now shows none of theirs: each stands in its project", async () => {
    const now = await barNow();
    const head = every(now.el, "now-head")[0] || now.el.kids?.[0];
    head.dispatch("click");
    assert.equal(every(now.el, "now-row").length, 0);
    assert.equal(now.theirsShown().size, 0);
  });
});

describe("the left bar's desk (sidebar.js, pinned in the source)", () => {
  const bar = readFileSync(new URL("../src/ui/harness/sidebar.js", import.meta.url), "utf8");
  const preload = readFileSync(new URL("../desktop/harness-preload.cjs", import.meta.url), "utf8");

  // (fails before: yes — the bar heard no desk)
  test("it hears the desk from the app alone, lists theirs while All machines is on, and leaves out a machine unticked", () => {
    assert.match(bar, /if \(typeof bridge\?\.onDesk === "function"\) \{\n\s+bridge\.onDesk\(\(\/\*\* @type \{unknown\} \*\/ d\) => \{\n\s+desk = readDesk\(d\);\n\s+readMoved\(\);\n\s+now\.refresh\(\);/);
    // The list drawn again where what it shows of theirs moved alone, Now at every word (the review of s1b).
    assert.match(bar, /if \(deskDrawn !== deskListNow\(\)\) draw\(\);\n\s+\}\);/);
    // (fails before: yes — x98's second read: a machine left out moved the key, and every word of its agents drew the bar)
    // …and what a row here wears of a chat that moved there, whatever the list is grouped by (desk-moved-chat.test.js).
    assert.match(bar, /return \(deskOn\(\) \? deskListKey\(deskShown\(\), now\.theirsShown\(\), marks, hiddenMachines\(\), keptThere, \(machine, chain\) => apart\(machine, chain\) \|\| moved\.gone\(machine, chain\) \|\| moved\.worn\(machine, chain\)\) : ""\) \+ wornKey\(moved, kin, now\.theirsShown\(\), marks\);/);
    // A laptop that drives a workstation and has no project of its own lists the workstation's.
    assert.match(bar, /\[\.\.\.state\.chats\.values\(\)\]\.some\(\(c\) => c\.cwd\)\) \|\| deskOn\(\);/);
    assert.match(bar, /\[\.\.\.state\.chats\.values\(\)\]\.some\(\(c\) => c\.cwd\) \|\| deskOn\(\);/);
    // Ctrl+Shift+[ and ]: every chat the bar lists, another machine's shown in place — not one of a machine that does not
    // answer, nor a lead's finished line, which is no chat.
    assert.ok(bar.includes('const inList = [...list.querySelectorAll(".sess-row:not(.desk-row.is-away):not(.row-done)")];'));
    // Any machine listed, or one left out whose Run on chat waits to bring its changes back (desk-work.js).
    assert.match(bar, /const deskOn = \(\) => \{\n\s+const hidden = hiddenMachines\(\);\n\s+return !!desk\?\.machines\.some\(\(m\) => deskShows\(m, hidden, keptThere\)\);/);
    assert.match(bar, /const waitsBack = \(machine, chain\) => !!work\?\.waiting\(machine, chain\);/);
    assert.match(bar, /const keptThere = \(machine, chain\) => waitsBack\(machine, chain\) \|\| moved\.kin\(machine, chain\);/);
    assert.match(bar, /const g = deskGroups\(desk, hiddenMachines\(\), keptThere, moved\.gone\);/);
    // (fails before: yes — the remote threads plan's rt3a: a thread on another machine of a chat here was listed twice,
    // its stand-in under its lead and its chat there among that machine's) The chats a stand-in here shows, by machine.
    assert.match(bar, /const standIns = \(\) => \(machine, chain\) => kin\.rows\.has\(thereKey\(machine, chain\)\);/);
    // Its own row in Now while it works or asks there and no row of that machine's says so.
    assert.match(bar, /\n    there: \(\) => standInsNow\(\),\n/);
    assert.match(bar, /const said = new Set\(g \? \[\.\.\.g\.needs, \.\.\.g\.works, \.\.\.g\.done\]\.map\(\(r\) => r\.chain\) : \[\]\);/);
    // (fails before: yes — x98's second read: This computer's alone was the page's own choice, so the machines menu,
    // Settings and `filament desk` said a machine listed that the bar did not list) Every machine left out, of one setting.
    assert.doesNotMatch(bar, /MACHINES_KEY|allMachines/, "no choice of the page's own");
    assert.match(bar, /const none = machines\.every\(\(m\) => hidden\.has\(m\.id\)\);/);
    assert.match(bar, /\{ type: "radio", label: desk\.here\.name, checked: none, onClick: \(\) => \{ if \(!none\) void hideMachines\(machines, true\); \} \},/);
    assert.match(bar, /\{ type: "radio", label: "All machines", checked: !none, onClick: \(\) => \{ if \(none\) void hideMachines\(machines, false\); \} \},/);
    // (fails before: yes — the owner's of 12-02: the machines left out were this page's own, which the app's menu,
    // Settings and the command line could not move) The data folder's, moved there; the bar drawn again as it moves.
    assert.match(bar, /const hiddenMachines = \(\) => deskHidden\(\);/);
    assert.match(bar, /const out = hidden\.has\(m\.id\);\n\s+return \{ type: "check", label: m\.name, inset: true, checked: !out, onClick: \(\) => void hideMachines\(\[m\], !out\) \};/);
    assert.match(bar, /const got = await setDeskHidden\(Object\.fromEntries\(list\.map\(\(m\) => \[m\.id, hide\]\)\)\);/);
    // Drawn again as the page's copy moves: its own write, Settings' or a read of /api/state (state.js `onConfigMoved`).
    assert.match(bar, /onConfigMoved\(\(\) => \{\n\s+if \(\[\.\.\.hiddenMachines\(\)\]\.sort\(\)\.join\(" "\) !== hiddenDrawn\) hiddenMoved\(\);/);
    assert.doesNotMatch(bar, /machinesHidden/, "no list of its own");
    const app = appSource();
    assert.equal(app.match(/state\.config = st\.config \|\| \{\};[\s\S]{0,120}?configMoved\(\);/g)?.length, 2, "each read of /api/state tells what hears the configuration");
    // (fails before: yes — x98's second read: Auto counted a machine left out as idle, and named it nowhere) Run on reads
    // every machine, whatever the bar shows; Ctrl+K searches those it lists.
    assert.match(app, /return new Map\(sidebar\.deskEvery\(\)\.map\(\(m\) => \[m\.id, m\.rows\.works\.length\]\)\);/);
    assert.match(app, /return key \? sidebar\.deskEvery\(\)\.filter\(\(m\) => m\.recent\.some\(\(c\) => c\.merge === key\)\)/);
    assert.match(app, /machines: \(\) => sidebar\.deskMachines\(\),/);
    assert.match(bar, /deskEvery: \(\) => desk\?\.machines \|\| \[\],/);
    assert.match(bar, /\.\.\.\(deskOn\(\) \? \[\{ type: "radio", label: "Machine", checked: organizeBy === "machine",/, "Group by Machine where there is another");
  });

  test("a row of theirs opens at its chat's address — in place beside the bar where the page can (desk-in-place.test.js), else on its machine through the app (`openOn`); Clear marks them seen there", () => {
    assert.match(bar, /openOnMachine\(r\.machine, deskRoute\(r\.there\)\);/);
    // (fails before: yes — the review of s2e: a sub-agent's machine said its id with capitals, and Open on found no
    // machine) Its id in lower case, as the app keeps it (desktop/lib/machines.js `idOf`).
    assert.match(bar, /const machine = asKept\(m\);\n\s+if \(cb\.openThere\) return cb\.openThere\(machine, route\);\n\s+const g = [^\n]+\n\s+void \(g\.filamentApp \?\? g\.filamentMachines\)\?\.openOn\?\.\(machine\.id, route\)\?\.catch\?\.\(\(\) => \{\}\);/);
    assert.match(bar, /const id = String\(m\.id \|\| ""\)\.toLowerCase\(\);\n\s+return \{ id, name: m\.name, flags: desk\?\.machines\.find\(\(x\) => x\.id === id\)\?\.flags \|\| \[\] \};/, "by its id as the app keeps it");
    assert.match(bar, /for \(const \[id, chains\] of by\) void bridge\?\.seen\?\.\(id, chains\)\?\.catch\?\.\(\(\) => \{\}\);/);
    assert.match(preload, /seen: \(id, chains\) => ipcRenderer\.invoke\("filament:desk-seen", \{ id: String\(id\), chains: Array\.isArray\(chains\) \? chains\.slice\(0, 50\)\.map\(String\) : \[\] \}\),/);
  });

  test("under the projects: one chat, one place — theirs Now shows stand nowhere else —; a project here takes its repository's chats from every machine", () => {
    assert.match(bar, /const keys = apart \? new Map\(\) : ownKeysOf\(state\.projects \|\| \[\]\);[^]{0,300}?return deskProjects\(desk, keys, hiddenMachines\(\), \{ merge: !apart, inNow: now\.theirsShown\(\), kept: keptThere, standIns: standIns\(\), moved, pinnedHere: pinnedApart, kin \}\);/);
    // By machine, each machine's own groups under its name — a machine left out but for what waits to come back from it.
    assert.match(bar, /const groups = \(perMachine\?\.apart \|\| \[\]\)\.filter\(\(dg\) => dg\.machines\[0\]\.id === m\.id\);/);
    assert.match(bar, /if \(!deskShows\(m, hidden, keptThere\)\) continue;/);
    assert.match(bar, /"\/memory\/projects\?remotes=1" : "\/memory\/projects"/, "the projects asked with their remotes in the app");
    // Their rows: their menu, their Pin and Delete are done on their machine — nothing of this computer's acts on them.
    const row = bar.slice(bar.indexOf("function deskChatRow(c, "), bar.indexOf("\n  }\n", bar.indexOf("function deskChatRow(c, ")));
    assert.doesNotMatch(row, /chatMenu|deleteChat|markSeen|api\(/);
    assert.match(row, /farActs\(cOf\(\)\)\.pin\(!c\.pinned\)/);
    assert.match(row, /farActs\(cOf\(\)\)\.remove\(\)/);
    assert.match(row, /h\("span", \{ class: "sess-title" \}, c\.title\)/, "its words as text");
  });

  // (fails before: yes — the review of s2d: a folded project hid its rows' Bring back pills, and nothing on its head said
  // that changes waited)
  test("a folded project's head says how many of its chats on other machines have changes waiting; open, its rows say it", () => {
    const fn = bar.slice(bar.indexOf("function backCount(chats)"), bar.indexOf("function deskGroupEl(dg"));
    assert.match(fn, /chats\.filter\(\(c\) => c\.machine && work\.waiting\(c\.machine\.id, c\.there\.chain\)\)\.length/);
    assert.match(fn, /`↩ \$\{n\}`/);
    const group = bar.slice(bar.indexOf("function deskGroupEl(dg"), bar.indexOf("function deskChatRow(c, "));
    assert.ok(group.includes("backCount(dg.chats),"), "a project of the other machines' alone");
    assert.match(bar, /mark,\n\s+backCount\(theirs\),\n\s+own \? null : h\("span", \{ class: "proj-count"/, "a project here, for its repository's chats there");
    assert.ok(harnessCss().includes(".sess-group[open] > summary .desk-back-count { display: none; }"), "open, its rows' pills say it");
  });
});
