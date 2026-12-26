// @ts-check
// A new chat: its mode, effort and model as the person starts them, the session made at its first message, and the folder
// it works in.
import { api } from "../lib/api.js";
import { state, chatOf, putChat, parkedNewChat, newChatId, lastModel, newChatModelPref, startModel, applySessionView, draftFor, saveDraft, draftFilesFor, saveDraftFiles, holdStartDraft, startFolder } from "../state.js";
import { GUEST } from "../lib/visit.js";
import { paintBand } from "../panes/changes.js";
import { hostFolder } from "../lib/host-profile.js";
import { sessionStartBody, repositoryRefusal } from "../session-start.js";
import { watchCheckout } from "../lib/worktree-sets.js";

/** @param {import("../app.js").Page} page */
export function createNewChat(page) {
  const { armSessionView, claimWriting, composer, folderIn, headerModule, packMoved, showStanding, sidebar,
    startChoiceOf, toast, transcript, views } = page;

  /** Read "New chats start in" (HS-D48) and your defaults' effort, and show them on the unborn chat that stands on them.
   *  A read that fails keeps what was read before: the create call sends neither untouched, so the server's values
   *  decide anyway. */
  async function loadNewChatMode() {
    try {
      const flat = (await api("/defaults/settings"))?.flat || {};
      const mode = flat["loop.permissions"];
      const effort = flat["model.effort"];
      state.newChatMode = typeof mode === "string" && mode ? mode : null;
      state.newChatCodexSpeed = flat["model.codexSpeed"];
      state.newChatEffort = typeof effort === "string" && effort ? effort : null;
    } catch {
      return;
    }
    composer.newChatDefaultsRead();
    const chat = chatOf(state.currentId);
    if (chat) showStanding(chat);
  }

  /**
   * The chat as its create says its effort (`sessionStartBody`): picked in it, or on a model whose ids spell the level
   * (`effortInName`), where none goes as null so your defaults' level is never added to the member's id.
   * @param {any} chat
   */
  const effortSaid = (chat) => (chat.effortTouched || !composer.effortInName() ? chat : { ...chat, effortTouched: true });

  /**
   * The chat's session on the server, created at the first send (`POST /api/sessions`): the folder becomes the
   * project, the model the session's `model.name`, and the chat starts from your defaults with the Start board's (D15,
   * HarnessV3-NewTask) held changes over them, in the same body — `loop.permissions` only when a mode was picked for the
   * chat (HarnessV4_Settings_Plan HS-D48), and `model.effort`. The address follows.
   * The session is named by the server: the first line of its first message that reaches the model (`autoTitle`), never
   * a command Filament answers (backlog 18) — so a send's create call carries no title of its own. A session made for a
   * question to saved agents has no such message yet: its `title` is the question.
   * @param {any} chat @param {string} model
   * @param {string} [permissions]  the composer's permission mode, written into the document's `loop.permissions`
   * @param {string} [effort]  the composer's effort level, written into `model.effort`
   * @param {string} [title]  the session's name, where its first message is not what names it
   * The rest of the composer's held tuning (fast mode, the window, extended thinking) rides the same body.
   * One session per chat: a send while the chat's session is being made — another Enter, a question to saved agents —
   * waits for that one (`chat.making`), and makes none of its own.
   */
  async function ensureSession(chat, model, permissions = "", effort = "", title = "") {
    if (chat.chainId) return chat.chainId;
    chat.making ||= makeSession(chat, model, permissions, effort, title).finally(() => {
      chat.making = null;
      // One not made after all: Filament may have started again with another pack meanwhile.
      if (!chat.chainId && chat.id === state.currentId) packMoved();
    });
    if ((!chat.cwd || chat.worksIn?.repositories) && chat.id === state.currentId) transcript.refreshFolder();
    return chat.making;
  }

  /**
   * The chat's session made (`ensureSession`): created on the server, then the chat's own — its id, its model, its
   * drafts, the folder it works in, its view.
   * @param {any} chat @param {string} model @param {string} permissions @param {string} effort @param {string} title
   * @returns {Promise<string>}
   */
  async function makeSession(chat, model, permissions, effort, title) {
    holdStartDraft(chat);
    const choice = chat.worksIn;
    if (choice?.repositories) {
      const issue = repositoryRefusal(chat, chat.cwd);
      if (issue) throw new Error(issue);
    }
    const body = sessionStartBody(startChoiceOf(chat), chat.cwd, model, title, permissions, effort, composer.heldSettings());
    // Take the settings and hold the draft before waiting for Everything. The draft keeps its original key until
    // the session exists, even if another chat opens or the first send fails.
    if (!chat.cwd && !GUEST) {
      const home = await api("/memory/projects/everything", { method: "POST", body: {} });
      if (!home?.cwd) throw new Error("No folder was returned for No Project");
      body.cwd = home.cwd;
      state.outsideProject = { id: home.project, cwd: home.cwd };
      sidebar.load();
    }
    const request = api("/sessions", { method: "POST", body });
    const row = await (choice?.repositories ? watchCheckout(choice, request) : request);
    if (title) chat.title = row.title || title;
    // What was typed while the session was made goes with the chat to its session's draft, and the files attached with
    // it. It is read before the chat's folder can move to a worktree: the Start's words are kept with the folder they were
    // typed in (state.js startKept), and words of another folder's Start stay that Start's.
    const typed = draftFor(chat);
    if (typed) saveDraft(chat, "");
    const attached = draftFilesFor(chat);
    if (attached.length) saveDraftFiles(chat, []);
    // Where the chat works (HarnessV4_Git_Plan step 5): the place picked for it, or the worktree made for it, is its
    // folder from now on; the header's folder follows.
    if (choice || !chat.cwd) {
      delete chat.worksIn;
      chat.cwd = row.cwd || body.cwd;
      if (chat.id === state.currentId) headerModule.setChat(chat);
    }
    chat.chainId = row.id;
    chat.model = row.model || model;
    delete chat.backingTouched;
    if (chat.id === state.currentId) claimWriting();
    // The project the archive filed it in: its sidebar row stands there before the archive lists it, where a chat in a
    // new worktree has no other chat in its folder to borrow it from (HarnessV4_Git_Plan GW-D54).
    chat.projectId = row.projectId || null;
    if (choice?.repositories && chat.id === state.currentId) paintBand();
    // A chat started on a task of its project's Space takes it: the chat's own, in Doing (proposal_ux §4.14).
    if (chat.spaceTask) {
      const t = chat.spaceTask;
      delete chat.spaceTask;
      api(`/space/${encodeURIComponent(t.project)}/tasks/${encodeURIComponent(t.id)}`, { method: "PATCH", body: { chain: row.id, column: "doing" } })
        .catch((e) => toast(`The Space's task was not given to this chat: ${String(e?.message || e)}`, "err"));
    }
    saveDraft(chat, typed);
    saveDraftFiles(chat, attached);
    applySessionView(chat, { settings: { hash: row.settingsHash || null } });
    // A session now: its view tabs come to the header.
    if (chat.id === state.currentId) views.setChat(chat);
    // The session was born mid-send (D7): its view layer arms now — the document, and the subscription that paints the
    // composer's faces — so the pills and the caret appear without waiting for a reload.
    armSessionView(chat);
    if (chat.id === state.currentId) page.syncAddress(chat);
    return chat.chainId;
  }

  /** The model a new chat starts on (HarnessV4_Settings_Plan HS-D16): the one chosen in Settings › General while the
   *  picker offers it, else the one in the composer — the one used last (HC-90, HC-91). */
  const newChatModel = () => (newChatModelPref() ? startModel(state.models) : "") || composer.modelName?.() || lastModel() || "";

  /**
   * @param {{ cwd?: string | null, model?: string | null, worksIn?: any, held?: Record<string, any> | null, fresh?: boolean }} [opts]
   *   `worksIn`: where the chat works, chosen before its Start draws (works-in.js; the Space's New lane…);
   *   `held`: the changes its Start holds from the first (Reproduce…'s, HarnessV4_Space_Plan S7-D2); `fresh`: a chat of its
   *   own, never one set up and left (a Space's task or words, which the chat takes)
   */
  function newChat({ cwd = null, model = null, worksIn = null, held = null, fresh = false } = {}) {
    // Only an explicit start or the IDE's confirmed project supplies a folder. General New chat clears the
    // previous chip before looking for a parked draft, so its preview and first send both use No Project.
    if (cwd == null && hostFolder()) cwd = hostFolder();
    const into = startFolder(String(cwd ?? "").trim());
    if (into !== folderIn.value.trim()) {
      folderIn.value = into;
      folderIn.dispatchEvent(new Event("input"));
    }
    // A new chat left before its first send in this folder is shown again, as it was set up (state.js `parkedNewChat`);
    // a start that names its own model, place or held changes, or takes a Space's task or words, is a chat of its own.
    const parked = fresh || model || worksIn || held ? null : parkedNewChat(state.chats.values(), into);
    if (parked) {
      page.selectChat(parked.id);
      return parked;
    }
    const chat = putChat({
      id: newChatId(),
      cwd: into,
      model: model ?? newChatModel(),
      ...(model ? { backingTouched: true } : {}),
      ...(worksIn ? { worksIn } : {}),
      // A change the Start holds from the first (Reproduce…'s "Their own worktree for edits" off, S7-D2): its row shows
      // the dot and ↺, as one the person made does.
      ...(held ? { held, heldPerm: typeof held["loop.permissions"] === "string" ? held["loop.permissions"] : null } : {}),
    });
    page.selectChat(chat.id);
    return chat;
  }

  /**
   * The Start chooser's folder set: the header's field, and the chat shown while it has no session — none being made for
   * it either —, as its send would take it (readySession); the header reads its place.
   * @param {string} p
   */
  function setChooserFolder(p) {
    const c = chatOf(state.currentId);
    if (c?.making && (!c.cwd || c.worksIn?.repositories)) return;
    p = startFolder(p);
    folderIn.value = p;
    folderIn.dispatchEvent(new Event("input"));
    const previousFolder = c?.cwd;
    if (c && !c.chainId && !c.making && !(c.turns || []).some((/** @type {any} */ t) => !t.past)) {
      c.cwd = p;
      // The Start's words are kept with its folder (state.js startKept): a folder changed with words in the box takes
      // them, and the files attached with them.
      const words = composer.draft();
      if (words) saveDraft(c, words);
      const attached = composer.files();
      if (attached.length) saveDraftFiles(c, attached, previousFolder);
      headerModule.refreshGit();
    }
    transcript.refreshFolder();
  }

  return { newChat, newChatModel, setChooserFolder, effortSaid, ensureSession, loadNewChatMode };
}
