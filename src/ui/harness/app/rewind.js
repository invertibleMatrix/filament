// @ts-check
// The files card's Undo — what of a turn's files goes back, and the same undone — and a second chat made from any point of
// one.
import { h } from "../../lib/dom.js";
import { FORK_TRANSCRIPT_WORDS } from "../../lib/context-words.js";
import { api } from "../lib/api.js";
import { state, chatOf, putChat, newChatId, saveDraft } from "../state.js";
import { fileWords } from "../conversation/rewound.js";
import { carryControl } from "../widgets/carry.js";
import { dialog } from "../lib/ui.js";
import { firstMessageName, forkTreeWords } from "../lib/labels.js";
import { unsent } from "../conversation/history.js";

/** @param {import("../app.js").Page} page */
export function createRewind(page) {
  const { composer, errText, forkAt, hydrate, seenMoved, selectChat, sidebar, toast } = page;

  // ---------------------------------------------------------------------------------------------------
  // The files card's Undo (app/sessions/rewind.js)
  // ---------------------------------------------------------------------------------------------------
  /** "12 min ago", for the confirm's head. @param {any} at */
  function agoWords(at) {
    const ms = Date.now() - (Number(at) || 0);
    if (!Number(at) || ms < 0) return "";
    if (ms < 60_000) return "just now";
    if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min ago`;
    if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)} h ago`;
    return `${Math.floor(ms / 86_400_000)} days ago`;
  }

  /** A message in a line: its words, clipped. @param {any} text @param {number} n */
  const clipLine = (text, n) => {
    const s = String(text || "").replace(/\s+/g, " ").trim();
    return s.length > n ? `${s.slice(0, n - 1)}…` : s;
  };

  /**
   * The confirm of the files card's Undo: which files go back to before the turn and how, read from the server before
   * the button wakes. The conversation stays as it is.
   * @param {any} chat @param {any} turn
   */
  function undoFiles(chat, turn) {
    if (chat.live || chat.view?.holder) return void toast("A turn is running in this chat: undo once it ends, or stop it first", "err");
    // A message withdrawn before it went has no turn of the session's to go back to.
    if (unsent(turn)) return void toast("This message never went: it changed no files", "err");
    const n = Number(turn.n);
    const chainId = String(chat.chainId);
    /** @type {any} */
    let plan = null;
    let busy = false;
    const ago = agoWords(turn.startedAt);
    const head = h("div", { class: "rw-from muted small" }, `“${clipLine(turn.userText, 60)}” · turn ${n}${ago ? `, ${ago}` : ""}`);
    const files = h("div", { class: "rw-sec" });
    const note = h("div", { class: "rw-note muted small" }, "Reading what would change…");
    const askSlot = h("div", { class: "rw-ask" });
    /** @type {any} */
    const d = dialog({
      title: "Put the files back to before this message?",
      body: h("div", { class: "rw-body" }, head, askSlot, files, note),
      cls: "rw-dialog",
      wide: true,
      actions: [
        { label: "Cancel", variant: "outline", onClick: () => d.close() },
        { label: "Put the files back", onClick: () => void go() },
      ],
    });
    const main = /** @type {HTMLButtonElement | null} */ (d.el.querySelector(".zc-dialog-foot button:last-child"));
    // Enter presses the main button: the focus starts there.
    main?.focus();
    d.el.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== "Enter" || e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      void go();
    });
    const canGo = () => !!plan && plan.files.length > 0 && !plan.blocked && !plan.asking && !plan.busy;
    function paint() {
      note.classList.remove("rw-stale");
      if (main) {
        main.textContent = busy ? "Putting back…" : "Put the files back";
        main.disabled = busy || !canGo();
      }
      if (!plan) return;
      askSlot.replaceChildren(...(plan.asking ? [h("div", { class: "rw-asking small" }, "A question waits for your answer: answer it first, then undo.")] : []));
      // Files, each in its repository where that is not the chat's folder.
      const whereOf = (/** @type {any} */ f) => (f.place && plan.folder && f.place !== plan.folder ? ` in ${String(f.place).split(/[\\/]/).pop()}` : "");
      const rows = plan.files.map((/** @type {any} */ f) => {
        const leaf = String(f.path).split("/").pop() || f.path;
        return h("div", { class: "rw-file" },
          h("span", { class: "rw-file-leaf" }, leaf),
          f.oldPath || leaf !== f.path ? h("span", { class: "rw-file-path muted" }, f.oldPath ? `${f.oldPath} → ${f.path}` : f.path) : null,
          h("span", { class: "rw-file-act" }, `${fileWords(f, n)}${whereOf(f)}${f.via === "command" ? " · inferred from a command" : ""}`));
      });
      const left = plan.left.length
        ? h("details", { class: "rw-left" }, h("summary", { class: "muted small" }, `Keeping ${plan.left.length === 1 ? "1 file" : `${plan.left.length} files`} with edits that may be yours or another chat’s`),
            ...plan.left.map((/** @type {any} */ f) => h("div", { class: "rw-file muted small" }, `${f.path}${whereOf(f)}${f.why ? " · " + f.why : ""}`)))
        : null;
      const cannot = plan.cannot.map((/** @type {any} */ f) => h("div", { class: "rw-file muted small" }, `${f.path}: can't go back — ${f.why}`));
      const outside = plan.outside.length ? h("div", { class: "muted small" }, `Outside Git, kept · ${plan.outside.join(", ")}`) : null;
      const errs = plan.errors.map((/** @type {any} */ x) => h("div", { class: "muted small" }, `In ${x.place}: can't go back — ${x.error}`));
      const count = plan.files.length;
      const goes = count > 0 && !plan.blocked;
      files.replaceChildren(h("div", { class: "rw-sec-head" }, goes ? `Files · ${count === 1 ? "1 goes back as it was" : `${count} go back as they were`} before turn ${n}` : "Files"),
        ...[...(goes ? [] : [h("div", { class: "muted small" }, cannotWords())]),
          ...(plan.files.some((/** @type {any} */ f) => f.via === "command") ? [h("div", { class: "rw-file-also" }, "Files inferred from commands may include your edits or another chat’s. Check them before restoring.")] : []),
          ...rows, left, ...cannot, outside, ...errs].filter((x) => x != null));
      note.textContent = plan.busy || "Filament saves a snapshot first. Until your next message, Undo can restore files you haven’t edited since. The conversation stays, and your next message tells the agent the files went back.";
    }
    function cannotWords() {
      if (plan.blocked) return `Files can't go back: ${plan.blocked}`;
      if (plan.errors.length) return `Files can't go back: ${plan.errors[0].error}`;
      return `Nothing changed since turn ${n} that can go back.`;
    }
    async function go() {
      if (busy || !canGo()) return;
      busy = true;
      paint();
      try {
        const r = await api(`/sessions/${encodeURIComponent(chainId)}/rewind`, { method: "POST", body: { turn: n, what: "files", hash: plan.hash } });
        d.close();
        seenMoved(chainId);
        chat.rewind = { turn: n, what: "files", files: Number(r.files) || 0 };
        await hydrate(chat);
      } catch (/** @type {any} */ e) {
        busy = false;
        if (e?.status === 409 && e.body?.plan) plan = e.body.plan;
        paint();
        note.classList.add("rw-stale");
        note.textContent = errText(e);
      }
    }
    paint();
    api(`/sessions/${encodeURIComponent(chainId)}/rewind?turn=${n}`).then((/** @type {any} */ p) => {
      plan = p;
      paint();
    }).catch((e) => {
      note.textContent = errText(e);
    });
  }

  /** Undo on that line, until the next message: the files as they were. @param {any} chat */
  async function redoFiles(chat) {
    try {
      const undone = await api(`/sessions/${encodeURIComponent(chat.chainId)}/rewind/undo`, { method: "POST", body: {} });
      seenMoved(String(chat.chainId));
      chat.rewind = undone.standing || null;
      await hydrate(chat);
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  // ---------------------------------------------------------------------------------------------------
  // Fork
  // ---------------------------------------------------------------------------------------------------
  /** Fork… of the chat shown, at its newest turn: its menu's. */
  function forkHere() {
    const c = chatOf(state.currentId);
    const last = forkAt(c);
    if (c && last) forkModal(c, last);
    else toast("Nothing to fork yet: fork after the chat's first reply");
  }
  function forkModal(chat, turn, opts = {}) {
    const n = turn.n || 1;
    const chainId = chat.chainId;
    if (!chainId) {
      toast("Nothing to fork yet: fork after the chat's first reply", "err");
      return;
    }
    const wt = h("input", { type: "checkbox" });
    const wtRow = h("label", { class: "check hidden" }, wt, " Also check out the files as they were");
    const note = h("div", { class: "muted small" }, "Files are not rewound: this turn has no working-tree snapshot.");
    /** What the turns wrote that the snapshot does not hold: said where they did. */
    const miss = h("div", { class: "fork-miss small hidden" });
    // What the fork inherits of the transcript (HarnessV2 §6.7), in the words everywhere says (U3, UX-4); the session's
    // `fork.transcript` is the default pick.
    const eff = chat.view?.settings?.effective || {};
    const chosen = String(eff.fork?.transcript || "ditto");
    // A plan carried (piece E) carries the conversation as a brief, the plan the work: chosen before the control is
    // drawn, so what it shows is what goes (the review of 58cfe9b31).
    const planTasks = Number(opts.plan) || 0;
    let carry = planTasks && FORK_TRANSCRIPT_WORDS.some((x) => x.id === "brief") ? "brief" : FORK_TRANSCRIPT_WORDS.some((x) => x.id === chosen) ? chosen : "ditto";
    // "Carry earlier turns as": the control a sub-agent's launch and a fresh agent session share (U3-7, UX-12).
    const strat = carryControl(h, { options: FORK_TRANSCRIPT_WORDS, value: () => carry, onChange: (id) => { carry = id; } });
    const results = h("select", { class: "fork-select" },
      h("option", { value: "" }, "As this chat sends them"),
      h("option", { value: "keep" }, "As is"),
      h("option", { value: "line" }, "One line, with its recall id"));
    const stratRow = h("div", { class: "fork-carry" }, strat.el, h("label", { class: "fork-row" }, h("span", { class: "muted small" }, "Tool results"), results));
    // The plan carried (piece E), offered from the Plan's Continue in a new chat: its tasks, the notes and files kept
    // behind them; it closes here. A brief carries the conversation, the plan the work.
    const planBox = h("input", { type: "checkbox", checked: "" });
    const planRow = planTasks ? h("label", { class: "check fork-plan" }, planBox, ` Carry the plan — ${planTasks} task${planTasks === 1 ? "" : "s"}, with the notes and files kept behind them; it closes here`) : null;
    let busy = false;
    // A real dialog (on the overlay stack): Esc and the backdrop close it, and one Esc cannot fall through to the
    // control room underneath — the raw .modal it replaces never answered Esc at all.
    /** @type {any} */
    const d = dialog({
      title: "Fork this chat from here?",
      description: "A new chat starts with the conversation up to this message.",
      body: h("div", { class: "fork-body" }, planRow, stratRow, wtRow, note, miss),
      actions: [
        { label: "Cancel", variant: "outline", onClick: () => d.close() },
        {
          label: "Fork",
          onClick: async () => {
            if (busy) return; // a slow fork must not be clicked into two forks
            busy = true;
            note.textContent = carry === "brief" ? "forking… (writing the brief with the compaction model)" : "forking…";
            try {
              const fork = await api(`/sessions/${encodeURIComponent(chainId)}/fork`, { method: "POST", body: { atTurn: n, worktree: wt.checked, strategy: carry, results: results.value || null, ...(planRow && planBox.checked ? { plan: true } : {}) } });
              d.close();
              openFork(chat, fork, opts.prefill || "");
              // The fork was made, and the plan could not go after all: said, the plan as it was here.
              if (fork?.plan && !fork.plan.ok) toast(`The plan stayed in this chat: ${fork.plan.error}`, "err");
            } catch (err) {
              note.textContent = errText(err);
              busy = false;
            }
          },
        },
      ],
    });
    // A worktree is offered when a snapshot of the folder is in force at the fork turn (the loop wrote under it or an
    // earlier one): the changes route names it (`tree`), by the chain's turn number — when it was taken, and what the
    // turns since wrote that it does not hold (`forkTreeWords`). Its head alone (`head=1`): what the turn changed is a
    // git read this dialog never shows.
    api(`/memory/sessions/${encodeURIComponent(chainId)}/changes?turn=${n}&head=1`).then((t) => {
      const tree = t?.tree;
      if (tree?.ref) {
        wtRow.classList.remove("hidden");
        const said = forkTreeWords(tree, n);
        note.textContent = said.held;
        miss.textContent = said.missing;
        miss.classList.toggle("hidden", !said.missing);
      } else note.textContent = "no working-tree snapshot at that turn — the conversation forks, the files do not";
    }).catch(() => (note.textContent = ""));
  }

  /** A chat's display title: its first typed message, else the continued session's title or first earlier message, clipped. */
  function chatTitle(chat) {
    // The session's name as the archive has it (its title, else its first message); a chat that has no session yet
    // is named by what was typed into it first. A new task that only loaded a session as material is not that
    // session: until something is typed it has no name of its own (setTitle says what it is).
    const typed = firstMessageName(chat.turns, (x) => !x.past);
    const archived = chat.title || firstMessageName(chat.turns, (x) => x.history);
    const t = archived || typed;
    return t ? (t.length > 48 ? t.slice(0, 47) + "…" : t) : "untitled";
  }

  async function openFork(fromChat, fork, prefill = "") {
    page.pushNextAddress = true;
    // With the files checked out beside the repository, the fork's hands work there: that is the point of it
    // (the server sends the fork's turns to that folder; the chip shows it).
    const chat = putChat({
      id: newChatId(),
      kind: "fork",
      chainId: fork.chainId,
      cwd: fork.tree?.worktree || fromChat.cwd,
      model: fromChat.model,
      forkedFrom: { from: fork.forkedFrom, fromTitle: chatTitle(fromChat), atTurn: fork.atTurn, worktree: fork.tree?.worktree || "" },
    });
    const treeNote = fork.tree?.worktree ? ` · the files are checked out at ${fork.tree.worktree}` : fork.tree?.note ? ` · ${fork.tree.note}` : "";
    chat.forkNote = `⑂ forked at turn ${fork.atTurn} of “${chatTitle(fromChat)}” — ${fork.copied?.turns ?? "?"} turns, ${fork.copied?.blocks ?? "?"} blocks carried over${treeNote}. Your next message continues it.`;
    selectChat(chat.id);
    try {
      await hydrate(chat);
    } catch (e) {
      toast(errText(e), "err");
    }
    // The message it goes on with is the fork's draft, kept with the chat: the address the fork opens at shows it again
    // (`selectChat`, which puts the chat's own draft in the box).
    if (prefill) {
      saveDraft(chat, prefill);
      if (chatOf(state.currentId) === chat) composer.setDraft(prefill);
    }
    sidebar.load();
    if (fork.tree?.note && !fork.tree?.worktree) toast(fork.tree.note, "err");
    toast("Fork created: your next message continues from that turn");
  }

  return { forkHere, chatTitle, forkModal, undoFiles, redoFiles, openFork };
}
