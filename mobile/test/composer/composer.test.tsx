import { act, screen, within, fireEvent } from "@testing-library/react-native";
import { getAnimatedStyle } from "react-native-reanimated";
import { sampleAsks } from "../../src/sample/asks";
import { button, holds, pass, prepare, press, settle, show, STORE, up, writes, type Page } from "./shown";

let page: Page;
prepare(() => page);
const did = () => page.asked.splice(0).map(({ ask, body }) => [ask, body?.content?.[0].text ?? body?.text]);

it("sends what is written, and has nothing to send while the box is empty", async () => {
  page = await show();
  expect(button("Send").props.accessibilityState).toMatchObject({ disabled: true });
  await press(button("Send"));
  await writes("  \n");
  await press(button("Send"));
  await settle();
  expect(did()).toEqual([]);
  await writes("Make it follow the thumb ");
  expect(page.box.draft(STORE)).toBe("Make it follow the thumb ");
  await press(button("Send"));
  expect(page.box.draft(STORE)).toBe("");
  expect(screen.getByTestId("composer").props.value).toBe("");
  await settle();
  expect(did()).toEqual([["POST /sessions/store/turns", "Make it follow the thumb"]]);
});

it("works no more once the turn it began is over, though the page did not read that turn yet", async () => {
  page = await show();
  await writes("Make it quick");
  await press(button("Send"));
  await pass(300);
  expect(screen.getByTestId("composer").props.placeholder).toBe("Write to it while it works");
  await pass(16_000);
  expect(screen.getByTestId("composer").props.placeholder).toBe("Ask for follow-up changes");
  expect(screen.getByText("Make it quick")).toBeTruthy();
});

it("sends its words as an answer only to a question of the chat's own that stands over it", async () => {
  page = await show();
  for (const [row, none] of [["held", "none"], ["ask", undefined]] as const) {
    const waits = sampleAsks("store", Date.now()).find(({ id }) => id.startsWith(row === "ask" ? "ask:" : "card:"))!;
    await act(async () => page.made.say("mac", [waits]));
    await writes(`To the ${row}`);
    await press(button("Send"));
    await settle();
    expect(page.asked.pop()!.headers["x-filament-asks"]).toBe(none);
  }
});

it("goes on with its chat to another machine, and takes along what was being written", async () => {
  page = await show();
  await writes("And the boss?");
  page.looked.length = 0;
  await act(async () => {
    page.made.say("pc", [{ ...page.made.feeds.get().by.mac!.rows["chat:store"]! }]);
    page.made.say("mac", [{ id: "chat:store", away: { standing: "given", to: { id: "pc" }, at: Date.now() } }]);
  });
  await settle();
  expect(new Set(page.looked)).toEqual(new Set(["pc"]));
  expect(screen.getByTestId("composer").props.value).toBe("And the boss?");
  await press(button("Send"));
  await settle();
  expect(page.asked).toMatchObject([{ at: "pc", ask: "POST /sessions/store/turns", body: { content: [{ text: "And the boss?" }] } }]);
  expect(page.box.draft(STORE)).toBe("");
});

it("names the machine the chat is on under its title, where there are several", async () => {
  page = await show();
  expect(button(/, on MacBook Pro\. Show its menu$/)).toBeTruthy();
  await act(async () => page!.made.machines.set(({ all }) => ({ all: all!.filter(({ id }) => id === "mac") })));
  await settle();
  expect(screen.queryByRole("button", { name: /, on .*Show its menu$/ })).toBeNull();
  expect(button(/Show its menu$/)).toBeTruthy();
});

it("offers Stop while the agent works, and Send again as soon as there are words", async () => {
  page = await show({ run: { kind: "harness" } });
  expect(screen.getByTestId("composer").props.placeholder).toBe("Write to it while it works");
  await writes("And the boss?");
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  await press(button("Send"));
  await settle();
  expect(did()).toEqual([["POST /runs/r1/steer", "And the boss?"]]);
  await press(button("Stop"));
  await settle();
  expect(did()).toEqual([["POST /sessions/store/stop", undefined]]);
  expect(screen.getByTestId("composer").props.placeholder).toBe("Stopping…");
  expect(button("Stopping")).toBeDisabled();
  await pass(5000);
  await press(button("Force stop"));
  await settle();
  expect(page.asked.at(-1)).toMatchObject({ ask: "POST /sessions/store/stop", body: { force: true } });
});

const waysTo = async (words: string) => {
  await writes(words);
  return holds("Send");
};
const titles = (part: ReturnType<typeof within>) => part.getAllByRole("button").map((one) => String(one.props.accessibilityLabel ?? "").split(/[,.]/)[0]).filter((name) => !/^(Close|$)/.test(name));

it("asks how a message goes where Send is held, by what the run takes", async () => {
  page = await show({ run: { kind: "coding-agent", meta: { steer: "live", interrupts: true } } });
  const ways = await waysTo("Not that file");
  expect(titles(ways)).toEqual(["At its next step", "When it's done", "Interrupt and send", "Stop and send", "Only stop it"]);
  await press(ways.getByRole("button", { name: /^Interrupt and send/ }));
  await settle();
  expect(screen.queryByTestId("sheet")).toBeNull();
  expect(page.asked).toMatchObject([{ ask: "POST /runs/r1/steer", body: { text: "Not that file", interrupt: true } }]);
  expect(page.box.draft(STORE)).toBe("");
});

it("keeps the words where the turn is only stopped", async () => {
  page = await show({ run: { kind: "harness" } });
  await press((await waysTo("Wait")).getByRole("button", { name: /^Only stop it/ }));
  await settle();
  expect(did()).toEqual([["POST /sessions/store/stop", undefined]]);
  expect(screen.getByTestId("composer").props.value).toBe("Wait");
});

it("shows what waits for the turn's end in the order it goes, each to be sent now, put first, edited or deleted", async () => {
  page = await show({ run: { kind: "harness" } });
  for (const words of ["First", "Second", "Third"]) await act(async () => void page.box.post(STORE, words, "when-done"));
  await settle();
  expect(did()).toEqual([]);
  const rows = () => screen.getAllByRole("button", { name: /^\d of \d: / }).map((one) => one.props.accessibilityLabel);
  expect(screen.getByText("3 queued")).toBeTruthy();
  expect(screen.getByText("The next goes as this turn ends")).toBeTruthy();
  expect(rows()).toEqual(["1 of 3: First", "2 of 3: Second", "3 of 3: Third"]);
  const choose = async (row: RegExp, item: string) => {
    await press(button(row));
    await fireEvent(screen.getByTestId("menu"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 318, height: 300 } } });
    await settle();
    await press(within(screen.getByTestId("menu")).getByText(item));
    await settle();
  };
  await choose(/Third$/, "Put first");
  expect(rows()).toEqual(["1 of 3: Third", "2 of 3: First", "3 of 3: Second"]);
  await choose(/First$/, "Edit");
  expect(screen.getByTestId("composer").props.value).toBe("First");
  await choose(/Second$/, "Delete");
  expect(rows()).toEqual(["1 of 1: Third"]);
  await choose(/Third$/, "Send at its next step");
  expect(did()).toEqual([["POST /runs/r1/steer", "Third"]]);
  expect(screen.queryByTestId("waiting")).toBeNull();
});

it("says why nothing of what waits goes, and goes on at the person's word", async () => {
  page = await show({ run: { kind: "harness" } });
  await act(async () => void page.box.post(STORE, "And then this", "when-done"));
  await settle();
  await press(button("Stop"));
  await settle();
  page.run = null;
  await act(async () => page.ends());
  await pass(16_000);
  await settle();
  expect(screen.getByText("The last turn was stopped. Continue sends the next one.")).toBeTruthy();
  did();
  await press(button("Continue"));
  await settle();
  expect(did()).toEqual([["POST /sessions/store/turns", "And then this"]]);
});

it("rides the keyboard in its frame, its strip stepping aside", async () => {
  page = await show();
  const style = (id: string) => (getAnimatedStyle as unknown as (el: unknown) => { opacity: number; transform: { translateY: number }[] })(screen.getByTestId(id));
  expect(style("riding").transform[0].translateY).toBeCloseTo(0);
  expect(style("riding-foot").opacity).toBe(1);
  // 42 of strip and 24 under it are the keyboard's to cover, but for the gap that is left.
  for (const [height, progress] of [[-90, 0.3], [-300, 1], [-340, 1], [0, 0]]) {
    await act(async () => { up.height.value = height; up.progress.value = progress; });
    await pass(17);
    expect(style("riding").transform[0].translateY).toBeCloseTo(height + progress * (42 + 24 - 8));
    expect(style("riding-foot").opacity).toBeCloseTo(1 - Math.min(1, progress * 1.6));
  }
});
