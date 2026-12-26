// @ts-check
// The welcome tour and the small cards that show a thing where it first matters: when each is due, what was read of them,
// and what turns one off.
import { api } from "../lib/api.js";
import { state, chatOf, recentFolders, configMoved } from "../state.js";
import { windowFace } from "../widgets/context.js";
import { hostFolder } from "../lib/host-profile.js";
import { sheet } from "../lib/ui.js";
import { routeFor } from "../lib/router.js";
import { leaving } from "../lib/leave-guard.js";
import { prefs } from "../prefs.js";
import { openSignIn } from "../sign-in.js";
import { openInstall } from "../install-sheet.js";
import { openWelcome, stepAt, keysIn } from "../views/welcome.js";
import { createCoach } from "../coach/coach.js";

/** @param {import("../app.js").Page} page */
export function createTours(page) {
  const { ALONE, accountKeeper, agentsKeeper, catalogueHeard, errText, folderIn, pickProjectFolder, subagentStore,
    toast, viewOnlyPage } = page;

  /**
   * A sheet that hands the welcome tour back as it closes (`back`): a tick later, and only where no other sheet took its
   * place — an install's Sign in closes the install's sheet and opens the sign-in's, which hands it back in turn.
   * @param {() => void} back
   */
  const sheetThen = (back) => (/** @type {Parameters<typeof sheet>[0]} */ o) =>
    sheet({ ...o, onClose: () => { o.onClose?.(); setTimeout(() => { if (!document.querySelector(".zc-sheet-overlay")) back(); }, 0); } });
  /**
   * The welcome tour (views/welcome.js, the owner's FTUE of 11-05), at the step it was left on: opened by itself while
   * nothing can answer, and once on a data folder whose harness has no chat yet (`tourOpensItself`); from the command
   * center, the help menu, Settings › General and `/welcome` at any time. Finished, skipped or closed, it is seen for the
   * data folder (`ui.welcome.seen`), in the app and a browser alike. Its first chat, its
   * folder and its examples start a chat as Ctrl+N and Open folder… do, on the model and in the folder it set.
   */
  function openTour() {
    // Each step writes a setting, and a view-only device's page writes none (p4-view-ui); the chat alone runs none, by
    // any door (its chats are the desk's list's to start). One open is the tour: the tips' replay and the tour's own
    // opening may both ask for it as the page starts.
    if (viewOnlyPage() || ALONE || document.querySelector(".wel-sheet")) return;
    openWelcome({
      step: stepAt(prefs.get("welcomeStep")),
      // Where a new chat starts now: Your work and Ready say it.
      folder: chatOf(state.currentId)?.chainId ? hostFolder() : folderIn.value.trim(),
      agents: agentsKeeper,
      accounts: accountKeeper,
      onCatalogue: catalogueHeard.on,
      signIn: (upstream, back) => void openSignIn(upstream, { keeper: accountKeeper, onToast: toast }, { sheet: sheetThen(back) }),
      install: (id, back) =>
        void openInstall(id, { agents: agentsKeeper, accounts: accountKeeper, signIn: (upstream) => void openSignIn(upstream, { keeper: accountKeeper, onToast: toast }, { sheet: sheetThen(back) }), onToast: toast }, { sheet: sheetThen(back) }),
      // Kept by the step's name: a step put in before it moves no tour left there (`stepAt`).
      onStep: (_i, id) => prefs.set("welcomeStep", id),
      onDone: () => void welcomeSeen(),
      // A chat not sent yet takes the model the tour set: a new one starts on it, never one set up before the tour.
      onExample: (text, folder) => void leaving(() => {
        if (!chatOf(state.currentId)?.chainId) { page.pushNextAddress = true; page.newChat({ cwd: folder, model: page.newChatModel() }); page.leaveScreen(); }
        page.composer.add(text);
        page.composer.focus?.();
      }),
      onStart: (folder) => void leaving(() => { page.pushNextAddress = true; page.newChat({ cwd: folder, model: page.newChatModel() }); page.leaveScreen(); page.composer.focus?.(); }),
      // Your work's folder: a chat starts in it, as Open folder…'s does — the screen under the tour left only as it
      // closes (Start your first chat): a new address now would close every overlay, the tour with them.
      pickFolder: (path) => (path ? Promise.resolve(path) : pickProjectFolder()).then((p) => { if (p) { page.pushNextAddress = true; page.newChat({ cwd: p }); } return p || null; }),
      folders: () => recentFolders(),
      onSettings: (section) => { location.hash = routeFor("settings", { section }); },
      // Your chats brought chats in: they are sessions now, and the sidebar lists them.
      onSessions: () => { page.sidebar.load(); },
      onToast: toast,
    });
  }
  /**
   * The first-run tips (coach/coach.js, the owner's FTUE of 11-09): bubbles beside the controls a newcomer meets, from the
   * tips' file the owner edits by hand (coach/coach.json). Their conditions are the page's: `subagent`, the chat shown has
   * an agent working for it; `context-half`, its context ring is half way to the compaction line.
   */
  const coach = createCoach({
    api,
    onToast: (msg, kind) => toast(msg, kind),
    skipWords: () => keysIn("Tips are off. The command center (Ctrl+K) › Show tips again brings them back."),
  });
  coach.when("subagent", () => !!page.sessionChat() && subagentStore.rows().length > 0);
  coach.when("context-half", () => {
    const c = page.sessionChat();
    const f = c ? windowFace(c.view, page.composer.live()) : null;
    return !!f?.line && !f.next && f.fill != null && f.fill >= f.line.f / 2;
  });
  /**
   * The tips read (at the start, and as the events feed comes back from a restart): where the file replays them on each
   * start (`replayOnRestart`, the owner's switch for trying them out), the welcome tour opens again from its first step.
   * @param {any} a  GET /coach's answer
   */
  function coachRead(a) {
    if (!a?.replayed || !a.replayWelcomeTour) return;
    state.config = { ...(state.config || {}), ui: { ...(state.config?.ui || {}), welcome: { ...(state.config?.ui?.welcome || {}), seen: false } } };
    prefs.set("welcomeStep", 0);
    openTour();
  }

  /**
   * The left bar's card for the tour let go, for the data folder (Don't show again, `ui.welcome.card`): gone at once; a
   * write refused is said, and the card is back as the page opens again.
   */
  async function tourCardOff() {
    state.config = { ...(state.config || {}), ui: { ...(state.config?.ui || {}), welcome: { ...(state.config?.ui?.welcome || {}), card: false } } };
    configMoved();
    try {
      await api("/config/fields", { method: "PATCH", body: { set: { "ui.welcome.card": false } } });
    } catch (e) {
      toast(`Don't show again was not kept: ${errText(e)}`, "err");
    }
  }

  /**
   * A left bar's card for what an update's move moved let go, for the data folder (Don't show again, its
   * `ui.notices.<key>` emptied): gone at once; a write refused is said, and the card is back as the page opens again.
   * @param {import("../lib/moved-notice.js").MovedKind["key"]} key
   */
  async function movedCardOff(key) {
    state.config = { ...(state.config || {}), ui: { ...(state.config?.ui || {}), notices: { ...(state.config?.ui?.notices || {}), [key]: [] } } };
    configMoved();
    try {
      await api("/config/fields", { method: "PATCH", body: { set: { [`ui.notices.${key}`]: [] } } });
    } catch (e) {
      toast(`Don't show again was not kept: ${errText(e)}`, "err");
    }
  }

  /** The tour seen, for the data folder: it opens by itself no more. */
  async function welcomeSeen() {
    if (state.config?.ui?.welcome?.seen) return;
    try {
      await api("/config/fields", { method: "PATCH", body: { set: { "ui.welcome.seen": true } } });
      state.config = { ...(state.config || {}), ui: { ...(state.config?.ui || {}), welcome: { ...(state.config?.ui?.welcome || {}), seen: true } } };
    } catch {}
  }

  return { openTour, coach, tourCardOff, movedCardOff, coachRead };
}
