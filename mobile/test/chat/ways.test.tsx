// The ways on under a chat's last turn, where it failed and where its agent offers one, as the phone draws them, and what a press on one asks for.
import { act, render, screen } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Refused } from "../../src/acts/send";
import { ChatRow } from "../../src/chat/ChatRow";
import { HereProvider } from "../../src/chat/here";
import type { Row } from "../../src/chat/rows";
import { ListsProvider } from "../../src/chats/desk";
import { LookProvider } from "../../src/look/Look";
import { MineProvider } from "../../src/machines/mine";
import { PagesProvider } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import { SPENT } from "../../src/sample/around";
import { stopped } from "../../src/sample/asks";
import { useStore } from "../../src/store/store";
import { fakeActs, given } from "../chats/given";
import { has, laid, press, settle } from "../asks/there";
import { KEY, sends, there, turn } from "./there";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const HOUR = 3_600_000;
const FAILED = { open: true, final: null, run: false, workCount: 0, tally: null, facts: { error: "The provider said no" } };
const place = { machine: "pc", chain: "c" };
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

const same = (rows: readonly Row[]) => rows;
async function show(turns: any[], { agents = SPENT as readonly object[], viewOnly = false, write = jest.fn() } = {}) {
  const made = there({ turns });
  made.answers["/api/agent-accounts"] = { agents };
  const acts = fakeActs();
  const to = sends(made);
  const { desk, view } = given();
  made.chats.show(KEY);
  await settle();
  const All = () => <>{useStore(made.chat.rows, same).map((row) => <ChatRow key={row.key} row={row} />)}</>;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={to.mine}><ToastProvider><ListsProvider desk={desk} view={view} acts={acts}><PagesProvider><MenuProvider><SheetProvider>
      <HereProvider value={{ chat: made.chat, key: KEY, on: "Main PC", viewOnly, go: jest.fn(), copy: jest.fn(), fork: jest.fn(), back: jest.fn(), write }}><All /></HereProvider>
    </SheetProvider></MenuProvider></PagesProvider></ListsProvider></ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
  return { ...made, acts, to };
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

it("has the ways on in the card of what its machine asks before the message goes again", async () => {
  const { to } = await show([turn(1, FAILED)]);
  expect(ways()).toEqual(["Retry"]);
  await act(async () => to.box.hold(place, "Ask 1", new Refused("Its cache has gone cold.", 409, { resumeQuestion: { why: "cold" } }), { continues: 1 }));
  expect(ways()).toEqual([]);
  await act(async () => void to.box.take(place, to.box.sending(place)[0]!.id));
  expect(ways()).toEqual(["Retry"]);
});

describe("what its agent offers as the turn ends", () => {
  const sent = async (more: Record<string, unknown>, name: string, o = {}) => {
    const { to } = await show([turn(1, more)], o);
    await press(screen, name);
    const did = to.did().map(([ask, body]) => [ask, (body as any)?.content?.[0].text]);
    return [did, has(screen, name)];
  };
  it("is a workflow of the message", async () => {
    const { to } = await show([turn(1, { flowOffer: true })]);
    await press(screen, "Run as a workflow");
    expect(to.did()).toEqual([["POST turns", expect.objectContaining({ flow: true, content: [{ type: "text", text: "Ask 1" }] })]]);
    expect(has(screen, "Run as a workflow")).toBe(false);
  });

  it("is to plan it first, as deep as the person says, or to just do it", async () => {
    const planOffer = { depth: "light" };
    expect(await sent({ planOffer }, "Plan")).toEqual([[["POST turns", "/plan light"]], false]);
    await screen.unmount();
    expect(await sent({ planOffer }, "Just do it")).toEqual([[["POST turns", "Just do it, no planning first."]], false]);
    await screen.unmount();
    const { to } = await show([turn(1, { planOffer })]);
    await press(screen, /^Deep/);
    await press(screen, "Plan");
    expect(to.did()).toEqual([["POST turns", expect.objectContaining({ plan: true, content: [{ type: "text", text: "/plan deep" }] })]]);
  });

  it("is a go for the plan it made, or words that change it", async () => {
    const planReady = { tasks: 4, steps: 0, goal: "Ship the crab" };
    expect(await sent({ planReady }, "Approve")).toEqual([[["POST turns", "Go — the plan is approved."]], false]);
    await screen.unmount();
    const write = jest.fn();
    const { to } = await show([turn(1, { planReady })], { write });
    expect(screen.getByText(/Ship the crab/)).toBeTruthy();
    await press(screen, "Amend");
    expect(write).toHaveBeenCalledWith("/plan ", "");
    // They are writing it already.
    to.box.write(place, "/plan smaller");
    await press(screen, "Amend");
    expect(write).toHaveBeenLastCalledWith("", "");
  });

  it("is the chat on another machine", async () => {
    const moveOffer = { to: { name: "MacBook" } };
    const { acts, to } = await show([turn(1, { moveOffer })]);
    expect(screen.getByText(/go on with this chat on MacBook/)).toBeTruthy();
    await press(screen, "See how it moves");
    expect(acts.ask).toHaveBeenCalledWith("move-on", KEY);
    await press(screen, "Not now");
    expect(to.did()).toEqual([["DELETE move-offer", undefined]]);
  });

  it.each([["was stopped", { stopped: { by: "you" } }], ["failed before it said", FAILED]])("is none of these where the turn %s", async (_, more) => {
    for (const offer of [{ flowOffer: true }, { planReady: { tasks: 4, steps: 0 } }]) {
      const { chat } = await show([turn(1, { ...offer, ...more })]);
      expect(chat.rows.get().filter(({ kind }) => kind === "offer")).toEqual([]);
      await screen.unmount();
    }
    const { chat } = await show([turn(1, { moveOffer: { to: { name: "MacBook" } }, stopped: { by: "you" } })]);
    expect(chat.rows.get().filter(({ kind }) => kind === "offer")).toEqual([]);
  });

  it("has no buttons on a phone that only looks, and none once the person wrote on", async () => {
    await show([turn(1, { flowOffer: true })], { viewOnly: true });
    expect(screen.getByText("Run this as a workflow?")).toBeTruthy();
    expect(has(screen, "Run as a workflow")).toBe(false);
    await screen.unmount();
    await show([turn(1, { planReady: { tasks: 4, steps: 0 } }), turn(2)]);
    expect(screen.getByText(/^Your plan is ready/)).toBeTruthy();
    expect(has(screen, "Approve")).toBe(false);
  });
});
