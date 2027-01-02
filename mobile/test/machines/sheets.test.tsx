import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { pieces } from "../composer/pieces";
import { AppState, Linking } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useCameraPermissions } from "expo-camera";
import type { Reply } from "../../modules/filament-transport";
import { Lists } from "../../src/acts/doing";
import { LookProvider } from "../../src/look/Look";
import { Gone, MachinesSheet } from "../../src/machines/MachineSheet";
import { MineProvider, start, type Mine } from "../../src/machines/mine";
import { noFiles } from "../../src/store/disk";
import { SheetProvider, useSheet } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import * as feel from "../../src/parts/feel";
import { PC, reply } from "../wire/machine";
import { fault, LAN, pairable, PRINT, stranger, TAILNET } from "./there";

let mockScan: ((read: { data: string }) => void) | undefined;
jest.mock("expo-camera", () => ({
  CameraView: ({ onBarcodeScanned }: { onBarcodeScanned: typeof mockScan }) => { mockScan = onBarcodeScanned; return null; },
  useCameraPermissions: jest.fn(),
}));
jest.mock("expo-network", () => ({ addNetworkStateListener: () => ({ remove() {} }) }));

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const CODE = `${LAN}/ui/pair.html#code=K7QM-4XTB&fp=${PRINT}`;
let there: ReturnType<typeof pairable>;
let mine: Mine;
const ask = jest.fn(async () => {});

const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const settle = async () => {
  await pass(400);
  await pass(1500);
};
const button = (name: RegExp | string) => screen.getByRole("button", { name });
const press = async (name: RegExp | string) => {
  await fireEvent(button(name), "buttonPress", { nativeEvent: {} });
  await pass(50);
};
const says = (words: RegExp | string) => expect(screen.getByText(words)).toBeOnTheScreen();
/** The camera's word: it says a code again as long as it sees one. */
const see = async (data: string) => {
  await act(async () => { mockScan!({ data }); });
  await pass(50);
};
let sheets: ReturnType<typeof useSheet>;
const Reach = () => { sheets = useSheet(); return null; };
const show = async () => {
  mine = start(there.transport, noFiles, pieces().here);
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><ToastProvider>
      <MineProvider mine={mine}><Lists><SheetProvider><Reach /><Gone /></SheetProvider></Lists></MineProvider>
    </ToastProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await pass(50);
};
const laid = async () => {
  await fireEvent(screen.getByTestId("sheet"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 396, height: 500 } } });
  await settle();
};
const machinesOpen = async () => {
  await act(async () => sheets.open(<MachinesSheet />));
  await laid();
};
const pairOpen = async () => {
  await machinesOpen();
  await press(there.book.all.length ? "Add" : "Pair a machine");
  await laid();
};

beforeEach(() => {
  jest.useFakeTimers();
  mockScan = undefined;
  AppState.currentState = "active";
  jest.spyOn(feel, "doneTap").mockImplementation(() => {});
  jest.mocked(useCameraPermissions).mockReturnValue([{ granted: true, status: "granted", canAskAgain: true } as never, ask as never, ask as never]);
  there = pairable();
});
afterEach(async () => {
  await act(async () => {
    mine.machines.close();
    mine.wire.close();
  });
  jest.clearAllMocks();
  jest.useRealTimers();
});

it("scans a code, says who answers, and pairs once told to", async () => {
  await show();
  await pairOpen();
  await see(CODE);
  says("Main PC");
  says("On the network, 10.0.0.2");
  says("It is that computer");
  expect(there.transport.certificate).not.toHaveBeenCalled();
  expect(there.transport.pair).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText("This phone is called"), "My phone");
  await press("Pair");
  await pass(500);
  expect(there.transport.pair).toHaveBeenCalledWith(expect.any(String), { origin: LAN, print: PRINT }, "K7QM-4XTB", "My phone");
  says("Main PC is paired");
  says("This phone does everything there that you can");
  // Learned as its line came up.
  expect(button("On the network, 10.0.0.2")).toBeSelected();
  expect(screen.getByLabelText("On your tailnet, pc.tail.ts.net")).toBeOnTheScreen();
  expect(screen.queryByText(/on its own network alone/)).toBeNull();
  await press("Done");
  await settle();
  expect(screen.queryByText("Main PC is paired")).toBeNull();
});

it("tells another code from a computer's, and reads on", async () => {
  await show();
  await pairOpen();
  await see("https://example.com");
  says("That is not a code of Filament’s");
  await see("http://127.0.0.1:20300/ui/pair.html#code=K7QM-4XTB");
  says("That code is for a browser on the computer itself");
  expect(there.transport.look).not.toHaveBeenCalled();
  await see(CODE);
  says("It is that computer");
});

it("asks again by the same code, once the phone may have joined the network", async () => {
  there.transport.look.mockRejectedValueOnce(fault("unreachable"));
  await show();
  await pairOpen();
  await see(CODE);
  says(/No answer at 10.0.0.2. Is this phone on the same network/);
  await see(CODE);
  expect(there.transport.look).toHaveBeenCalledTimes(1);
  await pass(4_000);
  await see(CODE);
  says("It is that computer");
});

it("has the person compare the certificate of a typed address, and pairs on their word", async () => {
  await show();
  await pairOpen();
  await press("Type it instead");
  expect(button("Next")).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText("Address or link"), "10.0.0.2:4888");
  await fireEvent.changeText(screen.getByLabelText("Code"), "k7qm4xtb");
  expect(screen.getByLabelText("Code").props.value).toBe("K7QM-4XTB");
  await press("Next");
  says("Is it really that computer?");
  expect(screen.getAllByText("AB:AB:AB:AB:AB:AB:AB:AB")).toHaveLength(4);
  await press("The same, pair");
  await pass(500);
  expect(there.transport.pair).toHaveBeenCalledWith(expect.any(String), { origin: LAN, print: PRINT }, "K7QM-4XTB", "Galaxy");
  says("Main PC is paired");
});

it("needs nothing compared where a pasted link names the certificate, or the tailnet's name proves it", async () => {
  await show();
  await pairOpen();
  await press("Type it instead");
  const address = screen.getByLabelText("Address or link");
  await fireEvent.changeText(address, "http://10.0.0.2:20300");
  says(/goes in the clear/);
  for (const link of [CODE, `${TAILNET}/ui/pair.html#code=K7QM-4XTB`]) {
    await fireEvent.changeText(screen.getByLabelText("Address or link"), link);
    await press("Next");
    says("It is that computer");
    await press("Cancel");
    await settle();
    await pairOpen();
    await press("Type it instead");
  }
  expect(there.transport.certificate).not.toHaveBeenCalled();
});

it("says why a code was refused, and asks for a new one", async () => {
  there.transport.pair.mockResolvedValueOnce({ machine: null, refused: reply({ error: "no" }, 403) });
  await show();
  await pairOpen();
  await see(CODE);
  await press("Pair");
  says("That code is wrong or has run out. Make a new one on Main PC.");
  await press("Scan a new code");
  await settle();
  await see(CODE.replace("K7QM", "ABCD"));
  await press("Pair");
  await pass(500);
  says("Main PC is paired");
});

it("has a refused code typed anew, its address kept", async () => {
  there.transport.pair.mockResolvedValueOnce({ machine: null, refused: reply({ error: "no" }, 403) });
  await show();
  await pairOpen();
  await press("Type it instead");
  await fireEvent.changeText(screen.getByLabelText("Address or link"), "10.0.0.2:4888");
  await fireEvent.changeText(screen.getByLabelText("Code"), "k7qm4xtb");
  await press("Next");
  await press("The same, pair");
  await press("Type a new code");
  expect(["Address or link", "Code"].map((name) => screen.getByLabelText(name).props.value)).toEqual(["10.0.0.2:4888", ""]);
  // A pasted link holds the spent code itself.
  await fireEvent.changeText(screen.getByLabelText("Address or link"), CODE);
  there.transport.pair.mockResolvedValueOnce({ machine: null, refused: reply({ error: "no" }, 403) });
  await press("Next");
  await press("Pair");
  await press("Type a new code");
  expect(["Address or link", "Code"].map((name) => screen.getByLabelText(name).props.value)).toEqual(["", ""]);
});

it("goes on with a pairing whose sheet was closed, and says how it ended", async () => {
  let end: (reply: Reply) => void;
  there.transport.pair.mockImplementationOnce(() => new Promise((done) => (end = (refused) => done({ machine: null, refused }))));
  await show();
  await pairOpen();
  await see(CODE);
  await press("Pair");
  await act(async () => sheets.close());
  await settle();
  expect(there.play.cancelled).toEqual([]);
  await act(async () => end(reply({}, 403)));
  await pass(50);
  says("Main PC is not paired");
});

it("asks for the camera once, and says where to allow it", async () => {
  jest.mocked(useCameraPermissions).mockReturnValue([{ granted: false, status: "undetermined", canAskAgain: true } as never, ask as never, ask as never]);
  await show();
  await pairOpen();
  expect(ask).toHaveBeenCalledTimes(1);
  await act(async () => sheets.close());
  await settle();
  jest.mocked(useCameraPermissions).mockReturnValue([{ granted: false, status: "denied", canAskAgain: false } as never, ask as never, ask as never]);
  const settings = jest.spyOn(Linking, "openSettings").mockResolvedValue();
  await pairOpen();
  says("Filament needs the camera to read the code.");
  await press("Open settings");
  expect([settings, ask].map((asked) => asked.mock.calls.length)).toEqual([1, 1]);
  await press("Type it instead");
  says("Type the code");
});

it("lists its machines with how they stand, and forgets one on a second word", async () => {
  there.book.all = [PC, { ...PC, id: "mac", name: "MacBook", locked: true }];
  there.book.says["/api/remote/link?firewall=0"] = { line: { address: "81.2.69.1", name: "home.example.net", port: 24518, print: PRINT } };
  await show();
  await machinesOpen();
  says("Connected on the network");
  says("This phone lost its key to it: pair again");
  await press("More about Main PC");
  await laid();
  says("Does everything there that you can");
  expect(screen.getByLabelText("From anywhere, Through your home's router")).toBeOnTheScreen();
  expect(screen.getByLabelText("From anywhere, home.example.net")).toBeOnTheScreen();
  await press("Forget it…");
  says("Forget Main PC?");
  expect(there.transport.forget).not.toHaveBeenCalled();
  await press("Forget it");
  await settle();
  says("Main PC is forgotten");
  expect(there.play.asked.map(({ path }) => path)).toContain("/api/remote/sign-out");
  expect(there.book.all.map(({ id }) => id)).toEqual(["mac"]);
});

it("says so when a machine lets the phone go", async () => {
  there.book.all = [PC];
  await show();
  there.play.answer = stranger;
  await act(async () => { await mine.wire.at("pc")!.request("/api/state"); });
  await pass(50);
  await laid();
  says("Main PC let this phone go");
  await press("Close");
  await settle();
  expect(screen.queryByText("Main PC let this phone go")).toBeNull();
});

/** The machine knows two more, and gets the phone a code at each; `deaf`: one that answers the phone nowhere. */
const knows = (deaf = "") => {
  Object.assign(there.book.says, {
    "/api/remote/me": { desk: ["feed", "marks-unread", "group-phones"], device: { id: "d1" } },
    "/api/group": { mark: "M", machines: [{ mark: "L", id: "Lap", name: "Laptop", role: "own" }, { mark: "S", id: "Srv", name: "Studio", role: "own" }, { mark: "R", id: "rent", name: "Rented", role: "rented" }, { mark: "B", id: "out", name: "Shut out", role: "own", blocked: true }] },
    "/api/group/machines/L/phone": { code: "AAAA-BBBB", ways: [{ url: "https://10.0.0.3:4888", fingerprint: PRINT.toUpperCase().match(/../g)!.join(":") }, { url: "https://10.9.9.9:4888", fingerprint: PRINT }] },
    "/api/group/machines/S/phone": { code: "CCCC-DDDD", ways: [{ url: "https://studio.tail.ts.net" }] },
  });
  const is: Record<string, [string, string]> = { [LAN]: ["PC", "Main PC"], "https://10.0.0.3:4888": ["Lap", "Laptop"], "https://10.9.9.9:4888": ["else", "Another"], "https://studio.tail.ts.net": ["Srv", "Studio"] };
  there.transport.look.mockImplementation((async (_id: string, { origin }: { origin: string }) => {
    const [id, name] = is[origin]!;
    if (name === deaf) throw fault("unreachable");
    return reply({ id, name, protocol: 1, protocolLowest: 1 });
  }) as never);
  there.transport.pair.mockImplementation(async (_id, { origin }) => {
    const [id, name] = is[origin]!;
    const machine = { ...PC, id: id.toLowerCase(), name, origins: [origin] };
    there.book.all = [...there.book.all.filter((one) => one.id !== machine.id), machine];
    return { machine, refused: null };
  });
};
const paired = async () => {
  await show();
  await pairOpen();
  await see(CODE);
  await fireEvent.changeText(screen.getByLabelText("This phone is called"), "My phone");
  await press("Pair");
  await pass(500);
};

it("offers the person's other machines once it is paired with one, and pairs with all of them on one yes", async () => {
  knows();
  await paired();
  says("Your other machines");
  expect(screen.queryByText("Rented")).toBeNull();
  expect(screen.queryByText("Shut out")).toBeNull();
  expect(there.transport.pair).toHaveBeenCalledTimes(1);
  await press("Pair all 2");
  await pass(500);
  expect(there.transport.pair.mock.calls.slice(1).map(([, ...rest]) => rest)).toEqual([
    [{ origin: "https://10.0.0.3:4888", print: PRINT }, "AAAA-BBBB", "My phone"],
    [{ origin: "https://studio.tail.ts.net", print: undefined }, "CCCC-DDDD", "My phone"],
  ]);
  expect(screen.getByLabelText("Laptop, Paired")).toBeOnTheScreen();
  expect(screen.getByLabelText("Studio, Paired")).toBeOnTheScreen();
  expect(button("Pair another")).toBeOnTheScreen();
});

it("pairs with the one that is pressed, and says which does not answer here", async () => {
  knows("Studio");
  await paired();
  await press(/^Laptop/);
  await pass(500);
  expect(screen.getByLabelText("Laptop, Paired")).toBeOnTheScreen();
  await press("Pair Studio");
  await pass(500);
  says(/Studio does not answer this phone here/);
  expect(there.transport.pair).toHaveBeenCalledTimes(2);
});
