// Every agent of a chat on a page, one asked from there, and what comes of asking saved ones by themselves.
import { act, render, screen, within } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Machine } from "../../../modules/filament-transport";
import { createActs } from "../../../src/acts/acts";
import { Asking, Lists } from "../../../src/acts/doing";
import { Refused } from "../../../src/acts/send";
import type { Piece } from "../../../src/composer/attach";
import { useLists } from "../../../src/chats/desk";
import { LookProvider } from "../../../src/look/Look";
import { MineProvider, type Mine } from "../../../src/machines/mine";
import { DeepPages } from "../../../src/move/Deep";
import { PagesProvider } from "../../../src/move/Pages";
import { agentsSub } from "../../../src/panes/agents/AgentsPage";
import { MenuProvider } from "../../../src/parts/Menu";
import { SheetProvider } from "../../../src/parts/Sheet";
import { ToastProvider } from "../../../src/parts/Toast";
import { MACHINES } from "../../../src/sample/desk";
import { createStore } from "../../../src/store/store";
import { machinesOf, scoped } from "../../around/there";
import { press, sheet, toast } from "../../asks/there";
import { asked, row } from "./there";

const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const AT = { machine: "pc", chain: "touch" };
const ASK = { tags: ["qa", "product"], names: "QA and Product", question: "Does it hold?", changes: null };
const one = (id: string, exchanges: any[], more: object = {}) => row(exchanges, { id, ...more });
const ALL = {
  subagents: [
    one("done", [asked(1, { delivery: "auto" })]),
    one("works", [asked(2, { status: "running", endedAt: null, report: undefined, description: "Read the stick" })], { origin: "owner", card: { tag: "qa", name: "QA" }, progress: { tool: { name: "Read", args: "src/stick.js" } } }),
    one("waits", [asked(3, { description: "Mend it" })], { work: { pending: 2 } }),
  ],
  own: [{ guest: true, id: "g1", of: "Claude Code", status: "done", startedAt: 1, endedAt: 2, description: "Look around", exchanges: [{ startedAt: 1, endedAt: 2, status: "done", description: "Look around" }] }],
};

let acts: ReturnType<typeof useLists>["acts"];
let there: ReturnType<typeof machinesOf>;
let drafts: Record<string, string>;
let files: readonly Piece[];
const look = jest.fn();
const Reach = () => {
  acts = useLists().acts;
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

async function open(agents: unknown = ALL, { answer = {}, all = MACHINES }: { answer?: unknown; all?: readonly Machine[] } = {}) {
  there = machinesOf({
    "pc POST /sessions/touch/subagents": () => answer, "pc GET /models": { models: [], families: [] }, "pc GET /agent-accounts": { agents: [] }, "pc GET /upstreams": { upstreams: [] },
    "pc GET /agents": { shipped: [{ tag: "team", name: "Team", meta: true }, { tag: "product", name: "Product", goodFor: "What people need" }], saved: [{ tag: "qa", name: "QA", goodFor: "What breaks" }] },
  } as any, { all, rows: { pc: [{ id: "chat:touch", chain: "touch", title: "Touch controls", when: 1 }] as any } });
  const { made: has, send, wire } = there;
  const box = {
    draft: () => drafts.touch ?? "", write: (_: unknown, words: string) => { drafts.touch = words; }, files: () => files, attach: (_: unknown, all: readonly Piece[]) => { files = all; },
    words: createStore({}), stops: createStore({}), sending: () => [], queue: () => ({ items: [] }), post: jest.fn(),
  };
  const chat = { beside: { now: createStore<any>({ agents }), look }, place: AT };
  const mine = {
    box, chats: { at: () => chat, agent: () => null },
    acts: createActs({ send, changes: has.changes, box: {}, desk: has, machines: has.machines, library: has.library, lists: { again: jest.fn() } } as unknown as Parameters<typeof createActs>[0]),
    desk: has.desk, view: has.view, inbox: has.inbox, wire, send, said: there.said, notes: null, machines: { now: createStore(has.machines.get()) },
    pieces: { at: (file: string) => `own:${file}`, text: async () => "It jumps" },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><MineProvider mine={mine}><LookProvider theme="dark"><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><Asking /><Reach /></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></LookProvider></MineProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await pass(20);
}
const show = async (...how: Parameters<typeof open>) => {
  await open(...how);
  await act(async () => acts.agents(AT));
  await pass(600);
  return page();
};
const page = () => within(screen.getByTestId("agents"));
const names = () => page().getAllByRole("button").map(({ props }) => props.accessibilityLabel as string);

beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_600_000 });
  jest.clearAllMocks();
  [drafts, files] = [{}, []];
});
afterEach(() => jest.useRealTimers());

it("has every agent, by what each needs of the person, and opens each but a coding agent's own", async () => {
  const at = await show();
  expect(names()).toEqual(["Back", "Ask an agent", "Mend it, Builder, 2 files to apply, your agent, 30s", expect.stringMatching(/^Read the stick, QA, Read src\/stick\.js, yours, /), "Task 1, Builder, sent, your agent, 30s", expect.stringMatching(/^Look around, .*Claude Code's own/)]);
  expect(at.getAllByRole("header").map(({ props }) => props.children)).toEqual(["Agents", "Needs you", "Working", "Done"]);
  expect(at.getByRole("button", { name: /^Look around/ }).props.accessibilityState).toMatchObject({ disabled: true });
  await press(at, /^Mend it/, 600);
  expect(screen.getByText(/^This phone has no .+ any more\.$/)).toBeTruthy();
});

it("says on Panes how many need the person, work and are done", () => {
  expect(agentsSub({ agents: ALL })).toBe("1 needs you · 1 working · 2 done");
  expect(agentsSub({ agents: null })).toBe("Nobody yet");
});

it("reads them again while one works, and not once all are done", async () => {
  await show();
  await pass(10_100);
  expect(look.mock.calls.filter(([part]) => part === "agents")).toHaveLength(3);
  await screen.unmount();
  look.mockClear();
  const at = await show({ subagents: [], own: [] });
  await pass(10_100);
  expect(look).toHaveBeenCalledTimes(1);
  expect(at.getByText(/^Nobody works for this chat yet/)).toBeTruthy();
});

it("puts a saved agent at the head of the chat's box, and asks nobody where the phone may only look", async () => {
  drafts.touch = "does it hold?";
  await press(await show(), "Ask an agent", 600);
  expect(sheet().queryByText("Team")).toBeNull();
  await press(sheet(), /^QA, What breaks/, 600);
  expect(drafts.touch).toBe("@qa does it hold?");
  await screen.unmount();
  expect((await show(ALL, { all: scoped(MACHINES, "view", "pc") })).queryByText("Ask an agent")).toBeNull();
  expect(names()).not.toContain("Ask an agent");
});

it("asks saved agents with the files of the message, and shows them all where several began", async () => {
  await open(ALL, { answer: { subagents: [{ id: "a" }, { id: "b" }], refused: [] } });
  const sent: Piece[] = [{ id: "1", kind: "text", name: "log.txt", type: "text/plain", size: 8, file: "1.txt" }, { id: "2", kind: "image", name: "P.png", type: "image/png", size: 9, file: "2.png" }];
  await act(async () => acts.askSaved(AT, { ...ASK, changes: "since:v1" }, sent));
  await pass(600);
  expect(there.asked.find(({ ask }) => ask.startsWith("POST"))).toMatchObject({
    ask: "POST /sessions/touch/subagents", body: { prompt: "Does it hold?\n\nFile: log.txt\n```\nIt jumps\n```", as: ["qa", "product"], images: [{ name: "P.png", mediaType: "image/png", data: "carried-2" }], changes: "since:v1" },
  });
  expect(page()).toBeTruthy();
  expect([drafts, files]).toEqual([{}, []]);
});

it("puts back what was not asked: of one that was refused, and all of it where the computer was lost", async () => {
  await open(ALL, { answer: { subagents: [{ id: "a" }], refused: [{ tag: "product", error: "no seat" }] } });
  await act(async () => acts.askSaved(AT, ASK, []));
  await pass(600);
  expect(drafts.touch).toBe("@product Does it hold?");
  expect(toast()!.getByText("@product: no seat")).toBeTruthy();
  await screen.unmount();
  drafts.touch = "and this";
  await open(ALL, { answer: new Refused("PC does not answer. Nothing was changed.") });
  const sent: Piece[] = [{ id: "2", kind: "image", name: "P.png", type: "image/png", size: 9, file: "2.png" }];
  await act(async () => acts.askSaved(AT, ASK, sent));
  await pass(600);
  expect([drafts.touch, files]).toEqual(["@qa @product Does it hold?\n\nand this", sent]);
  expect(screen.queryByTestId("agents")).toBeNull();
});
