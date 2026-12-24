// @ts-check
// A chat's move to another machine as its agent offers it (the thread tool's action `move`: app/agent/thread-tool.js,
// app/move-offer.js): in Filament's own loop and in a coding agent's session, the call puts an offer on the turn that
// runs and moves nothing; the machine it names is found as the person says it; what stands in the way is said to the
// agent; and once the chat went, nothing is offered in it any more. The card under the reply, whose press is the yes
// (ui/harness/conversation/move-offer.js), in a stand-in page.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { threadAtOf, threadCall } from "../src/app/agent/thread-tool.js";
import { toolGuide } from "../src/app/agent/tool-guides.js";
import { createMoveOffers } from "../src/app/move-offer.js";
import { FAKE_ACP_AGENT, anthropicReply, fakeUpstream } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { scratchDir } from "./helpers/scratch.js";
import { keptForAgents, startMachine } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";

const textOf = (/** @type {any} */ m) => (typeof m?.content === "string" ? m.content : (m?.content || []).map((/** @type {any} */ b) => b?.text ?? "").join(""));

test("the machine is found as the person says it: by id, by name, by words of its name; else the agent is told which there are", async () => {
  /** @type {any[]} */
  const marked = [];
  let no = "";
  const offers = createMoveOffers({
    own: () => ({ id: "M-PC", name: "Desk PC" }),
    known: () => [{ id: "m-book", name: "Sam's MacBook Pro" }, { id: "M-Book", name: "travel" }, { id: "m-box", name: "Build box" }, { id: "m-pc", name: "Desk PC" }],
    mayGo: async (_chat, branch) => no || (branch === "main" ? "the project has a branch main already" : ""),
    mark: (chat, offer) => (marked.push(offer), chat),
    told: () => {},
  });
  const to = async (/** @type {any} */ machine) => (await offers.offer("c1", { machine })).to.id;
  for (const said of ["m-book", "Travel", "sam's macbook pro", "my MacBook", " the macbook "]) assert.equal(await to(said), "m-book", said);
  assert.equal(await to("box"), "m-box");
  await assert.rejects(to("b"), /b may be Sam's MacBook Pro or Build box: say which/);
  await assert.rejects(to("the server"), /knows no machine called the server: it knows Sam's MacBook Pro, Build box$/);
  await assert.rejects(to(undefined), /say which machine: it knows Sam's MacBook Pro, Build box$/);
  await assert.rejects(to("desk pc"), /the chat is on Desk PC already/);
  marked.length = 0;
  assert.deepEqual(await offers.offer("c1", { machine: "box", branch: " claw " }), { to: { id: "m-box", name: "Build box" }, branch: "claw" });
  await assert.rejects(offers.offer("c1", { machine: "box", branch: "main" }), /has a branch main already/);
  no = "it is a thread";
  await assert.rejects(to("box"), /it is a thread/);
  assert.equal(marked.length, 1, "what is refused is offered to nobody");
  const alone = createMoveOffers({ own: () => ({ id: "m-pc", name: "Desk PC" }), known: () => [], mayGo: async () => "", mark: (c) => c, told: () => {} });
  await assert.rejects(alone.offer("c1", { machine: "box" }), /knows no other machine: the person pairs one in Settings › Remote access/);
});

test("the call: an offer starts no thread and asks for no folder; the guide says it where a machine can be named", async () => {
  /** @type {any} */
  const deps = { start: async () => assert.fail("no thread is started"), starts: () => true, on: () => on, asks: () => assert.fail("no folder is asked for"), refusal: async () => assert.fail("no start is judged") };
  let on = true;
  const input = { action: " Move ", machine: "box" };
  const at = /** @type {import("../src/app/agent/thread-tool.js").ThreadAt} */ (threadAtOf({ ...deps, move: async () => ({ to: { id: "m-box", name: "Build box" }, branch: "claw" }) }, "c1"));
  assert.deepEqual([at.asks?.(/** @type {any} */ (input)), await at.refusal?.(/** @type {any} */ (input))], [null, null]);
  const said = /** @type {any} */ (await threadCall(input, at));
  assert.match(said.text, /^Offered: a card under your reply asks the person whether this chat goes on on Build box, on the new branch claw, with a copy of its project\. Nothing moves until they press Move/);
  assert.deepEqual(await threadCall(input, /** @type {any} */ (threadAtOf(deps, "c1"))), { ok: false, error: "Not offered: this chat cannot go on on another machine from here." });
  on = false;
  assert.equal((await threadCall(input, at)).ok, false, "nor while the person has the tool switched off");
  const guide = (/** @type {boolean} */ machines) => /this whole chat with its threads and a copy of its project goes on there/.test(String(toolGuide("thread", { coder: true, machines })));
  assert.deepEqual([guide(true), guide(false)], [true, false]);
});

describe("offered in a running Filament", () => {
  /** @type {Awaited<ReturnType<typeof startMachine>>} */
  let here;
  /** @type {Awaited<ReturnType<typeof keptForAgents>>} */
  let studio;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  let dir = "";
  /** What the model was handed back of its calls. @type {string[]} */
  const answers = [];
  before(async () => {
    dir = scratchDir("thread-move");
    // `MOVE <input>` in the newest message has the model call the tool with it, one call for each; then it says it did.
    up = await fakeUpstream(async (c) => {
      if (c.kind !== "anthropic") return undefined;
      const msgs = c.body.messages || [];
      const back = (Array.isArray(msgs.at(-1)?.content) ? msgs.at(-1).content : []).filter((/** @type {any} */ b) => b.type === "tool_result").map((/** @type {any} */ b) => textOf({ content: b.content }));
      answers.push(...back);
      const calls = [...textOf(msgs.at(-1)).matchAll(/MOVE (\{.*?\})/g)].map((m, i) => ({ type: "tool_use", id: `tu_${answers.length}_${i}`, name: "thread", input: { action: "move", ...JSON.parse(m[1]) } }));
      if (back.length || !calls.length || !c.body.tools?.length) return anthropicReply("Done.", { model: "m-1" });
      return anthropicReply("", { model: "m-1", stop: "tool_use", blocks: calls });
    });
    const configure = (/** @type {any} */ cfg) => {
      cfg.upstreams = [
        { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, models: ["m-1"] },
        { id: "coder", name: "coder", type: "acp", acp: { command: NODE, args: [FAKE_ACP_AGENT], env: {}, cwdDefault: dir }, enabled: true },
      ];
      cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }, { match: "coder/*", upstream: "coder", upstreamModel: "{1}", enabled: true }];
      cfg.memory.autopilot = { enabled: false };
      cfg.memory.capture = { ...cfg.memory.capture, learn: false };
      cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [dir], readerModel: "" };
    };
    here = await startMachine({ name: "Laptop", memory: true, configure, overrides: { handover: { restMs: 50 } } });
    studio = await keptForAgents(here, { there: { name: "Studio", memory: true, configure, overrides: { handover: { restMs: 50 } } } });
  });
  after(async () => {
    await studio?.stop();
    await here?.stop();
    await up?.close();
  });
  let n = 0;
  /** A chat in a project of its own. @param {string} [model] */
  const chat = async (model = "m-1") => {
    const cwd = join(dir, `Game${++n}`);
    mkdirSync(cwd);
    writeFileSync(join(cwd, "crab.txt"), "a crab\n");
    for (const args of [["init", "-q", "-b", "main"], ["add", "."], ["-c", "user.name=t", "-c", "user.email=t@t.invalid", "commit", "-q", "-m", "first"]]) execFileSync("git", args, { cwd });
    return { cwd, id: String((await (await here.api("/api/sessions", { method: "POST", body: { cwd, model, preset: "plain" } })).json()).id) };
  };
  const says = async (/** @type {string} */ id, /** @type {string} */ content) => {
    const r = await here.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const last = async (/** @type {any} */ m, /** @type {string} */ id) => (await (await m.api(`/api/sessions/${id}/transcript`)).json()).turns.at(-1);
  const newest = () => String(answers.at(-1));

  // (fails before: yes — the thread tool started threads alone, and a chat's agent could only name a command)
  test("Filament's own agent: the turn carries the offer, the newest of its calls; nothing is on its way; the person's next message leaves it on its turn", async () => {
    const c = await chat();
    await says(c.id, 'MOVE {"machine":"nowhere"} MOVE {"machine":"studio"} MOVE {"machine":"Studio","branch":"work/claw"}');
    assert.match(answers.at(-3) ?? "", /Not offered: this Filament knows no machine called nowhere: it knows Studio\./);
    assert.match(newest(), /^Offered: .* goes on on Studio, on the new branch work\/claw, with/);
    assert.deepEqual((await last(here, c.id)).moveOffer, { to: { id: studio.machine.id.toLowerCase(), name: "Studio" }, branch: "work/claw" });
    assert.deepEqual([(await (await here.api("/api/moves")).json()).moves.filter((/** @type {any} */ m) => m.chat === c.id), here.app.memory.archive?.metaOf(c.id, ["machines"])?.machines], [[], undefined], "the call moves nothing, and reads no project");
    await says(c.id, "go on");
    assert.equal((await last(here, c.id)).moveOffer, undefined);
  });

  test("what is in the way is said to the agent: this machine, a branch that is there, a thread that goes with its lead", async () => {
    const c = await chat();
    await says(c.id, 'MOVE {"machine":"laptop"}');
    assert.match(newest(), /Not offered: the chat is on Laptop already\./);
    await says(c.id, 'MOVE {"machine":"studio","branch":"main"}');
    assert.match(newest(), /Not offered: the project has a branch main already\./);
    const started = await here.api(`/api/sessions/${c.id}/threads`, { method: "POST", body: { title: "Advisor", brief: "Review each diff." } });
    assert.equal(started.status, 200, await started.clone().text());
    const thread = String((await started.json()).started.id);
    await until(async () => (await last(here, thread))?.final, "the thread's first turn");
    await says(thread, 'MOVE {"machine":"studio"}');
    assert.match(newest(), /Not offered: “Advisor” is a thread of .* and goes with it: continue .* there, or detach this thread first\./);
    assert.deepEqual([(await last(here, c.id)).moveOffer, (await last(here, thread)).moveOffer], [undefined, undefined]);
  });

  test("a coding agent offers it the same way, over Filament's MCP server", async () => {
    const c = await chat("coder/fake-a");
    const said = await says(c.id, `~mcpcall thread ${JSON.stringify({ action: "move", machine: "studio" })}`);
    assert.match(textOf(said), /mcp:Offered: a card under your reply asks the person whether this chat goes on on Studio, with a copy/);
    assert.deepEqual((await last(here, c.id)).moveOffer, { to: { id: studio.machine.id.toLowerCase(), name: "Studio" } });
  });

  test("gone on there, the chat offers it no more", async () => {
    const c = await chat();
    await says(c.id, 'MOVE {"machine":"studio"}');
    assert.ok((await last(here, c.id)).moveOffer);
    const at = { transfer: "a".repeat(32) };
    const look = await here.api("/api/moves", { method: "POST", body: { chat: c.id, ...at, to: { id: studio.machine.id }, folder: join(dir, "there", "Game") } });
    assert.equal(look.status, 200, await look.clone().text());
    const get = async () => (await here.api(`/api/moves/${at.transfer}`)).json();
    const asked = await until(async () => { const m = await get(); return m.state === "asked" && m; }, "the sheet");
    assert.deepEqual(asked.sheet.blockers, []);
    await here.api(`/api/moves/${at.transfer}/go`, { method: "POST", body: { print: asked.print } });
    await until(async () => (await get()).state === "done", "the move's end");
    assert.equal((await last(studio, c.id)).moveOffer, undefined);
  });
});
