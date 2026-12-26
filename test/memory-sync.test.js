// @ts-check
// The same memories on all of the person's machines (services/memory/claim-sync.js, app/memory-sync.js), against real
// archives that ask one another: what holds after machines apart changed the same things, what stays each one's own, and
// that any order of changes and asks, on clocks that disagree, ends with the same on every one.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Archive } from "../src/services/memory/archive.js";
import { createMemorySync, sameProject } from "../src/app/memory-sync.js";
import { createChatPackages } from "../src/app/sessions/chat-package.js";
import { removeDirs } from "./helpers/wait.js";

const root = mkdtempSync(join(tmpdir(), "fil-memsync-"));
/** @type {Archive[]} */
const open = [];
after(async () => {
  for (const a of open) a.close();
  await removeDirs(root);
});

/** @type {Map<string, Machine>} */
const all = new Map();
const time = { t: Date.parse("2026-12-01T00:00:00Z") };
/** A machine with projects `repos`, its clock `off` by some ms. @param {string} name @param {{ repos?: string[], off?: number, dir?: string }} [o] */
function machine(name, { repos = ["game"], off = 0, dir = mkdtempSync(join(root, `${name}-`)) } = {}) {
  const now = () => time.t + off;
  /** @type {Machine} */
  const m = {
    name, dir, now, on: true, asks: 0, moved: [],
    archive: new Archive({ file: join(dir, "archive.db"), now }),
    projects: new Map(),
    sync: /** @type {any} */ (null),
    names: new Map(),
    open(repo, folder = `${repo}-on-${name}`) {
      const cwd = join(dir, folder);
      mkdirSync(cwd, { recursive: true });
      const id = String(m.archive.ensureProject(cwd, { name: /** @type {any} */ (repo) }).id);
      m.projects.set(folder === `${repo}-on-${name}` ? repo : folder, id);
      m.names.set(id, { git: `example.com/${repo}`, root: null, names: [] });
      return id;
    },
    add: (text, { repo = "game", ...o } = {}) => m.archive.items.add({ projectId: repo === null ? null : (m.projects.get(repo) ?? null), kind: "fact", text, origin: "learner", ...o }).id,
    find: (text) => m.archive.items.list({ limit: 9999 }).find((/** @type {any} */ i) => i.text === text),
    texts: (repo = "game") => m.archive.items.standing(repo === null ? null : (m.projects.get(repo) ?? null)).map((/** @type {any} */ i) => i.text).sort(),
  };
  open.push(m.archive);
  m.sync = createMemorySync({
    archive: () => m.archive, kept: () => (m.on ? "" : "switched off"), me: () => name, peer: (x) => (all.has(x) ? x : null),
    ask: async (to, q) => (m.asks++, JSON.parse(JSON.stringify(await /** @type {Machine} */ (all.get(to)).sync.answer(JSON.parse(JSON.stringify(q)), name)))),
    named: async (rows) => new Map(rows.flatMap((p) => (m.names.has(p.id) ? [[p.id, /** @type {any} */ (m.names.get(p.id))]] : []))),
    came: (moved) => void m.moved.push(...moved), tell: () => {},
  });
  for (const repo of repos) m.open(repo);
  all.set(name, m);
  return m;
}
/** @typedef {{ name: string, dir: string, now: () => number, on: boolean, asks: number, moved: number[], archive: Archive, projects: Map<string, string>, sync: ReturnType<typeof createMemorySync>,
 *   names: Map<string, import("../src/app/memory-sync.js").ProjectNames>, open: (repo: string, folder?: string) => string, add: (text: string, o?: any) => number, find: (text: string) => any, texts: (repo?: string | null) => string[] }} Machine */
/** `m` hears where `of` stands, and asks for what it does not know. @param {Machine} m @param {Machine} of */
const hears = async (m, of) => {
  m.sync.heard(of.name, of.sync.said(m.name));
  await m.sync.catchUp();
  assert.equal(m.sync.standing(of.name).words ?? "", "");
};
/** Every machine asks every other until none learns anything. @param {Machine[]} machines */
const settled = async (machines) => {
  for (let i = 0; i < 12; i++) {
    const before = machines.map((m) => m.archive.sync.head().rev).join();
    for (const m of machines) for (const of of machines) if (m !== of) await hears(m, of);
    if (machines.map((m) => m.archive.sync.head().rev).join() === before) return i;
  }
  throw new Error("they never came to rest");
};
const by = (/** @type {string} */ who, /** @type {any} */ more = {}) => ({ by: who, ...more });
/** A chat of `m`'s in its folder of `game`, and what it taught there. @param {Machine} m @param {string} key @param {string[]} texts */
const taught = (m, key, ...texts) => {
  const chat = String(m.archive.chainForKey(`h:${key}`, { cwd: join(m.dir, `game-on-${m.name}`), client: "test", model: "m" }).id);
  for (const text of texts) m.archive.items.add({ projectId: m.projects.get("game"), chainId: chat, kind: "fact", text, origin: "learner" });
  return chat;
};
/** The machine `of` as it was when `file` was copied, at the same folders. @param {Machine} of @param {string} file @param {Machine} other */
const restored = (of, file, other) => {
  const dir = mkdtempSync(join(root, `${of.name}-again-`));
  copyFileSync(file, join(dir, "archive.db"));
  const again = machine(of.name, { dir, repos: [] });
  Object.assign(again, { projects: of.projects, names: of.names });
  again.sync = createMemorySync({
    archive: () => again.archive, kept: () => "", me: () => of.name, peer: () => other.name, ask: async (_, q) => JSON.parse(JSON.stringify(await other.sync.answer(q, of.name))),
    named: async () => of.names, came: () => {}, tell: () => {},
  });
  return again;
};
const backup = (/** @type {Machine} */ m) => {
  const file = join(m.dir, "backup.db");
  m.archive.db.exec(`VACUUM INTO '${file.replace(/\\/g, "/")}'`);
  return file;
};

test("what one machine learned the other knows: each project by its repository, the person's own rules everywhere, with its history", async () => {
  const [pc, mac] = [machine("a1"), machine("a2", { repos: ["game", "site"] })];
  const rule = pc.add("never push on a Friday", { repo: null, kind: "rule", origin: "person" });
  const old = pc.add("the port is 3000", { slot: { slot: "server · port", value: "3000" } });
  time.t += 1000;
  const fresh = pc.add("the port is 4000", { slot: { slot: "server · port", value: "4000" } });
  pc.archive.items.setStatus(old, "superseded", by("learner", { reason: `i${fresh} says otherwise`, replacement: fresh }));
  pc.archive.items.note(fresh, "evidence", { by: "learner", detail: { chain: "c1" } });
  pc.archive.items.add({ projectId: null, kind: "permission", text: "bash: npm test" });
  pc.add("only for this chat", { repo: null, projectId: "none" });
  pc.archive.items.add({ projectId: "none", kind: "fact", text: "of a chat with no folder" });
  mac.add("the site is built by hand", { repo: "site" });
  // Numbers of its own there, so none names the same.
  for (let i = 0; i < 5; i++) mac.add(`filler ${i}`, { repo: "site" });

  await hears(mac, pc);
  assert.deepEqual([mac.texts(null), mac.texts()], [["never push on a Friday"], ["the port is 4000"]]);
  const there = mac.find("the port is 3000"), now = mac.find("the port is 4000");
  assert.deepEqual([there.status, there.superseded_by, there.invalid_reason], ["superseded", now.id, `i${now.id} says otherwise`]);
  assert.deepEqual([now.slot, now.slot_value, mac.find("never push on a Friday").origin], ["server · port", "4000", "person"]);
  assert.deepEqual(mac.archive.items.events(now.id).map((/** @type {any} */ e) => [e.action, e.by]), [["created", "learner"], ["evidence", "learner"]]);
  assert.equal(mac.archive.items.events(there.id).at(-1).detail.replacement, now.id);
  assert.equal(mac.archive.items.list({ limit: 99 }).filter((/** @type {any} */ i) => i.kind === "permission" || i.project_id === "none").length, 0, "an always-allow, and a chat's of no folder, stay");
  assert.ok(mac.archive.db.prepare("SELECT 1 FROM engine_outbox WHERE item_id = ? AND op = 'mirror'").get(now.id));

  // The site is none of the PC's projects: nothing of it comes, till it has it.
  await hears(pc, mac);
  assert.equal(pc.find("the site is built by hand"), undefined);
  pc.open("site");
  await hears(pc, mac);
  assert.equal(pc.texts("site").length, 6);

  // Nothing new said, nothing asked.
  await settled([pc, mac]);
  pc.asks = 0;
  await hears(pc, mac);
  assert.equal(pc.asks, 0);
  assert.equal(pc.find("never push on a Friday").id, rule);
});

test("the person's own word holds over what a machine did without knowing of it, whichever is later, and theirs last over theirs before", async () => {
  const [pc, mac, box] = [machine("b1"), machine("b2", { off: 3 * 86400_000 }), machine("b3", { off: -5 * 86400_000 })];
  const ids = ["one", "two", "three"].map((t) => pc.add(t));
  await settled([pc, mac, box]);
  const on = (/** @type {Machine} */ m, /** @type {string} */ t) => m.find(t).id;
  // The person keeps it on the PC; the Mac, its clock days on, lapses it without having heard.
  pc.archive.items.setStatus(ids[0], "confirmed", by("person", { reason: "kept" }));
  time.t += 5000;
  mac.archive.items.setStatus(on(mac, "one"), "dismissed", by("curator", { reason: "lapsed" }));
  // Said again by the person on the box, whose clock is days behind, while the PC retires it by itself.
  box.archive.items.setOrigin(on(box, "two"), "capture");
  box.archive.items.note(on(box, "two"), "heard", by("model", { detail: { from: "learner", quote: "two" } }));
  time.t += 5000;
  pc.archive.items.setStatus(ids[1], "dismissed", by("curator", { reason: "lapsed" }));
  // Both by the person: the later one, though the first machine's clock is far on.
  mac.archive.items.setStatus(on(mac, "three"), "confirmed", by("person"));
  await settled([mac, box]);
  time.t += 5000;
  box.archive.items.setStatus(on(box, "three"), "dismissed", by("person", { reason: "no more" }));
  // In the order that would have the last asked win.
  await hears(mac, pc);
  await hears(box, mac);
  await hears(pc, box);
  await settled([pc, mac, box]);
  for (const m of [pc, mac, box]) {
    assert.deepEqual(["one", "two", "three"].map((t) => m.find(t).status), ["confirmed", "inferred", "dismissed"], m.name);
    assert.equal(m.find("two").origin, "capture", m.name);
    const last = m.archive.items.events(on(m, "one")).filter((/** @type {any} */ e) => e.action === "status").at(-1);
    assert.deepEqual([last.detail.to, last.by], ["confirmed", "person"], `${m.name}: its history ends with what holds`);
  }
  assert.ok(mac.moved.includes(on(mac, "one")), "the Mac's chats hear that it stands again");
});

test("a memory deleted for good goes everywhere, and no machine that slept brings it back; a project let go on one stays on the others", async () => {
  const [pc, mac, box] = [machine("c1"), machine("c2"), machine("c3")];
  const chat = taught(pc, "x", "of the chat");
  pc.add("of the project");
  await settled([pc, mac, box]);
  box.archive.items.note(box.find("of the chat").id, "evidence", { by: "person" });
  assert.equal(pc.archive.deleteChain(chat).items, 1);
  await hears(mac, pc);
  assert.equal(mac.find("of the chat"), undefined);
  await hears(mac, box);
  await settled([pc, mac, box]);
  for (const m of [pc, mac, box]) assert.deepEqual(m.texts(), ["of the project"], m.name);
  assert.equal(mac.archive.db.prepare("SELECT COUNT(*) AS n FROM item_events e WHERE NOT EXISTS (SELECT 1 FROM items i WHERE i.id = e.item_id)").get()?.n, 0);
  // Learned again later, it is a memory of its own.
  mac.add("of the chat");
  await settled([pc, mac, box]);
  assert.deepEqual(pc.texts(), ["of the chat", "of the project"]);

  pc.archive.deleteProject(/** @type {string} */ (pc.projects.get("game")));
  await settled([pc, mac, box]);
  assert.deepEqual([pc.archive.items.list({}).length, mac.texts(), box.texts()], [0, ["of the chat", "of the project"], ["of the chat", "of the project"]]);
  pc.open("game");
  await settled([pc, mac, box]);
  assert.deepEqual(pc.texts(), ["of the chat", "of the project"], "opened here again, it knows what the others kept");
});

test("a chat that lives on another machine goes from here as a copy to read: what it taught stays", async () => {
  const [pc, mac] = [machine("d1"), machine("d2")];
  const chat = taught(pc, "x", "of the chat");
  await settled([pc, mac]);
  pc.archive.awayWhy = (id, o) => (id === chat && !o?.held ? "it is on the Mac" : null);
  assert.equal(pc.archive.deleteChain(chat).items, 0);
  await settled([pc, mac]);
  assert.deepEqual([pc.texts(), mac.texts()], [["of the chat"], ["of the chat"]]);
});

test("two machines that learned the same apart hold it once, by both names; two retired for each other, one stands", async () => {
  const [pc, mac, box, den] = [machine("e1"), machine("e2"), machine("e3"), machine("e4")];
  pc.add("Uses Bun.");
  time.t += 1000;
  mac.add("uses bun");
  pc.add("first");
  pc.add("second");
  // Each told another before the two met.
  await hears(box, mac);
  await hears(den, pc);
  await settled([pc, mac, box, den]);
  for (const m of [pc, mac, box, den]) assert.deepEqual(m.texts(), ["Uses Bun.", "first", "second"], m.name);
  for (const m of [pc, mac, box, den]) assert.equal(m.archive.db.prepare("SELECT COUNT(*) AS n FROM claim_uids WHERE item_id = ?").get(m.find("Uses Bun.").id)?.n, 2, `${m.name}: both names go with it`);

  const merge = (/** @type {Machine} */ m, /** @type {string} */ from, /** @type {string} */ to) => m.archive.items.setStatus(m.find(from).id, "superseded", by("curator", { reason: "the same", replacement: m.find(to).id }));
  merge(pc, "first", "second");
  time.t += 1000;
  merge(mac, "second", "first");
  await settled([pc, mac, box]);
  for (const m of [pc, mac, box]) assert.deepEqual([m.find("first").status, m.find("second").status], ["superseded", "inferred"], m.name);
});

test("a chat's memories moved to another project leave it on every machine, for that project where a machine has it", async () => {
  const [pc, mac, box] = [machine("f1", { repos: ["game", "site"] }), machine("f2", { repos: ["game", "site"] }), machine("f3")];
  const chat = taught(pc, "x", "moves");
  pc.add("stays");
  await settled([pc, mac, box]);
  const was = mac.find("moves").id;
  pc.archive.moveChain(chat, /** @type {string} */ (pc.projects.get("site")));
  await settled([pc, mac, box]);
  assert.deepEqual([mac.texts(), mac.texts("site"), mac.find("moves").id, box.texts()], [["stays"], ["moves"], was, ["stays"]]);
  // And back.
  pc.archive.moveChain(chat, /** @type {string} */ (pc.projects.get("game")));
  await settled([pc, mac, box]);
  for (const m of [pc, mac, box]) assert.deepEqual(m.texts(), ["moves", "stays"], m.name);
});

test("a memory that moved to a project a machine has not leaves that machine once its own word of it is heard, and is not lost", async () => {
  const [pc, mac] = [machine("k1", { repos: ["game", "site"] }), machine("k2")];
  const chat = taught(pc, "x", "moves");
  await settled([pc, mac]);
  pc.archive.moveChain(chat, /** @type {string} */ (pc.projects.get("site")));
  mac.archive.items.setStatus(mac.find("moves").id, "confirmed", by("person"));
  await hears(mac, pc);
  assert.ok(mac.find("moves"), "the PC has not heard of the person's word yet");
  // It is asked by the PC, which says so once it has it.
  pc.sync.heard("k2", mac.sync.said("k1"));
  await pc.sync.catchUp();
  await mac.sync.answer({ took: pc.sync.said("k2")?.took }, "k1");
  await settled([pc, mac]);
  assert.deepEqual([mac.find("moves"), pc.find("moves").status, pc.texts("site")], [undefined, "confirmed", ["moves"]]);
});

test("what two chats taught stays till both are deleted, whichever machine each is on", async () => {
  const [pc, mac] = [machine("l1"), machine("l2")];
  const x = taught(pc, "x", "the build needs Node 24", "only of the first");
  time.t += 1000;
  const y = taught(mac, "y", "The build needs node 24.");
  await settled([pc, mac]);
  mac.archive.items.setStatus(mac.find("the build needs Node 24").id, "confirmed", by("person"));
  pc.archive.deleteChain(x);
  assert.deepEqual([pc.texts(), pc.find("the build needs Node 24").chain_id], [["the build needs Node 24"], y]);
  await settled([pc, mac]);
  for (const m of [pc, mac]) assert.deepEqual([m.texts(), m.find("the build needs Node 24").status, m.find("the build needs Node 24").chain_id], [["the build needs Node 24"], "confirmed", y], m.name);
  // Known to a third that meets them only now.
  const box = machine("l3");
  await settled([pc, mac, box]);
  mac.archive.deleteChain(y);
  await settled([pc, mac, box]);
  for (const m of [pc, mac, box]) assert.deepEqual(m.texts(), [], m.name);
});

test("a chat that said a memory again keeps it when the one it was learned in is deleted, and takes it along as the last of them", async () => {
  const [pc, mac] = [machine("la"), machine("lb")];
  const again = (/** @type {Machine} */ m, /** @type {string} */ chat, /** @type {any} */ o = {}) => m.archive.items.note(m.find("the build needs Node 24").id, "evidence", { by: "learner", detail: { chain: chat, ...o } });
  const x = taught(pc, "x", "the build needs Node 24", "only of the first");
  const z = taught(pc, "z"), y = taught(mac, "y"), w = taught(mac, "w");
  await settled([pc, mac]);
  // One that was only shown it, and found it right, taught nothing.
  again(mac, w, { shown: true });
  time.t += 1000;
  again(mac, y);
  // Not told yet as the first is deleted, on another machine than the one that said it again.
  pc.archive.deleteChain(x);
  assert.deepEqual(pc.texts(), []);
  await settled([pc, mac]);
  for (const m of [pc, mac]) assert.deepEqual([m.texts(), m.find("the build needs Node 24").chain_id], [["the build needs Node 24"], y], m.name);
  // The same between two chats of one machine.
  time.t += 1000;
  again(pc, z);
  await settled([pc, mac]);
  mac.archive.deleteChain(y);
  await settled([pc, mac]);
  for (const m of [pc, mac]) assert.deepEqual([m.texts(), m.find("the build needs Node 24").chain_id], [["the build needs Node 24"], z], m.name);
  mac.archive.deleteChain(w);
  await settled([pc, mac]);
  assert.deepEqual(mac.texts(), ["the build needs Node 24"]);
  pc.archive.deleteChain(z);
  await settled([pc, mac]);
  for (const m of [pc, mac]) assert.deepEqual(m.texts(), [], m.name);
});

test("a chat's word that was taken back keeps nothing", async () => {
  const pc = machine("lc");
  const x = taught(pc, "x", "the build needs Node 24"), y = taught(pc, "y");
  const { id } = pc.find("the build needs Node 24");
  time.t += 1000;
  pc.archive.items.note(id, "evidence", { by: "curator", detail: { chain: y } });
  pc.archive.sync.page({ project: pc.projects.get("game") ?? null, epoch: "", from: 0, me: pc.name, root: null });
  pc.archive.db.prepare("UPDATE item_events SET undone_at = ? WHERE item_id = ? AND action = 'evidence'").run(time.t, id);
  pc.archive.deleteChain(x);
  assert.deepEqual(pc.texts(), []);
});

test("a backup from before a memory was told is known for the same one", async () => {
  const [pc, mac] = [machine("m1"), machine("m2")];
  pc.add("told later");
  const file = backup(pc);
  await settled([pc, mac]);
  const again = restored(pc, file, mac);
  await settled([again, mac]);
  for (const m of [again, mac]) assert.equal(m.archive.db.prepare("SELECT COUNT(*) AS n FROM claim_uids").get()?.n, 1, m.name);
});

// (fails before: yes — it had no name here yet as its deletion came, which went by and was not asked for again)
test("a backup from before a memory was told does not bring it back where its chat was deleted since, and what another chat said too stays", async () => {
  const [pc, mac] = [machine("m3"), machine("m4")];
  const chat = taught(pc, "x", "goes", "said twice"), other = taught(pc, "y");
  pc.archive.items.note(pc.find("said twice").id, "evidence", { by: "learner", detail: { chain: other } });
  const file = backup(pc);
  await settled([pc, mac]);
  pc.archive.deleteChain(chat);
  await settled([pc, mac]);
  assert.deepEqual(mac.texts(), ["said twice"]);
  const again = restored(pc, file, mac);
  assert.deepEqual(again.texts(), ["goes", "said twice"]);
  // Heard before it told anything: the Mac's word of what is gone comes first.
  await hears(again, mac);
  assert.deepEqual(again.texts(), ["said twice"]);
  await settled([again, mac]);
  assert.deepEqual([again.texts(), mac.texts()], [["said twice"], ["said twice"]]);
});

test("a memory that more chats said than any page once took is passed on, and what comes after it too", async () => {
  const [pc, mac] = [machine("m5"), machine("m6")];
  taught(pc, "first", "said all over");
  const { id } = pc.find("said all over");
  for (let i = 0; i < 130; i++) pc.archive.items.note(id, "evidence", { by: "learner", detail: { chain: taught(pc, `chat ${i}`) } });
  pc.add("after it");
  await settled([pc, mac]);
  assert.deepEqual(mac.texts(), ["after it", "said all over"]);
  assert.equal(mac.archive.db.prepare("SELECT COUNT(*) AS n FROM claim_uids").get()?.n, 132);
});

test("when a memory was last used is passed on by a machine that did not use it", async () => {
  const [pc, mac, box] = [machine("n1"), machine("n2"), machine("n3")];
  pc.add("used");
  await settled([pc, mac, box]);
  time.t += 40 * 86400_000;
  pc.archive.db.prepare("INSERT INTO memory_last_used (memory_id, at) VALUES (?, ?)").run(`i${pc.find("used").id}`, time.t);
  await hears(mac, pc);
  await hears(box, mac);
  assert.equal(box.archive.db.prepare("SELECT used FROM claim_sync WHERE item_id = ?").get(box.find("used").id)?.used, time.t);
});

test("a backup put back is heard from the start, and a deletion made since holds", async () => {
  const [pc, mac] = [machine("g1"), machine("g2")];
  pc.add("kept");
  const chat = taught(mac, "x", "goes");
  await settled([pc, mac]);
  const file = backup(pc);
  for (let i = 0; i < 20; i++) pc.add(`since ${i}`);
  await settled([pc, mac]);
  mac.archive.deleteChain(chat);
  await settled([pc, mac]);
  // The PC's memory as it was, by the same machine.
  const again = restored(pc, file, mac);
  // Fewer changes than the Mac heard of, and among them new ones.
  again.add("after the restore");
  assert.ok(again.archive.sync.head().rev < Number(mac.archive.sync.heard("g1", "#")?.rev));
  await settled([again, mac]);
  assert.ok(mac.find("after the restore"));
  assert.deepEqual(again.texts(), mac.texts());
  assert.equal(again.find("goes"), undefined);
});

test("a memory moved out of a project comes back to a machine that has not the new one by a third that slept, and leaves again", async () => {
  const [pc, box, old] = [machine("da", { repos: ["game", "site"] }), machine("db"), machine("dc")];
  const x = taught(pc, "x", "the boss is a crab");
  // The two others have never met.
  await settled([pc, box]);
  await settled([pc, old]);
  time.t += 1000;
  pc.archive.moveChain(x, String(pc.projects.get("site")));
  await settled([pc, box]);
  assert.deepEqual([pc.texts(), pc.texts("site"), box.texts()], [[], ["the boss is a crab"], []]);
  // The third has not heard of it yet, and tells it on.
  await hears(box, old);
  assert.deepEqual(box.texts(), ["the boss is a crab"]);
  await settled([pc, box, old]);
  assert.deepEqual([pc.texts("site"), box.texts(), old.texts()], [["the boss is a crab"], [], []]);
});

test("a project deleted as another machine's memories come is asked for whole when it is opened again", async () => {
  const [pc, mac] = [machine("ea"), machine("eb")];
  pc.add("the port is 4000");
  const folder = join(mac.dir, "game-on-eb"), id = String(mac.projects.get("game"));
  const answer = pc.sync.answer;
  pc.sync.answer = async (q, from) => {
    const r = await answer(q, from);
    if (q.scope && q.scope !== "*") mac.archive.deleteProject(id);
    return r;
  };
  await hears(mac, pc);
  assert.equal(mac.archive.db.prepare("SELECT COUNT(*) AS n FROM items").get()?.n, 0, "none stays of a project that is not there");
  pc.sync.answer = answer;
  mac.archive.ensureProject(folder, { name: /** @type {any} */ ("game") });
  await hears(mac, pc);
  assert.deepEqual(mac.texts(), ["the port is 4000"]);
});

test("a project with no repository is known for the same one when it was deleted here and opened again", async () => {
  const [pc, mac] = [machine("fa"), machine("fb")];
  for (const m of [pc, mac]) {
    const id = String(m.projects.get("game"));
    m.archive.db.prepare("INSERT INTO project_names (project_id, name) VALUES (?, 'n-one')").run(id);
    m.names.delete(id);
  }
  const named = (/** @type {Machine} */ m) => m.names.set(String(m.projects.get("game")), { git: null, root: null, names: m.archive.sync.projectNames(String(m.projects.get("game"))) });
  pc.add("the port is 4000");
  for (const m of [pc, mac]) named(m);
  await hears(mac, pc);
  assert.deepEqual(mac.texts(), ["the port is 4000"]);
  mac.archive.deleteProject(String(mac.projects.get("game")));
  mac.archive.ensureProject(join(mac.dir, "game-on-fb"), { name: /** @type {any} */ ("game") });
  named(mac);
  await hears(mac, pc);
  assert.deepEqual(mac.texts(), ["the port is 4000"]);
});

test("what a machine has not heard yet, for want of the project, keeps the memory where it is", async () => {
  const [pc, mac] = [machine("ga"), machine("gb", { repos: ["game", "site"] })];
  const x = taught(mac, "x", "the boss is a crab");
  await settled([pc, mac]);
  time.t += 1000;
  mac.archive.moveChain(x, String(mac.projects.get("site")));
  // Said again here meanwhile; and the other let the project go before it heard so.
  pc.archive.items.note(pc.find("the boss is a crab").id, "evidence", { by: "learner", detail: { chain: "c" } });
  await hears(pc, mac);
  mac.archive.deleteProject(String(mac.projects.get("game")));
  await settled([pc, mac]);
  assert.deepEqual(pc.texts(), ["the boss is a crab"]);
});

test("two clones here that hold the same: one's chat moved to another project leaves the other clone its own", async () => {
  const [pc, mac] = [machine("ia", { repos: ["game", "site"] }), machine("ib", { repos: ["game", "site"] })];
  const clone = pc.open("game", "game-again");
  const x = taught(pc, "x", "the boss is a crab");
  pc.archive.items.add({ projectId: clone, kind: "fact", text: "the boss is a crab", origin: "learner" });
  await settled([pc, mac]);
  time.t += 1000;
  pc.archive.moveChain(x, String(pc.projects.get("site")));
  await settled([pc, mac]);
  assert.deepEqual([pc.texts(), pc.texts("site"), pc.texts("game-again")], [[], ["the boss is a crab"], ["the boss is a crab"]]);
});

test("words said again are the memory's that stands, not the retired one's that turned out to be it", async () => {
  const [pc, mac] = [machine("ja", { repos: ["game", "site"] }), machine("jb", { repos: ["game", "site"] })];
  pc.archive.items.setStatus(pc.add("the boss is a crab"), "dismissed", by("learner"));
  time.t += 1000;
  const x = String(mac.archive.chainForKey("h:x", { cwd: join(mac.dir, "site-on-jb"), client: "test", model: "m" }).id);
  mac.archive.items.add({ projectId: mac.projects.get("site"), chainId: x, kind: "fact", text: "the boss is a crab", origin: "learner" });
  await hears(pc, mac);
  time.t += 1000;
  mac.archive.moveChain(x, String(mac.projects.get("game")));
  await settled([pc, mac]);
  for (const m of [pc, mac]) {
    assert.deepEqual(m.texts(), ["the boss is a crab"], m.name);
    const is = m.archive.items.add({ projectId: m.projects.get("game"), kind: "fact", text: "the boss is a crab", origin: "learner" });
    assert.deepEqual([is.deduped, m.archive.items.get(is.id).status, m.archive.items.withText(m.projects.get("game") ?? null, "fact", "the boss is a crab")?.id], [true, "inferred", is.id], m.name);
  }
});

test("an archive another build made keeps what is told by this one's rules from its first opening on", () => {
  const dir = mkdtempSync(join(root, "older-")), file = join(dir, "archive.db");
  const old = new Archive({ file });
  const id = old.items.add({ projectId: null, kind: "fact", text: "the port is 4000", origin: "learner" }).id;
  old.db.exec("DROP TRIGGER claim_changed; CREATE TRIGGER claim_changed AFTER UPDATE OF status ON items BEGIN SELECT 1; END");
  old.close();
  const a = new Archive({ file });
  open.push(a);
  const { rev } = a.sync.head();
  a.items.setOrigin(id, "person");
  assert.ok(a.sync.head().rev > rev);
  const sql = a.db.prepare("SELECT GROUP_CONCAT(sql) AS s FROM sqlite_master WHERE type = 'trigger'").get()?.s;
  const { schema_version: was } = /** @type {any} */ (a.db.prepare("PRAGMA schema_version").get());
  a.close();
  const again = new Archive({ file });
  open.splice(open.indexOf(a), 1, again);
  assert.equal(again.db.prepare("SELECT GROUP_CONCAT(sql) AS s FROM sqlite_master WHERE type = 'trigger'").get()?.s, sql);
  assert.equal(/** @type {any} */ (again.db.prepare("PRAGMA schema_version").get()).schema_version, was, "nothing is made anew where it is as it should be");
});

/** A chat goes on at another machine, in a project there, with what it taught (chat-pack.js). @param {string} chat @param {Machine} from @param {Machine} to @param {{ back?: boolean, repo?: string }} [o] */
const carry = async (chat, from, to, { back = false, repo = "game" } = {}) => {
  const seal = Buffer.alloc(32, 7), at = mkdtempSync(join(root, "carried-"));
  const packs = (/** @type {Machine} */ m) => createChatPackages({ archive: () => m.archive, results: null, notes: null, artifacts: null, me: () => m.name });
  await packs(from).pack([chat], { out: join(at, "pack"), seal });
  await packs(to).stage({ from: join(at, "pack"), seal, at: join(at, "staged") });
  const was = join(from.dir, `${repo}-on-${from.name}`), now = join(to.dir, `${repo}-on-${to.name}`);
  assert.equal((await packs(to).settle({ at: join(at, "staged"), ids: [chat], transfer: at, projects: [String(to.projects.get(repo))], homes: [{ was, now }], back })).put, true);
};
/** What a machine tells the others now. @param {Machine} m */
const tells = (m) => m.archive.sync.page({ project: m.projects.get("game") ?? null, epoch: "", from: 0, me: m.name, root: null });

test("a chat that comes back brings what was changed of its memories: it weighs as it did there, whatever was noted here since", async () => {
  const [pc, mac, box] = [machine("ka"), machine("kb"), machine("kc")];
  const x = taught(pc, "x", "the port is 4000");
  await settled([pc, mac, box]);
  await carry(x, pc, mac);
  time.t += 1000;
  box.archive.items.setStatus(box.find("the port is 4000").id, "confirmed", by("curator"));
  time.t += 1000;
  mac.archive.items.setStatus(mac.find("the port is 4000").id, "dismissed", by("person", { reason: "it is 3000" }));
  time.t += 1000;
  // Noted after what comes, and told already.
  pc.archive.items.note(pc.find("the port is 4000").id, "evidence", { by: "learner", detail: { chain: "c" } });
  tells(pc);
  const { rev } = pc.archive.sync.head();
  await carry(x, mac, pc, { back: true });
  assert.equal(pc.find("the port is 4000").status, "dismissed");
  assert.ok(pc.archive.sync.head().rev > rev, "it is told on");
  await hears(pc, box);
  assert.equal(pc.find("the port is 4000").status, "dismissed");
  await settled([pc, mac, box]);
  for (const m of [pc, mac, box]) assert.deepEqual([m.find("the port is 4000").status, m.find("the port is 4000").invalid_reason], ["dismissed", "it is 3000"], m.name);
});

test("what went with a chat and was deleted for good there goes here too, though none of it was told before it left", async () => {
  const [pc, mac] = [machine("ma"), machine("mb")];
  mac.add("filler");
  const x = taught(pc, "x", "the port is 4000");
  await carry(x, pc, mac);
  assert.deepEqual(mac.texts(), ["filler", "the port is 4000"]);
  mac.archive.deleteChain(x);
  await settled([pc, mac]);
  for (const m of [pc, mac]) assert.deepEqual(m.texts(), ["filler"], m.name);
});

test("a chat moved to another project where it was comes back with its memories in that one, once", async () => {
  const [pc, mac] = [machine("na", { repos: ["game", "site"] }), machine("nb", { repos: ["game", "site"] })];
  const x = taught(pc, "x", "the port is 4000");
  await carry(x, pc, mac);
  time.t += 1000;
  mac.archive.moveChain(x, String(mac.projects.get("site")));
  await carry(x, mac, pc, { back: true, repo: "site" });
  for (let i = 0; i < 2; i++) {
    assert.deepEqual([pc.texts(), pc.texts("site")], [[], ["the port is 4000"]]);
    await settled([pc, mac]);
  }
});

test("which project is which: by its repository and place in it, never a clone's folder; with none, by what a move named it", () => {
  const p = (/** @type {any} */ o) => ({ git: null, root: null, names: [], ...o });
  assert.equal(sameProject(p({ git: "h/a" }), p({ git: "h/a" })), true);
  assert.equal(sameProject(p({ git: "h/a", names: ["n"] }), p({ git: "h/b", names: ["n"], root: "r" })), false, "a remote each, and another");
  assert.equal(sameProject(p({ root: "r" }), p({ root: "r" })), true);
  assert.equal(sameProject(p({ root: "r", git: "h/a" }), p({ root: "r" })), false, "a fork's first commit is its source's too");
  assert.equal(sameProject(p({ names: ["n"] }), p({ names: ["m", "n"], git: "h/a" })), true);
  assert.equal(sameProject(p({}), p({})), false);
});

test("two clones here of one repository: what comes goes to one of them, always the same, and each tells its own", async () => {
  const [pc, mac] = [machine("h1"), machine("h2")];
  const second = pc.open("game", "game-again");
  time.t += 1000;
  pc.archive.ensureProject(join(pc.dir, "game-on-h1"));
  mac.add("from the Mac");
  pc.add("of the first");
  pc.archive.items.add({ projectId: second, kind: "fact", text: "of the second", origin: "learner" });
  await settled([pc, mac]);
  assert.deepEqual([pc.texts(), pc.texts("game-again"), mac.texts()], [["from the Mac", "of the first"], ["of the second"], ["from the Mac", "of the first", "of the second"]]);
  time.t += 1000;
  pc.archive.ensureProject(join(pc.dir, "game-again"));
  mac.add("more");
  mac.archive.items.setStatus(mac.find("of the second").id, "dismissed", by("person"));
  await settled([pc, mac]);
  assert.deepEqual([pc.texts(), pc.texts("game-again")], [["from the Mac", "more", "of the first"], []]);
});

test("two clones here that hold the same each keep theirs, whatever is changed of it elsewhere", async () => {
  const [pc, mac] = [machine("o1"), machine("o2")];
  const second = pc.open("game", "game-again");
  const x = taught(pc, "x", "in both");
  pc.archive.items.add({ projectId: second, kind: "fact", text: "in both", origin: "learner" });
  await settled([pc, mac]);
  assert.deepEqual([pc.texts(), pc.texts("game-again"), mac.texts()], [["in both"], ["in both"], ["in both"]]);
  const ids = pc.archive.items.list({}).map((/** @type {any} */ i) => i.id).sort();
  mac.archive.items.setStatus(mac.find("in both").id, "confirmed", by("person"));
  await settled([pc, mac]);
  assert.deepEqual(pc.archive.items.list({}).map((/** @type {any} */ i) => [i.id, i.status]).sort(), ids.map((/** @type {number} */ id) => [id, "confirmed"]));
  // Its chat deleted, the other folder's is its own.
  pc.archive.deleteChain(x);
  await settled([pc, mac]);
  assert.deepEqual([pc.texts(), pc.texts("game-again"), mac.texts()], [[], ["in both"], ["in both"]]);
});

test("files a memory is about are kept where they are here too, and what one machine's files say of it stays its own", async () => {
  const [pc, mac] = [machine("i1"), machine("i2")];
  const [here, there] = [pc, mac].map((m) => join(m.dir, `game-on-${m.name}`));
  for (const f of [join(here, "both.js"), join(here, "only.js"), join(there, "both.js")]) writeFileSync(f, "x");
  const id = pc.add("about files");
  pc.archive.anchors.add(id, ["both.js", "only.js"].map((name) => ({ path: join(here, name), name, kind: "file", hash: "h", size: 1, mtime: 1 })));
  pc.archive.items.note(id, "anchor", { by: "filament", detail: { file: "both.js", state: "gone" } });
  await settled([pc, mac]);
  const its = mac.find("about files").id;
  assert.deepEqual(mac.archive.anchors.of(its).map((/** @type {any} */ a) => a.path), [join(there, "both.js")]);
  assert.deepEqual(mac.archive.items.events(its).map((/** @type {any} */ e) => e.action), ["created"]);
});

test("one that keeps its memories to itself tells nothing and takes nothing", async () => {
  const [pc, mac] = [machine("j1"), machine("j2")];
  pc.add("mine");
  pc.on = false;
  assert.equal(pc.sync.said("j2"), null);
  assert.deepEqual(await pc.sync.answer({ list: true }, "j2"), { off: true, why: "its memories are kept to itself" });
  mac.add("theirs");
  pc.sync.heard("j2", mac.sync.said("j1"));
  await pc.sync.catchUp();
  assert.equal(pc.find("theirs"), undefined);
});

test("any order of changes and asks on three machines with clocks apart ends with the same on each", async () => {
  /** @param {number} s */
  const random = (s) => () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let seed = 1; seed <= 25; seed++) {
    const r = random(seed);
    const pick = (/** @type {any[]} */ a) => a[Math.floor(r() * a.length)];
    // One of them may not have one of the projects.
    const lacks = r() < 0.4;
    const machines = ["p", "q", "r"].map((n) => machine(`${n}${seed}`, { off: Math.floor((r() - 0.5) * 4 * 86400_000), repos: lacks && n === "r" ? ["game"] : ["game", "site"] }));
    const chats = new Map(machines.map((m) => [m, ["x", "y"].map((k) => m.archive.chainForKey(`h:${k}`, { cwd: join(m.dir, `game-on-${m.name}`), client: "test", model: "m" }).id)]));
    for (let i = 0; i < 90; i++) {
      time.t += Math.floor(r() * 60_000);
      const m = pick(machines), items = m.archive.items;
      // One in a chat's words may be a retired twin of the memory that stands for it.
      const its = items.list({ limit: 999 });
      const it = pick(its);
      const who = pick(["person", "curator", "model", "learner"]);
      const what = r();
      if (what < 0.25 || !it) items.add({ projectId: pick([null, ...m.projects.values()]), chainId: pick([null, ...(chats.get(m) ?? [])]), kind: "fact", text: `${pick(["Thing", "thing"])} ${Math.floor(r() * 12)}`, origin: pick(["learner", "person", "model"]) });
      else if (what < 0.45) {
        const status = pick(["confirmed", "dismissed", "superseded", "inferred"]);
        const other = pick(its);
        items.setStatus(it.id, status === "superseded" && other === it ? "dismissed" : status, by(who, { reason: `for i${other.id}`, ...(status === "superseded" && other !== it && { replacement: other.id }) }));
      } else if (what < 0.55) {
        const to = { slot: "s", value: String(Math.floor(r() * 5)), multi: false };
        items.setSlot(it.id, to);
        items.note(it.id, "slot", { by: who, detail: { from: it.slot, to } });
      } else if (what < 0.62) {
        items.setOrigin(it.id, "capture");
        items.note(it.id, "heard", { by: "model", detail: { from: it.origin, quote: "q" } });
      } else if (what < 0.68) items.note(it.id, "evidence", { by: who, detail: { chain: pick(["c", ...(chats.get(m) ?? [])]) } });
      else if (what < 0.71) {
        const chat = pick(chats.get(m) ?? []);
        if (m.archive.hasChain(chat)) m.archive.deleteChain(chat);
      } else if (what < 0.75) {
        const chat = pick(chats.get(m) ?? []);
        try {
          if (m.archive.hasChain(chat)) m.archive.moveChain(chat, pick([...m.projects.values()]));
        } catch (/** @type {any} */ e) {
          assert.match(e.message, /already has a matching memory/);
        }
      } else if (what < 0.76) {
        const [repo, id] = pick([...m.projects]);
        // What was moved into it and told to nobody goes with it: the others hear first.
        for (const x of machines) if (x !== m) await hears(x, m);
        m.archive.deleteProject(id);
        m.archive.ensureProject(join(m.dir, `${repo}-on-${m.name}`), { name: repo });
      } else await hears(m, pick(machines.filter((x) => x !== m)));
    }
    await settled(machines);
    /** What a machine holds, in no machine's own numbers, of the projects all of them have. @param {Machine} m */
    const holds = (m) => {
      const name = new Map([...m.projects].map(([repo, id]) => [id, repo]));
      const shared = (/** @type {any} */ i) => !!i && (i.project_id == null || !lacks || name.get(i.project_id) === "game");
      const text = (/** @type {any} */ id) => (id == null ? null : ((i) => (shared(i) ? i.text : null))(m.archive.items.get(m.archive.sync.canon(id))));
      const uids = m.archive.db.prepare("SELECT GROUP_CONCAT(uid) AS u FROM (SELECT uid FROM claim_uids WHERE item_id = ? ORDER BY uid)");
      return m.archive.db.prepare("SELECT i.* FROM items i JOIN claim_sync s ON s.item_id = i.id WHERE s.twin_of IS NULL").all().filter(shared)
        .map((/** @type {any} */ i) => [uids.get(i.id)?.u, i.project_id == null ? null : name.get(i.project_id), i.text, i.status, text(i.superseded_by), i.origin, i.slot, i.slot_value, String(i.invalid_reason).replace(/i(\d+)/g, (_, n) => `<${text(Number(n))?.toLowerCase() ?? "gone"}>`)].join(" | "))
        .sort();
    };
    const [a, b, c] = machines.map(holds);
    assert.deepEqual(b, a, `seed ${seed}`);
    assert.deepEqual(c, a, `seed ${seed}`);
    for (const m of machines) assert.equal(m.archive.db.prepare("SELECT COUNT(*) AS n FROM claim_uids u WHERE NOT EXISTS (SELECT 1 FROM claim_uids o WHERE o.item_id = u.item_id AND o.uid NOT IN (SELECT uid FROM claim_gone))").get()?.n, 0, `seed ${seed}: a deleted one is left`);
    // Each says once what it holds.
    const said = a.map((x) => x.split(" | ").slice(1, 3).join("|").toLowerCase());
    assert.equal(new Set(said).size, said.length, `seed ${seed}: twice`);
    for (const m of machines) (m.archive.close(), open.splice(open.indexOf(m.archive), 1), all.delete(m.name));
  }
});
