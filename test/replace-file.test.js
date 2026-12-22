// @ts-check
// A state file's write: the finished file put in the old one's place, tried again while another program holds it; and a
// Space whose change the disk refuses, held and written once it can be.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replaceFileSync } from "../src/files/replace-file.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { createSpaceStore } from "../src/services/spaces.js";
import { createFlowStore } from "../src/services/flow-store.js";

const dir = mkdtempSync(join(tmpdir(), "filament-replace-"));
after(() => removeTreeSync(dir));
const held = () => Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });

test("a file held for a moment is replaced once it is free; one held for good, or refused for another reason, throws", { skip: process.platform !== "win32" && "only Windows refuses a held file" }, () => {
  let tries = 0;
  replaceFileSync("a", "b", () => {
    if (++tries < 4) throw held();
  });
  assert.equal(tries, 4);
  tries = 0;
  assert.throws(() => replaceFileSync("a", "b", () => { tries++; throw held(); }), /EPERM/);
  assert.equal(tries, 6);
  tries = 0;
  assert.throws(() => replaceFileSync("a", "b", () => { tries++; throw Object.assign(new Error("no such file"), { code: "ENOENT" }); }), /no such file/);
  assert.equal(tries, 1);
});

test("a Space's change the disk refuses stands, and is written once the disk takes it", () => {
  const at = join(dir, "spaces");
  /** @type {string[]} */
  const said = [];
  const store = createSpaceStore({ dir: at, log: (level, msg) => void said.push(`${level} ${msg}`) });
  store.addTask("p1", { title: "Kept" }, { kind: "you" });
  const file = join(at, "p1.json");
  const kept = readFileSync(file, "utf8");
  // A folder in the file's place: no write can replace it.
  removeTreeSync(file);
  mkdirSync(file);
  store.addTask("p1", { title: "Refused by the disk" }, { kind: "you" });
  assert.deepEqual(store.get("p1").tasks.map((t) => t.title), ["Kept", "Refused by the disk"]);
  assert.equal(said.filter((s) => s.startsWith("error") && s.includes("could not be written")).length, 1, said.join("\n"));
  rmdirSync(file);
  store.stop();
  assert.notEqual(readFileSync(file, "utf8"), kept);
  assert.deepEqual(createSpaceStore({ dir: at }).get("p1").tasks.map((t) => t.title), ["Kept", "Refused by the disk"]);
});

test("a chat's flows file that cannot be read is kept beside the new one", () => {
  const at = join(dir, "flows");
  mkdirSync(at);
  writeFileSync(join(at, "c1.json"), '{"version":1,"flows":[{"id":"f1"');
  const store = createFlowStore({ dir: at });
  assert.deepEqual(store.list("c1"), []);
  store.put("c1", /** @type {any} */ ({ id: "f2", steps: [], state: "draft" }));
  assert.ok(existsSync(join(at, "c1.json")) && readFileSync(join(at, "c1.json.broken"), "utf8").includes("f1"));
});
