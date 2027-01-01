// What a held row opens: the desktop's right-click menu, item for item (lib/chat-menu.js), its four most used on top.
import type { ProjectAt } from "../acts/acts";
import { projectMenuItems } from "../../../src/ui/harness/lib/bar-menus.js";
import { chatMenuItems } from "../../../src/ui/harness/lib/chat-menu.js";
import { movable, moveItems } from "../../../src/ui/harness/lib/project-move.js";
import { offWords } from "../../../src/ui/harness/lib/desk.js";
import type { IconName } from "../look/shapes";
import { MenuItems, MenuTop, type MenuItem } from "../parts/Menu";
import { useDesk, useLists, useView, type Acts } from "./desk";
import { isOpen } from "./lines";
import type { Chat, View } from "./types";

type Said = { type?: string; label: string; icon: IconName; desc?: string; disabled?: boolean; variant?: string; onClick: () => void };
type Told = Said & { short?: string };

/** The rest of the menu, in the design's order. A move's own items follow it, and what else the desktop has and is not named here stands before Delete. */
const MOVES = "";
const ORDER: readonly (readonly string[])[] = [
  ["Continue here…", "Bring back changes…", "Continue on another machine…", "Open the copy here", "Detach from its lead"],
  ["Fork…", "New child thread…", "Move to project…", MOVES, "Move to a worktree…", "Watch this chat…"],
  ["Copy path", "Copy chat path", "Copy session ID"],
];
const isMove = (label: string) => /^(Cancel move|Undo move|Move back to )/.test(label);
const SHORT: Record<string, string> = { "Rename…": "Rename", "Mark as unread": "Unread" };
const TOP = ["Pin", "Unpin", "Rename…", "Archive", "Unarchive", "Mark as unread"];
/** What the phone does by itself. */
const COPIES = ["Copy path", "Copy chat path", "Copy session ID"];
/** Only the title's menu has these, there as here. */
const TITLE_ONLY = ["Load into a new chat", "Reload session"];
const DELETE = "Delete chat…";

/** The menu of a chat: its top four, and the rest in groups. `silent`: its machine does nothing now. */
export function chatMenu(chat: Chat, acts: Acts, { title = false, silent = false } = {}) {
  const about = acts.about(chat);
  const ask = (what: string) => () => acts.ask(what, chat.key);
  const all: Told[] = chatMenuItems(
    { has: true, pinned: chat.pinned, archived: chat.archived, thread: chat.thread || about.led, live: chat.running, away: about.away, viewOnly: about.viewOnly },
    {
      pin: (on) => acts.pin(chat.key, on), rename: ask("rename"), archive: () => acts.archive(chat.key), unarchive: ask("unarchive"),
      markUnread: () => acts.unread(chat.key), detach: ask("detach"),
      header: { copyPath: ask("copy-path"), copyChatPath: ask("copy-chat-path"), copyId: ask("copy-id"), reload: ask("reload") },
      fork: ask("fork"), child: { why: about.noChild, run: ask("child") }, loadInto: ask("load-into"),
      moves: movable(about.row)
        ? moveItems(about.row, {
            back: () => about.targets.find((project) => project.id === about.row.previousProject),
            cancel: ask("move-cancel"),
            open: ({ target, undo } = {}) => acts.ask(undo ? "move-undo" : target ? "move-back" : "move-project", chat.key),
          })
        : [],
      worktree: ask("worktree"), moveOn: ask("move-on"), watch: { can: true, run: ask("watch") }, remove: ask("delete"),
    },
  ).filter((item: Said) => item.type !== "separator" && (title || !TITLE_ONLY.includes(item.label)))
    .map((item: Said) => (silent && !COPIES.includes(item.label) ? { ...item, disabled: true, desc: "" } : item));
  const top = all.filter((item) => TOP.includes(item.label)).map((item) => ({ ...item, label: SHORT[item.label] ?? item.label }));
  const known = new Set([...TOP, ...ORDER.flat(), DELETE]);
  const groups = [
    ...ORDER.map((group) => group.flatMap((label) => all.filter((item) => (label === MOVES ? isMove(item.label) : item.label === label)))),
    all.filter((item) => !known.has(item.label) && !isMove(item.label)),
    all.filter((item) => item.label === DELETE),
  ].filter((group) => group.length);
  return { top, groups };
}

const line = { type: "separator" } as const;
const asItem = ({ label, icon, desc, disabled, variant, onClick }: Said): MenuItem => ({ label, icon, desc, disabled, bad: variant === "destructive", onPress: onClick });

export function ChatMenu({ chat: key, title }: { chat: string; title?: boolean }) {
  const { acts } = useLists();
  const chat = useDesk((desk) => desk.chats[key] as Chat | undefined);
  const machine = useDesk((desk) => desk.machines?.find((one) => one.id === chat?.machine));
  // Deleted on its machine while the menu was open.
  if (!chat) return <MenuItems items={[{ type: "label", label: "This chat is gone" }]} />;
  const silent = !!machine?.away;
  const { top, groups } = chatMenu(chat, acts, { title, silent });
  return (
    <>
      {silent ? <MenuItems items={[{ type: "label", label: offWords({ name: machine.name, status: "offline" }) }]} /> : null}
      {top.length ? <MenuTop items={top.map(({ label, icon, disabled, onClick }) => ({ label, icon, disabled, onPress: onClick }))} /> : null}
      <MenuItems items={groups.flatMap((group, i) => [...(i ? [line] : []), ...group.map(asItem)])} />
    </>
  );
}

/** How the lists are grouped and sorted, and what they hold: the desktop's, item for item. */
export function FilterMenu() {
  const { view } = useLists();
  const { group, sort, nowTop, archived, agents, machine, ...now } = useView((all) => all);
  const machines = useDesk((desk) => desk.machines) ?? [];
  const projects = useDesk((desk) => desk.projects);
  const many = machines.length > 1;
  const head = (label: string): MenuItem => ({ type: "label", label });
  const one = (label: string, picked: boolean, set: Partial<View>, more: Pick<MenuItem & { type?: undefined }, "icon" | "tone"> | null = null): MenuItem => ({ label, picked, ...more, onPress: () => view.set(set) });
  const onOff = (label: string, on: boolean, set: Partial<View>): MenuItem => ({ label, on, onPress: () => view.set(set) });
  const folded = projects.some((project, i) => !isOpen(now, project.id, i));
  return (
    <MenuItems
      items={[
        head("Group by"),
        one("Project", group === "project" || (group === "machine" && !many), { group: "project" }),
        ...(many ? [one("Machine", group === "machine", { group: "machine" })] : []),
        one("Time", group === "time", { group: "time" }),
        line, head("Sort by"),
        one("Updated", sort === "updated", { sort: "updated" }),
        one("Created", sort === "created", { sort: "created" }),
        line,
        onOff("Now on top", nowTop, { nowTop: !nowTop }),
        onOff("Show archived", archived, { archived: !archived }),
        onOff("Rounds and agents", agents, { agents: !agents }),
        ...(many ? [
          line, head("Machines"),
          one("All machines", !machines.some((m) => m.id === machine), { machine: "" }),
          ...machines.map((m) => one(m.name, m.id === machine, { machine: m.id }, { icon: m.icon, tone: m.away ? undefined : m.tone })),
        ] : []),
        ...(projects.length ? [line, {
          label: folded ? "Expand all" : "Collapse all", icon: folded ? "maximize2" as const : "minimize2" as const,
          onPress: () => view.set((v) => ({ projects: { ...v.projects, ...Object.fromEntries(projects.map(({ id }) => [id, folded])) } })),
        }] : []),
      ]}
    />
  );
}

/** The menu of a project on one machine. `silent`: that one does nothing now. */
export function projectMenu(at: ProjectAt, acts: Acts, silent = false): MenuItem[] {
  const ask = (what: string) => () => acts.inProject(what, at);
  const back: MenuItem = { label: "Unarchive project", icon: "archive", onPress: ask("unarchive") };
  const theirs = projectMenuItems(at, {
    openSpace: ask("space"), makeSpace: ask("make-space"), bringBack: ask("bring-space"), places: ask("folders"), ...(at.cwd ? { copyPath: ask("copy-path") } : {}),
    deleteSpace: ask("delete-space"), archive: ask("archive"), remove: ask("delete"),
  }) as (Said | null)[];
  const all = theirs.flatMap((item) => (!item ? [] : item.type === "separator" ? [line] : [asItem(item)]));
  const items = at.viewOnly ? all.filter((item) => item.type === undefined && READS.includes(item.label))
    : at.archived ? [back, ...all.filter((item) => item.type === undefined && SHELVED.includes(item.label))]
    : [{ label: `New chat in ${at.name}`, icon: "messageCirclePlus" as const, onPress: ask("new-chat") }, ...all];
  const said = items.filter((item, i) => item !== line || (items[i - 1] !== line && items.slice(i).some((later) => later !== line)));
  return silent ? said.map((item) => (item.type || item.label === "Copy path" ? item : { ...item, disabled: true, desc: undefined })) : said;
}
/** What changes nothing. */
const READS = ["Open its Space", "Open its page", "Folders and worktrees…", "Copy path"];
/** What an archived one has of them, beside the way back. */
const SHELVED = ["Copy path", "Delete project"];

export function ProjectMenu({ project }: { project: string }) {
  const { acts } = useLists();
  const machines = useDesk((desk) => desk.machines);
  const all = acts.projects(project);
  if (!all.length) return <MenuItems items={[{ type: "label", label: "This project is gone" }]} />;
  // Each machine that has it has its own: a path, a Space, chats to archive.
  return (
    <MenuItems
      items={all.flatMap((at, i) => {
        const machine = machines?.find((one) => one.id === at.machine);
        const label = machine?.away ? offWords({ name: at.on, status: "offline" }) : all.length > 1 ? `On ${at.on}` : "";
        return [...(i ? [line] : []), ...(label ? [{ type: "label" as const, label }] : []), ...projectMenu(at, acts, machine?.away)];
      })}
    />
  );
}
