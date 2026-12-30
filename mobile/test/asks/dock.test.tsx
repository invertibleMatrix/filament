// The place of a chat's cards over its composer: one at a time, and only for what is meant.
import { fireEvent, screen } from "@testing-library/react-native";
import { Keyboard } from "react-native";
import { Refused } from "../../src/acts/send";
import { dock, every, has, press, settle, show, toast } from "./there";

const keyboard = jest.requireMock("react-native-keyboard-controller");
let made: Awaited<ReturnType<typeof show>>;
let all: ReturnType<typeof every>;
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  all = every();
});
afterEach(() => {
  made.close();
  jest.useRealTimers();
});
const asks = (id: string, command: string, at = 1, more: object = {}) => ({ id: `ask:${id}`, chain: "c", ask: { id, kind: "permission", from: "chat", tool: "bash", question: "", command, options: [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }], words: true, at, ...more } });
const said = () => ["one", "two", "three"].filter((words) => screen.queryByLabelText(words));

it("is not there while nothing waits, nor for what waits in another chat", async () => {
  made = await show([{ ...asks("x", "one"), chain: "touch" }]);
  expect(screen.queryByTestId("ask-dock")).toBeNull();
  await made.say([asks("y", "two")]);
  await settle();
  expect(said()).toEqual(["two"]);
});

it("has the one that waited longest first, what holds no turn up last, and the next by a press", async () => {
  const { h1 } = all as { h1: any };
  made = await show([{ ...h1, card: { ...h1.card, at: 0 } }, asks("b", "two", 2), asks("a", "one", 1)]);
  expect([said(), has(dock(), "1 of 3, show the next")]).toEqual([["one"], true]);
  await press(dock(), /show the next$/);
  expect(said()).toEqual(["two"]);
  await press(dock(), /show the next$/);
  expect(dock().getByText(/run two sub-agents in parallel/)).toBeTruthy();
  await press(dock(), /show the next$/);
  expect(said()).toEqual(["one"]);
});

it("holds the one that is read while others come, and goes on to the next as it is answered", async () => {
  made = await show([asks("b", "two", 2)]);
  await made.say([asks("c", "three", 3)]);
  await settle();
  await press(dock(), /show the next$/);
  await made.say([asks("a", "one", 1)]);
  await settle();
  expect(said()).toEqual(["three"]);
  await press(dock(), "Allow once");
  expect(made.did()[0]![0]).toBe("POST /sessions/c/asks/c/answer");
  expect([said(), has(dock(), "1 of 2, show the next")]).toEqual([["one"], true]);
});

it("takes no press meant for the card before it", async () => {
  made = await show([asks("a", "one", 1), asks("b", "two", 2)]);
  await press(dock(), "Allow once", 250);
  // The next one is there, and only just.
  await press(dock(), "Allow once", 100);
  expect(made.did().map(([ask]) => ask)).toEqual(["POST /sessions/c/asks/a/answer"]);
  await settle(700);
  expect(said()).toEqual(["two"]);
  await press(dock(), "Allow once");
  expect(made.did().map(([ask]) => ask)).toEqual(["POST /sessions/c/asks/b/answer"]);
});

it("brings a card back with why where its answer came to nothing", async () => {
  made = await show([asks("a", "one")], { answers: { "POST /sessions/c/asks/a": new Refused("Main PC does not answer. Nothing was changed.") } });
  await press(dock(), "Allow once");
  expect(toast()!.getByText("Main PC does not answer. Nothing was changed.")).toBeTruthy();
  expect(said()).toEqual(["one"]);
});

it("goes as the same ask is answered on another screen, and as its machine is lost, for an offer alone", async () => {
  made = await show([asks("a", "one"), all.h1!]);
  await made.stand(false);
  await settle();
  expect([said(), has(dock(), /show the next$/)]).toEqual([["one"], false]);
  await made.say([], ["ask:a"]);
  await settle();
  expect(screen.queryByTestId("ask-dock")).toBeNull();
});

it("is one line while the person writes, which puts the keyboard away", async () => {
  const stands = jest.spyOn(keyboard, "useKeyboardState").mockImplementation((read: any) => read({ isVisible: true }));
  const away = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
  made = await show([asks("a", "one", 1, { judged: { reason: "It writes outside" } })]);
  expect([said(), has(dock(), "Allow once")]).toEqual([[], false]);
  await fireEvent(dock().getByRole("button", { name: "Run a command? It writes outside Show it" }), "buttonPress", { nativeEvent: {} });
  expect(away).toHaveBeenCalledTimes(1);
  stands.mockRestore();
  away.mockRestore();
});

it("names the agent of the chat's that asks", async () => {
  made = await show([asks("sa_1.1", "one", 1, { from: "sa_1" })]);
  expect(dock().getByText("A sub-agent waits for your answer")).toBeTruthy();
});

it("counts each offer down by its own time, and none before its machine said it", async () => {
  const second = JSON.parse(JSON.stringify(all.h1!).replaceAll("h1", "h2"));
  second.card.at += 1;
  const lists = { "GET /sessions/c/held-launches": { holds: [{ id: "h1", left: 40_000 }] } };
  made = await show([all.h1!, second], { answers: lists });
  expect(dock().getByText(/^They start by themselves in 0:3/)).toBeTruthy();
  // The next one's is not known, and never the first one's.
  made.answers["GET /sessions/c/held-launches"] = new Refused("Main PC does not answer.");
  await press(dock(), /show the next$/);
  expect(dock().queryByText(/^They start by themselves/)).toBeNull();
});
