// A message that was sent into a turn's work: what the person can still do with it, and that its words are never lost.
import { screen } from "@testing-library/react-native";
import { Refused } from "../../src/acts/send";
import { Steer } from "../../src/chat/Message";
import type { RowOf } from "../../src/chat/rows";
import { press, settle, toast } from "../asks/there";
import { draw } from "./drawn";
import { call, KEY, logOf, sends, there, turn, type Event } from "./there";

let to: ReturnType<typeof sends>;
const write = jest.fn();
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_600_000 });
  write.mockClear();
});
afterEach(() => {
  to.box.close();
  jest.useRealTimers();
});

/** The note as the run's log leaves it, in a turn that is over or runs. */
async function show(more: Event[], { waits }: { waits?: true } = {}) {
  const made = there({ turns: [turn(1)], logs: { 1: logOf([[...call("a", "Bash"), { type: "steer", id: "s1", kind: "note", text: "And the claws", at: 1 }, ...more]]) } });
  made.chats.show(KEY);
  await settle();
  made.chat.near(made.chat.now.get().turns);
  await settle();
  const row = made.chat.rows.get().find((one): one is RowOf<"steer"> => one.kind === "steer")!;
  to = sends(made);
  await draw(<Steer row={waits ? { ...row, said: { ...row.said, waits } } : row} />, to.mine, { chat: made.chat, write });
}

it("can be written again where nobody can say that it came to its agent", async () => {
  await show([{ type: "steer-target", ids: ["s1"], destination: { id: "codex", name: "Codex" } }, { type: "steer-return", ids: ["s1"], uncertain: true }]);
  expect(screen.getByText("Delivery to Codex unconfirmed. Check before resending.")).toBeTruthy();
  await press(screen, "Write it again");
  expect(write).toHaveBeenCalledWith("And the claws");
  expect(to.did()).toEqual([]);
});

it("offers nothing for one that its agent read", async () => {
  await show([{ type: "steer-read", ids: ["s1"] }]);
  expect(screen.queryByRole("button", { name: /Write|Edit|Delete/ })).toBeNull();
});

it("keeps its words where nobody can say that it was taken back", async () => {
  await show([], { waits: true });
  to.says["/steer/s1"] = new Refused("Main PC was lost before it answered.", 0, null, "cut");
  await press(screen, "Edit");
  expect(write).toHaveBeenCalledWith("And the claws");
  expect(toast()!.getByText("Main PC was lost before it answered.")).toBeTruthy();
});

it("leaves it to its agent where that has it already", async () => {
  await show([], { waits: true });
  to.says["/steer/s1"] = new Refused("Claude Code has it already: it goes in at its next step", 409);
  await press(screen, "Edit");
  expect(write).not.toHaveBeenCalled();
  expect(toast()!.getByText(/has it already/)).toBeTruthy();
});
