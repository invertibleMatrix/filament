// How the open chat stands: the Context, Status and So far sheets over a machine's own answers, what a press in each asks
// for there, and what the strip under the box says of it.
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { SAMPLE_WEIGHED } from "../../src/sample/held";
import { turn } from "../chat/there";
import { button, pass, prepare, press, settle, sheet, show, toast, type Page } from "./shown";

let page: Page;
prepare(() => page);
const AT = "/sessions/store";
const CODER = "claude/claude-opus-5-6";
const facts = (held: number, more: object = {}) => ({ model: CODER, upstream: "claude", held, context: { held, window: 200_000 }, ...more });
const talked = (held: number, more: object = {}) => ({ version: "v.1", earlier: 0, boundaries: [], turns: [turn(1, { facts: facts(held), settingsHash: "" })], ...more });
const WINDOW = { window: { parts: [{ part: "own", tokens: 30_000, n: 1 }, { part: "person", tokens: 60_000, n: 1 }], last: null } };
const texts = (part: ReturnType<typeof within>) => part.getAllByText(/./).map((one) => [one.props.children].flat(9).filter((piece) => typeof piece === "string" || typeof piece === "number").join(""));

describe("the Context sheet", () => {
  const given = { ranOn: { model: CODER, upstream: "claude" }, beside: { transcript: talked(90_000), window: WINDOW, "compose?dry=1&compaction=1": SAMPLE_WEIGHED, "compose?dry=1": {} } };
  const context = () => sheet(/^Context/);

  it("says what fills the window, and moves the line where the person says", async () => {
    page = await show(given);
    expect(button("Context, 45 percent used")).toBeTruthy();
    const it = await context();
    expect(it.getByLabelText("45%, 90K of 200K")).toBeTruthy();
    expect(it.getByRole("button", { name: /^Your line, 170K · 85%/ })).toBeTruthy();
    await press(it.getByRole("button", { name: /^Your line/ }));
    await press(it.getByRole("button", { name: /^70%/ }));
    await settle();
    expect(page.did()).toEqual([[`PATCH ${AT}/settings`, { patch: { context: { compaction: { thresholdPercent: 70 } } } }]]);
    expect(it.getByRole("button", { name: /^Your line, 140K · 70%/ })).toBeTruthy();
  });

  it("takes a line in tokens, and says what a line is where it cannot read one", async () => {
    page = await show(given);
    const it = await context();
    await press(it.getByRole("button", { name: /^Your line/ }));
    const field = it.getByLabelText("A percent of the window, or tokens");
    await fireEvent.changeText(field, "a lot");
    await press(it.getByRole("button", { name: "Set the line" }));
    expect(it.getByText(/^A line is a percent of the window \(15–95%\) or tokens/)).toBeTruthy();
    expect(page.did()).toEqual([]);
    await fireEvent.changeText(field, "100k");
    await press(it.getByRole("button", { name: "Set the line" }));
    await settle();
    await press(it.getByRole("button", { name: /^Your line/ }));
    // No line lies so near either end that a chat could not work.
    await fireEvent.changeText(it.getByLabelText("A percent of the window, or tokens"), "2k");
    await press(it.getByRole("button", { name: "Set the line" }));
    await settle();
    expect(page.did().map(([, body]) => (body as any).patch.context.compaction.thresholdPercent)).toEqual([50, 15]);
  });

  it("sets how room is made, and whether it asks first", async () => {
    page = await show(given);
    const it = await context();
    await press(it.getByRole("button", { name: /^Makes room by, Suggested/ }));
    await press(it.getByRole("button", { name: /^Filament's copy/ }));
    await press(it.getByRole("switch", { name: /^Ask before making room/ }));
    await settle();
    expect(page.did()).toEqual([
      [`PATCH ${AT}/settings`, { patch: { context: { compaction: { agent: "ours" } } } }],
      [`PATCH ${AT}/settings`, { patch: { context: { compaction: { mode: "auto" } } } }],
    ]);
  });

  it("makes room by the way that is chosen, says what came of it, and gives it back", async () => {
    page = await show({ ...given, answers: { [`POST ${AT}/compactions/7/undo`]: { undone: { fromTurn: 1, toTurn: 4 } }, [`POST ${AT}/compact`]: { compaction: { method: "fold", fromTurn: 1, toTurn: 4, before: 168_000, after: 21_000 }, boundary: { id: 7, undoable: true } } } });
    let read = 0;
    page.beside.transcript = () => (read++, talked(21_000));
    const it = await context();
    await press(it.getByRole("button", { name: "Compact now…" }));
    await settle();
    await press(it.getByRole("button", { name: /^Instant fold/ }));
    expect(read).toBe(0);
    await press(it.getByRole("button", { name: "Compact" }));
    await settle();
    expect(read).toBe(1);
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(page.did()).toEqual([[`POST ${AT}/compact`, expect.objectContaining({ method: "fold" })]]);
    await press(within(screen.getByTestId("toast")).getByRole("button", { name: "Undo" }));
    await settle();
    expect(page.did()).toEqual([[`POST ${AT}/compactions/7/undo`, {}]]);
    expect(toast()).toBe("Undone: turns 1–4 are back as they were");
  });

  it("gives a compaction back from its own row, as long as its machine would", async () => {
    const bound = (id: number, undoable: boolean) => ({ type: "compaction", id, afterTurn: 1, fromTurn: 1, toTurn: 1, kind: "plain", method: "fold", undoable });
    page = await show({ beside: { transcript: talked(90_000, { boundaries: [bound(6, false), bound(7, true)] }) }, answers: { [`POST ${AT}/compactions/7/undo`]: { undone: { fromTurn: 1, toTurn: 1 } } } });
    await press(button("Undo this compaction"));
    await settle();
    expect(page.did()).toEqual([[`POST ${AT}/compactions/7/undo`, {}]]);
  });

  it("has a side model write that is picked in a step of the sheet, and goes back to what was chosen", async () => {
    page = await show({ ...given, answers: { [`POST ${AT}/compact`]: { compaction: { method: "summary", fromTurn: 1, toTurn: 1 } } } });
    const it = await context();
    await press(it.getByRole("button", { name: "Compact now…" }));
    await settle();
    await press(it.getByRole("button", { name: /^Side model/ }));
    await press(it.getByRole("button", { name: "Change the side model, GLM-5.3" }));
    expect(it.getByText("For this compaction only: nothing is saved to the chat's settings")).toBeTruthy();
    await fireEvent.changeText(it.getByPlaceholderText("Models, or fast, 1M…"), "kimi");
    await press(it.getByRole("button", { name: /^Kimi K3,/ }));
    await settle();
    expect(it.getByRole("button", { name: "Change the side model, Kimi K3" })).toBeTruthy();
    expect(it.getByRole("button", { name: /^Side model/ }).props.accessibilityState).toMatchObject({ checked: true });
    await press(it.getByRole("button", { name: "Compact" }));
    await settle();
    expect(page.did()).toEqual([[`POST ${AT}/compact`, expect.objectContaining({ method: "summary", once: { writer: "model", model: "openrouter/moonshotai/kimi-k3" } })]]);
  });

  it("makes none before the press at the end, and goes back a step at a time", async () => {
    page = await show(given);
    const it = await context();
    await press(it.getByRole("button", { name: "Compact now…" }));
    await settle();
    await press(it.getByRole("button", { name: /^Instant fold/ }));
    await press(it.getByRole("button", { name: /^Change the side model/ }));
    await press(it.getByRole("button", { name: "Back to Compact now" }));
    await settle();
    expect(it.getByRole("button", { name: /^Instant fold/ }).props.accessibilityState).toMatchObject({ checked: true });
    await press(it.getByRole("button", { name: "Back to the context" }));
    expect(it.getByText("Context")).toBeTruthy();
    expect(page.did()).toEqual([]);
  });

  it("reads again what fills its agent's window as its count moves, five seconds apart at the soonest", async () => {
    let read = 0;
    page = await show({ ...given, beside: { ...given.beside, window: () => (read++, WINDOW) } });
    const it = await context();
    expect(it.getByLabelText("45%, 90K of 200K")).toBeTruthy();
    expect(read).toBe(1);
    for (let i = 1; i <= 8; i++) {
      page.beside.transcript = talked(104_000 + i * 2000, { version: `v.${i + 1}` });
      await act(async () => { page.mine.chats.at("m:mac/chat:store")!.again(); });
      await pass(1000);
    }
    expect(it.getByLabelText("60%, 120K of 200K")).toBeTruthy();
    expect(read).toBe(2);
    for (let i = 0; i < 20; i++) await pass(1000);
    expect(read).toBe(3);
  });

  it("starts its agent's session afresh", async () => {
    page = await show({ ...given, answers: { [`POST ${AT}/reset`]: { note: "its next turn starts a fresh session" } } });
    await press((await context()).getByRole("button", { name: "Reset" }));
    await settle();
    expect(page.did()).toEqual([[`POST ${AT}/reset`, {}]]);
    expect(toast()).toBe("Reset: its next turn starts a fresh session");
  });
});

describe("the Status sheet", () => {
  const agent = (id: string, more: object = {}) => ({ id, chainId: "store", origin: "agent", status: "running", description: `Agent ${id}`, startedAt: Date.now() - 60_000, exchanges: [], ...more });
  const beside = () => ({
    transcript: talked(90_000), subagents: { subagents: [agent("a1")], queued: 1 }, commands: { commands: [{ id: "c1", chainId: "store", command: "npm run dev", startedAt: Date.now() - 1000 }] },
    goal: { goal: { status: "active", revision: "r1", slice: "Play it with two thumbs", instructions: "Every test passes", drive: { round: 3, halted: false, words: "Round 3 of at most 8" } } },
  });
  const status = () => sheet(/^The turn is over/);

  it("says who and what still works, and that the turn is over", async () => {
    page = await show({ beside: beside() });
    const says = texts(await status());
    expect(says).toEqual(expect.arrayContaining(["Working", "1 agent · 1 command", "The turn is over; what it started goes on", "Agent a1", "npm run dev", "Play it with two thumbs", "1 message from agents opens your next turn"]));
  });

  it("says where a turn runs that this phone does not follow", async () => {
    page = await show({ beside: { transcript: talked(90_000, { live: { window: "claude", requestId: "r9", startedAt: 1 }, windows: [{ window: "claude", clientLabel: "Claude Code" }] }) } });
    const it = await sheet(/^What runs now|^Working/);
    expect(it.getByText("Working")).toBeTruthy();
    expect(it.getByText("Its turn runs in Claude Code: what it does is shown there.")).toBeTruthy();
    expect(it.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("stops a compaction by itself, where no turn makes it", async () => {
    page = await show({ beside: { transcript: talked(90_000, { compacting: { since: Date.now(), stoppable: true } }) }, answers: { [`POST ${AT}/compact/stop`]: { ok: true } } });
    await press((await sheet(/^A compaction makes room/)).getByRole("button", { name: "Stop" }));
    await settle();
    expect(page.did()).toEqual([[`POST ${AT}/compact/stop`, undefined]]);
  });

  it("ends a command once the person is sure, and an agent at once", async () => {
    page = await show({ beside: beside(), answers: { [`POST ${AT}/commands`]: {}, [`POST ${AT}/subagents`]: {}, [`POST ${AT}/goal/hold`]: { drive: { round: 3 } } } });
    const it = await status();
    await press(it.getByRole("button", { name: "Stop Agent a1" }));
    await press(it.getByRole("button", { name: "Hold" }));
    await settle();
    expect(page.did()).toEqual([[`POST ${AT}/subagents/a1/stop`, {}], [`POST ${AT}/goal/hold`, { revision: "r1" }]]);
    expect(it.getByText("stopping…")).toBeTruthy();
    await press(it.getByRole("button", { name: "Stop npm run dev" }));
    await settle();
    expect(page.did()).toEqual([]);
    const sure = within(screen.getAllByTestId("sheet").at(-1)!);
    await press(sure.getByRole("button", { name: "Stop" }));
    await settle();
    expect(page.did()).toEqual([[`POST ${AT}/commands/c1/stop`, {}]]);
    expect(toast()).toBe("Stopped “npm run dev”");
  });

  it("reads what its commands write while it is open, and not once it is shut", async () => {
    let [read, agents] = [0, 0];
    page = await show({ beside: { ...beside(), subagents: () => (agents++, { subagents: [agent("a1")] }), commands: () => (read++, { commands: [{ id: "c1", chainId: "store", command: "npm run dev", startedAt: Date.now() }] }) } });
    await status();
    const in10s = async () => { const at = read; for (let i = 0; i < 10; i++) await pass(1000); return read - at; };
    expect(await in10s()).toBeGreaterThanOrEqual(5);
    await press(screen.getByRole("button", { name: "Close Working" }));
    await settle();
    // The chat's own look at what works for it goes on, more seldom.
    agents = 0;
    expect(await in10s()).toBeLessThanOrEqual(2);
    expect(agents).toBeGreaterThan(0);
  });
});

describe("a turn that runs", () => {
  const running = (id: string, more: object = {}) => ({
    run: { kind: "harness" }, beside: { transcript: talked(90_000, { turns: [turn(1, { facts: facts(90_000), settingsHash: "" }), turn(2, { open: true, final: null, facts: null, endedAt: null, requestIds: [id] })], live: { window: "harness", requestId: id, startedAt: Date.now() } }), window: WINDOW, "compose?dry=1": {}, ...more },
  });

  it("is stopped first where its coding agent cannot make room as it works, and room is made once it has ended", async () => {
    page = await show({ ...running("r1"), ranOn: { model: CODER, upstream: "claude" }, answers: { [`POST ${AT}/compact`]: { compaction: { method: "fold", fromTurn: 1, toTurn: 4 } } } });
    const it = await sheet(/^Context/);
    await press(it.getByRole("button", { name: "Stop and compact" }));
    await settle();
    expect(page.did()).toEqual(expect.arrayContaining([[`POST ${AT}/compact`, { onceTurnEnds: true }], [`POST ${AT}/stop`, expect.anything()]]));
  });

  it("has what the chat used read again once it is over", async () => {
    let used = 0;
    const doc = { flat: { "model.name": CODER }, effective: { model: { name: CODER } }, sources: {}, hash: "h" };
    page = await show({ ...running("r1"), answers: { [`GET ${AT}/settings`]: () => (used++, doc) } });
    const at = used;
    page.beside.transcript = talked(120_000, { version: "v.2" });
    await act(async () => { page.mine.chats.at("m:mac/chat:store")!.again(); });
    await settle();
    expect(used).toBe(at + 1);
    expect(button("Context, 60 percent used")).toBeTruthy();
  });

  it("is stopped with the compaction it makes", async () => {
    const { beside: { transcript }, ...more } = running("r1");
    page = await show({ ...more, beside: { transcript: { ...transcript, compacting: { since: Date.now() } } } });
    await press((await sheet(/^A compaction makes room/)).getByRole("button", { name: "Stop" }));
    await settle();
    expect(page.did()).toEqual([[`POST ${AT}/stop`, expect.anything()]]);
  });

  it("has room made at once where it ended before the person chose", async () => {
    const OWN = "openrouter/z-ai/glm-5.3";
    page = await show({ ...running("r1"), run: { kind: "harness" }, ranOn: { model: OWN, upstream: "openrouter" }, answers: { [`GET ${AT}/settings`]: { flat: { "model.name": OWN }, effective: { model: { name: OWN } }, sources: {}, hash: "h" }, [`POST ${AT}/compact`]: { compaction: { method: "fold", fromTurn: 1, toTurn: 1 } } } });
    const it = await sheet(/^Context/);
    await press(it.getByRole("button", { name: "Compact now…" }));
    await settle();
    page.beside.transcript = talked(90_000, { version: "v.2" });
    await act(async () => { page.mine.chats.at("m:mac/chat:store")!.again(); });
    await settle();
    await press(it.getByRole("button", { name: /^Compact/ }));
    await settle();
    expect(page.did().map(([ask]) => ask)).toEqual([`POST ${AT}/compact`]);
  });

  it("is ended from the Status sheet, which says for how long it has run", async () => {
    page = await show(running("r1"));
    const it = await sheet(/^The agent works on your message/);
    expect(it.getByText(/^This turn, .* so far$/)).toBeTruthy();
    await press(it.getByRole("button", { name: "Stop" }));
    await settle();
    expect(page.did()).toEqual([[`POST ${AT}/stop`, expect.anything()]]);
  });
});

describe("the So far sheet", () => {
  it("says what the chat spent, on what and by whom, and leads to its plan", async () => {
    page = await show({ ranOn: { model: CODER, upstream: "claude" }, beside: { transcript: talked(90_000) } });
    const says = texts(await sheet(/^Cost /));
    expect(says).toEqual(expect.arrayContaining(["This chat so far", "4 turns · 61 requests · 3.1M tokens", "$3.12", "Output", "Cache reads", "Sub-agents"]));
    expect(page.did()).toEqual([]);
  });
});
