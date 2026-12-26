// @ts-check
// A new chat opened with something in it: in a project, on a board's task, with words of a page, handed over from the
// Space, or to show a bug again.
import { state, chatOf, draftFor, saveDraft } from "../state.js";
import { openHowSheet } from "../how-sheet.js";
import { leaving } from "../lib/leave-guard.js";
import { pickPlace, placeChoices } from "../space/pick-place.js";
import { givenWorktreeChoice, newWorktreeChoice } from "../conversation/works-in.js";
import { boxFilesOf, readTaskFiles, reproLane, reproduceWords } from "../lib/space-view.js";

/** @param {import("../app.js").Page} page */
export function createNewTask(page) {
  const { agentCards, composer, sessionChat, toast, widgetContext } = page;

  /**
   * The sheet How earlier turns are kept (proposal_ux §4.12 step 4) for the open chat: its own level where it has a
   * session, and your defaults. A default written there reaches the open chat at once.
   * @param {import("../how-sheet.js").HowLevel} [level]
   */
  function openHow(level) {
    const c = sessionChat();
    openHowSheet({
      how: c ? widgetContext : null,
      chainId: c ? String(c.chainId) : null,
      models: () => state.models || [],
      onToast: (msg, kind) => toast(msg, kind),
      onChanged: () => { const x = sessionChat(); if (x) void page.refreshSessionDoc(x); },
      ...(level ? { level } : {}),
    });
  }

  /**
   * The project a chat belongs to: its session's, as the list names it, else the project whose folder it is; null where
   * neither names one yet.
   * @param {any} chat
   */
  function projectOfChat(chat) {
    const listed = chat?.chainId ? (state.sessions || []).find((/** @type {any} */ s) => s.id === chat.chainId)?.project : null;
    if (listed && listed !== "none") return String(listed);
    const key = (/** @type {unknown} */ p) => String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    const p = chat?.cwd ? (state.projects || []).find((/** @type {any} */ x) => x.cwd && key(x.cwd) === key(chat.cwd)) : null;
    return p ? String(p.id) : null;
  }

  /**
   * The Start in a project's folder, the Space's New chat here… and, on a new worktree, its New lane…: one press fills it,
   * nothing runs until Send (rule 1).
   * @param {string} cwd @param {boolean} lane
   * @param {string | null} [model]  the Space's model, where it has one (the owner's of 11-04): the chat starts on it
   */
  function newChatIn(cwd, lane, model = null) {
    void leaving(() => {
      page.pushNextAddress = true;
      page.newChat({ cwd, ...(model ? { model } : {}), ...(lane ? { worksIn: newWorktreeChoice(cwd, composer.draft?.() || "") } : {}) });
      page.leaveScreen();
    });
  }

  /**
   * The Space's Start a chat on this… (proposal_ux §4.14): the Start in the task's folder, the task's words in its box;
   * the chat takes the task — its own, in Doing — as its first send makes it (`ensureSession`). Nothing runs until Send
   * (rule 1).
   * @param {string} project @param {{ id: string, title: string, line: string }} task @param {string} cwd
   * @param {{ space: string } | null} [from]  handed from a Space of your own to run here (A4)
   * @param {string | null} [model]  the Space's model, where it has one (the owner's of 11-04)
   */
  function startOnTask(project, task, cwd, from = null, model = null) {
    void leaving(() => {
      page.pushNextAddress = true;
      const chat = page.newChat({ cwd, fresh: true, ...(model ? { model } : {}) });
      chat.spaceTask = { project, id: task.id };
      if (from) chat.from = from;
      const words = task.line ? `${task.title}\n\n${task.line}` : task.title;
      saveDraft(chat, words);
      composer.setDraft(words);
      page.leaveScreen();
      void boxTaskFiles(project, task, () => chatOf(state.currentId) === chat);
    });
  }

  /**
   * A board task's files in the box of the chat it went to (the owner's of 11-02), read from its Space once that chat is
   * on screen, each taken as a dropped file is — while the chat stays on screen. Those a box does not take stay on the
   * card, said in words; one that could not be read is said, and the rest go in all the same. Nothing is sent.
   * @param {string} project @param {{ id: string, files?: import("../lib/space-view.js").TaskFile[] }} task @param {() => boolean} still
   */
  async function boxTaskFiles(project, task, still) {
    const { takes, left } = boxFilesOf(task);
    if (left.length) toast(`${left.join(", ")} ${left.length === 1 ? "stays" : "stay"} on the card: a chat takes pictures, PDFs and text files`);
    if (!takes.length) return;
    const { files, failed } = await readTaskFiles(project, task.id, takes, (url) => fetch(url));
    for (const w of failed) toast(w, "err");
    if (files.length && still()) await composer.attachFiles(files);
  }

  /**
   * The Start in a folder with words in its box: the Space's Catch me up… (HarnessV4_Space_Plan SG-D3) — on a new
   * worktree with `lane`, a card a dashboard put on the board picked up (S4c), named by the words; a lane's name for a
   * pulled issue's Start a chat on this (the Space Apps plan of 10-29: "lin-42"). Nothing runs until Send (rule 1).
   * @param {string} cwd @param {string} words @param {boolean | string} [lane]
   * @param {{ space: string } | null} [from]  handed from a Space of your own to run here (A4)
   * @param {string | null} [model]  the Space's model, where it has one (the owner's of 11-04)
   */
  function startWithWords(cwd, words, lane = false, from = null, model = null) {
    void leaving(() => {
      page.pushNextAddress = true;
      const chat = page.newChat({ cwd, fresh: true, ...(model ? { model } : {}), ...(lane ? { worksIn: typeof lane === "string" ? givenWorktreeChoice(cwd, lane) : newWorktreeChoice(cwd, words) } : {}) });
      if (from) chat.from = from;
      saveDraft(chat, words);
      composer.setDraft(words);
      page.leaveScreen();
    });
  }

  /**
   * Work that starts in a Space but may belong to a project (HarnessV4_SpacesPlugins_Plan A4): from a Space of your own,
   * where the chat runs is asked first — the Space itself, a project, another Space (space/pick-place.js) —, and a chat
   * that runs elsewhere remembers the Space, whose What happened says each time it finishes; from a project's Space, the
   * chat starts in `cwd` and asks nothing. A task of the board goes with the chat (`task`). Nothing runs until Send (rule 1).
   * @param {string} from  the Space's project @param {string} cwd @param {string} words
   * @param {{ id: string, title: string, line: string } | null} [task]
   * @param {string | null} [model]  the Space's model, where it has one (the owner's of 11-04): the chat starts on it,
   *   wherever it runs
   */
  async function handFromSpace(from, cwd, words, task = null, model = null) {
    const own = page.sidebar.ownSpaces();
    if (!own.some((o) => o.project === from)) return task ? startOnTask(from, task, cwd, null, model) : startWithWords(cwd, words, false, null, model);
    const projects = (state.projects || []).map((/** @type {any} */ p) => ({ id: String(p.id), name: String(p.name || p.cwd || p.id), cwd: String(p.cwd || "") }));
    const what = words.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "";
    const p = await pickPlace({ here: from, choices: placeChoices(from, projects, own), what: what.length > 160 ? `${what.slice(0, 159)}…` : what });
    if (!p) return;
    const origin = p.id === from ? null : { space: from };
    if (task) startOnTask(from, task, p.cwd, origin, model);
    else startWithWords(p.cwd, words, false, origin, model);
  }

  /**
   * Reproduce… (HarnessV4_Space_Plan S7-D2, the mock's screen 14): the Start in the report's project folder on a new lane
   * `repro/<key>`, its box addressed to the Builder — where Agents has it — with the report's words, and the chat's agents
   * working in the lane itself (Their own worktree for edits off, with its ↺): the failing test lands in the lane. Nothing
   * runs until Send (rule 1).
   * @param {string} cwd @param {import("../lib/space-view.js").ReproReport} report
   * @param {string | null} [model]  the Space's model, where it has one (the owner's of 11-04)
   */
  function reproduceIn(cwd, report, model = null) {
    const builder = agentCards.all().some((c) => c.tag === "builder");
    const words = reproduceWords(report, { builder });
    void leaving(() => {
      page.pushNextAddress = true;
      const chat = page.newChat({ cwd, ...(model ? { model } : {}), worksIn: givenWorktreeChoice(cwd, reproLane(report.title)), held: { "subagents.worktree": false } });
      saveDraft(chat, words);
      composer.setDraft(words);
      page.leaveScreen();
    });
  }

  /**
   * A chat opened with words first in its box: a draft's Ask for a change… (HarnessV4_Space_Plan S5c, S5-D9) in the chat
   * that wrote it; a board task sent to a chat of a lane, its files with it (`task`). What its box held stays, after
   * them. Nothing is sent until Send (rule 1).
   * @param {string} chain @param {string} words
   * @param {{ project: string, task: import("../lib/space-view.js").SpaceTask }} [task]
   */
  function askInChat(chain, words, task) {
    if (page.wordsThere(chain, words, !!task?.task.files?.length)) return;
    const had = draftFor({ chainId: chain });
    saveDraft({ chainId: chain }, had && !had.startsWith(words) ? `${words}\n\n${had}` : had || words);
    void page.openChain(chain).then((opened) => { if (opened && task) void boxTaskFiles(task.project, task.task, () => chatOf(state.currentId)?.chainId === chain); });
  }

  return { projectOfChat, askInChat, openHow, newChatIn, startOnTask, startWithWords, handFromSpace, reproduceIn };
}
