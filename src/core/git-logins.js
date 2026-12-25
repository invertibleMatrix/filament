// @ts-check
// The accounts at GitHub and GitLab the person signed in to inside Filament (Settings › Git accounts), as git and `gh`
// are given them: which account a repository uses, the few lines of git config that send git's ask for a login to
// Filament, and gh's own file. Pure: the store is services/git-accounts.js, the files and the door git asks at are
// adapters/git/login-files.js and login-door.js, and what runs them is app/git-logins.js.
//
// A repository's account is the one the person picked for it, else the user its address names, else the one whose login
// is the repository's owner, else one whose organisations hold that owner, else the host's default. One account is
// chosen and stands: one refused, or gone, is said, never followed by another, which would push as somebody else.

/** The kinds of place an account is at. @typedef {"github" | "gitlab"} GitHostKind */
/**
 * An account as the pages and git's choice read it: no token in it. `owners`: the organisations or groups it is in, in
 * lower case. `label`: the person's word for it. `ended`: its host refuses its login, since when and why. `lent`: the
 * machine it comes from, where it is another's.
 * @typedef {{ id: string, kind: GitHostKind, host: string, login: string, name: string, email: string, owners: string[],
 *   label?: string, first?: boolean, how?: string, at?: number, ended?: { at: number, why: string } | null,
 *   lent?: { id: string, name: string } | null }} GitAccount
 */

/** The hosts Filament knows by name. Any other is a GitLab or a GitHub Enterprise of the person's company, as they say. */
export const KNOWN_HOSTS = Object.freeze({ "github.com": /** @type {const} */ ("github"), "gitlab.com": /** @type {const} */ ("gitlab") });

/**
 * Filament's own registration at GitHub, an OAuth App with its device flow on: what a sign-in on GitHub's page names.
 * It is no secret. Empty until Filament is registered there; a token or a login this computer has serves meanwhile.
 */
export const GITHUB_CLIENT_ID = "";

/** What a kind is called. @param {GitHostKind} kind */
export const hostWord = (kind) => (kind === "gitlab" ? "GitLab" : "GitHub");

/** A host as git writes it: its name and port, in lower case; "" where it is none. @param {unknown} host */
export function hostOf(host) {
  const h = String(host ?? "").trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/+$/, "");
  return /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/.test(h) ? h : "";
}

/** A repository's path as git asks for it (`owner/repo.git`, LFS's `owner/repo.git/info/lfs`), as `owner/repo` in lower case. @param {unknown} path */
export function repoOf(path) {
  const p = String(path ?? "").replace(/^\/+/, "").replace(/\/info\/lfs(?:\/.*)?$/i, "").replace(/\/+$/, "").replace(/\.git$/i, "");
  return p.toLowerCase();
}

/** The key a repository is kept by: its host and path. @param {string} host @param {string} path */
export const repoKey = (host, path) => `${host}/${repoOf(path)}`;

/**
 * The repository an address of git's names, or null where it names none at a host: `host` with its port where the web is
 * asked at one (an SSH port is no web address's), `path` as the address writes it, less `.git`; `user`: the one an https
 * address names; `ssh`: whether it goes by SSH.
 * @param {unknown} address @returns {{ host: string, path: string, user: string, ssh: boolean } | null}
 */
export function repoAt(address) {
  const a = String(address ?? "").trim();
  const tidy = (/** @type {string} */ p) => p.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
  const url = /^(https|ssh|git\+ssh):\/\/([^/?#]+)\/([^?#]*)/i.exec(a);
  // git's scp-like form, [user@]host:path: no slash before its colon, and a host longer than a Windows drive's letter.
  const scp = url ? null : /^(?:[^@/:\s]+@)?([^:/\s]{2,}):(?!\/\/)(.+)$/.exec(a);
  if (!url && !scp) return null;
  const ssh = !url || url[1].toLowerCase() !== "https";
  const [, authority, rest] = url ? url.slice(1) : ["", scp?.[1] ?? "", scp?.[2] ?? ""];
  const at = authority.lastIndexOf("@");
  const host = hostOf(ssh ? authority.slice(at + 1).replace(/:\d*$/, "") : authority.slice(at + 1));
  let user = "";
  if (!ssh && at > 0)
    try {
      user = decodeURIComponent(authority.slice(0, at).split(":")[0]);
    } catch {}
  const path = tidy(rest);
  return host && path ? { host, path, user, ssh } : null;
}

/**
 * What a folder says of itself: its repository (`repoAt`'s `host`, `path`, `user` and `ssh`, "" where it has none), the
 * addresses its remote has, and whether git has a name to commit under there.
 * @typedef {{ host: string, path: string, user: string, ssh: boolean, addresses: string[], named: boolean }} FolderSays
 */

/** A name as a host or another machine gives one, on one line. @param {unknown} v @param {number} [most] */
export const lineOf = (v, most = 200) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, most) : "");
/** Whether a login is one git's and gh's files take as it is: what GitHub and GitLab let one be. @param {string} login */
export const isLogin = (login) => /^[\w.-]{1,100}(?:\[bot\])?$/.test(login);

/**
 * The account a repository at `host` uses, or null: none is there; the one picked for it is gone; or its address names a
 * user (`https://name@host/…`) that is none of them. `path`: the repository's, "" where git did not say it. `picks`: the person's, an account's id by `repoKey`.
 * @template {GitAccount} T
 * @param {readonly T[]} accounts @param {{ host: string, path?: string, user?: string, picks?: Readonly<Record<string, string>> }} of
 * @returns {T | null}
 */
export function accountFor(accounts, { host, path = "", user = "", picks = {} }) {
  const here = accounts.filter((a) => a.host === host);
  if (!here.length) return null;
  const repo = repoOf(path);
  if (repo && Object.hasOwn(picks, `${host}/${repo}`)) return here.find((a) => a.id === picks[`${host}/${repo}`]) ?? null;
  // A user in the address is the person's own word for whose login it is; `git@` and a token's stand-ins say nobody.
  const named = user && !/^(git|x-access-token|x-oauth-basic|oauth2|token)$/i.test(user) ? user.toLowerCase() : "";
  if (named) return here.find((a) => a.login.toLowerCase() === named) ?? null;
  const first = here.find((a) => a.first) ?? here[0];
  const owner = repo.split("/")[0];
  if (!owner) return first;
  const own = here.find((a) => a.login.toLowerCase() === owner);
  if (own) return own;
  return first.owners.includes(owner) ? first : (here.find((a) => a.owners.includes(owner)) ?? first);
}

/** The commit address a host keeps for an account that shows none. @param {GitHostKind} kind @param {string} host @param {string | number} id @param {string} login */
export const noreply = (kind, host, id, login) => (kind === "gitlab" ? `${id}-${login}@users.noreply.${host}` : `${id}+${login}@users.noreply.${host}`);

/** What a token may be made of: what git's own lines and gh's file carry as it is. @param {unknown} token */
export const isToken = (token) => typeof token === "string" && /^[\x21\x23-\x26\x28-\x5b\x5d-\x7e]{8,4096}$/.test(token);

/**
 * git's settings that send its ask for a login at these hosts to Filament, each a key and a value, in order. The empty
 * helper first drops those the person's git has — Git Credential Manager and the keychain would answer before Filament,
 * with whichever account they hold —, as `gh auth setup-git` does it. `useHttpPath`: git says which repository it asks
 * for, or an owner's account could not be told. `https`: repositories the person had go over https instead, each by its
 * host and path, and `from`, its addresses as its settings write them. git reads one as a beginning, and every address
 * that begins so goes the same way: `from` ends in `.git` (`wholeAddress`), so it is that repository's alone. Said for a
 * push too, or the person's own `pushInsteadOf` for the host would win there.
 * @param {{ hosts: readonly string[], helper: string, https?: readonly { host: string, path: string, from: readonly string[] }[] }} o
 * @returns {[string, string][]}
 */
export function loginSettings({ hosts, helper, https = [] }) {
  return [
    ...hosts.flatMap((h) => /** @type {[string, string][]} */ ([
      [`credential.https://${h}.helper`, ""],
      [`credential.https://${h}.helper`, helper],
      [`credential.https://${h}.useHttpPath`, "true"],
    ])),
    ...https.filter((r) => hosts.includes(r.host)).flatMap((r) => r.from.flatMap((from) => {
      // Each address by its own path: one a remote pushes to alone may be a fork's.
      const to = repoAt(from);
      const web = to && `url.https://${to.host === r.host.split(":")[0] ? r.host : to.host}/${to.path}.git`;
      return /** @type {[string, string][]} */ (web ? [[`${web}.insteadOf`, from], [`${web}.pushInsteadOf`, from]] : []);
    })),
  ];
}
/** Whether an address is one repository's and the beginning of no other's, with no password in it. @param {string} address */
export const wholeAddress = (address) => /\.git\/?$/i.test(address) && !/^[a-z+]+:\/\/[^/@]*:[^/@]*@/i.test(address);

/** A value as a git config file holds it whole. @param {string} v */
const quoted = (v) => `"${v.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`;

/**
 * What a program has of these settings from a Filament that started it, or started what did — a Filament started in a
 * terminal of Filament's own is one —, taken out of its environment: the other's door is not this one's. Every name it
 * lays is told by the folder it stands in, or by the helper.
 * @param {Record<string, string | undefined>} env  changed in place
 */
export function dropLaid(env) {
  const theirs = (/** @type {string | undefined} */ v) => /[\\/]git-logins[\\/]/.test(String(v ?? ""));
  for (const k of ["GH_CONFIG_DIR", "GIT_CONFIG_SYSTEM"]) if (theirs(env[k])) delete env[k];
  const count = Number(env.GIT_CONFIG_COUNT) || 0;
  const all = Array.from({ length: count }, (_, i) => /** @type {[string, string]} */ ([String(env[`GIT_CONFIG_KEY_${i}`] ?? ""), String(env[`GIT_CONFIG_VALUE_${i}`] ?? "")]));
  const said = all.some(([, v]) => v.includes("login-helper.js"));
  const kept = all.filter(([k, v]) => !(k === "include.path" && theirs(v)) && !(said && /^credential\.https:\/\/.+\.(helper|useHttpPath)$/i.test(k)));
  if (kept.length === count) return;
  for (let i = 0; i < count; i++) (delete env[`GIT_CONFIG_KEY_${i}`], delete env[`GIT_CONFIG_VALUE_${i}`]);
  delete env.GIT_CONFIG_COUNT;
  Object.assign(env, settingsEnv({}, kept));
}

/**
 * The name an account's commits have where git has none, as a file git reads in its system settings' place, below every
 * name set anywhere else: for the computer's user, a repository, or by a program as it goes. `system`: the files it
 * stands in for, read as they were.
 * @param {{ name: string, email: string }} account @param {readonly string[]} system
 */
export const nameText = ({ name, email }, system) => configText([["user.name", name], ["user.email", email], ...system.map((f) => /** @type {[string, string]} */ (["include.path", f]))]);

/** Settings (`loginSettings`) as a git config file. @param {readonly [string, string][]} settings */
export function configText(settings) {
  const lines = ["# Written by Filament while it runs: the accounts of Settings › Git accounts. A change made here is lost."];
  for (const [key, value] of settings) {
    const [section, name] = [key.slice(0, key.indexOf(".")), key.slice(key.lastIndexOf(".") + 1)];
    const sub = key.slice(section.length + 1, -(name.length + 1));
    lines.push(`[${section}${sub ? ` ${quoted(sub)}` : ""}]`, `\t${name} = ${quoted(value)}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Settings laid into an environment as git reads them there, after any it holds already.
 * @param {Readonly<Record<string, string | undefined>>} env @param {readonly [string, string][]} settings
 * @returns {Record<string, string>}
 */
export function settingsEnv(env, settings) {
  if (!settings.length) return {};
  const held = Number(env.GIT_CONFIG_COUNT) || 0;
  return {
    GIT_CONFIG_COUNT: String(held + settings.length),
    ...Object.fromEntries(settings.flatMap(([k, v], i) => [[`GIT_CONFIG_KEY_${held + i}`, k], [`GIT_CONFIG_VALUE_${held + i}`, v]])),
  };
}

/**
 * gh's `hosts.yml` for these GitHub accounts, one a host, so no `gh auth switch` in one chat moves the next. Its strings
 * are JSON's, which YAML reads the same. `own`: the person's own file, whose word stands for every other host.
 * @param {readonly { host: string, login: string, token: string }[]} accounts @param {string} [own]
 */
export function ghHosts(accounts, own = "") {
  const s = (/** @type {string} */ v) => JSON.stringify(v);
  const lines = [];
  for (const a of accounts)
    lines.push(`${s(a.host)}:`, "    git_protocol: https", "    users:", `        ${s(a.login)}:`, `            oauth_token: ${s(a.token)}`, `    user: ${s(a.login)}`, `    oauth_token: ${s(a.token)}`);
  let theirs = false;
  for (const l of own.split(/\r?\n/)) {
    const host = /^(\S.*?)\s*:\s*$/.exec(l)?.[1].replace(/^(["'])(.*)\1$/, "$2").toLowerCase();
    if (/^\S/.test(l)) theirs = !!host && !host.startsWith("#") && !accounts.some((a) => a.host === host);
    if (theirs && l.trim()) lines.push(l);
  }
  return `${lines.join("\n")}\n`;
}
