// @ts-check
// `filament git …`: the person's git accounts (Settings › Git accounts, app/git-logins.js), through the routes the page
// uses (http/admin/git-accounts.js): which there are and what each is used for, one added, the account a folder's
// repository uses, and whether their other machines may ask for the logins. A token comes typed as stars or piped in,
// never as a word a process list shows, and none is ever said back.
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";
import { CliError, EXIT } from "./client.js";
import { askSecret, readAll } from "./ask.js";
import { flagValue } from "./flows.js";
import { need, table } from "./library.js";

export const GIT_USAGE = "git [--folder <path>] | git found | git add [<host>] [--here | --sign-in | --key-stdin] [--kind github|gitlab] | git use <account> | --by-owner [--folder <path>] | git https on | off [--folder <path>] | git default | check | remove <account> | git label <account> [<label>] | git lend [<machine>] on | off";
export const GIT_HELP = [
  "What Filament starts (chats, agents, terminals, pull requests) signs in with these; git outside Filament is untouched.",
  "add <host>            github.com where none is named. A token is typed as stars, or piped in with --key-stdin; --here takes",
  "                      the login gh or git has on that computer (`git found` lists them; name one after the host); --sign-in",
  "                      signs in on GitHub's own page with a short code, where Filament is registered there. A host of your",
  "                      own is taken for a GitLab; --kind github says it is GitHub Enterprise",
  "use <account>         for this folder's repository alone; --by-owner goes back to the one its owner says",
  "https on              this folder's repository, whose address says SSH, pushed and pulled over https with its account",
  "default <account>     the one its host's repositories use where no owner says another, and whose name commits get where",
  "                      git has none",
  "check <account>       asks its host whether the login stands, and which organisations it reads now",
  "remove <account>      Filament forgets the login; the token stays at its host until you end it there",
  "lend on | off         whether your other machines may ask for these logins; lend <machine> off is that one alone",
  "An account is named by its login, its label, or host/login where two hosts have the same.",
].join("\n");
/** How often a sign-in on GitHub's page is looked at. */
const SIGN_IN_LOOK_MS = 1000;

/** @typedef {{ id: string, kind: "github" | "gitlab", host: string, login: string, name: string, email: string, owners: string[], label?: string, first?: boolean, ended?: { why: string } | null, lent?: { name: string } | null, lacks?: string }} Account */

/** The account a word names: host/login, a login or a label, in any case. @param {Account[]} accounts @param {string} word @returns {Account} */
function accountNamed(accounts, word) {
  const w = word.trim().toLowerCase();
  const byId = accounts.find((a) => a.id.toLowerCase() === w);
  if (byId) return byId;
  const its = accounts.filter((a) => a.login.toLowerCase() === w);
  const found = its.length ? its : accounts.filter((a) => a.label?.toLowerCase() === w);
  if (found.length > 1) throw new CliError(`${found.length} accounts are "${word}": name one by its host (${found.map((a) => a.id).join(", ")})`, EXIT.usage);
  if (!found[0]) throw new CliError(accounts.length ? `no git account is "${word}": they are ${accounts.map((a) => a.id).join(", ")}` : "no git account is here yet: filament git add", EXIT.usage);
  return found[0];
}

/** @param {string | undefined} word @param {string} usage */
function onOff(word, usage) {
  if (word !== "on" && word !== "off") throw new CliError(`usage: filament ${usage}`, EXIT.usage);
  return word === "on";
}

/** What an account is used for, in a few words. @param {Account} a */
function usedFor(a) {
  if (a.ended) return `none: ${a.ended.why}`;
  const owners = a.owners.length ? a.owners.join(", ") : a.login;
  return a.first ? `${a.host}, where no other account is the owner's` : `repositories of ${owners}`;
}

/** The project's line: which account the folder's repository uses, and why. @param {any} s */
function projectLine(s) {
  const p = s.project;
  if (!p) return "";
  const a = s.accounts.find((/** @type {Account} */ x) => x.id === p.account);
  const where = `${p.host}/${p.path}`;
  if (!a) return `${where} uses none: ${p.why}`;
  const owner = p.path.split("/")[0].toLowerCase();
  const why = p.picked === a.id ? "picked for it alone" : a.login.toLowerCase() === owner || a.owners.includes(owner) ? "by its owner" : "the default there";
  return `${where} uses ${a.login} (${why})${p.ssh && !p.https ? "; push and pull go by SSH, with this computer's key (filament git https on)" : ""}`;
}

/** @param {any} s @param {(ms: number) => string} ago */
function listed(s, ago) {
  if (!s.accounts.length) return ["No git account yet: `filament git add` adds one. Until then git and gh use the logins this computer has."];
  const lines = [table([["account", "at", "used for", ""], ...s.accounts.map((/** @type {Account} */ a) => [a.login, a.host, usedFor(a), [a.label, a.first ? "default" : "", a.lent ? `lent by ${a.lent.name}` : ""].filter(Boolean).join(", ")])])];
  for (const a of s.accounts) if (a.lacks && !a.ended) lines.push(`${a.login}: ${a.lacks}`);
  const project = projectLine(s);
  if (project) lines.push(project);
  for (const m of s.machines)
    lines.push(!s.lend || !m.lent ? `${m.name} is lent none.` : m.used ? `${m.name} last used ${m.used.account.split("/").at(-1)} ${ago(Date.now() - m.used.at)} ago${m.used.repo ? ` for ${m.used.repo}` : ""}.` : `${m.name} may ask for these; it has not yet.`);
  return lines;
}

/**
 * `filament git …` → the lines to say, and the answer for --json (the state after what was done, no login in it).
 * @param {any} client @param {import("./commands.js").Run} r @param {{ ago: (ms: number) => string, apart: () => Promise<any> }} say
 *   `apart`: a client a Ctrl+C does not reach, for what is to be ended after one
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function runGit(client, r, { ago, apart }) {
  const [sub = "list", ...words] = r.words;
  const typed = flagValue(r.flags, "folder").trim();
  if ("folder" in r.flags && !typed) throw new CliError("--folder takes a folder's path", EXIT.usage);
  // Another machine's folder is named; this computer's is the one the command stands in.
  const cwd = client.remote ? typed : resolve(typed || ".");
  const read = () => client.get(`/git-accounts${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ""}`);
  /** @param {any} s @param {...string} lines */
  const said = (s, ...lines) => ({ json: s, lines: lines.filter(Boolean) });
  if (sub === "list") {
    const s = await read();
    return said(s, ...listed(s, ago));
  }
  if (sub === "found") {
    const { found } = await client.get("/git-accounts/found");
    return said({ found }, ...(found.length ? [table([["account", "at", "whose login"], ...found.map((/** @type {any} */ f) => [f.login || "-", f.host, f.how === "gh" ? "gh's" : "git's own"])]), `filament git add ${found[0].host}${found[0].login ? ` ${found[0].login}` : ""} --here takes one.`] : ["gh and git have no login here that Filament does not have already."]));
  }
  if (sub === "add") return add(client, r, words, cwd, said, apart);
  if (sub === "lend") {
    const usage = "git lend [<machine>] on | off";
    const on = onOff(words.at(-1), usage);
    const name = words.slice(0, -1).join(" ").trim();
    if (!name) return said(await client.put("/git-accounts/lend", { on, cwd }), on ? "Your other machines may ask for these logins." : "None of your other machines is given a login of these any more. gh there keeps the one it has until its Filament hears.");
    const s = await read();
    const m = s.machines.find((/** @type {any} */ x) => x.name.toLowerCase() === name.toLowerCase());
    if (!m) throw new CliError(s.machines.length ? `none of your machines is "${name}": they are ${s.machines.map((/** @type {any} */ x) => x.name).join(", ")}` : "you have added no other machine (filament machines add)", EXIT.usage);
    return said(await client.put("/git-accounts/lend", { machine: m.mark, may: on, cwd }), on ? `${m.name} may ask for these logins${s.lend ? "" : ", once lending is on: filament git lend on"}.` : `${m.name} is lent none.`);
  }
  if (sub === "use" || sub === "https") {
    const usage = sub === "use" ? "git use <account> | --by-owner [--folder <path>]" : "git https on | off [--folder <path>]";
    const by = r.flags["by-owner"] === true;
    const word = sub === "use" ? (by ? "" : need(words.join(" ").trim(), usage)) : "";
    const on = sub === "https" && onOff(words[0], usage);
    const s = await read();
    const p = s.project;
    if (!p) throw new CliError(cwd ? `${cwd} is no repository of GitHub's or GitLab's that Filament may read: name its folder with --folder <path>` : `name the folder on ${client.remote.name}: --folder <path there>`, EXIT.usage);
    if (sub === "https") {
      if (!p.ssh) return said(s, `${p.host}/${p.path} goes over https already: its address says so.`);
      return said(await client.put("/git-accounts/https", { on, cwd }), on ? `${p.host}/${p.path} goes over https with your account there, in what Filament starts. Its address stays as it is.` : `${p.host}/${p.path} goes by SSH again.`);
    }
    const a = by ? null : accountNamed(s.accounts.filter((/** @type {Account} */ x) => x.host === p.host), word);
    const after = await client.put("/git-accounts/pick", { key: p.key, id: a?.id ?? "", cwd });
    return said(after, projectLine(after));
  }
  if (!["default", "check", "remove", "label"].includes(sub)) throw new CliError(`no git command "${sub}" — usage: filament ${GIT_USAGE}`, EXIT.usage);
  const usage = `git ${sub} <account>${sub === "label" ? " [<label>]" : ""}`;
  const word = need(sub === "label" ? words[0] : words.join(" ").trim(), usage);
  const a = accountNamed((await read()).accounts, word);
  if (a.lent) throw new CliError(`${a.login} is lent by ${a.lent.name}: change it there (--machine ${/\s/.test(a.lent.name) ? `"${a.lent.name}"` : a.lent.name})`, EXIT.failed);
  const at = `/git-accounts/${encodeURIComponent(a.id)}`;
  if (sub === "default") return said(await client.post(`${at}/default`, { cwd }), `${a.login} is the default at ${a.host}.`);
  if (sub === "remove") {
    await client.del(at);
    return said(await read(), `${a.login} at ${a.host} is removed: Filament forgot its login. A token you made for it stands until you end it at ${a.host}.`);
  }
  if (sub === "label") {
    const label = words.slice(1).join(" ").trim();
    return said(await client.patch(at, { label, cwd }), label ? `${a.login} is labelled "${label}".` : `${a.login} has no label.`);
  }
  const s = await client.post(`${at}/check`, { cwd });
  const is = s.accounts.find((/** @type {Account} */ x) => x.id === a.id);
  if (is?.ended) throw new CliError(`${a.host} takes ${a.login}'s login no more: ${is.ended.why}. filament git add ${a.host} signs it in again.`, EXIT.failed, s);
  return said(s, `${a.login} is signed in at ${a.host}.`, is?.owners.length ? `It reads ${is.owners.join(", ")}.` : "", is?.lacks || "");
}

/**
 * An account added: by a login that computer has, on GitHub's own page, or by a token.
 * @param {any} client @param {import("./commands.js").Run} r @param {string[]} words @param {string} cwd
 * @param {(s: any, ...lines: string[]) => { lines: string[], json: any }} said @param {() => Promise<any>} apart
 */
async function add(client, r, words, cwd, said, apart) {
  const host = (words[0] || "github.com").toLowerCase();
  const [here, page, piped] = ["here", "sign-in", "key-stdin"].map((f) => r.flags[f] === true);
  if ([here, page, piped].filter(Boolean).length > 1) throw new CliError("--here, --sign-in and --key-stdin are three ways: one of them", EXIT.usage);
  if (words.length > (here ? 2 : 1) || r.flags.token !== undefined || r.flags.key !== undefined) throw new CliError(`a token is never typed on the command line, which every program here can read: pipe it in (… | filament git add ${host} --key-stdin), or leave it out at a terminal, where it shows as stars. Nothing was added.`, EXIT.usage);
  const kind = flagValue(r.flags, "kind");
  if (kind && kind !== "github" && kind !== "gitlab") throw new CliError("--kind is github or gitlab", EXIT.usage);
  /** @param {any} s */
  const added = (s) => said(s, `${s.added.login} at ${s.added.host} is added: git, gh and pull requests use it in what Filament starts.`, s.accounts.find((/** @type {Account} */ a) => a.id === s.added.id)?.lacks || "", projectLine(s));
  if (here) {
    const { found } = await client.get("/git-accounts/found");
    const its = found.filter((/** @type {any} */ f) => f.host === host && (!words[1] || f.login.toLowerCase() === words[1].toLowerCase()));
    // One account both programs hold is one account: gh's login is taken, as it names its rights.
    const names = new Set(its.map((/** @type {any} */ f) => f.login.toLowerCase()));
    if (!its.length) throw new CliError(`gh and git have no login at ${host}${words[1] ? ` for ${words[1]}` : ""} that Filament does not have already (filament git found)`, EXIT.failed);
    if (names.size > 1) throw new CliError(`${names.size} logins at ${host}: name one, filament git add ${host} <login> --here (${its.map((/** @type {any} */ f) => f.login).join(", ")})`, EXIT.usage);
    const { how, login } = its.find((/** @type {any} */ f) => f.how === "gh") ?? its[0];
    return added(await client.post("/git-accounts/take", { how, host, login, cwd }));
  }
  if (page) {
    if (host !== "github.com") throw new CliError("--sign-in is GitHub's page: another host takes a token", EXIT.usage);
    const { signing } = await client.post("/git-accounts/sign-in", { cwd });
    // Said before --json's answer too, on stderr: with no code there is nothing to type.
    r.err(`Open ${signing.url} and type ${signing.code}`);
    try {
      for (;;) {
        await sleep(SIGN_IN_LOOK_MS, undefined, { signal: r.signal });
        const s = await client.get(`/git-accounts${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ""}`);
        if (s.signing?.id !== signing.id) throw new CliError("The sign-in was given up elsewhere: begin again", EXIT.failed);
        if (s.signing.state === "failed") throw new CliError(s.signing.words, EXIT.failed);
        if (s.signing.state === "done") return said(s, s.signing.words);
      }
    } finally {
      await apart().then((c) => c.del(`/git-accounts/sign-in?id=${encodeURIComponent(signing.id)}`)).catch(() => null);
    }
  }
  if (piped && r.term.input.isTTY) throw new CliError(`--key-stdin reads a token piped in (… | filament git add ${host} --key-stdin): at a terminal, leave it out and type the token`, EXIT.usage);
  if (!piped && !r.term.tty) throw new CliError(`a token is typed at a terminal, or piped in: … | filament git add ${host} --key-stdin. A login gh or git has already needs none: filament git add ${host} --here`, EXIT.needsPerson);
  const token = piped ? await readAll(r.term.input) : await askSecret(r.term, `Paste a token for ${host} (it shows as stars):`);
  if (!token) throw new CliError("no token given: nothing was added", EXIT.usage);
  return added(await client.post("/git-accounts", { host, ...(kind ? { kind } : {}), token, cwd }));
}
