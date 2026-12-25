// @ts-check
// The person's git accounts at work (Settings › Git accounts): signed in to once inside Filament, and then git, `gh`
// and pull requests use them in every chat, agent and terminal, while git's logins outside Filament stay as they are.
// An account comes from a token typed, from a login this computer has already (gh's, or git's own), or from the host's
// own sign-in page with a short code, where Filament is registered there. git asks for a login each time it needs one
// (adapters/git/login-door.js) and is answered with the repository's account (core/git-logins.js `accountFor`); gh reads
// a file kept fresh for it (login-files.js). A login that runs out is made anew before it does; one its host refuses is
// marked so and says so, and no other account takes its place.
import { randomUUID } from "node:crypto";
import { accountFor, hostOf, isToken, KNOWN_HOSTS, repoKey, repoOf, wholeAddress } from "../core/git-logins.js";

/** A login is made anew once it has this long left: a push begun with it has its hour. */
const RENEW_BEFORE_MS = 60 * 60_000;
/** How often the logins are looked at for one that runs out. */
const LOOK_MS = 10 * 60_000;
/** How long what a folder said of its repository and of git's name there stands. */
const FOLDER_MS = 60_000;
/** How long a program's start waits for a folder to say: a share that is gone holds none up. */
const FOLDER_WAIT_MS = 3000;
/** As many borrowed logins as are remembered, to be hidden in what commands print. */
const HANDED_MOST = 200;
/** The folder gh is given where no account answers for its repository: it works as nobody there, and says so. */
const NOBODY = "nobody";
/** What stands in gh's file for a login that is not at hand: its host refuses it. */
const NO_LOGIN = "filament-has-no-login-for-this-account";

/** @typedef {import("../services/git-accounts.js").KeptAccount} KeptAccount */
/** @typedef {import("../core/git-logins.js").GitAccount} GitAccount */
/** What another of the person's machines lends: its accounts, and a login of one at each ask. @typedef {{ accounts: () => GitAccount[], login: (account: GitAccount, ask: { host: string, repo: string }) => Promise<{ username: string, password: string, until?: number }> }} Lent */
/** @typedef {import("../core/git-logins.js").FolderSays} FolderSays */

/** An account with no secret in it. @param {KeptAccount} a @returns {GitAccount} */
export const shown = ({ token: _t, refreshToken: _r, expiresAt: _e, refreshBy: _b, ...a }) => a;

/**
 * @param {{
 *   store: ReturnType<typeof import("../services/git-accounts.js").createGitAccountStore>,
 *   hosts: ReturnType<typeof import("../adapters/git/git-hosts.js").createGitHosts>,
 *   files: ReturnType<typeof import("../adapters/git/login-files.js").createLoginFiles>,
 *   door: (answer: (ask: any) => Promise<object>) => { open: () => Promise<string>, close: () => Promise<unknown> },
 *   here: { found: () => Promise<{ how: "gh" | "git", host: string, login: string }[]>, token: (of: { how: string, host: string, login: string }) => Promise<string>, system?: () => Promise<string[] | null> },
 *   folder: (cwd: string) => Promise<FolderSays>,
 *   clientId?: string, lent?: Lent | null, now?: () => number, changed?: () => void, told?: () => void, log?: (level: string, msg: string) => void,
 *   later?: (fn: () => void, ms: number) => any, stop?: (t: any) => void }} o
 *   `here`: the logins this computer has already, one's token, and the files of git's system settings; `folder`: what one says; `clientId`: Filament's registration at GitHub, "" where it has none; `changed`: the pages are told; `told`: the person's
 *   other machines are to hear whose accounts are here now
 */
export function createGitLogins({ store, hosts, files, door, here, folder, clientId = "", lent = null, now = Date.now, changed = () => {}, told = () => {}, log = () => {}, later = (fn, ms) => setTimeout(fn, ms).unref(), stop = clearTimeout }) {
  /** Where git's helper asks, once it is open. @type {string | null} */
  let at = null;
  /** @type {ReturnType<typeof door> | null} */
  let opened = null;
  let ended = false;
  /** What of it is under way (`ready`). */
  let last = Promise.resolve();
  /** @type {any} */
  let timer = null;
  /** @type {Map<string, FolderSays & { at: number }>} */
  const folders = new Map();
  /** @type {Map<string, Promise<void>>} */
  const reading = new Map();
  /** A login being made anew, by its account: every ask meanwhile waits on the one. @type {Map<string, Promise<KeptAccount>>} */
  const renewing = new Map();
  /** The borrowed logins at hand for gh's file, by account; `at`: since when that account is signed in there. @type {Map<string, { password: string, until: number, at?: number }>} */
  const borrowed = new Map();
  /** The logins other machines gave, by what each is: hidden in what commands print. @type {Map<string, string>} */
  const handed = new Map();
  /** The files of git's system settings, which a name for commits is laid under; null where git does not say. @type {string[] | null | undefined} */
  let system;
  /** The sign-in under way on a host's page. @type {{ id: string, host: string, code: string, url: string, until: number, state: "waiting" | "done" | "failed", words: string } | null} */
  let signing = null;

  const kept = () => store.get().accounts;
  /** Every account a program here may use: this machine's own, then another's that is not here, or whose login here ended. @returns {GitAccount[]} */
  function all() {
    const own = kept();
    const theirs = (lent?.accounts() ?? []).filter((a) => !own.some((x) => x.id === a.id && (!x.ended || a.ended)));
    return [...own.filter((a) => !theirs.some((x) => x.id === a.id)), ...theirs.map((a) => ({ ...a, first: a.first && !own.some((x) => x.host === a.host) }))];
  }
  const hostsNow = () => [...new Set(all().map((a) => a.host))];

  /** git's and gh's files as they should stand: after every change of an account or a login. */
  function write() {
    if (ended || !at) return;
    // One account a host in each folder; one with no login at hand holds a word its host refuses, as gh, finding none,
    // would work as whoever this computer's own gh is signed in as.
    const github = all().filter((a) => a.kind === "github").map((a) => ({ id: a.id, host: a.host, login: a.login, first: a.first === true, token: (a.lent ? borrowed.get(a.id)?.password : a.ended ? "" : kept().find((x) => x.id === a.id)?.token) || NO_LOGIN }));
    const ghAt = [...new Set(github.map((a) => a.host))];
    const gh = github.map((a) => ({ id: a.id, hosts: ghAt.map((h) => (h === a.host ? a : (github.find((x) => x.host === h && x.first) ?? /** @type {typeof a} */ (github.find((x) => x.host === h))))) }));
    if (gh.length) gh.push({ id: NOBODY, hosts: ghAt.map((h) => ({ id: NOBODY, host: h, login: NOBODY, first: true, token: NO_LOGIN })) });
    try {
      files.write({ door: at, hosts: hostsNow(), https: store.get().https, gh, ...(system ? { names: all(), system } : {}) });
    } catch (/** @type {any} */ e) {
      log("warn", `git accounts: what git and gh read could not be written (${e?.message || e})`);
    }
  }
  /** The door opened with the first account and closed with the last, its files with it. One change at a time. */
  function ready() {
    last = last.then(async () => {
      const any = !ended && all().length > 0;
      if (any && !opened) {
        if (system === undefined) system = (await here.system?.().catch(() => null)) ?? null;
        const d = door(answer);
        at = await d.open().catch((/** @type {any} */ e) => (log("warn", `git accounts: git cannot ask Filament for a login (${e?.message || e})`), null));
        opened = at ? d : null;
      }
      if (any) write();
      else {
        const d = opened;
        opened = at = null;
        await d?.close();
        files.remove();
      }
      look();
    });
    return last;
  }
  /** @param {Parameters<typeof store.set>[0]} change */
  async function keep(change) {
    store.set(change);
    await ready();
    changed();
    told();
  }
  /** @param {string} id @param {Partial<KeptAccount>} change */
  const put = (id, change) => keep({ accounts: kept().map((a) => (a.id === id ? { ...a, ...change } : a)) });

  /** An account whose login has time left, made anew where it has little. @param {KeptAccount} was @returns {Promise<KeptAccount>} */
  function fresh(was) {
    // As it is kept now: another ask may have made it anew since it was read.
    const a = kept().find((x) => x.id === was.id) ?? was;
    if (!a.expiresAt || a.expiresAt - now() > RENEW_BEFORE_MS || !a.refreshToken) return Promise.resolve(a);
    const under = renewing.get(a.id);
    if (under) return under;
    const p = (async () => {
      /** Signed in again, or removed, while its host was asked: what it says is of a login that is no more. */
      const moved = () => kept().find((x) => x.id === a.id)?.refreshToken !== a.refreshToken;
      try {
        const got = await hosts.renew(a.host, clientId, String(a.refreshToken));
        if (!moved()) await put(a.id, { ended: null, ...got });
        return kept().find((x) => x.id === a.id) ?? { ...a, ...got };
      } catch (/** @type {any} */ e) {
        if (e?.refused && moved()) return kept().find((x) => x.id === a.id) ?? a;
        if (e?.refused) {
          await put(a.id, { ended: { at: now(), why: String(e.message) }, token: undefined, refreshToken: undefined, expiresAt: undefined });
          throw e;
        }
        // The host is out of reach: the login it has stands as long as it lasts.
        if (Number(a.expiresAt) > now()) return a;
        throw e;
      } finally {
        renewing.delete(a.id);
      }
    })();
    renewing.set(a.id, p);
    return p;
  }

  /** The logins looked at now and then: one about to run out made anew, so gh's file never holds one that has. */
  function look() {
    stop(timer);
    timer = null;
    if (ended || (!kept().some((a) => a.expiresAt && !a.ended) && !lent?.accounts().length)) return;
    timer = later(() => void renewAll().finally(look), LOOK_MS);
  }
  async function renewAll() {
    for (const a of kept()) if (!a.ended) await fresh(a).catch((e) => log("warn", `git accounts: ${a.login} at ${a.host} was not made anew (${e?.message || e})`));
    await borrow();
  }
  /** The logins gh works by here that another machine lends: asked for while they have little time left. */
  async function borrow() {
    const theirs = all().filter((a) => a.lent && a.kind === "github");
    for (const id of [...borrowed.keys()]) if (!theirs.some((a) => a.id === id)) borrowed.delete(id);
    for (const a of theirs) {
      const had = borrowed.get(a.id);
      if (had && had.at === a.at && had.until - now() > RENEW_BEFORE_MS / 2) continue;
      const got = await lent?.login(a, { host: a.host, repo: "" }).catch(() => null);
      if (got?.password) borrowed.set(a.id, { password: got.password, until: got.until ?? now() + 24 * 60 * 60_000, at: a.at });
      else if (had && had.until <= now()) borrowed.delete(a.id);
    }
    write();
  }

  /** Why `accountFor` finds a repository no account. @param {readonly GitAccount[]} among @param {{ host: string, path: string, user: string }} of */
  function whyNone(among, { host, path, user }) {
    if (!among.some((x) => x.host === host)) return `no account for ${host}: add one in Settings › Git accounts`;
    if (Object.hasOwn(store.get().picks, repoKey(host, path))) return `the account picked for ${host}/${repoOf(path)} is not here any more: pick another in Settings › Git accounts, or with filament git use`;
    return `${user} at ${host}, whom the repository's address names, is none of your git accounts: add it in Settings › Git accounts, or take the name out of the address`;
  }

  /**
   * The login a repository uses, as git takes it, or why there is none. `by`: another machine of the person's asks.
   * @param {{ host: string, path?: string, user?: string, account?: string }} ask @param {{ lentAlone?: boolean }} [o]
   * @returns {Promise<{ username: string, password: string, until?: number } | { why: string }>}
   */
  async function login({ host, path = "", user = "", account = "" }, { lentAlone = false } = {}) {
    const among = lentAlone ? kept() : all();
    const a = account ? among.find((x) => x.id === account) ?? null : accountFor(among, { host, path, user, picks: store.get().picks });
    if (!a) return { why: account ? "that account is not here any more" : whyNone(among, { host, path, user }) };
    if (a.ended) return { why: `${host} no longer takes ${a.login}'s login (${a.ended.why}): sign in again in Settings › Git accounts${a.lent ? ` on ${a.lent.name}` : ""}` };
    if (a.lent) {
      try {
        const got = await /** @type {Lent} */ (lent).login(a, { host, repo: repoOf(path) });
        handed.delete(got.password);
        handed.set(got.password, `the git login of ${a.login} at ${host}`);
        if (handed.size > HANDED_MOST) handed.delete(/** @type {string} */ (handed.keys().next().value));
        return got;
      } catch (/** @type {any} */ e) {
        return { why: `${a.login} at ${host} is lent by ${a.lent.name}, which gave no login (${e?.message || e})` };
      }
    }
    try {
      const f = await fresh(/** @type {KeptAccount} */ (a));
      return f.token ? { username: f.login, password: f.token, ...(f.expiresAt ? { until: f.expiresAt } : {}) } : { why: `${a.login} at ${host} has no login: sign in again in Settings › Git accounts` };
    } catch (/** @type {any} */ e) {
      return { why: `${a.login}'s login at ${host} could not be made anew (${e?.message || e})` };
    }
  }

  /** What git's helper asks: a login, or that the one it was given was turned down. @param {any} ask */
  async function answer(ask) {
    const host = hostOf(ask?.host);
    if (!host || ask?.protocol !== "https") return { why: "Filament gives logins for https addresses alone" };
    if (ask.op === "erase") {
      await turnedDown(host, String(ask.password ?? ""));
      return {};
    }
    return login({ host, path: String(ask.path ?? ""), user: String(ask.username ?? "") });
  }
  /** git says a login was turned down: its host is asked, as a repository the account may not write to turns it down too. @param {string} host @param {string} token */
  async function turnedDown(host, token) {
    const a = kept().find((x) => x.host === host && x.token === token);
    if (a && !a.ended) await check(a);
  }
  /** An account read anew from its host: who it is, its organisations, and whether its login stands. @param {KeptAccount} a */
  async function check(a) {
    const { token = "" } = await fresh(a);
    if (!token) return;
    /** Whether the login asked about is still the one kept. */
    const stands = () => kept().find((x) => x.id === a.id)?.token === token;
    try {
      const { id: _i, scopes, ...who } = await hosts.whose(a.kind, a.host, token);
      if (stands()) await put(a.id, { ...who, ...(scopes ? { scopes } : {}), ended: null });
    } catch (/** @type {any} */ e) {
      if (e?.refused && !stands()) return;
      if (e?.refused) await put(a.id, { ended: { at: now(), why: String(e.message) } });
      else throw e;
    }
  }

  /**
   * An account by a login its host was asked about. `as`: the account it is to be a new login of, and of no other.
   * @param {{ kind: import("../core/git-logins.js").GitHostKind, host: string, how: KeptAccount["how"], given: import("../adapters/git/git-hosts.js").Given, as?: string }} o
   */
  async function join({ kind, host, how, given, as = "" }) {
    const { id: _i, scopes, ...who } = await hosts.whose(kind, host, given.token);
    const id = `${host}/${who.login.toLowerCase()}`;
    if (as && as !== id) throw new Error(`That login is ${who.login}'s, not ${as.slice(as.indexOf("/") + 1)}'s: add ${who.login} as an account of its own, or sign in at ${host} as the other first.`);
    const had = kept().find((a) => a.id === id);
    /** @type {KeptAccount} */
    const a = { id, kind, host, ...who, how, at: now(), ...(had?.label ? { label: had.label } : {}), first: had ? had.first : !kept().some((x) => x.host === host), ...given, ...(scopes ? { scopes } : {}), ended: null };
    await keep({ accounts: had ? kept().map((x) => (x === had ? a : x)) : [...kept(), a] });
    log("info", `git accounts: ${a.login} at ${host} ${had ? "signed in again" : "added"} (${how})`);
    return shown(a);
  }
  /** What a token lacks for pushing, in words, or "". GitHub says a classic token's scopes; a fine-grained one's it does not. @param {GitAccount & { scopes?: string[] }} a */
  const lacks = (a) => (a.kind === "github" && a.scopes?.length && !a.scopes.includes("repo") ? `This token may not push to private repositories: it lacks the "repo" scope.` : "");

  /** What a folder's repository is, and whether git has a name there, read where it was not lately, or `anew`. @param {string} cwd @param {boolean} [anew] @returns {Promise<void>} */
  function readFolder(cwd, anew = false) {
    const had = folders.get(cwd);
    if (had && !anew && now() - had.at < FOLDER_MS) return Promise.resolve();
    const under = reading.get(cwd);
    if (under) return under;
    const p = folder(cwd)
      // And gh's files stand as they should, whatever a program wrote there since.
      .then((f) => (folders.set(cwd, { ...f, at: now() }), write()))
      .finally(() => void reading.delete(cwd));
    reading.set(cwd, p);
    return p;
  }
  /** Whether these logins are one of the person's machines' to ask for. @param {string} mark */
  const lends = (mark) => store.get().lend && !store.get().notTo.includes(mark);
  /** The host an account of a folder's repository is at: its web's, whose port an SSH address does not say. @param {FolderSays} f */
  const webOf = (f) => (f.ssh ? (all().find((a) => a.host === f.host) ?? all().find((a) => a.host.split(":")[0] === f.host))?.host : null) ?? f.host;
  /** The account a folder's repository uses, or null. @param {FolderSays} f */
  const accountOf = (f) => (f.host ? accountFor(all(), { host: webOf(f), path: f.path, user: f.user, picks: store.get().picks }) : null);

  return {
    /** The accounts as Filament starts: git's door open where there is one. */
    start: async () => {
      // What a Filament that was killed left there names a door that is gone.
      files.remove();
      await ready();
      void renewAll().finally(look);
    },
    close() {
      ended = true;
      stop(timer);
      return ready();
    },
    /** Another machine's accounts came or went. */
    lentChanged: async () => {
      await ready();
      await borrow();
      changed();
    },
    login,
    shown: () => kept().map(shown),
    /** What the page shows, for the project in `cwd`. @param {string} [cwd] */
    async state(cwd = "") {
      if (cwd) await readFolder(cwd, true).catch(() => {});
      const f = folders.get(cwd);
      const its = f?.host ? accountOf(f) : null;
      const host = f?.host ? webOf(f) : "";
      const https = store.get().https.some((r) => r.host === host && repoOf(r.path) === repoOf(f?.path) && !!f?.addresses.every((x) => /^https:/i.test(x) || r.from.includes(x)));
      const key = f?.host ? repoKey(host, f.path) : "";
      return {
        accounts: all().map((a) => ({ ...(a.lent ? a : shown(/** @type {KeptAccount} */ (a))), lacks: lacks(a) })),
        signIn: !!clientId,
        signing,
        project: f?.host ? { key, host, path: f.path, ssh: f.ssh, https, account: its?.id ?? null, why: its ? "" : whyNone(all(), { ...f, host }), picked: store.get().picks[key] ?? null, named: f.named } : null,
        lend: store.get().lend,
        notTo: store.get().notTo,
        used: store.get().used,
      };
    },
    /** An account by a token typed; `as`: a new login of that account. @param {{ host: unknown, kind?: unknown, token: unknown, as?: string }} o */
    async add({ host: said, kind, token, as }) {
      const host = hostOf(said);
      if (!host) throw new Error("Type the host as its address names it, such as github.com or gitlab.example.com.");
      const t = String(token ?? "").trim();
      if (!isToken(t)) throw new Error("That is no token: paste it whole, with nothing before or after it.");
      return join({ kind: KNOWN_HOSTS[/** @type {keyof typeof KNOWN_HOSTS} */ (host)] ?? (kind === "github" ? "github" : "gitlab"), host, how: "token", given: { token: t }, as });
    },
    /** The logins this computer has already that are not here yet. */
    found: async () => (await here.found()).filter((f) => !kept().some((a) => !a.ended && a.host === f.host && a.login.toLowerCase() === f.login.toLowerCase())),
    /** One of them taken. @param {{ how: "gh" | "git", host: string, login: string }} of */
    async take(of) {
      const host = hostOf(of.host);
      const token = await here.token({ ...of, host });
      if (!isToken(token)) throw new Error(`${of.how === "gh" ? "gh" : "git"} gave no login for ${of.login || host}.`);
      return join({ kind: KNOWN_HOSTS[/** @type {keyof typeof KNOWN_HOSTS} */ (host)] ?? "github", host, how: of.how, given: { token } });
    },
    /** A sign-in begun on GitHub's own page: the code to type there. `as`: `add`'s. @param {{ as?: string }} [o] */
    async signIn({ as } = {}) {
      if (!clientId) throw new Error("Filament is not registered at GitHub yet: paste a token, or take gh's login.");
      const host = "github.com";
      const b = await hosts.signIn(host, clientId);
      const id = randomUUID();
      signing = { id, host, code: b.code, url: b.url, until: b.until, state: "waiting", words: "" };
      const mine = () => signing?.id === id && !ended;
      const over = (/** @type {"done" | "failed"} */ state, /** @type {string} */ words) => {
        if (mine() && signing) (signing = { ...signing, state, words }), changed();
      };
      const wait = (/** @type {number} */ every) =>
        void later(async () => {
          if (!mine()) return;
          if (now() > b.until) return over("failed", "The code ran out before the sign-in: begin again");
          try {
            const got = await hosts.signedIn(host, clientId, { device: b.device, every });
            if (!mine()) return;
            if ("wait" in got) return wait(got.wait);
            const a = await join({ kind: "github", host, how: "oauth", given: got, as });
            over("done", `Signed in as ${a.login}.`);
          } catch (/** @type {any} */ e) {
            // Out of reach for a moment: the code stands, and is looked at again.
            if (!e?.status && !e?.refused && /could not be reached|did not answer/.test(String(e?.message))) return wait(every);
            over("failed", String(e?.message || e));
          }
        }, every);
      wait(b.every);
      changed();
      return signing;
    },
    /** The sign-in `id` left; one begun since goes on. @param {string} id */
    leave(id) {
      if (signing?.id !== id) return;
      signing = null;
      changed();
    },
    /** Its login read again from its host. @param {string} id */
    async check(id) {
      const a = kept().find((x) => x.id === id);
      if (a) await check(a);
    },
    /** The account its host's repositories use where nothing says another. @param {string} id */
    async first(id) {
      const a = kept().find((x) => x.id === id);
      if (a) await keep({ accounts: kept().map((x) => (x.host === a.host ? { ...x, first: x.id === id } : x)) });
    },
    /** The person's word for it. @param {string} id @param {string} label */
    label: (id, label) => put(id, { label: String(label).trim().slice(0, 40) || undefined }),
    /** An account gone from Filament: its picks with it, the next of its host the first. @param {string} id */
    async remove(id) {
      const a = kept().find((x) => x.id === id);
      if (!a) return;
      const rest = kept().filter((x) => x !== a);
      const next = a.first ? rest.find((x) => x.host === a.host) : null;
      await keep({ accounts: rest.map((x) => (x === next ? { ...x, first: true } : x)), picks: Object.fromEntries(Object.entries(store.get().picks).filter(([, v]) => v !== id)) });
      log("info", `git accounts: ${a.login} at ${a.host} removed`);
    },
    /** The account one repository uses, whatever its owner says; "" for the one its owner says. @param {string} key @param {string} id */
    async pick(key, id) {
      const { [key]: _was, ...picks } = store.get().picks;
      if (id && !all().some((a) => a.id === id && key.startsWith(`${a.host}/`))) throw new Error("That account is not at this repository's host.");
      await keep({ picks: id ? { ...picks, [key]: id } : picks });
    },
    /** A folder's repository, whose address says SSH, gone over https in what Filament starts, or no more. @param {string} cwd @param {boolean} on */
    async overHttps(cwd, on) {
      await readFolder(cwd, true);
      const f = folders.get(cwd);
      if (!f?.host || !/^[\w.~-]+(?:\/[\w.~-]+)+$/.test(f.path)) throw new Error("That folder has no repository of a host's.");
      const host = webOf(f);
      const rest = store.get().https.filter((r) => !(r.host === host && repoOf(r.path) === repoOf(f.path)));
      if (on && !f.addresses.every(wholeAddress)) throw new Error("Its address does not end in .git, so git would take every repository whose name only begins the same for it: write .git at its end first (git remote set-url).");
      await keep({ https: on ? [...rest, { host, path: f.path, from: f.addresses }] : rest });
    },
    /** Whether the person's other machines may ask for these logins, all of them or one. @param {{ on?: boolean, machine?: string, may?: boolean }} o */
    async lending({ on, machine, may }) {
      const { lend, notTo } = store.get();
      await keep({ lend: on ?? lend, notTo: machine ? [...notTo.filter((m) => m !== machine), ...(may === false ? [machine] : [])] : notTo });
    },
    /** Whose accounts one of the person's other machines may ask for, as it is told of them: no login; one that ended as ended, so none answers in its place there. @param {string} mark */
    saidTo: (mark) => (lends(mark) ? kept().map((a) => ({ ...(a.ended ? { ended: a.ended } : {}), kind: a.kind, host: a.host, login: a.login, name: a.name, email: a.email, owners: a.owners, label: a.label, first: a.first, at: a.at })) : []),
    /** A login one of them asks for: of an account here, never of one lent on. @param {string} mark @param {any} ask */
    async lend(mark, ask) {
      if (!lends(mark)) return { why: "it lends its git accounts to this machine no more" };
      const got = await login({ host: hostOf(ask?.host), path: String(ask?.path ?? "").slice(0, 500), account: String(ask?.account ?? "") }, { lentAlone: true });
      if ("password" in got) {
        store.set({ used: { ...store.get().used, [mark]: { at: now(), repo: repoOf(String(ask?.path ?? "").slice(0, 500)), account: String(ask?.account ?? "") } } });
        changed();
      }
      return got;
    },
    /** What programs are given. @type {Required<import("../adapters/tools/git-login-env.js").GitLoginSource>} */
    env: {
      // A folder read before is as good as read: what it says now is there for the next program.
      ready: async (/** @type {string} */ cwd) => {
        if (!at || !cwd) return;
        const read = readFolder(cwd);
        if (!folders.has(cwd)) await Promise.race([read, new Promise((r) => void setTimeout(r, FOLDER_WAIT_MS).unref())]);
        else read.catch(() => {});
      },
      known: (/** @type {string} */ cwd) => !at || folders.has(cwd),
      given: (/** @type {string | null} */ cwd) => {
        const accounts = at ? all() : [];
        if (!accounts.length) return null;
        const f = cwd ? folders.get(cwd) : null;
        if (cwd && !f) readFolder(cwd).catch(() => {});
        const its = f?.host ? accounts.filter((x) => x.host === webOf(f)) : [];
        const a = f && its.length ? accountOf(f) : null;
        const first = accounts.find((x) => x.first) ?? accounts[0];
        // gh as the repository's account; one of GitLab's, or none, as GitHub's first. At a host with no account here gh is the person's own.
        const github = accounts.find((x) => x.kind === "github" && x.first) ?? accounts.find((x) => x.kind === "github");
        const gh = f?.host && !its.length ? "" : its[0]?.kind === "github" ? (a?.id ?? NOBODY) : github?.id ?? "";
        const name = f && !f.named && system ? (a ?? first).id : "";
        return {
          settings: /** @type {[string, string][]} */ ([["include.path", files.settingsFile]]),
          vars: /** @type {Record<string, string>} */ ({ ...(gh ? { GH_CONFIG_DIR: files.ghDir(gh) } : {}), ...(name ? { GIT_CONFIG_SYSTEM: files.nameFile(name) } : {}) }),
        };
      },
      /** The logins as they stand, each under what a command's words say in its place. */
      hidden: () => {
        /** @type {Record<string, string>} */
        const out = {};
        const logins = [...kept().map((a) => [a.token ?? "", `the git login of ${a.login} at ${a.host}`]), ...[...borrowed].map(([id, b]) => [b.password, `the git login of ${id}`]), ...handed];
        for (const [token, what] of logins) {
          if (!token || Object.values(out).includes(token)) continue;
          let name = what;
          for (let n = 2; Object.hasOwn(out, name); n++) name = `${what} (${n})`;
          out[name] = token;
        }
        return out;
      },
      /** git's settings one by one, for a program that may not read the file. */
      whole: () => (at && all().length ? files.settings(hostsNow(), store.get().https) : []),
    },
  };
}
