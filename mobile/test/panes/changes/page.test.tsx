// What a chat's agents changed as the person meets it on the phone: place by place, a file's change whole, and what is
// asked for in the chat's box.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Machine } from "../../../modules/filament-transport";
import { createActs } from "../../../src/acts/acts";
import { Asking, Lists } from "../../../src/acts/doing";
import { useLists } from "../../../src/chats/desk";
import { LookProvider } from "../../../src/look/Look";
import { MineProvider, type Mine } from "../../../src/machines/mine";
import { DeepPages } from "../../../src/move/Deep";
import { PagesProvider } from "../../../src/move/Pages";
import { changesSub } from "../../../src/panes/changes/words";
import { MenuProvider } from "../../../src/parts/Menu";
import { SheetProvider } from "../../../src/parts/Sheet";
import { ToastProvider } from "../../../src/parts/Toast";
import { MACHINES } from "../../../src/sample/desk";
import { createStore } from "../../../src/store/store";
import { machinesOf, refused, scoped } from "../../around/there";
import { laid, press } from "../../asks/there";

const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const file = (path: string, more: object = {}) => ({ path, oldPath: null, status: "M", added: 3, removed: 1, binary: false, untracked: false, by: [], ...more });
const MINE = [{ chain: "touch", agent: "", at: 1_800_000_000_000 }];
const WORKER = { id: "sa_1", status: "done", model: "claude-sonnet-5-6", card: { name: "Builder" }, description: "The stick", work: { pending: 2, sig: "s", applied: 0, added: 9, removed: 0, files: [] as object[] } };
const answer = () => ({
  ok: true, cwd: "C:/work", atWork: ["other"], chats: { other: { title: "Docs pass", model: "gpt-6" } }, homes: {},
  places: [
    { ok: true, place: "C:/work", kind: "folder", branch: "main", base: "main", ahead: 0, behind: 0, files: [
      ...Array.from({ length: 8 }, (_, i) => file(`src/f${i}.js`, { by: MINE })),
      file("notes.md", { status: "A", untracked: true }), file("a/new.js", { status: "R", oldPath: "a/old.js" }), file("logo.png", { binary: true, added: null, removed: null }),
    ] },
    { ok: true, place: "C:/copy", kind: "copy", sub: "sa_1", branch: null, detached: true, base: "main", files: [file("src/stick.js", { by: [{ chain: "touch", agent: "sa_1", at: 5 }] })] },
    { ok: true, place: "C:/docs", kind: "other", worktree: true, branch: "docs", base: "main", ahead: 2, behind: 1, files: [file("README.md", { by: [{ chain: "other", agent: "", at: 5 }] })] },
  ],
});
const PLACE = { ok: true, branch: "main", base: "main", onBase: true, head: "1a2b3c4", uncommitted: { files: 11, added: 30, removed: 9 } };
const FACTS = { ok: true, commits: [], onRemote: { name: "origin/main", ahead: 3, behind: 0, gone: false }, remote: { name: "origin" }, checkedAt: null };
const PATCH = "diff --git a/src/f0.js b/src/f0.js\n@@ -1,2 +1,2 @@\n-let old = 1;\n+let now = 2;\n same\n";

let there: ReturnType<typeof machinesOf>;
let acts: ReturnType<typeof useLists>["acts"];
let changes: any;
let look: jest.Mock;
let diff: unknown;
const box = { draft: jest.fn(() => ""), write: jest.fn() };
const Reach = () => {
  acts = useLists().acts;
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const asks = (path: string) => there.asked.filter(({ ask }) => ask.startsWith(`GET ${path}`)).map(({ ask }) => ask);
const row = (more: object = {}) => ({ id: "chat:touch", chain: "touch", title: "Touch controls", when: 1, ...more });
const works = { id: "now:chat:touch", key: "chat:touch", chain: "touch", thread: null, group: "works", title: "Touch controls", fact: "", tone: "", tile: "model", at: 1, under: [] };

async function open({ all = MACHINES, running = false, folder = "C:/work" }: { all?: readonly Machine[]; running?: boolean; folder?: string } = {}) {
  there = machinesOf({
    "pc GET /git/changes": () => changes, "pc GET /git/place/facts": FACTS, "pc GET /git/branch": () => diff, "pc GET /sessions/touch/subagents/sa_1/changes": { diff: PATCH },
  }, { all, rows: { pc: [row(), ...(running ? [works] : [])] as any } });
  const { made: has, send, wire } = there;
  look = jest.fn();
  const beside = { now: createStore<any>({ agents: { subagents: [WORKER] }, browser: null, place: PLACE }), look };
  const mine = {
    box, chats: { at: () => ({ folder: () => folder, beside, place: { machine: "pc", chain: "touch" } }) },
    acts: createActs({ send, changes: has.changes, box: {}, desk: has, machines: has.machines, library: has.library, lists: { again: jest.fn() } } as unknown as Parameters<typeof createActs>[0]),
    desk: has.desk, view: has.view, inbox: has.inbox, wire, send, said: there.said, notes: null, machines: { now: createStore(has.machines.get()) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><MineProvider mine={mine}><LookProvider theme="dark"><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><Asking /><Reach /></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></LookProvider></MineProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await pass(100);
  await act(async () => acts.changes({ machine: "pc", chain: "touch" }));
  await pass(1200);
}
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  changes = answer();
  diff = { patch: PATCH };
});
afterEach(() => jest.useRealTimers());

it("has each place with its branch, who wrote there and their files, this chat's own open", async () => {
  await open();
  const folder = within(screen.getByTestId("place-c:/work"));
  expect(folder.getByText("main")).toBeTruthy();
  expect(folder.getByText("Your agent")).toBeTruthy();
  expect(folder.getAllByText(/^f\d\.js$/)).toHaveLength(6);
  await press(folder, "Show all 8");
  expect(folder.getAllByText(/^f\d\.js$/)).toHaveLength(8);
  await press(folder, /Other changes · 3 files/);
  expect(folder.getByRole("button", { name: "a/new.js, from a/old.js, 3 added, 1 removed" })).toBeTruthy();
  expect(folder.getByRole("button", { name: "notes.md, new, 3 added, 1 removed" })).toBeTruthy();
  expect(folder.getByRole("button", { name: "logo.png, binary" })).toBeTruthy();
  // Another chat's worktree stands after this chat's places, its files folded.
  const docs = within(screen.getByTestId("place-c:/docs"));
  expect(docs.getByText("Docs pass")).toBeTruthy();
  expect(docs.queryByText("README.md")).toBeNull();
  expect(docs.getByText(/↑2 ↓1 on main/)).toBeTruthy();
});

it("shows a file's change whole, and asks for a change to it in the chat's box", async () => {
  await open();
  await press(screen, "src/f0.js, 3 added, 1 removed");
  await pass(1200);
  expect(asks("/git/branch")).toEqual(["GET /git/branch?cwd=C%3A%2Fwork&place=C%3A%2Fwork&part=uncommitted&path=src%2Ff0.js"]);
  const page = within(screen.getByTestId("diff"));
  await act(async () => { fireEvent(page.getByTestId("lines-room"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 402, height: 700 } } }); });
  expect(page.getByText(/now/)).toBeTruthy();
  await press(page, "More");
  await fireEvent((await laid("menu")).getByText("Ask for a change to it"), "buttonPress", { nativeEvent: {} });
  expect(box.write).toHaveBeenCalledWith({ machine: "pc", chain: "touch" }, "In `src/f0.js`: ");
});

it("says what a file has no lines for, and why one could not be read", async () => {
  await open();
  await press(screen, /Other changes/);
  diff = { binary: true, size: 2048 };
  await press(screen, "logo.png, binary");
  await pass(1200);
  expect(within(screen.getByTestId("diff")).getByText(/^binary · 2/)).toBeTruthy();
  await press(within(screen.getByTestId("diff")), "Back");
  await pass(1200);
  diff = refused(500);
  await press(screen, /^a\/new\.js/);
  await pass(1200);
  expect(asks("/git/branch").at(-1)).toContain("&old=a%2Fold.js");
  diff = { patch: "" };
  await press(within(screen.getByTestId("diff")), "Try again");
  expect(within(screen.getByTestId("diff")).getByText("It was moved, with no change in its content.")).toBeTruthy();
});

it("reads what waits in a copy as its agent made it, and leads to its Apply", async () => {
  await open();
  const copy = within(screen.getByTestId("place-copy:sa_1"));
  expect(copy.getByText("waits for your Apply")).toBeTruthy();
  expect(copy.getByRole("button", { name: /^Apply 2 files…/ })).toBeTruthy();
  await press(copy, "src/stick.js, 3 added, 1 removed");
  await pass(1200);
  expect(asks("/sessions/touch/subagents/sa_1/changes")).toEqual(["GET /sessions/touch/subagents/sa_1/changes?path=src%2Fstick.js"]);
});

it("reads again what waits in its agents' copies each time it reads the folder", async () => {
  await open();
  look.mockClear();
  await press(screen, "Read again");
  expect(look).toHaveBeenCalledWith("agents");
  look.mockClear();
  await pass(30_000);
  expect(look).toHaveBeenCalledWith("agents");
});

it("writes Commit and Push into the chat's box, under what stands there", async () => {
  await open();
  await press(screen, /^Commit…/);
  expect(box.write).toHaveBeenLastCalledWith({ machine: "pc", chain: "touch" }, "Commit what is uncommitted here, in commits that each make sense on their own.");
  box.draft.mockReturnValueOnce("First this. ");
  await open();
  expect(screen.getByText("3 commits to push")).toBeTruthy();
  await press(screen, /^Push…/);
  expect(box.write).toHaveBeenLastCalledWith({ machine: "pc", chain: "touch" }, "First this.\n\nPush main to origin.");
});

it("reads again as a turn ends, and now and then, and keeps what it has where that fails", async () => {
  await open({ running: true });
  expect(asks("/git/changes")).toHaveLength(1);
  await act(async () => there.made.say("pc", [], ["now:chat:touch"]));
  await pass(50);
  expect(asks("/git/changes").at(-1)).toContain("&fresh=1");
  changes = refused(500);
  await pass(30_100);
  expect(asks("/git/changes")).toHaveLength(3);
  expect(screen.getByText(/the last read failed/)).toBeTruthy();
  expect(screen.getByTestId("place-c:/work")).toBeTruthy();
});

it("says in words what there is nothing to show for", async () => {
  await open({ folder: "" });
  expect(screen.getByText("This chat has no folder yet")).toBeTruthy();
  changes = { ok: false, error: "not a git repository", places: [] };
  await open();
  expect(screen.getByText("Not in a git repository")).toBeTruthy();
  await open({ all: scoped(MACHINES, "view", "pc") });
  expect(screen.getByText("This phone may only look at this computer")).toBeTruthy();
  expect(asks("/git")).toEqual([]);
});

it("says in a line what waits where it is opened from", () => {
  expect(changesSub({ agents: { subagents: [WORKER] }, place: PLACE })).toBe("2 files wait for your Apply · 11 uncommitted · +30 −9");
  expect(changesSub({ agents: null, place: { ...PLACE, uncommitted: { files: 0 } } })).toBe("Nothing uncommitted");
  expect(changesSub({ agents: null, place: null })).toBe("What its agents wrote, file by file");
});
