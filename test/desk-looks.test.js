// @ts-check
// Another machine's chats over the app's own restart (the owner's of 12-28: "I just want to use my laptop to access all
// my machines"): one that is off as the app starts stands in the left bar as it last stood, greyed; one removed,
// disconnected or that signed this window out is on this computer's disk no more.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDeskLooks } from "../desktop/lib/desk-looks.js";
import { awayWords, readDesk } from "../src/ui/harness/lib/desk.js";
import { scratchDir } from "./helpers/scratch.js";

/** A look at a machine with one chat. @param {string} title */
const look = (title) => /** @type {any} */ ({ rows: { needs: [], works: [], done: [] }, recent: [{ chain: "c1", title, project: "shop", projectId: "p1", cwd: "/w/shop", when: 1_700_000_000_000, unread: false, pinned: false, threadOf: null, kind: "interactive" }], projects: [{ id: "p1", name: "shop", cwd: "/w/shop", space: { open: 2, apps: [] } }], flags: ["marks-unread"] });

// (fails before: yes — the looks were in memory alone: a machine off as the app started had no rows)
test("a machine off as the app starts again stands with its chats as they last stood, and says so", () => {
  const file = join(scratchDir("desk-looks-"), "desktop", "desk-looks.json");
  const first = createDeskLooks({ file });
  assert.equal(first.get("m-mac"), undefined);
  first.set("m-mac", look("Port the shaders"));
  assert.ok(!existsSync(file), "written once it rests, not at every look");
  first.flush();
  const had = createDeskLooks({ file }).get("m-mac");
  assert.deepEqual(had, look("Port the shaders"));
  // As the page reads it, before that machine was ever reached.
  const desk = readDesk({ here: { id: "local" }, machines: [{ id: "m-mac", name: "Mac", status: "offline", refused: false, color: "teal", icon: "laptop", ...had }] });
  assert.equal(desk?.machines[0].recent[0].title, "Port the shaders");
  assert.deepEqual(desk?.machines[0].projects.map((p) => [p.id, p.cwd, p.space?.open]), [["p1", "/w/shop", 2]]);
  assert.equal(awayWords(/** @type {any} */ (desk?.machines[0])), "Mac is offline: its chats as they last stood");
});

test("a look that moved is written by itself, and one that did not is not written again", async () => {
  const file = join(scratchDir("desk-looks-"), "desk-looks.json");
  const looks = createDeskLooks({ file, writeMs: 5 });
  looks.set("m-mac", look("Port the shaders"));
  for (let i = 0; i < 200 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(JSON.parse(readFileSync(file, "utf8"))["m-mac"].recent[0].title, "Port the shaders");
  writeFileSync(file, "untouched");
  looks.set("m-mac", look("Port the shaders"));
  looks.flush();
  assert.equal(readFileSync(file, "utf8"), "untouched");
});

test("a machine kept no more leaves the file too", () => {
  const file = join(scratchDir("desk-looks-"), "desk-looks.json");
  const looks = createDeskLooks({ file });
  looks.set("m-mac", look("Port the shaders"));
  looks.set("m-pc", look("Bake the lights"));
  looks.flush();
  looks.only((id) => id === "m-pc");
  looks.flush();
  assert.ok(!readFileSync(file, "utf8").includes("shaders"));
  const after = createDeskLooks({ file });
  assert.deepEqual([after.get("m-mac"), !!after.get("m-pc")], [undefined, true]);
});

test("a file that is damaged, or a look in it that is none, costs only that", () => {
  const file = join(scratchDir("desk-looks-"), "desk-looks.json");
  for (const bad of ["{ half", "null", "[]", '"x"']) {
    writeFileSync(file, bad);
    assert.equal(createDeskLooks({ file }).get("m-mac"), undefined, bad);
  }
  writeFileSync(file, JSON.stringify({ "m-mac": { rows: null }, "m-lab": null, "m-pc": { ...look("Bake the lights"), projects: undefined } }));
  const looks = createDeskLooks({ file });
  assert.deepEqual([looks.get("m-mac"), looks.get("m-lab"), looks.get("m-pc")?.recent.length, looks.get("m-pc")?.projects], [undefined, undefined, 1, []], "one kept before projects were");
});
