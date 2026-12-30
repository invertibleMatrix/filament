// @ts-check
// A project's menu in the left bar, item by item: which it has, and their words. Each side does an item its own way, and
// leaves out the ones it cannot do. A chat's is lib/chat-menu.js.

/**
 * What a project's items do. One left out has no item.
 * @typedef {{ openSpace?: () => void, makeSpace?: () => void, bringBack?: () => void, places?: () => void, copyPath?: () => void,
 *   deleteSpace?: () => void, archive: () => void, remove: () => void }} ProjectActs
 */

/**
 * A project's menu: its Space — Open, or where it has none (10-29: none until the person makes one) Open its page, where
 * the first thing added makes it (by need, 11-12), Make a Space and Bring back; Delete Space… where it has one —, its
 * folders and worktrees, its path, Archive and Delete.
 * @param {{ real: boolean, space: boolean, back: boolean }} p  `real`: a project's, not the chats of none; `space`: it has a Space;
 *   `back`: its deleted one waits to be brought back @param {ProjectActs} a @returns {any[]}
 */
export function projectMenuItems({ real, space, back }, a) {
  const none = real && !space;
  return [
    space && a.openSpace ? { label: "Open its Space", icon: "squareKanban", onClick: a.openSpace } : null,
    // Its page, with no Space: its lanes and folders, and where a Space is made by adding to it — or, while its
    // deleted one waits, brought back.
    none && a.openSpace ? { label: "Open its page", icon: "folder", desc: back ? "Its lanes and folders, and its deleted Space, to bring back or make anew" : "Its lanes and folders; the first thing you add there makes its Space", onClick: a.openSpace } : null,
    // What a Space is, where it is made (the Designer's walk of 10-29).
    none && a.makeSpace ? { label: "Make a Space", icon: "squareKanban", desc: "A board of tasks, What happened, and the apps its chats make: every chat in it can see and change it", onClick: a.makeSpace } : null,
    none && back && a.bringBack ? { label: "Bring back its Space", icon: "rotateCcw", onClick: a.bringBack } : null,
    real && a.places ? { label: "Folders and worktrees…", icon: "gitFork", onClick: a.places } : null,
    a.copyPath ? { label: "Copy path", icon: "copy", onClick: a.copyPath } : null,
    { type: "separator" },
    space && a.deleteSpace ? { label: "Delete Space…", icon: "trash2", variant: "destructive", onClick: a.deleteSpace } : null,
    // Archive hides the project from the tree and keeps everything; Delete is the destructive second step. Archived,
    // nothing in it runs by itself (r-itself, 11-12): its chats take no turn Filament starts, its Space's routines
    // and watchers stand still, until Unarchive in Settings › Archived.
    real ? { label: "Archive project", icon: "archive", onClick: a.archive } : null,
    real ? { label: "Delete project", icon: "trash2", variant: "destructive", onClick: a.remove } : { type: "separator" },
  ];
}

/** `on`, here and below: the machine that has the project; "" for this computer. @param {string} [on] */
export const projectArchivedWords = (on = "") => `Project archived${on && ` on ${on}`}: its chats stay in the archive, and nothing in it runs by itself until you bring it back`;
/**
 * What goes with a project deleted, its Space said before the press (HarnessV4_SpacesPlugins_Plan A5): nothing when nobody used it.
 * @param {{ words?: string, kept?: string } | null} goes  `GET /space/:project/goes`'s @param {string} [on]
 */
export const deleteProjectWords = (goes, on = "") =>
  [on && `It is on ${on}.`, "Every session under it, their turns, learned items and its dossier go with it.", goes?.words, "The folder and its files stay.", goes?.kept, "This cannot be undone."].filter(Boolean).join(" ");
/** …and with its Space deleted alone. @param {{ words?: string } | null} goes @param {string} [on] */
export const deleteSpaceWords = (goes, on = "") =>
  [
    on && `It is on ${on}.`,
    String(goes?.words || "").replace(/^Its Space goes too: /, "It holds "),
    "Its routines and kept dashboards stop, a button running in one too; the project and its chats stay, and its chats have no space tool from their next message.",
    "Bring it back as it was from the project's menu, for 30 days.",
  ].filter(Boolean).join(" ");
/** @param {string} name */
export const spaceDeletedWords = (name) => `${name}'s Space is deleted: Bring back has it for 30 days, in the project's menu`;
/** @param {string} name @param {number} tasks  those its old board brought */
export const spaceMadeWords = (name, tasks) => (tasks ? `${name}'s Space is made: ${tasks} task${tasks === 1 ? "" : "s"} came back from its old board` : `${name}'s Space is made`);
