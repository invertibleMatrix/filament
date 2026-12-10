// @ts-check
// Library › Skills (HarnessV4_Skills_Plan S1-6; Product's Library redesign 01–03 of 12-10): your skills, for every
// agent — Filament's own, Claude Code, Codex and Cursor. Any skill works in a chat when a message tags it ($name); the
// few kept always on are a line each in every chat's prompt, and the box at the top says which and what they cost. The
// list is a view: Show for (lib/show-for.js) picks the place whose chats it shows, and each row's Where button
// (lib/where.js) says in words where it is always on and opens every place's switch, so no switch writes to a place a
// picker above had set. Three groups: yours (Copy, Open, Update from git, Remove from Filament in ⋯), those your
// plugins bring (on wherever their plugin is), and Filament's own; the search goes over all three. The list draws in
// place (dom.js `morphChildren`), so a Where popover stays open over the redraw its write asks for. A first visit shows
// three ways to add skills and How skills work. Add skill is one wide dialog: what the coding agents keep on this
// computer, none ticked, and a folder or a git address; what it adds is on nowhere, tagged when needed. A skill opens as
// a page of its own (`#/library/skills/<name>`): where it came from, where it is on, what it costs a request, its files
// beside the one shown; one made in Filament is written there, and carries Books (step 2, the Designer's of 10-27):
// PDFs, Markdown and text files split into parts agents look things up in, and Craft it in a chat…, its crafter chat
// (app/crafter-chats.js), where the page is given one. New skill… makes one. Built with an injected `h`, `api`, menu,
// popover and dialogs, so it runs on the fake DOM.
import { h, morphChildren, standing } from "../../lib/dom.js";
import { mdDoc } from "../../lib/md.js";
import { api } from "../lib/api.js";
import { copyText } from "../lib/clipboard.js";
import { ICONS } from "../lib/icons.js";
import { confirmDialog, dialog, menu } from "../lib/ui.js";
import { showFor } from "../lib/show-for.js";
import { pluginItem, skillItem, whereButton, whereButtonWords } from "../lib/where.js";
import { browseFolder, pathExample } from "../lib/folder-browse.js";
import { state } from "../state.js";
import { routeFor } from "../lib/router.js";

/** A folder of a skill's with more files than this is folded in its Files list until opened. */
export const FOLD_FROM = 8;
/** The most a file sent from the page holds; past it, its path is given instead. */
export const SEND_BYTES_MAX = 45 * 1024 * 1024;
/** A book's pages with no text are said in the warning's colour past this many, or this share of its pages. */
export const NO_TEXT_LOUD = { pages: 5, share: 0.05 };
/** The kinds of file a book is, by their ending. */
const BOOK_ENDINGS = /\.(pdf|md|markdown|txt)$/i;

/**
 * The injected parts. `base64`: a picked file's bytes as base64 (the page's FileReader); `copy`: text to the clipboard,
 * said as it went (lib/clipboard.js); `store`: where How skills work keeps that it was seen (the page's localStorage);
 * `popover`: the Where buttons' (lib/ui.js); `drawIn`: how a draw goes into the list, in place (dom.js `morphChildren`,
 * the page's) or a fake DOM's own.
 * @typedef {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, menu?: typeof menu, dialog?: typeof dialog,
 *   confirm?: typeof confirmDialog, go?: (hash: string) => void, browse?: typeof browseFolder,
 *   base64?: (file: any) => Promise<string>, later?: (fn: () => void, ms: number) => void, lastModel?: () => string,
 *   copy?: import("../lib/clipboard.js").Copier, store?: { getItem: (k: string) => string | null, setItem: (k: string, v: string) => void } | null,
 *   popover?: typeof import("../lib/ui.js").popover, drawIn?: (host: any, nodes: any[]) => void }} SkillsIo
 */

/**
 * How skills work, its two cards (Product's Library redesign 01 of 12-10): the two ways a skill reaches a chat, each as
 * it looks there, and what it costs. `icon`: its glyph's name (lib/icons.js).
 */
export const HOW_CARDS = Object.freeze([
  { title: "Tag it in a message", icon: "tag", example: ["Check the build before Friday's cut ", "$release-checks"], words: "Type $ in the message box and pick one, or write its name after $ or /. The agent loads it for that message. It costs nothing until you tag it, so it suits skills you use now and then." },
  { title: "Always on", icon: "zap", prompt: ["Skills you can load:", "release-checks — Checklist before tagging a release…", "pr-review — Review a pull request the way the team…"], words: "Its one line sits in the agent's prompt in every chat where it's on, and the agent loads the whole skill by itself when a request needs it. Each costs its line in every message: keep the few you use all the time." },
]);
/** Under the cards. */
export const HOW_FOOT = "Nothing is pasted into your message: the agent loads the skill itself, unless the model takes no tools. A skill can include other skills; the agent loads those too when the work needs them.";
/** Always on with none on at the place. */
export const NONE_ON = "Nothing is always on yet, and every skill below works when you tag it. Turn one on when you'd want the agent to know it in most chats.";
/** Whether How skills work was seen: it opens on the first visit only. */
const HOW_SEEN = "filament.skills.howSeen";

/** "1 book", "3 books". @param {number} n @param {string} word */
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** "a", "a and b", "a, b and c". @param {string[]} list */
const andWords = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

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
 * The app whose own folder a skill was linked from, by the name the server gives it (`fromWords`; FB 6: the page holds
 * no table of the agents' names), or "" for a folder, a copy or a skill made here.
 * @param {{ kind: string, from: string, fromWords?: string }} s
 */
const appOf = (s) => (s.kind === "linked" && s.from !== "folder" ? s.fromWords || s.from : "");

/** A git address as a row says it: its owner and repository ("ana-ruiz/agent-skills"). @param {string} url */
export function repoWords(url) {
  const u = String(url || "").trim();
  const hit = /^(?:[a-z][a-z0-9+.-]*:\/\/(?:[^@/]+@)?[^/]+\/|[^@\s/]+@[^:/]+:)(.+?)(?:\.git)?\/?$/i.exec(u);
  return hit ? hit[1] : u.replace(/\.git$/i, "");
}

/**
 * What a row says under a skill's words (Product's redesign 02–03): where it came from, and, where the list shows a
 * place, where its state there comes from ("as Work", "Filament's default") or where else it is always on. A place's
 * own word is the row's chip, not said here.
 * @param {{ kind: string, from: string, fromWords?: string, url?: string, path: string, on?: { on: boolean, here: boolean, from: string | null },
 *   places?: { place: string, label: string, kind?: string, on: boolean }[] }} s  as GET /skills answers it
 * @param {string} [shown]  the place the list shows
 * @returns {string[]}
 */
export function metaWords(s, shown = "all") {
  const app = appOf(s);
  const from = s.kind === "made" ? ["Made in Filament"] : s.kind === "git" ? ["From git", repoWords(s.url || "")] : s.kind === "shipped" ? ["Comes with Filament"] : app ? [`From ${app}'s folder`] : ["From a folder", s.path];
  if (shown === "all" || s.on?.here) return from.filter(Boolean);
  const name = (/** @type {{ place: string, label: string, kind?: string }} */ p) => (p.place === "all" ? "All chats" : p.label);
  if (s.on?.on) {
    const beneath = (s.places || []).find((p) => p.place === s.on?.from);
    return [...from, s.on.from === "filament" ? "Filament's default" : `as ${beneath ? name(beneath) : "All chats"}`].filter(Boolean);
  }
  const elsewhere = (s.places || []).filter((p) => p.on && p.place !== "all" && p.place !== shown);
  return [...from, elsewhere.length === 1 ? `always on in ${name(elsewhere[0])}` : elsewhere.length ? `always on in ${elsewhere.length} places` : ""].filter(Boolean);
}

/**
 * The places a skill is on, and those that turn it off, in words: "on for all chats, Unity Game · off for Work"; none
 * where it is on nowhere — a tag loads it all the same. Add to skill… (library/skill-add.js) says it of the skill picked.
 * @param {{ label: string, on: boolean }[]} places
 */
export function whereWords(places) {
  const on = (places || []).filter((p) => p.on).map((p) => p.label);
  const off = (places || []).filter((p) => !p.on).map((p) => p.label);
  return on.length ? `on for ${on.join(", ")}${off.length ? ` · off for ${off.join(", ")}` : ""}` : "";
}

/** What a plugin brings, in its block's head: "brings 2 skills and a command". @param {{ skills: string[], commands: string[] }} p */
export function bringsWords(p) {
  const s = p.skills.length;
  const c = p.commands.length;
  return `brings ${andWords([s ? count(s, "skill") : "", c === 1 ? "a command" : c ? count(c, "command") : ""].filter(Boolean))}`;
}

/**
 * What was changed for the place shown, in Show for's strip: each skill and plugin whose own word there turns it on or
 * off. @param {{ name: string, on: boolean, plugin?: boolean }[]} changes
 */
export function changeWords(changes) {
  const n = changes.length;
  if (!n) return "Nothing is changed for it yet.";
  const named = (/** @type {{ name: string, plugin?: boolean }} */ c) => (c.plugin ? c.name : `$${c.name}`);
  if (n <= 2) return `${count(n, "change")}: ${changes.map((c) => `${named(c)} is ${c.on ? (c.plugin ? "on" : "always on") : "off"} here`).join(", ")}.`;
  return `${count(n, "change")}: ${changes.slice(0, 2).map(named).join(", ")} and ${n - 2} more are set here.`;
}

/**
 * The first visit's card on what the coding agents keep on this computer: how many could be added, and whose; null
 * where none could. @param {{ label: string, skills: { added?: boolean, clash?: string | null }[] }[] | null} agents
 */
export function agentsCard(agents) {
  const free = (/** @type {{ added?: boolean, clash?: string | null }} */ f) => !f.added && !f.clash;
  const keeping = (agents || []).filter((a) => a.skills.some(free));
  const n = keeping.reduce((k, a) => k + a.skills.filter(free).length, 0);
  if (!n) return null;
  return { n, words: `${andWords(keeping.map((a) => a.label))} ${keeping.length === 1 ? "keeps" : "keep"} ${count(n, "skill")} on this computer, each for itself. Bring them in and every agent gets them.` };
}

/**
 * Under Filament's own skills as tags: which are always on at the place shown, and that the rest work when tagged.
 * @param {{ name: string, on?: { on: boolean, from: string | null } }[]} shipped @param {string} [shown]
 */
export function shippedHint(shipped, shown = "all") {
  const on = shipped.filter((s) => s.on?.on);
  const open = "Open one to read it or change where it's on.";
  if (!on.length) return `Each works when you tag it. ${open}`;
  const why = on.every((s) => s.on?.from === "filament") ? " by Filament's default" : shown === "all" ? "" : " here";
  const rest = on.length < shipped.length ? "; the rest work when you tag them." : ".";
  return `${andWords(on.map((s) => `$${s.name}`))} ${on.length === 1 ? "is" : "are"} always on${why}${rest} ${open}`;
}

/**
 * What Remove from Filament… says first, by where the skill came from; a made one's page names its books.
 * @param {{ kind: string, from: string, fromWords?: string, books?: any[] }} s
 */
export function removeWords(s) {
  if (s.kind === "git") return "Filament's copy goes.";
  if (s.kind === "made") return s.books?.length ? `Its folder in Filament goes with everything in it: its SKILL.md and its ${count(s.books.length, "book")}.` : "Its folder in Filament goes with everything in it.";
  const app = appOf(s);
  return app ? `The files stay in ${app}'s folder; ${app} keeps loading it.` : "The folder stays; Filament stops reading it.";
}

/**
 * A switch flipped, in a toast: on, what it costs every message; off, how it is loaded still.
 * @param {string} name @param {boolean} on @param {string} place @param {number} [tokens] its line's
 */
export function toastWords(name, on, place, tokens = 0) {
  return on
    ? `${name} is always on in ${place}${tokens ? `: about ${tokens} tokens in every message` : ""}, starting with each chat's next message.`
    : `${name} is off for ${place}. Tag it as $${name} when you need it.`;
}

/** Always on's head: how many, and what their lines cost every message. @param {number} n @param {number} tokens */
export function onWords(n, tokens) {
  return n ? `${count(n, "skill")}${tokens ? ` · about ${tokens} tokens in every message` : ""}` : "";
}

/**
 * What an Update did: the commit it moved to, and the skills new in the repository, added on nowhere.
 * @param {string} name @param {{ changed: boolean, before: string, now: string, added?: { name: string }[] }} r
 */
export function updatedWords(name, r) {
  const fresh = (r.added || []).map((s) => s.name);
  const head = r.changed ? `${name} is up to date: ${r.before} → ${r.now}.` : `${name} was up to date already.`;
  return fresh.length ? `${head} New in it: ${fresh.join(", ")}.` : head;
}

/** Where a skill came from, in a line on its page. @param {{ kind: string, from: string, fromWords?: string, url?: string, sha?: string, path: string }} s */
export function fromLine(s) {
  const app = appOf(s);
  if (app) return `From ${app}'s folder — ${app} loads it itself; Filament gives it to the other agents.`;
  if (s.kind === "git") return `From ${s.url}${s.sha ? ` at ${s.sha}` : ""} — Filament's copy; Update fetches it again.`;
  if (s.kind === "made") return "Made in Filament: written here.";
  if (s.kind === "shipped") return "Comes with Filament.";
  return `From a folder on this computer — Filament reads it there, so your edits show.`;
}

/** A place with more skills on than a chat lists. @param {string} place @param {number} count @param {number} most */
export function overWords(place, count, most) {
  return `${place} has ${count} skills on: its chats get the first ${most}, and ${count - most} are left out.`;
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
/** A small button; `key`: its `data-key`, for a list drawn in place. */
const btn = (/** @type {typeof h} */ m, /** @type {string} */ label, /** @type {string} */ variant, /** @type {() => void} */ onClick, /** @type {Record<string, any>} */ extra = {}) =>
  m("button", { class: `zc-btn zc-btn-v-${variant} zc-btn-s-sm${extra.cls ? ` ${extra.cls}` : ""}`, type: "button", onclick: onClick, ...(extra.key ? { "data-key": extra.key } : {}), ...(extra.disabled ? { disabled: "" } : {}), ...(extra.title ? { title: extra.title, ...(label ? {} : { "aria-label": extra.title }) } : {}) },
    extra.html ? m("span", { class: "zc-btn-ic", html: extra.html }) : null, label ? m("span", { class: "zc-btn-label" }, label) : null);
/** A switch. */
const switchEl = (/** @type {typeof h} */ m, /** @type {boolean} */ on, /** @type {string} */ label, /** @type {() => void} */ onClick) =>
  m("button", { class: `set-switch${on ? " on" : ""}`, type: "button", role: "switch", "aria-checked": on ? "true" : "false", "aria-label": label, onclick: onClick });

/** The place the list last showed, for Back to Skills from a skill's page (Hunter's find: it came back on All chats). */
let lastPlace = "all";
/** The place Library › Skills last showed: `all` or `project:<id>`. */
export const skillsPlace = () => lastPlace;

/**
 * The list.
 * @param {HTMLElement} body
 * @param {{ onToast?: (msg: string, kind?: string) => void, start?: string | null, acts?: HTMLElement | null, line?: HTMLElement | null }} [cb]
 *   `start`: "project:<id>" shows that project or Space (a Space's ⋯ › Skills…); `acts`: the title row, where Add skill
 *   stands; `line`: the page's line under its title, which the list writes with its How skills work, else its own
 * @param {SkillsIo} [io]
 */
export function renderSkills(body, cb = {}, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const openMenu = io.menu || menu;
  const openDialog = io.dialog || dialog;
  const confirm = io.confirm || confirmDialog;
  const drawIn = io.drawIn || morphChildren;
  const go = io.go || ((/** @type {string} */ hash) => { location.hash = hash; });
  const toast = (/** @type {string} */ msg, /** @type {string} */ kind = "") => cb.onToast?.(msg, kind || undefined);
  const copy = io.copy || copyText;
  const store = io.store !== undefined ? io.store : (() => { try { return globalThis.localStorage || null; } catch { return null; } })();
  // How skills work opens on the first visit, after the ways to add a skill, and is there to open after.
  const firstVisit = (() => { try { return !store?.getItem(HOW_SEEN); } catch { return false; } })();
  let howOpen = firstVisit;
  try { store?.setItem(HOW_SEEN, "1"); } catch {}
  /** The place shown: "all", or `project:<id>`. */
  let shown = "all";
  /** @type {import("../lib/show-for.js").ShownPlace | null} */
  let picked = null;
  /** @type {any} */
  let data = null;
  let failed = "";
  let filter = "";
  /** Filament's own as rows, each with its Where button, rather than tags. */
  let shippedRows = false;
  /** What the coding agents keep on this computer, read while you have no skills of your own. @type {any[] | null} */
  let found = null;
  const whereIo = { h: m, ...(io.popover ? { popover: io.popover } : {}) };
  const host = m("div", { class: "skl" });

  const lens = showFor({
    gets: "what's always on",
    onToast: cb.onToast,
    onPick: (place, p) => {
      shown = place;
      picked = p;
      lastPlace = place;
      void refresh();
    },
  }, io);
  // The field stays where it is through every draw, so it keeps the focus and the next letter (Hunter's find: the
  // whole list was painted again, field and all, on each letter).
  const field = m("input", { class: "zc-input skl-filter", type: "search", placeholder: "Search your skills", "aria-label": "Search your skills", oninput: (/** @type {any} */ e) => { filter = String(e.target.value || ""); draw(); } });
  // The page's line: what a skill is, how it is used, and How skills work; its example is one of the list's.
  const example = m("span", {});
  const howLink = m("button", { class: "skl-how-link", type: "button", "aria-expanded": howOpen ? "true" : "false", onclick: () => { howOpen = !howOpen; draw(); } }, "How skills work");
  const lead = cb.line || m("p", { class: "lib-line" });
  lead.replaceChildren("How-tos your agents follow. Any skill works when you tag it in a message", example, ". Keep the few you use all the time ", m("b", {}, "always on"), ", so the agent knows them in every chat. ", howLink);
  cb.acts?.replaceChildren(btn(m, "Add skill", "default", () => void openAdd(), { html: ICONS.plus }));
  body.replaceChildren(
    ...(cb.line ? [] : [lead]),
    m("div", { class: "skl-toolbar" }, lens.el, m("span", { class: "lib-gap" }), m("label", { class: "skl-search" }, m("span", { class: "skl-search-ic", "aria-hidden": "true", html: ICONS.search }), field)),
    lens.strip,
    host,
  );
  lens.start(/^project:/.test(String(cb.start || "")) ? String(cb.start).slice("project:".length) : null);

  const yours = () => /** @type {any[]} */ (data?.skills || []).filter((s) => s.kind !== "shipped");
  const shipped = () => /** @type {any[]} */ (data?.skills || []).filter((s) => s.kind === "shipped");
  const placeLabel = () => (picked ? picked.name : "All chats");
  const open = (/** @type {string} */ name) => go(routeFor("library", { page: "skills", scope: name }));

  async function refresh() {
    const want = shown;
    try {
      const got = await call(`/skills?place=${encodeURIComponent(want)}`);
      if (want !== shown) return;
      data = got;
      failed = "";
    } catch (e) {
      if (want !== shown) return;
      failed = errText(e);
      // The rows shown are the place's they were read for: a place that could not be read says why, never shows
      // another's Where buttons, which would say another place's state (Hunter's find).
      if (data?.place?.place !== want) data = null;
    }
    if (data && !yours().length && found == null) {
      found = [];
      try {
        found = (await call(`/skills-found?place=${encodeURIComponent(want)}`)).agents || [];
      } catch {}
      if (want !== shown) return;
    }
    if (data && shown !== "all") lens.say(changeWords(changesHere()));
    draw();
  }

  /** The skills and plugins whose own word at the place shown turns them on or off there. */
  const changesHere = () => [
    ...(data?.skills || []).filter((/** @type {any} */ s) => s.on?.here).map((/** @type {any} */ s) => ({ name: s.name, on: !!s.on.on })),
    ...(data?.plugins || []).flatMap((/** @type {any} */ p) => {
      const at = (p.places || []).find((/** @type {any} */ x) => x.place === shown);
      return at ? [{ name: p.title || p.name, on: !!at.on, plugin: true }] : [];
    }),
  ];

  /** @param {any} s */
  async function update(s) {
    try {
      const r = await call(`/skills/${encodeURIComponent(s.name)}/update`, { method: "POST", body: {} });
      toast(updatedWords(s.name, r));
    } catch (e) {
      toast(errText(e), "err");
    }
    await refresh();
  }

  /** @param {any} s */
  async function remove(s) {
    if (!(await confirm({ title: `Remove ${s.name} from Filament?`, description: `It goes off every chat. ${removeWords(s)}`, confirmLabel: "Remove", destructive: true }))) return;
    try {
      await call(`/skills/${encodeURIComponent(s.name)}`, { method: "DELETE" });
      toast(`${s.name} is removed from Filament.`);
    } catch (e) {
      toast(errText(e), "err");
    }
    await refresh();
  }

  /** A tag, to paste in a message: `$name`. @param {string} tag */
  async function copyTag(tag) {
    await copy(tag, { what: tag, next: "paste it in a message and the agent loads the skill for that message" });
  }

  /** Copy beside a name, always shown. @param {string} tag */
  const copyBtn = (tag) => m("button", { class: "skl-copy", type: "button", "data-key": "copy", title: `Copy ${tag}: paste it in a message and the agent loads it`, "aria-label": `Copy ${tag}`, html: ICONS.copy, onclick: () => void copyTag(tag) });
  /** A skill as a tag, which opens it; lit where it is always on. @param {any} s */
  const tagEl = (s) => m("button", { class: `skl-tag${s.on?.on ? " on" : ""}`, type: "button", "data-key": `tag:${s.name}`, title: `Open ${s.name}`, onclick: () => open(s.name) }, `$${s.name}`);
  /** A section's head. @param {string} title @param {string} sub @param {any} [act] */
  const secHead = (title, sub, act = null) => m("div", { class: "skl-sec-h" }, m("h3", { class: "skl-sec-t" }, title), sub ? m("span", { class: "skl-sec-sub" }, sub) : null, act ? m("span", { class: "skl-sec-acts" }, act) : null);
  /** A skill's glyph, by where it came from. @param {any} s */
  const glyphOf = (s) => (s.kind === "made" ? ICONS.wandSparkles : s.kind === "git" ? ICONS.gitBranch : s.kind === "shipped" ? ICONS.bookOpen : appOf(s) ? ICONS.bot : ICONS.folder);

  /**
   * A skill's row: its tag (which opens it) with Copy, Set for <place> where the place shown says so itself, its
   * words, where it came from; its Where button and ⋯ (Copy, Open, Update from git, Remove from Filament…).
   * @param {any} s
   */
  function rowEl(s) {
    const look = whereButtonWords("skill", { on: !!s.on?.on, set: s.on?.here ? !!s.on.on : null, others: (s.places || []).filter((/** @type {any} */ p) => p.place !== "all"), filament: s.on?.from === "filament" }, shown);
    // The menu hangs off the button that stands on the page (`standing`): drawn in place, this draw's is the newest.
    const more = m("button", { class: "skl-more", type: "button", "data-key": "more", title: `More for ${s.name}`, "aria-label": `More for ${s.name}`, html: ICONS.ellipsis, onclick: () =>
      openMenu([
        { label: `Copy $${s.name}`, icon: "copy", onClick: () => void copyTag(`$${s.name}`) },
        { label: "Open", icon: "bookOpen", onClick: () => open(s.name) },
        s.kind === "git" ? { label: "Update from git", icon: "refreshCw", onClick: () => void update(s) } : null,
        ...(s.kind !== "shipped" ? [{ type: "separator" }, { label: "Remove from Filament…", icon: "trash2", variant: "destructive", onClick: () => void remove(s) }] : []),
      ].filter(Boolean), { anchor: standing(more), align: "end" }) });
    const meta = metaWords(s, shown);
    return m("div", { class: "skl-row", "data-key": `skill:${s.name}` },
      m("span", { class: "skl-tile", "aria-hidden": "true", html: glyphOf(s) }),
      m("div", { class: "skl-main" },
        m("div", { class: "skl-row-name" },
          m("button", { class: "skl-name", type: "button", title: `Open ${s.name}`, onclick: () => open(s.name) }, `$${s.name}`),
          copyBtn(`$${s.name}`),
          shown !== "all" && s.on?.here ? m("span", { class: "skl-chip is-here" }, `Set for ${placeLabel()}`) : null),
        s.description ? m("div", { class: "skl-desc", title: s.description }, s.description) : null,
        meta.length ? m("div", { class: "skl-meta" }, ...meta.flatMap((w, i) => (i ? [m("span", { class: "skl-meta-sep", "aria-hidden": "true" }, "·"), w] : [w]))) : null,
        s.there === false ? m("div", { class: "skl-bad" }, m("span", { class: "skl-bad-ic", "aria-hidden": "true", html: ICONS.circleAlert }), "Its folder is gone: no chat gets it until it's back.") : null),
      m("span", { class: "skl-ctl" }, whereButton(skillItem(s.name, { shipped: s.kind === "shipped", call }), look, { shown, onChange: () => void refresh(), onToast: cb.onToast }, whereIo), more));
  }

  /**
   * One of a plugin's skills or commands: its tag (a command's typed as `/name`), what it is for; off where its plugin
   * is off at the place shown. @param {any} p @param {string} name @param {"skill" | "command"} kind
   */
  const partEl = (p, name, kind) => {
    const words = String(p.about?.[kind === "skill" ? "skills" : "commands"]?.[name] || "");
    const tag = kind === "skill" ? `$${name}` : `/${name}`;
    return m("div", { class: `skl-row is-part${p.on ? "" : " is-off"}`, "data-key": `${kind}:${name}` },
      m("span", { class: "skl-tile is-sm", "aria-hidden": "true", html: kind === "skill" ? ICONS.wandSparkles : ICONS.squareSlash }),
      m("div", { class: "skl-main" },
        m("div", { class: "skl-row-name" }, m("span", { class: "skl-part-name" }, tag), kind === "skill" ? copyBtn(tag) : null),
        words ? m("div", { class: "skl-desc", title: words }, words) : null),
      kind === "command" ? m("span", { class: "skl-cap is-faint" }, "A command: type it in a message") : null);
  };

  /**
   * A plugin's block: its name, what it brings, its Where button (the whole plugin on or off at a place) and the way to
   * its page; its skills and commands under it, on wherever it is (no switch of their own).
   * @param {{ p: any, skills: string[], commands: string[] }} x  the plugin, and its parts the search leaves
   */
  const pluginEl = ({ p, skills, commands }) => {
    const at = (p.places || []).find((/** @type {any} */ x) => x.place === shown);
    const look = whereButtonWords("plugin", { on: !!p.on, set: at ? !!at.on : null, others: (p.places || []).filter((/** @type {any} */ x) => x.place !== "all") }, shown);
    return m("div", { class: "skl-plugin", "data-key": `plugin:${p.id}` },
      m("div", { class: "skl-plugin-h" },
        m("span", { class: "skl-tile is-sm", "aria-hidden": "true", html: ICONS.puzzle }),
        m("b", { class: "skl-plugin-name" }, p.title || p.name),
        m("span", { class: "skl-chip" }, "plugin"),
        m("span", { class: "skl-cap" }, `${bringsWords(p)}${p.on ? "" : ` · off for ${placeLabel()}`}`),
        m("span", { class: "lib-gap" }),
        whereButton(pluginItem(p.id, p.title || p.name, { call }), look, { shown, onChange: () => void refresh(), onToast: cb.onToast }, whereIo),
        btn(m, "Open plugin ›", "ghost", () => go(routeFor("library", { page: "plugins", scope: p.id })), { key: "open" })),
      ...skills.map((n) => partEl(p, n, "skill")),
      ...commands.map((n) => partEl(p, n, "command")));
  };

  /** Always on at the place shown: its skills as tags, what their lines cost every message, and what that means. */
  function alwaysOnEl() {
    const on = /** @type {any[]} */ (data.skills || []).filter((s) => s.on?.on);
    const plugins = /** @type {any[]} */ (data.plugins || []).filter((p) => p.on);
    const tokens = on.reduce((n, s) => n + (Number(s.lineTokens) || 0), 0);
    return m("div", { class: "skl-ao", "data-key": "ao" },
      m("span", { class: "skl-ao-tile", "aria-hidden": "true", html: ICONS.zap }),
      m("div", { class: "skl-ao-main" },
        m("div", { class: "skl-ao-h" }, m("b", {}, `Always on in ${placeLabel()}`), on.length ? m("span", { class: "skl-cap" }, onWords(on.length, tokens)) : null),
        on.length
          ? m("div", { class: "skl-tags" },
              ...on.flatMap((s) => [tagEl(s), ...(s.on.from === "filament" ? [m("span", { class: "skl-cap is-faint", "data-key": `why:${s.name}` }, "Filament's default")] : [])]),
              ...(plugins.length ? [m("span", { class: "skl-cap is-faint", "data-key": "plugins" }, `plus the skills of ${andWords(plugins.map((p) => p.title || p.name))}`)] : []))
          : null,
        m("p", { class: "skl-ao-say" }, on.length ? `Each is one line in every chat's prompt${shown === "all" ? "" : ` in ${placeLabel()}`}, so the agent can load it by itself when a request needs it. Every other skill works when you tag it.` : NONE_ON)));
  }

  /** How skills work: the two ways a skill reaches a chat, as each looks there; Hide closes it. */
  function howEl() {
    return m("section", { class: "skl-sec", "data-key": "how" },
      secHead("How skills work", firstVisit ? "shown on your first visit; the link at the top opens it again" : "", btn(m, "Hide", "ghost", () => { howOpen = false; draw(); /** @type {any} */ (howLink).focus?.(); }, { key: "hide" })),
      m("div", { class: "skl-how" },
        ...HOW_CARDS.map((c) => m("div", { class: "skl-how-card" },
          m("div", { class: "skl-how-h" }, m("span", { class: "skl-how-ic", "aria-hidden": "true", html: /** @type {Record<string, string>} */ (ICONS)[c.icon] || "" }), c.title),
          c.example ? m("div", { class: "skl-fake" }, c.example[0], m("span", { class: "skl-tagged" }, c.example[1])) : null,
          c.prompt ? m("div", { class: "skl-fake is-prompt" }, ...c.prompt.flatMap((l, i) => (i ? [m("br"), l] : [l]))) : null,
          m("p", {}, c.words))),
        m("p", { class: "skl-how-foot" }, HOW_FOOT)));
  }

  /** The first visit's three ways to add a skill; the coding agents' card only where they keep one to add. */
  function addCardsEl() {
    const theirs = agentsCard(found);
    const card = (/** @type {string} */ key, /** @type {string} */ glyph, /** @type {string} */ title, /** @type {string} */ words, /** @type {any} */ act) =>
      m("div", { class: "skl-add-card", "data-key": key }, m("span", { class: "skl-tile", "aria-hidden": "true", html: glyph }), m("b", {}, title), m("p", {}, words), act);
    return m("div", { class: "skl-adds" },
      card("link", ICONS.link, "A skill someone sent you", "Paste its git address, or pick its folder on this computer. Filament adds every skill it holds.", btn(m, "Add from a link or folder", "default", () => void openAdd(), { key: "go" })),
      theirs ? card("agents", ICONS.bot, "Your agents' skills", theirs.words, btn(m, `Choose from ${theirs.n}…`, "outline", () => void openAdd(), { key: "go" })) : null,
      card("new", ICONS.pencil, "Write your own", "Make a skill in Filament: write its steps, and give it books (PDFs and notes) to look things up in.", btn(m, "New skill…", "outline", () => void openNew(), { key: "go" })));
  }

  function draw() {
    const mine = yours();
    const ours = shipped();
    const plugins = /** @type {any[]} */ (data?.plugins || []);
    const total = mine.length + ours.length + plugins.reduce((n, p) => n + p.skills.length + p.commands.length, 0);
    const says = total > 1 ? `Search all ${total} skills` : "Search your skills";
    field.setAttribute("placeholder", says);
    field.setAttribute("aria-label", says);
    const ex = (mine[0] || ours[0])?.name;
    example.replaceChildren(...(ex ? [", like ", m("code", { class: "skl-tagged" }, `$${ex}`)] : []));
    howLink.setAttribute("aria-expanded", howOpen ? "true" : "false");
    if (!data) {
      drawIn(host, [failed ? m("p", { class: "mcps-failed", "data-key": "failed" }, failed) : m("p", { class: "mcps-quiet", "data-key": "quiet" }, "Reading your skills…")]);
      return;
    }
    // A name searched as the rows show it, its tag ($name, /name), finds it; a plugin's name finds all it brings.
    const q = filter.trim().toLowerCase().replace(/^[$/]/, "");
    const hit = (/** @type {any[]} */ ...words) => !q || words.some((w) => String(w || "").toLowerCase().includes(q));
    const mineHit = mine.filter((s) => hit(s.name, s.description));
    const oursHit = ours.filter((s) => hit(s.name, s.description));
    const pluginsHit = plugins
      .map((p) => {
        const whole = hit(p.title, p.name);
        return { p, skills: p.skills.filter((/** @type {string} */ n) => whole || hit(n, p.about?.skills?.[n])), commands: p.commands.filter((/** @type {string} */ n) => whole || hit(n, p.about?.commands?.[n])) };
      })
      .filter((x) => !q || x.skills.length || x.commands.length);
    // With none of yours, the ways to add one come first, How skills work after them (Product's 01).
    const cardsFirst = !mine.length && !q;
    drawIn(host, [
      data.count > data.most ? m("p", { class: "mcps-unread", "data-key": "over" }, overWords(placeLabel(), data.count, data.most)) : null,
      q ? null : alwaysOnEl(),
      howOpen && !q && !cardsFirst ? howEl() : null,
      cardsFirst || mineHit.length
        ? m("section", { class: "skl-sec", "data-key": "yours" },
            secHead("Yours", mine.length ? `${mine.length} · ${shown === "all" ? "skills you added or made" : `as ${placeLabel()}'s chats get them`}` : "none yet"),
            mine.length ? m("div", { class: "skl-list" }, ...mineHit.map(rowEl)) : addCardsEl())
        : null,
      howOpen && cardsFirst ? howEl() : null,
      pluginsHit.length ? m("section", { class: "skl-sec", "data-key": "plugins" }, secHead("From your plugins", "on wherever their plugin is on"), ...pluginsHit.map(pluginEl)) : null,
      oursHit.length
        ? m("section", { class: "skl-sec", "data-key": "shipped" },
            secHead("Comes with Filament", `${ours.length} · how-tos about Filament itself, read-only`, q ? null : btn(m, shippedRows ? "Show as tags" : "Show as a list", "ghost", () => { shippedRows = !shippedRows; draw(); }, { key: "as" })),
            shippedRows || q
              ? m("div", { class: "skl-list", "data-key": "rows" }, ...oursHit.map(rowEl))
              : m("div", { class: "skl-ship", "data-key": "tags" }, m("div", { class: "skl-tags is-box" }, ...ours.map(tagEl)), m("p", { class: "skl-hint" }, shippedHint(ours, shown))))
        : null,
      q && !mineHit.length && !oursHit.length && !pluginsHit.length ? m("p", { class: "mcps-quiet", "data-key": "none" }, "No skill holds those words.") : null,
    ].filter(Boolean));
  }

  /**
   * Add skills… (the Designer's): what the coding agents keep on this computer, none ticked — one already yours shown as
   * such, one whose name another has said so —, and a folder or git address. Add sends the folders ticked, then the
   * address. What it adds is on nowhere: a tag loads it, and its switch turns it on (Product's mock A of 11-07).
   */
  async function openAdd() {
    const picked = new Set();
    const list = m("div", { class: "mcps-imp" }, m("p", { class: "mcps-quiet" }, "Looking on this computer…"));
    const input = /** @type {HTMLInputElement} */ (m("input", { class: "zc-input skl-from", type: "text", spellcheck: "false", placeholder: `${pathExample(state.platform, "skills/unity", "C")}  or  https://github.com/owner/skills`, "aria-label": "A folder or a git address", oninput: () => paintCount() }));
    const dirs = m("div", { class: "browse-dirs hidden" });
    const error = m("p", { class: "mcps-error", role: "alert" });
    const count = m("span", { class: "mcps-says" });
    const addBtn = btn(m, "Add", "default", () => void add(), { disabled: true });
    const body = m("div", { class: "mcps-sheet" },
      m("h4", { class: "mcps-h" }, "Found on this computer"),
      m("p", { class: "mcps-hint" }, "Your agents keep these for themselves. Each still loads its own; added here, every agent gets it."),
      list,
      m("h4", { class: "mcps-h" }, "From a folder or git"),
      m("div", { class: "skl-from-row" }, input, m("button", { class: "ghost sm", type: "button", onclick: () => void (io.browse || browseFolder)(input, /** @type {any} */ (dirs), (w) => toast(w, "err")) }, "Browse…")),
      dirs,
      m("p", { class: "mcps-hint" }, "A folder stays where it is: Filament reads it there, so your edits show. A git address is copied into Filament; Update fetches it again."),
      error,
      m("div", { class: "mcps-sheet-foot" }, count, btn(m, "Cancel", "outline", () => d.close()), addBtn));
    const d = openDialog({ title: "Add skills", description: "Into your skills: a tag loads one when you need it, and its switch turns it on for chats that should always have it.", glyph: m("span", { class: "mcps-tile", "aria-hidden": "true", html: ICONS.wandSparkles }), body, wide: true });

    function paintCount() {
      const typed = String(input.value || "").trim();
      const n = picked.size;
      count.replaceChildren(n ? `${n} to add` : typed ? "" : "Tick the skills to add, or name a folder or a git address");
      addBtn.querySelector?.(".zc-btn-label")?.replaceChildren?.(n > 1 ? `Add ${n}` : "Add");
      if (n || typed) addBtn.removeAttribute("disabled");
      else addBtn.setAttribute("disabled", "");
    }

    /** @type {any[]} */
    let agents = [];
    try {
      agents = (await call(`/skills-found?place=${encodeURIComponent(shown)}`)).agents || [];
    } catch (e) {
      list.replaceChildren(m("p", { class: "mcps-failed" }, errText(e)));
    }
    /** @param {any} f */
    const foundRow = (f) => {
      const can = !f.added && !f.clash;
      const tick = can
        ? m("input", { type: "checkbox", class: "mrow-tick", "aria-label": `Add ${f.name}`, onchange: (/** @type {any} */ e) => { if (e.target.checked) picked.add(f.path); else picked.delete(f.path); paintCount(); } })
        : m("span", { class: "mcps-imp-gap", "aria-hidden": "true" });
      const note = f.added ? "In your skills already." : f.clash ? `Another skill is named ${f.clash}: this one would be left out.` : "";
      return m("div", { class: `mcps-row${can ? "" : " is-off"}`, "data-name": f.name },
        tick,
        m("div", { class: "mcps-text" },
          m("div", { class: "mcps-label" }, m("span", { class: "mcps-name" }, f.name)),
          f.description ? m("div", { class: "mcps-sub skl-desc", title: f.description }, f.description) : null,
          note ? m("div", { class: "mcps-sub" }, note) : null));
    };
    if (agents.length) {
      const groups = agents.filter((a) => a.skills.length);
      list.replaceChildren(...(groups.length ? groups.map((a) => {
        const free = a.skills.filter((/** @type {any} */ f) => !f.added && !f.clash);
        const rows = m("div", { class: "mcps-rows" }, ...a.skills.map(foundRow));
        const tickAll = free.length > 1 ? btn(m, "Tick all", "ghost", () => {
          for (const f of free) picked.add(f.path);
          for (const box of /** @type {any[]} */ (Array.from(/** @type {any} */ (rows).querySelectorAll?.("input.mrow-tick") || []))) box.checked = true;
          paintCount();
        }) : null;
        // The folders it keeps them in, from the home folder; never a synced copy's own folder.
        const folder = (a.where || []).join(" · ");
        return m("div", { class: "mcps-imp-app" },
          m("div", { class: "mcps-imp-head" }, m("span", { class: "mcps-name" }, a.label), m("span", { class: "mcps-sub" }, `${a.skills.length} · ${folder}`), m("span", { class: "lib-gap" }), tickAll),
          rows);
      }) : [m("p", { class: "mcps-quiet" }, "Claude Code, Codex and Cursor keep no skills on this computer.")]));
    }
    paintCount();

    async function add() {
      const typed = String(input.value || "").trim();
      addBtn.setAttribute("disabled", "");
      error.replaceChildren("");
      /** @type {string[]} */
      const added = [];
      /** @type {string[]} */
      const skipped = [];
      const take = (/** @type {any} */ r) => {
        added.push(...(r.added || []).map((/** @type {any} */ s) => s.name));
        skipped.push(...(r.skipped || []).map((/** @type {any} */ s) => `${s.name || s.path}: ${s.why}`));
      };
      try {
        // The place rides for where a folder came from (a project's own .claude/skills is Claude Code's); `on: false`
        // turns nothing on there.
        if (picked.size) take(await call("/skills", { method: "POST", body: { paths: [...picked], place: shown, on: false } }));
        if (typed) {
          const git = /^(https?:\/\/|ssh:\/\/|git@)/.test(typed) || /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(typed);
          take(await call("/skills", { method: "POST", body: git ? { git: typed } : { paths: [typed], place: shown, on: false } }));
        }
      } catch (e) {
        error.replaceChildren(errText(e));
        paintCount();
        if (!added.length) return;
      }
      d.close();
      // One toast: the harness keeps one at a time, so a second would take the first's place.
      const done = added.length ? `${added.length === 1 ? `${added[0]} is added: tag it as $${added[0]}` : `${added.length} skills are added: tag one with $ and its name`} when you need it.` : "";
      const left = skipped.length ? `Not added: ${skipped.join("; ")}` : "";
      if (done || left) toast([done, left].filter(Boolean).join(" "), left && !done ? "err" : "");
      found = null;
      await refresh();
    }
  }

  /**
   * New skill… (the Designer's of 10-27): a skill made in Filament — written on its page, given books there. It starts
   * on nowhere: an empty skill sits in no chat's list until it is turned on.
   */
  function openNew() {
    openNewSkill({ h: m, api: call, dialog: openDialog, toast }, (name) => go(routeFor("library", { page: "skills", scope: name })));
  }
}

/**
 * New skill…: a name and what it is for, made on nowhere. `made` is what follows once it is: the list opens its page,
 * Add to skill… picks it — one way to make a skill wherever it is asked for.
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, dialog?: typeof dialog, toast: (msg: string, kind?: string) => void }} o
 * @param {(name: string) => void} made
 */
export function openNewSkill(o, made) {
  const m = o.h || h;
  const call = o.api || api;
  const openDialog = o.dialog || dialog;
  const nameIn = /** @type {HTMLInputElement} */ (m("input", { class: "zc-input", type: "text", spellcheck: "false", placeholder: "release-checks", "aria-label": "Name", oninput: () => check() }));
  const forIn = /** @type {HTMLTextAreaElement} */ (m("textarea", { class: "zc-input mcps-note", rows: "3", "aria-label": "What it is for" }));
  const error = m("p", { class: "mcps-error", role: "alert" });
  const makeBtn = btn(m, "Make skill", "default", () => void make(), { disabled: true });
  const field = (/** @type {string} */ k, /** @type {HTMLElement} */ input, /** @type {string} */ hint) => m("div", { class: "mcps-field" }, m("span", { class: "mcps-k" }, k), m("div", { class: "mcps-v" }, input, m("span", { class: "mcps-hint" }, hint)));
  const body = m("div", { class: "mcps-sheet" },
    m("div", { class: "mcps-fields" },
      field("Name", nameIn, "How you tag it: $release-checks. Letters, digits, . _ and -."),
      field("What it is for", forIn, "Agents see this line wherever it is on, and use the skill when a request matches it — say what its books cover.")),
    error,
    m("div", { class: "mcps-sheet-foot" }, btn(m, "Cancel", "outline", () => d.close()), makeBtn));
  const d = openDialog({ title: "New skill", description: "Made in Filament: you write it here and give it books to look things up in.", glyph: m("span", { class: "mcps-tile", "aria-hidden": "true", html: ICONS.wandSparkles }), body });
  function check() {
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String(nameIn.value || "").trim())) makeBtn.removeAttribute("disabled");
    else makeBtn.setAttribute("disabled", "");
  }
  async function make() {
    const name = String(nameIn.value || "").trim();
    makeBtn.setAttribute("disabled", "");
    try {
      await call("/skills", { method: "POST", body: { make: name, description: String(forIn.value || "").trim() } });
    } catch (e) {
      error.replaceChildren(errText(e));
      check();
      return;
    }
    d.close();
    o.toast(`${name} is made. It is on nowhere: a message that tags it as $${name} has the agent load it.`);
    made(name);
  }
}

/**
 * A skill's page: where it came from, where it is on (Change…), what it costs a request, its files beside the one shown;
 * one made in Filament is written here, and carries its Books.
 * @param {HTMLElement} body
 * @param {string} name
 * @param {{ onToast?: (msg: string, kind?: string) => void, head?: (title: string, line: string) => void, acts?: HTMLElement | null, onCraft?: (skill: string) => void }} [cb]
 *   `onCraft`: Craft it in a chat… — the skill's crafter chat, opened (app/crafter-chats.js)
 * @param {SkillsIo} [io]
 */
export function renderSkillPage(body, name, cb = {}, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const openDialog = io.dialog || dialog;
  const confirm = io.confirm || confirmDialog;
  const go = io.go || ((/** @type {string} */ hash) => { location.hash = hash; });
  const toast = (/** @type {string} */ msg, /** @type {string} */ kind = "") => cb.onToast?.(msg, kind || undefined);
  /** @type {any} */
  let s = null;
  let shown = "SKILL.md";
  /** The Files list's folders opened. @type {Set<string>} */
  const opened = new Set();
  /** The books just added, lit a moment. @type {Set<string>} */
  let lit = new Set();
  const viewer = m("div", { class: "skl-view" });
  const fileList = m("div", { class: "skl-files", role: "list", "aria-label": "Files" });
  body.replaceChildren(m("p", { class: "mcps-quiet" }, "Reading the skill…"));
  void load();

  async function load() {
    try {
      s = await call(`/skills/${encodeURIComponent(name)}`);
    } catch (e) {
      body.replaceChildren(m("p", { class: "mcps-failed" }, errText(e)), btn(m, "Back to Skills", "outline", () => go(routeFor("library", { page: "skills" }))));
      return;
    }
    cb.head?.(s.name, s.description || "");
    fill(cb.acts,
      s.kind === "git" ? btn(m, "Update", "outline", () => void update(), { html: ICONS.refreshCw }) : null,
      s.kind !== "shipped" ? btn(m, "Remove…", "ghost", () => void remove(), { html: ICONS.trash2 }) : null);
    paint();
    await show(shown);
  }

  function paint() {
    const on = /** @type {any[]} */ (s.places || []).filter((p) => p.on);
    const where = on.length
      ? m("div", { class: "skl-where" }, m("span", { class: "skl-where-k" }, "Always on in"), m("span", {}, on.map((p) => p.label === "all chats" ? "All chats" : p.label).join(" · ")), m("span", { class: "lib-gap" }), btn(m, "Change…", "outline", () => void openPlaces()))
      : m("div", { class: "skl-where" }, m("span", {}, `Always on nowhere: tag it as $${s.name} in a message when you need it.`), m("span", { class: "lib-gap" }), btn(m, "Turn on for…", "default", () => void openPlaces()));
    paintFiles();
    // A made skill's foot would repeat its From line; the others say why there is no Edit.
    const foot = s.kind === "git" ? "Read-only here: it is Filament's copy of its repository." : s.kind === "shipped" ? "Comes with Filament: read-only." : s.kind === "made" ? "" : "Read-only here: change it in its folder.";
    fill(body,
      m("p", { class: "skl-from-line" }, fromLine(s)),
      s.there ? null : m("p", { class: "mcps-failed" }, `Its folder is gone (${s.path}): no chat gets it until it is back.`),
      where,
      m("p", { class: "mcps-hint" }, `Every request where it is on: about ${s.lineTokens} tokens; the rest loads only when it is used.`),
      s.kind === "made" ? booksEl() : null,
      m("div", { class: "skl-panes" }, fileList, viewer),
      foot ? m("p", { class: "mcps-hint" }, foot) : null);
  }

  /** The Files list: a folder of many files folded into one row until it is opened. */
  function paintFiles() {
    fill(fileList,
      m("div", { class: "skl-files-h" }, "Files"),
      ...filesShown(s.files || [], opened).map((f) => f.folded
        ? m("button", { class: "skl-file is-dir is-fold", type: "button", role: "listitem", title: `Show the ${f.folded} files of ${f.path}/`, onclick: () => { opened.add(f.path); paintFiles(); } }, m("span", { class: "skl-file-n" }, `${f.path.split("/").at(-1)}/`), m("span", { class: "skl-file-c" }, ` · ${f.folded}`))
        : f.dir
          ? m("div", { class: "skl-file is-dir", role: "listitem" }, `${f.path}/`)
          : m("button", { class: `skl-file${f.path === shown ? " on" : ""}`, type: "button", role: "listitem", title: f.path, onclick: () => void show(f.path) }, f.path.split("/").at(-1))),
      s.more ? m("div", { class: "skl-file is-dir" }, "…and more") : null);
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

  /** Books (the Designer's of 10-27): a made skill's PDFs, Markdown and text files, each a row; files dropped here open Add books…. */
  function booksEl() {
    const books = /** @type {any[]} */ (s.books || []);
    const parts = books.reduce((n, b) => n + b.parts.length, 0);
    const row = (/** @type {any} */ b) => {
      const warn = noTextLine(b);
      // A few blank pages are any book's; past NO_TEXT_LOUD of them it is said in the warning's colour.
      const loud = (b.noText?.length || 0) > Math.max(NO_TEXT_LOUD.pages, (b.pages || 0) * NO_TEXT_LOUD.share);
      return m("div", { class: `mcps-row${lit.has(b.id) ? " is-lit" : ""}`, "data-book": b.id },
        m("div", { class: "mcps-text" },
          m("div", { class: "mcps-label" }, m("button", { class: "skl-name", type: "button", title: "Its parts in references/INDEX.md", onclick: () => void showBook(b) }, b.name)),
          m("div", { class: "mcps-sub" }, bookLine(b)),
          warn ? m("div", { class: `mcps-sub${loud ? " is-warn" : ""}` }, warn) : null),
        m("span", { class: "mcps-ctl" }, m("button", { class: "mcps-x", type: "button", title: `Remove ${b.name}…`, "aria-label": `Remove ${b.name}…`, html: ICONS.trash2, onclick: () => void removeBook(b) })));
    };
    return dropOn(m("div", { class: "skl-sec skl-books skl-drop" },
      m("div", { class: "skl-sec-h" },
        m("span", { class: "mcps-h" }, "Books"),
        books.length ? m("span", { class: "mcps-sub" }, `${count(books.length, "book")} · ${count(parts, "part")}`) : null,
        m("span", { class: "lib-gap" }),
        cb.onCraft ? btn(m, "Craft it in a chat…", "outline", () => cb.onCraft?.(s.name), { html: ICONS.wandSparkles, title: "A chat of its own where an agent crafts this skill from its books and whatever else you give it, the web too — you watch every step and steer it. Its crafter chat opens again where it has one." }) : null,
        btn(m, "Add books…", "outline", () => void openAddBooks([]), { html: ICONS.plus })),
      books.length
        ? m("div", { class: "mcps-rows" }, ...books.map(row))
        : m("p", { class: "mcps-empty" }, "No books yet. Add a PDF, a Markdown or text file, or a folder of them — a manual, a standard, your notes. Each is split by its chapters or headings, and agents look up what they need in it, with the page."),
      books.length ? m("p", { class: "mcps-hint" }, "Agents search the parts by words and read only the passage they need, with its book, chapter and page. A book costs a request nothing until then.") : null), (files) => void openAddBooks(files));
  }

  /** A book's parts: the table of contents, at its heading. @param {any} b */
  async function showBook(b) {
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
    const addBtn = btn(m, "Add", "default", () => void add(), { disabled: true });
    const foot = m("div", { class: "mcps-sheet-foot" }, says, btn(m, "Cancel", "outline", () => d.close()), addBtn);
    const sheet = m("div", { class: "mcps-sheet skl-add" },
      s.readsPdf === false ? m("p", { class: "mcps-warn" }, "This computer has no pdftotext, so PDFs can't be added — Git for Windows ships it; elsewhere it comes with poppler. Markdown and text files can.") : null,
      box, fileInput,
      m("h4", { class: "mcps-h" }, "Or a file or folder on this computer"),
      m("div", { class: "skl-from-row" }, pathIn, m("button", { class: "ghost sm", type: "button", onclick: () => void (io.browse || browseFolder)(pathIn, /** @type {any} */ (dirs), (w) => toast(w, "err")) }, "Browse…")),
      dirs,
      m("p", { class: "mcps-hint" }, "A folder: each PDF in it becomes a book, and its Markdown and text files together one. Use this for files over 45 MB too."),
      m("p", { class: "mcps-hint" }, `Each is split by its chapters or headings — a PDF without them, every ${s.pagesPerPart || 20} pages — and Filament keeps a copy of it. A scanned PDF has no text: Filament does no OCR, so it can't be added.`),
      error, foot);
    const d = openDialog({ title: "Add books", description: `Into ${s.name} · agents look things up in them`, glyph: m("span", { class: "mcps-tile", "aria-hidden": "true", html: ICONS.bookOpen }), body: sheet, wide: true, onClose: () => { if (changed) void load(); } });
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
      addBtn.querySelector?.(".zc-btn-label")?.replaceChildren?.("Adding…");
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
        setTimeout(() => { lit = new Set(); for (const el of /** @type {any[]} */ (Array.from(/** @type {any} */ (body).querySelectorAll?.(".skl-books .is-lit") || []))) el.classList?.remove("is-lit"); }, 2400);
        return;
      }
      if (!results.length) {
        addBtn.querySelector?.(".zc-btn-label")?.replaceChildren?.("Add");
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

  /** One file in the viewer: Markdown drawn, another text as it is, one that is not text said. @param {string} path */
  async function show(path) {
    shown = path;
    for (const b of /** @type {any[]} */ (Array.from(/** @type {any} */ (body).querySelectorAll?.(".skl-file") || []))) b.classList?.toggle("on", b.getAttribute?.("title") === path);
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
    const edit = path === "SKILL.md" && s.kind === "made" && !s.cut ? btn(m, "Edit", "ghost", () => editSkill(), { html: ICONS.pencil }) : null;
    const md = /\.md$/i.test(path);
    viewer.replaceChildren(
      m("div", { class: "skl-view-h" }, m("span", {}, `${path} · ${sizeWords(size)}`), m("span", { class: "lib-gap" }), edit),
      ...(path === "SKILL.md" && s.cut ? [m("p", { class: "mcps-quiet" }, `It is longer than the page reads: its start is shown, and it is edited in its folder — ${s.path}`)] : []),
      md ? m("div", { class: "skl-md", html: mdDoc(path === "SKILL.md" ? bodyOf(text) : text, "skill") }) : m("pre", { class: "skl-pre" }, text));
  }

  /** A made skill's SKILL.md written in place: Save keeps it, Cancel leaves it. */
  function editSkill() {
    const area = /** @type {HTMLTextAreaElement} */ (m("textarea", { class: "zc-input skl-edit", rows: "22", spellcheck: "false", "aria-label": `${s.name}'s SKILL.md` }));
    area.value = String(s.text || "");
    const error = m("p", { class: "mcps-error", role: "alert" });
    viewer.replaceChildren(
      m("div", { class: "skl-view-h" }, m("span", {}, "SKILL.md"), m("span", { class: "lib-gap" }),
        btn(m, "Cancel", "outline", () => void show("SKILL.md")),
        btn(m, "Save", "default", async () => {
          try {
            await call(`/skills/${encodeURIComponent(s.name)}/file`, { method: "PUT", body: { path: "SKILL.md", text: area.value } });
            toast(`${s.name}'s SKILL.md is saved. Chats where it is on get it from their next message.`);
            await load();
          } catch (e) {
            error.replaceChildren(errText(e));
          }
        })),
      area, error);
  }

  async function update() {
    try {
      const r = await call(`/skills/${encodeURIComponent(s.name)}/update`, { method: "POST", body: {} });
      toast(updatedWords(s.name, r));
    } catch (e) {
      toast(errText(e), "err");
    }
    await load();
  }

  async function remove() {
    if (!(await confirm({ title: `Remove ${s.name} from Filament?`, description: `It goes off every chat. ${removeWords(s)}`, confirmLabel: "Remove", destructive: true }))) return;
    try {
      await call(`/skills/${encodeURIComponent(s.name)}`, { method: "DELETE" });
      toast(`${s.name} is removed from Filament.`);
      go(routeFor("library", { page: "skills" }));
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  /** Where it is on: All chats, each Space of yours and each project, a switch each. */
  async function openPlaces() {
    const rows = m("div", { class: "mcps-rows" }, m("p", { class: "mcps-quiet" }, "Reading the places…"));
    const d = openDialog({ title: `Where ${s.name} is on`, description: "A chat gets it where it is on, unless its project or the chat turns it off.", body: m("div", { class: "mcps-sheet" }, rows, m("div", { class: "mcps-sheet-foot" }, btn(m, "Done", "default", () => d.close()))), wide: false, onClose: () => void load() });
    /** @type {{ place: string, label: string }[]} */
    let places = [{ place: "all", label: "All chats" }];
    try {
      const [r, own] = await Promise.all([call("/memory/projects"), call("/spaces/own").catch(() => null)]);
      const known = (r?.projects || []).filter((/** @type {any} */ p) => !p.archived);
      const spaces = new Map((own?.spaces || []).map((/** @type {any} */ x) => [String(x.project), String(x.name)]));
      places = [...places, ...known.map((/** @type {any} */ p) => ({ place: `project:${p.id}`, label: spaces.get(String(p.id)) || String(p.name || p.cwd || p.id) }))];
    } catch {}
    const rowOf = async (/** @type {{ place: string, label: string }} */ p) => {
      const at = await call(`/skills/${encodeURIComponent(s.name)}/on?place=${encodeURIComponent(p.place)}`).catch(() => null);
      if (!at) return null;
      const el = m("div", { class: `mcps-row${at.on ? "" : " is-off"}` },
        m("div", { class: "mcps-text" }, m("span", { class: "mcps-name" }, p.label), !at.here && at.on && at.from ? m("span", { class: "mcps-sub" }, at.from === "all" ? "from all chats" : at.from === "filament" ? "from Filament" : "from its Space") : null),
        switchEl(m, !!at.on, `${s.name} for ${p.label}`, async () => {
          try {
            await call(`/skills/${encodeURIComponent(s.name)}/on`, { method: "POST", body: { place: p.place, on: !at.on } });
            toast(toastWords(s.name, !at.on, p.place === "all" ? "all chats" : p.label, Number(s.lineTokens) || 0));
            const fresh = await rowOf(p);
            if (fresh) el.replaceWith?.(fresh);
          } catch (e) {
            toast(errText(e), "err");
          }
        }));
      return el;
    };
    const els = (await Promise.all(places.map(rowOf))).filter(Boolean);
    rows.replaceChildren(.../** @type {HTMLElement[]} */ (els));
  }
}
