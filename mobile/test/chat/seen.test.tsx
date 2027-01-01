// What a chat made and looked at: the two buttons over the box, the lists they open, and the person's marks on them.
import { act, configure, resetToDefaults, screen } from "@testing-library/react-native";
import { makeMutable } from "react-native-reanimated";
import { createActs } from "../../src/acts/acts";
import { Refused } from "../../src/acts/send";
import { createBeside } from "../../src/chat/beside";
import { Seen } from "../../src/chat/Seen";
import { Transcript } from "../../src/chat/Transcript";
import { clears, putsBack, sees, type Lists } from "../../../src/ui/harness/lib/seen-words.js";
import type { Mine } from "../../src/machines/mine";
import { laid, press, settle, sheet, toast } from "../asks/there";
import { given } from "../chats/given";
import { draw } from "./drawn";
import { sends, there, turn } from "./there";

const AT = 1_800_000_000_000;
const thing = (id: string, n: number, more: object = {}) => ({ kind: "picture", key: `picture:${id}`, id, title: id, at: AT + n, turn: 1, own: false, helper: null, exchange: null, ...more });
const doc = (name: string, n: number, more: object = {}) => ({ kind: "artifact", key: `artifact:${name}`, name, title: name, icon: "doc", type: "doc", v: 2, at: AT + n, turn: 1, call: "c", visual: null, helper: null, exchange: null, ...more });
const group = (n: number, names: string[], more: object = {}) => ({ key: `turn:${n}`, turn: n, at: AT + n, pictures: names.map((name) => ({ ref: `${name}.png`, name, at: AT + n })), gone: 0, ...more });
const lists = (made: object[], looked: object[] = []) => ({ made, looked }) as unknown as Lists;

let made: ReturnType<typeof there>;
let to: ReturnType<typeof sends>;
/** What the page's presses do. */
let drawn: Awaited<ReturnType<typeof draw>>;
// What lies over a sheet is beside it: each of the two hides the other from the tests' search.
beforeAll(() => configure({ defaultIncludeHiddenElements: true }));
afterAll(resetToDefaults);
beforeEach(() => jest.useFakeTimers({ now: AT + 3_600_000 }));
afterEach(() => {
  to?.box.close();
  jest.useRealTimers();
});

/** The chat's page, whose machine has these lists and answers a mark with them as it leaves them. */
async function show(first: Lists, { viewOnly = false, turns = [turn(1, { ask: "Draw the **curve**\nand more" }), turn(2)] } = {}) {
  let has = first;
  made = there({ turns });
  made.answers["/api/sessions/c/made"] = () => has;
  made.answers["/api/runs/images/"] = {};
  to = sends(made);
  const send: typeof to.mine.send = async (machine, path, o) => {
    const answered = await to.mine.send(machine, path, o);
    const { close = [], open = [], seen = 0 } = (o?.body ?? {}) as { close?: { key: string; at: number }[]; open?: string[]; seen?: number };
    for (const { as } of [clears(close), putsBack(open), ...(seen ? [sees(seen)] : [])]) has = { made: has.made.map(as), looked: has.looked.map(as) };
    return { ...answered, said: has };
  };
  const { changes, desk, clear, machines, library } = given();
  const acts = createActs({ send, changes, box: to.box, desk: { clear }, machines, library, lists: { again: jest.fn() } });
  made.chats.show("m:pc/chat:c");
  await settle();
  drawn = await draw(<><Transcript high={makeMutable(0)} foot={0} under={0} /><Seen /></>, { ...to.mine, acts, desk } as unknown as Mine, { chat: made.chat, viewOnly });
  await act(async () => made.chat.beside.look("seen"));
  await settle();
}
const button = (name: RegExp) => screen.queryByRole("button", { name });

it("shows a button for each list that holds something, and none for a chat with neither", async () => {
  await show(lists([]));
  expect([button(/^Made/), button(/^Looked at/)]).toEqual([null, null]);
  await show(lists([doc("plan", 2), thing("curve", 1, { closed: true })]));
  expect([!!button(/^Made 1$/), button(/^Looked at/)]).toEqual([true, null]);
  await show(lists([thing("curve", 1, { fresh: true })], [group(1, ["a", "b", "c", "d"])]));
  expect([!!button(/^Made 1, something new$/), !!button(/^Looked at 4 pictures$/)]).toEqual([true, true]);
});

it("leads to the chat's browser while an agent works in it or a page stands open", async () => {
  await show(lists([]));
  const says = async (said: object) => {
    made.answers["/api/sessions/c/browser"] = { available: true, tabs: [], taken: false, droveAt: null, busy: null, last: null, ...said };
    await act(async () => made.chat.beside.look("browser"));
    await settle();
  };
  await says({});
  expect(button(/rowser/)).toBeNull();
  await says({ busy: { words: "Clicks Buy", at: 1, by: "Checker" }, droveAt: Date.now() });
  await press(screen, "Watch the browser live. Checker is using it: Clicks Buy");
  expect(drawn.browser).toHaveBeenCalledWith({ machine: "pc", chain: "c" });
  await says({ tabs: [{ id: "t1" }] });
  expect(button(/^Browser$/)).toBeTruthy();
  await says({ available: false, tabs: [{ id: "t1" }] });
  expect(button(/^Browser$/)).toBeNull();
});

it("lists what was made, and says to its machine once that the new of it was seen", async () => {
  await show(lists([doc("Belt plan", 2, { fresh: true }), thing("difficulty_curve", 1)]));
  await press(screen, /^Made 2/);
  const list = await sheet();
  expect(list.getByLabelText("Belt plan, new, Doc · v2 · 1h")).toBeTruthy();
  expect(list.getByLabelText("Difficulty curve, Drawing · 1h")).toBeTruthy();
  expect(to.did()).toEqual([["POST made", { seen: AT + 2 }]]);
});

it("takes a thing off its list and puts it back, from the line that says so and from what was cleared", async () => {
  await show(lists([doc("Plan", 2), thing("curve", 1)]));
  await press(screen, "Made 2");
  await press(await sheet(), "Take Curve off this list", 400);
  expect(to.did()).toEqual([["POST made", { close: [{ key: "picture:curve", at: AT + 1 }] }]]);
  await press(toast()!, "Undo");
  expect(to.did()).toEqual([["POST made", { open: ["picture:curve"] }]]);
  expect((await sheet()).getByLabelText(/^Curve/)).toBeTruthy();
  await press(await sheet(), "More");
  await press(await laid("menu"), /Clear the list/);
  await settle();
  expect(to.did()).toEqual([["POST made", { close: [{ key: "artifact:Plan", at: AT + 2 }, { key: "picture:curve", at: AT + 1 }] }]]);
  expect((await sheet()).getByText("Everything here is cleared. What the agent makes next shows here.")).toBeTruthy();
  await press(await sheet(), "More");
  await press(await laid("menu"), "Show cleared (2)");
  await press(await sheet(), "Put Plan back");
  await settle();
  expect(to.did()).toEqual([["POST made", { open: ["artifact:Plan"] }]]);
  expect(button(/^Made 1$/)).toBeTruthy();
});

it("says why a thing was not taken off, and has it on the list again", async () => {
  await show(lists([doc("Plan", 2)]));
  to.says["/made"] = new Refused("That chat is on another machine now", 409);
  await press(screen, "Made 1");
  await press(await sheet(), "Take Plan off this list", 400);
  expect(toast()!.getByText("That chat is on another machine now")).toBeTruthy();
  expect((await sheet()).getByLabelText(/^Plan/)).toBeTruthy();
});

it("lets a phone that may only look change nothing", async () => {
  await show(lists([doc("Plan", 2, { fresh: true })]), { viewOnly: true });
  await press(screen, /^Made 1/);
  const list = await sheet();
  expect([list.queryByLabelText("More"), list.queryByLabelText(/off this list/)]).toEqual([null, null]);
  expect(to.did()).toEqual([]);
});

it("groups what was looked at under its message, one message's pictures open at a time", async () => {
  await show(lists([], [group(2, ["c", "d"], { gone: 2 }), group(1, ["a"]), group(7, ["z"])]));
  await press(screen, /^Looked at/);
  const open = async () => (await sheet()).getAllByRole("button").filter((one) => one.props.accessibilityState?.expanded).map((one) => one.props.accessibilityLabel);
  expect(await open()).toEqual(["Ask 2, 2 pictures · 1h"]);
  expect((await sheet()).getByText("2 more pictures no longer kept")).toBeTruthy();
  await press(await sheet(), "Draw the curve, 1 picture · 1h");
  expect(await open()).toEqual(["Draw the curve, 1 picture · 1h"]);
  expect((await sheet()).getByLabelText(/^An earlier message/)).toBeTruthy();
  // One picture stands whole over the list, which is there after it.
  await press(await sheet(), "a");
  expect(screen.getByTestId("viewer")).toBeTruthy();
});

it("opens what was made, with where in the chat that was", async () => {
  await show(lists([doc("plan", 2, { turn: null }), thing("curve", 1, { turn: 4 })]));
  await press(screen, "Made 2");
  await press(await sheet(), /^plan/);
  expect(drawn.artifact).toHaveBeenCalledWith("pc", "plan", { place: made.chat.place, turn: null, piece: "c" });
  await press(screen, "Made 2");
  await press(await sheet(), /^Curve/);
  expect(drawn.drawing).toHaveBeenCalledWith({ place: made.chat.place, turn: 4, piece: "curve" }, "curve");
});

it("reads the chat back to the turn a thing was made in", async () => {
  await show(lists([thing("curve", 1, { turn: 1 })]), { turns: Array.from({ length: 90 }, (_, i) => turn(i + 1)) });
  expect(made.chat.rows.get().some((row) => row.turn.n === 1)).toBe(false);
  await act(async () => made.chat.sought.set({ turn: 1, piece: "curve" }));
  for (let i = 0; i < 6; i++) await settle();
  expect(made.chat.rows.get().some((row) => row.turn.n === 1)).toBe(true);
  expect(made.chat.sought.get().turn).toBe(0);
});

it("keeps a mark over a reading that began before it, and reads again once it is taken", async () => {
  const waits: ((said: unknown) => void)[] = [];
  const beside = createBeside({ ask: () => new Promise((done) => waits.push(done)), chain: "c", folder: () => "" });
  const later = () => act(async () => { await jest.advanceTimersByTimeAsync(1); });
  const one = lists([doc("Plan", 2)]);
  beside.look("seen");
  waits.shift()!(one);
  await later();
  beside.look("seen");
  let taken!: (said: Lists) => void;
  const marked = beside.mark(clears([{ key: "artifact:Plan", at: AT + 2 }]), () => new Promise((done) => { taken = done; }));
  waits.shift()!(one);
  await later();
  expect(beside.now.get().seen!.made[0]!.closed).toBe(true);
  taken(lists([doc("Plan", 2, { closed: true })]));
  await marked;
  await later();
  expect(waits).toHaveLength(1);
  waits.shift()!(lists([doc("New", 3), doc("Plan", 2, { closed: true })]));
  await later();
  expect(beside.now.get().seen!.made.map(({ title, closed }) => [title, !!closed])).toEqual([["New", false], ["Plan", true]]);
});
