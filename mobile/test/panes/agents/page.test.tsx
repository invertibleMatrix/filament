// An agent's own page: its head, its box, what its copy waits with, and where each press goes.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createActs } from "../../../src/acts/acts";
import { Asking, Lists } from "../../../src/acts/doing";
import { Refused, type Send } from "../../../src/acts/send";
import { createWaits } from "../../../src/asks/waiting";
import { ViewerProvider } from "../../../src/chat/Viewer";
import { useLists } from "../../../src/chats/desk";
import { LookProvider } from "../../../src/look/Look";
import { Words } from "../../../src/look/Words";
import { MineProvider, type Mine } from "../../../src/machines/mine";
import { DeepPages } from "../../../src/move/Deep";
import { PagesProvider } from "../../../src/move/Pages";
import { MenuProvider } from "../../../src/parts/Menu";
import { Press } from "../../../src/parts/Press";
import { SheetProvider } from "../../../src/parts/Sheet";
import { ToastProvider } from "../../../src/parts/Toast";
import { given } from "../../chats/given";
import { AGENT, asked, row, thereIs } from "./there";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const settle = (ms = 1500) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_600_000 });
  jest.requireMock("@shopify/flash-list/dist/recyclerview/utils/measureLayout").measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 376, height: 60 }));
});
afterEach(() => jest.useRealTimers());

const Opens = () => {
  const { acts } = useLists();
  return <Press label="Open it" onPress={() => acts.agent({ machine: "pc", chain: "c" }, AGENT)}><Words>Open it</Words></Press>;
};
/** `says`: what the machine answers, by the end of what is asked: an error is its refusal. */
async function show(first: any, { says = {} as Record<string, unknown>, scope = "full", rows = [] as any[] } = {}) {
  const made = thereIs(first);
  const lists = given({ rows: { pc: [{ id: "chat:c", chain: "c", title: "Touch controls", when: 1 }, ...rows] } });
  const did: [string, any][] = [];
  const send: Send = async (machine, path, { method = "GET", body } = {}) => {
    const what = `${method} ${path.replace(`/sessions/c/subagents/${AGENT}/`, "")}`;
    did.push([what, body]);
    const said = says[Object.keys(says).filter((one) => what.startsWith(one)).sort((a, b) => b.length - a.length)[0] ?? ""];
    const answer = typeof said === "function" ? said(what, body) : said;
    if (answer instanceof Error) throw answer;
    return { at: machine, said: answer ?? {} };
  };
  const box = { post: jest.fn(), hold: jest.fn(), draft: () => "", write: jest.fn() };
  const acts = createActs({ send, changes: lists.changes, box: box as never, desk: lists, machines: lists.machines, library: lists.library, lists: { again: jest.fn() } });
  const wire = { at: () => ({ machine: () => ({ scope }), standing: made.standing }) };
  const mine = { acts, send, box, chats: made.chats, desk: lists.desk, view: lists.view, waits: createWaits(lists.changes.now), wire } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={mine}><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><ViewerProvider><DeepPages><Asking /><Opens /></DeepPages></ViewerProvider></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await fireEvent.press(screen.getByLabelText("Open it"));
  await settle();
  return { ...made, did, box, view: lists.view, took: () => did.splice(0) };
}
const box = () => screen.getByTestId("ask-agent");
const press = async (name: string | RegExp) => {
  await fireEvent.press(typeof name === "string" ? screen.getByRole("button", { name }) : screen.getByLabelText(name));
  await settle();
};
const hidden = { includeHiddenElements: true };
const running = (more = {}) => row([asked(1, { status: "running", endedAt: null, report: undefined, runId: null, delivery: null })], more);

it("is a page over what it was opened from: whose it is, how it stands, its words, and no chat's composer", async () => {
  await show(row([asked(1)]));
  expect(screen.getByLabelText("Task 1. Builder, Finished. Show its menu")).toBeTruthy();
  expect(screen.getByText("Report 1", hidden)).toBeTruthy();
  expect(screen.queryByTestId("composer")).toBeNull();
  expect(screen.queryByLabelText(/Pick a model|What the agent may do/)).toBeNull();
  expect(screen.queryByLabelText(/Fork/)).toBeNull();
  await press("Back");
  expect(screen.queryByTestId("agent")).toBeNull();
});

it("writes to one that works, and keeps the words until they went", async () => {
  const says: Record<string, unknown> = { "POST message": new Refused("It cannot take them now", 409) };
  const { took } = await show(running(), { says });
  expect(box().props.placeholder).toBe("Write to it while it works");
  await fireEvent.changeText(box(), "Mind the notch");
  took();
  await press("Send");
  expect(took()).toEqual([["POST message", { text: "Mind the notch" }]]);
  expect(box().props.value).toBe("Mind the notch");
  says["POST message"] = { ok: true, told: "turn" };
  await press("Send");
  expect(box().props.value).toBe("");
  expect(screen.getByText(/it reads it at its next step/)).toBeTruthy();
});

it("stops one that works, and frees the main agent of it", async () => {
  const { took } = await show(running({ background: false }));
  took();
  await press("Stop");
  expect(took()).toEqual([["POST stop", {}]]);
  await press(/Show its menu/);
  await press(/Run in background, for me/);
  expect(took()).toEqual([["POST detach", { report: false }]]);
});

it("asks one that is done for more, and one that failed again", async () => {
  const { took } = await show(row([asked(1)]));
  await fireEvent.changeText(box(), "And the score?");
  took();
  await press("Send");
  expect(took()).toEqual([["POST follow-up", { prompt: "And the score?" }]]);
});

it("offers one that failed again", async () => {
  const { took } = await show(row([asked(1, { status: "failed", error: "Gone", report: undefined, runId: null })]));
  expect(screen.getByText("It failed before it answered.")).toBeTruthy();
  took();
  await press("Retry");
  expect(took()).toEqual([["POST follow-up", { prompt: "", again: true }]]);
});

it("says why there is no box where it takes no words, and has none where the phone may only look", async () => {
  await show(row([asked(1)], { task: "stick" }));
  expect(screen.queryByTestId("ask-agent")).toBeNull();
  expect(screen.getByText(/It does task stick of the task graph/)).toBeTruthy();
});
it("only shows where the phone may only look", async () => {
  await show(running(), { scope: "view" });
  expect(screen.queryByTestId("ask-agent")).toBeNull();
  expect(screen.getByText(/lets this phone look, not write/)).toBeTruthy();
});

it("sends a kept answer to the main agent", async () => {
  const { took } = await show(row([asked(1), asked(2)]), { says: { "POST send": { into: "queue" } } });
  await press("Send to main agent");
  took();
  await press(/With my next message/);
  expect(took()).toEqual([["POST send", { exchange: 1, when: "next" }]]);
  expect(screen.getByText("It goes with your next message")).toBeTruthy();
});

describe("changes in its copy", () => {
  const overlap = { path: "src/fire.ts", kind: "lines", why: "1 change overlaps yours", overlaps: 1 };
  const work = { pending: 2, added: 50, removed: 2, files: [{ path: "src/stick.ts", status: "A", added: 41, removed: 0 }, { path: "src/fire.ts", status: "M", added: 9, removed: 2 }], folder: "/copy", applied: 0, lastApplied: null, sig: "s" };
  const trial = (what: string) => {
    const choices = JSON.parse(new URL(what.slice(4), "https://c").searchParams.get("choices") ?? "{}");
    const way = choices[overlap.path];
    return { repo: "starlight", folder: "/w", came: [{ path: "src/stick.ts", how: "took" }, ...(way ? [{ path: overlap.path, how: way === "its" ? "replaced" : "kept" }] : [])], conflicts: way ? [] : [overlap], yours: way ? {} : { [overlap.path]: "v1" } };
  };
  const off = () => screen.getByRole("button", { name: "Apply 2 files" }).props.accessibilityState?.disabled;

  it("brings nothing in while a file overlaps that the person did not choose for, and then as they chose", async () => {
    const { chats, took } = await show(row([asked(1)], { work }), { says: { "GET apply-preview": trial } });
    expect(screen.getByText("Can't apply as it stands — 1 of 2 files overlaps your edits. Nothing would be written.")).toBeTruthy();
    expect(off()).toBe(true);
    expect(within(screen.getByTestId("changes")).getAllByLabelText(/^(Keep yours|Take its|Both, with)/).every((one) => !one.props.accessibilityState.checked)).toBe(true);
    await press(/^Take its/);
    expect(off()).toBeFalsy();
    expect(screen.getByText(/fire\.ts taken as its, your edits replaced/)).toBeTruthy();
    took();
    const look = jest.spyOn(chats.at("m:pc/chat:c")!.beside, "look");
    await press("Apply 2 files");
    expect(took()[0]).toEqual(["POST apply", { choices: { "src/fire.ts": "its" }, yours: { "src/fire.ts": "v1" } }]);
    // Its chat's Changes says no more that it waits.
    expect(look).toHaveBeenCalledWith("agents", "place");
  });

  it("says why an Apply was refused, and has the person choose anew for what moved", async () => {
    const refused = new Refused("src/fire.ts changed since", 409, { conflicts: [overlap] });
    await show(row([asked(1)], { work }), { says: { "GET apply-preview": trial, "POST apply": refused } });
    await press(/^Keep yours/);
    await press("Apply 2 files");
    expect(screen.getByText("Nothing applied: src/fire.ts changed since")).toBeTruthy();
    expect(off()).toBe(true);
  });

  it("says what came in, and takes a mark back", async () => {
    const { took } = await show(row([asked(1)], { work: { ...work, pending: 0, lastApplied: { at: Date.now(), by: "owner", files: 2, hand: true, undo: true } } }));
    expect(screen.getByText(/^Marked as applied .* by you — 2 files/)).toBeTruthy();
    took();
    await press("Undo");
    expect(took()).toEqual([["DELETE mark-applied", undefined]]);
  });
});
