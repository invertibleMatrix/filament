// @ts-check
// A chat's move to another machine as its agent offers it (the thread tool's action `move`: app/agent/thread-tool.js,
// app/move-offer.js): in Filament's own loop and in a coding agent's session, the call puts an offer on the turn that
// runs and moves nothing; the machine it names is found as the person says it; what stands in the way is said to the
// agent; and once the person put it away, or the chat went, nothing is offered in it any more. The card under the
// reply, whose press is the yes (ui/harness/conversation/move-offer.js), in a stand-in page.
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { threadAtOf, threadCall } from "../src/app/agent/thread-tool.js";
import { toolGuide } from "../src/app/agent/tool-guides.js";
import { createMoveOffers } from "../src/app/move-offer.js";
import { moveOfferEl } from "../src/ui/harness/conversation/move-offer.js";
import { moveLook } from "../src/ui/harness/lib/move-look.js";
import { FAKE_ACP_AGENT, anthropicReply, fakeUpstream } from "./helpers/app.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { NODE } from "./helpers/runtime.js";
import { scratchDir } from "./helpers/scratch.js";
import { keptForAgents, startMachine } from "./helpers/two-machines.js";
import { gate, until } from "./helpers/wait.js";

const textOf = (/** @type {any} */ m) => (typeof m?.content === "string" ? m.content : (m?.content || []).map((/** @type {any} */ b) => b?.text ?? "").join(""));

test("the machine is found as the person says it: by id, by name, by words of its name; else the agent is told which there are", async () => {
  /** @type {any[]} */
  const marked = [];
  /** @type {any[]} */
  const told = [];
  let no = "";
  const offers = createMoveOffers({
    own: () => ({ id: "M-PC", name: "Desk PC" }),
    known: () => [{ id: "m-book", name: "Sam's MacBook Pro" }, { id: "M-Book", name: "travel" }, { id: "m-box", name: "Build box" }, { id: "m-pc", name: "Desk PC" }],
    mayGo: async (_chat, branch) => no || (branch === "main" ? "the project has a branch main already" : ""),
    mark: (chat, offer) => (marked.push(offer), chat),
    unmark: () => marked.splice(0).length > 0,
    told: (...said) => void told.push(said),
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
  told.length = 0;
  offers.drop("c1");
  offers.drop("c1");
  assert.deepEqual(told, [["c1", null]], "put away once, the page is told once");
  const alone = createMoveOffers({ own: () => ({ id: "m-pc", name: "Desk PC" }), known: () => [], mayGo: async () => "", mark: (c) => c, unmark: () => false, told: () => {} });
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

  // (fails before: yes — an offer stood on its turn for good)
  test("Not now puts it away for good", async () => {
    const c = await chat();
    await says(c.id, 'MOVE {"machine":"studio"}');
    assert.ok((await last(here, c.id)).moveOffer);
    assert.equal((await here.api(`/api/sessions/${c.id}/move-offer`, { method: "DELETE" })).status, 200);
    assert.equal((await last(here, c.id)).moveOffer, undefined);
  });

  test("the yes to a move takes it away here, and the chat gone on there offers it no more", async () => {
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
    assert.equal((await last(here, c.id)).moveOffer, undefined);
    await until(async () => (await get()).state === "done", "the move's end");
    assert.equal((await last(studio, c.id)).moveOffer, undefined);
  });
});

describe("the card under the reply", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  before(() => void (doc = stubDocument()));
  after(() => doc.restore());
  afterEach(() => doc.document.body.replaceChildren());

  /** A sheet as the server read it. @param {Record<string, any>} [o] @returns {any} */
  const sheet = (o = {}) => ({
    project: { files: 1200, bytes: 3 * 1024 ** 3 }, files: { stays: [{ path: "project/node_modules", kind: "node", made: true, bytes: 1, why: "it is downloaded again" }, { path: "project/.env", kind: "secret", made: false, bytes: 1, why: "it holds secrets" }], staysMore: 0 },
    there: { folder: "/work/Game", models: { "m-1": true } }, chats: [{ id: "c1" }, { id: "c2" }], counts: { turns: 1, compactions: 0, memories: 0, memoriesStay: 0 },
    beside: [], servers: [], standing: [], worktrees: [], leaving: { summary: null, form: null }, mode: null, branch: { on: "main", name: "" }, blockers: [], notes: [], ...o,
  });
  const OFFER = { to: { id: "m-box", name: "Build box" } };
  /**
   * The card of a turn, over a server that reads what `sheets` says, one look after another.
   * @param {{ turn?: any, reads?: boolean, reach?: any, sheets?: any[], go?: (o: any) => any }} [o]
   */
  const drawn = ({ turn = {}, reads = true, reach = { to: { id: "M-Box", name: "Build box" } }, sheets = [sheet()], go = () => ({ state: "copying" }) } = {}) => {
    const t = { status: "done", moveOffer: OFFER, ...turn };
    /** @type {any} */
    const kept = {};
    /** @type {any[]} */
    const asked = [];
    /** @type {any} */
    let now = null;
    let print = 0;
    const calls = /** @type {any} */ ({
      look: async (/** @type {any} */ o) => {
        asked.push(["look", o.machine, o.branch]);
        now = { transfer: o.transfer, to: OFFER.to, state: "asked", print: `p${++print}`, sheet: sheets.length > 1 ? sheets.shift() : sheets[0] };
      },
      get: async () => now,
      go: async (/** @type {string} */ _t, /** @type {any} */ o) => (asked.push(["go", o.print]), go(o)),
      cancel: async () => void asked.push(["cancel"]),
    });
    /** @type {import("../src/ui/harness/conversation/move-offer.js").OfferActs} */
    const on = {
      reads,
      reach: async (id) => (asked.push(["reach", id]), reach),
      look: ({ machine, branch, paint }) => Object.assign(moveLook({ chat: "c1", machine, branch, calls, newTransfer: () => "t1", paint, onGoing: (m) => void asked.push(["going", m.state]) }), { off: () => void asked.push(["off"]) }),
      onDetails: (machine, branch) => void asked.push(["details", machine, branch]),
      onHere: () => void asked.push(["here"]),
      onNotNow: () => void asked.push(["not now"]),
    };
    const card = (stands = true) => {
      const el = /** @type {any} */ (moveOfferEl(t, stands, on, kept));
      doc.document.body.replaceChildren(...(el ? [el] : []));
      return el;
    };
    card();
    const buttons = () => /** @type {any[]} */ ([...doc.document.body.querySelectorAll("button")]);
    return {
      t, asked, card,
      words: () => /** @type {any[]} */ ([...doc.document.body.querySelectorAll(".turn-offer-why")]).map((p) => p.textContent),
      labels: () => buttons().map((b) => (b.hasAttribute("disabled") ? `(${b.textContent})` : b.textContent)),
      press: (/** @type {string} */ label) => buttons().find((b) => b.textContent === label && !b.hasAttribute("disabled")).click(),
    };
  };

  // (fails before: yes — an offer was drawn nowhere)
  test("it stands under a reply that ended, until the person writes again; one that was stopped, or still runs, has none", async () => {
    for (const turn of [{ status: "streaming" }, { stopped: { by: "user" } }, { moveOffer: null }]) assert.equal(drawn({ turn }).card(), null);
    assert.ok(drawn({ turn: { status: "open", cutOff: true } }).card(), "a restart cut it off");
    const c = drawn();
    const el = c.card();
    assert.equal(c.card(), el, "drawn again, it is the same card, read once");
    await until(() => c.labels()[0] === "Move", "the sheet read");
    assert.equal(c.card(false), null);
    assert.deepEqual(c.asked, [["reach", "m-box"], ["look", "M-Box", ""], ["off"], ["cancel"]], "what was only looked at ends with it");
  });

  test("Move is the yes to what it says: pressed once read, by its print", async () => {
    const c = drawn({ turn: { moveOffer: { ...OFFER, branch: "claw" } }, sheets: [sheet({ branch: { on: "main", name: "claw" }, beside: ["crab-tools"], mode: "auto", notes: [{ code: "MODEL", words: "m-2 does not answer on Build box: pick another model there" }] })] });
    assert.deepEqual([c.words(), c.labels()], [["Looking for Build box…"], ["Not now"]]);
    await until(() => c.labels()[0] === "Move", "the sheet read");
    assert.match(c.card().textContent, /^Continue this chat on Build box\?/);
    assert.deepEqual(c.words(), [
      "A copy of its project goes with it, and 1 child thread: 1,200 files, 3.0 GB, uncommitted work with them, to /work/Game. The project here stays, and the chat here is then read only.",
      // (fails before: yes — the yes covered them, and the card named them nowhere)
      "Another folder its chats work in goes too: crab-tools.",
      "claw starts where main stands now, your uncommitted work with it: main stays as it is.",
      "It keeps its permission mode there: Full access.",
      "Left out: .env, not made again there; node_modules, made again there.",
      "M-2 does not answer on Build box: pick another model there.",
    ]);
    assert.deepEqual(c.labels(), ["Move", "Details…", "Not now"]);
    c.press("Details…");
    c.press("Not now");
    c.press("Move");
    assert.deepEqual([c.words().at(-1), c.labels()], ["Asking Build box…", ["(Move)"]]);
    await until(() => c.asked.at(-1)[0] === "going", "the yes taken");
    assert.deepEqual(c.asked.slice(1), [["look", "M-Box", "claw"], ["details", "m-box", "claw"], ["not now"], ["go", "p1"], ["going", "copying"]]);
  });

  // (found with a real chat: the server takes the offer off as it takes the yes, and the feed says so before its answer)
  test("the offer taken off while the yes is on its way takes nothing back: the move goes; a yes refused then lets go of what was looked at", async () => {
    for (const refused of [false, true]) {
      const answer = gate();
      const c = drawn({
        go: async () => {
          await answer.promise;
          if (refused) throw Object.assign(new Error("another of its moves is under way"), { status: 409 });
          return { state: "copying" };
        },
      });
      await until(() => c.labels()[0] === "Move", "the sheet read");
      c.press("Move");
      c.t.moveOffer = null;
      assert.equal(c.card(), null);
      answer.open();
      await until(() => ["going", "cancel"].includes(c.asked.at(-1)[0]), "its answer");
      assert.deepEqual(c.asked.slice(2), [["go", "p1"], ["off"], refused ? ["cancel"] : ["going", "copying"]]);
    }
  });

  // (fails before: yes — a turn with no end was taken for one that just ended, however old)
  test("under a reply of long ago nothing is read by itself, one that failed or was cut off among them", async () => {
    const HOUR = 60 * 60_000;
    const old = Date.now() - 5 * HOUR;
    for (const turn of [{ endedAt: old }, { past: true, status: "error", startedAt: old }, { past: true, status: "open", cutOff: true, startedAt: old }])
      assert.equal(drawn({ turn }).labels()[0], "Read what would go");
    for (const turn of [{}, { past: true, status: "error", startedAt: Date.now() - 1000 }]) assert.deepEqual(drawn({ turn }).labels(), ["Not now"]);
  });

  test("a project that changed since is read again, and shown, before anything goes", async () => {
    let changed = true;
    const c = drawn({
      sheets: [sheet(), sheet({ project: { files: 1201, bytes: 3 * 1024 ** 3 } })],
      go: () => {
        if (!changed) return { state: "copying" };
        changed = false;
        throw Object.assign(new Error("what would go changed since you looked"), { status: 409, body: { changed: true } });
      },
    });
    await until(() => c.labels()[0] === "Move", "the sheet read");
    c.press("Move");
    await until(() => c.words().at(-1) === "What would go changed since you looked: this is how it stands now.", "it is said");
    assert.deepEqual([c.labels()[0], c.asked.some((x) => x[0] === "going")], ["Move", false]);
  });

  test("what is in the way is said, with no Move; a branch that machine takes none of is said, and not asked for", async () => {
    const c = drawn({ sheets: [sheet({ blockers: [{ code: "ROOM", words: "that drive has too little room" }] })] });
    await until(() => c.labels().includes("(Move)") && c.words().length > 1, "the sheet read");
    assert.equal(c.words().at(-1), "That drive has too little room.");
    const b = drawn({ turn: { moveOffer: { ...OFFER, branch: "claw" } }, sheets: [sheet({ branch: null, blockers: [{ code: "BRANCH", words: "a new branch needs git there" }] }), sheet({ branch: null })] });
    await until(() => b.labels()[0] === "Move", "read again without it");
    assert.deepEqual([b.words().at(-1), b.asked.slice(1)], ["No new branch is made: a new branch needs git there.", [["look", "M-Box", "claw"], ["look", "M-Box", ""]]]);
  });

  test("a view-only device reads the words alone; the computer the chat is to come to asks for it itself; no way there says so", async () => {
    const view = drawn({ reads: false });
    assert.deepEqual([view.labels(), view.asked], [[], []]);
    assert.match(view.words()[0], /once somebody with full access here presses Move\.$/);
    const home = drawn({ reach: { here: true } });
    await until(() => home.labels()[0] === "Continue here…", "asked from there");
    home.press("Continue here…");
    assert.deepEqual(home.asked, [["reach", "m-box"], ["here"]]);
    const none = drawn({ reach: {} });
    await until(() => none.labels()[0] === "Pick a machine…", "no way there");
    assert.match(none.words()[0], /^Nothing here reaches Build box\. Sit down at it and choose Continue here… from this chat's menu there, or pair the two/);
  });

  test("under a reply of long ago nothing is read until the person asks", async () => {
    const c = drawn({ turn: { endedAt: Date.now() - 2 * 60 * 60_000 } });
    assert.deepEqual([c.labels(), c.asked], [["Read what would go", "Details…", "Not now"], []]);
    c.press("Read what would go");
    await until(() => c.labels()[0] === "Move", "the sheet read");
  });
});
