// @ts-check
// Filament's Codex runs in a folder of its own (the owner's of 12-27: "It should only be One called Codex and i would
// move that to Codex Workers so that filament threads don't show up in codex app"): the Codex app lists every thread of
// the person's own CODEX_HOME, Filament's among them, and no client of Codex can keep one out. Before, a second account
// (`acp.workerFor`, "Private workers") kept the sub-agents' threads apart, and the chats' stayed in the app. Now the
// agent's own account has that folder (`acp.home`), and there is one account called Codex.
// - An install with a private workers' account moves once, at start, before anything reads the settings
//   (`moveCodexConfig`): where it is signed in as the account it worked for, that account takes its folder, sign-in and
//   all, and is on where that one was. Its names go on as the account's: its own route is kept off the model list, and
//   the settings, chats, projects and cards that name one of its models are renamed. Signed out, it goes where nothing
//   of it is needed: with chats' threads in its folder, it waits, as it is, until the account has a folder they can be
//   brought to, or it is signed in again; each start looks. One signed in as someone else is an account like any other
//   from then on. An added Codex account nobody is signed in to and no chat has a thread on goes too. No folder is ever
//   deleted.
// - Any other install moves as the person signs in to Codex in Filament (app/agent-logins.js `takesFolder`): that
//   signs Codex in in Filament's folder and leaves the one of its app and command line alone. Until then Codex works
//   from theirs: a login cannot be copied, as Codex's tokens change with use.
// Its threads from before are brought over as each is next opened, and what the person set Codex up with goes along at
// each start (files/codex-home.js), told where by `ranBeforeOf`. A record of the move is kept (`codex-moved.json`).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { sameIdentity } from "../core/agent-limits.js";
import { agentAccountFolder, agentKey } from "../core/catalogues.js";
import { findRoute, withoutUpstreams } from "../core/routing.js";
import { isAppsFolder, personalCodexHome } from "../files/codex-home.js";
import { tryRemoveFileSync } from "../files/remove-tree.js";
import { replaceFileSync } from "../files/replace-file.js";
import { moveCards, moveLayers, renamedIn } from "./cursor-moved.js";

export const CODEX_MOVED_FILE = "codex-moved.json";

/**
 * What of the accounts that went an agent's own account goes on with: the ids they went by, which are the prefixes of
 * their models' names too, and the folders their threads are in.
 * @typedef {{ ids: string[], homes: string[] }} WentOn
 */
/** The move as its record keeps it: the steps done, what each account goes on with, by its id, and what was said.
 * @typedef {{ at: number, config: boolean, chats: boolean, cards: boolean, to: Record<string, WentOn>, said: string[] }} CodexMoved */

/** @param {unknown} v @returns {string[]} */
const stringsOf = (v) => (Array.isArray(v) ? v.filter((s) => typeof s === "string" && !!s) : []);

/**
 * The record as the data folder holds it; a fresh one where it holds none. One that does not read was changed by hand:
 * nothing more moves until it does, as a fresh record over it would lose where the threads are.
 * @param {string} dataDir @returns {CodexMoved}
 */
export function codexMovedOf(dataDir) {
  const file = join(dataDir, CODEX_MOVED_FILE);
  if (!existsSync(file)) return { at: 0, config: false, chats: false, cards: false, to: {}, said: [] };
  /** @type {any} */
  let j;
  try {
    j = JSON.parse(readFileSync(file, "utf8"));
  } catch {}
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error(`codex moved: ${CODEX_MOVED_FILE} does not read as JSON, so nothing more moves until it does`);
  const to = j.to && typeof j.to === "object" && !Array.isArray(j.to) ? Object.entries(j.to) : [];
  return {
    at: Number(j.at) || 0,
    config: j.config === true,
    chats: j.chats === true,
    cards: j.cards === true,
    to: Object.fromEntries(to.map(([id, w]) => [id, { ids: stringsOf(w?.ids), homes: stringsOf(w?.homes) }])),
    said: stringsOf(j.said),
  };
}

/** The record written whole, through a file of its own renamed over it. @param {string} dataDir @param {CodexMoved} moved */
function keep(dataDir, moved) {
  const file = join(dataDir, CODEX_MOVED_FILE);
  mkdirSync(dataDir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(moved, null, 2), { flush: true });
    replaceFileSync(tmp, file);
  } catch (e) {
    tryRemoveFileSync(tmp);
    throw e;
  }
}

/** The folder an account was given, Filament's for it or one of the person's; none for the Codex app's. @param {any} u */
const homeOf = (u) => {
  const folder = String(u?.acp?.home || "").trim();
  return isAppsFolder(folder) ? "" : folder;
};
/** Where an account runs that was given none: the folder its own variables name, else the person's. @param {any} u */
const theirsOf = (u) => agentAccountFolder({ ...u, acp: { ...u?.acp, home: "" } }) || personalCodexHome();
/** @param {any} u */
const isCodex = (u) => agentKey(u) === "codex";
/** The agent's own account, none added beside it. @param {any} u */
const isOwn = (u) => isCodex(u) && !u.acp?.account;

/** A file of the data folder's as it was left, or null. @param {string} dataDir @param {string} name @returns {any} */
function left(dataDir, name) {
  try {
    return JSON.parse(readFileSync(join(dataDir, name), "utf8"));
  } catch {
    return null;
  }
}

/** The names of the models of an account that went, by the names of the one that goes on with them. @param {any} cfg @param {readonly string[]} ids @param {string} to  that one's prefix */
const renameTo = (cfg, ids, to) => (/** @type {string} */ s) => {
  const slash = s.indexOf("/");
  const id = slash > 0 ? ids.find((x) => x.toLowerCase() === s.slice(0, slash).toLowerCase()) : null;
  return id && findRoute(cfg, s)?.match === `${id}/*` ? `${to}${s.slice(slash)}` : null;
};
/** The prefix an account's models go by: its id where a route takes it, else its own route's. @param {any} cfg @param {string} id */
const prefixOf = (cfg, id) => {
  const own = (cfg.routes || []).filter((/** @type {any} */ r) => r.upstream === id && r.listed !== false && /^[^/*]+\/\*$/.test(String(r.match || ""))).map((/** @type {any} */ r) => String(r.match).slice(0, -2));
  return !own.length || own.includes(id) ? id : own[0];
};

/**
 * The fallback order with the accounts that went named as the one that goes on (`renamedIn` named its rows so): each row
 * once, and that one's own word on paid use before theirs.
 * @param {any} order @param {ReadonlySet<string>} gone @param {string} id
 */
function orderAs(order, gone, id) {
  const seen = new Set();
  const rows = Array.isArray(order.rows) ? order.rows.filter((/** @type {any} */ r) => {
    const key = `${r?.upstream}\n${r?.model ?? ""}`;
    return !seen.has(key) && !!seen.add(key);
  }) : order.rows;
  const paid = order.paid && typeof order.paid === "object" ? Object.entries(order.paid) : [];
  const theirs = paid.find(([k]) => gone.has(k));
  return { ...order, rows, ...(theirs ? { paid: { [id]: theirs[1], ...Object.fromEntries(paid.filter(([k]) => !gone.has(k))) } } : {}) };
}

/**
 * The settings with one Codex account in place of it and its private workers (pure). Null where nothing changes.
 * @param {any} cfg  normalized settings
 * @param {{ identityOf: (id: string) => import("../core/agent-limits.js").Identity | null, hasThreads: (id: string) => boolean, again?: boolean }} o
 *   who each account last said it runs as (kind `none`: nobody), and whether a chat has a thread on it; `again`: the
 *   move ran before, and only workers' accounts that waited are looked at
 * @returns {{ cfg: any, to: Record<string, WentOn>, took: string[], went: string[], apart: string[] } | null}
 *   `took`: the accounts that took a workers' folder; `went`: the names of those gone; `apart`: of those that stay
 */
export function codexConfigMoved(cfg, { identityOf, hasThreads, again = false }) {
  const codex = (Array.isArray(cfg?.upstreams) ? cfg.upstreams : []).filter(isCodex);
  /** @type {Record<string, WentOn>} */
  const to = {};
  /** @type {Map<string, string>} */
  const homes = new Map();
  /** The accounts that go on with one that was on. */
  const on = new Set();
  /** @type {string[]} */
  const unused = [], went = [], apart = [];
  for (const u of codex.filter((/** @type {any} */ x) => x.acp?.account)) {
    const who = identityOf(u.id), signedIn = !!who && who.kind !== "none";
    if (!u.acp.workerFor) {
      if (again || who?.kind !== "none" || hasThreads(u.id)) continue;
      unused.push(u.id);
      went.push(u.name || u.id);
      continue;
    }
    const own = codex.find((/** @type {any} */ x) => x.id === u.acp.workerFor && isOwn(x));
    const owner = own && identityOf(own.id);
    if (!own || (signedIn && owner && owner.kind !== "none" && !sameIdentity(owner, who))) {
      apart.push(u.id);
      continue;
    }
    if (signedIn && homeOf(u) && !homeOf(own) && !homes.has(own.id)) homes.set(own.id, homeOf(u));
    // It waits: the one sign-in there is, or threads with nowhere to go on.
    if (homeOf(own) ? signedIn && owner?.kind === "none" : hasThreads(u.id) && !homes.has(own.id)) continue;
    const took = (to[own.id] ??= { ids: [], homes: [] });
    took.ids.push(u.id);
    if (homeOf(u)) took.homes.push(homeOf(u));
    if (signedIn && u.enabled !== false) on.add(own.id);
    went.push(u.name || u.id);
  }
  if (!went.length && !apart.length) return null;
  let next = unused.length ? withoutUpstreams(cfg, new Set(unused)) : structuredClone(cfg);
  for (const u of next.upstreams) {
    if (!isCodex(u) || !u.acp) continue;
    if (apart.includes(u.id)) delete u.acp.workerFor;
    if (on.has(u.id) && u.enabled === false) {
      u.enabled = true;
      delete u.acp.accountOff;
      delete u.acp.turnedOff;
    }
    const home = homes.get(u.id);
    if (!home) continue;
    u.acp.home = home;
    delete u.acp.shareWorkerHistory;
  }
  for (const [id, { ids }] of Object.entries(to)) {
    const gone = new Set(ids), rename = renameTo(next, ids, prefixOf(next, id));
    const routes = next.routes.map((/** @type {any} */ r) => ({ ...renamedIn(r, rename, gone, id), match: r.match, ...(gone.has(r.upstream) && r.match === `${r.upstream}/*` ? { listed: false } : {}) }));
    const rest = Object.fromEntries(Object.entries(next).filter(([k]) => k !== "routes").map(([k, v]) => [k, renamedIn(v, rename, gone, id)]));
    next = { ...rest, routes, upstreams: rest.upstreams.filter((/** @type {any} */ u) => !gone.has(u.id)) };
    const order = next.sessions?.fallbackOrder;
    if (order) next.sessions = { ...next.sessions, fallbackOrder: orderAs(order, gone, id) };
    const presets = next.sessions?.fallbackPresets;
    if (Array.isArray(presets)) next.sessions = { ...next.sessions, fallbackPresets: presets.map((/** @type {any} */ p) => orderAs(p, gone, id)) };
  }
  return { cfg: next, to, took: [...homes.keys()], went, apart };
}

/**
 * The settings' move (`codexConfigMoved`), once, and again at a later start for a workers' account that waited. What it
 * moves is kept before the settings are saved, so a save that fails halfway leaves the next start where the threads are.
 * @param {{ dataDir: string, config: { get: () => any, set: (c: any) => void, save: () => void }, log?: (level: string, msg: string) => void }} o
 * @returns {CodexMoved}
 */
export function moveCodexConfig({ dataDir, config, log = () => {} }) {
  const moved = codexMovedOf(dataDir);
  if (moved.config && !(config.get().upstreams || []).some((/** @type {any} */ u) => isCodex(u) && u.acp?.workerFor)) return moved;
  const accounts = left(dataDir, "agent-accounts.json")?.accounts || {};
  const threads = new Set(Object.values(left(dataDir, "codex-sessions.json")?.conversations || {}).map((/** @type {any} */ c) => c?.upstreamId));
  const r = codexConfigMoved(config.get(), { identityOf: (id) => accounts[id]?.identity ?? null, hasThreads: (id) => threads.has(id), again: moved.config });
  if (moved.config && !r) return moved;
  const to = { ...moved.to };
  for (const [id, w] of Object.entries(r?.to ?? {})) to[id] = { ids: [...new Set([...(to[id]?.ids ?? []), ...w.ids])], homes: [...new Set([...(to[id]?.homes ?? []), ...w.homes])] };
  // The chats and cards go after what the settings brought now.
  const more = Object.keys(r?.to ?? {}).length > 0;
  const step = { ...moved, at: Date.now(), to, chats: moved.chats && !more, cards: moved.cards && !more };
  if (r) {
    keep(dataDir, step);
    config.set(r.cfg);
    config.save();
  }
  const said = r
    ? [
        ...(r.took.length ? ["Codex runs in the folder of its private workers now, its sign-in kept: none of Filament's threads show in the Codex app from here on. Chats go on in their threads"] : []),
        ...(r.went.length ? [`One Codex account in place of these: ${r.went.join(", ")} went from the list, their folders kept`] : []),
        ...(r.apart.length ? [`Signed in as someone else, so an account of its own now: ${r.apart.join(", ")}`] : []),
      ]
    : [];
  const next = { ...step, config: true, said: [...moved.said, ...said] };
  keep(dataDir, next);
  for (const s of said) log("info", `codex moved: ${s}`);
  return next;
}

/** Each account that went on with others' names, with the rename of them. @param {CodexMoved} moved @param {any} cfg */
const renames = (moved, cfg) => Object.entries(moved.to).filter(([, w]) => w.ids.length).map(([id, { ids }]) => {
  const rename = renameTo(cfg, ids, prefixOf(cfg, id)), gone = new Set(ids);
  return { id, prefixes: ids, rename, renamed: (/** @type {any} */ v) => renamedIn(v, rename, gone, id) };
});

/**
 * The chats an account that went ran, and the chats' and projects' own settings that name a model of its, once, after
 * the settings moved: each chat's turns are said to have run on the account that goes on with its threads, so its next
 * one goes on where it is, with no switch asked about and nothing handed over again (archive.js `renameUpstreams`).
 * @param {{ dataDir: string, archive: any, cfg: () => any, patch: (id: string, change: { patch: any, unset: string[] }) => { errors?: string[] }, patchProject: (id: string, change: { patch: any, unset: string[] }) => { errors?: string[] }, log?: (level: string, msg: string) => void }} o
 * @returns {CodexMoved}
 */
export function moveCodexChats({ dataDir, archive, cfg, patch, patchProject, log = () => {} }) {
  const moved = codexMovedOf(dataDir);
  if (moved.chats || !moved.config) return moved;
  let n = 0;
  for (const { id: to, rename, ...r } of renames(moved, cfg())) {
    const turns = archive.renameUpstreams({ ids: r.prefixes, to, named: rename });
    if (turns) log("info", `codex moved: ${turns} turns that ran on ${r.prefixes.join(", ")} are the one Codex account's now`);
    const done = moveLayers({ archive, patch, patchProject, ...r, stays: (kind, id, why) => log("warn", `codex moved: ${kind} ${id} stays as it was (${why}); its names still run on Codex`) });
    n += done.chats + done.projects;
  }
  if (n) log("info", `codex moved: ${n} chats' and projects' settings name the one Codex account now`);
  const next = { ...moved, at: Date.now(), chats: true };
  keep(dataDir, next);
  return next;
}

/**
 * Library › Agents' cards that name one, once, after the settings moved.
 * @param {{ dataDir: string, cards: { list: () => any[], update: (tag: string, update: any) => any }, cfg: () => any, log?: (level: string, msg: string) => void }} o
 * @returns {CodexMoved}
 */
export function moveCodexCards({ dataDir, cards, cfg, log = () => {} }) {
  const moved = codexMovedOf(dataDir);
  if (moved.cards || !moved.config) return moved;
  const said = renames(moved, cfg()).flatMap(({ prefixes, renamed }) => moveCards({ cards, prefixes, renamed }).said);
  for (const s of said) log("warn", `codex moved: ${s}`);
  const next = { ...moved, at: Date.now(), cards: true, said: [...moved.said, ...said] };
  keep(dataDir, next);
  return next;
}

/**
 * Where a Codex account ran before the folder it has now, for the bridge (codex/bridge.js `ranBefore`): what it goes on
 * with of the accounts that went, and, for the agent's own account in a folder Filament made for it, the person's own
 * (`theirsOf`), whose threads and settings it had. An account the person gave a folder themselves is left as they set it up.
 * @param {string} dataDir @param {CodexMoved["to"]} to @param {any} u
 */
export function ranBeforeOf(dataDir, to, u) {
  const home = homeOf(u), at = home ? relative(join(dataDir, "accounts"), home) : "";
  const ours = !!at && !at.startsWith("..") && !isAbsolute(at) && isOwn(u);
  const personal = theirsOf(u);
  const { ids, homes } = to[u.id] ?? { ids: [], homes: [] };
  return { home, ids, homes: [...(ours ? [personal] : []), ...homes], carries: ours ? personal : null };
}
