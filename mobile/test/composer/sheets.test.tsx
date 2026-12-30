// The composer's sheets over a machine's own answers: what each shows, what a press writes there, and how it goes back.
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { Refused } from "../../src/acts/send";
import { button, prepare, press, settle, sheet, show, STORE, toast, under, type Page } from "./shown";

let page: Page;
prepare(() => page);
type Part = ReturnType<typeof within>;
const chosen = (part: Part) => part.getAllByRole("button").filter((one) => one.props.accessibilityState?.selected).map((one) => String(one.props.accessibilityLabel ?? "").split(",")[0]);
const AT = "/sessions/store/settings";

describe("what the agent may do", () => {
  it("is set at once, told to its machine, and closes once the check could be seen", async () => {
    page = await show();
    const modes = await sheet(/What the agent may do/);
    expect(chosen(modes)).toEqual(["Ask before changes"]);
    await press(modes.getByRole("button", { name: /^Full access/ }));
    expect(chosen(modes)).toEqual(["Full access"]);
    await settle();
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(button("Full access. What the agent may do")).toBeTruthy();
    expect(page.did()).toEqual([[`PATCH ${AT}`, { patch: { loop: { permissions: "auto" } } }]]);
  });

  it("gives the chat's own back, and forgets a remembered rule", async () => {
    page = await show();
    await press((await sheet(/What the agent may do/)).getByRole("button", { name: /^Read-only/ }));
    await settle();
    const modes = await sheet(/What the agent may do/);
    await press(modes.getByRole("button", { name: "Forget: Runs npm test without asking" }));
    await settle();
    expect(modes.queryByRole("button", { name: /npm test/ })).toBeNull();
    expect(modes.getByRole("button", { name: /rm/ })).toBeTruthy();
    expect(toast()).toBe("Forgotten: its agent asks again next time");
    await press(modes.getByRole("button", { name: /^Use the default/ }));
    await settle();
    expect(button("Ask before changes. What the agent may do")).toBeTruthy();
    expect(page.did().slice(1)).toEqual([["POST /sessions/store/rules/forget", { tool: "bash", pattern: "npm test", verdict: "allow", from: "chat" }], [`PATCH ${AT}`, { unset: ["loop.permissions"] }]]);
  });

  it("has each call that waits for a yes judged again under it, but by the one who asks", async () => {
    page = await show();
    const ask = { kind: "permission", tool: "bash", question: "May it run this command?", command: "npm test", options: [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }] };
    await act(async () => page.made.say("mac", [
      { ...ask, id: "store-1", from: "chat" }, { ...ask, id: "run.a1", from: "coding-agent", form: { agent: "Claude Code" } }, { ...ask, id: "s1", from: "w1" }, { ...ask, id: "l1", from: "chat", loopOnly: true },
    ].map((one) => ({ id: `ask:${one.id}`, chain: "store", ask: one }))));
    const waits = page.mine.waits(STORE).get().map((one) => (one.kind === "permission" ? one.by : one.kind));
    const mode = async (name: RegExp) => { await press((await sheet(/What the agent may do/)).getByRole("button", { name })); await settle(); return page.did().slice(1); };
    expect(await mode(/^Full access/)).toEqual(waits.flatMap((by) => ({
      turn: [["POST /sessions/store/turns", expect.objectContaining({ content: "Switched to Full access", modeSwitch: true, sendId: expect.any(String) })]],
      run: [["POST /sessions/store/asks/run.a1/answer", { outcome: "switched" }]],
      agent: [["POST /sessions/store/subagents/w1/answer", { answer: "Switched to Full access", modeSwitch: true }]],
    } as Record<string, unknown[]>)[by] ?? []));
    expect(waits.sort()).toEqual(["", "agent", "run", "turn"]);
    // Under this one they would only ask again.
    expect(await mode(/^Ask before changes/)).toEqual([]);
  });

  it("goes back to how it was where the machine refuses it, in its words", async () => {
    page = await show({ answers: { [`PATCH ${AT}`]: new Refused("This project allows no more than that.", 400) } });
    await press((await sheet(/What the agent may do/)).getByRole("button", { name: /^Full access/ }));
    await settle();
    expect(toast()).toBe("This project allows no more than that.");
    expect(button("Ask before changes. What the agent may do")).toBeTruthy();
  });
});

it("tunes the model with its sheet left open, and gives its own tuning back", async () => {
  page = await show({ ranOn: { model: "claude-opus-5-6", upstream: "anthropic" } });
  const card = await sheet(/^Effort High/);
  await press(card.getByRole("button", { name: "Low" }));
  await press(card.getByRole("switch", { name: /^Fast/ }));
  await press(card.getByRole("button", { name: "1M" }));
  expect(chosen(card)).toEqual(["Low", ""]);
  expect(card.getByText("Quick reasoning: fast and inexpensive.")).toBeTruthy();
  await settle();
  expect(page.did().map(([ask, body]) => [ask, body.patch])).toEqual([[`PATCH ${AT}`, { model: { effort: "low" } }], [`PATCH ${AT}`, { model: { fast: true } }], [`PATCH ${AT}`, { model: { window: 1_000_000 } }]]);
  expect(under("Effort Low, fast. Tune the model")).toBeTruthy();
  await press(card.getByRole("button", { name: "Use the defaults" }));
  await settle();
  expect(page.did()).toEqual([[`PATCH ${AT}`, { unset: expect.arrayContaining(["model.effort", "model.fast", "model.window"]) }]]);
  expect(under("Effort High. Tune the model")).toBeTruthy();
});

describe("the model", () => {
  it("opens on the one in force, searches every source, and picks with the chat's tuning as far as the new one has it", async () => {
    page = await show();
    const picker = await sheet(/Pick a model/);
    expect(chosen(picker)).toEqual(["Claude Code", "Opus 5.6"]);
    const search = (words: string) => fireEvent.changeText(picker.getByPlaceholderText(/^Models/), words);
    await search("gemini");
    expect(picker.getByRole("button", { name: /^Gemini 3.5 Pro/ })).toBeTruthy();
    await search("zebra");
    expect(picker.getByText("No model matches “zebra”.")).toBeTruthy();
    await search("terra");
    await press(picker.getAllByRole("button", { name: /^GPT-6-Terra/ })[0]!);
    await settle();
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(button("GPT-6-Terra. Pick a model")).toBeTruthy();
    expect(button(/^Effort Medium/)).toBeTruthy();
    expect(page.did()).toEqual([[`PATCH ${AT}`, { patch: { model: expect.objectContaining({ name: "codex/gpt-6-terra", effort: "medium" }) } }]]);
  });

  it("runs the chat as an agent of the person's, and as a standard one again", async () => {
    page = await show();
    let picker = await sheet(/Pick a model/);
    await press(picker.getByRole("button", { name: /^Custom/ }));
    await press(picker.getByRole("button", { name: /^Level designer/ }));
    await settle();
    expect(page.did()).toEqual([[`PATCH ${AT}`, { patch: { model: expect.objectContaining({ meta: "level-design" }) } }]]);
    picker = await sheet(/Pick a model/);
    // It opens on the model that runs it, as the desktop's does.
    expect(chosen(picker)).toEqual(["Claude Code", "Opus 5.6"]);
    await press(picker.getByRole("button", { name: /^Custom/ }));
    expect(chosen(picker)).toEqual(["Custom", "Level designer"]);
    expect(picker.queryByText(/^Fallback/)).toBeNull();
    await press(picker.getByRole("button", { name: "Standard agent" }));
    await settle();
    expect(JSON.stringify(page.did())).toContain("model.meta");
    expect((await sheet(/Pick a model/)).queryByRole("button", { name: "Standard agent" })).toBeNull();
  });

  it("says why its machine's models are not here", async () => {
    page = await show({ answers: { "GET /models": new Refused("Main PC does not answer. Nothing was changed.", 0, null, "unreachable") } });
    expect((await sheet(/Pick a model/)).getByText(/does not answer/)).toBeTruthy();
  });
});
