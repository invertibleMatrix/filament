// @ts-check
// What goes from the person's CODEX_HOME to the folder Filament's Codex runs in (files/codex-home.js; the owner's of
// 12-27: one Codex, whose threads don't show in the Codex app, and "so their running threads don't break after
// updating"): a thread's rollout as it is next opened, with those it was forked from, and what the person set Codex up
// with, at each start. Never a login.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { bringRollout, carryCodexHome, isAppsFolder, personalCodexHome, rolloutOf } from "../src/files/codex-home.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { scratchDir } from "./helpers/scratch.js";

/** Two CODEX_HOMEs: the person's and Filament's. */
const homes = () => {
  const root = scratchDir("filament-codex-home-");
  const from = join(root, "theirs"), home = join(root, "ours");
  mkdirSync(from);
  mkdirSync(home);
  return { from, home };
};
/** @param {string} dir @param {string} path @param {string} text */
const put = (dir, path, text) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
  return join(dir, path);
};
/** A thread's rollout, by the day it began. @param {string} id @param {string} [from]  the thread it was forked from */
const rollout = (id, from) => `${JSON.stringify({ type: "session_meta", payload: { id, ...(from ? { forked_from_id: from } : {}) } })}\n${JSON.stringify({ type: "event_msg", payload: { type: "user_message", message: `words of ${id}` } })}\n`;
const pathOf = (/** @type {string} */ id, day = "2026/12/20") => `sessions/${day}/rollout-${day.replaceAll("/", "-")}T10-00-00-${id}.jsonl`;

test("a thread goes on in another folder byte for byte, its age kept, the original as it was; brought once", async () => {
  const { from, home } = homes();
  const was = put(from, pathOf("t1"), rollout("t1"));
  utimesSync(was, new Date("2026-12-20T10:00:00Z"), new Date("2026-12-21T10:00:00Z"));
  assert.deepEqual(await bringRollout({ id: "t1", home, from: [from] }), ["t1"]);
  const now = join(home, pathOf("t1"));
  assert.equal(readFileSync(now, "utf8"), rollout("t1"));
  assert.equal(statSync(now).mtimeMs, statSync(was).mtimeMs);
  assert.equal(readFileSync(was, "utf8"), rollout("t1"));
  // It has gone on here, and in the app apart: neither is written over the other.
  appendFileSync(now, '{"type":"event_msg","payload":{"n":"ours"}}\n');
  appendFileSync(was, '{"type":"event_msg","payload":{"n":"theirs"}}\n');
  assert.deepEqual(await bringRollout({ id: "t1", home, from: [from] }), []);
  assert.match(readFileSync(now, "utf8"), /ours/);
  assert.doesNotMatch(readFileSync(now, "utf8"), /theirs/);
});

test("a fork brings the threads it was forked from, whose first turns it reads there", async () => {
  const { from, home } = homes();
  put(from, pathOf("root", "2026/11/02"), rollout("root"));
  put(from, pathOf("mid"), rollout("mid", "root"));
  put(from, pathOf("leaf"), rollout("leaf", "mid"));
  assert.deepEqual(await bringRollout({ id: "leaf", home, from: [from] }), ["leaf", "mid", "root"]);
  assert.ok(existsSync(join(home, pathOf("root", "2026/11/02"))));
  // One forked from a thread nobody holds any more comes alone, and a circle ends.
  put(from, pathOf("orphan"), rollout("orphan", "gone"));
  assert.deepEqual(await bringRollout({ id: "orphan", home, from: [from] }), ["orphan"]);
  put(from, pathOf("a"), rollout("a", "b"));
  put(from, pathOf("b"), rollout("b", "a"));
  assert.deepEqual(await bringRollout({ id: "a", home, from: [from] }), ["a", "b"]);
});

// (fails before: yes — the second read of 12-27: a chat and its fork opened at once copied the thread they share twice,
// the later copy over what the first had gone on to write)
test("a thread asked for twice at once is copied once, and what it goes on to write stands", async () => {
  const { from, home } = homes();
  put(from, pathOf("first"), rollout("first"));
  put(from, pathOf("fork", "2026/12/21"), rollout("fork", "first"));
  const alone = bringRollout({ id: "first", home, from: [from] }).then(() => appendFileSync(join(home, pathOf("first")), "went on\n"));
  await Promise.all([alone, bringRollout({ id: "fork", home, from: [from] }), bringRollout({ id: "fork", home, from: [from] })]);
  assert.equal(readFileSync(join(home, pathOf("first")), "utf8"), `${rollout("first")}went on\n`);
  assert.equal(readFileSync(join(home, pathOf("fork", "2026/12/21")), "utf8"), rollout("fork", "first"));
});

test("the first folder that holds a thread gives it, one it archived too; none that does brings nothing", async () => {
  const { from, home } = homes();
  const workers = join(dirname(from), "workers");
  put(workers, pathOf("w1"), rollout("w1"));
  put(from, pathOf("w1"), `${rollout("w1")}{"later":true}\n`);
  assert.deepEqual(await bringRollout({ id: "w1", home, from: [workers, from] }), ["w1"]);
  assert.doesNotMatch(readFileSync(join(home, pathOf("w1")), "utf8"), /later/);
  put(from, "archived_sessions/rollout-2026-12-01T09-00-00-old.jsonl", rollout("old"));
  assert.deepEqual(await bringRollout({ id: "old", home, from: [workers, from] }), ["old"]);
  assert.ok(existsSync(join(home, "sessions/2026/12/01/rollout-2026-12-01T09-00-00-old.jsonl")), "filed by its day, as Codex files them");
  assert.deepEqual(await bringRollout({ id: "nobody", home, from: [workers, from, join(from, "no such folder")] }), []);
  // Its own folder is no source of its own.
  assert.deepEqual(await bringRollout({ id: "nobody", home, from: [home] }), []);
});

test("a line the app was still writing is left out of the copy", async () => {
  const { from, home } = homes();
  put(from, pathOf("t1"), `${rollout("t1")}{"type":"event_msg","payl`);
  await bringRollout({ id: "t1", home, from: [from] });
  assert.equal(readFileSync(join(home, pathOf("t1")), "utf8"), rollout("t1"));
  // Past the block read at a time, too.
  put(from, pathOf("t2"), `${rollout("t2")}${"x".repeat(200_000)}`);
  await bringRollout({ id: "t2", home, from: [from] });
  assert.equal(readFileSync(join(home, pathOf("t2")), "utf8"), rollout("t2"));
});

test("a rollout is found by its thread's id among the days", async () => {
  const { from } = homes();
  const at = put(from, pathOf("t1", "2026/03/04"), rollout("t1"));
  put(from, pathOf("t2"), rollout("t2"));
  assert.equal(await rolloutOf(join(from, "sessions"), "t1"), at);
  assert.equal(await rolloutOf(join(from, "sessions"), "t3"), null);
  assert.equal(await rolloutOf(join(from, "nowhere"), "t1"), null);
});

test("settings, instructions and hooks are copied, again where the person changed them, and go where they went; what Codex wrote stands meanwhile", () => {
  const { from, home } = homes();
  put(from, "config.toml", 'model = "gpt-5.5"\n');
  put(from, "AGENTS.md", "Be brief.\n");
  assert.deepEqual(carryCodexHome({ from, home }), { problems: [] });
  assert.equal(readFileSync(join(home, "config.toml"), "utf8"), 'model = "gpt-5.5"\n');
  assert.equal(readFileSync(join(home, "AGENTS.md"), "utf8"), "Be brief.\n");
  appendFileSync(join(home, "config.toml"), '[projects."/work"]\ntrust_level = "trusted"\n');
  carryCodexHome({ from, home });
  assert.match(readFileSync(join(home, "config.toml"), "utf8"), /trust_level/, "theirs unchanged: Codex's own words stand");
  put(from, "config.toml", 'model = "gpt-5.6"\n');
  carryCodexHome({ from, home });
  assert.equal(readFileSync(join(home, "config.toml"), "utf8"), 'model = "gpt-5.6"\n');
  unlinkSync(join(from, "AGENTS.md"));
  carryCodexHome({ from, home });
  assert.ok(!existsSync(join(home, "AGENTS.md")));
});

test("the login never goes along, nor Codex's threads, logs and memories", () => {
  const { from, home } = homes();
  for (const f of ["auth.json", "history.jsonl", "state_5.sqlite", "log/codex.log", "memories/a.md", ".credentials.json", pathOf("t1")]) put(from, f, "theirs");
  put(from, "config.toml", "");
  carryCodexHome({ from, home });
  for (const f of ["auth.json", "history.jsonl", "state_5.sqlite", "log", "memories", ".credentials.json", "sessions"]) assert.ok(!existsSync(join(home, f)), f);
});

test("skills and plugins are linked, prompts copied: one of Filament's folder's own stands, a link to one that went goes", () => {
  const { from, home } = homes();
  put(from, "skills/mine/SKILL.md", "v1");
  put(from, "skills/.system/builtin/SKILL.md", "Codex's own");
  put(from, "skills/both/SKILL.md", "theirs");
  put(home, "skills/both/SKILL.md", "ours");
  put(from, "prompts/review.md", "Review it.");
  put(from, "plugins/cache/shop/tool/plugin.json", "{}");
  assert.deepEqual(carryCodexHome({ from, home }), { problems: [] });
  assert.ok(lstatSync(join(home, "skills/mine")).isSymbolicLink());
  put(from, "skills/mine/SKILL.md", "v2");
  assert.equal(readFileSync(join(home, "skills/mine/SKILL.md"), "utf8"), "v2", "a change there is a change here");
  assert.equal(readFileSync(join(home, "skills/both/SKILL.md"), "utf8"), "ours");
  assert.ok(!existsSync(join(home, "skills/.system")), "Codex writes its own there itself");
  assert.equal(readFileSync(join(home, "prompts/review.md"), "utf8"), "Review it.");
  assert.ok(existsSync(join(home, "plugins/cache/shop/tool/plugin.json")));
  removeTreeSync(join(from, "skills/mine"));
  unlinkSync(join(from, "prompts/review.md"));
  assert.deepEqual(carryCodexHome({ from, home }), { problems: [] });
  assert.ok(!linkThere(join(home, "skills/mine")));
  assert.ok(!existsSync(join(home, "prompts/review.md")));
  assert.equal(readFileSync(join(home, "skills/both/SKILL.md"), "utf8"), "ours");
});
/** @param {string} path */
function linkThere(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

test("the trust given to one's own hooks names the copied file", () => {
  const { from, home } = homes();
  const quoted = (/** @type {string} */ s) => JSON.stringify(s);
  put(from, "hooks.json", "{}");
  put(from, "config.toml", `[hooks.state.${quoted(`${join(from, "hooks.json")}:stop:0:0`)}]\ntrusted_hash = "sha256:1"\n[projects.${quoted(from)}]\ntrust_level = "trusted"\n`);
  carryCodexHome({ from, home });
  const text = readFileSync(join(home, "config.toml"), "utf8");
  assert.ok(text.includes(`[hooks.state.${quoted(`${join(home, "hooks.json")}:stop:0:0`)}]`), text);
  assert.ok(text.includes(`[projects.${quoted(from)}]`), "a project of theirs keeps its path");
});

// (fails before: yes — the second read of 12-27, tried on Codex itself: it does not start where a file its config names is
// missing, and a login kept in a file reads as signed out once the config looks in the keyring alone)
test("the config names the person's own files whole, and looks for logins where this folder's is", () => {
  const { from, home } = homes();
  put(from, "words/mine.md", "Be brief.");
  const config = (/** @type {string} */ store) => `cli_auth_credentials_store = "keyring"\nmodel_instructions_file = "words/mine.md"\nmodel_catalog_json = 'none.json'\n`.replace('"keyring"', store);
  const mine = JSON.stringify(join(from, "words/mine.md"));
  const carried = () => {
    assert.deepEqual(carryCodexHome({ from, home }).problems, []);
    return readFileSync(join(home, "config.toml"), "utf8");
  };
  put(from, "config.toml", config('"keyring"'));
  assert.equal(carried(), config('"keyring"').replace('"words/mine.md"', () => mine), "signed in with it: its login is where it looks");
  put(home, "auth.json", "{}");
  put(from, "config.toml", `${config('"keyring"')}# changed\n`);
  assert.equal(carried(), `${config('"auto"').replace('"words/mine.md"', () => mine)}# changed\n`);
  put(from, "config.toml", config('"file"'));
  assert.equal(carried(), config('"file"').replace('"words/mine.md"', () => mine));
});

test("a folder carried onto itself is left alone; one file that can't be carried is said and the rest go", () => {
  const { from, home } = homes();
  put(from, "AGENTS.md", "Be brief.");
  assert.deepEqual(carryCodexHome({ from, home: from }), { problems: [] });
  assert.ok(!existsSync(join(from, "filament-carried.json")));
  mkdirSync(join(from, "config.toml"));
  const { problems } = carryCodexHome({ from, home });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^config\.toml: /);
  assert.equal(readFileSync(join(home, "AGENTS.md"), "utf8"), "Be brief.");
});

test("the person's folder is the one their variable names, else .codex in their home", () => {
  assert.equal(personalCodexHome({ CODEX_HOME: " D:/codex " }), "D:/codex");
  assert.match(personalCodexHome({}), /[\\/]\.codex$/);
});
