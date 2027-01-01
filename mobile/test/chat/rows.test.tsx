// Every kind of row as it is drawn, and what a press on it does.
import * as tools from "../../../src/ui/harness/lib/tool-row.js";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import type { ComponentProps } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ChatRow } from "../../src/chat/ChatRow";
import { HereProvider, type Here } from "../../src/chat/here";
import type { Row } from "../../src/chat/rows";
import { ViewerProvider } from "../../src/chat/Viewer";
import { ListsProvider } from "../../src/chats/desk";
import { LookProvider } from "../../src/look/Look";
import { MineProvider } from "../../src/machines/mine";
import { PagesProvider } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import { useStore } from "../../src/store/store";
import { Lost } from "../../src/wire/line";
import { fakeActs, given } from "../chats/given";
import { call, KEY, logOf, Refusal, sends, there, turn, type Event } from "./there";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
beforeEach(() => { jest.useFakeTimers({ now: 1_800_000_600_000 }); });
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});
const settle = (ms = 1000) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

let made: ReturnType<typeof there>;
let to: ReturnType<typeof sends>;
const acts = fakeActs();
const does = { go: jest.fn(), copy: jest.fn(), fork: jest.fn(), back: jest.fn(), write: jest.fn() };
const same = (rows: readonly Row[]) => rows;
const All = () => <>{useStore(made.chat.rows, same).map((row) => <View key={row.key} testID={`${row.kind}:${row.key}`}><ChatRow row={row} /></View>)}</>;
async function show(o: Parameters<typeof there>[0], { more = {}, scheme = "dark", answers = {} }: { more?: Partial<Here>; scheme?: ComponentProps<typeof LookProvider>["theme"]; answers?: Record<string, unknown> } = {}) {
  for (const one of Object.values(does)) one.mockClear();
  made = there(o);
  to?.box.close();
  to = sends(made);
  Object.assign(made.answers, answers);
  made.chats.show(KEY);
  await settle();
  made.chat.near(made.chat.now.get().turns);
  await settle();
  const { desk, view } = given();
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme={scheme}><MineProvider mine={to.mine}><ToastProvider><ListsProvider desk={desk} view={view} acts={acts}><PagesProvider><MenuProvider><SheetProvider><ViewerProvider>
      <HereProvider value={{ chat: made.chat, key: KEY, on: "Main PC", viewOnly: false, ...does, ...more }}><All /></HereProvider>
    </ViewerProvider></SheetProvider></MenuProvider></PagesProvider></ListsProvider></ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
}
const press = async (what: string | RegExp, which = -1) => {
  await fireEvent.press(screen.getAllByRole("button", { name: what }).at(which)!);
  await settle();
};
const sees = (words: string | RegExp) => expect(screen.getAllByText(words).length).toBeGreaterThan(0);

const PATCH = "--- a/stick.ts\n+++ b/stick.ts\n@@ -1,2 +1,2 @@\n const reach = 48;\n-if (far < 1) return;\n+if (far < 3) return;\n";
const EVERYTHING: Event[][] = [
  [{ type: "round-thinking" }, { type: "round-text" }, ...call("read", "Read", { kind: "read", subject: "src/keys.ts" }, { preview: "1 line" }), ...call("find", "Grep", { kind: "search", subject: "getAxis" })],
  [...call("write", "Edit", { kind: "edit", subject: "src/stick.ts" }), { type: "subagent-dispatch", agentId: "sa_1", description: "Look at the tests" }],
  [{ type: "steer", id: "s1", kind: "note", text: "And the claws", at: 1 }, { type: "steer-read", ids: ["s1"] }],
  [...call("run", "Bash", { subject: "npm test", said: "Run the tests" }, { ok: false, preview: "1 failed", exitCode: 1 }),
    { type: "artifact", id: "p1", title: "Store page", v: 1 }, { type: "visual", id: "v1", title: "feature_graphic" },
    { type: "plan", items: [{ text: "Draw it", status: "done" }, { text: "Ship it", status: "pending" }] },
    { type: "agent-notice", severity: "warning", title: "Model fallback" }],
];
const everything = {
  turns: [turn(1, { answer: "It is **in**. See https://example.com/crab", tally: { calls: 4, legs: 3 }, facts: { model: "claude-opus-5-6", upstream: "anthropic", costUsd: 0.52, changes: ["The results of turn 1 went as one line each"] } })],
  logs: { 1: logOf(EVERYTHING) }, works: { 1: [{ thinks: "Two numbers.", says: "I look first.", calls: ["read", "find"] }, { calls: ["write"] }, { calls: ["run"] }] },
  changes: { 1: { totals: { files: 2, added: 5, removed: 1 }, files: [{ path: "src/stick.ts", status: "modified", added: 4, removed: 1 }, { path: "src/new.ts", status: "added", added: 1, removed: 0 }] } },
  bounds: [{ type: "letter", id: "lt_1", afterTurn: 1, at: 1_800_000_060_000, way: "in", subject: "The stick", text: "It is yours.", words: true, with: { id: "arena", title: "Arena" } }, { type: "threads", afterTurn: 1, at: 1_800_000_060_000, mode: null, threads: [{ id: "s8", title: "Props" }] }],
};

it.each(["dark", "light"] as const)("draws every kind of row, folded and open, %s", async (scheme) => {
  await show(everything, { scheme });
  for (let round = 0; round < 3; round++) {
    const closed = made.chat.rows.get().filter((row) => "open" in row && !row.open);
    await act(async () => { for (const { key } of closed) made.chat.turn(key); });
    await settle();
  }
  const rows = made.chat.rows.get();
  expect([...new Set(rows.map((row) => row.kind))].sort()).toEqual(["call", "files", "fold", "foot", "group", "letter", "mine", "note", "piece", "plan", "sites", "steer", "text", "thought", "threads"]);
  expect(rows.filter((row) => !within(screen.getByTestId(`${row.kind}:${row.key}`)).queryAllByText(/\S/).length).map((row) => row.key)).toEqual([]);
  for (const words of ["Ask 1", "Two numbers.", "And the claws", "Model fallback", "It is yours.", "Props", "Store page", "feature graphic", "Draw it", "2 files changed", "example.com"]) sees(words);
});

describe("a press on a row", () => {
  it("unfolds the work, a group in it, a call in that, and folds them again", async () => {
    await show(everything);
    expect(screen.queryByText("Two numbers.")).toBeNull();
    await press(/^Worked/, 0);
    await press(/^Thought/);
    sees("Two numbers.");
    await press(/^Explore/);
    await press(/^Read keys\.ts/);
    sees("1 line");
    await press(/^Read keys\.ts/);
    expect(screen.queryByText(/^1 line$/)).toBeNull();
    await press(/^Worked/, 0);
    expect(screen.queryByText("Two numbers.")).toBeNull();
  });

  it("shows what an edit changed, and says where that could not be read", async () => {
    await show(everything);
    made.answers["/api/sessions/c/turns/1/calls/write/change"] = { patch: PATCH, added: 1, removed: 1 };
    await press(/^Worked/, 0);
    await press(/^Edit stick\.ts/);
    sees("if (far < 3) return;");
    sees(/−1/);

    await show(everything);
    made.answers["/api/runs/r1/changes"] = new Lost("cut");
    await press(/^Worked/, 0);
    await press(/^Edit stick\.ts/);
    sees("The change could not be read. Try again");
    delete made.answers["/api/runs/r1/changes"];
    made.answers["/api/sessions/c/turns/1/calls/write/change"] = { patch: PATCH, added: 1, removed: 1 };
    await press(/could not be read/);
    sees("if (far < 3) return;");
  });

  it("copies the answer, forks from its turn and tells the turn's numbers", async () => {
    await show(everything);
    await press("Copy");
    expect(does.copy).toHaveBeenCalledWith("It is **in**. See https://example.com/crab");
    await press("Fork from here");
    expect(does.fork).toHaveBeenCalledWith(made.chat.now.get().turns[0]);
    await press(/^Details/);
    sees("This turn");
    sees("$0.52");
    sees("The results of turn 1 went as one line each");
  });

  it("offers a phone that may only look no fork", async () => {
    await show(everything, { more: { viewOnly: true } });
    expect(screen.queryByRole("button", { name: "Fork from here" })).toBeNull();
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
  });

  it("goes to the chat a letter came from, and to a thread it started", async () => {
    await show(everything);
    await press(/^From Arena/);
    await press("Open its chat");
    expect(does.go).toHaveBeenLastCalledWith({ chat: "arena" });
    await press(/^Props/);
    expect(does.go).toHaveBeenLastCalledWith({ chat: "s8" });
  });
});

it("cuts a long message and a long result until all of it is asked for", async () => {
  const long = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join("\n");
  await show({ turns: [turn(1, { ask: long })], logs: { 1: logOf([call("a", "Bash", { subject: "ls" }, { preview: long, chars: long.length })]) } });
  expect(screen.queryByText(/line 60/)).toBeNull();
  await press("Show all of it");
  sees(/line 60/);
  await press(/^Worked/);
  await press(/^Bash|^Run|^ls/);
  await press("Show all 60 lines");
  expect(screen.getAllByText(/line 1 line 2/)).toHaveLength(2);
});

it("reads the rest of a cut result as its call is opened, and draws it as its head was", async () => {
  const tool = { id: "a", name: "Bash", card: { kind: "shell", title: "Bash", subject: "ls" }, result: "one\ntwo", resultChars: 13 };
  const work = { n: 1, from: 0, next: null, total: 1, work: [{ role: "assistant", content: [{ type: "tool_use", id: "a", name: "Bash", input: {} }], tools: [tool] }] };
  await show({}, { answers: { "/api/sessions/c/turns/1/work": work, "/api/sessions/c/turns/1/calls/a/result": new Refusal(503) } });
  await press(/^Worked/);
  await press(/\bls\b/);
  sees(/one two/);
  made.answers["/api/sessions/c/turns/1/calls/a/result"] = { result: "one\ntwo\nthree", chars: 13 };
  await press("The rest could not be read. Try again");
  sees(/one two three/);
  expect(screen.queryByText(/could not be read/)).toBeNull();
});

it("gives no compaction back where the phone may only look", async () => {
  const bounds = [{ type: "compaction", id: 7, afterTurn: 1, fromTurn: 1, toTurn: 1, kind: "plain", method: "fold", undoable: true }];
  await show({ turns: [turn(1)], bounds }, { more: { viewOnly: true } });
  expect(screen.getByText(/instant fold|folded/i)).toBeTruthy();
  expect(screen.queryByText("Undo")).toBeNull();
});

it("shows whole a note that opens to nothing, and offers no press on it", async () => {
  await show({ turns: [turn(1, { open: true, final: null, run: false, cutOff: true })] });
  const note = screen.getByText(/cut/i);
  expect(note.props.numberOfLines).toBeUndefined();
  expect(screen.queryByRole("button", { name: /cut/i })).toBeNull();
});

it("draws the rest of a chat where one row of it cannot be drawn", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  await show({ logs: { 1: logOf([call("a", "Bash", { subject: "ls" }), [{ type: "round-text" }, ...call("b", "Read", { kind: "read", subject: "a.ts" })]]) }, works: { 1: [{ calls: ["a"] }, { says: "Then that.", calls: ["b"] }] } });
  const { describeCall } = tools;
  jest.spyOn(tools, "describeCall").mockImplementation((one, o) => { if (one.id === "a") throw new Error("odd"); return describeCall(one, o); });
  await press(/^Worked/);
  sees("Something here is not as this app knows it. Its computer shows it.");
  sees("Answer 1");
  expect(screen.getAllByRole("button", { name: /^Read a\.ts/ })).toHaveLength(1);
});

it("asks for a picture the person sent where its machine keeps it", async () => {
  const kept = { type: "image", source: { type: "kept", media_type: "image/png", bytes: 70, path: "/sessions/c/turns/1/files/ab12-0" } };
  const turns = [turn(1, { user: { role: "user", content: [kept, { type: "text", text: "Like this" }] } })];
  await show({ turns }, { answers: { "/api/sessions/c/turns/1/files/ab12-0": true } });
  sees("Like this");
  expect(made.took(/^\/api\/sessions\/c\/turns\/1\/files\/ab12-0$/)).toHaveLength(1);
  expect(screen.queryByText("No longer kept")).toBeNull();
  await press("A picture you sent");
  expect(within(screen.getByTestId("viewer")).getByLabelText("A picture you sent").props.source).toEqual({ uri: "file:////api/sessions/c/turns/1/files/ab12-0" });
});

it("shows a picture its agent made, read where it stands", async () => {
  const made1 = (id: string, file: string) => call(id, "image_gen", { kind: "image", subject: id }, { file });
  await show({ logs: { 1: logOf([made1("A fox", "C:\\art\\fox.png"), made1("A hen", "/gone/hen.png")]) } }, { answers: {
    "/api/files/read?cwd=C%3A%5Cart&path=fox.png": { kind: "image", dataUrl: "data:image/png;base64,AA" }, "/api/files/read?cwd=%2Fgone&path=hen.png": new Refusal(404),
  } });
  await press(/^Worked/);
  await press(/fox/);
  await press(/hen/);
  sees("No longer kept");
  await press("A fox");
  expect(within(screen.getByTestId("viewer")).getByLabelText("A fox").props.source).toEqual({ uri: "data:image/png;base64,AA" });
});

it("reads a picture again that could not be read, where it is looked at whole", async () => {
  const images = [{ ref: "p1", type: "image/png" }, { ref: "p2", type: "image/png" }];
  await show({ logs: { 1: logOf([call("shot", "mcp__phone__screenshot", { kind: "mcp", subject: "the Inbox" }, { images })]) } }, { answers: { "/api/runs/images/p2": true, "/api/runs/images/p1": new Lost("cut") } });
  await press("the Inbox");
  const viewer = () => within(screen.getByTestId("viewer"));
  expect(viewer().getByText("It could not be read.", { includeHiddenElements: true })).toBeTruthy();
  made.answers["/api/runs/images/p1"] = true;
  await fireEvent.press(viewer().getByText("Try again", { includeHiddenElements: true }));
  await settle();
  expect(viewer().queryByText("It could not be read.", { includeHiddenElements: true })).toBeNull();
});

it("shows a turn's pictures, the newest in sight and the rest behind a press, and why one is gone", async () => {
  const images = Array.from({ length: 15 }, (_, i) => ({ ref: `p${i}`, type: "image/png" }));
  await show({ logs: { 1: logOf([call("shot", "mcp__phone__screenshot", { kind: "mcp", subject: "the Inbox" }, { images })]) } });
  sees("3 earlier");
  expect(made.took(/images\/p\d+/).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `images/p${i + 3}`).sort());
  expect(screen.getAllByText("No longer kept")).toHaveLength(12);
  await press("3 earlier pictures");
  sees("3 of 15");
});

it("says why a turn failed, once, with what was said under it", async () => {
  await show({ turns: [turn(1, { open: true, final: null, run: false, workCount: 0, tally: null, facts: { error: "The provider said no", errorDetail: "HTTP 429" } })] });
  sees("The provider said no");
  expect(screen.queryByText("failed")).toBeNull();
  await press("What was said under it");
  sees("HTTP 429");
});
