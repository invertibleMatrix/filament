// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyTasks } from "../src/core/task-graph.js";
import { requestHistory } from "../src/app/agent/request-history.js";
import { signed, text, use, wireChat, ticks, plain } from "./helpers/loop-wire.js";

// The earlier turns and the current work each take enough of the line to require both writers.
// An old checklist entry and a new one deliberately disagree. Both spans also read the same file.
test("joint compaction brings back the current plan, graph and file once and keeps the reply to the previous turn", async () => {
  let phase = 1, round = 0;
  const plan = n => use("plan" + n, "plan", { items: [{ text: "Plan " + n, status: "doing" }] });
  const events = /** @type {any[]} */ ([]);
  await wireChat({
    strict: true,
    settings: { context: { compaction: { method: "summary", instantTokens: 0, writer: "session", mode: "auto", thresholdPercent: 50 } } },
    configure: cfg => { cfg.upstreams[0].pricing["brain-model"].contextTokens = 100000; },
    answer(body) {
      const last = JSON.stringify(body.messages.at(-1));
      if (/summarize only the completed turns|this turn has reached the compaction line/.test(last))
        return signed(body, text("<summary>Writer summary</summary>"));
      round++;
      if (phase === 1) return round === 1 ? signed(body, plan(1), use("initial")) : signed(body, text("x".repeat(20000) + " previous reply"));
      if (phase === 2 && round === 1) return signed(body, text("z".repeat(18000)), plan(2), use("again"));
      if (phase === 2 && round < 8 && !events.some(e => e.together)) return signed(body, text("z".repeat(18000)), use("next" + round, "read", { path: "missing.txt" }));
      return signed(body, text());
    },
  }, async chat => {
    const g = applyTasks(null, { action: "add", goal: "ship", tasks: [{ id: "t1", name: "lex" }] }, { at: 1 });
    assert.ok(g.ok);
    chat.archive.mergeMeta(chat.id, { graph: g.graph });
    const current = "alpha " + "word ".repeat(5100) + "on disk";
    const stop = chat.app.app.events.subscribe("*", (e, { topic }) => {
      if (topic.startsWith("run:") && e.type === "compacting") writeFileSync(join(chat.root, "a.txt"), current);
      if (topic.startsWith("run:") && e.type === "compaction") events.push(e);
    });
    try {
      await chat.send("read a.txt");
      phase = 2;
      round = 0;
      const after = await chat.send("go again");
      assert.equal(events.filter(e => e.together).length, 1);
      const packs = after.messages.flatMap(m => plain(m).content.map(b => b.text).filter(t => t?.startsWith("[Filament brought these back")));
      assert.equal(packs.length, 2);
      assert.match(packs[0], /<last-reply turn="1">[\s\S]*previous reply/);
      assert.deepEqual(packs.map(p => [p.includes('<file path="a.txt">'), p.includes("<plan>"), p.includes("<tasks>")]), [[false, false, false], [true, true, true]]);
      assert.match(packs[1], /<plan>\n- \[doing\] Plan 2/);
      assert.match(packs[1], /alpha/);
      assert.ok(packs[1].includes(current), "the file can use over 5K at a 50% line in a 100K window");
      const row = chat.app.app.usage.records.flatMap(r => r.promptRewrites || []).find(r => r.event === "rounds");
      assert.ok(row);
      const sent = ticks(chat).find(t => t.id === row.request).promptChecks.at(-1);
      assert.equal(row.changed, sent.changes.find(c => c.at.startsWith("messages.")).at);
      assert.match(row.changed, /^messages\.0\b/);
      phase = 3;
      writeFileSync(join(chat.root, "a.txt"), "later edit");
      await chat.send("continue");
      assert.deepEqual(ticks(chat).at(-1).promptChecks.at(-1).changes, [], "the saved attachment replays unchanged");
      await chat.restart();
      const restarted = await chat.send("once more");
      const wire = JSON.stringify(restarted.messages);
      assert.equal(wire.split(current).length, 2);
      const replayed = restarted.messages.flatMap(m => plain(m).content.map(b => b.text).filter(t => t?.startsWith("[Filament brought these back")));
      assert.deepEqual(replayed, packs, "a later edit can have its own notice, while both saved blocks replay byte for byte");
    } finally {
      stop();
    }
  });
});

for (const kind of ["rounds", "earlier", "together"]) test("a Responses " + kind + " compaction reports its first changed input without signed reasoning", () => {
  const history = requestHistory({ parent: {}, scope: { head: 0 } });
  const previous = ["first question", "first reply", "current question", "work", "result"];
  const next = kind === "rounds" ? [...previous.slice(0, 3), "progress"] : ["summary", "understood", "current question", "progress"];
  const draft = items => ({ messages: items.map((content, i) => ({ role: i % 2 ? "assistant" : "user", content })) });
  function send(id, items) {
    const body = draft(items);
    const sent = { input: [{ role: "developer", content: "instructions" }, ...body.messages] };
    history.sending(body)({ id }, sent, "responses", JSON.stringify(sent), body.messages.map((_, i) => i + 1));
    return history.accepted(id);
  }
  assert.deepEqual(send("before", previous), []);
  if (kind !== "earlier") history.omit(draft(next).messages, 3, "rounds");
  if (kind !== "rounds") {
    history.omit(draft(next).messages, 0, "compaction");
    history.prefixChanged("compaction", 1);
  }
  assert.deepEqual(send("after", next).map(r => [r.event, r.removed, r.changed]), [
    [kind === "earlier" ? "compaction" : "rounds", 0, kind === "rounds" ? "input.4.content.0" : "input.1.content.0"],
  ]);
  history.omit(draft(next).messages, 3, "rounds");
  assert.deepEqual(send("same", next), [], "no rewrite without a wire change");
});
