// @ts-check
// The logins this computer has already, offered as accounts so nothing is typed twice (Settings › Git accounts, "On
// this computer"): each account gh is signed in to, and the one git's own helpers hold for github.com and gitlab.com —
// Git Credential Manager, the keychain. Read when the person looks, and nothing is asked of them on the way: no
// sign-in window opens. A token is read only once they take one. And what a folder is to an account: its repository,
// and whether git has a name to commit under there.
import { execFile } from "node:child_process";
import { hostOf, repoAt } from "../../core/git-logins.js";
import { withoutOwnSwitch } from "../tools/own-programs.js";
import { git } from "./snapshot.js";
import { remoteRead } from "./inspect.js";

/** How long gh, or git's helpers, may take. */
const ASK_MS = 10_000;
/** The hosts git's own helpers are asked about. */
const GIT_HOSTS = Object.freeze(["github.com", "gitlab.com"]);

/** @typedef {{ how: "gh" | "git", host: string, login: string }} Found */

/** gh's own words, or "" where it is not there or says no. @param {string[]} args @returns {Promise<string>} */
const gh = (args) =>
  new Promise((resolve) => {
    execFile("gh", args, { env: withoutOwnSwitch({ ...process.env, NO_COLOR: "1", GH_PROMPT_DISABLED: "1" }), timeout: ASK_MS, windowsHide: true }, (_e, stdout, stderr) => resolve(`${stdout}\n${stderr}`));
  });

/** What git's helpers hold for a host: its user and password, or null. @param {string} host @param {string} [login] */
async function gitHolds(host, login = "") {
  const r = await git(["-c", "core.askPass=", "credential", "fill"], {
    cwd: process.cwd(),
    input: `protocol=https\nhost=${host}\n${login ? `username=${login}\n` : ""}\n`,
    env: { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_ASKPASS: "", SSH_ASKPASS: "" },
    timeoutMs: ASK_MS,
  });
  const said = Object.fromEntries(r.out.split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
  return r.code === 0 && said.password ? { login: String(said.username ?? ""), token: String(said.password) } : null;
}

/** The accounts in gh's words (`gh auth status`). @param {string} text @returns {Found[]} */
export const ghAccounts = (text) =>
  [...text.matchAll(/Logged in to (\S+) (?:account|as) (\S+)/g)].map((m) => ({ how: /** @type {const} */ ("gh"), host: hostOf(m[1]), login: m[2] })).filter((f) => f.host);

/** Every login found here, gh's first; git's own left out where gh has the same. @returns {Promise<Found[]>} */
export async function loginsHere() {
  const [said, ...held] = await Promise.all([gh(["auth", "status"]), ...GIT_HOSTS.map((h) => gitHolds(h).catch(() => null))]);
  const found = ghAccounts(said);
  held.forEach((h, i) => {
    if (h && !found.some((f) => f.host === GIT_HOSTS[i] && f.login.toLowerCase() === h.login.toLowerCase())) found.push({ how: "git", host: GIT_HOSTS[i], login: h.login });
  });
  return found;
}

/** One's token. @param {{ how: string, host: string, login: string }} of @returns {Promise<string>} */
export async function tokenHere({ how, host, login }) {
  if (how === "git") return (await gitHolds(host, login))?.token ?? "";
  return (await gh(["auth", "token", "--hostname", host, "--user", login])).trim().split(/\s/)[0] ?? "";
}

/** What git reads before every other setting: the files of its system settings, as `GIT_CONFIG_SYSTEM` names them; null where git does not say. @returns {Promise<string[] | null>} */
export async function systemSettings() {
  if (/^(1|true|yes|on)$/i.test(process.env.GIT_CONFIG_NOSYSTEM ?? "")) return null;
  const said = await git(["var", "GIT_CONFIG_SYSTEM"], { cwd: process.cwd(), timeoutMs: ASK_MS });
  if (said.code === 0) return said.out.split(/\r?\n/).filter(Boolean);
  // Before git 2.42: where one of its settings stands. One with none has nothing to stand in for.
  const old = await git(["config", "--system", "--show-origin", "--list", "-z"], { cwd: process.cwd(), timeoutMs: ASK_MS });
  return old.code < 0 ? null : [...new Set(old.out.split("\0").filter((x) => x.startsWith("file:")).map((x) => x.slice(5)))];
}

/**
 * What a folder is to an account: its repository, as its first remote's address says it (`remoteRead`), and whether git
 * has a whole name to commit under there. `addresses`: that remote's, as its settings write them; `ssh`: whether git goes
 * by SSH there, the person's own `insteadOf` rules counted.
 * @param {string} cwd
 * @returns {Promise<import("../../core/git-logins.js").FolderSays>}
 */
export async function folderSaid(cwd) {
  const none = { host: "", path: "", user: "", ssh: false, addresses: [] };
  const { remote, unread } = await remoteRead(cwd);
  // A folder that does not answer has no name either way: nothing is said of one.
  if (unread) return { ...none, named: true };
  const r = await git(["config", "-z", "--get-regexp", "^(user\\.(name|email)|url\\..*\\.(insteadof|pushinsteadof)|remote\\..*\\.(url|pushurl))$"], { cwd, timeoutMs: ASK_MS });
  /** @type {[string, string][]} */
  const all = r.code === 0 ? r.out.split("\0").filter(Boolean).map((e) => (e.includes("\n") ? [e.slice(0, e.indexOf("\n")), e.slice(e.indexOf("\n") + 1)] : [e, ""])) : [];
  const has = (/** @type {string} */ key) => all.some(([k, v]) => k === key && v);
  const env = process.env;
  const named = (r.code !== 0 && r.code !== 1) || ((has("user.name") || !!env.GIT_AUTHOR_NAME) && (has("user.email") || !!env.GIT_AUTHOR_EMAIL)) || !!env.EMAIL;
  if (!remote) return { ...none, named };
  const its = all.filter(([k]) => k === `remote.${remote.name}.url` || k === `remote.${remote.name}.pushurl`);
  const at = repoAt(its.find(([k]) => k.endsWith(".url"))?.[1]);
  if (!at) return { ...none, named };
  let ssh = at.ssh;
  if (its.length > 1 || all.some(([k]) => k.startsWith("url."))) {
    const goes = await Promise.all([[], ["--push"]].map((o) => git(["remote", "get-url", ...o, remote.name], { cwd, timeoutMs: ASK_MS })));
    ssh = goes.some((g) => g.code === 0 && !/^https:/i.test(g.out));
  }
  return { host: at.host, path: at.path, user: at.user, ssh, addresses: [...new Set(its.map(([, v]) => v))], named };
}
