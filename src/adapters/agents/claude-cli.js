// @ts-check
// Claude Code's own program, kept by Filament beside Claude Code's ACP adapter (the owner's of 12-22). The adapter runs
// the Claude Code CLI that comes in its Agent SDK release, and its releases trail the CLI's by one to three days,
// skipping some (claude-agent-acp 0.119.0 shipped 2.1.353 three days after it; 2.1.354, out the day Opus 5.6 launched,
// knew that model and its effort levels, 2.1.353 neither). A Filament build pins the newest CLI where it is newer than
// its adapter's own (tested.js `cli`): the SDK release it comes in, and for each system the npm tarball of the SDK's
// package for it, with its SHA-512, as npm's registry gives them. Filament installs the one for this computer in a
// folder of its own, apart from the agents' installs (whose start sweep takes a folder no receipt names), and starts
// the adapter with CLAUDE_CODE_EXECUTABLE naming it — the adapter's own way to run another CLI, which it refuses only
// where that CLI is older than it needs (claude-agent-acp dist/claude-cli.js) — unless the account names one of its own,
// and never where the adapter's own is as new or its own is not known.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { removeFileSync, removeTree } from "../../files/remove-tree.js";
import { dirname, join } from "node:path";
import { KNOWN_AGENTS } from "../../core/catalogues.js";
import { newerVersion } from "../../core/util.js";

/** The Agent SDK's package; its release names the CLI it carries (`claudeCodeVersion`). */
export const SDK_PACKAGE = "@anthropic-ai/claude-agent-sdk";
/** The systems the SDK ships a CLI for, as its packages name them (`@anthropic-ai/claude-agent-sdk-<system>`). */
export const CLI_SYSTEMS = Object.freeze(["darwin-arm64", "darwin-x64", "linux-arm64", "linux-arm64-musl", "linux-x64", "linux-x64-musl", "win32-arm64", "win32-x64"]);
/**
 * The systems Filament's own builds run on, as the SDK names them (scripts/pin-agents.mjs `SHIPPED_SYSTEMS`, which
 * test/claude-cli.test.js keeps these the same as): a pinned CLI names a program for each.
 */
export const CLI_SHIPPED = Object.freeze(["darwin-arm64", "linux-arm64", "linux-x64", "win32-x64"]);
/** The variable the adapter reads the CLI it runs from. */
export const CLI_VAR = "CLAUDE_CODE_EXECUTABLE";
/** A release: three numbers. */
const RELEASE = /^\d{1,6}\.\d{1,6}\.\d{1,9}$/;
/** A SHA-512, in hex. */
const SHA512 = /^[a-f0-9]{128}$/;
/** How long a Claude Code start waits for the CLI's install under way, at most: past it, it starts on the adapter's own. */
export const CLI_WAIT_MS = 3 * 60_000;
/** How soon an install that failed is tried again, at a start of Claude Code. */
const RETRY_MS = 10 * 60_000;

/**
 * The CLI a Filament build was tested with: Claude Code's version, the SDK release it comes in, and each system's
 * download (npm's tarball of the SDK's package for it) with its SHA-512, in hex.
 * @typedef {{ version: string, sdk: string, programs: Record<string, { url: string, sha512: string }> }} TestedCli
 */

/** Claude Code's adapter's package, as the catalogue installs it. */
export function claudeAdapterPackage() {
  const a = KNOWN_AGENTS.find((x) => x.id === "claude-code");
  return a?.install && "npm" in a.install ? a.install.npm : "@agentclientprotocol/claude-agent-acp";
}

/** npm's tarball of the SDK's package for a system, at a release. @param {string} system @param {string} sdk */
export const cliTarball = (system, sdk) => `https://registry.npmjs.org/${SDK_PACKAGE}-${system}/-/${SDK_PACKAGE.split("/")[1]}-${system}-${sdk}.tgz`;

/** A SHA-512 integrity as npm gives it (`sha512-<base64>`), in hex; null where it is none. @param {unknown} integrity */
export function sha512Hex(integrity) {
  const m = /^sha512-([A-Za-z0-9+/]{86}==)$/.exec(String(integrity || ""));
  return m ? Buffer.from(m[1], "base64").toString("hex") : null;
}

/**
 * This computer as the SDK names its systems; null where it ships none for it. On Linux, musl's where Node runs on it.
 * @param {string} [platform] @param {string} [arch] @param {boolean} [musl]
 */
export function cliSystem(platform = process.platform, arch = process.arch, musl = platform === "linux" && !(/** @type {any} */ (process.report?.getReport?.()))?.header?.glibcVersionRuntime) {
  const name = `${platform}-${arch}${platform === "linux" && musl ? "-musl" : ""}`;
  return CLI_SYSTEMS.includes(name) ? name : null;
}

/**
 * The SDK release a tested tree of the adapter holds (tested.js `lock`): the one Node finds from the adapter's package,
 * nested under it or beside it. Null where the tree holds none.
 * @param {Record<string, { version: string }>} lock @param {string} adapter  the adapter's package
 */
export function treeSdk(lock, adapter) {
  return lock[`node_modules/${adapter}/node_modules/${SDK_PACKAGE}`]?.version ?? lock[`node_modules/${SDK_PACKAGE}`]?.version ?? null;
}

/**
 * A tested CLI checked, or why it isn't one: its versions releases, its SDK newer than the one the adapter's tree holds
 * (`sdk`: an older or the same CLI runs no better than the adapter's own), each program npm's tarball of the SDK's
 * package for its system at that release, with a SHA-512, and one for each system Filament's builds run on.
 * @param {unknown} raw @param {string | null} sdk  the SDK release the adapter's tree holds
 * @returns {TestedCli}
 */
export function readCli(raw, sdk) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("its CLI isn't one");
  const r = /** @type {any} */ (raw);
  const extra = Object.keys(r).find((k) => !["version", "sdk", "programs"].includes(k));
  if (extra) throw new Error(`its CLI has ${JSON.stringify(extra)}, which a tested CLI doesn't hold`);
  if (typeof r.version !== "string" || !RELEASE.test(r.version)) throw new Error("its CLI's version isn't a release");
  if (typeof r.sdk !== "string" || !RELEASE.test(r.sdk)) throw new Error("its CLI's SDK isn't a release");
  if (!sdk) throw new Error(`its tree holds no ${SDK_PACKAGE}, whose CLI a newer one would stand in for`);
  if (!newerVersion(r.sdk, sdk)) throw new Error(`its CLI comes in ${SDK_PACKAGE} ${r.sdk}, no newer than the ${sdk} its tree holds`);
  if (!r.programs || typeof r.programs !== "object" || Array.isArray(r.programs)) throw new Error("its CLI names no download");
  /** @type {Record<string, { url: string, sha512: string }>} */
  const programs = {};
  for (const [system, p] of Object.entries(r.programs)) {
    if (!CLI_SYSTEMS.includes(system)) throw new Error(`${JSON.stringify(system)} isn't a system the SDK ships its CLI for`);
    const x = /** @type {any} */ (p);
    if (!x || typeof x !== "object" || Object.keys(x).some((k) => k !== "url" && k !== "sha512")) throw new Error(`its CLI for ${system} isn't a download`);
    if (x.url !== cliTarball(system, r.sdk)) throw new Error(`its CLI for ${system} isn't npm's tarball of ${SDK_PACKAGE}-${system} ${r.sdk}`);
    if (typeof x.sha512 !== "string" || !SHA512.test(x.sha512)) throw new Error(`its CLI for ${system} has no SHA-512`);
    programs[system] = { url: x.url, sha512: x.sha512 };
  }
  const lacking = CLI_SHIPPED.filter((s) => !programs[s]);
  if (lacking.length) throw new Error(`its CLI names no download for ${lacking.join(", ")}, which Filament's builds run on`);
  return { version: r.version, sdk: r.sdk, programs };
}

/**
 * The CLI an SDK release carries, as a tested set pins it (`readCli` reads it back): its `claudeCodeVersion`, and for
 * each system it ships a package for, npm's tarball of that package with its SHA-512. Throws, in words, where npm's
 * documents don't say them.
 * @param {(pkg: string, version: string) => Promise<any>} read  a release's document at npm (npm-versions.js `releaseManifest`)
 * @param {string} sdk
 * @returns {Promise<TestedCli>}
 */
export async function cliRelease(read, sdk) {
  const m = await read(SDK_PACKAGE, sdk);
  const version = m?.claudeCodeVersion;
  if (typeof version !== "string" || !RELEASE.test(version)) throw new Error(`${SDK_PACKAGE} ${sdk} names no Claude Code release it carries`);
  /** @type {Record<string, { url: string, sha512: string }>} */
  const programs = {};
  for (const system of CLI_SYSTEMS) {
    const pkg = `${SDK_PACKAGE}-${system}`;
    if (!m.optionalDependencies?.[pkg]) continue;
    const p = await read(pkg, sdk);
    const sha512 = sha512Hex(p?.dist?.integrity);
    if (typeof p?.dist?.tarball !== "string" || !sha512) throw new Error(`npm gives no tarball with a SHA-512 for ${pkg} ${sdk}`);
    programs[system] = { url: p.dist.tarball, sha512 };
  }
  return { version, sdk, programs };
}

/** The CLI's file in a package of the SDK's, as its tarball unpacks (`package/`). @param {string} [platform] */
export const cliFile = (platform = process.platform) => `package/${platform === "win32" ? "claude.exe" : "claude"}`;

/**
 * The Claude Code CLI an installed adapter runs by itself: its SDK's `claudeCodeVersion`, read from the package Node
 * finds from the adapter's (nested under it, else beside it) in the install folder its command is in. Null where the
 * command is no install of the adapter's Filament can read (a bare name on the PATH: the person's own).
 * @param {string} command  the adapter's command @param {string} adapter  its package
 * @returns {string | null}
 */
export function adapterCli(command, adapter) {
  const at = String(command || "").replace(/\\/g, "/");
  const i = at.lastIndexOf("/node_modules/");
  if (i < 0) return null;
  const root = at.slice(0, i);
  for (const p of [join(root, "node_modules", adapter, "node_modules", SDK_PACKAGE, "package.json"), join(root, "node_modules", SDK_PACKAGE, "package.json")]) {
    try {
      const v = JSON.parse(readFileSync(p, "utf8"))?.claudeCodeVersion;
      if (typeof v === "string" && RELEASE.test(v)) return v;
    } catch {}
  }
  return null;
}

/**
 * Filament's own Claude Code CLI: the one its tested set pins, installed for this computer in `dir`
 * (`<data dir>/agents/claude-code-cli/<version>/`), and the variable each start of the adapter takes it by.
 * @param {{ dir: string, cli: () => TestedCli | null, adapter: string,
 *   download: (plan: { id: string, folder: string, program: { archive: string, cmd: string, args: string[], env: Record<string, string>, sha256: null, sha512: string, from: string } }, io: { say: (text: string) => void, signal: AbortSignal }) => Promise<void>,
 *   log: (level: string, msg: string) => void, onInstalled?: (version: string) => void, enabled?: () => boolean,
 *   platform?: string, arch?: string, now?: () => number }} o
 *   `cli`: the tested set's, read each time (null where it pins none); `adapter`: the adapter's package; `download`:
 *   installs.js's, which fetches, checks the SHA-512 and unpacks inside the folder; `onInstalled`: a CLI installed —
 *   Claude Code's lists of its models, taken with the CLI before it, are asked again; `enabled`: whether Filament
 *   installs the agents' programs by itself now (their updates' switch): one installed already is run either way
 */
export function createClaudeCli({ dir, cli, adapter, download, log, onInstalled = () => {}, enabled = () => true, platform = process.platform, arch = process.arch, now = Date.now }) {
  const system = cliSystem(platform, arch);
  /** The install under way, its version. @type {{ version: string, done: Promise<void> } | null} */
  let installing = null;
  /** The last install that failed: its version, why, when. @type {{ version: string, why: string, at: number } | null} */
  let failed = null;
  /** The CLI's folder at a version. @param {string} version */
  const folderOf = (version) => join(dir, version);
  /** The CLI's command at a version. @param {string} version */
  const commandOf = (version) => join(folderOf(version), "program", ...cliFile(platform).split("/"));
  /** Written once a version is unpacked whole: a program a stop cut short as it unpacked has its name, and runs nothing. @param {string} version */
  const wholeOf = (version) => join(folderOf(version), "installed.json");
  /** The CLI the set pins, with its download for this computer; null where there is none. */
  const pinned = () => {
    try {
      const c = cli();
      const p = c && system ? c.programs[system] : null;
      return c && p ? { version: c.version, url: p.url, sha512: p.sha512 } : null;
    } catch (err) {
      log("warn", `agents: Filament's Claude Code CLI can't be read from its tested set (${/** @type {any} */ (err)?.message || err})`);
      return null;
    }
  };

  /** The pinned CLI where it is installed here: its version and its command. */
  function installed() {
    const p = pinned();
    return p && existsSync(wholeOf(p.version)) && existsSync(commandOf(p.version)) ? { version: p.version, command: commandOf(p.version) } : null;
  }

  /**
   * The pinned CLI installed, where it isn't yet: once at a time, a failed one tried again `RETRY_MS` after; the other
   * versions' folders go once it is. Never rejects: a failure is said in the log, and the adapter runs its own.
   * @returns {Promise<void>}
   */
  function ensure() {
    const p = pinned();
    if (!p || installed() || !enabled()) return Promise.resolve();
    if (installing?.version === p.version) return installing.done;
    if (failed?.version === p.version && now() - failed.at < RETRY_MS) return Promise.resolve();
    const signal = new AbortController().signal;
    const done = (async () => {
      log("info", `agents: installing Claude Code ${p.version} for Claude Code's adapter, newer than the CLI it comes with`);
      try {
        removeFileSync(wholeOf(p.version));
        await download({ id: "claude-code", folder: folderOf(p.version), program: { archive: p.url, cmd: cliFile(platform), args: [], env: {}, sha256: null, sha512: p.sha512, from: "npm's registry" } }, { say: () => {}, signal });
        writeFileSync(wholeOf(p.version), JSON.stringify({ version: p.version, at: now() }), { flush: true });
        failed = null;
        log("info", `agents: Claude Code ${p.version} installed for Claude Code's adapter`);
        await dropOthers(p.version);
        try {
          onInstalled(p.version);
        } catch (err) {
          log("warn", `agents: Claude Code ${p.version}'s install could not be told (${/** @type {any} */ (err)?.message || err})`);
        }
      } catch (err) {
        failed = { version: p.version, why: String(/** @type {any} */ (err)?.message || err).slice(0, 300), at: now() };
        log("warn", `agents: Claude Code ${p.version} could not be installed (${failed.why}): Claude Code's adapter runs the CLI it comes with`);
        await removeTree(folderOf(p.version), { tries: 5, delayMs: 200, within: dir }).catch(() => {});
      } finally {
        installing = null;
      }
    })();
    installing = { version: p.version, done };
    return done;
  }

  /** The folders of versions other than `keep`. @param {string} keep */
  async function dropOthers(keep) {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true }))
      if (e.isDirectory() && e.name !== keep)
        await removeTree(join(dir, e.name), { tries: 5, delayMs: 200, within: dir }).catch((err) => log("warn", `agents: an earlier Claude Code CLI (${e.name}) stays, held still: ${err?.message || err}`));
  }

  /**
   * What a start of the adapter at `command` takes Filament's CLI by: `CLAUDE_CODE_EXECUTABLE` naming it, where it is
   * installed and newer than the CLI the adapter comes with, and `env` (the account's) names none of its own. Nothing
   * where the adapter's own CLI is not known: one the person installed may run a newer one.
   * @param {string} command @param {Record<string, unknown> | undefined} env
   * @returns {Record<string, string>}
   */
  function envFor(command, env) {
    if (env && Object.hasOwn(env, CLI_VAR)) return {};
    const mine = installed();
    if (!mine) return {};
    const theirs = adapterCli(command, adapter);
    return theirs && newerVersion(mine.version, theirs) ? { [CLI_VAR]: mine.command } : {};
  }

  /**
   * Where Claude Code's next start stands: a start waits for an install of the pinned CLI under way (`ensure`), at most
   * `CLI_WAIT_MS`, then starts on what is installed.
   */
  async function ready() {
    const going = ensure();
    if (!installing) return going;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    await Promise.race([going, new Promise((r) => (timer = setTimeout(r, CLI_WAIT_MS)))]);
    clearTimeout(timer);
  }

  /**
   * What the card says of it: the pinned CLI's version, whether it is installed, the install under way, the last
   * failure. Null where the set pins none for this computer.
   */
  function view() {
    const p = pinned();
    if (!p) return null;
    return { version: p.version, installed: !!installed(), installing: installing?.version === p.version, failed: failed?.version === p.version ? failed.why : null, folder: dirname(commandOf(p.version)) };
  }

  return { ensure, ready, envFor, installed, view };
}
