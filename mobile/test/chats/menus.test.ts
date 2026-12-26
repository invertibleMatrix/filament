import { chatMenuItems } from "../../../src/ui/harness/lib/chat-menu.js";
import { chatMenu } from "../../src/chats/menus";
import type { Acts } from "../../src/chats/desk";
import { sampleDesk } from "../../src/sample/desk";

const { chats } = sampleDesk(Date.now(), 0);
const acts = { pin: jest.fn(), archive: jest.fn(), unread: jest.fn(), clearDone: jest.fn(), ask: jest.fn() } satisfies Acts;
const labels = (menu: ReturnType<typeof chatMenu>) => [menu.top.map((x) => x.label), ...menu.groups.map((group) => group.map((x) => x.label))];

it("opens the desktop's right-click menu with its four most used on top", () => {
  expect(labels(chatMenu(chats.cache, false, acts))).toEqual([
    ["Pin", "Rename", "Archive", "Unread"],
    ["Continue on another machine…"],
    ["Fork…", "New child thread…", "Move to project…", "Move to a worktree…", "Watch this chat…"],
    ["Copy path", "Copy chat path", "Copy session ID"],
    ["Delete chat…"],
  ]);
  expect(labels(chatMenu(chats.price, true, acts))[1]).toEqual(["Continue on another machine…", "Detach from its lead"]);
  expect(chatMenu(chats.price, true, acts).top[0].label).toBe("Unpin");
});

it("leaves none of the desktop's items out of the title's menu", () => {
  const theirs = chatMenuItems(
    { has: true, pinned: false, archived: false, thread: true, live: true, viewOnly: false },
    { pin() {}, rename() {}, archive() {}, unarchive() {}, header: { copyPath() {}, copyChatPath() {}, copyId() {}, reload() {} } },
  ).filter((item) => item.type !== "separator").length;
  expect(labels(chatMenu({ ...chats.price, running: true }, false, acts, true)).flat()).toHaveLength(theirs);
});

it("does what it says to the chat it was opened for, and stands off where the desktop does", () => {
  const menu = chatMenu({ ...chats.price, running: true }, false, acts);
  menu.top.forEach((item) => item.onClick());
  expect(acts.pin).toHaveBeenCalledWith("price", true);
  expect(acts.archive).toHaveBeenCalledWith("price");
  expect(acts.unread).toHaveBeenCalledWith("price");
  expect(acts.ask).toHaveBeenCalledWith("rename", "price");
  const off = menu.groups.flat().filter((item) => item.disabled).map((item) => [item.label, item.desc]);
  expect(off).toEqual([
    ["Continue on another machine…", "it goes with its lead: detach it to move it alone"],
    ["Move to a worktree…", "not while a turn runs"],
  ]);
});
