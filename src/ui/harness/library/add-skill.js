// @ts-check
// Add a skill (Product's Library redesign 06–08 of 12-10): one wide dialog, three tabs, opened on the way the page asked
// for. From a link or folder: a git address, copied into Filament and fetched again by Update, or a folder read where
// it stands, each adding every skill it holds. From your agents: what Claude Code, Codex and Cursor keep on this
// computer, none ticked, one already yours or clashing with no tick, Tick all per agent, a filter, and a project's own
// folders (.claude/skills) on Choose a project. Both send with the one Add, on nowhere: a skill works as soon as it is
// here, when a message tags it, and its row's Where button makes it always on. Write a new one: a name, whose hint
// says the tag it will be called by as it is typed, and what it is for; Make skill makes it on nowhere and its page
// opens. New skill… (`openNewSkill`) is the same form in a dialog of its own, for Add to skill… (library/skill-add.js).
// Built with an injected `h`, `api`, dialog and menu, so it runs on the fake DOM.
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { ICONS } from "../lib/icons.js";
import { dialog, menu } from "../lib/ui.js";
import { browseFolder, pathExample } from "../lib/folder-browse.js";
import { routeFor } from "../lib/router.js";
import { state } from "../state.js";
import { tablistKeys } from "../widgets/kit.js";

/** A skill's name as Filament takes it: letters, digits, `.`, `_` and `-`, up to 64. */
export const NAME_RULE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** How many of an agent's skills show before Show N more, with no filter typed. */
export const FOLD_AGENT = 5;
/** The tabs, in order: each one's id, words and glyph. */
export const ADD_TABS = Object.freeze([
  Object.freeze({ id: "link", label: "From a link or folder", icon: "link" }),
  Object.freeze({ id: "agents", label: "From your agents", icon: "bot" }),
  Object.freeze({ id: "new", label: "Write a new one", icon: "pencil" }),
]);
/** @typedef {"link" | "agents" | "new"} AddTab */

/** An error's words. @param {unknown} e */
const errText = (e) => String(/** @type {any} */ (e)?.message || e);
/** "1 skill", "3 skills". @param {number} n @param {string} word */
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Whether what was typed is a git address (a URL, an ssh address, or owner/repo), else a folder. @param {string} typed */
export const isGit = (typed) => /^(https?:\/\/|ssh:\/\/|git@)/.test(typed) || /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(typed);

/** A git address as the page says it: its owner and repository ("ana-ruiz/agent-skills"). @param {string} url */
export function repoWords(url) {
  const u = String(url || "").trim();
  const hit = /^(?:[a-z][a-z0-9+.-]*:\/\/(?:[^@/]+@)?[^/]+\/|[^@\s/]+@[^:/]+:)(.+?)(?:\.git)?\/?$/i.exec(u);
  return hit ? hit[1] : u.replace(/\.git$/i, "");
}

/**
 * What the address typed will do, under it: a git address is copied in, a folder read where it stands; null where
 * nothing is typed. @param {string} typed @returns {{ kind: "git" | "folder", lead: string, words: string } | null}
 */
export function linkNote(typed) {
  const t = String(typed || "").trim();
  if (!t) return null;
  return isGit(t)
    ? { kind: "git", lead: "A git address.", words: "Filament copies the repository and adds every skill in it. Update fetches it again later." }
    : { kind: "folder", lead: "A folder.", words: "Filament reads it where it stands and adds every skill in it, so your edits show." };
}

/**
 * The foot's words: what the one Add sends, the skills ticked and the address typed, or what to do first.
 * @param {number} ticked @param {string} typed @param {AddTab} tab
 */
export function addSays(ticked, typed, tab) {
  if (tab === "new") return "It works when you tag it; make it always on from its page";
  const t = String(typed || "").trim();
  const parts = [ticked ? `${ticked} ticked` : "", t ? (isGit(t) ? "1 repository" : "1 folder") : ""].filter(Boolean);
  if (parts.length) return `${parts.join(" and ")} to add`;
  return tab === "agents" ? "Tick the skills to add" : "Paste a git address, or pick a folder";
}

/**
 * The toast once Add is done: what was added and how a tag loads it, from the repository where one alone was added;
 * what was not, and why. @param {string[]} added @param {string[]} skipped @param {string} [from]
 * @returns {{ words: string, err: boolean }}
 */
export function addedWords(added, skipped, from = "") {
  const n = added.length;
  const done = n ? `${n === 1 ? `${added[0]} is added` : `${n} skills are added`}${from ? ` from ${from}` : ""}: ${n === 1 ? `tag it as $${added[0]}` : "tag one with $ and its name"} when you need it.` : "";
  const left = skipped.length ? `Not added: ${skipped.join("; ")}` : "";
  return { words: [done, left].filter(Boolean).join(" "), err: !!left && !done };
}

/**
 * A small button; `label` its words, or the label span itself where its words change later; `writes`: it changes what
 * Filament keeps, so a view-only device's page offers it not (harness.css `.view-only [data-writes]`).
 * @param {typeof h} m @param {string | Node} label @param {string} variant @param {() => void} onClick @param {Record<string, any>} [extra]
 */
const btn = (m, label, variant, onClick, extra = {}) =>
  m("button", { class: `zc-btn zc-btn-v-${variant} zc-btn-s-sm${extra.cls ? ` ${extra.cls}` : ""}`, type: "button", onclick: onClick, ...(extra.writes ? { "data-writes": "" } : {}), ...(extra.disabled ? { disabled: "" } : {}) },
    extra.html ? m("span", { class: "zc-btn-ic", html: extra.html }) : null, typeof label === "string" ? m("span", { class: "zc-btn-label" }, label) : label);

/**
 * A new skill's fields: its name, whose hint says the tag it will be called by as it is typed, and what it is for.
 * @param {typeof h} m @param {() => void} onInput
 */
function newSkillForm(m, onInput) {
  const tag = m("span", {});
  const nameIn = /** @type {HTMLInputElement} */ (m("input", { class: "zc-input skl-mono", type: "text", spellcheck: "false", placeholder: "release-checks", "aria-label": "Name", oninput: () => { paint(); onInput(); } }));
  const forIn = /** @type {HTMLTextAreaElement} */ (m("textarea", { class: "zc-input mcps-note", rows: "3", "aria-label": "What it is for" }));
  const field = (/** @type {string} */ k, /** @type {any} */ input, /** @type {any[]} */ ...hint) => m("div", { class: "mcps-field" }, m("span", { class: "mcps-k" }, k), m("div", { class: "mcps-v" }, input, m("span", { class: "mcps-hint" }, ...hint)));
  const name = () => String(nameIn.value || "").trim();
  function paint() {
    const n = name();
    tag.replaceChildren(...(NAME_RULE.test(n) ? ["You'll tag it as ", m("code", { class: "skl-tagged" }, `$${n}`), "."] : ["You'll tag it as $ and its name."]));
  }
  paint();
  return {
    el: m("div", { class: "mcps-fields" },
      field("Name", nameIn, tag, " Letters, digits, . _ and -."),
      field("What it's for", forIn, "Agents see this line wherever it's always on, and pick the skill when a request matches it: say what its books cover.")),
    name,
    description: () => String(forIn.value || "").trim(),
    valid: () => NAME_RULE.test(name()),
  };
}

/** What a skill just made says, in a toast. @param {string} name */
const madeWords = (name) => `${name} is made. It is on nowhere: a message that tags it as $${name} has the agent load it.`;

/**
 * New skill…: the new skill's form in a dialog of its own, made on nowhere. `made` is what follows once it is: Add to
 * skill… picks it.
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, dialog?: typeof dialog, toast: (msg: string, kind?: string) => void }} o
 * @param {(name: string) => void} made
 */
export function openNewSkill(o, made) {
  const m = o.h || h;
  const call = o.api || api;
  const openDialog = o.dialog || dialog;
  const form = newSkillForm(m, () => check());
  const error = m("p", { class: "mcps-error", role: "alert" });
  const makeBtn = btn(m, "Make skill", "default", () => void make(), { disabled: true, writes: true });
  const body = m("div", { class: "mcps-sheet" }, form.el, error, m("div", { class: "mcps-sheet-foot" }, btn(m, "Cancel", "outline", () => d.close()), makeBtn));
  const d = openDialog({ title: "New skill", description: "Made in Filament: you write it here and give it books to look things up in.", glyph: m("span", { class: "mcps-tile", "aria-hidden": "true", html: ICONS.wandSparkles }), body });
  function check() {
    if (form.valid()) makeBtn.removeAttribute("disabled");
    else makeBtn.setAttribute("disabled", "");
  }
  async function make() {
    const name = form.name();
    makeBtn.setAttribute("disabled", "");
    try {
      await call("/skills", { method: "POST", body: { make: name, description: form.description() } });
    } catch (e) {
      error.replaceChildren(errText(e));
      check();
      return;
    }
    d.close();
    o.toast(madeWords(name));
    made(name);
  }
}

/**
 * Add a skill, opened on `tab`. `place`: the place the list shows, whose project folders From your agents reads too
 * and that a folder added rides for (a project's own .claude/skills is Claude Code's); `placeName`: its name, where it
 * is a project. `onAdded`: skills were added; `onMade`: a skill was made, by its name (the page opens it).
 * @param {{ tab?: AddTab, place: string, placeName?: string, onToast: (msg: string, kind?: string) => void, onAdded: () => void, onMade: (name: string) => void }} o
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, dialog?: typeof dialog, menu?: typeof menu, browse?: typeof browseFolder, go?: (hash: string) => void }} [io]
 */
export function openAddSkill(o, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const openDialog = io.dialog || dialog;
  const openMenu = io.menu || menu;
  const go = io.go || ((/** @type {string} */ hash) => { location.hash = hash; });
  /** @type {AddTab} */
  let tab = o.tab || "link";
  /** The place whose project folders the agents' tab reads too. */
  let place = o.place || "all";
  /**
   * The folders ticked, by path, each with its name and the place it was listed at: one in a project's own folders
   * rides for that project whichever is chosen when Add is pressed, as one the filter hides stays ticked (the review of
   * 12-10: ticked in one project's .claude/skills and sent with the project chosen after it, it went in as a plain
   * folder). @type {Map<string, { name: string, place: string }>}
   */
  const ticked = new Map();
  /** Tick or untick one the agents keep, at the place it is listed at. @param {any} f @param {boolean} on */
  const tick = (f, on) => {
    if (on) ticked.set(f.path, { name: f.name, place });
    else ticked.delete(f.path);
  };
  /** The agents whose skills past FOLD_AGENT are shown. @type {Set<string>} */
  const unfolded = new Set();
  let filter = "";
  /** What the coding agents keep, as read for `place`; null until it is. @type {any[] | null} */
  let agents = null;
  let readFailed = "";
  let busy = false;
  const free = (/** @type {any} */ f) => !f.added && !f.clash;

  // From a link or folder.
  const input = /** @type {HTMLInputElement} */ (m("input", { class: "zc-input skl-from", type: "text", spellcheck: "false", placeholder: `https://github.com/owner/skills  or  ${pathExample(state.platform, "skills/unity", "C")}`, "aria-label": "A folder or a git address", oninput: () => paint() }));
  const dirs = m("div", { class: "browse-dirs hidden" });
  const note = m("div", { class: "skl-add-note", hidden: "" });
  const linkPane = m("div", { class: "skl-add-pane", role: "tabpanel", "data-pane": "link" },
    m("div", { class: "skl-add-part" },
      m("div", { class: "skl-add-part-h" }, "Git address or folder"),
      m("div", { class: "skl-from-row" }, input, btn(m, "Browse…", "outline", () => void (io.browse || browseFolder)(input, /** @type {any} */ (dirs), (w) => o.onToast(w, "err")), { html: ICONS.folderOpen })),
      dirs,
      note,
      m("p", { class: "mcps-hint" }, "Short forms work too, like ", m("code", { class: "skl-tagged" }, "owner/skills"), ". A folder stays where it is: Filament reads it there, so your edits show.")),
    m("div", { class: "skl-add-part" },
      m("div", { class: "skl-add-part-h is-quiet" }, "Where people get skills"),
      m("p", { class: "mcps-hint" }, "A teammate's repository, a folder a friend zipped for you, or a plugin's skills (those come in through ",
        m("button", { class: "skl-how-link", type: "button", onclick: () => { d.close(); go(routeFor("library", { page: "plugins" })); } }, "Plugins & Connectors"), ").")));

  // From your agents.
  const groups = m("div", { class: "skl-add-groups" });
  const filterIn = m("input", { class: "zc-input skl-filter", type: "search", placeholder: "Filter their skills", "aria-label": "Filter your agents' skills", oninput: (/** @type {any} */ e) => { filter = String(e.target.value || ""); drawAgents(); } });
  const projectBtn = m("button", { class: "skl-how-link", type: "button", "aria-haspopup": "menu", onclick: () => void pickProject() }, `${o.placeName && place.startsWith("project:") ? o.placeName : "Choose a project"} ▾`);
  const agentsPane = m("div", { class: "skl-add-pane", role: "tabpanel", "data-pane": "agents" },
    m("p", { class: "mcps-hint" }, "Claude Code, Codex and Cursor keep these for themselves. Each still loads its own copy; added here, Filament gives it to your other agents too."),
    m("label", { class: "skl-search" }, m("span", { class: "skl-search-ic", "aria-hidden": "true", html: ICONS.search }), filterIn),
    groups,
    m("p", { class: "mcps-hint" }, "Also look in a project's own folders, like .claude/skills: ", projectBtn));

  // Write a new one.
  const form = newSkillForm(m, () => paint());
  const newPane = m("div", { class: "skl-add-pane", role: "tabpanel", "data-pane": "new" },
    form.el,
    m("div", { class: "skl-add-next" }, m("b", {}, "What comes next"), m("p", {}, "Its page opens. There you write its steps (its SKILL.md), give it books (PDFs, Markdown or text it looks things up in), or let an agent craft it with you in a chat.")));

  const panes = /** @type {Record<AddTab, any>} */ ({ link: linkPane, agents: agentsPane, new: newPane });
  const agentsLabel = m("span", {}, "From your agents");
  const tabBtns = ADD_TABS.map((t) => m("button", { class: "set-seg-btn skl-add-tab", type: "button", role: "tab", "data-tab": t.id, onclick: () => { tab = /** @type {AddTab} */ (t.id); paint(); } },
    m("span", { class: "skl-add-tab-ic", "aria-hidden": "true", html: /** @type {Record<string, string>} */ (ICONS)[t.icon] || "" }), t.id === "agents" ? agentsLabel : m("span", {}, t.label)));
  const paneHost = m("div", { class: "skl-add-body" });
  /** The tab whose pane stands in `paneHost`. @type {AddTab | null} */
  let paneShown = null;
  const error = m("p", { class: "mcps-error", role: "alert" });
  const says = m("span", { class: "mcps-says" });
  const addWords = m("span", { class: "zc-btn-label" }, "Add");
  const addBtn = btn(m, addWords, "default", () => void add(), { writes: true });
  const makeBtn = btn(m, "Make skill", "default", () => void make(), { writes: true });
  const body = m("div", { class: "mcps-sheet skl-add" },
    m("div", { class: "set-seg skl-add-tabs", role: "tablist", "aria-label": "How to add it", onkeydown: tablistKeys(() => ADD_TABS, () => tab, (id) => { tab = /** @type {AddTab} */ (id); paint(); tabBtns[ADD_TABS.findIndex((t) => t.id === id)]?.focus(); }) }, ...tabBtns),
    paneHost,
    error,
    m("div", { class: "mcps-sheet-foot" }, says, btn(m, "Cancel", "outline", () => d.close()), addBtn, makeBtn));
  const d = openDialog({ title: "Add a skill", description: "A skill works as soon as it's here: tag it in a message. Make it always on from its row.", glyph: m("span", { class: "mcps-tile", "aria-hidden": "true", html: ICONS.wandSparkles }), body, wide: true });

  /** The tabs, the pane shown, the link's note, the foot's words and its buttons, as things stand. */
  function paint() {
    const typed = String(input.value || "").trim();
    tabBtns.forEach((b, i) => {
      const on = ADD_TABS[i].id === tab;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.setAttribute("tabindex", on ? "0" : "-1");
    });
    const n = (agents || []).reduce((k, a) => k + a.skills.filter(free).length, 0);
    agentsLabel.replaceChildren(n ? `From your agents · ${n}` : "From your agents");
    // The pane is swapped only on a change of tab, so a field typed in keeps its focus.
    if (paneShown !== tab) {
      paneShown = tab;
      paneHost.replaceChildren(panes[tab]);
    }
    const said = linkNote(typed);
    note.toggleAttribute("hidden", !said);
    note.classList.toggle("is-git", said?.kind === "git");
    note.replaceChildren(...(said ? [m("b", {}, said.lead), ` ${said.words}`] : []));
    says.replaceChildren(addSays(ticked.size, typed, tab));
    addBtn.toggleAttribute("hidden", tab === "new");
    makeBtn.toggleAttribute("hidden", tab !== "new");
    addWords.replaceChildren(ticked.size > 1 && !typed ? `Add ${ticked.size}` : "Add");
    addBtn.toggleAttribute("disabled", busy || (!ticked.size && !typed));
    makeBtn.toggleAttribute("disabled", busy || !form.valid());
  }

  /** One skill an agent keeps: its tick, or why it has none; its name and words. @param {any} f */
  const foundEl = (f) => {
    const can = free(f);
    return m("div", { class: `skl-row is-found${can ? "" : " is-off"}`, "data-name": f.name },
      can
        ? m("input", { type: "checkbox", class: "mrow-tick", "aria-label": `Add ${f.name}`, ...(ticked.has(f.path) ? { checked: "" } : {}), onchange: (/** @type {any} */ e) => { tick(f, !!e.target.checked); paint(); } })
        : m("span", { class: "mcps-imp-gap", "aria-hidden": "true" }),
      m("div", { class: "skl-main" },
        m("div", { class: "skl-row-name" }, m("span", { class: "skl-part-name" }, f.name)),
        f.description ? m("div", { class: "skl-desc", title: f.description }, f.description) : null,
        can ? null : m("div", { class: "skl-meta" }, f.added ? "In your skills already" : `Another skill is named ${f.clash}: this one would be left out.`)));
  };

  /** Each agent's skills, as the filter leaves them: Tick all over those, and Show N more past FOLD_AGENT. */
  function drawAgents() {
    if (agents == null) {
      groups.replaceChildren(readFailed ? m("p", { class: "mcps-failed" }, readFailed) : m("p", { class: "mcps-quiet" }, "Looking on this computer…"));
      return;
    }
    const keeping = agents.filter((a) => a.skills.length);
    if (!keeping.length) {
      groups.replaceChildren(m("p", { class: "mcps-quiet" }, "Claude Code, Codex and Cursor keep no skills on this computer."));
      return;
    }
    const q = filter.trim().toLowerCase().replace(/^\$/, "");
    const shown = keeping.map((a) => ({ a, rows: /** @type {any[]} */ (a.skills).filter((f) => !q || `${f.name} ${f.description || ""}`.toLowerCase().includes(q)) })).filter((x) => x.rows.length);
    if (!shown.length) {
      groups.replaceChildren(m("p", { class: "mcps-quiet" }, "None of their skills holds those words."));
      return;
    }
    groups.replaceChildren(...shown.map(({ a, rows }) => {
      // Tick all ticks what the filter leaves, folded ones too: never one the filter hides.
      const open = rows.filter(free);
      const all = open.length > 0 && open.every((f) => ticked.has(f.path));
      const folded = !q && !unfolded.has(a.agent) && rows.length > FOLD_AGENT;
      return m("div", { class: "skl-add-agent", "data-agent": a.agent },
        m("div", { class: "skl-add-agent-h" },
          m("b", {}, a.label),
          // The folders it keeps them in, from the home folder; never a synced copy's own folder.
          m("span", { class: "skl-cap" }, `${a.skills.length} · ${(a.where || []).join(" · ")}`),
          m("span", { class: "lib-gap" }),
          open.length > 1 ? btn(m, all ? "Untick all" : "Tick all", "ghost", () => {
            for (const f of open) tick(f, !all);
            drawAgents();
            paint();
          }) : null),
        m("div", { class: "skl-list" },
          ...(folded ? rows.slice(0, FOLD_AGENT) : rows).map(foundEl),
          folded ? m("div", { class: "skl-row is-more" }, m("button", { class: "skl-how-link", type: "button", onclick: () => { unfolded.add(a.agent); drawAgents(); } }, `Show ${rows.length - FOLD_AGENT} more`)) : null));
    }));
  }

  /** What the agents keep, read for the place; a newer read wins. */
  async function readAgents() {
    const want = place;
    agents = null;
    readFailed = "";
    drawAgents();
    try {
      const r = await call(`/skills-found?place=${encodeURIComponent(want)}`);
      if (want !== place) return;
      agents = r.agents || [];
    } catch (e) {
      if (want !== place) return;
      readFailed = errText(e);
    }
    drawAgents();
    paint();
  }

  /** Choose a project: its own folders read too, and the folders added there ride for it. */
  async function pickProject() {
    /** @type {any[]} */
    let list = [];
    try {
      list = ((await call("/memory/projects")).projects || []).filter((/** @type {any} */ p) => !p.archived);
    } catch (e) {
      o.onToast(errText(e), "err");
      return;
    }
    const to = (/** @type {string} */ at, /** @type {string} */ name) => {
      place = at;
      projectBtn.replaceChildren(`${name || "Choose a project"} ▾`);
      void readAgents();
    };
    openMenu(list.length
      ? [
          { type: "radio", label: "No project: your agents' own folders", checked: !place.startsWith("project:"), onClick: () => to("all", "") },
          ...list.map((p) => ({ type: "radio", label: String(p.name || p.cwd || p.id), checked: place === `project:${p.id}`, onClick: () => to(`project:${p.id}`, String(p.name || p.cwd || p.id)) })),
        ]
      : [{ type: "label", label: "No projects yet: a chat's folder makes one" }], { anchor: projectBtn });
  }

  /** The one Add: the folders ticked, then the address typed, each on nowhere. */
  async function add() {
    const typed = String(input.value || "").trim();
    busy = true;
    error.replaceChildren("");
    paint();
    /** @type {string[]} */
    const added = [];
    /** @type {string[]} */
    const skipped = [];
    const take = (/** @type {any} */ r) => {
      added.push(...(r.added || []).map((/** @type {any} */ s) => s.name));
      skipped.push(...(r.skipped || []).map((/** @type {any} */ s) => `${s.name || s.path}: ${s.why}`));
    };
    /** The ticks by the place each was listed at. @type {Map<string, { paths: string[], names: string[] }>} */
    const byPlace = new Map();
    for (const [path, t] of ticked) {
      const g = byPlace.get(t.place) || { paths: [], names: [] };
      g.paths.push(path);
      g.names.push(t.name);
      byPlace.set(t.place, g);
    }
    /** What the write under way adds, as a refusal names it. */
    let doing = "";
    try {
      // The place rides for where a folder came from (a project's own .claude/skills is Claude Code's); `on: false`
      // turns nothing on there.
      for (const [at, g] of byPlace) {
        doing = g.names.join(", ");
        take(await call("/skills", { method: "POST", body: { paths: g.paths, place: at, on: false } }));
      }
      doing = typed;
      if (typed) take(await call("/skills", { method: "POST", body: isGit(typed) ? { git: typed } : { paths: [typed], place, on: false } }));
    } catch (e) {
      if (!added.length) {
        error.replaceChildren([errText(e), skipped.length ? `Not added: ${skipped.join("; ")}` : ""].filter(Boolean).join(" "));
        busy = false;
        paint();
        return;
      }
      // Some went in before a later write failed: the dialog closes on them, and the toast says what did not.
      skipped.push(`${doing}: ${errText(e)}`);
    }
    d.close();
    // One toast: the harness keeps one at a time, so a second would take the first's place.
    const said = addedWords(added, skipped, !ticked.size && typed && isGit(typed) ? repoWords(typed) : "");
    if (said.words) o.onToast(said.words, said.err ? "err" : undefined);
    o.onAdded();
  }

  /** Make skill: made on nowhere, its page opened. */
  async function make() {
    const name = form.name();
    busy = true;
    error.replaceChildren("");
    paint();
    try {
      await call("/skills", { method: "POST", body: { make: name, description: form.description() } });
    } catch (e) {
      error.replaceChildren(errText(e));
      busy = false;
      paint();
      return;
    }
    d.close();
    o.onToast(madeWords(name));
    o.onMade(name);
  }

  paint();
  drawAgents();
  void readAgents();
  return d;
}
