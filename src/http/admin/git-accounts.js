// @ts-check
// The admin API's git accounts area, `gitAccountRoutes` (Settings › Git accounts): the person's accounts at GitHub and
// GitLab, which account a repository uses, and whether their other machines may ask for the logins. No answer holds a
// login. Which rows are the person's press while the desktop app runs is press.js's to say.
import { sendJson } from "../../app/pipeline/respond.js";
import { guard } from "./guard.js";
import { allowedFolderSoon } from "./folder.js";

/**
 * @param {any} a  the admin context
 * @returns {import("../router.js").RouteRow[]}
 */
export function gitAccountRoutes(a) {
  /** @returns {ReturnType<typeof import("../../app/git-logins.js").createGitLogins>} */
  const git = () => a.gitLogins;
  /** The state as the page draws it, for the project in `cwd` where Filament may read it, with the names of the machines that may ask. @param {string} [cwd] */
  const state = async (cwd = "") => {
    const f = cwd ? await allowedFolderSoon(a.config.get(), cwd) : null;
    const s = await git().state(f?.ok ? f.root : "");
    const { notTo, used, ...rest } = s;
    const machines = (a.group?.members?.() ?? [])
      .filter((/** @type {any} */ m) => m.role === "own" && !m.blocked)
      .map((/** @type {any} */ m) => ({ mark: m.mark, name: m.card?.name || "A machine", lent: !notTo.includes(m.mark), used: used[m.mark] ?? null }))
      .sort((/** @type {any} */ x, /** @type {any} */ y) => (y.used?.at ?? 0) - (x.used?.at ?? 0) || x.name.localeCompare(y.name));
    return { ...rest, machines };
  };
  /** What an act throws in words, answered; else the state after it. @param {any} r @param {(b: any) => unknown} act */
  const did = async (r, act) => {
    const b = r.method === "DELETE" ? {} : ((await r.json()) ?? {});
    try {
      const got = await act(b);
      return sendJson(r.res, 200, { ...(got && typeof got === "object" ? got : {}), ...(await state(typeof b.cwd === "string" ? b.cwd : "")) });
    } catch (/** @type {any} */ e) {
      return sendJson(r.res, 400, { error: String(e?.message || e) });
    }
  };
  /** The folder a body names, where Filament may read it; else refused in words. @param {any} b */
  const folderOf = async (b) => {
    const f = await allowedFolderSoon(a.config.get(), typeof b.cwd === "string" ? b.cwd : "");
    if (!f.ok) throw new Error(f.error);
    return f.root;
  };
  /** The account a sign-in is to be a new login of, "" for any. @param {any} b */
  const asOf = (b) => (typeof b.as === "string" ? b.as : "");
  const idOf = (/** @type {any} */ r) => decodeURIComponent(r.params.id);
  const unknown = (/** @type {any} */ r) => sendJson(r.res, 404, { error: "no such git account" });
  /** @param {any} r */
  const has = (r) => git().shown().some((x) => x.id === idOf(r));

  return [
    // `?cwd=`: with the repository of a project's folder and the account it uses.
    ["GET", "/git-accounts", guard(async (r) => sendJson(r.res, 200, await state(String(r.url.searchParams.get("cwd") || ""))))],
    // The logins this computer has already, gh's and git's own, that are not here yet: whose, never the login.
    ["GET", "/git-accounts/found", guard(async (r) => sendJson(r.res, 200, { found: await git().found() }))],
    // `{ host, token, kind?, as? }`: an account by a token typed; `kind` says whether a host of the person's company is a
    // GitLab or a GitHub Enterprise, `as` the account it is a new login of: another's is refused.
    ["POST", "/git-accounts", guard((r) => did(r, async (b) => ({ added: await git().add({ host: b.host, kind: b.kind, token: b.token, as: asOf(b) }) })))],
    // `{ how, host, login }`: one of `found` taken.
    ["POST", "/git-accounts/take", guard((r) => did(r, async (b) => ({ added: await git().take({ how: b.how === "gh" ? "gh" : "git", host: String(b.host ?? ""), login: String(b.login ?? "") }) })))],
    // GitHub's own page, `{ as? }`: the code to type there, in the state's `signing`; and `?id=`, that sign-in left.
    ["POST", "/git-accounts/sign-in", guard((r) => did(r, async (b) => void (await git().signIn({ as: asOf(b) }))))],
    ["DELETE", "/git-accounts/sign-in", guard((r) => did(r, () => git().leave(String(r.url.searchParams.get("id") || ""))))],
    // `{ key, id }`: the account the repository `key` (`host/owner/repo`) uses; `id` "": the one its owner says.
    ["PUT", "/git-accounts/pick", guard((r) => did(r, (b) => git().pick(String(b.key ?? ""), String(b.id ?? ""))))],
    // `{ cwd, on }`: the SSH address of a folder's repository read as its https one, in what Filament starts.
    ["PUT", "/git-accounts/https", guard((r) => did(r, async (b) => git().overHttps(await folderOf(b), b.on === true)))],
    // `{ on? }`: whether the person's other machines may ask for these logins; `{ machine, may }`: one of them.
    ["PUT", "/git-accounts/lend", guard((r) => did(r, (b) => git().lending({ ...(typeof b.on === "boolean" ? { on: b.on } : {}), ...(typeof b.machine === "string" ? { machine: b.machine, may: b.may === true } : {}) })))],
    ["POST", "/git-accounts/:id/default", guard((r) => (has(r) ? did(r, () => git().first(idOf(r))) : unknown(r)))],
    // Its login tried at its host again: whose it is, its organisations, and whether it stands.
    ["POST", "/git-accounts/:id/check", guard((r) => (has(r) ? did(r, () => git().check(idOf(r))) : unknown(r)))],
    ["PATCH", "/git-accounts/:id", guard((r) => (has(r) ? did(r, (b) => git().label(idOf(r), String(b.label ?? ""))) : unknown(r)))],
    ["DELETE", "/git-accounts/:id", guard((r) => (has(r) ? did(r, () => git().remove(idOf(r))) : unknown(r)))],
  ];
}
