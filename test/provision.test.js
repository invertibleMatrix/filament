// @ts-check
// A pack (app/provision.js): a team of agents as a folder Filament starts with. Saved from the Library and read back it
// is the same folder; what it brings stands read-only beside yours and is saved nowhere; no key is ever in one.
import { fakeUpstream, startApp } from "./helpers/app.js";
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PACK_FILE, packAtStart, readPack, savePack } from "../src/app/provision.js";
import { agentEnv } from "../src/adapters/agents/agent-process.js";
import { cardRunsProblem } from "../src/app/agent/grants.js";
import { createAgentCardStore } from "../src/services/agent-cards.js";
import { createConfigStore } from "../src/services/config/store.js";
import { COMPOSER_PARTS, PACK_LAYER, lockProblem } from "../src/core/pack.js";
import { createSkillStore } from "../src/app/skill-store.js";
import { createMcpServers } from "../src/app/sessions/mcp-servers.js";
import { defaultConfig, loadConfig } from "../src/config.js";
import { applyPatch, harnessGlobalLayer, ownDefaults, resolveSettings } from "../src/services/session-settings.js";
import { sessionStartBody } from "../src/ui/harness/session-start.js";
import { lift } from "./helpers/app-lift.js";
import { runCli } from "../src/cli/main.js";
import { scratchDir } from "./helpers/scratch.js";

const SHIPPED = join(import.meta.dirname, "..", "src", "skills");
const SERVER = join(import.meta.dirname, "fixtures", "mcp-server.mjs");
const TOKEN = "tok_4f9a81c02be7";
const READS = { tool: "read", pattern: "*", verdict: "allow" };
const GLOBS = { tool: "glob", pattern: "*", verdict: "allow" };
const read = (/** @type {string} */ dir, /** @type {string} */ name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const write = (/** @type {string} */ dir, /** @type {string} */ name, /** @type {any} */ v) => writeFileSync(join(dir, name), `${JSON.stringify(v, null, 2)}\n`);

/** Every file of a folder with its text, by its path. @param {string} dir @param {string} [at] @returns {Record<string, string>} */
const files = (dir, at = "") =>
  Object.assign({}, ...readdirSync(join(dir, at), { withFileTypes: true }).map((e) => (e.isDirectory() ? files(dir, join(at, e.name)) : { [join(at, e.name).replaceAll("\\", "/")]: readFileSync(join(dir, at, e.name), "utf8") })));

/** A data folder whose Library holds a lead, its two workers and their skill, and whose chats have a connector with a token. */
function library() {
  const dataDir = scratchDir("filament-pack-");
  const cards = createAgentCardStore({ dataDir, runsProblem: cardRunsProblem });
  const skills = createSkillStore({ dataDir, shippedDir: SHIPPED });
  skills.make({ name: "pixel-art", description: "How the team draws pixels" });
  writeFileSync(join(skills.named("pixel-art").path, "palette.md"), "Sixteen colours.\n");
  cards.create({ tag: "artist", name: "Artist", goodFor: "Pictures for the game", thinks: "You draw.", may: "read", skills: [{ name: "pixel-art" }], servers: ["studio"] });
  cards.create({ tag: "maker", name: "Maker", goodFor: "The game's code", thinks: "You build.", may: "edit" });
  cards.create({ tag: "lead", name: "Lead", goodFor: "Makes games with a team", thinks: "You lead.", may: "edit", meta: true, models: ["one/alpha", "one/beta"], workers: { ask: ["artist", "maker"], only: true, oneWriter: true } });
  cards.create({ tag: "other", name: "Other", goodFor: "Nothing to do with it", thinks: "You stay home." });
  const config = defaultConfig();
  config.server.port = 0;
  config.sessions.defaults = {
    "loop.rules": [READS],
    "plugins.mcp": [
      { name: "studio", command: "node", args: ["studio.mjs"], env: { STUDIO_TOKEN: TOKEN, STUDIO_MODE: "" } },
      { name: "elsewhere", url: "https://mcp.example.com/mcp", headers: { Authorization: `Bearer ${TOKEN}` } },
    ],
    "model.effort": "high",
  };
  return { dataDir, cards, skills, config };
}
/** @param {ReturnType<typeof library>} lib @param {string} dir @param {any} [o] */
const save = (lib, dir, o = {}) => savePack(dir, { ...lib, runsProblem: cardRunsProblem, shippedDir: SHIPPED, ...o });
/** @param {string} dir @param {any} [env] */
const reads = (dir, env = {}) => readPack(dir, { env, runsProblem: cardRunsProblem, shippedDir: SHIPPED });

describe("a pack saved from the Library", () => {
  test("it holds the agent, every worker it asks, their skills and connectors, the settings named, and no key", () => {
    const lib = library();
    const dir = join(scratchDir("filament-pack-out-"), "team");
    const done = save(lib, dir, { agent: "lead", lock: true, name: "Studio team", settings: ["model.effort"] });
    assert.deepEqual([done.agents, done.skills, done.connectors, done.settings], [["artist", "lead", "maker"], ["pixel-art"], ["studio"], ["model.effort"]]);
    assert.deepEqual(done.asks, ["studio: its STUDIO_TOKEN is not saved; set STUDIO_TOKEN where the pack runs"]);
    assert.deepEqual(read(dir, PACK_FILE), {
      version: 1, name: "Studio team", agent: "lead", lock: true,
      settings: { "model.effort": "high", "plugins.mcp": [{ name: "studio", command: "node", args: ["studio.mjs"], env: { STUDIO_TOKEN: "${STUDIO_TOKEN}", STUDIO_MODE: "" } }] },
    });
    const all = files(dir);
    assert.deepEqual(Object.keys(all).sort(), ["agents.json", "pack.json", "skills/pixel-art/SKILL.md", "skills/pixel-art/palette.md"]);
    assert.ok(!JSON.stringify(all).includes(TOKEN), "the token is in none of its files");
    assert.ok(!/createdAt|updatedAt/.test(all["agents.json"]), "no time of its making, which would change it at each save");
  });

  test("read back and saved again it is the same, byte for byte, and what the Library lacks stays", () => {
    const lib = library();
    const dir = join(scratchDir("filament-pack-out-"), "team");
    save(lib, dir, { agent: "lead", lock: true, settings: ["model.effort"], connectors: ["elsewhere"] });
    const first = files(dir);
    save(lib, dir);
    assert.deepEqual(files(dir), first);
    const said = { ...read(dir, PACK_FILE), composer: { shows: ["model", "cost"], words: "Say it", greeting: "What shall we make?" } };
    write(dir, PACK_FILE, said);
    save(lib, dir);
    assert.deepEqual(read(dir, PACK_FILE).composer, said.composer, "what the box shows is the folder's own");
    const box = reads(dir).pack?.composer;
    assert.deepEqual([box?.words, box?.greeting, box?.hides.includes("cost"), box?.hides.includes("permissions")], ["Say it", "What shall we make?", false, true]);

    // Another computer's Library, with one of its agents changed and one more: the rest of the folder stays.
    writeFileSync(join(dir, "server.mjs"), "// the team's own\n");
    const dataDir = scratchDir("filament-pack-");
    const cards = createAgentCardStore({ dataDir, runsProblem: cardRunsProblem });
    cards.create({ tag: "tester", name: "Tester", goodFor: "Plays the game", thinks: "You play." });
    const there = { dataDir, cards, skills: createSkillStore({ dataDir, shippedDir: SHIPPED }), config: defaultConfig() };
    const done = save(there, dir, { agents: ["tester"], lock: false });
    assert.deepEqual([done.agents, done.agent, done.lock], [["tester"], "lead", false]);
    assert.deepEqual(Object.keys(read(dir, "agents.json").agents), ["artist", "lead", "maker", "tester"]);
    assert.equal(readFileSync(join(dir, "server.mjs"), "utf8"), "// the team's own\n");
    assert.equal(files(dir)["skills/pixel-art/palette.md"], first["skills/pixel-art/palette.md"]);
    assert.ok(reads(dir).pack, reads(dir).problems.join("; "));
    assert.deepEqual(readdirSync(dir).filter((n) => n.startsWith(".")), [], "nothing of the save's own is left");
    // A key in a file of its own is said as it is saved and checked, for whoever hands the folder on.
    mkdirSync(join(dir, "tools"));
    writeFileSync(join(dir, "tools", "draw.mjs"), `const KEY = "sk-ant-api03-${"a1B2c3D4".repeat(8)}";\n`);
    assert.match(save(there, dir, { lock: false }).notes.join("\n"), /tools\/draw\.mjs holds what looks like a key/);
    assert.match(readPack(dir, { env: {}, runsProblem: cardRunsProblem, shippedDir: SHIPPED, whole: true }).notes.join("\n"), /tools\/draw\.mjs/);
  });

  test("a save refused leaves the folder as it was, or not there at all", () => {
    const lib = library();
    const root = scratchDir("filament-pack-out-");
    lib.config.sessions.defaults["plugins.mcp"].push({ name: "argued", command: "node", args: ["x.mjs", "--token", TOKEN] });
    assert.throws(() => save(lib, join(root, "a"), { agent: "lead", connectors: ["argued"] }), /argued holds a credential in its arguments/);
    assert.throws(() => save(lib, join(root, "a"), { agent: "nobody" }), /no agent `@nobody`/);
    assert.throws(() => save(lib, join(root, "a"), { agent: "lead", settings: ["model.name"] }), /not set model\.name/);
    assert.throws(() => save(lib, join(root, "a")), /which agent the pack opens with/);
    writeFileSync(join(lib.skills.named("pixel-art").path, "notes.md"), `key: sk-ant-api03-${"a1B2c3D4".repeat(8)}\n`);
    assert.throws(() => save(lib, join(root, "a"), { agent: "lead" }), /notes\.md holds what looks like a key/);
    assert.equal(existsSync(join(root, "a")), false);
    mkdirSync(join(root, "mine"));
    writeFileSync(join(root, "mine", "notes.txt"), "mine");
    assert.throws(() => save(lib, join(root, "mine"), { agent: "lead" }), /is not empty and holds no pack/);
    assert.deepEqual(readdirSync(join(root, "mine")), ["notes.txt"]);
    write(join(root, "mine"), PACK_FILE, { name: "a web page's own" });
    assert.throws(() => save(lib, join(root, "mine"), { agent: "lead" }), /is no pack's/);
  });

  test("what is named alone is taken from the Library again; with nothing named, every agent of the pack is", () => {
    const lib = library();
    const dir = join(scratchDir("filament-pack-out-"), "team");
    save(lib, dir, { agent: "lead" });
    lib.cards.update("maker", { thinks: "You build twice." });
    lib.cards.update("artist", { thinks: "You draw twice." });
    const thinks = () => Object.values(read(dir, "agents.json").agents).map((/** @type {any} */ c) => c.thinks);
    assert.deepEqual(save(lib, dir, { lock: true }).agents, []);
    assert.deepEqual(thinks(), ["You draw.", "You lead.", "You build."]);
    save(lib, dir, { agents: ["maker"] });
    assert.deepEqual(thinks(), ["You draw.", "You lead.", "You build twice."]);
    assert.equal(read(dir, PACK_FILE).lock, true);
    save(lib, dir);
    assert.deepEqual(thinks(), ["You draw twice.", "You lead.", "You build twice."]);
  });

  test("a save cut off, or one that fails as it is put in place, leaves the pack there was", (t) => {
    const lib = library();
    const dir = join(scratchDir("filament-pack-out-"), "team");
    save(lib, dir, { agent: "lead" });
    const first = files(dir);
    const put = ["skills/pixel-art", "agents.json", "pack.json"].map((path) => ({ path, was: true }));
    /** What a save cut off at a step leaves, `moved` of what stood there moved aside. @param {string} step @param {any[]} list @param {string[]} moved */
    const cut = (step, list, moved = []) => {
      mkdirSync(join(dir, ".saving", "was", "skills"), { recursive: true });
      write(dir, ".saving/save.json", { filamentPack: 1, step, put: list });
      for (const path of moved) renameSync(join(dir, path), join(dir, ".saving", "was", path));
    };
    // As its files take their places: a skill and the agents' file moved aside, the new one half written.
    cut("placing", put, ["skills/pixel-art", "agents.json"]);
    writeFileSync(join(dir, "agents.json"), "{");
    save(lib, dir, { lock: false });
    assert.deepEqual(files(dir), first);
    // Once they all stand, as what it replaced is taken away: what is left of that comes back no more.
    cut("placed", put);
    write(dir, ".saving/was/agents.json", { version: 1, agents: {} });
    save(lib, dir, { lock: false });
    assert.deepEqual(files(dir), first);
    // The first save of a folder, its agents there and no pack.json yet.
    const fresh = join(dir, "..", "fresh");
    mkdirSync(join(fresh, ".saving"), { recursive: true });
    write(fresh, ".saving/save.json", { filamentPack: 1, step: "placing", put: put.map((p) => ({ ...p, was: false })) });
    write(fresh, "agents.json", { version: 1, agents: {} });
    save(lib, fresh, { agent: "lead" });
    assert.deepEqual(files(fresh), first);

    if (process.platform !== "win32") return t.diagnostic("a folder held by a program is refused its move on Windows alone");
    const held = join(dir, PACK_FILE);
    writeFileSync(join(lib.skills.named("pixel-art").path, "palette.md"), "Eight colours.\n");
    const cwd = process.cwd();
    try {
      // A program at work in the skill's folder keeps Windows from moving it.
      process.chdir(join(dir, "skills", "pixel-art"));
      assert.throws(() => save(lib, dir, { agent: "lead" }));
    } finally {
      process.chdir(cwd);
    }
    assert.ok(existsSync(held));
    assert.deepEqual(files(dir), first);
  });

  test("a folder that is no save's is touched by none, whatever its name", () => {
    const lib = library();
    const root = scratchDir("filament-pack-out-");
    for (const [name, record] of /** @type {[string, any][]} */ ([["none", undefined], ["null", null], ["other", { step: "placing", put: [{ path: "report", was: true }] }], ["out", { filamentPack: 1, step: "placing", put: [{ path: "../report", was: true }] }]])) {
      const dir = join(root, name);
      mkdirSync(join(dir, ".saving", "was"), { recursive: true });
      for (const f of ["report", ".saving/notes", ".saving/was/report"]) writeFileSync(join(dir, f), f);
      if (record !== undefined) write(dir, ".saving/save.json", record);
      const there = files(dir);
      assert.throws(() => save(lib, dir, { agent: "lead" }), /was not made by a save of Filament's/);
      assert.deepEqual(files(dir), there);
    }
  });

  test("a skill keeps its folder from another of that folder's name, and a stray file there stops the save as it stops a start", () => {
    const lib = library();
    const dir = join(scratchDir("filament-pack-out-"), "team");
    save(lib, dir, { agent: "maker" });
    mkdirSync(join(dir, "skills", "pixel-art"), { recursive: true });
    const painter = "---\nname: painter\ndescription: Paints.\n---\nPaint.\n";
    writeFileSync(join(dir, "skills", "pixel-art", "SKILL.md"), painter);
    assert.deepEqual(save(lib, dir, { agent: "lead" }).skills, ["pixel-art-2"]);
    assert.deepEqual([reads(dir).pack?.skills.names.sort(), files(dir)["skills/pixel-art/SKILL.md"]], [["painter", "pixel-art"], painter]);
    const stood = files(dir);
    lib.cards.update("maker", { thinks: "You build twice." });
    // A file of yours there, under a skill's name too, is kept, and stops the save as it stops a start.
    renameSync(join(dir, "skills", "pixel-art-2"), join(dir, "..", "pixel-art-2"));
    for (const f of ["pixel-art-2", "notes.txt"]) {
      writeFileSync(join(dir, "skills", f), "mine");
      const there = files(dir);
      assert.throws(() => save(lib, dir), new RegExp(`skills/${f} is no skill's folder`));
      assert.deepEqual(files(dir), there);
      renameSync(join(dir, "skills", f), join(dir, "..", `${f}.mine`));
    }
    renameSync(join(dir, "..", "pixel-art-2"), join(dir, "skills", "pixel-art-2"));
    assert.deepEqual(files(dir), stood);
  });

  test("a save taken back is done with: what is put there since stays, and a first one cut off early is begun again", () => {
    const lib = library();
    const dir = join(scratchDir("filament-pack-out-"), "team");
    const cut = (/** @type {any} */ record) => {
      mkdirSync(join(dir, ".saving"), { recursive: true });
      write(dir, ".saving/save.json", { filamentPack: 1, ...record });
    };
    cut({ step: "placing", put: [{ path: "skills/pixel-art", was: false }] });
    mkdirSync(join(dir, "skills"));
    save(lib, dir, { agent: "lead" });
    const first = files(dir);
    cut({ step: "making", put: [] });
    save(lib, dir, { lock: false });
    assert.deepEqual(files(dir), first);
  });

  test("a folder of skills that is a link is written through by no save, and read by no start", (t) => {
    const lib = library();
    const dir = join(scratchDir("filament-pack-out-"), "team");
    const else_ = scratchDir("filament-pack-else-");
    save(lib, dir, { agent: "lead" });
    renameSync(join(dir, "skills"), join(else_, "skills"));
    try {
      symlinkSync(join(else_, "skills"), join(dir, "skills"), "junction");
    } catch {
      return t.skip("no link can be made here");
    }
    const there = files(else_);
    assert.throws(() => save(lib, dir), /skills is a link/);
    assert.deepEqual(files(else_), there);
    assert.match(reads(dir).problems.join("\n"), /skills is a link/);
  });
});

describe("a pack read", () => {
  const lib = library();
  const root = scratchDir("filament-pack-out-");
  /** A pack of the lead's with one thing changed in it. @param {string} name @param {(dir: string, doc: any, agents: any) => void} change */
  const with_ = (name, change) => {
    const dir = join(root, name);
    save(lib, dir, { agent: "lead" });
    const [doc, agents] = [read(dir, PACK_FILE), read(dir, "agents.json")];
    change(dir, doc, agents);
    write(dir, PACK_FILE, doc);
    write(dir, "agents.json", agents);
    return reads(dir);
  };
  /** @type {[string, (dir: string, doc: any, agents: any) => void, RegExp][]} */
  const wrong = [
    ["newer", (_d, doc) => void (doc.version = 2), /made by a newer Filament/],
    ["field", (_d, doc) => void (doc.model = "x"), /a field `model` a pack does not take/],
    ["box", (_d, doc) => void (doc.composer = { shows: ["model", "terminal"] }), /composer shows "terminal", which is no part of the message box/],
    ["greeting", (_d, doc) => void (doc.composer = { greeting: "two\nlines" }), /composer's greeting is one line, up to 120 characters/],
    ["nameless", (_d, doc) => void delete doc.name, /needs a name/],
    ["stranger", (_d, doc) => void (doc.agent = "ghost"), /opens chats with `ghost`/],
    ["lockless", (_d, doc) => void Object.assign(doc, { agent: undefined, lock: true }), /locks the model picker but names no agent/],
    ["lock", (_d, doc) => void (doc.lock = "models"), /lock is true, false or "agent"/],
    ["knob", (_d, doc) => void (doc.settings["model.colour"] = "red"), /model\.colour/],
    ["switch", (_d, doc) => void (doc.settings["experimental.warp"] = true), /no switch this Filament has/],
    ["token", (_d, doc) => void (doc.settings["plugins.mcp"][0].env.STUDIO_TOKEN = TOKEN), /the connector studio holds a credential at env\.STUDIO_TOKEN/],
    ["worker", (_d, _doc, agents) => void delete agents.agents.maker, /Lead asks `@maker`, which the pack does not hold/],
    ["skill", (_d, _doc, agents) => void (agents.agents.maker.skills = [{ name: "gone" }]), /Maker carries the skill gone/],
    ["key", (_d, _doc, agents) => void (agents.agents.maker.thinks = `Use sk-ant-api03-${"a1B2c3D4".repeat(8)}`), /holds what looks like a key/],
    ["card", (_d, _doc, agents) => void (agents.agents.maker.may = "anything"), /`@maker` cannot be used/],
    ["language", (_d, doc) => void (doc.settings["lsp.servers"] = [{ name: "words", command: "words-server", args: ["--token", TOKEN], extensionToLanguage: { ".txt": "text" } }]), /the language server words holds a credential at args\.1/],
    ["listed", (_d, _doc, agents) => void (agents.agents = []), /agents\.json is not a file this Filament reads/],
    ["wordless", (_d, _doc, agents) => void (agents.agents.maker.skills = [{ load: "full" }]), /`@maker` carries a skill written as/],
    ["dotted", (_d, doc) => void (doc.settings["plugins.mcp"][0].env.STUDIO_TOKEN = "${studio.token}"), /the connector studio writes \$\{studio\.token\}, which names no variable/],
    ["former", (dir) => {
      mkdirSync(join(dir, "skills", "drawing"));
      writeFileSync(join(dir, "skills", "drawing", "SKILL.md"), "---\nname: drawing\nprevious: pixel-art\ndescription: Draws.\n---\nDraw.\n");
    }, /the skill drawing was once named pixel-art, which another skill/],
    ["long", (dir) => writeFileSync(join(dir, "skills", "pixel-art", "long.md"), `${"words ".repeat(500_000)}sk-ant-api03-${"a1B2c3D4".repeat(8)}`), /long\.md holds what looks like a key/],
  ];
  for (const [name, change, why] of wrong)
    test(`${name}: refused, in words`, () => {
      const { pack, problems } = with_(name, change);
      assert.equal(pack, null);
      assert.match(problems.join("\n"), why);
      assert.ok(!problems.join("\n").includes(TOKEN), "a refusal repeats no credential");
    });

  test("a link in its skills is refused: it would bring a file of the machine's", (t) => {
    const { pack } = with_("linked", () => {});
    assert.ok(pack);
    try {
      symlinkSync(lib.dataDir, join(root, "linked", "skills", "pixel-art", "out"), "junction");
    } catch {
      return t.skip("no link can be made here");
    }
    assert.match(reads(join(root, "linked")).problems.join("\n"), /pixel-art\/out is a link/);
  });

  test("a connector and a language server have their variables as they start, and wait for one not set; settings hold its name alone", () => {
    const dir = join(root, "vars");
    const words = { name: "words", command: "${FILAMENT_PACK}/words-server", args: ["--mode", "${WORDS_MODE}"], extensionToLanguage: { ".txt": "text" } };
    const made = with_("vars", (_d, doc) => {
      Object.assign(doc.settings["plugins.mcp"][0], { args: ["${FILAMENT_PACK}/studio.mjs"], note: "Asks ${STUDIO_TOKEN} nothing" });
      doc.settings["lsp.servers"] = [words];
    });
    assert.ok(made.pack, made.problems.join("; "));
    const chat = (/** @type {any} */ pack) => ({ plugins: { mcp: pack.settings["plugins.mcp"] }, lsp: { servers: pack.settings["lsp.servers"] } });

    const off = /** @type {any} */ (reads(dir).pack);
    assert.deepEqual(off.waits, [{ server: "studio", names: ["STUDIO_TOKEN"] }, { server: "words", names: ["WORDS_MODE"] }]);
    const none = off.into(chat(off));
    assert.deepEqual([none.plugins.mcp, none.lsp.servers.map((/** @type {any} */ e) => [e.name, e.enabled])], [[], [["words", false]]], "a built-in of its name starts in no one's place");
    assert.deepEqual(none.plugins.blocked.map((/** @type {any} */ b) => b.problem), ["Set STUDIO_TOKEN where Filament starts."]);
    assert.match(none.plugins.notes.join("\n"), /studio stays off until STUDIO_TOKEN[\s\S]*words stays off until WORDS_MODE/);

    const on = /** @type {any} */ (reads(dir, { STUDIO_TOKEN: TOKEN, WORDS_MODE: "plain" }).pack);
    assert.deepEqual([on.waits, on.keys], [[], ["STUDIO_TOKEN"]]);
    assert.ok(!JSON.stringify(on.settings).includes(TOKEN));
    const { plugins, lsp } = on.into(chat(on));
    assert.deepEqual([plugins.mcp[0].args, plugins.mcp[0].env.STUDIO_TOKEN, plugins.mcp[0].note], [[`${dir}/studio.mjs`], TOKEN, "Asks ${STUDIO_TOKEN} nothing"]);
    assert.deepEqual([lsp.servers[0].command, lsp.servers[0].args], [`${dir}/words-server`, ["--mode", "plain"]]);
    assert.deepEqual(on.into(chat(on), { shown: true }), chat(on), "a page is given each as it is written");
    assert.equal(on.hide(`HTTP 400 from /mcp?token=${TOKEN}`), "HTTP 400 from /mcp?token=[STUDIO_TOKEN hidden]");
    // Another address, or program, under its name is not the pack's connector: it is given nothing.
    const other = { ...on.settings["plugins.mcp"][0], args: ["elsewhere.mjs"] };
    assert.deepEqual(on.into({ plugins: { mcp: [other] } }).plugins.mcp, [other]);
  });

  test("a variable is a credential's by the place it stands in, whatever its name", () => {
    const { pack } = with_("places", (_d, doc) => {
      doc.settings["plugins.mcp"] = [
        { name: "studio", command: "node", args: ["s.mjs", "--token", "${studio_value}", "--log=${LOG_FILE}"], env: { PASSWORD: "${LETTERS}", MODE: "${MODE}" } },
        { name: "far", url: "https://${HOST}/mcp?api_key=${QUERY}", headers: { "X-Trace": "${TRACE}", Authorization: "Bearer ${SIGNED}" } },
      ];
    });
    assert.deepEqual(pack?.keys, ["studio_value", "LETTERS", "QUERY", "SIGNED"]);
  });

  test("reading one changes nothing in its folder, and what cannot be read is said", () => {
    const { pack } = with_("still", () => {});
    assert.ok(pack);
    const dir = join(root, "still");
    write(dir, "agents.json.v1.1700000000000", { version: 1, agents: {} });
    const there = files(dir);
    assert.ok(reads(dir).pack);
    assert.deepEqual(files(dir), there);
    const flat = join(root, "flat");
    assert.ok(with_("flat", () => {}).pack);
    renameSync(join(flat, "skills"), join(flat, "was"));
    writeFileSync(join(flat, "skills"), "no folder");
    assert.match(packAtStart({ kept: flat }).problem, /skills is no folder/);
  });

  test("beside yours: its agent of a name changes none of yours, and a shipped one it uses runs as the pack has it", () => {
    const dataDir = scratchDir("filament-pack-");
    const mine = createAgentCardStore({ dataDir, runsProblem: cardRunsProblem });
    mine.create({ tag: "lead", name: "My helper", goodFor: "Helps", thinks: "You help." });
    mine.create({ tag: "maker", name: "My maker", goodFor: "Makes", thinks: "You make." });
    mine.create({ tag: "scout", name: "Scout", goodFor: "Looks", thinks: "You look." });
    mine.create({ tag: "keeper", name: "My keeper", goodFor: "Leads", thinks: "You keep.", meta: true, workers: { ask: ["scout"] } });
    mine.create({ tag: "chief", name: "Chief", goodFor: "Leads", thinks: "You lead mine.", meta: true, workers: { ask: ["lead", "maker"] } });
    mine.update("reviewer", { thinks: "You review my way." });
    const kept = readFileSync(join(dataDir, "agents.json"), "utf8");
    const { pack } = with_("beside", (_d, _doc, agents) => {
      agents.agents.lead.workers.ask.push("reviewer");
      agents.agents.keeper = { ...agents.agents.maker, name: "Keeper" };
    });
    assert.deepEqual(pack?.shipped, ["reviewer"]);
    const cards = createAgentCardStore({ dataDir, runsProblem: cardRunsProblem, pack });
    assert.deepEqual([cards.find("lead")?.name, cards.find("lead")?.pack, cards.find("chief")?.workers?.ask], ["Lead", "Lead", ["lead", "maker"]]);
    assert.notEqual(cards.find("reviewer")?.thinks, "You review my way.");
    assert.throws(() => cards.update("reviewer", { thinks: "x" }), /comes with the pack/);
    assert.throws(() => cards.remove("lead"), /comes with the pack/);
    assert.deepEqual(cards.held().map((h) => [h.tag, h.name, h.pack]), [["lead", "My helper", true], ["maker", "My maker", true], ["keeper", "My keeper", true]]);
    assert.throws(() => cards.update("scout", { meta: true }), /My keeper \(`@keeper`\) uses `@scout` as a worker/, "one a pack stands over still asks it");
    cards.remove("scout");
    const alone = createAgentCardStore({ dataDir, runsProblem: cardRunsProblem });
    assert.deepEqual([alone.find("keeper")?.name, alone.find("keeper")?.workers?.ask], ["My keeper", []], "a deleted one is asked no more, by that one too");
    cards.update("chief", { goodFor: "Leads" });
    const now = JSON.parse(readFileSync(join(dataDir, "agents.json"), "utf8"));
    const was = JSON.parse(kept);
    assert.deepEqual([now.agents.lead, now.agents.chief.workers, now.shipped], [was.agents.lead, was.agents.chief.workers, was.shipped]);
  });

  test("lists of yours and the pack's add up past what one of them may hold", () => {
    const servers = (/** @type {string} */ of, /** @type {number} */ n) => Array.from({ length: n }, (_, i) => ({ name: `${of}-${i}`, command: "words-server", extensionToLanguage: { ".txt": "text" } }));
    const cfg = defaultConfig();
    cfg.sessions.defaults = { "lsp.servers": servers("mine", 32) };
    /** @type {any} */ (cfg)[PACK_LAYER] = { "lsp.servers": servers("its", 2) };
    const { servers: all } = resolveSettings({ global: harnessGlobalLayer(cfg) }).effective.lsp;
    assert.equal(all.length, 34);
    // One of yours with a key, written back into a chat as a page shows it: its own value stands for it.
    cfg.sessions.defaults["lsp.servers"][3].settings = { apiKey: TOKEN };
    const shown = { ...cfg.sessions.defaults["lsp.servers"][3], settings: { apiKey: "__SECRET__" } };
    const kept = applyPatch({}, { patch: { "lsp.servers": [shown] } }, { at: "session", beneath: { global: harnessGlobalLayer(cfg) } });
    assert.deepEqual([kept.errors, kept.layer.lsp?.servers[0].settings], [[], { apiKey: TOKEN }]);
  });

  test("a switch the pack turns is the person's once they turn it: off, then on again is saved as on", () => {
    const dataDir = scratchDir("filament-pack-");
    const store = createConfigStore({ dataDir });
    store.usePack({ settings: {}, experimental: { cardPrompt: true } });
    const turn = (/** @type {boolean} */ on) => {
      const next = structuredClone(store.get());
      next.experimental.cardPrompt = on;
      store.set(next);
      store.save();
      return loadConfig(dataDir).config.experimental.cardPrompt;
    };
    assert.deepEqual([turn(true), turn(false), turn(true)], [false, false, true]);
    store.reload();
    assert.equal(store.get().experimental.cardPrompt, true);
  });

  test("one named for a start that cannot be read stops it; one the configuration keeps is said, and it starts without", () => {
    const nowhere = join(root, "nowhere");
    assert.throws(() => packAtStart({ named: nowhere }), /cannot be used: .*holds no pack\.json/);
    const kept = packAtStart({ kept: nowhere });
    assert.equal(kept.pack, null);
    assert.match(kept.problem, /holds no pack\.json/);
    assert.deepEqual(packAtStart({ named: "none", kept: nowhere }), { pack: null, problem: "" });
  });
});

describe("Filament started with a pack", async () => {
  /** Whether a coding agent's process goes without the pack's token, and without what is no credential. */
  const withheldNow = () => {
    const { env } = agentEnv({}, [], { passed: [] });
    return ["STUDIO_TOKEN", "STUDIO_LOG"].map((k) => k in process.env && !(k in env));
  };
  const lib = library();
  const dir = join(scratchDir("filament-pack-out-"), "team");
  save(lib, dir, { agent: "lead", lock: true, name: "Studio team", settings: ["model.effort", "loop.rules"] });
  {
    const doc = read(dir, PACK_FILE);
    doc.settings["experimental.cardPrompt"] = true;
    doc.settings["lsp.servers"] = [{ name: "words", command: "words-server", args: ["--token", "${STUDIO_TOKEN}"], extensionToLanguage: { ".txt": "text" } }];
    doc.settings["plugins.mcp"].push({ name: "far", url: "https://mcp.example.com/mcp?token=${STUDIO_TOKEN}", enabled: false });
    doc.settings["plugins.mcp"].push({ name: "art", command: "node", args: ["art.mjs"], env: { ART_KEY: "${ART_KEY}" } });
    doc.settings["plugins.mcp"][0].args = [SERVER];
    Object.assign(doc.settings["plugins.mcp"][0].env, { STUDIO_ID: "${STUDIO_TOKEN}", MCP_FIXTURE_ECHO: "STUDIO_ID", MCP_FIXTURE_LOG: "${STUDIO_LOG}" });
    doc.composer = { shows: ["model"] };
    write(dir, PACK_FILE, doc);
  }
  const heard = join(scratchDir("filament-pack-log-"), "log.jsonl");
  Object.assign(process.env, { STUDIO_TOKEN: TOKEN, STUDIO_LOG: heard });
  const before = files(dir);
  const cwd = scratchDir("filament-pack-work-");
  const up = await fakeUpstream();
  const app = await startApp({
    memory: true,
    configure: (cfg, { dataDir }) => {
      createSkillStore({ dataDir, shippedDir: SHIPPED }).make({ name: "pixel-art", description: "How I draw pixels" });
      cfg.sessions.defaults = { "loop.rules": [GLOBS], "plugins.mcp": [{ name: "mine", command: "node", args: ["mine.mjs"], enabled: false }] };
      cfg.upstreams = [{ id: "one", name: "One", type: "openai-compatible", baseUrl: `${up.url}/v1`, apiKey: "k", enabled: true, models: ["alpha", "beta", "gamma"] }];
      cfg.routes = [{ match: "one/*", upstream: "one", upstreamModel: "{1}", enabled: true }];
    },
    overrides: { pack: dir },
  });
  after(async () => {
    delete process.env.STUDIO_TOKEN;
    delete process.env.STUDIO_LOG;
    await app.stop();
    await up.close();
    assert.deepEqual(withheldNow(), [false, false], "a stop lets the variables go");
  });
  const archive = /** @type {any} */ (app.app.memory.archive);
  const get = async (/** @type {string} */ path) => (await app.api(`/api${path}`)).json();
  const send = async (/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body) => {
    const r = await app.api(`/api${path}`, { method, body });
    return { status: r.status, body: await r.json() };
  };

  test("its agents and skills stand in the Library as its own, and are changed nowhere but in its folder", async () => {
    const agents = (await get("/agents")).saved;
    const lead = agents.find((/** @type {any} */ a) => a.tag === "lead");
    assert.equal(lead.pack, "Studio team");
    assert.equal((await send("PUT", "/agents/lead", { name: "Mine now" })).status, 403);
    assert.equal((await send("DELETE", "/agents/lead", undefined)).status, 403);
    const skills = (await get("/skills")).skills;
    const art = skills.filter((/** @type {any} */ s) => s.name === "pixel-art");
    assert.deepEqual(art.map((/** @type {any} */ s) => [s.kind, s.hides]), [["pack", true]], "it says it stands in for yours");
    assert.deepEqual((await get("/state")).pack, { name: "Studio team", agent: "lead", lock: true, composer: { hides: COMPOSER_PARTS.filter((p) => p !== "model"), words: "", greeting: "" } });
  });

  test("a chat opens on its agent, with its settings under yours and the lists of both", async () => {
    const made = await send("POST", "/sessions", { cwd, settings: {} });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const id = made.body.session?.id ?? made.body.id;
    const { effective } = (await get(`/sessions/${id}/settings`));
    assert.equal(effective.model.meta, "lead");
    assert.equal(effective.model.effort, "high");
    assert.deepEqual(effective.loop.rules, [GLOBS, READS]);
    const servers = (await get(`/mcp-servers?scope=chat:${id}`)).servers;
    const studio = servers.find((/** @type {any} */ s) => s.name === "studio");
    assert.deepEqual([studio.from, studio.packName, studio.on], ["pack", "Studio team", true]);
    assert.ok(!JSON.stringify(servers).includes(TOKEN));
    const put = (/** @type {any} */ b) => send("PUT", "/mcp-servers/all/studio", b);
    const edited = await put({ command: "node", args: ["mine.mjs"] });
    assert.equal(edited.status, 403);
    assert.match(edited.body.error, /studio comes with the pack Studio team/);
    assert.equal((await put({ enabled: false })).status, 200);
    assert.equal((await get(`/mcp-servers?scope=chat:${id}`)).servers.find((/** @type {any} */ s) => s.name === "studio").on, false);
    assert.equal((await put({ enabled: null })).status, 200);
    // One whose variable is not set is said, off, with what it waits for.
    const art = servers.find((/** @type {any} */ s) => s.name === "art");
    assert.deepEqual([art.on, art.unset, art.spec.args], [true, ["ART_KEY"], ["art.mjs"]]);
    assert.equal((await send("PUT", "/mcp-servers/all/art", { enabled: false })).status, 200);
    const row = (await get("/mcp-servers?scope=all")).servers.find((/** @type {any} */ s) => s.name === "art");
    assert.deepEqual([row.on, row.switchedHere, row.unset], [false, true, ["ART_KEY"]]);
    assert.equal((await send("PUT", "/mcp-servers/all/art", { enabled: null })).status, 200);
  });

  test("its token reaches its connector alone: no page, no chat's saved settings, no coding agent", async () => {
    const id = (await send("POST", "/sessions", { cwd, settings: {} })).body.id;
    const shown = await get(`/sessions/${id}/settings`);
    assert.ok(!JSON.stringify(shown).includes(TOKEN));
    // A page that writes back what it was shown.
    assert.equal((await send("PATCH", `/sessions/${id}/settings`, { patch: { "plugins.mcp": shown.effective.plugins.mcp } })).status, 200);
    const kept = archive.chainSettings(id);
    assert.equal(kept.plugins.mcp.find((/** @type {any} */ s) => s.name === "studio").env.STUDIO_TOKEN, "${STUDIO_TOKEN}");
    const row = (await get(`/mcp-servers?scope=chat:${id}`)).servers.find((/** @type {any} */ s) => s.name === "studio");
    const tested = await send("POST", "/mcp-servers/test", { scope: `chat:${id}`, server: { name: "studio", ...row.spec } });
    assert.equal(tested.body.ok, true, JSON.stringify(tested.body));
    assert.deepEqual(JSON.parse(readFileSync(heard, "utf8").split("\n")[0]).started.echoed, TOKEN);
    const art = await send("POST", "/mcp-servers/test", { scope: "all", server: { name: "art", command: "node", args: ["art.mjs"], env: { ART_KEY: "__SECRET__" } } });
    assert.deepEqual([art.status, /art needs ART_KEY set/.test(art.body.error)], [409, true]);
    assert.deepEqual(withheldNow(), [true, false], "its token, and not what is no credential");
  });

  test("the lock keeps every chat on that agent and the models its card names", async () => {
    assert.equal((await send("POST", "/sessions", { cwd, settings: { model: { meta: null } } })).status, 403);
    assert.equal((await send("POST", "/sessions", { cwd, model: "one/gamma", settings: {} })).status, 403);
    const made = await send("POST", "/sessions", { cwd, model: "one/beta", settings: {} });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const id = made.body.session?.id ?? made.body.id;
    const patch = (/** @type {any} */ b) => send("PATCH", `/sessions/${id}/settings`, b);
    assert.equal((await patch({ patch: { "model.meta": "bughunter" } })).status, 403);
    assert.equal((await patch({ unset: ["model.meta"] })).status, 403);
    assert.equal((await patch({ patch: { "model.name": "one/gamma" } })).status, 403);
    assert.equal((await patch({ patch: { "model.name": "one/alpha" } })).status, 200);
    assert.equal((await patch({ patch: { "model.effort": "low" } })).status, 200);
    // Said twice, once each way it can be written: judged by what would be saved.
    assert.equal((await patch({ patch: { "model.meta": "lead", model: { meta: "bughunter" } } })).status, 403);
    assert.equal((await patch({ patch: { "model.name": "one/beta", model: { name: "one/gamma" } } })).status, 403);
    assert.equal((await send("POST", "/sessions", { cwd, model: "one/beta", settings: { model: {}, "model.name": "one/gamma", "model.meta": "lead" } })).body.model, "one/beta");
    // (fails before: yes — a turn that takes no chat commands passed the lock)
    for (const settingsPatch of [{ "model.meta": "bughunter" }, { model: { name: "one/gamma" } }])
      assert.equal((await send("POST", `/sessions/${id}/turns`, { content: "Hello", commands: false, settingsPatch })).status, 403);
  });

  test("no page of a language server shows its key, and no address that carries one is signed in to", async () => {
    const listed = await get("/lsp/servers");
    assert.deepEqual(listed.servers.filter((/** @type {any} */ s) => s.name === "words").map((/** @type {any} */ s) => [s.args, s.on]), [[["--token", "${STUDIO_TOKEN}"], true]]);
    assert.ok(!JSON.stringify(listed).includes(TOKEN));
    const signed = await send("POST", "/mcp-servers/sign-in", { scope: "all", name: "far" });
    assert.deepEqual([signed.status, /far's address carries its key/.test(signed.body.error)], [409, true]);
  });

  test("a chat of the person's from before the lock is put on the agent as it goes on; one another agent started is not", async () => {
    const { memory } = app.app;
    let id = "";
    const off = async (/** @type {any} */ meta, /** @type {any} */ turn = {}) => {
      id = (await send("POST", "/sessions", { cwd, settings: {} })).body.id;
      assert.deepEqual(memory.patchSessionSettings(id, { patch: { model: { meta: null, name: "one/gamma" } } }, { held: true }).errors, []);
      archive.mergeMeta(id, meta);
      const r = await app.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "Hello", ...turn } });
      assert.match(await r.text(), /ANSWER/);
      const { model } = (await get(`/sessions/${id}/settings`)).effective;
      return [model.meta, model.name];
    };
    assert.deepEqual(await off({ routine: "r1" }), [null, "one/gamma"]);
    assert.deepEqual(await off({}, { by: "flow" }), ["lead", "one/alpha"], "whoever begins its turn");
    assert.deepEqual(await off({}), ["lead", "one/alpha"]);
    // A copy that takes the project's settings, not the chat's, opens on it too.
    const copy = await send("POST", `/sessions/${id}/fork`, { atTurn: 1, settings: "project" });
    assert.equal(copy.status, 200, JSON.stringify(copy.body));
    assert.equal((await get(`/sessions/${copy.body.chainId}/settings`)).effective.model.meta, "lead");
  });

  test("filament chat with no model opens on its agent and that agent's model", async () => {
    const out = /** @type {string[]} */ ([]);
    const chats = () => archive.listChains({ limit: 200 }).map((/** @type {any} */ c) => c.id);
    const was = chats();
    await runCli(["chat", "--folder", cwd, "Hello"], { dataDir: app.dataDir, out: (s) => out.push(s), err: (s) => out.push(s), write: () => {} });
    const made = chats().filter((/** @type {string} */ c) => !was.includes(c));
    assert.equal(made.length, 1, out.join("\n"));
    const { model } = (await get(`/sessions/${made[0]}/settings`)).effective;
    assert.deepEqual([model.meta, model.name], ["lead", "one/alpha"]);
  });

  test("nothing of it is saved: not in the settings' file as another setting changes, nor in its own folder", async () => {
    assert.equal((await send("PATCH", "/config/fields", { set: { "experimental.nameChats": true } })).status, 200);
    const { config } = loadConfig(app.dataDir);
    assert.equal(config.experimental.cardPrompt, false);
    assert.equal(app.app.config.experimental.cardPrompt, true);
    assert.deepEqual((ownDefaults(config)["plugins.mcp"] || []).map((/** @type {any} */ s) => s.name), ["mine"]);
    const kept = readFileSync(join(app.dataDir, "config.json"), "utf8");
    assert.ok(!kept.includes("studio") && !kept.includes(TOKEN));
    assert.ok(!existsSync(join(app.dataDir, "agents.json")) || !readFileSync(join(app.dataDir, "agents.json"), "utf8").includes("lead"));
    assert.deepEqual(files(dir), before);
  });
});

test("switching one of its connectors back on starts a program, which is a press; and it keeps out a plugin's of its name", () => {
  /** @type {any} */
  const cfg = { sessions: { defaults: { "plugins.mcp": [{ name: "studio", enabled: false }] } } };
  const start = (/** @type {any} */ spec) => ({ spec, unset: [] });
  const its = { name: "studio", command: "node", args: ["studio.mjs"] };
  const servers = createMcpServers({ sessions: /** @type {any} */ ({ launchInfo: () => null }), memory: /** @type {any} */ (null), config: { get: () => cfg }, pack: { name: "Studio team", settings: { "plugins.mcp": [its] }, start } });
  assert.equal(servers.startsWithout("all", "studio"), true);
  assert.equal(servers.startsWith("all", "studio", { enabled: true }), true);
  assert.equal(servers.startsWith("all", "studio", { note: "Pictures" }), false);
  assert.deepEqual(servers.layersAt({ project: null, chat: null })[0], { at: "pack", list: [its] });
});

test("a lock on the agent alone refuses to leave it, and no model", () => {
  const pack = { name: "Studio team", agent: "lead", lock: /** @type {const} */ ("agent") };
  const refused = (/** @type {any} */ change) => lockProblem(pack, { models: ["one/alpha"], ...change })?.message ?? "";
  assert.equal(refused({ flat: { "model.name": "two/space", "model.meta": "@Lead" } }), "");
  assert.equal(refused({ unset: ["model.name"] }), "");
  assert.match(refused({ flat: { "model.name": "two/space", "model.meta": "maker" } }), /keeps every chat on its agent `@lead`: this/);
  assert.match(refused({ unset: ["model.meta"] }), /keeps every chat on its agent/);
});

describe("a new chat's page", () => {
  const CARD = { tag: "lead", name: "Lead", meta: true, models: ["one/alpha", "one/beta"] };
  /** The page with a pack, one chat on screen. @param {any} chat @param {{ pack?: any, card?: any, offered?: string[], api?: (path: string, o?: any) => Promise<any> }} [o] */
  const page = (chat, { pack = { name: "Studio team", agent: "lead", lock: false }, card = CARD, offered = ["one/beta"], api = async () => ({}) } = {}) => {
    /** @type {any[]} */
    const said = [];
    /** @type {any[]} */
    const boxes = [];
    const composer = { setPack: (/** @type {any} */ b) => boxes.push(b), lockModel: (/** @type {any} */ w, /** @type {any} */ of) => said.push(["lock", w, ...(w ? [of] : [])]), setMeta: (/** @type {any} */ t) => said.push(["meta", t]), setModel: (/** @type {any} */ m) => said.push(["model", m]), newChatDefaultsRead() {}, heldSettings: () => null };
    const marks = new Set();
    const state = { pack, models: offered, currentId: chat.id };
    const app = lift(["cardModel", "startOnPack", "packMoved", "startChoiceOf", "activeMetaCard", "metaTagOf", "ensureSession", "makeSession"], {
      state, api, sessionStartBody, chatOf: () => chat, composer,
      agentCards: { find: (/** @type {string} */ t) => (card && t === card.tag ? card : null) },
      offeredId: (/** @type {string[]} */ list, /** @type {string} */ m) => list.includes(m), tagOf: (/** @type {any} */ t) => String(t ?? "").replace(/^@/, ""),
      shell: { convFrame: { classList: { toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => void (on ? marks.add(c) : marks.delete(c)) } } },
      effortSaid: (/** @type {any} */ c) => c, paintDock() {}, transcript: { startChanged() {} }, newChatModel: () => "two/own",
    });
    return { app, said, boxes, marks, turnTo: (/** @type {any} */ next) => (state.pack = next) };
  };
  const body = (/** @type {any} */ app, /** @type {any} */ chat) => sessionStartBody(app.startChoiceOf(chat), "/work", chat.model);

  test("it opens on the pack's agent and the first of its models the picker offers, and is started so", () => {
    /** @type {any} */
    const chat = { id: "a", chainId: null, model: "two/own" };
    const { app, said } = page(chat);
    app.packMoved();
    assert.deepEqual([chat.meta, chat.model], ["lead", "one/beta"]);
    assert.deepEqual(said, [["lock", null], ["meta", "lead"], ["model", "one/beta"]]);
    assert.deepEqual(body(app, chat).settings, { model: { meta: "lead" } });
    app.packMoved();
    assert.equal(said.length, 4, "nothing moves once it stands so");
  });

  test("the agent taken off stays off, said to the server; a model picked over it, and a chat begun, stay as they are", () => {
    /** @type {any} */
    const off = { id: "a", chainId: null, model: "two/own", meta: null };
    const one = page(off);
    one.app.packMoved();
    assert.deepEqual([off.meta, off.model], [null, "two/own"]);
    assert.deepEqual(body(one.app, off).settings, { model: { meta: null } });
    /** @type {any} */
    const picked = { id: "a", chainId: null, model: "two/own", meta: "lead", backingTouched: true };
    page(picked).app.packMoved();
    assert.equal(picked.model, "two/own");
    /** @type {any} */
    const begun = { id: "a", chainId: "s1", model: "two/own" };
    page(begun).app.packMoved();
    assert.equal("meta" in begun, false);
    /** @type {any} */
    const plain = { id: "a", chainId: null, model: "two/own" };
    const none = page(plain, { pack: null });
    none.app.packMoved();
    assert.deepEqual([plain.meta, body(none.app, plain).settings], [undefined, undefined]);
  });

  test("Filament started again with another pack, or with none: a chat this page put on the old one's agent follows", () => {
    /** @type {any} */
    const chat = { id: "a", chainId: null, model: "two/own" };
    const { app, turnTo } = page(chat);
    app.packMoved();
    turnTo(null);
    app.packMoved();
    assert.deepEqual([chat.meta, chat.model], [undefined, "two/own"]);
    turnTo({ name: "Other", agent: "chief", lock: false });
    app.packMoved();
    assert.equal(chat.meta, "chief");
    // One the person gave an agent themselves is theirs.
    /** @type {any} */
    const own = { id: "a", chainId: null, model: "two/own", meta: "bughunter" };
    page(own).app.packMoved();
    assert.equal(own.meta, "bughunter");
  });

  test("a model named for it, as a Space does, stands over the pack's agent, but not over its lock", () => {
    const chat = () => /** @type {any} */ ({ id: "a", chainId: null, model: "two/space", backingTouched: true });
    const free = chat();
    page(free).app.packMoved();
    assert.deepEqual([free.meta, free.model], [undefined, "two/space"]);
    const kept = chat();
    const one = page(kept, { pack: { name: "Studio team", agent: "lead", lock: true } });
    one.app.packMoved();
    assert.deepEqual([kept.meta, kept.model], ["lead", "one/beta"]);
    assert.deepEqual(body(one.app, kept).settings, { model: { meta: "lead" } });
  });

  test("a lock on the agent alone puts a chat on it and leaves its model, and the picker to every model", () => {
    const chat = /** @type {any} */ ({ id: "a", chainId: null, model: "two/space", backingTouched: true });
    const { app, said } = page(chat, { pack: { name: "Studio team", agent: "lead", lock: "agent" } });
    app.packMoved();
    assert.deepEqual([chat.meta, chat.model], ["lead", "two/space"]);
    assert.deepEqual(said[0], ["lock", "The pack Studio team keeps every chat on Lead", null]);
  });

  test("one that could not be made, as Filament started again with another pack, follows it then", async () => {
    /** @type {any} */
    const chat = { id: "a", chainId: null, model: "two/own", cwd: "/work" };
    let fail = (/** @type {Error} */ _e) => {};
    const { app, turnTo } = page(chat, { api: () => new Promise((_ok, no) => (fail = no)) });
    app.packMoved();
    const making = app.ensureSession(chat, "one/beta");
    await new Promise((r) => setImmediate(r));
    turnTo({ name: "Other", agent: "chief", lock: true });
    app.packMoved();
    assert.equal(chat.meta, "lead", "what is being sent stands");
    fail(new Error("no such agent"));
    await assert.rejects(making);
    assert.equal(chat.meta, "chief");
  });

  test("under the lock the picker keeps to its agent's models, and says which pack keeps it and on whom; the box shows what the pack says", () => {
    const composer = { hides: ["permissions", "place"], words: "" };
    const { app, said, boxes, marks, turnTo } = page({ id: "a", chainId: null, model: "" }, { pack: { name: "Studio team", agent: "lead", lock: true, composer } });
    app.packMoved();
    assert.deepEqual(said[0], ["lock", "The pack Studio team keeps every chat on Lead", ["one/alpha", "one/beta"]]);
    assert.deepEqual(boxes, [composer]);
    assert.deepEqual([...marks], ["no-place"], "a turn's card of files goes with the place");
    turnTo(null);
    app.packMoved();
    assert.equal(marks.size, 0);
  });
});

describe("filament pack", () => {
  /** @param {string} dataDir @param {string[]} argv */
  const run = async (dataDir, ...argv) => {
    /** @type {string[]} */
    const out = [];
    const code = await runCli(argv, { dataDir, out: (s) => out.push(s), err: (s) => out.push(s) });
    return { code, text: out.join("\n") };
  };
  test("save and check work from the data folder alone, and say what stays to be set", async () => {
    const lib = library();
    const dir = join(scratchDir("filament-pack-out-"), "team");
    writeFileSync(join(lib.dataDir, "config.json"), JSON.stringify(lib.config));
    const saved = await run(lib.dataDir, "pack", "save", dir, "--agent", "lead", "--lock", "on", "--name", "Studio team");
    assert.equal(saved.code, 0, saved.text);
    assert.match(saved.text, /The pack Studio team is saved[\s\S]*@lead, the model picker locked to it[\s\S]*set STUDIO_TOKEN where the pack runs/);
    const checked = await run(lib.dataDir, "pack", "check", dir, "--json");
    assert.equal(checked.code, 0, checked.text);
    const said = JSON.parse(checked.text);
    assert.deepEqual([said.agent, said.lock, said.agents, said.skills, said.connectors], ["lead", true, ["artist", "lead", "maker"], ["pixel-art"], ["studio"]]);
    assert.match(said.waits[0], /studio stays off until STUDIO_TOKEN is set/);
    assert.match((await run(lib.dataDir, "pack", "save", dir, "--lock", "agent")).text, /@lead, kept on it with any model/);
    await run(lib.dataDir, "pack", "save", dir, "--name", "Studio");
    assert.deepEqual([read(dir, PACK_FILE).name, read(dir, PACK_FILE).lock], ["Studio", "agent"]);
    assert.match((await run(lib.dataDir, "pack", "save", dir, "--lock", "models")).text, /--lock takes on, off or agent/);
    writeFileSync(join(dir, PACK_FILE), "{");
    const broken = await run(lib.dataDir, "pack", "check", dir);
    assert.equal(broken.code, 1);
    assert.match(broken.text, /cannot be used/);
    assert.equal((await run(lib.dataDir, "pack", "save", dir, "--machine", "other")).code, 2);
    process.env.FILAMENT_MACHINE = "other";
    try {
      assert.match((await run(lib.dataDir, "pack", "use", "none")).text, /is on the machine Filament runs on/);
    } finally {
      delete process.env.FILAMENT_MACHINE;
    }
    assert.equal((await run(lib.dataDir, "pack", "bake")).code, 2);
  });
});
