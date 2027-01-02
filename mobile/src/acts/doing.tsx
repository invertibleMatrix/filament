// The acts as the lists' menus press them: each says how it went, and one that asks first opens its sheet.
import * as Clipboard from "expo-clipboard";
import { createContext, use, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { routeFor } from "../../../src/ui/harness/lib/router.js";
import { LibraryPage, type LibraryId } from "../around/Library";
import { LimitsSheet } from "../around/LimitsSheet";
import { SearchSheet } from "../around/SearchSheet";
import { Settings } from "../around/Settings";
import { NEW } from "../chat/fresh";
import { ListsProvider, type Acts } from "../chats/desk";
import type { Chat } from "../chats/types";
import { chatKey } from "../../../src/ui/rules/family.js";
import { fromAnywhere } from "../machines/link";
import { useMine } from "../machines/mine";
import { useDeep } from "../move/Deep";
import { usePages } from "../move/Pages";
import { AgentPage } from "../panes/agents/AgentPage";
import { AgentsPage } from "../panes/agents/AgentsPage";
import { ArtifactPage } from "../panes/artifact/ArtifactPage";
import { DrawingPage } from "../panes/artifact/DrawingPage";
import { BrowserPage } from "../panes/browser/BrowserPage";
import { ChangesPage } from "../panes/changes/ChangesPage";
import { FilesPage } from "../panes/files/FilesPage";
import { PlanPage } from "../panes/plan/PlanPage";
import { ThreadsPage } from "../panes/plan/ThreadsPage";
import { TerminalPage } from "../panes/terminal/TerminalPage";
import { useSheet } from "../parts/Sheet";
import { useStore } from "../store/store";
import { useToast } from "../parts/Toast";
import { Asks, Reviews, type Done, type MoveTo, type ProjectAt } from "./acts";
import { withAsked } from "../composer/attach";
import type { Place } from "./changes";
import { ElsewhereSheet } from "./elsewhere";
import { ChildSheet, ForkSheet } from "./made";
import { MoveSheet } from "./moves";
import { ArchiveSheet, RenameSheet, SureSheet } from "./sheets";
import { WorktreeSheet } from "./worktree";

/** What the acts do on the screen: a sheet opened, a page over the others, a chat shown. */
type Screen = { open: (sheet: ReactNode) => void; deep: (page: ReactNode, edge?: boolean) => void; show: () => void };
const Below = createContext<RefObject<Screen | null> | null>(null);

const NO_NOTE = { get: () => ({ key: "" }), subscribe: () => () => {} };
const keyOf = ({ key }: { key: string }) => key;

/** Stands where sheets open and pages turn, for the acts, which stand above both, and for a pressed note, which goes to its chat from wherever the app is. */
export function Asking() {
  const at = use(Below)!;
  const { open, close } = useSheet();
  const { open: deep, clear } = useDeep();
  const { go } = usePages();
  const { notes, view } = useMine();
  useEffect(() => {
    at.current = { open, deep, show() { clear(); go(2); } };
    return () => { at.current = null; };
  }, [at, clear, deep, go, open]);
  const pressed = useStore(notes?.pressed ?? NO_NOTE, keyOf);
  useEffect(() => {
    if (!pressed) return;
    notes!.taken();
    close();
    view.set({ chat: pressed });
    at.current?.show();
  }, [at, close, notes, pressed, view]);
  return null;
}

/** What each page still to come does with a press, said in its words. */
const LATER: Record<string, string> = { space: "A Space's page", folders: "Folders and worktrees", watch: "A watcher", reload: "Reload", "load-into": "Load into a new chat" };

export function Lists({ children }: { children: ReactNode }) {
  const { box, desk, view, acts: doing, fresh, pieces, wire } = useMine();
  const say = useToast();
  const screen = useRef<Screen>(null);
  const acts = useMemo<Acts>(() => {
    const open = (sheet: ReactNode) => screen.current?.open(sheet);
    const showKey = (chat: string) => {
      view.set({ chat });
      screen.current?.show();
    };
    const show = ({ machine, chain }: Place) => showKey(chatKey(machine, chain));
    const told = (done: Done | null | void) => { if (done?.words) say(done.words, done.undo && (() => run(done.undo!())), done.back); };
    const over = (done: Promise<Done | null | void>) => done.then(told, (why: Error) => say(why.message));
    const run = (done: Promise<Done | null | void>) => void over(done);
    const silent = (done: Promise<unknown>) => run(done.then(() => {}));
    const copy = (text: string, what: string) => silent(Clipboard.setStringAsync(text).then(() => say(`Copied ${what}`), () => { throw new Error(`Could not copy ${what}`); }));

    function archive(chat: Chat) {
      const ask = (asked?: Asks["ask"]) => open(<ArchiveSheet chat={chat} asked={asked} read={() => doing.archiveAsked(chat)} onPick={(ask, threads) => run(doing.archive(chat, ask ?? undefined, threads))} />);
      if (doing.about(chat).threads) ask();
      else run(doing.archive(chat).catch((why) => {
        if (!(why instanceof Asks)) throw why;
        ask(why.ask);
      }));
    }
    /** Its preview, and the move. One whose Undo changes more than it did is read first too. */
    function move(chat: Chat, to?: MoveTo) {
      const moved = (done: Done) => told(done.undo ? { ...done, undo: () => done.undo!().catch((why) => {
        if (!(why instanceof Reviews)) throw why;
        move(chat, { undo: why.undo });
        return { words: "" };
      }) } : done);
      open(<MoveSheet chat={chat} to={to} targets={doing.about(chat).targets} plan={(where) => doing.planMove(chat, where)} move={(where, plan) => doing.move(chat, where, plan).then(moved)} />);
    }
    const fork = (chat: Chat, turn?: number) =>
      open(<ForkSheet chat={chat} read={() => doing.forkable(chat, turn)} make={(asked) => doing.fork(chat, asked).then((done) => { say(done.words); return done.chat; })} onMade={show} />);
    const asks: Record<string, (chat: Chat) => void> = {
      unarchive: (chat) => run(doing.unarchive(chat)),
      "move-project": (chat) => move(chat),
      "move-undo": (chat) => move(chat, { undo: doing.about(chat).row.projectMove }),
      "move-back": (chat) => {
        const back = doing.about(chat).targets.find((project) => project.id === doing.about(chat).row.previousProject);
        move(chat, back && (back.outside ? { outside: true } : { to: back.id }));
      },
      "move-cancel": (chat) => run(doing.cancelMove(chat)),
      worktree: (chat) => open(
        <WorktreeSheet
          chat={chat} folder={doing.about(chat).folder} places={() => doing.worktrees(chat)} copied={() => doing.copied(chat)}
          plan={(to) => doing.planWorktree(chat, to)} move={(to, plan) => doing.toWorktree(chat, to, plan).then(told)}
        />,
      ),
      "move-on": (chat) => {
        const calls = doing.movingOn(chat);
        const going = (move: any) => {
          say(`${chat.title} is on its way to ${move.to.name}`);
          run(calls.end(move.transfer));
        };
        open(<ElsewhereSheet chat={chat} on={wire.at(chat.machine)?.machine().name ?? "its computer"} calls={calls} model={() => doing.model(chat)} onGoing={going} />);
      },
      rename: (chat) => open(<RenameSheet chat={chat} onName={(title) => silent(doing.rename(chat, title))} />),
      delete: (chat) => {
        const copy = !!doing.about(chat).away;
        const asked = doing.askedAt(chat);
        open(<SureSheet title={copy ? "Delete the copy?" : "Delete this chat?"} sub={chat.title} read={() => doing.deletes(chat, asked)} yes={copy ? "Delete the copy" : "Delete"} onYes={() => run(doing.remove(chat, asked))} />);
      },
      detach: (chat) => run(doing.detach(chat)),
      child: (chat) => open(<ChildSheet chat={chat} make={(title, tell) => doing.child(chat, title, tell)} onMade={show} />),
      fork: (chat) => fork(chat),
      "copy-path": (chat) => copy(doing.about(chat).folder, "the path"),
      "copy-chat-path": (chat) => {
        const line = wire.at(chat.machine);
        const at = [line?.standing.get().way, ...(line?.machine().origins ?? [])].find((way) => way && !fromAnywhere(way));
        copy(`${at ?? ""}/ui/harness.html${routeFor("task", { id: chat.chain })}`, "the chat path");
      },
      "copy-id": (chat) => copy(chat.chain, "the session ID"),
    };
    const inProject: Record<string, (at: ProjectAt) => void> = {
      "new-chat": ({ machine, name, cwd, real }) => {
        fresh.choose({ machine, project: real && cwd ? { name, cwd } : null, own: false });
        showKey(NEW);
      },
      "copy-path": (at) => copy(at.cwd, "the path"),
      "make-space": (at) => run(doing.makeSpace(at)),
      "bring-space": (at) => run(doing.bringSpace(at)),
      "delete-space": (at) => open(<SureSheet title={`Delete ${at.name}'s Space?`} sub={`On ${at.on}`} read={() => doing.goes(at, "space")} yes="Delete Space" onYes={() => run(doing.removeSpace(at))} />),
      archive: (at) => run(doing.archiveProject(at)),
      unarchive: (at) => run(doing.unarchiveProject(at)),
      delete: (at) => open(<SureSheet title={`Delete ${at.name}?`} sub={`On ${at.on}`} read={() => doing.goes(at, "project")} yes="Delete" onYes={() => run(doing.removeProject(at))} />),
    };
    const opens: Record<string, (id: string) => void> = {
      chat: showKey,
      "new-chat": () => showKey(NEW),
      search: () => open(<SearchSheet />),
      settings: () => screen.current?.deep(<Settings />),
      library: (id) => (id === "accounts" ? open(<LimitsSheet />) : screen.current?.deep(<LibraryPage id={id as LibraryId} />)),
    };
    const later = (what: string) => say(`${LATER[what] ?? "This"} comes with a later part`);
    const on = (act: (chat: Chat) => void) => (key: string) => {
      const chat = desk.get().chats[key];
      if (chat) act(chat);
      else say("This chat is gone");
    };
    return {
      about: (chat: Place) => doing.about(chat),
      pin: (key, pinned) => on((chat) => silent(doing.pin(chat, pinned)))(key),
      unread: on((chat) => silent(doing.unread(chat))),
      archive: on(archive),
      clearDone: (chats) => run(doing.clear(chats)),
      seen: (chat, agent) => run(agent ? doing.seeAgent(chat, agent) : doing.clear([chat])),
      agent: (chat, agent) => screen.current?.deep(<AgentPage key={agent} place={chat} agent={agent} />),
      agents: (chat) => screen.current?.deep(<AgentsPage place={chat} />),
      async askSaved(chat, asked, files) {
        const back = (words: string) => {
          // What was written meanwhile stays, after it.
          box.write(chat, [words, box.draft(chat).trim()].filter(Boolean).join("\n\n"));
          box.attach(chat, [...files, ...box.files(chat)]);
        };
        try {
          const { first, words, left } = await doing.askSaved(chat, asked, await withAsked(files, pieces));
          if (left) back(left);
          if (words) say(words);
          if (first) screen.current?.deep(<AgentPage key={first} place={chat} agent={first} />);
          else screen.current?.deep(<AgentsPage place={chat} />);
        } catch (why) {
          back([...asked.tags.map((tag) => `@${tag}`), asked.changes, asked.question].filter(Boolean).join(" "));
          say((why as Error).message);
        }
      },
      artifact: (machine, name, made) => screen.current?.deep(<ArtifactPage machine={machine} name={name} made={made} />, true),
      browser: (chat) => screen.current?.deep(<BrowserPage place={chat} />, true),
      changes: (chat) => screen.current?.deep(<ChangesPage place={chat} />),
      plan: (chat) => screen.current?.deep(<PlanPage place={chat} />),
      threads: (chat) => screen.current?.deep(<ThreadsPage place={chat} />),
      terminal: (chat) => screen.current?.deep(<TerminalPage place={chat} />, true),
      files: (chat) => screen.current?.deep(<FilesPage place={chat} />),
      write(chat, words, between = "\n\n") {
        const was = box.draft(chat);
        box.write(chat, was.trim() ? was.trimEnd() + between + words : words);
        show(chat);
      },
      drawing: (made, title) => screen.current?.deep(<DrawingPage made={made} title={title} />, true),
      answer: (ask, answer, lifts) => run(doing.answer(ask, answer, lifts)),
      always: (ask) => run(doing.always(ask)),
      keep: (ask, value) => doing.keep(ask, value).then(told),
      offer: (offer, how) => doing.offer(offer, how).then((done) => { told(done); return done.over ? new Error(done.words) : null; }, (why: Error) => { say(why.message); return why; }),
      left: (offer) => doing.left(offer),
      worker: (offer, model) => doing.worker(offer, model),
      again: (chat, turn) => over(doing.again(chat, turn)),
      goOn: (chat, turn, to) => over(doing.goOn(chat, turn, to)),
      async reset(machine, upstream) {
        const done = await doing.reset(machine, upstream).catch((why: Error) => ({ words: why.message, free: false }));
        say(done.words);
        return done.free;
      },
      forkAt: (key, turn) => on((chat) => fork(chat, turn))(key),
      copy,
      ask: (what, about) => (Object.hasOwn(opens, what) ? opens[what]!(about) : Object.hasOwn(asks, what) ? on(asks[what]!)(about) : later(what)),
      projects: (project) => {
        const { machine: only, archived } = view.get();
        const one = desk.get().machines?.some(({ id }) => id === only);
        return doing.projects(project).filter((at) => (archived || !at.archived) && (!one || at.machine === only));
      },
      inProject: (what, at) => (Object.hasOwn(inProject, what) ? inProject[what]!(at) : later(what)),
    };
  }, [box, desk, doing, fresh, pieces, say, view, wire]);
  return <Below value={screen}><ListsProvider desk={desk} view={view} acts={acts}>{children}</ListsProvider></Below>;
}
