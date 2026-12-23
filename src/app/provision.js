// @ts-check
// A pack: a team of agents as a folder Filament loads at start (`filament start --pack <folder>`), to be handed on or
// kept in git. `pack.json` names it, the agent a chat opens with, whether the model picker is locked to it, and the
// settings and connectors its chats have; `agents.json` holds its agents, in the shape of the data folder's own file;
// `skills/` a copy of each skill they carry. Anything else in the folder is its own (a connector's program, reached as
// `${FILAMENT_PACK}/…`). Reading one writes nothing in it, and nothing of it is saved in the data folder. A credential
// is refused in a pack: a connector names the variable that holds it (`${NAME}`), filled from the environment Filament
// starts in.
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { copyTreeSync } from "../files/copy-tree.js";
import { removeEmptyDirSync, tryRemoveTreeSync } from "../files/remove-tree.js";
import { replaceFileSync } from "../files/replace-file.js";
import { composerOf, composerProblems, PACK_LOCKS } from "../core/pack.js";
import { CONFIG_SCHEMA } from "../core/schema.js";
import { keyIn } from "../core/redact.js";
import { hider } from "../core/app-secrets.js";
import { AGENT_CARDS_FILE, OWN_WORKERS, cardTag, createAgentCardStore } from "../services/agent-cards.js";
import { REFERENCE, SECRET_ENV_RE, credentialsMasked, lspSecretSlots, serverSlots } from "../services/config/secrets.js";
import { LSP_KNOB, MCP_KNOB, SECRET_MARK, startsServer } from "../services/mcp-servers.js";
import { SKILLS_ON, SKILLS_ON_SHIPPED, PLUGINS_ON, flatten, ownDefaults, readLayer, validateLayer } from "../services/session-settings.js";
import { skillHead } from "./skill-store.js";

export const PACK_FILE = "pack.json";
/** The version of a pack this Filament reads and writes. */
export const PACK_VERSION = 1;
const PACK_FIELDS = Object.freeze(["version", "name", "agent", "lock", "composer", "settings"]);
const NAME_MAX = 40;
/** The most files a pack's skills hold, and the most bytes together. */
const FILES_MOST = 5_000;
const BYTES_MOST = 200 * 1024 * 1024;
/** How much of a file is looked through for a key at once, and how much of it is read again with the next part. */
const PART = 1024 * 1024;
const AGAIN = 8 * 1024;
/** How a pack's settings name a switch of Settings › Experimental. */
const EXPERIMENTAL = "experimental.";
/** A variable a connector's text names: `${FILAMENT_PACK}`, the pack's own folder, or one of the environment's. */
const VARIABLE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const OWN_FOLDER = "FILAMENT_PACK";
/** What is never copied with a skill: another tool's folders, and a book's upload under way. */
const LEFT_OUT = /(^|\/)(\.git|node_modules|__pycache__|\.DS_Store|Thumbs\.db)(\/|$)|^\.library\/upload-/;

/** What of a connector or a language server a variable may stand in: what it starts with, never its words. */
const STARTS = Object.freeze(/** @type {Record<string, readonly string[]>} */ ({
  [MCP_KNOB]: ["command", "args", "env", "cwd", "url", "headers"],
  [LSP_KNOB]: ["command", "args", "initializationOptions", "settings"],
}));

/** @typedef {ReturnType<typeof createAgentCardStore>} CardStore */
/** What a connector is started with: its spec, its variables filled, and the ones not set, which keep it off. @typedef {{ spec: Record<string, any>, unset: string[] }} Start */
/**
 * A pack as Filament runs with it: its folder, its name, the agent chats open with and whether they stay on it, what
 * the message box shows (`composer`), its settings for chats (flat, each credential still by its variable's name), the `experimental` switches it turns, its
 * agents, the shipped agents it uses (`shipped`), its folder of skills, the variables that hold its credentials
 * (`keys`), and what stays off for want of one (`waits`). `start`: a connector as its program is started; `into`: a
 * chat's settings with the pack's own servers so, for a turn — or, `shown`, for a page: each as written; `hide`: a
 * text with none of its credentials' values in it.
 * @typedef {{ dir: string, name: string, agent: string | null, lock: boolean | "agent", composer: import("../core/pack.js").PackComposer | null, settings: Record<string, any>,
 *   experimental: Record<string, boolean>, cards: CardStore, shipped: string[], skills: { name: string, dir: string, names: string[] },
 *   keys: string[], waits: { server: string, names: string[] }[], start: (spec: any) => Start, into: (doc: any, o?: { shown?: boolean }) => any, hide: (text: string) => string }} Pack
 */

/** @param {unknown} e */
const said = (e) => String(/** @type {any} */ (e)?.message || e).replace(/\.$/, "");
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** A list of names in words. @param {readonly string[]} list */
const listed = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
/** @param {string} path */
const jsonAt = (path) => JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
/** @param {any} doc */
const text = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

/** Each string of a value with its variables filled. @param {any} v @param {(name: string) => string | undefined} read @param {Set<string>} missing @returns {any} */
const filled = (v, read, missing) =>
  typeof v === "string"
    ? v.replace(VARIABLE, (all, name) => {
        const got = read(name);
        if (got === undefined) missing.add(name);
        return got ?? all;
      })
    : Array.isArray(v)
      ? v.map((x) => filled(x, read, missing))
      : isObject(v)
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, filled(x, read, missing)]))
        : v;

/** An entry with the variables of what it starts with filled (`STARTS`). @param {string} path @param {any} entry @param {(name: string) => string | undefined} read @param {Set<string>} missing */
const filledIn = (path, entry, read, missing) => ({ ...entry, ...Object.fromEntries(STARTS[path].filter((k) => Object.hasOwn(entry, k)).map((k) => [k, filled(entry[k], read, missing)])) });

/** The places of a connector or a language server that can hold a credential, each with what stands there. @param {any} entry @returns {[string, string][]} */
const keyPlaces = (entry) => [
  ...serverSlots(entry).map(([held, k, where]) => /** @type {[string, string]} */ ([where, String(held[k])])),
  ...lspSecretSlots(entry).map(([held, k, way]) => /** @type {[string, string]} */ ([way.join("."), String(held[k])])),
];
/** The ones of them written out, not named by a variable. @param {any} entry */
const writtenOut = (entry) => keyPlaces(entry).filter(([, v]) => v !== "" && !REFERENCE.test(v)).map(([where]) => where);
/** The variables a value names. @param {any} v */
const namedIn = (v) => {
  /** @type {Set<string>} */
  const names = new Set();
  filled(v, () => undefined, names);
  return [...names];
};
/**
 * The variables that hold its credentials: those in a place one stands in, and any whose own name reads as one's. Each
 * is judged in its place as a value written there would be, since a reference alone reads as no credential.
 * @param {string} path @param {any} entry
 */
const keysOf = (path, entry) => {
  const names = namedIn(STARTS[path].map((k) => entry[k]));
  const mark = (/** @type {string} */ n) => `\u0001${n}\u0001`;
  const held = keyPlaces(filledIn(path, entry, mark, new Set())).map(([, v]) => ({ v, rest: credentialsMasked(v) }));
  return names.filter((n) => n !== OWN_FOLDER && (SECRET_ENV_RE.test(n) || held.some(({ v, rest }) => v.includes(mark(n)) && (rest === v || !rest.includes(mark(n))))));
};
/** What a connector writes as a variable that is none (`${user.token}`), where nothing else would fill it. @param {any} entry */
const noVariable = (entry) => {
  const left = filled([entry.command, entry.cwd, entry.url, entry.env, entry.headers], () => "", new Set());
  return /\$\{[^{}]*\}/.exec(JSON.stringify(left))?.[0] ?? "";
};

/**
 * What of a file looks like a key, or "": a text looked through a part at a time, one that is no text not at all.
 * @param {string} path
 */
function keyInFile(path) {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(PART + AGAIN);
    for (let at = 0, kept = 0; ; ) {
      const n = readSync(fd, buf, kept, PART, at);
      if (!n || (!at && buf.subarray(0, Math.min(n, 8192)).includes(0))) return "";
      const key = keyIn(buf.toString("utf8", 0, kept + n));
      if (key) return key;
      at += n;
      const end = kept + n;
      kept = Math.min(AGAIN, end);
      buf.copyWithin(0, end - kept, end);
    }
  } finally {
    closeSync(fd);
  }
}

/** What is no file of a pack's own beside its agents and skills: what is read apart, and what a tool keeps there. */
const READ_APART = new Set([PACK_FILE, AGENT_CARDS_FILE, "skills", ".saving", ".git", "node_modules"]);
/**
 * The other files of a pack's folder that hold what looks like a key — a connector's program, a note —, each in words:
 * looked for as it is saved or checked, never at a start.
 * @param {string} dir @returns {string[]}
 */
function keysBeside(dir) {
  /** @type {string[]} */
  const out = [];
  let files = 0;
  let bytes = 0;
  /** @param {string} at @param {boolean} [top] */
  const walk = (at, top = false) => {
    for (const e of readdirSync(at, { withFileTypes: true })) {
      if (files > FILES_MOST || bytes > BYTES_MOST) return;
      if (e.name === "node_modules" || (top && READ_APART.has(e.name))) continue;
      const path = join(at, e.name);
      if (e.isDirectory()) walk(path);
      else if (e.isFile()) {
        files += 1;
        bytes += statSync(path).size;
        const key = bytes > BYTES_MOST ? "" : keyInFile(path);
        if (key) out.push(`${relative(dir, path).split(sep).join("/")} holds what looks like a key (${key}): take it out before the folder is handed on`);
      }
    }
  };
  walk(dir, true);
  return out;
}

/** Why a connector of a pack is off, in words. @param {Pack["waits"][number]} w */
export const waitWords = (w) => `${w.server} stays off until ${listed(w.names)} ${w.names.length === 1 ? "is" : "are"} set in the environment Filament starts in`;

/**
 * The skills of a pack's folder, with what is wrong in them: each by its name, its folder and its files.
 * @param {string} dir @param {string[]} problems
 */
function skillsIn(dir, problems) {
  /** @type {Map<string, { name: string, dir: string }>} */
  const out = new Map();
  const root = lstatSync(dir, { throwIfNoEntry: false });
  if (!root) return out;
  if (root.isSymbolicLink() || !root.isDirectory()) {
    problems.push(`skills ${root.isSymbolicLink() ? "is a link: a pack holds its files themselves" : "is no folder"}`);
    return out;
  }
  let files = 0;
  let bytes = 0;
  /** @param {string} at */
  const walk = (at) => {
    for (const e of readdirSync(at, { withFileTypes: true })) {
      if (files > FILES_MOST || bytes > BYTES_MOST) return;
      const path = join(at, e.name);
      const shown = relative(resolve(dir, ".."), path).split(sep).join("/");
      if (e.isSymbolicLink() || lstatSync(path).isSymbolicLink()) problems.push(`${shown} is a link: a pack holds its files themselves`);
      else if (e.isDirectory()) walk(path);
      else if (e.isFile()) {
        files += 1;
        bytes += statSync(path).size;
        if (bytes > BYTES_MOST) return;
        const key = keyInFile(path);
        if (key) problems.push(`${shown} holds what looks like a key (${key}): take it out`);
      }
    }
  };
  /** @type {Map<string, string>} */
  const former = new Map();
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    // As the Library reads a folder of skills: what a system or a tool leaves in it is no skill.
    if (e.name.startsWith(".") || e.name === "node_modules") continue;
    const at = join(dir, e.name);
    if (lstatSync(at).isSymbolicLink()) problems.push(`skills/${e.name} is a link: a pack holds its files themselves`);
    else if (!e.isDirectory()) problems.push(`skills/${e.name} is no skill's folder`);
    else if (!existsSync(join(at, "SKILL.md"))) problems.push(`skills/${e.name} holds no SKILL.md`);
    else {
      walk(at);
      const { name, previous } = skillHead(at);
      if (previous) former.set(previous.toLowerCase(), name);
      const other = out.get(name.toLowerCase());
      if (other) problems.push(`two skills are named ${name}: skills/${basename(other.dir)} and skills/${e.name}`);
      else out.set(name.toLowerCase(), { name, dir: at });
    }
  }
  for (const [was, name] of former) if (out.has(was)) problems.push(`the skill ${name} was once named ${was}, which another skill of the pack is named`);
  if (files > FILES_MOST) problems.push(`its skills hold more than the ${FILES_MOST} files a pack takes`);
  if (bytes > BYTES_MOST) problems.push(`its skills hold more than the ${BYTES_MOST / 1024 / 1024} MB a pack takes`);
  return out;
}

/** The agents an orchestrator names as its workers. @param {any} card @returns {string[]} */
const workersOf = (card) => (card?.meta ? [...new Set([...(card.workers?.ask || []), ...Object.keys(card.workers?.byCard || {})])] : []);
/** Every model an agent names, for itself and its workers. @param {any} c @returns {string[]} */
const modelsOf = (c) => [...(c.models || []), ...(c.workers?.models || []), ...Object.values(c.workers?.byCard || {}).flat().map((/** @type {any} */ r) => r.model)].filter(Boolean);

/**
 * A pack read from its folder, and all that is wrong with it in words: `pack` is null while anything is. `notes`: what
 * holds nothing up but whoever hands it on should know. Nothing is written.
 * @param {string} folder
 * @param {{ env?: Record<string, string | undefined>, runsProblem?: (list: readonly string[]) => string | null, shippedDir?: string | null, whole?: boolean }} [o]
 *   `env`: where its connectors' variables are read; `runsProblem`: why an agent's commands cannot stand (grants.js);
 *   `shippedDir`: the skills Filament ships, which a pack may name without holding them; `whole`: its other files are
 *   looked through for a key too (`keysBeside`)
 * @returns {{ pack: Pack | null, problems: string[], notes: string[] }}
 */
export function readPack(folder, { env = process.env, runsProblem = () => null, shippedDir = null, whole = false } = {}) {
  const dir = resolve(folder);
  /** @type {string[]} */
  const problems = [];
  /** @type {string[]} */
  const notes = [];
  const stop = (/** @type {string} */ why) => ({ pack: null, problems: [why], notes });
  let doc;
  try {
    doc = jsonAt(join(dir, PACK_FILE));
  } catch (/** @type {any} */ e) {
    return stop(e?.code === "ENOENT" ? `${dir} holds no ${PACK_FILE}: it is no pack's folder` : `${PACK_FILE} could not be read: ${said(e)}`);
  }
  if (!isObject(doc)) return stop(`${PACK_FILE} is not an object`);
  if (Number(doc.version) > PACK_VERSION) return stop(`the pack is version ${doc.version}, made by a newer Filament: this one reads version ${PACK_VERSION}, so update it`);
  if (doc.version !== PACK_VERSION) return stop(`${PACK_FILE} says no version this Filament reads: "version": ${PACK_VERSION}`);
  for (const k of Object.keys(doc)) if (!PACK_FIELDS.includes(k)) problems.push(`${PACK_FILE} has a field \`${k}\` a pack does not take: it takes ${PACK_FIELDS.join(", ")}`);
  const name = typeof doc.name === "string" ? doc.name.trim() : "";
  if (!name || name.length > NAME_MAX || /[\r\n]/.test(name)) problems.push(`${PACK_FILE} needs a name on one line, up to ${NAME_MAX} characters`);
  if (doc.lock !== undefined && !PACK_LOCKS.includes(doc.lock)) problems.push(`${PACK_FILE}'s lock is true, false or "agent"`);
  if (doc.composer !== undefined) problems.push(...composerProblems(doc.composer).map((p) => `${PACK_FILE}'s ${p}`));
  if (doc.lock && !doc.agent) problems.push(`${PACK_FILE} locks the model picker but names no agent to keep it on`);

  // Its agents, by the store that reads the data folder's own: a card it cannot use, or a word it leaves out, is wrong here.
  const skills = skillsIn(join(dir, "skills"), problems);
  const file = join(dir, AGENT_CARDS_FILE);
  /** @type {{ version: number, agents: Record<string, any>, shipped: Record<string, any> }} */
  let agents = { version: 1, agents: {}, shipped: {} };
  if (existsSync(file))
    try {
      const read = jsonAt(file);
      if (!isObject(read) || read.version !== 1 || !isObject(read.agents ?? {}) || !isObject(read.shipped ?? {})) problems.push(`${AGENT_CARDS_FILE} is not a file this Filament reads: "version": 1, with its agents by their tags`);
      else agents = /** @type {any} */ (read);
    } catch (e) {
      problems.push(`${AGENT_CARDS_FILE} could not be read: ${said(e)}`);
    }
  for (const [tag, c] of Object.entries({ ...agents.agents, ...agents.shipped }))
    for (const s of isObject(c) ? (Array.isArray(c.skills) ? c.skills : c.skills == null ? [] : [c.skills]) : [])
      if (typeof (typeof s === "string" ? s : s?.name) !== "string") problems.push(`\`@${tag}\` carries a skill written as ${JSON.stringify(s).slice(0, 60)}: a name, or { "name", "load" }`);
  /** @type {string[]} */
  const lines = [];
  const cards = createAgentCardStore({ dataDir: null, given: agents, runsProblem, log: (_level, msg) => lines.push(msg.replace(/^agents: /, "")) });
  const held = cards.held();
  problems.push(...lines.filter((l) => !/cannot be used now/.test(l)), ...held.map((h) => `\`@${h.tag}\` cannot be used: ${h.why}`));
  const key = keyIn(JSON.stringify([agents, doc]));
  if (key) problems.push(`${AGENT_CARDS_FILE} or ${PACK_FILE} holds what looks like a key (${key}): take it out`);
  const shippedSkills = shippedDir && existsSync(shippedDir) ? new Set(readdirSync(shippedDir).map((n) => n.toLowerCase())) : new Set();
  const skillThere = (/** @type {string} */ n) => skills.has(n.toLowerCase()) || shippedSkills.has(n.toLowerCase()) || SKILLS_ON_SHIPPED.some((s) => s.name === n);
  const agent = typeof doc.agent === "string" && doc.agent.trim() ? cardTag(doc.agent) : null;
  if (doc.agent != null && (!agent || !cards.find(agent))) problems.push(`${PACK_FILE} opens chats with \`${String(doc.agent)}\`, and the pack holds no such agent`);
  // Its own agents, and the shipped ones it names, sets or uses: those run as the pack has them, whatever is set on
  // them where it is loaded.
  const own = cards.list().filter((c) => !c.shipped || c.tag === agent || c.set?.length || Object.hasOwn(Object(agents.shipped), c.tag));
  for (const c of own) for (const t of workersOf(c)) if (!own.some((o) => o.tag === t)) own.push(.../** @type {typeof own} */ ([cards.find(t)].filter(Boolean)));
  for (const c of own) {
    for (const s of c.skills) if (!skillThere(s.name)) problems.push(`${c.name} carries the skill ${s.name}, which the pack does not hold`);
    for (const t of workersOf(c)) if (!cards.find(t)) problems.push(`${c.name} asks \`@${t}\`, which the pack does not hold`);
  }

  // Its settings: the ones every chat's defaults may hold, and the experimental switches.
  if (doc.settings !== undefined && !isObject(doc.settings)) problems.push(`${PACK_FILE}'s settings are an object: each setting by its name`);
  const flat = flatten(isObject(doc.settings) ? doc.settings : {});
  /** @type {Record<string, any>} */
  const settings = {};
  /** @type {Record<string, boolean>} */
  const experimental = {};
  for (const [path, v] of Object.entries(flat)) {
    if (!path.startsWith(EXPERIMENTAL)) {
      settings[path] = v;
      continue;
    }
    const k = path.slice(EXPERIMENTAL.length);
    if (!Object.hasOwn(CONFIG_SCHEMA.experimental, k) || k === "_doc") problems.push(`"${path}" is no switch this Filament has`);
    else if (typeof v !== "boolean") problems.push(`"${path}" is true or false`);
    else experimental[k] = v;
  }
  const ownFolder = (/** @type {string} */ n) => (n === OWN_FOLDER ? dir : `\${${n}}`);
  /** @type {Set<string>} */
  const keys = new Set();
  for (const path of [MCP_KNOB, LSP_KNOB]) {
    if (!Array.isArray(settings[path])) continue;
    settings[path] = settings[path].map((/** @type {any} */ e) => {
      if (!isObject(e)) return e;
      for (const at of writtenOut(e))
        problems.push(`the ${path === MCP_KNOB ? "connector" : "language server"} ${e.name} holds a credential at ${at}: write the variable that has it, as \${NAME}, and set NAME where Filament starts`);
      const none = path === MCP_KNOB ? noVariable(e) : "";
      if (none) problems.push(`the connector ${e.name} writes ${none}, which names no variable: letters, digits and _`);
      if (path === MCP_KNOB && !startsServer(e)) problems.push(`"${MCP_KNOB}" switches ${e.name} but does not say how it starts`);
      for (const n of keysOf(path, e)) keys.add(n);
      return filledIn(path, e, ownFolder, new Set());
    });
  }
  if (Array.isArray(settings.hooks)) settings.hooks = filled(settings.hooks, ownFolder, new Set());
  problems.push(...validateLayer(settings, { at: "global" }).errors);
  for (const s of Array.isArray(settings[SKILLS_ON]) ? settings[SKILLS_ON] : [])
    if (typeof s?.name === "string" && s.enabled !== false && !skillThere(s.name)) problems.push(`"${SKILLS_ON}" turns on the skill ${s.name}, which the pack does not hold`);

  if (problems.length) return { pack: null, problems: [...new Set(problems)], notes };
  if (whole) notes.push(...keysBeside(dir));

  const servers = new Set((settings[MCP_KNOB] || []).map((/** @type {any} */ e) => e.name));
  const wants = [...new Set(own.flatMap((c) => c.servers || []))].filter((s) => !servers.has(s));
  if (wants.length) notes.push(`its agents use ${listed(wants)}, which the pack does not bring: the chat has to have ${wants.length === 1 ? "it" : "them"}`);
  const used = new Set([...own.flatMap((c) => c.skills.map((s) => s.name.toLowerCase())), ...(settings[SKILLS_ON] || []).map((/** @type {any} */ s) => String(s?.name).toLowerCase())]);
  const idle = [...skills.values()].filter((s) => !used.has(s.name.toLowerCase())).map((s) => s.name);
  if (idle.length) notes.push(`no agent of it carries ${listed(idle)}`);
  const lead = agent ? cards.find(agent) : null;
  const asked = new Set([...(agent ? [agent] : []), ...own.flatMap(workersOf)]);
  const alone = agent ? own.filter((c) => !asked.has(c.tag) && !OWN_WORKERS.includes(/** @type {any} */ (c.tag))).map((c) => `@${c.tag}`) : [];
  if (alone.length) notes.push(`${listed(alone)} ${alone.length === 1 ? "is" : "are"} asked by no agent of it`);
  const models = [...new Set(own.flatMap(modelsOf))];
  if (models.length) notes.push(`it runs on ${listed(models)}: the Filament that loads it needs ${models.length === 1 ? "that model" : "those models"}`);
  if (doc.lock === true && lead && !lead.models.length) notes.push(`the picker is locked and ${lead.name} names no model, so its chats run on the model new chats start on there`);
  if (settings[PLUGINS_ON]?.length) notes.push(`it turns on ${listed(settings[PLUGINS_ON].map((/** @type {any} */ p) => p.id))}, which has to be installed there`);

  const layer = readLayer(settings, "global");
  /** An entry of a chat's list as it starts: the pack's own, unchanged in what it starts with, with its variables filled; any other as it is. @param {string} path @param {any} e @returns {Start} */
  const started = (path, e) => {
    if (!(layer[path] ?? []).some((/** @type {any} */ x) => x.name === e?.name && STARTS[path].every((k) => isDeepStrictEqual(x[k], e[k])))) return { spec: e, unset: [] };
    /** @type {Set<string>} */
    const missing = new Set();
    const spec = filledIn(path, e, (n) => env[n] || undefined, missing);
    return missing.size ? { spec: e, unset: [...missing] } : { spec, unset: [] };
  };
  const waits = [MCP_KNOB, LSP_KNOB].flatMap((path) => (layer[path] ?? []).map((/** @type {any} */ e) => ({ server: String(e.name), names: started(path, e).unset }))).filter((w) => w.names.length);
  /** @type {Pack} */
  const pack = {
    dir, name, agent, lock: doc.lock ?? false, composer: doc.composer ? composerOf(doc.composer) : null, settings: layer, experimental, cards, shipped: own.filter((c) => c.shipped).map((c) => c.tag),
    skills: { name, dir: join(dir, "skills"), names: [...skills.values()].map((s) => s.name) },
    keys: [...keys],
    waits,
    start: (spec) => started(MCP_KNOB, spec),
    hide: hider(Object.fromEntries([...keys].map((k) => [k, env[k] ?? ""]))).text,
    into(doc, { shown = false } = {}) {
      const [mcp, lsp] = [doc?.plugins?.mcp, doc?.lsp?.servers];
      if (!mcp?.length && !lsp?.length) return doc;
      /** @type {string[]} */
      const said = [];
      /** @type {{ server: string, plugin: string, problem: string }[]} */
      const blocked = [];
      const run = (/** @type {string} */ path, /** @type {any} */ list) =>
        !Array.isArray(list) ? list : list.flatMap((e) => {
          const { spec, unset } = started(path, e);
          if (!unset.length) return [shown ? e : spec];
          if (e.enabled !== false) said.push(waitWords({ server: e.name, names: unset }));
          // Off by its name still: a built-in language server of that name does not start in its place.
          if (path === LSP_KNOB) return [{ ...e, enabled: false }];
          blocked.push({ server: e.name, plugin: `the pack ${name}`, problem: `Set ${listed(unset)} where Filament starts.` });
          return [];
        });
      const servers = run(MCP_KNOB, mcp);
      const languages = run(LSP_KNOB, lsp);
      return {
        ...doc,
        plugins: { ...doc.plugins, mcp: servers, ...(said.length ? { notes: [...(doc.plugins?.notes ?? []), ...said] } : {}), ...(blocked.length ? { blocked: [...(doc.plugins?.blocked ?? []), ...blocked] } : {}) },
        ...(Array.isArray(lsp) ? { lsp: { ...doc.lsp, servers: languages } } : {}),
      };
    },
  };
  return { pack, problems, notes };
}

/**
 * The pack a start loads: the folder named for that start (`none` or an empty name starts without), else the one the
 * configuration keeps. One named that cannot be read stops the start, in words; one kept is said in `problem`, and
 * Filament starts without it.
 * @param {{ named?: string | null, kept?: string | null }} from @param {Parameters<typeof readPack>[1]} [o]
 * @returns {{ pack: Pack | null, problem: string }}
 */
export function packAtStart({ named = null, kept = null }, o) {
  const folder = String(named ?? kept ?? "").trim();
  if (!folder || folder === "none") return { pack: null, problem: "" };
  /** @type {{ pack: Pack | null, problems: string[] }} */
  let read;
  try {
    read = readPack(folder, o);
  } catch (e) {
    read = { pack: null, problems: [said(e)] };
  }
  if (read.pack) return { pack: read.pack, problem: "" };
  const why = `the pack in ${resolve(folder)} cannot be used: ${read.problems.join("; ")}`;
  if (named != null) throw new Error(why);
  return { pack: null, problem: why };
}

/** A credential's place as a connector of a pack names it: the variable of its own name, a header's with its server's. @param {string} server @param {string} where */
const variableOf = (server, where) => (where.startsWith("headers") ? `${server}_${where.slice("headers.".length)}` : where.slice("env.".length)).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^(?=\d)/, "_");

/**
 * A connector as a pack may hold it: each credential of its environment and its headers as the variable that has it.
 * One written within an argument or an address has no such place, and is refused.
 * @param {any} entry @param {string[]} asks  what to set where the pack runs, in words
 */
function unkeyed(entry, asks) {
  const e = structuredClone(entry);
  for (const [held, k, where] of serverSlots(e)) {
    const v = String(held[k]);
    if (v === "" || REFERENCE.test(v)) continue;
    const at = /^(env|headers)\.\d+$/.test(where) ? `${where.split(".")[0]}.${held.name}` : where;
    if (!/^(env|headers)\./.test(at) || v === SECRET_MARK) throw refused(409, `the connector ${e.name} holds a credential in its ${at.split(".")[0] === "url" ? "address" : "arguments"}: move it into its environment or a header, then save again`);
    const name = variableOf(String(e.name), at);
    const scheme = /^(Bearer|Basic|Token)\s/i.exec(v)?.[1];
    held[k] = `${scheme ? `${scheme} ` : ""}\${${name}}`;
    asks.push(`${e.name}: its ${at.slice(at.indexOf(".") + 1)} is not saved; set ${name} where the pack runs`);
  }
  return e;
}

/** @param {number} status @param {string} message */
const refused = (status, message) => Object.assign(new Error(message), { status });

/**
 * Where a save makes the pack before it puts it in place: its files, what they replace (`was/`), and the save's own
 * record, by which the next one ends what a save cut off left.
 */
const STAGE = ".saving";
const RECORD = "save.json";
/** What a save puts in place: the pack's two files and folders of skills, nothing else. */
const PLACED = /^(?:pack\.json|agents\.json|skills\/(?!\.{1,2}$)[^/\\:*?"<>|\0]+)$/;
/**
 * A save's record: `making` while its files are made, `placing` while they take their places — `put`, each with whether
 * one stood there before —, `placed` once all do.
 * @typedef {{ filamentPack: 1, step: "making" | "placing" | "placed", put: { path: string, was: boolean }[] }} SaveRecord
 */
/** @param {string} stage @param {SaveRecord["step"]} step @param {SaveRecord["put"]} [put] */
const record = (stage, step, put = []) => {
  writeFileSync(join(stage, `${RECORD}.new`), text({ filamentPack: 1, step, put }), { flush: true });
  replaceFileSync(join(stage, `${RECORD}.new`), join(stage, RECORD));
};
/** What a save makes taken away, its record last: one that cannot go yet is taken away by the next save. @param {string} stage */
const cleared = (stage) => {
  if (existsSync(stage) && readdirSync(stage).filter((e) => e !== RECORD).every((e) => tryRemoveTreeSync(join(stage, e)))) tryRemoveTreeSync(stage);
};
/**
 * Each place of a save as it was before it, whatever of it had been done; its record says so once they are, so what is
 * put there after that is no save's.
 * @param {string} dir @param {SaveRecord["put"]} put
 */
function takeBack(dir, put) {
  for (const { path, was } of put) {
    const kept = join(dir, STAGE, "was", path);
    if (was && !existsSync(kept)) continue;
    if (existsSync(join(dir, path)) && !tryRemoveTreeSync(join(dir, path))) throw refused(409, `${join(dir, path)} is in use: close what holds it, then save again`);
    if (was) replaceFileSync(kept, join(dir, path));
  }
  record(join(dir, STAGE), "making");
}
/** What a save cut off left in a pack's folder, ended: its places taken back where it was not done with them. @param {string} dir */
function endCutSave(dir) {
  const stage = join(dir, STAGE);
  const at = lstatSync(stage, { throwIfNoEntry: false });
  if (!at) return;
  const theirs = () => refused(409, `${stage} was not made by a save of Filament's: move it away, then save again`);
  if (!at.isDirectory()) throw theirs();
  // Cut off before its record stood, it holds nothing else.
  if (readdirSync(stage).some((e) => e !== `${RECORD}.new`)) {
    /** @type {any} */
    let was;
    try {
      was = jsonAt(join(stage, RECORD));
    } catch {
      throw theirs();
    }
    if (was?.filamentPack !== 1 || !Array.isArray(was.put) || !was.put.every((/** @type {any} */ p) => PLACED.test(p?.path))) throw theirs();
    if (was.step === "placing") takeBack(dir, was.put);
  }
  cleared(stage);
  if (existsSync(stage)) throw refused(409, `${stage} is in use: close what holds it, then save again`);
  // The first save of a folder may have made this much of it.
  letGoEmpty(join(dir, "skills"));
}
/** A folder a save made, taken away where nothing is in it. @param {string} dir */
const letGoEmpty = (dir) => {
  try {
    removeEmptyDirSync(dir);
  } catch {}
};

/**
 * A pack written from the Library: the agent it opens with and every worker of its list, `agents` beside them, the
 * skills they carry, the connectors they are kept to and `connectors`, and the settings named. Into a pack's folder
 * already there, what is named takes its place and the rest stays; with nothing named, every agent of the pack the
 * Library has is taken again, with what it carries. It is made whole beside, checked, and only then put in place. One
 * save at a time is the caller's to see to.
 * @param {string} folder
 * @param {{ cards: CardStore, skills: ReturnType<typeof import("./skill-store.js").createSkillStore>, config: any,
 *   agent?: string | null, agents?: readonly string[], name?: string | null, lock?: boolean | "agent" | null, settings?: readonly string[],
 *   connectors?: readonly string[], runsProblem?: (list: readonly string[]) => string | null, shippedDir?: string | null }} o
 *   `cards`, `skills`: the Library's own, no pack laid over them; `config`: the configuration, with your defaults
 * @returns {{ dir: string, name: string, agent: string | null, lock: boolean | "agent", agents: string[], skills: string[], connectors: string[], settings: string[], asks: string[], notes: string[] }}
 */
export function savePack(folder, { cards, skills, config, agent = null, agents = [], name = null, lock = null, settings = [], connectors = [], runsProblem = () => null, shippedDir = null }) {
  const dir = resolve(folder);
  const fresh = !existsSync(dir);
  if (!fresh && !statSync(dir).isDirectory()) throw refused(409, `${dir} is no folder`);
  if (lstatSync(join(dir, "skills"), { throwIfNoEntry: false })?.isSymbolicLink()) throw refused(409, `${join(dir, "skills")} is a link: a pack holds its files themselves`);
  if (!fresh) endCutSave(dir);
  const there = existsSync(join(dir, PACK_FILE));
  if (!fresh && !there && readdirSync(dir).length) throw refused(409, `${dir} is not empty and holds no pack: name a new folder`);
  const was = there ? jsonAt(join(dir, PACK_FILE)) : { version: PACK_VERSION };
  if (Number(was?.version) > PACK_VERSION) throw refused(409, `The pack in ${dir} was made by a newer Filament: update this one first.`);
  if (was?.version !== PACK_VERSION) throw refused(409, `The ${PACK_FILE} in ${dir} is no pack's: name a new folder`);
  const oldAgents = existsSync(join(dir, AGENT_CARDS_FILE)) ? jsonAt(join(dir, AGENT_CARDS_FILE)) : {};

  const find = (/** @type {string} */ t) => {
    const c = cards.find(t);
    if (!c) throw refused(404, `There is no agent \`@${String(t).replace(/^@/, "")}\` in your Library.`);
    if (c.plugin) throw refused(409, `${c.name} comes with the plugin ${c.plugin}: make a copy of it in Library › Agents, and use that.`);
    return c;
  };
  const oldTags = new Set([...Object.keys(oldAgents.agents || {}), ...Object.keys(oldAgents.shipped || {})]);
  const lead = agent ? find(agent).tag : was.agent ? String(cardTag(was.agent) ?? was.agent) : null;
  const again = agent == null && !agents.length && name == null && lock == null && !settings.length && !connectors.length;
  const wantedTags = [...(agent && lead ? [lead] : []), ...agents.map((t) => find(t).tag), ...(again ? oldTags : [])];
  if (!wantedTags.length && !oldTags.size) throw refused(400, "Say which agent the pack opens with.");
  /** The Library's agents saved, by tag: those named and every worker they ask. @type {Map<string, any>} */
  const chosen = new Map();
  for (const t of wantedTags) {
    const c = oldTags.has(t) && !cards.find(t) ? null : find(t);
    if (!c || chosen.has(c.tag)) continue;
    chosen.set(c.tag, c);
    wantedTags.push(...workersOf(c));
  }

  /** @type {Record<string, any>} */
  const kept = flatten(isObject(was.settings) ? was.settings : {});
  const mine = ownDefaults(config);
  for (const path of settings) {
    const v = path.startsWith(EXPERIMENTAL) ? config.experimental?.[path.slice(EXPERIMENTAL.length)] : mine[path];
    if (v === undefined) throw refused(400, `You have not set ${path} for every chat: filament settings show --defaults lists what you have.`);
    if (path !== MCP_KNOB) kept[path] = v;
  }
  /** @type {string[]} */
  const asks = [];
  const yours = new Map((mine[MCP_KNOB] || []).filter(startsServer).map((/** @type {any} */ e) => [e.name, e]));
  /** @type {Map<string, any>} */
  const servers = new Map((Array.isArray(kept[MCP_KNOB]) ? kept[MCP_KNOB] : []).map((/** @type {any} */ e) => [e.name, e]));
  const named = [...new Set([...[...chosen.values()].flatMap((c) => c.servers || []), ...connectors, ...(settings.includes(MCP_KNOB) ? yours.keys() : [])])];
  for (const n of named) {
    const e = yours.get(n);
    if (e) servers.set(n, unkeyed(e, asks));
    else if (connectors.includes(n)) throw refused(404, `There is no connector ${n} among those of every chat.`);
  }
  if (servers.size) kept[MCP_KNOB] = [...servers.values()].sort((a, b) => (a.name < b.name ? -1 : 1));

  const doc = {
    version: PACK_VERSION,
    name: name ?? was.name ?? (chosen.get(lead ?? "") ?? [...chosen.values()][0])?.name,
    ...(lead ? { agent: lead } : {}),
    ...((lock ?? was.lock) ? { lock: lock ?? was.lock } : {}),
    ...(was.composer ? { composer: was.composer } : {}),
    ...(Object.keys(kept).length ? { settings: Object.fromEntries(Object.entries(kept).sort(([a], [b]) => (a < b ? -1 : 1))) } : {}),
  };
  const saved = cards.fileOf([...chosen.keys()]);
  const sorted = (/** @type {Record<string, any>} */ o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  const others = (/** @type {Record<string, any> | undefined} */ o) => Object.fromEntries(Object.entries(o || {}).filter(([t]) => !chosen.has(t)));
  const sets = sorted({ ...others(oldAgents.shipped), ...saved.shipped });
  const cardsDoc = { version: 1, agents: sorted({ ...others(oldAgents.agents), ...saved.agents }), ...(Object.keys(sets).length ? { shipped: sets } : {}) };

  const stage = join(dir, STAGE);
  /** False while what the save moved aside stands nowhere else: it is kept there for the next save to put back. */
  let whole = true;
  try {
    mkdirSync(stage, { recursive: true });
    record(stage, "making");
    mkdirSync(join(stage, "skills"));
    writeFileSync(join(stage, PACK_FILE), text(doc));
    writeFileSync(join(stage, AGENT_CARDS_FILE), text(cardsDoc));
    /** @type {Map<string, string>} */
    const old = new Map();
    for (const e of existsSync(join(dir, "skills")) ? readdirSync(join(dir, "skills"), { withFileTypes: true }) : []) if (e.isDirectory()) old.set(skillHead(join(dir, "skills", e.name)).name.toLowerCase(), e.name);
    const wanted = new Set([...[...chosen.values()].flatMap((c) => c.skills.map((s) => s.name)), ...(again || settings.includes(SKILLS_ON) ? kept[SKILLS_ON] || [] : []).filter((/** @type {any} */ s) => s?.enabled !== false).map((/** @type {any} */ s) => String(s?.name))]);
    /** @type {string[]} */
    const brought = [];
    /** @type {string[]} */
    const links = [];
    for (const n of [...wanted].sort()) {
      if (!skills.has(n)) {
        if (old.has(n.toLowerCase())) continue;
        throw refused(404, `The skill ${n} is not in your Library: add it there, or take it off the agent that carries it.`);
      }
      const s = skills.named(n);
      if (s.kind === "shipped") continue;
      if (!s.there) throw refused(409, `The folder of the skill ${s.name} is gone: ${s.path}`);
      let at = old.get(s.name.toLowerCase()) ?? s.name;
      // What stands under its name there already and is not this skill keeps it.
      const taken = new Set([...(existsSync(join(dir, "skills")) ? readdirSync(join(dir, "skills")) : []), ...brought].map((f) => f.toLowerCase()));
      if (!old.has(s.name.toLowerCase())) for (let i = 2; taken.has(at.toLowerCase()); i++) at = `${s.name}-${i}`;
      if (!PLACED.test(`skills/${at}`)) throw refused(409, `The skill ${s.name.slice(0, 80)} has no name a folder can take: rename it in your Library.`);
      const from = realpathSync(s.path);
      copyTreeSync(from, join(stage, "skills", at), {
        links: "skip",
        filter: (rel) => {
          if (LEFT_OUT.test(rel.split(sep).join("/"))) return false;
          if (lstatSync(join(from, rel)).isSymbolicLink()) links.push(`${s.name}/${rel.split(sep).join("/")}`);
          return true;
        },
      });
      brought.push(at);
    }
    for (const at of old.values()) if (!brought.includes(at)) copyTreeSync(join(dir, "skills", at), join(stage, "skills", at), { links: "keep" });
    const { pack: made, problems } = readPack(stage, { env: {}, runsProblem, shippedDir });
    if (!made) throw Object.assign(refused(409, `The pack was not saved: ${problems.join("; ")}.`), { problems });
    if (brought.length) mkdirSync(join(dir, "skills"), { recursive: true });
    mkdirSync(join(stage, "was", "skills"), { recursive: true });
    const put = [...brought.map((at) => `skills/${at}`), AGENT_CARDS_FILE, PACK_FILE].map((path) => ({ path, was: existsSync(join(dir, path)) }));
    record(stage, "placing", put);
    whole = false;
    /** @type {string[]} */
    let notes;
    try {
      for (const { path, was: stood } of put) {
        if (stood) replaceFileSync(join(dir, path), join(stage, "was", path));
        replaceFileSync(join(stage, path), join(dir, path));
      }
      // As a start will read it, with what else its folder holds.
      const stands = readPack(dir, { env: {}, runsProblem, shippedDir, whole: true });
      if (!stands.pack) throw Object.assign(refused(409, `The pack was not saved: ${stands.problems.join("; ")}.`), { problems: stands.problems });
      notes = stands.notes;
      record(stage, "placed", put);
    } catch (e) {
      takeBack(dir, put);
      whole = true;
      throw e;
    }
    whole = true;
    return {
      dir, name: made.name, agent: made.agent, lock: made.lock, agents: [...chosen.keys()].filter((t) => saved.agents[t] || saved.shipped?.[t]).sort(), skills: brought, connectors: [...servers.keys()], settings: Object.keys(kept).filter((k) => k !== MCP_KNOB), asks,
      notes: [...(links.length ? [`left out, as a pack holds no links: ${links.join(", ")}`] : []), ...notes],
    };
  } finally {
    if (whole) cleared(stage);
    if (fresh && !existsSync(join(dir, PACK_FILE))) for (const at of [join(dir, "skills"), dir]) letGoEmpty(at);
  }
}
