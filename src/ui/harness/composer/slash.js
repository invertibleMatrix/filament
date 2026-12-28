// @ts-check
// The slash and mention panels (AgentPlanUX §5.8): `/` lists commands and agents; `@` lists your saved
// agents first where a tag would address them — at the start of a message, among its leading tags (HarnessV4_Tasks
// E15 step 2) — and later in a message to the main agent, where a tag names an agent for the main agent to use
// (HarnessV4_OneAgent_Plan OA2, L28) — then sessions, and the project's files and folders by the letters typed, in
// order (the owner's of 11-04: "press @ and tag the files from a project"): a folder picked opens on what it holds, and
// lines typed after a path (`#L10-40`) ride on the file picked; `@#` and a name lists the project's names its language
// servers know, a pick tagging the name's file with its lines (the owner's LSP of 11-04); `#` lists sessions. Typing filters; arrows
// move, Enter inserts, Esc closes. `$` lists the skills (the owner's of 10-28: "put the skill behind $ symbol so that to
// are easy to find and load"): those on in the chat, then the Library's off here — a pick writes `$<name>`, and the
// message loads it for its turn —, then the on plugins'; a `$` that names none (`$PATH`, `$5`) shows no panel. Selecting inserts the token — the harness writes what the model will actually see, never a hidden
// attachment: a past chat is tagged where it is typed, `[its title](chat:<id>)`, for the model to load by its memory
// tool where it needs it (the owner's word of 10-26, labels.js `chatTag`); in a chat whose model has no memory tools,
// it is pasted in at Send by the visible first line `@mem load <id>` (docs/COMMANDS.md).
// Drawn like Spotlight (HarnessV3 §15 item 92): a glass panel over the composer, the trigger and what it finds in its
// head, each row on a tile in its kind's color with the typed text marked in its name, the chosen row filled in the
// accent with the return key on it, and the keys along the foot. Since the design pass of 10-24 (UX7) the commands
// stand in groups (`commandRows`): Everyday first, then Make room — its four each saying how it differs — then the
// rest under their catalogue groups' names.
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { ICONS } from "../lib/icons.js";
import { noteSkillNames } from "../lib/labels.js";
import { agentCommandRows, cardRows, chatRows, commandRows, KINDS, listEmpty, listHead, mentionParts, mentionRows, modelRow, skillRows, symbolRows } from "../lib/slash-rows.js";

/** @typedef {import("../lib/slash-rows.js").Row} Row */

/**
 * The typed text marked in a row's name (the first match, case-insensitive).
 * @param {string} label @param {string} q
 */
function marked(label, q) {
  const at = q ? label.toLowerCase().indexOf(q) : -1;
  if (at < 0) return [label];
  return [label.slice(0, at), h("mark", { class: "slash-mark" }, label.slice(at, at + q.length)), label.slice(at + q.length)].filter((x) => x !== "");
}

/** How long the `$` list keeps the skills it read: one read for a word typed, a skill added in the Library seen soon. */
const SKILLS_FRESH_MS = 10_000;
/**
 * @param {{ onInsert: (text: string, o?: { prefixLine?: string }) => void, onToast?: (msg: string) => void, getChain?: () => string, getFolder?: () => string,
 *   onOpenModel?: (query: string) => void, modelMatches?: (query: string) => boolean, modelKey?: () => string, getAgentRun?: () => string | null, onActive?: (id: string | null) => void,
 *   getCards?: () => import("../lib/agent-cards.js").AgentCard[], memoryTools?: () => boolean, commands?: () => { command: string, summary: string }[] | null }} cb
 *   `onActive`: the highlighted row's id (the text field owns the focus and announces it), null when the panel closes;
 *   `getAgentRun`: on a coding agent's chat, a run of the agent's, whose session's commands the panel offers;
 *   `getCards`: your saved agents; `memoryTools`: false where the chat's model has no memory tools to load a tagged chat; `commands`: the only ones the box has, null for all; `onOpenModel`: the box's
 *   model picker, opened on the words typed (`modelMatches`: whether they find a model there; `modelKey`: its key)
 * @returns {{ el: HTMLElement, open: (kind: string, query: string, o?: { agents?: boolean, use?: boolean }) => void, move: (dir: number) => void, choose: () => boolean, close: () => void, isOpen: () => boolean }}
 */
export function createSlashPanel(cb) {
  const el = h("div", { class: "slash-panel hidden", role: "listbox", "aria-label": "Suggestions" });
  /** @type {Row[]} */
  let rows = [];
  let hi = 0;
  let kind = "";
  let typed = "";
  let seq = 0;
  let loading = false;
  /** The `@` panel is open where a tag would address a saved agent: they lead its rows. */
  let withAgents = false;
  /** The `@` stands later in a message to the main agent: a tag there names an agent for it to use (`usesIn`). */
  let withUse = false;

  /** The skills route's answer, read at most every SKILLS_FRESH_MS; typing filters it. @type {any} */
  let skillsGot = null;
  let skillsAt = 0;
  /** The chat it was read for ("" for none yet): the one box serves every chat, and each has its own on and off. */
  let skillsFor = "";
  /** Why an `@#` lists no name, where the servers said: none serves the project's files, one is starting. */
  let emptySaid = "";
  /** The `@` panel lists the project's names (`@#`): from files to names, or back, is a list of its own. */
  let asSymbols = false;
  /** The `@#` ask on its way: a key typed stops it, so a language server answers the newest alone. @type {AbortController | null} */
  let symbolsAsk = null;

  const paint = () => {
    /** @type {(HTMLElement | null)[]} */
    const out = [h("div", { class: "slash-head" },
      h("kbd", { class: "slash-trigger" }, kind || "/"),
      h("span", { class: "slash-head-title" }, typed ? h("span", { class: "slash-query" }, typed) : listHead(kind, { agents: withAgents, use: withUse })),
      h("span", { class: "slash-head-count" }, loading ? "Searching…" : rows.length ? `${rows.length} ${rows.length === 1 ? "result" : "results"}` : ""))];
    const list = h("div", { class: "slash-list" });
    let section = "";
    // After `@#`, the name typed is what a row's name holds.
    const q = (asSymbols ? typed.slice(1) : typed).toLowerCase();
    rows.forEach((r, i) => {
      if (r.section && r.section !== section) {
        section = r.section;
        list.append(h("div", { class: "slash-section" }, section));
      }
      const k = KINDS[r.kind || ""] || KINDS.command;
      list.append(h("button", {
        class: `slash-row${i === hi ? " on" : ""}`, type: "button", role: "option", id: `slash-row-${i}`, "aria-selected": i === hi ? "true" : "false",
        onclick: () => pick(i),
        onpointermove: () => { if (hi !== i) { hi = i; paintHi(); } },
      },
        h("span", { class: "slash-tile", style: `--tone:${k.tone}`, html: /** @type {any} */ (ICONS)[k.icon] || "" }),
        h("span", { class: "slash-text" },
          h("span", { class: `slash-label${r.mono ? " mono" : ""}` }, ...marked(r.label, q), r.tag ? h("span", { class: "slash-tagword" }, ...marked(r.tag, q)) : null),
          r.detail ? h("span", { class: "slash-detail" }, r.detail) : null),
        h("span", { class: "slash-enter", "aria-hidden": "true", html: ICONS.cornerDownLeft })));
    });
    if (!rows.length) list.append(h("div", { class: "slash-empty" }, h("span", { class: "slash-empty-ic", html: ICONS.search }), loading ? "Searching…" : emptySaid || listEmpty(kind, { agents: withAgents, use: withUse })));
    out.push(list);
    out.push(h("div", { class: "slash-foot" },
      h("span", { class: "slash-key" }, h("kbd", {}, "↑"), h("kbd", {}, "↓"), "to move"),
      h("span", { class: "slash-key" }, h("kbd", {}, "↵"), "to insert"),
      h("span", { class: "slash-key" }, h("kbd", {}, "esc"), "to close"),
      // A range after an agent's tag hands it that change as a patch (HarnessV4_Tasks E15 step 4).
      kind === "@" && withAgents ? h("span", { class: "slash-key slash-tip" }, h("kbd", {}, "since:v1.2"), "after a tag: it reads the changes since then") : null));
    el.replaceChildren(...out.filter(Boolean));
    el.querySelector(".slash-row.on")?.scrollIntoView({ block: "nearest" });
    cb.onActive?.(rows.length ? `slash-row-${hi}` : null);
  };
  /** Move the highlight without rebuilding the rows under the pointer. */
  const paintHi = () => {
    el.querySelectorAll(".slash-row").forEach((b, i) => {
      b.classList.toggle("on", i === hi);
      b.setAttribute("aria-selected", i === hi ? "true" : "false");
    });
    el.querySelector(".slash-row.on")?.scrollIntoView({ block: "nearest" });
    cb.onActive?.(rows.length ? `slash-row-${hi}` : null);
  };

  /** @param {number} i */
  function pick(i) {
    const r = rows[i];
    if (!r) return;
    // Change the model…: the typed /opus leaves the box, and the picker opens on it — never a model picked from here.
    if (r.picker != null) {
      cb.onInsert("");
      close();
      cb.onOpenModel?.(r.picker);
      return;
    }
    // A folder is typed in, and the panel opens on what it holds — anew: no row of the last search stays to be picked.
    if (r.again) {
      cb.onInsert(r.insert);
      void open(kind, r.insert.slice(kind.length), { agents: withAgents, use: withUse, anew: true });
      return;
    }
    cb.onInsert(r.insert, r.prefixLine ? { prefixLine: r.prefixLine } : undefined);
    close();
  }

  /** The coding agent's own commands, on a chat of one that has a run. @param {string} q */
  const agentCommands = async (q) => {
    const runId = cb.getAgentRun?.() || "";
    return runId ? agentCommandRows(await api(`/runs/${encodeURIComponent(runId)}/agent-commands`).catch(() => null), q) : [];
  };
  /** Past chats, by the words typed. @param {string} query */
  const sessions = async (query) =>
    chatRows(await api(`/memory/sessions?limit=20${query ? `&q=${encodeURIComponent(query)}` : ""}`).catch(() => null), cb.memoryTools?.() !== false);
  /**
   * The skills where this chat stands, else everywhere's (a chat not started yet) — null where they could not be read:
   * never everywhere's in a started chat's place, whose on and off differ (the Hunter's of 10-28).
   */
  const skillsHere = async () => {
    const chain = cb.getChain?.() || "";
    const got = await api(chain ? `/skills?place=${encodeURIComponent(`chat:${chain}`)}` : "/skills?place=all").catch(() => null);
    if (got) noteSkillNames([...(got.skills || []).map((/** @type {any} */ s) => String(s?.name || "")), ...(got.plugins || []).flatMap((/** @type {any} */ p) => (p?.skills || []).map(String))]);
    return got;
  };
  /** The project's files and folders by the letters typed (`/files/mentions`). @param {string} query */
  const files = async (query) => {
    const cwd = cb.getFolder?.() || "";
    const { path, range } = mentionParts(query);
    if (!cwd || !path) return [];
    return mentionRows(await api(`/files/mentions?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(path)}&limit=12`).catch(() => null), range);
  };
  /**
   * The project's names an `@#` asks for (`/lsp/symbols`) and, where none is found, why.
   * @param {string} name @returns {Promise<{ rows: Row[], said: string }>}
   */
  const symbols = async (name) => {
    symbolsAsk?.abort();
    symbolsAsk = null;
    const cwd = cb.getFolder?.() || "";
    if (!cwd) return { rows: [], said: "Pick the chat's folder first: its project's names are listed by its language servers" };
    if (!name) return { rows: [], said: "Type a name: the project's names its language servers know" };
    const chain = cb.getChain?.() || "";
    const ask = (symbolsAsk = new AbortController());
    const got = await api(`/lsp/symbols?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(name)}${chain ? `&chain=${encodeURIComponent(chain)}` : ""}`, { signal: ask.signal }).catch(() => null);
    if (symbolsAsk === ask) symbolsAsk = null;
    if (!got) return { rows: [], said: "The project's names could not be read" };
    const rows = symbolRows(got);
    return { rows, said: rows.length ? "" : String(got.said || "") || "No name like it in the project" };
  };

  /**
   * @param {string} k  "/", "@", "#" or "$"
   * @param {string} query
   * @param {{ agents?: boolean, use?: boolean, anew?: boolean }} [o]  `agents`: the `@` stands where a tag addresses a
   *   saved agent; `use`: later in a message to the main agent, where a tag names an agent for it to use;
   *   `anew`: a list of its own, not a refinement of the one shown (a folder picked opens on what it holds)
   */
  async function open(k, query, o = {}) {
    // A `$` before a word with no lower-case letter is a variable or a price (`$HOME`, `$5`) unless a skill the list
    // read is named so: nothing is asked for it, and with no list read, no panel (the Hunter's of 10-28).
    const exact = k === "$" && !!query && !/[a-z]/.test(query);
    if (exact && !skillsGot) return close();
    const names = k === "@" && query.startsWith("#");
    const reopened = kind !== k || o.anew === true || names !== asSymbols;
    asSymbols = names;
    if (!names) {
      symbolsAsk?.abort();
      symbolsAsk = null;
    }
    kind = k;
    typed = query;
    withAgents = k === "@" && o.agents === true;
    withUse = k === "@" && !withAgents && o.use === true;
    // The `$` panel shows once it has skills to list: a `$PATH` typed never flashes it.
    if (k !== "$") el.classList.remove("hidden");
    const q = query.toLowerCase();
    const mine = ++seq;
    // A first open says it is looking; a refinement keeps the rows it has until the new ones land.
    if (reopened && k !== "$") { rows = []; loading = true; paint(); }
    /** @type {Row[]} */
    let next = [];
    let said = "";
    try {
      if (names) {
        ({ rows: next, said } = await symbols(query.slice(1)));
      } else if (k === "/") {
        // On an agent's chat, the agent's own commands lead: they are what its chat is for.
        const only = cb.commands?.();
        next = only ? commandRows({ commands: only }, q) : [...(await agentCommands(q)), ...commandRows(await api("/commands"), q), ...modelRow(cb, query)];
      } else if (k === "@") {
        const agents = withAgents || withUse ? cardRows(cb.getCards?.() || [], q) : [];
        // A slow file search must not hold the chats back, or a slow chat search the files.
        /** @type {Row[][]} */
        const groups = [agents, [], []];
        rows = agents;
        loading = true;
        hi = 0;
        paint();
        let left = 2;
        await Promise.all([sessions(query), files(query)].map(async (search, i) => {
          const result = await search;
          if (mine !== seq || kind !== k) return;
          const selected = rows[hi];
          groups[i + 1] = result;
          rows = groups.flat();
          hi = selected ? rows.indexOf(selected) : 0;
          loading = --left > 0;
          paint();
        }));
        return;
      } else if (k === "#") {
        next = await sessions(query);
      } else if (k === "$") {
        // Read once a while: the word typed after a `$` that named none asks nothing more. Another chat, or this one once
        // it started, reads again: its skills are on and off where it stands (the Hunter's of 10-28).
        const here = cb.getChain?.() || "";
        if (!exact && (!skillsGot || skillsFor !== here || Date.now() - skillsAt > SKILLS_FRESH_MS)) {
          // One that could not be read is read again at the next `$`, never kept.
          skillsGot = await skillsHere();
          skillsAt = Date.now();
          skillsFor = here;
        }
        next = skillRows(skillsGot, q, query);
      }
    } catch {
      next = [];
    }
    if (mine !== seq || kind !== k) return;
    // A `$` that names no skill is a word of the message (`$PATH`, `$5`): no panel over it — nor over skills that could
    // not be read, which says nothing true.
    if (k === "$" && ((q && !next.length) || !skillsGot)) return close();
    el.classList.remove("hidden");
    rows = next;
    emptySaid = said;
    loading = false;
    hi = 0;
    paint();
  }

  const close = () => { el.classList.add("hidden"); kind = ""; typed = ""; rows = []; emptySaid = ""; loading = false; withAgents = false; withUse = false; asSymbols = false; symbolsAsk?.abort(); symbolsAsk = null; cb.onActive?.(null); };

  return {
    el,
    open,
    /** @param {number} dir */
    move(dir) { if (!rows.length) return; hi = (hi + dir + rows.length) % rows.length; paintHi(); },
    choose() { if (!kind || !rows.length) return false; pick(hi); return true; },
    close,
    isOpen: () => !!kind && !el.classList.contains("hidden"),
  };
}
