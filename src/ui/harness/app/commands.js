// @ts-check
// The command center and the keys: every setting and place it offers, what a setting's row does, and which shortcut a key
// press is.
import { state, chatOf } from "../state.js";
import { setThemePref, themeHinted } from "../theme.js";
import { CHAT_KEYS } from "../lib/chat-ask.js";
import { DESK_KEYS, answerDesk } from "../lib/chat-only.js";
import { GUEST } from "../lib/visit.js";
import { deskRoute } from "../lib/desk.js";
import { compactionParts } from "../widgets/compaction.js";
import { isClientView } from "../lib/room-ways.js";
import { NOT_STARTED } from "../lib/setting-intents.js";
import { lineWindowOf } from "../lib/context-figures.js";
import { NO_SESSION_YET } from "../lib/side.js";
import { canCycleTerminal, cycleTerminal } from "../panes/terminal.js";
import { onScreen, routeFor } from "../lib/router.js";
import { chatActions, createCommandCenter } from "../command-center.js";
import { matchShortcut } from "../shortcuts.js";
import { FLOW_HOME } from "../lib/flow.js";
import { WORDS } from "../lib/words.js";

/** @param {import("../app.js").Page} page */
export function createCommands(page) {
  const { CHAT_ONLY, CHAT_ONLY_OFF, POPPED, VIEW_ONLY_KEYS_OFF, catchUp, coach, composer, findInTask,
    floatOrDock, flowPane, folderIn, forkAt, headerModule, mayAskOf, moveFocus, newChatHere, openFolder,
    openNextNeeds, openTour, paneActions, rail, readingOf, savedFlows, sessionChat, shell, summonCompactionCard,
    switchView, toDesk, toast, togglePane, viewOnlyPage, views, widgetContext } = page;

  /**
   * The open chat as Ctrl+K reads it to change its settings in words (the design pass of 10-24, UX7; lib/setting-intents.js):
   * the line and its window, the permission, the model and its tuning (the composer's chips' own), memory and whom its
   * agent may use. A chat not started has none: New chat's screen holds its controls.
   * @returns {import("../lib/setting-intents.js").SettingFacts}
   */
  const settingFacts = () => {
    const chat = sessionChat();
    const view = chat?.view;
    const st = view?.settings;
    if (!chat || !st?.effective) return { chat: false };
    const cp = compactionParts(widgetContext);
    const may = mayAskOf();
    return {
      chat: true,
      client: isClientView(view),
      // Your line in the window it acts in next: the next reader's while a move waits.
      line: { percent: cp.percent(), window: lineWindowOf(view, composer.live()).window },
      permission: String(st.effective.loop?.permissions || "edit"),
      reading: readingOf(chat),
      ...composer.tuneFacts(),
      memory: { on: st.effective.memory?.enabled !== false, source: String(st.sources?.["memory.enabled"] || "default") },
      may: may ? { tags: [...may.tags], cards: may.cards.map((c) => ({ tag: c.tag, name: c.name })) } : null,
      mayOff: may?.off || "",
    };
  };

  /**
   * A Ctrl+K setting row run (UX7): written for this chat the way its own control writes it — the settings route, the
   * tune popover's choice, the model chip's pick, the Your agent may use list — or the compaction card brought up.
   * @param {import("../lib/setting-intents.js").SettingRow} row
   */
  async function runSetting(row) {
    const chat = sessionChat();
    if (!chat) return toast(NOT_STARTED);
    const c = row.change;
    if ("summon" in c) return summonCompactionCard("", []);
    let done = false;
    if ("write" in c) done = await page.writeSessionSettings(chat, c.write);
    else if ("tune" in c) done = composer.tune(c.tune, c.value);
    else if ("family" in c) done = composer.pickFamilyById(c.family);
    else if ("may" in c) { const m = mayAskOf(); if (m) { m.onChange(c.may); done = true; } }
    if (done) toast(`${row.label}, for this chat`);
  }

  /** A machine of the left bar's by its name, one gone from the bar since too. @param {string} id @param {string} [name] */
  const machineName = (id, name = "") => name || page.sidebar.deskEvery().find((m) => m.id === String(id).toLowerCase())?.name || id;
  /** Another machine's chat shown in place over this page's: what is done to "this chat" is asked of its page. @returns {import("../lib/chat-ask.js").ChatThere | null} */
  const chatThere = () => {
    const guest = page.deskGuest;
    const on = guest?.showing();
    if (!guest || !on) return null;
    const name = machineName(on.machine);
    return {
      key: `${on.machine} ${on.chain}`,
      name,
      ask: guest.ask,
      act: (p) => {
        guest.handed();
        void guest.ask(p).then((a) => { if (!a?.done) toast(`${name} did not do that: it does not answer, or its Filament is an older one`, "err"); });
      },
    };
  };

  const commandCenter = createCommandCenter({
    chatThere,
    // A view-only device's page changes no setting: Ctrl+K offers none (p4-view-ui). Nor does a thread on another
    // machine's stand-in: its settings are its chat's there, and its lead's card reads its mode here (rt5's second read).
    settings: () => (viewOnlyPage() || sessionChat()?.remote ? null : settingFacts()),
    onSetting: (row) => { void runSetting(row); },
    // The other machines the left bar lists, searched through the app, a chat of theirs opened there (the remote desk).
    machines: () => page.sidebar.deskMachines(),
    ...(typeof (/** @type {any} */ (globalThis).filamentMachines?.call) === "function" ? { deskCall: (/** @type {any} */ p) => /** @type {any} */ (globalThis).filamentMachines.call(p) } : {}),
    // Named as its row named it: a machine gone from the bar since is still said by its name.
    onOpenThere: (machine, chain, name) => page.sidebar.openOnMachine({ id: machine, name: machineName(machine, name) }, deskRoute({ chain, thread: null })),
    liveOf: (id) => page.sidebar.liveOf(id),
    movedOn: (machine, chain) => page.sidebar.movedOn(machine, chain),
    actions: () => /** @type {import("../command-center.js").CcAction[]} */ ([
      { id: "new", label: WORDS.newChat, icon: "messageCirclePlus", tone: "var(--color-sys-blue)", shortcut: "new-task", when: () => !viewOnlyPage(), run: () => newChatHere() },
      { id: "next-needs", label: "Open what needs you next", icon: "inbox", tone: "var(--color-sys-orange)", shortcut: "next-needs", run: () => openNextNeeds() },
      // The open chat's project's Space (proposal_ux §4.14, §4.17).
      { id: "space", of: "chat", label: "Go to the Space", icon: "squareKanban", tone: "var(--color-sys-purple)", when: () => !!page.projectOfChat(chatOf(state.currentId)), run: () => { const id = page.projectOfChat(chatOf(state.currentId)); if (id) location.hash = routeFor("space", { id }); } },
      { id: "settings", label: "Settings", icon: "settings", tone: "var(--color-sys-gray)", shortcut: "settings", run: () => { location.hash = routeFor("settings"); } },
      { id: "view-of-chat", label: "Chat view: the messages and the box alone", icon: "minimize2", tone: "var(--color-sys-indigo)", when: () => shell.view() === "full", run: () => switchView("chat") },
      { id: "view-of-all", label: "Full view: all of Filament", icon: "maximize2", tone: "var(--color-sys-indigo)", when: () => shell.view() === "chat", run: () => switchView("full") },
      { id: "sidebar", label: "Toggle sidebar", icon: "panelLeftOpen", tone: "var(--color-sys-indigo)", shortcut: "sidebar", when: () => shell.view() === "full", run: () => shell.setSidebar(!shell.sidebarOpen) },
      { id: "pane", of: "chat", label: "Show or hide panes", icon: "panelRight", tone: "var(--color-sys-indigo)", shortcut: "pane", run: () => togglePane() },
      ...[...paneActions(), ...chatActions({
        current: () => POPPED || GUEST || viewOnlyPage() || page.deskGuest?.showing() || onScreen(location.hash) ? null : chatOf(state.currentId),
        pin: headerModule.togglePinned, canCycle: canCycleTerminal, cycle: cycleTerminal,
        recipes: () => {
          if (!savedFlows.rows()) void savedFlows.load();
          return savedFlows.rows() || [];
        },
        openRecipe: (key) => {
          views.side.open(FLOW_HOME);
          flowPane.choose(key);
        },
      })].map((a) => ({ ...a, of: "chat" })),
      { id: "continue-here", label: "Continue this chat here…", icon: "laptop", tone: "var(--color-sys-indigo)", when: () => !!page.takeable(), run: () => { const on = page.takeable(); if (on) void page.takeHere(on.machine, on.chain); } },
      { id: "find", of: "chat", label: WORDS.findInChat, icon: "search", tone: "var(--color-sys-orange)", shortcut: "find", run: () => findInTask() },
      { id: "view-chat", of: "chat", label: "Show Chat", icon: "messageSquare", tone: "var(--color-sys-indigo)", shortcut: "view-chat", when: () => !!chatOf(state.currentId)?.chainId, run: () => views.show("chat") },
      { id: "view-overview", of: "chat", label: "Show Overview", icon: "layoutDashboard", tone: "var(--color-sys-indigo)", shortcut: "view-overview", when: () => !!chatOf(state.currentId)?.chainId, run: () => views.show("overview") },
      { id: "view-plan", of: "chat", label: "Show Plan", icon: "listTodo", tone: "var(--color-sys-indigo)", shortcut: "view-plan", when: () => !!chatOf(state.currentId)?.chainId, run: () => views.show("plan") },
      { id: "view-side", of: "chat", label: "Show Agents", icon: "users", tone: "var(--color-sys-indigo)", shortcut: "view-side", when: () => !!chatOf(state.currentId)?.chainId, run: () => views.show("side") },
      { id: "side-new", of: "chat", label: "Ask on the side", icon: "plus", tone: "var(--color-sys-indigo)", shortcut: "subagent", when: () => !viewOnlyPage() && !!chatOf(state.currentId)?.chainId, run: () => views.side.fresh() },
      { id: "catch-up", of: "chat", label: "Catch me up…", icon: "history", tone: "var(--color-sys-indigo)", when: () => !viewOnlyPage() && !!chatOf(state.currentId)?.chainId, run: () => catchUp() },
      { id: "theme", label: "Switch theme to dark/light", icon: "moon", tone: "var(--color-sys-purple)", shortcut: "theme", when: () => !themeHinted(), run: () => setThemePref(document.documentElement.classList.contains("theme-zai-dark") ? "light" : "dark") },
      { id: "task-prev", label: WORDS.previousChat, icon: "chevronUp", tone: "var(--color-sys-gray)", shortcut: "task-prev", run: () => page.sidebar.cycleTask(-1) },
      { id: "task-next", label: WORDS.nextChat, icon: "chevronDown", tone: "var(--color-sys-gray)", shortcut: "task-next", run: () => page.sidebar.cycleTask(1) },
      { id: "welcome", label: "Welcome tour", icon: "sparkles", tone: "var(--color-sys-blue)", when: () => !viewOnlyPage(), run: () => openTour() },
      // The first-run tips once more (Product's review of 11-09): each shows again as its moment comes.
      { id: "tips", label: "Show tips again", icon: "sparkles", tone: "var(--color-sys-blue)", when: () => !viewOnlyPage() && !POPPED, run: () => void coach.reset().then(() => toast("Tips show again, each as its moment comes"), (e) => toast(e?.message || String(e), "err")) },
    ]).filter((a) => !CHAT_ONLY || !CHAT_ONLY_OFF.has(a.id))
      // Run from compact's chats page, one that shows a part of the chat brings the chat (lib/narrow-nav.js `asked`).
      .map((a) => ({ ...a, run: () => { a.run(); page.narrowNav?.asked(a.id); } })),
    // A chat opened from here shows: a full-frame screen goes for it, as for the left bar's (`onOpen`); compact, the chat is
    // the page shown next.
    onOpenTask: (id) => void page.openChain(id),
    getFolder: () => chatOf(state.currentId)?.cwd || folderIn.value.trim(),
    getChat: () => chatOf(state.currentId),
    onInsert: (text) => composer.fill(composer.draft() + text),
  });

  // This chat shown in place on another machine's desk: what its Ctrl+K and its left bar's keys ask of it.
  if (CHAT_ONLY) answerDesk(async (p) => {
    if (p?.op !== "key") return commandCenter.answer(p);
    const done = CHAT_KEYS.includes(p.id);
    if (done) onShortcutKey(null, p.id);
    return { done };
  });

  /** The shortcuts a website's visitor's page has: those of its chat alone. */
  const GUEST_KEYS = new Set(["find", "view-chat", "focus-next", "focus-prev", "close-context"]);
  /** The shortcuts that open a dialog of their own: the command center, the fork's, the folder's. */
  const OPENS_DIALOG = new Set(["command-center", "command-center-alt", "fork", "open-workspace"]);

  // The shortcut registry is the one place a key is matched, so a rebind takes effect. Listeners
  // elsewhere own only the keys that are not shortcuts (task cycling, row navigation).
  window.addEventListener("keydown", (e) => onShortcutKey(e));
  /**
   * A key the registry names a shortcut, run; `asked`: a shortcut run by its id, no key pressed here — one the chat shown in
   * place beside the bar handed over (lib/desk-guest.js). @param {KeyboardEvent | null} e @param {string} [asked]
   */
  function onShortcutKey(e, asked = "") {
    const id = asked || (e ? matchShortcut(e) : "");
    if (!id) return;
    const run = {
      "command-center": () => commandCenter.open(),
      "command-center-alt": () => commandCenter.open(),
      settings: () => { location.hash = routeFor("settings"); },
      find: () => findInTask(),
      "view-chat": () => views.show("chat"),
      "view-overview": () => views.show("overview"),
      "view-plan": () => views.show("plan"),
      "view-side": () => views.show("side"),
      sidebar: () => shell.setSidebar(!shell.sidebarOpen),
      pane: () => togglePane(),
      "pane-float": () => floatOrDock(),
      changes: () => rail.toggle("changes"),
      terminal: () => rail.toggle("terminal"),
      "focus-next": () => moveFocus(1),
      "focus-prev": () => moveFocus(-1),
      // A view-only device's page starts no chat (p4-view-ui).
      "new-task": () => { if (!viewOnlyPage()) newChatHere(); },
      model: () => composer.openModel(),
      mode: () => composer.cycleMode(),
      effort: () => composer.openEffort(),
      // A new thread in the Sub Agents tab; a chat with no session yet has no tab, and the header's widget says why.
      // With no session there is nothing to read on the side yet: say so, in `/btw`'s words there (AG-144).
      subagent: () => (chatOf(state.currentId)?.chainId ? views.side.fresh() : toast(NO_SESSION_YET)),
      "task-prev": () => page.sidebar.cycleTask(-1),
      "task-next": () => page.sidebar.cycleTask(1),
      "next-needs": () => openNextNeeds(),
      back: () => history.back(),
      forward: () => history.forward(),
      // Open Workspace: pick a folder natively and start a chat in it — the same door the composer's recovery uses.
      "open-workspace": () => openFolder(),
      // Close Current Context: a full-frame screen, back to the chat under it; the pane holding the focus (proposal_ux
      // §3.5); else back to a fresh task, the chat staying in the sidebar.
      "close-context": () => {
        if (onScreen(location.hash)) {
          location.hash = page.backTo();
          return;
        }
        // Under another machine's chat shown in place, no pane of this page's is the one meant.
        if (!page.deskGuest?.showing() && rail.closeFocused()) return;
        // The chat alone has no Start of its own: the desk showing it closes it, where it would close one of its own.
        if (CHAT_ONLY) return void (document.querySelector('.zc-dialog[aria-modal="true"]') || toDesk?.(id));
        if (viewOnlyPage() || GUEST) return;
        page.pushNextAddress = true;
        page.newChat();
      },
      // (zoom-in/out/reset stay with watchTheme's own listener — the one place the font-size keys are handled.)
      fork: () => {
        const c = chatOf(state.currentId);
        const last = forkAt(c);
        if (c && last) page.forkModal(c, last);
      },
    }[id];
    if (!run || (GUEST && !GUEST_KEYS.has(id))) return;
    e?.preventDefault();
    // The chat alone another machine's desk shows hands it the keys of the list beside it — none while a dialog of its own
    // is open, which holds the keys here as it would on the whole page: the desk opens nothing over it.
    if (toDesk && id !== "close-context" && DESK_KEYS.includes(id)) return void (document.querySelector('.zc-dialog[aria-modal="true"]') || toDesk(id));
    // A view-only device's page: no model, mode or effort to pick, no fork, no question on the side (p4-view-ui).
    if (viewOnlyPage() && VIEW_ONLY_KEYS_OFF.has(id)) return;
    if (CHAT_ONLY && CHAT_ONLY_OFF.has(id)) return;
    // One dialog at a time, as the command center opens no second over itself: a dialog open holds the keys until it
    // closes, so a shortcut that opens a dialog opens none over it. A sheet is no dialog: one opens over it, as ever.
    if (OPENS_DIALOG.has(id) && document.querySelector('.zc-dialog[aria-modal="true"]')) return;
    // Over another machine's chat shown in place, a key of the chat's is that one's, and the next part is that chat.
    const there = chatThere();
    if (there && CHAT_KEYS.includes(id)) return there.act({ op: "key", id });
    if (there && (id === "focus-next" || id === "focus-prev") && !onScreen(location.hash)) return void page.deskGuest?.handed();
    run();
    // Pressed on compact's chats page, a key that shows a part of the chat brings the chat (lib/narrow-nav.js `asked`).
    page.narrowNav?.asked(id);
  }

  return { commandCenter, onShortcutKey };
}
