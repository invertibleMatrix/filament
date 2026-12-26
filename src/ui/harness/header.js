// @ts-check
// The frame's header (proposal_ux §3.3, §4.2). On the left, the crumb: the project — the folder chip (its leaf, a
// worktree's mark, a hover card with the path and the place) › the chat's title,
// whose press opens the chat menu (pin, rename, archive, copy, reload, move to a worktree, fork) and whose double-click
// renames. The header reads where the chat works, and makes the one place chip — where the chat works, or where its agent
// works now while that is elsewhere; the git card it opens says the rest (place-card.js) — and that place's `+N −N`, all its branch
// holds that its base lacks, a press opening Changes; the two stand under the message box (`place`, the app mounts them:
// in the header they were easy to miss, the owner's of 10-30). The view tabs in the middle. On the right, over the
// panes: a running flow's line (views/flow.js), the pane buttons and the Layout button (the app mounts them:
// panes/pane-buttons.js), Open in — a menu of the editors (URL schemes, remembered) and the system's file manager — and
// Help (local docs). The status capsule stands under the message box (composer.js).
import { openDocs } from "./views/docs-reader.js";
import { h, setHtml } from "../lib/dom.js";
import { api, apiShared, remotePage } from "./lib/api.js";
import { ICONS, icon } from "./lib/icons.js";
import { aheadWords, baseWords, branchWords, placeName, uncommittedWords, worktreeWords } from "./lib/labels.js";
import { inTheWay, pushWords } from "./lib/place-words.js";
import { createPlaceCard } from "./place-card.js";
import { fitCrumb, fitHeader } from "./header-fit.js";
import { menu, popover, tooltip, diffCount, closeOverlaysFor } from "./lib/ui.js";
import { copyText } from "./lib/clipboard.js";
import { routeFor } from "./lib/router.js";
import { WORDS } from "./lib/words.js";
import { chooseEditor, chosenEditor, editorsHere, fileManagerName, openInEditor } from "./lib/editors.js";
import { HOST } from "./lib/host-profile.js";
import { gitMovedFor } from "./lib/git-moved.js";
import { machineChip } from "./lib/machine-chip.js";
import { THREAD_TAG } from "./lib/thread-head.js";
import { openChatThere, opensThere } from "./lib/chat-open.js";
import { archiveChat } from "./archive-chat.js";
import { unarchivedWords } from "./lib/thread-archive.js";
import { chatMenuItems, worktreeItem } from "./lib/chat-menu.js";

/** A mouse's single press on the title waits this long for a second one, which renames instead of opening the menu. */
const DOUBLE_PRESS_MS = 240;

/**
 * @param {{ onFork: () => void, onReload: () => void, onRenamed: (title: string, chat: any) => void, onArchived: () => void,
 *   onToast: (msg: string, kind?: string) => void, getChat: () => any, onOpenChanges?: () => void, onAsk?: (words: string) => void, onPlace?: () => void,
 *   onMove?: () => void, onMoveOn?: () => void, onComeHere?: () => void, at?: () => string, closedCards?: () => number, onShowClosedCards?: () => void, platform?: () => string,
 *   onOpenFolder?: (path: string) => void, onWelcome?: () => void, viewOnly?: () => boolean,
 *   watchable?: () => true | "project" | "make" | "deleted", onWatch?: () => void,
 *   threadsListed?: () => boolean, onShowThreads?: () => void,
 *   listActs?: () => ({ thread: boolean, away?: string, far?: Partial<import("./lib/chat-menu.js").MenuActs> | null, lacks?: string, pinned?: boolean, silent?: string } & Partial<import("./lib/chat-menu.js").MenuActs>) | null,
 *   onBack?: () => void, onMore?: (anchor: HTMLElement) => void }} cb
 *   `onArchived`: the chat shown was archived or unarchived from its menu, which the left bar reads again;
 *   `onBack`, `onMore`: a narrow page's ← and ⋮ (shell.js width class), the page back a step and its views and panes;
 *   `threadsListed`: whether the Threads pane lists a thread of the chat shown, which the linked
 *   chats' chip's Show in the Threads pane opens (`onShowThreads`);
 *   `onOpenChanges`: the `+N −N`'s press and the git card's Open Changes; `onAsk`: words the git card's Commit… and the like write into the message box; `onPlace`: where the chat shown works was
 *   read (`placeOf`); `onMove`: Move to a worktree…, the chat menu's and the place card's; `onMoveOn`: Continue on another machine…; `onComeHere`: Continue here…, asked of the desk showing the page; `at`: this page's machine, where the person sits at another; `closedCards`: how many of
 *   the chat's agent cards the person hid, which `onShowClosedCards` brings back (E37); `platform`: the system Filament
 *   runs on, as `/api/state` says it, which names the file manager; `onOpenFolder`: the Open in menu's file manager item;
 *   `viewOnly`: the page is a view-only device's, whose chat menu copies and reloads alone; `watchable`: true where
 *   the chat shown is of a project that has a Space, which a watcher of it would live in; "make" where its project has
 *   none yet, which the press makes (by need, 11-12); "deleted" where its project's deleted Space waits, and "project"
 *   where the chat is of no project, neither of which the press can help; `onWatch`: Watch this chat…, the chat menu's
 */
export function createHeader(cb) {
  let chat = null;

  // --- the crumb: the project's folder chip and its hover card ---
  // Folder selection publishes to subscribers without making the breadcrumb a text field.
  const folderIn = Object.assign(new EventTarget(), { value: "" });
  const folderLeaf = h("span", { id: "folder-leaf", class: "ws-leaf" }, "No Project");
  const folderIc = h("span", { class: "ws-chip-ic", html: icon("folder") });
  const chip = h("span", { class: "ws-chip" }, folderIc, folderLeaf);
  /** @type {any} */
  let hoverCard = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let hoverTimer;
  const hideCard = () => {
    clearTimeout(hoverTimer);
    if (hoverCard) { hoverCard.close(); hoverCard = null; }
  };
  chip.addEventListener("pointerenter", () => {
    if (hoverCard) return;
    hoverTimer = setTimeout(async () => {
      const cwd = folderIn.value.trim();
      if (!cwd) return;
      const body = h("div", { class: "ws-card" }, h("div", { class: "ws-path" }, cwd));
      const card = (hoverCard = popover(chip, body, { side: "bottom", align: "start" }));
      const p = await refreshGit();
      if (hoverCard === card && p) body.append(h("div", { class: "gc-sub" }, placeSaid(p, cwd)));
    }, 300);
  });
  chip.addEventListener("pointerleave", hideCard);

  // --- the title: a press opens the chat menu, a double-click renames ---
  const titleEl = h("span", { id: "chat-title", class: "c-title" }, WORDS.newChat);
  const titleChev = h("span", { class: "c-title-chev", "aria-hidden": "true", html: icon("chevronDown") });
  const titleBtn = h("span", { class: "c-title-btn", role: "button", tabindex: "0", "aria-haspopup": "menu", "aria-label": "Chat menu" }, titleEl, titleChev);
  // A name cut at the header's width is said whole on the hover, before what a press does.
  tooltip(titleBtn, { title: () => (titleEl.scrollWidth > titleEl.clientWidth ? `${titleEl.textContent} · Chat menu — double-click to rename` : "Chat menu — double-click to rename") });
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let pressTimer;
  /** The chat menu as last opened: while it shows, a press on the name closes it. @type {{ el: HTMLElement } | null} */
  let titleMenu = null;
  titleBtn.addEventListener("click", (e) => {
    clearTimeout(pressTimer);
    if (e.detail > 1) return; // a double-click's second press: the rename's
    // The chevron, a key, and a press while the menu shows (it closes) act at once; a mouse's press on the name waits
    // out a double-click.
    if (e.detail === 1 && !titleChev.contains(/** @type {Node} */ (e.target)) && !titleMenu?.el.isConnected) pressTimer = setTimeout(chatMenu, DOUBLE_PRESS_MS);
    else chatMenu();
  });
  titleBtn.addEventListener("dblclick", () => {
    clearTimeout(pressTimer);
    rename();
  });
  titleBtn.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    chatMenu();
  });
  /** Ends the rename under way, saving it to the chat it was begun on. @type {(() => void) | null} */
  let editing = null;
  function rename() {
    // A double press on the title renames — never on a view-only device's page.
    if (editing || !chat?.chainId || cb.viewOnly?.()) return;
    // One that runs on another machine has its name there, as its row in the bar shows it.
    const list = cb.listActs?.();
    if (list?.silent) return cb.onToast(list.silent, "err");
    if (list?.far?.rename) return list.far.rename();
    const mine = chat;
    const before = chatTitleText();
    const input = h("input", { class: "c-title-edit zc-input", type: "text", value: before, placeholder: "the chat's name" });
    titleBtn.replaceWith(input);
    input.focus();
    input.select();
    let finished = false; // Chrome fires blur inside replaceWith while the input is focused — one done only
    /** @param {boolean} commit */
    const done = async (commit) => {
      if (finished) return;
      finished = true;
      const title = input.value.trim();
      editing = null;
      input.replaceWith(titleBtn);
      if (!commit || !title || title === before) return;
      try {
        await api(`/sessions/${encodeURIComponent(mine.chainId)}/settings`, { method: "PATCH", body: { patch: { display: { title } } } });
        cb.onRenamed(title, mine);
      } catch (e) {
        cb.onToast(String(/** @type {any} */ (e)?.message || e), "err");
      }
    };
    editing = () => void done(true);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); done(true); }
      else if (e.key === "Escape") { e.preventDefault(); done(false); }
    });
    input.addEventListener("blur", () => done(true));
  }
  function chatTitleText() {
    return titleEl.textContent || "";
  }

  // The title menu adds copy, load and reload to the sidebar actions. The list provides the session for Load.
  function chatMenu() {
    const c = chat;
    const has = !!c?.chainId;
    const list = has ? cb.listActs?.() ?? null : null;
    titleMenu = menu(chatMenuItems(
      { has, pinned: list?.pinned ?? !!c?.pinned, archived: !!c?.archived, thread: !!list?.thread, away: list?.away || "", reach: !!list?.far, silent: list?.silent, lacks: list?.lacks, at: cb.at?.() || "", live: !!c?.live, viewOnly: !!cb.viewOnly?.() },
      {
        ...list,
        pin: (wanted) => { if (c === chat) void togglePinned(wanted); },
        rename: () => rename(),
        archive: () => archive(),
        unarchive: () => void unarchive(),
        header: {
          copyPath: () => copyFolder(),
          copyChatPath: () => void copyText(`${location.origin}${location.pathname}${routeFor("task", { id: c.chainId })}`, { what: "the chat path" }),
          copyId: () => void copyText(c.chainId, { what: "the session ID" }),
          reload: () => cb.onReload(),
        },
        fork: () => cb.onFork(),
        ...(cb.onMove ? { worktree: () => cb.onMove?.() } : {}),
        ...(cb.onMoveOn ? { moveOn: () => cb.onMoveOn?.() } : {}),
        ...(cb.onComeHere ? { comeHere: { why: "", run: () => cb.onComeHere?.() } } : {}),
        ...(cb.onWatch ? { watch: { can: cb.watchable?.() || "project", run: () => cb.onWatch?.() } } : {}),
        ...(cb.onShowClosedCards ? { hidden: { n: cb.closedCards?.() ?? 0, show: () => cb.onShowClosedCards?.() } } : {}),
        ...list?.far,
      },
    ), { anchor: titleBtn, side: "bottom", align: "start", width: 300 });
  }
  /** Move to a worktree…: the place card's, as the chat menu's. @param {any} c */
  const moveItem = (c) => worktreeItem(!!c?.chainId, !!c?.live, cb.onMove);
  /**
   * Pin or unpin the chat: `wanted`, what the press asked for — what the menu offered, else the opposite of what the
   * page shows —, sent as it is, and the chat drawn as the server's answer has it (X10: a press read against a state
   * that had moved wrote nothing, and the page said Pinned all the same). @param {boolean} [wanted]
   */
  async function togglePinned(wanted) {
    if (!chat?.chainId || cb.viewOnly?.()) return;
    // A thread that runs on another machine has its pin there.
    const list = cb.listActs?.();
    if (list?.silent) return cb.onToast(list.silent, "err");
    wanted ??= !(list?.pinned ?? chat.pinned);
    if (list?.far?.pin) return list.far.pin(wanted);
    const selected = chat;
    const id = selected.chainId;
    try {
      const r = await api(`/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { patch: { display: { pinned: wanted } } } });
      const pinned = r?.flat?.["display.pinned"] === true;
      if (selected.chainId === id) {
        selected.pinned = pinned;
        selected.pinChangedAt = Date.now();
      }
      cb.onToast(pinned ? "Pinned" : "Unpinned");
    } catch (e) {
      cb.onToast(String(/** @type {any} */ (e)?.message || e), "err");
    }
  }

  /** Archive, asking first where the chat has threads whether they go with it (archive-chat.js). */
  async function archive() {
    const c = chat;
    if (!c?.chainId) return;
    if (!(await archiveChat({ id: String(c.chainId), name: chatTitleText() }, (text, kind) => cb.onToast(text, kind)))) return;
    c.archived = true;
    cb.onArchived();
  }

  /** Unarchive, as Settings › Archived does: the threads its Archive all archived with it come back too, said so. */
  async function unarchive() {
    const c = chat;
    if (!c?.chainId) return;
    try {
      const r = await api(`/sessions/${encodeURIComponent(c.chainId)}/settings`, { method: "PATCH", body: { patch: { display: { archived: false } } } });
      c.archived = false;
      cb.onToast(unarchivedWords(chatTitleText(), r));
      cb.onArchived();
    } catch (e) {
      cb.onToast(String(/** @type {any} */ (e)?.message || e), "err");
    }
  }

  // --- the place chip (proposal_ux M2: one chip for the branch, "now in" and "also") ---
  const placeIc = h("span", { class: "place-ic", html: icon("gitBranch") });
  const placeName_ = h("span", { class: "place-name" });
  const placeAhead = h("span", { class: "place-ahead" });
  const placeMore = h("span", { class: "place-more" });
  const placeChip = h("button", { class: "place-chip hidden", type: "button", "aria-haspopup": "dialog" }, placeIc, placeName_, placeAhead, placeMore);
  tooltip(placeChip, { title: () => placeTip() });
  placeChip.addEventListener("click", (e) => {
    e.stopPropagation();
    hideCard();
    placeCard.open();
  });
  for (const on of ["pointerenter", "focus"]) placeChip.addEventListener(on, () => placeCard.ready());

  /** Where the agent works now, as its running turn's newest `place` says. @type {{ place: string, home: boolean } | null} */
  let nowAt = null;
  /** Each place's `/git/place` answer, read once while the chat is shown: its branch and whether it is a worktree. @type {Map<string, Promise<any>>} */
  const nowReads = new Map();
  const nowRead = () => {
    const at = nowAt?.place;
    if (!at) return Promise.resolve(null);
    let p = nowReads.get(at);
    if (!p) nowReads.set(at, (p = api(`/git/place?cwd=${encodeURIComponent(at)}`).catch(() => null)));
    return p;
  };
  /** One place, however its slashes and case are spelled. @param {string} p */
  const placeKey = (p) => String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  /** Where the agent works now, while that is not the chat's folder. */
  const away = () => (nowAt && !nowAt.home ? nowAt.place : null);
  /** The other places the chat shown's agents wrote in, the one the agent works in now left out (the chip names it). */
  const alsoNow = () => {
    const a = away();
    const p = drawn && drawn.chat === chat ? drawn.p : null;
    return (p?.also || []).filter((/** @type {any} */ x) => !a || placeKey(x.place || x.cwd) !== placeKey(a));
  };
  /** The chip's words on hover: the branch whole, which a long name's chip cuts short. */
  const placeTip = () => {
    const a = away();
    const n = alsoNow().length;
    const more = n ? ` · also wrote in ${n} other folder${n === 1 ? "" : "s"}` : "";
    const named = placeName_.textContent && placeName_.textContent !== "also" ? `: ${placeName_.textContent}` : "";
    return a ? `The agent works in ${placeName(a)} now${more}` : `Where this chat works${named}${more}`;
  };

  /**
   * The chip: while the agent works outside the chat's folder, that place (live, its branch once read); else the
   * folder's branch and how far from its base — on the base, what the remote lacks —, amber while something is in the way
   * there. A folder and a number: the other places its agents wrote in. Hidden with nothing to say.
   */
  function drawPlaceChip() {
    drawChip();
    placeCard.paint();
  }
  function drawChip() {
    const p = drawn && drawn.chat === chat ? drawn.p : null;
    const a = away();
    const n = alsoNow().length;
    const home = p?.ok ? branchWords(p) : "";
    placeChip.classList.toggle("hidden", !a && !home && !n);
    placeChip.classList.toggle("away", !!a);
    placeChip.classList.toggle("is-way", !a && !!inTheWay(p));
    placeMore.replaceChildren(...(n ? [h("span", { class: "place-ic", html: icon("folder") }), String(n)] : []));
    if (a) {
      setHtml(placeIc, icon("folder"));
      placeName_.textContent = placeName(a);
      placeAhead.textContent = "";
      drawStats(null);
      const read = nowRead();
      void read.then((q) => {
        // A read the feed's word put aside (`gitMoved`) lands after the one asked in its place: only the newest draws.
        if (away() !== a || nowReads.get(a) !== read) return;
        nowSeen = q ? { at: a, q } : null;
        placeCard.paint();
        if (!q?.ok) return;
        setHtml(placeIc, icon(q.worktree ? "gitFork" : "folder"));
        if (branchWords(q)) placeName_.textContent = branchWords(q);
        drawStats(q);
      });
      return;
    }
    setHtml(placeIc, icon(p?.ok && p.worktree ? "gitFork" : "gitBranch"));
    placeName_.textContent = home || (n ? "also" : "");
    placeAhead.textContent = p?.ok ? aheadWords(p) || pushWords(p) : "";
    drawStats(p);
  }

  /**
   * Moving the chat to another project its agents work in, so that its checks, worktrees, Changes and memory are that
   * one's: none for a worktree of its own repository, nor a folder inside its own.
   * @param {any} x  the place @param {any} p  the chat's own @param {string} cwd @param {() => void} close
   */
  const moveHere = (x, p, cwd, close) => {
    const moveTo = cb.listActs?.()?.moveTo;
    const at = String((x?.ok && x.place) || "");
    if (!moveTo || !at || (p?.ok && x.main && placeKey(x.main) === placeKey(p.main)) || `${placeKey(at)}/`.startsWith(`${placeKey(cwd)}/`)) return null;
    return h("button", { class: "sm ghost", type: "button", "data-writes": "", title: "The conversation and its tasks move to this project. Files stay where they are.", onclick: () => { close(); moveTo(at); } }, h("span", { html: icon("folder") }), "Move this chat here…");
  };

  let placeMark = "";
  /** The place the agent works in now, once read. @type {{ at: string, q: any } | null} */
  let nowSeen = null;
  /** What the chip opens (place-card.js). */
  const placeCard = createPlaceCard({
    chip: placeChip,
    shown: () => {
      const p = drawn && drawn.chat === chat ? drawn.p : null;
      const a = away();
      return { cwd: chat?.cwd || folderIn.value.trim(), p, away: a, now: a && nowSeen?.at === a ? nowSeen.q : null, also: alsoNow() };
    },
    read: () => Promise.all([refreshGit(), nowRead()]),
    moveHere: (x, close) => moveHere(x, drawn?.p, chat?.cwd || "", close),
    moveItem: () => moveItem(chat),
    onOpenChanges: () => cb.onOpenChanges?.(),
    ...(cb.onAsk ? { onAsk: (words) => cb.onAsk?.(words) } : {}),
  });

  /**
   * Where the agent works now, from its running turn (the aligned run's `place`); null when no turn runs or it has
   * worked in the chat's folder alone. Drawn when it moves.
   * @param {{ place: string, home: boolean } | null} now
   */
  function setNow(now) {
    const next = now?.place ? { place: String(now.place), home: now.home === true } : null;
    if (next?.place === nowAt?.place && next?.home === nowAt?.home) return;
    nowAt = next;
    drawPlaceChip();
  }

  // --- the place's `+N −N`: all its branch holds that its base lacks, committed or not, not one turn's (the owner's of
  // 11-08: "it should not show this per turn changes but as a whole changes in current working branch"); on its base,
  // what is uncommitted. A dot by it while some of it is not committed yet: a branch whose work is all committed keeps
  // its count, and read as work left undone. A press opens Changes ---
  const stats = diffCount({});
  const statsDot = h("span", { class: "c-diff-dot hidden", role: "img" });
  const statsBtn = h("button", { class: "c-diff", type: "button", onclick: () => cb.onOpenChanges?.() }, stats.el, statsDot);
  /** The place the count is of, as last drawn: its `/git/place` answer. @type {any} */
  let statsOf = null;
  tooltip(statsBtn, { title: () => statsTip(statsOf) });
  /** The count's words on hover. @param {any} p */
  const statsTip = (p) => {
    const branch = p?.ok ? branchWords(p) : "";
    const files = Number(p?.sinceBase?.files) || 0;
    const n = files ? ` (${files} file${files === 1 ? "" : "s"})` : "";
    // No count read — git could not tell, or the branch shares no commit with its base —: none promised.
    if (!branch || !p.sinceBase) return "Open Changes";
    return p.base && !p.onBase
      ? `All ${branch} holds that ${p.base} lacks${!p.uncommitted ? `, committed or not${n}` : uncommittedBeside(p) ? `${n}, with ${uncommittedWords(p.uncommitted)}` : `${n}, all committed`} — open Changes`
      : `What is uncommitted on ${branch}${n} — open Changes`;
  };
  /** Whether some of a branch's count is not committed yet; on its base the count is that alone, and says so itself. @param {any} p */
  const uncommittedBeside = (p) => !!p?.ok && !!p.base && !p.onBase && Number(p.uncommitted?.files) > 0;
  /** The count of a place read whole, or none. @param {any} p */
  function drawStats(p) {
    statsOf = p?.ok ? p : null;
    const s = statsOf?.sinceBase;
    stats.update(Number(s?.added) || 0, Number(s?.removed) || 0);
    const beside = uncommittedBeside(statsOf);
    statsDot.classList.toggle("hidden", !beside);
    statsDot.setAttribute("aria-label", beside ? uncommittedWords(statsOf.uncommitted) : "");
  }

  // --- Open in: a press opens its menu, never an editor at once (the owner's of 11-01: "this button on top bar should be
  // a dropdown and not open directly into VS code and add a fourth option there as well which would be open in explorer
  // or finder whatever the os platform is") — the editors (URL schemes; the one picked is remembered, and every open
  // button on the page follows it), the folder in the system's file manager, its path copied. On another machine's page
  // (the owner's remote Filament of 11-06) the editors that open its folder over SSH, none where the rail reached it by no
  // alias, and no file manager: that one would open on its screen. Inside an IDE that opens files (lib/host-profile.js)
  // there is none: the IDE holds the folder already ---
  const editorBtn = h("button", { class: `ghost icon hdr-editor${HOST.has("files") ? " hidden" : ""}`, type: "button", "aria-label": "Open in", "aria-haspopup": "menu", html: ICONS.code });
  tooltip(editorBtn, { title: "Open in…" });
  /** The Open in menu's rows: the button's own, or ⋯'s where the bar has no room for it. */
  const openItems = () => {
    const editors = editorsHere();
    return [
      ...(editors.length
        ? [
          { type: "label", label: "Open in" },
          ...editors.map((ed) => ({
            label: ed.label,
            type: "radio",
            checked: chosenEditor()?.id === ed.id,
            onClick: () => { chooseEditor(ed.id); openEditor(); },
          })),
          { type: "separator" },
        ]
        : []),
      ...(remotePage() ? [] : [{ label: `Open in ${fileManagerName(cb.platform?.())}`, icon: "folderOpen", onClick: () => openFolder() }]),
      { label: "Copy path", icon: "copy", onClick: () => copyFolder() },
    ];
  };
  /** @param {Event} e */
  const openMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    menu(openItems(), { anchor: editorBtn, side: "bottom", align: "end", width: 196 });
  };
  editorBtn.addEventListener("click", openMenu);
  editorBtn.addEventListener("contextmenu", openMenu);
  /** The chat's folder, or the one typed for a chat not started; "" where none is chosen yet. */
  const folderOf = () => chat?.cwd || folderIn.value.trim();
  const noFolder = () => cb.onToast("Choose the project folder first", "err");
  function openEditor() {
    if (!openInEditor(folderOf())) noFolder();
  }
  function openFolder() {
    const cwd = folderOf();
    if (!cwd) return void noFolder();
    cb.onOpenFolder?.(cwd);
  }
  /** Copy path, the chat menu's and this menu's: with no folder chosen, said as the rows beside it say it. */
  function copyFolder() {
    const cwd = folderOf();
    if (!cwd) return void noFolder();
    void copyText(cwd, { what: "the path" });
  }

  // --- Help ---
  const helpBtn = h("button", { class: "ghost icon hdr-help", type: "button", "aria-label": "Help", html: ICONS.circleHelp });
  const helpItems = () => [
    { label: "Product docs", icon: "fileText", onClick: () => void openDocs() },
    { label: "Keyboard shortcuts", icon: "circleHelp", onClick: () => { location.hash = routeFor("settings", { section: "shortcuts" }); } },
    ...(cb.onWelcome ? [{ label: "Welcome tour", icon: "sparkles", onClick: () => cb.onWelcome?.() }] : []),
  ];
  helpBtn.onclick = (e) => {
    e.stopPropagation();
    menu(helpItems(), { anchor: helpBtn, side: "bottom", align: "end" });
  };
  tooltip(helpBtn, { title: "Help" });

  // --- a narrow page's (shell.js width class): ← back a page — a pane to its chat, a view to Chat, compact the chat to
  // the chats —, and ⋮, which holds what the wide header shows as tabs and buttons. CSS shows them on a narrow page
  // alone; ← while there is a page to go back to (the root's `can-back`, the app's) ---
  const backBtn = h("button", { class: "ghost icon hdr-back", type: "button", "aria-label": "Back", html: ICONS.arrowLeft, onclick: () => cb.onBack?.() });
  tooltip(backBtn, { title: "Back" });
  const moreBtn = h("button", { class: "ghost icon hdr-more", type: "button", "aria-label": "Views and panes", "aria-haspopup": "menu", html: ICONS.ellipsis });
  moreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cb.onMore?.(moreBtn);
  });
  tooltip(moreBtn, { title: "Views and panes" });

  // --- the slots ---
  // A running flow's line (HarnessV4_Flow_Plan §4.8): the app mounts it here.
  const statusSlot = h("span", { class: "hdr-status" });
  // The pane buttons and the Layout button (panes/pane-buttons.js).
  const paneSlot = h("span", { class: "hdr-panes" });
  const layoutSlot = h("span", { class: "hdr-layout" });
  // The machine this page is, left of Changes, once another is kept beside this one (the desktop app's alone).
  const machine = machineChip({ tip: tooltip });
  // The session's view tabs (HarnessV3-Views VW-D1) take the middle; the app mounts them (views/host.js).
  const viewsSlot = h("div", { class: "view-tabs-slot" });

  // Another machine's agents started this chat: their mark, its words in its title (app.js `paintFromAgents`) — the
  // words themselves pushed the chat's name out of a narrow bar's crumb.
  const fromEl = h("span", { class: "c-from hidden", role: "img", html: icon("bot") });
  // …and one that came here from another machine: the same, by its own mark.
  const cameEl = h("span", { class: "c-from hidden", role: "img", html: icon("laptop") });
  // A thread, or a chat whose agent started threads (core/threads.js): the linked chats' chip after the views — "Thread
  // of Build the login flow", "2 threads", counting what the Threads pane lists — which opens the way to each: the chat
  // that started this one ("Thread of Build the login flow on MacBook" for one on another machine, opened there), the
  // threads the pane lists, then those of its own that are archived, under their own label
  // (app.js `paintThreads`); and, while the pane lists one, Show in the Threads pane last. A chat whose threads are all
  // archived says nothing of them. In the crumb it cut the chat's name to its first letter, and beside the views, whose
  // box never gives up its width, it did the same: on its own it gives up its words before the title a letter.
  // While the Threads button stands at the bar's right with their count, the chip leaves them to it (the owner's top bar
  // of 12-26 said the same threads twice): it says the way up alone, and a chat no other started has none.
  /** @type {import("./lib/threads-pane.js").ChipThreads} */
  let linked = { from: null, started: [], archived: [] };
  /** Whether the Threads button stands, counting the chat's threads itself (`threadsCounted`). */
  let counted = false;
  const threadWords = h("span", { class: "c-thread-words" });
  const threadEl = h("button", {
    class: "c-thread hidden", type: "button", "aria-haspopup": "menu",
    onclick: (/** @type {MouseEvent} */ e) => {
      e.stopPropagation();
      /** @param {string} id */
      const go = (id) => { location.hash = routeFor("task", { id }); };
      const from = linked.from;
      // Its lead on another machine opens there, where this page has a way (lib/chat-open.js); else it is named alone.
      const fromRow = from?.machine
        ? { label: from.title, icon: "messageCircle", desc: `On ${from.machine.name}`, disabled: !opensThere(from.machine), onClick: () => from.machine && void openChatThere(from.machine, from.id, from.title) }
        : from ? { label: from.title, icon: "messageCircle", onClick: () => go(from.id) } : null;
      menu([
        ...(fromRow ? [{ type: "label", label: "Thread of" }, fromRow] : []),
        ...(linked.from && linked.started.length ? [{ type: "separator" }] : []),
        ...(linked.started.length ? [{ type: "label", label: linked.started.length === 1 ? "Its thread" : "Its threads" }, ...linked.started.map((t) => ({ label: t.title, icon: "messagesSquare", ...(t.of ? { desc: t.of } : {}), onClick: () => go(t.id) }))] : []),
        ...(linked.started.length && linked.archived.length ? [{ type: "separator" }, { type: "label", label: "Archived" }, ...linked.archived.map((t) => ({ label: t.title, icon: "archive", onClick: () => go(t.id) }))] : []),
        ...(linked.started.length && cb.onShowThreads && cb.threadsListed?.() ? [{ type: "separator" }, { label: "Show in the Threads pane", icon: "panelRight", onClick: () => cb.onShowThreads?.() }] : []),
      ], { anchor: threadEl, side: "bottom", align: "start", width: 260 });
    },
  }, h("span", { class: "c-thread-ic", html: ICONS.messagesSquare }), threadWords, h("span", { class: "c-thread-chev", html: ICONS.chevronDown }));
  /** The chats linked to this one, as the sessions list names them and the Threads pane counts them. @param {typeof linked} o */
  const setThreads = (o) => {
    linked = o;
    paintLinked();
  };
  /** The Threads button stands with their count, or not. @param {boolean} on */
  const threadsCounted = (on) => {
    if (counted === on) return;
    counted = on;
    paintLinked();
  };
  function paintLinked() {
    const o = linked;
    const n = counted ? 0 : o.started.length;
    const many = n === 1 ? "1 thread" : `${n} threads`;
    const on = o.from?.machine ? ` on ${o.from.machine.name}` : "";
    const said = [o.from ? `Thread of ${o.from.title}${on}` : "", n ? many : ""].filter(Boolean).join(" · ");
    threadEl.classList.toggle("hidden", !said);
    threadWords.textContent = said;
    const tip = [o.from ? `A thread the agent of “${o.from.title}”${on} started` : "", n ? `${many} under this chat` : ""].filter(Boolean).join("; ");
    // Its name is its words, said while a narrow header hides them too; the tooltip says the rest.
    threadEl.setAttribute("aria-label", said);
    threadEl.title = tip ? `${tip}: open one` : "";
  }
  // A thread's own words (lib/thread-head.js; the owner's design of 12-01, screen 7): its tag after its name; its brief's
  // card's foot — how it asks, its branch, its letters —, which the timeline puts under the brief (`briefFoot`). The model
  // it runs on and the account it spends are the message box's to say, as in any chat (the owner's of 12-16: "this
  // information is already present in composer"). None of it for a chat that is no thread.
  const threadTag = h("span", { class: "c-thread-tag hidden" }, THREAD_TAG);
  const briefFoot = h("div", { class: "brief-foot hidden" });
  /** What the thread's parts say now: a paint that changes nothing draws nothing. */
  let headShown = "";
  /** @param {import("./lib/thread-head.js").ThreadHead | null} head */
  const setThreadHead = (head) => {
    const key = head ? JSON.stringify([head.asks, head.branch, head.letters, head.there || ""]) : "";
    if (key === headShown) return;
    headShown = key;
    for (const el of [threadTag, briefFoot]) el.classList.toggle("hidden", !head);
    if (!head) {
      briefFoot.replaceChildren();
      return;
    }
    /** @param {Parameters<typeof icon>[0]} ic @param {string} words */
    const fact = (ic, words) => (words ? [h("span", { class: "brief-fact" }, h("span", { class: "brief-fact-ic", html: icon(ic) }), words)] : []);
    briefFoot.replaceChildren(...fact("monitor", head.there || ""), ...fact("shieldCheck", head.asks), ...fact("gitBranch", head.branch), ...fact("mail", head.letters));
  };
  const crumb = h("div", { class: "c-crumb" }, chip, h("span", { class: "c-sep", "aria-hidden": "true" }, "›"), titleBtn, threadTag, fromEl, cameEl);
  // The place chip and its branch's count, under the message box: the app mounts them in the composer's strip.
  const place = h("span", { class: "strip-place" }, placeChip, statsBtn);
  // One row (the owner's look at the design pass, 10-24: a row of the title's own left empty room over the tabs).
  const left = h("div", { class: "c-left" }, backBtn, crumb, h("div", { class: "c-mid" }, viewsSlot), threadEl);
  const right = h("div", { class: "c-right" }, statusSlot, h("span", { class: "c-sp" }), machine?.el ?? null, paneSlot, h("span", { class: "c-div", "aria-hidden": "true" }), layoutSlot, editorBtn, helpBtn, moreBtn);
  const el = h("header", { class: "c-bar" }, left, right);
  // What stands in it gives way by the room there is (header-fit.js), the page's shape read from the frame it stands in.
  const shellHas = (/** @type {string[]} */ ...names) => names.some((n) => !!el.closest(`.${n}`));
  const fitted = fitHeader(
    { bar: el, left, right, title: titleEl, project: folderLeaf, linked: threadWords, parts: [left, right, ...left.children, ...right.children] },
    { docked: () => shellHas("panes-docked"), narrow: () => shellHas("w-compact", "w-medium") },
  );
  const crumbFit = fitCrumb(crumb, titleEl, () => el.classList.contains("crumb-away"));
  /** The buttons that gave way, as rows of ⋯ (panes/pane-buttons.js): each a menu of its own there. */
  const foldedItems = () => [
    ...(fitted.folded("editor") && !HOST.has("files") ? [{ label: "Open in", icon: "code", submenu: openItems() }] : []),
    ...(fitted.folded("help") ? [{ label: "Help", icon: "circleHelp", submenu: helpItems() }] : []),
  ];

  /** A place in a line, as the folder chip's card says it. @param {any} p  a `/git/place` answer @param {string} like  the chat's folder, for the slashes */
  const placeSaid = (p, like) =>
    !p.ok ? p.error || "git could not read it" : [worktreeWords(p, like), branchWords(p), baseWords(p), p.uncommitted ? uncommittedWords(p.uncommitted) : ""].filter(Boolean).join(" · ");

  let gitSeq = 0;
  /** The newest answer drawn, and whose chat it was read for: the Changes pane's place heads read it. @type {{ chat: any, p: any } | null} */
  let drawn = null;
  /**
   * Where the chat works, from GET /api/git/place, once per chat or folder, at each turn's end (GWC-59) and as a card
   * opens. Answers what it drew; null with no folder. `since`: when the feed said the place moved — a read on its way
   * that began before is not the answer (`apiShared`).
   * @param {{ since?: number }} [o]
   */
  async function refreshGit({ since = 0 } = {}) {
    const cwd = chat?.cwd || folderIn.value.trim();
    const mine = ++gitSeq;
    const asked = chat;
    if (!cwd) {
      drawn = { chat: asked, p: null };
      drawPlace(null);
      return null;
    }
    const chain = chat?.chainId ? `&chain=${encodeURIComponent(chat.chainId)}` : "";
    /** @type {any} */
    let p;
    try {
      // The read on its way shared (`apiShared`): opening a chat set the header twice — as it was chosen, and once its
      // transcript came — and the status panel reads the same place, each a read of its own.
      p = await apiShared(`/git/place?cwd=${encodeURIComponent(cwd)}${chain}`, { since });
    } catch (e) {
      p = { ok: false, error: String(/** @type {any} */ (e)?.message || e), also: [] };
    }
    if (mine === gitSeq) {
      drawn = { chat: asked, p };
      drawPlace(p);
      cb.onPlace?.();
    }
    return p;
  }
  /** The folder chip's mark and the place chip, from a `/git/place` answer. @param {any} p */
  function drawPlace(p) {
    // The card's facts are of the commit, the branch and what its remote was last heard to have: read again as those move.
    const mark = p?.ok ? JSON.stringify([p.place, p.branch, p.head, p.upstream]) : "";
    if (mark !== placeMark) placeCard.moved();
    placeMark = mark;
    setHtml(folderIc, icon(p?.ok && p.worktree ? "gitFork" : "folder"));
    drawPlaceChip();
  }
  /**
   * A git mark moved (`git-moved`, lib/git-moved.js): the chat's place, or one of the others its agents wrote in, is
   * read again, and so is the place the agent works in now; each answered at once.
   * @param {any} msg
   */
  function gitMoved(msg) {
    const p = drawn && drawn.chat === chat ? drawn.p : null;
    const cwd = chat?.cwd || folderIn.value.trim();
    if (cwd && gitMovedFor(msg, "place", [cwd, ...(p?.also || []).flatMap((/** @type {any} */ x) => [x.cwd, x.place])])) void refreshGit({ since: Date.now() });
    const at = nowAt?.place;
    if (at && gitMovedFor(msg, "place", [at])) {
      nowReads.delete(at);
      drawPlaceChip();
    }
  }
  /** Where a chat works as the header last read it: its folder's place and the others; null for another chat. @param {any} c */
  const placeOf = (c) => (drawn && drawn.chat === c ? drawn.p : null);

  /** The folder of the chat shown as the header last set it: the same chat set again in it keeps the chip as it stands. */
  let shownCwd = "";
  /** The chat moved: title, stats, the chips. @param {any} c */
  function setChat(c) {
    if (c !== chat) editing?.();
    const was = chat;
    const wasCwd = shownCwd;
    chat = c;
    shownCwd = String(c?.cwd || "");
    nowReads.clear();
    nowAt = null;
    placeCard.close();
    setNow(c?.live?.turn?.aligned?.place || null);
    drawPlaceChip();
    // The chip says the folder of a chat shown anew, or of the chat shown where its folder changed — a move, the worktree
    // made for it, its folder read at last. The chat shown read again in the same folder keeps the chip as it stands: a
    // folder picked there is the one the person's next message opens a new chat in (app.js `readySession`), whatever
    // reads the chat meanwhile.
    if (c?.cwd && (c !== was || c.cwd !== wasCwd)) {
      folderIn.value = c.cwd;
      folderIn.dispatchEvent(new Event("input"));
    } else if (c && was && was !== c && was.cwd && folderIn.value.trim() === String(was.cwd).trim()) {
      // A chat whose folder is not known — an opened chat before its transcript comes, a session with none — never shows
      // the folder of the chat shown before: a send would read it as the folder chosen for this one (app.js
      // `readySession`). A folder picked in the chooser stays its own.
      folderIn.value = "";
      folderIn.dispatchEvent(new Event("input"));
    }
    refreshGit();
  }

  return {
    el, folderIn, folderLeaf, titleEl, fromEl, cameEl, setThreads, threadsCounted, foldedItems, setThreadHead, setChat, togglePinned, setNow, refreshGit, gitMoved, placeOf, hideCard,
    viewsSlot, statusSlot, paneSlot, layoutSlot, place, briefFoot,
    /**
     * Where the crumb stands (the owner's of 11-01: "when the side bar is open we move the git worktree related thing
     * and chat menu ... over there but when side bar is collapsed or hidden we show that exactly the way they currently
     * show ... when side bar is opened we move the tabs to the left as well ... on macbook laptop we have this notch and
     * dynamic island in the center that will get in the way"): `away`, the sidebar's top row while the sidebar shows,
     * the tabs then at the header's left (`.crumb-away`); null, its own place before them. The one crumb moves, never a
     * copy, and what was open on it closes.
     * @param {HTMLElement | null} away
     */
    crumbIn(away) {
      const at = away || left;
      if (crumb.parentNode === at) return;
      hideCard();
      closeOverlaysFor(titleBtn);
      if (away) away.append(crumb);
      else backBtn.after(crumb);
      el.classList.toggle("crumb-away", !!away);
      fitted.fit();
      crumbFit.fit();
    },
  };
}
