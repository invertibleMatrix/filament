// @ts-check
// Run on: the machine a new chat is to run on. The places that can take it, what stands in the way there, the copy sent
// before the first message, and the message held until it is there.
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { state, chatOf, keepStartWords } from "../state.js";
import { mergeKey } from "../../rules/family.js";
import { deskRoute } from "../lib/desk.js";
import { HERE, folderKey, readPlaces, runOnTune, startThere, worksInFolder } from "../lib/run-on.js";
import { dialog } from "../lib/ui.js";
import { routeFor } from "../lib/router.js";

/** @param {import("../app.js").Page} page */
export function createRunOn(page) {
  const { folderIn, toast } = page;

  /**
   * Run on's reads of the machines (GET /api/remote-work/places), by folder: each kept `RUN_ON_KEPT_MS` for the chip, one
   * read at a time; a send reads them again.
   * @type {Map<string, { at: number, value: import("../lib/run-on.js").Places | null, p: Promise<import("../lib/run-on.js").Places | null> | null }>}
   */
  const runOnReads = new Map();
  const RUN_ON_KEPT_MS = 30_000;
  /** A folder as Run on's reads key it. */
  const runOnKey = folderKey;
  /** The folder the chip reads the machines for: the one the chat shown's Works in names (run-on.js `worksInFolder`). @param {string} folder */
  const runOnAt = (folder) => worksInFolder(chatOf(state.currentId)?.worksIn, folder);
  /**
   * The machines a chat in the folder may run on, as this computer reads them — kept a moment, `fresh` asked again.
   * Null where they could not be read. @param {string} folder @param {boolean} [fresh]
   */
  function runOnPlaces(folder, fresh = false) {
    const k = runOnKey(folder);
    const had = runOnReads.get(k);
    if (had?.p) return had.p;
    if (had && !fresh && Date.now() - had.at < RUN_ON_KEPT_MS) return Promise.resolve(had.value);
    const p = api(`/remote-work/places?folder=${encodeURIComponent(folder)}`)
      .then((r) => readPlaces(r))
      .catch(() => null)
      .then((value) => {
        runOnReads.set(k, { at: Date.now(), value, p: null });
        return value;
      });
    runOnReads.set(k, { at: had?.at || 0, value: had?.value ?? null, p });
    return p;
  }
  /**
   * The chats at work on each other machine, as the desk's Now says them, its chats listed in the left bar or left out:
   * Auto weighs them. @returns {Map<string, number>}
   */
  function runOnRunning() {
    try {
      return new Map(page.sidebar.deskEvery().map((m) => [m.id, m.rows.works.length]));
    } catch {
      return new Map();
    }
  }
  /**
   * Run on's hooks for the Start (empty.js `RunOnHooks`): the draft's choice, held on it — the chat shown, before its first
   * send —; the machines; Settings › Machines, where a machine's Run on is switched on.
   * @type {import("../conversation/empty.js").RunOnHooks}
   */
  const runOnHooks = {
    on: () => {
      const c = chatOf(state.currentId);
      // Started through the desk: a page told of none — a browser's, a machine's not the person's own — offers none.
      return !!c && !c.chainId && !c.making && page.sidebar.desked();
    },
    get: () => chatOf(state.currentId)?.runOn || HERE,
    set: (choice, name) => {
      const c = chatOf(state.currentId);
      // A send under way goes where it was sent.
      if (!c || c.chainId || c.making || c.runOnBusy) return;
      c.runOn = choice;
      c.runOnName = name;
      page.composer.newChatDefaultsRead();
      // Auto picked again picks afresh; the chip names what it picks, and the send holds to it.
      delete c.runOnSaw;
      // A chat started there whose message did not go is the person's, in the desk's list: another choice is no longer it.
      if (c.runOnStarted && c.runOnStarted.machine !== choice) delete c.runOnStarted;
    },
    // What Auto's chip names: a send whose pick, read anew, is another says so before anything goes.
    saw: (id) => {
      const c = chatOf(state.currentId);
      if (c && !c.chainId) c.runOnSaw = id;
    },
    places: (folder, fresh) => runOnPlaces(runOnAt(folder), fresh),
    known: (folder) => runOnReads.get(runOnKey(runOnAt(folder)))?.value ?? null,
    tried: (folder) => runOnReads.has(runOnKey(runOnAt(folder))) && !runOnReads.get(runOnKey(runOnAt(folder)))?.p,
    running: () => runOnRunning(),
    model: () => {
      try {
        return page.composer.modelName() || "";
      } catch {
        return "";
      }
    },
    settings: () => {
      location.hash = routeFor("settings", { section: "machines" });
    },
  };
  /**
   * A new chat's first message run on another machine (Run on, the remote desk's s2c): run-on.js `startThere`, with the
   * composer's model read as the send begins — the chip's machine, Auto's pick and a model missing there said before
   * anything goes —, then its clean clone, or a copy of this folder sent with your work, asked first; the chat started
   * there, the message sent, the chat opened in place. Until then the message is back in this chat's box, and why said;
   * where the person went to another chat meanwhile, its Start keeps it. The chip says where the draft runs after.
   * @param {any} chat @param {string} text @param {any[]} attachments @param {import("./waiting.js").Refusal} why  the send's refusal
   * @returns {Promise<boolean | undefined>}  false, refused; undefined, it went, or the words wait for the chat
   */
  async function runOnFirst(chat, text, attachments, why) {
    const refuse = page.refuserOf(why);
    if (chat.runOnBusy) return refuse("Your chat is starting on another machine: send this in it once it opens");
    if (attachments?.length) return refuse("Run on sends your words alone with the first message: send it, then attach the files in the chat there");
    const folder = folderIn.value.trim() || chat.cwd || "";
    if (!folder) return refuse("Run on sends a project to the machine: choose its folder first");
    const call = /** @type {any} */ (globalThis).filamentMachines?.call;
    if (typeof call !== "function") return refuse("Run on starts a chat on another machine from the desktop app alone");
    const shown = () => chatOf(state.currentId) === chat;
    try {
      return await startThere(chat, { text, folder, model: page.composer.modelName() || "", tune: runOnTune(page.composer.effortValue(), page.composer.heldSettings(), chat.held, !!chat.effortTouched || page.composer.effortInName()) }, {
        places: (f) => runOnPlaces(f, true),
        running: () => runOnRunning(),
        shown,
        refuse: (words) => refuse(words),
        keep: (words) => keepStartWords(chat, words),
        toast,
        load: () => page.sidebar.load(),
        api,
        call: (/** @type {any} */ p) => call(p),
        allow: (/** @type {any} */ ask) => allowRunOnSend(ask),
        // Opened in place where the person still looks at this chat; else the desk's list has it.
        open: (m, chain) => (shown() ? page.sidebar.openOnMachine(m, deskRoute({ chain, thread: null })) : toast(`Your chat started on ${m.name}: it is in the list`)),
        // Its record read now: Bring back looks at the chat once its turn ends, however soon.
        recorded: () => page.sidebar.workStarted(),
      });
    } finally {
      if (shown()) page.transcript.refreshRunOn();
    }
  }

  /**
   * The person's yes before Run on sends a project (POST /api/remote-work's 409 `ask`, app/remote-work.js `WorkAsk`): the
   * machine, the project, how many files and how much, those in no commit (the first named), what stays here and why, and
   * the files Git LFS keeps, whose content stays here. Send alone sends it. @param {any} ask @returns {Promise<boolean>}
   */
  function allowRunOnSend(ask) {
    const n = (/** @type {unknown} */ v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const bytes = n(ask?.bytes);
    const size = bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
    const list = (/** @type {unknown} */ v, /** @type {number} */ count) => {
      const all = Array.isArray(v) ? v.map(String) : [];
      const more = Math.max(0, count - Math.min(all.length, 6));
      return `${all.slice(0, 6).join(", ")}${more ? `, and ${more} more` : ""}`;
    };
    const fresh = n(ask?.freshCount);
    const left = Array.isArray(ask?.left) ? ask.left : [];
    const lines = [
      `${n(ask?.files)} files, ${size}, go to ${String(ask?.machine || "that machine")}, your uncommitted work with them, for your chat to work in there.`,
      fresh ? `${fresh} of them ${fresh === 1 ? "is" : "are"} in no commit here, and ${fresh === 1 ? "goes" : "go"} on your yes: ${list(ask?.fresh, fresh)}.` : "",
      left.length ? `What stays here: ${left.slice(0, 6).map((/** @type {any} */ l) => `${String(l?.path)} (${String(l?.why)})`).join("; ")}${left.length > 6 ? `; and ${left.length - 6} more` : ""}.` : "",
      n(ask?.lfs) ? `Git LFS keeps ${n(ask.lfs)} file${n(ask.lfs) === 1 ? "" : "s"} of it, whose content stays here: a build there that needs ${n(ask.lfs) === 1 ? "it" : "them"} fails.` : "",
      ask?.selection
        ? "Only the listed repositories go. Keep edits inside them so Bring back can return them together. Filament asks again for new untracked files or exclusions."
        : "Asked once for this project and machine, and again for a new file in no commit.",
    ].filter(Boolean);
    return new Promise((resolve) => {
      let answered = false;
      /** @param {boolean} yes */
      const answer = (yes) => {
        if (answered) return;
        answered = true;
        d.close();
        resolve(yes);
      };
      const d = dialog({
        title: `Send ${String(ask?.project || "this project")} to ${String(ask?.machine || "that machine")}?`,
        body: h("div", { class: "flex flex-col gap-2" }, ...lines.map((l) => h("p", {}, l))),
        actions: [
          { label: "Cancel", variant: "outline", onClick: () => answer(false) },
          { label: "Send", onClick: () => answer(true) },
        ],
        onClose: () => answer(false),
      });
    });
  }

  /**
   * The other machines a project's repository is on too, by their names, as the desk tells their chats — listed in the
   * left bar or left out. @param {string} cwd
   */
  function alsoOnMachines(cwd) {
    try {
      const k = runOnKey(cwd);
      const p = (state.projects || []).find((x) => runOnKey(x?.cwd) === k);
      const key = mergeKey(p?.remoteKey);
      return key ? page.sidebar.deskEvery().filter((m) => m.recent.some((c) => c.merge === key)).map((m) => m.name) : [];
    } catch {
      return [];
    }
  }

  return { runOnHooks, alsoOnMachines, runOnFirst };
}
