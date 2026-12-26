// @ts-check
// Stop: the running turn ended, by force where it does not hear it, or ended to compact; and Filament's own chat for a skill
// or an agent being made.
import { api, VIEW_ONLY_REFUSED } from "../lib/api.js";
import { state, chatOf, lastModel, saveDraft } from "../state.js";
import { craftOpenedWords } from "../lib/craft.js";
import { stopReached, runToForce, forceOutcome } from "../lib/stops.js";
import { leaving } from "../lib/leave-guard.js";

/** @param {import("../app.js").Page} page */
export function createStop(page) {
  const { compactNow, compactSession, composer, errText, folderIn, hydrate, openSession, refuse, runLookup, sidebar,
    toast, transcript, viewOnlyPage } = page;

  /** What the page says when the session's stop found no turn to stop: a Stop that did nothing never looks like one that did. */
  const NOTHING_TO_STOP = "No turn is running in this session: there was nothing to stop";

  async function stopCurrent() {
    if (viewOnlyPage()) return void toast(VIEW_ONLY_REFUSED, "err");
    const chat = chatOf(state.currentId);
    const live = chat?.live;
    if (!live) {
      // No turn of this page's: a turn of the session's the page lost its hold of, still running on the server (the turn
      // is the server's, HarnessV2 D1): the session's stop finds it there by its run. What it found is said, and the page
      // reads the session again.
      const chainId = chat?.chainId;
      if (!chainId) return;
      try {
        const out = await api(`/sessions/${encodeURIComponent(String(chainId))}/stop`, { method: "POST" });
        offerForceForRun(chat, runToForce(out));
        toast(stopReached(out) ? `Stopping the turn running in this session${chat.compactAfter ? " — the session is compacted once it has ended" : ""}` : NOTHING_TO_STOP);
        if (!stopReached(out) && chatOf(state.currentId) === chat) composer.setLive(false, null, "done");
        hydrate(chat).catch(() => {});
      } catch (e) {
        toast(errText(e), "err");
      }
      return;
    }
    if (live.runId) {
      if (live.stopSent) return;
      live.stopSent = true;
      composer.setStopping(true, !!chat.compactAfter); // the button stands down until the turn ends (BUG-09)
      try {
        const out = await api(`/runs/${encodeURIComponent(live.runId)}/steer`, { method: "POST", body: { kind: "stop", text: "", from: "harness" } });
        transcript.addSteer(live.turn, { id: out?.message?.id || `local-stop-${Date.now()}`, kind: "stop", text: "", read: false, unread: false });
        offerForceLater(chat, live);
        return; // the loop cuts what is running and ends the turn in its words; the stream says so
      } catch {
        live.stopSent = false;
        if (chatOf(state.currentId) === chat) composer.setStopping(false);
        // fall through to the session's stop
      }
    }
    // No run id yet (the turn is still composing, or its head is on its way): the session's stop reaches the turn
    // whether or not its request has started — the turn is the server's (HarnessV2 D1). When it lands as a steer (the
    // head was just written, or the route found the turn's run itself), the loop ends the turn in its words and the
    // stream says so: keep reading. Otherwise the turn was cancelled before it was sent, or nothing ran — said, so a
    // stop the server had nothing to take is not read as one that landed — and the page stops reading.
    if (live.stopSent) return;
    live.stopSent = true;
    // Reached past a steer that failed, the box may be another chat's by now.
    if (chatOf(state.currentId) === chat) composer.setStopping(true, !!chat.compactAfter);
    /** @type {any} */
    let out = null;
    try {
      out = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/stop`, { method: "POST" });
    } catch (e) {
      toast(errText(e), "err");
    }
    if (out?.stopped === "steered") return offerForceLater(chat, live);
    if (out && !stopReached(out)) toast(NOTHING_TO_STOP);
    live.aborter.abort();
  }

  /**
   * A crafter chat the server opened or found (app/crafter-chats.js), gone to: its first message waits in its box for
   * your Send — a model to change first, words to add (rule 1); the list learns it, its row in the sidebar and the
   * crafter's line over its box (onChanged). `cwd`: its folder, where it was made just now. From a skill's page (Craft in
   * a chat…, Open its crafter chat) the Library goes for it, once a SKILL.md being written there may go (the review of
   * 12-10: the chat opened unseen under the page).
   * @param {{ id: string, title: string, draft?: string }} r @param {string} [cwd]
   */
  async function goToCrafter(r, cwd = "") {
    if (r.draft) saveDraft({ chainId: r.id }, r.draft);
    const row = (state.sessions || []).find((/** @type {any} */ x) => x.id === r.id);
    await leaving(() => {
      void openSession({ id: r.id, title: r.title, cwd: cwd || row?.cwd || "" }, { push: true });
      page.leaveScreen();
      void sidebar.load();
      toast(craftOpenedWords(r.title, !!r.draft));
    });
  }

  /**
   * `/craft <words>`: a crafter chat opened from the chat shown, in its folder and with its model, the page going to it.
   * A made skill's page opens its own, in the project and on the model its Craft panel picks (library/skill-page.js).
   * False, with why, where it could not open.
   * @param {{ words: string }} o
   */
  async function openCrafter({ words }) {
    const at = chatOf(state.currentId);
    const cwd = at?.cwd || folderIn.value.trim();
    const model = composer.modelName() || at?.model || lastModel() || "";
    if (!cwd) return refuse("Pick the project folder first: the crafter chat works in it");
    if (!model) return refuse("Choose a model first: the crafter chat runs on it");
    try {
      await goToCrafter(await api("/skills/craft", { method: "POST", body: { words, chain: at?.chainId || null, cwd, model } }), cwd);
      return true;
    } catch (e) {
      return refuse(`The crafter chat did not open: ${errText(e)}`);
    }
  }

  /** How long a stop may leave an agent turn running before Force stop is offered (HarnessV3-FixRound F2 item 13). */
  const FORCE_OFFER_MS = 5000;

  /**
   * A stop usually ends the turn within a second; one the loop cannot act on yet (a hook, a reader, a compaction, a
   * snapshot is running) leaves it live. After FORCE_OFFER_MS with the same turn still running, Force stop is offered
   * (HarnessV3-FixRound decision 25).
   * @param {any} chat @param {any} live
   */
  function offerForceLater(chat, live) {
    clearTimeout(live.forceTimer);
    live.forceTimer = setTimeout(() => {
      if (chat.live !== live || live.forceSent) return;
      live.forceOffered = true;
      if (chatOf(state.currentId) === chat) composer.offerForce(true);
    }, FORCE_OFFER_MS);
  }

  /**
   * The same offer after a stop that went through the session with no turn of this page's under it (one this page lost
   * its hold of): Force stop is offered while the run that stop steered still runs, as the run log says (HarnessV4_Tasks
   * U2). Where the stop steered no run, none is offered.
   * @param {any} chat @param {string | null} runId  `runToForce` of the stop's answer
   */
  function offerForceForRun(chat, runId) {
    clearTimeout(chat.forceTimer);
    if (!runId) return;
    chat.forceTimer = setTimeout(async () => {
      const run = await runLookup(runId).catch(() => null);
      if (!run || run.endedAt != null || chatOf(state.currentId) !== chat || !composer.live().streaming) return;
      composer.offerForce(true);
    }, FORCE_OFFER_MS);
  }

  /**
   * Force stop: the server ends the turn now, whatever its loop or its agent is waiting on; what finished stays. By the
   * turn's run where this page knows it; else through the session, which forces the run its stop would have steered
   * (HarnessV4_Tasks A5) — a turn this page lost its hold of, or one whose run is not named yet.
   */
  async function forceStopCurrent() {
    const chat = chatOf(state.currentId);
    const live = chat?.live;
    if (!chat?.chainId || live?.forceSent) return;
    if (live) live.forceSent = true;
    composer.offerForce(false);
    try {
      if (live?.runId) {
        await api(`/runs/${encodeURIComponent(live.runId)}/steer`, { method: "POST", body: { kind: "stop", force: true, from: "harness" } });
        live.turn.stopped = { by: "harness", forced: true };
        return;
      }
      const did = forceOutcome(await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/stop`, { method: "POST", body: { force: true } }));
      if (did === "forced" && live) live.turn.stopped = { by: "harness", forced: true };
      if (did === "nothing") toast(NOTHING_TO_STOP);
    } catch (e) {
      if (live) live.forceSent = false;
      toast(errText(e), "err");
      if ((!live || chat.live === live) && chatOf(state.currentId) === chat) composer.offerForce(true);
    }
  }

  /**
   * Stop and compact (HarnessV3-RunawayTurns CW-D6; HarnessV4_Tasks U2): one action for a turn that runs away with the
   * session's room. Compact alone is refused while a turn runs, so the server is asked to compact once the running
   * turn has ended, and the turn is stopped; Force stop is offered after it as after any stop. With no turn running it
   * is Compact. One at a time per chat: a second press while the first waits does nothing.
   */
  function stopAndCompact() {
    if (viewOnlyPage()) return void toast(VIEW_ONLY_REFUSED, "err");
    const chat = chatOf(state.currentId);
    if (!chat?.chainId) return;
    if (!composer.live().streaming) return void compactSession(chat);
    if (chat.compactAfter) return;
    chat.compactAfter = true;
    compactNow(chat, { onceTurnEnds: true }).finally(() => { chat.compactAfter = false; });
    stopCurrent();
  }

  return { stopCurrent, forceStopCurrent, openCrafter, stopAndCompact, goToCrafter };
}
