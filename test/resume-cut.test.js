// @ts-check
// HarnessV3-TaskGraph-v2 TG2-D83: a turn a restart cut off goes on by itself. The bench's two runs left 18 of 18 restarts
// waiting for a message. At the next start Filament sends the chat a turn of its own, through the route a message
// takes: which turns (resume-cut.js `resumePlan`), the send and what a refusal leaves (`resumeCutTurns`), the turn
// itself (sessions/service.js `resume`), what the page says (labels.js), then a real restart through the app.
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { disposeBackgroundShells, peekShellExits, tellLater, untellShellExits } from "../src/adapters/tools/hands.js";
import { keepCutTurns } from "../src/app/sessions/cut-turns.js";
import { ASK_WAITS, CUT_AGAIN, DEATHS_MOST, DIES_AGAIN, FLOW_WAITS, RESUME_LINE, RUNNING_AT_STOP, TEAM_WAITS, askedAgain, askedNote, isResumeMessage, keepAsksAtStop, noteRunningAtStop, resumePlan, resumeCutTurns, stoppedTurns, takeRunningAtStop, heldAtRestart } from "../src/app/sessions/resume-cut.js";
import { Archive } from "../src/services/memory/archive.js";
import { createEventBus } from "../src/services/events.js";
import { createRunLog } from "../src/services/runs.js";
import { textOfMessage } from "../src/core/messages.js";
import { openTurnWords, RESUMED_WORDS } from "../src/ui/harness/lib/labels.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { textDelta, textOpen } from "./helpers/sse.js";
import { removeDirs, until } from "./helpers/wait.js";

/** @param {string} text */
const user = (text) => ({ role: "user", content: [{ type: "text", text }] });
/** A run event as the log stores one. @param {string} type @param {Record<string, any>} [o] @param {number} [ts] */
const ev = (type, o = {}, ts = 0) => ({ type, ts, ...o });
/** A loop's turn two calls in, cut while its second round ran. */
const LOGGED = [
  ev("run-start", { kind: "agent-turn" }, 100),
  ev("round-start", { round: 1 }, 110),
  ev("tool-start", { round: 1, id: "c1", name: "read", args: "src/sheet.js" }, 120),
  ev("tool-end", { round: 1, id: "c1", name: "read", ok: true, preview: "export function sheet() {}" }, 130),
  ev("round-text", { round: 1, text: "Reading the sheet.", block: 0 }, 131),
  ev("round-start", { round: 2 }, 140),
  ev("tool-start", { round: 2, id: "c2", name: "write", args: "src/sheet.js" }, 150),
];
/** A resumed turn cut before it ran a call: its round started, nothing more. */
const NOTHING = [ev("run-start", { kind: "agent-turn" }, 100), ev("round-start", { round: 1 }, 110)];

const dir = mkdtempSync(join(tmpdir(), "filament-resume-cut-"));
/** @type {any[]} */
const opened = [];
after(async () => {
  for (const a of opened) a.close();
  await removeDirs(dir);
});
const knobs = () => ({ observability: { runEvents: { persist: true, retentionDays: 7, maxPerRun: 5000, keepRuns: 50, toolPreviewChars: 2000 } } });
let seq = 0;
/** Publish a run's logged events. @param {ReturnType<typeof createEventBus>} bus @param {string} id @param {any[]} events */
const publish = (bus, id, events) => {
  for (const { ts, ...e } of events) if (e.type !== "run-start") bus.publish(`run:${id}`, e);
};
/**
 * What a process that died leaves (cut-turns.test.js's): an archive with a finished turn, and a run log the turns `during`
 * began were written to and never ended. → the archive, its chain, and a second process's run log over the same folder.
 * @param {(a: any, chain: string, log: ReturnType<typeof createRunLog>, bus: ReturnType<typeof createEventBus>) => void} during
 */
async function crashed(during) {
  const home = join(dir, `p${++seq}`);
  mkdirSync(home);
  /** @type {any} */
  const a = new Archive({ file: join(home, "archive.db") });
  opened.push(a);
  const chain = a.chainForKey(`h:resume${seq}`, { cwd: home, client: "harness", model: "m-1" }).id;
  const done = a.beginTurn(chain, { requestId: "r-done", model: "m-1", upstream: "m", client: "harness", window: "harness", userMessage: user("turn 1") });
  a.finishTurn(done.turnId, { finalMessage: { role: "assistant", content: [{ type: "text", text: "done 1" }] } });
  const bus = createEventBus();
  const first = createRunLog({ events: bus, dataDir: home, config: knobs });
  during(a, chain, first, bus);
  await first.close();
  return { a, chain, runs: createRunLog({ events: createEventBus(), dataDir: home, config: knobs }) };
}
/**
 * A turn a request ran when the process died, and its run's log; `more`, what else its row was begun with (who began
 * it: `by`). @param {any} a @param {string} chain @param {any} log @param {any} bus @param {string} id @param {any} message
 * @param {any[]} events @param {Record<string, any>} [more]
 */
const cutTurn = (a, chain, log, bus, id, message, events, { kind = "agent-turn", ...more } = {}) => {
  const turnId = a.beginTurn(chain, { requestId: id, model: "m-1", upstream: "m", client: "harness", window: "harness", running: true, userMessage: message, ...more }).turnId;
  log.startRun({ id, kind, meta: { model: "m-1", chain } });
  publish(bus, id, events);
  return turnId;
};
/** The turns keepCutTurns kept, as the server collects them. @param {any} runs @param {any} a @param {{ diedAt?: number | null, endsLater?: (() => Promise<boolean>)[] }} [more] */
const keptOf = async (runs, a, more = {}) => {
  /** @type {any[]} */
  const kept = [];
  await keepCutTurns({ runs, archive: a, onKept: (k) => kept.push(k), ...more });
  return kept;
};

describe("which cut turns go on (resume-cut.js resumePlan)", () => {
  test("the message Filament sends is its own, known again in the archive whatever rode ahead of it", () => {
    assert.match(RESUME_LINE, /^\[Filament: Filament restarted while your last turn was running/);
    assert.equal(isResumeMessage(user(RESUME_LINE)), true);
    assert.equal(isResumeMessage({ role: "user", content: RESUME_LINE }), true, "a string's content");
    assert.equal(isResumeMessage({ role: "user", content: [{ type: "text", text: "a sub-agent's report" }, { type: "text", text: RESUME_LINE }] }), true, "a delivery ahead of it");
    assert.equal(isResumeMessage(user("go on")), false);
    assert.equal(isResumeMessage(user(`${RESUME_LINE} and more`)), false, "the person's own words are never it");
    assert.equal(isResumeMessage(null), false);
  });

  // (fails before: yes — nothing went on with a turn a restart cut off: 18 of 18 restarts waited for a message)
  test("a cut turn goes on, marked going; with the switch off nothing does and nothing is marked", async () => {
    let turnId = 0;
    const { a, chain, runs } = await crashed((arch, c, log, bus) => {
      turnId = cutTurn(arch, c, log, bus, "r-cut", user("turn 2: build the sheet"), LOGGED);
    });
    const kept = await keptOf(runs, a);
    assert.deepEqual(kept.map((k) => [k.chainId, k.turnId, k.tools]), [[chain, turnId, 2]], "keepCutTurns names each turn it kept, with the calls its log shows");
    assert.deepEqual(resumePlan({ archive: a, kept, on: false }), [], "off: none");
    assert.equal(a.getTurn(turnId).meta.cut.resume, undefined, "off: the mark is today's");
    assert.deepEqual(resumePlan({ archive: a, kept, on: true }), [{ chainId: chain, turnId }]);
    assert.equal(a.getTurn(turnId).meta.cut.resume, "going");
    assert.deepEqual([a.getTurn(turnId).meta.cut.rounds, a.getTurn(turnId).meta.cut.tools], [2, 2], "the rest of the mark stays");
    await runs.close();
  });

  test("a restart holds both sides of an interrupted account change even after tools ran", async () => {
    for (const by of ["person", "recovery"]) {
      let turn = 0;
      const { a, runs } = await crashed((arch, chain, log, bus) => {
        turn = cutTurn(arch, chain, log, bus, "r-change", user("continue"), LOGGED, { by });
        if (by === "person") arch.mergeTurnMeta(turn, { accountRecovery: { state: "paused", attempted: true } });
      });
      try {
        const kept = await keptOf(runs, a);
        assert.equal(kept[0].tools, 2);
        assert.deepEqual(resumePlan({ archive: a, kept, on: true }), []);
        assert.match(a.getTurn(turn).meta.cut.resume.held, /interrupted account change/);
      } finally {
        await runs.close();
      }
    }
  });

  test("a resumed turn cut again before it ran a call stays cut, said; one cut after it ran calls goes on again", async () => {
    let idle = 0;
    const one = await crashed((arch, c, log, bus) => {
      idle = cutTurn(arch, c, log, bus, "r-idle", user(RESUME_LINE), NOTHING, { by: "resume" });
    });
    assert.deepEqual(resumePlan({ archive: one.a, kept: await keptOf(one.runs, one.a), on: true }), [], "it would loop on whatever stopped Filament");
    assert.deepEqual(one.a.getTurn(idle).meta.cut.resume, { held: "it was cut again before it ran anything, and going on again could loop on what stopped Filament" });
    await one.runs.close();
    let worked = 0;
    const two = await crashed((arch, c, log, bus) => {
      worked = cutTurn(arch, c, log, bus, "r-worked", user(RESUME_LINE), LOGGED, { by: "resume" });
    });
    assert.deepEqual(resumePlan({ archive: two.a, kept: await keptOf(two.runs, two.a), on: true }).map((p) => p.turnId), [worked]);
    await two.runs.close();
  });

  // (fails before: yes — a turn whose work ended its machine each time was sent on for ever, a machine started for each)
  test("where a machine starts again by itself, a turn that dies soon after it went on three times in a row waits for the person", async () => {
    /** Each start's word on the turn, after `ranMs` of work each time. @param {{ ranMs?: number[], mostDeaths?: number }} [o] */
    const starts = async ({ ranMs = [60_000, 60_000, 60_000], mostDeaths = DEATHS_MOST } = {}) => {
      const home = join(dir, `dies${++seq}`);
      mkdirSync(home);
      /** @type {any} */
      const a = new Archive({ file: join(home, "archive.db") });
      opened.push(a);
      const chain = a.chainForKey(`h:dies${seq}`, { cwd: home, client: "harness", model: "m-1" }).id;
      /** @type {any[]} */
      const said = [];
      for (const [i, ms] of [60_000, ...ranMs].entries()) {
        const bus = createEventBus();
        const log = createRunLog({ events: bus, dataDir: home, config: knobs });
        const id = cutTurn(a, chain, log, bus, `r-${i}`, user(i ? RESUME_LINE : "build it"), LOGGED, i ? { by: "resume" } : {});
        a.mergeTurnMeta(id, { running: Date.now() - ms });
        await log.close();
        const runs = createRunLog({ events: createEventBus(), dataDir: home, config: knobs });
        const plan = resumePlan({ archive: a, kept: await keptOf(runs, a, { diedAt: Date.now() }), on: true, mostDeaths });
        await runs.close();
        said.push(plan.length ? "went on" : a.getTurn(id).meta.cut.resume.held);
      }
      return said;
    };
    assert.deepEqual(await starts(), ["went on", "went on", "went on", DIES_AGAIN], "the person's own turn, then three resumes");
    assert.deepEqual(await starts({ ranMs: [60_000, 60_000, 3 * 3600_000, 60_000] }), Array(5).fill("went on"), "hours of work between: it got on");
    assert.deepEqual(await starts({ mostDeaths: Infinity, ranMs: Array(5).fill(1000) }), Array(6).fill("went on"), "on a computer of one's own it goes on, as ever");
  });

  test("a turn that keeps dying is counted by its runs: each once, and on through the rows its resumes land on", async () => {
    const home = join(dir, `dies${++seq}`);
    mkdirSync(home);
    /** @type {any} */
    const a = new Archive({ file: join(home, "archive.db") });
    opened.push(a);
    const chain = a.chainForKey(`h:dies${seq}`, { cwd: home, client: "harness", model: "m-1" }).id;
    const kept = async (/** @type {string} */ id, /** @type {any} */ message, /** @type {any} */ more) => {
      const bus = createEventBus();
      const log = createRunLog({ events: bus, dataDir: home, config: knobs });
      const turn = cutTurn(a, chain, log, bus, id, message, LOGGED, more);
      a.mergeTurnMeta(turn, { running: Date.now() - 60_000 });
      await log.close();
      const runs = createRunLog({ events: createEventBus(), dataDir: home, config: knobs });
      // A start that died before it had written the run's end finds the same run again.
      await keptOf({ ...runs, closeOnDisk: async () => false }, a, { diedAt: Date.now() });
      const k = await keptOf(runs, a, { diedAt: Date.now() });
      await runs.close();
      return { turn, k, died: a.getTurn(turn).meta.cut.died };
    };
    assert.equal((await kept("d-0", user("build it"), {})).died, undefined, "the person's own");
    assert.equal((await kept("d-1", user(RESUME_LINE), { by: "resume" })).died, 1);
    const next = await kept("d-2", user(`${RESUME_LINE}\n\nThe person wrote meanwhile: faster`), { by: "resume" });
    assert.equal(next.died, 2);
    const plan = resumePlan({ archive: a, kept: next.k, on: true, mostDeaths: 2 });
    assert.deepEqual([plan, a.getTurn(next.turn).meta.cut.resume.held, a.getChain(chain).meta.diesAgain], [[], DIES_AGAIN, next.turn]);
  });

  test("the runs' ends are the caller's to write where it says so: until then each is found open again, its work kept once", async () => {
    let turn = 0;
    const { a, runs } = await crashed((arch, c, log, bus) => {
      turn = cutTurn(arch, c, log, bus, "r-later", user("build it"), LOGGED);
    });
    const [first, second] = /** @type {(() => Promise<boolean>)[][]} */ ([[], []]);
    const kept = [await keptOf(runs, a, { endsLater: first }), await keptOf(runs, a, { endsLater: second })];
    assert.deepEqual(kept.map((k) => k.map((/** @type {any} */ x) => x.turnId)), [[turn], [turn]]);
    assert.equal(a.getTurn(turn).meta.cut.logged, 4);
    assert.equal(await second[0](), true);
    assert.deepEqual(await keptOf(runs, a), []);
    await runs.close();
  });

  test("a resume is known by its row's mark; one begun before the archive kept marks, by its line", async () => {
    let old = 0;
    const before = await crashed((arch, c, log, bus) => {
      old = cutTurn(arch, c, log, bus, "r-old", user(RESUME_LINE), NOTHING, { startedAt: 1 });
    });
    assert.ok(Number(before.a.bySince(before.chain)) > 1, "the archive keeps marks from its first open on");
    assert.deepEqual(resumePlan({ archive: before.a, kept: await keptOf(before.runs, before.a), on: true }), [], "held, as before");
    assert.deepEqual(before.a.getTurn(old).meta.cut.resume, { held: CUT_AGAIN });
    await before.runs.close();
    // The person's message that pastes the line, on a row with no mark, is theirs: a cut turn of theirs goes on.
    let pasted = 0;
    const theirs = await crashed((arch, c, log, bus) => {
      pasted = cutTurn(arch, c, log, bus, "r-pasted", user(RESUME_LINE), NOTHING);
    });
    assert.deepEqual(resumePlan({ archive: theirs.a, kept: await keptOf(theirs.runs, theirs.a), on: true }).map((p) => p.turnId), [pasted]);
    await theirs.runs.close();
  });

  test("the newest turn of its chat alone: a cut turn something came after stays as it is", async () => {
    let older = 0;
    const { a, chain, runs } = await crashed((arch, c, log, bus) => {
      older = cutTurn(arch, c, log, bus, "r-old", user("turn 2"), LOGGED);
      arch.beginTurn(c, { requestId: "r-new", model: "m-1", upstream: "m", client: "harness", window: "harness", userMessage: user("turn 3") });
    });
    assert.deepEqual(resumePlan({ archive: a, kept: await keptOf(runs, a), on: true }), []);
    assert.equal(a.getTurn(older).meta.cut.resume, undefined);
    assert.ok(chain);
    await runs.close();
  });

  // (fails before: yes — found by the Bug Hunter, 10-19: a team beside a chat went on by itself after a restart,
  // spending without the person's Send — team_v2_plan §9 Q8; Teams became orchestrators, and its chat is kept to read)
  test("a team's own chat never goes on by itself: a restart's cut and a clean stop's failure are both held, marked kept to read", async () => {
    /** @type {Record<string, number>} */
    const ids = {};
    /** @type {string[]} */
    const teams = [];
    const { a, runs } = await crashed((arch, c, log, bus) => {
      const team = arch.chainForKey("h:team-cut", { cwd: dir, client: "harness", model: "m-1", kind: "team" }).id;
      teams.push(team);
      ids.cut = cutTurn(arch, team, log, bus, "r-team", user("find bugs in the last 5 phases"), LOGGED);
    });
    assert.equal(a.getChain(teams[0]).kind, "team");
    assert.deepEqual(resumePlan({ archive: a, kept: await keptOf(runs, a), on: true }), [], "the restart's cut: held");
    assert.deepEqual(a.getTurn(ids.cut).meta.cut.resume, { held: TEAM_WAITS });
    assert.deepEqual([a.getTurn(ids.cut).meta.cut.rounds, a.getTurn(ids.cut).meta.cut.tools], [2, 2], "the rest of the mark stays");
    // A clean stop failed the team's turn and left no mark: the start makes one, so its card knows a stop cut it.
    const stopped = a.chainForKey("h:team-stopped", { cwd: dir, client: "harness", model: "m-1", kind: "team" }).id;
    ids.failed = a.beginTurn(stopped, { requestId: "r-team-2", model: "m-1", upstream: "m", client: "harness", window: "harness", userMessage: user("check these claims") }).turnId;
    a.mergeTurnMeta(ids.failed, { failed: { at: 5, cause: "Filament is restarting" } });
    const kept = stoppedTurns({ archive: a, runs, chains: [stopped] });
    assert.equal(kept.length, 1);
    assert.deepEqual(resumePlan({ archive: a, kept, on: false, now: 77 }), [], "held whatever the switch says");
    assert.deepEqual(a.getTurn(ids.failed).meta.cut, { run: "r-team-2", at: 77, rounds: 0, tools: 0, logged: 0, resume: { held: TEAM_WAITS } });
    await runs.close();
  });

  // (fails before: yes — a flow's team box was held with FLOW_WAITS, naming a Go on that went on in its chat, which is
  // kept to read and refuses the turn: its card's Go on starts the box afresh, and its mark says the chat is kept)
  test("a flow's team box a restart cut is held too, its chat marked kept to read", async () => {
    /** @type {Record<string, number>} */
    const ids = {};
    const { a, runs } = await crashed((arch, c, log, bus) => {
      const team = arch.chainForKey("h:flow-box", { cwd: dir, client: "harness", model: "m-1", kind: "team" }).id;
      arch.mergeMeta(team, { beside: { team: "bug-hunter", name: "Bug Hunter", ask: "hunt", flow: { id: "fl-1", box: "b3" } } });
      ids.cut = cutTurn(arch, team, log, bus, "r-flow", user("Your part: hunt for bugs"), LOGGED);
    });
    assert.deepEqual(resumePlan({ archive: a, kept: await keptOf(runs, a), on: true }), [], "held: it goes on on the person's word");
    assert.deepEqual(a.getTurn(ids.cut).meta.cut.resume, { held: TEAM_WAITS });
    // (fails before: yes — the review of 12-07: the note matched its mark's words, and an older Filament's marks hold
    // others, so a kept chat's cut turn still asked for the message its chat refuses)
    const KEPT = "Filament did not go on by itself: this chat is kept to read: Teams became orchestrators, which lead in the chat they work for";
    assert.equal(openTurnWords({ cutOff: true, cut: a.getTurn(ids.cut).meta.cut }, { kept: true }), `cut off before its reply — Filament stopped while it ran. What it had done is kept from its run's log (2 rounds, 2 tool calls). ${KEPT}`, "no message asked for: the chat runs no turn");
    // Marks an older Filament wrote, in its words (0.9.89's TEAM_WAITS, a flow box's FLOW_WAITS), or none: the chat decides.
    for (const resume of [{ held: "a team beside a chat goes on only when you send it on: Resume… on its card" }, { held: FLOW_WAITS }, undefined])
      assert.equal(openTurnWords({ cutOff: true, cut: { rounds: 1, tools: 0, logged: 1, resume } }, { kept: true }), `cut off before its reply — Filament stopped while it ran. What it had done is kept from its run's log (1 round). ${KEPT}`, JSON.stringify(resume));
    assert.match(openTurnWords({ cutOff: true, cut: { rounds: 1, tools: 0, logged: 1, resume: { held: FLOW_WAITS } } }), /Send a message to go on$/, "a chat that runs: as before");
    await runs.close();
  });

  test("an orchestrator flow box's linked thread chat cut by a restart is held with FLOW_WAITS too", async () => {
    /** @type {Record<string, number>} */
    const ids = {};
    const { a, runs } = await crashed((arch, c, log, bus) => {
      const boxChat = arch.chainForKey("h:flow-orch-box", { cwd: dir, client: "harness", model: "m-1", kind: "interactive" }).id;
      arch.mergeMeta(boxChat, { flowBox: { id: "fl-2", box: "build" } });
      ids.cut = cutTurn(arch, boxChat, log, bus, "r-flow-orch", user("Your part: build it"), LOGGED);
    });
    /** @type {string[]} */
    const asked = [];
    const goesOn = (/** @type {string} */ chainId, /** @type {{ id: string }} */ mark) => (asked.push(`${chainId}:${mark.id}`), true);
    assert.deepEqual(resumePlan({ archive: a, kept: await keptOf(runs, a), on: true, flowGoesOn: goesOn }), [], "held: orchestrator flow boxes go on only on Go on");
    assert.deepEqual(a.getTurn(ids.cut).meta.cut.resume, { held: FLOW_WAITS });
    assert.deepEqual(asked, [`${a.getTurn(ids.cut).chain_id ?? asked[0].split(":")[0]}:fl-2`], "its flow asked by its mark");
    await runs.close();
  });

  // (fails before: yes — the review of p8c's fixes: a box's chat was held for good, its flow ended or gone, and its cut
  // turn's card pointed at a Go on no card offered)
  test("a flow box's chat whose flow ended goes on after a restart as any chat does", async () => {
    /** @type {Record<string, number>} */
    const ids = {};
    let box = "";
    const { a, runs } = await crashed((arch, c, log, bus) => {
      box = arch.chainForKey("h:flow-done-box", { cwd: dir, client: "harness", model: "m-1", kind: "interactive" }).id;
      arch.mergeMeta(box, { flowBox: { id: "fl-3", box: "build" } });
      ids.cut = cutTurn(arch, box, log, bus, "r-flow-done", user("one more thing"), LOGGED);
    });
    assert.deepEqual(resumePlan({ archive: a, kept: await keptOf(runs, a), on: true, flowGoesOn: () => false }), [{ chainId: box, turnId: ids.cut }]);
    assert.equal(heldAtRestart({ meta: { flowBox: { id: "fl-3", box: "build" } } }, () => false, box), null);
    assert.equal(heldAtRestart({ meta: { flowBox: { id: "fl-3", box: "build" } } }, () => true, box), FLOW_WAITS);
    await runs.close();
  });

  // (fails before: yes — the plan asked nothing of the chat: one the person archived went on by itself after a restart,
  // where a wake, a goal's round, the idle check-in and the start's sweep all leave it)
  test("a chat Filament starts no turn in by itself is not gone on with: its cut turn is held, in the rule's own words", async () => {
    let turnId = 0;
    let other = 0;
    /** @type {string[]} */
    const chats = [];
    const { a, chain, runs } = await crashed((arch, c, log, bus) => {
      turnId = cutTurn(arch, c, log, bus, "r-cut", user("turn 2: build the sheet"), LOGGED);
      arch.mergeMeta(c, { archived: true });
      const free = arch.chainForKey("h:not-archived", { cwd: dir, client: "harness", model: "m-1" }).id;
      chats.push(free);
      other = cutTurn(arch, free, log, bus, "r-free", user("turn 1: build the other sheet"), LOGGED);
    });
    const kept = await keptOf(runs, a);
    /** The sessions service's rule, as the server hands it over. @param {string} id */
    const notByItself = (id) => (a.metaOf(id, ["archived"])?.archived ? "the person archived it" : null);
    assert.deepEqual(resumePlan({ archive: a, kept, on: false, notByItself }), [], "off: none");
    assert.equal(a.getTurn(turnId).meta.cut.resume, undefined, "off: nothing is marked");
    assert.deepEqual(resumePlan({ archive: a, kept, on: true, notByItself }), [{ chainId: chats[0], turnId: other }], "the chat beside it goes on");
    assert.deepEqual(a.getTurn(turnId).meta.cut.resume, { held: "the person archived it" });
    assert.deepEqual([a.getTurn(turnId).meta.cut.rounds, a.getTurn(turnId).meta.cut.tools], [2, 2], "the rest of the mark stays");
    assert.equal(a.getTurn(other).meta.cut.resume, "going");
    // The person reads it, so it is said to them (r-itself, 11-12; the line said "the person archived it" until then).
    assert.match(openTurnWords({ cutOff: true, cut: a.getTurn(turnId).meta.cut }), /Filament did not go on by itself: you archived this chat\. Send a message to go on$/);
    assert.ok(chain);
    await runs.close();
  });
});

describe("a clean stop's turns (TG2-D85: resume-cut.js noteRunningAtStop, takeRunningAtStop, stoppedTurns)", () => {
  // (fails before: yes — a clean stop refuses the turn's next round, the turn fails, and the start found nothing cut)
  test("the stop notes the chats whose turn runs; the start reads the note once; no running turn writes none", () => {
    const home = join(dir, `note${++seq}`);
    mkdirSync(home);
    noteRunningAtStop(home, ["c-1", "c-2"], 1234);
    assert.deepEqual(JSON.parse(readFileSync(join(home, RUNNING_AT_STOP), "utf8")), { at: 1234, chains: ["c-1", "c-2"] });
    assert.deepEqual(takeRunningAtStop(home), { at: 1234, chains: ["c-1", "c-2"] });
    assert.equal(existsSync(join(home, RUNNING_AT_STOP)), false, "read once");
    assert.equal(takeRunningAtStop(home), null);
    noteRunningAtStop(home, ["c-1"], 1);
    noteRunningAtStop(home, [], 2);
    assert.equal(existsSync(join(home, RUNNING_AT_STOP)), false, "a stop with nothing running leaves no note behind");
    writeFileSync(join(home, RUNNING_AT_STOP), "{ not json");
    assert.equal(takeRunningAtStop(home), null, "a broken note is none");
    assert.equal(existsSync(join(home, RUNNING_AT_STOP)), false);
  });
  test("each chat noted whose newest turn has no reply and failed, or was cut, is one to go on with; one that finished, that waits, or is gone is not", async () => {
    /** @type {Record<string, number>} */
    const ids = {};
    const { a, chain, runs } = await crashed((arch, c) => {
      ids.failed = arch.beginTurn(c, { requestId: "r-failed", model: "m-1", upstream: "m", client: "harness", window: "harness", userMessage: user("turn 2: build the sheet") }).turnId;
      arch.mergeTurnMeta(ids.failed, { failed: { at: 5, cause: "round 4's model call to m-1 failed: Filament is restarting; try again in a few seconds (HTTP 503)" } });
    });
    const other = a.chainForKey("h:finished", { cwd: dir, client: "harness", model: "m-1" }).id;
    const done = a.beginTurn(other, { requestId: "r-fin", model: "m-1", upstream: "m", client: "harness", window: "harness", userMessage: user("finished in the drain") });
    a.finishTurn(done.turnId, { finalMessage: { role: "assistant", content: [{ type: "text", text: "done" }] } });
    // An earlier try's failure stays on a turn retried in its own row and finished: its reply is what counts.
    a.mergeTurnMeta(done.turnId, { failed: { at: 4, cause: "an earlier try's" } });
    const waiting = a.chainForKey("h:waits", { cwd: dir, client: "harness", model: "m-1" }).id;
    a.beginTurn(waiting, { requestId: "r-wait", model: "m-1", upstream: "m", client: "harness", window: "harness", userMessage: user("asked a question") });
    const outside = a.chainForKey("o:client", { cwd: dir, client: "claude-code", model: "m-1" }).id;
    const o = a.beginTurn(outside, { requestId: "r-out", model: "m-1", upstream: "m", client: "claude-code", window: "claude-code", userMessage: user("an outside client's") });
    a.mergeTurnMeta(o.turnId, { failed: { at: 5, cause: "restarting" } });
    const got = stoppedTurns({ archive: a, runs, chains: [chain, other, waiting, outside, "gone"] });
    assert.deepEqual(got, [{ chainId: chain, turnId: ids.failed, run: "r-failed", tools: 0 }]);
    await runs.close();
  });

  // (fails before: yes — a resume lands on the row of the resume turn it goes on with, which keeps the cut mark of that
  // turn's run: a resume the stop failed before it ran a call was counted the earlier run's calls and went on again,
  // past the guard against a loop; one that ran calls was counted the earlier run's none, and held)
  test("a resume that lands on the row of the cut resume turn it goes on with counts its own run's calls, not the earlier cut's", async () => {
    /**
     * A resume turn a restart cut after `cut` calls, a start keeping them; its resume, on the same row, failed by a
     * clean stop after `ran`. → the turn the next start reads of it, and the plan.
     * @param {number} cut @param {number} ran
     */
    const goneOn = async (cut, ran) => {
      /** @type {Record<string, any>} */
      const ids = {};
      const { a, chain, runs } = await crashed((arch, c, log, bus) => {
        ids.turn = cutTurn(arch, c, log, bus, "r-1", user(RESUME_LINE), cut ? LOGGED : NOTHING, { by: "resume" });
      });
      const kept = await keptOf(runs, a);
      assert.deepEqual([kept[0]?.run, kept[0]?.tools], ["r-1", cut], "the start counts the cut run's calls");
      const resumed = a.beginTurn(chain, { requestId: "r-2", model: "m-1", upstream: "m", client: "harness", window: "harness", running: true, userMessage: user(RESUME_LINE), by: "resume" });
      ids.landed = [resumed.turnId, resumed.isNew];
      runs.startRun({ id: "r-2", kind: "agent-turn", meta: { chain } });
      runs.endRun("r-2", { status: "error", summary: { toolCalls: ran } });
      a.mergeTurnMeta(ids.turn, { failed: { at: 5, cause: "round 2's model call to m-1 failed: Filament is restarting (HTTP 503)" } });
      const noted = stoppedTurns({ archive: a, runs, chains: [chain] });
      const plan = resumePlan({ archive: a, kept: noted, on: true });
      const out = { landed: ids.landed, turn: ids.turn, noted: noted.map((k) => [k.run, k.tools]), plan: plan.length, resume: a.getTurn(ids.turn).meta.cut.resume };
      await runs.close();
      return out;
    };
    const idle = await goneOn(2, 0);
    assert.deepEqual(idle.landed, [idle.turn, false], "the resume lands on the cut resume turn's row");
    assert.deepEqual([idle.noted, idle.plan, idle.resume], [[["r-2", 0]], 0, { held: CUT_AGAIN }], "failed before it ran a call: held, not gone on again");
    const busy = await goneOn(0, 3);
    assert.deepEqual([busy.noted, busy.plan, busy.resume], [[["r-2", 3]], 1, "going"], "failed after its calls: it goes on");
  });
});

describe("a coding agent's question open as Filament stopped (resume-cut.js keepAsk)", () => {
  const choices = [{ id: "pg", label: "Postgres", description: "relational" }, { id: "lite", label: "SQLite", description: "" }];
  const question = (/** @type {any} */ more = {}) => ({ id: "q", header: "Database", prompt: "Which database?", choices, several: false, words: "text", ...more });
  /** An `ask` event as a run's log holds one. @param {string} id @param {any} form @param {any} [more] */
  const ask = (id, form, more = {}) => ev("ask", { round: 1, id, kind: form.kind, tool: "ask", question: "?", waits: true, form: { title: "", questions: [], plan: null, ...form }, ...more }, 160);
  const asks = (/** @type {any[]} */ ...questions) => ({ kind: "question", questions });
  /** A chat whose cut turn's log ends with these events; what its plan leaves of it. @param {any[]} events @param {any} [o] */
  const planned = async (events, { on = true, message = "turn 2", asksAt = /** @type {any} */ (null), alone = null, meta = {}, kind = "coding-agent" } = {}) => {
    let turnId = 0;
    const { a, chain, runs } = await crashed((arch, c, log, bus) => {
      turnId = cutTurn(arch, c, log, bus, "r-asks", user(message), [...LOGGED, ...events], { kind });
      arch.mergeMeta(c, { ...meta, ...(asksAt ? { askedAtStop: asksAt } : {}) });
    });
    const plan = resumePlan({ archive: a, runs, kept: await keptOf(runs, a), on, notByItself: () => alone });
    await runs.close();
    const { paused, askedAtStop } = a.metaOf(chain, ["paused", "askedAtStop"]) || {};
    assert.equal(askedAtStop, undefined, "the stop's word of it is read once");
    return { plan, paused, held: a.getTurn(turnId).meta.cut?.resume?.held };
  };

  // (fails before: yes — Filament sent the chat a turn of its own, and the question the person was reading was gone)
  test("waits on, whether or not cut turns go on: the chat keeps it with its choices, and the agent is told what the next message answers", async () => {
    for (const on of [true, false]) {
      const { plan, paused, held } = await planned([ask("q1", asks(question()))], { on });
      assert.deepEqual([plan, held], [[], ASK_WAITS]);
      assert.deepEqual(paused, {
        kind: "ask", question: "Which database?", cut: true, requestId: "r-asks", at: paused.at,
        pending: { id: "ask:q1", name: "ask", input: { question: "Which database?", options: [{ label: "Postgres", description: "relational" }, { label: "SQLite", description: "" }] } },
      });
      assert.ok(paused.at > 0);
      assert.match(askedNote(paused), /^\[Filament: Filament stopped while you waited[\s\S]*The message here is their answer[\s\S]*Which database\?\n- Postgres\n- SQLite$/);
    }
  });

  test("one answered or withdrawn before the stop, a permission, a link, a secret or an MCP server's own is not kept: the turn goes on", async () => {
    assert.equal((await planned([ask("q1", asks(question()))], { kind: "agent-turn" })).paused, undefined, "what a server asks in a call of Filament's own loop is asked again with the call");
    for (const events of [
      [ask("q1", asks(question())), ev("ask-end", { round: 1, id: "q1", outcome: "answered", words: [] }, 170)],
      [ask("q1", { kind: "permission", questions: [question()] })],
      [ask("q1", { kind: "link" })],
      [ask("q1", asks(question({ words: "secret", choices: [] })))],
      [ask("q1", asks(question()), { waits: false })],
      [ask("q1", { ...asks(question()), from: "mcp-sampling" })],
    ]) {
      const { plan, paused } = await planned(events);
      assert.deepEqual([plan.length, paused], [1, undefined]);
    }
  });

  test("one kept already waits on where Filament stops again before a message answered it", async () => {
    const paused = { kind: "ask", question: "Which port?", pending: { id: "ask:q0", name: "ask", input: { question: "Which port?", options: [] } }, cut: true, requestId: "r-asks", at: 5 };
    const again = await planned([], { meta: { paused } });
    assert.deepEqual([again.plan, again.held, again.paused], [[], ASK_WAITS, paused]);
    assert.equal((await planned([], { meta: { paused: { ...paused, expires: 6 } } })).plan.length, 1, "its time out, the turn goes on");
  });

  test("nor one in a chat Filament starts nothing in, or beside an account change it holds", async () => {
    const { paused, held } = await planned([ask("q1", asks(question()))], { alone: "the person archived it" });
    assert.deepEqual([paused, held], [undefined, "the person archived it"]);
  });

  test("a clean stop ends each run's asks as it ends the run: what waited then is known from its chat, with no log of the run too", async () => {
    const events = [ask("q0", asks(question({ prompt: "Which port?" }))), ask("q1", asks(question())), ev("ask-end", { round: 1, id: "q0", outcome: "cancelled", words: [] }, 170), ev("ask-end", { round: 1, id: "q1", outcome: "cancelled", words: [] }, 171)];
    const kept = [{ id: "q1", ts: 160, form: asks(question()) }];
    for (const logged of [events, []]) assert.equal((await planned(logged, { asksAt: { run: "r-asks", asks: kept } })).paused.question, "Which database?");
    assert.equal((await planned(events, { asksAt: { run: "r-earlier", asks: kept } })).paused, undefined, "another run's asks say nothing of this one");
    assert.equal((await planned(events)).paused, undefined);
  });

  test("a stop keeps on each chat what its turn waits on then, as each look finds it", () => {
    const a = new Archive({ file: join(dir, `asked${++seq}.db`) });
    const [one, two] = ["one", "two"].map((k) => a.chainForKey(`h:${k}`, { cwd: dir, client: "harness", model: "m-1" }).id);
    /** @type {Record<string, any[]>} */
    const waiting = { [one]: [{ ...ask("q1", asks(question())), ts: 7 }, ask("q2", { kind: "permission" })], [two]: [ask("q3", { kind: "permission" })] };
    let kind = "coding-agent";
    const runs = /** @type {any} */ ({ runningIn: (/** @type {string} */ c) => [{ id: c, kind }], waitingAsks: (/** @type {string} */ id) => waiting[id] });
    const kept = (/** @type {string} */ id) => a.metaOf(id, ["askedAtStop"])?.askedAtStop;
    keepAsksAtStop(a, runs, [one, two]);
    assert.deepEqual([kept(one)?.run, kept(one)?.asks.map((/** @type {any} */ x) => [x.id, x.ts, x.form.questions[0].prompt]), kept(two)], [one, [["q1", 7, "Which database?"]], undefined]);
    kind = "agent-turn";
    keepAsksAtStop(a, runs, [one]);
    assert.equal(kept(one), undefined, "Filament's own loop's");
    kind = "coding-agent";
    keepAsksAtStop(a, runs, [one]);
    assert.ok(kept(one));
    a.mergeMeta(two, { paused: { kind: "ask" } });
    assert.deepEqual(a.pausedChats(), [two]);
    const plan = a.db.prepare("EXPLAIN QUERY PLAN SELECT id FROM chains WHERE (CASE WHEN json_valid(meta_json) THEN json_extract(meta_json, '$.paused.kind') END) IS NOT NULL").all();
    assert.match(String(plan[0]?.detail), /chains_paused/, "asked at each look: no chat's meta is read for it");
    waiting[one] = [];
    keepAsksAtStop(a, runs, [one]);
    assert.equal(kept(one), undefined, "answered meanwhile");
    a.close();
  });

  test("a visitor's question waits as long as any of theirs, and a plan is asked them again", async () => {
    const meta = { visitor: "v-1" };
    const { paused } = await planned([ask("q1", asks(question()))], { meta });
    assert.equal(paused.expires - paused.at, 14 * 86_400_000);
    const plan = await planned([ask("q1", { kind: "plan", plan: { name: "Add auth" } })], { meta });
    assert.deepEqual([plan.plan.length, plan.paused], [1, undefined]);
  });

  test("several questions, one that takes more than one choice, and a plan each read as one question the chat can hold", () => {
    const several = question({ prompt: "Which extras?", several: true });
    assert.deepEqual(askedAgain([ask("q1", asks(several))]), { question: "Which extras? (more than one may be chosen)\n- Postgres: relational\n- SQLite", options: [] });
    assert.deepEqual(askedAgain([ask("q1", asks(question(), several)), ask("q2", asks(question({ prompt: "Its name?", choices: [] })))]), {
      question: "1. Which database?\n- Postgres: relational\n- SQLite\n\n2. Which extras? (more than one may be chosen)\n- Postgres: relational\n- SQLite\n\n3. Its name?",
      options: [],
    });
    const plan = askedAgain([ask("q1", { kind: "plan", title: "Ready to code?", plan: { name: "Add auth", overview: "Sessions", text: "1. Sessions", todos: [{ text: "Write it", status: "pending" }] }, questions: [question()] })]);
    assert.deepEqual([plan.question, plan.options.map((o) => o.label)], ["Add auth\n\nSessions\n\n1. Sessions\n\n- Write it", ["Accept the plan", "Reject the plan"]]);
  });

  test("through the app: a stop does not wait the drain out for it, the next start shows it, and the answer begins a turn that knows it was asked", async () => {
    const root = mkdtempSync(join(tmpdir(), "filament-kept-ask-"));
    const log = join(root, "prompts.jsonl");
    const prompts = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
    /** @type {Record<string, string>} */
    let env = {};
    const configure = (/** @type {any} */ cfg) => {
      const fake = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-acp-agent.mjs");
      cfg.upstreams = [{ id: "plain", name: "plain", type: "acp", acp: { command: NODE, args: [fake], env: { FAKE_ACP_LOG: log, FAKE_ACP_ALLOW_LOAD: "1", ...env }, cwdDefault: root, permissions: "allow-all", hints: false } }];
      cfg.routes = [{ match: "plain/*", upstream: "plain", upstreamModel: "{1}", enabled: true }];
      cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      cfg.memory.autopilot = { enabled: false };
    };
    let shim = await startApp({ memory: true, keep: true, configure });
    const dataDir = shim.dataDir;
    const read = async (/** @type {string} */ id) => (await shim.api(`/api/sessions/${id}/transcript`)).json();
    try {
      const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "plain/fake-a", preset: "plain" } })).json()).id);
      const say = (/** @type {string} */ content) => shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false } });
      const asking = say("~elicit").catch(() => null);
      const run = await until(() => shim.app.runs.runningIn(id).find((r) => shim.app.runs.waitingAsks(r.id).length), "the question");
      assert.ok(run);
      const at = Date.now();
      await shim.stop();
      await asking;
      assert.ok(Date.now() - at < 15_000, "sooner than the 20 s a turn at work is given");

      env = { FAKE_ACP_FAIL_KIND: "overloaded" };
      shim = await startApp({ memory: true, keep: true, dataDir, configure });
      assert.deepEqual(await shim.app.resumedAtStart, [], "nothing goes on by itself");
      const tr = await read(id);
      assert.deepEqual([tr.paused.kind, tr.paused.requestId, tr.paused.question, tr.paused.options.map((/** @type {any} */ o) => o.label)], ["ask", run.id, "Which database?", ["Postgres", "SQLite"]]);
      assert.equal(tr.paused.cut, true, "any engine's next turn answers it");
      assert.equal(openTurnWords(tr.turns[0]), "Filament stopped while this turn waited for your answer");
      const status = async () => (await (await shim.api("/api/runs?limit=50")).json()).runs.find((/** @type {any} */ r) => r.id === run.id);
      assert.deepEqual([(await status()).status, (await status()).meta.chain], ["paused", id], "Now lists its chat as waiting");
      const { asks: listed } = await (await shim.api(`/api/sessions/${id}/asks`)).json();
      assert.deepEqual(listed.map((/** @type {any} */ x) => [x.kind, x.question]), [["question", "Which database?"]]);

      // (fails before: yes — an answer that reached no agent took the question with it)
      const { config } = await (await shim.api("/api/state")).json();
      const routed = async (/** @type {any[]} */ routes) => assert.equal((await shim.api("/api/config", { method: "PUT", body: { ...config, routes } })).status, 200);
      await routed([]);
      assert.equal((await say("SQLite")).status, 404);
      assert.equal((await read(id)).paused?.question, "Which database?", "refused before it went anywhere");
      await routed(config.routes);
      assert.ok((await say("SQLite")).status >= 400);
      await until(async () => (await read(id)).paused?.question === "Which database?", "its question to wait again: the agent failed before it read the answer");
      await shim.stop();
      env = {};
      shim = await startApp({ memory: true, keep: true, dataDir, configure });
      await shim.app.resumedAtStart;
      assert.equal((await status()).status, "paused", "and through the next restart");
      const resumed = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { by: "resume", stream: false } });
      assert.deepEqual([resumed.status, (await resumed.json()).byFilament], [409, "asking"], "no turn of Filament's own is the answer");
      const turns = (await read(id)).turns.length;

      const before = prompts().length;
      const answer = await say("SQLite");
      assert.equal(answer.status, 200, await answer.clone().text());
      const heard = prompts().slice(before).join("\n");
      assert.match(heard, /Filament stopped while you waited for the person's answer[\s\S]*Which database\?[\s\S]*SQLite/);
      const after = await read(id);
      assert.deepEqual([after.paused, after.turns.length, after.turns.at(-1).open], [null, turns, false], "the same message again is the failed turn's own");
      assert.notEqual((await status()).status, "paused");

      // (fails before: yes — the question went with its turn, and the agent was told of it with whatever came next)
      const rewound = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "plain/fake-a", preset: "plain" } })).json()).id);
      const post = (/** @type {string} */ path, /** @type {any} */ body = {}) => shim.api(`/api/sessions/${rewound}/${path}`, { method: "POST", body });
      const asked = post("turns", { content: "~elicit", stream: false }).catch(() => null);
      await until(() => shim.app.runs.runningIn(rewound).some((r) => shim.app.runs.waitingAsks(r.id).length), "the second question");
      const stop = shim.app.stop();
      assert.equal(shim.app.stop(), stop, "asked twice, it is one stop");
      await shim.stop();
      await asked;
      shim = await startApp({ memory: true, keep: true, dataDir, configure });
      await shim.app.resumedAtStart;
      const waits = async () => [!!(await read(rewound)).paused, (await (await shim.api("/api/runs?limit=1")).json()).runs.map((/** @type {any} */ r) => [r.meta?.chain, r.status])];
      assert.deepEqual(await waits(), [true, [[rewound, "paused"]]]);
      assert.equal((await post("rewind", { turn: 1, what: "conversation" })).status, 200);
      const [paused, [listed0]] = /** @type {any} */ (await waits());
      assert.deepEqual([paused, listed0?.[1] === "paused"], [false, false]);
      assert.equal((await post("rewind/undo")).status, 200);
      assert.deepEqual(await waits(), [true, [[rewound, "paused"]]], "Undo brings it back, waiting as it did");
      assert.equal((await post("rewind", { turn: 1, what: "conversation" })).status, 200);
      const from = prompts().length;
      assert.equal((await post("turns", { content: "hello", stream: false })).status, 200);
      assert.doesNotMatch(prompts().slice(from).join("\n"), /while you waited for the person's answer/);
    } finally {
      await shim.stop();
      await removeDirs(dataDir, root);
    }
  });
});

describe("the send and what it leaves (resume-cut.js resumeCutTurns)", () => {
  /** A cut turn planned to go on, in a fresh archive. */
  const planned = async () => {
    let turnId = 0;
    const { a, chain, runs } = await crashed((arch, c, log, bus) => {
      turnId = cutTurn(arch, c, log, bus, "r-cut", user("turn 2"), LOGGED);
    });
    const plan = resumePlan({ archive: a, kept: await keptOf(runs, a), on: true });
    await runs.close();
    return { a, chain, turnId, plan };
  };
  test("each chat is sent its turn; a turn taken leaves the mark going", async () => {
    const { a, chain, turnId, plan } = await planned();
    /** @type {string[]} */
    const sent = [];
    const out = await resumeCutTurns({ plan, archive: a, post: async (id) => (sent.push(id), { status: 200, body: null }) });
    assert.deepEqual(sent, [chain]);
    assert.deepEqual(out, [{ chainId: chain, turnId, went: true }]);
    assert.equal(a.getTurn(turnId).meta.cut.resume, "going");
  });
  test("a question the send would ask first leaves the cut turn saying why; a turn already running there clears the mark", async () => {
    const asked = await planned();
    const why = "the conversation is past its compaction line — choose how to make room and send again (Compact and send), or set context.compaction.mode to auto";
    const out = await resumeCutTurns({ plan: asked.plan, archive: asked.a, post: async () => ({ status: 409, body: { error: why, needsCompaction: true } }) });
    assert.deepEqual(out, [{ chainId: asked.chain, turnId: asked.turnId, went: false, why }]);
    assert.deepEqual(asked.a.getTurn(asked.turnId).meta.cut.resume, { refused: why });
    const busy = await planned();
    await resumeCutTurns({ plan: busy.plan, archive: busy.a, post: async () => ({ status: 409, body: { error: "a turn is already running in this session", holder: { window: "harness" } } }) });
    assert.equal(busy.a.getTurn(busy.turnId).meta.cut.resume, undefined, "the person's own message went on with it");
    const down = await planned();
    await resumeCutTurns({ plan: down.plan, archive: down.a, post: async () => { throw new Error("connect ECONNREFUSED"); } });
    assert.deepEqual(down.a.getTurn(down.turnId).meta.cut.resume, { refused: "connect ECONNREFUSED" });
  });
  // (fails before: yes — a refusal in a model wire's shape, its words in `error.message`, was said "[object Object]")
  test("a refusal in a model wire's shape is said in its own words", async () => {
    const wired = await planned();
    const why = "no route for model m-1";
    const out = await resumeCutTurns({ plan: wired.plan, archive: wired.a, post: async () => ({ status: 400, body: { type: "error", error: { type: "invalid_request_error", message: why } } }) });
    assert.deepEqual(out, [{ chainId: wired.chain, turnId: wired.turnId, went: false, why }]);
    assert.deepEqual(wired.a.getTurn(wired.turnId).meta.cut.resume, { refused: why });
  });
});

describe("what the page says (labels.js)", () => {
  test("the cut turn's note says what became of it; the turn Filament sent is Filament's", () => {
    const cut = { cutOff: true, cut: { rounds: 2, tools: 2, logged: 4 } };
    const kept = "cut off before its reply — Filament stopped while it ran. What it had done is kept from its run's log (2 rounds, 2 tool calls)";
    assert.equal(openTurnWords(cut), `${kept}: the agent has it with your next message`, "as before");
    assert.equal(openTurnWords({ ...cut, cut: { ...cut.cut, resume: "going" } }), `${kept}, and Filament went on with it below`);
    assert.equal(openTurnWords({ ...cut, cut: { ...cut.cut, resume: { refused: "the session asks before compacting" } } }), `${kept}: the agent has it with your next message. Filament did not go on by itself: the session asks before compacting. Send a message to go on`);
    assert.equal(openTurnWords({ cutOff: true, cut: { rounds: 0, tools: 0, logged: 0, resume: "going" } }), "cut off before its reply — Filament stopped while it ran. Its run's log shows no work before that, and Filament went on with it below");
    assert.equal(RESUMED_WORDS, "Filament went on by itself — a restart cut off the turn above");
  });
  test("the page draws the turn Filament sent with the row a coding agent's own turn has, and passes the marks through", () => {
    const timeline = readFileSync(new URL("../src/ui/harness/conversation/timeline.js", import.meta.url), "utf8");
    // With the row of the turn Filament started where the chat moved while the turn above ran (switch-marker.test.js).
    assert.match(timeline, /turn\.own \? ownRow\(turn\) : turn\.resumed \? resumedRow\(\) : turn\.by === "unanswered" \? unansweredRow\(turn\) : turn\.by === "switch" \? movedOnRow\(turn\) : turn\.goalRound \? goalRoundRow\(turn\) : turn\.woke \? wokeRow\(turn\) : turn\.synced \? syncRow\(turn\) : turn\.teamResult \? teamResultRow\(turn\) : turn\.flowSaid \? flowSaidRow\(turn\) : turn\.brief \? briefRow\(turn, [^]*?\) : userRow\(/);
    const history = readFileSync(new URL("../src/ui/harness/conversation/history.js", import.meta.url), "utf8");
    assert.match(history, /\.\.\.\(t\.resumed \? \{ resumed: true \} : \{\}\)/);
    assert.match(history, /resume: t\.cut\.resume/);
  });
});

describe("through the app: a restart while a turn ran", () => {
  /** @param {any} folder @param {any} up @param {boolean} [on] */
  const configOf = (folder, up, on = true) => (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.agentLoop = { enabled: true, permissions: "edit", roots: [folder], readerModel: "" };
    cfg.memory.autopilot = { enabled: false };
    if (!on) cfg.sessions = { ...(cfg.sessions || {}), resumeAfterRestart: false };
  };
  /**
   * A chat whose second turn a restart cut off: a real first turn, then what a crash leaves of the second — its
   * archive row still running and its run's log two calls in. → the app started again over the same data.
   * `before(shim, id)`: what the chat is left with as the first app stops.
   * `more`: events the cut run's log holds after its calls. `overrides`: the second app's.
   * @param {any} up @param {string} folder @param {boolean} on @param {(shim: any, id: string) => Promise<void>} [before] @param {any[]} [more] @param {Record<string, any>} [overrides]
   */
  async function restarted(up, folder, on, before, more = [], overrides = {}) {
    let shim = await startApp({ memory: true, keep: true, configure: configOf(folder, up, on) });
    const dataDir = shim.dataDir;
    const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1", preset: "plain" } })).json()).id);
    const one = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "turn 1: hello", stream: false } });
    assert.equal(one.status, 200, await one.clone().text());
    const runId = String(one.headers.get("x-filament-request-id"));
    await shim.app.runs.settled();
    const start = JSON.parse(readFileSync(join(dataDir, "runs", `${runId}.jsonl`), "utf8").split("\n")[0]);
    /** @type {any} */
    const archive = shim.app.memory.archive;
    archive.beginTurn(id, { requestId: "cut-run", model: "m-1", upstream: "m", client: "harness", window: "harness", running: true, userMessage: user("turn 2: build the sheet") });
    await before?.(shim, id);
    await shim.stop();
    const logged = [{ ...start, runId: "cut-run" }, ...[...LOGGED.slice(1), ...more].map((e, i) => ({ ...e, n: i + 2, seq: 0, ts: start.ts + i + 1, runId: "cut-run" }))];
    writeFileSync(join(dataDir, "runs", "cut-run.jsonl"), logged.map((e) => JSON.stringify(e)).join("\n") + "\n");
    up.reset();
    shim = await startApp({ memory: true, keep: true, dataDir, configure: configOf(folder, up, on), overrides });
    return { shim, id, dataDir };
  }

  // (fails before: yes — the restart left the turn waiting for a message: nothing reached the model)
  test("Filament goes on with the cut turn by itself: its message is Filament's, its history the cut turn's work, the page says both", async () => {
    const up = await fakeUpstream(() => anthropicReply("FINISHED THE SHEET", { model: "m-1" }));
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    const { shim, id, dataDir } = await restarted(up, folder, true);
    try {
      const out = await shim.app.resumedAtStart;
      assert.deepEqual(out.map((/** @type {any} */ o) => [o.chainId, o.went]), [[id, true]]);
      await until(async () => {
        const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
        return tr.turns.length === 3 && !tr.turns[2].open;
      }, "the turn Filament sent ended");
      const sent = up.received.filter((c) => c.kind === "anthropic");
      assert.equal(sent.length, 1, "one model call: the resumed turn's");
      const history = sent[0].body.messages.map(textOfMessage).join("\n");
      assert.match(history, /turn 2: build the sheet[\s\S]*Reading the sheet\.[\s\S]*src\/sheet\.js[\s\S]*cut off before its reply[\s\S]*Filament restarted while your last turn was running/);
      const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
      assert.deepEqual([tr.turns[1].cutOff, tr.turns[1].cut.resume], [true, "going"], "the cut turn says Filament went on with it");
      assert.deepEqual([tr.turns[2].resumed, textOfMessage(tr.turns[2].final)], [true, "FINISHED THE SHEET"], "the turn Filament sent, marked, with its reply");
      assert.equal(tr.turns[0].resumed, undefined, "the person's turns are theirs");
      // A second start finds nothing cut, and sends nothing.
      await shim.stop();
      const again = await startApp({ memory: true, keep: true, dataDir, configure: configOf(folder, up, true) });
      try {
        assert.deepEqual(await again.app.resumedAtStart, []);
      } finally {
        await again.stop();
      }
    } finally {
      await shim.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  /** A machine's claim to a drive that goes from one to the next (services/lease.js). @param {string} claims */
  const leaseIn = (claims) => ({ number: 2, left: { version: "1.0.0", clean: true, lastAt: Date.now() }, held: { dir: claims, number: 2, by: "b" }, guard: () => {}, opens: () => {}, onLost: () => {}, release: () => {} });

  test("on a drive that goes from machine to machine a cut turn goes on too, its run ended and no note of it left", async () => {
    const up = await fakeUpstream(() => anthropicReply("FINISHED THE SHEET", { model: "m-1" }));
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    const { shim, id, dataDir } = await restarted(up, folder, true, undefined, [], { lease: leaseIn(folder) });
    try {
      assert.deepEqual((await shim.app.resumedAtStart).map((/** @type {any} */ o) => [o.chainId, o.went]), [[id, true]]);
      assert.match(readFileSync(join(dataDir, "runs", "cut-run.jsonl"), "utf8"), /"type":"run-end"/);
      assert.equal(existsSync(join(dataDir, RUNNING_AT_STOP)), false);
    } finally {
      await shim.stop();
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  test("there, a start whose archive does not open settles nothing: the next one finds the cut turn as it was", async () => {
    const up = await fakeUpstream(() => anthropicReply("FINISHED THE SHEET", { model: "m-1" }));
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    /** @type {string} */
    let archive = "";
    const { shim, id, dataDir } = await restarted(up, folder, true, async (s) => {
      archive = s.app.memory.archive.file;
      const stop = s.stop;
      s.stop = async () => {
        await stop();
        renameSync(archive, `${archive}.kept`);
        writeFileSync(archive, "no database at all, whatever its name says");
        noteRunningAtStop(s.dataDir, ["another chat"]);
      };
    }, [], { lease: leaseIn(folder) });
    try {
      assert.deepEqual([await shim.app.resumedAtStart, shim.app.memory.archive], [[], null]);
      assert.doesNotMatch(readFileSync(join(dataDir, "runs", "cut-run.jsonl"), "utf8"), /"type":"run-end"/);
      await shim.stop();
      assert.deepEqual(takeRunningAtStop(dataDir, { keep: true })?.chains, ["another chat"]);
      renameSync(`${archive}.kept`, archive);
      const again = await startApp({ memory: true, keep: true, dataDir, configure: configOf(folder, up, true), overrides: { lease: leaseIn(folder) } });
      try {
        assert.deepEqual((await again.app.resumedAtStart).map((/** @type {any} */ o) => [o.chainId, o.went]), [[id, true]]);
      } finally {
        await again.stop();
      }
    } finally {
      await shim.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  // (fails before: yes — the message stood on the cut turn as never read, and no model call held it)
  for (const on of [true, false])
    test(`a message typed into the cut turn and never read goes with the ${on ? "turn Filament sends" : "person's next message"}, once`, async () => {
      const up = await fakeUpstream(() => anthropicReply("DONE", { model: "m-1" }));
      const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
      const { shim, id, dataDir } = await restarted(up, folder, on, undefined, [ev("steer", { id: "s9", kind: "note", text: "leave the footer alone", from: "harness" })]);
      const say = async (/** @type {string} */ content) => {
        const r = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false } });
        assert.equal(r.status, 200, await r.clone().text());
      };
      try {
        const out = await shim.app.resumedAtStart;
        assert.equal(out.length, on ? 1 : 0);
        if (on)
          await until(async () => {
            const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
            return tr.turns.length === 3 && !tr.turns[2].open;
          }, "the turn Filament sent ended");
        else await say("go on");
        const newest = textOfMessage(up.received.filter((c) => c.kind === "anthropic")[0].body.messages.at(-1));
        assert.match(newest, on ? /leave the footer alone[\s\S]*Filament restarted while your last turn was running/ : /leave the footer alone[\s\S]*go on/);
        const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
        assert.deepEqual([tr.turns[2].shellExits, tr.turns[2].shellNote], [1, 1]);
        await say("and then?");
        const last = up.received.filter((c) => c.kind === "anthropic").at(-1)?.body.messages;
        assert.doesNotMatch(textOfMessage(last.at(-1)), /leave the footer alone/, "told once");
      } finally {
        await shim.stop();
        await up.close();
        await removeDirs(dataDir, folder);
      }
    });

  test("with sessions.resumeAfterRestart off the cut turn waits for a message, as before", async () => {
    const up = await fakeUpstream(() => anthropicReply("DONE", { model: "m-1" }));
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    const { shim, id, dataDir } = await restarted(up, folder, false);
    try {
      assert.deepEqual(await shim.app.resumedAtStart, []);
      assert.equal(up.received.filter((c) => c.kind === "anthropic").length, 0, "no model call");
      const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
      assert.deepEqual([tr.turns.length, tr.turns[1].cutOff, tr.turns[1].cut.resume], [2, true, undefined]);
    } finally {
      await shim.stop();
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  // (fails before: yes — an archived chat's cut turn went on by itself after a restart: a model call in a chat the
  // person put away, where its wakes, its goal's rounds and its idle check-in all wait)
  test("a chat the person archived is not gone on with: no turn is sent, its cut turn says why, a resume asked of it is refused, and the report it was owed waits for its next turn", async () => {
    const up = await fakeUpstream(() => anthropicReply("DONE", { model: "m-1" }));
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    const REPORT = '[Filament: sub-agent sa_cut1 ("Audit") reported:]\n\nSUB REPORT: the folder is clean.';
    const { shim, id, dataDir } = await restarted(up, folder, true, async (first, chat) => {
      // A report waits for its agent, owed a wake, as the stop cuts its turn; and the person archived the chat.
      first.app.sessions.saveSubagentQueue(chat, [{ text: REPORT, from: "sa_cut1", description: "Audit", kind: "report", wakes: true }]);
      const r = await first.api(`/api/sessions/${chat}/settings`, { method: "PATCH", body: { patch: { display: { archived: true } } } });
      assert.equal(r.status, 200, await r.clone().text());
    });
    const modelCalls = () => up.received.filter((c) => c.kind === "anthropic").length;
    try {
      assert.deepEqual(await shim.app.resumedAtStart, [], "no turn is sent");
      const swept = await shim.app.owedWokenAtStart;
      assert.deepEqual(swept.map((/** @type {any} */ x) => [x.chainId, x.woke, x.why]), [[id, false, "the person archived it"]], "nor is it woken for its report");
      assert.equal(modelCalls(), 0, "no model call");
      const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
      assert.deepEqual([tr.turns.length, tr.turns[1].cutOff, tr.turns[1].cut.resume], [2, true, { held: "the person archived it" }]);
      // The route a resume takes keeps the rule too, as a wake's and a goal round's do.
      const asked = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { by: "resume", stream: false } });
      assert.equal(asked.status, 409, await asked.clone().text());
      assert.match((await asked.json()).error, /the chat is archived, and Filament starts no turn in it by itself/);
      assert.equal(modelCalls(), 0, "still none");
      // What it was owed is kept: the report waits in its queue, for the chat's next turn.
      assert.equal((await (await shim.api(`/api/sessions/${id}/subagents`)).json()).queued, 1);
      // A second start sends it nothing either, and the report still waits.
      await shim.stop();
      const again = await startApp({ memory: true, keep: true, dataDir, configure: configOf(folder, up, true) });
      try {
        assert.deepEqual(await again.app.resumedAtStart, []);
        await again.app.owedWokenAtStart;
        assert.equal(modelCalls(), 0);
        // Their next message carries the report, and the cut turn's work.
        const sent = await again.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "turn 3: go on", stream: false } });
        assert.equal(sent.status, 200, await sent.clone().text());
        const history = up.received.filter((c) => c.kind === "anthropic").at(-1)?.body.messages.map(textOfMessage).join("\n") || "";
        assert.match(history, /turn 2: build the sheet[\s\S]*Reading the sheet\.[\s\S]*SUB REPORT: the folder is clean\.[\s\S]*turn 3: go on/);
      } finally {
        await again.stop();
      }
    } finally {
      await shim.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  test("a resume asked of a chat with nothing cut is refused in words, and sends nothing", async () => {
    const up = await fakeUpstream(() => anthropicReply("DONE", { model: "m-1" }));
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    const shim = await startApp({ memory: true, configure: configOf(folder, up, true) });
    try {
      const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1", preset: "plain" } })).json()).id);
      const r = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { resume: true, stream: false } });
      assert.equal(r.status, 409);
      assert.match((await r.json()).error, /nothing to go on with: the chat's newest turn was not cut off by a restart/);
      assert.equal(up.received.filter((c) => c.kind === "anthropic").length, 0);
    } finally {
      await shim.stop();
      await up.close();
      await removeDirs(folder);
    }
  });

  // (fails before: yes — TG2-D85: the drive's clean restart sent nothing; the turn had failed, "Filament is restarting")
  test("a clean stop between rounds: the turn fails on the stop's refusal, and the next start goes on with it, its work in the history", async () => {
    let n = 0;
    const up = await fakeUpstream((call) => {
      if (call.kind !== "anthropic") return undefined;
      n++;
      // Round 1 runs a command that takes three seconds; the stop comes while it runs.
      if (n === 1) return anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [{ type: "text", text: "Building the sheet." }, { type: "tool_use", id: "b1", name: "bash", input: { command: 'node -e "setTimeout(() => {}, 3000)"' } }] });
      return anthropicReply("FINISHED AFTER THE RESTART", { model: "m-1" });
    });
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    const configure = (/** @type {any} */ cfg) => {
      configOf(folder, up, true)(cfg);
      cfg.agentLoop.permissions = "auto";
    };
    let shim = await startApp({ memory: true, keep: true, configure });
    const dataDir = shim.dataDir;
    try {
      const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1", preset: "plain" } })).json()).id);
      const turn = shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "turn 1: build the sheet", stream: true } }).then((r) => r.text()).catch(() => "");
      await until(async () => {
        const runs = (await (await shim.api("/api/runs?limit=5")).json()).runs || [];
        const run = runs.find((/** @type {any} */ r) => r.kind === "agent-turn");
        if (!run) return false;
        const ev = (await (await shim.api(`/api/runs/${run.id}/events?since=0&limit=500`)).json()).events || [];
        return ev.some((/** @type {any} */ e) => e.type === "tool-start" && e.name === "bash");
      }, "the command runs");
      await shim.stop();
      await turn;
      const noted = JSON.parse(readFileSync(join(dataDir, RUNNING_AT_STOP), "utf8"));
      assert.deepEqual(noted.chains, [id], "the stop noted the chat whose turn ran");
      shim = await startApp({ memory: true, keep: true, dataDir, configure });
      const out = await shim.app.resumedAtStart;
      assert.deepEqual(out.map((/** @type {any} */ o) => [o.chainId, o.went]), [[id, true]]);
      assert.equal(existsSync(join(dataDir, RUNNING_AT_STOP)), false, "the note is read once");
      await until(async () => {
        const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
        return tr.turns.length === 2 && !tr.turns[1].open;
      }, "the turn Filament sent ended");
      const sent = up.received.filter((c) => c.kind === "anthropic");
      const history = sent.at(-1)?.body.messages.map(textOfMessage).join("\n") || "";
      assert.match(history, /turn 1: build the sheet[\s\S]*Building the sheet\.[\s\S]*this turn failed: [\s\S]*Filament is restarting[\s\S]*Filament restarted while your last turn was running/);
      const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
      assert.ok(tr.turns[0].failed, "the first turn failed on the stop's refusal");
      assert.deepEqual([tr.turns[1].resumed, textOfMessage(tr.turns[1].final)], [true, "FINISHED AFTER THE RESTART"]);
    } finally {
      await shim.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  // (fails before: yes — t-stop-loop: a command that outlived the drain ran on past Filament's stop, its turn never
  // ended, and what the turn had done reached no history: the next start went on without it)
  test("a clean stop past its drain cuts a turn mid-command: the command ends with the stop, the turn fails in Filament's words keeping its work, and the next start goes on with it", async () => {
    let n = 0;
    const up = await fakeUpstream((call) => {
      if (call.kind !== "anthropic") return undefined;
      n++;
      // Round 1 runs a command that would take a minute, and one after it; the stop comes while the first runs.
      if (n === 1)
        return anthropicReply("", {
          model: "m-1",
          stop: "tool_use",
          blocks: [
            { type: "text", text: "Building the sheet." },
            { type: "tool_use", id: "b1", name: "bash", input: { command: `node -e "require('fs').writeFileSync('started.txt', '1'); setTimeout(() => {}, 60000)"` } },
            { type: "tool_use", id: "b2", name: "bash", input: { command: "echo after" } },
          ],
        });
      return anthropicReply("FINISHED AFTER THE RESTART", { model: "m-1" });
    });
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    const configure = (/** @type {any} */ cfg) => {
      configOf(folder, up, true)(cfg);
      cfg.agentLoop.permissions = "auto";
    };
    let shim = await startApp({ memory: true, keep: true, configure });
    const dataDir = shim.dataDir;
    try {
      const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1", preset: "plain" } })).json()).id);
      const turn = shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "turn 1: build the sheet", stream: true } }).then((r) => r.text()).catch(() => "");
      await until(() => existsSync(join(folder, "started.txt")), "the command runs", { timeoutMs: 30_000 });
      const began = Date.now();
      await shim.stop({ drainMs: 500 });
      assert.ok(Date.now() - began < 40_000, "the stop did not wait out the command");
      await turn;
      assert.equal(n, 1, "the cut turn asked its model nothing more");
      shim = await startApp({ memory: true, keep: true, dataDir, configure });
      assert.deepEqual((await shim.app.resumedAtStart).map((/** @type {any} */ o) => [o.chainId, o.went]), [[id, true]]);
      await until(async () => {
        const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
        return tr.turns.length === 2 && !tr.turns[1].open;
      }, "the turn Filament sent ended");
      const history = up.received.filter((c) => c.kind === "anthropic").at(-1)?.body.messages.map(textOfMessage).join("\n") || "";
      assert.match(history, /turn 1: build the sheet[\s\S]*Building the sheet\.[\s\S]*Not run: Filament stopped before it ran\.[\s\S]*this turn failed: [\s\S]*Filament stopped while this turn ran[\s\S]*Filament restarted while your last turn was running/);
      const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
      assert.ok(tr.turns[0].failed, "the cut turn failed, in Filament's words");
      assert.deepEqual([tr.turns[1].resumed, textOfMessage(tr.turns[1].final)], [true, "FINISHED AFTER THE RESTART"]);
    } finally {
      await shim.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  // (fails before: yes — the review of t-stop-loop: the cut turn's message, which carried the command's end, stays in the
  // next start's history as a turn the restart cut off, and the stop's wait for the cut turns kept the end it gave back
  // too: the turn that went on heard it twice)
  test("a turn the stop cut in its first model call keeps the command's end its message carried: the turn that goes on hears it once, in the cut turn's message", async () => {
    /** @type {() => void} */
    let release = () => {};
    const held = new Promise((r) => (release = () => r(undefined)));
    let n = 0;
    const up = await fakeUpstream(async (call) => {
      if (call.kind !== "anthropic") return undefined;
      // The cut turn's first call never answers: the stop cuts it.
      if (++n === 1) await held;
      return anthropicReply("TOLD AFTER THE RESTART", { model: "m-1" });
    });
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    let shim = await startApp({ memory: true, keep: true, configure: configOf(folder, up, true) });
    const dataDir = shim.dataDir;
    try {
      const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1", preset: "plain" } })).json()).id);
      // A command's end waits untold, to ride the chat's next turn (wake: false, so nothing sends a turn for it).
      tellLater({ session: id, agent: null }, { id: "bg_owed", command: "make sheet", code: 0, text: "[Filament: your background command bg_owed ended (exit 0): the sheet is built]" }, { wake: false });
      const turn = shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "turn 1: check the sheet", stream: true } }).then((r) => r.text()).catch(() => "");
      const first = await until(() => up.received.find((c) => c.kind === "anthropic"), "the turn's first model call");
      assert.match(first?.body.messages.map(textOfMessage).join("\n") || "", /the sheet is built/, "its first request carried the end");
      const given = shim.app.sessions.turnsEnded();
      await shim.stop({ drainMs: 500 });
      await turn;
      release();
      // The next start is a new process, which holds nothing of this one's: what the cut turn gave back after the stop
      // had cleared the commands' registry would otherwise still be there for the next app in this one.
      await given;
      await disposeBackgroundShells();
      shim = await startApp({ memory: true, keep: true, dataDir, configure: configOf(folder, up, true) });
      assert.deepEqual((await shim.app.resumedAtStart).map((/** @type {any} */ o) => [o.chainId, o.went]), [[id, true]]);
      await until(async () => {
        const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
        return tr.turns.length === 2 && !tr.turns[1].open;
      }, "the turn Filament sent ended");
      const said = up.received.filter((c) => c.kind === "anthropic").at(-1)?.body.messages.map(textOfMessage).join("\n") || "";
      assert.match(said, /the sheet is built\]\nturn 1: check the sheet/, "the cut turn's message, with the end it carried, is in the history");
      assert.equal(said.split("the sheet is built").length - 1, 1, "the end is heard once");
    } finally {
      release();
      await shim.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  // (fails before: yes — the review of t-stop-loop: the stop stopped keeping what the chats are owed while the turns it
  // cut were still ending, so what one gave back as it ended lived in memory alone, and the next start never told it)
  test("what a chat's turn the stop cut gives back as it ends is kept for the next start, however long after the cut it ends", async () => {
    const up = await fakeUpstream(() => anthropicReply("ok", { model: "m-1" }));
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    let shim = await startApp({ memory: true, keep: true, configure: configOf(folder, up, true) });
    const dataDir = shim.dataDir;
    try {
      const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1", preset: "plain" } })).json()).id);
      // The chat's turn ends a moment after the stop cut it, and gives back what its start had taken that no history
      // holds, as a loop's turn cut in its first call gives back its start's news (turn.js `startTook`).
      const ends = shim.app.sessions.turnsEnded;
      const item = { id: "bg_owed", command: "make sheet", code: 0, agent: null, text: "[Filament: your background command bg_owed ended (exit 0): the sheet is built]", quiet: true };
      shim.app.sessions.turnsEnded = () =>
        ends()
          .then(() => new Promise((r) => setTimeout(r, 300)))
          .then(() => untellShellExits({ session: id, agent: null }, { items: [item], lost: 0 }));
      await shim.stop({ drainMs: 500 });
      // The next start is a new process, which holds nothing of this one's.
      await disposeBackgroundShells();
      shim = await startApp({ memory: true, keep: true, dataDir, configure: configOf(folder, up, true) });
      await until(() => peekShellExits({ session: id, agent: null }).some((x) => x.id === "bg_owed") || null, "the end, kept, waiting untold for the chat's next turn");
    } finally {
      await shim.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  // (fails before: yes — the review of t-stop-loop: a round the stop cut as it streamed dropped what it had said, which
  // the person had read: the kept turn and the history after the restart went without it)
  test("a round the stop cuts as it streams keeps what it had said: the next start's history holds its words", async () => {
    const enc = new TextEncoder();
    let n = 0;
    const up = await fakeUpstream((call) => {
      if (call.kind !== "anthropic") return undefined;
      n++;
      if (n === 1) return anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [{ type: "tool_use", id: "r1", name: "read", input: { path: "sheet.txt" } }] });
      if (n > 2) return anthropicReply("FINISHED AFTER THE RESTART", { model: "m-1" });
      // Round 2 says a few words, then holds its stream open: the stop cuts it there.
      const parts = [...textOpen(), textDelta("Half the sheet checks out")];
      let i = 0;
      const body = new ReadableStream({ pull: (c) => (i < parts.length ? c.enqueue(enc.encode(parts[i++])) : new Promise(() => {})) });
      return /** @type {any} */ ({ status: 200, headers: { "content-type": "text/event-stream" }, body });
    });
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    writeFileSync(join(folder, "sheet.txt"), "rows\n");
    const configure = (/** @type {any} */ cfg) => {
      configOf(folder, up, true)(cfg);
      cfg.agentLoop.permissions = "auto";
    };
    let shim = await startApp({ memory: true, keep: true, configure });
    const dataDir = shim.dataDir;
    try {
      const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1", preset: "plain" } })).json()).id);
      const turn = shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "turn 1: check the sheet", stream: true } });
      // The words reach the page before the stop.
      const reader = /** @type {ReadableStreamDefaultReader<Uint8Array>} */ ((await turn).body?.getReader());
      let seen = "";
      await until(async () => {
        const { value, done } = await reader.read();
        seen += new TextDecoder().decode(value || new Uint8Array());
        return done || seen.includes("Half the sheet checks out");
      }, "the round's words on the page");
      await shim.stop({ drainMs: 500 });
      await reader.cancel().catch(() => {});
      shim = await startApp({ memory: true, keep: true, dataDir, configure });
      assert.deepEqual((await shim.app.resumedAtStart).map((/** @type {any} */ o) => o.went), [true]);
      await until(async () => {
        const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
        return tr.turns.length === 2 && !tr.turns[1].open;
      }, "the turn Filament sent ended");
      const history = up.received.filter((c) => c.kind === "anthropic").at(-1)?.body.messages.map(textOfMessage).join("\n") || "";
      assert.match(history, /turn 1: check the sheet[\s\S]*rows[\s\S]*Half the sheet checks out[\s\S]*Filament stopped while this turn ran[\s\S]*Filament restarted while your last turn was running/);
    } finally {
      await shim.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  test("a turn the stop failed before it did any work: Filament's turn carries its message again, then Filament's line", async () => {
    const up = await fakeUpstream(() => anthropicReply("DONE AGAIN", { model: "m-1" }));
    const folder = mkdtempSync(join(tmpdir(), "filament-resume-cwd-"));
    let shim = await startApp({ memory: true, keep: true, configure: configOf(folder, up, true) });
    const dataDir = shim.dataDir;
    try {
      const id = String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1", preset: "plain" } })).json()).id);
      const one = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "turn 1: hello", stream: false } });
      assert.equal(one.status, 200, await one.clone().text());
      /** @type {any} */
      const archive = shim.app.memory.archive;
      const t2 = archive.beginTurn(id, { requestId: "failed-run", model: "m-1", upstream: "m", client: "harness", window: "harness", userMessage: user("turn 2: build the sheet") }).turnId;
      archive.mergeTurnMeta(t2, { failed: { at: Date.now(), cause: "round 1's model call to m-1 failed: Filament is restarting; try again in a few seconds (HTTP 503)" } });
      await shim.stop();
      noteRunningAtStop(dataDir, [id]);
      up.reset();
      shim = await startApp({ memory: true, keep: true, dataDir, configure: configOf(folder, up, true) });
      assert.deepEqual((await shim.app.resumedAtStart).map((/** @type {any} */ o) => o.went), [true]);
      await until(async () => {
        const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
        return tr.turns.length === 3 && !tr.turns[2].open;
      }, "the turn Filament sent ended");
      const last = up.received.filter((c) => c.kind === "anthropic")[0].body.messages.at(-1);
      assert.match(textOfMessage(last), /turn 2: build the sheet[\s\S]*Filament restarted while your last turn was running/);
      const tr = await (await shim.api(`/api/sessions/${id}/transcript`)).json();
      assert.equal(tr.turns[2].resumed, true, "drawn as Filament's: the message it carries again is above, in the failed turn");
    } finally {
      await shim.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, folder);
    }
  });

  test("the server keeps the cut turns as memory opens, once it listens, and sends their turns after", () => {
    const src = readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
    const open = src.indexOf("const openMemory = async () => {");
    const after = src.indexOf("const afterListening = ");
    assert.ok(open > 0 && src.indexOf("onKept:") > open && src.indexOf("onKept:") < after, "the kept turns are collected as memory opens");
    assert.ok(src.indexOf("resumeCutTurns(", after) > src.indexOf("await (openingNow = openMemory());", after), "sent once memory has opened");
    // Where the data folder goes from machine to machine, one that dies at any moment here leaves the run open, or the note.
    const [noted, ended] = ["noteGoing();", "endsLater.splice(0)"].map((s) => src.indexOf(s, after));
    assert.ok(noted > src.indexOf("resumePlan({", after) && ended > noted && src.indexOf("resumeCutTurns(", after) > ended, "planned, noted, its run ended, then sent");
    const listen = src.indexOf("listening = { host:");
    assert.ok(listen > 0 && src.indexOf("afterListening(", listen) > listen, "which follows the listen");
    // A clean stop notes its running chats first, before it drains (TG2-D85), with what memory's open has not sent on
    // yet (`noteAtStop`, which writes the note: start-listens-first.test.js holds its behaviour).
    const stop = src.indexOf("stop({ drainMs");
    assert.ok(stop > 0 && src.indexOf("noteAtStop(", stop) > stop && src.indexOf("noteAtStop(", stop) < src.indexOf("draining = true", stop), "noted before the drain");
    assert.match(src, /const noteAtStop = [\s\S]*?takeRunningAtStop\(dataDir, \{ keep: !!lease \}\)[\s\S]*?noteRunningAtStop\(dataDir, /, "through the note a clean stop leaves, the last one's kept until then on a drive that moves");
    assert.ok(src.indexOf("takeRunningAtStop(", open) > open && src.indexOf("takeRunningAtStop(", open) < after, "read as memory opens");
  });
});
