import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";
import { launchImageLibraryAsync } from "expo-image-picker";
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { Platform } from "react-native";
import { sampleTyped } from "../../src/sample/typed";
import { button, pass, prepare, press, settle, sheet, show, STORE, toast, writes, type Page } from "./shown";

let page: Page;
prepare(() => page);
const rows = [{ id: "chat:c1", chain: "c1", title: "Landing page" }];
const answers = Object.fromEntries(["/commands", "/skills?place=chat%3Astore", "/memory/sessions?limit=20", "/memory/sessions?limit=20&q=land"].map((path) => [`GET ${path}`, sampleTyped(`/api${path}`, rows as never)])) as Record<string, unknown>;
// The longer of two that begin the same is the one that is meant.
const open = (more: Parameters<typeof show>[0] = {}) => show({ answers: Object.fromEntries(Object.entries({ ...answers, ...more.answers }).reverse()), ...("run" in more ? { run: more.run } : {}) });
const list = () => within(screen.getByTestId("typed-list"));
const words = () => screen.getByTestId("composer", { includeHiddenElements: true }).props.value;

it("lists commands over the box as a slash is typed, and a pick stands in the box", async () => {
  page = await open();
  await writes("/pl");
  await settle();
  await press(list().getByRole("button", { name: /^\/plan <words>/ }));
  await settle();
  expect([words(), screen.queryByTestId("typed-list")]).toEqual(["/plan ", null]);
  // A plan of nothing is not sent.
  expect(button("Send").props.accessibilityState).toMatchObject({ disabled: true });
});

it("tags a chat by its name, which goes as the tag it is", async () => {
  page = await open();
  await writes("As in #land");
  await settle();
  await press(list().getByRole("button", { name: /^Landing page/ }));
  await settle();
  expect(words()).toBe("As in #Landing page ");
  await writes("As in #Landing page do it");
  await press(button("Send"));
  await settle();
  expect(page.asked.at(-1)!.body.content).toEqual([{ type: "text", text: "As in [Landing page](chat:c1) do it" }]);
  expect(words()).toBe("");
});

it("opens the model's sheet on the words typed for one", async () => {
  page = await open();
  await writes("/opus");
  await settle();
  await press(list().getByRole("button", { name: /^Change the model/ }));
  await settle();
  expect(screen.getByDisplayValue("opus")).toBeTruthy();
  expect(words()).toBe("");
});

it("closes its list at a press, for that word", async () => {
  page = await open();
  await writes("/");
  await settle();
  await press(button("Close the list"));
  await writes("/p");
  await settle();
  expect(screen.queryByTestId("typed-list")).toBeNull();
});

it("adds pictures, takes one out again, and sends them without a word", async () => {
  page = await open();
  jest.mocked(launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [1, 2].map((n) => ({ uri: `p${n}`, width: 10, height: 10, fileName: `P${n}.png`, mimeType: "image/png", fileSize: 900 })) });
  const adds = await sheet(/^Add to the message/);
  await press(adds.getByRole("button", { name: "Photos" }));
  await settle();
  await press(button(/^Take out P1\.png/));
  expect(page.box.files(STORE)).toMatchObject([{ name: "P2.png" }]);
  await press(button("Send"));
  await settle();
  expect(page.asked.at(-1)).toMatchObject({ ask: "POST /sessions/store/turns", body: { content: [{ type: "image", source: { media_type: "image/png" } }] } });
  expect([page.box.files(STORE), screen.getByLabelText(/^P2\.png, /)]).toEqual([[], expect.anything()]);
});

it("waits for what is read for it, also where the person was in another chat meanwhile", async () => {
  page = await open();
  let give = (_: unknown) => {};
  jest.mocked(launchImageLibraryAsync).mockReturnValueOnce(new Promise((done) => { give = done; }) as never);
  await writes("Look");
  await press((await sheet(/^Add to the message/)).getByRole("button", { name: "Photos" }));
  await settle();
  await act(async () => page.view.set({ chat: "new" }));
  await act(async () => page.view.set({ chat: "m:mac/chat:store" }));
  await settle();
  expect(button("Send").props.accessibilityState).toMatchObject({ disabled: true });
  await act(async () => give({ canceled: false, assets: [{ uri: "p", width: 1, height: 1, fileName: "Late.png", mimeType: "image/png", fileSize: 900 }] }));
  await settle();
  await press(button("Send"));
  await settle();
  expect(page.asked.at(-1)!.body.content).toMatchObject([{ type: "image" }, { text: "Look" }]);
});

it.each([["/compaction", /the ring in the box makes room/], ["/craft a skill", /opens a chat of its own there/], ["/full", /^\/full is for the computer's page$/]])("keeps %s, which only the computer's page does", async (text, why) => {
  page = await open();
  await writes(text);
  await press(button("Send"));
  await settle();
  expect(toast()).toMatch(why);
  expect([words(), page.asked]).toEqual([text, []]);
});

it("says why one could not be added, and keeps the rest", async () => {
  page = await open();
  jest.mocked(launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [{ uri: "p", width: 1, height: 1, fileName: "Huge.png", mimeType: "image/png", fileSize: 30e6 }] });
  await press((await sheet(/^Add to the message/)).getByRole("button", { name: "Photos" }));
  await settle();
  expect(toast()).toBe("Huge.png is over 20 MB");
});

it("writes a sign at the cursor from the sheet, and asks for a plan first", async () => {
  page = await open();
  await writes("Make it");
  const adds = await sheet(/^Add to the message/);
  await press(adds.getByRole("switch", { name: /^Plan first/ }));
  expect(words()).toBe("/plan Make it");
  await press(adds.getByRole("button", { name: /^Skills/ }));
  await settle();
  expect(words()).toBe("/plan Make it $");
  expect(list().getByText("$pixel-art")).toBeTruthy();
});

it("writes what is said where the cursor was, and sends nothing by itself", async () => {
  page = await open();
  await writes("Say: now");
  await fireEvent(screen.getByTestId("composer"), "selectionChange", { nativeEvent: { selection: { start: 4, end: 4 } } });
  await press((await sheet(/^Add to the message/)).getByRole("button", { name: "Speak" }));
  await settle();
  const phone = ExpoSpeechRecognitionModule as unknown as { start: jest.Mock; stop: jest.Mock; abort: jest.Mock; say: (name: string, event?: unknown) => void };
  expect(phone.start).toHaveBeenCalledWith(expect.objectContaining({ continuous: true, interimResults: true }));
  const hears = (transcript: string, isFinal = false) => act(async () => phone.say("result", { isFinal, results: [{ transcript }] }));
  await hears("make");
  await hears("Make it jump.", true);
  await hears("Then");
  expect(words()).toBe("Say: Make it jump. Then now");
  await fireEvent.changeText(screen.getByTestId("composer"), "Say: Make it jump high. Then now");
  expect(phone.abort).toHaveBeenCalledTimes(1);
  // What it heard before it stopped undoes nothing that was written since.
  await hears("Then go", true);
  expect(words()).toBe("Say: Make it jump high. Then now");
  await press((await sheet(/^Add to the message/)).getByRole("button", { name: "Speak" }));
  await settle();
  await hears("Then");
  await press(button("Stop listening"));
  expect(phone.stop).toHaveBeenCalled();
  await act(async () => phone.say("end"));
  await pass(50);
  expect(button("Add to the message")).toBeTruthy();
  expect(page.asked).toEqual([]);
});

it("says so where an Android phone has nothing that writes down speech", async () => {
  page = await open();
  const phone = ExpoSpeechRecognitionModule as unknown as { start: jest.Mock; isRecognitionAvailable: jest.Mock };
  phone.start.mockClear();
  phone.isRecognitionAvailable.mockReturnValue(false);
  const { OS } = Platform;
  Platform.OS = "android";
  await press((await sheet(/^Add to the message/)).getByRole("button", { name: "Speak" }));
  await settle();
  Platform.OS = OS;
  phone.isRecognitionAvailable.mockReturnValue(true);
  expect(toast()).toMatch(/^This phone has no service that writes down speech/);
  expect(phone.start).not.toHaveBeenCalled();
});

it("listens no more once what was said is sent", async () => {
  page = await open();
  await press((await sheet(/^Add to the message/)).getByRole("button", { name: "Speak" }));
  await settle();
  const phone = ExpoSpeechRecognitionModule as unknown as { abort: jest.Mock; say: (name: string, event?: unknown) => void };
  phone.abort.mockClear();
  const hears = (transcript: string) => act(async () => phone.say("result", { isFinal: false, results: [{ transcript }] }));
  await hears("Deploy it");
  await press(button("Send"));
  await hears("Deploy it now");
  await settle();
  expect([phone.abort.mock.calls.length, words(), page.asked.at(-1)!.body.content]).toEqual([1, "", [{ type: "text", text: "Deploy it" }]]);
});

it("is for the agents it starts with alone, and says so over its words", async () => {
  page = await open({ answers: { "GET /agents": { shipped: [{ tag: "product", name: "Product" }, { tag: "end-user", name: "End user" }], saved: [] } } });
  await settle();
  await writes("@product ");
  expect(screen.getByText("Only Product gets this. Your agent hears nothing of it.")).toBeTruthy();
  await press(button("Send"));
  expect(toast()).toMatch(/^Ask Product something/);
  await writes("@product @end-user Who is it for?");
  expect(screen.getByText("Only Product and End user get this. Your agent hears nothing of it.")).toBeTruthy();
  await press(button("Send"));
  await settle();
  expect(page.does.askSaved).toHaveBeenCalledWith(STORE, { tags: ["product", "end-user"], names: "Product and End user", question: "Who is it for?", changes: null }, []);
  expect([page.did(), words()]).toEqual([[], ""]);
  // Past its start a tag is for the chat's agent to use.
  await writes("Ask @product who it is for");
  expect(screen.queryByText(/^Only /)).toBeNull();
});
