// @ts-check
// Library › Plugins & Connectors › Get plugins (Product's Library redesign of 12-10, mock 20): where plugins come from in a
// column on the left — On this computer (what Claude Code, Claude Desktop and Codex have installed for themselves), each
// marketplace Claude Code uses, Anthropic's directory, Codex's, and yours, each with how many it lists or why it can't be
// read; ⋯ on one of yours refreshes or removes it; Add a marketplace… is the column's last line — and the source picked on
// the right: searched, a card per plugin with what it brings (the server's `brings`, connector-catalogue.js) — a
// repository's looked at in the background, its chips put in place as they come —, Installed and Open for one you have,
// else the apps that have it and Add…, which opens the install sheet and installs nothing on the press; Show 30 more. A
// marketplace that can't be read says why, in its own words, where its plugins would be. What is found is read once,
// when the page first asks (`found`), and shared with the Plugins tab's On this computer card (`addable`).
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { ICONS } from "../lib/icons.js";
import { button, confirmDialog, menu } from "../lib/ui.js";
import { tileLetters } from "../lib/connector-pick.js";
import { countChips } from "./plugin-sheet.js";

/** How many of a source's plugins a page shows at once. */
export const PAGE = 30;
/** A card's line while its repository is looked at for what it brings. */
export const BRINGS_READ = "Reading what it brings…";
/** How long the page waits before it asks again for the cards still read. */
export const FILL_MS = 3000;
/** The source that is what the apps on this computer have. */
export const LOCAL = "local";

/**
 * A source in the column: its id (`local`, `directory`, or a marketplace's), its name and the line under it, how many
 * plugins it lists (null where it can't be read), why it can't be read in words, whether it is yours (⋯), its icon, and
 * where it comes from (its name's hover); `fix`, an address that adds it where Filament can't read it as it is.
 * @typedef {{ id: string, name: string, sub: string, count: number | null, error: string, mine: boolean, icon: string, origin: string, fix: string }} Source
 */

/** A name's plural, plainly. @param {number} n @param {string} one */
const count = (n, one) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;
/** "a, b and c". @param {string[]} list */
const joinAnd = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
/** A refusal's words. @param {any} e */
const errText = (e) => String(e?.message || e);
/** A part of a sentence made one: its first letter up, a full stop where it ends without one. @param {string} s */
const sentence = (s) => {
  const t = String(s || "").trim();
  return t ? `${t[0].toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? "" : "."}` : "";
};
/** A day as a line says it: "Nov 30". @param {string} iso */
const dayOf = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
/** An installed plugin's marketplace, from its id. @param {string} id */
const marketOfId = (id) => String(id).split("@").slice(1).join("@");
/** The apps whose plugins On this computer shows. */
const LOCAL_APPS = "Claude Code, Claude Desktop and Codex";
/** How many Get plugins were drawn, so each one's ids are its own. */
let drawnPages = 0;

/**
 * The plugins the apps on this computer have, each once (Claude Code's and Claude Desktop's, then Codex's on there), with
 * the app that has it.
 * @param {any} f  what `/plugins/sources` answered
 * @returns {any[]}
 */
export function localOf(f) {
  const all = [
    ...(f?.claude?.installed || []).map((/** @type {any} */ p) => ({ ...p, app: p.from === "claude-desktop" ? "Claude Desktop" : "Claude Code" })),
    ...(f?.codex?.installed || []).filter((/** @type {any} */ p) => p.enabled !== false).map((/** @type {any} */ p) => ({ ...p, app: "Codex" })),
  ];
  const seen = new Set();
  return all.filter((p) => {
    const k = `${p.name}@${p.marketplace}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * What the Plugins tab's On this computer card says (mock 19): the plugins the apps here have that you could add — not
 * installed here, with a marketplace here to add them from —, the first three by name; "" for none.
 * @param {any} f
 */
export function addableWords(f) {
  const can = localOf(f).filter((p) => p.addFrom && !p.installed);
  if (!can.length) return "";
  const apps = [...new Set(can.map((p) => String(p.app)))];
  const names = can.slice(0, 3).map((p) => String(p.title || p.name));
  const named = can.length > 3 ? [...names, `${can.length - 3} more`] : names;
  return `${joinAnd(apps)} ${apps.length > 1 ? "have" : "has"} ${count(can.length, "plugin")} you could add here: ${joinAnd(named)}.`;
}

/**
 * The column's sources, in order: On this computer, Claude Code's marketplaces, Anthropic's directory where Claude Code
 * keeps its copy, Codex's, then yours.
 * @param {any} f  what `/plugins/sources` answered
 * @returns {Source[]}
 */
export function sourcesOf(f) {
  /** @param {any[]} list @param {string} app */
  const apps = (list, app) =>
    list.map((m) => ({
      id: String(m.id),
      name: `${app} · ${m.title || m.name}`,
      sub: m.error ? "can't be read" : `${list.length === 1 ? "the" : "a"} marketplace ${app} uses`,
      count: m.error ? null : Number(m.count) || 0,
      error: m.error ? sentence(m.error) : "",
      mine: false,
      icon: "package",
      origin: String(m.origin || ""),
      // Codex keeps a marketplace by its address where Filament does not read it: added here by that address, it is.
      fix: m.error && app === "Codex" && m.origin ? String(m.origin) : "",
    }));
  const dir = f?.directory || {};
  return [
    { id: LOCAL, name: "On this computer", sub: "what your other apps have", count: localOf(f).length, error: "", mine: false, icon: "monitor", origin: "", fix: "" },
    ...apps(f?.claude?.marketplaces || [], "Claude Code"),
    ...(dir.there
      ? [{ id: "directory", name: "Anthropic's directory", sub: dir.error ? "can't be read" : "plugins reviewed by Anthropic", count: dir.error ? null : Number(dir.count) || 0, error: dir.error ? sentence(dir.error) : "", mine: false, icon: "globe", origin: "", fix: "" }]
      : []),
    ...apps(f?.codex?.marketplaces || [], "Codex"),
    ...(f?.added || []).map((/** @type {any} */ m) => ({
      id: String(m.id),
      name: String(m.title || m.name),
      sub: m.error ? "can't be read" : `yours${dayOf(m.updated) ? ` · updated ${dayOf(m.updated)}` : ""}`,
      count: m.error ? null : Number(m.count) || 0,
      error: m.error ? sentence(m.error) : "",
      mine: true,
      icon: "package",
      origin: String(m.origin || ""),
      fix: "",
    })),
  ];
}

/**
 * Get plugins, drawn into `el`.
 * @param {HTMLElement} el
 * @param {{ open: (o: { from?: string, name?: string, id?: string }) => void, onToast?: (msg: string, kind?: string) => void, onFound?: (f: any) => void }} o
 *   `open`: a plugin's sheet, to install (`from`, `name`) or installed (`id`); `onFound`: hears what was found each time
 *   it is read (the Plugins tab's On this computer card)
 * @returns {{ show: () => void, pick: (id: string) => void, found: () => Promise<any>, refresh: () => void }}
 *   `show`: drawn the first time it is shown; `pick`: a source shown; `found`: what was found, read once; `refresh`:
 *   read again where it was read (a plugin installed or uninstalled)
 */
export function renderGetPlugins(el, o) {
  const toast = o.onToast || (() => {});
  const column = h("nav", { class: "gp-sources", "aria-label": "Where plugins come from" });
  const main = h("div", { class: "gp-main" });
  el.replaceChildren(h("div", { class: "gp" }, column, main));
  /** @type {any} */
  let f = null;
  /** @type {Promise<any> | null} */
  let reading = null;
  /** The source shown; "" until it is first drawn. */
  let picked = "";
  let drawn = false;
  /** The newest page asked for: an answer to an older one is dropped. */
  let ask = 0;
  /**
   * The right pane's draws, counted, and the search typed into the one drawn last: a pane drawn over — another source
   * picked — reads nothing more, its search's wait let go (the review of 12-10: one typed into, then left within its
   * wait, read for itself and dropped the first page of the source picked).
   */
  let draws = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let typing;
  /** A new draw of the right pane: the last one's search let go. → its number. */
  const newDraw = () => {
    clearTimeout(typing);
    return ++draws;
  };
  let adding = false;
  /** The source whose plugins are shown, what its search holds and how many of them are shown: a draw again keeps them. */
  let shown = { id: "", q: "", n: 0 };

  /** What was found, read once; `again`, read anew. @param {boolean} [again] */
  function found(again = false) {
    if (reading && !again) return reading;
    const now = api("/plugins/sources").then((got) => {
      if (reading === now) {
        f = got;
        o.onFound?.(got);
      }
      return got;
    });
    // A failed read is read again on the next ask.
    now.catch(() => { if (reading === now) reading = null; });
    reading = now;
    return now;
  }

  /** The source to show: the one asked for where it is there, else the first marketplace that can be read, else On this computer. @param {string} want */
  const choose = (want) => {
    const all = sourcesOf(f);
    return all.find((s) => s.id === want)?.id || all.find((s) => s.id !== LOCAL && !s.error)?.id || LOCAL;
  };

  /**
   * Read again and drawn, the source `want` shown, else the one shown once it is read — one picked meanwhile stays (the
   * review of 12-10: the one shown as the read began was put back over it) —, where it is still there.
   * @param {string} [want]
   */
  async function reread(want) {
    try {
      await found(true);
    } catch (e) {
      newDraw();
      main.replaceChildren(h("p", { class: "spc-missing" }, errText(e)));
      return;
    }
    picked = choose(want ?? picked);
    paintColumn();
    paintMain();
  }

  function show() {
    if (drawn) return;
    drawn = true;
    main.replaceChildren(h("p", { class: "plg-quiet" }, "Looking on this computer…"));
    found().then(() => {
      picked = choose(picked);
      paintColumn();
      paintMain();
    }, (e) => {
      // Shown again, it is read again.
      drawn = false;
      newDraw();
      main.replaceChildren(h("p", { class: "spc-missing" }, errText(e)));
    });
  }

  /** @param {string} id */
  function pick(id) {
    picked = id;
    if (!f) return show();
    picked = choose(id);
    paintColumn();
    paintMain();
  }

  // ---- the column ---------------------------------------------------------------------------------------------------

  // What it takes, said under the field: a placeholder that long is cut off at the column's width.
  const hintId = `gp-add-hint-${++drawnPages}`;
  const addHint = h("p", { class: "plg-quiet", id: hintId }, "A GitHub owner/repo, a git or marketplace.json address, or a folder on this computer.");
  const addInput = /** @type {HTMLInputElement} */ (h("input", { class: "zc-input gp-add-input", type: "text", placeholder: "owner/repo", spellcheck: "false", "aria-label": "The marketplace to add", "aria-describedby": hintId }));
  const addErr = h("p", { class: "spc-missing gp-add-err", role: "alert", hidden: "" });
  const addGo = button({ label: "Add marketplace", size: "sm", writes: true, onClick: () => void addMarket() });
  const addForm = h("div", { class: "gp-add-form", hidden: "" }, addInput, addHint, addGo, addErr);
  addInput.addEventListener("keydown", (/** @type {any} */ e) => { if (e.key === "Enter") void addMarket(); });
  /** Add a marketplace…'s form, opened or closed; opened with an address in it. @param {boolean} on @param {string} [text] */
  const toggleAdd = (on, text) => {
    addForm.toggleAttribute("hidden", !on);
    if (text != null) addInput.value = text;
    if (on) addInput.focus?.();
  };
  async function addMarket() {
    const source = addInput.value.trim();
    if (!source) return addInput.focus?.();
    if (adding) return;
    adding = true;
    addGo.setAttribute("disabled", "");
    addErr.toggleAttribute("hidden", true);
    try {
      const r = await api("/plugins/marketplaces", { method: "POST", body: { source } });
      toast(`${r?.marketplace?.title || "The marketplace"} is added.`);
      addInput.value = "";
      toggleAdd(false);
      await reread(String(r?.marketplace?.id || ""));
      // The form it was typed in is closed: the focus goes to the marketplace added, shown (the review of 12-10).
      /** @type {any} */ ([...column.querySelectorAll(".gp-src")].find((b) => b.getAttribute("data-src") === picked))?.focus?.();
    } catch (e) {
      addErr.textContent = errText(e);
      addErr.toggleAttribute("hidden", false);
    } finally {
      adding = false;
      addGo.removeAttribute("disabled");
    }
  }

  /** A marketplace of yours read again from where it comes from. @param {Source} s */
  async function refreshMarket(s) {
    try {
      await api(`/plugins/marketplaces/${encodeURIComponent(s.id)}/refresh`, { method: "POST", body: {} });
      toast(`${s.name} is up to date.`);
      await reread(s.id);
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  /** A marketplace of yours removed: Filament's copy of its list goes, the plugins installed from it stay. @param {Source} s */
  async function removeMarket(s) {
    if (!(await confirmDialog({ title: `Remove ${s.name}?`, description: "Filament's copy of its list goes. Plugins installed from it stay installed.", confirmLabel: "Remove", destructive: true }))) return;
    try {
      await api(`/plugins/marketplaces/${encodeURIComponent(s.id)}`, { method: "DELETE" });
      toast(`${s.name} is removed.`);
      // Gone from what is found, it is shown no more: the first that can be read is, where it was shown.
      await reread();
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  function paintColumn() {
    /** The sources' buttons made in this draw. @type {HTMLElement[]} */
    const made = [];
    /** @param {Source} s */
    const row = (s) => {
      const b = h("button", {
        class: `gp-src${s.id === picked ? " on" : ""}${s.error ? " is-bad" : ""}`, type: "button", "data-src": s.id,
        ...(s.id === picked ? { "aria-current": "true" } : {}),
        ...(s.origin ? { title: s.origin } : {}),
        onclick: () => pick(s.id),
      },
        h("span", { class: "gp-src-ic", "aria-hidden": "true", html: ICONS[s.icon] || "" }),
        h("span", { class: "gp-src-name" }, s.name, h("small", {}, s.sub)),
        ...(s.count != null ? [h("span", { class: "gp-src-n" }, s.count.toLocaleString("en-US"))] : []));
      made.push(b);
      if (!s.mine) return b;
      const more = button({
        icon: "ellipsis", size: "icon-sm", variant: "ghost", title: `More for ${s.name}`, class: "gp-src-more",
        onClick: () => menu([
          { label: "Refresh its list", icon: "refreshCw", writes: true, onClick: () => void refreshMarket(s) },
          { type: "separator" },
          { label: "Remove…", icon: "trash2", variant: "destructive", writes: true, onClick: () => void removeMarket(s) },
        ], { anchor: more, align: "end" }),
      });
      return h("div", { class: "gp-src-mine" }, b, more);
    };
    // The column drawn anew keeps the focus where it was: on the source pressed, or in the field to add one.
    const had = /** @type {any} */ (globalThis.document?.activeElement);
    const was = had && had !== addInput ? String(had.getAttribute?.("data-src") || "") : "";
    const inField = !!had && had === addInput;
    const rows = sourcesOf(f).map(row);
    const addRow = h("button", { class: "gp-src gp-src-add", type: "button", "data-src": "add-marketplace", "data-writes": "", "aria-expanded": addForm.hasAttribute("hidden") ? "false" : "true", onclick: () => { toggleAdd(addForm.hasAttribute("hidden")); paintColumn(); } },
      h("span", { class: "gp-src-ic", "aria-hidden": "true", html: ICONS.plus }),
      h("span", { class: "gp-src-name" }, "Add a marketplace…"));
    column.replaceChildren(h("div", { class: "gp-label" }, "Where from"), ...rows, addRow, addForm);
    if (inField) addInput.focus?.();
    else if (was) /** @type {any} */ ([...made, addRow].find((x) => x.getAttribute("data-src") === was))?.focus?.();
  }

  // ---- the source shown ---------------------------------------------------------------------------------------------

  /**
   * What a card says it brings: its chips where that is known; while its repository is looked at, a quiet line in their
   * place; else nothing.
   * @param {any} brings @param {boolean} [reading]
   */
  const bringsOf = (brings, reading = false) =>
    brings ? h("div", { class: "plg-brings" }, ...countChips(brings, null).map((x) => h("span", { class: "plg-brings-chip" }, x)))
      : reading ? h("div", { class: "plg-brings is-reading" }, BRINGS_READ)
        : null;
  /**
   * A plugin's card (mock 20): its tile, name and version, its words two lines at most, what it brings where known, and
   * its foot.
   * @param {{ key: string, title: string, version: string, desc: string, where?: string, brings: any, reading?: boolean, foot: any[], dim?: boolean }} c
   */
  const card = (c) =>
    h("div", { class: `gp-card${c.dim ? " is-dim" : ""}`, "data-name": c.key },
      h("div", { class: "gp-card-h" },
        h("span", { class: "plg-tile", "aria-hidden": "true" }, tileLetters(c.title)),
        h("div", { class: "gp-card-t", ...(c.where ? { title: `From ${c.where}` } : {}) }, h("b", {}, c.title), ...(c.version ? [h("small", {}, c.version)] : []))),
      ...(c.desc ? [h("p", { class: "gp-card-desc", title: c.desc }, c.desc)] : []),
      bringsOf(c.brings, c.reading),
      h("div", { class: "gp-card-foot" }, ...c.foot));
  /** The foot of a plugin installed here: Installed, the marketplace it came from on hover, and Open its sheet. @param {string} id */
  const installedFoot = (id) => [
    h("span", { class: "gp-chip is-on", title: `Installed from ${marketOfId(id)}` }, h("span", { class: "gp-chip-ic", "aria-hidden": "true", html: ICONS.check }), "Installed"),
    button({ label: "Open", size: "sm", variant: "outline", class: "gp-go", onClick: () => o.open({ id }) }),
  ];
  /** Add…: the install sheet, which installs nothing on the press. @param {{ from: string, name: string }} at */
  const addButton = (at) => button({ label: "Add…", size: "sm", variant: "outline", class: "gp-go", writes: true, onClick: () => o.open(at) });
  /** The apps here that have it. @param {string[]} apps */
  const appChips = (apps) => apps.map((a) => h("span", { class: "gp-chip" }, `In ${a}`));

  function paintMain() {
    const s = sourcesOf(f).find((x) => x.id === picked);
    if (!s) return;
    if (s.id === LOCAL) return paintLocal();
    const here = newDraw();
    const head = h("div", { class: "gp-head" }, h("div", { class: "gp-head-t" }, h("b", {}, s.name), ...(s.count != null ? [h("span", { class: "gp-head-n" }, count(s.count, "plugin"))] : [])));
    if (s.error) {
      main.replaceChildren(head, h("div", { class: "gp-bad" },
        h("p", { class: "gp-bad-h" }, "Filament can't read this marketplace."),
        h("p", { class: "spc-missing" }, s.error),
        ...(s.mine || s.fix
          ? [h("div", { class: "gp-bad-acts" },
              ...(s.fix ? [button({ label: "Add it by its address…", size: "sm", writes: true, onClick: () => { toggleAdd(true, s.fix); paintColumn(); } })] : []),
              ...(s.mine
                ? [
                    button({ label: "Refresh its list", size: "sm", variant: "outline", writes: true, onClick: () => void refreshMarket(s) }),
                    button({ label: "Remove…", size: "sm", variant: "outline", writes: true, onClick: () => void removeMarket(s) }),
                  ]
                : []))]
          : [])));
      return;
    }
    // Drawn again on the source it showed (a plugin installed from one of its cards): its search and as many cards.
    const again = shown.id === s.id;
    const q = /** @type {HTMLInputElement} */ (h("input", { class: "zc-input gp-q", type: "search", placeholder: `Search ${count(s.count || 0, "plugin")} by name or words`, spellcheck: "false", "aria-label": `Search ${s.name}` }));
    q.value = again ? shown.q : "";
    const cards = h("div", { class: "gp-cards" });
    const more = button({ label: `Show ${PAGE} more`, variant: "outline", size: "sm", onClick: () => void read(true) });
    const many = h("span", { class: "gp-shown" });
    const foot = h("div", { class: "gp-foot", hidden: "" }, more, many);
    let offset = 0;
    /** The search the cards shown were read for. */
    let shownQ = "";
    /** The cards shown whose repository is still looked at, by name. @type {Set<string>} */
    const stillRead = new Set();
    let filling = false;
    /** The page asked for again, in a while, while cards it shows are still read: see `fill`. */
    const fillSoon = () => {
      if (filling || !stillRead.size) return;
      filling = true;
      setTimeout(() => void fill(), FILL_MS);
    };
    /**
     * The cards shown asked for again and each one's chips put in place as its look comes in — nothing else drawn again,
     * so the focus and the scroll stay where they are —, while any is still read and this pane is shown. A read that
     * fails stops it, as the connectors' picker's does: the next read of the page arms it again.
     */
    const fill = async () => {
      filling = false;
      if (here !== draws || !cards.isConnected || !stillRead.size) return;
      const asked = ask;
      let r;
      try {
        r = await api(`/plugins/entries?id=${encodeURIComponent(s.id)}&q=${encodeURIComponent(shownQ)}&limit=${Math.max(PAGE, offset)}&offset=0`);
      } catch {
        return;
      }
      if (here !== draws) return;
      // A read began meanwhile (a search, Show 30 more): the cards may be others than those asked for, so asked again.
      if (asked !== ask) return fillSoon();
      const shownNow = new Map([...cards.children].map((c) => [String(c.getAttribute("data-name") || ""), c]));
      const answered = new Map((r?.plugins || []).map((/** @type {any} */ p) => [String(p.name), p]));
      for (const name of [...stillRead]) {
        const el = shownNow.get(name);
        const p = answered.get(name);
        if (el && p?.reading) continue;
        // In, failed, or no longer listed where it was (its marketplace moved): settled either way, its card says what
        // is known.
        stillRead.delete(name);
        if (!el) continue;
        const was = [...el.children].find((k) => k.classList.contains("plg-brings"));
        const now = bringsOf(p?.brings || null);
        if (was && now) was.replaceWith(now);
        else if (was) was.remove();
        else if (now) el.insertBefore(now, el.lastElementChild);
      }
      fillSoon();
    };
    /** A page of it, the first or the next; the first as many as `size`, a page at least. @param {boolean} [next] @param {number} [size] */
    const read = async (next = false, size = PAGE) => {
      if (here !== draws) return;
      const mine = ++ask;
      if (!next) offset = 0;
      try {
        const r = await api(`/plugins/entries?id=${encodeURIComponent(s.id)}&q=${encodeURIComponent(q.value.trim())}&limit=${Math.max(PAGE, size)}&offset=${offset}`);
        if (mine !== ask || here !== draws) return;
        if (!next) stillRead.clear();
        const got = (r?.plugins || []).map((/** @type {any} */ p) => {
          if (p.reading) stillRead.add(String(p.name));
          return card({
            key: String(p.name),
            title: String(p.title || p.name),
            version: String(p.version || ""),
            desc: String(p.description || p.summary || ""),
            where: String(p.where || ""),
            brings: p.brings || null,
            reading: !!p.reading,
            foot: p.installed ? installedFoot(String(p.installed)) : [...appChips(p.installedIn || []), addButton({ from: s.id, name: String(p.name) })],
          });
        });
        if (next) cards.append(...got);
        else cards.replaceChildren(...(got.length ? got : [h("p", { class: "plg-quiet" }, q.value.trim() ? "Nothing here matches that." : "It lists no plugin.")]));
        offset += got.length;
        shownQ = q.value.trim();
        shown = { id: s.id, q: q.value, n: offset };
        const total = Number(r?.total || 0);
        // Show 30 more while there are more, with how many of them are shown.
        foot.toggleAttribute("hidden", offset >= total);
        many.textContent = `${offset.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`;
        fillSoon();
      } catch (e) {
        if (mine !== ask || here !== draws) return;
        stillRead.clear();
        cards.replaceChildren(h("p", { class: "spc-missing" }, errText(e)));
      }
    };
    q.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => void read(), 250); });
    head.append(h("label", { class: "gp-search" }, h("span", { class: "gp-search-ic", "aria-hidden": "true", html: ICONS.search }), q));
    main.replaceChildren(head, cards, foot);
    void read(false, again ? shown.n : PAGE);
  }

  /** With no marketplace on this computer: Anthropic's, the one Claude Code uses, added in one press. */
  async function addAnthropic() {
    try {
      const r = await api("/plugins/connectors/anthropic", { method: "POST", body: {} });
      toast(`${r?.marketplace?.title || "Anthropic's marketplace"} is added.`);
      await reread(String(r?.marketplace?.id || ""));
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  /** On this computer: a card for each plugin the apps here have, Add… where its marketplace is here too. */
  function paintLocal() {
    newDraw();
    const list = localOf(f);
    const errors = [f?.claude?.error, f?.codex?.error, f?.directory?.error].filter(Boolean).map(String);
    // Nothing to browse yet: where plugins come from, said, and the marketplace Claude Code uses a press away.
    const bare = sourcesOf(f).length === 1;
    main.replaceChildren(
      ...(bare
        ? [h("div", { class: "gp-bad gp-none" },
            h("p", { class: "gp-bad-h" }, "No marketplace is on this computer yet."),
            h("p", { class: "plg-quiet" }, "Plugins come from marketplaces: add Anthropic's, the one Claude Code uses, or another one with Add a marketplace in the list."),
            h("div", { class: "gp-bad-acts" }, button({ label: "Add Anthropic's marketplace", size: "sm", writes: true, onClick: () => void addAnthropic() })))]
        : []),
      h("div", { class: "gp-head" }, h("div", { class: "gp-head-t" }, h("b", {}, "On this computer"), h("span", { class: "gp-head-n" }, `plugins ${LOCAL_APPS} have installed for themselves`))),
      list.length
        ? h("div", { class: "gp-cards" }, ...list.map((p) => {
            const title = String(p.title || p.name);
            const own = { key: String(p.name), title, version: String(p.version || ""), desc: String(p.description || ""), brings: p.brings || null };
            if (p.installed) return card({ ...own, foot: installedFoot(String(p.installed)) });
            if (p.addFrom) return card({ ...own, foot: [...appChips([p.app]), addButton({ from: String(p.addFrom), name: String(p.name) })] });
            // Its marketplace is not here: nothing to install it from.
            return card({ key: String(p.name), title, version: String(p.app), desc: "Its marketplace is not on this computer, so Filament has nowhere to add it from.", brings: null, dim: true, foot: [button({ label: "Add…", size: "sm", variant: "outline", class: "gp-go", disabled: true })] });
          }))
        : h("p", { class: "plg-quiet" }, `${LOCAL_APPS} have no plugins installed on this computer.`),
      ...errors.map((e) => h("p", { class: "spc-missing gp-local-err" }, sentence(e))));
  }

  /** Read again where it was read: what was found, and the source shown. */
  function refresh() {
    if (!reading) return;
    if (drawn) void reread();
    else void found(true).catch(() => {});
  }

  return { show, pick, found: () => found(), refresh };
}
