// @ts-check
// A plugin's sheet (HarnessV4_SpacesPlugins_Plan B5; Product's Library redesign of 12-10, mocks 21 and 22), one for a
// plugin before it is installed and after. Before (Add…, which installs nothing on the press): what it adds, each part as
// it works here, its hooks off until you tick them; every place inline, All chats, each Space of yours and each project;
// the values it asks for at the place picked; what it costs every message; and a button that says what happens
// ("Install for Harbor API, with 1 hook"). Installed: an update that waits for you; where it's on, each place that says
// so with its hooks there, and Turn on for… another, its hooks there as they run beneath unless you tick otherwise (the
// owner's of 12-10: turning it on somewhere never stops hooks that ran there); its values per place (Values for ▾); what
// it adds, its connectors with how their tools load; its cost; Details, folded; Check for updates; and Uninstall…, one
// dialog its Cancel backs out of, its data folder kept unless ticked.
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { ICONS } from "../lib/icons.js";
import { button, dialog, menu, sheet } from "../lib/ui.js";
import { placesFrom } from "../lib/show-for.js";
import { tileLetters } from "../lib/connector-pick.js";
import { loadOf } from "../lib/mcp-list.js";
import { placeStateWords } from "../lib/where.js";
import { AGENTS_PAGE } from "../../lib/agents-page.js";

/**
 * A hook's moment, in the sheet's words: when it runs, without asking anyone; "" for an event Filament has no moment for.
 * Each event core/plugin-parts.js `HOOK_MOMENTS` runs has its words here.
 * @param {{ event: string, matcher: string }} x
 */
export function hookWhen(x) {
  const tool = x.matcher && x.matcher !== "*" ? `${x.matcher} call` : "tool call";
  /** @type {Record<string, string>} */
  const when = {
    PreToolUse: `before each ${tool}`,
    PostToolUse: `after each ${tool}`,
    Stop: "when a turn ends",
    SessionStart: "when a chat starts",
    UserPromptSubmit: "when you send a message, before the model reads it",
    PreCompact: "before a chat's context is compacted",
    SubagentStop: "when a sub-agent finishes",
  };
  return Object.hasOwn(when, x.event) ? when[x.event] : "";
}

/** The hooks Filament runs (B6, core/plugin-parts.js `hookRuns`): commands, at a moment it has. @param {any[]} hooks */
export const runnableHooks = (hooks) => (hooks || []).filter((x) => x.type === "command" && hookWhen(x) && String(x.command || "").trim());

/**
 * Whether a plugin turned on at a place goes on to its setup there (the Designer's of 10-26): it brings a server over
 * the web — a sign-in may wait, which nothing said for Linear and Figma on Northwind — and the place has a Connectors
 * list (a chat's own has no page of its own).
 * @param {any} v  the preview or the installed plugin @param {string} at  the place
 */
export const setsUpAt = (v, at) => !String(at).startsWith("chat:") && (v?.parts?.servers || []).some((/** @type {any} */ x) => x.remote);

/**
 * Whether a plugin brings connectors and nothing else, as Filament judges it (app/plugins.js `serversAt`'s `only`): its
 * connectors' rows stand for it under Connectors, so Library › Plugins names it there rather than listing it again.
 * @param {any} v
 */
export function connectorOnly(v) {
  const p = v?.parts || {};
  return (p.servers || []).length > 0 && ![p.lsp, p.hooks, p.skills, p.commands, p.agents].some((x) => (x || []).length);
}

/** A name's plural, plainly. @param {number} n @param {string} one @param {string} [many] */
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "a, b and c". @param {string[]} list */
const joinAnd = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const enc = encodeURIComponent;
/** The host an address names, as a line says it. @param {string} url */
const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
/** A refusal's words. @param {any} e */
const errText = (e) => String(e?.message || e);

/**
 * What a plugin brings, by how many of each part, as chips (mocks 19 and 20): its connectors, language servers, skills,
 * commands, agents and the hooks Filament runs, the hooks with whether they run where the chips stand (`hooks`: null says
 * nothing of it).
 * @param {{ servers?: number, lsp?: number, skills?: number, commands?: number, agents?: number, hooks?: number }} n
 * @param {boolean | null} hooks
 */
export function countChips(n, hooks) {
  const of = (/** @type {number | undefined} */ x) => Math.max(0, Number(x) || 0);
  const hookN = of(n.hooks);
  return [
    of(n.servers) ? (of(n.servers) === 1 ? "Connector" : count(of(n.servers), "connector")) : "",
    of(n.lsp) ? (of(n.lsp) === 1 ? "Language server" : count(of(n.lsp), "language server")) : "",
    of(n.skills) ? count(of(n.skills), "skill") : "",
    of(n.commands) ? count(of(n.commands), "command") : "",
    of(n.agents) ? count(of(n.agents), "agent") : "",
    hookN ? `${count(hookN, "hook")}${hooks == null ? "" : hooks ? (hookN === 1 ? ", runs" : ", run") : ", off"}` : "",
  ].filter(Boolean);
}

/**
 * An installed plugin's chips (mock 19, `countChips`), its hooks with whether they run where the row says.
 * @param {any} v @param {boolean | null} hooks
 */
export function bringsChips(v, hooks) {
  const p = v?.parts || {};
  const n = (/** @type {any[] | undefined} */ x) => (x || []).length;
  return countChips({ servers: n(p.servers), lsp: n(p.lsp), skills: n(p.skills), commands: n(p.commands), agents: n(p.agents), hooks: runnableHooks(p.hooks).length }, hooks);
}

/** What it costs every message where it's on (mocks 21, 22): its weight, `weightOf`'s. @param {unknown} weight */
export function costWords(weight) {
  const n = Math.max(0, Math.round(Number(weight) || 0));
  return n
    ? `About ${n.toLocaleString("en-US")} tokens in every message where it's on. Each part loads in full only when it's used.`
    : "Nothing in a message until one of its parts is used: each loads in full only then.";
}

/**
 * What its uninstall takes from every chat, as its dialog says it: "its connector, 2 skills, command and hook"; empty
 * where it brings nothing Filament uses. @param {any} v
 */
export function goneWords(v) {
  const p = v?.parts || {};
  const one = (/** @type {number} */ n, /** @type {string} */ word) => (n === 1 ? word : n ? count(n, word) : "");
  const list = [
    one((p.servers || []).length, "connector"),
    one((p.lsp || []).length, "language server"),
    one((p.skills || []).length, "skill"),
    one((p.commands || []).length, "command"),
    one((p.agents || []).length, "agent"),
    one(runnableHooks(p.hooks).length, "hook"),
  ].filter(Boolean);
  return list.length ? `its ${joinAnd(list)}` : "";
}

/**
 * What the plugin adds, part by part (the Designer's §6 E 2; mocks 21, 22): each as it works here — a connector online
 * or a program, a language server, its skills and commands by the names they are called by, its agents, its hooks with
 * what they run and when. Installed, a connector says where it stands (under Connectors) and how its tools load for
 * Filament's agent where it is shown (`loads`, by its row's name: the place's own pick, never a fixed word); a hook says
 * it runs where you let it. `tick`: the install sheet's Let its hooks run, under the hooks.
 * @param {any} v  the preview or the installed plugin
 * @param {{ tick?: HTMLElement | null, installed?: boolean, loads?: Map<string, string> | null, onConnectors?: (() => void) | null }} [o]
 */
export function partsList(v, o = {}) {
  const p = v.parts || {};
  const name = String(v.name || "");
  const code = (/** @type {string} */ t) => h("code", { class: "plg-code" }, t);
  const tag = (/** @type {string} */ t) => h("span", { class: "plg-tag" }, t);
  /** @param {string} kind @param {keyof typeof ICONS} icon @param {string} title @param {any[]} words @param {any[]} [more] */
  const item = (kind, icon, title, words, more = []) =>
    h("div", { class: `plg-add-item${kind === "hook" ? " is-hook" : ""}`, "data-part": kind },
      h("span", { class: "plg-add-ic", "aria-hidden": "true", html: ICONS[icon] }),
      h("div", { class: "plg-add-words" }, h("b", {}, title), ...words.map((w) => h("p", {}, ...[w].flat())), ...more));
  const items = [];
  for (const s of p.servers || []) {
    const as = String(s.as || s.name);
    const reach = s.remote ? ["Online, at ", code(hostOf(s.runs))] : ["A program on this computer, ", code(s.runs), ", started when a chat with it opens"];
    const load = o.loads?.get(as);
    const after = o.installed
      ? [" · under ", o.onConnectors ? h("button", { class: "plg-link", type: "button", onclick: o.onConnectors }, "Connectors") : "Connectors", ...(load ? [`, tools ${load === "core" ? "always loaded for Filament's agent" : "on demand"}`] : [])]
      : [s.remote ? ". You connect it right after installing." : "."];
    items.push(item("server", "plug", `A connector: ${as}`, [[...reach, ...after]]));
  }
  for (const s of p.lsp || []) {
    const files = (s.files || []).join(", ");
    items.push(item("lsp", "code", `A language server: ${s.as || s.name}`, [[`${files ? `For ${files} files. ` : ""}It starts `, code(s.runs), " when an agent first asks about one, where that program is on this computer."]]));
  }
  const skills = (p.skills || []).map((/** @type {string} */ s) => `$${name}:${s.split("/").pop()}`);
  if (skills.length) items.push(item("skills", "sparkles", count(skills.length, "skill"), [[...skills.flatMap((t) => [tag(t), " "]), "· loaded when a request matches, or when you tag one"]]));
  const commands = (p.commands || []).map((/** @type {string} */ c) => `/${name}:${(c.split("/").pop() || c).replace(/\.md$/i, "")}`);
  if (commands.length) items.push(item("commands", "squareSlash", count(commands.length, "command"), [[...commands.flatMap((t) => [tag(t), " "]), `· type ${commands.length === 1 ? "it" : "one"} in a message`]]));
  if ((p.agents || []).length) items.push(item("agents", "bot", count(p.agents.length, "agent"), [`Saved agents, tagged ${name}:<name>, in ${AGENTS_PAGE}.`]));
  const hooks = runnableHooks(p.hooks);
  if (hooks.length)
    items.push(item("hook", "zap", count(hooks.length, "hook"), hooks.map((x) => ["Runs ", code(x.command), ` ${hookWhen(x)}, without asking${o.installed ? ", where you let it" : ""}.`]), o.tick ? [o.tick] : []));
  if (!items.length) items.push(h("p", { class: "plg-quiet" }, "Nothing Filament can use: see what is not supported here."));
  return h("div", { class: "plg-adds" }, ...items);
}

/**
 * The fields for the values a plugin asks for: a secret masked, a choice a list, yes or no a box. → the element, what
 * is typed, and whether every required one is filled.
 * @param {any[]} asks @param {Record<string, any>} kept  the place's values, a secret as the placeholder
 */
export function valueFields(asks, kept = {}) {
  /** @type {Map<string, () => any>} */
  const reads = new Map();
  const rows = asks.map((a) => {
    const had = kept[a.key];
    let input;
    if (a.type === "boolean") {
      input = h("input", { type: "checkbox", ...(had ?? a.default ? { checked: "" } : {}) });
      reads.set(a.key, () => /** @type {HTMLInputElement} */ (input).checked);
    } else if (Array.isArray(a.options) && a.options.length) {
      input = h("select", { class: "zc-input" }, h("option", { value: "" }, "—"), ...a.options.map((/** @type {string} */ o) => h("option", { value: o, ...((had ?? a.default) === o ? { selected: "" } : {}) }, o)));
      reads.set(a.key, () => /** @type {HTMLSelectElement} */ (input).value);
    } else {
      input = h("input", { class: "zc-input", type: a.sensitive ? "password" : a.type === "number" ? "number" : "text", spellcheck: "false", autocomplete: "off", placeholder: a.sensitive && had ? "Kept — type to change it" : a.inEnv ? "Set in Filament’s environment" : a.default != null ? String(a.default) : "", value: a.sensitive ? "" : had != null ? String(had) : "" });
      reads.set(a.key, () => {
        const t = /** @type {HTMLInputElement} */ (input).value.trim();
        if (!t) return a.sensitive && had ? "__SECRET__" : undefined;
        return a.type === "number" ? Number(t) : t;
      });
    }
    return h("label", { class: "plg-value", "data-key": a.key },
      h("span", { class: "plg-value-name" }, a.title || a.key, a.required && !a.inEnv ? h("span", { class: "plg-req", title: "Needed" }, " *") : null),
      input,
      a.description ? h("span", { class: "plg-value-desc" }, a.description) : null);
  });
  const read = () => Object.fromEntries([...reads].map(([k, f]) => [k, f()]).filter(([, v]) => v !== undefined && v !== ""));
  const missing = () => {
    const got = read();
    return asks.filter((a) => a.required && !a.inEnv && a.default == null && (got[a.key] === undefined || got[a.key] === "")).map((a) => a.title || a.key);
  };
  return { el: h("div", { class: "plg-values" }, ...rows), read, missing, inputs: () => rows.map((r) => r.querySelector("input, select")).filter(Boolean) };
}

/**
 * Install for…'s steps, press after press: installed once, then its values kept at the place and it turned on there.
 * A press after a later step failed — a value refused, the turn on — goes on from that step: the plugin is installed
 * already, and installing it again is refused as installed (409). → the plugin's id.
 * @param {{ from: string, name: string, id?: string }} v  the preview
 * @param {(path: string, o?: any) => Promise<any>} [call]  the admin API (a test's stand-in)
 * @param {() => void} [kept]  told of each step kept — installed, its values — so a later step refused still leaves the
 *   lists owed a read
 * @returns {(at: string, read: () => { values: Record<string, any>, hooks: boolean }) => Promise<string>}  `read`: the
 *   values and the hooks' box as the sheet holds them, read once it is installed
 */
export function installSteps(v, call = api, kept = () => {}) {
  let pid = "";
  return async (at, read) => {
    if (!pid) {
      pid = String((await call("/plugins/install", { method: "POST", body: { from: v.from, name: v.name } }))?.plugin?.id || v.id);
      kept();
    }
    const { values, hooks } = read();
    if (Object.keys(values).length) {
      await call(`/plugins/installed/${enc(pid)}/values`, { method: "POST", body: { place: at, values } });
      kept();
    }
    await call(`/plugins/installed/${enc(pid)}/on`, { method: "POST", body: { place: at, on: true, hooks } });
    return pid;
  };
}

/** How many projects the install sheet lists before the rest fold. */
export const PROJECTS_SHOWN = 8;
/** The install sheets opened, each one's radios a group of their own. */
let opened = 0;

/**
 * The sheet, open. Add… passes `from` and `name`; an installed plugin its `id`. `place`: where it was opened from —
 * `project:<id>` or `all` —, preselected (the install sheet's place, an installed one's Values for and Turn on for); from
 * the Library none is. `onSetUp`: a plugin that brings a server over the web, installed or turned on at a place, goes on
 * to its setup there — a sign-in, a test — instead of the sheet just closing (the Designer's of 10-26: Linear and Figma
 * were on for Northwind and nothing said a sign-in waited). `onConnectors`: Connectors, named on a connector it adds,
 * as a way there.
 * @param {{ from?: string, name?: string, id?: string, place?: string, onDone?: () => void, onToast?: (msg: string, kind?: string) => void,
 *   onSetUp?: (place: string, plugin: string, title: string) => void, onConnectors?: () => void }} o
 */
export function pluginSheet({ from = "", name = "", id = "", place = "", onDone, onToast = () => {}, onSetUp, onConnectors }) {
  /** Its setup at the place, where it has one (`setsUpAt`): true where it went on to it. @param {any} v @param {string} at @param {string} pid */
  const setUp = (v, at, pid) => {
    if (!onSetUp || !setsUpAt(v, at)) return false;
    s.close();
    onSetUp(at, pid, String(v.title || v.name || pid));
    return true;
  };
  const err = h("p", { class: "spc-missing plg-err", hidden: "", role: "alert" });
  /** A refusal, on the sheet. @param {string} m */
  const say = (m) => { err.textContent = m; err.toggleAttribute("hidden", !m); };
  const body = h("div", { class: "plg-body" }, h("p", { class: "plg-quiet" }, from ? "Reading what it holds…" : "Loading…"));
  const head = h("div", { class: "plg-head" }, h("span", { class: "plg-tile is-lg", "aria-hidden": "true" }, tileLetters(name || id || "Plugin")), h("div", { class: "plg-title" }, h("h3", {}, name || id || "Plugin")));
  const foot = h("div", { class: "plg-foot" });
  /** A change kept here that the page has not heard yet (`done`): heard as the sheet closes, however it closes (the review
   *  of 12-10: installed, then a value refused, and closed — the lists behind it said it was not there). */
  let owed = false;
  const wrote = () => { owed = true; };
  /** The page told: its lists read again. */
  const done = () => {
    owed = false;
    onDone?.();
  };
  const s = sheet({ label: "Plugin", class: "plg-sheet", head, body, foot, onClose: () => { if (owed) done(); } });
  /** One of the sheet's parts: its heading, what stands beside it, what it holds. @param {string} key @param {string | HTMLElement} title @param {any[]} kids @param {any[]} [aside] */
  const part = (key, title, kids, aside = []) =>
    h("section", { class: "plg-part", "data-part": key }, h("div", { class: "plg-part-h" }, typeof title === "string" ? h("b", {}, title) : title, ...(aside.length ? [h("span", { class: "plg-grow" }), ...aside] : [])), ...kids);
  /** @param {any} v @param {string} line */
  const paintHead = (v, line) => {
    const title = String(v.title || v.name);
    head.replaceChildren(
      h("span", { class: "plg-tile is-lg", "aria-hidden": "true" }, tileLetters(title)),
      h("div", { class: "plg-title" }, h("h3", {}, title, ...(v.version ? [h("span", { class: "plg-version" }, v.version)] : [])), h("span", { class: "plg-quiet" }, line)));
  };
  /** What it holds that Filament cannot use, folded; none where it holds none. @param {string[]} lines @returns {HTMLElement[]} */
  const notHere = (lines) => (lines?.length
    ? [h("details", { class: "plg-nothere" }, h("summary", {}, `Not supported here (${lines.length})`), h("ul", {}, ...lines.map((l) => h("li", {}, l))))]
    : []);
  /** The place picked, as a button or a line says it. @param {{ place: string, label: string }[]} known @param {string} at */
  const nameIn = (known, at) => (at === "all" ? "All chats" : known.find((p) => p.place === at)?.label || at.replace(/^project:/, ""));

  // ---- Before it is installed (mock 21) -------------------------------------------------------------------------------

  /**
   * Every place it can be turned on for, inline (mock 21): All chats, each Space of yours with whom it reaches, then
   * each project with the Space it is in. Past `PROJECTS_SHOWN` projects the rest fold, unless the one picked is among
   * them. Arrow keys move through the radios as a browser moves them: a pick marks the rows, it draws nothing anew.
   * @param {{ spaces: import("../lib/show-for.js").ShownPlace[], projects: import("../lib/show-for.js").ShownPlace[] }} lists
   * @param {() => string} at @param {(at: string) => void} onPick
   */
  function placeRadios(lists, at, onPick) {
    const group = `plg-at-${++opened}`;
    const el = h("div", { class: "plg-places", role: "radiogroup", "aria-label": "Turn on for" });
    let all = false;
    const spaceName = (/** @type {string | undefined} */ sid) => lists.spaces.find((x) => x.id === sid)?.name || "";
    /** @param {import("../lib/show-for.js").ShownPlace} sp */
    const spaceWords = (sp) => {
      const inIt = lists.projects.filter((p) => p.in === sp.id);
      const reach = sp.shows ? ` and in ${sp.shows === 1 && inIt.length === 1 ? inIt[0].name : `its ${count(sp.shows, "project")}`}` : "";
      return `Space · every chat in ${sp.name}${reach}`;
    };
    /** @param {string} key @param {string} label @param {string} words */
    const radio = (key, label, words) => {
      const input = /** @type {HTMLInputElement} */ (h("input", { type: "radio", name: group, value: key }));
      input.checked = key === at();
      input.addEventListener("change", () => { onPick(key); mark(); });
      return h("label", { class: `plg-place${key === at() ? " on" : ""}`, "data-at": key }, input, h("b", {}, label), ...(words ? [h("span", {}, words)] : []));
    };
    /** The focus on a place's radio: the first one Show N more showed, where the button it was on went (the review of 12-10). @param {string} key */
    const focusPlace = (key) => /** @type {any} */ ([...el.querySelectorAll(".plg-place")].find((r) => r.getAttribute("data-at") === key)?.querySelector("input"))?.focus?.();
    const mark = () => {
      for (const r of el.querySelectorAll(".plg-place")) {
        const on = r.getAttribute("data-at") === at();
        r.classList.toggle("on", on);
        const input = /** @type {HTMLInputElement | null} */ (r.querySelector("input"));
        if (input) input.checked = on;
      }
    };
    const paint = () => {
      const hidden = lists.projects.slice(PROJECTS_SHOWN);
      const shown = all || !hidden.length || hidden.some((p) => `project:${p.id}` === at()) ? lists.projects : lists.projects.slice(0, PROJECTS_SHOWN);
      el.replaceChildren(
        radio("all", "All chats", "Every chat, in every project and Space, unless one turns it off."),
        ...lists.spaces.map((sp) => radio(`project:${sp.id}`, sp.name, spaceWords(sp))),
        ...(lists.projects.length ? [h("div", { class: "plg-places-label" }, "A project")] : []),
        ...shown.map((p) => radio(`project:${p.id}`, p.name, p.in ? `in ${spaceName(p.in)}` : lists.spaces.length ? "in no Space" : "")),
        ...(shown.length < lists.projects.length
          ? [h("button", { class: "plg-link plg-more", type: "button", onclick: () => { all = true; paint(); focusPlace(`project:${lists.projects[shown.length].id}`); } }, `Show ${count(lists.projects.length - shown.length, "more project")}`)]
          : []));
    };
    paint();
    return el;
  }

  /** Add…: what it holds, read before anything is kept. @param {any} v @param {{ spaces: any[], projects: any[] }} lists */
  function paintAdd(v, lists) {
    const title = String(v.title || v.name);
    paintHead(v, `From ${v.origin || v.market || v.from}`);
    const known = [...lists.spaces, ...lists.projects].map((p) => ({ place: `project:${p.id}`, label: p.name }));
    let at = place && (place === "all" || known.some((p) => p.place === place)) ? place : "";
    const hooks = runnableHooks(v.parts.hooks);
    const tickBox = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox" }));
    const tick = hooks.length
      ? h("label", { class: "plg-tick" }, tickBox, ` Let its ${hooks.length === 1 ? "hook" : "hooks"} run `, h("span", { class: "plg-quiet" }, "· off until you tick it"))
      : null;
    const asks = v.parts.asks || [];
    const values = valueFields(asks);
    const valuesHead = h("b", {}, "Values");
    const go = h("button", { class: "zc-btn zc-btn-v-default zc-btn-s-sm plg-go", type: "button", "data-writes": "" });
    const paintGo = () => {
      const n = hooks.length && tickBox.checked ? hooks.length : 0;
      valuesHead.textContent = at ? `Values for ${nameIn(known, at)}` : "Values";
      const missing = values.missing();
      go.textContent = at ? `Install for ${nameIn(known, at)}${n ? `, with ${count(n, "hook")}` : ""}` : "Install for…";
      go.toggleAttribute("disabled", !at || missing.length > 0);
      const why = !at ? "Pick where to turn it on" : missing.length ? `It needs ${joinAnd(missing)} first` : "";
      if (why) go.setAttribute("title", why);
      else go.removeAttribute("title");
    };
    tickBox.addEventListener("change", paintGo);
    for (const field of values.inputs()) {
      field.addEventListener("input", paintGo);
      field.addEventListener("change", paintGo);
    }
    const remote = (v.parts.servers || []).find((/** @type {any} */ x) => x.remote);
    body.replaceChildren(
      ...(v.description ? [h("p", { class: "plg-desc" }, v.description)] : []),
      part("adds", "What it adds", [partsList(v, { tick }), ...notHere(v.parts.notHere)]),
      part("places", "Turn on for", [placeRadios(lists, () => at, (k) => { at = k; paintGo(); })]),
      ...(asks.length ? [part("values", valuesHead, [values.el, h("p", { class: "plg-hint" }, "Kept on this computer, a secret sealed. Agents never see them.")])] : []),
      part("cost", "Cost", [h("p", { class: "plg-cost" }, costWords(v.weight))]),
      err);
    foot.replaceChildren(
      h("span", { class: "plg-say" }, `Nothing runs until a chat it's on for needs it.${remote ? ` Next: connect ${remote.as || remote.name}.` : ""}`),
      button({ label: "Cancel", variant: "outline", size: "sm", onClick: () => s.close() }),
      go);
    paintGo();
    const install = installSteps(v, api, wrote);
    go.addEventListener("click", async () => {
      if (go.hasAttribute("disabled") || !at) return;
      const to = at;
      go.setAttribute("disabled", "");
      say("");
      try {
        const pid = await install(to, () => ({ values: values.read(), hooks: !!tickBox.checked }));
        onToast(`${title} is installed and on for ${nameIn(known, to)}.`);
        done();
        if (!setUp(v, to, pid)) s.close();
      } catch (e) {
        say(errText(e));
        go.removeAttribute("disabled");
      }
    });
  }

  // ---- Installed (mock 22) --------------------------------------------------------------------------------------------

  /** The place Values for shows; the place Turn on for… picks; whether its card and Details are open — kept over a reload. */
  let valuesAt = place || "all";
  let turnAt = place;
  let turnOpen = false;
  let detailsOpen = false;
  let first = true;
  /**
   * The Values fields drawn last: the place they were read for, what they held as read, and what it asks: typed into
   * and not saved, the sheet drawn again there — after a turn on or off, Check for updates — keeps them as they stand,
   * a secret typed too (the review of 12-10: they were read again over what was typed).
   * @type {{ place: string, fields: ReturnType<typeof valueFields>, read: string, asks: string } | null}
   */
  let valuesShown = null;

  /**
   * An installed plugin: an update that waits, where it's on with its hooks per place and Turn on for…, its values per
   * place, what it adds, its cost, Details, Check for updates and Uninstall….
   * @param {any} v  `GET /plugins/installed/:id` @param {import("../lib/where.js").Where} where  its where read
   * @param {Map<string, string> | null} loads  how its connectors' tools load where it is shown, by name
   */
  function paintInstalled(v, where, loads) {
    const title = String(v.title || v.name);
    paintHead(v, `Installed from ${v.origin || v.marketplace || v.from}`);
    const hooks = runnableHooks(v.parts.hooks);
    const asks = v.parts.asks || [];
    const places = (where.places || []).filter((p) => !p.archived || where.at?.[p.place]?.set != null);
    const byKey = new Map(places.map((p) => [p.place, p]));
    const stateAt = (/** @type {string} */ k) => where.at?.[k] || { on: false, set: null, from: null };
    const nameOf = (/** @type {string} */ k) => nameIn(places, k);
    const one = hooks.length === 1;
    /** Its hooks where it is on, in a row's words. @param {any} st */
    const hookState = (st) => (!hooks.length || !st.on ? "" : one ? (st.hooks ? " · its hook runs" : " · its hook is off") : st.hooks ? " · its hooks run" : " · its hooks are off");
    /** Where Turn on for… would leave its hooks, unsaid: as they run in the place beneath (app/plugin-places.js `turn`). @param {string} k */
    const hooksBeneath = (k) => {
      const p = byKey.get(k);
      const under = !p || p.kind === "all" ? null : p.kind === "project" && p.space ? p.space : "all";
      return !!under && !!stateAt(under).on && !!stateAt(under).hooks;
    };

    // Where it's on: All chats, then each place whose own word turns it on or off.
    const listed = places.filter((p) => p.kind === "all" || stateAt(p.place).set != null);
    const rows = listed.map((p) => {
      const st = stateAt(p.place);
      return h("div", { class: `plg-where-row${st.on ? "" : " is-off"}`, "data-at": p.place },
        h("div", { class: "plg-where-words" }, h("b", {}, nameOf(p.place)), h("span", {}, `${placeStateWords(/** @type {any} */ (st), p, nameOf)}${hookState(st)}`)),
        ...(st.on && hooks.length ? [button({ label: st.hooks ? `Stop its ${one ? "hook" : "hooks"}` : `Let its ${one ? "hook" : "hooks"} run`, variant: "outline", size: "sm", writes: true, onClick: () => void turn(p.place, true, !st.hooks) })] : []),
        button({ label: st.on ? "Turn off" : "Turn on", variant: "ghost", size: "sm", writes: true, onClick: () => void (st.on ? turn(p.place, false) : turnOn(p.place)) }));
    });
    const chats = where.chats || { on: 0, off: 0 };
    const chatsDo = (/** @type {number} */ n, /** @type {string} */ what) => `${n} chat${n === 1 ? " turns" : "s turn"} it ${what}`;
    const chatsLine = chats.on || chats.off ? `${[chats.on ? chatsDo(chats.on, "on") : "", chats.off ? chatsDo(chats.off, "off") : ""].filter(Boolean).join(" and ")} for themselves, in their settings.` : "";
    const nowhere = !places.some((p) => stateAt(p.place).on) && !chats.on;

    // Turn on for…: a place it is off at, and whether its hooks run there, as beneath until you tick otherwise.
    const off = places.filter((p) => !stateAt(p.place).on);
    if (first) {
      first = false;
      turnOpen = !!place && off.some((p) => p.place === place);
    }
    const pick = /** @type {HTMLSelectElement} */ (h("select", { class: "zc-input plg-turn-pick", "aria-label": "Turn it on for" },
      ...off.map((p) => h("option", { value: p.place }, p.kind === "space" ? `${p.label} (Space)` : nameOf(p.place)))));
    pick.value = off.some((p) => p.place === turnAt) ? turnAt : off[0]?.place || "";
    const tickBox = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox" }));
    let touched = false;
    const settle = () => { if (!touched) tickBox.checked = hooksBeneath(pick.value); };
    settle();
    pick.addEventListener("change", () => { turnAt = pick.value; settle(); });
    tickBox.addEventListener("change", () => { touched = true; });
    const card = h("div", { class: "plg-turn", ...(turnOpen ? {} : { hidden: "" }) },
      h("span", { class: "plg-turn-for" }, "Turn on for"), pick,
      ...(hooks.length ? [h("label", { class: "plg-tick" }, tickBox, ` Let its ${one ? "hook" : "hooks"} run there too`)] : []),
      h("span", { class: "plg-grow" }),
      button({ label: "Turn on", variant: "default", size: "sm", writes: true, onClick: () => { if (pick.value) void turnOn(pick.value, hooks.length && touched ? tickBox.checked : undefined); } }));
    const turnBtn = button({ label: "Turn on for…", variant: "outline", size: "sm", icon: "plus", writes: true, ariaExpanded: turnOpen, ...(off.length ? {} : { disabled: true, title: "It's on everywhere" }), onClick: () => {
      turnOpen = !turnOpen;
      card.toggleAttribute("hidden", !turnOpen);
      turnBtn.setAttribute("aria-expanded", turnOpen ? "true" : "false");
    } });

    // Values for ▾: the place's own, read when it is picked.
    const valuesHost = h("div", { class: "plg-values-host" }, h("p", { class: "plg-quiet" }, "Reading…"));
    const lens = h("button", { class: "lib-lens-btn", type: "button", "aria-haspopup": "menu", title: "Each place can keep its own", onclick: () => pickValues() });
    const paintLens = () => lens.replaceChildren(h("span", { class: "lib-lens-ic", "aria-hidden": "true", html: ICONS.mapPin }), nameOf(valuesAt), h("span", { class: "lib-lens-chev", "aria-hidden": "true", html: ICONS.chevronDown }));
    paintLens();
    const askKey = JSON.stringify(asks);
    const save = button({ label: "Save values", variant: "outline", size: "sm", writes: true, onClick: async () => {
      say("");
      const shown = valuesShown;
      if (!shown) return;
      // The place the fields were read for, whatever Values for says while another is read.
      const at = shown.place;
      try {
        const kept = shown.fields.read();
        await api(`/plugins/installed/${enc(v.id)}/values`, { method: "POST", body: { place: at, values: kept } });
        shown.read = JSON.stringify(kept);
        onToast(`Saved for ${nameOf(at)}. Its chats use them from their next message.`);
        // A connector that waited for them works now: the page's lists say so (the review of 12-10).
        done();
      } catch (e) { say(errText(e)); }
    } });
    /** The fields shown, with Save under them. @param {ReturnType<typeof valueFields>} fields */
    const drawValues = (fields) => valuesHost.replaceChildren(fields.el, h("div", { class: "plg-values-foot" }, save, h("span", { class: "plg-hint" }, "Kept on this computer, a secret sealed. The narrowest place wins: a chat, its project, its Space, All chats.")));
    /** The place Values for shows, read: its fields once they come, nothing to save meanwhile (the review of 12-10: Save wrote the place before's fields under the one picked). */
    async function readValues() {
      const want = valuesAt;
      paintLens();
      if (valuesShown?.place !== want) valuesHost.replaceChildren(h("p", { class: "plg-quiet" }, "Reading…"));
      try {
        const r = await api(`/plugins/installed/${enc(v.id)}/values?place=${enc(want)}`);
        if (want !== valuesAt) return;
        const fields = valueFields(asks, r?.values || {});
        valuesShown = { place: want, fields, read: JSON.stringify(fields.read()), asks: askKey };
        drawValues(fields);
      } catch (e) {
        if (want === valuesAt) valuesHost.replaceChildren(h("p", { class: "spc-missing" }, errText(e)));
      }
    }
    const pickValues = () => {
      /** @param {any} p */
      const item = (p) => ({ type: "radio", label: nameOf(p.place), note: p.kind === "all" ? "every chat" : p.kind === "space" ? count(p.shows ?? 0, "project") : p.space ? `in ${nameOf(p.space)}` : "", checked: valuesAt === p.place, onClick: () => { valuesAt = p.place; void readValues(); } });
      const spaces = places.filter((p) => p.kind === "space");
      const projects = places.filter((p) => p.kind === "project");
      menu([
        ...places.filter((p) => p.kind === "all").map(item),
        ...(spaces.length ? [{ type: "separator" }, { type: "label", label: "Spaces" }, ...spaces.map(item)] : []),
        ...(projects.length ? [{ type: "separator" }, { type: "label", label: "Projects" }, ...projects.map(item)] : []),
      ], { anchor: lens, align: "start" });
    };

    /**
     * The values a place's chats would lack, read up its chain (All chats, its Space, the place): the narrowest place
     * wins, so a value kept beneath is no gap. None where they cannot be read: the server turns it on regardless, and its
     * connector waits for them. @param {string} k
     */
    async function missingAt(k) {
      const need = asks.filter((/** @type {any} */ a) => a.required && a.default == null);
      if (!need.length) return [];
      const p = byKey.get(k);
      const chain = [...new Set(["all", ...(p?.space ? [p.space] : []), k])];
      try {
        const kept = await Promise.all(chain.map(async (c) => (await api(`/plugins/installed/${enc(v.id)}/values?place=${enc(c)}`))?.values || {}));
        return need.filter((/** @type {any} */ a) => !kept.some((x) => x[a.key] !== undefined && x[a.key] !== "")).map((/** @type {any} */ a) => String(a.title || a.key));
      } catch {
        return [];
      }
    }
    /** Turned on at a place, once its chats would have the values it needs. @param {string} k @param {boolean} [withHooks]  said only where you chose */
    async function turnOn(k, withHooks) {
      say("");
      const missing = await missingAt(k);
      if (missing.length) {
        say(`${title} needs ${joinAnd(missing)} for ${nameOf(k)} first: fill ${missing.length === 1 ? "it" : "them"} in under Values for ${nameOf(k)}, then Save values.`);
        valuesAt = k;
        void readValues();
        return;
      }
      await turn(k, true, withHooks);
    }
    /**
     * Turned on or off at a place; its hooks there only where you chose (`withHooks`), so they stay as they run. Newly
     * on there — not its hooks switched where it is on already —, its setup there follows.
     * @param {string} k @param {boolean} on @param {boolean} [withHooks]
     */
    async function turn(k, on, withHooks) {
      say("");
      const was = stateAt(k).on;
      try {
        await api(`/plugins/installed/${enc(v.id)}/on`, { method: "POST", body: { place: k, on, ...(withHooks === undefined ? {} : { hooks: withHooks }) } });
        wrote();
        onToast(on && was && withHooks !== undefined
          ? `${title}'s ${one ? "hook" : "hooks"} ${withHooks ? (one ? "runs" : "run") : one ? "is off" : "are off"} in ${nameOf(k)}, from each chat's next message.`
          : `${title} is ${on ? "on" : "off"} for ${nameOf(k)}, from each chat's next message.`);
        if (on && !was) turnOpen = false;
        // Gone on to its setup, the sheet closed: closing told the page.
        if (on && !was && setUp(v, k, v.id)) return;
        await reload();
      } catch (e) { say(errText(e)); }
    }

    const update = button({ label: "Update", variant: "default", size: "sm", writes: true, onClick: async () => {
      say("");
      try {
        await api(`/plugins/installed/${enc(v.id)}/update`, { method: "POST", body: {} });
        onToast(`${title} is updated.`);
        await reload();
      } catch (e) { say(errText(e)); }
    } });
    const details = /** @type {HTMLDetailsElement} */ (h("details", { class: "plg-details" }, h("summary", {}, "Details"),
      h("dl", { class: "plg-kv" },
        h("dt", {}, "Comes from"), h("dd", {}, `${v.marketplace || v.from}${v.sha ? ` at ${String(v.sha).slice(0, 7)}` : ""}`),
        ...(v.root ? [h("dt", {}, "Its folder"), h("dd", { class: "plg-mono" }, v.root)] : []),
        ...(v.data ? [h("dt", {}, "Its data folder"), h("dd", { class: "plg-mono" }, v.data)] : []),
        ...(v.parts.notHere?.length ? [h("dt", {}, "Not supported here"), h("dd", {}, ...v.parts.notHere.map((/** @type {string} */ l) => h("div", {}, l)))] : []))));
    details.open = detailsOpen;
    details.addEventListener("toggle", () => { detailsOpen = details.open; });
    body.replaceChildren(
      ...(v.pending
        ? [h("div", { class: "plg-update", role: "status" },
            h("p", {}, h("b", {}, `Version ${v.pending.version || v.pending.sha} is ready.`), ` It changes what runs: ${v.pending.words}. The version in use stays until you update.`),
            update)]
        : []),
      part("where", "Where it's on", [
        h("div", { class: "plg-where" }, ...rows),
        ...(chatsLine ? [h("p", { class: "plg-hint" }, chatsLine)] : []),
        ...(nowhere ? [h("p", { class: "plg-hint" }, "On nowhere yet: it brings nothing to any chat until you turn it on for a place.")] : []),
        card,
      ], [turnBtn]),
      ...(asks.length ? [part("values", h("span", { class: "plg-values-h" }, h("b", {}, "Values for"), lens), [valuesHost])] : []),
      part("adds", "What it adds", [partsList(v, { installed: true, loads, onConnectors: onConnectors ? () => { s.close(); onConnectors(); } : null })]),
      part("cost", "Cost", [h("p", { class: "plg-cost" }, costWords(v.weight))]),
      details,
      err);
    const check = button({ label: "Check for updates", variant: "ghost", size: "sm", icon: "refreshCw", writes: true, onClick: async () => {
      check.setAttribute("disabled", "");
      say("");
      try {
        const r = await api(`/plugins/installed/${enc(v.id)}/check`, { method: "POST", body: {} });
        onToast(!r.newer ? `${title} is up to date.` : r.applied ? `${title} is updated: only its words changed.` : `${title} has a newer version that changes what runs: it waits for your Update.`);
        await reload();
      } catch (e) {
        say(errText(e));
      } finally {
        // Pressed again where the sheet stands as it was: the read after it failed, said by `reload` (the review of 12-10).
        check.removeAttribute("disabled");
      }
    } });
    const remove = button({ label: "Uninstall…", variant: "ghost", size: "sm", icon: "trash2", class: "plg-danger", writes: true, onClick: () => uninstall(v) });
    foot.replaceChildren(check, remove, h("span", { class: "plg-grow" }), button({ label: "Close", variant: "outline", size: "sm", onClick: () => s.close() }));
    if (!asks.length) return;
    // Typed into and not saved, at the place shown, asking the same: the same fields, as they stand.
    const kept = valuesShown;
    if (kept && kept.place === valuesAt && kept.asks === askKey && JSON.stringify(kept.fields.read()) !== kept.read) drawValues(kept.fields);
    else void readValues();
  }

  /**
   * Uninstall…: one dialog (mock 22). Its copy and its values go, and it is off everywhere; what it saved while it ran
   * stays unless ticked. Cancel, ×, Esc or a click outside backs out with nothing done.
   * @param {any} v
   */
  function uninstall(v) {
    const title = String(v.title || v.name);
    const gone = goneWords(v);
    const tickBox = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox" }));
    const d = dialog({
      title: `Uninstall ${title}?`,
      description: `Its copy and the values kept for it go, and it's turned off everywhere${gone ? `: ${gone} leave every chat` : ""}.`,
      body: v.data ? h("label", { class: "plg-tick plg-data-tick" }, tickBox, h("span", {}, "Also delete what it saved while it ran", h("span", { class: "plg-mono" }, v.data))) : null,
      actions: [
        { label: "Cancel", variant: "outline", onClick: () => d.close(true) },
        { label: "Uninstall", variant: "destructive", onClick: () => {
          d.close(true);
          void (async () => {
            say("");
            try {
              await api(`/plugins/installed/${enc(v.id)}${v.data && tickBox.checked ? "?data=1" : ""}`, { method: "DELETE" });
              onToast(`${title} is uninstalled.`);
              wrote();
              s.close();
            } catch (e) { say(errText(e)); }
          })();
        } },
      ],
    });
  }

  /**
   * How its connectors' tools load for Filament's agent where it is shown, by each row's name: the rows of the place it
   * was opened at, else All chats'; none where it is not on there, or they cannot be read. @param {any} v
   */
  async function loadsOf(v) {
    if (!(v.parts?.servers || []).length) return null;
    try {
      const r = await api(`/mcp-servers?scope=${enc(place || "all")}`);
      return new Map((r?.servers || []).filter((/** @type {any} */ x) => x.plugin === v.id).map((/** @type {any} */ x) => [String(x.name), loadOf(x)]));
    } catch {
      return null;
    }
  }

  let shownId = id;
  /** The installed plugin read — itself, where it is on, its connectors' rows — and drawn. */
  async function draw() {
    const v = await api(`/plugins/installed/${enc(shownId)}`);
    const [where, loads] = await Promise.all([api(`/plugins/installed/${enc(shownId)}/where`), loadsOf(v)]);
    paintInstalled(v, where, loads);
  }
  /** Drawn again after a change made here, which the page hears — read again or not. */
  async function reload() {
    wrote();
    try {
      await draw();
      done();
    } catch (e) { say(errText(e)); }
  }
  /** A read that failed before anything was drawn: its words, and Close. @param {any} e */
  const failed = (e) => {
    body.replaceChildren(err);
    say(errText(e));
    foot.replaceChildren(h("span", { class: "plg-grow" }), button({ label: "Close", variant: "outline", size: "sm", onClick: () => s.close() }));
  };

  void (async () => {
    try {
      if (id) return await draw();
      const [v, projects, own] = await Promise.all([
        api("/plugins/preview", { method: "POST", body: { from, name } }),
        api("/memory/projects").catch(() => null),
        api("/spaces/own").catch(() => null),
      ]);
      if (v.installed) {
        shownId = v.id;
        return await draw();
      }
      paintAdd(v, placesFrom(projects, own));
    } catch (e) {
      failed(e);
    }
  })();
  return s;
}
