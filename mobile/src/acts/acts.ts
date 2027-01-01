// What the person does to a chat from a list, done where the chat is. Each shows at once; one that comes to nothing is
// put back, and its promise fails with why, in words. Nothing here draws or asks: the menus and sheets do.
import type { Machine } from "../../modules/filament-transport";
import { transcriptTurns } from "../../../src/ui/harness/conversation/history.js";
import { messageContent } from "../../../src/ui/harness/lib/attached.js";
import { deleteProjectWords, deleteSpaceWords, projectArchivedWords, spaceDeletedWords, spaceMadeWords } from "../../../src/ui/harness/lib/bar-menus.js";
import { againOf, forkTreeWords, placeName } from "../../../src/ui/harness/lib/labels.js";
import { isUnderWay, moveCalls, moveCardOf, type MoveCalls } from "../../../src/ui/harness/lib/move-on.js";
import { overrulesSent } from "../../../src/ui/harness/lib/overrules.js";
import { switchWords, type RuleRow } from "../../../src/ui/harness/lib/modes.js";
import { listKey, projectKey } from "../../../src/ui/harness/lib/phone-bar.js";
import { exactReturn, movedWords, moveCancelledWords, moveTargets } from "../../../src/ui/harness/lib/project-move.js";
import { backWords } from "../../../src/ui/harness/lib/space-view.js";
import { archiveAsk, archivedWords, threadsBackWords } from "../../../src/ui/harness/lib/thread-archive.js";
import { acceptBody, roomWords, sideStartedWords } from "../../../src/ui/harness/lib/side-offer.js";
import { resetOutcomeWords } from "../../../src/ui/lib/accounts.js";
import { childProblem } from "../../../src/ui/harness/lib/thread-drop.js";
import { otherPlaces } from "../../../src/ui/harness/lib/worktree-words.js";
import { taughtElsewhere } from "../../../src/ui/lib/claims.js";
import { mergeKey } from "../../../src/ui/rules/family.js";
import type { Answer, Permission, Secret } from "../asks/ask";
import type { Offer, OfferAnswer } from "../asks/offer";
import { workerAnswered, type WorkerPreview } from "../../../src/ui/harness/lib/worker-ways.js";
import { rowOf as rowOfWaits, type Waits } from "../asks/waiting";
import type { createDesk } from "../chats/gather";
import { asksOf, type Outbox } from "../composer/outbox";
import type { Row } from "../store/disk";
import type { Feed } from "../store/feeds";
import type { Lists, Mark } from "../../../src/ui/harness/lib/seen-words.js";
import type { Known } from "../store/library";
import type { Reads } from "../store/store";
import { besideIn, rowIn, type Change, type Changes, type Place } from "./changes";
import { createRoom } from "./room";
import { createAgents } from "./agents";
import { createRuns } from "./runs";
import { Refused, type Send } from "./send";

/** What was done, for the person to read, and how it is taken back where it can be. */
export type Done = { words: string; undo?: () => Promise<Done>; /** What that is called, where it is not Undo. */ back?: string; /** Nothing waited for it any more. */ over?: boolean };
export type Plan = NonNullable<Parameters<typeof archiveAsk>[1]>;
/** What archiving a chat asks first, where it has threads. `of`: whose plan it is. */
export type ArchiveAsk = NonNullable<ReturnType<typeof archiveAsk>> & { plan: Plan; of: Place };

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
  /** It is a thread of a chat on another machine. */
  led: boolean;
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
/** What the machine says of an ask, or an offer, that nothing waits on any more. */
const isOver = (why: unknown) => why instanceof Refused && why.status === 409 && (why.body?.gone === true || / waits no more|answered already|card is gone|no longer waiting/.test(why.message));
const OVER = "It waits no more: it was answered already, or what asked it ended";
/** An answer asked for twice, whose first asking was heard: nothing waits for the second. */
const HEARD = { been: (refusal: Refused) => (isOver(refusal) ? {} : undefined) };
/** A mark the person made: it stands until they open the chat. */
const UNREAD = { unread: true, unreadStays: true };
const newSend = () => `phone-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;

export function createActs({ send, changes, desk, machines, library, lists, box }: {
  send: Send; changes: Changes; box: Pick<Outbox, "post" | "hold">; /** What was read of a machine beside its feed, to be read again. */ lists: { again: (machine: string) => void }; desk: Pick<ReturnType<typeof createDesk>, "clear">;
  machines: Reads<{ all: readonly Machine[] | null }>; library: Reads<{ by: Readonly<Record<string, Known>> }>;
}) {
  const feeds: Reads<{ by: Readonly<Record<string, Feed>> }> = changes.now;
  const rowsOf = (machine: string, kind: "chat" | "project" | "shelf") => Object.values(feeds.get().by[machine]?.rows ?? {}).filter((row) => row.id.startsWith(`${kind}:`));
  /** A chat's row as the computer's own list has it. */
  const listed = (c: Row): Row & { native: boolean; project: any } => ({ ...c, id: String(c.chain), native: true, project: c.projectId, fromAgents: c.from ? { depth: c.fromDepth } : null, there: c.runsOn });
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
  async function press<T>(chat: Place, shown: readonly Place[], change: (chain: string) => Change, run: () => Promise<T>): Promise<T> {
    const laid = changes.lay(shown, change);
    try {
      const answer = await inTurn(chat, run);
      laid.done();
      for (const machine of new Set([chat, ...shown].map((one) => one.machine))) lists.again(machine);
      return answer;
    } catch (why) {
      laid.undone();
      throw why;
    }
  }
  const show = (chat: Place, display: Record<string, unknown>) => send(chat.machine, `/sessions/${at(chat.chain)}/settings`, { method: "PATCH", body: { patch: { display } }, again: {} });
  const set = (chat: Place, row: Record<string, unknown>, display = row) => press(chat, [chat], () => ({ row }), () => show(chat, display));

  /**
   * The record that the machine of a thread's lead keeps of it, where it runs on another: its archive, its detaching and
   * its delete are asked there, and that machine sees to the chat where it runs. Null for any other chat, and where the
   * one of the two is archived and the other is not.
   */
  function recordOf(chat: Place): Place | null {
    const its = rowOf(chat);
    const lead = its?.leadThere;
    for (const machine of lead ? Object.keys(feeds.get().by) : []) {
      const row = machine === chat.machine ? undefined
        : rowsOf(machine, its!.archived ? "shelf" : "chat").find((r) => r.runsOn?.chat === chat.chain && r.runsOn.machine.id === chat.machine && (lead.machine === machine || lead.chat === r.threadOf));
      if (row) return { machine, chain: String(row.chain) };
    }
    return null;
  }
  /** …and where they are asked: of the chat itself while that machine does not answer, or the phone may only look there. */
  const askedAt = (chat: Place): Place => {
    const record = recordOf(chat);
    return record && feeds.get().by[record.machine]?.current && !viewOnly(record.machine) ? record : chat;
  };
  /** A chat's rows: a thread's on another machine has one on each. */
  const rowsFor = (chat: Place): Place[] => {
    const on = rowOf(chat)?.runsOn;
    return on ? [chat, { machine: String(on.machine.id), chain: String(on.chat) }] : [chat];
  };

  /** `rows`: what each of its rows said, and those of the threads that come with it. */
  async function unarchive(chat: Place, title: string, rows: readonly (readonly [Place, Row])[]): Promise<Done> {
    const was = new Map(rows.map(([{ chain }, row]) => [chain, row]));
    const { said: back } = await press(chat, rows.map(([place]) => place), (chain) => ({ back: was.get(chain)! }), () => show(chat, { archived: false }));
    return { words: threadsBackWords(title, back?.threadsBack?.length ?? 0, back?.foldersNotMade ?? []) ?? `${title} is back` };
  }

  /** What archiving it would take along: null where there is nothing to ask. */
  async function askArchive(chat: Place, title: string): Promise<ArchiveAsk | null> {
    const plan: Plan = (await send(chat.machine, `/sessions/${at(chat.chain)}/archive`, { again: {} })).said;
    const ask = archiveAsk(title, plan);
    return ask && { ...ask, plan, of: chat };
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

  /** Where a chat's machine lists what waits in it, by what it is. */
  const LISTS = { held: { path: "held-launches", of: "holds" }, worker: { path: "worker-choices", of: "choices" }, side: null, ask: { path: "asks", of: "asks" } } as const;
  /** Whether nothing waits for that answer any more. A machine that says neither leaves it at its refusal. */
  async function wentBy(one: Waits, why: unknown) {
    if (isOver(why)) return true;
    const list = LISTS[one.kind === "held" || one.kind === "worker" || one.kind === "side" ? one.kind : "ask"];
    if (!list || !(why instanceof Refused) || (why.status !== 404 && why.status !== 409)) return false;
    return read(one, `/sessions/${at(one.chain)}/${list.path}`)
      // One that failed at this very answer was answered nowhere else: its refusal says why.
      .then((said) => !said[list.of].some((left: { id: string; state?: string }) => left.id === one.id && ["waiting", "failed"].includes(left.state ?? "waiting")), () => false);
  }
  /** Something that waits is answered: its card goes at once, and stands again where that came to nothing. One that was answered on another screen meanwhile is as good as done; `still` says what holds all the same. */
  async function settle(one: Waits, run: () => Promise<string>, still = () => ""): Promise<Done> {
    const laid = changes.lay([one], () => ({ answered: rowOfWaits(one) }));
    try {
      const words = await run();
      laid.done();
      return { words };
    } catch (why) {
      if (await wentBy(one, why)) {
        laid.done();
        return { words: [OVER, still()].filter(Boolean).join(". "), over: true };
      }
      laid.undone();
      throw why;
    }
  }
  /** Asked twice, the first may have been heard. The turn that goes on is its machine's from there. */
  const reply = (ask: Place & { id: string }, answer: Answer) =>
    send(ask.machine, `/sessions/${at(ask.chain)}/asks/${encodeURIComponent(ask.id)}/answer`, { method: "POST", body: { ...answer, stream: true }, begins: true, again: HEARD });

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

  /** The newest turn of a chat, which failed, as its record has it: the message it goes on with is read off that. */
  async function failedOf(chat: Place, turn: number) {
    // Not a page of it, whose pictures are left where they are: they go again with the words.
    const failed = transcriptTurns(await read(chat, `/sessions/${at(chat.chain)}/transcript?limit=1&work=0`)).at(-1);
    if (failed?.n !== turn || failed.status !== "error") throw new Refused("The chat went on since: open it to see how it stands");
    const message = againOf(failed);
    if (!message.wake && !message.text && !message.brief && !message.attachments.length) throw new Refused("This message is not sent again from here: open its chat on the computer");
    return { ...message, overrules: failed.overrules };
  }
  /** That message, sent again: as the computer's own Retry sends it. */
  async function resend(chat: Place, turn: number, { text, attachments, brief, wake, overrules }: Awaited<ReturnType<typeof failedOf>>, went = `${titleOf(chat)} goes on`): Promise<Done> {
    const sent = overrules ? { overrules: overrulesSent(overrules) } : {};
    const stopped = (why: unknown) => {
      // Its machine asks first: the message waits in its chat with that question.
      if (!(why instanceof Refused) || !asksOf(why.body) || !text || attachments.length || brief) throw why;
      box.hold(chat, text, why, { continues: turn, ...sent });
      return true;
    };
    const asks = await press(chat, [chat], () => ({ seen: true }), () =>
      wake
        ? send(chat.machine, `/space/${encodeURIComponent(wake.project)}/routines/${encodeURIComponent(wake.id)}/run`, { method: "POST", body: { again: wake.turn } })
        : send(chat.machine, `/sessions/${at(chat.chain)}/turns`, {
            method: "POST", begins: true, headers: { "x-filament-asks": "none" },
            body: { content: messageContent(text, attachments, brief ?? null), continues: turn, sendId: newSend(), stream: true, ...(brief ? { thread: true } : {}), ...sent },
            again: { been: ({ body }) => (body?.sent ? {} : undefined) },
          })).then(() => false, stopped);
    return { words: asks ? `${titleOf(chat)} asks you something first: it is in the chat` : went };
  }
  const modelOf = async (chat: Place): Promise<string> => String((await read(chat, `/sessions/${at(chat.chain)}/settings`)).effective?.model?.name ?? "");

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
    model: modelOf,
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
        led: !!recordOf(chat),
        row: mine,
        targets: moveTargets(mine, { projects, outside: projects.find((p) => p.outside), spaces: new Set(library.get().by[chat.machine]?.spaces.map((s) => s.project)) }),
      };
    },
    pin: (chat: Place, on: boolean) => set(chat, { pinned: on }),
    unread: (chat: Place) => set(chat, { unread: true }, UNREAD),
    rename: (chat: Place, title: string) => set(chat, { title }),
    async detach(chat: Place): Promise<Done> {
      const words = `${titleOf(chat)} is a chat of its own now`;
      // Its chat on another machine is archived there.
      const asked = recordOf(chat) ?? chat;
      await press(asked, rowsFor(asked), (chain) => (chain === asked.chain ? { row: { threadOf: null, threadUnder: null } } : { gone: true }), () =>
        send(asked.machine, `/sessions/${at(asked.chain)}/detach`, { method: "POST", body: {}, again: { been: ({ body }) => (body?.noThread ? body : undefined) } }));
      return { words };
    },

    archiveAsked: (chat: Place) => askArchive(askedAt(chat), titleOf(chat)),
    /** One the archive has, back in the lists. */
    unarchive(chat: Place): Promise<Done> {
      const asked = askedAt(chat);
      return unarchive(asked, titleOf(chat), rowsFor(asked).flatMap((place) => {
        const { archived, ...row } = rowOf(place) ?? { id: "" };
        return row.id ? [[place, { ...row, id: `chat:${place.chain}` }] as const] : [];
      }));
    },
    /** `ask`: what the person was asked, `threads` their answer: they go with it. With none it fails with `Asks` where it must be asked first. */
    async archive(chat: Place, { plan, of: asked }: { plan: Plan | null; of: Place } = { plan: null, of: askedAt(chat) }, threads = false): Promise<Done> {
      const title = titleOf(chat);
      const shown = [asked, ...(threads ? plan!.threads.map((t) => ({ machine: asked.machine, chain: t.id })) : [])].flatMap(rowsFor);
      const rows = shown.flatMap((place) => {
        const row = rowOf(place);
        return row ? [[place, row] as const] : [];
      });
      const { said: done } = await press(asked, shown, () => ({ gone: true }), async () => {
        const ask = plan ? null : await askArchive(asked, title);
        if (ask) throw new Asks(ask);
        return send(asked.machine, `/sessions/${at(asked.chain)}/archive`, { method: "POST", body: { threads }, again: {} });
      });
      // It stood in the lists here: that it was archived a moment before is no news.
      return { words: archivedWords({ ...done, already: false }, plan), undo: () => unarchive(asked, title, rows) };
    },
    askedAt,
    /** What goes with it, in words. `asked`: where its delete is asked (`askedAt`), settled as the person is asked. */
    async deletes(chat: Place, asked = askedAt(chat)): Promise<string> {
      const away = wentTo(chat);
      if (away) return `The chat goes on on ${away}, and stays there with all it holds. The copy kept on ${nameOf(chat.machine)} to read leaves; this cannot be undone.`;
      const taught = taughtElsewhere(await read(asked, "/group").catch(() => null));
      const there = asked === chat ? "" : `Its chat on ${nameOf(chat.machine)} is archived there, and stays.`;
      return [`It is on ${nameOf(asked.machine)}. The session and its archive leave with it; this cannot be undone.`, there, taught].filter(Boolean).join(" ");
    },
    async remove(chat: Place, asked = askedAt(chat)): Promise<Done> {
      const away = wentTo(chat);
      await press(asked, rowsFor(asked), () => ({ gone: true }), () =>
        send(asked.machine, `/memory/sessions/${at(asked.chain)}/delete`, { method: "POST", body: {}, again: { been: ({ status }) => (status === 404 ? {} : undefined) } }));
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

    /** What a new chat on a machine can be of, the last used first. */
    projectsOn: (machine: string): { name: string; cwd: string }[] =>
      rowsOf(machine, "project").filter((p) => p.cwd && p.project !== "none" && !p.outside && !p.archived).sort((a, b) => Number(b.seen) - Number(a.seen)).map((p) => ({ name: p.name.split(/[\\/]/).pop() || p.name, cwd: String(p.cwd) })),
    /** What a new worktree of a folder's repository by that name would be, read now. */
    planPlace: async (machine: string, cwd: string, name: string) => (await send(machine, `/git/places/new?cwd=${encodeURIComponent(cwd)}&name=${encodeURIComponent(name)}`, { again: {} })).said,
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
      await press(chat, [chat], () => ({ agent }), () => send(chat.machine, `/sessions/${at(chat.chain)}/subagents/${at(agent)}/seen`, { method: "POST", body: {}, again: { been: gone } }));
    },

    /** The person's answer to an ask. `lifts`: its chat may change files from here on, asking first. */
    answer(ask: Waits, { next, ...answer }: Answer, lifts = false): Promise<Done> {
      let still = "";
      return settle(ask, async () => {
        if (lifts) {
          await send(ask.machine, `/sessions/${at(ask.chain)}/settings`, { method: "PATCH", body: { patch: { loop: { permissions: "ask" } } }, again: {} });
          still = "Its chat asks before changes now";
        }
        await reply(ask, answer);
        // A plan's turn ends with its answer; into the turn that a call was refused in they go at once, where it takes one.
        if (next) void box.post(ask, next, ask.kind === "plan" ? "when-done" : "next-step");
        return "";
      }, () => still);
    },
    /** What a yes may keep for later is kept, and then the yes is given. */
    always(ask: Permission): Promise<Done> {
      const { item, body, project } = ask.rule!;
      let still = "";
      return settle(ask, async () => {
        if (item) await send(ask.machine, `/memory/items/${encodeURIComponent(item)}`, { method: "POST", body: { status: "confirmed" }, again: {} });
        else await send(ask.machine, `/sessions/${at(ask.chain)}/rules/always`, { method: "POST", body, again: {} });
        still = `Always allowed in this ${project ? "project" : "chat"}`;
        await reply(ask, { choice: "allow" });
        return still;
      }, () => still);
    },
    /** Their chat's mode is another one: each call that waits for a yes is judged again under it, and one it still asks about waits on. */
    async judged(chat: Place, mode: string, waits: readonly Waits[]): Promise<void> {
      const words = switchWords(mode);
      if (!words) return;
      const root = `/sessions/${at(chat.chain)}`;
      const calls = waits.filter((one): one is Permission => one.kind === "permission" && !!one.by);
      const out = await Promise.allSettled(calls.map(({ by, id, agent }) => {
        if (by === "run") return send(chat.machine, `${root}/asks/${encodeURIComponent(id)}/answer`, { method: "POST", body: { outcome: "switched" }, again: HEARD });
        if (by === "agent") return send(chat.machine, `${root}/subagents/${encodeURIComponent(agent!)}/answer`, { method: "POST", body: { answer: words, modeSwitch: true }, again: HEARD });
        return send(chat.machine, `${root}/turns`, { method: "POST", body: { content: words, modeSwitch: true, stream: true, sendId: newSend() }, begins: true, again: { been: ({ body }) => (body?.sent ? {} : undefined) } });
      }));
      // One that was answered meanwhile waits no more.
      const failed = out.find((one) => one.status === "rejected" && !isOver(one.reason));
      if (failed?.status === "rejected") throw failed.reason;
    },
    /** A rule the chat goes by is let go: its agent asks again. With the chat's settings as they are after it. */
    async forget(chat: Place, rule: RuleRow): Promise<Done & { settings: unknown }> {
      const { said } = await send(chat.machine, `/sessions/${at(chat.chain)}/rules/forget`, { method: "POST", body: rule });
      return { words: "Forgotten: its agent asks again next time", settings: said };
    },
    /** A secret, kept where its machine keeps it: said how, or why it was not. It is held nowhere here, and never sent twice. */
    async keep(ask: Secret, value: string): Promise<Done> {
      const cut = ask.id.lastIndexOf(".");
      const gone = () => changes.lay([ask], () => ({ answered: rowOfWaits(ask) })).done();
      const { said } = await send(ask.machine, `/runs/${at(ask.id.slice(0, cut))}/asks/${encodeURIComponent(ask.id.slice(cut + 1))}/secret`, { method: "POST", body: { value } }).catch(async (why) => {
        if (!(await wentBy(ask, why))) throw why;
        gone();
        return { said: null };
      });
      if (!said) return { words: OVER };
      if (!said.kept) throw new Refused(String(said.said || "It was not kept"));
      gone();
      return { words: String(said.said || "Kept") };
    },
    offer: (offer: Offer, how: OfferAnswer): Promise<Done> => settle(offer, async () => {
      const chat = `/sessions/${at(offer.chain)}`;
      if (offer.kind === "held") {
        const { said } = await send(offer.machine, `${chat}/held-launches/${encodeURIComponent(offer.id)}`, { method: "POST", body: { answer: how }, again: HEARD });
        const failed: string[] = said.hold?.failed ?? [];
        return failed.length ? `Not started: ${failed.join("; ")}` : how === "always" ? "Sub-agents start without asking in this chat from now on" : "";
      }
      if (offer.kind === "worker") {
        const starts = typeof how === "object";
        const { said } = await send(offer.machine, `${chat}/worker-choices/${encodeURIComponent(offer.id)}`, { method: "POST", body: starts ? { answer: "start", ...how } : { answer: "cancel" }, again: HEARD });
        return starts && said.choice ? workerAnswered(offer.worker, said.choice) : "";
      }
      const { side } = offer;
      if (how === "decline") {
        // One that is not cleared is refused only where it stands no more.
        await send(offer.machine, `${chat}/graph/side-offer/ignore`, { method: "POST", body: { at: side.at }, again: { been: ({ status }) => (status === 409 ? {} : undefined) } });
        return "";
      }
      // The room as it is at the press: where it is full, nothing is asked for.
      const facts = await read(offer, `${chat}/graph/side-run`);
      const room = roomWords(facts, side.tasks.length);
      if (!room.fits) throw new Refused(`Nothing started: ${room.words}`);
      const { said } = await send(offer.machine, `${chat}/graph/side-run`, { method: "POST", body: acceptBody(side, side.model, facts), again: HEARD });
      return Array.isArray(said.started) ? sideStartedWords(said.later ? side.tasks.map((task) => task.id) : said.started, !!said.later, said.refused ?? []) : "";
    }),
    /** What its machine says of a held sub-agent on that model, before it starts there. */
    async worker(offer: Offer, model: string): Promise<WorkerPreview> {
      return (await read(offer, `/sessions/${at(offer.chain)}/worker-choices/${encodeURIComponent(offer.id)}?model=${encodeURIComponent(model)}`)).target;
    },
    /** How long an offer still waits before it answers itself, in ms: its machine's clock is not this phone's. Null for one that waits for the person alone, or is there no more. */
    async left(offer: Offer): Promise<number | null> {
      const chat = `/sessions/${at(offer.chain)}`;
      if (offer.kind === "held") {
        const held = (await read(offer, `${chat}/held-launches`)).holds.find((one: { id: string }) => one.id === offer.id);
        return held && !held.paused ? Number(held.left) : null;
      }
      if (offer.kind !== "side" || offer.side.until === undefined) return null;
      return offer.side.until - Number((await read(offer, `${chat}/graph/side-run`)).now);
    },
    /** The message of a chat's newest turn, which failed, sent again. */
    again: async (chat: Place, turn: number): Promise<Done> => resend(chat, turn, await failedOf(chat, turn)),
    /**
     * …on another account of its machine's: the chat's model is the same one there from here on, or the first it offers.
     * A watcher's own message goes again where it failed alone.
     */
    async goOn(chat: Place, turn: number, { upstream, name, went }: { upstream: string; name: string; went: string }): Promise<Done> {
      const [failed, was, { models, data }] = await Promise.all([failedOf(chat, turn), modelOf(chat), read(chat, "/models?all=1")]);
      if (failed.wake) throw new Refused("This message is not sent again from here: open its chat on the computer");
      const tail = (id: string) => id.slice(id.indexOf("/") + 1);
      const there = (models ?? data ?? []).filter((one: any) => one.upstream === upstream && one.codingAgent && one.source !== "effort-variant");
      const to = there.find((one: any) => tail(String(one.id)) === tail(was)) ?? there[0];
      if (!to) throw new Refused(`${name} offers no model right now: its models are read again once it starts`);
      await send(chat.machine, `/sessions/${at(chat.chain)}/settings`, { method: "PATCH", body: { patch: { model: { name: String(to.id) } } }, again: {} });
      return resend(chat, turn, failed, went).catch((why: Error) => { throw new Refused(`The chat runs on ${name} now, but its message did not go: ${why.message}`); });
    },
    /** Spends a credit of an account's on its plan. It is asked for once: a lost answer is not asked for again. */
    async reset(machine: string, upstream: string): Promise<Done & { free: boolean }> {
      const { said } = await send(machine, `/agent-accounts/${encodeURIComponent(upstream)}/reset-credit`, { method: "POST" });
      return { words: resetOutcomeWords(said?.outcome), free: said?.outcome === "reset" || said?.outcome === "alreadyRedeemed" };
    },
    ...createRoom({ send }),
    ...createRuns({ send }),
    ...createAgents({ send }),
    /** What a finished turn of a chat's changed and made. */
    async outcome(chat: Place, turn: number): Promise<Outcome> {
      // Nothing to read is nothing; a machine that did not answer is asked another time.
      const told = (path: string) => read(chat, path).catch((why: Refused) => { if (!why.status) throw why; });
      const [changed, made] = await Promise.all([told(`/memory/sessions/${at(chat.chain)}/changes?turn=${turn}&first=1`), told(`/sessions/${at(chat.chain)}/made`)]);
      const { files = 0, added = 0, removed = 0 } = changed?.totals ?? {};
      return { files, added, removed, made: (made?.made ?? []).filter((one: { turn?: number; closed?: boolean }) => one.turn === turn && !one.closed).length };
    },
    /** The person's marks on the lists of what it made and looked at. With the lists as they stand then. */
    markSeen: async (chat: Place, change: Mark["change"]): Promise<Lists> => (await send(chat.machine, `/sessions/${at(chat.chain)}/made`, { method: "POST", body: change, again: {} })).said,
  };
}
export type Acts = ReturnType<typeof createActs>;
