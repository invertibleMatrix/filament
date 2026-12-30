// @ts-check
// The Library (proposal_ux §4.15, phase 7): what Filament keeps for you across chats, each kind on a page of its own —
// Agents, Skills (HarnessV4_Skills_Plan S1-6), Memory, Plugins & Connectors (HarnessV4_SpacesPlugins_Plan
// B5's Plugins and the Connectors of the owner's word of 10-26, Settings › MCP servers before it, one page since the
// owner's of 11-09: a plugin brings connectors, and a connector is an MCP server without the rest), Accounts & limits
// (ui-limits: every coding agent account's plan at once); Artifacts keeps its page (`#/artifacts`). A full-frame screen over
// the conversation, as Settings is: the crumb "Library › <page>" — "Library › Skills › <name>" on a skill's own page,
// with Back to Skills — with Back to chat, its
// title and line, then the page. The left bar's Library rows open it, and Settings keeps a row where each page left;
// a Settings search result that lives here opens here, lit (settings/search.js).
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { libraryOf, libraryPage, routeFor } from "../lib/router.js";
import { holdJump, lightRow, takeJump } from "../settings/search.js";
import { renderLibraryAgents } from "./agents.js";
import { renderSkills, skillsPlace } from "./skills.js";
import { renderSkillPage } from "./skill-page.js";
import { renderMemoryBrowser } from "./memory.js";
import { renderPlugins, tabOf } from "./plugins.js";
import { renderAccounts } from "./accounts.js";
import { AGENTS_LABEL } from "../../lib/agents-page.js";
import { machineCrumb } from "../lib/machine-chip.js";

/** The Library's pages (router.js LIBRARY_PAGES), in the left bar's order: its name, glyph and line. */
export const LIBRARY = Object.freeze({
  agents: Object.freeze({
    label: AGENTS_LABEL,
    icon: "atSign",
    // U13's one page: the words a newcomer reads first (the owner's vibe coder of 10-20), short (the owner's of 11-09).
    line: "Orchestrators you pick in a chat's model picker, and worker agents any chat can ask. Nothing here starts anything: you do that in a chat.",
  }),
  // HarnessV4_Skills_Plan S1-6 (the Designer's of 10-27), Product's Library redesign of 12-10: the list writes its own
  // line, with an example of yours and How skills work (library/skills.js).
  skills: Object.freeze({
    label: "Skills",
    icon: "wandSparkles",
    line: "How-tos your agents follow. Any skill works when you tag it in a message. Keep the few you use all the time always on, so the agent knows them in every chat.",
  }),
  memory: Object.freeze({
    label: "Memory",
    icon: "brain",
    line: "What memory knows, everywhere and in each workspace, how sure it is, and your word on it. How it behaves — in new chats, the model it learns with, its engine — is in Settings › Memory.",
  }),
  // HarnessV4_SpacesPlugins_Plan B5 (the Designer's §6 D) and the Connectors of the owner's word of 10-26, one page
  // since the owner's of 11-09, in three tabs since Product's Library redesign of 12-10 (library/plugins.js).
  plugins: Object.freeze({
    label: "Plugins & Connectors",
    icon: "puzzle",
    line: "Let your agents use other services and tools. A connector links one service, like GitHub or Linear. A plugin bundles connectors with skills, commands and more. Every agent in a chat can use what's on here: Filament's own, Claude Code, Codex and Cursor.",
  }),
  // ui-limits (the owner's design of 11-30): every coding agent account's plan at once.
  accounts: Object.freeze({
    label: "Accounts & limits",
    icon: "gauge",
    line: "How much of each coding agent's plan is left, when it resets, and what is spending it now, as each agent reports it.",
  }),
});

/**
 * Plugins & Connectors while it is on screen: another of its tabs' addresses — Back to the tab before, a connector's
 * row's plugin — shows in place, as a Space's tabs do, its lists not read again. @type {{ root: HTMLElement, page: ReturnType<typeof renderPlugins> } | null}
 */
let pluginsOnScreen = null;

/**
 * @param {HTMLElement} host  the conversation's frame
 * @param {{ page: string, scope?: string, part?: string }} at  the page, and the workspace Library › Memory opens on,
 *   the plugin Plugins & Connectors opens, the skill whose page Skills opens; `part`: the part of the page its address
 *   named (a tab of Plugins & Connectors: `connectors`, `installed-plugins`, `get-plugins`)
 * @param {{ onClose: () => void, onToast?: (msg: string, kind?: string) => void, getChain?: () => string | undefined,
 *   onChanged?: () => void, start?: string | null, onCrafter?: (chat: import("./skill-page.js").CrafterChat, cwd: string) => void,
 *   accounts?: Omit<Parameters<typeof renderAccounts>[1], "acts" | "onToast"> }} cb
 *   `onChanged`: an agent or an orchestrator changed; `start`: what Agents opens on ("new", "new-orchestrator"); `accounts`: what Accounts & limits reads and does (the app's accounts and agents keepers, its
 *   sheets, Now)
 */
export function renderLibrary(host, at, cb) {
  const page = /** @type {keyof typeof LIBRARY} */ (Object.hasOwn(LIBRARY, at.page) ? at.page : "agents");
  const it = LIBRARY[page];
  // A result or a door held for this page, or for a part of it (Connectors, on Plugins & Connectors).
  const taken = takeJump((s) => libraryPage(libraryOf(s)?.page) === page);
  const was = host.querySelector(":scope > .library");
  // Another tab of Plugins & Connectors on screen, nothing held for it (a door's place, a result to light): in place.
  if (page === "plugins" && !taken && pluginsOnScreen && was && pluginsOnScreen.root === was) {
    pluginsOnScreen.page.show(tabOf(at), { open: at.scope || null });
    return;
  }
  pluginsOnScreen = null;
  was?.remove();
  const acts = h("span", { class: "lib-top-acts" });
  // A page's own acts beside its title: Agents' New orchestrator… and New agent….
  const titleActs = h("span", { class: "lib-title-acts" });
  const body = h("div", { class: "lib-body" });
  // One skill's own page: its tag after the page's in the crumb, its tag and words in the title.
  const skill = page === "skills" && at.scope ? at.scope : "";
  const title = h("h2", { class: "lib-title" }, skill ? `$${skill}` : it.label);
  const line = h("p", { class: "lib-line" }, skill ? "" : it.line);
  const titleRow = h("div", { class: "lib-title-row" }, title, titleActs);
  const sep = () => h("span", { class: "lib-crumb-sep", "aria-hidden": "true" }, "›");
  const root = h("div", { class: "library", "data-page": page },
    h("div", { class: "settings-top lib-top" },
      h("span", { class: "settings-crumb lib-crumb" },
        machineCrumb(),
        h("span", { class: "lib-crumb-ic", "aria-hidden": "true", html: /** @type {any} */ (ICONS)[it.icon] || "" }),
        "Library", sep(), skill ? h("span", {}, it.label) : h("span", { class: "lib-crumb-at" }, it.label),
        ...(skill ? [sep(), h("span", { class: "lib-crumb-at" }, `$${skill}`)] : [])),
      acts),
    h("div", { class: "lib-scroll" },
      titleRow,
      line,
      body));
  host.append(root);
  /** A skill's page's title: its glyph before it, its Copy after. @param {string} name @param {string} words @param {{ glyph?: any, after?: any }} [o] */
  const head = (name, words, o = {}) => {
    title.replaceChildren(name);
    line.replaceChildren(words);
    titleRow.replaceChildren(...[o.glyph, title, o.after, titleActs].filter(Boolean));
  };
  // Back to Skills: on the place the list showed when the skill was opened, as a Space's door opens it (Hunter's find).
  const backToSkills = () => {
    const place = skillsPlace();
    if (place !== "all") holdJump({ section: "skills", start: place });
    location.hash = routeFor("library", { page: "skills" });
  };
  const back = skill
    ? h("button", { class: "ghost sm", type: "button", onclick: backToSkills }, "Back to Skills")
    : h("button", { class: "ghost sm", type: "button", onclick: cb.onClose }, "Back to chat");
  acts.append(back);
  // Agents has its New orchestrator… and New agent… beside its title.
  if (page === "agents") {
    const start = taken?.start || cb.start || null;
    renderLibraryAgents(body, { ...cb, start, acts: titleActs });
  } else if (skill) renderSkillPage(body, skill, { onToast: cb.onToast, onCrafter: cb.onCrafter, acts: titleActs, head, back: backToSkills });
  // Opened from a Space's Add to this Space… with its place chosen (`start`: "project:<id>").
  else if (page === "skills") renderSkills(body, { onToast: cb.onToast, start: taken?.start || cb.start || null, acts: titleActs, line });
  // On the tab its address names, Connectors where a door named it: a Space's or a project's with its place chosen
  // (`start`: "project:<id>"), a Settings result on a connector's row.
  else if (page === "plugins") {
    const tab = libraryOf(String(taken?.section || ""))?.page === "connectors" ? "connectors" : tabOf(at);
    pluginsOnScreen = { root, page: renderPlugins(body, { ...cb, tab, acts: titleActs, open: at.scope || null, connectors: { start: taken?.start || null, finish: taken?.finish || null } }) };
  } else if (page === "accounts") {
    if (cb.accounts) renderAccounts(body, { ...cb.accounts, onToast: cb.onToast, acts: titleActs });
  } else renderMemoryBrowser(body, { ...cb, scope: at.scope || null });
  if (taken) lightRow(body, taken);
}
