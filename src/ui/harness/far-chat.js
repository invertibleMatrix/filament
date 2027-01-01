// @ts-check
// What a chat's menu in the left bar does for a chat another machine has (the owner's of 12-25: "right click only shows
// this and not rest of the items"): the same items as a chat of this computer's, each done where the chat is. What needs
// a word at most is written there by the desktop app (desktop/lib/desk.js `OPS`), asked about on this page; what needs
// the chat itself — a fork, a move, a watcher — opens the chat there, whose own page asks (lib/router.js `TASK_ACTS`).
import { archiveChat } from "./archive-chat.js";
import { newChildThread } from "./child-thread.js";
import { renameDialog } from "./rename-chat.js";
import { deskRoute } from "./lib/desk.js";
import { routeFor } from "./lib/router.js";
import { threadsBackWords } from "./lib/thread-archive.js";
import { childProblem } from "./lib/thread-drop.js";
import { confirmDialog } from "./lib/ui.js";

/** What a machine's Filament says it can do where its page takes an act by its address (http/admin/remote.js `DESK`): Continue on another machine… came first. @type {Record<import("./lib/router.js").TaskAct, string>} */
const TAKES = { move: "load", fork: "chat-acts", project: "chat-acts", worktree: "chat-acts", watch: "chat-acts" };

/**
 * @typedef {import("./lib/desk.js").DeskChat} DeskChat
 * @param {{ call: (p: any) => Promise<any>, openAt: (machine: { id: string, name: string }, route: string) => void,
 *   toast: (text: string, kind?: string) => void, deleted: (c: DeskChat) => void }} o
 *   `call`: the desk's operations; `openAt`: a chat there opened at an address; `deleted`: a chat there is gone
 */
export function createFarChat({ call, openAt, toast, deleted }) {
  /** One operation on a chat there: its answer, or a refusal thrown in its words. @param {DeskChat} c @param {string} op @param {any} [fields] */
  const ask = async (c, op, fields = {}) => {
    const a = await call({ op, machine: c.machine.id, chat: c.there.chain, ...fields });
    if (!a?.ok) throw new Error(a?.words || `${c.machine.name} did not answer`);
    return a.json;
  };
  /** …for a press with nothing to show but its row: a failure is said. @param {Promise<unknown>} done */
  const said = (done) => void done.catch((e) => toast(String(/** @type {any} */ (e)?.message || e), "err"));

  /** @param {DeskChat} c */
  async function remove(c) {
    const yes = await confirmDialog({ title: "Delete this chat?", description: [`It is on ${c.machine.name}. The session and its archive leave with it; this cannot be undone.`, c.runsOn ? `Its chat on ${c.runsOn.machine.name} is archived there, and stays.` : ""].filter(Boolean).join(" "), confirmLabel: "Delete", destructive: true });
    if (!yes) return;
    await ask(c, "delete");
    deleted(c);
    toast(`Chat deleted on ${c.machine.name}`);
  }

  return {
    /**
     * The menu's acts for a chat there (lib/chat-menu.js `MenuActs`); one its machine's Filament cannot do yet is
     * undefined, and stands off with `lacks`.
     * @param {DeskChat} c @param {{ flags: readonly string[], chats: readonly DeskChat[], opens: (c: DeskChat) => void }} on
     *   `flags`: what its Filament can do; `chats`: its machine's; `opens`: its threads shown, before a new one opens
     */
    acts(c, { flags, chats, opens }) {
      /** @param {import("./lib/router.js").TaskAct} act */
      const there = (act) => (flags.includes(TAKES[act]) ? () => openAt(c.machine, routeFor("task", { id: c.there.chain, act })) : undefined);
      const toProject = there("project");
      const watch = there("watch");
      const rows = chats.map((x) => ({ id: x.key, native: true, project: x.projectId, threadOf: x.threadOf, kind: x.aside ? "team" : "interactive", fromAgents: x.from ? { depth: x.fromDepth ?? undefined } : null }));
      return {
        pin: (/** @type {boolean} */ on) => said(ask(c, "pin", { on })),
        rename: () => renameDialog(c.title, (title) => ask(c, "rename", { title }), (words) => toast(words, "err")),
        archive: () => void archiveChat({ id: c.there.chain, name: c.title }, toast, (_, init) => ask(c, init ? "archive" : "archive-plan", init?.body)),
        unarchive: () => said(ask(c, "unarchive").then((r) =>
          toast(threadsBackWords(c.title, Array.isArray(r?.threadsBack) ? r.threadsBack.length : 0, Array.isArray(r?.foldersNotMade) ? r.foldersNotMade : []) || `${c.title} is back on ${c.machine.name}`))),
        markUnread: () => said(ask(c, "unread")),
        detach: () => said(ask(c, "detach").then(() => toast(`${c.title} is a chat of its own now`))),
        child: {
          why: childProblem(rows, rows.find((r) => r.id === c.key) || { id: c.key, native: true }),
          run: () => newChildThread({ id: c.there.chain, title: c.title }, (id) => {
            opens(c);
            openAt(c.machine, deskRoute({ chain: id, thread: null }));
          }, async (asked) => String((await ask(c, "child", asked)).chat)),
        },
        remove: () => said(remove(c)),
        fork: there("fork"),
        worktree: there("worktree"),
        moveOn: there("move"),
        moves: toProject && [{ label: "Move to project…", icon: "folder", onClick: toProject }],
        watch: watch && { can: /** @type {const} */ (true), run: watch },
      };
    },
    /** Why an act of a machine's is undefined. @param {{ name: string }} machine */
    lacks: (machine) => `update Filament on ${machine.name}`,
  };
}
