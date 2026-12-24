// @ts-check
// The sidebar and chat title share an order. Only the title menu offers copy, load and reload.
import { WORDS } from "./words.js";

/**
 * The chat the menu is for.
 * @typedef {object} MenuChat
 * @property {boolean} has  it has a session (an unborn chat's menu is all off but its folder's path)
 * @property {boolean} pinned
 * @property {boolean} archived
 * @property {boolean} thread  a thread of another chat (core/threads.js): it can be detached from its lead
 * @property {boolean} live  a turn of it runs
 * @property {string} [away]  the machine it continues on, or is on its way to; none where it is this one's
 * @property {string} [at]  the machine whose page draws the menu, where the person sits at another
 * @property {boolean} viewOnly  a view-only device's page, which writes nothing: its paths and ids to copy, and Reload
 */

/**
 * What each item does, as the side that draws the menu does it. One the side cannot do here is left out of the list
 * `missing` says, and stands off with its why.
 * @typedef {object} MenuActs
 * @property {(pinned: boolean) => void} pin
 * @property {() => void} rename
 * @property {() => void} archive
 * @property {() => void} unarchive
 * @property {() => void} [markUnread]
 * @property {() => void} [detach]
 * @property {{ copyPath: () => void, copyChatPath: () => void, copyId: () => void, reload: () => void }} [header]
 * @property {() => void} fork
 * @property {{ why: string | null, run: () => void }} [child]  New child thread…: why it makes none here, or null
 * @property {() => void} [loadInto]
 * @property {any[]} [moves]  Move to project… and its Undo (move-project.js `items`)
 * @property {((folder: string) => void) | null} [moveTo]  its preview for one folder, the place card's; null where no move takes the chat
 * @property {() => void} [worktree]
 * @property {() => void} [moveOn]  Continue on another machine… (move-on-sheet.js)
 * @property {() => void} [comeHere]  Continue here…, on another machine's page shown beside this computer's list
 * @property {{ here: (() => void) | null, bring: (() => void) | null, copy?: () => void }} [elsewhere]  for a chat another machine has: Continue here…, Bring back changes…, and its copy here opened; null while a move is under way
 * @property {{ can: true | "project" | "make" | "deleted", run: () => void }} [watch]
 * @property {{ n: number, show: () => void }} [hidden]  the agents' cards hidden in the chat (E37)
 * @property {() => void} [remove]
 */

/** Why an item the side cannot do here stands off. */
const NOT_LISTED = "once the left bar lists this chat";

/**
 * Watch this chat…: the ask for a watcher of it put in its box, for the person to send — the chat's own agent proposes
 * the watcher, which lives in its project's Space. In a project with none yet the press makes it first, and says so (by
 * need, 11-12); a chat of no project says why not, and so does one whose project's deleted Space waits: a Space made then
 * would stand in Bring back's way.
 * @param {MenuChat} c @param {MenuActs["watch"]} w
 */
function watchItem(c, w) {
  const can = w?.can || "project";
  return {
    label: "Watch this chat…", icon: "eye", disabled: !c.has || (can !== true && can !== "make") || !w,
    desc: !c.has ? ""
      : can === true ? "Drafts a request for you to send. You decide whether to enable the watcher."
      : can === "make" ? "Creates a Space and drafts a watcher request for you to send."
      : can === "deleted" ? "Restore or create a Space from the project menu first."
      : "Move this chat to a project first.",
    onClick: () => w?.run(),
  };
}

/**
 * Move to a worktree…: the menu's, and the header's place card's. @param {boolean} has @param {boolean} live
 * @param {(() => void) | undefined} act
 */
export const worktreeItem = (has, live, act) => ({
  label: "Move to a worktree…", icon: "gitFork", disabled: !has || live || !act,
  desc: live ? "not while a turn runs" : "this chat and its own uncommitted files", onClick: () => act?.(),
});

/**
 * The chat's menu items, in one order wherever it opens: what the chat is (Pin, Rename…, Archive, Mark as unread,
 * Detach), its paths to copy, what makes or moves a chat (Fork…, New child thread…, Load into a new chat, Move to
 * project…, Move to a worktree…, Continue on another machine…, Watch this chat…, Reload session, the hidden cards), and
 * Delete chat… last.
 * @param {MenuChat} c @param {MenuActs} a @returns {any[]}
 */
export function chatMenuItems(c, a) {
  const { header, elsewhere } = a;
  const copies = header ? [
    { label: "Copy path", icon: "copy", onClick: header.copyPath },
    { label: WORDS.copyChatPath, icon: "copy", disabled: !c.has, onClick: header.copyChatPath },
    { label: "Copy session ID", icon: "copy", disabled: !c.has, onClick: header.copyId },
    { type: "separator" },
  ] : [];
  const reload = header ? [{ label: "Reload session", icon: "refreshCw", disabled: !c.has, onClick: header.reload }] : [];
  if (c.viewOnly) return [...copies, ...reload];
  /** An item the side does with `act`, off where it has none. @param {object} item @param {(() => void) | undefined} act */
  const by = (item, act) => (act ? { ...item, disabled: !c.has, onClick: act } : { ...item, disabled: true, desc: c.has ? NOT_LISTED : "" });
  const watch = watchItem(c, a.watch);
  /** An item another machine's chat takes there alone. @param {object} item @param {string} what */
  const there = (item, what) => (c.away ? { ...item, disabled: true, desc: `it is ${c.away}'s: ${what} it there` } : item);
  // A thread goes where its lead goes: alone, it is detached first.
  const moveOn = c.away && elsewhere
    ? [
        { label: c.at ? `Continue on ${c.at}…` : "Continue here…", icon: "laptop", disabled: c.thread || !elsewhere.here, desc: c.thread ? "it comes with its lead" : `the chat comes back from ${c.away}, with what changed in its project there`, onClick: () => elsewhere.here?.() },
        { label: "Bring back changes…", icon: "download", disabled: !elsewhere.bring, desc: `see what changed in the project on ${c.away}, and bring it into the one here`, onClick: () => elsewhere.bring?.() },
        ...(elsewhere.copy ? [{ label: "Open the copy here", icon: "eye", desc: `read only, as it was when it went to ${c.away}`, onClick: elsewhere.copy }] : []),
      ]
    : [
        ...(a.comeHere && !c.away ? [{ label: "Continue here…", icon: "laptop", disabled: !c.has || c.thread, desc: c.thread ? "it comes with its lead" : "the chat goes on on the computer you sit at, with a copy of its project", onClick: a.comeHere }] : []),
        { label: "Continue on another machine…", icon: "laptop", disabled: !c.has || !!c.away || c.thread || !a.moveOn, desc: c.away ? `it is ${c.away}'s: move it on from there` : c.thread ? "it goes with its lead: detach it to move it alone" : "the chat goes on there, with a copy of its project", onClick: () => a.moveOn?.() },
      ];
  const items = [
    { label: c.pinned ? "Unpin" : "Pin", icon: "pin", disabled: !c.has, onClick: () => a.pin(!c.pinned) },
    there({ label: "Rename…", icon: "pencil", disabled: !c.has, onClick: () => a.rename() }, "rename"),
    c.archived
      ? { label: "Unarchive", icon: "archive", disabled: !c.has, onClick: () => a.unarchive() }
      : { label: "Archive", icon: "archive", disabled: !c.has, onClick: () => a.archive() },
    // Unread, it waits under Now's Done until it is opened.
    there(by({ label: "Mark as unread", icon: "circle" }, a.markUnread), "mark"),
    // A thread becomes a chat of its own (the owner's design of 11-30, screen 8): letters with its lead stop.
    ...(c.thread ? [by({ label: "Detach from its lead", icon: "unlink" }, a.detach)] : []),
    { type: "separator" },
    ...copies,
    { label: "Fork…", icon: "trending", disabled: !c.has, desc: "a second chat from a turn; this one stays", onClick: () => a.fork() },
    // The owner's of 12-19: an empty thread of this chat, in its folder; the person writes its first message.
    a.child
      ? { label: "New child thread…", icon: "plus", disabled: !c.has || !!a.child.why, desc: a.child.why || "an empty thread of this chat, in its folder; you write its first message", onClick: () => a.child?.run() }
      : by({ label: "New child thread…", icon: "plus" }, undefined),
    // The older "continue": a fresh chat that receives this session as memory material on its first request.
    ...(header ? [by({ label: "Load into a new chat", icon: "messageCirclePlus" }, a.loadInto)] : []),
    ...(a.moves ?? [{ label: "Move to project…", icon: "folder", disabled: true, desc: c.has ? NOT_LISTED : "" }]),
    there(worktreeItem(c.has, c.live, a.worktree), "move"),
    ...moveOn,
    watch,
    ...reload,
    ...(c.has && a.hidden?.n
      ? [{ label: `Show ${a.hidden.n} hidden agent card${a.hidden.n === 1 ? "" : "s"}`, icon: "eye", desc: "the cards you hid come back where they were", onClick: () => a.hidden?.show() }]
      : []),
    { type: "separator" },
    { ...by({ label: "Delete chat…", icon: "trash2" }, a.remove), variant: "destructive" },
  ];
  if (header) return items;
  // Keep reasons for disabled actions and the warning that Watch will create a Space.
  return items.map((item) => !item.desc || item.disabled || (item === watch && a.watch?.can === "make") ? item : { ...item, desc: "" });
}

/** What a move's card offers, as a menu says it. */
const COMING = Object.freeze({ cancel: { label: "Cancel coming here", icon: "x" }, again: { label: "Try again", icon: "refreshCw" }, dismiss: { label: "Dismiss", icon: "x" } });

/**
 * The menu of another machine's chat this computer has nothing of: Continue here…, or what the move it comes by asks.
 * @param {{ machine: string, away: string, thread: boolean, silent: string, card: { words: string, acts: ("cancel" | "again" | "dismiss")[] } | null, pressed: boolean }} c
 *   `machine`: its name; `away`: the one it moved on to from there; `silent`: why that machine is not asked now, "" where it can be;
 *   `card`: the move's (lib/move-on.js `moveCardOf`); `pressed`: one of its acts is on its way
 * @param {{ take: () => void, act: (act: "cancel" | "again" | "dismiss") => void }} a @returns {any[]}
 */
export function thereMenuItems({ machine, away, thread, silent, card, pressed }, a) {
  if (card?.acts.length) return card.acts.map((act, i) => ({ ...COMING[act], disabled: pressed, desc: i ? "" : card.words, onClick: () => a.act(act) }));
  const why = card?.words || (thread ? "it comes with its lead" : away ? `it went on from ${machine} to ${away}` : silent);
  return [{ label: "Continue here…", icon: "laptop", disabled: !!why, desc: why, onClick: a.take }];
}
