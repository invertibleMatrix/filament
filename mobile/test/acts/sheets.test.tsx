// The menus' acts as the person meets them: a row held, an item pressed, its sheet read and answered, what was done said.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createActs } from "../../src/acts/acts";
import { Asking, Lists } from "../../src/acts/doing";
import { Refused, type Send } from "../../src/acts/send";
import { Bar } from "../../src/chats/Bar";
import { LookProvider } from "../../src/look/Look";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { DeepPages } from "../../src/move/Deep";
import { PagesProvider, usePages } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import { createStore } from "../../src/store/store";
import { given } from "../chats/given";

jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
const measure = jest.requireMock("@shopify/flash-list/dist/recyclerview/utils/measureLayout");
const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };

let made: ReturnType<typeof given>;
/** What was asked of the machines, and what they answer: by the method and the path's own end. */
let asked: { machine: string; ask: string; body: any }[];
let answers: Record<string, unknown>;
let page: () => number;
const Reach = () => {
  const { at } = usePages();
  page = () => at.value;
  return null;
};
const standing = { state: "joined", since: 0, why: null, way: "http://192.168.0.9:7777", out: false };

const settle = () => act(async () => {
  await jest.advanceTimersByTimeAsync(400);
  await jest.advanceTimersByTimeAsync(1500);
});
const show = async (o: Parameters<typeof given>[0] = {}) => {
  made = given({ view: { open: ["m:pc/chat:launch"], finished: ["m:pc/chat:launch"] }, ...o });
  const send: Send = async (machine, path, { method = "GET", body } = {}) => {
    const ask = `${method} ${path}`;
    asked.push({ machine, ask, body });
    const key = Object.keys(answers).filter((one) => ask.startsWith(one)).sort((a, b) => b.length - a.length)[0];
    if (key === undefined) throw new Refused(`Nothing answers ${ask}`, 404);
    const answer = answers[key];
    const said = typeof answer === "function" ? await answer(body) : answer;
    if (said instanceof Error) throw said;
    return { at: machine, said };
  };
  const acts = createActs({ send, changes: made.changes, box: { post: jest.fn(), hold: jest.fn() }, desk: made, machines: made.machines, library: made.library, lists: { again: jest.fn() } });
  const mine = {
    acts, desk: made.desk, view: made.view,
    machines: { now: createStore({ ...made.machines.get(), about: {}, gone: null }), phone: async () => "Galaxy" },
    wire: { at: (id: string) => ({ standing: createStore(standing), machine: () => made.machines.get().all!.find((one) => one.id === id) }) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={mine}><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><Asking /><Reach /><Bar onOpen={() => {}} /></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
};
const press = async (el: ReturnType<typeof screen.getByTestId>) => {
  await fireEvent(el, "buttonPress", { nativeEvent: {} });
  await settle();
};
const laid = async (what: "menu" | "sheet") => {
  await fireEvent(screen.getByTestId(what), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 318, height: 400 } } });
  await settle();
};
/** Holds a row, and presses an item of its menu. */
const choose = async (row: string, item: string) => {
  await fireEvent(screen.getByTestId(row), "buttonLongPress", { nativeEvent: {} });
  await laid("menu");
  await press(within(screen.getByTestId("menu")).getByText(item));
  if (screen.queryByTestId("sheet")) await laid("sheet");
};
const sheet = () => within(screen.getByTestId("sheet"));
const button = (name: string | RegExp) => sheet().getByRole("button", { name });
const write = async (label: string, words: string) => {
  await fireEvent.changeText(sheet().getByLabelText(label), words);
  await settle();
};
const closed = () => expect(screen.queryByTestId("sheet")).toBeNull();
const toast = (words: string | RegExp) => expect(within(screen.getByTestId("toast")).getByText(words)).toBeTruthy();
const takeBack = (name = "Undo") => press(within(screen.getByTestId("toast")).getByText(name));
const row = (chain: string, machine = "pc") => made.desk.get().chats[`m:${machine}/chat:${chain}`];
const did = () => asked.filter(({ ask }) => !ask.startsWith("GET")).map(({ ask, body }) => [ask, body]);

beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  jest.clearAllMocks();
  measure.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 412, height: 20 }));
  asked = [];
  answers = {};
});
afterEach(() => {
  made.close();
  jest.useRealTimers();
});

describe("a chat", () => {
  it("is renamed by its sheet, and never to nothing", async () => {
    answers = { "PATCH /sessions/rel/settings": {} };
    await show();
    await choose("chat-m:pc/chat:rel", "Rename");
    expect(sheet().getByLabelText("Its name").props.value).toBe("Release 0.9.99");
    await write("Its name", "  ");
    expect(button("Rename").props.accessibilityState).toMatchObject({ disabled: true });
    await write("Its name", " Ship it ");
    await press(button("Rename"));
    closed();
    expect([row("rel")!.title, did()]).toEqual(["Ship it", [["PATCH /sessions/rel/settings", { patch: { display: { title: "Ship it" } } }]]]);
    // The name it has is no act.
    await choose("chat-m:pc/chat:rel", "Rename");
    await press(button("Rename"));
    expect(did()).toHaveLength(1);
  });

  it("is deleted on a yes alone, and stands again where its machine says no", async () => {
    answers = { "POST /memory/sessions/rel/delete": new Refused("This phone may only look here.", 403) };
    await show();
    await choose("chat-m:pc/chat:rel", "Delete chat…");
    expect(sheet().getByText("It is on Main PC. The session and its archive leave with it; this cannot be undone.")).toBeTruthy();
    await press(button("Keep it"));
    closed();
    expect(did()).toEqual([]);
    await choose("chat-m:pc/chat:rel", "Delete chat…");
    await press(button("Delete"));
    toast("This phone may only look here.");
    expect(row("rel")).toBeDefined();
    answers = { "GET /group": { memories: { shared: true } }, "POST /memory/sessions/rel/delete": {} };
    await choose("chat-m:pc/chat:rel", "Delete chat…");
    expect(sheet().getByText(/cannot be undone\. What it taught goes from your other machines too/)).toBeTruthy();
    await press(button("Delete"));
    toast("Chat deleted");
    expect(row("rel")).toBeUndefined();
  });

  const one = (id: string, title: string, more = {}) => ({ id, title, branch: null, base: null, ahead: null, folder: null, ...more });
  const PLAN = { lead: one("launch", "Mobile launch plan"), threads: [one("press", "Press kit"), one("price", "Pricing page copy", { branch: "site/pricing", base: "main", ahead: 2 })] };
  it("is archived with its threads or without, as the person says, and comes back with them", async () => {
    answers = {
      "GET /sessions/launch/archive": PLAN,
      "POST /sessions/launch/archive": { archived: ["launch", "press", "price"], folders: [] },
      "PATCH /sessions/launch/settings": { threadsBack: ["press", "price"], foldersNotMade: [] },
    };
    await show();
    await choose("chat-m:pc/chat:launch", "Archive");
    expect(sheet().getByText("Its 2 threads are archived with it. Their branches are kept; site/pricing has 2 commits not on main.")).toBeTruthy();
    expect(button("Only this chat")).toBeTruthy();
    await press(button("Archive all 3"));
    closed();
    expect([did(), row("launch"), row("press")]).toEqual([[["POST /sessions/launch/archive", { threads: true }]], undefined, undefined]);
    toast("3 chats archived. The archive keeps them");
    await takeBack();
    toast("Mobile launch plan and its 2 threads are back");
    expect([row("launch"), row("press")].every(Boolean)).toBe(true);
  });

  it("is asked about anew where what goes with it could not be read", async () => {
    answers = { "GET /sessions/launch/archive": new Refused("Main PC does not answer. Nothing was changed.") };
    await show();
    await choose("chat-m:pc/chat:launch", "Archive");
    expect(sheet().getByText("Main PC does not answer. Nothing was changed.")).toBeTruthy();
    answers = { "GET /sessions/launch/archive": PLAN };
    await press(button("Read it again"));
    expect(button("Archive all 3")).toBeTruthy();
  });

  it("is archived at once where it has no thread, and asked for where only its machine knows of one", async () => {
    answers = { "GET /sessions/rel/archive": { lead: one("rel", "Release 0.9.99"), threads: [] }, "POST /sessions/rel/archive": { archived: ["rel"], folders: [] } };
    await show();
    await choose("chat-m:pc/chat:rel", "Archive");
    closed();
    toast("Chat archived. The archive keeps it");
    answers = { "GET /sessions/cache/archive": { lead: one("cache", "Cache"), threads: [one("far", "A thread elsewhere")] }, "POST /sessions/cache/archive": { archived: ["cache"], folders: [] } };
    await choose("chat-m:pc/chat:cache", "Archive");
    await laid("sheet");
    expect([sheet().getByText("Its thread is archived with it."), row("cache")].every(Boolean)).toBe(true);
    await press(button("Only this chat"));
    expect(did().at(-1)).toEqual(["POST /sessions/cache/archive", { threads: false }]);
  });

  it("is forked at its newest finished turn, with what goes along chosen, and the fork is shown", async () => {
    answers = {
      "GET /sessions/rel/transcript": { turns: [{ n: 1 }, { n: 2, open: true }] }, "GET /sessions/rel/settings": { effective: { fork: { transcript: "ditto" } } },
      "GET /memory/sessions/rel/changes": { tree: null }, "POST /sessions/rel/fork": { chainId: "fork" },
    };
    await show();
    await choose("chat-m:pc/chat:rel", "Fork…");
    expect(sheet().getByText(/up to turn 1, its newest finished one/)).toBeTruthy();
    await press(button("One line, with its recall id"));
    await press(button("Fork"));
    closed();
    expect(did()).toEqual([["POST /sessions/rel/fork", { atTurn: 1, strategy: "ditto", results: "line", worktree: false }]]);
    toast("Fork created: your next message continues from that turn");
    expect([made.view.get().chat, page()]).toEqual(["m:pc/chat:fork", 2]);
  });

  it("is not forked before a turn of it is finished", async () => {
    answers = { "GET /sessions/rel/transcript": { turns: [{ n: 1, open: true }] }, "GET /sessions/rel/settings": {} };
    await show();
    await choose("chat-m:pc/chat:rel", "Fork…");
    expect(sheet().getByText("That chat has no finished turn to fork from")).toBeTruthy();
    expect(button("Fork").props.accessibilityState).toMatchObject({ disabled: true });
  });

  it("gets a thread, its sheet open with the reason until there is one", async () => {
    answers = { "POST /sessions/rel/child": new Refused("It is at its most threads.", 409) };
    await show();
    await choose("chat-m:pc/chat:rel", "New child thread…");
    await write("Its name", "Notes");
    await press(sheet().getByRole("switch", { name: /^Tell its lead/ }));
    await press(button("Create"));
    expect(sheet().getByText("It is at its most threads.")).toBeTruthy();
    answers = { "POST /sessions/rel/child": { thread: { id: "notes" } } };
    await press(button("Create"));
    closed();
    expect(did().at(-1)).toEqual(["POST /sessions/rel/child", { title: "Notes", tell: true }]);
    expect([made.view.get().chat, page()]).toEqual(["m:pc/chat:notes", 2]);
  });

  it("is told of what came of its sheet, though that was closed meanwhile", async () => {
    let answer = (_: unknown) => {};
    answers = { "POST /sessions/rel/child": () => new Promise((done) => { answer = done; }) };
    await show();
    const leave = async () => {
      await choose("chat-m:pc/chat:rel", "New child thread…");
      await press(button("Create"));
      expect(button("Cancel").props.accessibilityState).toMatchObject({ disabled: true });
      await press(screen.getByLabelText("Close New child thread"));
      closed();
    };
    await leave();
    await act(async () => answer(new Refused("It is at its most threads.", 409)));
    toast("It is at its most threads.");
    await leave();
    await act(async () => answer({ thread: { id: "notes" } }));
    // Made, and the page is not turned under one who went on with something else.
    expect([made.view.get().chat, page()]).toEqual(["", 1]);
  });

  it("has its words copied, and says where they were not", async () => {
    await show();
    await choose("chat-m:pc/chat:rel", "Copy chat path");
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith("http://192.168.0.9:7777/ui/harness.html#/task/rel");
    toast("Copied the chat path");
    jest.mocked(Clipboard.setStringAsync).mockRejectedValueOnce(new Error("denied"));
    await choose("chat-m:pc/chat:rel", "Copy session ID");
    toast("Could not copy the session ID");
  });

  it("says so where the phone has no page for it yet", async () => {
    await show();
    await choose("chat-m:pc/chat:rel", "Watch this chat…");
    toast("A watcher comes with a later part");
    expect(asked).toEqual([]);
  });
});

describe("a chat's move", () => {
  /** What a preview says of the move, and of its way back. */
  const FROM = { id: "rel", from: "a", fromCwd: "C:/work", fromResolvedCwd: "C:/work", to: "b", name: "crab-game", cwd: "C:/crab", resolvedCwd: "C:/crab", reset: [], fromPermissions: "edit", permissions: "edit", items: 0, memories: [], version: "v1" };
  const BACK = { ...FROM, from: "b", fromCwd: "C:/crab", fromResolvedCwd: "C:/crab", to: "a", name: "filament", cwd: "C:/work", resolvedCwd: "C:/work", version: "v2", undo: "saved" };

  it("to a project is read before it is done, and one whose undo does more is read again", async () => {
    const more = { ...BACK, reset: ["model"] };
    answers = { "POST /memory/sessions/rel/move": (body: any) => (body.preview ? (body.undo ? more : FROM) : body.undo ? { ...BACK, undo: null } : { ...FROM, undo: "saved" }) };
    await show();
    await choose("chat-m:pc/chat:rel", "Move to project…");
    await press(button(/^crab-game/));
    expect([sheet().getByText("Move to crab-game"), sheet().getByText("C:/crab")].every(Boolean)).toBe(true);
    await press(button("Move chat"));
    closed();
    const to = did()[0]![1].to;
    expect(did()).toEqual([["POST /memory/sessions/rel/move", { to, preview: true }], ["POST /memory/sessions/rel/move", { to, version: "v1" }]]);
    toast("Moved to crab-game. No memories moved. Files stayed in C:/work.");
    await takeBack();
    // Its settings would change too: nothing is undone before that is read.
    await laid("sheet");
    expect(did().filter(([, body]) => body.undo && !body.preview)).toEqual([]);
    expect(sheet().getByText("Settings that change")).toBeTruthy();
    await press(button("Undo move"));
    closed();
    expect(did().at(-1)).toEqual(["POST /memory/sessions/rel/move", { undo: "saved" }]);
    toast(/^Moved back to filament\./);
  });

  it("that did not stand is read again, not pressed again", async () => {
    let stale = true;
    answers = { "POST /memory/sessions/rel/move": (body: any) => (body.preview ? FROM : stale ? new Refused("Open a fresh preview.", 409) : { ...FROM, undo: null }) };
    await show();
    await choose("chat-m:pc/chat:rel", "Move to project…");
    await press(button(/^crab-game/));
    await press(button("Move chat"));
    expect(sheet().getByText("Open a fresh preview.")).toBeTruthy();
    expect(sheet().queryByRole("button", { name: "Move chat" })).toBeNull();
    stale = false;
    await press(button("Read it again"));
    await press(button("Move chat"));
    closed();
  });

  const file = (path: string) => ({ path, status: "modified", added: 3, removed: 1 });
  const TREE = { from: { name: "filament", branch: "main" }, to: { new: true, name: "release-2", branch: "release-2", folder: "C:/work-release-2" }, goes: [file("src/a.js")], stays: [], others: 0, ignored: { names: [], more: 0 }, running: [], blocked: [] };
  it("to a worktree takes the files that were read, and shows them anew where they changed", async () => {
    const now = [file("src/a.js"), file("src/b.js")];
    answers = {
      "GET /git/places?": { places: [{ path: "C:/work", name: "filament", branch: "main", ok: true, main: true }, { path: "C:/work-done", name: "work-done", branch: "done", ok: true }] },
      "GET /git/places/template": { ok: true, entries: [{ path: ".env", files: 1, bytes: 120 }] },
      "GET /sessions/rel/move": TREE,
      "POST /sessions/rel/move": ({ files }: any) => (files.length === now.length ? { cwd: "C:/work-release-2", running: [], move: { id: "mv1" } } : new Refused("What goes changed.", 409, { plan: { ...TREE, goes: now } })),
      "POST /sessions/rel/move/back": { cwd: "C:/work" },
    };
    await show();
    await choose("chat-m:pc/chat:rel", "Move to a worktree…");
    // The name the app made gave way to the free one its machine named.
    expect(sheet().getByLabelText("Its name").props.value).toBe("release-2");
    expect(asked.filter(({ ask }) => ask.startsWith("GET /sessions/rel/move"))).toHaveLength(1);
    await press(sheet().getByRole("switch", { name: /^\.env/ }));
    await press(button("Move"));
    expect([sheet().getByText("What goes changed."), sheet().getByLabelText("src/b.js, 3 added, 1 removed")].every(Boolean)).toBe(true);
    await press(button("Move"));
    closed();
    expect(did().at(-1)).toEqual(["POST /sessions/rel/move", { to: { name: "release-2", made: true, copy: [] }, files: ["src/a.js", "src/b.js"] }]);
    toast("Moved to work-release-2");
    await takeBack();
    toast("Moved back to work");
  });

  it("to a worktree there is reads that one, and is not to be had where something is in the way", async () => {
    answers = {
      "GET /git/places?": { places: [{ path: "C:/work", name: "filament", branch: "main", ok: true, main: true }, { path: "C:/work-done", name: "work-done", branch: "done", ok: true }] },
      "GET /git/places/template": { ok: false }, "GET /sessions/rel/move?name=": TREE,
      "GET /sessions/rel/move?place=": { ...TREE, to: { new: false, place: "C:/work-done", name: "work-done", branch: "done" }, blocked: ["src/a.js is changed there too."] },
    };
    await show();
    await choose("chat-m:pc/chat:rel", "Move to a worktree…");
    await press(button("New worktree"));
    await press(button("work-done · done"));
    expect(asked.at(-1)!.ask).toBe("GET /sessions/rel/move?place=C%3A%2Fwork-done");
    expect(sheet().queryByLabelText("Its name")).toBeNull();
    expect(sheet().getByText("src/a.js is changed there too.")).toBeTruthy();
    expect(button("Move").props.accessibilityState).toMatchObject({ disabled: true });
  });

  const GB = 1024 ** 3;
  const place = (id: string, name: string, load1: number, more = {}) => ({ id, name, answers: true, words: null, cpus: 10, load1, busy: null, memFree: 8 * GB, memTotal: 16 * GB, models: ["m-1"], personCopy: false, maker: null, clones: null, ...more });
  const SHEET = {
    project: { files: 12, bytes: 2048 }, files: { files: 12, bytes: 2048, folders: 2, stays: [], staysMore: 0 }, there: { folder: "/work/Game", instead: null, system: "macOS 26", free: 200 * GB, models: { "m-1": true } },
    chats: [{ id: "rel" }], counts: { turns: 38, messages: 90, compactions: 0, memories: 0, memoriesStay: 0 }, beside: [], servers: [], standing: [], worktrees: [],
    leaving: { summary: null, form: null, switches: false }, mode: "auto", blockers: [], notes: [],
  };
  it("to another machine goes to the one that suits it, once what goes was read", async () => {
    const machines = [place("mac", "MacBook Pro", 1), place("srv", "build-1 server", 9)];
    let state: any = { state: "asked", print: "p1", to: { id: "mac", name: "MacBook Pro" }, sheet: SHEET };
    answers = {
      "GET /sessions/rel/settings": { effective: { model: { name: "m-1" } } },
      "GET /moves/places": { machines }, "GET /moves/places/mac": machines[0], "GET /moves/places/srv": machines[1],
      "POST /moves": {}, "GET /moves/": () => state,
      "POST /moves/": () => (state = { ...state, transfer: "t1", state: "done" }),
    };
    await show();
    await choose("chat-m:pc/chat:rel", "Continue on another machine…");
    expect(button(/^MacBook Pro, 90% idle/).props.accessibilityState).toMatchObject({ selected: true });
    for (const words of ["The conversation", "38 turns", "Stays on Main PC", "/work/Game"])
      expect([words, sheet().queryAllByText(words).length + sheet().queryAllByDisplayValue(words).length]).toEqual([words, 1]);
    await press(button("Continue on MacBook Pro"));
    closed();
    expect(did().at(-1)![1]).toMatchObject({ print: "p1" });
    toast("Release 0.9.99 is on its way to MacBook Pro");
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    toast("Release 0.9.99 goes on on MacBook Pro");
  });
});

describe("a project", () => {
  const PROJECT = "project-repo:github.com/you/crab-game";
  /** The items of the first machine that has it. */
  const inIt = async (item: string) => {
    await fireEvent(screen.getByTestId(PROJECT), "buttonLongPress", { nativeEvent: {} });
    await laid("menu");
    await press(within(screen.getByTestId("menu")).getAllByText(item)[0]!);
    if (screen.queryByTestId("sheet")) await laid("sheet");
  };

  const listed = () => made.desk.get().projects.flatMap((project) => project.rows.map((one) => one.key)).includes("m:pc/chat:tide");
  it("is archived with a way back", async () => {
    answers = { "POST /memory/projects/": {} };
    await show();
    await inIt("Archive project");
    toast(/^Project archived: /);
    expect(listed()).toBe(false);
    await takeBack();
    toast("crab-game is back");
    expect(listed()).toBe(true);
    expect(did().map(([, body]) => body)).toEqual([{ archived: true }, { archived: false }]);
  });

  it("comes back from among the archived ones", async () => {
    answers = { "POST /memory/projects/": {} };
    await show({ view: { archived: true, projects: { "repo:github.com/you/crab-game": true } } });
    const tide = made.feeds.get().by.pc!.rows["chat:tide"]!;
    await act(async () => made.say("pc", [{ id: "project:crab-game", archived: true }, { ...tide, id: "shelf:tide" }]));
    await settle();
    await inIt("Unarchive project");
    toast("crab-game is back");
    expect(did()).toEqual([["POST /memory/projects/crab-game/archive", { archived: false }]]);
  });

  it("is deleted once what goes with it was read", async () => {
    answers = { "GET /space/": { words: "Its Space goes too: 3 tasks." }, "POST /memory/projects/": {} };
    await show();
    await inIt("Delete project");
    expect(sheet().getByText("Every session under it, their turns, learned items and its dossier go with it. Its Space goes too: 3 tasks. The folder and its files stay. This cannot be undone.")).toBeTruthy();
    await press(button("Delete"));
    closed();
    toast("Project deleted");
    expect(row("tide")).toBeUndefined();
  });

  it("gets a Space", async () => {
    answers = { "POST /space/": { tasks: 2 } };
    await show();
    await inIt("Make a Space");
    toast("crab-game's Space is made: 2 tasks came back from its old board");
  });
});
