// A change of a chat's model or effort made while its turn runs: what the phone says becomes of it, the card where its
// machine has one ask, and what an answer sends there.
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { Refused } from "../../src/acts/send";
import { SAMPLE_MOVE } from "../../src/sample/held";
import { turn } from "../chat/there";
import { button, pass, prepare, press, settle, sheet, show, toast, type Page } from "./shown";

let page: Page;
prepare(() => page);
const AT = "/sessions/store/switch";
const OPUS = { name: "claude/claude-opus-5-6", model: "claude/claude-opus-5-6", upstream: "claude", agent: true, effort: "high", title: "Claude Code" };
const CODEX = { name: "codex/gpt-6.3-astra", model: "codex/gpt-6.3-astra", upstream: "codex", agent: true, effort: "high", title: "Codex" };
const change = (more: object = {}) => ({ id: 1, kind: "effort", changed: ["effort"], cache: "rewrites", account: false, name: OPUS.name, to: { ...OPUS, effort: "low" }, problem: null, follows: null, carry: null, cannot: null, stays: null, asks: true, ...more });
const move = (more: object = {}) => change({ kind: "engine", changed: ["model", "upstream"], cache: "cold", name: CODEX.name, to: CODEX, ...more });
const view = (pending: object | null, more: object = {}) => ({ switch: { on: OPUS, takes: null, pending, moving: null, ...more } });
const open = (more: object = {}) => ({ ...turn(2, { open: true, final: null, facts: null, endedAt: null, requestIds: ["r1"] }), ...more });
const talked = (more: object = {}, last: object = open()) => ({ version: "v.1", earlier: 0, boundaries: [], turns: [turn(1), last], live: { window: "harness", requestId: "r1", startedAt: Date.now() }, ...more });
const WEIGHTS = { weights: { id: 1, kind: "effort", cache: "rewrites", running: true, held: 63_100, window: 200_000, usable: 170_000, fits: true, writer: null, question: null, forms: null } };
const MOVE = { weights: { ...WEIGHTS.weights, kind: "engine", question: { ...SAMPLE_MOVE.question, from: { upstream: "claude", name: "Claude Code", model: OPUS.model }, to: { upstream: "codex", name: "Codex", model: CODEX.model } }, forms: SAMPLE_MOVE.forms } };

const running = (switched: object, { weights = WEIGHTS as object, answers = {} as Record<string, unknown> } = {}) =>
  show({ run: { kind: "harness" }, beside: { transcript: talked(), "switch/weights": weights, switch: switched, "compose?dry=1": {} }, answers });
const card = () => within(screen.getByTestId("question"));

it("asks when the turn follows it, and says what each answer does", async () => {
  page = await running(view(change()), { answers: { [`POST ${AT}`]: view(change({ follows: true })) } });
  expect(card().getByText("You changed the effort from High to Low while this turn runs on Claude Opus 5.6.")).toBeTruthy();
  expect(card().getByRole("button", { name: /^At its next step, recommended, .*cache written once more \(≈63.1K\)/ }).props.accessibilityState).toMatchObject({ checked: true });
  await press(card().getByRole("button", { name: "Switch at its next step" }));
  await settle();
  expect(page.did()).toEqual([[`POST ${AT}`, { when: "step", id: 1 }]]);
});

it("stands answered at once, and can be answered again", async () => {
  page = await running(view(change()), { answers: { [`POST ${AT}`]: ({ when }: any) => view(change({ follows: when === "step" })) } });
  await press(card().getByRole("button", { name: /^From its next turn/ }));
  // Until the chat's machine is asked again, by its answer alone.
  page.beside.switch = () => { throw new Error("Lost"); };
  await press(card().getByRole("button", { name: "From its next turn" }));
  await pass(20);
  expect(card().getByText(/^You changed the effort from High to Low\. This turn finishes as it runs now/)).toBeTruthy();
  await press(card().getByRole("button", { name: "Change" }));
  await press(card().getByRole("button", { name: /^At its next step/ }));
  await press(card().getByRole("button", { name: "Switch at its next step" }));
  await pass(20);
  await press(card().getByRole("button", { name: "Wait for its next turn" }));
  await pass(20);
  expect(page.did().map(([, body]) => (body as any).when)).toEqual(["next", "step", "next"]);
});

it("holds a move to another agent until its ways are weighed", async () => {
  page = await running(view(move()), { weights: (() => new Promise(() => {})) as never });
  expect(card().getByText("Weighing what each way carries…")).toBeTruthy();
  expect(card().getByRole("button", { name: "Move at its next step" }).props.accessibilityState).toMatchObject({ disabled: true });
});

it("carries the chat to it in the form that is chosen", async () => {
  page = await running(view(move()), { weights: MOVE, answers: { [`POST ${AT}`]: view(move({ follows: true, carry: "fold" })) } });
  await press(card().getByRole("button", { name: /^Folded, ≈/ }));
  await press(card().getByRole("button", { name: "Move at its next step" }));
  await settle();
  expect(page.did()).toEqual([[`POST ${AT}`, { when: "step", id: 1, carry: "fold" }]]);
});

it("has the summary written by a side model that was picked for this once", async () => {
  page = await running(view(move()), { weights: MOVE, answers: { [`POST ${AT}`]: view(move({ follows: true, carry: "side", sideModel: "openrouter/moonshotai/kimi-k3" })) } });
  const picker = await sheet(/^Change the side model, GLM-5\.3/);
  await fireEvent.changeText(picker.getByPlaceholderText("Models, or fast, 1M…"), "kimi");
  await settle();
  await press(within(screen.getByTestId("sheet")).getByRole("button", { name: /^Kimi K3,/ }));
  await settle();
  await settle();
  await press(card().getByRole("button", { name: /^Summary by Kimi K3/ }));
  await press(card().getByRole("button", { name: "Move at its next step" }));
  await settle();
  expect(page.did()).toEqual([[`POST ${AT}`, { when: "step", id: 1, carry: "side", sideModel: "openrouter/moonshotai/kimi-k3" }]]);
});

it("says in the machine's words why an answer did not go, and asks still", async () => {
  page = await running(view(change()), { answers: { [`POST ${AT}`]: new Refused("the change moved since: answer the one that stands", 409) } });
  await press(card().getByRole("button", { name: "Switch at its next step" }));
  await settle();
  expect(toast()).toBe("the change moved since: answer the one that stands");
  expect(card().getByRole("button", { name: "Switch at its next step" }).props.accessibilityState?.disabled ?? false).toBe(false);
});

it("says it in a line where its machine asks nothing", async () => {
  page = await running(view(change({ asks: false, follows: true })));
  expect(screen.queryByTestId("question")).toBeNull();
  expect(screen.getByText("Switching the effort from High to Low at its next step")).toBeTruthy();
  expect((await sheet(/Tune the model/)).getByText("You changed the effort from High to Low: it applies at this turn's next step.")).toBeTruthy();
});

it("asks nothing where nothing was changed", async () => {
  page = await running(view(null));
  expect(screen.queryByTestId("question")).toBeNull();
  expect((await sheet(/Tune the model/)).queryByText(/^You changed/)).toBeNull();
});

describe("a move under way", () => {
  const moving = { id: 1, name: CODEX.name, title: "Codex", carry: "fold", at: 1 };
  const owed = { switch: { on: null, takes: null, pending: null, moving: null, owed: moving } };
  const over = { version: "v.2", turns: [turn(1), turn(2)], live: null };
  const again = async () => { await act(async () => { page.mine.chats.at("m:mac/chat:store")!.again(); }); await settle(); };

  it("says where the chat goes, and that no turn went on there", async () => {
    page = await running(view(null, { moving }));
    expect(card().getByText("Moving to Codex")).toBeTruthy();
    page.beside.transcript = talked(over);
    page.beside.switch = owed;
    await again();
    expect(card().getByText(/^This turn ended where you moved the chat/)).toBeTruthy();
    page.beside.switch = { switch: null };
    await pass(6000);
    await settle();
    expect(screen.queryByTestId("question")).toBeNull();
    expect(toast()).toBe("No turn went on on Codex. Your next message runs there");
  });

  it("says nothing once the next turn went on there, however short it was", async () => {
    page = await running(view(null, { moving }));
    page.beside.transcript = talked(over);
    page.beside.switch = owed;
    await again();
    // Its machine knows of the next turn before the phone has read it.
    page.beside.transcript = talked({ ...over, version: "v.3", turns: [turn(1), turn(2), turn(3, { by: "switch" })] });
    page.beside.switch = { switch: null };
    await pass(6000);
    await settle();
    expect(screen.queryByTestId("question")).toBeNull();
    expect(screen.queryByText(/^No turn went on/, { includeHiddenElements: true })).toBeNull();
  });
});

it("is read as the chat's settings move, and not over and over", async () => {
  let read = 0;
  page = await running(() => (read++, view(null)));
  const at = read;
  for (let i = 0; i < 20; i++) await pass(1000);
  expect(read).toBe(at);
  await press((await sheet(/What the agent may do/)).getByRole("button", { name: /^Full access/ }));
  await settle();
  expect(read).toBeGreaterThan(at);
  expect(button("Full access. What the agent may do")).toBeTruthy();
});
