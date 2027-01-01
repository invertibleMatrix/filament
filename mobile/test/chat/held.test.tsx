// A message that its machine stopped with a question: its card, what each way sends, and what stands where nothing came of it.
import { act, fireEvent, screen } from "@testing-library/react-native";
import { Refused } from "../../src/acts/send";
import { Sent } from "../../src/chat/Sent";
import { SPENT } from "../../src/sample/around";
import { createBook } from "../../src/sample/book";
import { SAMPLE_WEIGHED, sampleHeld } from "../../src/sample/held";
import { useStore } from "../../src/store/store";
import { has, laid, press, settle, sheet, toast } from "../asks/there";
import { draw } from "./drawn";
import { sends, there } from "./there";

const C = { machine: "pc", chain: "c" };
let to: ReturnType<typeof sends>;
let made: ReturnType<typeof there>;
const back = jest.fn();
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_600_000 });
  back.mockClear();
});
afterEach(() => {
  to.box.close();
  jest.useRealTimers();
});

const stops = (words: string) => { const { error, ...body } = sampleHeld(words)!; return new Refused(error, 409, { error, ...body }); };
const All = () => <>{useStore(to.box.words, () => to.box.sending(C)).map((m, i, all) => <Sent key={m.id} m={m} held={all.slice(0, i).some(({ state }) => state === "stopped")} />)}</>;
/** What the person sent, and its machine asked this about: by a word of the samples. */
async function show(words: string, answers: Record<string, unknown> = {}) {
  made = there();
  Object.assign(made.answers, { "/api/sessions/c/compose?": SAMPLE_WEIGHED, "/api/sessions/c/settings": {}, "/api/agent-accounts": { agents: SPENT }, "/api/upstreams": { upstreams: [{ id: "openrouter", name: "OpenRouter" }] }, "/api/fallback-order": createBook()("GET", "/api/fallback-order", null, []) }, answers);
  to = sends(made);
  to.says["/turns"] = stops(words);
  await draw(<All />, to.mine, { chat: made.chat, back });
  await act(async () => void to.box.post(C, words));
  await settle();
  to.did();
}
const choices = () => screen.getAllByRole("button").filter((one) => one.props.accessibilityState?.checked !== undefined);
const chosen = () => choices().filter((one) => one.props.accessibilityState.checked).map((one) => String(one.props.accessibilityLabel).split(", ")[0]);
const more = async (item: RegExp) => {
  await press(screen, "More ways");
  await press(await laid("menu"), item);
};
const states = () => to.box.sending(C).map(({ state }) => state);

describe("room before it goes", () => {
  it("is made in the way that was chosen, and the message goes then", async () => {
    await show("cold");
    expect(screen.getByText("Make room before this message?")).toBeTruthy();
    expect(chosen()).toEqual(["Send it as it is"]);
    await press(screen, /^Side model/);
    expect(chosen()).toEqual(["Side model"]);
    let made = (_: unknown) => {};
    to.says["/compact"] = new Promise((done) => { made = done; });
    await press(screen, "Compact and send");
    expect(to.did()).toEqual([["POST compact", { method: "summary", once: { writer: "model" }, sending: true, message: [{ type: "text", text: "cold" }] }]]);
    expect(choices()).toEqual([]);
    expect(has(screen, "Stop")).toBe(true);
    await act(async () => made({}));
    await settle();
    expect(to.did()).toEqual([["POST turns", expect.objectContaining({ sendAsIs: true })]]);
    expect(states()).toEqual(["taken"]);
  });

  it("is not made where the person leaves the chat as it is", async () => {
    await show("cold");
    await press(screen, "Send");
    expect(to.did()).toEqual([["POST turns", expect.objectContaining({ sendAsIs: true, content: [{ type: "text", text: "cold" }] })]]);
  });

  it("is never asked for again in this chat, and the message goes", async () => {
    await show("cold");
    await more(/^Just send from now on/);
    expect(to.did()).toEqual([["PATCH settings", { patch: { context: { compaction: expect.any(Object) } } }], ["POST turns", expect.objectContaining({ sendAsIs: true })]]);
    expect(toast()).toBeTruthy();
  });

  it("can be stopped: the card is back as the person left it, and says so", async () => {
    await show("full");
    expect(chosen()).toEqual(["Side model"]);
    await press(screen, /^Instant fold/);
    let fails = (_: unknown) => {};
    to.says["/compact"] = new Promise((_done, no) => { fails = no; });
    await press(screen, "Compact and send");
    await press(screen, "Stop");
    expect(to.did()).toEqual([["POST compact", expect.objectContaining({ method: "fold" })], ["POST compact/stop", undefined]]);
    await act(async () => fails(new Refused("stopped", 409, { stopped: true })));
    await settle();
    expect(screen.getByText("Stopped: nothing was compacted")).toBeTruthy();
    expect(chosen()).toEqual(["Instant fold"]);
  });

  it("has a side model write that the person picked for this once, weighed anew with it", async () => {
    await show("cold");
    made.took(/compose/);
    await press(screen, "Change the side model, GLM-5.3");
    await fireEvent.changeText((await laid()).getByPlaceholderText("Models, or fast, 1M…"), "kimi");
    await settle();
    await press(sheet(), /^Kimi K3,/);
    await settle();
    expect(made.took(/compose.*/)).toEqual([expect.stringMatching(/&onceModel=openrouter%2Fmoonshotai%2Fkimi-k3$/)]);
    expect(has(screen, "Change the side model, Kimi K3")).toBe(true);
    await press(screen, /^Side model/);
    await press(screen, "Compact and send");
    expect(to.did()[0]).toEqual(["POST compact", expect.objectContaining({ method: "summary", once: { writer: "model", model: "openrouter/moonshotai/kimi-k3" } })]);
  });

  it("is weighed by its machine, and weighed again where that could not be read", async () => {
    await show("cold", { "/api/sessions/c/compose?": undefined });
    expect(screen.getByText("What each way leaves and costs could not be read.")).toBeTruthy();
    made.answers["/api/sessions/c/compose?"] = SAMPLE_WEIGHED;
    await press(screen, "Try again");
    expect(screen.queryByText("What each way leaves and costs could not be read.")).toBeNull();
    expect(has(screen, /^Instant fold, 38K after/)).toBe(true);
  });
});

it("asks what a session that is no longer there starts from, and sends that form", async () => {
  await show("lost");
  expect(chosen()).toEqual(["Whole", "Send it as it is"]);
  await press(screen, /^Words/);
  await press(screen, "Send");
  expect(to.did()).toEqual([["POST turns", expect.objectContaining({ sendAsIs: true, carry: "words" })]]);
});

describe("a switch to another agent", () => {
  it("carries the turns in the form that was chosen", async () => {
    await show("switch");
    expect(chosen()).toEqual(["Summary by Claude Opus 5.6 first"]);
    await press(screen, /^Folded, ≈/);
    await press(screen, /^(Send|Switch|Start|Go on)/);
    expect(to.did()).toEqual([["POST turns", expect.objectContaining({ carry: "fold" })]]);
  });

  it("starts from the summary of a side model that was picked for it", async () => {
    await show("switch");
    await press(screen, "Change the side model, GLM-5.3");
    await fireEvent.changeText((await laid()).getByPlaceholderText("Models, or fast, 1M…"), "kimi");
    await settle();
    await press(sheet(), /^Kimi K3,/);
    await settle();
    await press(screen, /^Summary by Kimi K3/);
    await press(screen, /and send$|^Send|^Switch/);
    expect(to.did()[0]).toEqual(["POST compact", expect.objectContaining({ once: { writer: "model", model: "openrouter/moonshotai/kimi-k3" } })]);
  });

  it("starts from the summary that is written first", async () => {
    await show("switch");
    await press(screen, /and send$|^Send|^Switch/);
    expect(to.did().map(([ask]) => ask)).toEqual(["POST compact", "POST turns"]);
  });
});

describe("an account that ran out", () => {
  it("goes on with the next of the order, by the word its machine asked for", async () => {
    await show("order");
    expect(screen.getByText(/Next in your order: Codex/)).toBeTruthy();
    await press(screen, /^Go on with/);
    expect(to.did()).toEqual([["POST turns", expect.objectContaining({ fallback: (sampleHeld("order") as any).fallbackQuestion.confirm })]]);
  });

  it("asks before an hour of paid use, and sends once that is allowed", async () => {
    await show("paid");
    await press(screen, /^Go on with/);
    const sheet = await laid();
    expect(to.did()).toEqual([]);
    expect(sheet.getByRole("header", { name: /OpenRouter/ })).toBeTruthy();
    await press(sheet, "Not now");
    expect(to.did()).toEqual([]);
    await press(screen, /^Go on with/);
    to.says["/payment"] = new Refused("The price changed", 409);
    await press(await laid(), /^Allow/);
    expect(screen.getByText("The price changed")).toBeTruthy();
    expect(to.did().map(([ask]) => ask)).toEqual(["POST /agent-accounts/openrouter/payment"]);
    await press(screen, "Not now", 2000);
  });

  it("allows the paid use its machine showed, and nothing else", async () => {
    await show("paid");
    await press(screen, /^Go on with/);
    await press(await laid(), /^Allow/);
    const did = to.did();
    expect(did.map(([ask]) => ask)).toEqual(["POST /agent-accounts/openrouter/payment", "POST turns"]);
    expect(did[0]![1]).toMatchObject({ review: "sample" });
    expect(did[1]![1]).toHaveProperty("fallback");
  });

  it("allows none where the order changed since", async () => {
    await show("paid", { "/api/fallback-order": { rows: [] } });
    await press(screen, /^Go on with/);
    const sheet = await laid();
    expect(sheet.getByText("The order changed. Review it before sending.")).toBeTruthy();
    expect(sheet.getByRole("button", { name: /^Allow/ })).toBeDisabled();
  });

  it("says that nothing is left, and tries again at the person's word", async () => {
    await show("nowhere");
    expect(has(screen, /^Go on with/)).toBe(false);
    await press(screen, "Try again");
    expect(to.did().map(([ask]) => ask)).toEqual(["POST turns"]);
  });
});

it.each(["cold", "switch", "order", "nowhere"])("is not sent now, and its words are back in the box: %s", async (words) => {
  await show(words);
  await press(screen, "Not now");
  expect(back).toHaveBeenCalledWith(expect.objectContaining({ text: words }));
  expect(to.box.sending(C)).toEqual([]);
  expect(to.did()).toEqual([]);
});

it("is deleted, and those after it go", async () => {
  await show("cold");
  await act(async () => void to.box.post(C, "And this"));
  await settle();
  expect(screen.getByText("Waits for the one before it")).toBeTruthy();
  await more(/^Delete the message/);
  expect(back).not.toHaveBeenCalled();
  expect(to.did()).toEqual([["POST turns", expect.objectContaining({ content: [{ type: "text", text: "And this" }] })]]);
});
