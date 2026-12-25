// @ts-check
// The person's git accounts (Settings › Git accounts) in the environment of a program Filament starts: the loop's
// commands, a background command, a terminal, a coding agent, a clone of Filament's own. git is named the settings that
// send its ask for a login to Filament, gh the folder with its login, and — in a folder where git has no name to commit
// under — the account's. The tokens are in neither. Laid in as a program starts, after the chat's switch has read the
// command: to its reader (read-only-commands.js) git's settings by environment may be anything, and no `git status`
// under them would count as a read. Nothing is laid in while no account stands, nor for another person's agents. The
// hands import nothing above them: the composition root says where the accounts are read (server.js).
import { settingsEnv } from "../../core/git-logins.js";

/**
 * What a program started in a folder is given. `settings`: git's, each a key and a value; `vars`: the rest.
 * @typedef {{ settings: [string, string][], vars: Record<string, string> }} GitGiven
 */
/**
 * Where the accounts are read. `ready` reads what a folder's repository and git's name there are, before a program
 * starts in it; `known`: whether it was read before; `whole`: git's settings one by one, not by the file that holds them; `hidden`: the logins, each by what
 * it is, which no command's words show.
 * @typedef {{ given: (cwd: string | null) => GitGiven | null, ready: (cwd: string) => Promise<void>, known?: (cwd: string) => boolean, whole?: () => [string, string][], hidden?: () => Record<string, string> }} GitLoginSource
 */
/** From nowhere, until `gitLoginsFrom` says. @type {GitLoginSource} */
let from = { given: () => null, ready: async () => {} };

/** The accounts are read from here, at each program's start. Answers how to take that back. @param {GitLoginSource} source @returns {() => void} */
export function gitLoginsFrom(source) {
  const was = from;
  from = source;
  return () => {
    if (from === source) from = was;
  };
}

/** What a program in `cwd` is given now, or null. `cwd` null: one that serves many folders. @param {string | null} [cwd] */
export const gitGiven = (cwd = null) => from.given(cwd);

/** git's settings one by one, for a program that may not read the file `gitGiven` names. */
export const gitWhole = () => from.whole?.() ?? [];

/** The logins now, each by what it is: what a command prints of them is hidden (passed-env.js `sealedHider`). @returns {Record<string, string>} */
export const gitHidden = () => from.hidden?.() ?? {};

/** A folder read, so what a program in it is given is its own repository's: at once where it was read lately. @param {string} cwd */
export const gitReady = (cwd) => from.ready(cwd).catch(() => {});
/** Whether `gitReady` has nothing to wait for in a folder. @param {string} cwd */
export const gitKnown = (cwd) => from.known?.(cwd) ?? true;

/**
 * An environment with the accounts laid in, for a program about to start in `cwd`. `own` false: another person's
 * agents run it, and it goes as it was.
 * @template {Record<string, string | undefined>} E
 * @param {E} env @param {{ cwd?: string | null, own?: boolean }} [o] @returns {E}
 */
export function withGitLogins(env, { cwd = null, own = true } = {}) {
  const laid = own ? gitLaid(env, cwd) : null;
  return laid ? { ...env, ...laid } : env;
}

/** The commands of git that may ask a host for something: those that write files too, for one kept by LFS or left out of a partial clone. */
const REACHES = new Set(["checkout", "checkout-index", "cherry-pick", "clone", "fetch", "lfs", "ls-remote", "merge", "pull", "push", "read-tree", "rebase", "reset", "restore", "stash", "submodule", "switch", "worktree"]);
/**
 * The environment of a git Filament runs itself: the accounts laid in where its command may reach a host, and into no
 * other, whose filters and hooks have no use for them. @template {Record<string, string | undefined>} E
 * @param {E} env @param {readonly string[]} args  git's words, its command the first that is no setting @returns {E}
 */
export function ownGitEnv(env, args) {
  let i = 0;
  while (args[i] === "-c" || args[i] === "-C") i += 2;
  while (args[i]?.startsWith("-")) i++;
  return withGitLogins(env, { own: REACHES.has(args[i] ?? "") });
}

/** What is laid into `env` for a program in `cwd`, or null while there is nothing. @param {Record<string, string | undefined>} env @param {string | null} cwd @returns {Record<string, string> | null} */
export function gitLaid(env, cwd) {
  const g = from.given(cwd);
  return g ? { ...settingsEnv(env, g.settings), ...g.vars } : null;
}
