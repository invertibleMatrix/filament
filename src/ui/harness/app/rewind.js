// @ts-check
// Rewind and fork: the turns a chat can go back to, what of its files goes back with it, a rewind undone, and a second chat
// made from any point of one.
import { h } from "../../lib/dom.js";
import { FORK_TRANSCRIPT_WORDS } from "../../lib/context-words.js";
import { api } from "../lib/api.js";
import { state, chatOf, putChat, newChatId, saveDraft } from "../state.js";
import { fileWords, rewindButton, turnsWords } from "../conversation/rewound.js";
import { carryControl } from "../widgets/carry.js";
import { dialog } from "../lib/ui.js";
import { firstMessageName, forkTreeWords } from "../lib/labels.js";
import { unsent, forkable } from "../conversation/history.js";

/** @param {import("../app.js").Page} page */
export function createRewind(page) {
  const { coderNameOf, composer, errText, forkAt, hydrate, seenMoved, selectChat, sidebar, toast } = page;

  // ---------------------------------------------------------------------------------------------------
  // Rewind in place (the owner's word of 10-27; the Designer's design; app/sessions/rewind.js)
  // ---------------------------------------------------------------------------------------------------
  /** Why the chat cannot rewind now, in the Designer's words; null where it can. @param {any} chat */
  function rewindRefusal(chat) {
    if (!chat?.chainId || !(chat.turns || []).some((/** @type {any} */ t) => t.n != null && t.status !== "streaming" && !unsent(t))) return "Nothing to rewind yet: rewind after the chat's first reply";
    if (chat.live || chat.view?.holder) return "A turn is running in this chat: rewind once it ends, or stop it first";
    return null;
  }

  /**
   * The messages of yours a rewind can go back to, newest first: not one Filament or a coding agent began (the turn's
   * `by`), nor one rewound already, nor one on no record (`unsent`). @param {any} chat
   */
  const rewindable = (chat) =>
    (chat.turns || []).filter((/** @type {any} */ t) => t.n != null && !unsent(t) && !t.rewound && !t.commandText && !t.by && String(t.userText || "").trim()).reverse();

  /** "12 min ago", for the list and the confirm's head. @param {any} at */
  function rewindAgo(at) {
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
   * `/rewind` and Esc Esc in an empty box (the Designer's §1): your messages, newest first, each with the files its turn
   * changed; picking one opens the confirm. Nothing moves here.
   */
  async function rewindList() {
    const chat = chatOf(state.currentId);
    const why = rewindRefusal(chat);
    if (why) return void toast(why, "err");
    const mine = rewindable(chat);
    if (!mine.length) return void toast("Nothing to rewind yet: rewind after the chat's first reply", "err");
    /** @type {Map<number, number>} */
    const counts = new Map();
    /** @type {any} */
    let d = null;
    const rows = mine.map((/** @type {any} */ t) => {
      const files = h("span", { class: "rw-pick-files muted" });
      const b = h("button", { class: "rw-pick", type: "button", onclick: () => { d.close(); rewindConfirm(chat, t); } },
        h("span", { class: "rw-pick-n muted" }, `Turn ${t.n}`),
        h("span", { class: "rw-pick-text" }, clipLine(t.userText, 70)),
        files,
        h("span", { class: "rw-pick-ago muted" }, rewindAgo(t.startedAt)));
      return { t, b, files };
    });
    const list = h("div", { class: "rw-picks", role: "listbox" }, ...rows.map((r) => r.b));
    // ↑↓ move through the list, Enter picks (the button's own), Esc closes (the dialog's).
    list.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const at = rows.findIndex((r) => r.b === document.activeElement);
      const next = rows[Math.max(0, Math.min(rows.length - 1, (at < 0 ? -1 : at) + (e.key === "ArrowDown" ? 1 : -1)))];
      next?.b.focus();
    });
    d = dialog({
      title: "Rewind to an earlier message",
      description: "Pick the message to go back to. Nothing moves until you confirm.",
      body: list,
      cls: "rw-dialog",
      wide: true,
      actions: [{ label: "Cancel", variant: "outline", onClick: () => d.close() }],
    });
    rows[0]?.b.focus();
    // "3 files" from the turns' record alone, no git (the changes route's `scope=turns`).
    api(`/memory/sessions/${encodeURIComponent(String(chat?.chainId))}/changes?scope=turns`).then((/** @type {any} */ r) => {
      for (const t of r?.turns || []) counts.set(Number(t.n), Number(t.files) || 0);
      for (const row of rows) {
        const n = counts.get(Number(row.t.n)) || 0;
        row.files.textContent = n ? (n === 1 ? "1 file" : `${n} files`) : "";
      }
    }).catch(() => {});
  }

  /**
   * The rewind's confirm (the Designer's §2–3): what goes back — files and conversation (the default), the conversation
   * alone, or the files alone (the files card's Undo) — read from the server before the button wakes; Fork instead
   * (Edit's fork, the text filled in), Cancel, and the button that rewinds. The message goes back in the box for either
   * conversation choice, above a draft already there. While a question waits for the person's answer (the read's
   * `asking`) it says so up front: the conversation's rewind takes the question away with the turn that asked, and the
   * files alone are not offered — the files card's Undo chooses files and conversation instead.
   * @param {any} chat @param {any} turn @param {{ what?: string }} [opts]
   */
  function rewindConfirm(chat, turn, opts = {}) {
    const why = rewindRefusal(chat);
    if (why) return void toast(why, "err");
    // A message withdrawn before it went has no turn of the session's to go back to.
    if (unsent(turn)) return void toast("This message never went: there is nothing of it to rewind", "err");
    const n = Number(turn.n);
    const chainId = String(chat.chainId);
    let what = opts.what === "files" || opts.what === "conversation" ? opts.what : "both";
    /** @type {any} */
    let plan = null;
    let busy = false;
    const ago = rewindAgo(turn.startedAt);
    const head = h("div", { class: "rw-from muted small" }, `“${clipLine(turn.userText, 60)}” · turn ${n}${ago ? `, ${ago}` : ""}`);
    const ways = /** @type {const} */ ([["both", "Files and conversation"], ["conversation", "Conversation only"], ["files", "Files only"]]);
    const seg = ways.map(([id, label]) => h("button", { class: "rw-way", type: "button", "aria-pressed": "false", onclick: () => choose(id) }, label));
    const conv = h("div", { class: "rw-sec" });
    const files = h("div", { class: "rw-sec" });
    const more = h("div", { class: "rw-more muted small" });
    const note = h("div", { class: "rw-note muted small" }, "Reading what would change…");
    const askSlot = h("div", { class: "rw-ask" });
    /** @type {any} */
    const d = dialog({
      title: "Rewind to before this message?",
      body: h("div", { class: "rw-body" }, head, askSlot, h("div", { class: "rw-label" }, "Goes back"), h("div", { class: "rw-ways", role: "group" }, ...seg), conv, files, more, note),
      cls: "rw-dialog",
      wide: true,
      actions: [
        // Fork instead forks at this turn: one that failed has no answer to fork at (`forkable`).
        ...(forkable(turn) ? [{ label: "Fork instead", variant: /** @type {const} */ ("ghost"), onClick: () => { d.close(); forkModal(chat, turn, { prefill: turn.userText || "", precheck: true }); } }] : []),
        { label: "Cancel", variant: "outline", onClick: () => d.close() },
        { label: rewindButton(what), onClick: () => void go() },
      ],
    });
    const main = /** @type {HTMLButtonElement | null} */ (d.el.querySelector(".zc-dialog-foot button:last-child"));
    // Enter presses the main button: the focus starts there, not on Fork instead.
    main?.focus();
    // ←/→ change the choice; Enter presses the main button.
    d.el.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        e.preventDefault();
        const at = ways.findIndex(([id]) => id === what);
        choose(ways[(at + (e.key === "ArrowRight" ? 1 : ways.length - 1)) % ways.length][0]);
      } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        void go();
      }
    });
    const span = () => (plan ? turnsWords(plan.conversation.from, plan.conversation.to) : `turn ${n}`);
    const canFiles = () => !!plan && plan.files.length > 0 && !plan.blocked;
    /** Whether the files alone go back: none while a question waits for its answer. */
    const filesAlone = () => canFiles() && !plan.asking;
    /** No rewind of the conversation takes the question that waits: answered first, then rewound. */
    const askingStays = () => !!plan?.asking && plan.asking.turn == null;
    /** @param {string} id */
    function choose(id) {
      if (busy) return;
      if (id !== "conversation" && plan && !canFiles()) return;
      if (id === "files" && plan && !filesAlone()) return;
      what = id;
      paint();
    }
    function paint() {
      note.classList.remove("rw-stale");
      seg.forEach((b, i) => {
        const id = ways[i][0];
        b.setAttribute("aria-pressed", String(id === what));
        b.classList.toggle("on", id === what);
        const off = !!plan && id !== "conversation" && !canFiles();
        const asked = !off && !!plan?.asking && id === "files";
        b.toggleAttribute("disabled", off || asked || busy);
        b.title = off ? filesCannot() : asked ? "A question waits for your answer: the files can't go back alone while it waits" : "";
      });
      if (main) {
        main.textContent = busy ? "Rewinding…" : rewindButton(what);
        main.disabled = busy || !plan || !!plan.busy || (what !== "conversation" && !canFiles()) || (what === "files" && !filesAlone()) || askingStays();
      }
      if (!plan) return;
      // A question waits for its answer: said up front, before what goes back.
      askSlot.replaceChildren(...(plan.asking ? [h("div", { class: "rw-asking small" }, askingStays()
        ? "A question waits for your answer: answer it first, then rewind."
        : `A question from turn ${plan.asking.turn} waits for your answer: rewinding the conversation takes it away with its turn. The files can't go back alone while it waits.`)] : []));
      // Conversation.
      conv.replaceChildren(h("div", { class: "rw-sec-head" }, "Conversation"),
        what === "files"
          ? h("div", { class: "muted small" }, `It stays. With your next message, Filament tells the agent the files went back to before turn ${n}.`)
          : h("div", { class: "muted small" }, `${span()[0].toUpperCase()}${span().slice(1)} ${plan.conversation.to > plan.conversation.from ? "leave" : "leaves"} the conversation. They're kept: Show them on the rewind's line, or open them as a fork. Your message goes back in the box.`));
      // Files, each in its repository where that is not the chat's folder.
      const whereOf = (/** @type {any} */ f) => (f.place && plan.folder && f.place !== plan.folder ? ` in ${String(f.place).split(/[\\/]/).pop()}` : "");
      const rows = plan.files.map((/** @type {any} */ f) => {
        const leaf = String(f.path).split("/").pop() || f.path;
        const where = whereOf(f);
        return h("div", { class: "rw-file" },
          h("span", { class: "rw-file-leaf" }, leaf),
          f.oldPath || leaf !== f.path ? h("span", { class: "rw-file-path muted" }, f.oldPath ? `${f.oldPath} → ${f.path}` : f.path) : null,
          h("span", { class: "rw-file-act" }, `${fileWords(f, n)}${where}${f.via === "command" ? " · inferred from a command" : ""}`));
      });
      const left = plan.left.length
        ? h("details", { class: "rw-left" }, h("summary", { class: "muted small" }, `Keeping ${plan.left.length === 1 ? "1 file" : `${plan.left.length} files`} with edits that may be yours or another chat’s`),
            ...plan.left.map((/** @type {any} */ f) => h("div", { class: "rw-file muted small" }, `${f.path}${whereOf(f)}${f.why ? " · " + f.why : ""}`)))
        : null;
      const cannot = plan.cannot.map((/** @type {any} */ f) => h("div", { class: "rw-file muted small" }, `${f.path}: can't go back — ${f.why}`));
      const outside = plan.outside.length ? h("div", { class: "muted small" }, `Outside Git, kept · ${plan.outside.join(", ")}`) : null;
      const errs = plan.errors.map((/** @type {any} */ x) => h("div", { class: "muted small" }, `In ${x.place}: can't go back — ${x.error}`));
      const n2 = plan.files.length;
      files.replaceChildren(h("div", { class: "rw-sec-head" }, canFiles() ? `Files · ${n2 === 1 ? "1 goes back as it was" : `${n2} go back as they were`} before turn ${n}` : "Files"),
        ...(what === "conversation"
          ? [h("div", { class: "muted small" }, n2 ? `They stay as they are now: ${n2 === 1 ? "1 file keeps" : `${n2} files keep`} what ${span()} changed. With your next message, Filament tells the agent so.` : `${span()[0].toUpperCase()}${span().slice(1)} has no files that can safely go back.`), plan.blocked ? h("div", { class: "muted small" }, filesCannot()) : null, left, ...cannot, outside, ...errs]
          : n2
            ? [...(plan.files.some((f) => f.via === "command") ? [h("div", { class: "rw-file-also" }, "Files inferred from commands may include your edits or another chat’s. Check them before restoring.")] : []), ...rows, left, ...cannot, outside, ...errs]
            : [h("div", { class: "muted small" }, filesCannot()), left, ...cannot, outside, ...errs]).filter((x) => x != null));
      // The lines that apply: a coding agent's own copy of the conversation.
      const agent = coderNameOf(chat);
      more.replaceChildren(...(what !== "files" && agent
        ? [h("div", {}, `${agent} holds its own copy of the conversation: your next message starts a fresh session from Filament's copy of the turns before turn ${n}. Its prompt cache starts cold.`)]
        : []));
      note.textContent = plan.busy || (what === "conversation" ? "Undo brings the turns back until you send your next message." : "Filament saves a snapshot first. Until your next message, Undo can restore files you haven’t edited since.");
    }
    function filesCannot() {
      if (!plan) return "";
      if (plan.blocked) return `Files can't go back: ${plan.blocked}`;
      if (plan.errors.length && !plan.files.length) return `Files can't go back: ${plan.errors[0].error}`;
      return `${span()[0].toUpperCase()}${span().slice(1)} changed no files that can go back: only the conversation goes back.`;
    }
    async function go() {
      if (busy || !plan || plan.busy || (what !== "conversation" && !canFiles()) || (what === "files" && !filesAlone()) || askingStays()) return;
      busy = true;
      paint();
      try {
        const r = await api(`/sessions/${encodeURIComponent(chainId)}/rewind`, { method: "POST", body: { turn: n, what, hash: plan.hash } });
        d.close();
        // Your message back in the box, for either conversation choice, above what you had typed (§5).
        if (what !== "files" && chat.id === state.currentId) {
          const typed = composer.draft();
          const text = String(turn.userText || "");
          composer.setDraft(typed.trim() ? `${text}\n\n${typed}` : text);
          chat.rewindDraft = { put: composer.draft(), was: typed };
        }
        seenMoved(String(chainId));
        chat.rewind = { turn: n, what, line: r.line || null, from: r.from, to: r.to ?? null, files: Number(r.files) || 0 };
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
      if (what !== "conversation" && !canFiles()) what = opts.what === "files" ? "files" : "conversation";
      else if (what === "files" && plan.asking) what = "both";
      paint();
    }).catch((e) => {
      note.textContent = errText(e);
    });
  }

  /** Undo on the rewind's line, until the next message (§4): the files and the turns as they were; the box too. @param {any} chat */
  async function undoRewindIn(chat) {
    try {
      const undone = await api(`/sessions/${encodeURIComponent(chat.chainId)}/rewind/undo`, { method: "POST", body: {} });
      // The message the rewind put in the box leaves it, while the box is still as the rewind left it.
      const put = chat.rewindDraft;
      if (put && chat.id === state.currentId && composer.draft() === put.put) composer.setDraft(put.was || "");
      chat.rewindDraft = null;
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
    const wt = h("input", { type: "checkbox", ...(opts.precheck ? { checked: "" } : {}) });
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
    // With the files checked out beside the repository, the fork's hands work there: the rewind is the point of it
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

  return { forkHere, chatTitle, forkModal, rewindConfirm, undoRewindIn, openFork, rewindList };
}
