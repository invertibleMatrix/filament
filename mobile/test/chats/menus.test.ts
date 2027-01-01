import { chatMenuItems } from "../../../src/ui/harness/lib/chat-menu.js";
import type { ProjectAt } from "../../src/acts/acts";
import { chatMenu, projectMenu } from "../../src/chats/menus";
import type { Chat } from "../../src/chats/types";
import { ABOUT, fakeActs } from "./given";

const chat: Chat = { key: "m:pc/chat:price", machine: "pc", chain: "price", agent: null, title: "Pricing page copy", project: "filament", on: {}, at: 1, running: false, where: "", apart: null, from: "", runs: null, standsFor: "", thread: false, lead: "", pinned: false, archived: false, inside: "" };
const thread = { ...chat, thread: true };
const acts = fakeActs();
const labels = (menu: ReturnType<typeof chatMenu>) => [menu.top.map((x) => x.label), ...menu.groups.map((group) => group.map((x) => x.label))];

it("opens the desktop's right-click menu with its four most used on top", () => {
  expect(labels(chatMenu(chat, acts))).toEqual([
    ["Pin", "Rename", "Archive", "Unread"],
    ["Continue on another machine…"],
    ["Fork…", "New child thread…", "Move to project…", "Move to a worktree…", "Watch this chat…"],
    ["Copy path", "Copy chat path", "Copy session ID"],
    ["Delete chat…"],
  ]);
  expect(labels(chatMenu({ ...thread, pinned: true }, acts))[1]).toEqual(["Continue on another machine…", "Detach from its lead"]);
  expect(chatMenu({ ...thread, pinned: true }, acts).top[0].label).toBe("Unpin");
});

it("leaves none of the desktop's items out of the title's menu", () => {
  const theirs = chatMenuItems(
    { has: true, pinned: false, archived: false, thread: true, live: true, viewOnly: false },
    { pin() {}, rename() {}, archive() {}, unarchive() {}, header: { copyPath() {}, copyChatPath() {}, copyId() {}, reload() {} } },
  ).filter((item) => item.type !== "separator").length;
  expect(labels(chatMenu({ ...thread, running: true }, acts, { title: true })).flat()).toHaveLength(theirs);
});

it("does what it says to the chat it was opened for, and stands off where the desktop does", () => {
  const menu = chatMenu({ ...thread, running: true }, acts);
  menu.top.forEach((item) => item.onClick());
  expect(acts.pin).toHaveBeenCalledWith(chat.key, true);
  expect(acts.archive).toHaveBeenCalledWith(chat.key);
  expect(acts.unread).toHaveBeenCalledWith(chat.key);
  expect(acts.ask).toHaveBeenCalledWith("rename", chat.key);
  const off = menu.groups.flat().filter((item) => item.disabled).map((item) => [item.label, item.desc]);
  expect(off).toEqual([
    ["Continue on another machine…", "it goes with its lead: detach it to move it alone"],
    ["Move to a worktree…", "not while a turn runs"],
  ]);
});

it("goes by what the chat's machine lets the phone do", () => {
  const off = (more: Partial<typeof ABOUT>, o?: Parameters<typeof chatMenu>[2]) => {
    acts.about.mockReturnValueOnce({ ...ABOUT, ...more });
    const { top, groups } = chatMenu(chat, acts, o);
    return [...top, ...groups.flat()].filter((item) => item.disabled).map((item) => item.label);
  };
  expect(off({})).toEqual([]);
  expect(off({ noChild: "threads go 2 levels deep" })).toEqual(["New child thread…"]);
  // It went on on a machine this phone has not: the copy's row can be seen to, the chat cannot.
  expect(off({ away: "studio" })).toEqual(["Rename", "Unread", "Continue on another machine…", "Move to a worktree…"]);
  acts.about.mockReturnValueOnce({ ...ABOUT, viewOnly: true });
  expect(labels(chatMenu(chat, acts))).toEqual([[], ["Copy path", "Copy chat path", "Copy session ID"]]);
  // Its machine does not answer: what the phone does alone is left.
  const { top, groups } = chatMenu(chat, acts, { silent: true });
  expect([...top, ...groups.flat()].filter((item) => !item.disabled).map((item) => item.label)).toEqual(["Copy path", "Copy chat path", "Copy session ID"]);
});

it("gives a project the desktop's menu, by whether it has a Space and what the phone may do", () => {
  const at: ProjectAt = { machine: "pc", on: "PC", project: "p", name: "filament", cwd: "C:/work", real: true, archived: false, space: false, back: false, viewOnly: false };
  const said = (o: Partial<ProjectAt>, silent = false) => projectMenu({ ...at, ...o }, acts, silent).map((item) => (item.type === "separator" ? "—" : item.type ? item.label : `${item.label}${item.disabled ? " (off)" : ""}`));
  expect(said({ space: true })).toEqual(["New chat in filament", "Open its Space", "Folders and worktrees…", "Copy path", "—", "Delete Space…", "Archive project", "Delete project"]);
  expect(said({ back: true })).toEqual(["New chat in filament", "Open its page", "Make a Space", "Bring back its Space", "Folders and worktrees…", "Copy path", "—", "Archive project", "Delete project"]);
  // The chats of no project have no Space, and nothing to archive.
  expect(said({ real: false })).toEqual(["New chat in filament", "Copy path"]);
  expect(said({ viewOnly: true, space: true })).toEqual(["Open its Space", "Folders and worktrees…", "Copy path"]);
  expect(said({ archived: true, space: true })).toEqual(["Unarchive project", "Copy path", "Delete project"]);
  expect(said({ archived: true, viewOnly: true })).toEqual(["Open its page", "Folders and worktrees…", "Copy path"]);
  expect(said({}, true).filter((label) => !label.endsWith("(off)"))).toEqual(["Copy path", "—"]);
  const [, open] = projectMenu({ ...at, space: true }, acts);
  if (open && !open.type) open.onPress();
  expect(acts.inProject).toHaveBeenCalledWith("space", { ...at, space: true });
});
