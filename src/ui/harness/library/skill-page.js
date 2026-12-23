// @ts-check
// A skill's own page (Product's Library redesign 04–05 of 12-10), `#/library/skills/<name>`: its tag as its title, Copy
// beside it; where it came from; Where it's always on, a card of every place with its switch and Reset (lib/where.js
// `whereList`), folded to All chats and the places that say their own word; its files beside the one shown, a read-only
// one saying why in the viewer's head. One made in Filament is written here, its edits never dropped unasked (Cancel,
// another file or the page read again asks first), and carries Books (the Designer's of 10-27): PDFs, Markdown and text
// files split into parts agents look things up in, a tab of their own. Craft in a chat… opens its crafter chat
// (app/crafter-chats.js) in the project and on the model its panel picks, none taken from the chat shown last; Update
// from git fetches a git one again; ⋯ copies its tag or removes it. Built with an injected `h`, `api`, menu, dialogs and
// model picker, so it runs on the fake DOM.
import { h } from "../../lib/dom.js";
import { headingLinks, mdDoc } from "../../lib/md.js";
import { api } from "../lib/api.js";
import { copyText } from "../lib/clipboard.js";
import { ICONS } from "../lib/icons.js";
import { confirmDialog, dialog, menu, pageViewOnly } from "../lib/ui.js";
import { skillItem, whereList } from "../lib/where.js";
import { browseFolder, pathExample } from "../lib/folder-browse.js";
import { createModelSelect } from "../composer/model.js";
import { lastModel, newChatModelPref, state } from "../state.js";
import { routeFor } from "../lib/router.js";
import { holdLeave } from "../lib/leave-guard.js";
import { appOf, glyphOf, removeWords, skillsPlace, updatedWords } from "./skills.js";
import { tablistKeys } from "../widgets/kit.js";

/** A made skill's tabs, in their order. */
const PAGE_TABS = Object.freeze([{ id: "files" }, { id: "books" }]);

/** A folder of a skill's with more files than this is folded in its Files list until opened. */
export const FOLD_FROM = 8;
/** The most a file sent from the page holds; past it, its path is given instead. */
export const SEND_BYTES_MAX = 45 * 1024 * 1024;
/** A book's pages with no text are said in the warning's colour past this many, or this share of its pages. */
export const NO_TEXT_LOUD = { pages: 5, share: 0.05 };
/** The kinds of file a book is, by their ending. */
const BOOK_ENDINGS = /\.(pdf|md|markdown|txt)$/i;

/**
 * The injected parts, as Library › Skills takes them (skills.js `SkillsIo`), and `modelSelect`: the Craft panel's model
 * picker (composer/model.js); `lastModel`: the model it starts on, else new chats' (state.js).
 * @typedef {import("./skills.js").SkillsIo & { modelSelect?: typeof createModelSelect }} SkillPageIo
 */
/**
 * A crafter chat the server opened or found (POST /skills/craft), for the app to go to: its id and title, `draft` its
 * first message for its box, `reused` where it stood already.
 * @typedef {{ id: string, title: string, draft?: string, reused?: boolean }} CrafterChat
 */

/** "1 book", "3 books". @param {number} n @param {string} word */
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Page numbers as ranges: "3, 7–9". @param {number[]} pages */
export function pageSpans(pages) {
  /** @type {string[]} */
  const out = [];
  const list = [...new Set(pages || [])].sort((a, b) => a - b);
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    out.push(j > i ? `${list[i]}–${list[j]}` : String(list[i]));
    i = j;
  }
  return out.join(", ");
}

/**
 * A book's parts in words, as a toast says them: "24 parts, one per chapter", "1 part — it has no headings to split by".
 * @param {{ split: string, parts: { pages: [number, number] | null }[] }} b
 */
export function partsWords(b) {
  const n = b.parts.length;
  const span = b.parts[0]?.pages ? b.parts[0].pages[1] - b.parts[0].pages[0] + 1 : 0;
  if (b.split === "chapters") return `${count(n, "part")}, one per chapter`;
  if (b.split === "headings") return `${count(n, "part")}, one per heading`;
  if (b.split === "pages") return `${count(n, "part")} of ${count(span, "page")} — it has no chapters to split by`;
  if (b.split === "files") return `${count(n, "part")}, one per file and heading`;
  return `${count(n, "part")} — it has no headings to split by`;
}

/**
 * How a book was split, under its name: "312 pages · 24 parts, one per chapter", "37 files · 52 parts, one per file
 * and heading". @param {{ split: string, kind: string, pages: number | null, files?: number, parts: { pages: [number, number] | null }[] }} b
 */
export function bookLine(b) {
  const size = b.pages ? `${count(b.pages, "page")} · ` : b.kind === "folder" ? `${count(b.files || 0, "file")} · ` : "";
  return `${size}${partsWords(b)}`;
}

/** A book's pages with no text, said; "" where it has none. @param {{ noText?: number[] }} b */
export function noTextLine(b) {
  const n = b.noText?.length || 0;
  return n ? `No text on page${n === 1 ? "" : "s"} ${pageSpans(b.noText || [])} — blank, or scans: agents can't look up what is on them.` : "";
}

/**
 * The Files list as shown: a folder of more than FOLD_FROM files folded into one row (`folded`: how many) until it is
 * opened; `references` itself is never folded, so INDEX.md and each book's folder show.
 * @param {{ path: string, dir: boolean, size: number }[]} files @param {Set<string>} open
 * @returns {{ path: string, dir: boolean, size: number, folded?: number }[]}
 */
export function filesShown(files, open) {
  /** @type {Map<string, number>} */
  const under = new Map();
  for (const f of files)
    if (!f.dir) {
      const parts = f.path.split("/");
      for (let i = 1; i < parts.length; i++) under.set(parts.slice(0, i).join("/"), (under.get(parts.slice(0, i).join("/")) || 0) + 1);
    }
  /** @type {{ path: string, dir: boolean, size: number, folded?: number }[]} */
  const out = [];
  let hidden = "";
  for (const f of files) {
    if (hidden && f.path.startsWith(`${hidden}/`)) continue;
    hidden = "";
    const n = f.dir ? under.get(f.path) || 0 : 0;
    if (f.dir && f.path !== "references" && n > FOLD_FROM && !open.has(f.path)) {
      out.push({ ...f, folded: n });
      hidden = f.path;
      continue;
    }
    out.push(f);
  }
  return out;
}

/**
 * A git address as a web page's, where it has one: an https address without its `.git` and any user it names (a token,
 * the review of 12-10), an ssh one's host and path over https; "" for any other. @param {string} url
 */
export function webOf(url) {
  const u = String(url || "").trim().replace(/\.git\/?$/i, "").replace(/\/$/, "");
  if (/^https?:\/\//i.test(u)) return u.replace(/^(https?:\/\/)[^@/?#]*@/i, "$1");
  const ssh = /^(?:ssh:\/\/)?(?:[^@/\s]+@)?([^:/\s]+)[:/](.+)$/.exec(u);
  return ssh && /^(ssh:\/\/|[^@/\s]+@)/.test(u) ? `https://${ssh[1]}/${ssh[2]}` : "";
}

/**
 * Where a skill came from, as its page's line under its words says it (Product's redesign 04–05): `words`, then where
 * it is (a folder, or a repository's address, `href` its web page where it has one) and the commit it is at, and a
 * fainter `note`.
 * @param {{ kind: string, from: string, fromWords?: string, url?: string, sha?: string, path: string, hides?: boolean }} s
 * @returns {{ words: string, where: string, href: string, at: string, note: string }}
 */
export function sourceLine(s) {
  const none = { where: "", href: "", at: "", note: "" };
  if (s.kind === "made") return { ...none, words: "Yours · made in Filament, written here" };
  if (s.kind === "shipped") return { ...none, words: "Comes with Filament", note: "It updates with Filament" };
  if (s.kind === "pack") return { ...none, words: `Comes with ${s.fromWords}`, where: s.path, note: s.hides ? "It stands in for yours of this name, which is back once Filament starts without the pack" : "Filament started with it" };
  if (s.kind === "git") {
    const href = webOf(s.url || "");
    return { words: "Yours · from", where: href ? href.replace(/^https?:\/\//i, "") : String(s.url || ""), href, at: s.sha || "", note: "Filament keeps a copy; Update fetches it again" };
  }
  const app = appOf(s);
  return app
    ? { ...none, words: `Yours · from ${app}'s folder`, where: s.path, note: `${app} loads it itself; Filament gives it to your other agents` }
    : { ...none, words: "Yours · from a folder", where: s.path, note: "Filament reads it there, so your edits show" };
}

/**
 * Why a file shown cannot be written here, for the viewer's head; "" where it can (a made skill's SKILL.md), or where
 * it is said otherwise (one longer than the page reads). @param {{ kind: string, from: string, fromWords?: string }} s @param {string} path
 */
export function readOnlyWords(s, path) {
  if (s.kind === "made") return /^(references|sources)\//.test(path) ? "Read-only: Filament writes it from its books." : "";
  if (s.kind === "git") return "Read-only: Filament's copy of the git repository. Change it there, then Update.";
  if (s.kind === "shipped") return "Read-only: it comes with Filament, and updates with it.";
  if (s.kind === "pack") return `Read-only: it comes with ${s.fromWords}. Change it in the pack's folder, then start Filament again.`;
  const app = appOf(s);
  return `Read-only: it lives in ${app ? `${app}'s folder` : "its folder"}. Change it there; this page shows your edits.`;
}

/** A SKILL.md without its front matter, for the page to show. @param {string} text */
const bodyOf = (text) => String(text || "").replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
/** A size in words. @param {number} n */
const sizeWords = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
/** An error's words. @param {unknown} e */
const errText = (e) => String(/** @type {any} */ (e)?.message || e);
/** A picked file's bytes as base64, through the page's FileReader. @param {any} file @returns {Promise<string>} */
const fileBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || "").replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error || new Error(`${file?.name || "the file"} could not be read`));
    r.readAsDataURL(file);
  });
/** An element's children put in place, the empty ones left out: replaceChildren writes a null as its text. @param {any} el @param {...any} kids */
const fill = (el, ...kids) => el?.replaceChildren(...kids.filter((k) => k !== null && k !== undefined && k !== false));
/**
 * A small button; `label` its words, or the label span itself where its words change later; `writes`: it changes what
 * Filament keeps, so a view-only device's page offers it not (harness.css `.view-only [data-writes]`).
 */
const btn = (/** @type {typeof h} */ m, /** @type {string | Node} */ label, /** @type {string} */ variant, /** @type {() => void} */ onClick, /** @type {Record<string, any>} */ extra = {}) =>
  m("button", { class: `zc-btn zc-btn-v-${variant} zc-btn-s-sm${extra.cls ? ` ${extra.cls}` : ""}`, type: "button", onclick: onClick, ...(extra.writes ? { "data-writes": "" } : {}), ...(extra.disabled ? { disabled: "" } : {}), ...(extra.title ? { title: extra.title } : {}) },
    extra.html ? m("span", { class: "zc-btn-ic", html: extra.html }) : null, typeof label === "string" ? m("span", { class: "zc-btn-label" }, label) : label);

/**
 * A skill's page.
 * @param {HTMLElement} body
 * @param {string} name
 * @param {{ onToast?: (msg: string, kind?: string) => void, head?: (title: string, line: string, o?: { glyph?: any, after?: any }) => void,
 *   acts?: HTMLElement | null, onCrafter?: (chat: CrafterChat, cwd: string) => void, back?: () => void }} [cb]
 *   `head`: the title row's title and line, with a glyph before the title and what stands after it; `acts`: the title
 *   row's acts; `onCrafter`: a crafter chat to go to, in `cwd` where it was made just now (without it, no Craft);
 *   `back`: back to Skills, on the place the list showed (the Library's Back to Skills), where Remove and a page that
 *   could not be read go too
 * @param {SkillPageIo} [io]
 */
export function renderSkillPage(body, name, cb = {}, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const openDialog = io.dialog || dialog;
  const openMenu = io.menu || menu;
  const confirm = io.confirm || confirmDialog;
  const copy = io.copy || copyText;
  const go = io.go || ((/** @type {string} */ hash) => { location.hash = hash; });
  const toast = (/** @type {string} */ msg, /** @type {string} */ kind = "") => cb.onToast?.(msg, kind || undefined);
  // (the review of 12-10: Remove and the failure's Back went to All chats, whichever place the list showed)
  const back = cb.back || (() => go(routeFor("library", { page: "skills" })));
  /** @type {any} */
  let s = null;
  /** Update from git under way: its button says so, and takes no second press. */
  let updating = false;
  let shown = "SKILL.md";
  /** A made skill's tab shown: its contents, or its books. @type {"files" | "books"} */
  let tab = "files";
  /** The Files list's folders opened. @type {Set<string>} */
  const opened = new Set();
  /** The books just added, lit a moment. @type {Set<string>} */
  let lit = new Set();
  /**
   * The SKILL.md being written: the field, its text as it was read, where Discard is asked, and its hold on leaving the
   * page (lib/leave-guard.js) — let go with it (`stopEditing`).
   * @type {{ area: HTMLTextAreaElement, was: string, ask: HTMLElement, release: () => void } | null}
   */
  let editing = null;
  /** Discard your changes, asked and not yet answered: its answer. @type {((go: boolean) => void) | null} */
  let asking = null;
  /** Where it's always on, read once the skill is: `whereList`'s card. @type {{ el: any, read: () => Promise<void> } | null} */
  let where = null;
  const cost = m("span", { class: "skl-where-cost" });
  const viewer = m("div", { class: "skl-view" });
  // A file's link to one of its own headings scrolls to it there, whichever file the viewer shows.
  headingLinks(viewer);
  const fileList = m("div", { class: "skl-files" });
  /** A made skill's tabs as drawn last, by their ids: the one shown takes the focus once drawn again (`showTab`). @type {Map<string, any>} */
  const tabEls = new Map();
  body.replaceChildren(m("p", { class: "mcps-quiet" }, "Reading the skill…"));
  void load();

  async function load() {
    try {
      s = await call(`/skills/${encodeURIComponent(name)}`);
    } catch (e) {
      // Read again (after a save, an update, a crafter chat that did not open): the page stands as it was read, a SKILL.md
      // being written with it, and says why (the review of 12-10: the failure's page took the editor's place, its words
      // lost and its hold left asking where nothing showed the question).
      if (s) return void toast(errText(e), "err");
      body.replaceChildren(m("p", { class: "mcps-failed" }, errText(e)), btn(m, "Back to Skills", "outline", back));
      return;
    }
    const tag = `$${s.name}`;
    cb.head?.(tag, s.description || "", {
      glyph: m("span", { class: `skl-tile is-lg${s.kind === "made" ? " is-accent" : ""}`, "aria-hidden": "true", html: glyphOf(s) }),
      after: m("button", { class: "skl-copy", type: "button", title: `Copy ${tag}: paste it in a message and the agent loads it`, "aria-label": `Copy ${tag}`, html: ICONS.copy, onclick: () => void copyTag() }),
    });
    paintActs();
    if (!where) {
      where = whereList(skillItem(s.name, { shipped: s.kind === "shipped", call }), {
        head: m("div", { class: "lib-where-h" }, m("span", { "aria-hidden": "true", html: ICONS.mapPin }), "Where it's always on", m("span", { class: "lib-gap" }), cost),
        cls: "lib-where-pop skl-where-card",
        fold: true,
        onToast: cb.onToast,
      }, { h: m });
      void where.read();
    }
    cost.replaceChildren(s.lineTokens ? `about ${s.lineTokens} tokens in every message where it's on` : "");
    paint();
    // A SKILL.md being written stays as it is: what the page read again goes under it.
    if (!editing) await show(shown);
  }

  /** The title row's acts: Craft in a chat… or Update from git, and ⋯. */
  function paintActs() {
    const more = s.kind === "shipped" || s.kind === "pack" ? null : m("button", { class: "skl-more", type: "button", title: `More for ${s.name}`, "aria-label": `More for ${s.name}`, html: ICONS.ellipsis, onclick: () =>
      openMenu([
        { label: `Copy $${s.name}`, icon: "copy", onClick: () => void copyTag() },
        { type: "separator" },
        { label: "Remove from Filament…", icon: "trash2", variant: "destructive", writes: true, onClick: () => void remove() },
      ], { anchor: more, align: "end" }) });
    fill(cb.acts,
      s.kind === "made" && cb.onCrafter
        ? s.crafter
          ? btn(m, "Open its crafter chat", "outline", () => void openCrafter(), { html: ICONS.sparkles, title: `${s.crafter.title}: the chat that crafts this skill` })
          : btn(m, "Craft in a chat…", "outline", () => void openCraft(), { html: ICONS.sparkles, title: "A chat of its own where an agent crafts this skill with you, from its books, your notes and the web", writes: true })
        : null,
      s.kind === "git" ? btn(m, updating ? "Updating…" : "Update from git", "outline", () => void update(), { html: ICONS.refreshCw, disabled: updating, writes: true }) : null,
      more);
  }

  function paint() {
    const src = sourceLine(s);
    const books = /** @type {any[]} */ (s.books || []);
    tabEls.clear();
    const tabBtn = (/** @type {"files" | "books"} */ id, /** @type {string} */ label, /** @type {number} */ n = 0) => {
      const b = m("button", { class: `lib-tab${tab === id ? " on" : ""}`, type: "button", role: "tab", "aria-selected": tab === id ? "true" : "false", tabindex: tab === id ? "0" : "-1", onclick: () => showTab(id) }, label, n ? m("span", { class: "lib-tab-n" }, String(n)) : null);
      tabEls.set(id, b);
      return b;
    };
    paintFiles();
    fill(body,
      m("div", { class: "skl-pmeta" },
        m("span", { class: "skl-pmeta-i" },
          m("span", { class: "skl-pmeta-ic", "aria-hidden": "true", html: s.kind === "made" ? ICONS.pencil : glyphOf(s) }),
          src.words,
          ...(src.where ? [" ", src.href ? m("a", { class: "skl-mono", href: src.href, target: "_blank", rel: "noopener" }, src.where) : m("span", { class: "skl-mono" }, src.where)] : []),
          ...(src.at ? [" at ", m("span", { class: "skl-mono" }, src.at)] : [])),
        s.kind === "made" && books.length ? m("span", { class: "skl-pmeta-i" }, m("span", { class: "skl-pmeta-ic", "aria-hidden": "true", html: ICONS.bookOpen }), count(books.length, "book")) : null,
        src.note ? m("span", { class: "skl-pmeta-note" }, src.note) : null),
      s.there ? null : m("p", { class: "mcps-failed" }, `Its folder is gone (${s.path}): no chat gets it until it is back.`),
      where?.el,
      s.kind === "made"
        ? m("div", { class: "lib-tabs", role: "tablist", "aria-label": `${s.name}'s parts`, onkeydown: tablistKeys(() => PAGE_TABS, () => tab, (id) => showTab(/** @type {"files" | "books"} */ (id))) },
          tabBtn("files", "Contents"), tabBtn("books", "Books", books.length))
        : null,
      s.kind === "made" && tab === "books" ? booksEl() : m("div", { class: "skl-panes", ...(s.kind === "made" ? { role: "tabpanel", "aria-label": "Contents" } : {}) }, fileList, viewer));
  }

  /**
   * A made skill's tab shown: the page is drawn anew under it, and the focus goes to the tab drawn for it, as a press or
   * an arrow key left it on the one it replaced (the review of 12-10: it fell to the page's top).
   * @param {"files" | "books"} id
   */
  function showTab(id) {
    tab = id;
    paint();
    tabEls.get(id)?.focus?.();
  }

  /** The Files list: a folder of many files folded into one row until it is opened; each a list item holding its button. */
  function paintFiles() {
    /** @param {any} el */
    const item = (el) => m("div", { role: "listitem" }, el);
    fill(fileList,
      m("div", { class: "skl-files-h", "aria-hidden": "true" }, "Files"),
      m("div", { class: "skl-files-list", role: "list", "aria-label": "Files" },
        ...filesShown(s.files || [], opened).map((f) => item(f.folded
          ? m("button", { class: "skl-file is-dir is-fold", type: "button", title: `Show the ${f.folded} files of ${f.path}/`, onclick: () => { opened.add(f.path); paintFiles(); } }, m("span", { class: "skl-file-n" }, `${f.path.split("/").at(-1)}/`), m("span", { class: "skl-file-c" }, ` · ${f.folded}`))
          : f.dir
            ? m("div", { class: "skl-file is-dir" }, `${f.path}/`)
            : m("button", { class: `skl-file${f.path === shown ? " on" : ""}`, type: "button", title: f.path, ...(f.path === shown ? { "aria-current": "true" } : {}), onclick: () => pick(f.path) }, f.path.split("/").at(-1)))),
        s.more ? item(m("div", { class: "skl-file is-dir" }, "…and more")) : null));
  }

  /** A tag, to paste in a message: `$name`. */
  async function copyTag() {
    await copy(`$${s.name}`, { what: `$${s.name}`, next: "paste it in a message and the agent loads the skill for that message" });
  }

  /** Files dropped on an element: its ring while they are over it, `take` when they land. @param {HTMLElement} el @param {(files: any[]) => void} take */
  function dropOn(el, take) {
    el.addEventListener("dragover", (/** @type {any} */ e) => { e.preventDefault?.(); el.classList.add("is-over"); });
    el.addEventListener("dragleave", () => el.classList.remove("is-over"));
    el.addEventListener("drop", (/** @type {any} */ e) => {
      e.preventDefault?.();
      el.classList.remove("is-over");
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length) take(files);
    });
    return el;
  }

  /** Books (the Designer's of 10-27): a made skill's PDFs, Markdown and text files, a row each; files dropped here open Add books…. */
  function booksEl() {
    const books = /** @type {any[]} */ (s.books || []);
    const parts = books.reduce((n, b) => n + b.parts.length, 0);
    const row = (/** @type {any} */ b) => {
      const warn = noTextLine(b);
      // A few blank pages are any book's; past NO_TEXT_LOUD of them it is said in the warning's colour.
      const loud = (b.noText?.length || 0) > Math.max(NO_TEXT_LOUD.pages, (b.pages || 0) * NO_TEXT_LOUD.share);
      return m("div", { class: `skl-row${lit.has(b.id) ? " is-lit" : ""}`, "data-book": b.id },
        m("span", { class: "skl-tile", "aria-hidden": "true", html: ICONS.bookOpen }),
        m("div", { class: "skl-main" },
          m("div", { class: "skl-row-name" }, m("button", { class: "skl-name", type: "button", title: "Its parts in references/INDEX.md", onclick: () => void showBook(b) }, b.title || b.name)),
          m("div", { class: "skl-meta" }, b.name, m("span", { class: "skl-meta-sep", "aria-hidden": "true" }, "·"), bookLine(b)),
          warn ? m("div", { class: `skl-booknote${loud ? " is-warn" : ""}` }, m("span", { class: "skl-bad-ic", "aria-hidden": "true", html: ICONS.circleAlert }), warn) : null),
        m("span", { class: "skl-ctl" }, m("button", { class: "skl-more", type: "button", "data-writes": "", title: `Remove ${b.name}…`, "aria-label": `Remove ${b.name}…`, html: ICONS.trash2, onclick: () => void removeBook(b) })));
    };
    return dropOn(m("div", { class: "skl-books skl-drop", role: "tabpanel" },
      m("div", { class: "skl-sec-h" },
        m("span", { class: "skl-cap" }, books.length ? `${count(books.length, "book")} · ${count(parts, "part")} · agents search them by words and read only the passage they need, with its book, chapter and page` : "No books yet"),
        m("span", { class: "lib-gap" }),
        btn(m, "Add books…", "outline", () => void openAddBooks([]), { html: ICONS.plus, writes: true })),
      books.length
        ? m("div", { class: "skl-list" }, ...books.map(row))
        : m("p", { class: "mcps-empty" }, "Add a PDF, a Markdown or text file, or a folder of them: a manual, a standard, your notes. Each is split by its chapters or headings, and agents look up what they need in it, with the page."),
      m("div", { class: "skl-dropzone", "data-writes": "" }, m("span", { class: "skl-dropzone-ic", "aria-hidden": "true", html: ICONS.upload }), "Drop PDF, Markdown or text files here to add them as books. A book costs nothing until an agent looks something up in it.")),
    // Files dropped on a view-only device's page open nothing it could not add.
    (files) => { if (!pageViewOnly()) void openAddBooks(files); });
  }

  /** A book's parts: the table of contents, at its heading, on the Contents tab. @param {any} b */
  async function showBook(b) {
    if (!(await letGo())) return;
    tab = "files";
    paint();
    await show("references/INDEX.md");
    const head = /** @type {any[]} */ (Array.from(/** @type {any} */ (viewer).querySelectorAll?.("h2") || [])).find((x) => String(x.textContent || "").trim() === b.title);
    head?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }

  /** @param {any} b */
  async function removeBook(b) {
    if (!(await confirm({ title: `Remove ${b.name}?`, description: `Its ${count(b.parts.length, "part")} and Filament's copy of it go; agents can no longer look anything up in it. Your own file stays where it is.`, confirmLabel: "Remove", destructive: true }))) return;
    try {
      await call(`/skills/${encodeURIComponent(s.name)}/books/${encodeURIComponent(b.id)}`, { method: "DELETE" });
      toast(`${b.name} is removed from ${s.name}'s books.`);
    } catch (e) {
      toast(errText(e), "err");
    }
    if (shown.startsWith(`references/${b.id}/`) || shown.startsWith(`sources/${b.id}`)) shown = "SKILL.md";
    await load();
  }

  /**
   * Add books… (the Designer's of 10-27): files dropped or chosen, each sent on its own so the count is true, or a path
   * on this computer read where it is. All added, a toast and the page; any not, the dialog says which and why.
   * @param {any[]} pre  files dropped on the page
   */
  function openAddBooks(pre) {
    /** @type {{ file: any, name: string, size: number, bad: string }[]} */
    const picked = [];
    let changed = false;
    const fileInput = /** @type {HTMLInputElement} */ (m("input", { type: "file", class: "hidden", multiple: "", accept: ".pdf,.md,.markdown,.txt", "aria-label": "Choose files", onchange: (/** @type {any} */ e) => { take(Array.from(e.target.files || [])); e.target.value = ""; } }));
    const box = m("div", { class: "skl-pick" });
    const pathIn = /** @type {HTMLInputElement} */ (m("input", { class: "zc-input skl-from", type: "text", spellcheck: "false", placeholder: `${pathExample(state.platform, "Books/release-it.pdf", "C")}  or  ${pathExample(state.platform, "Books", "C")}`, "aria-label": "A file or folder on this computer", oninput: () => paintSays() }));
    const dirs = m("div", { class: "browse-dirs hidden" });
    const error = m("p", { class: "mcps-error", role: "alert" });
    const says = m("span", { class: "mcps-says" });
    const addWords = m("span", { class: "zc-btn-label" }, "Add");
    const addBtn = btn(m, addWords, "default", () => void add(), { disabled: true, writes: true });
    const foot = m("div", { class: "mcps-sheet-foot" }, says, btn(m, "Cancel", "outline", () => d.close()), addBtn);
    const sheet = m("div", { class: "mcps-sheet skl-add" },
      s.readsPdf === false ? m("p", { class: "mcps-warn" }, "This computer has no pdftotext, so PDFs can't be added — Git for Windows ships it; elsewhere it comes with poppler. Markdown and text files can.") : null,
      box, fileInput,
      m("h4", { class: "mcps-h" }, "Or a file or folder on this computer"),
      m("div", { class: "skl-from-row" }, pathIn, btn(m, "Browse…", "outline", () => void (io.browse || browseFolder)(pathIn, /** @type {any} */ (dirs), (w) => toast(w, "err")), { html: ICONS.folder })),
      dirs,
      m("p", { class: "mcps-hint" }, "A folder: each PDF in it becomes a book, and its Markdown and text files together one. Use this for files over 45 MB too."),
      m("p", { class: "mcps-hint" }, `Each is split by its chapters or headings — a PDF without them, every ${s.pagesPerPart || 20} pages — and Filament keeps a copy of it. A scanned PDF has no text: Filament does no OCR, so it can't be added.`),
      error, foot);
    const d = openDialog({ title: `Add books to $${s.name}`, description: "PDFs, Markdown or text files the agents look things up in.", glyph: m("span", { class: "mcps-tile", "aria-hidden": "true", html: ICONS.bookOpen }), body: sheet, wide: true, onClose: () => { if (changed) void load(); } });
    take(pre);

    /** Files chosen or dropped: each kept, or said why it can't be sent. @param {any[]} files */
    function take(files) {
      for (const f of files) {
        const name = String(f?.name || "");
        if (!name || picked.some((p) => p.name === name)) continue;
        const bad = !BOOK_ENDINGS.test(name) ? "Filament reads PDF, Markdown and text files only." : Number(f.size) > SEND_BYTES_MAX ? "Over 45 MB: too big to send from the page. Give its path below instead." : "";
        picked.push({ file: f, name, size: Number(f.size) || 0, bad });
      }
      paintBox();
    }
    function paintBox() {
      const choose = (/** @type {string} */ label) => m("button", { class: "ghost sm", type: "button", onclick: () => fileInput.click() }, label);
      if (!picked.length) box.replaceChildren(dropOn(m("div", { class: "mcps-empty skl-drop" }, m("span", {}, "Drop PDF, Markdown or text files here, or "), choose("Choose files…")), take));
      else
        box.replaceChildren(
          dropOn(m("div", { class: "mcps-rows skl-drop" }, ...picked.map((p) => m("div", { class: `mcps-row${p.bad ? " is-off" : ""}` },
            m("div", { class: "mcps-text" },
              m("div", { class: "mcps-label" }, m("span", { class: "mcps-name" }, p.name)),
              m("div", { class: `mcps-sub${p.bad ? " is-bad" : ""}` }, p.bad || `${/\.pdf$/i.test(p.name) ? "PDF" : /\.txt$/i.test(p.name) ? "Text" : "Markdown"} · ${sizeWords(p.size)}`)),
            m("span", { class: "mcps-ctl" }, m("button", { class: "mcps-x", type: "button", title: `Leave out ${p.name}`, "aria-label": `Leave out ${p.name}`, html: ICONS.x, onclick: () => { picked.splice(picked.indexOf(p), 1); paintBox(); } }))))), take),
          choose("Choose more…"));
      paintSays();
    }
    function paintSays() {
      const n = picked.filter((p) => !p.bad).length;
      const typed = String(pathIn.value || "").trim();
      says.replaceChildren(n && typed ? `${count(n, "book")} and what the path holds to add` : n ? `${count(n, "book")} to add` : typed ? "What the path holds to add" : "Choose files, drop them here, or give a path.");
      if (n || typed) addBtn.removeAttribute("disabled");
      else addBtn.setAttribute("disabled", "");
    }

    async function add() {
      const good = picked.filter((p) => !p.bad);
      const typed = String(pathIn.value || "").trim();
      const total = good.length + (typed ? 1 : 0);
      addBtn.setAttribute("disabled", "");
      addWords.replaceChildren("Adding…");
      error.replaceChildren("");
      /** @type {{ name: string, book?: any, why?: string }[]} */
      const results = [];
      const collect = (/** @type {any} */ r) => {
        for (const b of r.added || []) results.push({ name: b.name, book: b });
        for (const x of r.skipped || []) results.push({ name: x.name, why: x.why });
      };
      let i = 0;
      let failed = "";
      try {
        for (const p of good) {
          i++;
          says.replaceChildren(`Reading ${p.name} (${i} of ${total})… a long PDF takes a few seconds.`);
          const data = await (io.base64 || fileBase64)(p.file);
          collect(await call(`/skills/${encodeURIComponent(s.name)}/books`, { method: "POST", body: { files: [{ name: p.name, data }] } }));
        }
        if (typed) {
          i++;
          says.replaceChildren(`Reading ${typed.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || typed}${total > 1 ? ` (${i} of ${total})` : ""}… a long PDF takes a few seconds.`);
          collect(await call(`/skills/${encodeURIComponent(s.name)}/books`, { method: "POST", body: { paths: [typed] } }));
        }
      } catch (e) {
        failed = errText(e);
        error.replaceChildren(failed);
      }
      const added = results.filter((r) => r.book);
      changed = changed || added.length > 0;
      if (!results.some((r) => r.why) && !failed) {
        lit = new Set(added.map((r) => r.book.id));
        d.close();
        const parts = added.reduce((n, r) => n + r.book.parts.length, 0);
        toast(added.length === 1 ? `Added ${added[0].name} to ${s.name}: ${partsWords(added[0].book)}.` : `Added ${count(added.length, "book")} to ${s.name}: ${count(parts, "part")}.`);
        (io.later || setTimeout)(() => { lit = new Set(); for (const el of /** @type {any[]} */ (Array.from(/** @type {any} */ (body).querySelectorAll?.(".skl-books .is-lit") || []))) el.classList?.remove("is-lit"); }, 2400);
        return;
      }
      if (!results.length) {
        addWords.replaceChildren("Add");
        paintSays();
        return;
      }
      // Some were not added: the dialog becomes what happened, file by file.
      lit = new Set(added.map((r) => r.book.id));
      fill(sheet,
        m("h4", { class: "mcps-h" }, `Added ${added.length} of ${results.length}`),
        m("div", { class: "mcps-rows" }, ...results.map((r) => m("div", { class: `mcps-row${r.book ? "" : " is-off"}` },
          m("div", { class: "mcps-text" },
            m("div", { class: "mcps-label" }, m("span", { class: "mcps-name" }, r.name)),
            m("div", { class: `mcps-sub${r.book ? "" : " is-bad"}` }, r.book ? bookLine(r.book) : `Not added: ${r.why}`))))),
        error,
        m("div", { class: "mcps-sheet-foot" }, btn(m, "Done", "default", () => d.close())));
    }
  }

  /**
   * Whether what is written may go: at once where nothing was changed; else the editor asks Discard your changes, and
   * this answers once it is answered. Keep editing keeps them.
   * @returns {Promise<boolean>}
   */
  function letGo() {
    const ed = editing;
    if (!ed || ed.area.value === ed.was) {
      stopEditing();
      return Promise.resolve(true);
    }
    // A question asked again (Cancel, then a file) answers the one before it: that one keeps what is written.
    asking?.(false);
    // Asked from Books (a route away from the page): the editor shown, the question in it.
    if (tab !== "files") {
      tab = "files";
      paint();
    }
    return new Promise((done) => {
      const answer = (/** @type {boolean} */ go) => {
        asking = null;
        ed.ask.replaceChildren();
        if (go) stopEditing();
        else ed.area.focus?.();
        done(go);
      };
      asking = answer;
      ed.ask.replaceChildren(m("div", { class: "skl-discard", role: "alert" },
        m("span", {}, "Discard your changes to SKILL.md?"), m("span", { class: "lib-gap" }),
        btn(m, "Keep editing", "outline", () => answer(false)),
        btn(m, "Discard", "destructive", () => answer(true))));
      ed.ask.scrollIntoView?.({ block: "nearest" });
    });
  }

  /** The SKILL.md no longer written here: its hold on leaving the page let go. */
  function stopEditing() {
    editing?.release();
    editing = null;
  }

  /** A file picked in the Files list: shown, once what is written may go. @param {string} path */
  async function pick(path) {
    if (await letGo()) await show(path);
  }

  /** One file in the viewer: Markdown drawn, another text as it is, one that is not text said. @param {string} path */
  async function show(path) {
    shown = path;
    for (const b of /** @type {any[]} */ (Array.from(/** @type {any} */ (fileList).querySelectorAll?.(".skl-file") || []))) b.classList?.toggle("on", b.getAttribute?.("title") === path);
    let text = "";
    let size = 0;
    if (path === "SKILL.md") {
      text = String(s.text || "");
      size = Number((s.files || []).find((/** @type {any} */ f) => f.path === "SKILL.md")?.size) || text.length;
    } else
      try {
        const r = await call(`/skills/${encodeURIComponent(s.name)}/file?path=${encodeURIComponent(path)}`);
        // Another file picked while this one was read: that one's, not this (Hunter's find).
        if (shown !== path) return;
        text = String(r.text || "");
        size = Number(r.size) || text.length;
      } catch (e) {
        if (shown !== path) return;
        viewer.replaceChildren(m("div", { class: "skl-view-h" }, path), m("p", { class: "mcps-quiet" }, `${errText(e)} Open it in its folder: ${s.path}`));
        return;
      }
    // A SKILL.md past what the page reads is shown from its start and not edited here: a Save would keep only that much
    // (Hunter's find).
    const cut = path === "SKILL.md" && !!s.cut;
    const why = cut ? "" : readOnlyWords(s, path);
    const edit = path === "SKILL.md" && s.kind === "made" && !cut ? btn(m, "Edit", "outline", () => editSkill(), { html: ICONS.pencil, writes: true }) : null;
    const md = /\.md$/i.test(path);
    viewer.replaceChildren(
      m("div", { class: "skl-view-h" }, m("span", {}, `${path} · ${sizeWords(size)}`), m("span", { class: "lib-gap" }), edit,
        why ? m("span", { class: "skl-ro" }, m("span", { class: "skl-ro-ic", "aria-hidden": "true", html: ICONS.lock }), why) : null),
      ...(cut ? [m("p", { class: "mcps-quiet" }, `It is longer than the page reads: its start is shown, and it is edited in its folder — ${s.path}`)] : []),
      md ? m("div", { class: "skl-md", html: mdDoc(path === "SKILL.md" ? bodyOf(text) : text, "skill") }) : m("pre", { class: "skl-pre" }, text));
  }

  /** A made skill's SKILL.md written in place: Save keeps it; Cancel, another file or the page read again ask first. */
  function editSkill() {
    const area = /** @type {HTMLTextAreaElement} */ (m("textarea", { class: "zc-input skl-edit", rows: "22", spellcheck: "false", "aria-label": `${s.name}'s SKILL.md` }));
    area.value = String(s.text || "");
    const ask = m("div", { class: "skl-discard-host" });
    const error = m("p", { class: "mcps-error", role: "alert" });
    stopEditing();
    const was = area.value;
    // Leaving the page asks first while what is written differs, and the page is still shown: one the Library drew
    // over holds nothing it could ask on, and its hold goes with it (`page`).
    const release = holdLeave({ holds: () => editing?.area === area && area.value !== was && /** @type {any} */ (body).isConnected !== false, ask: letGo, page: body });
    editing = { area, was, ask, release };
    /**
     * Saved over what it held when Edit was pressed, else said: it changed since — a crafter chat, another window —, and
     * the person chooses to save over it (`over`) or read it again, what they wrote let go (the review of 12-10: Save
     * wrote over it unasked).
     * @param {boolean} over
     */
    const save = async (over) => {
      try {
        await call(`/skills/${encodeURIComponent(s.name)}/file`, { method: "PUT", body: { path: "SKILL.md", text: area.value, ...(over ? {} : { was }) } });
      } catch (e) {
        if (/** @type {any} */ (e)?.body?.changed === true) {
          error.replaceChildren(
            m("span", {}, "SKILL.md changed since you pressed Edit: a crafter chat or another window wrote it. "),
            btn(m, "Save over it", "destructive", () => void save(true), { writes: true }),
            btn(m, "Discard mine and read it again", "outline", async () => { stopEditing(); await load(); }));
          return;
        }
        error.replaceChildren(errText(e));
        return;
      }
      toast(`${s.name}'s SKILL.md is saved. Chats where it's on get it from their next message.`);
      stopEditing();
      await load();
    };
    viewer.replaceChildren(
      m("div", { class: "skl-view-h" }, m("span", {}, "Editing SKILL.md · the block at the top holds its name and its line"), m("span", { class: "lib-gap" }),
        btn(m, "Cancel", "outline", async () => { if (await letGo()) await show("SKILL.md"); }),
        btn(m, "Save", "default", () => void save(false), { writes: true })),
      ask, area, error);
    area.focus?.();
  }

  async function update() {
    if (updating) return;
    updating = true;
    paintActs();
    try {
      const r = await call(`/skills/${encodeURIComponent(s.name)}/update`, { method: "POST", body: {} });
      toast(updatedWords(s.name, r));
    } catch (e) {
      toast(errText(e), "err");
    } finally {
      updating = false;
      // Its button as it stands now, whether the page's read after it goes through or not.
      paintActs();
    }
    await load();
  }

  async function remove() {
    if (!(await confirm({ title: `Remove ${s.name} from Filament?`, description: `It goes off every chat. ${removeWords(s)}`, confirmLabel: "Remove", destructive: true }))) return;
    try {
      await call(`/skills/${encodeURIComponent(s.name)}`, { method: "DELETE" });
      toast(`${s.name} is removed from Filament.`);
      // What was being written went with it: nothing is left to ask about on the way out.
      stopEditing();
      back();
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  /** Its crafter chat, which stands: the server finds it again; one gone meanwhile leaves Craft in a chat… to make another. */
  async function openCrafter() {
    try {
      cb.onCrafter?.(await call("/skills/craft", { method: "POST", body: { skill: s.name } }), "");
    } catch (e) {
      await load();
      if (s.crafter) toast(errText(e), "err");
      else void openCraft();
    }
  }

  /**
   * Craft in a chat…: the project its chat works in and the model it runs on, picked here (the bug hunt of 12-10: it
   * took the folder, the model and the chat of whichever chat was shown last). Its chat opens with its brief in its
   * box, nothing sent.
   */
  async function openCraft() {
    /** @type {any[]} */
    let projects = [];
    /** @type {any} */
    let project = null;
    let model = (io.lastModel || (() => newChatModelPref() || lastModel()))();
    let busy = false;
    /** The projects are read: until then the panel says so, not that there are none. */
    let read = false;
    const picker = (io.modelSelect || createModelSelect)({ onChange: (picked) => { model = picked; picker.set(picked); paintCraft(); }, blank: "Choose a model" });
    picker.set(model);
    const projectBtn = m("button", { class: "zc-btn zc-btn-v-outline zc-btn-s-sm skl-craft-in", type: "button", "aria-haspopup": "menu", onclick: () => pickProject() }, "Reading your projects…");
    const says = m("span", { class: "mcps-says" });
    const error = m("p", { class: "mcps-error", role: "alert" });
    const openBtn = btn(m, "Open the crafter chat", "default", () => void start(), { disabled: true, writes: true });
    const field = (/** @type {string} */ k, /** @type {any} */ v) => m("div", { class: "mcps-field" }, m("span", { class: "mcps-k" }, k), m("div", { class: "mcps-v" }, v));
    const sheet = m("div", { class: "mcps-sheet" },
      m("div", { class: "mcps-fields" }, field("Works in", projectBtn), field("Model", picker.el)),
      error,
      m("div", { class: "mcps-sheet-foot" }, says, btn(m, "Cancel", "outline", () => d.close()), openBtn));
    const d = openDialog({ title: `Craft $${s.name} in a chat`, description: "A chat of its own where an agent builds this skill with you, from its books, your notes and the web. You watch each step and steer it. It opens again later where it has one.", glyph: m("span", { class: "mcps-tile", "aria-hidden": "true", html: ICONS.sparkles }), body: sheet });

    function paintCraft() {
      projectBtn.replaceChildren(!read ? "Reading your projects…" : project ? `${project.name || project.cwd} ▾` : projects.length ? "Choose a project ▾" : "No projects yet");
      says.replaceChildren(!read ? "" : !project ? (projects.length ? "Choose the project it works in" : "A chat's folder makes a project: open one first") : !model ? "Choose the model it runs on" : "Its brief waits in its box: nothing runs until you press Send");
      openBtn.toggleAttribute("disabled", busy || !project || !model);
    }
    function pickProject() {
      openMenu(projects.length
        ? projects.map((p) => ({ type: "radio", label: String(p.name || p.cwd), checked: p === project, onClick: () => { project = p; paintCraft(); } }))
        : [{ type: "label", label: "No projects yet: a chat's folder makes one" }], { anchor: projectBtn });
    }
    async function start() {
      busy = true;
      error.replaceChildren("");
      paintCraft();
      try {
        // No chat is named: the crafter chat is the page's, made in the project and on the model picked here.
        const r = await call("/skills/craft", { method: "POST", body: { skill: s.name, cwd: project.cwd, model } });
        d.close();
        cb.onCrafter?.(r, String(project.cwd));
      } catch (e) {
        error.replaceChildren(errText(e));
        busy = false;
        paintCraft();
      }
    }

    paintCraft();
    const [r, cat] = await Promise.all([call("/memory/projects").catch((e) => { error.replaceChildren(errText(e)); return null; }), call("/models?all=1").catch(() => null)]);
    projects = /** @type {any[]} */ (r?.projects || []).filter((p) => !p.archived && p.cwd);
    read = true;
    // The project the list showed, where it showed one; else the first.
    const place = skillsPlace();
    project = projects.find((p) => place === `project:${p.id}`) || projects[0] || null;
    if (cat) {
      picker.setModels(cat.models || cat.data || []);
      picker.setFamilies(cat.families || []);
    }
    paintCraft();
  }
}
