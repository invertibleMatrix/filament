// @ts-check
// Show for (the owner's call 2 of 12-10, Library redesign 02, 03, 10, 11, 19): which place a Library list shows, All
// chats, a Space of yours or a project, picked from one menu. It is a view: the list says what that place's chats get,
// and a change lands where the Where popover names it (lib/where.js), never where this picker stands; the old Applies to
// wrote where it pointed and read as a filter. A strip under the toolbar says what the shown place gets, what was changed
// for it, and the way back to All chats. Applies to (lib/applies-to.js) stays for New chats, which writes where it
// points; both read the places with `placesFrom`. Built with an injected `h`, `api` and menu, so it runs on the fake DOM.
import { h } from "../../lib/dom.js";
import { api } from "./api.js";
import { ICONS } from "./icons.js";
import { menu } from "./ui.js";

/**
 * A place Show for lists: a Space of yours (`space`) with how many projects it shows, or a project with the Space it is
 * in (`in`, the Space's id).
 * @typedef {{ id: string, name: string, space?: boolean, shows?: number, in?: string }} ShownPlace
 */

/**
 * The places a page picks from, out of `/memory/projects` and `/spaces/own`: your Spaces (each a project of yours, with
 * the projects it shows that are not archived), then the other projects not archived, each with the Space that shows it.
 * @param {any} projects  `/memory/projects`'s answer @param {any} own  `/spaces/own`'s, or null where Filament keeps none
 * @returns {{ spaces: ShownPlace[], projects: ShownPlace[] }}
 */
export function placesFrom(projects, own) {
  const known = new Set((projects?.projects || []).filter((/** @type {any} */ p) => !p.archived).map((/** @type {any} */ p) => String(p.id)));
  const spaces = (Array.isArray(own?.spaces) ? own.spaces : [])
    .filter((/** @type {any} */ s) => s && known.has(String(s.project)))
    .map((/** @type {any} */ s) => ({ id: String(s.project), name: String(s.name || s.project), space: true, shows: (s.shows || []).filter((/** @type {any} */ p) => known.has(String(p))).length, showing: (s.shows || []).map(String) }));
  const isSpace = new Set(spaces.map((/** @type {any} */ s) => s.id));
  /** @type {Map<string, string>} */
  const inSpace = new Map();
  for (const s of spaces) for (const p of s.showing) if (!inSpace.has(p)) inSpace.set(p, s.id);
  return {
    spaces: spaces.map(({ showing: _s, ...s }) => s),
    projects: (projects?.projects || [])
      .filter((/** @type {any} */ p) => known.has(String(p.id)) && !isSpace.has(String(p.id)))
      .map((/** @type {any} */ p) => ({ id: String(p.id), name: String(p.name || p.cwd || p.id), ...(inSpace.has(String(p.id)) ? { in: String(inSpace.get(String(p.id))) } : {}) })),
  };
}

/**
 * The strip's words: what the shown place's chats get, and from where.
 * @param {string} gets  what a chat gets, in the page's words ("what's always on", "your connectors")
 * @param {ShownPlace} p @param {ShownPlace | null} space  the Space a project is in
 */
export function stripWords(gets, p, space) {
  if (p.space) return `gets ${gets} for All chats, plus the changes made for it${p.shows ? `; its ${p.shows} project${p.shows === 1 ? " starts" : "s start"} from what it gets` : ""}.`;
  return `gets ${gets} for All chats${space ? ` and for its Space, ${space.name}` : ""}, plus the changes made for it.`;
}

/**
 * What was changed for the place shown, in the strip's quiet words: each skill and plugin whose own word there turns it
 * on or off, for Library › Skills and Library › Plugins alike. @param {{ name: string, on: boolean, plugin?: boolean }[]} changes
 */
export function changeWords(changes) {
  const n = changes.length;
  if (!n) return "Nothing is changed for it yet.";
  const changed = `${n} change${n === 1 ? "" : "s"}`;
  const named = (/** @type {{ name: string, plugin?: boolean }} */ c) => (c.plugin ? c.name : `$${c.name}`);
  if (n <= 2) return `${changed}: ${changes.map((c) => `${named(c)} is ${c.on ? (c.plugin ? "on" : "always on") : "off"} here`).join(", ")}.`;
  return `${changed}: ${changes.slice(0, 2).map(named).join(", ")} and ${n - 2} more are set here.`;
}

/**
 * Show for ▾ and its strip. The page puts `el` in its toolbar and `strip` under it, hears each pick, and says what was
 * changed for the shown place with `say` (the strip's quiet words, and its own buttons: Undo <place>'s changes…).
 * @param {{ onPick: (place: string, picked: ShownPlace | null) => void, gets: string, onToast?: (msg: string, kind?: string) => void }} o
 *   `onPick` hears "all", or `project:<id>` with the Space or project, at the start and on every pick
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, menu?: typeof menu }} [io]
 */
export function showFor(o, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const openMenu = io.menu || menu;
  /** @type {ShownPlace[]} */
  let spaces = [];
  /** @type {ShownPlace[]} */
  let projects = [];
  let read = false;
  /** @type {ShownPlace | null} */
  let picked = null;
  const btn = m("button", { class: "lib-lens-btn", type: "button", "aria-haspopup": "menu", title: "What the list shows: what chats get there", onclick: () => void pick() });
  const el = m("div", { class: "lib-lens" }, "Show for", btn);
  const words = m("span", { class: "lib-strip-words" });
  const acts = m("span", { class: "lib-strip-acts" });
  const back = m("button", { class: "lib-strip-back", type: "button", onclick: () => go(null) }, "Back to All chats");
  const strip = m("div", { class: "lib-strip", hidden: "" }, m("span", { class: "lib-strip-ic", "aria-hidden": "true", html: ICONS.mapPin }), words, m("span", { class: "lib-strip-grow" }), acts, back);
  /** @type {string} */
  let quiet = "";

  const spaceOf = (/** @type {ShownPlace} */ p) => (p.in ? spaces.find((s) => s.id === p.in) || null : null);
  const paint = () => {
    btn.classList.toggle("picked", !!picked);
    btn.replaceChildren(m("span", { class: "lib-lens-ic", "aria-hidden": "true", html: ICONS.mapPin }), picked ? picked.name : "All chats", m("span", { class: "lib-lens-chev", "aria-hidden": "true", html: ICONS.chevronDown }));
    strip.toggleAttribute("hidden", !picked);
    words.replaceChildren(...(picked ? [m("b", {}, picked.name), ` ${stripWords(o.gets, picked, spaceOf(picked))}`, ...(quiet ? [" ", m("span", { class: "lib-strip-quiet" }, quiet)] : [])] : []));
  };

  /** @param {ShownPlace | null} p */
  function go(p) {
    picked = p;
    quiet = "";
    acts.replaceChildren();
    paint();
    o.onPick(p ? `project:${p.id}` : "all", p);
  }

  /**
   * The places, read again at each ask, so a project or Space made while the page stands is in the menu; a read that
   * fails keeps the places an earlier one read. False where none has been read, said unless `silent`.
   */
  async function readPlaces(silent = false) {
    try {
      const [r, own] = await Promise.all([call("/memory/projects"), call("/spaces/own").catch(() => null)]);
      ({ spaces, projects } = placesFrom(r, own));
      read = true;
    } catch (e) {
      if (!silent && !read) o.onToast?.(String(/** @type {any} */ (e)?.message || e), "err");
    }
    return read;
  }

  async function pick() {
    if (!(await readPlaces())) return;
    const at = (/** @type {ShownPlace | null} */ p) => (p ? picked?.id === p.id : !picked);
    openMenu(
      [
        { type: "label", label: "What chats get in" },
        { type: "radio", label: "All chats", note: "every chat", checked: at(null), onClick: () => go(null) },
        ...(spaces.length ? [{ type: "separator" }, { type: "label", label: "Spaces" }, ...spaces.map((s) => ({ type: "radio", label: s.name, note: `${s.shows ?? 0} project${s.shows === 1 ? "" : "s"}`, checked: at(s), onClick: () => go(s) }))] : []),
        { type: "separator" },
        { type: "label", label: "Projects" },
        ...(projects.length
          ? projects.map((p) => ({ type: "radio", label: p.name, note: spaceOf(p) ? `in ${spaceOf(p)?.name}` : "", checked: at(p), onClick: () => go(p) }))
          : [{ type: "label", label: "No projects yet: a chat's folder makes one" }]),
      ],
      { anchor: btn },
    );
  }

  /**
   * The first place shown, once the page has mounted its parts: All chats at once, the places read behind it for the
   * menu; or the Space or project of that id once the places are read (All chats where they name none).
   * @param {string | null} [want]
   */
  async function start(want = null) {
    if (!want) {
      go(null);
      await readPlaces(true);
      return;
    }
    const ok = await readPlaces();
    go(ok ? [...spaces, ...projects].find((x) => x.id === want) || null : null);
  }

  paint();
  return {
    el,
    strip,
    /** The place shown: "all", or `project:<id>`. */
    shown: () => (picked ? `project:${picked.id}` : "all"),
    /** The Space or project shown, or null for All chats. */
    picked: () => picked,
    /**
     * What was changed for the shown place, in the strip's quiet words, and its own buttons beside Back to All chats.
     * @param {string} words @param {any[]} [buttons]
     */
    say(words, buttons = []) {
      quiet = words;
      acts.replaceChildren(...buttons);
      paint();
    },
    start: (/** @type {string | null} */ want) => void start(want),
  };
}
