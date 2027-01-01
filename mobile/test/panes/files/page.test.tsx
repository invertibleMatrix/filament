// The files of a chat's folder as the person meets them on the phone: the tree, a search over it, a file to read, and what
// its agents wrote outside git.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Machine } from "../../../modules/filament-transport";
import { createActs } from "../../../src/acts/acts";
import { Asking, Lists } from "../../../src/acts/doing";
import { Refused } from "../../../src/acts/send";
import { ViewerProvider } from "../../../src/chat/Viewer";
import { useLists } from "../../../src/chats/desk";
import { LookProvider } from "../../../src/look/Look";
import { MineProvider, type Mine } from "../../../src/machines/mine";
import { DeepPages } from "../../../src/move/Deep";
import { PagesProvider } from "../../../src/move/Pages";
import { MenuProvider } from "../../../src/parts/Menu";
import { SheetProvider } from "../../../src/parts/Sheet";
import { ToastProvider } from "../../../src/parts/Toast";
import { MACHINES } from "../../../src/sample/desk";
import { createStore } from "../../../src/store/store";
import { machinesOf, scoped } from "../../around/there";
import { laid, press } from "../../asks/there";

const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const svg = (words: string) => `data:image/svg+xml;base64,${btoa(words)}`;
const dir = (path: string) => ({ name: path.split("/").pop(), path, kind: "dir" });
const file = (path: string) => ({ name: path.split("/").pop(), path, kind: "file", size: 20, mtimeMs: 1 });
const text = (content: string, more: object = {}) => ({ kind: "text", size: content.length, content, lines: content.split("\n").length, truncated: false, ...more });

let there: ReturnType<typeof machinesOf>;
let acts: ReturnType<typeof useLists>["acts"];
let trees: Record<string, unknown>;
let files: Record<string, unknown>;
let outputs: unknown;
let found: unknown;
const box = { draft: jest.fn(() => ""), write: jest.fn() };
const Reach = () => {
  acts = useLists().acts;
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const asks = (path: string) => there.asked.filter(({ ask }) => ask.startsWith(`GET ${path}`)).map(({ ask }) => ask);
const at = (ask: string, name: string) => new URLSearchParams(ask.slice(ask.indexOf("?"))).get(name) ?? "";
const tree = () => within(screen.getByTestId("tree"));
const hold = async (name: string | RegExp) => {
  await fireEvent(screen.getByRole("button", { name }), "accessibilityAction", { nativeEvent: { actionName: "longpress" } });
  return laid("menu");
};

/** Where the pictures drawn in it are from. */
const sources = (node: any): string[] => (!node?.type ? [] : [...(node.type === "RNSVGImage" ? [String(node.props.src?.uri ?? "")] : []), ...(node.children ?? []).flatMap(sources)]);

async function open({ all = MACHINES, folder = "C:/work" }: { all?: readonly Machine[]; folder?: string } = {}) {
  there = machinesOf({
    "pc GET /files/tree": (_: unknown, ask: string) => trees[at(ask, "path")], "pc GET /files/read": (_: unknown, ask: string) => files[at(ask, "path")], "pc GET /files/search": () => found,
    "pc GET /git/status": { ok: true, files: [{ path: "src/deep/a.js", index: " ", worktree: "M" }, { path: "notes.md", index: "?", worktree: "?" }] },
    "pc GET /memory/sessions/touch/outputs": () => outputs,
  } as any, { all, rows: { pc: [{ id: "chat:touch", chain: "touch", title: "Touch controls", when: 1 }] as any } });
  const { made: has, send, wire } = there;
  const beside = { now: createStore<any>({ agents: { subagents: [] }, browser: null, place: null }), look: jest.fn() };
  const mine = {
    box, chats: { at: () => ({ folder: () => folder, beside, behind: { picture: (one: any) => ({ key: one.data, read: async () => ({ said: { uri: one.data, why: "" }, kept: true }) }), get: () => undefined, want: async () => {}, leave() {} }, place: { machine: "pc", chain: "touch" } }) },
    acts: createActs({ send, changes: has.changes, box: {}, desk: has, machines: has.machines, library: has.library, lists: { again: jest.fn() } } as unknown as Parameters<typeof createActs>[0]),
    desk: has.desk, view: has.view, inbox: has.inbox, wire, send, said: there.said, notes: null, machines: { now: createStore(has.machines.get()) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><MineProvider mine={mine}><LookProvider theme="dark"><ToastProvider>
      <Lists><PagesProvider><MenuProvider><ViewerProvider><SheetProvider><DeepPages><Asking /><Reach /></DeepPages></SheetProvider></ViewerProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></LookProvider></MineProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await pass(20);
  await act(async () => acts.files({ machine: "pc", chain: "touch" }));
  await pass(600);
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  trees = {
    "": { entries: [dir("src"), file("notes.md"), file("logo.png"), file("tool.exe")], truncated: false },
    src: { entries: [dir("src/deep"), file("src/main.js")], truncated: true }, "src/deep": { entries: [file("src/deep/a.js")], truncated: false },
  };
  files = {
    "notes.md": text("# Title\n\nSome **words**"), "src/main.js": text("let now = 2;\nrun();"), "logo.png": { kind: "image", size: 9, mime: "image/png", dataUrl: PNG }, "tool.exe": { kind: "binary", size: 2048, mime: null },
  };
  outputs = { files: [], gone: [], errors: [] };
  found = { files: [], total: 0 };
});
afterEach(() => jest.useRealTimers());

it("opens the tree a folder at a time, with what git says of each", async () => {
  await open();
  expect(asks("/files/tree")).toHaveLength(1);
  expect(tree().getByRole("button", { name: "notes.md, new" })).toBeTruthy();
  expect(tree().queryByText("main.js")).toBeNull();
  await press(tree(), "src, has changes");
  expect(tree().getByText("main.js")).toBeTruthy();
  expect(tree().getByText("There is more here than the phone is shown.")).toBeTruthy();
  await press(tree(), "deep, has changes");
  expect(tree().getByRole("button", { name: "a.js, changed" })).toBeTruthy();
  await press(tree(), "src, has changes");
  expect(tree().queryByText("a.js")).toBeNull();
  // Opened again, what was open in it is open.
  await press(tree(), "src, has changes");
  expect(tree().getByText("a.js")).toBeTruthy();
});

it("says why a folder cannot be read, and reads it again", async () => {
  trees.src = new Refused("cannot list src", 404);
  await open();
  await press(tree(), "src, has changes");
  expect(tree().getByText(/cannot list src/)).toBeTruthy();
  trees.src = { entries: [], truncated: false };
  await press(tree(), /Try again/);
  expect(tree().getByText("Nothing here.")).toBeTruthy();
});

it("keeps what it read where its machine does not answer the next time", async () => {
  await open();
  trees[""] = new Refused("lost", 502);
  await press(screen, "Read again");
  expect(tree().getByText("logo.png")).toBeTruthy();
});

it("finds a file by its name once the words rest", async () => {
  found = { files: [{ path: "src\\deep\\a.js", name: "a.js" }], total: 140 };
  await open();
  const field = screen.getByPlaceholderText("Search all its files");
  await fireEvent.changeText(field, "a");
  await fireEvent.changeText(field, "a.j");
  await pass(300);
  expect(asks("/files/search").map((ask) => at(ask, "q"))).toEqual(["a.j"]);
  expect(screen.getByRole("button", { name: "src/deep/a.js" })).toBeTruthy();
  expect(screen.getByText("139 more are called so. Write more of its name.")).toBeTruthy();
  found = { files: [], total: 0 };
  await fireEvent.changeText(field, "zz");
  await pass(300);
  expect(screen.getByText("No file is called so.")).toBeTruthy();
});

it("names a file in the chat's box, after what is there", async () => {
  box.draft.mockReturnValueOnce("Look at");
  await open();
  const menu = await hold("notes.md, new");
  await press(menu, /^Add to chat/);
  expect(box.write).toHaveBeenCalledWith({ machine: "pc", chain: "touch" }, "Look at @notes.md ");
});

it("reads code by its lines, and words as they are laid out or as they are written", async () => {
  await open();
  await press(tree(), "src, has changes");
  await press(tree(), "main.js");
  const page = () => within(screen.getByTestId("file"));
  expect(page().getByText("src/ · 2 lines · 19 bytes")).toBeTruthy();
  await act(async () => { fireEvent(page().getByTestId("lines-room"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 402, height: 700 } } }); });
  expect(page().getByText(/run/)).toBeTruthy();
  await press(page(), "Back", 800);
  await press(tree(), "notes.md, new");
  expect(page().queryByTestId("lines-room")).toBeNull();
  await press(page(), "More");
  await press(await laid("menu"), "Show its source");
  expect(page().getByTestId("lines-room")).toBeTruthy();
});

it("shows a picture, a drawing, and in words what it cannot show", async () => {
  files["draw.svg"] = { kind: "image", size: 9, mime: "image/svg+xml", dataUrl: svg('<svg viewBox="0 0 9 9"><image href="https://elsewhere.test/p.png"/><path d="M0 0h9"/></svg>') };
  files["bad.svg"] = { kind: "image", size: 9, mime: "image/svg+xml", dataUrl: svg("<svg><path") };
  files["huge.png"] = { kind: "binary", size: 9e6, mime: "image/png", note: "image over 5 MB; not previewed" };
  files["empty.txt"] = text("", { lines: 0 });
  files["long.log"] = text("a\nb", { truncated: true });
  trees[""] = { entries: ["logo.png", "draw.svg", "bad.svg", "huge.png", "tool.exe", "empty.txt", "long.log", "gone.js"].map(file), truncated: false };
  files["gone.js"] = new Refused("no such file: gone.js", 404);
  await open();
  const page = () => within(screen.getByTestId("file"));
  const look = async (name: string, see: () => void) => {
    await press(tree(), name);
    see();
    await press(page(), "Back", 800);
  };
  await look("logo.png", () => expect(page().getByRole("button", { name: "logo.png. Look closer" })).toBeTruthy());
  await look("draw.svg", () => {
    expect(page().getByLabelText("draw.svg")).toBeTruthy();
    // What it names elsewhere is asked of nobody.
    expect(sources(screen.toJSON())).toEqual([""]);
  });
  await look("bad.svg", () => expect(page().getByText("This phone cannot draw it.")).toBeTruthy());
  await look("huge.png", () => expect(page().getByText("Too large to be shown here: image over 5 MB; not previewed.")).toBeTruthy());
  await look("tool.exe", () => expect(page().getByText("No text and no picture: 2 KB.")).toBeTruthy());
  await look("empty.txt", () => expect(page().getByText("It is empty.")).toBeTruthy());
  await look("long.log", () => expect(page().getByText(/^Its first 2 MB/)).toBeTruthy());
  await look("gone.js", () => expect(page().getByText("no such file: gone.js")).toBeTruthy());
});

it("lists what its agents wrote outside git, and reads each in its own folder", async () => {
  outputs = {
    files: [{ path: "D:/out/report.md", name: "report.md", folder: "D:/out", size: 2048, mtimeMs: Date.now(), agent: "", turn: 1, ignoredIn: null }],
    gone: [{ path: "D:/out/old.txt" }], errors: [{ place: "D:/lost", error: "cannot be read" }],
  };
  files["report.md"] = text("Done.");
  await open();
  await press(screen, "Outside git");
  expect(screen.getByText(/^D:\/out · 2 KB/)).toBeTruthy();
  expect(screen.getByText("lost: cannot be read")).toBeTruthy();
  await press(screen, /no longer where it was written/);
  expect(screen.getByText("D:/out/old.txt")).toBeTruthy();
  await press(screen, /^report\.md/);
  expect(asks("/files/read").map((ask) => [at(ask, "cwd"), at(ask, "path")])).toEqual([["D:/out", "report.md"]]);
  await press(within(screen.getByTestId("file")), "More");
  await press(await laid("menu"), /^Add to chat/);
  expect(box.write.mock.calls[0][1]).toBe('@"D:/out/report.md" ');
});

it("only looks, on a machine it may only look at, and has the outputs alone where a chat has no folder", async () => {
  await open({ all: scoped(MACHINES, "view", "pc") });
  expect(screen.queryByPlaceholderText("Search all its files")).toBeNull();
  const menu = await hold("notes.md, new");
  expect(menu.queryByText("Add to chat")).toBeNull();
  await screen.unmount();
  await open({ folder: "" });
  expect(asks("/files/tree")).toHaveLength(0);
  expect(screen.getByText("Nothing yet. Files your agents write outside git show here.")).toBeTruthy();
});
