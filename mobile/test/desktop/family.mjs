import { test } from "node:test";
import assert from "node:assert/strict";
import { all, bar, chat, deskOf, T, wordsOf } from "../../../test/helpers/desk-bar.js";
import fixture from "../fixtures/family.json" with { type: "json" };

// Desktop receives a stand-in on the lead's host and a separate record on the executing host.
function snapshot(host) {
  const project = { id: "app", name: "app", cwd: "/w/app", remoteKey: "github.com/o/app" };
  const base = {
    project: project.id,
    projectName: project.name,
    cwd: project.cwd,
    remoteKey: project.remoteKey,
    turns: 2,
  };
  const sessions = [];
  for (const { machineId, sessionId, parent, title, minutes } of fixture.chats) {
    if (machineId === host.id) {
      const origin = !parent
        ? {}
        : parent.machineId === host.id
          ? { threadOf: parent.sessionId }
          : { fromAgents: { machineId: parent.machineId, lead: { chat: parent.sessionId } } };
      sessions.push(chat(sessionId, title, minutes, { ...base, ...origin }));
    } else if (parent?.machineId === host.id) {
      const machine = fixture.machines.find((m) => m.id === machineId);
      sessions.push(
        chat("far-" + sessionId, "Stand-in", minutes + 5, {
          ...base,
          threadOf: parent.sessionId,
          there: { machine, chat: sessionId, state: "rests" },
        }),
      );
    }
  }
  sessions.sort((a, b) => b.lastAt - a.lastAt);
  return { sessions, projects: [{ ...project, last_seen: T }], runs: [] };
}

for (const here of fixture.machines) {
  test("mobile family order and executing machine on " + here.name, async () => {
    const others = fixture.machines.filter((m) => m !== here).map((m) => [m, snapshot(m)]);
    const { host } = await bar(snapshot(here), await deskOf(here, others));
    const rows = [];
    function collect(el, depth) {
      // A fold control counts finished threads but is not itself a conversation.
      if (el.classList?.contains("row-done")) return;
      if (el.classList?.contains("sess-row")) {
        const label = all(el, "row-on")[0]?.getAttribute("aria-label");
        const owner = label ? fixture.machines.find((m) => label === "on " + m.name) : here;
        rows.push([depth, wordsOf(el, "sess-title"), owner?.id]);
        return;
      }
      for (const child of el.children || [])
        collect(child, depth + (el.classList?.contains("row-threads") ? 1 : 0));
    }
    collect(host, 0);
    assert.deepEqual(rows, fixture.rows);
  });
}
