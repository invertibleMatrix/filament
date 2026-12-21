// @ts-check
// The coding agents' programs a Filament release was tested with (the owner's of 12-03: each update of Filament brings
// the agents' programs it was tested with, rather than leaving each person to update them): for each agent Filament
// checks offline (vet/check.js `CHECKED`), its version and how exactly it installs. An npm package's whole tree as it
// was resolved and checked (`lock`, package-lock.json's `packages`): a version alone names its dependencies by ranges
// npm resolves anew at each install (Claude's adapter's SDK takes its peers at the newest that matches), so only the
// lock installs the tree that was tested, each tarball checked against the integrity it names. Antigravity's download for
// each system, as Google's release feed named it, with its SHA-512. The build carries its own set
// (`tested-agents.json`, written by scripts/pin-agents.mjs); a release carries it as an asset of the same name, which
// the Filament before reads as it updates to that release (app/agent-updates.js `prepare`). Both are read by `readTested`,
// which takes nothing it can't vouch for: a package from anywhere but npm's registry, a dependency asked for anywhere
// else (an address, a git repository, a folder), a tarball without a SHA-512 integrity, a tree that leaves out a
// package its packages need, a download outside Google's bucket or of another version, a field of a lock it doesn't
// know, a path that leaves the folder.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { KNOWN_AGENTS, TESTED_ASSET } from "../../core/catalogues.js";
import { AGY_ID, agyProgram, checkRelease, feedTarget } from "./agy-feed.js";
import { readCli, treeSdk } from "./claude-cli.js";
import { isAgentId, platformTarget } from "./registry.js";
import { CHECKED } from "./vet/check.js";

/**
 * One package of a tested tree, as package-lock.json's `packages` keeps it under its folder: what npm's `ci` reads to
 * install it, nothing else.
 * @typedef {{ name?: string, version: string, resolved: string, integrity: string, dependencies?: Record<string, string>,
 *   optionalDependencies?: Record<string, string>, peerDependencies?: Record<string, string>,
 *   peerDependenciesMeta?: Record<string, { optional?: boolean }>, bin?: Record<string, string>, os?: string[], cpu?: string[],
 *   libc?: string[], optional?: boolean, peer?: boolean, engines?: Record<string, string>, hasInstallScript?: boolean }} LockEntry
 */
/**
 * An agent's tested program: its version, the day it was checked (`at`, YYYY-MM-DD), and how it installs: an npm
 * package's tree (`npm`), or Antigravity's download by the feed's names for systems (`feed`: `windows_amd64`…). Claude
 * Code's adapter may name a CLI newer than the one its tree comes with (`cli`, claude-cli.js), checked with it, which
 * Filament installs beside it; a program of its own, by its own version, outside the adapter's hash (`testedHash`).
 * @typedef {{ id: string, version: string, at: string, npm: { package: string, lock: Record<string, LockEntry> } | null,
 *   feed: Record<string, { url: string, sha512: string }> | null, cli: import("./claude-cli.js").TestedCli | null }} TestedAgent
 */
/** A set of tested programs, by agent. @typedef {{ agents: Record<string, TestedAgent> }} TestedSet */

/** Where npm's packages come from: its registry alone. */
const NPM_TARBALLS = "https://registry.npmjs.org/";
/** A version as the agents' releases name theirs: three numbers. */
const RELEASE = /^\d{1,6}\.\d{1,6}\.\d{1,9}$/;
/** A package's version in a tree, a pre-release or a build's name after it (Codex's `0.173.0-win32-x64`). */
const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,9}(?:-[0-9A-Za-z.-]{1,64})?(?:\+[0-9A-Za-z.-]{1,64})?$/;
/** A package's name: a scope, or none, and the name, in npm's letters (capitals in the old packages that have them). */
const PACKAGE = /^(?:@[a-zA-Z0-9~-][a-zA-Z0-9._~-]*\/)?[a-zA-Z0-9~-][a-zA-Z0-9._~-]*$/;
/** A tree's folder for a package: `node_modules/<name>`, under another's `node_modules` where npm nested it. */
const FOLDER = /^node_modules\/(?:@[a-zA-Z0-9~-][a-zA-Z0-9._~-]*\/)?[a-zA-Z0-9~-][a-zA-Z0-9._~-]*(?:\/node_modules\/(?:@[a-zA-Z0-9~-][a-zA-Z0-9._~-]*\/)?[a-zA-Z0-9~-][a-zA-Z0-9._~-]*)*$/;
/**
 * What a dependency asks for, as npm's registry is asked: a version, a range or a tag (`^4.0.0`, `>=0.93.0 <1`,
 * `1.x || 2.x`, `latest`) — never an address, a git repository or a folder, which npm would fetch from outside its
 * registry where the tree didn't hold what it asks for.
 */
const RANGE = /^[0-9A-Za-z.*^~<>=|+_\s-]{0,200}$/;
/** Another package of npm's registry under a dependency's name (`npm:@anthropic-ai/sdk@0.93.1`). */
const ALIAS = /^npm:((?:@[^/@\s]+\/)?[^/@\s]+)(?:@(.*))?$/s;
/** A tarball's integrity as npm's registry gives it: a SHA-512, base64. */
const INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;
/** A day, as `at` names it. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The agent whose adapter may run a Claude Code CLI of Filament's (claude-cli.js). */
const CLI_AGENT = "claude-code";
/** A lock entry's fields npm's `ci` reads, and how each is checked. */
const ENTRY_FIELDS = new Set(["name", "version", "resolved", "integrity", "dependencies", "optionalDependencies", "peerDependencies", "peerDependenciesMeta", "bin", "os", "cpu", "libc", "optional", "peer", "engines", "hasInstallScript"]);

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** A map of names to words, each a string of at most 500 characters. @param {unknown} v */
const isWords = (v) => isObject(v) && Object.entries(v).every(([k, x]) => k.length <= 214 && typeof x === "string" && x.length <= 500);
/** What a dependency asks for, as npm's registry is asked (`RANGE`), or under an alias (`ALIAS`). @param {unknown} spec */
const isRegistrySpec = (spec) => {
  if (typeof spec !== "string") return false;
  const alias = ALIAS.exec(spec);
  return alias ? PACKAGE.test(alias[1]) && RANGE.test(alias[2] ?? "") : RANGE.test(spec);
};
/** A map of packages' names to what each is asked for at npm's registry. @param {unknown} v */
const isRegistryDeps = (v) => isObject(v) && Object.entries(v).every(([k, x]) => k.length <= 214 && PACKAGE.test(k) && isRegistrySpec(x));
/**
 * Whether Node finds the package `name` from the one in `folder`: in that one's own node_modules, or in one above it.
 * @param {Record<string, unknown>} lock @param {string} folder @param {string} name
 */
const foundFrom = (lock, folder, name) => {
  for (let at = folder; ; ) {
    if (lock[`${at}/node_modules/${name}`]) return true;
    const up = at.lastIndexOf("/node_modules/");
    if (up < 0) return !!lock[`node_modules/${name}`];
    at = at.slice(0, up);
  }
};

/**
 * A lock entry checked, or why it isn't one.
 * @param {string} folder @param {unknown} raw @returns {LockEntry}
 */
function entryOf(folder, raw) {
  if (!FOLDER.test(folder) || folder.split("/").includes("..")) throw new Error(`${JSON.stringify(folder)} isn't a folder of node_modules`);
  if (!isObject(raw)) throw new Error(`${folder} isn't a package`);
  const extra = Object.keys(raw).find((k) => !ENTRY_FIELDS.has(k));
  if (extra) throw new Error(`${folder} has ${JSON.stringify(extra)}, which a tested tree doesn't hold`);
  const e = /** @type {any} */ (raw);
  if (typeof e.version !== "string" || !VERSION.test(e.version)) throw new Error(`${folder}'s version isn't one`);
  if (e.name !== undefined && (typeof e.name !== "string" || !PACKAGE.test(e.name))) throw new Error(`${folder}'s name isn't a package's`);
  // The tarball of the package it installs as (an alias names its real package): npm's registry's, at its version.
  const real = e.name || folder.split("node_modules/").at(-1);
  const file = `${real.split("/").pop()}-${e.version}.tgz`;
  if (e.resolved !== `${NPM_TARBALLS}${real}/-/${file}`) throw new Error(`${folder} doesn't come from npm's registry as ${real} ${e.version}`);
  if (typeof e.integrity !== "string" || !INTEGRITY.test(e.integrity)) throw new Error(`${folder} has no SHA-512 integrity`);
  for (const k of ["dependencies", "optionalDependencies", "peerDependencies"])
    if (e[k] !== undefined && !isRegistryDeps(e[k])) throw new Error(`${folder}'s ${k} asks for something other than npm's registry's packages`);
  for (const k of ["bin", "engines"]) if (e[k] !== undefined && !isWords(e[k])) throw new Error(`${folder}'s ${k} isn't a list of names`);
  if (e.peerDependenciesMeta !== undefined && !(isObject(e.peerDependenciesMeta) && Object.values(e.peerDependenciesMeta).every((m) => isObject(m) && Object.keys(m).every((k) => k === "optional") && (m.optional === undefined || typeof m.optional === "boolean"))))
    throw new Error(`${folder}'s peerDependenciesMeta isn't npm's`);
  for (const k of ["os", "cpu", "libc"])
    if (e[k] !== undefined && !(Array.isArray(e[k]) && e[k].every((/** @type {unknown} */ x) => typeof x === "string" && /^!?[\w-]{1,32}$/.test(x)))) throw new Error(`${folder}'s ${k} isn't a list of systems`);
  for (const k of ["optional", "peer", "hasInstallScript"]) if (e[k] !== undefined && typeof e[k] !== "boolean") throw new Error(`${folder}'s ${k} isn't true or false`);
  return /** @type {LockEntry} */ (structuredClone(e));
}

/**
 * An agent's tested program checked, or why it isn't one, in words.
 * @param {string} id @param {unknown} raw @returns {TestedAgent}
 */
function agentOf(id, raw) {
  const a = KNOWN_AGENTS.find((x) => x.id === id);
  if (!a || !Object.hasOwn(CHECKED, id)) throw new Error(`Filament doesn't keep ${id}'s program itself`);
  if (!isObject(raw)) throw new Error("it isn't a program");
  const r = /** @type {any} */ (raw);
  if (typeof r.version !== "string" || !RELEASE.test(r.version)) throw new Error("its version isn't a release");
  if (typeof r.at !== "string" || !DAY.test(r.at)) throw new Error("it names no day it was checked");
  if (a.install && "npm" in a.install) {
    if (r.feed !== undefined) throw new Error("it installs with npm, not from a feed");
    const pkg = a.install.npm;
    if (r.npm?.package !== pkg) throw new Error(`its package isn't ${pkg}`);
    if (!isObject(r.npm.lock)) throw new Error("it has no tree");
    /** @type {Record<string, LockEntry>} */
    const lock = {};
    for (const [folder, e] of Object.entries(r.npm.lock)) lock[folder] = entryOf(folder, e);
    const top = lock[`node_modules/${pkg}`];
    if (!top || top.name !== undefined || top.version !== r.version) throw new Error(`its tree doesn't hold ${pkg} ${r.version}`);
    // Every package its packages need is in it, where Node finds it from theirs: a tree npm left one out of (a system's
    // optional program, say) installs without it, and only the people on that system would find out. A peer its package
    // marks optional may be left out.
    for (const [folder, e] of Object.entries(lock)) {
      const needs = [...Object.keys(e.dependencies || {}), ...Object.keys(e.optionalDependencies || {}), ...Object.keys(e.peerDependencies || {}).filter((n) => !e.peerDependenciesMeta?.[n]?.optional)];
      const lacking = needs.find((n) => !foundFrom(lock, folder, n));
      if (lacking) throw new Error(`${folder} needs ${lacking}, which its tree doesn't hold`);
    }
    if (r.cli !== undefined && id !== CLI_AGENT) throw new Error("it runs no Claude Code CLI of Filament's");
    const cli = r.cli === undefined ? null : readCli(r.cli, treeSdk(lock, pkg));
    return { id, version: r.version, at: r.at, npm: { package: pkg, lock }, feed: null, cli };
  }
  if (id !== AGY_ID) throw new Error(`Filament doesn't install ${id} from a tested set`);
  if (r.cli !== undefined) throw new Error("it runs no Claude Code CLI of Filament's");
  if (r.npm !== undefined) throw new Error("it installs from Google's feed, not with npm");
  if (!isObject(r.feed) || !Object.keys(r.feed).length) throw new Error("it names no download");
  /** @type {Record<string, { url: string, sha512: string }>} */
  const feed = {};
  for (const [system, x] of Object.entries(r.feed)) {
    if (!/^[a-z]+_[a-z0-9]+$/.test(system)) throw new Error(`${JSON.stringify(system)} isn't a system Google's feed names`);
    const release = (() => {
      try {
        return checkRelease({ ...(isObject(x) ? x : {}), version: r.version });
      } catch (/** @type {any} */ err) {
        throw new Error(`its download for ${system}: ${err.message}`);
      }
    })();
    // Google's bucket keeps each release under its version (`…/1.5.23-1/…`): a download of another is no program of this.
    if (!new URL(release.url).pathname.split("/").some((s) => s === r.version || s.startsWith(`${r.version}-`)))
      throw new Error(`its download for ${system} isn't ${r.version}'s`);
    feed[system] = { url: release.url, sha512: release.sha512 };
  }
  return { id, version: r.version, at: r.at, npm: null, feed, cli: null };
}

/**
 * A set of tested programs checked whole: each agent's as `agentOf` takes it. Throws, in words that name the agent,
 * at the first thing wrong — a set is taken whole or not at all.
 * @param {unknown} raw @returns {TestedSet}
 */
export function readTested(raw) {
  if (!isObject(raw) || !isObject(raw.agents)) throw new Error("it lists no agents");
  /** @type {Record<string, TestedAgent>} */
  const agents = {};
  for (const [id, a] of Object.entries(raw.agents)) {
    try {
      agents[id] = agentOf(id, a);
    } catch (/** @type {any} */ err) {
      throw new Error(`${isAgentId(id) ? id : "an agent"}: ${err.message}`);
    }
  }
  return { agents };
}

/** The build's own set, read once. @type {TestedSet | null} */
let own = null;
/**
 * This Filament's own tested programs (`tested-agents.json` beside this module). Throws, in words, where the build's
 * file can't be read or isn't a set — a build's fault, which test/agent-tested.test.js keeps from a release.
 * @returns {TestedSet}
 */
export function ownTested() {
  if (own) return own;
  /** @type {unknown} */
  let raw;
  try {
    raw = JSON.parse(readFileSync(new URL(`./${TESTED_ASSET}`, import.meta.url), "utf8"));
  } catch (/** @type {any} */ err) {
    throw new Error(`this Filament's ${TESTED_ASSET} can't be read (${err?.message || err})`);
  }
  try {
    return (own = readTested(raw));
  } catch (/** @type {any} */ err) {
    throw new Error(`this Filament's ${TESTED_ASSET}: ${err.message}`);
  }
}

/**
 * How a tested program installs on this computer, as an update installs a version (installs.js `Installable`): an npm
 * package at its version with its tree (`lock`), or Antigravity's download for this system. Null where the set names no
 * download for this system.
 * @param {TestedAgent} t @param {{ platform?: string, arch?: string }} [o]
 * @returns {import("./installs.js").Installable | null}
 */
export function testedInstallable(t, { platform = process.platform, arch = process.arch } = {}) {
  if (t.npm) return { id: t.id, version: t.version, npx: { name: t.npm.package, version: t.version, args: [], env: {} }, uvx: null, binary: null, lock: t.npm.lock };
  const system = feedTarget(platform, arch);
  const target = platformTarget(platform, arch);
  const r = system && t.feed ? t.feed[system] : null;
  return r && target ? { id: t.id, version: t.version, npx: null, uvx: null, binary: { [target]: agyProgram({ version: t.version, ...r }, platform) } } : null;
}

/**
 * What a tested program installs, as one hash: its version and its tree or downloads, whatever order they were written
 * in. Two sets that name a version so are the same program (app/agent-updates.js: one installed for the next Filament
 * is that Filament's own only where its hash is).
 * @param {TestedAgent} t
 */
export function testedHash(t) {
  /** @param {unknown} v @returns {unknown} */
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : isObject(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  return createHash("sha256").update(JSON.stringify(sorted({ id: t.id, version: t.version, npm: t.npm, feed: t.feed }))).digest("hex");
}
