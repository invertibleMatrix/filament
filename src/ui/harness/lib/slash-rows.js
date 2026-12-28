// @ts-check
// What the `/`, `@`, `#` and `$` lists of the box hold (AgentPlanUX §5.8), in plain rows, for the page's panel
// (composer/slash.js) and for the phone's app: the commands in their groups (`commandRows`), a coding agent's own
// (`agentCommandRows`), the way to the model (`modelRow`), your saved agents (`cardRows`), past chats (`chatRows`), the
// project's files and folders (`mentionRows`) and names (`symbolRows`), and the skills (`skillRows`); each kind's tile
// (`KINDS`), a list's head and what it says with nothing to show (`listHead`, `listEmpty`).
import { FLOW_WORD, flowWordsOf } from "./flow-words.js";
import { chatTag, fileTag, listedSkills } from "./labels.js";
import { WORDS } from "./words.js";

/** The chats' section where the chat's model has no memory tools to load a tagged one: picked, it is pasted in at Send. */
export const PASTED_IN = "Pasted in at Send — this chat has no memory tools";

/**
 * A row of the panel. `again`: picked, it is typed in and the panel opens on what it names (a folder's files).
 * @typedef {{ label: string, insert: string, detail?: string, prefixLine?: string, picker?: string, section?: string, mono?: boolean, kind?: string, tag?: string, again?: boolean }} Row
 */

/**
 * What an `@` typed holds: a path, and the lines after it (`#L10`, `#L10-40`) that the file picked carries — of a
 * range half typed (`#L10-`), what is whole.
 * @param {string} query
 */
export function mentionParts(query) {
  const at = query.indexOf("#");
  if (at < 0) return { path: query, range: "" };
  const m = /^L(\d+)(?:-(\d+))?/i.exec(query.slice(at + 1));
  return { path: query.slice(0, at), range: m ? `#L${m[1]}${m[2] ? `-${m[2]}` : ""}` : "" };
}

/** Each kind's tile: its glyph and its color. */
export const KINDS = /** @type {Record<string, { icon: string, tone: string }>} */ ({
  command: { icon: "squareSlash", tone: "var(--color-sys-gray)" },
  agent: { icon: "bot", tone: "var(--color-sys-purple)" },
  model: { icon: "sparkles", tone: "var(--color-sys-gray)" },
  card: { icon: "atSign", tone: "var(--color-sys-purple)" },
  "agent-command": { icon: "squareSlash", tone: "var(--color-sys-purple)" },
  file: { icon: "fileText", tone: "var(--color-sys-blue)" },
  folder: { icon: "folder", tone: "var(--color-sys-blue)" },
  symbol: { icon: "code", tone: "var(--color-sys-green)" },
  session: { icon: "messageSquare", tone: "var(--color-sys-indigo)" },
  skill: { icon: "wandSparkles", tone: "var(--color-sys-pink)" },
});

/**
 * Where an `@` stands: at the start of a message, where a tag addresses a saved agent (`agents`), or later in a message
 * to the main agent, where it names one for it to use (`use`, L28).
 * @typedef {{ agents?: boolean, use?: boolean }} MentionAt
 */

/** What a list finds, for its head. @param {string} kind  "/", "@", "#" or "$" @param {MentionAt} [at] */
export function listHead(kind, at = {}) {
  if (kind === "@" && at.agents) return "Agents, chats and files";
  if (kind === "@" && at.use) return "For your agent to use";
  return { "/": "Commands", "@": "Chats and files", "#": WORDS.pastChats, $: "Skills" }[kind] || "Suggestions";
}

/** What a list says with nothing to show. @param {string} kind @param {MentionAt} [at] */
export function listEmpty(kind, at = {}) {
  if (kind === "@" && (at.agents || at.use)) return "No matching agents, chats or files";
  return { "/": "No matching commands", "@": "No matching chats or files", "#": "No past chats match", $: "No skills yet — Library › Skills adds them" }[kind] || "Nothing matches";
}

/**
 * What picking a command puts in the box: its own words, up to where yours begin (`/btw <question>` gives `/btw `), so
 * the name of what to type is never sent as if it were typed.
 * @param {string} command
 */
export const typedOf = (command) => `${command.split(/\s*</)[0]} `;

const workflowCommand = `${FLOW_WORD} <words>`;
const oldWorkflowCommand = "/flow <words>";

/** The commands typed most, first in the `/` list (the design pass of 10-24, UX7). */
const EVERYDAY = Object.freeze(["/btw <question>", "/steer-fork <message>", "/subagent <task>", "/status", "/cost", "/help", workflowCommand, "/plan <words>", "/craft <words>", "/settings"]);
/**
 * The four that make room, next, each saying how it differs from the others.
 * @returns {[string, string][]}
 */
const roomWays = () => [
  ["/compaction", "Asks first: the card with every way to make room, what each keeps and costs; you choose"],
  ["/compact", "Now, no card: the chat's own way — one summary, or an instant fold; a coding agent compacts its own context, told what to keep; Undo until the next message"],
  ["/autofit", "Just enough: only the oldest turns the window needs, never more"],
  ["/autocompact", "Makes no room now: where this chat's line stands, said in tokens"],
];

/**
 * The `/` list's commands in groups (UX7): Everyday, then Make room — its four each saying how it differs —, then the
 * rest under their catalogue groups' names, in the catalogue's order. Every command is listed once, a pick typing its
 * own words (`typedOf`); typing keeps each group's matches.
 * @param {{ words?: any, groups?: { title?: string, commands?: any[] }[], commands?: any[] }} catalog @param {string} q  lower-cased
 * @returns {Row[]}
 */
export function commandRows(catalog, q) {
  const groups = catalog.commands?.length ? [{ title: "Commands", commands: catalog.commands }] : catalog.groups || [];
  const all = groups.flatMap((g) => (g.commands || []).map((c) => ({ c, group: String(g.title || "Commands") })));
  /** @param {any} c */
  const nameOf = (c) => {
    const name = String(c.command || `/${c.name || c}`);
    // Paired machines may still send the old catalogue. The composer handles both spellings.
    return name === oldWorkflowCommand ? workflowCommand : name;
  };
  const room = new Map(roomWays());
  /** @type {Map<string, string>} */
  const lead = new Map();
  for (const k of EVERYDAY) lead.set(k, "Everyday");
  for (const k of room.keys()) lead.set(k, "Make room");
  const order = ["Everyday", "Make room", ...new Set(all.map((x) => x.group))];
  const rowOf = (/** @type {{ c: any, group: string }} */ x) => {
    const name = nameOf(x.c);
    return /** @type {Row} */ ({ section: lead.get(name) || x.group, kind: "command", label: name, insert: typedOf(name), detail: room.get(name) || x.c.summary || "", mono: true });
  };
  const rows = all.filter(({ c }) => {
    const name = nameOf(c);
    return !q || name.toLowerCase().includes(q) || (name === workflowCommand && oldWorkflowCommand.includes(q));
  }).map(rowOf);
  /** The lead groups in their own order, the commands' order within each. */
  const rank = (/** @type {Row} */ r) => {
    const at = r.section === "Everyday" ? EVERYDAY.indexOf(r.label) : r.section === "Make room" ? [...room.keys()].indexOf(r.label) : 0;
    return order.indexOf(String(r.section)) * 1000 + at;
  };
  return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
}

/**
 * A coding agent's own commands (AC1-6), under its name: they go to the agent as the message's text.
 * @param {{ agent?: string, commands?: { name: string, description?: string, hint?: string }[] } | null} got  `GET /runs/:id/agent-commands`
 * @param {string} q  lower-cased @returns {Row[]}
 */
export function agentCommandRows(got, q) {
  const section = `${got?.agent || "The agent"}'s commands`;
  // The composer handles both Workflow spellings before it sends anything to the agent.
  return (got?.commands || []).filter((c) => flowWordsOf(`/${c.name}`) == null && (!q || String(c.name).toLowerCase().includes(q)))
    .map((c) => ({ section, kind: "agent-command", label: `/${c.name}`, insert: `/${c.name} `, detail: c.description || c.hint || "", mono: true }));
}

/**
 * Your saved agents, by tag or name: choosing one writes its tag, and the message is then that agent's — or, later in a
 * message to the main agent (HarnessV4_OneAgent_Plan OA2), the main agent is told to use it; nothing starts at Send.
 * @param {readonly { tag: string, name: string, goodFor?: string }[]} cards @param {string} q  lower-cased @returns {Row[]}
 */
export const cardRows = (cards, q) =>
  cards.filter((c) => !q || c.tag.includes(q) || c.name.toLowerCase().includes(q))
    .map((c) => ({ section: "Agents", kind: "card", label: c.name, tag: `@${c.tag}`, insert: `@${c.tag} `, detail: c.goodFor }));

/**
 * Past chats: picked, one is tagged where it was typed — its id for the model to load where it needs it, nothing pasted
 * in at Send; where the chat's model has no memory tools (`tools` false), its visible first line pastes it in at Send.
 * @param {{ sessions?: { id: string, title?: string, preview?: string }[] } | null} got  `GET /memory/sessions`
 * @param {boolean} tools @returns {Row[]}
 */
export const chatRows = (got, tools) =>
  (got?.sessions || []).map((s) => {
    const label = String(s.title || s.preview || s.id);
    return tools
      ? { section: WORDS.chats, kind: "session", label, insert: `${chatTag(label, String(s.id))} `, detail: s.id }
      : { section: PASTED_IN, kind: "session", label, insert: "", detail: s.id, prefixLine: `@mem load ${s.id}` };
  });

/**
 * The project's files and folders an `@` names: by the letters typed, in order, or once a folder's `/` is typed, what it
 * holds. The message carries the path alone (the owner's of 11-04), in quotes where it is no bare one (`fileTag`): a
 * file picked with the lines typed after it (`range`); a folder picked is typed in, and the list opens on what it holds.
 * @param {{ under?: string, files?: { name?: string, path: string }[], folders?: { name: string, path: string }[] } | null} got  `GET /files/mentions`
 * @param {string} range  `mentionParts`' lines @returns {Row[]}
 */
export function mentionRows(got, range) {
  const under = got?.under ? String(got.under) : "";
  const inside = under ? `In ${under}` : "";
  /** @type {Row[]} */
  const files = (got?.files || []).map((f) => ({ section: inside || "Files", kind: "file", label: f.name || f.path, insert: `${fileTag(String(f.path))}${range} `, detail: f.path, mono: true }));
  // A folder whose tag needs quotes is tagged whole: no word typed after a quote goes on searching in it.
  /** @type {Row[]} */
  const folders = (got?.folders || []).map((d) => {
    const tag = fileTag(String(d.path));
    const bare = !tag.startsWith('@"');
    return { section: inside || "Folders", kind: "folder", label: `${d.name}/`, insert: bare ? tag : `${tag} `, again: bare, detail: d.path, mono: true };
  });
  return under ? [...folders, ...files] : [...files, ...folders];
}

/**
 * The project's names an `@#` asks for: what the chat's language servers know by the name typed, each a row whose pick
 * tags its file with its lines (`@src/a.js#L10-40`) — the chip that opens it there.
 * @param {{ symbols?: { name: string, kind: string, path: string, line?: number, end?: number, container?: string }[] } | null} got  `GET /lsp/symbols`
 * @returns {Row[]}
 */
export const symbolRows = (got) =>
  (got?.symbols || []).map((s) => {
    const lines = s.line ? `#L${s.line}${Number(s.end) > s.line ? `-${s.end}` : ""}` : "";
    return { section: "Symbols", kind: "symbol", label: String(s.name), insert: `${fileTag(String(s.path))}${lines} `, detail: `${s.kind}${s.container ? ` in ${s.container}` : ""} · ${s.path}${s.line ? `:${s.line}` : ""}`, mono: true };
  });

/** The `$` list's sections. */
export const SKILL_SECTIONS = Object.freeze({ on: "Always on in this chat", off: "Tag to load it for this message", plugin: "From your plugins" });

/**
 * The `$` list's rows from the skills route's answer (`GET /skills?place=`): yours on at the chat's place, then yours
 * off there — a call loads one for its turn alone (agent/skills.js `withCalled`) —, then the skills of the plugins on
 * there. A pick writes `$<name> `. Typing keeps the names that hold it, and the descriptions with a word that starts
 * with it, three characters on: `$5` and `$HO` are a price and a variable half typed, never "Opus 5.5" and "How"
 * (the Hunter's of 10-28). A word typed with no lower-case letter keeps only the names that start with it as written:
 * `$HOME` and `$5` name nothing, `$D` and `$3` a skill named Deploy or 3d-print (the Hunter's of 10-28: a name may
 * start with a capital or a digit).
 * Filament's own are its index alone (`listedSkills`); another's name, typed whole, loads it all the same.
 * @param {{ skills?: { name: string, description?: string, guide?: boolean, on?: { on?: boolean } }[], plugins?: { name: string, title?: string, on?: boolean, skills?: string[] }[] } | null} got
 * @param {string} q  lower-cased
 * @param {string} [typed]  as typed
 * @returns {Row[]}
 */
export function skillRows(got, q, typed = q) {
  const exact = !!typed && !/[a-z]/.test(typed);
  const has = (/** @type {unknown} */ s) => !q || (exact ? String(s || "").startsWith(typed) : String(s || "").toLowerCase().includes(q));
  const word = q.length >= 3 && !exact ? new RegExp(`(?:^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) : null;
  const told = (/** @type {unknown} */ s) => !q || (!!word && word.test(String(s || "").toLowerCase()));
  const row = (/** @type {string} */ name, /** @type {string} */ detail, /** @type {string} */ section) =>
    /** @type {Row} */ ({ section, kind: "skill", label: `$${name}`, insert: `$${name} `, detail, mono: true });
  const yours = listedSkills(got?.skills).filter((s) => s && s.name && (has(s.name) || told(s.description)));
  return [
    ...yours.filter((s) => s.on?.on).map((s) => row(s.name, String(s.description || ""), SKILL_SECTIONS.on)),
    ...yours.filter((s) => !s.on?.on).map((s) => row(s.name, String(s.description || ""), SKILL_SECTIONS.off)),
    ...(got?.plugins || []).filter((x) => x?.on).flatMap((x) => (x.skills || []).filter(has).map((n) => row(n, String(x.title || x.name), SKILL_SECTIONS.plugin))),
  ];
}

/**
 * The `/` list's way to the model (the Designer's of 10-28, on the owner's "anywhere in the harness where model picker
 * is used, have it use our standard model picker"): one row, Change the model…, last — with nothing typed, words
 * "model" holds, or words the picker's search finds a model for (`/opus`, `/glm`, `/fast`, `/1m`) — which opens the
 * box's picker on them. Never a list of models.
 * @param {{ modelMatches?: (query: string) => boolean, modelKey?: () => string, onOpenModel?: (query: string) => void }} cb
 * @param {string} query @returns {Row[]}
 */
export function modelRow(cb, query) {
  if (!cb.onOpenModel) return [];
  const q = query.trim().toLowerCase();
  if (q && !"model".includes(q) && !cb.modelMatches?.(q)) return [];
  const key = cb.modelKey?.() || "";
  const searched = q && !"model".includes(q);
  return [{ section: "Model", kind: "model", label: "Change the model…", insert: "", picker: searched ? query.trim() : "", detail: searched ? `Opens the model picker on “${query.trim()}”` : `Opens the model picker${key ? ` · ${key}` : ""}` }];
}
