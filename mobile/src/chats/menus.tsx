// What a held row opens: the desktop's right-click menu, item for item (lib/chat-menu.js), its four most used on top.
import { chatMenuItems } from "../../../src/ui/harness/lib/chat-menu.js";
import type { IconName } from "../look/shapes";
import { MenuItems, MenuTop, type MenuItem } from "../parts/Menu";
import { useDesk, useLists, type Acts } from "./desk";
import type { Chat } from "./types";

type Said = { type?: string; label: string; icon: IconName; desc?: string; disabled?: boolean; variant?: string; onClick: () => void };
type Told = Said & { short?: string };

/** The rest of the menu, in the design's order. What the desktop has and is not named here stands before Delete. */
const ORDER: readonly (readonly string[])[] = [
  ["Continue here…", "Bring back changes…", "Continue on another machine…", "Open the copy here", "Detach from its lead"],
  ["Fork…", "New child thread…", "Move to project…", "Move to a worktree…", "Watch this chat…"],
  ["Copy path", "Copy chat path", "Copy session ID"],
];
const SHORT: Record<string, string> = { "Rename…": "Rename", "Mark as unread": "Unread" };
const TOP = ["Pin", "Unpin", "Rename…", "Archive", "Unarchive", "Mark as unread"];
/** Only the title's menu has these, there as here. */
const TITLE_ONLY = ["Load into a new chat", "Reload session"];
const DELETE = "Delete chat…";

/** The menu of a chat: its top four, and the rest in groups. */
export function chatMenu(chat: Chat, pinned: boolean, acts: Acts, title = false) {
  const ask = (what: string) => () => acts.ask(what, chat.key);
  const all: Told[] = chatMenuItems(
    { has: true, pinned, archived: false, thread: !!chat.lead, live: !!chat.running, viewOnly: false },
    {
      pin: (on) => acts.pin(chat.key, on), rename: ask("rename"), archive: () => acts.archive(chat.key), unarchive: ask("unarchive"),
      markUnread: () => acts.unread(chat.key), detach: ask("detach"),
      header: { copyPath: ask("copy-path"), copyChatPath: ask("copy-chat-path"), copyId: ask("copy-id"), reload: ask("reload") },
      fork: ask("fork"), child: { why: null, run: ask("child") }, loadInto: ask("load-into"),
      moves: [{ label: "Move to project…", icon: "folder", onClick: ask("move-project") }],
      worktree: ask("worktree"), moveOn: ask("move-on"), watch: { can: true, run: ask("watch") }, remove: ask("delete"),
    },
  ).filter((item: Said) => item.type !== "separator" && (title || !TITLE_ONLY.includes(item.label)));
  const top = all.filter((item) => TOP.includes(item.label)).map((item) => ({ ...item, label: SHORT[item.label] ?? item.label }));
  const known = new Set([...TOP, ...ORDER.flat(), DELETE]);
  const groups = [
    ...ORDER.map((group) => group.flatMap((label) => all.filter((item) => item.label === label))),
    all.filter((item) => !known.has(item.label)),
    all.filter((item) => item.label === DELETE),
  ].filter((group) => group.length);
  return { top, groups };
}

const line = { type: "separator" } as const;
const asItem = ({ label, icon, desc, disabled, variant, onClick }: Said): MenuItem => ({ label, icon, desc, disabled, bad: variant === "destructive", onPress: onClick });

export function ChatMenu({ chat: key, title }: { chat: string; title?: boolean }) {
  const { acts } = useLists();
  const chat = useDesk((desk) => desk.chats[key] as Chat | undefined);
  const pinned = useDesk((desk) => desk.pinned.includes(key));
  // Deleted on its machine while the menu was open.
  if (!chat) return <MenuItems items={[{ type: "label", label: "This chat is gone" }]} />;
  const { top, groups } = chatMenu(chat, pinned, acts, title);
  return (
    <>
      <MenuTop items={top.map(({ label, icon, disabled, onClick }) => ({ label, icon, disabled, onPress: onClick }))} />
      <MenuItems items={groups.flatMap((group, i) => [...(i ? [line] : []), ...group.map(asItem)])} />
    </>
  );
}

export function ProjectMenu({ project: id }: { project: string }) {
  const { acts } = useLists();
  const name = useDesk((desk) => desk.projects.find((p) => p.id === id)?.name ?? id);
  const ask = (what: string) => () => acts.ask(what, id);
  return (
    <MenuItems
      items={[
        { label: "Open its Space", icon: "squareKanban", onPress: ask("space") },
        { label: `New chat in ${name}`, icon: "messageCirclePlus", onPress: ask("new-chat") },
        { label: "Folders and worktrees…", icon: "gitFork", onPress: ask("folders") },
        { label: "Copy path", icon: "copy", onPress: ask("copy-path") },
        line,
        { label: "Archive project", icon: "archive", onPress: ask("archive-project") },
        { label: "Delete project", icon: "trash2", bad: true, onPress: ask("delete-project") },
      ]}
    />
  );
}
