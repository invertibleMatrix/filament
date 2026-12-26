// @ts-check
// What the git card says of a place past its branch and its base: its last commits and which of them the remote has,
// where its branch stands on the remote and when that was last looked at, and the remote's pages on the web. Read-only and
// without the network: the remote is what this repository last heard of it.
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { baseOf, placeInfo, remoteName, remoteRead } from "./inspect.js";
import { git } from "./snapshot.js";

/** How many of a place's last commits its card lists. */
const LAST_COMMITS = 4;

/**
 * @typedef {{ hash: string, at: number, subject: string, there: boolean | null }} LastCommit  `there`: whether the remote's
 *   branch has it; null where the branch is on no remote
 * @typedef {{ name: string, ahead: number | null, behind: number | null, gone: boolean }} OnRemote  the branch on the
 *   remote as last heard of ("origin/feat"): `ahead`, commits it lacks; `behind`, commits it has more; `gone`, the one
 *   it follows is there no more
 * @typedef {{ name: string, site: string | null, home: string | null, branch: string | null, commit: string | null, request: string | null }} RemotePages
 *   `site`: who hosts it, as a button names it; `home`, the repository's page; `branch`, the branch's; `commit`, what a
 *   commit's name follows; `request`, where a pull request of the branch is opened, or shown where there is one
 * @typedef {{ ok: boolean, error: string | null, commits: LastCommit[], onRemote: OnRemote | null, remote: RemotePages | null, checkedAt: number | null }} PlaceFacts
 */

/** @param {string} error @returns {PlaceFacts} */
const noFacts = (error) => ({ ok: false, error, commits: [], onRemote: null, remote: null, checkedAt: null });

/**
 * A place's facts for its card. @param {string} folder @returns {Promise<PlaceFacts>}
 */
export async function placeFacts(folder) {
  const info = await placeInfo(folder);
  if (!info.ok || !info.place) return noFacts(info.error || "git could not read it");
  const place = info.place;
  const [base, read, dirs] = await Promise.all([
    baseOf(place),
    remoteRead(place),
    git(["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], { cwd: place }),
  ]);
  const onRemote = info.branch ? await onRemoteOf(place, info.branch, read.remote?.name || "origin", !!info.head) : null;
  const [gitDir, common] = dirs.code === 0 ? dirs.out.split(/\r?\n/) : [];
  const [commits, checkedAt] = await Promise.all([
    info.head ? lastOnes(place, onRemote && !onRemote.gone ? onRemote.name : null) : [],
    onRemote || read.remote ? lastChecked(gitDir, common, onRemote?.name || null) : null,
  ]);
  return {
    ok: true,
    error: null,
    commits,
    onRemote,
    remote: read.remote ? { name: read.remote.name, ...pagesOf(read.remote.url, namedThere(onRemote, read.remote.name), base?.name || null) } : null,
    checkedAt,
  };
}

/**
 * A branch on its remote: the one of its name git follows, or finds there; else the one it follows under another name.
 * Null where there is none.
 * @param {string} place @param {string} branch @param {string} remote  the remote's name @param {boolean} born  it has a commit
 * @returns {Promise<OnRemote | null>}
 */
async function onRemoteOf(place, branch, remote, born) {
  const theirs = `refs/remotes/${remote}/${branch}`;
  const r = await git(["for-each-ref", "--format=%(refname)%09%(upstream)%09%(upstream:track)", `refs/heads/${branch}`, theirs], { cwd: place });
  if (r.code !== 0) return null;
  // A pattern names a folder of refs too ("refs/heads/a" lists "refs/heads/a/b"): the whole name alone. A branch may
  // follow one of this repository's own, which is on no remote.
  const rows = r.out.split(/\r?\n/).map((l) => l.split("\t"));
  const own = rows.find((x) => x[0] === `refs/heads/${branch}` && String(x[1]).startsWith("refs/remotes/"));
  const there = rows.some((x) => x[0] === theirs);
  if (own && (!there || own[1] === theirs)) {
    const name = own[1].slice("refs/remotes/".length);
    if (/gone/.test(own[2])) return { name, ahead: null, behind: null, gone: true };
    const n = (/** @type {RegExp} */ re) => Number(re.exec(own[2])?.[1]) || 0;
    return { name, ahead: n(/ahead (\d+)/), behind: n(/behind (\d+)/), gone: false };
  }
  if (!there) return null;
  const ab = born ? await git(["rev-list", "--left-right", "--count", `${theirs}...HEAD`], { cwd: place }) : null;
  const m = ab?.code === 0 ? /^(\d+)\s+(\d+)$/.exec(ab.out.trim()) : null;
  return { name: `${remote}/${branch}`, ahead: m ? Number(m[2]) : null, behind: m ? Number(m[1]) : null, gone: false };
}

/** A branch's name on the remote whose pages are opened; null where it is not there. @param {OnRemote | null} on @param {string} remote */
const namedThere = (on, remote) => (on && !on.gone && on.name.startsWith(`${remote}/`) ? on.name.slice(remote.length + 1) : null);

/** The last commits of a place, each told whether `there` holds it. @param {string} place @param {string | null} there  the branch on its remote @returns {Promise<LastCommit[]>} */
async function lastOnes(place, there) {
  const [log, missing] = await Promise.all([
    git(["log", `--max-count=${LAST_COMMITS}`, "--format=%H%x09%h%x09%ct%x09%s", "HEAD"], { cwd: place }),
    there ? git(["rev-list", "HEAD", `^refs/remotes/${there}`, `--max-count=${LAST_COMMITS * 50}`], { cwd: place }) : null,
  ]);
  if (log.code !== 0) return [];
  const lacks = missing?.code === 0 ? new Set(missing.out.split(/\r?\n/)) : null;
  return log.out.split(/\r?\n/).filter(Boolean).map((line) => {
    const [id, hash, at, ...subject] = line.split("\t");
    return { hash, at: Number(at) * 1000, subject: subject.join("\t"), there: lacks ? !lacks.has(id) : null };
  });
}

/**
 * When the remote was last heard of: git's last fetch, by this folder or the repository's own, or the branch's own move
 * there, which a push makes too. Null where nothing says so.
 * @param {string | undefined} gitDir @param {string | undefined} common @param {string | null} name  the branch on its remote
 */
async function lastChecked(gitDir, common, name) {
  if (!gitDir || !common) return null;
  const marks = [join(gitDir, "FETCH_HEAD"), join(common, "FETCH_HEAD"), ...(name ? [join(common, "logs", "refs", "remotes", name)] : [])];
  const times = await Promise.all([...new Set(marks)].map((p) => stat(p).then((s) => s.mtimeMs, () => 0)));
  return Math.max(0, ...times) || null;
}

/** The sites whose pages are known: how a button names each, a branch's page and where a pull request of one is opened. @type {readonly { site: string, host: RegExp, commit: string, branch: (b: string) => string, request: (b: string, base: string) => string }[]} */
const SITES = Object.freeze([
  { site: "GitHub", host: /^github\.com$|^github\./, commit: "/commit/", branch: (b) => `/tree/${b}`, request: (b, base) => `/compare/${base}...${b}?expand=1` },
  { site: "GitLab", host: /^gitlab\.com$|^gitlab\./, commit: "/-/commit/", branch: (b) => `/-/tree/${b}`, request: (b, base) => `/-/merge_requests/new?merge_request%5Bsource_branch%5D=${b}&merge_request%5Btarget_branch%5D=${base}` },
  { site: "Bitbucket", host: /^bitbucket\.org$/, commit: "/commits/", branch: (b) => `/branch/${b}`, request: (b, base) => `/pull-requests/new?source=${b}&dest=${base}` },
]);

/**
 * A remote's pages on the web, from its address alone. A site that is not known has none past the repository's own, and
 * that only where its address is a web one: what answers at an ssh address's host is not known.
 * @param {string} url  with no credentials @param {string | null} branch  the branch as the remote has it @param {string | null} base
 */
export function pagesOf(url, branch, base) {
  const none = { site: null, home: null, branch: null, commit: null, request: null };
  const at = remoteName(url);
  const web = /^https?:\/\//i.test(url);
  const cut = at ? at.indexOf("/") : -1;
  if (!at || cut < 1 || (!web && !/^(ssh|git|git\+ssh|ssh\+git):\/\/|^[^/\\]{2,}:/i.test(url))) return none;
  const host = at.slice(0, cut);
  const known = SITES.find((s) => s.host.test(host));
  if (!known && !web) return none;
  const spelled = at.slice(cut + 1).split("/").map(encodeURIComponent).join("/");
  // An address on a port of its own keeps it: `remoteName` drops it, as a repository's name needs none.
  const port = web ? /^https?:\/\/(?:[^/@]*@)?[^/:]+(:\d+)/i.exec(url)?.[1] || "" : "";
  const home = `${/^http:/i.test(url) ? "http" : "https"}://${host}${port}/${spelled}`;
  const named = (/** @type {string} */ b) => b.split("/").map(encodeURIComponent).join("/");
  const onto = String(base || "").replace(/^origin\//, "");
  return {
    site: known?.site || host,
    home,
    branch: known && branch ? home + known.branch(named(branch)) : null,
    commit: known ? home + known.commit : null,
    request: known && branch && onto && onto !== branch ? home + known.request(named(branch), named(onto)) : null,
  };
}
