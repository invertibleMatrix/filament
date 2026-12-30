// What an open chat holds, has cost and keeps in its cache, as the phone puts it together: of the turn that runs, of the
// one that ended last, and of what its machine weighs once the chat was compacted or moves to another model.
import { contextOf } from "../../src/chat/context";
import { farOf } from "../../src/chat/far";
import { figuresOf } from "../../src/chat/figures";
import { createGauge } from "../../src/chat/gauge";
import type { Turn } from "../../src/chat/reading";
import { createWeighing, stateOf } from "../../src/chat/weigh";
import { bookOf, setupOf } from "../../src/composer/setup";
import models from "../../src/sample/models.json";
import { sampleFigures } from "../../src/sample/beside";
import { KEY, settle, there, turn } from "./there";

beforeEach(() => { jest.useFakeTimers({ now: 1_800_000_600_000 }); });
afterEach(() => { jest.useRealTimers(); });

const book = bookOf(models.answer as never, { agents: models.accounts } as never, { upstreams: models.upstreams } as never, { shipped: [], saved: [] } as never);
const [CODER, OWN] = ["claude/claude-opus-5-6", "openrouter/z-ai/glm-5.3"];
/** A chat set to run on that model, as its machine says it. */
function set(model: string, more: Record<string, unknown> = {}) {
  const flat = { "model.name": model, "context.compaction.thresholdPercent": 85, ...more };
  const doc = { ...sampleFigures({ id: "chat:c", ranOn: { upstream: model.split("/")[0] }, when: Date.now() } as never, model), flat, effective: { model: { name: model }, context: { compaction: { thresholdPercent: 85 } } }, sources: { "model.name": "session" }, hash: model };
  return setupOf({ model }, doc as never, book, Date.now());
}
const held = (tokens: number, model: string, more: object = {}) => ({ model, upstream: model.split("/")[0], held: tokens, context: { held: tokens, window: 200_000 }, ...more });
async function turnsOf(...all: { facts?: object; settingsHash?: string }[]): Promise<readonly Turn[]> {
  const { chats, chat } = there({ turns: all.map((one, i) => turn(i + 1, one)) });
  chats.show(KEY);
  await settle();
  return chat.now.get().turns;
}
const still = () => createGauge().now.get();
const NONE = { state: "", turns: 0, after: null, move: null };
const of = (setup: ReturnType<typeof set>, turns: readonly Turn[], more: Partial<Parameters<typeof figuresOf>[0]> = {}) => figuresOf({ setup, book, turns, gauge: still(), weighed: NONE, cache: null, ...more });

const inside = { parts: [{ part: "own", tokens: 30_000, n: 1 }, { part: "person", tokens: 60_000, n: 1 }], last: { turn: 3, at: 1_800_000_000_000, before: 168_000, after: 21_000, summary: 0, back: 0 } };

describe("the context it holds", () => {
  it("is what its newest counted turn says, and says of which request", async () => {
    const turns = await turnsOf({ facts: held(40_000, CODER), settingsHash: CODER }, { facts: held(90_000, CODER), settingsHash: CODER }, { facts: {}, settingsHash: CODER });
    const { face, newest, agent, who } = of(set(CODER), turns);
    expect(face).toMatchObject({ tokens: 90_000, window: 200_000, text: "45%", tone: "" });
    expect({ newest, agent, who }).toEqual({ newest: "r2", agent: true, who: "Claude Code" });
  });

  it("is what its machine weighed since a compaction, until a turn counts again", async () => {
    const [setup, turns] = [set(OWN), await turnsOf({ facts: held(150_000, OWN), settingsHash: OWN })];
    const asked: string[] = [];
    const weighing = createWeighing(async (path) => (asked.push(path), { current: { compactedSince: true, whole: 12_000, window: 200_000 } }));
    const state = stateOf(setup.settings, turns);
    await weighing.look(state, 1);
    await weighing.look(state, 1);
    expect(asked).toEqual(["/compose?dry=1"]);
    const figures = of(setup, turns, { weighed: weighing.now.get() });
    expect(figures.face.tokens).toBe(12_000);
    // What the request before it was made of is not what the chat holds now.
    expect(figures.newest).toBe("");
    // Another try of the same turn counts for itself.
    const [last] = turns;
    expect(of(setup, [{ ...last!, requestIds: ["r1", "r1b"], facts: held(80_000, OWN) } as Turn], { weighed: weighing.now.get() }).face.tokens).toBe(80_000);
    expect(of(setup, [...turns, { ...turns[0]!, n: 2, turnId: 2 } as Turn], { weighed: weighing.now.get() }).face.tokens).toBe(150_000);
  });

  it("asks again for a weighing that did not come", async () => {
    let there = false;
    const asked: string[] = [];
    const weighing = createWeighing(async (path) => { asked.push(path); if (!there) throw new Error("Lost"); return {}; });
    await weighing.look("a", 1);
    there = true;
    await weighing.look("a", 1);
    await weighing.look("a", 1);
    expect(asked).toHaveLength(2);
  });

  it("draws the line in the window of who reads next, while a change of its model moves the chat", async () => {
    const [setup, turns] = [set(OWN), await turnsOf({ facts: held(90_000, CODER), settingsHash: CODER })];
    // Before its machine said where it moves: a figure of the side that answered last.
    expect(of(setup, turns).live.move).toMatchObject({ pending: true });
    const weighing = createWeighing(async (path) => (path === "/switch/next" ? { move: { from: "Claude Code", fromAgent: true, to: OWN, loop: true, window: 400_000, usable: 400_000, starts: 30_000 } } : { moving: { fromAgent: true }, current: { compactedSince: true, whole: 30_000, window: 400_000 } }));
    await weighing.look(stateOf(setup.settings, turns), 1);
    const figures = of(setup, turns, { weighed: weighing.now.get() });
    expect(figures.agent).toBe(true);
    // Not what the next reader starts with.
    expect(figures.face.tokens).toBe(90_000);
    expect(figures.face.next).toMatchObject({ window: 400_000, line: { tokens: 340_000 } });
    const said = contextOf(figures, { setup, book, inside, record: null, asks: false });
    expect(said.parts).toHaveLength(2);
    expect(said.line).toMatchObject({ on: "GLM-5.3", tokens: 340_000 });
    expect(said.left).toBeNull();
  });
});

describe("a turn that runs", () => {
  it("has just used its cache as it begins", async () => {
    const gauge = createGauge();
    const turns = await turnsOf({ facts: held(90_000, OWN), settingsHash: OWN });
    const setup = set(OWN);
    setup.settings!.usage!.last!.at = Date.now() - 3_600_000;
    const cold = () => of(setup, turns, { gauge: gauge.now.get() }).cache.coldNow();
    expect(cold()).toBe(true);
    gauge.begin(Date.now());
    expect(cold()).toBe(false);
  });

  it("says what it holds as it goes, a second at the soonest, and what stood last once it is over", () => {
    const gauge = createGauge();
    const saw: number[] = [];
    gauge.now.subscribe(() => saw.push(gauge.now.get().liveHeld));
    gauge.begin(1);
    gauge.met({ kind: "coding-agent", meta: { model: CODER, upstream: "claude" } });
    for (let i = 1; i <= 40; i++) {
      gauge.hears({ type: "held", tokens: i * 1000, window: 200_000 });
      jest.advanceTimersByTime(100);
    }
    const told = saw.length;
    expect(told).toBeLessThan(10);
    expect(gauge.now.get()).toMatchObject({ streaming: true, kind: "coding-agent", upstream: "claude", liveWindow: 200_000 });
    gauge.hears({ type: "speed", tps: 61 });
    gauge.hears({ type: "held", tokens: 77_000, window: 200_000 });
    gauge.over();
    expect(saw).toContain(77_000);
    expect(gauge.now.get()).toMatchObject({ streaming: false, liveHeld: 0, tps: 61 });
    gauge.begin(2);
    expect(gauge.now.get()).toMatchObject({ streaming: true, tps: 0, kind: "" });
  });

  it("is counted on the side that runs it, whatever the next message goes to", async () => {
    const turns = await turnsOf({ facts: held(90_000, OWN), settingsHash: OWN });
    const gauge = createGauge();
    gauge.begin(1);
    gauge.met({ kind: "coding-agent", meta: { model: CODER, upstream: "claude" } });
    gauge.hears({ type: "held", tokens: 120_000, window: 200_000 });
    jest.advanceTimersByTime(1000);
    const { agent, face } = of(set(OWN), turns, { gauge: gauge.now.get() });
    expect(agent).toBe(true);
    expect(face).toMatchObject({ tokens: 120_000, text: "≈60%" });
  });
});

describe("the Context sheet", () => {
  const said = async (setup: ReturnType<typeof set>, facts: object, more: object = {}) => contextOf(of(setup, await turnsOf({ facts, settingsHash: setup.model })), { setup, book, inside: null, record: null, asks: false, ...more });

  it("shares the window among what fills it, and says the room before the line", async () => {
    const context = await said(set(CODER), held(90_000, CODER), { inside });
    expect(context).toMatchObject({ title: "Opus 5.6 · 200K window", figure: "45%", of: "90K of 200K", line: { percent: 85, tokens: 170_000, on: "" }, left: { words: "80K" }, agent: true });
    expect(context.parts.map(({ words, far }) => [words, Math.round(far * 100)])).toEqual([["30K", 15], ["60K", 30]]);
    expect(context.cut).toMatchObject({ figures: "168K → 21K", words: "Filament put nothing back" });
  });

  it("offers no way where its client makes room by itself, and none while it waits for an answer", async () => {
    const setup = set(CODER);
    expect((await said(setup, held(90_000, CODER), { asks: true })).does).toMatchObject({ reset: false, compact: expect.stringContaining("answer it first") });
    const client = set(CODER, { "model.name": CODER });
    Object.assign(client.settings!, { native: false });
    expect(await said(client, held(90_000, CODER), { windows: [{ window: "claude", clientLabel: "Claude Code" }] })).toMatchObject({ line: null, way: null, askFirst: null, does: null, says: "Claude Code compacts by itself; its own model writes the summary." });
  });

  it("names Filament's own ways for its own agent, and says where a figure is not itemised", async () => {
    const context = await said(set(OWN), held(90_000, OWN));
    expect(context.agent).toBe(false);
    expect(context.notes.map(({ words }) => words).join(" ")).toContain("isn’t itemised");
    expect(context.way!.ways.length).toBeGreaterThan(2);
    expect(context.does).toMatchObject({ compact: "", stop: null, reset: false });
  });
});

describe("what it has cost", () => {
  it("is shared by what it bought, by model and by who spent it", async () => {
    const turns = await turnsOf({ facts: held(90_000, CODER), settingsHash: CODER });
    const far = farOf(of(set(CODER), turns, { cache: { said: { state: "warm", leftMs: 240_000, ttlMs: 300_000 }, at: Date.now() } }), { turns, earlier: 0 });
    expect(far.sub).toBe("4 turns · 61 requests · 3.1M tokens");
    expect(far.tallies.map(({ label, figure }) => [label, figure])).toEqual([["Spent", "$3.12"], ["Cache", "96.7%"], ["Speed", "—"], ["Time at work", "30 s"]]);
    expect(far.went.parts.reduce((sum, part) => sum + part.far, 0)).toBeCloseTo(1);
    expect(far.models.map(({ figure }) => figure)).toEqual(["$2.50", "$0.62"]);
    expect(far.who.map(({ name, figure }) => [name, figure])).toEqual([["This chat’s agent", "$2.50"], ["Sub-agents", "$0.62"]]);
  });

  it("says what the cache cost while more was written to it than was read back", async () => {
    const turns = await turnsOf({ facts: held(90_000, CODER), settingsHash: CODER });
    const saved = (usd: number) => {
      const setup = set(CODER);
      Object.assign(setup.settings!.usage!, { savedUsd: usd, savedRequests: 3 });
      return farOf(of(setup, turns), { turns, earlier: 0 }).saved;
    };
    expect(saved(0.5)).toEqual({ good: true, label: "Saved by the cache", words: "$0.50" });
    expect(saved(-0.08)).toEqual({ good: false, label: "Cost of the cache", words: "$0.08" });
  });

  it("knows its cache cold once the time its machine gave is over", async () => {
    const turns = await turnsOf({ facts: held(90_000, CODER), settingsHash: CODER });
    const cache = { said: { state: "warm", leftMs: 60_000, ttlMs: 300_000 }, at: Date.now() };
    const warm = () => of(set(CODER), turns, { cache }).cache.warmth().warm;
    expect(warm()).toBe(true);
    jest.setSystemTime(Date.now() + 61_000);
    expect(warm()).toBe(false);
  });
});
