// What the person does to a chat from a list, done where the chat is. Each shows at once; one that comes to nothing is
// put back, and its promise fails with why, in words. Nothing here draws or asks: the menus and sheets do.
import type { Machine } from "../../modules/filament-transport";
import { transcriptTurns } from "../../../src/ui/harness/conversation/history.js";
import { messageContent } from "../../../src/ui/harness/lib/attached.js";
import { deleteProjectWords, deleteSpaceWords, projectArchivedWords, spaceDeletedWords, spaceMadeWords } from "../../../src/ui/harness/lib/bar-menus.js";
import { againOf, forkTreeWords, placeName } from "../../../src/ui/harness/lib/labels.js";
import { isUnderWay, moveCalls, moveCardOf, type MoveCalls } from "../../../src/ui/harness/lib/move-on.js";
import { overrulesSent } from "../../../src/ui/harness/lib/overrules.js";
import { listKey, projectKey } from "../../../src/ui/harness/lib/phone-bar.js";
import { exactReturn, movedWords, moveCancelledWords, moveTargets } from "../../../src/ui/harness/lib/project-move.js";
import { backWords } from "../../../src/ui/harness/lib/space-view.js";
import { archiveAsk, archivedWords, threadsBackWords } from "../../../src/ui/harness/lib/thread-archive.js";
import { childProblem } from "../../../src/ui/harness/lib/thread-drop.js";
import { otherPlaces } from "../../../src/ui/harness/lib/worktree-words.js";
import { taughtElsewhere } from "../../../src/ui/lib/claims.js";
import { mergeKey } from "../../../src/ui/rules/family.js";
import type { Answer, Ask } from "../asks/ask";
import type { createDesk } from "../chats/gather";
import type { Row } from "../store/disk";
import type { Feed } from "../store/feeds";
import type { Known } from "../store/library";
import type { Reads } from "../store/store";
import { besideIn, rowIn, type Change, type Changes, type Place } from "./changes";
import { Refused, type Send } from "./send";

/** What was done, for the person to read, and how it is taken back where it can be. */
export type Done = { words: string; undo?: () => Promise<Done>; /** What that is called, where it is not Undo. */ back?: string };
export type Plan = NonNullable<Parameters<typeof archiveAsk>[1]>;
/** What archiving a chat asks first, where it has threads. */
export type ArchiveAsk = NonNullable<ReturnType<typeof archiveAsk>> & { plan: Plan };

/** Archiving it waits for the person: whether its threads go with it. */
export class Asks extends Error {
  constructor(readonly ask: ArchiveAsk) {
    super(ask.title);
  }
}
/** Undoing a move changes more than the move did: it waits for the person, who reads what first. */
export class Reviews extends Error {
  constructor(readonly undo: string) {
    super("Read what undoing it changes first");
  }
}
/** Where a chat is to go: a project, no project, a folder, or back by the move's own receipt. */
export type MoveTo = { to: string } | { outside: true } | { folder: string } | { undo: string };
/** A worktree there is, or a new one. `made`: its name is the app's own, and gives way to a free one. `copy`: what it gets a copy of; left out, what its project says. */
export type Worktree = { place: string } | { name: string; made: boolean; copy?: readonly string[] };
/** A project as one machine has it. `on`: that machine, by name. `real`: it is one, not the chats of none. `back`: its deleted Space waits to be brought back. */
export type ProjectAt = { machine: string; on: string; project: string; name: string; cwd: string; real: boolean; archived: boolean; space: boolean; back: boolean; viewOnly: boolean };
/** A chat's move to another machine, asked of the one that has it. `end`: what came of one under way. */
export type Going = MoveCalls & { end: (transfer: string) => Promise<Done> };
/** `turn`: the one it goes on from. `newest`: it is the last that finished. `carry`: how the chat's own settings carry the turns before it. `files`: what the files of then hold and lack, null where nobody kept them. */
export type Forkable = { turn: number; newest: boolean; carry: string; files: ReturnType<typeof forkTreeWords> | null };
export type Folders = { parent: string | null; dirs: readonly { name: string; path: string }[] };
export type Fork = { turn: number; carry: string; results: "keep" | "line" | null; files: boolean };
/** What a finished turn left behind: how much it changed in how many files, and how many things it made. */
export type Outcome = { files: number; added: number; removed: number; made: number };
/** What a chat's menu goes by that its row does not say. */
export type About = {
  /** Where it is worked on. */
  folder: string;
  /** The machine it went on to, where this is the copy it left behind. "" for none: one on its way is still here. */
  away: string;
  /** Why it makes no thread of its own, null where it does. */
  noChild: string | null;
  /** The phone may only look there. */
  viewOnly: boolean;
  /** Threads of it are listed. */
  threads: boolean;
  /** Its row as its own machine's list has it, for the rules of a move, and the projects it may go to. */
  row: Record<string, any>;
  targets: ReturnType<typeof moveTargets>;
};

/** The newest turns read for one that is finished. */
const TURNS = 20;
/** So many chats are marked at once. */
const AT_ONCE = 8;
/** How often a move to another machine is looked after. */
const MOVES_MS = 4000;
const at = (chain: string) => encodeURIComponent(chain);
/** What the machine says of an ask that nothing waits on any more. */
const isOver = (why: unknown) => why instanceof Refused && why.status === 409 && / waits no more/.test(why.message);
/** A mark the person made: it stands until they open the chat. */
const UNREAD = { unread: true, unreadStays: true };
const newSend = () => `phone-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;

export function createActs({ send, changes, desk, machines, library, lists }: {
  send: Send; changes: Changes; /** What was read of a machine beside its feed, to be read again. */ lists: { again: (machine: string) => void }; desk: Pick<ReturnType<typeof createDesk>, "clear">;
  machines: Reads<{ all: readonly Machine[] | null }>; library: Reads<{ by: Readonly<Record<string, Known>> }>;
}) {
  const feeds: Reads<{ by: Readonly<Record<string, Feed>> }> = changes.now;
  const rowsOf = (machine: string, kind: "chat" | "project") => Object.values(feeds.get().by[machine]?.rows ?? {}).filter((row) => row.id.startsWith(`${kind}:`));
  /** A chat's row as the computer's own list has it. */
  const listed = (c: Row): Row & { native: boolean; project: any } => ({ ...c, id: String(c.chain), native: true, project: c.projectId, fromAgents: c.from || null, there: c.runsOn });
  const rowOf = ({ machine, chain }: Place): Row | undefined => rowIn(feeds.get().by[machine]?.rows ?? {}, chain);
  const wentTo = (chat: Place) => {
    const away = rowOf(chat)?.away;
    return away?.standing === "given" ? String(away.to.name) : "";
  };
  const viewOnly = (id: string) => machines.get().all?.find((machine) => machine.id === id)?.scope !== "full";
  const nameOf = (id: string) => machines.get().all?.find((machine) => machine.id === id)?.name ?? "";
  const titleOf = (chat: Place) => String(rowOf(chat)?.title || "This chat");

  /** What a press marks on one chat goes one after another: the last one is the one that stands. */
  const turns = new Map<string, Promise<unknown>>();
  function inTurn<T>({ machine, chain }: Place, run: () => Promise<T>): Promise<T> {
    const key = `${machine}/${chain}`;
    const mine = (turns.get(key) ?? Promise.resolve()).then(run, run);
    turns.set(key, mine);
    const over = () => { if (turns.get(key) === mine) turns.delete(key); };
    mine.then(over, over);
    return mine;
  }
  async function press<T>(chat: Place, chains: readonly string[], change: (chain: string) => Change, run: () => Promise<T>): Promise<T> {
    const laid = changes.lay(chains.map((chain) => ({ machine: chat.machine, chain })), change);
    try {
      const answer = await inTurn(chat, run);
      laid.done();
      lists.again(chat.machine);
      return answer;
    } catch (why) {
      laid.undone();
      throw why;
    }
  }
  const show = (chat: Place, display: Record<string, unknown>) => send(chat.machine, `/sessions/${at(chat.chain)}/settings`, { method: "PATCH", body: { patch: { display } }, again: {} });
  const set = (chat: Place, row: Record<string, unknown>, display = row) => press(chat, [chat.chain], () => ({ row }), () => show(chat, display));

  async function unarchive(chat: Place, title: string, rows: ReadonlyMap<string, Row>): Promise<Done> {
    const { said: back } = await press(chat, [...rows.keys()], (chain) => ({ back: rows.get(chain)! }), () => show(chat, { archived: false }));
    return { words: threadsBackWords(title, back?.threadsBack?.length ?? 0, back?.foldersNotMade ?? []) ?? `${title} is back` };
  }

  /** What archiving it would take along: null where there is nothing to ask. */
  async function archiveAsked(chat: Place): Promise<ArchiveAsk | null> {
    const plan: Plan = (await send(chat.machine, `/sessions/${at(chat.chain)}/archive`, { again: {} })).said;
    const ask = archiveAsk(titleOf(chat), plan);
    return ask && { ...ask, plan };
  }

  const movePath = (chat: Place) => `/memory/sessions/${at(chat.chain)}/move`;
  /** What a move would do, read now. */
  const planMove = async (chat: Place, to: MoveTo) => (await send(chat.machine, movePath(chat), { method: "POST", body: { ...to, preview: true }, again: {} })).said;
  /** The move that `plan` says, as the person read it. */
  async function move(chat: Place, to: MoveTo, plan: any): Promise<Done> {
    const { said } = await send(chat.machine, movePath(chat), { method: "POST", body: "undo" in to ? to : { ...to, version: plan.version } });
    const words = movedWords(said, plan);
    if (said.queued) return { words, back: "Cancel", undo: () => cancelMove(chat) };
    const remoteKey = rowsOf(chat.machine, "project").find((p) => p.project === said.to)?.remoteKey ?? null;
    changes.lay([chat], () => ({ row: { projectId: said.to, project: said.name, cwd: said.cwd, remoteKey } })).done();
    return { words, ...(said.undo ? { undo: () => moveBack(chat, plan, said.undo) } : {}) };
  }
  async function moveBack(chat: Place, plan: any, undo: string): Promise<Done> {
    const back = await planMove(chat, { undo });
    if (!exactReturn(plan, back)) throw new Reviews(undo);
    return move(chat, { undo }, back);
  }
  const read = async (chat: Place, path: string) => (await send(chat.machine, path, { again: {} })).said;
  async function toWorktree(chat: Place, to: Worktree, plan: any): Promise<Done> {
    const { said } = await send(chat.machine, `/sessions/${at(chat.chain)}/move`, { method: "POST", body: { to, files: plan.goes.map((f: { path: string }) => f.path) } });
    changes.lay([chat], () => ({ row: { cwd: said.cwd } })).done();
    const running = said.running.map((s: { command: string }) => s.command).join(", ");
    return { words: `Moved to ${placeName(said.cwd)}${running ? `. Still running in the old folder: ${running}` : ""}`, undo: () => worktreeBack(chat, said.move.id) };
  }
  async function worktreeBack(chat: Place, id: string): Promise<Done> {
    const { said } = await send(chat.machine, `/sessions/${at(chat.chain)}/move/back`, { method: "POST", body: { id } });
    changes.lay([chat], () => ({ row: { cwd: said.cwd } })).done();
    return { words: `Moved back to ${placeName(said.cwd)}${said.left ? `. ${said.left}` : ""}` };
  }
  async function cancelMove(chat: Place): Promise<Done> {
    // Whether the first ask took it back or it went before, nobody can say.
    const over = ({ status }: Refused) => (status === 409 ? { over: true } : undefined);
    const { said } = await send(chat.machine, movePath(chat), { method: "POST", body: { cancel: true }, again: { been: over } });
    return { words: said.over ? "No move of this chat waits any more" : moveCancelledWords(said) };
  }

  /** Whether nothing waits for that answer any more. A machine that says neither leaves it at its refusal. */
  const wentBy = async (ask: Pick<Ask, "id" | "machine" | "chain">, why: unknown) =>
    isOver(why) || (why instanceof Refused && (why.status === 404 || why.status === 409) &&
      (await read(ask, `/sessions/${at(ask.chain)}/asks`).then(({ asks }) => !asks.some(({ id }: { id: string }) => id === ask.id), () => false)));

  /** Marks chats read or not, each on its own machine, so many at once. What was not marked is put back, and why is said. */
  async function mark(all: readonly Place[], unread: boolean, laid: ReturnType<Changes["lay"]>) {
    const left = [...all];
    const why: unknown[] = [];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let chat = left.shift(); chat; chat = left.shift()) {
        const one = chat;
        await inTurn(one, () => show(one, unread ? UNREAD : { unread })).then(() => laid.done(one), (e) => { laid.undone(one); why.push(e); });
      }
    }));
    if (why.length) throw new Refused(`${why.length === all.length ? "" : `${why.length} of ${all.length} were not marked ${unread ? "unread" : "seen"}. `}${(why[0] as Error).message}`);
  }

  const gone = ({ status }: Refused) => (status === 404 ? {} : undefined);
  const spaceAt = ({ project }: ProjectAt) => `/space/${encodeURIComponent(project)}`;
  async function pressProject({ machine, project }: ProjectAt, as: "shelved" | "listed" | "gone", run: () => Promise<unknown>) {
    const laid = changes.lay([{ machine, chain: project }], () => ({ project: as }));
    await run().then(() => laid.done(), (why) => { laid.undone(); throw why; });
    lists.again(machine);
  }
  const setArchived = (at: ProjectAt, archived: boolean) => pressProject(at, archived ? "shelved" : "listed", () => send(at.machine, `/memory/projects/${encodeURIComponent(at.project)}/archive`, { method: "POST", body: { archived }, again: {} }));
  async function unarchiveProject(at: ProjectAt): Promise<Done> {
    await setArchived(at, false);
    return { words: `${at.name} is back` };
  }
  async function bringSpace(at: ProjectAt): Promise<Done> {
    const { said } = await send(at.machine, `${spaceAt(at)}/back`, { method: "POST", body: {}, again: { been: ({ status }) => (status === 409 ? {} : undefined) } });
    return { words: backWords(`${at.name}'s Space is back`, said.takenOut) };
  }

  return {
    planMove, move, cancelMove, toWorktree,
    /** The other places of the chat's repository. */
    async worktrees(chat: Place): Promise<any[]> {
      const cwd = String(rowOf(chat)?.cwd ?? "");
      return otherPlaces((await read(chat, `/git/places?cwd=${encodeURIComponent(cwd)}`))?.places ?? [], cwd);
    },
    /** What a new worktree of its project gets a copy of. */
    copied: (chat: Place) => read(chat, `/git/places/template?cwd=${encodeURIComponent(String(rowOf(chat)?.cwd ?? ""))}`),
    /** What a move to a worktree would take, read now. */
    planWorktree: (chat: Place, to: Worktree) =>
      read(chat, `/sessions/${at(chat.chain)}/move?${"place" in to ? `place=${encodeURIComponent(to.place)}` : `name=${encodeURIComponent(to.name)}${to.made ? "&made=1" : ""}`}`),
    /** The calls of a chat's move to another machine, asked of the one that has it. */
    movingOn(chat: Place): Going {
      const on = nameOf(chat.machine);
      const calls = moveCalls({ api: async (path, init) => (await send(chat.machine, path, { ...init, again: path.endsWith("/go") ? undefined : {} })).said });
      const get = async (transfer: string) => ({ ...(await calls.get(transfer)), on });
      return {
        ...calls, get,
        async end(transfer) {
          while (nameOf(chat.machine)) {
            await new Promise((done) => setTimeout(done, MOVES_MS));
            // A machine that does not answer now may say it later.
            const move: any = await get(transfer).catch((why) => {
              // One taken back is let go of there.
              if (why.status === 404) return { state: "cancelled" };
              if (why.status) throw why;
            });
            if (!move || isUnderWay(move)) continue;
            const card = moveCardOf(move);
            if (card) throw new Refused(`${card.title}. ${card.words}`);
            return { words: move.state === "done" ? `${titleOf(chat)} goes on on ${move.to.name}` : "" };
          }
          return { words: "" };
        },
      };
    },
    /** The model it runs on. */
    model: async (chat: Place): Promise<string> => String((await read(chat, `/sessions/${at(chat.chain)}/settings`)).effective?.model?.name ?? ""),
    /** The folders in one of a machine's, or those it starts from. */
    folders: async (machine: string, path = ""): Promise<Folders> => (await send(machine, `/files/dirs${path ? `?path=${encodeURIComponent(path)}` : ""}`, { again: {} })).said,
    about(chat: Place): About {
      const row = rowOf(chat);
      const all = rowsOf(chat.machine, "chat").map(listed);
      const mine = all.find((c) => c.id === chat.chain) ?? listed({ id: "", chain: chat.chain });
      const projects = rowsOf(chat.machine, "project").map((p): Row => ({ ...p, id: p.project }));
      return {
        folder: String(row?.cwd ?? ""),
        away: wentTo(chat),
        noChild: childProblem(all, mine),
        viewOnly: viewOnly(chat.machine),
        threads: all.some((c) => c.threadOf === chat.chain),
        row: mine,
        targets: moveTargets(mine, { projects, outside: projects.find((p) => p.outside), spaces: new Set(library.get().by[chat.machine]?.spaces.map((s) => s.project)) }),
      };
    },
    pin: (chat: Place, on: boolean) => set(chat, { pinned: on }),
    unread: (chat: Place) => set(chat, { unread: true }, UNREAD),
    rename: (chat: Place, title: string) => set(chat, { title }),
    async detach(chat: Place): Promise<Done> {
      const words = `${titleOf(chat)} is a chat of its own now`;
      await press(chat, [chat.chain], () => ({ row: { threadOf: null, threadUnder: null } }), () =>
        send(chat.machine, `/sessions/${at(chat.chain)}/detach`, { method: "POST", body: {}, again: { been: ({ body }) => (body?.noThread ? body : undefined) } }));
      return { words };
    },

    archiveAsked,
    /** One the archive has, back in the lists. */
    unarchive(chat: Place): Promise<Done> {
      const { archived, ...row } = rowOf(chat)!;
      return unarchive(chat, titleOf(chat), new Map([[chat.chain, { ...row, id: `chat:${chat.chain}` }]]));
    },
    /** `plan`: the one the person was asked with, `threads` their answer: they go with it. With none it fails with `Asks` where it must be asked first. */
    async archive(chat: Place, plan: Plan | null = null, threads = false): Promise<Done> {
      const title = titleOf(chat);
      const chains = [chat.chain, ...(threads ? plan!.threads.map((t) => t.id) : [])];
      const rows = new Map(chains.flatMap((chain) => {
        const row = rowOf({ machine: chat.machine, chain });
        return row ? [[chain, row] as const] : [];
      }));
      const { said: done } = await press(chat, chains, () => ({ gone: true }), async () => {
        const ask = plan ? null : await archiveAsked(chat);
        if (ask) throw new Asks(ask);
        return send(chat.machine, `/sessions/${at(chat.chain)}/archive`, { method: "POST", body: { threads }, again: {} });
      });
      // It stood in the lists here: that it was archived a moment before is no news.
      return { words: archivedWords({ ...done, already: false }, plan), undo: () => unarchive(chat, title, rows) };
    },
    /** What goes with it, in words. */
    async deletes(chat: Place): Promise<string> {
      const away = wentTo(chat);
      if (away) return `The chat goes on on ${away}, and stays there with all it holds. The copy kept on ${nameOf(chat.machine)} to read leaves; this cannot be undone.`;
      const taught = taughtElsewhere(await read(chat, "/group").catch(() => null));
      return [`It is on ${nameOf(chat.machine)}. The session and its archive leave with it; this cannot be undone.`, taught].filter(Boolean).join(" ");
    },
    async remove(chat: Place): Promise<Done> {
      const away = wentTo(chat);
      await press(chat, [chat.chain], () => ({ gone: true }), () =>
        send(chat.machine, `/memory/sessions/${at(chat.chain)}/delete`, { method: "POST", body: {}, again: { been: ({ status }) => (status === 404 ? {} : undefined) } }));
      return { words: away ? `The copy is deleted: the chat is on ${away}` : "Chat deleted" };
    },

    /** An empty thread of the chat, in its folder, for the person's first message. `tell`: its lead's agent hears of it. */
    async child(chat: Place, title: string, tell: boolean): Promise<Place> {
      const { at: machine, said } = await send(chat.machine, `/sessions/${at(chat.chain)}/child`, { method: "POST", body: { title, tell } });
      return { machine, chain: String(said.thread.id) };
    },
    /** What a fork can be made of now, from the end of a turn or of the newest finished one. Fails where none of the chat's is finished. */
    async forkable(chat: Place, from?: number): Promise<Forkable> {
      const [transcript, settings] = await Promise.all([read(chat, `/sessions/${at(chat.chain)}/transcript?work=0&page=${TURNS}`), read(chat, `/sessions/${at(chat.chain)}/settings`).catch(() => null)]);
      const newest = (transcript.turns as { n: number; open?: boolean }[]).findLast((t) => !t.open)?.n;
      const turn = from ?? newest;
      if (!turn) throw new Refused("That chat has no finished turn to fork from");
      const tree = await read(chat, `/memory/sessions/${at(chat.chain)}/changes?turn=${turn}&head=1`).then((said) => said?.tree, () => null);
      return { turn, newest: turn === newest, carry: String(settings?.effective?.fork?.transcript ?? "ditto"), files: tree?.ref ? forkTreeWords(tree, turn) : null };
    },
    /** A second chat from a turn on. This one stays as it is. */
    async fork(chat: Place, { turn, carry, results, files }: Fork): Promise<Done & { chat: Place }> {
      const { at: machine, said } = await send(chat.machine, `/sessions/${at(chat.chain)}/fork`, { method: "POST", body: { atTurn: turn, strategy: carry, results, worktree: files } });
      const note = said.tree?.note && !said.tree.worktree ? `. ${said.tree.note}` : "";
      return { words: `Fork created: your next message continues from that turn${note}`, chat: { machine, chain: String(said.chainId) } };
    },

    /** The project of a list, as each machine that has it does. */
    projects: (id: string): ProjectAt[] =>
      (machines.get().all ?? []).flatMap(({ id: machine, name: on }) =>
        rowsOf(machine, "project")
          .filter((p) => [listKey(machine, p.project, mergeKey(p.remoteKey)), projectKey(machine, p.project)].includes(id))
          .map((p) => {
            const { spaced = [], back = [] } = library.get().by[machine] ?? {};
            const space = spaced.includes(p.project);
            return {
              machine, on, project: String(p.project), name: p.outside ? "No Project" : p.name.split(/[\\/]/).pop() || p.name, cwd: String(p.cwd ?? ""),
              real: p.project !== "none", archived: !!p.archived, space, back: !space && back.includes(p.project), viewOnly: viewOnly(machine),
            };
          })),
    async archiveProject(at: ProjectAt): Promise<Done> {
      await setArchived(at, true);
      return { words: projectArchivedWords(), undo: () => unarchiveProject(at) };
    },
    unarchiveProject,
    /** What goes with it, or with its Space alone, in words. */
    goes: async (at: ProjectAt, what: "project" | "space"): Promise<string> =>
      (what === "project" ? deleteProjectWords : deleteSpaceWords)(await send(at.machine, `${spaceAt(at)}/goes`, { again: {} }).then(({ said }) => said, () => null)),
    async removeProject(at: ProjectAt): Promise<Done> {
      await pressProject(at, "gone", () => send(at.machine, `/memory/projects/${encodeURIComponent(at.project)}/delete`, { method: "POST", body: {}, again: { been: gone } }));
      return { words: "Project deleted" };
    },
    async makeSpace(at: ProjectAt): Promise<Done> {
      const { said } = await send(at.machine, spaceAt(at), { method: "POST", body: {}, again: {} });
      return { words: spaceMadeWords(at.name, Number(said.tasks) || 0) };
    },
    bringSpace,
    async removeSpace(at: ProjectAt): Promise<Done> {
      await send(at.machine, spaceAt(at), { method: "DELETE", again: { been: gone } });
      return { words: spaceDeletedWords(at.name), undo: () => bringSpace(at) };
    },

    /** These chats, or every one that is done, marked seen, but on a machine this phone may only look at. */
    async clear(these?: readonly Place[]): Promise<Done> {
      const may = (chat: Place) => !viewOnly(chat.machine) && (!these || these.some(({ machine, chain }) => machine === chat.machine && chain === chat.chain));
      const { by } = feeds.get();
      let all!: readonly Place[];
      let laid!: ReturnType<Changes["lay"]>;
      desk.clear(may, (chats) => {
        all = these ? these.filter(may) : chats;
        laid = changes.lay(all, () => ({ seen: true }));
      });
      if (!all.length) throw new Refused("This phone may only look there: what is done is marked seen on the computer.");
      await mark(all, false, laid);
      const were = new Map(all.map(({ machine, chain }) => [chain, besideIn(by[machine]?.rows ?? {}, chain)]));
      return {
        words: all.length === 1 ? `${titleOf(all[0]!)} is marked seen` : `${all.length} chats are marked seen`,
        async undo() {
          await mark(all, true, changes.lay(all, (chain) => ({ row: { unread: true }, beside: were.get(chain) })));
          return { words: "" };
        },
      };
    },
    /** A failed agent of a chat's, seen: it asks for nothing more. */
    async seeAgent(chat: Place, agent: string) {
      await press(chat, [chat.chain], () => ({ agent }), () => send(chat.machine, `/sessions/${at(chat.chain)}/subagents/${at(agent)}/seen`, { method: "POST", body: {}, again: { been: gone } }));
    },

    /** The person's answer to an ask. Its chat goes on there; one that was answered on another screen meanwhile is as good as done. */
    async answer(ask: Pick<Ask, "id" | "machine" | "chain">, answer: Answer): Promise<Done> {
      const laid = changes.lay([ask], () => ({ answered: ask.id }));
      try {
        // Asked twice, the first may have been heard: the second then finds nothing that waits.
        await send(ask.machine, `/sessions/${at(ask.chain)}/asks/${encodeURIComponent(ask.id)}/answer`, { method: "POST", body: { ...answer, stream: true }, begins: true, again: { been: (refusal) => (isOver(refusal) ? {} : undefined) } });
        laid.done();
        return { words: "" };
      } catch (why) {
        if (await wentBy(ask, why)) {
          laid.done();
          return { words: "It waits no more: it was answered already, or what asked it ended" };
        }
        laid.undone();
        throw why;
      }
    },
    /** The message of a chat's newest turn, which failed, sent again: as the computer's own Retry sends it. */
    async again(chat: Place, turn: number): Promise<Done> {
      // Not a page of it, whose pictures are left where they are: they go again with the words.
      const failed = transcriptTurns(await read(chat, `/sessions/${at(chat.chain)}/transcript?limit=1&work=0`)).at(-1);
      if (failed?.n !== turn || failed.status !== "error") throw new Refused("The chat went on since: open it to see how it stands");
      const { text, attachments, brief, wake } = againOf(failed);
      if (!wake && !text && !brief && !attachments.length) throw new Refused("This message is not sent again from here: open its chat on the computer");
      await press(chat, [chat.chain], () => ({ seen: true }), () =>
        wake
          ? send(chat.machine, `/space/${encodeURIComponent(wake.project)}/routines/${encodeURIComponent(wake.id)}/run`, { method: "POST", body: { again: wake.turn } })
          : send(chat.machine, `/sessions/${at(chat.chain)}/turns`, {
              method: "POST", begins: true, headers: { "x-filament-asks": "none" },
              body: { content: messageContent(text, attachments, brief ?? null), continues: turn, sendId: newSend(), stream: true, ...(brief ? { thread: true } : {}), ...(failed.overrules ? { overrules: overrulesSent(failed.overrules) } : {}) },
              again: { been: ({ body }) => (body?.sent ? {} : undefined) },
            }));
      return { words: `${titleOf(chat)} goes on` };
    },
    /** What a finished turn of a chat's changed and made. */
    async outcome(chat: Place, turn: number): Promise<Outcome> {
      // Nothing to read is nothing; a machine that did not answer is asked another time.
      const told = (path: string) => read(chat, path).catch((why: Refused) => { if (!why.status) throw why; });
      const [changed, made] = await Promise.all([told(`/memory/sessions/${at(chat.chain)}/changes?turn=${turn}&first=1`), told(`/sessions/${at(chat.chain)}/made`)]);
      const { files = 0, added = 0, removed = 0 } = changed?.totals ?? {};
      return { files, added, removed, made: (made?.made ?? []).filter((one: { turn?: number; closed?: boolean }) => one.turn === turn && !one.closed).length };
    },
  };
}
export type Acts = ReturnType<typeof createActs>;
