// @ts-check
// Works in, at the start (HarnessV4_Git_Plan step 5; proposal_ux §4.13): the Start's second question — where the chat
// changes files — as three choices: This folder, Another worktree (the repository's other places, in its menu, GW-D43)
// and A new worktree, whose branch name sits beside them, made from the message until you type one (GW-D44). Under the
// row, for a new worktree: what it gets a copy of (worktree-copy.js, HarnessV4_Four_Plan FO-D34) and what the send will
// do (GW-D45). The start's sentence reads the folder's path and branch from here. The choice is held on the chat
// (`chat.worksIn`) until its first send: a place's folder is the chat's folder (GW-D49); a new worktree rides the
// create as `worktree` and is made there. Another folder drops it (GWC-101).
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { menu } from "../lib/ui.js";
import { pickRepositories } from "../lib/repositories.js";
import { branchWords, pathLike } from "../lib/labels.js";
import { gitMovedFor } from "../lib/git-moved.js";
import { normalizeCwd, OUTSIDE_WORDS, nameFromMessage, newWorktreeChoice, givenWorktreeChoice, typedName, placeHolding, samePlaceIn, placeNote, placeBlocked, worksInWords, whereWords, makeWords } from "../lib/works-in-words.js";
import { createCopyLine } from "../worktree-copy.js";

/**
 * The row's control, the line under it and the sentence's folder. `chat`: the unborn chat the choice is held on;
 * `folder`: the chooser's; `text`: the message as typed; `changed`: the choice moved, for the Start board to weigh it
 * again (GWC-118).
 * @param {{ chat: () => any, folder: () => string, text: () => string, model?: () => string, ready?: () => void, changed: () => void }} cb
 * @returns {{ control: HTMLElement, line: HTMLElement, where: HTMLElement, refresh: () => void, moved: (msg: any) => boolean, modelChanged: () => void, draftChanged: () => void }}
 */
export function createWorksIn(cb) {
  const glyph = (/** @type {Parameters<typeof icon>[0]} */ name) => h("span", { class: "works-in-ic", html: icon(name) });
  const hereBtn = h("button", { class: "inst-seg-btn works-in-here", type: "button", title: "It changes files in the folder you chose", onclick: () => choose(null) }, glyph("folder"), "This folder");
  const otherText = h("span", { class: "works-in-other-text" });
  const otherBtn = h("button", { class: "inst-seg-btn works-in-other", type: "button", "aria-haspopup": "menu", onclick: (/** @type {Event} */ e) => { e.stopPropagation(); othersMenu(); } },
    glyph("gitFork"), otherText, h("span", { class: "works-in-chev", html: icon("chevronDown") }));
  const newBtn = h("button", { class: "inst-seg-btn works-in-new", type: "button", title: "A branch and a folder of its own, made when you send", onclick: () => makeNew() }, glyph("gitBranch"), "A new worktree");
  const seg = h("div", { class: "inst-seg works-in-seg hidden", role: "group", "aria-label": "Where it works" }, hereBtn, otherBtn, newBtn);
  const nameIn = /** @type {HTMLInputElement} */ (h("input", { class: "works-in-name", type: "text", spellcheck: "false", maxlength: "60", "aria-label": "The new worktree's branch" }));
  const nameWrap = h("label", { class: "works-in-namechip hidden", title: "The new worktree's branch: made from your message until you type one" }, glyph("gitBranch"), nameIn);
  const note = h("span", { class: "works-in-note" });
  const repos = h("button", { class: "ghost sm works-in-repos hidden", type: "button", "aria-haspopup": "dialog", onclick: pick }, "Repositories…");
  const control = h("div", { class: "works-in-ctl" }, seg, repos, nameWrap, note);
  const say = h("p", { class: "works-in-say" });
  const mark = h("span", { class: "works-in-mark" });
  // What the new worktree gets a copy of (HarnessV4_Four_Plan FO-D34): the paths left on ride the choice as `copy`.
  const copy = createCopyLine({
    folder: () => cb.folder(),
    off: () => unborn()?.worksIn?.off || [],
    setOff: (off) => {
      const c = unborn();
      if (c?.worksIn?.make) c.worksIn.off = off;
    },
    changed: () => {
      const c = unborn();
      if (!c?.worksIn?.make || c.worksIn.repositories) return;
      const paths = copy.paths();
      if (paths) c.worksIn.copy = paths;
      else delete c.worksIn.copy;
    },
  });
  const line = h("div", { class: "works-in-line hidden" }, copy.el, h("div", { class: "works-in-said" }, say, mark));
  const where = h("span", { class: "works-in-where" });

  /** The places of the chooser folder's repository as last read, and that folder. */
  /** @type {{ folder: string, answer: any } | null} */
  let read = null;
  /** The folder whose places are being read, while git answers: "" for none. */
  let reading = "";
  let seq = 0;
  let checkSeq = 0;
  let checkTimer = 0;

  const unborn = () => {
    const c = cb.chat();
    return c && !c.chainId ? c : null;
  };
  /** The chooser folder's own place in the last read. */
  const here = () => (read?.answer?.ok ? placeHolding(/** @type {any[]} */ (read.answer.places || []), read.folder) : null);
  /** The repository's places but the chooser folder's own. */
  const others = () => {
    const own = here();
    return read?.answer?.ok ? /** @type {any[]} */ (read.answer.places || []).filter((p) => p !== own) : [];
  };

  function paint() {
    const c = unborn();
    control.inert = !!c?.making;
    const current = !!(c && read && read.folder === cb.folder());
    const repo = current && !!read?.answer?.ok;
    const multi = !!c?.worksIn?.repositories;
    repos.classList.toggle("hidden", !c || !cb.folder());
    repos.textContent = multi ? "Repositories (" + c.worksIn.repositories.ids.length + ")…" : "Repositories…";
    repos.setAttribute("aria-pressed", String(multi));
    seg.classList.toggle("hidden", !repo && !multi);
    newBtn.classList.toggle("hidden", !repo);
    copy.el.classList.toggle("set-hidden", multi);
    const choice = repo || multi ? c.worksIn : null;
    const w = worksInWords(choice, here(), cb.folder());
    for (const [b, on] of /** @type {[HTMLElement, boolean][]} */ ([[hereBtn, w.on === "here"], [otherBtn, w.on === "other"], [newBtn, !multi && w.on === "new"]])) {
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    }
    otherText.textContent = w.other;
    otherBtn.classList.toggle("hidden", !others().length);
    otherBtn.setAttribute("title", choice?.path ? pathLike(choice.cwd, cb.folder()) : "Work in another of this repository's folders");
    // While git answers, the row says it reads (the owner's of 11-01: on a busy server Works in stood empty, saying
    // nothing, until the places came).
    const waits = !current && !!c && !!reading && reading === cb.folder();
    // No folder chosen: the chat works in Everything (app.js readySession), and a repository's places wait for a project.
    note.textContent = multi ? "" : !cb.folder() && c ? OUTSIDE_WORDS : waits ? "Reading the repository…" : !current ? "" : !repo ? "Not a git repository: it works in the folder itself." : w.note;
    where.textContent = multi ? c.worksIn.root || cb.folder() : current ? whereWords(cb.folder(), here()) : cb.folder();
    nameWrap.classList.toggle("hidden", !choice?.make);
    line.classList.toggle("hidden", !choice?.make);
    // A name Filament made is shown even in the focused field (it gave way to a free one): the field never names
    // another branch than the send makes. A name being typed is left alone, and so is a field emptied to type one,
    // whose placeholder names the made one in force.
    if (choice?.make) {
      nameIn.placeholder = choice.typed ? "" : choice.name || "";
      const emptied = document.activeElement === nameIn && !nameIn.value;
      if (!emptied && (!choice.typed || document.activeElement !== nameIn)) nameIn.value = choice.name || "";
    }
  }

  /** Read the places for the chooser's folder; a choice made for another folder is dropped (GWC-101). */
  async function load() {
    const folder = cb.folder();
    const c = unborn();
    const mine = ++seq;
    reading = "";
    if (c?.making) return paint();
    if (c?.worksIn && c.worksIn.folder !== folder) {
      delete c.worksIn;
      cb.changed();
    }
    if (!folder || !c) {
      read = null;
      return paint();
    }

    reading = folder;
    paint();
    let answer = null;
    try {
      answer = await api(`/git/places?cwd=${encodeURIComponent(folder)}`);
    } catch {
      answer = null;
    }
    if (mine !== seq || c !== unborn() || c.making || folder !== cb.folder()) return;
    reading = "";
    read = { folder, answer };
    // A worktree chosen before the Start drew — the Space's New lane…, Pick up…, Reproduce… — where git reads no
    // repository: the row hides its choices and says the chat works in the folder itself, so the choice goes, and the
    // send does what the row says (d-word, 11-12: the hidden choice rode the create, refused 409 with no chat made).
    if (c.worksIn && !c.worksIn.repositories && !answer?.ok && unborn() === c) {
      delete c.worksIn;
      cb.changed();
    }
    paint();
    if (c.worksIn?.make) {
      check(0);
      if (!c.worksIn.repositories) copy.refresh();
    }
  }

  function pick() {
    const c = unborn();
    const folder = cb.folder();
    if (!c || c.making || !folder) return;
    const choice = c.worksIn;
    const current = () => c === unborn() && !c.making && choice === c.worksIn && folder === cb.folder();
    pickRepositories(folder, {
      selected: choice?.repositories,
      saved: () => { if (current() && choice?.repositories) check(0); },
      choose: (repositories) => {
        if (!current()) return;
        const next = choice?.given ? givenWorktreeChoice(folder, choice.given) : newWorktreeChoice(folder, cb.text());
        if (choice?.typed) Object.assign(next, { name: choice.name, typed: true });
        choose({ ...next, repositories });
      },
    });
  }

  /** @param {any} c @param {number} mine */
  async function checkSet(c, mine) {
    const choice = c.worksIn;
    const { folder: cwd, name, repositories, previewModel: model } = choice;
    const current = () => mine === checkSeq && unborn() === c && c.worksIn === choice && cwd === cb.folder();
    try {
      const plan = await api("/git/repositories/preview", { method: "POST", body: { cwd, name, repositories, model } });
      if (!current()) return;
      if (model !== cb.model?.()) return check(0);
      const taken = plan.name !== name && choice.typed;
      say.replaceChildren(...plan.members.map((/** @type {any} */ m) => {
        const edits = m.uncommitted ? " · " + m.uncommitted + " uncommitted " + (m.uncommitted === 1 ? "file stays here" : "files stay here") : "";
        const sub = m.submodules ? " · " + m.submodules + " submodule(s)" : "";
        return h("span", { class: "repo-preview" }, h("b", {}, m.folder),
          " · " + (m.from || "HEAD") + " @" + m.base.slice(0, 8) + edits + sub,
          h("small", {}, "→ " + m.dest),
          taken && m.conflict ? h("small", { class: "repo-error" }, "Branch name already in use") : null);
      }));
      if (taken) {
        choice.problem = "That branch or folder is taken.";
        mark.replaceChildren(choice.problem, h("button", { class: "ghost sm works-in-use", type: "button", onclick: () => setName(plan.name, true) }, "Use " + plan.name));
      } else {
        choice.name = plan.name;
        choice.preview = plan.preview;
        choice.root = plan.root;
        mark.textContent = "Creates " + plan.name + " in each repository when you send.";
        paint();
      }
    } catch (/** @type {any} */ e) {
      if (!current()) return;
      choice.problem = e.message || String(e);
      mark.replaceChildren(choice.problem, h("button", { class: "ghost sm", type: "button", onclick: () => check(0) }, "Check again"));
    }
    mark.classList.toggle("is-bad", !!choice.problem);
    cb.ready?.();
  }

  /** Ask the server about the new worktree's name, after `delay` ms (GW-D44). @param {number} delay */
  function check(delay) {
    clearTimeout(checkTimer);
    const mine = ++checkSeq;
    const choice = unborn()?.worksIn;
    if (choice?.repositories) {
      delete choice.preview;
      delete choice.root;
      where.textContent = cb.folder();
      delete choice.problem;
      choice.previewModel = cb.model?.();
      say.replaceChildren();
      mark.textContent = "Checking repositories…";
      mark.classList.remove("is-bad");
      cb.ready?.();
    }
    checkTimer = Number(setTimeout(async () => {
      const c = unborn();
      if (!c?.worksIn?.make || c.making) return;
      if (mine !== checkSeq) return;
      if (c.worksIn.repositories) return checkSet(c, mine);
      const folder = cb.folder();
      let plan;
      try {
        plan = await api(`/git/places/new?cwd=${encodeURIComponent(folder)}&name=${encodeURIComponent(c.worksIn.name)}`);
      } catch (/** @type {any} */ e) {
        plan = { ok: false, error: String(e?.message || e) };
      }
      if (mine !== checkSeq || unborn() !== c || !c.worksIn?.make) return;
      // A name Filament made gives way to the first free one without a word (GW-D44).
      if (plan.ok && plan.taken && plan.free && !c.worksIn.typed) {
        c.worksIn.name = plan.free;
        paint();
        return check(0);
      }
      const w = makeWords(plan, folder);
      say.textContent = w.say;
      mark.replaceChildren(h("span", { class: "works-in-mark-ic", html: icon(w.mark.ok ? "check" : "info") }), w.mark.text);
      const use = w.use;
      if (use) mark.append(h("button", { class: "ghost sm works-in-use", type: "button", onclick: () => setName(use, true) }, `Use ${use}`));
      mark.classList.toggle("is-bad", !w.mark.ok);
    }, delay));
  }

  /**
   * A name typed, or made from the message: that one is kept as `fromMessage`, apart from the free name it may give
   * way to, so the message moving asks again only when it makes another name.
   * @param {string} name @param {boolean} typed
   */
  function setName(name, typed) {
    const c = unborn();
    if (!c?.worksIn?.make || c.making) return;
    c.worksIn.name = name;
    c.worksIn.typed = typed;
    if (!typed) {
      c.worksIn.fromMessage = name;
      nameIn.placeholder = name;
    }
    if (document.activeElement !== nameIn) nameIn.value = name;
    check(typed ? 300 : 150);
  }

  /**
   * The name the message makes; while it holds nothing, the one it made last. The send empties the message before
   * the chat is made, and an emptied message says nothing of the task.
   * @param {any} c
   */
  const madeName = (c) => (c?.worksIn?.given ? c.worksIn.given : String(cb.text() || "").trim() ? nameFromMessage(cb.text()) : c?.worksIn?.fromMessage || nameFromMessage(""));

  nameIn.addEventListener("input", () => {
    const typed = typedName(nameIn.value);
    if (typed) setName(typed, true);
    else setName(madeName(unborn()), false);
  });

  /** @param {any} choice */
  function choose(choice) {
    const c = unborn();
    if (!c || c.making) return;
    clearTimeout(checkTimer);
    checkSeq++;
    if (choice) c.worksIn = { ...choice, folder: cb.folder() };
    else delete c.worksIn;
    cb.ready?.();
    say.textContent = "";
    mark.replaceChildren();
    paint();
    cb.changed();
    if (c.worksIn?.make) {
      check(0);
      if (!c.worksIn.repositories) copy.refresh();
      nameIn.focus();
      nameIn.select();
    }
  }

  /** A new worktree, named from the message; pressed again while chosen, it stays as it is. */
  function makeNew() {
    const c = unborn();
    if (!c || (c.worksIn?.make && !c.worksIn.repositories)) return;
    choose(newWorktreeChoice(cb.folder(), cb.text()));
  }

  /** Another worktree: the repository's other places, each with who works there or why it cannot be chosen. */
  function othersMenu() {
    const c = unborn();
    const own = here();
    if (!c || !read?.answer?.ok) return;
    menu(others().map((p) => {
      const blocked = placeBlocked(p);
      return {
        type: "check",
        icon: p.main ? "folder" : "gitFork",
        label: `${p.name} · ${branchWords(p) || "no branch"}`,
        desc: blocked || placeNote(p, false),
        disabled: !!blocked,
        checked: !!c.worksIn?.path && normalizeCwd(c.worksIn.path) === normalizeCwd(p.path),
        onClick: () => choose({ path: p.path, cwd: samePlaceIn(read?.folder || "", own?.path || "", p.path), name: p.name, branch: branchWords(p) }),
      };
    }), { anchor: otherBtn, side: "bottom", align: "start", width: 320 });
  }

  return {
    control,
    line,
    where,
    refresh: () => void load(),
    // Whether the feed's `git-moved` (lib/git-moved.js) says the places last read moved: read them again, at once.
    moved: (/** @type {any} */ msg) => !!read && gitMovedFor(msg, "places", [read.folder, read.answer?.cwd, read.answer?.main]),
    // The message moved: a name Filament made follows it (GW-D44, GWC-102), never to an emptied one. A name the Space
    // gave (Reproduce…'s `repro/play-91`, S7-D2) stays as it is.
    modelChanged: () => {
      const choice = unborn()?.worksIn;
      if (!unborn()?.making && choice?.repositories && choice.previewModel !== cb.model?.()) check(0);
      cb.ready?.();
    },
    draftChanged: () => {
      const c = unborn();
      if (!c?.worksIn?.make || c.worksIn.typed || c.worksIn.given) return;
      const name = madeName(c);
      if (name !== c.worksIn.fromMessage) setName(name, false);
    },
  };
}
