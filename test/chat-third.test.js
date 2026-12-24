// @ts-check
// A chat that goes on from the machine it went to, to a third one, and home from there: whichever it is on, it is that
// one's alone, and each copy left behind names the machine it went to. The project the first machine kept is no part of
// what changed since on two others: the chat comes home with a whole copy of its own, beside it.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";
import { moveOver, pairMachines, startMachine } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";

describe("a chat on its way between three machines", () => {
  /** @type {Awaited<ReturnType<typeof startMachine>>[]} */
  let all = [];
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  let dir = "";
  before(async () => {
    dir = scratchDir("chat-third");
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    const configure = (/** @type {any} */ cfg) => {
      cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
      cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
      cfg.memory.autopilot = { enabled: false };
      cfg.memory.capture = { ...cfg.memory.capture, learn: false };
    };
    all = await Promise.all(["Desk", "Studio", "Rack"].map((name) => startMachine({ name, memory: true, configure, overrides: { handover: { restMs: 50, againMs: [200] } } })));
  });
  after(async () => {
    await Promise.all(all.map((m) => m.stop()));
    await up?.close();
  });
  let n = 0;
  const nextId = () => (++n).toString(16).padStart(32, "f");
  const says = async (/** @type {typeof all[0]} */ m, /** @type {string} */ id, /** @type {string} */ content) => (await m.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false } })).status;
  /** @param {typeof all[0]} here @param {typeof all[0]} there @param {string} id @param {string} folder */
  const moved = async (here, there, id, folder) => {
    const move = moveOver({ here, there, ...(await pairMachines(here, there)) }, nextId());
    const asked = await move.look(id, { folder });
    assert.equal(asked.state, "asked", JSON.stringify(asked.error));
    assert.deepEqual([asked.sheet.blockers, asked.sheet.back], [[], null]);
    await move.go(asked.print);
    const done = await move.until((m) => m.state === "done" || m.state === "failed", "the move's end");
    assert.equal(done.state, "done", JSON.stringify(done.error));
    await until(() => !all.some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of the move gone");
  };

  test("on from the second to the third, and home from there; the second names the third to who asks it", async () => {
    const [desk, studio, rack] = all;
    const at = Object.fromEntries(["Desk", "Studio", "Rack"].map((m) => [m, join(dir, m, "Game")]));
    mkdirSync(at.Desk, { recursive: true });
    for (const m of ["Studio", "Rack"]) mkdirSync(join(dir, m));
    writeFileSync(join(at.Desk, "crab.txt"), "a crab");
    const id = String((await (await desk.api("/api/sessions", { method: "POST", body: { cwd: at.Desk, model: "m-1", preset: "plain" } })).json()).id);
    assert.equal(await says(desk, id, "the boss is a crab"), 200);
    await moved(desk, studio, id, at.Studio);
    writeFileSync(join(at.Studio, "crab.txt"), "a bigger crab");
    assert.equal(await says(studio, id, "it has claws"), 200);
    await moved(studio, rack, id, at.Rack);
    assert.deepEqual(await Promise.all(all.map((m, i) => says(m, id, `who has it, ${i}?`))), [410, 410, 200]);
    // Asked for from the first, the second says where it went.
    const asks = moveOver({ here: desk, there: studio, ...(await pairMachines(desk, studio)) }, nextId(), { comes: true });
    const told = await asks.look(id);
    assert.match(told.sheet.blockers.map((/** @type {any} */ b) => b.words).join("\n"), /Rack/);
    await asks.cancel();
    await until(async () => (await desk.api(`/api/moves/${asks.transfer}`)).status === 404, "it let go of");
    // Home: the project kept there stands as it was, and the chat's own copy beside it.
    writeFileSync(join(at.Rack, "crab.txt"), "the biggest crab");
    const home = join(dir, "Desk", "Game-2");
    await moved(rack, desk, id, home);
    assert.deepEqual([at.Desk, home].map((f) => readFileSync(join(f, "crab.txt"), "utf8")), ["a crab", "the biggest crab"]);
    assert.deepEqual(await Promise.all(all.map((m, i) => says(m, id, `and now, ${i}?`))), [200, 410, 410]);
    const words = JSON.stringify((await (await desk.api(`/api/sessions/${id}/transcript`)).json()).turns);
    for (const w of ["the boss is a crab", "it has claws", "who has it, 2?", "and now, 0?"]) assert.ok(words.includes(w), w);
  });
});
