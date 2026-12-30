// The ways on under a chat's last turn that failed, as the phone draws them, and what a press on one asks for.
import { act, render, screen } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ChatRow } from "../../src/chat/ChatRow";
import { HereProvider } from "../../src/chat/here";
import type { Row } from "../../src/chat/rows";
import { ListsProvider } from "../../src/chats/desk";
import { LookProvider } from "../../src/look/Look";
import { PagesProvider } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { SPENT } from "../../src/sample/around";
import { stopped } from "../../src/sample/asks";
import { useStore } from "../../src/store/store";
import { fakeActs, given } from "../chats/given";
import { has, laid, press, settle } from "../asks/there";
import { KEY, there, turn } from "./there";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const HOUR = 3_600_000;
const FAILED = { open: true, final: null, run: false, workCount: 0, tally: null, facts: { error: "The provider said no" } };
const place = { machine: "pc", chain: "c" };
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

const same = (rows: readonly Row[]) => rows;
async function show(turns: any[], { agents = SPENT as readonly object[], viewOnly = false } = {}) {
  const made = there({ turns });
  made.answers["/api/agent-accounts"] = { agents };
  const acts = fakeActs();
  const { desk, view } = given();
  made.chats.show(KEY);
  await settle();
  const All = () => <>{useStore(made.chat.rows, same).map((row) => <ChatRow key={row.key} row={row} />)}</>;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><ListsProvider desk={desk} view={view} acts={acts}><PagesProvider><MenuProvider><SheetProvider>
      <HereProvider value={{ chat: made.chat, key: KEY, on: "Main PC", viewOnly, go: jest.fn(), copy: jest.fn(), fork: jest.fn() }}><All /></HereProvider>
    </SheetProvider></MenuProvider></PagesProvider></ListsProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
  return { ...made, acts };
}
const spent = (turns = [turn(1, FAILED)]) => stopped({ turns }).turns;
const WAYS = ["Switch to Codex · Work", "Continue with Claude Code", "Retry", "Use a reset credit"];
const ways = () => WAYS.filter((name) => has(screen, name));

it("sends the last message again where it failed for another reason than its plan, and waits for that", async () => {
  const { acts, asked } = await show([turn(1, FAILED)]);
  expect(ways()).toEqual(["Retry"]);
  expect(asked.some((path) => path.startsWith("/api/agent-accounts"))).toBe(false);
  let sent = () => {};
  acts.again.mockReturnValueOnce(new Promise((done) => { sent = done; }));
  await press(screen, "Retry");
  expect(acts.again.mock.calls).toEqual([[place, 1]]);
  expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled();
  await act(async () => sent());
  expect(ways()).toEqual(["Retry"]);
});

it("offers what a spent plan leaves: its own words lead, and each way names its account", async () => {
  const { acts } = await show(spent());
  expect(screen.getByText("Pro's 5-hour window is spent")).toBeTruthy();
  expect(screen.getByText(/^It's free again at .*, in 2 h\.$/)).toBeTruthy();
  expect(screen.queryByText("You've hit your usage limit.")).toBeNull();
  await press(screen, "What was said under it");
  expect(screen.getByText(/You've hit your usage limit\./)).toBeTruthy();
  expect(ways()).toEqual(["Switch to Codex · Work", "Continue with Claude Code", "Use a reset credit"]);
  await press(screen, "Switch to Codex · Work");
  await press(screen, "Continue with Claude Code");
  expect(acts.goOn.mock.calls).toEqual([
    [place, 1, { upstream: "codex-work", name: "Codex · Work", went: "Switched to Codex · Work" }],
    [place, 1, { upstream: "claude", name: "Claude Code", went: "Continued with Claude Code" }],
  ]);
});

it("lists several accounts with the room each has", async () => {
  const [own, work] = SPENT as any[];
  const third = { ...work, upstream: "codex-third", name: "Codex · Third", account: { ...work.account, identity: { ...work.account.identity, email: "third@example.com" } } };
  const { acts } = await show(spent(), { agents: [own, work, third] });
  await press(screen, "Switch to…");
  const menu = await laid("menu");
  expect(menu.getAllByText(/12%/)).toHaveLength(2);
  await press(menu, /Codex · Third/);
  expect(acts.goOn.mock.calls).toEqual([[place, 1, { upstream: "codex-third", name: "Codex · Third", went: "Switched to Codex · Third" }]]);
});

it("offers Retry once the plan is free again by itself, and no credit then", async () => {
  await show(spent());
  await settle(2 * HOUR + 30_000);
  expect(ways()).toEqual(["Switch to Codex · Work", "Continue with Claude Code", "Retry"]);
});

it("asks before it spends a credit, and leads with Retry once the plan is reset", async () => {
  const turns = spent();
  const { acts } = await show(turns);
  await press(screen, "Use a reset credit");
  const sheet = await laid();
  expect(sheet.getByText(/1 left, and one that is used can't be taken back\./)).toBeTruthy();
  expect(acts.reset).not.toHaveBeenCalled();
  acts.reset.mockResolvedValueOnce(false as never);
  await press(sheet, "Use it");
  expect(acts.reset.mock.calls).toEqual([["pc", "codex"]]);
  expect(ways()).toContain("Use a reset credit");
  let freed = (_: boolean) => {};
  acts.reset.mockReturnValueOnce(new Promise((done) => { freed = done; }) as never);
  await press(screen, "Use a reset credit");
  await press(await laid(), "Use it");
  expect(screen.getByRole("button", { name: "Use a reset credit" })).toBeDisabled();
  await act(async () => freed(true));
  expect(ways()).toEqual(["Switch to Codex · Work", "Continue with Claude Code", "Retry"]);
  // The card left the screen, and is back.
  await screen.unmount();
  await show(turns);
  expect(ways()).toEqual(["Switch to Codex · Work", "Continue with Claude Code", "Retry"]);
});

it("offers a turn that was cut at its work no second sending, but the credit that frees its plan", async () => {
  const { acts } = await show(spent([turn(1, { ...FAILED, accountRecovery: { state: "paused", manual: true } })]));
  expect(screen.getByText("Pro's 5-hour window is spent")).toBeTruthy();
  expect(ways()).toEqual(["Use a reset credit"]);
  await press(screen, "Use a reset credit");
  await press(await laid(), "Use it");
  expect(acts.reset).toHaveBeenCalledTimes(1);
  expect(ways()).toEqual([]);
});

it.each<[string, any[], object, string]>([
  ["to one who may only look", spent(), { viewOnly: true }, "Pro's 5-hour window is spent"],
  ["under a turn the chat went on from", [...spent(), turn(2)], {}, "Pro's 5-hour window is spent"],
  ["where its machine goes on by itself with another account", spent([turn(1, { ...FAILED, accountRecovery: { state: "continued", to: "codex-work" } })]), {}, "You've hit your usage limit."],
])("offers none of it %s", async (_, turns, o, head) => {
  await show(turns, o);
  expect(screen.getByText(head)).toBeTruthy();
  expect(ways()).toEqual([]);
});
