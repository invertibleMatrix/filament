// @ts-check
// The git accounts another of the person's own machines lends this one (Settings › Git accounts, "Lend them these
// accounts"). Each of them says to the others whose accounts it has, never a login, as they tell each other what they
// know (services/group/keeper.js); git here is then answered by asking one of them for the login, each time it needs one.
// No login of it is kept here past Filament's stop; whose accounts they are is, so while the machine that has one sleeps,
// git is told so and no other account answers for it. A machine that is the person's no more, or shut out here, lends
// nothing from then on. app/git-logins.js uses what this gives; the lending side is there (`saidTo`, `lend`).
import { hostOf, isLogin, isToken, lineOf } from "../core/git-logins.js";

/** The most accounts one machine lends, and organisations of one: more than a person has. */
const ACCOUNTS_MOST = 50;
const OWNERS_MOST = 300;

/**
 * An account as another machine says it, or null where it is none: what is written into git's and gh's files here is
 * held to what they hold. @param {any} a @returns {import("../core/git-logins.js").GitAccount | null}
 */
export function accountSaid(a) {
  const host = hostOf(a?.host);
  const login = lineOf(a?.login);
  const kind = a?.kind === "gitlab" ? "gitlab" : a?.kind === "github" ? "github" : null;
  if (!host || !kind || !isLogin(login)) return null;
  const owners = (Array.isArray(a.owners) ? a.owners : []).slice(0, OWNERS_MOST).map((/** @type {unknown} */ o) => lineOf(o, 100).toLowerCase()).filter(Boolean);
  const label = lineOf(a.label, 40);
  const ended = a.ended ? { at: Number(a.ended.at) || 0, why: lineOf(a.ended.why, 300) } : null;
  return { id: `${host}/${login.toLowerCase()}`, kind, host, login, name: lineOf(a.name) || login, email: lineOf(a.email), owners, ...(ended ? { ended } : {}), ...(label ? { label } : {}), first: a.first === true, ...(Number(a.at) > 0 ? { at: Number(a.at) } : {}) };
}

/**
 * @param {{ member: (mark: string) => { role?: string, blocked?: boolean, card?: { name?: string } | null } | null | undefined,
 *   awake: (mark: string) => boolean, ask: (mark: string, ask: { host: string, path: string, account: string }) => Promise<any>, changed: () => void,
 *   heard?: Readonly<Record<string, unknown>>, keep?: (heard: Record<string, import("../core/git-logins.js").GitAccount[]>) => void }} o
 *   `member`: a machine of the group's, by its mark; `awake`: whether it answered last; `ask`: a login asked of it;
 *   `changed`: what is lent here is another now; `heard`: what each said, as `keep` was given it before Filament's last stop
 */
export function createGitLending({ member, awake, ask, changed, heard: before = {}, keep = () => {} }) {
  const read = (/** @type {unknown} */ list) => (Array.isArray(list) ? list : []).slice(0, ACCOUNTS_MOST).map(accountSaid).filter((a) => a !== null);
  /** What each says it lends. @type {Map<string, import("../core/git-logins.js").GitAccount[]>} */
  const said = new Map(Object.entries(before).map(([mark, list]) => [mark, read(list)]));
  let was = "[]";
  /** The machines that lend now, in an order of their own: which account is a host's first is no matter of which machine sleeps. */
  const lenders = () =>
    [...said].flatMap(([mark, accounts]) => {
      const m = member(mark);
      return m?.role === "own" && !m.blocked ? [{ mark, name: m.card?.name || "another of your machines", accounts, awake: awake(mark) }] : [];
    }).sort((a, b) => (a.mark < b.mark ? -1 : 1));
  /** Each account once, from the first that lends it with a login that stands. @returns {import("../core/git-logins.js").GitAccount[]} */
  function accounts() {
    /** @type {Map<string, import("../core/git-logins.js").GitAccount>} */
    const all = new Map();
    const firsts = new Set();
    for (const l of lenders())
      for (const a of l.accounts) {
        const had = all.get(a.id);
        if (had && !(had.ended && !a.ended)) continue;
        // One first at its host, though two machines say their own.
        const first = had ? had.first === true : a.first === true && !firsts.has(a.host);
        if (first) firsts.add(a.host);
        all.set(a.id, { ...a, first, lent: { id: l.mark, name: l.name } });
      }
    return [...all.values()];
  }
  /** Looked at again: the list of machines may be another. */
  function look() {
    for (const mark of [...said.keys()]) if (!member(mark)) (said.delete(mark), keep(Object.fromEntries(said)));
    const is = JSON.stringify(accounts());
    if (is === was) return;
    was = is;
    changed();
  }
  return {
    accounts,
    look,
    /** One of the person's own machines says whose accounts it lends this one. @param {string} mark @param {unknown} list */
    heard(mark, list) {
      const all = read(list);
      if (JSON.stringify(all) === JSON.stringify(said.get(mark) ?? [])) return look();
      if (all.length) said.set(mark, all);
      else said.delete(mark);
      keep(Object.fromEntries(said));
      look();
    },
    /**
     * A login of one, asked of the machines that lend it until one gives it. Throws in words, the first's.
     * @param {import("../core/git-logins.js").GitAccount} account @param {{ host: string, repo: string }} o
     * @returns {Promise<{ username: string, password: string, until?: number }>}
     */
    async login(account, { host, repo }) {
      /** @type {Error | null} */
      let why = null;
      const its = lenders().filter((x) => x.accounts.some((a) => a.id === account.id && !a.ended));
      for (const l of its.sort((a, b) => Number(b.awake) - Number(a.awake))) {
        try {
          const got = await ask(l.mark, { host, path: repo, account: account.id });
          if (typeof got?.username === "string" && isToken(got.password)) return { username: lineOf(got.username, 100), password: got.password, ...(Number(got.until) > 0 ? { until: Number(got.until) } : {}) };
          why ??= new Error(`${l.name}: ${lineOf(got?.why, 300) || "its Filament is older and lends none yet: update it"}`);
        } catch (/** @type {any} */ e) {
          why ??= new Error(`${l.name}: ${String(e?.message || e)}`);
        }
      }
      throw why ?? new Error("none of your machines lends it now");
    },
  };
}
