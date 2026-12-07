// @ts-check
// Teams became orchestrators (the plan's p8), as a start of Filament runs the move (server.js with app/teams-moved.js):
// what Teams left read before the card store's first save drops what was set on the shipped leads, your teams made
// orchestrator cards once the plugins' agents reach the card store, the chats once the archive is open, and the left
// bar's card handed its lines through the configuration. A second start moves nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startApp } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";
import { TEAMS_MOVED_FILE } from "../src/app/teams-moved.js";

// (fails before: yes — the server read teams.json into a team store and moved nothing)
test("a start moves your teams onto orchestrators, keeps what was set on a lead, and hands the left bar its lines once", async () => {
  const dataDir = scratchDir("filament-teams-moved-");
  writeFileSync(join(dataDir, "teams.json"), JSON.stringify({ version: 2, teams: { docs: { name: "Docs crew", lead: "builder", members: [{ tag: "reviewer", line: "Review the docs." }] } } }));
  writeFileSync(join(dataDir, "agents.json"), JSON.stringify({ version: 1, agents: {}, shipped: { huntlead: { thinks: "Hunt my way." } } }));
  const first = await startApp({ dataDir, memory: true, keep: true });
  /** @type {any} */
  let lines;
  try {
    const listed = await (await first.api("/api/agents")).json();
    const docs = (listed.saved || []).find((/** @type {any} */ c) => c.tag === "docs");
    assert.deepEqual([docs?.meta, docs?.name, docs?.workers?.ask], [true, "Docs crew", ["reviewer"]], "your team, an orchestrator of yours");
    const hunters = (listed.saved || []).find((/** @type {any} */ c) => c.tag === "bughunters");
    assert.equal(hunters?.meta, true, "the words set in place on BugHunters' lead, kept before the store's first save, an orchestrator of their own");
    assert.match(String(hunters?.thinks), /^Hunt my way\./);
    assert.ok(![...(listed.shipped || []), ...(listed.saved || [])].some((/** @type {any} */ c) => c.tag === "buildlead" || c.tag === "huntlead"), "the shipped leads are gone");
    assert.deepEqual(JSON.parse(readFileSync(join(dataDir, "agents.json"), "utf8")).shipped?.huntlead, { thinks: "Hunt my way." }, "the store writes what was set on them back as it read it");
    lines = (await (await first.api("/api/state")).json()).config?.ui?.notices?.teamsMoved;
    assert.ok(Array.isArray(lines) && lines.some((/** @type {string} */ l) => /Docs crew is now the orchestrator @docs/.test(l)), JSON.stringify(lines));
    assert.equal(JSON.parse(readFileSync(join(dataDir, TEAMS_MOVED_FILE), "utf8")).noticed, true);
  } finally {
    await first.stop();
  }
  // Don't show again, then a second start: nothing moves again, and the card stays let go.
  const second = await startApp({ dataDir, memory: true, configure: (cfg) => void (cfg.ui = { ...cfg.ui, notices: { ...cfg.ui?.notices, teamsMoved: [] } }) });
  try {
    const listed = await (await second.api("/api/agents")).json();
    assert.equal((listed.saved || []).filter((/** @type {any} */ c) => c.tag.startsWith("docs")).length, 1, "no second card");
    assert.deepEqual((await (await second.api("/api/state")).json()).config?.ui?.notices?.teamsMoved, [], "handed once");
  } finally {
    await second.stop();
  }
});
