// A file handed to the person: the phone's own sheet on an iPhone, their Downloads first on Android.
const mockSheet = jest.fn(async (_: object) => {});
const mockHands = { keepFile: jest.fn(async (_: string): Promise<string | null> => "content://downloads/7"), sendFile: jest.fn(async () => {}) };
let mockAndroid = false;
const mockFiles = new Map<string, string>();
jest.mock("react-native", () => ({ Share: { share: (what: object) => mockSheet(what) } }));
jest.mock("../../../modules/filament-transport", () => ({ get hands() { return mockAndroid ? mockHands : null; } }));
jest.mock("expo-file-system", () => {
  const at = (parts: any[]) => parts.map((part) => part.uri ?? part).join("/");
  return {
    Paths: { cache: { uri: "file:///cache" } },
    Directory: class { uri: string; exists = false; constructor(...parts: any[]) { this.uri = at(parts); } create() {} delete() { for (const name of mockFiles.keys()) if (name.startsWith(this.uri)) mockFiles.delete(name); } },
    File: class {
      uri: string;
      constructor(...parts: any[]) { this.uri = at(parts); }
      get name() { return this.uri.split("/").pop(); }
      get contentUri() { return this.uri.replace("file://", "content://app"); }
      write(text: string) { mockFiles.set(this.uri, text); }
      async move(to: { uri: string }) { mockFiles.set(to.uri, mockFiles.get(this.uri)!); mockFiles.delete(this.uri); }
    },
  };
});
import { share } from "../../../src/panes/artifact/share";

beforeEach(() => { jest.clearAllMocks(); mockFiles.clear(); });

it("is the iPhone's own sheet's, and goes once that does", async () => {
  mockAndroid = false;
  const say = jest.fn();
  mockFiles.set("file:///made/a.csv", "1,2");
  await share({ uri: "file:///made/a.csv" }, say);
  expect(mockSheet).toHaveBeenCalledWith({ url: expect.stringMatching(/\/shared\/\d+\/a\.csv$/) });
  expect([mockFiles.size, say.mock.calls.length]).toEqual([0, 0]);
});

it("is put in the Downloads on Android, and sent on from the line that says so", async () => {
  mockAndroid = true;
  const say = jest.fn();
  await share({ text: "<svg/>", name: "curve.svg" }, say);
  expect([mockHands.keepFile.mock.calls[0]![0], mockSheet.mock.calls.length, mockFiles.size]).toEqual([expect.stringMatching(/curve\.svg$/), 0, 0]);
  expect(say).toHaveBeenCalledWith("Saved to your Downloads", expect.any(Function), "Share");
  say.mock.calls[0]![1]();
  expect(mockHands.sendFile).toHaveBeenCalledWith("content://downloads/7", "curve.svg");
  mockHands.sendFile.mockRejectedValueOnce(new Error("no app"));
  say.mock.calls[0]![1]();
  await new Promise((done) => setTimeout(done));
  expect(say).toHaveBeenLastCalledWith("It could not be handed over");
});

it("is sent at once from an older Android, whose Downloads no app may write in, and stays for who was given it", async () => {
  mockAndroid = true;
  mockHands.keepFile.mockResolvedValueOnce(null);
  const say = jest.fn();
  await share({ text: "x", name: "a.txt" }, say);
  expect(mockHands.sendFile).toHaveBeenCalledWith(expect.stringMatching(/^content:\/\/app.*a\.txt$/), "a.txt");
  expect([mockFiles.size, say.mock.calls.length]).toEqual([1, 0]);
});
