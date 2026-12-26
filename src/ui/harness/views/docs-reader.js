// @ts-check
// Filament's own documents read in the app (the owner's of 12-26; they were the old console's Docs): the guide first,
// each in the wide sheet a kept note is read in (note-reader.js), its headings down the side. What is typed over them
// leaves the sections that hold it. A document's link to another opens that one there. The server hands out the files
// of docs/ as they ship with this version (`/docs/<name>.md`).
import { h, setHtml } from "../../lib/dom.js";
import { headingLinks, mdDoc } from "../../lib/md.js";
import { sheet as openSheet } from "../lib/ui.js";
import { outlineOf } from "./note-reader.js";

/** The documents, the guide first. */
export const DOCS = Object.freeze([
  { file: "GUIDE.md", label: "Guide", about: "Everything Filament does, for anyone" },
  { file: "COMMANDS.md", label: "Commands", about: "Everything you can type into a chat" },
  { file: "CONTEXT.md", label: "Context", about: "How earlier turns reach the model" },
  { file: "memory-guide.md", label: "Memory", about: "What is learned, and how it is found again" },
  { file: "server.md", label: "On a server", about: "Filament on a machine with no screen" },
  { file: "PARAMETERS.md", label: "Every setting", about: "Each setting, its default and what it does" },
  { file: "ARCHITECTURE.md", label: "Architecture", about: "The map of the code" },
]);

/**
 * What an address names after `#docs:`: a document by its name, with a heading of it where one follows
 * (`COMMANDS:the-session-s-goal`), else a heading of the guide's. @param {string} words
 */
export function docNamed(words) {
  const [name, ...at] = words.split(":");
  const doc = DOCS.find((d) => d.file.toLowerCase() === `${name.toLowerCase()}.md`);
  return doc ? { file: doc.file, at: at.join(":") } : { at: words };
}

let readers = 0;
/** What was read already: a document is the version's, and changes with it alone. @type {Map<string, string>} */
const had = new Map();

/** A document's words with its links to its neighbours marked, for a press to open them here. @param {string} text */
const linked = (text) => text.replace(/\]\((?:\.\/)?([\w-]+\.md)(#[^)\s]*)?\)/g, (_, file, at) => `](#file:${file}${at || ""})`);

/**
 * The sections of a document that hold the words, by their headings' places in its outline: a heading's words, or the
 * text under it up to the next. @param {string} text @param {{ id: string, text: string }[]} outline @param {string} words
 * @returns {Set<string>}
 */
export function sectionsWith(text, outline, words) {
  const terms = words.toLowerCase().split(/\s+/).filter(Boolean);
  /** @type {string[][]} */
  const parts = [[]];
  let fenced = false;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    if (!fenced && /^#{1,3}\s+/.test(line)) parts.push([]);
    parts[parts.length - 1].push(line);
  }
  const found = new Set();
  outline.forEach((x, i) => {
    const own = (parts[i + 1] || []).join("\n").toLowerCase();
    if (terms.every((t) => own.includes(t))) found.add(x.id);
  });
  return found;
}

/**
 * @param {{ file?: string, at?: string }} [to]  the document, and a heading of it as a link names it
 * @param {{ mk?: typeof h, sheet?: (o: any) => { el: any, scroller: any, close: () => void }, read?: (file: string) => Promise<string> }} [io]
 */
export function openDocs(to = {}, io = {}) {
  const mk = io.mk || h;
  const read = io.read || (async (file) => {
    const r = await fetch(`/docs/${file}`);
    if (!r.ok) throw new Error(r.status === 404 ? "it is not among this version's documents" : `Filament answered ${r.status}`);
    return r.text();
  });
  const tabs = mk("div", { class: "dcs-tabs", role: "tablist", "aria-label": "Filament's documents" });
  const search = /** @type {HTMLInputElement} */ (mk("input", { class: "zc-input dcs-search", type: "search", placeholder: "Find in this document", "aria-label": "Find in this document", spellcheck: "false", oninput: () => outline() }));
  const nav = mk("nav", { class: "tg-rd-outline", "aria-label": "Outline" });
  const page = mk("div", { class: "tg-rd-doc skl-md" });
  const body = mk("div", { class: "tg-rd-body" }, mk("div", { class: "tg-rd has-outline" }, mk("div", { class: "dcs-side" }, search, nav), page));
  const s = (io.sheet || openSheet)({ label: "Filament's documents", head: mk("div", { class: "dcs-head" }, tabs), body, class: "tg-reader" });
  let file = "";
  let text = "";
  let prefix = "";
  /** @type {ReturnType<typeof outlineOf>} */
  let heads = [];
  let asks = 0;

  /** @param {string} id */
  const go = (id) => page.querySelector(`[id="${id.replace(/["\\]/g, "")}"]`)?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  function outline() {
    const words = search.value.trim();
    const kept = words ? sectionsWith(text, heads, words) : null;
    const shown = heads.filter((x) => !kept || kept.has(x.id));
    nav.replaceChildren(...(shown.length ? shown.map((x) => mk("button", { class: `tg-rd-go is-h${x.level}`, type: "button", title: x.text, onclick: () => go(x.id) }, x.text)) : [mk("p", { class: "tg-rd-more" }, words ? `Nothing here has “${words}”.` : "")]));
  }

  /** @param {string} name @param {string} [at] */
  async function open(name, at = "") {
    const mine = ++asks;
    file = name;
    tabs.replaceChildren(...DOCS.map((d) => mk("button", { class: "dcs-tab", type: "button", role: "tab", "aria-selected": String(d.file === file), title: d.about, onclick: () => void open(d.file) }, d.label)));
    page.replaceChildren(mk("p", { class: "tg-kept-wait" }, "Reading…"));
    try {
      const got = had.get(name) ?? (await read(name));
      had.set(name, got);
      if (mine !== asks) return;
      text = linked(got);
    } catch (/** @type {any} */ e) {
      if (mine !== asks) return;
      text = "";
      page.replaceChildren(mk("p", { class: "tg-card-text" }, `Not read: ${String(e?.message || e)}`));
    }
    prefix = `docs${++readers}`;
    heads = outlineOf(text, prefix);
    if (text) setHtml(page, mdDoc(text, prefix));
    search.value = "";
    outline();
    if (s.scroller) s.scroller.scrollTop = 0;
    if (at) go(`${prefix}-${at.replace(/^\d+-/, "").replace(/[^a-z0-9-]/g, "")}`);
  }
  // A link to a neighbour opens it here; one to a heading of its own goes there.
  page.addEventListener("click", (/** @type {any} */ e) => {
    const to = /:file:([\w-]+\.md)(?:#(.*))?$/.exec(e.target?.closest?.("a[data-doc-link]")?.getAttribute("href") || "");
    if (!to) return;
    e.preventDefault();
    e.stopImmediatePropagation?.();
    void open(to[1], to[2] || "");
  });
  headingLinks(page, go);
  const landed = open(to.file || DOCS[0].file, to.at || "");
  return { close: s.close, landed };
}
