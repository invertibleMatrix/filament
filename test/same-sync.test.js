// @ts-check
// The same settings, saved agents and skills on all of a person's machines (app/same-sync.js, app/same-sources.js,
// services/same-ledger.js), against real stores that ask one another: a change on any is the change on all, a deletion
// too; what stood differently before they met waits for the person; what is a machine's own never leaves it.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_SCHEMA } from "../src/core/schema.js";
import { SAME_FIELDS, SAME_KNOBS, sameField } from "../src/core/same-settings.js";
import { createConfigStore } from "../src/services/config/store.js";
import { KNOBS, applyPatch, configAsksLess } from "../src/services/session-settings.js";
import { createAgentCardStore } from "../src/services/agent-cards.js";
import { createSameLedger, hashOf } from "../src/services/same-ledger.js";
import { createSkillStore } from "../src/app/skill-store.js";
import { createSameSync } from "../src/app/same-sync.js";
import { FIELD_DEFAULTS, agentsSource, settingsSource, skillKey, skillsSource } from "../src/app/same-sources.js";
import { removeDirs, until } from "./helpers/wait.js";

const root = mkdtempSync(join(tmpdir(), "fil-same-"));
after(() => removeDirs(root));

const time = { t: Date.parse("2026-12-01T00:00:00Z") };
/** @typedef {ReturnType<typeof machine>} Machine */
/** @param {string} name @param {Map<string, any>} all @param {{ off?: number, dir?: string, more?: any[], version?: string }} [o]  `more`: sources beside the real ones */
function machine(name, all, { off = 0, dir = mkdtempSync(join(root, `${name}-`)), more = [], version = "1" } = {}) {
  const now = () => time.t + off;
  const config = createConfigStore({ dataDir: dir });
  const m = {
    name, dir, config, on: true, asked: /** @type {any[]} */ ([]), logs: /** @type {string[]} */ ([]),
    ledger: createSameLedger({ file: join(dir, "same.json"), me: () => name, version, now }),
    cards: createAgentCardStore({ dataDir: dir, now, onChanged: () => m.sync?.look(), onRemoved: (tag) => m.sync.deleted(`agent:${tag}`) }),
    skills: createSkillStore({
      dataDir: dir, now, home: join(dir, "home"), env: {}, onChanged: () => m.sync?.look(), onWritten: () => m.sync?.look(),
      onRemoved: (r, rest) => {
        const key = skillKey(r);
        if (key && !rest.some((x) => skillKey(x) === key)) m.sync.deleted(key);
      },
    }),
    sync: /** @type {ReturnType<typeof createSameSync>} */ (/** @type {any} */ (null)),
    /** What happens as something is asked of another, once: the person changes a thing, a line breaks. */
    as: /** @type {((q: any) => any) | null} */ (null),
    /** @param {Record<string, any>} set */
    set(set) {
      const next = structuredClone(config.get());
      for (const [path, v] of Object.entries(set)) {
        const keys = path.split(".");
        keys.slice(0, -1).reduce((o, k) => (o[k] ??= {}), next)[keys[keys.length - 1]] = v;
      }
      config.set(next);
      config.save();
    },
    /** @param {string} path */
    get: (path) => path.split(".").reduce((o, k) => o?.[k], config.get()),
    patchDefaults({ patch = {}, unset = [] } = /** @type {any} */ ({})) {
      const r = applyPatch(config.get().sessions?.defaults ?? {}, { patch, unset }, { at: "global" });
      if (r.errors.length) throw new Error(r.errors.join("; "));
      m.set({ "sessions.defaults": r.layer });
    },
    knob: (/** @type {string} */ path) => path.split(".").reduce((o, k) => o?.[k], config.get().sessions?.defaults),
    /** @param {string} skill @param {Record<string, string>} files */
    write(skill, files) {
      if (!m.skills.has(skill)) m.skills.make({ name: skill, description: "a test's" });
      for (const [path, text] of Object.entries(files)) m.skills.writeFile(skill, path, text);
    },
    skill: (/** @type {string} */ skill, /** @type {string} */ path) => readFileSync(join(m.skills.madeFolder(skill), path), "utf8"),
  };
  m.sync = createSameSync({
    ledger: m.ledger, now, tell: () => {}, log: (_l, msg) => void m.logs.push(msg), kept: () => (m.on ? "" : "switched off"), peer: (x) => (all.has(x) ? x : null),
    sources: [settingsSource({ config, defaults: m }), agentsSource(m.cards), skillsSource({ store: () => m.skills, dir: join(dir, "skills"), kept: m.ledger.kept }), ...more],
    ask: async (to, q) => {
      m.asked.push(q);
      await m.as?.(q);
      return JSON.parse(JSON.stringify(await all.get(to).sync.answer(JSON.parse(JSON.stringify(q)), name)));
    },
  });
  config.onChange(() => m.sync.look());
  all.set(name, m);
  return m;
}
/** `m` hears where `of` stands, and takes what is newer there. @param {Machine} m @param {Machine} of */
const hears = async (m, of) => {
  // What changed there is looked at first, as it is a moment after.
  of.sync.look();
  await of.sync.use([], null);
  m.sync.heard(of.name, JSON.parse(JSON.stringify(of.sync.said(m.name))));
  await m.sync.catchUp();
  assert.equal(/** @type {any} */ (m.sync.standing(of.name)).words ?? "", "", m.logs.at(-1));
};
/** Each looks at what is its own, and hears every other until none learns anything. @param {Machine[]} machines */
const settled = async (...machines) => {
  for (let i = 0; i < 10; i++) {
    time.t += 60_000;
    const before = machines.map((m) => JSON.stringify(m.ledger.words())).join();
    for (const m of machines) for (const of of machines) if (m !== of) await hears(m, of);
    if (i && machines.map((m) => JSON.stringify(m.ledger.words())).join() === before) return;
  }
  throw new Error("they never came to rest");
};
const card = (/** @type {any} */ more = {}) => ({ tag: "scout", name: "Scout", goodFor: "finding things", thinks: "Look first.", ...more });

test("the first meeting adds: each takes what the other has and it has not; what is a machine's own stays there", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.set({ "experimental.askHandoff": true, "agentLoop.roots": [root], "server.port": 21000, "agentLoop.permissions": "ask" });
  pc.patchDefaults({ patch: { "model.effort": "high", "loop.permissions": "read-only", "skills.on": [{ name: "sharp" }] } });
  mac.patchDefaults({ patch: { "context.carry": "fold", "skills.on": [{ name: "calm", enabled: false }] } });
  mac.cards.create(card({ mayRun: ["npm test"], may: "edit" }));
  pc.write("sharp", { "SKILL.md": "---\nname: sharp\ndescription: d\n---\nCut.\n", "refs/a.md": "A" });
  await settled(pc, mac);
  assert.equal(mac.get("experimental.askHandoff"), true);
  assert.deepEqual([mac.knob("model.effort"), pc.knob("context.carry")], ["high", "fold"]);
  assert.deepEqual([mac.get("agentLoop.roots"), mac.get("server.port") === 21000, mac.get("agentLoop.permissions"), mac.knob("loop.permissions")], [[], false, "edit", undefined], "folders, ports and what agents may do");
  assert.deepEqual(mac.knob("skills.on"), [{ name: "calm", enabled: false }, { name: "sharp" }]);
  assert.deepEqual(pc.knob("skills.on"), [{ name: "sharp" }, { name: "calm", enabled: false }]);
  assert.equal(mac.skill("sharp", "refs/a.md"), "A");
  const theirs = /** @type {any} */ (pc.cards.find("scout"));
  assert.deepEqual([theirs.name, theirs.thinks, theirs.may, theirs.mayRun], ["Scout", "Look first.", "edit", []], "the commands it runs unasked are the Mac's own");
  assert.deepEqual(mac.cards.find("scout")?.mayRun, ["npm test"]);
  assert.deepEqual([pc.sync.standing("mac"), mac.sync.standing("pc")].map((/** @type {any} */ x) => x.same), [true, true]);
  assert.equal(pc.sync.here().differs, 0);
});

test("a change on any is the change on all, through one that was off, on clocks that disagree; put back and deleted too", async () => {
  const all = new Map(), pc = machine("pc", all, { off: 3 * 3_600_000 }), mac = machine("mac", all), box = machine("box", all, { off: -3_600_000 });
  pc.set({ "sessions.idleWakeMinutes": 9 });
  pc.cards.create(card());
  pc.write("sharp", { "SKILL.md": "one" });
  pc.cards.update("reviewer", { thinks: "Read twice." });
  await settled(pc, mac, box);
  assert.deepEqual([box.get("sessions.idleWakeMinutes"), box.cards.find("reviewer")?.thinks], [9, "Read twice."]);
  // The box's clock is four hours behind the PC's: its change is still the later one.
  box.set({ "sessions.idleWakeMinutes": 20 });
  box.cards.update("scout", { name: "Finder" });
  box.write("sharp", { "SKILL.md": "two", "b.md": "B" });
  await settled(box, mac);
  await settled(mac, pc);
  assert.deepEqual([pc.get("sessions.idleWakeMinutes"), pc.cards.find("scout")?.name, pc.skill("sharp", "SKILL.md"), pc.skill("sharp", "b.md")], [20, "Finder", "two", "B"]);
  mac.set({ "sessions.idleWakeMinutes": 5 });
  mac.cards.remove("scout");
  mac.skills.remove("sharp");
  mac.cards.update("reviewer", { reset: true });
  await settled(mac, pc, box);
  for (const m of [pc, box]) assert.deepEqual([m.get("sessions.idleWakeMinutes"), m.cards.find("scout"), m.skills.has("sharp"), !!m.cards.find("reviewer")?.set?.length], [5, null, false, false], m.name);
  // Made again under its name after that: there again, everywhere.
  pc.cards.create(card({ name: "Again" }));
  await settled(pc, mac, box);
  assert.equal(box.cards.find("scout")?.name, "Again");
});

test("what stood differently before they met is written over on neither: it is listed, and whichever the person picks, or changes since, stands on all", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.set({ "sessions.idleWakeMinutes": 9 });
  mac.set({ "sessions.idleWakeMinutes": 30 });
  pc.patchDefaults({ patch: { "model.effort": "high" } });
  mac.patchDefaults({ patch: { "model.effort": "low" } });
  pc.write("sharp", { "SKILL.md": "the PC's" });
  mac.write("sharp", { "SKILL.md": "the Mac's", "more.md": "m" });
  pc.cards.create(card({ thinks: "One way." }));
  mac.cards.create(card({ thinks: "Another way." }));
  await settled(pc, mac);
  assert.deepEqual([pc.get("sessions.idleWakeMinutes"), mac.get("sessions.idleWakeMinutes"), pc.skill("sharp", "SKILL.md"), mac.skill("sharp", "SKILL.md")], [9, 30, "the PC's", "the Mac's"]);
  assert.equal(pc.sync.here().differs, 4);
  const list = await pc.sync.differing();
  assert.deepEqual(list.map((/** @type {any} */ d) => [d.kind, d.name, d.here, d.there.map((/** @type {any} */ x) => `${x.machine}: ${x.words}`).join()]), [
    ["agent", "@scout", "", "mac: differs in how it works"],
    ["setting", "model.effort", "high", "mac: low"],
    ["setting", "sessions.idleWakeMinutes", "9", "mac: 30"],
    ["skill", "sharp", "", "mac: 2 files differ: SKILL.md, more.md"],
  ]);
  assert.deepEqual(await pc.sync.use(["chat:model.effort", "agent:scout"], null), { used: 2, not: [] });
  assert.deepEqual(await pc.sync.use(["skill:sharp"], "mac"), { used: 1, not: [] });
  assert.equal(pc.skill("sharp", "more.md"), "m");
  // Changed on the Mac since: a word of its own, with nothing picked.
  time.t += 60_000;
  mac.set({ "sessions.idleWakeMinutes": 31 });
  await settled(pc, mac);
  for (const m of [pc, mac]) assert.deepEqual([m.knob("model.effort"), m.cards.find("scout")?.thinks, m.skill("sharp", "SKILL.md"), m.get("sessions.idleWakeMinutes"), m.sync.here().differs], ["high", "One way.", "the Mac's", 31, 0], m.name);
});

test("a third machine whose own differs is asked about, not written over, though the other two agree", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all), box = machine("box", all);
  pc.set({ "sessions.idleWakeMinutes": 9 });
  await settled(pc, mac);
  mac.set({ "sessions.idleWakeMinutes": 12 });
  await settled(pc, mac);
  box.set({ "sessions.idleWakeMinutes": 40 });
  await settled(pc, mac, box);
  assert.deepEqual([pc, mac, box].map((m) => m.get("sessions.idleWakeMinutes")), [12, 12, 40]);
  assert.deepEqual([pc, mac, box].map((m) => m.sync.here().differs), [1, 1, 1]);
  await mac.sync.use(["set:sessions.idleWakeMinutes"], "box");
  await settled(pc, mac, box);
  assert.deepEqual([pc, mac, box].map((m) => [m.get("sessions.idleWakeMinutes"), m.sync.here().differs]), [[40, 0], [40, 0], [40, 0]]);
});

test("a lost file is no deletion: agents and skills whose files went, and a configuration begun anew, are heard again from the others", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.set({ "sessions.idleWakeMinutes": 9 });
  pc.cards.create(card());
  pc.write("sharp", { "SKILL.md": "kept" });
  await settled(pc, mac);
  rmSync(join(mac.dir, "agents.json"));
  rmSync(join(mac.dir, "skills", "skills.json"));
  rmSync(join(mac.dir, "skills", "made", "sharp", "SKILL.md"));
  rmSync(join(mac.dir, "config.json"));
  const again = machine("mac", all, { dir: mac.dir });
  assert.equal(again.cards.find("scout"), null);
  await settled(pc, again);
  assert.deepEqual([again.cards.find("scout")?.name, again.get("sessions.idleWakeMinutes"), again.skill("sharp", "SKILL.md")], ["Scout", 9, "kept"]);
  assert.deepEqual([pc.cards.find("scout")?.name, pc.get("sessions.idleWakeMinutes"), pc.skills.has("sharp")], ["Scout", 9, true]);
});

test("switched off, a machine tells and takes nothing; on again, they meet anew: what changed meanwhile is asked about", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.set({ "sessions.idleWakeMinutes": 9 });
  await settled(pc, mac);
  mac.on = false;
  mac.sync.turned();
  assert.equal(mac.sync.said("pc"), null);
  assert.deepEqual(await mac.sync.answer({ list: true }, "pc"), { off: true, why: "it keeps its own" });
  pc.sync.heard("mac", null);
  assert.equal(/** @type {any} */ (pc.sync.standing("mac")).off, true);
  assert.equal(existsSync(join(mac.dir, "same.json")), false);
  mac.set({ "sessions.idleWakeMinutes": 15 });
  mac.on = true;
  mac.sync.turned();
  await settled(pc, mac);
  assert.deepEqual([pc.get("sessions.idleWakeMinutes"), mac.get("sessions.idleWakeMinutes"), mac.sync.here().differs], [9, 15, 1]);
});

test("what another Filament does not take is said, asked for no more until its word is another, and holds up nothing else", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  mkdirSync(join(mac.dir, "home", ".claude", "skills", "sharp"), { recursive: true });
  writeFileSync(join(mac.dir, "home", ".claude", "skills", "sharp", "SKILL.md"), "---\nname: sharp\ndescription: Claude's\n---\n");
  mac.skills.addPaths({ paths: [join(mac.dir, "home", ".claude", "skills", "sharp")] });
  pc.write("sharp", { "SKILL.md": "made" });
  pc.write("other", { "SKILL.md": "made too" });
  await settled(pc, mac);
  assert.equal(mac.skill("other", "SKILL.md"), "made too");
  assert.equal(mac.skills.named("sharp").kind, "linked", "the one Claude Code has stays");
  assert.deepEqual(mac.sync.here().left, [{ name: "sharp", why: "there is a skill named sharp here already, from Claude Code", machine: "pc" }]);
  const n = mac.asked.filter((q) => q.get?.includes("skill:sharp")).length;
  pc.set({ "sessions.idleWakeMinutes": 9 });
  await settled(pc, mac);
  assert.deepEqual([mac.get("sessions.idleWakeMinutes"), mac.asked.filter((q) => q.get?.includes("skill:sharp")).length], [9, n]);
});

test("a skill is brought with the names it may have here alone, only what changed asked for, its machine's own files left", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  const long = "x".repeat(1_700_000);
  pc.write("sharp", { "SKILL.md": "one", "big.txt": long });
  mkdirSync(join(pc.skills.madeFolder("sharp"), ".library"), { recursive: true });
  writeFileSync(join(pc.skills.madeFolder("sharp"), ".library", "crafter.json"), '{"chat":"pc-1"}');
  await settled(pc, mac);
  assert.equal(mac.skill("sharp", "big.txt"), long);
  assert.equal(existsSync(join(mac.skills.madeFolder("sharp"), ".library", "crafter.json")), false);
  mkdirSync(join(mac.skills.madeFolder("sharp"), ".library"), { recursive: true });
  writeFileSync(join(mac.skills.madeFolder("sharp"), ".library", "crafter.json"), '{"chat":"mac-1"}');
  mac.asked.length = 0;
  pc.write("sharp", { "SKILL.md": "two" });
  await settled(pc, mac);
  assert.deepEqual(mac.asked.filter((q) => q.file).map((q) => q.file.path), ["SKILL.md"]);
  assert.deepEqual([mac.skill("sharp", "SKILL.md"), mac.skill("sharp", ".library/crafter.json"), mac.skill("sharp", "big.txt").length], ["two", '{"chat":"mac-1"}', long.length]);
  const source = skillsSource({ store: () => mac.skills, dir: join(mac.dir, "skills"), kept: mac.ledger.kept });
  for (const path of ["../out.md", "a/../../b", "/etc/x", "C:/x", "con.md", ".git/hooks/x", "a\\b", ".library/index.sqlite", ".Library/Crafter.json", "Node_Modules/x", "a.tmp"]) {
    const { not } = await source.take([{ key: "skill:sharp", value: { name: "sharp", files: { "SKILL.md": [1, "a"], [path]: [1, "b"] } } }], async () => ({ data: "eA==" }), new Map());
    assert.match(String(not.get("skill:sharp")), /cannot be kept here under its name/, path);
  }
  assert.equal(mac.skill("sharp", "SKILL.md"), "two");
});

test("any order of changes and asks, on three machines, ends the same on each", async () => {
  let seed = 7;
  const rand = (/** @type {number} */ n) => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) % n;
  for (let run = 0; run < 12; run++) {
    const all = new Map();
    const them = ["pc", "mac", "box"].map((name) => machine(name, all, { off: (rand(9) - 4) * 3_600_000 }));
    await settled(...them);
    for (let step = 0; step < 25; step++) {
      time.t += rand(100_000);
      const m = them[rand(3)], what = rand(6);
      if (what === 0) m.set({ "sessions.idleWakeMinutes": 1 + rand(9) });
      else if (what === 1) m.patchDefaults(rand(3) ? { patch: { "model.effort": ["low", "medium", "high"][rand(3)] } } : { unset: ["model.effort"] });
      else if (what === 2) m.cards.find("scout") ? (rand(3) ? m.cards.update("scout", { thinks: `w${rand(5)}` }) : m.cards.remove("scout")) : m.cards.create(card({ thinks: `w${rand(5)}` }));
      else if (what === 3) m.skills.has("sharp") && !rand(3) ? m.skills.remove("sharp") : m.write("sharp", { "SKILL.md": `s${rand(5)}` });
      m.sync.look();
      const other = them[rand(3)];
      if (other !== m && rand(2)) await hears(m, other);
    }
    await settled(...them);
    const states = them.map((m) => JSON.stringify([m.get("sessions.idleWakeMinutes"), m.knob("model.effort"), m.cards.shared(), m.skills.has("sharp") && m.skill("sharp", "SKILL.md")]));
    assert.deepEqual([states[1], states[2]], [states[0], states[0]], `run ${run}`);
    assert.deepEqual(them.map((m) => m.sync.here().differs), [0, 0, 0]);
  }
});

/** A kind of thing kept in a map; one of `drops` is not read here, as an older Filament leaves out what it does not know. @param {Map<string, any>} its @param {Set<string>} [drops] */
const mapped = (its, drops = new Set()) => ({
  name: "mapped", parts: ["map"], part: () => "map", of: (/** @type {string} */ key) => key.startsWith("map:"),
  read: () => new Map([...its].filter(([key]) => !drops.has(key))),
  emptied: () => "all",
  async take(/** @type {any[]} */ list) {
    for (const { key, value } of list) value === undefined ? its.delete(key) : its.set(key, value);
    return { not: new Map(), as: new Map(list.map(({ key, value }) => [key, value === undefined || drops.has(key) ? "" : hashOf(value)])) };
  },
  compare: (/** @type {string} */ key) => ({ kind: "map", name: key, here: "", there: "" }),
});

test("what a machine had before it joined stands: no old deletion or value of the others takes it, in whatever order they hear one another", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.cards.create(card());
  pc.write("sharp", { "SKILL.md": "the PC's" });
  pc.set({ "sessions.idleWakeMinutes": 9 });
  await settled(pc, mac);
  pc.cards.remove("scout");
  mac.skills.remove("sharp");
  mac.set({ "sessions.idleWakeMinutes": 12 });
  await settled(pc, mac);
  // The box's clock is a day behind, and it has a machine of its own beside it.
  const box = machine("box", all, { off: -86_400_000 }), den = machine("den", all);
  box.cards.create(card({ thinks: "The box's." }));
  box.write("sharp", { "SKILL.md": "the box's" });
  box.set({ "sessions.idleWakeMinutes": 40 });
  await settled(box, den);
  await settled(mac, box);
  await settled(den, pc);
  await settled(pc, mac, box, den);
  for (const m of [pc, mac, box, den]) assert.deepEqual([m.cards.find("scout")?.thinks, m.skills.has("sharp") && m.skill("sharp", "SKILL.md")], ["The box's.", "the box's"], m.name);
  assert.deepEqual([pc, mac, box, den].map((m) => m.get("sessions.idleWakeMinutes")), [12, 12, 40, 40]);
  assert.deepEqual([pc, mac, box, den].map((m) => m.sync.here().differs), [1, 1, 1, 1]);
  // One deleted where it stood differently is deleted there alone, and the other's stands.
  await den.sync.use(["set:sessions.idleWakeMinutes"], null);
  await settled(pc, mac, box, den);
  assert.deepEqual([pc, mac, box, den].map((m) => [m.get("sessions.idleWakeMinutes"), m.sync.here().differs]), [[40, 0], [40, 0], [40, 0], [40, 0]]);
});

test("a skill that cannot be read here now keeps its word, and nothing is written over it; one that never could is asked about once it can", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.write("sharp", { "SKILL.md": "one" });
  pc.write("other", { "SKILL.md": "the PC's" });
  mac.write("other", { "SKILL.md": "the Mac's" });
  const folder = mac.skills.madeFolder;
  /** @type {string[]} */
  let held = ["other"];
  mac.skills.madeFolder = (/** @type {string} */ name) => {
    if (held.includes(name)) throw new Error("EBUSY: a program holds it");
    return folder(name);
  };
  await settled(pc, mac);
  assert.equal(readFileSync(join(folder("other"), "SKILL.md"), "utf8"), "the Mac's");
  assert.match(mac.sync.here().left.map((/** @type {any} */ x) => `${x.name}: ${x.why}`).join(), /^other: the skill other here could not be read \(EBUSY/);
  assert.equal(/** @type {any} */ (pc.sync.standing("mac")).left, 1, "the PC hears that one could not be taken");
  held = ["sharp"];
  writeFileSync(join(folder("sharp"), "SKILL.md"), "two");
  await settled(pc, mac);
  assert.deepEqual([pc.skill("sharp", "SKILL.md"), readFileSync(join(folder("sharp"), "SKILL.md"), "utf8")], ["one", "two"]);
  held = [];
  await settled(pc, mac);
  assert.equal(pc.skill("sharp", "SKILL.md"), "two");
  assert.deepEqual([pc.skill("other", "SKILL.md"), mac.skill("other", "SKILL.md"), pc.sync.here().differs], ["the PC's", "the Mac's", 1]);
});

test("what the person changes or deletes here while another's comes in is theirs, not written over", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.set({ "sessions.idleWakeMinutes": 9 });
  pc.cards.create(card({ thinks: "one" }));
  for (const name of ["sharp", "gone", "stays"]) pc.write(name, { "SKILL.md": "one" });
  await settled(pc, mac);
  pc.set({ "sessions.idleWakeMinutes": 10 });
  pc.cards.update("scout", { thinks: "the PC's" });
  for (const name of ["sharp", "gone", "stays"]) pc.write(name, { "SKILL.md": "the PC's" });
  mac.as = (q) => {
    if (q.get) {
      mac.set({ "sessions.idleWakeMinutes": 30 });
      mac.cards.update("scout", { thinks: "the Mac's" });
    }
    if (q.file?.key === "skill:sharp") writeFileSync(join(mac.skills.madeFolder("sharp"), "SKILL.md"), "the Mac's");
    if (q.file?.key === "skill:gone" && mac.skills.has("gone")) mac.skills.remove("gone");
  };
  await hears(mac, pc);
  mac.as = null;
  await settled(pc, mac);
  for (const m of [pc, mac]) assert.deepEqual([m.get("sessions.idleWakeMinutes"), m.cards.find("scout")?.thinks, m.skill("sharp", "SKILL.md"), m.skills.has("gone"), m.skill("stays", "SKILL.md")], [30, "the Mac's", "the Mac's", false, "the PC's"], m.name);
});

test("whom an orchestrator may launch, and whether they write side by side, stay each machine's own", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  const lead = (/** @type {any} */ workers) => ({ tag: "lead", name: "Lead", goodFor: "leading", thinks: "Plan.", meta: true, workers });
  pc.cards.create(card());
  pc.cards.create(lead({ ask: ["scout"], parallelize: true, models: ["anthropic/claude-x"], sameProvider: true }));
  await settled(pc, mac);
  const its = () => /** @type {any} */ (mac.cards.find("lead")).workers;
  assert.deepEqual([its().ask, its().parallelize, its().models, its().sameProvider], [null, false, ["anthropic/claude-x"], true]);
  mac.cards.update("lead", { workers: { ...its(), ask: ["scout"], only: true } });
  pc.cards.update("lead", { thinks: "Plan twice.", workers: { ask: null, parallelize: true, models: [] } });
  await settled(pc, mac);
  assert.deepEqual([its().ask, its().only, its().parallelize, its().models, mac.cards.find("lead")?.thinks], [["scout"], true, false, [], "Plan twice."]);
  assert.deepEqual(/** @type {any} */ (pc.cards.find("lead")).workers.parallelize, true);
  // Filament's own: held to less here alone, it is no news there, and stays so whatever is set or put back there.
  mac.cards.update("orchestrator", { workers: { parallelize: false, ask: ["scout"], only: true } });
  const ships = () => [mac, pc].map((m) => /** @type {any} */ (m.cards.find("orchestrator"))).map((c) => [c.name, c.workers.parallelize, c.workers.only ?? false, c.workers.models]);
  await settled(pc, mac);
  assert.deepEqual([ships(), pc.cards.shared()["shipped:orchestrator"]], [[["Orchestrator", false, true, []], ["Orchestrator", true, false, []]], undefined]);
  pc.cards.update("orchestrator", { name: "Boss", workers: { models: ["anthropic/claude-x"] } });
  await settled(pc, mac);
  assert.deepEqual(ships(), [["Boss", false, true, ["anthropic/claude-x"]], ["Boss", true, false, ["anthropic/claude-x"]]]);
  // What they were as they were set goes along as it is kept, so a machine that hears it of the second has it as well.
  // (fails before: yes — the second read it in pieces, and told a third what the first had not said)
  const box = machine("box", all);
  await settled(pc, mac, box);
  assert.deepEqual([mac, box].map((m) => m.cards.shared()["shipped:orchestrator"]), Array(2).fill(pc.cards.shared()["shipped:orchestrator"]));
  assert.equal(typeof pc.cards.shared()["shipped:orchestrator"].was.workers, "string");
  assert.deepEqual([box, mac].map((m) => /** @type {any} */ (m.cards.find("orchestrator")).workers.models), Array(2).fill(["anthropic/claude-x"]));
  all.delete("box");
  pc.cards.update("orchestrator", { reset: true });
  await settled(pc, mac);
  assert.deepEqual(ships(), [["Orchestrator", false, true, []], ["Orchestrator", true, false, []]]);
  // Deleted there: its chats here, held to its own list, would go by Filament's own rules.
  pc.cards.remove("lead");
  await settled(pc, mac);
  assert.equal(mac.cards.find("lead")?.name, "Lead");
  assert.match(mac.sync.here().left[0].why, /delete it on this machine/);
});

test("what could not be fetched is asked for again as soon as the other is heard, and what could not be taken by and by", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  await settled(pc, mac);
  pc.write("sharp", { "SKILL.md": "one" });
  mac.as = (q) => {
    if (q.file) throw new Error("the line broke");
  };
  pc.sync.look();
  await pc.sync.use([], null);
  const said = pc.sync.said("mac");
  mac.sync.heard("pc", said);
  await mac.sync.catchUp();
  assert.match(/** @type {any} */ (mac.sync.standing("pc")).words, /the line broke/);
  assert.deepEqual([mac.sync.here().left, /** @type {any} */ (mac.sync.standing("pc")).same], [[], undefined]);
  mac.as = null;
  mac.sync.heard("pc", said);
  await mac.sync.catchUp();
  assert.equal(mac.skill("sharp", "SKILL.md"), "one");
  // Refused here for a reason of this machine's own: tried again within the hour that follows, though the PC says nothing new.
  const adopt = mac.skills.mayAdopt;
  mac.skills.mayAdopt = () => {
    throw new Error("no room");
  };
  pc.write("sharp", { "SKILL.md": "two" });
  await settled(pc, mac);
  assert.deepEqual(mac.sync.here().left, [{ name: "sharp", why: "no room", machine: "pc" }]);
  mac.skills.mayAdopt = adopt;
  mac.sync.heard("pc", pc.sync.said("mac"));
  await mac.sync.catchUp();
  assert.equal(mac.skill("sharp", "SKILL.md"), "one", "not yet");
  time.t += 61 * 60_000;
  mac.sync.heard("pc", pc.sync.said("mac"));
  await mac.sync.catchUp();
  assert.deepEqual([mac.skill("sharp", "SKILL.md"), mac.sync.here().left], ["two", []]);
});

test("many and large things come in answers that each fit", async () => {
  const all = new Map(), its = new Map(Array.from({ length: 11 }, (_, i) => [`map:${i}`, `${i}`.repeat(300_000)])), here = new Map();
  its.set("map:big", "b".repeat(1_500_000));
  const pc = machine("pc", all, { more: [mapped(its)] }), mac = machine("mac", all, { more: [mapped(here)] });
  const answer = pc.sync.answer;
  let most = 0;
  pc.sync.answer = async (q, mark) => {
    const r = await answer(q, mark);
    if (q.get) most = Math.max(most, JSON.stringify(r).length);
    return r;
  };
  await settled(pc, mac);
  assert.deepEqual([here.size, [...here.values()].every((v, i) => v === [...its.values()][i])], [12, true]);
  assert.ok(most < 2_000_000, String(most));
});

test("stopped as another's is laid down, it is known as that one's after the start; a deletion and a setting put back a moment before a stop are kept", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.set({ "sessions.idleWakeMinutes": 9 });
  pc.cards.create(card());
  pc.write("sharp", { "SKILL.md": "one" });
  await settled(pc, mac);
  pc.write("sharp", { "SKILL.md": "two" });
  const agree = mac.ledger.agree;
  mac.ledger.agree = (/** @type {any} */ list, /** @type {any} */ o) => {
    if (list.some((/** @type {any} */ x) => x.key === "skill:sharp" && mac.skill("sharp", "SKILL.md") === "two")) throw new Error("the computer went off");
    return agree(list, o);
  };
  pc.sync.look();
  await pc.sync.use([], null);
  mac.sync.heard("pc", pc.sync.said("mac"));
  await mac.sync.catchUp();
  const on = machine("mac", all, { dir: mac.dir });
  assert.equal(on.skill("sharp", "SKILL.md"), "two");
  on.sync.look();
  await on.sync.use([], null);
  assert.deepEqual([on.ledger.words()["skill:sharp"].m, on.ledger.words()["skill:sharp"].c], ["pc", pc.ledger.words()["skill:sharp"].c], "no change made here");
  await settled(pc, on);
  on.cards.remove("scout");
  on.set({ "sessions.idleWakeMinutes": /** @type {any} */ (FIELD_DEFAULTS.get("sessions.idleWakeMinutes")) });
  await on.sync.stop();
  const again = machine("mac", all, { dir: mac.dir });
  await settled(pc, again);
  assert.deepEqual([pc.cards.find("scout"), pc.get("sessions.idleWakeMinutes")], [null, FIELD_DEFAULTS.get("sessions.idleWakeMinutes")]);
});

test("off and on again, one that had changed or kept what the others deleted has its own, and all of them say so", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all), box = machine("box", all);
  pc.cards.create(card());
  pc.set({ "sessions.idleWakeMinutes": 9 });
  await settled(pc, mac, box);
  mac.on = false;
  mac.sync.turned();
  pc.sync.heard("mac", null);
  box.sync.heard("mac", null);
  pc.cards.remove("scout");
  pc.set({ "sessions.idleWakeMinutes": 10 });
  await settled(pc, box);
  mac.on = true;
  mac.sync.turned();
  await settled(pc, mac, box);
  assert.deepEqual([pc, mac, box].map((m) => [m.cards.find("scout")?.name, m.get("sessions.idleWakeMinutes"), m.sync.here().differs]), [["Scout", 10, 1], ["Scout", 9, 1], ["Scout", 10, 1]]);
});

test("what another version of Filament reads as nothing is put back on none of them", async () => {
  const all = new Map(), its = new Map([["map:new", "1"]]), here = new Map();
  const pc = machine("pc", all, { more: [mapped(its)] }), mac = machine("mac", all, { more: [mapped(here, new Set(["map:new"]))] });
  await settled(pc, mac);
  mac.set({ "sessions.idleWakeMinutes": 10 });
  await settled(pc, mac);
  assert.deepEqual([its.get("map:new"), here.get("map:new"), /** @type {any} */ (pc.sync.standing("mac")).same], ["1", "1", true]);
  // A later one shares a kind of thing the others share already: what stands here is asked about, not written over.
  const [old, theirs] = [new Map([["map:x", "the box's"]]), new Map([["map:x", "the PC's"]])];
  const both = new Map(), a = machine("a", both, { more: [mapped(theirs)] }), b = machine("b", both);
  await settled(a, b);
  theirs.set("map:x", "the PC's, since");
  await settled(a, b);
  const later = machine("b", both, { dir: b.dir, more: [mapped(old)] });
  await settled(a, later);
  assert.deepEqual([theirs.get("map:x"), old.get("map:x"), later.sync.here().differs], ["the PC's, since", "the box's", 1]);
});

test("a skill's own folders here stay as another's files are laid down, and what a stop left of one on its way is put away", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.write("sharp", { "SKILL.md": "one", "sub/a.md": "a" });
  await settled(pc, mac);
  const at = (/** @type {string[]} */ ...p) => join(mac.skills.madeFolder("sharp"), ...p);
  for (const [dir, file] of [[".git", "HEAD"], ["sub/node_modules", "x.js"], [".library", "crafter.json"]]) {
    mkdirSync(at(dir), { recursive: true });
    writeFileSync(at(dir, file), "the Mac's");
  }
  pc.write("sharp", { "SKILL.md": "two" });
  await settled(pc, mac);
  assert.deepEqual([mac.skill("sharp", "SKILL.md"), mac.skill("sharp", ".git/HEAD"), mac.skill("sharp", "sub/node_modules/x.js") + mac.skill("sharp", ".library/crafter.json"), existsSync(join(pc.skills.madeFolder("sharp"), ".git"))], ["two", "the Mac's", "the Mac'sthe Mac's", false]);
  const skills = join(mac.dir, "skills");
  renameSync(mac.skills.madeFolder("sharp"), join(skills, "was-0123abcd-sharp"));
  for (const left of ["coming-0123abcd", "was-0123abce-other", "was-0123abce-other/.git"]) mkdirSync(join(skills, left, "x"), { recursive: true });
  mkdirSync(join(skills, "made", "other"), { recursive: true });
  const again = machine("mac", all, { dir: mac.dir });
  await settled(pc, again);
  assert.equal(again.skill("sharp", ".git/HEAD"), "the Mac's");
  await until(() => !readdirSync(skills).some((name) => /^(coming|was)-/.test(name)), "put away");
  assert.ok(existsSync(join(skills, "made", "other", ".git", "x")), "what is this machine's of it went on");
});

// (fails before: yes — another machine's of the same name was laid in its place, and what stood there went)
test("a skill the list lost is the person's still: another machine's of its name does not take its folder", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  mac.write("sharp", { "SKILL.md": "the Mac's own", "notes.md": "not told yet" });
  const folder = mac.skills.madeFolder("sharp");
  const list = readdirSync(join(mac.dir, "skills")).find((f) => f.endsWith(".json")) ?? "";
  rmSync(join(mac.dir, "skills", list));
  const again = machine("mac", all, { dir: mac.dir });
  assert.equal(again.skills.has("sharp"), false);
  pc.write("sharp", { "SKILL.md": "the PC's" });
  await settled(pc, again);
  assert.deepEqual(["SKILL.md", "notes.md"].map((f) => readFileSync(join(folder, f), "utf8")), ["the Mac's own", "not told yet"]);
});

test("a skill's folder with no SKILL.md is the person's still: nothing is laid in its place, and the page says so", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.write("sharp", { "SKILL.md": "one", "a.md": "a" });
  await settled(pc, mac);
  renameSync(join(mac.skills.madeFolder("sharp"), "SKILL.md"), join(mac.skills.madeFolder("sharp"), "draft.md"));
  writeFileSync(join(mac.skills.madeFolder("sharp"), "a.md"), "the Mac's");
  pc.write("sharp", { "SKILL.md": "two" });
  await settled(pc, mac);
  assert.deepEqual([mac.skill("sharp", "a.md"), mac.skill("sharp", "draft.md"), mac.sync.here().held], ["the Mac's", "one", [{ name: "sharp", why: "the skill sharp here has no SKILL.md" }]]);
  assert.equal(pc.skill("sharp", "SKILL.md"), "two");
});

test("one of Filament's own put back where it stood differently leaves the other's, which both then have; one whose folder was lost comes back with nothing new said", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  pc.cards.update("reviewer", { thinks: "the PC's" });
  mac.cards.update("reviewer", { thinks: "the Mac's" });
  pc.write("sharp", { "SKILL.md": "one" });
  await settled(pc, mac);
  pc.cards.update("reviewer", { reset: true });
  await settled(pc, mac);
  assert.deepEqual([pc, mac].map((m) => m.cards.find("reviewer")?.thinks), ["the Mac's", "the Mac's"]);
  rmSync(join(mac.skills.madeFolder("sharp"), "SKILL.md"));
  mac.sync.look();
  await mac.sync.use([], null);
  assert.equal(/** @type {any} */ (mac.sync.standing("pc")).same, undefined, "not the same while one is missing");
  mac.sync.heard("pc", pc.sync.said("mac"));
  await mac.sync.catchUp();
  assert.equal(mac.skill("sharp", "SKILL.md"), "one");
});

test("a deletion is known to one that joins after it: a machine long away brings nothing back", async () => {
  const all = new Map(), pc = machine("pc", all), away = machine("away", all);
  pc.cards.create(card());
  await settled(pc, away);
  pc.cards.remove("scout");
  const box = machine("box", all);
  await settled(pc, box);
  await hears(box, away);
  await hears(box, away);
  assert.equal(box.cards.find("scout"), null);
  await settled(pc, away, box);
  assert.deepEqual([pc, away, box].map((m) => m.cards.find("scout")), [null, null, null]);
});

test("a skill edited while Filament was closed is as old as its files: a newer edit elsewhere stands", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all);
  for (const name of ["sharp", "calm"]) pc.write(name, { "SKILL.md": "one" });
  await settled(pc, mac);
  const day = 86_400_000, at = (/** @type {Machine} */ m, /** @type {string} */ name) => join(m.skills.madeFolder(name), "SKILL.md");
  const edit = (/** @type {Machine} */ m, /** @type {string} */ name, /** @type {string} */ text, /** @type {number} */ when) => {
    writeFileSync(at(m, name), text);
    utimesSync(at(m, name), when / 1000, when / 1000);
  };
  const from = time.t;
  edit(mac, "sharp", "the Mac's, older", from + day);
  edit(mac, "calm", "the Mac's, newer", from + 12 * day);
  edit(pc, "sharp", "the PC's, newer", from + 10 * day);
  edit(pc, "calm", "the PC's, older", from + 10 * day);
  time.t = from + 10 * day;
  pc.sync.look();
  await pc.sync.use([], null);
  time.t = from + 20 * day;
  const again = machine("mac", all, { dir: mac.dir });
  await settled(pc, again);
  for (const m of [pc, again]) assert.deepEqual([m.skill("sharp", "SKILL.md"), m.skill("calm", "SKILL.md")], ["the PC's, newer", "the Mac's, newer"], m.name);
});

test("what one machine could not take from each of two is said to both, and forgotten once theirs is gone", async () => {
  const all = new Map(), pc = machine("pc", all), mac = machine("mac", all), box = machine("box", all);
  mac.skills.mayAdopt = () => {
    throw new Error("no room");
  };
  pc.write("sharp", { "SKILL.md": "one" });
  await settled(pc, box, mac);
  assert.deepEqual([pc, box].map((m) => { const s = /** @type {any} */ (m.sync.standing("mac")); return [s.same, s.left]; }), [[undefined, 1], [undefined, 1]]);
  assert.equal(mac.sync.here().left.length, 2);
  pc.skills.remove("sharp");
  await settled(pc, box, mac);
  assert.deepEqual([mac.sync.here().left, [pc, box].map((m) => /** @type {any} */ (m.sync.standing("mac")).same)], [[], [true, true]]);
});

test("a thing an older Filament read in part is read whole once this one is newer", async () => {
  const all = new Map(), its = new Map([["map:a", { x: 1, y: 2 }]]), here = new Map();
  /** One that keeps `x` alone, as an older Filament does. */
  const old = { ...mapped(here), async take(/** @type {any[]} */ list) {
    for (const { key, value } of list) here.set(key, { x: value.x });
    return { not: new Map(), as: new Map(list.map(({ key }) => [key, hashOf(here.get(key))])) };
  } };
  const a = machine("a", all, { more: [mapped(its)] }), b = machine("b", all, { more: [old] });
  await settled(a, b);
  assert.deepEqual([here.get("map:a"), /** @type {any} */ (a.sync.standing("b")).same], [{ x: 1 }, true]);
  const again = machine("b", all, { dir: b.dir, version: "2", more: [mapped(here)] });
  await settled(a, again);
  assert.deepEqual([here.get("map:a"), its.get("map:a")], [{ x: 1, y: 2 }, { x: 1, y: 2 }]);
});

test("machines that join in any order, with a history and things of their own, lose none of what they had, and one pick ends every difference", async () => {
  let seed = 11;
  const rand = (/** @type {number} */ n) => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) % n;
  for (let run = 0; run < 15; run++) {
    const all = new Map(), kept = new Map();
    const them = ["pc", "mac", "box", "den"].map((name) => {
      const its = new Map();
      kept.set(name, its);
      return machine(name, all, { off: (rand(9) - 4) * 3_600_000, more: [mapped(its)] });
    });
    const groups = rand(2) ? [them.slice(0, 2), them.slice(2)] : [them.slice(0, 3), them.slice(3)];
    for (const group of groups) {
      if (group.length > 1) await settled(...group);
      for (let step = 0; step < 12; step++) {
        const its = kept.get(group[rand(group.length)].name), key = `map:${rand(4)}`;
        time.t += rand(100_000);
        rand(3) ? its.set(key, `${run}.${step}.${rand(3)}`) : its.delete(key);
        for (const m of group) m.sync.look();
        if (group.length > 1 && rand(2)) await settled(...group);
      }
      if (group.length > 1) await settled(...group);
    }
    const before = new Map([...kept].map(([name, its]) => [name, new Map(its)]));
    for (let i = 0; i < rand(8); i++) {
      const [a, b] = [them[rand(4)], them[rand(4)]];
      if (a !== b) await hears(a, b);
    }
    await settled(...them);
    for (const [name, its] of before) for (const [key, v] of its) assert.equal(kept.get(name).get(key), v, `run ${run}: ${name} ${key}`);
    const keys = new Set([...before.values()].flatMap((its) => [...its.keys()]));
    for (const its of kept.values()) assert.deepEqual(new Set(its.keys()), keys, `run ${run}: each has every thing`);
    const picks = them[rand(4)];
    await picks.sync.use((await picks.sync.differing()).map((/** @type {any} */ d) => d.key), null);
    await settled(...them);
    for (const its of kept.values()) assert.deepEqual(Object.fromEntries(its), Object.fromEntries([...keys].map((key) => [key, kept.get(picks.name).get(key)])), `run ${run}`);
    assert.deepEqual(them.map((m) => m.sync.here().differs), [0, 0, 0, 0], `run ${run}`);
  }
});

/** What stays each machine's own of the sections whose other settings are the same, and why. */
const OWN = {
  "what agents may do unasked, and what they reach": ["agentLoop.permissions", "agentLoop.learnedPermissions.", "agentLoop.web.", "agentLoop.subagents.ask", "agentLoop.envPass", "experimental.parallelizeTasks", "loop.permissions", "loop.secondLook", "loop.tools", "loop.rules", "loop.learnedPermissions.", "loop.cardWait", "loop.verify.afterEdits", "hooks", "plugins.", "lsp.servers", "privacy.bashDeny", "privacy.redact"],
  "folders and files": ["agentLoop.roots", "memory.folder", "memory.backups.", "memory.capture.", "memory.engine.", "memory.privacy.", "loop.addedFolders", "worktree.copy", "instructions.files", "instructions.userFiles"],
  "models, which its accounts offer, and how many run at once": ["agentLoop.readerModel", "agentLoop.subagents.slots", "agentLoop.subagents.worktree", "memory.models.", "ui.newChatModel", "sessions.fallbackOrder.", "sessions.fallbackPresets", "loop.readerModel", "context.compaction.model", "subagents.ask", "rules.resilience."],
  "limits, spend and versions": ["alerts.dailyCostUsd", "memory.curator.maxCalls", "codingAgents.newest"],
  "this machine's own story": ["ui.welcome.", "ui.notices.", "ui.coach.", "ui.desk.hidden", "memory.enabled", "memory.rules.", "memory.learn", "memory.index", "privacy.learn", "privacy.index", "rules.headers.", "sessions.defaults", "plugins.accounts"],
};
test("every setting is on one side: the same on each machine, or its own", () => {
  const own = Object.values(OWN).flat();
  const isOwn = (/** @type {string} */ path) => own.some((p) => (p.endsWith(".") ? path.startsWith(p) : p === path));
  /** @type {string[]} */
  const leaves = [];
  const walk = (/** @type {any} */ n, /** @type {string} */ path) => {
    if (typeof n?.type === "string" && "description" in n) return void leaves.push(path);
    for (const [k, v] of Object.entries(n ?? {})) if (k !== "_doc" && v && typeof v === "object") walk(v, `${path}.${k}`);
  };
  for (const s of ["agentLoop", "alerts", "memory", "ui", "experimental", "rules", "sessions", "codingAgents"]) walk(/** @type {any} */ (CONFIG_SCHEMA)[s], s);
  assert.deepEqual(leaves.filter((p) => sameField(p) === isOwn(p)), [], "each named once");
  assert.deepEqual(SAME_FIELDS.filter((p) => !leaves.some((x) => (p.endsWith(".") ? x.startsWith(p) : p === x))), [], "each there");
  const knobs = Object.keys(KNOBS).filter((k) => KNOBS[k].scope !== "session" && k !== "skills.on");
  assert.deepEqual(knobs.filter((k) => SAME_KNOBS.includes(k) === isOwn(k)), [], "each of a chat's named once");
  assert.deepEqual(SAME_KNOBS.filter((k) => !knobs.includes(k)), []);
});

test("none of the same lets agents do more: a change of each needs no press", () => {
  const cfg = createConfigStore({ dataDir: mkdtempSync(join(root, "press-")) }).get();
  for (const [path, def] of FIELD_DEFAULTS) {
    const next = structuredClone(cfg);
    const keys = path.split(".");
    keys.slice(0, -1).reduce((o, k) => o[k], next)[keys[keys.length - 1]] = typeof def === "boolean" ? !def : typeof def === "number" ? def + 1 : def;
    assert.equal(configAsksLess(cfg, next), false, path);
    assert.equal(configAsksLess(next, cfg), false, path);
  }
  for (const path of SAME_KNOBS)
    for (const v of KNOBS[path].type === "bool" ? [true, false] : KNOBS[path].options ?? []) {
      const r = applyPatch({}, { patch: { [path]: v } }, { at: "global" });
      if (!r.errors.length) assert.equal(configAsksLess(cfg, { ...cfg, sessions: { ...cfg.sessions, defaults: r.layer } }), false, `${path} ${v}`);
    }
});
