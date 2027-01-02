// The pages round the chats as the person meets them: opened by the presses that lead there, on phones that may change
// what they show and on phones that only look.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { Linking } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Machine } from "../../modules/filament-transport";
import { createActs } from "../../src/acts/acts";
import { docsOf } from "../../src/acts/settings";
import { Asking, Lists } from "../../src/acts/doing";
import { useLists } from "../../src/chats/desk";
import type { View } from "../../src/chats/types";
import { LookProvider } from "../../src/look/Look";
import { keptPrefs } from "../../src/look/prefs";
import { MachinesSheet } from "../../src/machines/MachineSheet";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { DeepPages } from "../../src/move/Deep";
import { PagesProvider } from "../../src/move/Pages";
import { createNotes } from "../../src/notes/notes";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider, useSheet } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import { knobsOf } from "../../src/around/knobs";
import { sampleAround, sampleLoad } from "../../src/sample/around";
import { MACHINES, sampleRows } from "../../src/sample/desk";
import { createStore } from "../../src/store/store";
import { nativeOf, type Over } from "../notes/native";
import { AWAY, machinesOf, refused, scoped, session, type Answers } from "./there";

jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: jest.fn(() => [null, jest.fn()]) }));

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
/** What of a machine's settings and Library a view-only phone is refused (src/http/admin/remote.js VIEW_ROUTES). */
const SHUT = ["GET /upstreams", "GET /memory/models", "GET /memory/claims", "GET /remote/devices", "GET /plugins/installed", "GET /mcp-servers", "PATCH /defaults/settings", "POST /agent-accounts"];
const PATHS = ["GET /agent-accounts", "GET /upstreams", "GET /memory/models", "GET /memory/claims/scopes", "GET /remote/devices", "GET /plugins/installed", "GET /mcp-servers?scope=all", "GET /mcp-servers/where", "GET /agents", "GET /skills?place=all", "GET /artifacts", "GET /defaults/settings", "PATCH /defaults/settings"];
let there: ReturnType<typeof machinesOf>;
let mine: Mine;
let ask: (what: string, about?: string) => void;
let open: ReturnType<typeof useSheet>["open"];
const opened = jest.fn();
const kept = jest.fn(async () => {});
const Reach = () => {
  const { acts } = useLists();
  ask = (what, about = "") => acts.ask(what, about);
  open = useSheet().open;
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const settle = async () => {
  await pass(700);
  await pass(900);
};

const show = async ({ all = MACHINES, view = {}, answers = {}, native }: { all?: readonly Machine[]; view?: Partial<View>; answers?: Answers; native?: Over } = {}) => {
  const said: Answers = {};
  const rows = sampleRows(Date.now(), 0);
  for (const { id, scope } of all) {
    rows[id]!.push(sampleLoad(id));
    said[`${id} GET /memory/sessions?`] = { sessions: [] };
    for (const path of PATHS) {
      const [method, at] = path.split(" ") as [string, string];
      said[`${id} ${path}`] = (body: unknown) => sampleAround(id, method, `/api${at}`, body, []) ?? refused(404);
    }
    if (scope === "view") for (const path of SHUT) said[`${id} ${path}`] = refused();
    if (scope === "view") for (const path of PATHS) if (SHUT.some((shut) => path.startsWith(shut))) said[`${id} ${path}`] = refused();
  }
  there = machinesOf({ ...said, ...answers }, { all, view, rows });
  const { made, send, wire } = there;
  const acts = createActs({ send, changes: made.changes, box: { post: jest.fn(), hold: jest.fn() }, desk: made, machines: made.machines, library: made.library, lists: { again: jest.fn() } });
  const prefs = keptPrefs({ settings: {}, set: kept } as any);
  mine = {
    notes: native ? createNotes({ native: nativeOf(native), prefs, wire: { lines: createStore({ all: Object.values(there.lines) as any[] }) }, feeds: made.changes.now, phone: { sight: (heard) => { heard(true); return () => {}; } } }) : null,
    acts, desk: made.desk, view: made.view, inbox: made.inbox, wire, send, said: there.said, knobs: knobsOf(docsOf(there)), opened: { open: opened },
    kept: { feeds: made.changes.now }, prefs,
    machines: { now: createStore({ ...made.machines.get(), about: { pc: { platform: "win32" } }, gone: null }) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><MineProvider mine={mine}><LookProvider theme="dark"><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><Asking /><Reach /></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></LookProvider></MineProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
};
const goes = async (what: string, about?: string) => {
  await act(async () => ask(what, about));
  await settle();
};
const button = (name: RegExp | string) => screen.getByRole("button", { name });
const press = async (el: ReturnType<typeof button>) => {
  await fireEvent(el, "buttonPress", { nativeEvent: {} });
  await settle();
};
const row = (name: RegExp | string) => screen.getAllByRole("button", { name }).at(-1)!;
const says = (words: RegExp | string) => expect(screen.getAllByText(words).at(-1)).toBeOnTheScreen();
const lacks = (words: RegExp | string) => expect(screen.queryByText(words)).toBeNull();
const inMenu = async (name: string) => {
  await fireEvent(screen.getByTestId("menu"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 260, height: 200 } } });
  await settle();
  await press(within(screen.getByTestId("menu")).getByRole("button", { name }));
};
const enabled = (el: ReturnType<typeof button>) => !el.props.accessibilityState?.disabled;
beforeEach(() => {
  jest.useFakeTimers();
  opened.mockClear();
  kept.mockClear();
});
afterEach(() => jest.useRealTimers());

describe("Search", () => {
  it("opens a chat it finds on a machine, which no list has", async () => {
    await show({ answers: { "mac GET /memory/sessions?": { sessions: [session("deep", "A talk in spring", { archived: true, matches: [{ snippet: "we [balanced] it twice" }] })] } } });
    await goes("search");
    await fireEvent.changeText(screen.getByPlaceholderText("Search every chat"), "balanced");
    await settle();
    says("Found on MacBook Pro");
    await press(button(/A talk in spring/));
    expect(opened).toHaveBeenCalledWith("m:mac/chat:deep", expect.objectContaining({ title: "A talk in spring" }));
    expect(there.made.view.get().chat).toBe("m:mac/chat:deep");
  });

  it("says what it could not look through", async () => {
    await show();
    await act(async () => there.stands("srv", AWAY));
    await goes("search");
    await fireEvent.changeText(screen.getByPlaceholderText("Search every chat"), "zzzz");
    await settle();
    says("No chat has those words.");
    says(/build-1 server does not answer: of those chats, only the names/);
  });
});

describe("Accounts & limits", () => {
  it("shows each plan once over every machine, with what spends it, and who is signed in to none", async () => {
    await show();
    await goes("library", "accounts");
    expect(screen.getAllByRole("button", { name: /^Claude Code, 5-hour 62%/ })).toHaveLength(1);
    button(/^Claude Code, .*on Main PC and MacBook Pro/);
    button("Grok Build, Nobody is signed in · on Main PC");
    button(/^Touch controls on phones, Claude Code · waits for you · on Main PC/);
    await press(button(/^Claude Code, 5-hour/));
    says(/At this pace, its 5-hour window runs out around/);
    expect(screen.getByLabelText(/^Weekly, 41% used, an even pace would be at/)).toBeOnTheScreen();
    await press(button("Check now"));
    expect(there.did()).toEqual([expect.objectContaining({ ask: "POST /agent-accounts/claude/check" })]);
  });

  it("asks a machine that answers and that this phone may drive, and holds its account while who is signed in changes", async () => {
    await show({ all: scoped(MACHINES, "view", "mac"), answers: { "pc GET /agent-accounts": { agents: [] } } });
    await goes("library", "accounts");
    await press(button(/^Claude Code, 5-hour/));
    // Signed in on the MacBook alone, where this phone only looks.
    expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();
  });

  it("holds its account while who is signed in there changes", async () => {
    const agents = (sampleAround("pc", "GET", "/api/agent-accounts", null, []) as any).agents;
    const [claude, , grok] = agents;
    await show({ view: { machine: "pc" }, answers: { "pc GET /agent-accounts": { agents: [grok] }, "pc POST /agent-accounts/grok/check": { ok: true, agent: { ...grok, account: claude.account } } } });
    await goes("library", "accounts");
    await press(button(/^Grok Build/));
    says("Nobody is signed in.");
    await press(button("Check now"));
    expect(screen.getByLabelText(/^5-hour, 62% used/)).toBeOnTheScreen();
  });

  it("opens a chat it names over nothing", async () => {
    await show();
    await goes("settings");
    await press(row(/^Coding agents/));
    await press(row(/^Claude Code/));
    await press(row(/^Touch controls on phones/));
    expect(there.made.view.get().chat).toBe("m:pc/chat:touch");
    expect(screen.queryByRole("header", { name: "Settings" })).toBeNull();
    expect(screen.queryByRole("header", { name: "Coding agents" })).toBeNull();
  });

  it("has nothing to press for a phone that only looks", async () => {
    await show({ all: scoped(MACHINES, "view") });
    await goes("library", "accounts");
    await press(button(/^Claude Code, 5-hour/));
    expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();
    expect(there.did()).toEqual([]);
  });
});

describe("Settings", () => {
  it("keeps this phone's own", async () => {
    await show();
    await goes("settings");
    const haptics = screen.getByRole("switch", { name: /^Haptics/ });
    expect(haptics.props.accessibilityState).toMatchObject({ checked: true });
    await press(haptics);
    expect(mine.prefs.get()).toMatchObject({ haptics: false });
    await press(button("Light"));
    expect(mine.prefs.get()).toMatchObject({ haptics: false, theme: "light" });
    expect(kept).toHaveBeenCalledTimes(2);
  });

  it("turns notifications on, and says which computer cannot send them yet", async () => {
    const ask = jest.fn(async () => true);
    await show({ native: { askToTell: ask, tellMe: async (_, machine) => ({ status: machine === "srv" ? 404 : 200, headers: {}, body: JSON.stringify({ ready: machine === "pc" }), file: null }) } });
    await goes("settings");
    const needs = screen.getByRole("switch", { name: /^Needs you/ });
    expect(needs.props.accessibilityState).toMatchObject({ checked: false });
    await press(needs);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(mine.prefs.get()).toMatchObject({ notes: { needs: true, finished: false }, notesOffered: true });
    says("MacBook Pro can’t notify this iPhone yet. Update Filament there, or add your own Apple push key in its Settings › Machines. build-1 server needs a newer Filament for notifications.");
  });

  it("leads to the phone's own settings where notifications are refused there", async () => {
    const opens = jest.spyOn(Linking, "openSettings").mockResolvedValue();
    await show({ native: { mayTell: async () => "no", askToTell: async () => false } });
    await goes("settings");
    expect(screen.queryByRole("button", { name: /^Turned off for Filament/ })).toBeNull();
    await press(screen.getByRole("switch", { name: /^Finished/ }));
    await press(button(/^Turned off for Filament in iOS/));
    expect(opens).toHaveBeenCalledTimes(1);
  });

  it("changes what new chats on a machine start with", async () => {
    await show({ view: { machine: "mac" } });
    await goes("settings");
    says("MacBook Pro's settings");
    await press(button("Another machine's settings"));
    await inMenu("Main PC");
    says("Main PC's settings");
    await press(row(/^Permissions/));
    says("On Main PC");
    await press(row(/^Ask before changes/));
    await press(screen.getByRole("switch", { name: /^Learn from approvals/ }));
    await press(row(/^Cards wait for your answer/));
    await inMenu("30 min");
    await press(button("Forget: Runs npm test without asking"));
    lacks("Runs npm test without asking");
    await press(button("Forget: Never runs rm *"));
    expect(there.did().map(({ machine, body }) => [machine, body.patch ?? body])).toEqual([
      ["pc", { loop: { permissions: "ask" } }], ["pc", { loop: { learnedPermissions: { enabled: false } } }], ["pc", { loop: { cardWait: 30 } }],
      ["pc", { loop: { rules: [{ tool: "bash", pattern: "rm *", verdict: "deny" }] } }], ["pc", { unset: ["loop.rules"] }],
    ]);
    says(/^No rule yet/);
  });

  it("offers to forget the person's own rules, and none of a pack's", async () => {
    const [own, packs] = [{ tool: "bash", pattern: "npm test", verdict: "allow" }, { tool: "bash", pattern: "git push *", verdict: "ask" }];
    await show({ answers: { "pc GET /defaults/settings": { flat: { "loop.rules": [own, packs] }, layer: { loop: { rules: [own] } } }, "pc PATCH /defaults/settings": { flat: { "loop.rules": [packs] }, layer: {} } } });
    await goes("settings");
    await press(row(/^Permissions/));
    says("Asks before running git push *");
    expect(screen.getAllByRole("button", { name: /^Forget/ })).toHaveLength(1);
    await press(button("Forget: Runs npm test without asking"));
    expect(there.did()[0]!.body).toEqual({ unset: ["loop.rules"] });
    says("Asks before running git push *");
    expect(screen.queryByRole("button", { name: /^Forget/ })).toBeNull();
  });

  it("puts a switch back where the machine refuses it, and says why", async () => {
    await show({ answers: { "pc PATCH /defaults/settings": refused(409) } });
    await goes("settings");
    await press(row(/^Instructions/));
    const web = () => screen.getByRole("switch", { name: /^Search the web/ });
    const was = web().props.accessibilityState.checked;
    await press(web());
    expect(web().props.accessibilityState.checked).toBe(was);
    expect(within(screen.getByTestId("toast")).getByText(/A view-only device/)).toBeTruthy();
  });

  it("shows a phone that only looks what it may see, and gives it nothing to change", async () => {
    await show({ all: scoped(MACHINES, "view") });
    await goes("settings");
    await press(row(/^Permissions/));
    says("This phone only looks at Main PC: it changes nothing there.");
    expect(enabled(row(/^Full access/))).toBe(false);
    expect(screen.queryByRole("button", { name: /^Forget/ })).toBeNull();
    await press(row("Back"));
    for (const shut of [/^Providers/, /^Memory/, /^Remote access/]) {
      await press(row(shut));
      says("This phone only looks at Main PC. That is shown on the computer.");
      await press(row("Back"));
    }
    await press(row(/^Coding agents/));
    await press(row(/^Claude Code/));
    expect(there.did()).toEqual([]);
  });

  it("shows what stands only on the computer to be changed", async () => {
    await show();
    await goes("settings");
    await press(row(/^Providers/));
    expect(screen.getByText("DeepSeek")).toBeOnTheScreen();
    await press(row("Back"));
    await press(row(/^Remote access/));
    says("Galaxy S22 Ultra (this phone)");
    await press(row("Back"));
    await press(row(/^Memory/));
    says("claude-haiku-5-5");
    says("214 memories");
    await press(row("Back"));
    await press(row(/^Context/));
    await press(screen.getAllByRole("button", { name: "Ask me" })[0]!);
    expect(there.did().map(({ body }) => body.patch)).toEqual([{ context: { compaction: { mode: "ask" } } }]);
  });
});

describe("The Library", () => {
  it("lists what a machine holds, by its kind", async () => {
    await show({ view: { machine: "pc" } });
    await goes("library", "agents");
    says("Orchestrators");
    screen.getByLabelText("Level designer, @level-design · Rooms, pacing and where the eye goes");
    await press(row("Back"));
    await goes("library", "plugins");
    screen.getByLabelText("linear, Off");
    screen.getByLabelText(/^Design review/);
    await press(row("Back"));
    await goes("library", "memory");
    screen.getByLabelText("filament, 112");
    await press(row("Back"));
    await goes("library", "skills");
    says("Comes with Filament");
  });

  it("goes by machine where there are several, and says of each what it could not show", async () => {
    await show({ all: scoped(MACHINES, "view", "mac"), answers: { "mac GET /plugins/installed": refused(), "mac GET /mcp-servers": refused(), "srv GET /plugins/installed": { plugins: [] }, "srv GET /mcp-servers?scope=all": { servers: [] }, "srv GET /mcp-servers/where": { places: [{ place: "s:x", label: "Lumen" }], held: [{ name: "ide", places: ["s:x"] }] } } });
    await goes("library", "plugins");
    for (const name of ["Main PC", "MacBook Pro", "build-1 server"]) expect(screen.getAllByRole("header", { name }).length).toBeGreaterThan(0);
    says("This phone only looks at MacBook Pro. That is shown on the computer.");
    screen.getByLabelText("ide, Only in Lumen");
  });

  it("opens a long list on its first few", async () => {
    await show({ view: { machine: "pc" }, answers: { "pc GET /artifacts": { artifacts: Array.from({ length: 130 }, (_, i) => ({ name: `a${i}`, title: `Page ${i}`, icon: "page", updatedAt: 1 })) }, "pc GET /artifacts/a129": { name: "a129", title: "Page 129, whole", versions: [] } } });
    await goes("library", "artifacts");
    lacks("Page 60");
    await press(button("Show 60 more, 70 left"));
    says("Page 119");
    await press(button("Show 10 more, 10 left"));
    says("Page 129");
    await press(button(/^Page 129/));
    screen.getByRole("header", { name: "Page 129, whole" });
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });
});

describe("Machines", () => {
  it("says how loaded each is, and lists the chats of the one that is tapped", async () => {
    await show();
    await act(async () => there.stands("mac", AWAY));
    await act(async () => open(<MachinesSheet />));
    await settle();
    button(/^Main PC, Windows · .*at work, 32 CPUs, 34% busy, Memory: 26 GB free of 64 GB/);
    // What a machine last said of its load is no word on it now.
    expect(button(/^MacBook Pro/).props.accessibilityLabel).not.toMatch(/busy/);
    await press(button("More about Main PC"));
    await act(async () => open(<MachinesSheet />));
    await settle();
    await press(button(/^build-1 server/));
    expect(there.made.view.get().machine).toBe("srv");
  });
});
