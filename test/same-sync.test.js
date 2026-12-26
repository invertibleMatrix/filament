// @ts-check
// The same settings, saved agents and skills on all of a person's machines (app/same-sync.js, app/same-sources.js,
// services/same-ledger.js), against real stores that ask one another: a change on any is the change on all, a deletion
// too; what stood differently before they met waits for the person; what is a machine's own never leaves it.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_SCHEMA } from "../src/core/schema.js";
import { SAME_FIELDS, SAME_KNOBS, sameField } from "../src/core/same-settings.js";
import { createConfigStore } from "../src/services/config/store.js";
import { KNOBS, applyPatch, configAsksLess } from "../src/services/session-settings.js";
import { createAgentCardStore } from "../src/services/agent-cards.js";
import { createSameLedger } from "../src/services/same-ledger.js";
import { createSkillStore } from "../src/app/skill-store.js";
import { createSameSync } from "../src/app/same-sync.js";
import { FIELD_DEFAULTS, agentsSource, settingsSource, skillKey, skillsSource } from "../src/app/same-sources.js";
import { removeDirs } from "./helpers/wait.js";

const root = mkdtempSync(join(tmpdir(), "fil-same-"));
after(() => removeDirs(root));

const time = { t: Date.parse("2026-12-01T00:00:00Z") };
/** @typedef {ReturnType<typeof machine>} Machine */
/** @param {string} name @param {Map<string, any>} all @param {{ off?: number, dir?: string }} [o] */
function machine(name, all, { off = 0, dir = mkdtempSync(join(root, `${name}-`)) } = {}) {
  const now = () => time.t + off;
  const config = createConfigStore({ dataDir: dir });
  const m = {
    name, dir, config, on: true, asked: /** @type {any[]} */ ([]), logs: /** @type {string[]} */ ([]),
    ledger: createSameLedger({ file: join(dir, "same.json"), me: () => name, now }),
    cards: createAgentCardStore({ dataDir: dir, now, onChanged: () => m.sync?.look(), onRemoved: (tag) => m.sync.deleted(`agent:${tag}`) }),
    skills: createSkillStore({
      dataDir: dir, now, home: join(dir, "home"), env: {}, onChanged: () => m.sync?.look(), onWritten: () => m.sync?.look(),
      onRemoved: (r, rest) => {
        const key = skillKey(r);
        if (key && !rest.some((x) => skillKey(x) === key)) m.sync.deleted(key);
      },
    }),
    sync: /** @type {ReturnType<typeof createSameSync>} */ (/** @type {any} */ (null)),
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
    sources: [settingsSource({ config, defaults: m }), agentsSource(m.cards), skillsSource({ store: m.skills, dir: join(dir, "skills"), kept: m.ledger.kept })],
    ask: async (to, q) => {
      m.asked.push(q);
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
  const source = skillsSource({ store: mac.skills, dir: join(mac.dir, "skills"), kept: mac.ledger.kept });
  for (const path of ["../out.md", "a/../../b", "/etc/x", "C:/x", "con.md", ".git/hooks/x", "a\\b", ".library/index.sqlite"]) {
    const not = await source.take([{ key: "skill:sharp", value: { name: "sharp", files: { "SKILL.md": [1, "a"], [path]: [1, "b"] } } }], async () => ({ data: "eA==" }));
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

/** What stays each machine's own of the sections whose other settings are the same, and why. */
const OWN = {
  "what agents may do unasked, and what they reach": ["agentLoop.permissions", "agentLoop.learnedPermissions.", "agentLoop.web.", "agentLoop.subagents.ask", "agentLoop.envPass", "experimental.parallelizeTasks", "loop.permissions", "loop.secondLook", "loop.tools", "loop.rules", "loop.learnedPermissions.", "loop.cardWait", "loop.verify.afterEdits", "hooks", "plugins.", "lsp.servers", "privacy.bashDeny", "privacy.redact"],
  "folders and files": ["agentLoop.roots", "memory.folder", "memory.backups.", "memory.capture.", "memory.engine.", "memory.privacy.", "loop.addedFolders", "worktree.copy", "instructions.files", "instructions.userFiles"],
  "models, which its accounts offer, and how many run at once": ["agentLoop.readerModel", "agentLoop.subagents.slots", "agentLoop.subagents.worktree", "memory.models.", "ui.newChatModel", "sessions.fallbackOrder.", "loop.readerModel", "context.compaction.model", "subagents.ask", "rules.resilience."],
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
