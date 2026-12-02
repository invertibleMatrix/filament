// @ts-check
// The ACP agents' map of chats to sessions keeps a value its chats share once in its file (src/adapters/agents/acp/
// sessions.js `SHARED`): the commands an agent published and what its sessions were opened with, alike across an
// agent's sessions, were most of a 3.7 MB map of 83 chats, written whole at every save.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sessions from "../src/adapters/agents/acp/sessions.js";
import { removeDirs } from "./helpers/wait.js";

const { SessionMap, givenAgain } = sessions;
const HOUR = 3600_000;

/** An agent's commands as it publishes them, its own word in each (`mark`). @param {string} mark */
const commandsOf = (mark) => [
  { name: "review", description: `Review the change (${mark})`, hint: "" },
  { name: "compact", description: "Compact the conversation", hint: "what to keep" },
];
/** The agent's update that says them (ACP's shape). @param {string} sessionId @param {string} mark @returns {[string, any]} */
const commandsSaid = (sessionId, mark) => [
  sessionId,
  { sessionUpdate: "available_commands_update", availableCommands: commandsOf(mark).map(({ hint, ...c }) => ({ ...c, ...(hint ? { input: { hint } } : {}) })) },
];
/**
 * What a session of an agent was opened with, its own word in its settings (`mark`), Filament's server at the session's
 * own token, its hooks at that token too.
 * @param {string} mark @param {string} token
 */
const openedOf = (mark, token) => ({
  mcpServers: [{ type: "http", name: "filament", url: `http://127.0.0.1:20399/mcp/${token}`, headers: [] }],
  sessionMeta: { _meta: { claudeCode: { options: { settings: { attribution: { commit: "" }, permissions: { allow: [`Bash(${mark}:*)`] }, hooks: { PreToolUse: [{ hooks: [{ type: "http", url: `http://127.0.0.1:20399/mcp/${token}/hook` }] }] } } } } } },
  modelId: "m",
  full: true,
  can: { fork: true, reopen: true, reportsCompaction: true },
});
/**
 * A chat as the bridge holds it: the agent's commands and what its session was opened with, each an object of its own
 * as the bridge makes them for each session.
 * @param {number} i @param {string} agent @param {Record<string, any>} [more]
 */
const chat = (i, agent, more = {}) => ({
  sessionId: `s-${agent}-${i}`,
  procKey: `p-${agent}`,
  upstreamId: agent,
  cwd: tmpdir(),
  turns: 1 + i,
  lastUsed: Date.now(),
  idleMs: HOUR,
  title: `chat ${i}`,
  commands: commandsOf(`cmd-${agent}`),
  opened: openedOf(`opened-${agent}`, `tok${agent}${i}`.padEnd(24, "0")),
  mcpToken: `tok${agent}${i}`.padEnd(24, "0"),
  ...more,
});
/** How many times `word` stands in `text`. @param {string} text @param {string} word */
const count = (text, word) => text.split(word).length - 1;
/** A record as a JSON file holds it. @param {any} v */
const asJson = (v) => JSON.parse(JSON.stringify(v));
/** The map's records, without what a load gives each that the file does not keep (`procKey`). @param {Map<string, any>} map */
const records = (map) => Object.fromEntries([...map].map(([k, { procKey: _, ...c }]) => [k, c]));

describe("the ACP agents' session map keeps a value its chats share once", () => {
  // (fails before: yes — each chat's record held its agent's commands and its open whole: each word 20 times, not once)
  test("a map of many chats sharing an agent's commands and what its sessions were opened with writes each value once", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-map-shared-"));
    try {
      const stateFile = join(dir, "acp-sessions.json");
      const map = new SessionMap({ stateFile, log: () => {} });
      for (let i = 0; i < 20; i++) map.set(`chat-${i}`, chat(i, i % 2 ? "claude" : "agy"));
      await map.flush();
      const text = readFileSync(stateFile, "utf8");
      assert.equal(JSON.parse(text).version, 2);
      for (const word of ["cmd-claude", "cmd-agy", "opened-claude", "opened-agy"]) assert.equal(count(text, word), 1, `${word} once in the file`);
      assert.equal(count(text, "tok"), 0, "no token on disk");
      assert.equal(Object.keys(JSON.parse(text).conversations).length, 20, "every chat");
    } finally {
      await removeDirs(dir);
    }
  });

  // (fails before: yes — the records read back deep-equal, as version 1 kept each value in its record, but each record
  // read held a copy of its own of the agent's commands and of its open: 20 objects each, not one)
  test("records read back deep-equal to what was kept, those that hold the same value holding one object, and are saved again as they were", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-map-read-"));
    try {
      const stateFile = join(dir, "acp-sessions.json");
      const map = new SessionMap({ stateFile, log: () => {} });
      for (let i = 0; i < 6; i++) map.set(`chat-${i}`, chat(i, "claude"));
      // A session from before a compaction, which holds the same; a chat whose agent said no commands, and one never opened.
      map.set("compacted", chat(6, "claude", { basedOn: 4, before: chat(7, "claude", { commands: commandsOf("cmd-before") }) }));
      map.set("said-none", chat(8, "agy", { commands: null }));
      map.set("unopened", chat(9, "agy", { opened: undefined, commands: undefined }));
      map.unshown.set("ch_1", { input: 3 });
      const wanted = asJson(Object.fromEntries([...map].map(([k, c]) => [k, sessions.kept(c)])));
      await map.flush();
      const text = readFileSync(stateFile, "utf8");
      assert.deepEqual(sessions.keptConversations(JSON.parse(text)), wanted, "the file, read");

      const again = new SessionMap({ stateFile, log: () => {} });
      again.load();
      assert.deepEqual(records(again), wanted, "the map, loaded");
      assert.deepEqual(Object.fromEntries(again.unshown), { ch_1: { input: 3 } });
      const loaded = /** @type {any[]} */ ([...again.values()]);
      for (const c of loaded.slice(1, 6)) {
        assert.equal(c.commands, loaded[0].commands, "one object for the agent's commands");
        assert.equal(c.opened, loaded[0].opened, "one object for its open");
      }
      assert.equal(again.get("compacted").before.opened, loaded[0].opened, "the session from before holds it too");
      assert.equal(again.get("said-none").commands, null);
      assert.equal("commands" in again.get("unopened") || "opened" in again.get("unopened"), false);

      await again.flush();
      assert.equal(readFileSync(stateFile, "utf8"), text, "saved again as it was");
    } finally {
      await removeDirs(dir);
    }
  });

  // (fails before: yes — read, then saved as version 1, each value in its record)
  test("a version-1 file reads as it was kept, and saves as version 2", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-map-v1-"));
    try {
      const stateFile = join(dir, "acp-sessions.json");
      const old = new SessionMap({ log: () => {} });
      for (let i = 0; i < 4; i++) old.set(`chat-${i}`, chat(i, "claude", i === 3 ? { before: chat(9, "claude") } : {}));
      // The file as a build of version 1 wrote it: each record whole.
      const conversations = asJson(Object.fromEntries([...old].map(([k, c]) => [k, sessions.kept(c)])));
      writeFileSync(stateFile, JSON.stringify({ version: 1, conversations, unshown: { ch_1: { input: 3 } } }, null, 1));
      assert.equal(count(readFileSync(stateFile, "utf8"), "cmd-claude"), 5, "each record holds its agent's commands");

      const map = new SessionMap({ stateFile, log: () => {} });
      map.load();
      assert.deepEqual(records(map), conversations, "read as it was kept");
      assert.deepEqual(Object.fromEntries(map.unshown), { ch_1: { input: 3 } });
      await map.flush();
      const j = JSON.parse(readFileSync(stateFile, "utf8"));
      assert.equal(j.version, 2);
      assert.equal(count(readFileSync(stateFile, "utf8"), "cmd-claude"), 1, "the agent's commands once");
      assert.deepEqual(sessions.keptConversations(j), conversations, "the same records");
      assert.deepEqual(j.unshown, { ch_1: { input: 3 } });
    } finally {
      await removeDirs(dir);
    }
  });

  // (fails before: yes — the file had no table of values: version 1 kept each in its record)
  test("a value no conversation still names is gone after a save: its chat's, a value replaced, and one the file held for none", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-map-unnamed-"));
    try {
      const stateFile = join(dir, "acp-sessions.json");
      /** The values the file holds, and those its records name, the sessions from before included. */
      const keys = () => {
        const j = JSON.parse(readFileSync(stateFile, "utf8"));
        /** @type {Set<string>} */
        const named = new Set();
        /** @param {any} r */
        const names = (r) => {
          for (const k of Object.values(r?.shares || {})) named.add(String(k));
          if (r?.before) names(r.before);
        };
        for (const r of Object.values(j.conversations)) names(r);
        return { held: Object.keys(j.shared).sort(), named: [...named].sort() };
      };
      const map = new SessionMap({ stateFile, log: () => {} });
      map.set("a", chat(1, "claude"));
      map.set("b", chat(2, "agy"));
      await map.flush();
      assert.equal(keys().held.length, 4, "each agent's commands and open");
      map.delete("b");
      await map.flush();
      assert.equal(count(readFileSync(stateFile, "utf8"), "cmd-agy"), 0, "the chat let go: its agent's commands");
      assert.equal(count(readFileSync(stateFile, "utf8"), "opened-agy"), 0, "and its open");
      assert.deepEqual(keys().held, keys().named);

      // The agent says other commands for the session: the ones it replaced are not written again.
      map.absorbUpdate(...commandsSaid("s-claude-1", "cmd-newer"));
      await map.flush();
      assert.deepEqual([count(readFileSync(stateFile, "utf8"), "cmd-claude"), count(readFileSync(stateFile, "utf8"), "cmd-newer")], [0, 1]);
      assert.deepEqual(keys().held, keys().named);

      // A file that held a value no record names, as a hand or another build left it.
      const j = JSON.parse(readFileSync(stateFile, "utf8"));
      j.shared.stray = commandsOf("cmd-stray");
      writeFileSync(stateFile, JSON.stringify(j));
      const again = new SessionMap({ stateFile, log: () => {} });
      again.load();
      await again.flush();
      assert.equal(count(readFileSync(stateFile, "utf8"), "cmd-stray"), 0);
      assert.deepEqual(keys().held, keys().named);
    } finally {
      await removeDirs(dir);
    }
  });

  // (fails before: yes — the records read held no object in common, so the first check, that they do, failed; what it
  // guards is that a value is replaced whole: a write in place would change every chat that holds it, and the save,
  // which takes a value's text as it first made it, would not write it)
  test("chats read holding one value: one given another goes on with its own, the others with theirs, and the file holds both", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-map-apart-"));
    try {
      const stateFile = join(dir, "acp-sessions.json");
      const map = new SessionMap({ stateFile, log: () => {} });
      map.set("a", chat(1, "claude"));
      map.set("b", chat(2, "claude"));
      await map.flush();
      const again = new SessionMap({ stateFile, log: () => {} });
      again.load();
      const [a, b] = /** @type {any[]} */ ([again.get("a"), again.get("b")]);
      assert.equal(a.opened, b.opened, "one open read for both");
      const was = structuredClone(b.opened);
      // Opened again after the restart: a new token for Filament's server (`givenAgain`).
      givenAgain(a, []);
      assert.notEqual(a.opened, b.opened);
      assert.match(a.opened.mcpServers[0].url, /\/mcp\/[0-9a-f]{24}$/);
      assert.deepEqual(b.opened, was, "the other's open as it was read");
      again.absorbUpdate(...commandsSaid(a.sessionId, "cmd-a-alone"));
      assert.deepEqual(b.commands, commandsOf("cmd-claude"), "the other's commands as they were read");
      await again.flush();
      const read = sessions.keptConversations(JSON.parse(readFileSync(stateFile, "utf8")));
      assert.deepEqual([read.a.commands, read.b.commands], [commandsOf("cmd-a-alone"), commandsOf("cmd-claude")]);
      assert.deepEqual(read.b.opened, was);
      assert.equal(count(readFileSync(stateFile, "utf8"), "cmd-a-alone"), 1);
    } finally {
      await removeDirs(dir);
    }
  });

  // (fails before: yes — a value read from the file took a write in place: the push into the session's settings went
  // through, and the other chat, which holds the same object, was opened again with it)
  test("a value read from the file is frozen through: a write into a part of it throws, and the other chat's value is as it was; one given anew is frozen too, and leaves its giver's parts their own", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-map-frozen-"));
    try {
      const stateFile = join(dir, "acp-sessions.json");
      const map = new SessionMap({ stateFile, log: () => {} });
      map.set("a", chat(1, "claude"));
      map.set("b", chat(2, "claude"));
      const wanted = asJson(sessions.kept(map.get("b")));
      await map.flush();
      const again = new SessionMap({ stateFile, log: () => {} });
      again.load();
      const [a, b] = /** @type {any[]} */ ([again.get("a"), again.get("b")]);
      assert.equal(a.opened, b.opened, "one open read for both");
      assert.throws(() => a.opened.sessionMeta._meta.claudeCode.options.settings.permissions.allow.push("Bash(rm:*)"), TypeError);
      assert.throws(() => (a.opened.mcpServers[0].url = "http://127.0.0.1:1/mcp/"), TypeError);
      assert.throws(() => delete a.opened.sessionMeta._meta, TypeError);
      assert.throws(() => (a.commands[0].description = "changed"), TypeError);
      assert.deepEqual([b.opened, b.commands], [wanted.opened, wanted.commands], "the other chat's as it was kept");

      // Given anew: its own copy, frozen; the configuration's server it was given stays the configuration's to change.
      const configured = [{ name: "keys", command: "keys-mcp", args: [], env: [{ name: "API_TOKEN", value: "t" }] }];
      givenAgain(a, configured);
      assert.equal(Object.isFrozen(configured[0]) || Object.isFrozen(configured[0].env), false);
      assert.throws(() => a.opened.mcpServers[0].env.push({ name: "MORE", value: "x" }), TypeError);
      assert.deepEqual(b.opened, wanted.opened);
      again.absorbUpdate(...commandsSaid(a.sessionId, "cmd-a-alone"));
      assert.throws(() => a.commands.push({ name: "more", description: "", hint: "" }), TypeError, "the agent's word too");
    } finally {
      await removeDirs(dir);
    }
  });

  // (fails before: yes — there was no table to name a value in)
  test("a record that names a value the file lacks is read without it, and the log says so; a name of a field is a name", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-map-lacks-"));
    try {
      const stateFile = join(dir, "acp-sessions.json");
      const rec = { sessionId: "s-1", cwd: tmpdir(), turns: 1, lastUsed: Date.now(), idleMs: HOUR, upstreamId: "claude" };
      const file = { version: 2, shared: { k1: commandsOf("cmd-held") }, conversations: { a: { ...rec, shares: { commands: "k1", opened: "gone" } }, b: { ...rec, sessionId: "s-2", shares: JSON.parse('{"__proto__":"k1"}') } } };
      writeFileSync(stateFile, JSON.stringify(file));
      /** @type {string[]} */
      const warned = [];
      const map = new SessionMap({ stateFile, log: (level, msg) => void (level === "warn" && warned.push(msg)) });
      map.load();
      const a = /** @type {any} */ (map.get("a"));
      assert.deepEqual([a.commands, "opened" in a], [commandsOf("cmd-held"), false]);
      assert.equal(warned.length, 1, warned.join("\n"));
      assert.match(warned[0], /lacks 1 value\(s\) its chats name \(opened gone\)/);
      const b = /** @type {any} */ (map.get("b"));
      assert.equal(Object.getPrototypeOf(b), Object.prototype, "no record's part");
      assert.deepEqual(Object.getOwnPropertyDescriptor(b, "__proto__")?.value, commandsOf("cmd-held"));
    } finally {
      await removeDirs(dir);
    }
  });
});
