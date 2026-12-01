// @ts-check
// A team's "Open its chat" — its card on the Agents tab, its live board, its lead's row there, a flow's team, an
// envelope's Open —, its Resume… and "Open the main chat" open that chat on its Chat tab, whatever tab it was left on:
// the press names a conversation, and the conversation is its Chat. A worker's row on the board opens the team's chat on
// its Agents tab, on that worker's thread. A row of the left bar keeps its own rule (left-bar-chat-tab.test.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// (fails before: yes — every press opened the chat on the tab it was left on, Agents once a worker's row had put it
// there; the page's wiring runs with its own document, so it is read from its source)
test("a team's Open, Resume and its main chat's open on Chat, even a chat left on Agents; a worker's row on Agents", () => {
  const src = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
  // The press names the tab, Chat unless it says otherwise; the open puts it there for a chat open already as for one
  // opened now, over the tab it was left on.
  assert.match(src, /function openBesideChat\(id, view = "chat"\) \{\n\s*const r = besideStore\.row\(id\);\n\s*return openSession\(\{ id, title: r\?\.title \|\| "", cwd: sessionChat\(\)\?\.cwd \|\| "" \}, \{ push: true, view \}\);\n\}/);
  assert.match(src, /if \(open\) \{\n\s*pushNextAddress = !!opts\.push;\n\s*selectChat\(open\.id, \{ view: opts\.view \}\);/);
  assert.match(src, /if \(opts\.view\) chat\.viewTab = opts\.view;/);
  assert.match(src, /viewTab: opts\.view \|\| was\?\.viewTab \|\| "chat",/);
  // Every press but a worker's leaves the tab to that default: an envelope's, the Agents tab's card and board, Resume…,
  // a flow's team.
  const presses = [...src.matchAll(/(function )?openBesideChat\(([^)]*)\)/g)].filter((m) => !m[1]).map((m) => m[2]);
  assert.deepEqual(presses.filter((a) => a !== "id"), ['tid, "side"'], "only a worker's row names another tab");
  assert.ok(presses.length >= 6, `the presses found: ${presses.join(" · ")}`);
  for (const press of [
    /chipActions\.openTeam = \(id\) => \{ void openBesideChat\(id\); \};/,
    /\n {2}open: \(id\) => \{ void openBesideChat\(id\); \},\n {2}main: \(\) => besideStore\.main\(\),/,
    /resume: \(id\) => \{ void openBesideChat\(id\)\.then\(/,
    /\n {4}open: \(id\) => \{ void openBesideChat\(id\); \},\n {4}here: /,
    /openTeam: \(id\) => \{ void openBesideChat\(id\); \},\n {2}openFlow: openFlowRow,/,
  ]) assert.match(src, press);
  // A worker's row: the team's chat on Agents, from the open itself — its address says so too —, then the worker.
  assert.match(src, /openWorker: \(tid, id\) => \{\n\s*void openBesideChat\(tid, "side"\)\.then\(\(c\) => \{\n\s*if \(!c \|\| chatOf\(state\.currentId\) !== c\) return;\n\s*views\.side\.open\(id\);\n\s*\}\);\n\s*\},/);
  // The team's own chat's way back to the chat it runs beside opens that one on Chat too.
  assert.match(src, /openMain: \(\) => \{\n\s*const id = besideStore\.main\(\);\n\s*if \(id\) void openSession\([^\n]*\{ push: true, view: "chat" \}\);/);
});
